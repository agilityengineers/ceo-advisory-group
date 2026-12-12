import { z } from "zod";

/**
 * The rules of an add-on, kept apart from the database so they can be
 * tested on their own. An add-on is listed only: there is no pricing or
 * billing in the platform, and each is sold outside it.
 */

export const AUDIENCES = ["joined", "feedback"] as const;
export type AddOnAudience = (typeof AUDIENCES)[number];

/** As the "Who sees" select words them. */
export const AUDIENCE_LABEL: Record<AddOnAudience, string> = {
  joined: "Every chair who has joined",
  feedback: "Chairs who gave feedback",
};

/**
 * Whether a site's Add-ons page lists an add-on. "Every chair who has
 * joined" is every chair site; "Chairs who gave feedback" is a site one
 * of whose chairs is at the Gave feedback stage of Chair outreach.
 */
export function addOnShown(addOn: { promoted: boolean; audience: AddOnAudience }, siteGaveFeedback: boolean): boolean {
  if (!addOn.promoted) return false;
  return addOn.audience === "joined" || siteGaveFeedback;
}

/** "authority-desk.com" for "https://www.authority-desk.com/about". */
export function linkHost(link: string): string {
  try {
    return new URL(link).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

/** The picture's description, as drawn: "The Premium Leads website". */
export function pictureAlt(name: string): string {
  return /^the\s/i.test(name) ? `${name} website` : `The ${name} website`;
}

export const LINK_PROBLEM = "Enter the add-on's full web address, starting with https://";

/** An add-on's link: a plain https address, nothing else. Null when it is not one. */
export function cleanAddOnLink(raw: string): string | null {
  const typed = raw.trim();
  if (!typed || typed.length > 500) return null;
  let parsed: URL;
  try {
    parsed = new URL(typed);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password) return null;
  if (!parsed.hostname.includes(".")) return null;
  return parsed.toString();
}

export const addOnSchema = z.object({
  name: z.string().trim().min(1, "Enter the add-on's name.").max(80, "Keep the name to 80 characters or fewer."),
  description: z
    .string()
    .trim()
    .min(1, "Enter a short description.")
    .max(300, "Keep the description to 300 characters or fewer."),
  link: z
    .string()
    .trim()
    .transform((value, context) => {
      const clean = cleanAddOnLink(value);
      if (!clean) {
        context.addIssue({ code: "custom", message: LINK_PROBLEM });
        return z.NEVER;
      }
      return clean;
    }),
});

export type AddOnInput = z.infer<typeof addOnSchema>;

/** One add-on as a chair's Add-ons page shows it. Nothing else about it leaves the server. */
export type AddOnCard = {
  id: string;
  name: string;
  description: string;
  link: string;
  host: string;
  logoUrl: string | null;
  pictureUrl: string | null;
};
