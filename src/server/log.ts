/**
 * The server log. Every line the app writes goes through here (a lint rule
 * refuses console elsewhere), so nothing private reaches it: no key, token,
 * password or code, and no visitor's email address or phone number. Errors
 * are cut down to their name and message, with anything that looks private
 * taken out; a failed database query, for one, lists every value it was sent.
 */

const RULES: [RegExp, string][] = [
  // The values a failed query was sent, to the end of the message.
  [/\bparams:[\s\S]*$/i, "params: (left out)"],
  [/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "(an email address)"],
  // A Slack webhook address is a key in itself.
  [/https?:\/\/hooks\.slack(?:-gov)?\.com\/\S*/gi, "(a Slack webhook address)"],
  // Keys with a known prefix, then anything sent as a password or bearer token.
  [/\b(?:sk|pk|rk|SG|xox[abpr]|ghp|gho|github_pat|whsec)[-_.][A-Za-z0-9._-]{8,}/g, "(a key)"],
  [/\b(Bearer|Basic|Token)\s+[A-Za-z0-9._~+/=-]{8,}/gi, "$1 (a key)"],
  [/\b(password|passcode|secret|token|code|key)(\s*[:=]\s*)["']?[^\s"',;]+/gi, "$1$2(left out)"],
  // A long run of letters and digits is a key or a token as often as not.
  [/[A-Za-z0-9_+/=-]{32,}/g, "(a long value)"],
  // Phone numbers: seven digits or more, with the usual separators.
  [/\+?\d[\d\s().-]{6,}\d/g, "(a number)"],
];

/** Text with anything that looks private taken out. */
export function scrub(text: string): string {
  return RULES.reduce((out, [pattern, replacement]) => out.replace(pattern, replacement), text).slice(0, 1000);
}

function describe(error: unknown): string {
  if (error === undefined) return "";
  if (error instanceof Error) return scrub(`${error.name}: ${error.message}`);
  if (typeof error === "string") return scrub(error);
  return "an unknown error";
}

function line(what: string, error?: unknown): string {
  const detail = describe(error);
  return detail ? `${what}: ${detail}` : what;
}

/** Something failed and a person was told so. */
export function logError(what: string, error?: unknown): void {
  // eslint-disable-next-line no-console -- the one place the app writes to the log
  console.error(line(what, error));
}

/** Something went wrong that the app worked around. */
export function logWarning(what: string, error?: unknown): void {
  // eslint-disable-next-line no-console -- the one place the app writes to the log
  console.warn(line(what, error));
}

/** Something worth knowing, such as an email that was only logged. */
export function logInfo(what: string): void {
  // eslint-disable-next-line no-console -- the one place the app writes to the log
  console.info(scrub(what));
}
