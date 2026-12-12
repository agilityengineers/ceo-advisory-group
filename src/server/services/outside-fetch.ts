import "server-only";
import { lookup } from "node:dns/promises";
import https from "node:https";
import { BlockList, isIP } from "node:net";
import zlib from "node:zlib";

/**
 * Fetching an address a chair typed in, such as an RSS feed.
 *
 * The app sits inside a private network, so a typed address must never be
 * able to point it at something only the app can reach. Every request here:
 *
 *   - must be https, on the usual port, to a named host (no bare numbers);
 *   - is refused if the name leads to a private, loopback or link-local address;
 *   - connects to the very address that was checked, so the answer cannot
 *     change between the check and the request;
 *   - follows a few redirects only, checking each one the same way;
 *   - stops after a time limit and a size limit.
 */

export type FetchRefusal =
  | "bad_url"
  | "not_https"
  | "private_address"
  | "not_found"
  | "too_many_redirects"
  | "bad_status"
  | "too_large"
  | "timeout"
  | "failed";

export type FetchResult =
  | { ok: true; body: Buffer; contentType: string; finalUrl: string }
  | { ok: false; reason: FetchRefusal };

export type ResolvedAddress = { address: string; family: 4 | 6 };
export type Resolver = (hostname: string) => Promise<ResolvedAddress[]>;

export type TransportRequest = {
  url: URL;
  /** The checked address to connect to. */
  address: ResolvedAddress;
  headers: Record<string, string>;
  maxBytes: number;
  signal: AbortSignal;
};
export type TransportResponse = {
  status: number;
  headers: Record<string, string | undefined>;
  body: Buffer;
  /** True when the body was cut off at the size limit. */
  tooLarge: boolean;
};
export type Transport = (request: TransportRequest) => Promise<TransportResponse>;

export type FetchOptions = {
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  accept?: string;
  /** Only these hosts may be asked. Leave out for "any public host". */
  allowHosts?: readonly string[];
  resolver?: Resolver;
  transport?: Transport;
};

const blocked = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  blocked.addSubnet(net, bits, "ipv4");
}
for (const [net, bits] of [
  ["::", 96], // unspecified, loopback, and the old IPv4-compatible form (::127.0.0.1)
  ["64:ff9b::", 96], // addresses that stand for an IPv4 address
  ["64:ff9b:1::", 48],
  ["100::", 64],
  ["2001::", 23], // special-purpose block, Teredo included
  ["2001:db8::", 32],
  ["2002::", 16], // 6to4
  ["fc00::", 7], // unique local
  ["fe80::", 10], // link-local
  ["ff00::", 8], // multicast
] as const) {
  blocked.addSubnet(net, bits, "ipv6");
}

/** True only for an address on the public internet. */
export function isPublicAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) return !blocked.check(address, "ipv4");
  if (version !== 6) return false;
  // An IPv4 address written as IPv6 is judged as the IPv4 address it is.
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(address);
  if (mapped) return isPublicAddress(mapped[1]);
  const mappedHex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(address);
  if (mappedHex) {
    const high = parseInt(mappedHex[1], 16);
    const low = parseInt(mappedHex[2], 16);
    return isPublicAddress(`${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`);
  }
  return !blocked.check(address, "ipv6");
}

/** The rules an address must pass before anything is asked of the network. */
export function checkOutsideUrl(raw: string): { ok: true; url: URL } | { ok: false; reason: FetchRefusal } {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return { ok: false, reason: "bad_url" };
  }
  if (url.protocol !== "https:") return { ok: false, reason: "not_https" };
  if (url.username || url.password) return { ok: false, reason: "bad_url" };
  if (url.port && url.port !== "443") return { ok: false, reason: "bad_url" };
  const host = url.hostname.toLowerCase();
  // A bare number is refused outright; so is a name that only exists inside a network.
  if (isIP(host.replace(/^\[|\]$/g, "")) !== 0) return { ok: false, reason: "private_address" };
  if (!host.includes(".") || /\.(local|localhost|internal|lan|home|corp|test|invalid|example)$/.test(host)) {
    return { ok: false, reason: "private_address" };
  }
  if (!/^[a-z0-9.-]+$/.test(host)) return { ok: false, reason: "bad_url" };
  return { ok: true, url };
}

const systemResolver: Resolver = async (hostname) => {
  const found = await lookup(hostname, { all: true, verbatim: true });
  return found.map((entry) => ({ address: entry.address, family: entry.family === 6 ? 6 : 4 }));
};

/** Talks https to the checked address, while the certificate is still checked against the name. */
const httpsTransport: Transport = ({ url, address, headers, maxBytes, signal }) =>
  new Promise((resolve, reject) => {
    const request = https.request(
      {
        host: address.address,
        family: address.family,
        servername: url.hostname,
        port: 443,
        method: "GET",
        path: `${url.pathname}${url.search}`,
        headers: { ...headers, Host: url.hostname },
        signal,
        // A fresh connection each time, so the address checked is the address used.
        agent: false,
      },
      (response) => {
        const encoding = (response.headers["content-encoding"] ?? "").toLowerCase();
        const stream =
          encoding === "gzip" || encoding === "x-gzip"
            ? response.pipe(zlib.createGunzip())
            : encoding === "deflate"
              ? response.pipe(zlib.createInflate())
              : encoding === "br"
                ? response.pipe(zlib.createBrotliDecompress())
                : response;
        const chunks: Buffer[] = [];
        let size = 0;
        let done = false;
        const finish = (tooLarge: boolean) => {
          if (done) return;
          done = true;
          resolve({
            status: response.statusCode ?? 0,
            headers: {
              location: response.headers.location,
              "content-type": response.headers["content-type"],
            },
            body: Buffer.concat(chunks),
            tooLarge,
          });
        };
        stream.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > maxBytes) {
            request.destroy();
            finish(true);
            return;
          }
          chunks.push(chunk);
        });
        stream.on("end", () => finish(false));
        stream.on("error", (error) => (done ? undefined : reject(error)));
      },
    );
    request.on("error", reject);
    request.end();
  });

export async function fetchOutside(raw: string, options: FetchOptions = {}): Promise<FetchResult> {
  const timeoutMs = options.timeoutMs ?? 8_000;
  const maxBytes = options.maxBytes ?? 2 * 1024 * 1024;
  const maxRedirects = options.maxRedirects ?? 3;
  const resolver = options.resolver ?? systemResolver;
  const transport = options.transport ?? httpsTransport;

  const controller = new AbortController();
  let timedOut = false;
  // One time limit for the whole exchange, redirects included.
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const stopped = new Promise<"stopped">((resolve) => {
    controller.signal.addEventListener("abort", () => resolve("stopped"), { once: true });
  });
  /** A transport that ignores the stop signal still cannot hold the request past its time limit. */
  const orStop = async <T>(work: Promise<T>): Promise<T> => {
    const result = await Promise.race([work, stopped]);
    if (result === "stopped") throw new Error("stopped");
    return result as T;
  };

  try {
    let next = raw;
    for (let hop = 0; hop <= maxRedirects; hop += 1) {
      const checked = checkOutsideUrl(next);
      if (!checked.ok) return checked;
      const { url } = checked;
      if (options.allowHosts && !options.allowHosts.includes(url.hostname.toLowerCase())) {
        return { ok: false, reason: "private_address" };
      }

      let addresses: ResolvedAddress[];
      try {
        addresses = await orStop(resolver(url.hostname));
      } catch {
        return { ok: false, reason: timedOut ? "timeout" : "not_found" };
      }
      if (addresses.length === 0) return { ok: false, reason: "not_found" };
      // One private address among the answers is enough to refuse: the
      // name is not one the public internet should be sending us to.
      if (!addresses.every((entry) => isPublicAddress(entry.address))) {
        return { ok: false, reason: "private_address" };
      }

      const response = await orStop(
        transport({
          url,
          address: addresses[0],
          headers: {
            Accept: options.accept ?? "*/*",
            "Accept-Encoding": "gzip, deflate, br",
            "User-Agent": "ChairSitesFeedReader/1.0",
          },
          maxBytes,
          signal: controller.signal,
        }),
      );

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.location;
        if (!location) return { ok: false, reason: "bad_status" };
        try {
          next = new URL(location, url).toString();
        } catch {
          return { ok: false, reason: "bad_url" };
        }
        continue;
      }
      if (response.tooLarge) return { ok: false, reason: "too_large" };
      if (response.status !== 200) return { ok: false, reason: "bad_status" };
      return {
        ok: true,
        body: response.body,
        contentType: (response.headers["content-type"] ?? "").toLowerCase(),
        finalUrl: url.toString(),
      };
    }
    return { ok: false, reason: "too_many_redirects" };
  } catch {
    return { ok: false, reason: timedOut ? "timeout" : "failed" };
  } finally {
    clearTimeout(timer);
  }
}

/** Why a fetch was refused, in words a chair can act on. */
export function refusalMessage(reason: FetchRefusal): string {
  switch (reason) {
    case "bad_url":
      return "That does not look like a full link. Enter it starting with https://";
    case "not_https":
      return "The link must start with https://";
    case "private_address":
      return "That address cannot be used. Enter a public web address.";
    case "not_found":
      return "We could not find that address. Check the spelling.";
    case "too_many_redirects":
      return "That address redirects too many times.";
    case "bad_status":
      return "That address did not answer with a page we can read.";
    case "too_large":
      return "That page is too large to read.";
    case "timeout":
      return "That address took too long to answer. Try again in a moment.";
    default:
      return "We could not reach that address. Try again in a moment.";
  }
}
