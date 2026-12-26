import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { siteOrigin } from "@/features/front-page/metadata";
import { groupChairsOf, toPublicGroup, type PublicGroup } from "@/features/groups/public";
import { recordAudit } from "@/server/audit";
import type { AdvisorAccess } from "@/server/auth/advisor-access";
import { advisorDb, schema, siteDb, type SiteTx } from "@/server/db/client";
import { appHosts } from "@/server/env";
import { saveUpload } from "@/server/files";
import { sendSiteEmail } from "@/server/services/email";
import { primaryAddress } from "@/server/tenancy/sites";
import {
  CONTACT_FIELDS,
  CONTACT_LABEL,
  inputFromProfile,
  MASKED,
  professionsFrom,
  readPage,
  readProfile,
  RESOURCE_TYPE_LABEL,
  type AdvisorDoc,
  type ContactField,
  type PageDoc,
  type ProfileInput,
} from "./rules";
import { AdvisorError, buildProfile, lookUpVideo, publicPageGroup, toPublicAdvisor, uploaded, videoLinkOf, type PublicAdvisor, type Uploaded } from "./store";
import { logError } from "@/server/log";

/**
 * A Trusted Advisor's own screen. Every query here goes through the
 * advisor's own door (`advisorDb`), which the database locks to their
 * own row and the files they uploaded. The facts about the page and the
 * chairs come from the two functions that door may call.
 */

export type PageFacts = {
  /** The page as visitors see it, or its draft before it is first published. */
  page: PageDoc;
  /** The group the page is for, as visitors know it: no internal name. */
  group: PublicGroup | null;
  professions: string[];
  vistage: boolean;
  advisorsChoose: boolean;
  reviewChanges: boolean;
  isPublished: boolean;
};

type GroupRow = { group_id: string; public_name: string; group_type: string; city: string; state: string; chair_ids: string[] | null };

/** The page's group, through the one function the advisor's door may call for it. */
async function pageGroup(tx: SiteTx): Promise<PublicGroup | null> {
  const result = await tx.execute(sql`select * from app_advisor_page_group()`);
  const row = (result.rows[0] ?? null) as GroupRow | null;
  if (!row) return null;
  return toPublicGroup({
    id: row.group_id,
    publicName: row.public_name ?? "",
    type: row.group_type ?? "",
    programId: "ta",
    city: row.city ?? "",
    state: row.state ?? "",
    description: "",
    linksTo: "advisors",
    chairMemberIds: (row.chair_ids ?? []).map(String),
  });
}

type FactsRow = { page: unknown; professions: unknown; advisors_choose: boolean | null; review_changes: boolean | null; is_published: boolean | null };

async function facts(tx: SiteTx): Promise<PageFacts> {
  const result = await tx.execute(sql`select * from app_advisor_page_facts()`);
  const row = (result.rows[0] ?? null) as FactsRow | null;
  const page = readPage(row?.page ?? {});
  return {
    page,
    group: await pageGroup(tx),
    professions: professionsFrom(Array.isArray(row?.professions) ? (row.professions as unknown[]).map(String) : []),
    vistage: page.brands.vistage,
    advisorsChoose: row?.advisors_choose ?? true,
    reviewChanges: row?.review_changes ?? true,
    isPublished: row?.is_published ?? false,
  };
}

/** The names of the chairs who lead the page's group (every chair, when it has none who has signed in). */
async function chairNames(tx: SiteTx, group: PublicGroup | null): Promise<string[]> {
  const result = await tx.execute(sql`select chair_member_id, chair_name from app_event_site_chairs()`);
  const chairs = (result.rows as { chair_member_id: string; chair_name: string }[]).map((row) => ({ memberId: String(row.chair_member_id), name: row.chair_name }));
  return groupChairsOf(chairs, group).map((chair) => chair.name);
}

function door<T>(access: Pick<AdvisorAccess, "site" | "advisorId" | "viewer">, fn: (tx: SiteTx) => Promise<T>): Promise<T> {
  return advisorDb(access.site.id, access.advisorId, access.viewer.userId, fn);
}

async function ownRow(tx: SiteTx) {
  // The door shows this advisor's row and no other, whatever is asked.
  const row = (await tx.select().from(schema.advisors).limit(1))[0];
  if (!row) throw new AdvisorError("Your profile is no longer on this site.");
  return row;
}

export type VisitorRow = { field: ContactField; label: string; value: string; hidden: boolean };

export type SelfView = {
  siteSlug: string;
  slug: string;
  facts: PageFacts;
  chairNames: string[];
  /** What the form starts from: what is waiting for the chair, if anything, else what is live. */
  start: ProfileInput;
  hasPending: boolean;
  contactShown: boolean;
  membersOnly: boolean;
  photoUrl: string | null;
  resourceTypes: Record<string, string>;
  /** "clarence.example.com/trusted-advisors/ann-lee", and with its scheme. */
  pageAddress: string;
  pageUrl: string;
  /** "What a visitor sees", worked out here from what is live. */
  visitorSees: VisitorRow[];
};

/** "What a visitor sees": the live details when they show, else the fixed placeholder text. */
export function visitorRows(doc: AdvisorDoc, shown: boolean): VisitorRow[] {
  return CONTACT_FIELDS.filter((field) => field !== "linkedin").map((field) => ({
    field,
    label: CONTACT_LABEL[field],
    value: shown ? doc.contact[field] || "Not added yet" : MASKED[field],
    hidden: !shown,
  }));
}

export async function loadSelf(access: AdvisorAccess): Promise<SelfView> {
  const { row, pageFacts, names } = await door(access, async (tx) => {
    const pageFacts = await facts(tx);
    return { row: await ownRow(tx), pageFacts, names: await chairNames(tx, pageFacts.group) };
  });
  const live = readProfile(row.profile);
  const working = row.pending ? readProfile(row.pending) : live;
  const address = `${await primaryAddress(access.site)}/trusted-advisors/${row.slug}`;
  return {
    siteSlug: access.site.slug,
    slug: row.slug,
    facts: pageFacts,
    chairNames: names,
    start: inputFromProfile(working, videoLinkOf(working)),
    hasPending: row.pending !== null,
    contactShown: row.contactShown,
    membersOnly: row.membersOnly,
    photoUrl: working.photo?.url ?? null,
    resourceTypes: Object.fromEntries(working.resources.map((resource) => [resource.id, RESOURCE_TYPE_LABEL[resource.type]])),
    pageAddress: address,
    pageUrl: siteOrigin(address),
    visitorSees: visitorRows(live, row.contactShown),
  };
}

export type SaveResult = { live: boolean };

/**
 * The advisor's Save. With "Review changes before they go live" on it
 * waits for the chair ("Send for approval"); with it off it is live at
 * once ("Save and publish").
 */
export async function saveSelf(access: AdvisorAccess, values: ProfileInput): Promise<SaveResult> {
  const current = await door(access, async (tx) => {
    const row = await ownRow(tx);
    return readProfile(row.pending ?? row.profile);
  });
  const found = await lookUpVideo(values.videoLink, current.video);
  const result = await door(access, async (tx) => {
    const row = await ownRow(tx);
    const { reviewChanges } = await facts(tx);
    const before = [readProfile(row.profile), ...(row.pending ? [readProfile(row.pending)] : [])];
    const doc = await buildProfile(tx, { siteId: access.site.id, userId: access.viewer.userId, values, before, found });
    const now = new Date();
    if (reviewChanges) {
      await tx.update(schema.advisors).set({ pending: doc, pendingAt: now, updatedAt: now }).where(eq(schema.advisors.id, row.id));
    } else {
      await tx.update(schema.advisors).set({ profile: doc, pending: null, pendingAt: null, updatedAt: now }).where(eq(schema.advisors.id, row.id));
    }
    await recordAudit(
      { siteId: access.site.id, actorUserId: access.viewer.userId, action: reviewChanges ? "advisor.changes_sent" : "advisor.saved", targetType: "advisor", targetId: row.id, metadata: { by: "advisor" } },
      tx,
    );
    return { live: !reviewChanges, name: doc.name };
  });
  if (!result.live) await tellChairs(access, result.name);
  return { live: result.live };
}

/** The advisor's own contact switch, only while the chair lets advisors choose. */
export async function setOwnContactShown(access: AdvisorAccess, shown: boolean): Promise<VisitorRow[]> {
  return door(access, async (tx) => {
    const row = await ownRow(tx);
    const { advisorsChoose } = await facts(tx);
    if (!advisorsChoose) throw new AdvisorError("Your chair decides this for the whole group.");
    await tx.update(schema.advisors).set({ contactShown: shown, updatedAt: new Date() }).where(eq(schema.advisors.id, row.id));
    await recordAudit(
      { siteId: access.site.id, actorUserId: access.viewer.userId, action: "advisor.contact_switched", targetType: "advisor", targetId: row.id, metadata: { shown, by: "advisor" } },
      tx,
    );
    return visitorRows(readProfile(row.profile), shown);
  });
}

/** "Upload a photo" and "Upload a file". The file joins the profile when the advisor saves. */
export async function uploadSelfFile(access: AdvisorAccess, kind: "photo" | "resource", file: File): Promise<Uploaded> {
  const saved = await door(access, (tx) =>
    saveUpload({
      siteId: access.site.id,
      purpose: kind === "photo" ? "profile_photo" : "resource",
      file,
      visibility: kind === "photo" ? "public" : "private",
      uploadedByUserId: access.viewer.userId,
      db: tx,
    }),
  );
  return uploaded(saved);
}

/**
 * The email to the chairs: an advisor sent changes. It goes in the
 * site's name. Read through the site's door: the advisor's own door
 * cannot see anyone's email address.
 */
async function tellChairs(access: AdvisorAccess, advisorName: string) {
  try {
    // The chairs who lead the page's group; every chair when none of them has signed in.
    const chairs = await siteDb(access.site.id, async (tx) => {
      const everyone = await tx
        .select({ memberId: schema.siteMembers.id, email: schema.users.email })
        .from(schema.siteMembers)
        .innerJoin(schema.users, eq(schema.users.id, schema.siteMembers.userId))
        .where(and(eq(schema.siteMembers.status, "active"), inArray(schema.siteMembers.role, ["chair", "co_chair"])));
      return groupChairsOf(everyone, await publicPageGroup(tx));
    });
    const link = `${siteOrigin(appHosts()[0] ?? "")}/dashboard/${access.site.slug}/trusted-advisors/${access.advisorId}`;
    for (const chair of chairs) {
      await sendSiteEmail({
        siteId: access.site.id,
        kind: "advisor.changes_sent",
        to: chair.email,
        sender: "noreply",
        subject: `${advisorName || "A Trusted Advisor"} sent changes to their profile`,
        button: "Review the changes",
        text: [
          `${advisorName || "One of your Trusted Advisors"} changed their profile on ${access.site.name}.`,
          "",
          "Nothing changes on the page until you approve it. Review it here:",
          link,
        ].join("\n"),
      });
    }
  } catch (error) {
    logError("The advisor's email to the chair could not be sent", error);
  }
}

/** "Preview my page": the profile as visitors would see it, with what waits for the chair, through the advisor's own door. */
export async function loadSelfPreview(access: AdvisorAccess): Promise<{ page: PageDoc; group: PublicGroup | null; advisor: PublicAdvisor; hasPending: boolean }> {
  return door(access, async (tx) => {
    const row = await ownRow(tx);
    const { page, group } = await facts(tx);
    return { page, group, advisor: toPublicAdvisor(row, readProfile(row.pending ?? row.profile), { key: null, preview: true }), hasPending: row.pending !== null };
  });
}
