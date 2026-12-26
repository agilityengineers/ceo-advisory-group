/**
 * The one look every system email has.
 *
 * A message is written once, as plain text. This turns that text into the
 * HTML part: the same words in the same order, under the sender's name,
 * with the main link drawn as a button and a footer that says who sent it.
 * Nothing is added to what the message says, so the two parts never
 * disagree, and a mail program that shows only text loses nothing.
 *
 * Two senders, one layout. The platform's own mail carries the platform's
 * name and mark. Mail a site sends in its chair's name carries the site's
 * name and never the platform's: a visitor meets the chair's site, not the
 * product behind it.
 *
 * No server imports: it is plain string work, tested as such.
 */

export type EmailBrand = {
  /** The name at the top: the platform's, or the site's. */
  name: string;
  /** A small square mark shown beside the name. Its full address, or none. */
  logoUrl?: string | null;
  /** The lines under the message, such as who sent it and where to write. */
  footer: string[];
};

const INK = "#12283a";
const BODY = "#3b4d5c";
const MUTE = "#5a6a77";
const LINE = "#dde6ec";
const PAGE = "#f1f5f8";
const BRAND = "#003f5e";
const LINK = "#0a679e";
const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

/** Text from anywhere, safe inside HTML and inside a quoted attribute. */
export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** A line that is a web address and nothing else: the only kind of line that becomes a link. */
const ADDRESS_LINE = /^https?:\/\/[^\s<>"']+$/;

function addressLine(line: string): string | null {
  const trimmed = line.trim();
  return ADDRESS_LINE.test(trimmed) ? trimmed : null;
}

function link(address: string): string {
  const safe = escapeHtml(address);
  return `<a href="${safe}" style="color:${LINK};word-break:break-all;">${safe}</a>`;
}

function buttonBlock(address: string, label: string): string {
  const safe = escapeHtml(address);
  return [
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 12px;"><tr>`,
    `<td style="background:${BRAND};border-radius:6px;">`,
    `<a href="${safe}" style="display:inline-block;padding:12px 22px;font-family:${FONT};font-size:16px;font-weight:600;line-height:1.25;color:#ffffff;text-decoration:none;">${escapeHtml(label)}</a>`,
    `</td></tr></table>`,
    `<p style="margin:0 0 16px;font-size:13px;line-height:1.5;color:${MUTE};">Or copy this address into your browser:<br>${link(address)}</p>`,
  ].join("");
}

/**
 * The message's own words as HTML. Blank lines part the paragraphs. A line
 * that is only a web address becomes a link, and the first one becomes the
 * button when the message names one. Everything else is printed as typed:
 * a name or a note that came from a form is never read as HTML.
 */
export function bodyHtml(text: string, button?: string): string {
  let buttonUsed = false;
  const blocks = text
    .replace(/\r\n?/g, "\n")
    .trim()
    .split(/\n{2,}/);
  return blocks
    .map((block) => {
      const parts: string[] = [];
      let lines: string[] = [];
      const flush = () => {
        if (lines.length === 0) return;
        parts.push(`<p style="margin:0 0 16px;">${lines.map(escapeHtml).join("<br>")}</p>`);
        lines = [];
      };
      for (const line of block.split("\n")) {
        const address = addressLine(line);
        if (!address) {
          lines.push(line);
          continue;
        }
        flush();
        if (button && !buttonUsed) {
          buttonUsed = true;
          parts.push(buttonBlock(address, button));
        } else {
          parts.push(`<p style="margin:0 0 16px;">${link(address)}</p>`);
        }
      }
      flush();
      return parts.join("");
    })
    .join("");
}

/** The whole HTML part: the sender's name, the message, the footer. */
export function emailHtml(input: { brand: EmailBrand; subject: string; text: string; button?: string }): string {
  const { brand } = input;
  const name = escapeHtml(brand.name);
  const mark = brand.logoUrl
    ? `<td style="padding-right:10px;vertical-align:middle;"><img src="${escapeHtml(brand.logoUrl)}" width="32" height="32" alt="" style="display:block;border:0;"></td>`
    : "";
  const footer = brand.footer
    .filter((line) => line.trim() !== "")
    .map((line) => escapeHtml(line))
    .join("<br>");
  return [
    `<!doctype html>`,
    `<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(input.subject)}</title></head>`,
    `<body style="margin:0;padding:0;background:${PAGE};">`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${PAGE};"><tr><td align="center" style="padding:24px 12px;">`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;background:#ffffff;border:1px solid ${LINE};border-radius:8px;">`,
    `<tr><td style="padding:20px 28px;border-bottom:1px solid ${LINE};">`,
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>${mark}<td style="vertical-align:middle;font-family:${FONT};font-size:17px;font-weight:700;line-height:1.3;color:${INK};">${name}</td></tr></table>`,
    `</td></tr>`,
    `<tr><td style="padding:24px 28px 8px;font-family:${FONT};font-size:16px;line-height:1.55;color:${BODY};">${bodyHtml(input.text, input.button)}</td></tr>`,
    footer ? `<tr><td style="padding:16px 28px 20px;border-top:1px solid ${LINE};font-family:${FONT};font-size:13px;line-height:1.5;color:${MUTE};">${footer}</td></tr>` : "",
    `</table>`,
    `</td></tr></table>`,
    `</body></html>`,
  ].join("");
}
