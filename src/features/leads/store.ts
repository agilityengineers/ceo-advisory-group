import "server-only";
import { and, asc, count, desc, eq, inArray } from "drizzle-orm";
import { memberCan } from "@/server/auth/permissions";
import { recordAudit } from "@/server/audit";
import { siteProfessions } from "@/features/advisors/store";
import { readIndustries } from "@/features/industries/rules";
import { schema, siteDb, type SiteTx } from "@/server/db/client";
import type { CameThrough, SiteRole } from "@/server/db/schema";
import { hasSeveralDomains } from "@/server/more-domains";
import { stripPort } from "@/server/tenancy/host";
import {
  DEFAULT_NOT_A_FIT_DAYS,
  DEFAULT_STAGES,
  daysUntilLeaving,
  hasLeftBoard,
  leavesBoardAt,
  MAIN_SITE_STAGES,
  MAX_STAGES,
  placeLine,
  professionChoices,
  readSentTo,
  sourceLabel,
  type AddPersonInput,
  type Kind,
  type SentTo,
  type Source,
} from "./rules";

/**
 * The Guests & leads board: its stages, the people on it, and what
 * happened to each of them.
 *
 * Everything goes through the site's own door, so a stage or a person
 * from another site finds nothing. `createLead` is the one way a person
 * arrives, whichever page they came from.
 */

export class LeadsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LeadsError";
  }
}

export type Actor = { userId: string; name: string };

export type StageView = { id: string; name: string; isNotAFit: boolean };

type StageRow = typeof schema.leadStages.$inferSelect;
type LeadRow = typeof schema.leads.$inferSelect;

const toStage = (row: StageRow): StageView => ({ id: row.id, name: row.name, isNotAFit: row.isNotAFit });

/* ------------------------------------------------------------------ the board's own set-up */

/**
 * Gives a site its starting stages the first time its board is needed:
 * the eight a chair's board starts with, or the platform's own site's
 * shorter list. The site's row is held while it runs, so two first
 * requests at the same moment cannot both add them.
 */
export async function ensureBoard(tx: SiteTx, siteId: string): Promise<StageRow[]> {
  const read = () => tx.select().from(schema.leadStages).orderBy(asc(schema.leadStages.sort), asc(schema.leadStages.createdAt));
  const found = await read();
  if (found.length > 0) return found;
  const site = await tx.select({ kind: schema.sites.kind }).from(schema.sites).where(eq(schema.sites.id, siteId)).for("update");
  const again = await read();
  if (again.length > 0) return again;
  const starting: readonly string[] = site[0]?.kind === "main" ? MAIN_SITE_STAGES : DEFAULT_STAGES;
  await tx.insert(schema.leadStages).values(starting.map((name, sort) => ({ siteId, name, sort, isNotAFit: sort === starting.length - 1 })));
  await tx.insert(schema.leadBoardSettings).values({ siteId }).onConflictDoNothing();
  return read();
}

/** Where a new person starts: the first stage that is not the "not a fit" stage. */
export function firstStage<T extends { isNotAFit: boolean }>(stages: T[]): T {
  const first = stages.find((stage) => !stage.isNotAFit) ?? stages[0];
  if (!first) throw new LeadsError("The board has no stages.");
  return first;
}

async function boardSettings(tx: SiteTx, siteId: string) {
  const rows = await tx.select().from(schema.leadBoardSettings).limit(1);
  if (rows[0]) return rows[0];
  await tx.insert(schema.leadBoardSettings).values({ siteId }).onConflictDoNothing();
  return (await tx.select().from(schema.leadBoardSettings).limit(1))[0] ?? { siteId, notAFitDays: DEFAULT_NOT_A_FIT_DAYS, notifyOffMemberIds: [], updatedAt: new Date() };
}

/* ------------------------------------------------------------------ a new person */

export type NewLead = {
  siteId: string;
  kind: Kind;
  /** The page they came from, and what to add after it: a program, an industry, an event or a name. */
  source: Source;
  sourceDetail?: string | null;
  name: string;
  email?: string | null;
  phone?: string | null;
  company?: string | null;
  title?: string | null;
  employees?: string | null;
  revenue?: string | null;
  /** Where the person is, when the form asked: a city, and a US state's two-letter code. */
  city?: string | null;
  state?: string | null;
  message?: string | null;
  /** A professional service leader's answers: their profession and the industries they serve. */
  profession?: string | null;
  industries?: readonly string[] | null;
  idealClient?: string | null;
  referredBy?: string | null;
  /** The form called the company a firm: the board does too. */
  firm?: boolean;
  /** The program the request was about, for the Group filter. */
  programId?: string | null;
  /** The meeting a guest asked about. */
  meetingPageId?: string | null;
  /** Extras a later step attaches, such as the event or the advisor asked for. */
  details?: Record<string, unknown>;
  /** The address of the site they sent the form from. */
  arrivedOn?: string | null;
  /**
   * How they reached this board, when not from the site's own pages. Only
   * the home site's board has the other two: a request from the platform's
   * own site, or a copy of one sent from a free chair's page.
   */
  cameThrough?: CameThrough;
  /** For a copy: the free chair's site, and their name. */
  viaSiteId?: string | null;
  viaChair?: string | null;
  /** The person ticked the consent box on a public form. */
  consent?: boolean;
  /** When they ticked it, for a person who arrives here from another board. Left out, now. */
  consentAt?: Date | null;
  /** The stage to start in. Left out, the site's first stage. */
  stageId?: string | null;
  /** Somebody on the team adding the person by hand. Left out, the person sent a form. */
  actor?: Actor | null;
  /** A first note, kept in the person's history. */
  note?: string | null;
};

export type CreatedLead = { id: string; stage: StageView; sourceLabel: string };

const clean = (value: string | null | undefined, max: number): string | null => {
  const text = (value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
  return text || null;
};

/**
 * Puts a person on a site's board. Every page that takes a request uses
 * this: group meeting pages, the CEO interview form, and later speaker
 * pages, events, Trusted Advisor introductions and landing pages.
 *
 * It only stores the person. Telling the team is `notifyNewLead` in
 * notify.ts, which the caller runs once this has returned.
 */
export async function createLead(input: NewLead): Promise<CreatedLead> {
  const name = clean(input.name, 160);
  if (!name) throw new LeadsError("Enter the person's name.");
  const label = sourceLabel(input.source, input.sourceDetail);
  return siteDb(input.siteId, async (tx) => {
    const stages = await ensureBoard(tx, input.siteId);
    const stage = (input.stageId ? stages.find((candidate) => candidate.id === input.stageId) : null) ?? firstStage(stages);
    const now = new Date();
    const message = (input.message ?? "").replace(/\r\n/g, "\n").trim().slice(0, 4000) || null;
    const [lead] = await tx
      .insert(schema.leads)
      .values({
        siteId: input.siteId,
        kind: input.kind,
        stageId: stage.id,
        stageEnteredAt: now,
        name,
        email: clean(input.email, 254)?.toLowerCase() ?? null,
        phone: clean(input.phone, 40),
        company: clean(input.company, 160),
        title: clean(input.title, 160),
        employees: clean(input.employees, 40),
        revenue: clean(input.revenue, 40),
        city: clean(input.city, 120),
        state: clean(input.state, 40),
        message,
        profession: clean(input.profession, 80),
        industries: readIndustries(input.industries ?? []),
        idealClient: clean(input.idealClient, 300),
        referredBy: clean(input.referredBy, 160),
        source: input.source,
        sourceLabel: label,
        arrivedOn: clean(stripPort(input.arrivedOn ?? ""), 253),
        cameThrough: input.cameThrough ?? "own",
        viaSiteId: input.viaSiteId ?? null,
        viaChair: clean(input.viaChair, 160),
        programId: input.programId ?? null,
        meetingPageId: input.meetingPageId ?? null,
        details: input.firm ? { ...input.details, firm: true } : (input.details ?? {}),
        consentAt: input.consentAt ?? (input.consent ? now : null),
        createdByUserId: input.actor?.userId ?? null,
      })
      .returning({ id: schema.leads.id });
    await tx.insert(schema.leadEvents).values({
      siteId: input.siteId,
      leadId: lead.id,
      type: "created",
      toStage: stage.name,
      actorUserId: input.actor?.userId ?? null,
      actorName: input.actor?.name ?? null,
    });
    const note = (input.note ?? "").replace(/\r\n/g, "\n").trim().slice(0, 2000);
    if (note && input.actor) {
      await tx.insert(schema.leadEvents).values({
        siteId: input.siteId,
        leadId: lead.id,
        type: "note",
        note,
        actorUserId: input.actor.userId,
        actorName: input.actor.name,
      });
    }
    return { id: lead.id, stage: toStage(stage), sourceLabel: label };
  });
}

/** "Add a person" on the board. */
export async function addPerson(siteId: string, values: AddPersonInput, actor: Actor): Promise<CreatedLead> {
  const programId = values.programId
    ? ((
        await siteDb(siteId, (tx) => tx.select({ id: schema.programs.id }).from(schema.programs).where(eq(schema.programs.id, values.programId)).limit(1))
      )[0]?.id ?? null)
    : null;
  const stage = await siteDb(siteId, async (tx) => (await ensureBoard(tx, siteId)).find((candidate) => candidate.id === values.stageId));
  if (!stage) throw new LeadsError("That stage is no longer on your board. Choose another.");
  return createLead({
    siteId,
    kind: values.kind,
    source: "manual",
    name: values.name,
    email: values.email,
    phone: values.phone,
    company: values.company,
    title: values.title,
    employees: values.employees,
    revenue: values.revenue,
    programId,
    stageId: stage.id,
    actor,
    note: values.note,
  });
}

/* ------------------------------------------------------------------ reading the board */

export type Card = {
  id: string;
  stageId: string;
  kind: Kind;
  name: string;
  company: string;
  source: Source;
  sourceLabel: string;
  programId: string | null;
  employees: string;
  revenue: string;
  /** "Atlanta, GA", when the form asked where the person is. */
  place: string;
  profession: string;
  /** The industries a professional service leader serves. */
  industries: string[];
  /** Days until the person leaves the board, for someone in the "not a fit" stage. */
  leavesInDays: number | null;
  /** How they reached the board: from the site's own pages, the platform's own site, or another chair's page. */
  cameThrough: CameThrough;
  /** For a copy from a free chair's page: that chair's name. */
  viaChair: string;
  /** When they asked. */
  arrivedAt: string;
};

export type LeftPerson = {
  id: string;
  kind: Kind;
  name: string;
  company: string;
  sourceLabel: string;
  /** When they left the board. */
  leftAt: string;
};

/** Somebody on the platform's own board whom the super admin has sent to a chair. */
export type SentPerson = {
  id: string;
  name: string;
  company: string;
  sentTo: SentTo;
};

export type TeamMember = {
  memberId: string;
  name: string;
  email: string;
  role: SiteRole;
  /** An assistant only gets the email while they can use this board. */
  canUseBoard: boolean;
  /** Ticked under "Email when someone new arrives". */
  notify: boolean;
};

export type Board = {
  stages: StageView[];
  cards: Card[];
  left: LeftPerson[];
  /** People sent on to a chair, newest first. Only the platform's own board ever has any. */
  sent: SentPerson[];
  notAFitDays: number;
  team: TeamMember[];
  /** The programs to offer under "Group": those the site's groups, meetings and people belong to. */
  groups: { id: string; short: string }[];
  /** The professions to offer under "Profession": those of the people on the board, in the site's own order first. */
  professions: string[];
};

const toCard = (lead: LeadRow, stage: StageRow | undefined, days: number, now: Date): Card => ({
  id: lead.id,
  stageId: lead.stageId,
  kind: lead.kind,
  name: lead.name,
  company: lead.company ?? "",
  source: lead.source,
  sourceLabel: lead.sourceLabel,
  programId: lead.programId,
  employees: lead.employees ?? "",
  revenue: lead.revenue ?? "",
  place: placeLine(lead.city, lead.state),
  profession: lead.profession ?? "",
  industries: readIndustries(lead.industries),
  leavesInDays: stage?.isNotAFit ? daysUntilLeaving(lead.stageEnteredAt, days, now) : null,
  cameThrough: lead.cameThrough,
  viaChair: lead.viaChair ?? "",
  arrivedAt: lead.createdAt.toISOString(),
});

/** The chairs, co-chairs and assistants of a site, with whether each is told about new people. */
export async function loadBoardTeam(tx: SiteTx, siteId: string): Promise<TeamMember[]> {
  const settings = await boardSettings(tx, siteId);
  const off = new Set(settings.notifyOffMemberIds);
  const rows = await tx
    .select({
      memberId: schema.siteMembers.id,
      role: schema.siteMembers.role,
      capabilities: schema.siteMembers.capabilities,
      email: schema.users.email,
      userFirst: schema.users.firstName,
      userLast: schema.users.lastName,
      profileFirst: schema.chairProfiles.firstName,
      profileLast: schema.chairProfiles.lastName,
    })
    .from(schema.siteMembers)
    .innerJoin(schema.users, eq(schema.users.id, schema.siteMembers.userId))
    .leftJoin(schema.chairProfiles, eq(schema.chairProfiles.memberId, schema.siteMembers.id))
    .where(and(eq(schema.siteMembers.status, "active"), inArray(schema.siteMembers.role, ["chair", "co_chair", "assistant"])))
    .orderBy(asc(schema.siteMembers.createdAt));
  const order: Record<string, number> = { chair: 0, co_chair: 1, assistant: 2 };
  return rows
    .map((row, index) => {
      const canUseBoard = memberCan(row.role, row.capabilities, "leads.work");
      return {
        index,
        member: {
          memberId: row.memberId,
          name:
            [row.profileFirst, row.profileLast].filter(Boolean).join(" ").trim() ||
            [row.userFirst, row.userLast].filter(Boolean).join(" ").trim() ||
            row.email,
          email: row.email,
          role: row.role,
          canUseBoard,
          notify: canUseBoard && !off.has(row.memberId),
        },
      };
    })
    .sort((a, b) => order[a.member.role] - order[b.member.role] || a.index - b.index)
    .map(({ member }) => member);
}

/**
 * The board as it stands at `now`. Who has left it is worked out here,
 * from when each person was placed in the "not a fit" stage: nothing runs
 * in the background and nobody is deleted.
 */
export async function loadBoard(siteId: string, now: Date = new Date()): Promise<Board> {
  return siteDb(siteId, async (tx) => {
    const stages = await ensureBoard(tx, siteId);
    const settings = await boardSettings(tx, siteId);
    const days = settings.notAFitDays;
    const byId = new Map(stages.map((stage) => [stage.id, stage]));
    const people = await tx.select().from(schema.leads).orderBy(desc(schema.leads.stageEnteredAt), desc(schema.leads.createdAt));

    const cards: Card[] = [];
    const left: LeftPerson[] = [];
    const sent: SentPerson[] = [];
    for (const person of people) {
      const stage = byId.get(person.stageId);
      const sentTo = readSentTo(person.details);
      if (sentTo) {
        // They are on a chair's board now: here they are a record of where they went.
        sent.push({ id: person.id, name: person.name, company: person.company ?? "", sentTo });
      } else if (stage && hasLeftBoard(stage, person.stageEnteredAt, days, now)) {
        left.push({
          id: person.id,
          kind: person.kind,
          name: person.name,
          company: person.company ?? "",
          sourceLabel: person.sourceLabel,
          leftAt: leavesBoardAt(person.stageEnteredAt, days).toISOString(),
        });
      } else {
        cards.push(toCard(person, stage, days, now));
      }
    }

    const [groupPrograms, meetingPrograms] = await Promise.all([
      tx.selectDistinct({ id: schema.groups.programId }).from(schema.groups),
      tx.selectDistinct({ id: schema.meetingPages.programId }).from(schema.meetingPages),
    ]);
    const used = new Set(
      [...groupPrograms, ...meetingPrograms, ...people.map((person) => ({ id: person.programId }))].flatMap((row) => (row.id ? [row.id] : [])),
    );
    const programs = await tx
      .select({ id: schema.programs.id, short: schema.programs.short })
      .from(schema.programs)
      .where(eq(schema.programs.hasProgram, true))
      .orderBy(asc(schema.programs.sort));

    return {
      stages: stages.map(toStage),
      cards,
      left: left.sort((a, b) => b.leftAt.localeCompare(a.leftAt)),
      sent: sent.sort((a, b) => b.sentTo.at.localeCompare(a.sentTo.at)),
      notAFitDays: days,
      team: await loadBoardTeam(tx, siteId),
      groups: programs.filter((program) => used.has(program.id)),
      professions: professionChoices(await siteProfessions(tx, "draft"), cards.map((card) => card.profession)),
    };
  });
}

export type PersonEvent = {
  id: number;
  type: "created" | "moved" | "note" | "seat";
  fromStage: string;
  toStage: string;
  note: string;
  /** Who did it. Empty when the person sent the form themselves. */
  actorName: string;
  at: string;
};

export type Person = {
  id: string;
  kind: Kind;
  stageId: string;
  name: string;
  email: string;
  phone: string;
  company: string;
  title: string;
  employees: string;
  revenue: string;
  /** Where the person is, when the form asked. `state` is a US state's two-letter code. */
  city: string;
  state: string;
  message: string;
  profession: string;
  industries: string[];
  idealClient: string;
  referredBy: string;
  /** The form called their company a firm. */
  firm: boolean;
  source: Source;
  sourceLabel: string;
  /** Which of the site's addresses they sent the form on. Empty while the site has one domain at most. */
  arrivedOn: string;
  /** The program the request was about, by its short name. */
  group: string;
  /** The meeting a guest asked about, when that page still exists. */
  meeting: { id: string; headline: string; date: string; slug: string; published: boolean } | null;
  seatConfirmed: boolean;
  createdAt: string;
  /** Set when the person has left the board: when they left. */
  leftAt: string | null;
  leavesInDays: number | null;
  /** On the platform's own board: the chair this person was sent to, once they have been. */
  sentTo: SentTo | null;
  events: PersonEvent[];
};

const docText = (doc: Record<string, unknown> | null | undefined, key: string): string => {
  const value = doc?.[key];
  return typeof value === "string" ? value : "";
};

/** Everything the person view shows: their answers, where they came from, and their history. */
export async function loadPerson(siteId: string, leadId: string, now: Date = new Date()): Promise<Person | null> {
  const severalDomains = await hasSeveralDomains(siteId);
  return siteDb(siteId, async (tx) => {
    const rows = await tx
      .select({ lead: schema.leads, stage: schema.leadStages, program: schema.programs.short, meeting: schema.meetingPages })
      .from(schema.leads)
      .innerJoin(schema.leadStages, eq(schema.leadStages.id, schema.leads.stageId))
      .leftJoin(schema.programs, eq(schema.programs.id, schema.leads.programId))
      .leftJoin(schema.meetingPages, eq(schema.meetingPages.id, schema.leads.meetingPageId))
      .where(eq(schema.leads.id, leadId))
      .limit(1);
    const found = rows[0];
    if (!found) return null;
    const { lead, stage, meeting } = found;
    const days = (await boardSettings(tx, siteId)).notAFitDays;
    const events = await tx
      .select()
      .from(schema.leadEvents)
      .where(eq(schema.leadEvents.leadId, leadId))
      .orderBy(desc(schema.leadEvents.createdAt), desc(schema.leadEvents.id));
    const left = hasLeftBoard(stage, lead.stageEnteredAt, days, now);
    const shown = meeting ? (meeting.published ?? meeting.draft) : null;
    return {
      id: lead.id,
      kind: lead.kind,
      stageId: lead.stageId,
      name: lead.name,
      email: lead.email ?? "",
      phone: lead.phone ?? "",
      company: lead.company ?? "",
      title: lead.title ?? "",
      employees: lead.employees ?? "",
      revenue: lead.revenue ?? "",
      city: lead.city ?? "",
      state: lead.state ?? "",
      message: lead.message ?? "",
      profession: lead.profession ?? "",
      industries: readIndustries(lead.industries),
      idealClient: lead.idealClient ?? "",
      referredBy: lead.referredBy ?? "",
      firm: lead.details?.firm === true,
      source: lead.source,
      sourceLabel: lead.sourceLabel,
      arrivedOn: severalDomains ? (lead.arrivedOn ?? "") : "",
      group: found.program ?? "",
      meeting: meeting
        ? { id: meeting.id, headline: docText(shown, "headline"), date: docText(shown, "date"), slug: meeting.slug, published: meeting.status === "published" }
        : null,
      seatConfirmed: lead.seatConfirmed,
      createdAt: lead.createdAt.toISOString(),
      leftAt: left ? leavesBoardAt(lead.stageEnteredAt, days).toISOString() : null,
      leavesInDays: stage.isNotAFit && !left ? daysUntilLeaving(lead.stageEnteredAt, days, now) : null,
      sentTo: readSentTo(lead.details),
      events: events.map((event) => ({
        id: event.id,
        type: event.type,
        fromStage: event.fromStage ?? "",
        toStage: event.toStage ?? "",
        note: event.note ?? "",
        actorName: event.actorName ?? "",
        at: event.createdAt.toISOString(),
      })),
    };
  });
}

/* ------------------------------------------------------------------ working with a person */

async function leadWithStage(tx: SiteTx, leadId: string) {
  const rows = await tx
    .select({ lead: schema.leads, stage: schema.leadStages })
    .from(schema.leads)
    .innerJoin(schema.leadStages, eq(schema.leadStages.id, schema.leads.stageId))
    .where(eq(schema.leads.id, leadId))
    .limit(1)
    .for("update", { of: schema.leads });
  return rows[0] ?? null;
}

/**
 * Moves a person to another stage and records it. Moving somebody who has
 * left the board brings them back: the days count again from now.
 */
export async function moveLead(siteId: string, leadId: string, stageId: string, actor: Actor): Promise<{ moved: boolean; stage: StageView }> {
  return siteDb(siteId, async (tx) => {
    const found = await leadWithStage(tx, leadId);
    if (!found) throw new LeadsError("That person is no longer on your board.");
    const target = (await tx.select().from(schema.leadStages).where(eq(schema.leadStages.id, stageId)).limit(1))[0];
    if (!target) throw new LeadsError("That stage is no longer on your board.");
    if (target.id === found.stage.id) return { moved: false, stage: toStage(target) };
    const now = new Date();
    await tx.update(schema.leads).set({ stageId: target.id, stageEnteredAt: now, updatedAt: now }).where(eq(schema.leads.id, leadId));
    await tx.insert(schema.leadEvents).values({
      siteId,
      leadId,
      type: "moved",
      fromStage: found.stage.name,
      toStage: target.name,
      actorUserId: actor.userId,
      actorName: actor.name,
    });
    return { moved: true, stage: toStage(target) };
  });
}

/** Brings back somebody who left the board: they return to the first stage. */
export async function bringBack(siteId: string, leadId: string, actor: Actor): Promise<StageView> {
  const first = await siteDb(siteId, async (tx) => firstStage(await ensureBoard(tx, siteId)));
  await moveLead(siteId, leadId, first.id, actor);
  return toStage(first);
}

export async function addNote(siteId: string, leadId: string, note: string, actor: Actor): Promise<void> {
  const text = note.replace(/\r\n/g, "\n").trim();
  if (!text) throw new LeadsError("Write a note first.");
  if (text.length > 2000) throw new LeadsError("Keep a note to 2,000 characters or fewer.");
  await siteDb(siteId, async (tx) => {
    const found = await leadWithStage(tx, leadId);
    if (!found) throw new LeadsError("That person is no longer on your board.");
    await tx.insert(schema.leadEvents).values({ siteId, leadId, type: "note", note: text, actorUserId: actor.userId, actorName: actor.name });
    await tx.update(schema.leads).set({ updatedAt: new Date() }).where(eq(schema.leads.id, leadId));
  });
}

/** "Seat confirmed for this meeting": one guest seat fewer is left on that meeting. */
export async function setSeatConfirmed(siteId: string, leadId: string, confirmed: boolean, actor: Actor): Promise<void> {
  await siteDb(siteId, async (tx) => {
    const found = await leadWithStage(tx, leadId);
    if (!found) throw new LeadsError("That person is no longer on your board.");
    if (found.lead.kind !== "guest" || !found.lead.meetingPageId) {
      throw new LeadsError("A seat can only be confirmed for a guest who asked about a meeting.");
    }
    if (found.lead.seatConfirmed === confirmed) return;
    await tx.update(schema.leads).set({ seatConfirmed: confirmed, updatedAt: new Date() }).where(eq(schema.leads.id, leadId));
    await tx.insert(schema.leadEvents).values({
      siteId,
      leadId,
      type: "seat",
      note: confirmed ? "Seat confirmed" : "Seat no longer confirmed",
      actorUserId: actor.userId,
      actorName: actor.name,
    });
  });
}

/** How many guests have a confirmed seat at each of the given meetings. */
export async function confirmedSeats(tx: SiteTx, meetingPageIds: string[]): Promise<Map<string, number>> {
  if (meetingPageIds.length === 0) return new Map();
  const rows = await tx
    .select({ meetingPageId: schema.leads.meetingPageId, taken: count() })
    .from(schema.leads)
    .where(and(inArray(schema.leads.meetingPageId, meetingPageIds), eq(schema.leads.seatConfirmed, true), eq(schema.leads.kind, "guest")))
    .groupBy(schema.leads.meetingPageId);
  return new Map(rows.flatMap((row) => (row.meetingPageId ? [[row.meetingPageId, Number(row.taken)] as const] : [])));
}

/** Guest seats left on a meeting: its guest seats, less the guests whose seat is confirmed. Never below zero. */
export function seatsLeft(guestSeats: number, confirmed: number): number {
  return Math.max(0, guestSeats - confirmed);
}

/* ------------------------------------------------------------------ the site's own stages */

async function audit(tx: SiteTx, siteId: string, actor: Actor, action: string, metadata: Record<string, unknown>) {
  await recordAudit({ siteId, actorUserId: actor.userId, action, targetType: "lead_stage", metadata }, tx);
}

export async function renameStage(siteId: string, stageId: string, name: string, actor: Actor): Promise<void> {
  await siteDb(siteId, async (tx) => {
    const updated = await tx.update(schema.leadStages).set({ name }).where(eq(schema.leadStages.id, stageId)).returning({ id: schema.leadStages.id });
    if (updated.length === 0) throw new LeadsError("That stage is no longer on your board.");
    await audit(tx, siteId, actor, "leads.stage_renamed", { stageId, name });
  });
}

/** Adds a stage just before the "not a fit" stage, so that one stays last unless the chair moves it. */
export async function addStage(siteId: string, name: string, actor: Actor): Promise<StageView> {
  return siteDb(siteId, async (tx) => {
    const stages = await ensureBoard(tx, siteId);
    if (stages.length >= MAX_STAGES) throw new LeadsError(`A board can have ${MAX_STAGES} stages. Remove one to add another.`);
    const last = stages[stages.length - 1];
    const at = last?.isNotAFit ? stages.length - 1 : stages.length;
    const [made] = await tx.insert(schema.leadStages).values({ siteId, name, sort: at }).returning();
    const order = [...stages.slice(0, at).map((stage) => stage.id), made.id, ...stages.slice(at).map((stage) => stage.id)];
    for (const [sort, id] of order.entries()) await tx.update(schema.leadStages).set({ sort }).where(eq(schema.leadStages.id, id));
    await audit(tx, siteId, actor, "leads.stage_added", { stageId: made.id, name });
    return toStage(made);
  });
}

/** Puts the stages in the order given. Every stage must be named exactly once. */
export async function reorderStages(siteId: string, order: string[], actor: Actor): Promise<void> {
  await siteDb(siteId, async (tx) => {
    const stages = await ensureBoard(tx, siteId);
    const known = new Set(stages.map((stage) => stage.id));
    if (order.length !== stages.length || new Set(order).size !== order.length || order.some((id) => !known.has(id))) {
      throw new LeadsError("Your stages changed while you were working. Reload the page and try again.");
    }
    for (const [sort, id] of order.entries()) await tx.update(schema.leadStages).set({ sort }).where(eq(schema.leadStages.id, id));
    await audit(tx, siteId, actor, "leads.stages_reordered", { order });
  });
}

/**
 * Removes a stage. A stage with people in it stays until they are moved,
 * and that counts people who have left the board too: they are still in
 * the records. The "not a fit" stage itself is never removed.
 */
export async function removeStage(siteId: string, stageId: string, actor: Actor): Promise<void> {
  await siteDb(siteId, async (tx) => {
    const stages = await ensureBoard(tx, siteId);
    const stage = stages.find((candidate) => candidate.id === stageId);
    if (!stage) throw new LeadsError("That stage is no longer on your board.");
    if (stage.isNotAFit) {
      throw new LeadsError(`${stage.name} is the stage people leave the board from. You can rename it, but it cannot be removed.`);
    }
    if (stages.filter((candidate) => !candidate.isNotAFit).length <= 1) {
      throw new LeadsError("Your board needs at least one stage for new people to start in.");
    }
    const [{ people }] = await tx.select({ people: count() }).from(schema.leads).where(eq(schema.leads.stageId, stageId));
    if (Number(people) > 0) {
      const n = Number(people);
      throw new LeadsError(`${stage.name} has ${n} ${n === 1 ? "person" : "people"} in it. Move them to another stage first, then remove it.`);
    }
    await tx.delete(schema.leadStages).where(eq(schema.leadStages.id, stageId));
    const rest = stages.filter((candidate) => candidate.id !== stageId);
    for (const [sort, kept] of rest.entries()) await tx.update(schema.leadStages).set({ sort }).where(eq(schema.leadStages.id, kept.id));
    await audit(tx, siteId, actor, "leads.stage_removed", { stageId, name: stage.name });
  });
}

export async function setNotAFitDays(siteId: string, days: number, actor: Actor): Promise<void> {
  await siteDb(siteId, async (tx) => {
    await ensureBoard(tx, siteId);
    await boardSettings(tx, siteId);
    await tx.update(schema.leadBoardSettings).set({ notAFitDays: days, updatedAt: new Date() }).where(eq(schema.leadBoardSettings.siteId, siteId));
    await recordAudit({ siteId, actorUserId: actor.userId, action: "leads.not_a_fit_days_set", metadata: { days } }, tx);
  });
}

/** Ticks or unticks one person under "Email when someone new arrives". */
export async function setNotify(siteId: string, memberId: string, on: boolean, actor: Actor): Promise<void> {
  await siteDb(siteId, async (tx) => {
    const team = await loadBoardTeam(tx, siteId);
    const member = team.find((candidate) => candidate.memberId === memberId);
    if (!member) throw new LeadsError("That person is no longer part of this site.");
    if (on && !member.canUseBoard) throw new LeadsError(`${member.name} cannot use this board, so they cannot be sent its email.`);
    const settings = await boardSettings(tx, siteId);
    const off = new Set(settings.notifyOffMemberIds);
    if (on) off.delete(memberId);
    else off.add(memberId);
    await tx
      .update(schema.leadBoardSettings)
      .set({ notifyOffMemberIds: [...off], updatedAt: new Date() })
      .where(eq(schema.leadBoardSettings.siteId, siteId));
    await recordAudit(
      { siteId, actorUserId: actor.userId, action: "leads.notify_changed", targetType: "member", targetId: memberId, metadata: { on } },
      tx,
    );
  });
}
