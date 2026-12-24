import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { notifyNewLead } from "@/features/leads/notify";
import { ASKED_FOR, readSentTo, type SentTo } from "@/features/leads/rules";
import { addNote, createLead } from "@/features/leads/store";
import { formatLongDate } from "@/features/time/zones";
import { recordAudit } from "@/server/audit";
import { NotAllowedError } from "@/server/auth/guards";
import type { Viewer } from "@/server/auth/viewer";
import { platformDb, schema, siteDb } from "@/server/db/client";
import { getFeaturesForSites, getSiteFeatures } from "@/server/features";
import { findMainSite, primaryAddress } from "@/server/tenancy/sites";
import { loadAdminSites } from "../queries";

/**
 * Sending a person from the platform's own board to a chair.
 *
 * The main site names no chair, so somebody who asks for a CEO interview
 * there lands on its Guests & leads board with nobody to call them. The
 * super admin gets in touch and makes the introduction themselves: often
 * to a chair who is not on this platform, or through Vistage's own site.
 *
 * This is the optional step after that, for a chair who is on the
 * platform: the person is put on that chair's board exactly as any other
 * person arrives (`createLead`, then `notifyNewLead`), and stays on the
 * main board as a record of where they went. It never happens on its
 * own, and it is switched off (`send_to_chair`, a switch of the main site
 * that starts off and has no control in the dashboard): while it is off
 * the board shows nothing of it and `sendToChair` refuses.
 *
 * This crosses from one site to another, which only the super admin may
 * do: every function here checks for the super admin itself, whatever the
 * page or action already checked.
 */

export class SendToChairError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SendToChairError";
  }
}

/** A chair site a person can be sent to. */
export type ChairChoice = {
  siteId: string;
  /** "Clarence Williams" or "Ann Lee & Ben Ray". */
  chairs: string;
  /** The site's address, to tell two chairs of one name apart. */
  address: string;
};

function assertSuperAdmin(viewer: Pick<Viewer, "isSuperAdmin">) {
  if (!viewer.isSuperAdmin) throw new NotAllowedError();
}

/** The chair sites that can take a person: active, with a chair to tell and a Guests & leads board to land on. */
export async function loadChairChoices(viewer: Pick<Viewer, "isSuperAdmin">): Promise<ChairChoice[]> {
  assertSuperAdmin(viewer);
  const sites = await loadAdminSites();
  if (sites.length === 0) return [];
  const [features, active] = await Promise.all([
    getFeaturesForSites(sites.map((site) => site.id)),
    platformDb().select({ id: schema.sites.id }).from(schema.sites).where(and(eq(schema.sites.kind, "chair"), eq(schema.sites.status, "active"))),
  ]);
  const open = new Set(active.map((row) => row.id));
  return sites
    // A site with nobody to tell, or no board to land on, cannot take a person.
    .filter((site) => site.hasChair && open.has(site.id) && features.get(site.id)?.isOn("leads"))
    .map((site) => ({ siteId: site.id, chairs: site.chairs, address: site.address }))
    .sort((a, b) => a.chairs.localeCompare(b.chairs));
}

const NOT_FOUND = "That person is no longer on this board.";
export const SWITCHED_OFF = "Sending a person to a chair is switched off.";

/**
 * Sends one person on the main board to a chair's board and tells that
 * chair's team. Returns where they went.
 */
export async function sendToChair(
  viewer: Pick<Viewer, "userId" | "name" | "isSuperAdmin">,
  input: { leadId: string; siteId: string },
): Promise<SentTo> {
  assertSuperAdmin(viewer);
  const main = await findMainSite();
  if (!main) throw new SendToChairError("The main site has not been set up yet.");
  // Off until switched on for the main site: until then the super admin makes every introduction outside the board.
  if (!(await getSiteFeatures(main.id)).isOn("send_to_chair")) throw new SendToChairError(SWITCHED_OFF);
  const choice = (await loadChairChoices(viewer)).find((candidate) => candidate.siteId === input.siteId);
  const target = choice
    ? (
        await platformDb()
          .select()
          .from(schema.sites)
          .where(and(eq(schema.sites.id, choice.siteId), eq(schema.sites.kind, "chair"), eq(schema.sites.status, "active")))
          .limit(1)
      )[0]
    : undefined;
  if (!choice || !target) throw new SendToChairError("That chair's site cannot take requests right now. Choose another chair.");

  const actor = { userId: viewer.userId, name: viewer.name };
  const sentTo: SentTo = { siteId: target.id, chairs: choice.chairs, address: choice.address, at: new Date().toISOString(), by: viewer.name };

  // Marked first, with the person's row held, so two clicks cannot send the same person twice.
  const person = await siteDb(main.id, async (tx) => {
    const rows = await tx.select().from(schema.leads).where(eq(schema.leads.id, input.leadId)).limit(1).for("update");
    const lead = rows[0];
    if (!lead) throw new SendToChairError(NOT_FOUND);
    const already = readSentTo(lead.details);
    if (already) throw new SendToChairError(`${lead.name} has already been sent to ${already.chairs || "a chair"}.`);
    await tx
      .update(schema.leads)
      .set({ details: { ...lead.details, sentTo }, updatedAt: new Date() })
      .where(eq(schema.leads.id, lead.id));
    const notes = await tx
      .select({ note: schema.leadEvents.note })
      .from(schema.leadEvents)
      .where(and(eq(schema.leadEvents.leadId, lead.id), eq(schema.leadEvents.type, "note")))
      .orderBy(asc(schema.leadEvents.createdAt), asc(schema.leadEvents.id));
    return { lead, notes: notes.flatMap((row) => (row.note ? [row.note] : [])) };
  });
  const { lead } = person;

  const mainAddress = await primaryAddress(main);
  let arrived: Awaited<ReturnType<typeof createLead>>;
  try {
    arrived = await createLead({
      siteId: target.id,
      kind: lead.kind,
      source: lead.source,
      // "Front page · ceo-advisory-group.com": the chair sees the request came through the main site.
      sourceDetail: mainAddress,
      name: lead.name,
      email: lead.email,
      phone: lead.phone,
      company: lead.company,
      title: lead.title,
      employees: lead.employees,
      revenue: lead.revenue,
      city: lead.city,
      state: lead.state,
      message: lead.message,
      profession: lead.profession,
      industries: lead.industries,
      idealClient: lead.idealClient,
      referredBy: lead.referredBy,
      firm: lead.details?.firm === true,
      consentAt: lead.consentAt,
      actor,
      note: `Asked on the main site, ${mainAddress}, on ${formatLongDate(lead.createdAt, target.timeZone)}. Sent to you by ${viewer.name}.`,
    });
  } catch (error) {
    // Nothing reached the chair: the person goes back to waiting for one.
    await siteDb(main.id, async (tx) => {
      const rows = await tx.select({ details: schema.leads.details }).from(schema.leads).where(eq(schema.leads.id, lead.id)).limit(1).for("update");
      if (!rows[0]) return;
      const details = { ...rows[0].details };
      delete details.sentTo;
      await tx.update(schema.leads).set({ details }).where(eq(schema.leads.id, lead.id));
    });
    throw error;
  }

  // What the super admin wrote about them comes along.
  for (const note of person.notes) await addNote(target.id, arrived.id, note, actor);

  const sent: SentTo = { ...sentTo, leadId: arrived.id };
  await siteDb(main.id, async (tx) => {
    const rows = await tx.select({ details: schema.leads.details }).from(schema.leads).where(eq(schema.leads.id, lead.id)).limit(1).for("update");
    await tx
      .update(schema.leads)
      .set({ details: { ...(rows[0]?.details ?? lead.details), sentTo: sent }, updatedAt: new Date() })
      .where(eq(schema.leads.id, lead.id));
    await tx.insert(schema.leadEvents).values({
      siteId: main.id,
      leadId: lead.id,
      type: "note",
      note: `Sent to ${choice.chairs} (${choice.address}).`,
      actorUserId: actor.userId,
      actorName: actor.name,
    });
    await recordAudit(
      {
        siteId: main.id,
        actorUserId: actor.userId,
        action: "main_site.person_sent_to_chair",
        targetType: "lead",
        targetId: lead.id,
        metadata: { toSiteId: target.id, toSiteSlug: target.slug, toLeadId: arrived.id },
      },
      tx,
    );
  });

  // The chair's team hears about them as they do about anyone new. Never throws.
  await notifyNewLead({
    site: target,
    leadId: arrived.id,
    kind: lead.kind,
    name: lead.name,
    email: lead.email,
    phone: lead.phone,
    company: lead.company,
    title: lead.title,
    employees: lead.employees,
    revenue: lead.revenue,
    city: lead.city,
    state: lead.state,
    message: lead.message,
    profession: lead.profession,
    industries: lead.industries,
    idealClient: lead.idealClient,
    referredBy: lead.referredBy,
    firm: lead.details?.firm === true,
    sourceLabel: arrived.sourceLabel,
    askedFor: ASKED_FOR[lead.kind],
  });
  return sent;
}


/* ---------- the home site ---------- */

export type HomeChoice = { siteId: string; name: string; address: string };

/** The chair sites that can be the home site (a full account), and which one is. */
export async function loadHomeSite(viewer: Pick<Viewer, "isSuperAdmin">): Promise<{ homeId: string | null; choices: HomeChoice[] }> {
  assertSuperAdmin(viewer);
  const sites = await platformDb()
    .select()
    .from(schema.sites)
    .where(and(eq(schema.sites.kind, "chair"), eq(schema.sites.status, "active")))
    .orderBy(asc(schema.sites.name));
  return {
    homeId: sites.find((site) => site.isHome)?.id ?? null,
    choices: await Promise.all(sites.filter((site) => site.accountLevel !== "free" || site.isHome).map(async (site) => ({ siteId: site.id, name: site.name, address: await primaryAddress(site) }))),
  };
}

/**
 * Names the home site: the chair site whose board takes what is asked on
 * the platform's own site, where no chair is named, and a copy of each
 * request sent from a free chair's page. Null for none: the platform's own
 * board takes its own requests again, and no copy is kept. People already
 * on a board stay where they are.
 */
export async function setHomeSite(viewer: Pick<Viewer, "userId" | "isSuperAdmin">, siteId: string | null): Promise<{ name: string | null }> {
  assertSuperAdmin(viewer);
  return platformDb().transaction(async (tx) => {
    const [chosen] = siteId ? await tx.select().from(schema.sites).where(eq(schema.sites.id, siteId)).for("update") : [null];
    if (siteId && (!chosen || chosen.kind !== "chair" || chosen.status !== "active")) throw new SendToChairError("Choose a chair site.");
    if (chosen && chosen.accountLevel === "free") throw new SendToChairError(`${chosen.name} has a free account. Choose a site with a full account.`);
    const [before] = await tx.select({ id: schema.sites.id }).from(schema.sites).where(eq(schema.sites.isHome, true));
    if (before?.id === (chosen?.id ?? null)) return { name: chosen?.name ?? null };
    // One at a time: the old one lets go first.
    await tx.update(schema.sites).set({ isHome: false }).where(eq(schema.sites.isHome, true));
    if (chosen) await tx.update(schema.sites).set({ isHome: true }).where(eq(schema.sites.id, chosen.id));
    await recordAudit({ siteId: chosen?.id ?? before?.id ?? null, actorUserId: viewer.userId, action: "home_site.changed", targetType: "site", targetId: chosen?.id ?? "none", metadata: { from: before?.id ?? null, to: chosen?.id ?? null } }, tx);
    return { name: chosen?.name ?? null };
  });
}
