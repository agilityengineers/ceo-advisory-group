import { z } from "zod";
import { emailAddress, line, phoneNumber } from "@/features/leads/rules";
import type { QuestionKind, QuestionPurpose, RequestAnswer } from "@/server/db/schema/dashboards";
import { words } from "./settings";

/**
 * The invitation form: the questions it asks, the group types it offers,
 * and how what a visitor sends is read. No server imports here, so the
 * form, the super admin's screen and the tests can use it.
 */

export type { QuestionKind, QuestionPurpose, RequestAnswer };

export const KIND_LABEL: Record<QuestionKind, string> = {
  short: "Short answer",
  long: "Long answer",
  yesno: "Yes or no",
  one: "Choose one",
  many: "Tick all that apply",
};
export const hasChoices = (kind: QuestionKind) => kind === "one" || kind === "many";

/** On every dashboard's form. They are what an invitation needs. */
export const ALWAYS_ASKED = ["Your name", "Company name", "Email", "Phone"] as const;

export const QUESTION_LIMITS = { label: 160, questions: 30, choices: 30, choice: 80 } as const;

/** What Chair Dashboard asks to start with, as drawn. */
export const STARTING_QUESTIONS: { label: string; shortLabel: string; placeholder: string; kind: QuestionKind; purpose: QuestionPurpose | null }[] = [
  { label: "Your domain, if you have one", shortLabel: "Domain", placeholder: "your-domain.com", kind: "short", purpose: "domain" },
  { label: "Area you serve", shortLabel: "Area", placeholder: "City and state", kind: "short", purpose: "area" },
  { label: "What type of group do you have?", shortLabel: "Type of group", placeholder: "", kind: "many", purpose: "group_types" },
  { label: "Do you have more than one group?", shortLabel: "More than one group", placeholder: "", kind: "yesno", purpose: null },
  { label: "Do you have a co-chair?", shortLabel: "Co-chair", placeholder: "", kind: "yesno", purpose: null },
];

/* ---------- Group types ---------- */

/** "Name visitors see", by meeting type, as drawn. None names the organization. */
export const VISITOR_NAME: Record<string, string> = {
  ce: "Chief executive",
  sb: "Small business",
  ta: "Trusted advisor",
  ke: "Key group",
  al: "Advancing leader",
  el: "Emerging leader",
  vi: "Inside group",
};
export const OTHER = "Other";
export const GROUP_TYPE_MAX = 60;

export type GroupType = {
  /** A meeting type's id, "other", or the id of one the super admin added. */
  key: string;
  from: "program" | "own" | "other";
  /** The meeting type's name on the platform. Never sent to a visitor. */
  program: string | null;
  name: string;
  offered: boolean;
};
export type StoredGroupType = { id: string; programId: string | null; isOther: boolean; name: string; offered: boolean };

/** The meeting types, then the super admin's own, then Other, each with what the super admin changed. */
export function groupTypes(programs: { id: string; name: string; short: string; hasProgram: boolean }[], stored: StoredGroupType[]): GroupType[] {
  const other = stored.find((row) => row.isOther);
  return [
    ...programs
      .filter((program) => program.hasProgram)
      .map((program): GroupType => {
        const row = stored.find((one) => one.programId === program.id);
        const usual = VISITOR_NAME[program.id] ?? (program.short.replace(/\bvistage\b/gi, " ").replace(/\s+/g, " ").trim() || "Group");
        return { key: program.id, from: "program", program: program.name, name: row?.name ?? usual, offered: row?.offered ?? true };
      }),
    ...stored.filter((row) => !row.isOther && row.programId === null).map((row): GroupType => ({ key: row.id, from: "own", program: null, name: row.name, offered: row.offered })),
    { key: "other", from: "other", program: null, name: OTHER, offered: other?.offered ?? true },
  ];
}

/* ---------- the form as a visitor gets it ---------- */

export type StoredQuestion = {
  id: string;
  label: string;
  shortLabel: string;
  placeholder: string;
  kind: QuestionKind;
  choices: string[];
  hasOther: boolean;
  required: boolean;
  asked: boolean;
  purpose: QuestionPurpose | null;
};
export type PublicQuestion = Pick<StoredQuestion, "id" | "label" | "placeholder" | "kind" | "choices" | "hasOther" | "required">;
export type PublicForm = { questions: PublicQuestion[]; thankYou: string };

export const USUAL_THANK_YOU = "Thank you. We have your request and will be in touch.";

/** The questions that are asked, each with the choices it offers now. */
export function askedQuestions(stored: StoredQuestion[], types: GroupType[]): StoredQuestion[] {
  return stored
    .filter((question) => question.asked)
    .map((question) => {
      if (question.kind === "yesno") return { ...question, choices: ["Yes", "No"], hasOther: false };
      if (question.purpose !== "group_types") return question;
      const offered = types.filter((type) => type.offered);
      return { ...question, choices: offered.filter((type) => type.from !== "other").map((type) => type.name), hasOther: offered.some((type) => type.from === "other") };
    })
    // Nothing left to choose from: nothing to ask.
    .filter((question) => question.kind === "short" || question.kind === "long" || question.choices.length > 0 || question.hasOther);
}

export function toPublicQuestion({ id, label, placeholder, kind, choices, hasOther, required }: StoredQuestion): PublicQuestion {
  return { id, label, placeholder, kind, choices, hasOther, required };
}

/* ---------- what a visitor sends ---------- */

const needed = (max: number, message: string) => line(max).pipe(z.string().min(1, message));
const fixedSchema = z.object({
  name: needed(160, "Enter your name."),
  company: needed(160, "Enter your company name."),
  email: z.string().min(1, "Enter your email address.").pipe(emailAddress),
  phone: z.string().min(1, "Enter your phone number.").pipe(phoneNumber),
});
export type FixedAnswers = z.infer<typeof fixedSchema>;

export const answerName = (id: string) => `q-${id}`;
export const otherName = (id: string) => `q-${id}-other`;
const TEXT_MAX = { short: 200, long: 2000 } as const;
export const OTHER_MAX = 200;

export type RequestValues = Record<string, string[]>;
export type ReadRequest =
  | { ok: true; fixed: FixedAnswers; answers: RequestAnswer[] }
  | { ok: false; errors: Record<string, string>; values: RequestValues };

/**
 * Reads the form against the questions as they stand now. Whatever does not
 * belong to one of them is dropped. A question the visitor was never shown,
 * because it was added while they were typing, is not held against them:
 * the form says which it showed.
 */
export function readRequest(questions: StoredQuestion[], formData: FormData): ReadRequest {
  const all = (name: string) => formData.getAll(name).flatMap((value) => (typeof value === "string" ? [value.slice(0, TEXT_MAX.long + 1)] : []));
  const first = (name: string) => all(name)[0] ?? "";
  const shown = new Set(all("shown"));
  const values: RequestValues = {};
  const errors: Record<string, string> = {};

  const typed = { name: first("name"), company: first("company"), email: first("email"), phone: first("phone") };
  for (const [name, value] of Object.entries(typed)) values[name] = [value];
  const fixed = fixedSchema.safeParse(typed);
  if (!fixed.success) for (const issue of fixed.error.issues) errors[String(issue.path[0])] ??= issue.message;

  const answers: RequestAnswer[] = [];
  for (const question of questions) {
    const name = answerName(question.id);
    const base = { question: question.label, shortLabel: question.shortLabel, kind: question.kind, purpose: question.purpose };
    const mustAnswer = question.required && shown.has(question.id);
    if (question.kind === "short" || question.kind === "long") {
      const text = question.kind === "short" ? first(name).replace(/\s+/g, " ").trim() : first(name).replace(/\r\n/g, "\n").trim();
      values[name] = [text];
      const max = TEXT_MAX[question.kind];
      if (text.length > max) errors[name] = `Keep this to ${max.toLocaleString("en-US")} characters or fewer.`;
      else if (text) answers.push({ ...base, answers: [text] });
      else if (mustAnswer) errors[name] = "Answer this question.";
      continue;
    }
    const sent = new Set(all(name));
    const chosen = question.choices.filter((choice) => sent.has(choice));
    const other = question.hasOther && sent.has(OTHER);
    const own = other ? first(otherName(question.id)).replace(/\s+/g, " ").trim() : "";
    values[name] = [...chosen, ...(other ? [OTHER] : [])];
    values[otherName(question.id)] = [own];
    // One answer only, whatever was sent.
    const kept = question.kind === "many" ? values[name] : values[name].slice(0, 1);
    if (own.length > OTHER_MAX) errors[name] = `Keep your own answer to ${OTHER_MAX} characters or fewer.`;
    else if (kept.length > 0) answers.push({ ...base, answers: kept, ...(own && kept.includes(OTHER) ? { other: own } : {}) });
    else if (mustAnswer) errors[name] = question.kind === "many" ? "Choose at least one." : "Choose an answer.";
  }
  return fixed.success && Object.keys(errors).length === 0 ? { ok: true, fixed: fixed.data, answers } : { ok: false, errors, values };
}

/* ---------- the changes the super admin's screen can make ---------- */

const oneLine = (max: number) => words(max).transform((text) => text.replace(/\s+/g, " "));

export const questionSchema = z
  .object({
    label: oneLine(QUESTION_LIMITS.label).pipe(z.string().min(1, "Write the question.")),
    kind: z.enum(["short", "long", "yesno", "one", "many"]),
    /** One on each line. */
    choices: z.string().max(10_000).default(""),
    hasOther: z.boolean().default(false),
    required: z.boolean().default(false),
  })
  .transform((input, context) => {
    if (!hasChoices(input.kind)) return { ...input, choices: [] as string[], hasOther: false };
    const choices: string[] = [];
    for (const raw of input.choices.split(/\r?\n/)) {
      const choice = raw.replace(/\s+/g, " ").trim();
      // "Other" has a switch of its own.
      if (!choice || choice.toLowerCase() === OTHER.toLowerCase() || choices.some((one) => one.toLowerCase() === choice.toLowerCase())) continue;
      choices.push(choice);
    }
    const problem = /vistage/i.test(input.choices)
      ? "This page never names Vistage. Choose other words."
      : choices.length > QUESTION_LIMITS.choices
        ? `Offer ${QUESTION_LIMITS.choices} choices or fewer.`
        : choices.some((choice) => choice.length > QUESTION_LIMITS.choice)
          ? `Keep each choice to ${QUESTION_LIMITS.choice} characters or fewer.`
          : null;
    if (problem) context.addIssue({ code: "custom", path: ["choices"], message: problem });
    return { ...input, choices };
  });
export type QuestionInput = z.input<typeof questionSchema>;

const groupTypeName = oneLine(GROUP_TYPE_MAX).pipe(z.string().min(1, "Write the name visitors see."));

export const formChangeSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("add"), question: z.unknown() }),
  z.object({ kind: z.literal("save"), id: z.uuid(), question: z.unknown() }),
  z.object({ kind: z.literal("remove"), id: z.uuid() }),
  z.object({ kind: z.literal("switch"), id: z.uuid(), what: z.enum(["required", "asked"]), on: z.boolean() }),
  z.object({ kind: z.literal("order"), ids: z.array(z.uuid()).max(QUESTION_LIMITS.questions * 2) }),
  z.object({ kind: z.literal("copy"), from: z.uuid("Choose a dashboard.") }),
  z.object({ kind: z.literal("offer"), key: z.string().max(60), on: z.boolean() }),
  z.object({ kind: z.literal("nameType"), key: z.string().max(60), name: groupTypeName }),
  z.object({ kind: z.literal("addType"), name: groupTypeName }),
  z.object({ kind: z.literal("removeType"), key: z.uuid() }),
]);
export type FormChange = z.input<typeof formChangeSchema>;
