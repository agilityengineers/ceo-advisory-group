import { z } from "zod";
import { freePageName, paragraphs, suggestPageName, typedLink } from "@/features/chair-page/rules";
import { INDUSTRY_MAX, MAX_CHOSEN_INDUSTRIES, readIndustries } from "@/features/industries/rules";
import { block, emailAddress, line, phoneNumber, uuid } from "@/features/leads/rules";

/**
 * The Trusted Advisors page's rules: what the page and an advisor's
 * profile hold, what the screens may send, who may see what, and where
 * an introduction request goes.
 *
 * No server imports here on purpose: the screens, the public pages and
 * the tests all read it.
 */

/* ------------------------------------------------------------------ the page */

/** The professions drawn in Page content, as a site starts with them. */
export const STARTING_PROFESSIONS = [
  "Accounting and tax",
  "Business law",
  "Banking and lending",
  "HR and benefits",
  "Marketing",
  "Insurance and risk",
] as const;

export const MAX_PROFESSIONS = 20;
export const PROFESSION_MAX = 60;

/** The design's example disclaimer. The chair can change it. */
export const STARTING_DISCLAIMER = "Trusted Advisors are independent professionals and are responsible for their own services.";

/** The headline drawn as the field's example, used until the chair writes another. */
export const STARTING_HEADLINE = "Professional service leaders our members can turn to.";

export const INTRO_ROUTES = ["both", "chair", "advisor"] as const;
export type IntroRoute = (typeof INTRO_ROUTES)[number];
export const INTRO_ROUTE_LABEL: Record<IntroRoute, string> = {
  both: "The advisor and me",
  chair: "Me only",
  advisor: "The advisor only",
};

export type PageSections = {
  /** "What is a Vistage Trusted Advisor". */
  why: boolean;
  /** "Filter by profession". */
  filter: boolean;
  /** "Request an introduction". */
  intro: boolean;
};

/**
 * The /trusted-advisors page, as a draft or as published. The group it is
 * for, with its public name and its chairs, is the page's group record
 * (`advisor_pages.group_id`), never wording kept here.
 */
export type PageDoc = {
  headline: string;
  intro: string;
  professions: string[];
  sections: PageSections;
  /** "Members only": the whole page needs the private link. */
  membersOnly: boolean;
  introTo: IntroRoute;
  brands: { vistage: boolean; own: boolean };
  disclaimer: string;
};

/** A new page: everything drawn as on, the Vistage brand included (the owner has permission to use it). */
export function startingPage(): PageDoc {
  return {
    headline: "",
    intro: "",
    professions: [...STARTING_PROFESSIONS],
    sections: { why: true, filter: true, intro: true },
    membersOnly: false,
    introTo: "both",
    brands: { vistage: true, own: true },
    disclaimer: STARTING_DISCLAIMER,
  };
}

const text = (value: unknown, max: number): string => (typeof value === "string" ? value.slice(0, max) : "");
const flag = (value: unknown, fallback: boolean): boolean => (typeof value === "boolean" ? value : fallback);
const record = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** A profession as typed: one line, no commas (they separate the list). */
function cleanProfession(value: string): string {
  return value.replace(/,/g, " ").replace(/\s+/g, " ").trim().slice(0, PROFESSION_MAX);
}

/** "Accounting and tax, Business law" as a list, without repeats or empty entries. */
export function professionsFrom(typed: string | string[]): string[] {
  const items = Array.isArray(typed) ? typed : typed.split(",");
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const name = cleanProfession(String(item));
    const key = name.toLowerCase();
    if (!name || seen.has(key)) continue;
    seen.add(key);
    out.push(name);
    if (out.length >= MAX_PROFESSIONS) break;
  }
  return out;
}

/** Reads a stored page, whatever was stored, into the shape the pages expect. */
export function readPage(raw: unknown): PageDoc {
  const doc = record(raw);
  const sections = record(doc.sections);
  const brands = record(doc.brands);
  const starting = startingPage();
  return {
    headline: text(doc.headline, 200),
    intro: text(doc.intro, 1500),
    professions: Array.isArray(doc.professions) ? professionsFrom(doc.professions.map((item) => text(item, PROFESSION_MAX))) : starting.professions,
    sections: { why: flag(sections.why, true), filter: flag(sections.filter, true), intro: flag(sections.intro, true) },
    membersOnly: flag(doc.membersOnly, false),
    introTo: INTRO_ROUTES.find((route) => route === doc.introTo) ?? "both",
    brands: { vistage: flag(brands.vistage, true), own: flag(brands.own, true) },
    disclaimer: typeof doc.disclaimer === "string" ? doc.disclaimer.slice(0, 1000) : starting.disclaimer,
  };
}

/** One change from the Trusted Advisors screen. Each control saves into the draft as it is used. */
export const pageChangeSchema = z.discriminatedUnion("field", [
  z.object({ field: z.literal("headline"), value: line(200) }),
  z.object({ field: z.literal("intro"), value: block(1500) }),
  z.object({ field: z.literal("professions"), value: z.string().max(2000) }),
  z.object({ field: z.literal("disclaimer"), value: block(1000) }),
  z.object({ field: z.literal("section"), key: z.enum(["why", "filter", "intro"]), value: z.boolean() }),
  z.object({ field: z.literal("membersOnly"), value: z.boolean() }),
  z.object({ field: z.literal("introTo"), value: z.enum(INTRO_ROUTES) }),
  z.object({ field: z.literal("brand"), key: z.enum(["vistage", "own"]), value: z.boolean() }),
]);
export type PageChange = z.infer<typeof pageChangeSchema>;

export function applyPageChange(doc: PageDoc, change: PageChange): PageDoc {
  switch (change.field) {
    case "headline":
    case "intro":
    case "disclaimer":
    case "membersOnly":
    case "introTo":
      return { ...doc, [change.field]: change.value };
    case "professions":
      return { ...doc, professions: professionsFrom(change.value) };
    case "section":
      return { ...doc, sections: { ...doc.sections, [change.key]: change.value } };
    case "brand":
      return { ...doc, brands: { ...doc.brands, [change.key]: change.value } };
  }
}

export function samePage(a: PageDoc, b: PageDoc): boolean {
  return JSON.stringify(readPage(a)) === JSON.stringify(readPage(b));
}

/** What must be right before visitors can see the page, besides having a group. */
export function publishProblems(doc: PageDoc): Record<string, string> {
  void doc;
  return {};
}

/* ------------------------------------------------------------------ an advisor's profile */

export const MAX_SERVICES = 12;
export const STARTING_SERVICES = 3;
export const MAX_RESOURCES = 20;

/** "Article" and "Link" are links; the rest are files kept privately, as the speaker pages keep theirs. */
export const RESOURCE_TYPES = ["article", "link", "pdf", "powerpoint", "word", "excel"] as const;
export type ResourceType = (typeof RESOURCE_TYPES)[number];
export const RESOURCE_TYPE_LABEL: Record<ResourceType, string> = {
  article: "Article",
  link: "Link",
  pdf: "PDF",
  powerpoint: "PowerPoint",
  word: "Word",
  excel: "Excel",
};
export const LINK_TYPES = ["article", "link"] as const;

export type Resource = {
  id: string;
  title: string;
  type: ResourceType;
  /** The stored file, for an upload. */
  fileId: string | null;
  /** The address, for a link. */
  url: string;
};

export type AdvisorVideo = {
  provider: "youtube" | "vimeo";
  videoId: string;
  hash?: string;
  title: string;
  channel: string;
  thumbnail: string;
};

export type Photo = { fileId: string; url: string };

export type Contact = { email: string; phone: string; booking: string; website: string; linkedin: string };
export const CONTACT_FIELDS = ["email", "phone", "booking", "website", "linkedin"] as const;
export type ContactField = (typeof CONTACT_FIELDS)[number];
export const CONTACT_LABEL: Record<ContactField, string> = {
  email: "Email",
  phone: "Phone",
  booking: "Booking link",
  website: "Website",
  linkedin: "LinkedIn",
};

/**
 * What a visitor sees in place of private contact details. Fixed text,
 * the same for every advisor: the real details are never sent.
 */
export const MASKED: Record<ContactField, string> = {
  email: "a•••••••@••••••••.com",
  phone: "(•••) •••-••••",
  booking: "••••••••••••••••",
  website: "••••••••••••",
  linkedin: "••••••••••••••••",
};

/** One advisor's profile, as visitors see it or as it waits for the chair. */
export type AdvisorDoc = {
  name: string;
  title: string;
  firm: string;
  profession: string;
  photo: Photo | null;
  /** "One line on who you help". */
  line: string;
  about: string;
  services: string[];
  referral: { kind: string; size: string; situation: string };
  /** The industries the advisor serves, from the platform's industry list. */
  industries: string[];
  contact: Contact;
  video: AdvisorVideo | null;
  resources: Resource[];
  /** "A word from a member". Not drawn on the advisor's screen; see AdvisorForm. */
  quote: { text: string; by: string };
};

export function startingProfile(name: string, profession: string): AdvisorDoc {
  return {
    name,
    title: "",
    firm: "",
    profession,
    photo: null,
    line: "",
    about: "",
    services: [],
    referral: { kind: "", size: "", situation: "" },
    industries: [],
    contact: { email: "", phone: "", booking: "", website: "", linkedin: "" },
    video: null,
    resources: [],
    quote: { text: "", by: "" },
  };
}

const PART_ID = /^[a-z0-9]{6,32}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A short id for a resource, unique within one profile. */
export function newPartId(): string {
  const bytes = new Uint8Array(9);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => (byte % 36).toString(36)).join("");
}

function readPhoto(value: unknown): Photo | null {
  const raw = record(value);
  const fileId = text(raw.fileId, 36);
  return UUID.test(fileId) ? { fileId, url: text(raw.url, 300) } : null;
}

export function readResource(value: unknown): Resource | null {
  const raw = record(value);
  const id = text(raw.id, 32);
  if (!PART_ID.test(id)) return null;
  const type = RESOURCE_TYPES.find((candidate) => candidate === raw.type) ?? "link";
  const isLink = type === "article" || type === "link";
  const fileId = text(raw.fileId, 36);
  const url = text(raw.url, 2000);
  if (isLink ? !/^https?:\/\//i.test(url) : !UUID.test(fileId)) return null;
  return { id, title: text(raw.title, 200) || (isLink ? "Link" : "Resource"), type, fileId: isLink ? null : fileId, url: isLink ? url : "" };
}

function readVideo(value: unknown): AdvisorVideo | null {
  const raw = record(value);
  const provider = raw.provider === "youtube" || raw.provider === "vimeo" ? raw.provider : null;
  const videoId = text(raw.videoId, 40);
  if (!provider || !/^[A-Za-z0-9_-]{5,20}$/.test(videoId)) return null;
  const hash = text(raw.hash, 20);
  return {
    provider,
    videoId,
    ...(hash && /^[0-9a-f]{6,20}$/.test(hash) ? { hash } : {}),
    title: text(raw.title, 300),
    channel: text(raw.channel, 200),
    thumbnail: text(raw.thumbnail, 300),
  };
}

function unique<T extends { id: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter((item) => (seen.has(item.id) ? false : (seen.add(item.id), true)));
}

/** Reads a stored profile, whatever was stored, into the shape the pages expect. */
export function readProfile(raw: unknown): AdvisorDoc {
  const doc = record(raw);
  const referral = record(doc.referral);
  const contact = record(doc.contact);
  const quote = record(doc.quote);
  return {
    name: text(doc.name, 160),
    title: text(doc.title, 160),
    firm: text(doc.firm, 160),
    profession: text(doc.profession, PROFESSION_MAX),
    photo: readPhoto(doc.photo),
    line: text(doc.line, 300),
    about: text(doc.about, 6000),
    services: list(doc.services)
      .slice(0, MAX_SERVICES)
      .map((item) => text(item, 200))
      .filter(Boolean),
    referral: { kind: text(referral.kind, 200), size: text(referral.size, 200), situation: text(referral.situation, 300) },
    industries: readIndustries(doc.industries),
    contact: {
      email: text(contact.email, 254),
      phone: text(contact.phone, 40),
      booking: text(contact.booking, 500),
      website: text(contact.website, 500),
      linkedin: text(contact.linkedin, 500),
    },
    video: readVideo(doc.video),
    resources: unique(
      list(doc.resources)
        .slice(0, MAX_RESOURCES)
        .flatMap((item) => readResource(item) ?? []),
    ),
    quote: { text: text(quote.text, 600), by: text(quote.by, 200) },
  };
}

export function sameProfile(a: AdvisorDoc, b: AdvisorDoc): boolean {
  return JSON.stringify(readProfile(a)) === JSON.stringify(readProfile(b));
}

/* ------------------------------------------------------------------ what the profile form sends */

const partId = z.string().regex(PART_ID);
const resourceLink = typedLink.refine((value) => value !== "", "Enter the link, starting with https://");

export const profileSchema = z.object({
  name: line(160).pipe(z.string().min(1, "Enter your name.")),
  title: line(160),
  firm: line(160),
  profession: line(PROFESSION_MAX),
  photoFileId: z.union([uuid, z.null()]),
  line: line(300),
  about: block(6000),
  services: z.array(line(200)).max(MAX_SERVICES, `You can list up to ${MAX_SERVICES} services.`),
  referral: z.object({ kind: line(200), size: line(200), situation: line(300) }),
  industries: z.array(line(INDUSTRY_MAX)).max(MAX_CHOSEN_INDUSTRIES, `Choose ${MAX_CHOSEN_INDUSTRIES} industries or fewer.`).optional(),
  contact: z.object({
    email: z.union([z.literal(""), emailAddress]),
    phone: z.union([z.literal(""), phoneNumber]),
    booking: typedLink,
    website: typedLink,
    linkedin: typedLink,
  }),
  videoLink: z.string().trim().max(2000),
  resources: z
    .array(
      z.discriminatedUnion("kind", [
        z.object({ kind: z.literal("file"), id: partId, title: line(200), fileId: uuid }),
        z.object({ kind: z.literal("link"), id: partId, title: line(200), url: resourceLink, type: z.enum(LINK_TYPES) }),
      ]),
    )
    .max(MAX_RESOURCES, `You can add up to ${MAX_RESOURCES} articles and resources.`),
  quote: z.object({ text: block(600), by: line(200) }),
});
export type ProfileInput = z.infer<typeof profileSchema>;
export type ProfileResourceInput = ProfileInput["resources"][number];

/** What the form starts from, made from a stored profile. */
export function inputFromProfile(doc: AdvisorDoc, videoLink: string): ProfileInput {
  return {
    name: doc.name,
    title: doc.title,
    firm: doc.firm,
    profession: doc.profession,
    photoFileId: doc.photo?.fileId ?? null,
    line: doc.line,
    about: doc.about,
    services: [...doc.services],
    referral: { ...doc.referral },
    industries: [...doc.industries],
    contact: { ...doc.contact },
    videoLink,
    resources: doc.resources.map((resource) =>
      resource.type === "article" || resource.type === "link"
        ? { kind: "link" as const, id: resource.id, title: resource.title, url: resource.url, type: resource.type }
        : { kind: "file" as const, id: resource.id, title: resource.title, fileId: resource.fileId ?? "" },
    ),
    quote: { ...doc.quote },
  };
}

/** The type a stored file is listed as. */
export function resourceTypeFor(contentType: string): ResourceType {
  if (contentType.includes("presentationml")) return "powerpoint";
  if (contentType.includes("wordprocessingml")) return "word";
  if (contentType.includes("spreadsheetml")) return "excel";
  return "pdf";
}

/** A title from a file's name: "Q3 plan.pdf" becomes "Q3 plan". */
export function titleFromFilename(filename: string): string {
  return (
    filename
      .replace(/\.[a-z0-9]{1,5}$/i, "")
      .replace(/[-_]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 200) || "Resource"
  );
}

/** The parts of a profile, as the chair reviews an advisor's changes. */
const PROFILE_PARTS: { label: string; pick: (doc: AdvisorDoc) => unknown }[] = [
  { label: "Name", pick: (doc) => doc.name },
  { label: "Title", pick: (doc) => doc.title },
  { label: "Firm", pick: (doc) => doc.firm },
  { label: "Profession", pick: (doc) => doc.profession },
  { label: "Photo", pick: (doc) => doc.photo?.fileId ?? null },
  { label: "One line on who they help", pick: (doc) => doc.line },
  { label: "About them and their firm", pick: (doc) => doc.about },
  { label: "Services", pick: (doc) => doc.services },
  { label: "A good referral", pick: (doc) => doc.referral },
  { label: "Industries served", pick: (doc) => doc.industries },
  { label: "Contact details", pick: (doc) => doc.contact },
  { label: "Video", pick: (doc) => (doc.video ? [doc.video.provider, doc.video.videoId, doc.video.hash ?? ""] : null) },
  { label: "Articles and resources", pick: (doc) => doc.resources },
  { label: "A word from a member", pick: (doc) => doc.quote },
];

/** Which parts of the profile the waiting changes would change. */
export function changedParts(live: AdvisorDoc, pending: AdvisorDoc): string[] {
  return PROFILE_PARTS.filter((part) => JSON.stringify(part.pick(live)) !== JSON.stringify(part.pick(pending))).map((part) => part.label);
}

/* ------------------------------------------------------------------ who sees what */

export type AdvisorStatus = "review" | "signed_in" | "invited";
export const STATUS_LABEL: Record<AdvisorStatus, string> = {
  review: "Changes to review",
  signed_in: "Signed in",
  invited: "Invited",
};

export function advisorStatus(input: { hasPending: boolean; signedIn: boolean }): AdvisorStatus {
  if (input.hasPending) return "review";
  return input.signedIn ? "signed_in" : "invited";
}

/** A members-only page or advisor needs the private link's key. */
export function keyMatches(given: string | null | undefined, key: string): boolean {
  return Boolean(given) && given === key;
}

/** Whether a visitor sees one advisor: the page must be open to them, and so must the advisor. */
export function advisorVisible(input: { pageMembersOnly: boolean; advisorMembersOnly: boolean; member: boolean }): boolean {
  if (input.member) return true;
  return !input.pageMembersOnly && !input.advisorMembersOnly;
}

export type PublicContact =
  | { kind: "shown"; email: string; phone: string; booking: string; website: string; linkedin: string }
  | { kind: "private"; rows: { field: ContactField; label: string; masked: string }[] };

/**
 * The contact details a visitor gets. Private details are replaced
 * here, on the server, by the fixed placeholder text: nothing of the real
 * value leaves the server.
 */
export function publicContact(contact: Contact, shown: boolean): PublicContact {
  if (!shown) {
    return { kind: "private", rows: CONTACT_FIELDS.map((field) => ({ field, label: CONTACT_LABEL[field], masked: MASKED[field] })) };
  }
  return {
    kind: "shown",
    email: contact.email,
    phone: contact.phone,
    booking: webOnly(contact.booking),
    website: webOnly(contact.website),
    linkedin: webOnly(contact.linkedin),
  };
}

/** A link is only ever printed if it is a web link. */
export function webOnly(raw: string): string {
  try {
    const url = new URL(raw.trim());
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : "";
  } catch {
    return "";
  }
}

/** "www.example.com/path" for a link's label: no scheme, no trailing slash. */
export function linkText(url: string): string {
  return url.replace(/^https?:\/\//i, "").replace(/\/$/, "");
}

/* ------------------------------------------------------------------ introductions */

/** Who gets one introduction request. With no advisor chosen, it goes to the chairs whatever the setting. */
export function introRecipients(route: IntroRoute, advisorChosen: boolean): { advisor: boolean; chairs: boolean } {
  if (!advisorChosen) return { advisor: false, chairs: true };
  return { advisor: route !== "chair", chairs: route !== "advisor" };
}

/** "Your request goes to the advisor and to Clarence Williams.", as the setting decides. */
export function introNote(route: IntroRoute, hostNames: string, where: "page" | "profile"): string {
  if (route === "chair") return `Your request goes to ${hostNames}.`;
  if (route === "advisor") {
    return where === "profile" ? "Your request goes to the advisor." : `Your request goes to the advisor you choose, or to ${hostNames} if you are not sure.`;
  }
  return `Your request goes to the advisor and to ${hostNames}.`;
}

/** "Your Vistage group", as drawn. */
export const VISTAGE_GROUPS = ["Chief Executive", "Small Business", "Key Executive", "Another group", "Not a member"] as const;

/** The value of "Not sure, please suggest one". */
export const NO_ADVISOR = "";

const needed = (max: number, message: string) => line(max).pipe(z.string().min(1, message));

export const introSchema = z.object({
  name: needed(160, "Enter your full name."),
  email: z.string().min(1, "Enter your email address.").pipe(emailAddress),
  company: line(160),
  group: z.union([z.literal(""), z.enum(VISTAGE_GROUPS)], "Choose your Vistage group, or leave it as Select one."),
  advisor: z.string().max(60),
  need: block(3000).pipe(z.string().min(1, "Say a sentence or two about what you need help with.")),
});
export type IntroRequest = z.infer<typeof introSchema>;

/* ------------------------------------------------------------------ addresses */

export const ADVISORS_PATH = "/trusted-advisors";

export function advisorPath(slug: string, key?: string | null): string {
  return `${ADVISORS_PATH}/${slug}${key ? `?key=${encodeURIComponent(key)}` : ""}`;
}

export function pagePath(options: { key?: string | null; profession?: string | null } = {}): string {
  const query = new URLSearchParams();
  if (options.profession) query.set("profession", options.profession);
  if (options.key) query.set("key", options.key);
  const search = query.toString();
  return `${ADVISORS_PATH}${search ? `?${search}` : ""}`;
}

/** A resource's own address. On a members-only page or profile it also needs the key. */
export function resourcePath(slug: string, resourceId: string, key?: string | null): string {
  return `${ADVISORS_PATH}/${slug}/resources/${resourceId}${key ? `?key=${encodeURIComponent(key)}` : ""}`;
}

/** A free page name for a new advisor, from their name. */
export function advisorSlug(name: string, taken: ReadonlySet<string>): string {
  return freePageName(suggestPageName(name) || "advisor", taken);
}

export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? "";
}

/** "Title, firm", leaving out what is empty. */
export function titleAndFirm(doc: Pick<AdvisorDoc, "title" | "firm">): string {
  return [doc.title, doc.firm].map((part) => part.trim()).filter(Boolean).join(", ");
}

/** "Ann Lee", "Ann Lee or Ben Ray", "Ann Lee, Ben Ray or Cy Day". */
export function joinNames(names: string[], word: "and" | "or"): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} ${word} ${names[names.length - 1]}`;
}

export { paragraphs };

/**
 * How the page names its group. Only the group's public name is ever
 * printed; until the chair gives one, the page speaks of "our" group.
 * `pill` heads the page, `memberOf` follows "a member of".
 */
export function groupWords(group: { name: string; named: boolean } | null, kind: string): { pill: string; memberOf: string; title: string } {
  if (group?.named) return { pill: `${group.name} · ${kind}`, memberOf: `${group.name}, the ${kind}`, title: group.name };
  return { pill: kind.charAt(0).toUpperCase() + kind.slice(1), memberOf: `our ${kind}`, title: `Our ${kind}` };
}
