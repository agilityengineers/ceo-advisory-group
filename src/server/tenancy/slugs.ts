/**
 * Rules for a starter address label (the `jane` in jane.<root domain>).
 *
 * Reserved names are ones the platform uses itself, ones already in the
 * main domain's DNS for other services, and ones that would look official.
 */

const RESERVED = new Set([
  // the platform itself
  "www", "app", "admin", "api", "dashboard", "sign-in", "signin", "login", "auth", "account",
  "accounts", "clerk", "clkmail", "static", "assets", "cdn", "files", "media", "img", "images",
  "sites", "site", "status", "help", "support", "docs", "blog", "news", "newsletter",
  // mail and DNS plumbing
  "mail", "email", "smtp", "imap", "pop", "mx", "ns", "ns1", "ns2", "ftp", "webmail", "autodiscover",
  "autoconfig", "_dmarc", "dkim", "spf", "bounce", "bounces", "click", "links", "link", "track",
  // names already in use on the main domain
  "agreements", "ga", "va-training",
  // would mislead
  "vistage", "official", "security", "billing", "root", "superadmin", "super-admin", "test", "staging",
  "dev", "demo", "preview",
  // an address of the Trusted Advisor's own screens
  "accept-invitation",
  // the platform's own site on the main domain (see MAIN_SITE_SLUGS)
  "main", "home", "main-site",
  // former starter addresses kept permanently redirected so nobody else can claim them
  "clarence",
]);

/**
 * The names the platform's own site may take, first choice first. A chair
 * can never claim one: they are all reserved above. The later names are
 * only for a platform where a chair held the first before it was reserved.
 */
export const MAIN_SITE_SLUGS = ["main", "home", "main-site"] as const;

/**
 * Former starter address labels that permanently redirect (301) to a new
 * starter address on the same root domain, keeping shared links working.
 * Every key here must also be in RESERVED so no other chair can claim it.
 */
export const SLUG_REDIRECTS: Readonly<Record<string, string>> = {
  clarence: "clarence-williams",
};

/** Prefixes used by email services for verification records on the main domain. */
const RESERVED_PATTERNS = [/^em\d+$/, /^url\d+$/, /^s\d+$/, /^k\d+$/, /^\d+$/, /^_/];

export type SlugProblem =
  | "empty"
  | "too_long"
  | "bad_characters"
  | "reserved";

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
}

export function checkSlug(slug: string): SlugProblem | null {
  if (!slug) return "empty";
  if (slug.length > 40) return "too_long";
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(slug)) return "bad_characters";
  if (RESERVED.has(slug) || RESERVED_PATTERNS.some((p) => p.test(slug))) return "reserved";
  return null;
}

export function slugProblemMessage(problem: SlugProblem): string {
  switch (problem) {
    case "empty":
      return "Enter a short name for the site address.";
    case "too_long":
      return "Keep the site address name to 40 characters or fewer.";
    case "bad_characters":
      return "Use lowercase letters, numbers and hyphens only, starting and ending with a letter or number.";
    case "reserved":
      return "That name is reserved. Choose another.";
  }
}
