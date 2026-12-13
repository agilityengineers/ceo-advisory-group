import "server-only";
import { createReadStream } from "node:fs";
import { mkdir, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { env } from "@/server/env";
import { logError } from "@/server/log";

/**
 * Where uploaded files live.
 *
 * Written against the S3 interface, so the same code stores files in
 * AWS S3 or Cloudflare R2: only the settings differ. With no bucket set
 * (a developer machine, the tests) files go to a local folder instead.
 * The bucket stays private; routes check access and redirect to presigned URLs.
 */
export interface FileStore {
  put(key: string, body: Buffer, contentType: string, options?: { contentDisposition?: string }): Promise<void>;
  read(key: string): Promise<{ stream: ReadableStream<Uint8Array>; size: number | undefined }>;
  remove(key: string): Promise<void>;
  /**
   * A short-lived direct link, or null when the store cannot make one. The
   * bucket answers it with the file's own type and how to open it.
   */
  signedUrl(key: string, seconds: number, answer?: { contentType: string; disposition: string }): Promise<string | null>;
}

export class S3Store implements FileStore {
  private client: S3Client;
  constructor(
    private bucket: string,
    options: { region: string; endpoint?: string; accessKeyId?: string; secretAccessKey?: string },
  ) {
    this.client = new S3Client({
      region: options.region,
      endpoint: options.endpoint,
      // Cloudflare R2 and most S3-compatible stores want path-style addressing.
      forcePathStyle: Boolean(options.endpoint),
      credentials:
        options.accessKeyId && options.secretAccessKey
          ? { accessKeyId: options.accessKeyId, secretAccessKey: options.secretAccessKey }
          : undefined,
    });
  }
  async put(key: string, body: Buffer, contentType: string, options?: { contentDisposition?: string }) {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
        ...(options?.contentDisposition ? { ContentDisposition: options.contentDisposition } : {}),
      }),
    );
  }
  async read(key: string) {
    const result = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    if (!result.Body) throw new Error("File has no content.");
    return {
      stream: result.Body.transformToWebStream() as ReadableStream<Uint8Array>,
      size: result.ContentLength,
    };
  }
  async remove(key: string) {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }
  async signedUrl(key: string, seconds: number, answer?: { contentType: string; disposition: string }) {
    const command = new GetObjectCommand({
      Bucket: this.bucket,
      Key: key,
      ResponseContentType: answer?.contentType,
      ResponseContentDisposition: answer?.disposition,
    });
    return getSignedUrl(this.client, command, { expiresIn: seconds });
  }
}

class LocalStore implements FileStore {
  constructor(private root: string) {}
  private resolve(key: string) {
    const full = path.resolve(this.root, key);
    if (!full.startsWith(path.resolve(this.root) + path.sep)) throw new Error("Bad file key.");
    return full;
  }
  async put(key: string, body: Buffer) {
    const full = this.resolve(key);
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, body);
  }
  async read(key: string) {
    const full = this.resolve(key);
    const info = await stat(full);
    return {
      stream: Readable.toWeb(createReadStream(full)) as ReadableStream<Uint8Array>,
      size: info.size,
    };
  }
  async remove(key: string) {
    await rm(this.resolve(key), { force: true });
  }
  async signedUrl() {
    return null;
  }
}

let store: FileStore | undefined;
let loggedProductionMissing = false;

/**
 * Checks whether S3/R2 storage variables are configured when running in
 * production. Logs a clear error once if missing so the server never silently
 * falls back to ephemeral local disk in production.
 */
export function checkStorageConfig(): { ok: boolean; missing: string[] } {
  const settings = env();
  if (settings.NODE_ENV !== "production") return { ok: true, missing: [] };

  const missing: string[] = [];
  if (!settings.STORAGE_BUCKET) {
    missing.push("STORAGE_BUCKET");
  } else {
    if (!settings.STORAGE_ACCESS_KEY_ID) missing.push("STORAGE_ACCESS_KEY_ID");
    if (!settings.STORAGE_SECRET_ACCESS_KEY) missing.push("STORAGE_SECRET_ACCESS_KEY");
    if (settings.STORAGE_REGION === "auto" && !settings.STORAGE_ENDPOINT) missing.push("STORAGE_ENDPOINT");
  }

  if (missing.length > 0 && !loggedProductionMissing) {
    loggedProductionMissing = true;
    if (!settings.STORAGE_BUCKET) {
      logError(
        "File storage is not configured in production: STORAGE_BUCKET is missing. Set STORAGE_BUCKET, STORAGE_REGION, STORAGE_ENDPOINT, STORAGE_ACCESS_KEY_ID, and STORAGE_SECRET_ACCESS_KEY so uploads go to R2/S3 instead of ephemeral local disk.",
      );
    } else {
      logError(`File storage configuration is incomplete in production: missing ${missing.join(", ")}.`);
    }
  }
  return { ok: missing.length === 0, missing };
}

export function fileStore(): FileStore {
  if (store) return store;
  const settings = env();
  if (settings.STORAGE_BUCKET) {
    checkStorageConfig();
    store = new S3Store(settings.STORAGE_BUCKET, {
      region: settings.STORAGE_REGION,
      endpoint: settings.STORAGE_ENDPOINT,
      accessKeyId: settings.STORAGE_ACCESS_KEY_ID,
      secretAccessKey: settings.STORAGE_SECRET_ACCESS_KEY,
    });
  } else {
    checkStorageConfig();
    store = new LocalStore(settings.STORAGE_LOCAL_DIR);
  }
  return store;
}

/** For tests that swap the active store or change storage env vars between cases. */
export function setFileStoreForTest(override: FileStore | undefined) {
  store = override;
  loggedProductionMissing = false;
}
