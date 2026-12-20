import "server-only";
import { randomBytes } from "node:crypto";
import { and, asc, eq, inArray, ne } from "drizzle-orm";
import { findVideo, keepVideoPicture, UNREADABLE_VIDEO, type FoundVideo } from "@/features/front-page/video-lookup";
import { parseVideoInput, watchUrl } from "@/features/front-page/videos";
import { recordAudit } from "@/server/audit";
import { schema, siteDb, type SiteTx } from "@/server/db/client";
import { publicFilePath, saveUpload, UploadError, type FileRecord } from "@/server/files";
import { superAdminEmails } from "@/server/env";
import { sendEmail } from "@/server/services/email";
import { primaryAddress, type SiteRecord } from "@/server/tenancy/sites";
import {
  advisorStatus,
  advisorVisible,
  applyPageChange,
  changedParts,
  firstName,
  inputFromProfile,
  keyMatches,
  professionsFrom,
  publicContact,
  publishProblems,
  readPage,
  readProfile,
  resourcePath,
  resourceTypeFor,
  RESOURCE_TYPE_LABEL,
  samePage,
  startingPage,
  titleAndFirm,
  titleFromFilename,
  type AdvisorDoc,
  type AdvisorStatus,
  type AdvisorVideo,
  type PageChange,
  type PageDoc,
  type Photo,
  type ProfileInput,
  type PublicContact,
  type Resource,
} from "./rules";

/**
 * The Trusted Advisors page and its advisors, as the chair works on them
 * and as visitors see them.
 *
 * Everything here goes through the site's own door. The advisor's own
 * screen uses its narrower door instead (self.ts); the profile-building
 * below is shared by both, and checks every file it is given against what
 * the door lets it see.
 */

export class AdvisorError extends Error {
  readonly fields: Record<string, string>;
  constructor(message: string, fields: Record<string, string> = {}) {
    super(message);
    this.name = "AdvisorError";
    this.fields = fields;
  }
}

type PageRow = typeof schema.advisorPages.$inferSelect;
type AdvisorRow = typeof schema.advisors.$inferSelect;

const GONE = "That advisor is no longer on your page.";
const NOT_SAVED = "Nothing was saved yet. Check the fields marked below.";

/** A long random value for the members' private link. */
export function newKey(): string {
  return randomBytes(24).toString("base64url");
}

/* ------------------------------------------------------------------ the page */

/**
 * The site's page row, made the first time it is needed. The group's
 * name starts as the one the chair gave when they asked to be verified.
 */
export async function ensurePage(tx: SiteTx, siteId: string): Promise<PageRow> {
  const found = (await tx.select().from(schema.advisorPages).limit(1))[0];
  if (found) return found;
  const asked = (await tx.select({ groupName: schema.taVerifications.groupName }).from(schema.taVerifications).limit(1))[0];
  await tx
    .insert(schema.advisorPages)
    .values({ siteId, draft: startingPage(asked?.groupName ?? ""), membersKey: newKey() })
    .onConflictDoNothing();
  return (await tx.select().from(schema.advisorPages).limit(1))[0];
}

export type AdvisorListItem = {
  id: string;
  slug: string;
  name: string;
  /** "Title, firm · Profession", leaving out what is empty. */
  line: string;
  contactShown: boolean;
  membersOnly: boolean;
  status: AdvisorStatus;
};

export type Verification = { status: "none" | "requested" | "verified"; groupName: string; requestedAt: Date | null; verifiedAt: Date | null };

export type AdvisorsSetup = {
  verification: Verification;
  draft: PageDoc;
  isPublished: boolean;
  /** The draft differs from what visitors see. */
  hasChanges: boolean;
  membersKey: string;
  advisorsChoose: boolean;
  reviewChanges: boolean;
  advisors: AdvisorListItem[];
};

function listLine(doc: AdvisorDoc): string {
  return [titleAndFirm(doc), doc.profession].filter(Boolean).join(" · ");
}

async function readVerification(tx: SiteTx): Promise<Verification> {
  const row = (await tx.select().from(schema.taVerifications).limit(1))[0];
  return {
    status: row?.status ?? "none",
    groupName: row?.groupName ?? "",
    requestedAt: row?.requestedAt ?? null,
    verifiedAt: row?.verifiedAt ?? null,
  };
}

/** Everything the chair's Trusted Advisors screen shows. */
export async function loadSetup(siteId: string): Promise<AdvisorsSetup> {
  return siteDb(siteId, async (tx) => {
    const verification = await readVerification(tx);
    const page = verification.status === "verified" ? await ensurePage(tx, siteId) : ((await tx.select().from(schema.advisorPages).limit(1))[0] ?? null);
    const rows = await tx.select().from(schema.advisors).orderBy(asc(schema.advisors.sort), asc(schema.advisors.createdAt));
    const draft = page ? readPage(page.draft) : startingPage(verification.groupName);
    return {
      verification,
      draft,
      isPublished: Boolean(page?.published),
      hasChanges: !page?.published || !samePage(draft, readPage(page.published)),
      membersKey: page?.membersKey ?? "",
      advisorsChoose: page?.advisorsChoose ?? true,
      reviewChanges: page?.reviewChanges ?? true,
      advisors: rows.map((row) => {
        const doc = readProfile(row.profile);
        return {
          id: row.id,
          slug: row.slug,
          name: doc.name || row.email,
          line: listLine(doc),
          contactShown: row.contactShown,
          membersOnly: row.membersOnly,
          status: advisorStatus({ hasPending: row.pending !== null, signedIn: row.memberId !== null }),
        };
      }),
    };
  });
}

/** "Ask to be verified": the group's name, and the request, for the super admin to see. */
export async function askToBeVerified(input: { siteId: string; groupName: string; actorUserId: string }): Promise<void> {
  await siteDb(input.siteId, async (tx) => {
    const current = await readVerification(tx);
    if (current.status === "verified") throw new AdvisorError("Your Trusted Advisor group is already verified.");
    const now = new Date();
    await tx
      .insert(schema.taVerifications)
      .values({ siteId: input.siteId, groupName: input.groupName, status: "requested", requestedAt: now, requestedByUserId: input.actorUserId })
      .onConflictDoUpdate({
        target: schema.taVerifications.siteId,
        set: { groupName: input.groupName, status: "requested", requestedAt: now, requestedByUserId: input.actorUserId },
      });
    await recordAudit(
      { siteId: input.siteId, actorUserId: input.actorUserId, action: "trusted_advisors.verification_requested", targetType: "site", targetId: input.siteId, metadata: { groupName: input.groupName } },
      tx,
    );
  });
}

/**
 * "Ask to be verified", with the email to the super admin. It is the
 * platform's own message, so it goes from the platform's address.
 */
export async function requestVerification(input: {
  site: Pick<SiteRecord, "id" | "slug" | "name">;
  viewer: { userId: string; name: string; email: string };
  groupName: string;
}): Promise<string[]> {
  const { site, viewer, groupName } = input;
  await askToBeVerified({ siteId: site.id, groupName, actorUserId: viewer.userId });
  const address = await primaryAddress(site);
  const recipients = superAdminEmails();
  for (const to of recipients) {
    await sendEmail({
      siteId: site.id,
      kind: "trusted_advisors.verification_requested",
      to,
      sender: "noreply",
      subject: `Trusted Advisor group to verify: ${site.name}`,
      text: [
        `${viewer.name} asked for the Trusted Advisors page on ${address}.`,
        "",
        `Site: ${site.name} (${address})`,
        `Asked by: ${viewer.name} (${viewer.email})`,
        `Trusted Advisor group: ${groupName}`,
        "",
        "Confirm with Vistage that this group is assigned to them, then mark it verified on All chair sites.",
      ].join("\n"),
    });
  }
  return recipients;
}

/** One control on the screen: saved into the draft. Visitors see it once the chair publishes. */
export async function changePage(input: { siteId: string; change: PageChange; actorUserId: string }): Promise<PageDoc> {
  return siteDb(input.siteId, async (tx) => {
    const row = await ensurePage(tx, input.siteId);
    const draft = applyPageChange(readPage(row.draft), input.change);
    await tx.update(schema.advisorPages).set({ draft, updatedAt: new Date() }).where(eq(schema.advisorPages.siteId, input.siteId));
    return draft;
  });
}

/** "Publish": the draft becomes what visitors see. */
export async function publishPage(input: { siteId: string; actorUserId: string }): Promise<void> {
  await siteDb(input.siteId, async (tx) => {
    const row = await ensurePage(tx, input.siteId);
    const draft = readPage(row.draft);
    const errors = publishProblems(draft);
    if (Object.keys(errors).length > 0) throw new AdvisorError("Not published yet. Check the fields marked below.", errors);
    const now = new Date();
    await tx
      .update(schema.advisorPages)
      .set({ published: draft, publishedAt: now, publishedByUserId: input.actorUserId, updatedAt: now })
      .where(eq(schema.advisorPages.siteId, input.siteId));
    await recordAudit({ siteId: input.siteId, actorUserId: input.actorUserId, action: "trusted_advisors.published", targetType: "site", targetId: input.siteId }, tx);
  });
}

/** The two rules in "What an advisor can do". They apply at once: they are not page content. */
export async function setRule(input: { siteId: string; rule: "advisorsChoose" | "reviewChanges"; on: boolean; actorUserId: string }): Promise<void> {
  await siteDb(input.siteId, async (tx) => {
    await ensurePage(tx, input.siteId);
    await tx
      .update(schema.advisorPages)
      .set({ [input.rule]: input.on, updatedAt: new Date() })
      .where(eq(schema.advisorPages.siteId, input.siteId));
    await recordAudit(
      { siteId: input.siteId, actorUserId: input.actorUserId, action: "trusted_advisors.rule_changed", targetType: "site", targetId: input.siteId, metadata: { rule: input.rule, on: input.on } },
      tx,
    );
  });
}

/** A new private link for members. The old one stops working at once. */
export async function newMembersKey(input: { siteId: string; actorUserId: string }): Promise<string> {
  return siteDb(input.siteId, async (tx) => {
    await ensurePage(tx, input.siteId);
    const key = newKey();
    await tx.update(schema.advisorPages).set({ membersKey: key, updatedAt: new Date() }).where(eq(schema.advisorPages.siteId, input.siteId));
    await recordAudit({ siteId: input.siteId, actorUserId: input.actorUserId, action: "trusted_advisors.key_changed", targetType: "site", targetId: input.siteId }, tx);
    return key;
  });
}

/** Adds a profession to the list the screens offer, when it is new. */
export async function addProfession(tx: SiteTx, siteId: string, profession: string): Promise<void> {
  const row = await ensurePage(tx, siteId);
  const draft = readPage(row.draft);
  const professions = professionsFrom([...draft.professions, profession]);
  if (professions.length === draft.professions.length) return;
  await tx.update(schema.advisorPages).set({ draft: { ...draft, professions }, updatedAt: new Date() }).where(eq(schema.advisorPages.siteId, siteId));
}

/* ------------------------------------------------------------------ the advisors table */

async function findAdvisor(tx: SiteTx, id: string): Promise<AdvisorRow> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new AdvisorError(GONE);
  const row = (await tx.select().from(schema.advisors).where(eq(schema.advisors.id, id)).limit(1))[0];
  if (!row) throw new AdvisorError(GONE);
  return row;
}

/** "Contact details: Shown / Private" in the chair's table. */
export async function setContactShown(input: { siteId: string; id: string; shown: boolean; actorUserId: string }): Promise<void> {
  await siteDb(input.siteId, async (tx) => {
    const row = await findAdvisor(tx, input.id);
    await tx.update(schema.advisors).set({ contactShown: input.shown, updatedAt: new Date() }).where(eq(schema.advisors.id, row.id));
    await recordAudit(
      { siteId: input.siteId, actorUserId: input.actorUserId, action: "advisor.contact_switched", targetType: "advisor", targetId: row.id, metadata: { shown: input.shown, by: "chair" } },
      tx,
    );
  });
}

/** "Who can see: Everyone / Members only" in the chair's table. */
export async function setAdvisorMembersOnly(input: { siteId: string; id: string; membersOnly: boolean; actorUserId: string }): Promise<void> {
  await siteDb(input.siteId, async (tx) => {
    const row = await findAdvisor(tx, input.id);
    await tx.update(schema.advisors).set({ membersOnly: input.membersOnly, updatedAt: new Date() }).where(eq(schema.advisors.id, row.id));
    await recordAudit(
      { siteId: input.siteId, actorUserId: input.actorUserId, action: "advisor.visibility_changed", targetType: "advisor", targetId: row.id, metadata: { membersOnly: input.membersOnly } },
      tx,
    );
  });
}

/**
 * Removes an advisor: their page comes down and their sign-in to this
 * site ends. People who asked for an introduction to them stay on the
 * board. Returns the sign-up ticket to cancel, if the invitation was never used.
 */
export async function removeAdvisor(input: { siteId: string; id: string; actorUserId: string }): Promise<{ clerkInvitationId: string | null }> {
  return siteDb(input.siteId, async (tx) => {
    const row = await findAdvisor(tx, input.id);
    let clerkInvitationId: string | null = null;
    if (row.memberId) {
      await tx
        .update(schema.siteMembers)
        .set({ status: "removed", removedAt: new Date() })
        .where(and(eq(schema.siteMembers.id, row.memberId), eq(schema.siteMembers.role, "advisor")));
    }
    if (row.invitationId) {
      const revoked = await tx
        .update(schema.invitations)
        .set({ status: "revoked" })
        .where(and(eq(schema.invitations.id, row.invitationId), eq(schema.invitations.status, "pending")))
        .returning({ clerkInvitationId: schema.invitations.clerkInvitationId });
      clerkInvitationId = revoked[0]?.clerkInvitationId ?? null;
    }
    await tx.delete(schema.advisors).where(eq(schema.advisors.id, row.id));
    await recordAudit(
      { siteId: input.siteId, actorUserId: input.actorUserId, action: "advisor.removed", targetType: "advisor", targetId: row.id, metadata: { email: row.email, slug: row.slug } },
      tx,
    );
    return { clerkInvitationId };
  });
}

/* ------------------------------------------------------------------ building a profile */

/** Files the profile names that this door can see. */
async function visibleFiles(tx: SiteTx, ids: string[]): Promise<Map<string, FileRecord>> {
  if (ids.length === 0) return new Map();
  const rows = await tx.select().from(schema.files).where(inArray(schema.files.id, [...new Set(ids)]));
  return new Map(rows.map((row) => [row.id, row]));
}

/** The video site is asked before the row is locked for the save, and only for a video that changed. */
export async function lookUpVideo(link: string, current: AdvisorVideo | null): Promise<FoundVideo | null> {
  const trimmed = link.trim();
  if (!trimmed) return null;
  const parsed = parseVideoInput(trimmed);
  if (!parsed) throw new AdvisorError(NOT_SAVED, { videoLink: UNREADABLE_VIDEO });
  if (current && current.provider === parsed.provider && current.videoId === parsed.videoId && (current.hash ?? "") === (parsed.hash ?? "")) return null;
  return findVideo(trimmed);
}

/**
 * Turns what the form sent into a profile. A file must be one the door
 * can see, of the right kind; a file the profile already had is kept as
 * it was, even when this door cannot read it (a photo the chair uploaded
 * for an advisor, say).
 */
export async function buildProfile(
  tx: SiteTx,
  input: { siteId: string; userId: string; values: ProfileInput; before: AdvisorDoc[]; found: FoundVideo | null },
): Promise<AdvisorDoc> {
  const { values, before } = input;
  const known = new Map<string, { photo?: Photo; resource?: Resource }>();
  for (const doc of before) {
    if (doc.photo) known.set(doc.photo.fileId, { ...known.get(doc.photo.fileId), photo: doc.photo });
    for (const resource of doc.resources) if (resource.fileId) known.set(resource.fileId, { ...known.get(resource.fileId), resource });
  }
  const files = await visibleFiles(tx, [
    ...(values.photoFileId ? [values.photoFileId] : []),
    ...values.resources.flatMap((resource) => (resource.kind === "file" ? [resource.fileId] : [])),
  ]);

  let photo: Photo | null = null;
  if (values.photoFileId) {
    const file = files.get(values.photoFileId);
    if (file && file.purpose === "profile_photo" && file.visibility === "public") photo = { fileId: file.id, url: publicFilePath(file) };
    else photo = known.get(values.photoFileId)?.photo ?? null;
  }

  const resources: Resource[] = values.resources.flatMap((resource): Resource[] => {
    if (resource.kind === "link") return [{ id: resource.id, title: resource.title || "Link", type: resource.type, fileId: null, url: resource.url }];
    const file = files.get(resource.fileId);
    if (file && file.purpose === "resource" && file.visibility === "private") {
      return [{ id: resource.id, title: resource.title || titleFromFilename(file.filename), type: resourceTypeFor(file.contentType), fileId: file.id, url: "" }];
    }
    const kept = known.get(resource.fileId)?.resource;
    return kept ? [{ ...kept, id: resource.id, title: resource.title || kept.title }] : [];
  });

  let video: AdvisorVideo | null = null;
  if (values.videoLink.trim()) {
    if (input.found) {
      const thumbnail = await keepVideoPicture(tx, { siteId: input.siteId, userId: input.userId, video: input.found });
      video = {
        provider: input.found.provider,
        videoId: input.found.videoId,
        ...(input.found.hash ? { hash: input.found.hash } : {}),
        title: input.found.title,
        channel: input.found.channel,
        thumbnail,
      };
    } else {
      // The same video as before: keep what was looked up then.
      const parsed = parseVideoInput(values.videoLink);
      video = before.map((doc) => doc.video).find((candidate) => candidate && parsed && candidate.provider === parsed.provider && candidate.videoId === parsed.videoId) ?? null;
    }
  }

  return readProfile({
    name: values.name,
    title: values.title,
    firm: values.firm,
    profession: values.profession,
    photo,
    line: values.line,
    about: values.about,
    services: values.services.filter(Boolean),
    referral: values.referral,
    industries: values.industries ?? [],
    contact: values.contact,
    video,
    resources,
    quote: values.quote,
  } satisfies AdvisorDoc);
}

/** The link the form shows for a stored video. */
export function videoLinkOf(doc: AdvisorDoc): string {
  return doc.video ? watchUrl(doc.video) : "";
}

/* ------------------------------------------------------------------ the chair edits one advisor */

export type AdvisorForChair = {
  id: string;
  slug: string;
  email: string;
  status: AdvisorStatus;
  contactShown: boolean;
  membersOnly: boolean;
  live: AdvisorDoc;
  start: ProfileInput;
  /** What the advisor sent, waiting for the chair. */
  pending: { parts: string[]; at: Date | null } | null;
  /** The type of each file resource, by id, for the table. */
  resourceTypes: Record<string, string>;
  photoUrl: string | null;
};

export async function loadAdvisorForChair(siteId: string, id: string): Promise<AdvisorForChair | null> {
  return siteDb(siteId, async (tx) => {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
    const row = (await tx.select().from(schema.advisors).where(eq(schema.advisors.id, id)).limit(1))[0];
    if (!row) return null;
    const live = readProfile(row.profile);
    const pending = row.pending ? readProfile(row.pending) : null;
    return {
      id: row.id,
      slug: row.slug,
      email: row.email,
      status: advisorStatus({ hasPending: pending !== null, signedIn: row.memberId !== null }),
      contactShown: row.contactShown,
      membersOnly: row.membersOnly,
      live,
      start: inputFromProfile(live, videoLinkOf(live)),
      pending: pending ? { parts: changedParts(live, pending), at: row.pendingAt } : null,
      resourceTypes: Object.fromEntries(live.resources.map((resource) => [resource.id, RESOURCE_TYPE_LABEL[resource.type]])),
      photoUrl: live.photo?.url ?? null,
    };
  });
}

/** The chair's Save on one advisor: live at once. What the advisor sent, if anything, still waits. */
export async function saveAdvisorByChair(input: { siteId: string; id: string; values: ProfileInput; actorUserId: string }): Promise<void> {
  const current = await siteDb(input.siteId, async (tx) => readProfile((await findAdvisor(tx, input.id)).profile));
  const found = await lookUpVideo(input.values.videoLink, current.video);
  await siteDb(input.siteId, async (tx) => {
    const row = await findAdvisor(tx, input.id);
    const before = [readProfile(row.profile), ...(row.pending ? [readProfile(row.pending)] : [])];
    const profile = await buildProfile(tx, { siteId: input.siteId, userId: input.actorUserId, values: input.values, before, found });
    await tx.update(schema.advisors).set({ profile, updatedAt: new Date() }).where(eq(schema.advisors.id, row.id));
    if (profile.profession) await addProfession(tx, input.siteId, profile.profession);
    await recordAudit({ siteId: input.siteId, actorUserId: input.actorUserId, action: "advisor.saved", targetType: "advisor", targetId: row.id, metadata: { by: "chair" } }, tx);
  });
}

/** Approves what the advisor sent: it becomes their live profile. */
export async function approveChanges(input: { siteId: string; id: string; actorUserId: string }): Promise<void> {
  await siteDb(input.siteId, async (tx) => {
    const row = await findAdvisor(tx, input.id);
    if (!row.pending) throw new AdvisorError("There are no changes waiting for this advisor.");
    const now = new Date();
    await tx
      .update(schema.advisors)
      .set({ profile: readProfile(row.pending), pending: null, pendingAt: null, updatedAt: now })
      .where(eq(schema.advisors.id, row.id));
    await recordAudit({ siteId: input.siteId, actorUserId: input.actorUserId, action: "advisor.changes_approved", targetType: "advisor", targetId: row.id }, tx);
  });
}

/** Discards what the advisor sent. Their live profile stays as it was. */
export async function discardChanges(input: { siteId: string; id: string; actorUserId: string }): Promise<void> {
  await siteDb(input.siteId, async (tx) => {
    const row = await findAdvisor(tx, input.id);
    if (!row.pending) throw new AdvisorError("There are no changes waiting for this advisor.");
    await tx.update(schema.advisors).set({ pending: null, pendingAt: null, updatedAt: new Date() }).where(eq(schema.advisors.id, row.id));
    await recordAudit({ siteId: input.siteId, actorUserId: input.actorUserId, action: "advisor.changes_discarded", targetType: "advisor", targetId: row.id }, tx);
  });
}

/** A photo or a resource uploaded from the chair's screen. Photos are public; resources are private. */
export async function uploadAdvisorFileByChair(input: { siteId: string; kind: "photo" | "resource"; file: File; actorUserId: string }) {
  const saved = await siteDb(input.siteId, (tx) =>
    saveUpload({
      siteId: input.siteId,
      purpose: input.kind === "photo" ? "profile_photo" : "resource",
      file: input.file,
      visibility: input.kind === "photo" ? "public" : "private",
      uploadedByUserId: input.actorUserId,
      db: tx,
    }),
  );
  return uploaded(saved);
}

export type Uploaded = { fileId: string; url: string; title: string; typeLabel: string };

export function uploaded(file: FileRecord): Uploaded {
  return {
    fileId: file.id,
    url: file.visibility === "public" ? publicFilePath(file) : "",
    title: titleFromFilename(file.filename),
    typeLabel: RESOURCE_TYPE_LABEL[resourceTypeFor(file.contentType)],
  };
}

/* ------------------------------------------------------------------ what visitors see */

export type PublicCard = {
  slug: string;
  href: string;
  name: string;
  titleFirm: string;
  profession: string;
  line: string;
  referral: string;
  photoUrl: string | null;
  contactShown: boolean;
  membersOnly: boolean;
};

export type PublicPage = {
  doc: PageDoc;
  /** The visitor came with the right private link. */
  member: boolean;
  key: string | null;
  /** A members-only page, and this visitor is not a member: the list is replaced by the notice. */
  locked: boolean;
  /** The profession chosen in the filter, or null for all. */
  profession: string | null;
  cards: PublicCard[];
  /** Every advisor this visitor may ask about, for the form's list. */
  choices: { slug: string; label: string }[];
  counts: { advisors: number; professions: number };
};

/** One advisor as visitors see them. Contact details are already reduced to what this visitor may get. */
export type PublicAdvisor = {
  slug: string;
  name: string;
  firstName: string;
  titleFirm: string;
  profession: string;
  photoUrl: string | null;
  line: string;
  about: string;
  services: string[];
  referral: { kind: string; size: string; situation: string };
  /** The industries the advisor serves. */
  industries: string[];
  video: AdvisorVideo | null;
  resources: { id: string; title: string; typeLabel: string; href: string; isLink: boolean }[];
  quote: { text: string; by: string };
  contact: PublicContact;
  membersOnly: boolean;
};

type Which = "published" | "draft";

function card(row: AdvisorRow, doc: AdvisorDoc, key: string | null, preview: boolean): PublicCard {
  return {
    slug: row.slug,
    href: preview ? "" : `/trusted-advisors/${row.slug}${key ? `?key=${encodeURIComponent(key)}` : ""}`,
    name: doc.name,
    titleFirm: titleAndFirm(doc),
    profession: doc.profession,
    line: doc.line,
    referral: doc.referral.kind || doc.referral.situation,
    photoUrl: doc.photo?.url ?? null,
    contactShown: row.contactShown,
    membersOnly: row.membersOnly,
  };
}

/** The public view of one advisor. Only here does a profile become what a visitor may see. */
export function toPublicAdvisor(row: Pick<AdvisorRow, "slug" | "contactShown" | "membersOnly">, doc: AdvisorDoc, options: { key: string | null; preview?: boolean }): PublicAdvisor {
  return {
    slug: row.slug,
    name: doc.name,
    firstName: firstName(doc.name),
    titleFirm: titleAndFirm(doc),
    profession: doc.profession,
    photoUrl: doc.photo?.url ?? null,
    line: doc.line,
    about: doc.about,
    services: doc.services,
    referral: doc.referral,
    industries: doc.industries,
    video: doc.video,
    resources: doc.resources.map((resource) => ({
      id: resource.id,
      title: resource.title,
      typeLabel: RESOURCE_TYPE_LABEL[resource.type],
      href: options.preview ? "" : resourcePath(row.slug, resource.id, options.key),
      isLink: resource.type === "article" || resource.type === "link",
    })),
    quote: doc.quote,
    contact: publicContact(doc.contact, row.contactShown),
    membersOnly: row.membersOnly,
  };
}

async function pageRow(tx: SiteTx): Promise<PageRow | null> {
  return (await tx.select().from(schema.advisorPages).limit(1))[0] ?? null;
}

function buildPage(page: PageRow, which: Which, rows: AdvisorRow[], options: { key?: string | null; profession?: string | null; preview?: boolean }): PublicPage | null {
  const raw = which === "published" ? page.published : page.draft;
  if (!raw) return null;
  const doc = readPage(raw);
  // The preview shows everything, as a member would see it.
  const member = options.preview ? true : keyMatches(options.key, page.membersKey);
  const key = member && !options.preview ? (options.key ?? null) : null;
  const locked = doc.membersOnly && !member;
  const visible = locked ? [] : rows.filter((row) => advisorVisible({ pageMembersOnly: doc.membersOnly, advisorMembersOnly: row.membersOnly, member }));
  const docs = visible.map((row) => ({ row, doc: readProfile(row.profile) }));
  const wanted = options.profession ? doc.professions.find((name) => name.toLowerCase() === options.profession!.toLowerCase()) ?? null : null;
  const shown = doc.sections.filter && wanted ? docs.filter((entry) => entry.doc.profession.toLowerCase() === wanted.toLowerCase()) : docs;
  const all = rows.map((row) => readProfile(row.profile));
  return {
    doc,
    member,
    key,
    locked,
    profession: doc.sections.filter ? wanted : null,
    cards: shown.map((entry) => card(entry.row, entry.doc, key, options.preview === true)),
    choices: docs.map((entry) => ({ slug: entry.row.slug, label: [entry.doc.name, entry.doc.profession].filter(Boolean).join(" · ") })),
    counts: { advisors: all.length, professions: new Set(all.map((profile) => profile.profession.toLowerCase()).filter(Boolean)).size },
  };
}

async function allAdvisors(tx: SiteTx): Promise<AdvisorRow[]> {
  return tx.select().from(schema.advisors).orderBy(asc(schema.advisors.sort), asc(schema.advisors.createdAt));
}

/**
 * The page at /trusted-advisors, or null when visitors have nothing
 * there: it has never been published. The caller checks the switch.
 */
export async function loadPublicPage(site: Pick<SiteRecord, "id">, options: { key?: string | null; profession?: string | null } = {}): Promise<PublicPage | null> {
  return siteDb(site.id, async (tx) => {
    const page = await pageRow(tx);
    if (!page?.published) return null;
    return buildPage(page, "published", await allAdvisors(tx), options);
  });
}

/** The draft as visitors would see it, for the chair's preview. */
export async function loadPreviewPage(site: Pick<SiteRecord, "id">, options: { profession?: string | null } = {}): Promise<PublicPage | null> {
  return siteDb(site.id, async (tx) => {
    const page = await ensurePage(tx, site.id);
    return buildPage(page, "draft", await allAdvisors(tx), { ...options, preview: true });
  });
}

/**
 * One advisor's profile at /trusted-advisors/<page name>, or null: the
 * page is not published, there is no such advisor, or the page or the
 * advisor is for members and this visitor has no key.
 */
export async function loadPublicAdvisor(
  site: Pick<SiteRecord, "id">,
  slug: string,
  options: { key?: string | null } = {},
): Promise<{ page: PageDoc; advisor: PublicAdvisor; member: boolean; key: string | null; choices: PublicPage["choices"] } | null> {
  if (!/^[a-z0-9]([a-z0-9-]{0,58}[a-z0-9])?$/.test(slug)) return null;
  return siteDb(site.id, async (tx) => {
    const page = await pageRow(tx);
    if (!page?.published) return null;
    const doc = readPage(page.published);
    const member = keyMatches(options.key, page.membersKey);
    const row = (await tx.select().from(schema.advisors).where(eq(schema.advisors.slug, slug)).limit(1))[0];
    if (!row || !advisorVisible({ pageMembersOnly: doc.membersOnly, advisorMembersOnly: row.membersOnly, member })) return null;
    const key = member ? (options.key ?? null) : null;
    const profile = readProfile(row.profile);
    return { page: doc, advisor: toPublicAdvisor(row, profile, { key }), member, key, choices: [{ slug: row.slug, label: profile.name }] };
  });
}

/**
 * An advisor's profile for a preview: what the advisor sent, if anything
 * waits, else what is live. The page's wording is the published copy,
 * or the draft before the page has ever been published.
 */
export async function loadPreviewAdvisor(site: Pick<SiteRecord, "id">, id: string): Promise<{ page: PageDoc; advisor: PublicAdvisor; hasPending: boolean } | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  return siteDb(site.id, async (tx) => {
    const page = await ensurePage(tx, site.id);
    const row = (await tx.select().from(schema.advisors).where(eq(schema.advisors.id, id)).limit(1))[0];
    if (!row) return null;
    const doc = readProfile(row.pending ?? row.profile);
    return { page: readPage(page.published ?? page.draft), advisor: toPublicAdvisor(row, doc, { key: null, preview: true }), hasPending: row.pending !== null };
  });
}

/** A visitor opening a resource: the file or the link, if this visitor may see the advisor now. */
export async function openAdvisorResource(
  site: Pick<SiteRecord, "id">,
  slug: string,
  resourceId: string,
  key: string | null,
): Promise<{ kind: "file"; file: FileRecord } | { kind: "link"; url: string } | null> {
  if (!/^[a-z0-9]{6,32}$/.test(resourceId) || !/^[a-z0-9]([a-z0-9-]{0,58}[a-z0-9])?$/.test(slug)) return null;
  return siteDb(site.id, async (tx) => {
    const page = await pageRow(tx);
    if (!page?.published) return null;
    const doc = readPage(page.published);
    const member = keyMatches(key, page.membersKey);
    const row = (await tx.select().from(schema.advisors).where(eq(schema.advisors.slug, slug)).limit(1))[0];
    if (!row || !advisorVisible({ pageMembersOnly: doc.membersOnly, advisorMembersOnly: row.membersOnly, member })) return null;
    const resource = readProfile(row.profile).resources.find((candidate) => candidate.id === resourceId);
    if (!resource) return null;
    if (!resource.fileId) return { kind: "link" as const, url: resource.url };
    const file = (await tx.select().from(schema.files).where(eq(schema.files.id, resource.fileId)).limit(1))[0];
    return file && file.purpose === "resource" ? { kind: "file" as const, file } : null;
  });
}

/** For the chair page's group card: "/trusted-advisors" once the page has been published. */
export async function publishedPagePath(siteId: string): Promise<string | null> {
  const row = await siteDb(siteId, (tx) => tx.select({ published: schema.advisorPages.published }).from(schema.advisorPages).limit(1));
  return row[0]?.published ? "/trusted-advisors" : null;
}

/** The members' key, for the chair's own links. */
export async function membersKeyOf(siteId: string): Promise<string> {
  return siteDb(siteId, async (tx) => (await ensurePage(tx, siteId)).membersKey);
}

/** Page names already used by other advisors of the site. */
export async function takenSlugs(tx: SiteTx, exceptId: string | null = null): Promise<Set<string>> {
  const rows = await tx
    .select({ slug: schema.advisors.slug })
    .from(schema.advisors)
    .where(exceptId ? ne(schema.advisors.id, exceptId) : undefined);
  return new Set(rows.map((row) => row.slug));
}

export { UploadError };

/** "[your area]" on the page: the city the site's first chair gave on their profile, if any. */
export async function loadArea(siteId: string): Promise<string> {
  const rows = await siteDb(siteId, (tx) =>
    tx
      .select({ city: schema.chairProfiles.cityState })
      .from(schema.chairProfiles)
      .innerJoin(schema.siteMembers, eq(schema.siteMembers.id, schema.chairProfiles.memberId))
      .where(and(eq(schema.siteMembers.status, "active"), inArray(schema.siteMembers.role, ["chair", "co_chair"])))
      .orderBy(asc(schema.siteMembers.role), asc(schema.siteMembers.createdAt)),
  );
  return rows.map((row) => (row.city ?? "").trim()).find(Boolean) ?? "";
}

/** What the advisor sign-in names when the link came from a site's page: the group and whether Vistage is named. */
export async function signInFacts(siteId: string): Promise<{ groupName: string; vistage: boolean; published: boolean }> {
  return siteDb(siteId, async (tx) => {
    const page = await pageRow(tx);
    const doc = readPage(page?.published ?? page?.draft ?? {});
    return { groupName: doc.groupName, vistage: doc.brands.vistage, published: Boolean(page?.published) };
  });
}

/**
 * The site's profession list: the one the Trusted Advisors page filters
 * by. A form visitors see offers the published list, as visitors see it on
 * the page; the chair's own screens offer the list as the chair is editing
 * it. Before there is one, the professions a page starts with.
 */
export async function siteProfessions(tx: SiteTx, which: "published" | "draft"): Promise<string[]> {
  const row = (await tx.select({ draft: schema.advisorPages.draft, published: schema.advisorPages.published }).from(schema.advisorPages).limit(1))[0];
  const stored = which === "published" ? row?.published : row?.draft;
  return readPage(stored ?? startingPage()).professions;
}
