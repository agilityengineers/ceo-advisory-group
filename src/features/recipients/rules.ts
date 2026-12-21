/**
 * Who gets a page's requests: the rules the screens, the public pages and
 * the tests share. No server imports here on purpose.
 *
 * A group meeting page's "Send requests to" and an event's hosts are the
 * page's list. Everyone on it is emailed each request and can RSVP the
 * guest; the public form names only the chairs on it, never an assistant.
 */

export type RecipientRole = "chair" | "co_chair" | "assistant";

/** One person "Send requests to" offers. */
export type RecipientChoice = {
  memberId: string;
  name: string;
  role: RecipientRole;
  /** Ticked on a new page: every chair, and the assistants who get the board's new-person email. */
  startsTicked: boolean;
};

export const RECIPIENT_ROLE: Record<RecipientRole, string> = { chair: "Chair", co_chair: "Co-chair", assistant: "Assistant" };

/** "Ann Lee", "Ann Lee and Ben Ray", "Ann Lee, Ben Ray and Cy Fox". */
export function joinNames(names: string[], word: "and" | "or"): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} ${word} ${names[names.length - 1]}`;
}

/**
 * The line under "Send requests to" that says what the form will tell
 * guests, so the chair sees what a tick does. Empty while nobody is ticked:
 * the screen says why the page cannot be published then.
 */
export function goesToLine(people: Pick<RecipientChoice, "memberId" | "name" | "role">[], list: string[]): string {
  const ticked = people.filter((person) => list.includes(person.memberId));
  if (ticked.length === 0) return "";
  const chairs = ticked.filter((person) => person.role !== "assistant").map((person) => person.name);
  const assistants = ticked.filter((person) => person.role === "assistant").map((person) => person.name);
  const lines = [
    chairs.length > 0
      ? `The form tells guests their request goes to ${joinNames(chairs, "and")}.`
      : "No chair is ticked, so the form gives your site's name instead of a person's.",
  ];
  if (assistants.length > 0) lines.push(`${joinNames(assistants, "and")} ${assistants.length === 1 ? "gets" : "get"} the email too, and ${assistants.length === 1 ? "is" : "are"} not named on the page.`);
  return lines.join(" ");
}

/* ------------------------------------------------------------------ a chair who joined after a page was made */

/** A published page, as the question about a new chair needs it. */
export type OfferPage = {
  id: string;
  title: string;
  /** YYYY-MM-DD: the meeting's date, or the event's first day. */
  date: string;
  /** The page's program, or null for a page no group owns (an event, a custom event). */
  programId: string | null;
  createdAt: Date;
  /** Not over yet in the site's time zone. */
  upcoming: boolean;
  /** Who the published page sends its requests to. */
  recipients: string[];
};

/** A chair or co-chair on the site. */
export type OfferChair = {
  memberId: string;
  name: string;
  role: "chair" | "co_chair";
  /** When they took the role they hold now. */
  roleSince: Date;
  /** The programs of the groups they lead. Empty while they lead none. */
  programIds: string[];
};

/** A chair's earlier answer about one person and one page. */
export type OfferAnswer = { memberId: string; pageId: string; answeredAt: Date };

export type RecipientOffer = {
  memberId: string;
  name: string;
  role: "chair" | "co_chair";
  pages: { id: string; title: string; date: string }[];
};

/**
 * Whether a page is one of a chair's: a page no group owns is everyone's,
 * and a group's page belongs to the chairs who lead a group of its
 * program. A chair who leads no group yet has not been given any, so
 * every page is theirs until they have.
 */
export function pageIsTheirs(page: Pick<OfferPage, "programId">, chair: Pick<OfferChair, "programIds">): boolean {
  if (page.programId === null || chair.programIds.length === 0) return true;
  return chair.programIds.includes(page.programId);
}

/**
 * The pages to ask about, by person: upcoming published pages that were
 * made before the person took their role, are theirs, do not send them
 * requests, and have not been answered for since they took it.
 *
 * Worked out each time the screen is read. Nothing changes a page until
 * a chair answers.
 */
export function recipientOffers(input: { chairs: OfferChair[]; pages: OfferPage[]; answers: OfferAnswer[] }): RecipientOffer[] {
  return input.chairs.flatMap((chair): RecipientOffer[] => {
    const answered = new Set(
      input.answers.filter((answer) => answer.memberId === chair.memberId && answer.answeredAt >= chair.roleSince).map((answer) => answer.pageId),
    );
    const pages = input.pages
      .filter(
        (page) =>
          page.upcoming &&
          page.createdAt < chair.roleSince &&
          !page.recipients.includes(chair.memberId) &&
          !answered.has(page.id) &&
          pageIsTheirs(page, chair),
      )
      .sort((a, b) => (a.date || "9999").localeCompare(b.date || "9999"))
      .map((page) => ({ id: page.id, title: page.title, date: page.date }));
    return pages.length > 0 ? [{ memberId: chair.memberId, name: chair.name, role: chair.role, pages }] : [];
  });
}
