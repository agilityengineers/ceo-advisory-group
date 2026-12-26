import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { newLeadRecipients, notifyNewLead } from "@/features/leads/notify";
import { allowPublicForm, honeypotTripped, RATE_LIMIT, visitorAddress } from "@/features/leads/protect";
import {
  addPersonSchema,
  daysSchema,
  daysUntilLeaving,
  DEFAULT_STAGES,
  emailAddress,
  hasLeftBoard,
  leavingNote,
  phoneNumber,
  sizeLine,
  sourceLabel,
  stageNameSchema,
} from "@/features/leads/rules";
import {
  addNote,
  addPerson,
  addStage,
  bringBack,
  createLead,
  LeadsError,
  loadBoard,
  loadPerson,
  moveLead,
  removeStage,
  renameStage,
  reorderStages,
  seatsLeft,
  setNotAFitDays,
  setNotify,
  setSeatConfirmed,
  type Actor,
} from "@/features/leads/store";
import { makeSiteContext } from "@/server/auth/guards";
import { platformDb, schema, siteDb } from "@/server/db/client";
import { getSiteFeatures } from "@/server/features";
import { fakeWorld, resetFakeWorld } from "@/server/services/fake-world";
import { makeMember, makeSite, makeUser, resetDatabase, switchOn } from "./helpers";

const DAY = 24 * 60 * 60 * 1000;

async function world(slug = "alpha") {
  const site = await makeSite(slug);
  const chair = await makeMember(site.id, "chair", `chair@${slug}.test`);
  const actor: Actor = { userId: chair.user.id, name: "Ann Chair" };
  const guest = (name = "Gia Guest", extra: Partial<Parameters<typeof createLead>[0]> = {}) =>
    createLead({ siteId: site.id, kind: "guest", source: "meeting", sourceDetail: "Chief Executive", name, email: "gia@example.com", ...extra });
  return { site, chair, actor, guest };
}

const stageNamed = async (siteId: string, name: string) => (await loadBoard(siteId)).stages.find((stage) => stage.name === name)!;

async function refusal(work: Promise<unknown>): Promise<string> {
  const error = await work.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(LeadsError);
  return (error as LeadsError).message;
}

describe("the board's rules, on their own", () => {
  it("starts every site with the eight stages, the last of them the not a fit stage", () => {
    expect(DEFAULT_STAGES).toEqual([
      "New request",
      "Initial call",
      "Information exchange",
      "Invited to a meeting",
      "Selection interview",
      "Signed member",
      "Holding pattern",
      "Not a fit",
    ]);
  });

  it("says where a person came from the way the cards do", () => {
    expect(sourceLabel("meeting", "Chief Executive")).toBe("Group meeting page · Chief Executive");
    expect(sourceLabel("landing", "Manufacturing")).toBe("Landing page · Manufacturing");
    expect(sourceLabel("event", "Spring summit")).toBe("Event page · Spring summit");
    expect(sourceLabel("advisors", "Lee Park")).toBe("Trusted Advisors page · Lee Park");
    expect(sourceLabel("speaker", "Dr. Ray")).toBe("Speaker page · Dr. Ray");
    expect(sourceLabel("chair")).toBe("Chair page");
    expect(sourceLabel("front", "  ")).toBe("Front page");
  });

  it("prints a person's company size from what was given", () => {
    expect(sizeLine("11 to 50", "$1M to $4M")).toBe("11 to 50 employees · $1M to $4M");
    expect(sizeLine("11 to 50", "")).toBe("11 to 50 employees");
    expect(sizeLine(null, "Over $20M")).toBe("Over $20M");
    expect(sizeLine("", null)).toBe("");
  });

  it("works out when someone in the not a fit stage leaves the board", () => {
    const entered = new Date("2026-03-01T12:00:00Z");
    const notAFit = { isNotAFit: true };
    expect(hasLeftBoard(notAFit, entered, 14, new Date(entered.getTime() + 14 * DAY - 1))).toBe(false);
    expect(hasLeftBoard(notAFit, entered, 14, new Date(entered.getTime() + 14 * DAY))).toBe(true);
    // Any other stage never times out.
    expect(hasLeftBoard({ isNotAFit: false }, entered, 14, new Date(entered.getTime() + 400 * DAY))).toBe(false);

    expect(daysUntilLeaving(entered, 14, entered)).toBe(14);
    expect(daysUntilLeaving(entered, 14, new Date(entered.getTime() + 3 * DAY + 1))).toBe(11);
    expect(daysUntilLeaving(entered, 14, new Date(entered.getTime() + 14 * DAY - 60_000))).toBe(1);
    expect(leavingNote(3)).toBe("Leaves the board in 3 days");
    expect(leavingNote(1)).toBe("Leaves the board in 1 day");
  });

  it("checks what forms send", () => {
    expect(emailAddress.parse("  Jane@Example.COM ")).toBe("jane@example.com");
    expect(emailAddress.safeParse("jane@").success).toBe(false);
    expect(emailAddress.safeParse("jane example.com").success).toBe(false);
    expect(phoneNumber.parse(" (404) 555-0100 ")).toBe("(404) 555-0100");
    expect(phoneNumber.safeParse("555").success).toBe(false);
    expect(phoneNumber.safeParse("call me maybe").success).toBe(false);
    expect(stageNameSchema.parse("  First   call ")).toBe("First call");
    expect(stageNameSchema.safeParse("   ").success).toBe(false);
    expect(daysSchema.parse("21")).toBe(21);
    expect(daysSchema.safeParse("0").success).toBe(false);
    expect(daysSchema.safeParse("2.5").success).toBe(false);
    expect(daysSchema.safeParse("400").success).toBe(false);
    expect(seatsLeft(4, 1)).toBe(3);
    expect(seatsLeft(2, 5)).toBe(0);
  });

  it("spots the hidden field and reads the visitor's address", () => {
    const filled = new FormData();
    filled.set("website", "https://spam.example");
    expect(honeypotTripped(filled)).toBe(true);
    const empty = new FormData();
    empty.set("website", "  ");
    expect(honeypotTripped(empty)).toBe(false);
    expect(honeypotTripped(new FormData())).toBe(false);

    // The address the request proxy worked out wins.
    expect(visitorAddress(new Headers({ "x-cag-visitor": "198.51.100.7", "x-forwarded-for": "203.0.113.9" }))).toBe("198.51.100.7");
    // Without it, the first entry is not believed: anyone can write it.
    expect(visitorAddress(new Headers({ "x-forwarded-for": "203.0.113.9, 10.0.0.1" }))).toBe("10.0.0.1");
    expect(visitorAddress(new Headers())).toBe("unknown");
  });
});

describe("Guests & leads", () => {
  beforeEach(async () => {
    await resetDatabase();
    resetFakeWorld();
  });

  it("gives a site its eight stages once, however often the board is read", async () => {
    const { site } = await world();
    const first = await loadBoard(site.id);
    await Promise.all([loadBoard(site.id), loadBoard(site.id), loadBoard(site.id)]);
    const again = await loadBoard(site.id);
    expect(again.stages.map((stage) => stage.name)).toEqual([...DEFAULT_STAGES]);
    expect(again.stages.map((stage) => stage.id)).toEqual(first.stages.map((stage) => stage.id));
    expect(again.stages.filter((stage) => stage.isNotAFit).map((stage) => stage.name)).toEqual(["Not a fit"]);
    expect(again.notAFitDays).toBe(14);
  });

  it("puts a new person in the site's first stage, with their kind, their source and a first line of history", async () => {
    const { site, guest } = await world();
    const made = await guest("Gia Guest", { company: "Guest Co", employees: "11 to 50", revenue: "$5M to $20M", consent: true });
    expect(made.stage.name).toBe("New request");
    expect(made.sourceLabel).toBe("Group meeting page · Chief Executive");

    const board = await loadBoard(site.id);
    expect(board.cards).toHaveLength(1);
    expect(board.cards[0]).toMatchObject({
      id: made.id,
      stageId: board.stages[0].id,
      kind: "guest",
      name: "Gia Guest",
      company: "Guest Co",
      source: "meeting",
      sourceLabel: "Group meeting page · Chief Executive",
      employees: "11 to 50",
      revenue: "$5M to $20M",
      leavesInDays: null,
    });

    const person = await loadPerson(site.id, made.id);
    expect(person?.events).toHaveLength(1);
    expect(person?.events[0]).toMatchObject({ type: "created", toStage: "New request", actorName: "" });
    const [row] = await platformDb().select().from(schema.leads).where(eq(schema.leads.id, made.id));
    expect(row.consentAt).toBeInstanceOf(Date);
    expect(row.email).toBe("gia@example.com");
  });

  it("serves every kind of request a later step will send", async () => {
    const { site } = await world();
    await createLead({ siteId: site.id, kind: "lead", source: "landing", sourceDetail: "Manufacturing", name: "Lena Lead" });
    await createLead({ siteId: site.id, kind: "event", source: "event", sourceDetail: "Spring summit", name: "Eve Event", details: { eventId: "e1" } });
    await createLead({ siteId: site.id, kind: "introduction", source: "advisors", sourceDetail: "Lee Park", name: "Ian Intro" });
    await createLead({ siteId: site.id, kind: "guest", source: "speaker", sourceDetail: "Dr. Ray", name: "Sam Speaker" });
    const board = await loadBoard(site.id);
    expect(board.cards.map((card) => [card.kind, card.sourceLabel]).sort()).toEqual(
      [
        ["lead", "Landing page · Manufacturing"],
        ["event", "Event page · Spring summit"],
        ["introduction", "Trusted Advisors page · Lee Park"],
        ["guest", "Speaker page · Dr. Ray"],
      ].sort(),
    );
    await expect(createLead({ siteId: site.id, kind: "lead", source: "front", name: "   " })).rejects.toBeInstanceOf(LeadsError);
  });

  it("starts new people in the first stage that is not the not a fit stage, wherever that one sits", async () => {
    const { site, actor, guest } = await world();
    const board = await loadBoard(site.id);
    const notAFit = board.stages.find((stage) => stage.isNotAFit)!;
    await reorderStages(site.id, [notAFit.id, ...board.stages.filter((stage) => !stage.isNotAFit).map((stage) => stage.id)], actor);
    expect((await loadBoard(site.id)).stages[0].name).toBe("Not a fit");
    expect((await guest()).stage.name).toBe("New request");
  });

  it("moves a person, records who moved them and when, and ignores a move to where they already are", async () => {
    const { site, actor, guest } = await world();
    const made = await guest();
    const call = await stageNamed(site.id, "Initial call");
    expect(await moveLead(site.id, made.id, call.id, actor)).toMatchObject({ moved: true, stage: { name: "Initial call" } });
    expect(await moveLead(site.id, made.id, call.id, actor)).toMatchObject({ moved: false });

    const person = await loadPerson(site.id, made.id);
    expect(person?.stageId).toBe(call.id);
    expect(person?.events.map((event) => event.type)).toEqual(["moved", "created"]);
    expect(person?.events[0]).toMatchObject({ fromStage: "New request", toStage: "Initial call", actorName: "Ann Chair" });

    await addNote(site.id, made.id, "  Spoke on Tuesday.\r\nWants to visit.  ", actor);
    const noted = await loadPerson(site.id, made.id);
    expect(noted?.events[0]).toMatchObject({ type: "note", note: "Spoke on Tuesday.\nWants to visit.", actorName: "Ann Chair" });
    expect(await refusal(addNote(site.id, made.id, "   ", actor))).toBe("Write a note first.");
    expect(await refusal(moveLead(site.id, made.id, crypto.randomUUID(), actor))).toBe("That stage is no longer on your board.");
    expect(await refusal(moveLead(site.id, crypto.randomUUID(), call.id, actor))).toBe("That person is no longer on your board.");
  });

  it("hides someone in not a fit after the set number of days, and keeps them in the records", async () => {
    const { site, actor, guest } = await world();
    const stays = await guest("Stays Put");
    const leaves = await guest("Nora Notfit");
    const notAFit = await stageNamed(site.id, "Not a fit");
    await moveLead(site.id, leaves.id, notAFit.id, actor);
    const [row] = await platformDb().select().from(schema.leads).where(eq(schema.leads.id, leaves.id));
    const entered = row.stageEnteredAt;

    // Day 0 to day 13: still on the board, counting down.
    const early = await loadBoard(site.id, new Date(entered.getTime() + 3 * DAY + 1000));
    expect(early.cards.find((card) => card.id === leaves.id)?.leavesInDays).toBe(11);
    expect(early.left).toEqual([]);

    // Day 14: gone from the board, listed as having left, and still a row in the database.
    const later = await loadBoard(site.id, new Date(entered.getTime() + 14 * DAY));
    expect(later.cards.map((card) => card.id)).toEqual([stays.id]);
    expect(later.left).toHaveLength(1);
    expect(later.left[0]).toMatchObject({ id: leaves.id, name: "Nora Notfit", sourceLabel: "Group meeting page · Chief Executive" });
    expect(later.left[0].leftAt).toBe(new Date(entered.getTime() + 14 * DAY).toISOString());
    expect(await platformDb().select().from(schema.leads)).toHaveLength(2);
    const person = await loadPerson(site.id, leaves.id, new Date(entered.getTime() + 20 * DAY));
    expect(person?.leftAt).toBe(new Date(entered.getTime() + 14 * DAY).toISOString());
    expect(person?.events.map((event) => event.type)).toEqual(["moved", "created"]);

    // The number of days is the site's own, and changing it applies at once: nothing was scheduled.
    await setNotAFitDays(site.id, 30, actor);
    const longer = await loadBoard(site.id, new Date(entered.getTime() + 14 * DAY));
    expect(longer.left).toEqual([]);
    expect(longer.cards.find((card) => card.id === leaves.id)?.leavesInDays).toBe(16);
    await setNotAFitDays(site.id, 2, actor);
    expect((await loadBoard(site.id, new Date(entered.getTime() + 2 * DAY))).left.map((gone) => gone.id)).toEqual([leaves.id]);
  });

  it("brings back someone who left the board, to the first stage, and counts the days afresh if they return to not a fit", async () => {
    const { site, actor, guest } = await world();
    const made = await guest("Nora Notfit");
    const notAFit = await stageNamed(site.id, "Not a fit");
    await moveLead(site.id, made.id, notAFit.id, actor);
    await platformDb()
      .update(schema.leads)
      .set({ stageEnteredAt: new Date(Date.now() - 20 * DAY) })
      .where(eq(schema.leads.id, made.id));
    expect((await loadBoard(site.id)).left.map((gone) => gone.id)).toEqual([made.id]);

    expect((await bringBack(site.id, made.id, actor)).name).toBe("New request");
    const board = await loadBoard(site.id);
    expect(board.left).toEqual([]);
    expect(board.cards[0]).toMatchObject({ id: made.id, stageId: board.stages[0].id, leavesInDays: null });
    const person = await loadPerson(site.id, made.id);
    expect(person?.events[0]).toMatchObject({ type: "moved", fromStage: "Not a fit", toStage: "New request" });

    await moveLead(site.id, made.id, notAFit.id, actor);
    expect((await loadBoard(site.id)).cards[0].leavesInDays).toBe(14);
  });

  it("follows the not a fit flag, not the stage's name", async () => {
    const { site, actor, guest } = await world();
    const notAFit = await stageNamed(site.id, "Not a fit");
    const holding = await stageNamed(site.id, "Holding pattern");
    await renameStage(site.id, notAFit.id, "Passed for now", actor);
    await renameStage(site.id, holding.id, "Not a fit", actor);

    const flagged = await guest("In The Flagged Stage");
    const named = await guest("In The Stage Named Not A Fit");
    await moveLead(site.id, flagged.id, notAFit.id, actor);
    await moveLead(site.id, named.id, holding.id, actor);
    const later = await loadBoard(site.id, new Date(Date.now() + 15 * DAY));
    expect(later.cards.map((card) => card.name)).toEqual(["In The Stage Named Not A Fit"]);
    expect(later.left.map((gone) => gone.name)).toEqual(["In The Flagged Stage"]);
  });

  it("renames, adds and reorders a site's stages", async () => {
    const { site, actor } = await world();
    const board = await loadBoard(site.id);
    await renameStage(site.id, board.stages[1].id, "Discovery call", actor);
    const added = await addStage(site.id, "Second visit", actor);
    // A new stage goes in just before the not a fit stage.
    expect((await loadBoard(site.id)).stages.map((stage) => stage.name)).toEqual([
      "New request",
      "Discovery call",
      "Information exchange",
      "Invited to a meeting",
      "Selection interview",
      "Signed member",
      "Holding pattern",
      "Second visit",
      "Not a fit",
    ]);

    const now = (await loadBoard(site.id)).stages;
    const order = [now[0], now[7], ...now.slice(1, 7), now[8]].map((stage) => stage.id);
    await reorderStages(site.id, order, actor);
    expect((await loadBoard(site.id)).stages.map((stage) => stage.id)).toEqual(order);
    expect((await loadBoard(site.id)).stages[1].id).toBe(added.id);

    // An order that leaves a stage out, repeats one or names a stranger is refused whole.
    for (const bad of [order.slice(1), [...order.slice(1), order[1]], [...order.slice(1), crypto.randomUUID()]]) {
      expect(await refusal(reorderStages(site.id, bad, actor))).toBe("Your stages changed while you were working. Reload the page and try again.");
    }
    expect((await loadBoard(site.id)).stages.map((stage) => stage.id)).toEqual(order);
    expect(await refusal(renameStage(site.id, crypto.randomUUID(), "Nowhere", actor))).toBe("That stage is no longer on your board.");

    const audit = await platformDb().select().from(schema.auditLog);
    expect(audit.map((entry) => entry.action).sort()).toEqual(["leads.stage_added", "leads.stage_renamed", "leads.stages_reordered"]);
  });

  it("will not remove a stage that has people in it, the not a fit stage, or the last stage people can start in", async () => {
    const { site, actor, guest } = await world();
    const made = await guest();
    const board = await loadBoard(site.id);
    const [first, second] = board.stages;
    const notAFit = board.stages.find((stage) => stage.isNotAFit)!;

    expect(await refusal(removeStage(site.id, first.id, actor))).toBe("New request has 1 person in it. Move them to another stage first, then remove it.");
    await guest("Second Person");
    expect(await refusal(removeStage(site.id, first.id, actor))).toBe("New request has 2 people in it. Move them to another stage first, then remove it.");
    expect(await refusal(removeStage(site.id, notAFit.id, actor))).toBe(
      "Not a fit is the stage people leave the board from. You can rename it, but it cannot be removed.",
    );

    // Empty stages go; the order closes up behind them.
    await removeStage(site.id, second.id, actor);
    expect((await loadBoard(site.id)).stages.map((stage) => stage.name)).not.toContain("Initial call");

    // Someone who has left the board still counts: they are in the records, in that stage.
    await moveLead(site.id, made.id, notAFit.id, actor);
    const holding = await stageNamed(site.id, "Holding pattern");
    await moveLead(site.id, made.id, holding.id, actor);
    expect(await refusal(removeStage(site.id, holding.id, actor))).toContain("Holding pattern has 1 person in it.");

    // Down to one ordinary stage: it stays.
    const rest = (await loadBoard(site.id)).stages.filter((stage) => !stage.isNotAFit && stage.id !== first.id && stage.id !== holding.id);
    for (const stage of rest) await removeStage(site.id, stage.id, actor);
    await moveLead(site.id, made.id, first.id, actor);
    await removeStage(site.id, holding.id, actor);
    expect((await loadBoard(site.id)).stages.map((stage) => stage.name)).toEqual(["New request", "Not a fit"]);
    const everyone = await platformDb().select().from(schema.leads);
    for (const person of everyone) await moveLead(site.id, person.id, notAFit.id, actor);
    expect(await refusal(removeStage(site.id, first.id, actor))).toBe("Your board needs at least one stage for new people to start in.");
  });

  it("adds a person by hand, with a note, in the stage chosen", async () => {
    const { site, actor } = await world();
    const board = await loadBoard(site.id);
    const values = addPersonSchema.parse({
      kind: "lead",
      name: "  Hanna   Hand ",
      email: "",
      phone: "",
      company: "Hand Tools",
      title: "",
      employees: "",
      revenue: "",
      programId: "",
      stageId: board.stages[2].id,
      note: "Met at the chamber breakfast.",
    });
    const made = await addPerson(site.id, values, actor);
    expect(made.stage.name).toBe("Information exchange");
    const person = await loadPerson(site.id, made.id);
    expect(person).toMatchObject({ name: "Hanna Hand", kind: "lead", sourceLabel: "Added by hand", company: "Hand Tools" });
    expect(person?.events.map((event) => [event.type, event.actorName])).toEqual([
      ["note", "Ann Chair"],
      ["created", "Ann Chair"],
    ]);
    expect(addPersonSchema.safeParse({ ...values, name: " " }).success).toBe(false);
    expect(addPersonSchema.safeParse({ ...values, email: "not-an-email" }).success).toBe(false);
    expect(addPersonSchema.safeParse({ ...values, kind: "member" }).success).toBe(false);
  });

  it("confirms a seat only for a guest who asked about a meeting", async () => {
    const { site, actor } = await world();
    const lead = await createLead({ siteId: site.id, kind: "lead", source: "front", name: "Lena Lead" });
    expect(await refusal(setSeatConfirmed(site.id, lead.id, true, actor))).toBe("A seat can only be confirmed for a guest who asked about a meeting.");
  });

  describe("who is told about a new person", () => {
    async function team() {
      const w = await world();
      const coChair = await makeMember(w.site.id, "co_chair", "co@alpha.test");
      const assistant = await makeMember(w.site.id, "assistant", "assistant@alpha.test");
      const withoutBoard = await makeMember(w.site.id, "assistant", "frontpage-only@alpha.test", ["front_page.edit"]);
      await makeMember(w.site.id, "advisor", "advisor@alpha.test");
      return { ...w, coChair, assistant, withoutBoard };
    }

    it("is the chair, the co-chair and each assistant who can use the board, until someone is unticked", async () => {
      const { site, actor, coChair, assistant, withoutBoard } = await team();
      expect((await newLeadRecipients(site.id)).sort()).toEqual(["assistant@alpha.test", "chair@alpha.test", "co@alpha.test"]);

      const shown = (await loadBoard(site.id)).team;
      expect(shown.map((member) => [member.email, member.role, member.canUseBoard, member.notify])).toEqual([
        ["chair@alpha.test", "chair", true, true],
        ["co@alpha.test", "co_chair", true, true],
        ["assistant@alpha.test", "assistant", true, true],
        ["frontpage-only@alpha.test", "assistant", false, false],
      ]);

      await setNotify(site.id, coChair.member.id, false, actor);
      await setNotify(site.id, assistant.member.id, false, actor);
      expect(await newLeadRecipients(site.id)).toEqual(["chair@alpha.test"]);
      await setNotify(site.id, assistant.member.id, true, actor);
      expect((await newLeadRecipients(site.id)).sort()).toEqual(["assistant@alpha.test", "chair@alpha.test"]);

      // An assistant without the board cannot be sent its email.
      expect(await refusal(setNotify(site.id, withoutBoard.member.id, true, actor))).toContain("cannot use this board");
      expect(await refusal(setNotify(site.id, crypto.randomUUID(), true, actor))).toBe("That person is no longer part of this site.");
    });

    it("for a meeting page's request, is the chairs that page names, plus the assistants ticked on the board", async () => {
      const { site, actor, chair, coChair } = await team();
      expect((await newLeadRecipients(site.id, { chairMemberIds: [coChair.member.id] })).sort()).toEqual(["assistant@alpha.test", "co@alpha.test"]);
      // The page's choice stands even for a chair unticked on the board.
      await setNotify(site.id, coChair.member.id, false, actor);
      expect((await newLeadRecipients(site.id, { chairMemberIds: [coChair.member.id] })).sort()).toEqual(["assistant@alpha.test", "co@alpha.test"]);
      // A page that names nobody who is still a chair falls back to the board's list.
      expect((await newLeadRecipients(site.id, { chairMemberIds: [crypto.randomUUID()] })).sort()).toEqual(["assistant@alpha.test", "chair@alpha.test"]);
      expect((await newLeadRecipients(site.id, { chairMemberIds: [chair.member.id, coChair.member.id] })).sort()).toEqual([
        "assistant@alpha.test",
        "chair@alpha.test",
        "co@alpha.test",
      ]);
    });

    it("is the invited chair while nobody has signed in yet", async () => {
      const site = await makeSite("fresh");
      await platformDb().insert(schema.invitations).values([
        { siteId: site.id, email: "invited-chair@fresh.test", role: "chair" },
        { siteId: site.id, email: "invited-assistant@fresh.test", role: "assistant" },
      ]);
      expect(await newLeadRecipients(site.id)).toEqual(["invited-chair@fresh.test"]);
    });

    it("sends the email from the platform's no-reply address, with replies to the person, and logs it", async () => {
      const { site, guest } = await team();
      const made = await guest("Gia Guest");
      const sentTo = await notifyNewLead({
        site,
        leadId: made.id,
        kind: "guest",
        name: "Gia Guest",
        email: "gia@example.com",
        company: "Guest Co",
        sourceLabel: made.sourceLabel,
        askedFor: "a guest seat",
        meeting: "Join us, Thursday, March 12, 2026",
      });
      expect(sentTo.sort()).toEqual(["assistant@alpha.test", "chair@alpha.test", "co@alpha.test"]);

      const logged = await platformDb().select().from(schema.emailLog);
      expect(logged).toHaveLength(3);
      for (const row of logged) {
        expect(row).toMatchObject({
          siteId: site.id,
          kind: "lead.new",
          fromEmail: "noreply@platform.test",
          fromName: site.name,
          replyTo: "gia@example.com",
          subject: "New guest request: Gia Guest",
          status: "logged",
        });
      }
      expect(fakeWorld().sent.map((mail) => mail.to).sort()).toEqual(["assistant@alpha.test", "chair@alpha.test", "co@alpha.test"]);
    });
  });

  describe("the limit on public forms", () => {
    it("lets one address send its share in the window, then refuses until the window has passed", async () => {
      const { site } = await world();
      const now = new Date("2026-03-01T12:00:00Z");
      const send = (address: string, at = now, form = "meeting") => allowPublicForm({ siteId: site.id, form, address, now: at });
      for (let sent = 0; sent < RATE_LIMIT.max; sent += 1) expect(await send("203.0.113.9")).toBe(true);
      expect(await send("203.0.113.9")).toBe(false);
      expect(await send("203.0.113.9")).toBe(false);
      // Another address, and another form, have their own count.
      expect(await send("203.0.113.10")).toBe(true);
      expect(await send("203.0.113.9", now, "interview")).toBe(true);
      // A refusal is not counted, so the address is free again as soon as the window has passed.
      expect(await send("203.0.113.9", new Date(now.getTime() + RATE_LIMIT.windowMinutes * 60_000 + 1000))).toBe(true);
    });

    it("keeps each site's count apart, stores the address only as a hash, and clears old rows", async () => {
      const a = await world("alpha");
      const b = await world("bravo");
      const now = new Date("2026-03-01T12:00:00Z");
      for (let sent = 0; sent < RATE_LIMIT.max; sent += 1) await allowPublicForm({ siteId: a.site.id, form: "meeting", address: "203.0.113.9", now });
      expect(await allowPublicForm({ siteId: a.site.id, form: "meeting", address: "203.0.113.9", now })).toBe(false);
      expect(await allowPublicForm({ siteId: b.site.id, form: "meeting", address: "203.0.113.9", now })).toBe(true);

      const rows = await platformDb().select().from(schema.publicFormHits);
      expect(rows).toHaveLength(RATE_LIMIT.max + 1);
      for (const row of rows) expect(row.addressHash).toMatch(/^[0-9a-f]{64}$/);
      expect(new Set(rows.map((row) => row.addressHash)).size).toBe(2);

      // Two days on, the next form from site A clears its old rows.
      await allowPublicForm({ siteId: a.site.id, form: "meeting", address: "198.51.100.1", now: new Date(now.getTime() + 2 * DAY) });
      const after = await platformDb().select().from(schema.publicFormHits).where(eq(schema.publicFormHits.siteId, a.site.id));
      expect(after).toHaveLength(1);
    });
  });

  describe("one site never sees another site's board", () => {
    it("keeps stages, people, history, settings and form counts apart", async () => {
      const a = await world("alpha");
      const b = await world("bravo");
      const inA = await a.guest("Alpha Guest");
      const inB = await b.guest("Bravo Guest");
      await setNotAFitDays(b.site.id, 30, b.actor);
      await allowPublicForm({ siteId: b.site.id, form: "meeting", address: "203.0.113.9" });

      const boardA = await loadBoard(a.site.id);
      expect(boardA.cards.map((card) => card.name)).toEqual(["Alpha Guest"]);
      expect(boardA.notAFitDays).toBe(14);
      expect(await loadPerson(a.site.id, inB.id)).toBeNull();

      // Asked for without a filter, each table shows a site only its own rows.
      const seen = await siteDb(a.site.id, async (tx) => ({
        stages: await tx.select().from(schema.leadStages),
        leads: await tx.select().from(schema.leads),
        events: await tx.select().from(schema.leadEvents),
        settings: await tx.select().from(schema.leadBoardSettings),
        hits: await tx.select().from(schema.publicFormHits),
      }));
      expect(seen.stages).toHaveLength(8);
      expect(new Set(seen.stages.map((stage) => stage.siteId))).toEqual(new Set([a.site.id]));
      expect(seen.leads.map((lead) => lead.id)).toEqual([inA.id]);
      expect(seen.events.map((event) => event.leadId)).toEqual([inA.id]);
      expect(seen.settings.map((row) => row.siteId)).toEqual([a.site.id]);
      expect(seen.hits).toEqual([]);

      // Site A cannot move, annotate or bring back site B's person, nor use site B's stage.
      const stageB = (await loadBoard(b.site.id)).stages[1];
      expect(await refusal(moveLead(a.site.id, inB.id, boardA.stages[1].id, a.actor))).toBe("That person is no longer on your board.");
      expect(await refusal(moveLead(a.site.id, inA.id, stageB.id, a.actor))).toBe("That stage is no longer on your board.");
      expect(await refusal(addNote(a.site.id, inB.id, "Not mine", a.actor))).toBe("That person is no longer on your board.");
      expect(await refusal(renameStage(a.site.id, stageB.id, "Taken over", a.actor))).toBe("That stage is no longer on your board.");
      expect(await refusal(removeStage(a.site.id, stageB.id, a.actor))).toBe("That stage is no longer on your board.");
      expect((await loadBoard(b.site.id)).stages[1].name).toBe("Initial call");

      // A stage from another site is not a place a new person can start: they start in the site's own first stage.
      const made = await createLead({ siteId: a.site.id, kind: "lead", source: "front", name: "Lena Lead", stageId: stageB.id });
      expect(made.stage.id).toBe(boardA.stages[0].id);

      // Written straight at the database, a row for another site is refused.
      await expect(
        siteDb(a.site.id, (tx) => tx.insert(schema.leads).values({ siteId: b.site.id, kind: "lead", stageId: stageB.id, name: "Planted", source: "front", sourceLabel: "Front page" })),
      ).rejects.toThrow();
      await expect(siteDb(a.site.id, (tx) => tx.insert(schema.leadStages).values({ siteId: b.site.id, name: "Planted" }))).rejects.toThrow();
      await expect(siteDb(a.site.id, (tx) => tx.insert(schema.publicFormHits).values({ siteId: b.site.id, form: "meeting", addressHash: "x" }))).rejects.toThrow();
    });
  });

  describe("the feature switch and who may use the board", () => {
    it("gives the board to a chair and, by default, an assistant; and to nobody once Guests & leads is switched off", async () => {
      const { site, chair } = await world();
      const assistant = await makeMember(site.id, "assistant", "assistant@alpha.test");
      const frontOnly = await makeMember(site.id, "assistant", "front@alpha.test", ["front_page.edit"]);
      const stranger = await makeUser("stranger@elsewhere.test");
      const viewer = (user: { id: string; email: string }, member?: { id: string; role: "chair" | "assistant"; capabilities: string[] | null }) => ({
        userId: user.id,
        email: user.email,
        name: user.email,
        isSuperAdmin: false,
        memberships: member
          ? [{ memberId: member.id, siteId: site.id, siteSlug: site.slug, siteName: site.name, role: member.role, capabilities: member.capabilities }]
          : [],
      });
      const can = async (who: ReturnType<typeof viewer>) => makeSiteContext(who, site, await getSiteFeatures(site.id))?.can("leads.work") ?? false;

      const asChair = viewer(chair.user, { id: chair.member.id, role: "chair", capabilities: null });
      const asAssistant = viewer(assistant.user, { id: assistant.member.id, role: "assistant", capabilities: null });
      const asFrontOnly = viewer(frontOnly.user, { id: frontOnly.member.id, role: "assistant", capabilities: ["front_page.edit"] });
      expect(await can(asChair)).toBe(true);
      expect(await can(asAssistant)).toBe(true);
      expect(await can(asFrontOnly)).toBe(false);
      expect(await can(viewer(stranger))).toBe(false);

      await switchOn(site.id, "leads", false);
      expect(await can(asChair)).toBe(false);
      expect(await can(asAssistant)).toBe(false);
      // The other screen an assistant starts with is its own switch.
      expect(makeSiteContext(asAssistant, site, await getSiteFeatures(site.id))?.can("meetings.edit")).toBe(true);
    });
  });
});

describe("the email that tells a visitor their request arrived", () => {
  it("greets by first name only when the first word reads as a name", async () => {
    const { greetingName } = await import("@/features/leads/confirm");
    expect(greetingName("Gia Guest")).toBe("Gia");
    expect(greetingName("  José-María O'Neil ")).toBe("José-María");
    expect(greetingName("D'Arcy")).toBe("D'Arcy");
    // An address, a number or a sentence is not a name, and is never sent to the address typed beside it.
    expect(greetingName("http://spam.test wins")).toBe("");
    expect(greetingName("www.spam.test")).toBe("");
    expect(greetingName("Win $500 now")).toBe("Win");
    expect(greetingName("x".repeat(60))).toBe("");
    expect(greetingName("")).toBe("");
  });

  it("says what was asked and who will be in touch, and sends back nothing the person typed", async () => {
    const { confirmationText } = await import("@/features/leads/confirm");
    const site = { id: "s", name: "Alpha CEO Group" };
    expect(confirmationText({ site, to: "g@example.com", name: "Gia Guest", what: "seat", chairs: ["Cara Chair", "Cole Co"], meeting: "Guest day, Thursday, March 12, 2026", pageUrl: "https://alpha.test/meetings/guest-day" })).toEqual({
      subject: "We have your request for a guest seat",
      button: "See the meeting",
      text: [
        "Hello Gia,",
        "",
        "Thank you for asking for a guest seat at Guest day, Thursday, March 12, 2026.",
        "",
        "Cara Chair and Cole Co will be in touch to confirm your seat.",
        "",
        "The meeting's page:",
        "https://alpha.test/meetings/guest-day",
        "",
        "If you have a question in the meantime, reply to this email.",
      ].join("\n"),
    });
    const call = confirmationText({ site, to: "g@example.com", name: "http://spam.test", what: "call", chairs: ["Cara Chair"], bookingUrl: "https://cal.test/cara" });
    expect(call.text.startsWith("Hello,\n")).toBe(true);
    expect(call.text).not.toContain("spam");
    expect(call.text).toContain("Cara Chair will be in touch to set up a 15-minute call.");
    expect(call).toMatchObject({ subject: "We have your request for a CEO interview", button: "Choose a time" });
    // With no chair to name, the site answers.
    expect(confirmationText({ site, to: "g@example.com", name: "Gia", what: "call" }).text).toContain("Someone from Alpha CEO Group will be in touch");
  });
});
