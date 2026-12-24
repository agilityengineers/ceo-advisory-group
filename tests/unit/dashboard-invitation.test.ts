import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as rules from "@/features/dashboard-landing/invitation";
import type { Viewer } from "@/server/auth/viewer";

/**
 * A dashboard's invitation form: what the super admin can change on its
 * tab, what a visitor is asked, and what is written down when they send it.
 */
const signedIn = vi.hoisted(() => ({ viewer: null as Viewer | null }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/server/auth/guards", async (original) => {
  const real = await original<typeof import("@/server/auth/guards")>();
  return {
    ...real,
    assertSuperAdmin: async () => {
      if (!signedIn.viewer?.isSuperAdmin) throw new real.NotAllowedError();
      return signedIn.viewer;
    },
  };
});

const admin = await import("@/features/admin/dashboards/invitation");
const store = await import("@/features/admin/dashboards/store");
const { changeInvitationAction } = await import("@/features/admin/dashboards/actions");
const { submitInvitationRequest } = await import("@/features/dashboard-landing/requests");
const { ensureReferenceData } = await import("@/server/bootstrap");
const { draftLanding } = await import("@/server/dashboard-landing");
const { loadPublicForm } = await import("@/server/dashboard-invitations");
const { forgetDashboardCache } = await import("@/server/dashboards");
const { platformDb, schema, siteDb } = await import("@/server/db/client");
const { makeSite, makeUser, resetDatabase } = await import("./helpers");

let owner: Viewer;
let id: string;
const HOST = "chair-dashboard.com";
const asked = async () => (await loadPublicForm(id)).questions;
const find = async (label: string) => (await admin.loadInvitationEdit(owner, id))!.questions.find((one) => one.label === label)!;
const change = (input: rules.FormChange) => changeInvitationAction(id, input);
const requests = () => platformDb().select().from(schema.dashboardRequests);

/** The form as a browser sends it: `answers` by the question's words. */
async function form(answers: Record<string, string | string[]> = {}, fixed: Record<string, string> = {}) {
  const data = new FormData();
  for (const [name, value] of Object.entries({ name: "Pat Doe", company: "Doe Coaching", email: "Pat@Doe.test", phone: "(404) 555-0100", ...fixed })) data.set(name, value);
  for (const question of await asked()) {
    data.append("shown", question.id);
    const answer = answers[question.label];
    for (const one of Array.isArray(answer) ? answer : answer === undefined ? [] : [answer]) data.append(rules.answerName(question.id), one);
    const own = answers[`${question.label} own`];
    if (typeof own === "string") data.set(rules.otherName(question.id), own);
  }
  return data;
}
const send = (data: FormData, host = HOST, address = "203.0.113.5") => submitInvitationRequest(host, address, data);

beforeEach(async () => {
  await resetDatabase();
  await ensureReferenceData();
  const user = await makeUser("owner@platform.test", { superAdmin: true });
  owner = { userId: user.id, email: user.email, name: "Owner", isSuperAdmin: true, memberships: [] };
  signedIn.viewer = owner;
  id = (await store.loadDashboards(owner))[0].id;
  await platformDb().update(schema.dashboards).set({ landingPublished: {}, enabled: true });
  await platformDb().update(schema.dashboardAddresses).set({ status: "active" });
  forgetDashboardCache();
});

describe("what the form asks", () => {
  it("starts with the five questions drawn, once, and the seven group types and Other under their public names", async () => {
    await ensureReferenceData();
    const questions = await asked();
    expect(questions.map((one) => [one.label, rules.KIND_LABEL[one.kind], one.required])).toEqual([
      ["Your domain, if you have one", "Short answer", false],
      ["Area you serve", "Short answer", false],
      ["What type of group do you have?", "Tick all that apply", false],
      ["Do you have more than one group?", "Yes or no", false],
      ["Do you have a co-chair?", "Yes or no", false],
    ]);
    expect(questions[2]).toMatchObject({ choices: ["Chief executive", "Small business", "Trusted advisor", "Key group", "Advancing leader", "Emerging leader", "Inside group"], hasOther: true });
    expect(JSON.stringify((await draftLanding("chair"))!.form)).not.toMatch(/vistage/i);
    // The visitor's copy leaves out what is only for the super admin.
    expect(Object.keys((await draftLanding("chair"))!.form.questions[0]).sort()).toEqual(["choices", "hasOther", "id", "kind", "label", "placeholder", "required"]);
  });

  it("a dashboard that is already here is given nothing again, even with every question removed", async () => {
    for (const question of await asked()) expect(await change({ kind: "remove", id: question.id })).toMatchObject({ ok: true });
    await ensureReferenceData();
    expect(await asked()).toEqual([]);
  });

  it("follows the platform's meeting types: a new one is offered, and a public name never carries the organization's", async () => {
    const [ce] = await platformDb().select().from(schema.programs).where(eq(schema.programs.id, "ce"));
    await platformDb().insert(schema.programs).values({ ...ce, id: "new", name: "Vistage Founders Program", short: "Vistage Founders", sort: 50 });
    expect((await asked())[2].choices.at(-1)).toBe("Founders");
  });
});

describe("the tab", () => {
  it("adds, edits, moves, switches and removes a question", async () => {
    const added = await change({ kind: "add", question: { label: " How did  you hear? ", kind: "one", choices: "A friend\n\nA friend\nOther\nThe news", hasOther: true, required: true } });
    expect(added).toMatchObject({ ok: true });
    expect((await asked()).at(-1)).toMatchObject({ label: "How did you hear?", kind: "one", choices: ["A friend", "The news"], hasOther: true, required: true });

    const heard = await find("How did you hear?");
    expect(await change({ kind: "save", id: heard.id, question: { label: "Notes", kind: "long", choices: "Left over", hasOther: true } })).toMatchObject({ ok: true });
    expect((await asked()).at(-1)).toMatchObject({ label: "Notes", kind: "long", choices: [], hasOther: false, required: false });

    const ids = (await asked()).map((one) => one.id);
    expect(await change({ kind: "order", ids: [...ids].reverse() })).toMatchObject({ ok: true });
    expect((await asked()).map((one) => one.id)).toEqual([...ids].reverse());
    expect(await change({ kind: "order", ids: ids.slice(1) })).toMatchObject({ ok: false });

    expect(await change({ kind: "switch", id: heard.id, what: "asked", on: false })).toMatchObject({ ok: true });
    expect((await asked()).map((one) => one.label)).not.toContain("Notes");
    expect(await change({ kind: "remove", id: heard.id })).toMatchObject({ ok: true });
    expect(await change({ kind: "remove", id: heard.id })).toMatchObject({ ok: false });
  });

  it("refuses what would not make a question, and any mention of Vistage", async () => {
    const add = (question: rules.QuestionInput) => change({ kind: "add", question });
    expect(await add({ label: "", kind: "short" })).toMatchObject({ errors: { label: "Write the question." } });
    expect(await add({ label: "area you SERVE", kind: "short" })).toMatchObject({ errors: { label: "This form already asks that." } });
    expect(await add({ label: "Pick", kind: "one", choices: "Only one" })).toMatchObject({ errors: { choices: "Write at least two choices, one on each line." } });
    expect(await add({ label: "Are you a Vistage chair?", kind: "yesno" })).toMatchObject({ ok: false });
    expect(await add({ label: "Pick", kind: "one", choices: "Vistage\nAnother" })).toMatchObject({ errors: { choices: "This page never names Vistage. Choose other words." } });
    const type = await find("What type of group do you have?");
    expect(await change({ kind: "save", id: type.id, question: { label: type.label, kind: "short" } })).toMatchObject({ ok: false });
    expect(await asked()).toHaveLength(5);
  });

  it("a reworded question loses the short name and the example written for its old words, and keeps what the platform reads it for", async () => {
    const area = await find("Area you serve");
    await change({ kind: "save", id: area.id, question: { label: "Where do you work?", kind: "short", required: true } });
    expect(await find("Where do you work?")).toMatchObject({ shortLabel: "", placeholder: "", purpose: "area", required: true });
  });

  it("names, switches off, adds and removes group types; with none left the question is not asked", async () => {
    expect(await change({ kind: "nameType", key: "ce", name: "CEO group" })).toMatchObject({ ok: true });
    expect(await change({ kind: "offer", key: "sb", on: false })).toMatchObject({ ok: true });
    expect(await change({ kind: "offer", key: "ce", on: true })).toMatchObject({ ok: true });
    expect(await change({ kind: "addType", name: "Family business" })).toMatchObject({ ok: true });
    expect((await asked())[2]).toMatchObject({ choices: ["CEO group", "Trusted advisor", "Key group", "Advancing leader", "Emerging leader", "Inside group", "Family business"], hasOther: true });
    expect(await change({ kind: "addType", name: "ceo GROUP" })).toMatchObject({ ok: false });
    expect(await change({ kind: "addType", name: "Other" })).toMatchObject({ ok: false });
    expect(await change({ kind: "nameType", key: "ke", name: "Vistage Key" })).toMatchObject({ ok: false });
    expect(await change({ kind: "nameType", key: "other", name: "Else" })).toMatchObject({ ok: false });

    const types = (await admin.loadInvitationEdit(owner, id))!.types;
    expect(await change({ kind: "removeType", key: types.find((one) => one.from === "own")!.key })).toMatchObject({ ok: true });
    for (const type of types.filter((one) => one.from !== "own")) await change({ kind: "offer", key: type.key, on: false });
    expect((await asked()).map((one) => one.label)).not.toContain("What type of group do you have?");
  });

  it("copies another dashboard's questions, leaving out what is asked already", async () => {
    await store.createDashboard(owner, { name: "Speaker Dashboard", madeFor: "" });
    const other = (await store.loadDashboards(owner)).find((one) => one.key === "speaker")!;
    // Held for later: it has no form to open.
    expect(await admin.loadInvitationEdit(owner, other.id)).toBeNull();
    await platformDb().insert(schema.dashboardQuestions).values([
      { dashboardId: other.id, label: "Area you serve", kind: "short", purpose: "area", sort: 0 },
      { dashboardId: other.id, label: "Topics you speak on", kind: "long", sort: 1 },
      { dashboardId: other.id, label: "Fees", kind: "short", sort: 2 },
    ]);
    expect((await admin.loadInvitationEdit(owner, id))!.others).toEqual([{ id: other.id, name: "Speaker Dashboard" }]);
    expect(await change({ kind: "copy", from: other.id })).toMatchObject({ ok: true });
    expect((await asked()).slice(-2).map((one) => one.label)).toEqual(["Topics you speak on", "Fees"]);
    expect(await change({ kind: "copy", from: other.id })).toMatchObject({ ok: false, message: "Every question there is already on this form." });
  });

  it("nobody but the super admin reads or changes it, and no site's door sees the tables", async () => {
    const chair: Viewer = { ...owner, isSuperAdmin: false };
    await expect(admin.loadInvitationEdit(chair, id)).rejects.toThrow();
    await expect(admin.changeInvitation(chair, id, { kind: "addType", name: "Mine" })).rejects.toThrow();
    signedIn.viewer = chair;
    expect(await change({ kind: "addType", name: "Mine" })).toMatchObject({ ok: false });
    const site = await makeSite("alpha");
    for (const table of [schema.dashboardQuestions, schema.dashboardGroupTypes, schema.dashboardRequests]) await expect(siteDb(site.id, (tx) => tx.select().from(table))).rejects.toThrow();
  });
});

describe("what a visitor sends", () => {
  it("is written down with each question as it was worded, and a later change leaves it alone", async () => {
    const answers = {
      "Your domain, if you have one": " doe-coaching.com ",
      "What type of group do you have?": ["Key group", "Other", "Made up"],
      "What type of group do you have? own": "A family council",
      "Do you have a co-chair?": ["Yes", "No"],
    };
    expect(await send(await form(answers))).toEqual({ status: "sent" });
    await change({ kind: "nameType", key: "ke", name: "Leadership group" });
    await change({ kind: "remove", id: (await find("Do you have a co-chair?")).id });
    const [request] = await requests();
    expect(request).toMatchObject({ dashboardId: id, name: "Pat Doe", company: "Doe Coaching", email: "pat@doe.test", phone: "(404) 555-0100", arrivedOn: HOST });
    expect(request.answers).toEqual([
      { question: "Your domain, if you have one", shortLabel: "Domain", kind: "short", purpose: "domain", answers: ["doe-coaching.com"] },
      { question: "What type of group do you have?", shortLabel: "Type of group", kind: "many", purpose: "group_types", answers: ["Key group", "Other"], other: "A family council" },
      // One answer only, whatever was sent.
      { question: "Do you have a co-chair?", shortLabel: "Co-chair", kind: "yesno", purpose: null, answers: ["Yes"] },
    ]);
  });

  it("is sent back, with what was typed, while something is missing", async () => {
    await change({ kind: "switch", id: (await find("Area you serve")).id, what: "required", on: true });
    await change({ kind: "switch", id: (await find("What type of group do you have?")).id, what: "required", on: true });
    const state = await send(await form({ "Do you have a co-chair?": "No" }, { name: " ", email: "nope", phone: "12" }));
    const area = rules.answerName((await find("Area you serve")).id);
    const type = rules.answerName((await find("What type of group do you have?")).id);
    const co = rules.answerName((await find("Do you have a co-chair?")).id);
    expect(state).toMatchObject({
      status: "error",
      errors: { name: "Enter your name.", email: "Enter an email address, such as name@company.com.", phone: "Enter a phone number with its area code.", [area]: "Answer this question.", [type]: "Choose at least one." },
      values: { company: ["Doe Coaching"], email: ["nope"], [co]: ["No"] },
    });
    expect(await requests()).toHaveLength(0);
  });

  it("is not held to a question added while they were typing", async () => {
    const data = await form();
    await change({ kind: "add", question: { label: "Brand new", kind: "short", required: true } });
    expect(await send(data)).toEqual({ status: "sent" });
  });

  it("only from the main address of a dashboard that is on", async () => {
    const data = await form();
    for (const host of ["chairdashboard.com", "alpha.localhost", "", "localhost:3100"]) expect(await send(data, host)).toMatchObject({ status: "error" });
    await platformDb().update(schema.dashboards).set({ enabled: false });
    forgetDashboardCache();
    expect(await send(data)).toMatchObject({ status: "error", message: "This form is not open right now. Please try again later." });
    expect(await requests()).toHaveLength(0);
  });

  it("a robot is thanked and nothing is kept, and one address may send five in ten minutes", async () => {
    const robot = await form();
    robot.set("website", "http://spam.test");
    expect(await send(robot)).toEqual({ status: "sent" });
    expect(await requests()).toHaveLength(0);
    for (let n = 0; n < 5; n += 1) expect(await send(await form())).toEqual({ status: "sent" });
    expect(await send(await form())).toMatchObject({ status: "error", values: { name: ["Pat Doe"] } });
    expect(await send(await form(), HOST, "203.0.113.9")).toEqual({ status: "sent" });
    expect(await requests()).toHaveLength(6);
  });
});
