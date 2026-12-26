import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { siteOrigin } from "@/features/front-page/metadata";
import { fieldErrors } from "@/features/leads/rules";
import { loadChairs } from "@/features/settings/queries";
import { formatDay, todayIn } from "@/features/time/zones";
import { recordAudit } from "@/server/audit";
import { schema, siteDb } from "@/server/db/client";
import { appHosts } from "@/server/env";
import { getSiteFeatures } from "@/server/features";
import { saveUpload, UploadError } from "@/server/files";
import { sendSiteEmail } from "@/server/services/email";
import { findSiteByHost, type SiteRecord } from "@/server/tenancy/sites";
import { codeMatches, hashAddress, visitToken, visitTokenValid } from "./access";
import {
  codeExpired,
  firstName,
  lastDate,
  LOCK_MINUTES,
  MAX_CODE_TRIES,
  pickCurrent,
  readSubmission,
  resourceTypeFor,
  RESOURCE_TYPE_LABEL,
  submissionSchema,
  TAKEAWAYS,
  titleFromFilename,
  type Resource,
  type Submission,
} from "./rules";
import { attachmentsOf, speakerBySlug, type SpeakerRecord } from "./store";
import { logError } from "@/server/log";

/**
 * The speaker's own page, at /speakers/<page name>/edit on the chair's
 * site. The speaker has no account: the chair's code opens it, and a
 * signed cookie keeps it open for a few hours. Like the public forms,
 * the work is here, in plain functions that take the address the visitor
 * used and where they came from, so it can be tested without a request.
 */

export type CodeState = {
  status: "idle" | "error";
  message?: string;
};

const CLOSED = "This link is not open right now. Ask your chair to send it again.";
const SOMETHING_WRONG = "Something went wrong. Please try again.";

async function siteFor(host: string): Promise<SiteRecord | null> {
  const site = await findSiteByHost(host);
  if (!site) return null;
  return (await getSiteFeatures(site.id)).isOn("speakers") ? site : null;
}

const minutesLeft = (until: Date, now: Date) => Math.max(1, Math.ceil((until.getTime() - now.getTime()) / 60_000));
const lockedMessage = (until: Date, now: Date) => {
  const minutes = minutesLeft(until, now);
  return `Too many wrong codes. This link is locked for now. Try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`;
};

/** The chair a speaker deals with: the first chair the page sends requests to, else the site's first chair. */
async function chairFor(siteId: string, sendTo: string[]): Promise<{ name: string; first: string }> {
  const chairs = await loadChairs(siteId);
  const chosen = chairs.find((chair) => sendTo.includes(chair.memberId)) ?? chairs[0];
  const name = chosen?.name ?? "your chair";
  return { name, first: chosen ? firstName(chosen.name) : "your chair" };
}

/**
 * Takes one code. A right code gives back the cookie for this speaker's
 * page. Five wrong codes, for this speaker or from this address, lock it
 * for 15 minutes; a locked, closed or expired link checks nothing.
 */
export async function enterSpeakerCode(
  host: string,
  address: string,
  slug: string,
  code: string,
  now: Date = new Date(),
): Promise<{ state: CodeState; cookie?: { value: string; maxAge: number } }> {
  const refused = (message: string) => ({ state: { status: "error" as const, message } });
  try {
    const site = await siteFor(host);
    if (!site || !/^[a-z0-9]([a-z0-9-]{0,58}[a-z0-9])?$/.test(slug)) return refused(CLOSED);
    const typed = code.trim().slice(0, 200);
    const addressHash = hashAddress(site.id, address);
    return await siteDb(site.id, async (tx) => {
      const row = (await tx.select().from(schema.speakers).where(eq(schema.speakers.slug, slug)).limit(1).for("update"))[0];
      if (!row) return refused(CLOSED);
      const tries = (
        await tx.select().from(schema.speakerAccessTries).where(eq(schema.speakerAccessTries.addressHash, addressHash)).limit(1).for("update")
      )[0];
      const locks = [row.accessLockedUntil, tries?.lockedUntil].filter((until): until is Date => Boolean(until && until > now));
      if (locks.length > 0) return refused(lockedMessage(new Date(Math.max(...locks.map((until) => until.getTime()))), now));
      if (!row.accessOn || !row.accessCodeHash) return refused(CLOSED);
      const attachments = await attachmentsOf(tx, [row.id]);
      if (codeExpired(lastDate(attachments), todayIn(site.timeZone, now))) {
        const chair = await chairFor(site.id, []);
        return refused(`This code has stopped working. Ask ${chair.name} for a new one.`);
      }
      if (!typed) return refused("Enter the access code.");

      if (await codeMatches(typed, row.accessCodeHash)) {
        await tx.update(schema.speakers).set({ accessFailures: 0, accessLockedUntil: null }).where(eq(schema.speakers.id, row.id));
        if (tries) {
          await tx
            .update(schema.speakerAccessTries)
            .set({ failures: 0, lockedUntil: null, updatedAt: now })
            .where(eq(schema.speakerAccessTries.addressHash, addressHash));
        }
        await recordAudit({ siteId: site.id, action: "speaker.code_accepted", targetType: "speaker", targetId: row.id }, tx);
        return { state: { status: "idle" as const }, cookie: visitToken(row.id, row.accessSecret, now) };
      }

      const lockUntil = new Date(now.getTime() + LOCK_MINUTES * 60_000);
      const speakerFailures = row.accessFailures + 1;
      const addressFailures = (tries?.failures ?? 0) + 1;
      const speakerLocks = speakerFailures >= MAX_CODE_TRIES;
      const addressLocks = addressFailures >= MAX_CODE_TRIES;
      await tx
        .update(schema.speakers)
        .set({ accessFailures: speakerLocks ? 0 : speakerFailures, accessLockedUntil: speakerLocks ? lockUntil : row.accessLockedUntil })
        .where(eq(schema.speakers.id, row.id));
      await tx
        .insert(schema.speakerAccessTries)
        .values({ siteId: site.id, addressHash, failures: addressLocks ? 0 : addressFailures, lockedUntil: addressLocks ? lockUntil : null, updatedAt: now })
        .onConflictDoUpdate({
          target: [schema.speakerAccessTries.siteId, schema.speakerAccessTries.addressHash],
          set: { failures: addressLocks ? 0 : addressFailures, lockedUntil: addressLocks ? lockUntil : (tries?.lockedUntil ?? null), updatedAt: now },
        });
      if (speakerLocks || addressLocks) {
        await recordAudit({ siteId: site.id, action: "speaker.code_locked", targetType: "speaker", targetId: row.id }, tx);
        return refused(lockedMessage(lockUntil, now));
      }
      const left = MAX_CODE_TRIES - Math.max(speakerFailures, addressFailures);
      return refused(`That code is not right. Check it and try again. ${left} ${left === 1 ? "try is" : "tries are"} left before the link locks for ${LOCK_MINUTES} minutes.`);
    });
  } catch (error) {
    logError("A speaker's own page failed", error);
    return refused(SOMETHING_WRONG);
  }
}

/** The speaker behind the page, if the code still works and the cookie is theirs. */
export async function speakerVisit(host: string, slug: string, cookie: string | null | undefined, now: Date = new Date()): Promise<{ site: SiteRecord; record: SpeakerRecord } | null> {
  const site = await siteFor(host);
  if (!site) return null;
  const record = await speakerBySlug(site, slug, now);
  if (!record || !record.open) return null;
  return visitTokenValid(cookie, record.row.id, record.row.accessSecret, now) ? { site, record } : null;
}

export type EntryView = {
  name: string;
  chairName: string;
  groupName: string;
  /** "closed" covers a link with access off or no code yet. */
  state: "open" | "closed" | "expired";
};

/** What the code entry screen needs. Null when there is no such speaker on this site. */
export async function speakerEntry(host: string, slug: string, now: Date = new Date()): Promise<EntryView | null> {
  const site = await siteFor(host);
  if (!site) return null;
  const record = await speakerBySlug(site, slug, now);
  if (!record) return null;
  const chair = await chairFor(site.id, record.draft.next.sendTo);
  const { current } = pickCurrent(record.attachments, todayIn(site.timeZone, now));
  return {
    name: record.draft.name,
    chairName: chair.name,
    groupName: current?.groupName ?? site.name,
    state: record.open ? "open" : record.expired && record.row.accessOn ? "expired" : "closed",
  };
}

export type SelfTalk = { id: string; title: string; about: string; takeaways: string[] };
export type SelfResource = { id: string; title: string; typeLabel: string; kind: "file" | "link"; fileId: string | null; url: string };

export type SelfView = {
  slug: string;
  name: string;
  firstName: string;
  groupName: string;
  /** "Thursday, March 12, 2026", or empty with no date yet. */
  date: string;
  chairName: string;
  chairFirst: string;
  talks: SelfTalk[];
  resources: SelfResource[];
  videoLink: string;
  note: string;
  status: "none" | "saved" | "sent";
};

const padTakeaways = (takeaways: string[]) => [...takeaways, "", "", ""].slice(0, TAKEAWAYS);

const selfResource = (resource: Resource): SelfResource => ({
  id: resource.id,
  title: resource.title,
  typeLabel: RESOURCE_TYPE_LABEL[resource.type],
  kind: resource.type === "link" ? "link" : "file",
  fileId: resource.fileId,
  url: resource.url,
});

/** The speaker's own page: what they saved last, or the chair's talks to start from. */
export async function selfView(site: SiteRecord, record: SpeakerRecord, now: Date = new Date()): Promise<SelfView> {
  const { row, draft } = record;
  const saved: Submission | null = row.submissionStatus === "none" ? null : readSubmission(row.submission);
  const chair = await chairFor(site.id, draft.next.sendTo);
  const { current } = pickCurrent(record.attachments, todayIn(site.timeZone, now));
  const talks = saved && saved.talks.length > 0 ? saved.talks : draft.talks.map((talk) => ({ id: talk.id, title: talk.title, about: talk.about, takeaways: talk.takeaways }));
  return {
    slug: row.slug,
    name: draft.name,
    firstName: firstName(draft.name),
    groupName: current?.groupName ?? site.name,
    date: current ? formatDay(current.date) : "",
    chairName: chair.name,
    chairFirst: chair.first,
    talks: talks.map((talk) => ({ ...talk, takeaways: padTakeaways(talk.takeaways) })),
    resources: (saved?.resources ?? []).map(selfResource),
    videoLink: saved?.videoLink ?? "",
    note: saved?.note ?? "",
    status: row.submissionStatus,
  };
}

export type SelfState = { ok: boolean; message?: string; errors?: Record<string, string>; status?: "saved" | "sent" };

/** "Save for later" and "Send to <chair>". Nothing here reaches visitors: the chair approves it first. */
export async function saveSelf(host: string, slug: string, cookie: string | null | undefined, raw: unknown, send: boolean, now: Date = new Date()): Promise<SelfState> {
  try {
    const visit = await speakerVisit(host, slug, cookie, now);
    if (!visit) return { ok: false, message: "Your visit has ended. Enter your access code again to carry on." };
    const parsed = submissionSchema.safeParse(raw);
    if (!parsed.success) return { ok: false, message: "Nothing was saved yet. Check the fields marked below.", errors: fieldErrors(parsed.error) };
    const values = parsed.data;
    const { site, record } = visit;

    await siteDb(site.id, async (tx) => {
      const fileIds = values.resources.flatMap((resource) => (resource.kind === "file" ? [resource.fileId] : []));
      const files = fileIds.length
        ? await tx
            .select()
            .from(schema.files)
            .where(and(inArray(schema.files.id, fileIds), eq(schema.files.purpose, "resource"), eq(schema.files.visibility, "private")))
        : [];
      const submission: Submission = {
        talks: values.talks.map((talk) => ({ ...talk, takeaways: talk.takeaways.filter(Boolean) })),
        resources: values.resources.flatMap((resource): Resource[] => {
          if (resource.kind === "link") return [{ id: resource.id, title: resource.title || "Link", type: "link", fileId: null, url: resource.url, addedBy: "speaker" }];
          const file = files.find((candidate) => candidate.id === resource.fileId);
          return file
            ? [{ id: resource.id, title: resource.title || titleFromFilename(file.filename), type: resourceTypeFor(file.contentType), fileId: file.id, url: "", addedBy: "speaker" }]
            : [];
        }),
        videoLink: values.videoLink,
        note: values.note,
      };
      await tx
        .update(schema.speakers)
        .set({
          submission,
          submissionStatus: send ? "sent" : record.row.submissionStatus === "sent" ? "sent" : "saved",
          ...(send ? { submissionSentAt: now } : {}),
          updatedAt: now,
        })
        .where(eq(schema.speakers.id, record.row.id));
      await recordAudit({ siteId: site.id, action: send ? "speaker.submission_sent" : "speaker.submission_saved", targetType: "speaker", targetId: record.row.id }, tx);
    });

    const chair = await chairFor(site.id, record.draft.next.sendTo);
    if (send) {
      await tellChairs(site, record, record.draft.next.sendTo);
      return { ok: true, status: "sent", message: `Sent to ${chair.first}. Nothing shows on the page until ${chair.first} approves it.` };
    }
    return { ok: true, status: "saved", message: `Saved. Come back to it any time, then send it to ${chair.first}.` };
  } catch (error) {
    logError("A speaker's own page failed", error);
    return { ok: false, message: SOMETHING_WRONG };
  }
}

/** The email to the chairs: the speaker sent details. It goes in the site's name. */
async function tellChairs(site: SiteRecord, record: SpeakerRecord, sendTo: string[]) {
  try {
    const people = await siteDb(site.id, (tx) =>
      tx
        .select({ memberId: schema.siteMembers.id, email: schema.users.email })
        .from(schema.siteMembers)
        .innerJoin(schema.users, eq(schema.users.id, schema.siteMembers.userId))
        .where(and(eq(schema.siteMembers.status, "active"), inArray(schema.siteMembers.role, ["chair", "co_chair"]))),
    );
    const chosen = people.filter((person) => sendTo.includes(person.memberId));
    const recipients = [...new Set((chosen.length > 0 ? chosen : people).map((person) => person.email))];
    const link = `${siteOrigin(appHosts()[0] ?? "")}/dashboard/${site.slug}/speakers/${record.row.id}`;
    const name = record.draft.name || "Your speaker";
    for (const to of recipients) {
      await sendSiteEmail({
        siteId: site.id,
        kind: "speaker.submission",
        to,
        sender: "noreply",
        subject: `${name} sent details for their speaker page`,
        button: "Review the details",
        text: [
          `${name} added details for their speaker page on ${site.name}.`,
          "",
          "Nothing shows on the page until you approve it. Review it here:",
          link,
        ].join("\n"),
      });
    }
  } catch (error) {
    logError("The speaker's email to the chair could not be sent", error);
  }
}

/** "Upload a file" on the speaker's page: kept privately, and only added to the page if the chair approves it. */
export async function uploadSelfFile(
  host: string,
  slug: string,
  cookie: string | null | undefined,
  file: File | null,
  now: Date = new Date(),
): Promise<{ ok: true; resource: SelfResource } | { ok: false; message: string }> {
  try {
    const visit = await speakerVisit(host, slug, cookie, now);
    if (!visit) return { ok: false, message: "Your visit has ended. Enter your access code again to carry on." };
    if (!file) return { ok: false, message: "Choose a file to upload." };
    const saved = await siteDb(visit.site.id, (tx) =>
      saveUpload({ siteId: visit.site.id, purpose: "resource", file, visibility: "private", uploadedByUserId: null, db: tx }),
    );
    const type = resourceTypeFor(saved.contentType);
    return {
      ok: true,
      resource: { id: "", title: titleFromFilename(file.name), typeLabel: RESOURCE_TYPE_LABEL[type], kind: "file", fileId: saved.id, url: "" },
    };
  } catch (error) {
    if (error instanceof UploadError) return { ok: false, message: error.message };
    logError("A speaker's own page failed", error);
    return { ok: false, message: SOMETHING_WRONG };
  }
}
