import type { ChairLink } from "@/features/chair-page/links";
import { formatClock } from "@/features/time/zones";
import { dateOfDay, dayCount, websiteLink, type EventDoc, type Partner } from "./rules";

/**
 * What an event page prints, worked out from the event and the people it
 * names: "Open to", the schedule by day, and the speakers. No server
 * imports, so the tests read it directly.
 */

export type ChairForPage = { memberId: string; name: string; title: string; about: ChairLink | null };

export type SpeakerPage = { id: string; name: string; role: string; photoUrl: string | null; talkTitle: string; summary: string; href: string | null };

export type PageContext = {
  siteName: string;
  /** The site's chairs, for a session a chair leads. */
  chairs: ChairForPage[];
  /** Published speaker pages, by id. */
  pages: Map<string, SpeakerPage>;
  /** Speaker pages attached to the event without a session. */
  attached: string[];
  groups: { id: string; name: string; type: string }[];
  partnersOn: boolean;
};

/* ------------------------------------------------------------------ open to */

/** The chips under "Open to", as drawn. */
export function openTo(doc: Pick<EventDoc, "audience">, context: Pick<PageContext, "siteName" | "groups" | "partnersOn">): string[] {
  const { audience } = doc;
  const chips: string[] = [];
  if (audience.allGroups) chips.push(`All ${context.siteName} members`);
  else {
    for (const group of context.groups) {
      if (audience.groupIds.includes(group.id)) chips.push(group.type ? `${group.name} (${group.type})` : group.name);
    }
  }
  if (audience.otherChairs) chips.push("Other chairs' groups");
  if (audience.guests) chips.push("Guests and prospects");
  if (audience.partnerInvitees && context.partnersOn) chips.push("Partner invitees");
  return chips;
}

/* ------------------------------------------------------------------ the schedule */

export type Who =
  | { kind: "none" }
  | { kind: "text"; text: string }
  | { kind: "chair"; name: string; title: string; about: ChairLink | null }
  | { kind: "page"; name: string; role: string; href: string | null };

export type ScheduleRow = { id: string; time: string; title: string; who: Who };
export type ScheduleDay = { n: number; label: string; rows: ScheduleRow[] };

const partnerOf = (doc: Pick<EventDoc, "partners">, id: string): Partner | undefined => doc.partners.find((partner) => partner.id === id);

function who(doc: EventDoc, session: EventDoc["sessions"][number], context: PageContext): Who {
  const { speaker } = session;
  switch (speaker.kind) {
    case "none":
      return { kind: "none" };
    case "hosts":
      return { kind: "text", text: "Your hosts" };
    case "chair": {
      const chair = context.chairs.find((candidate) => candidate.memberId === speaker.memberId);
      return chair ? { kind: "chair", name: chair.name, title: chair.title, about: chair.about } : { kind: "none" };
    }
    case "page": {
      const page = context.pages.get(speaker.speakerId);
      if (page) return { kind: "page", name: page.name, role: page.role, href: page.href };
      return speaker.name ? { kind: "text", text: speaker.name } : { kind: "none" };
    }
    case "partner": {
      const partner = partnerOf(doc, speaker.partnerId);
      const name = speaker.name || partner?.name || "";
      const detail = speaker.detail || (speaker.name ? (partner?.name ?? "") : "");
      return name ? { kind: "text", text: [name, detail].filter(Boolean).join(", ") } : { kind: "none" };
    }
    case "name":
      return { kind: "text", text: [speaker.name, speaker.detail].filter(Boolean).join(", ") };
  }
}

function dayLabel(doc: EventDoc, n: number): string {
  const date = dateOfDay(doc, n);
  if (!date) return `Day ${n}`;
  const [year, month, day] = date.split("-").map(Number);
  const printed = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric" }).format(new Date(Date.UTC(year, month - 1, day)));
  return `Day ${n} · ${printed}`;
}

/** Sessions grouped by day, each day in time order. Days with no sessions are left out. */
export function scheduleDays(doc: EventDoc, context: PageContext): ScheduleDay[] {
  const days = dayCount(doc);
  const out: ScheduleDay[] = [];
  for (let n = 1; n <= days; n += 1) {
    let last = "";
    const sessions = doc.sessions
      .filter((session) => Math.min(session.day, days) === n)
      // A session with no time stays just after the one listed before it.
      .map((session, index) => {
        if (session.time) last = session.time;
        return { session, index, at: session.time || last };
      })
      .sort((a, b) => a.at.localeCompare(b.at) || a.index - b.index);
    if (sessions.length === 0) continue;
    out.push({
      n,
      label: dayLabel(doc, n),
      rows: sessions.map(({ session }) => ({ id: session.id, time: formatClock(session.time), title: session.title, who: who(doc, session, context) })),
    });
  }
  return out;
}

/* ------------------------------------------------------------------ the speakers */

export type SpeakerCardView = {
  key: string;
  name: string;
  /** "Title, company". */
  role: string;
  photoUrl: string | null;
  /** The partner's logo stands in for a photo: drawn whole, not cropped. */
  logo: boolean;
  /** "Session title. A line on what they will cover." */
  text: string;
  /** "Meet the speaker": their page on this site. */
  href: string | null;
  partner: boolean;
};

const sentence = (title: string, about: string) => [title ? (/[.!?]$/.test(title) ? title : `${title}.`) : "", about].filter(Boolean).join(" ");

/**
 * The Speakers section: each speaker page, partner speaker and named
 * speaker a session names, once, with the first session they lead; then
 * any speaker page attached to the event without a session. The hosts and
 * the site's own chairs are in "Hosted by" instead.
 */
export function speakerCards(doc: EventDoc, context: PageContext): SpeakerCardView[] {
  const cards: SpeakerCardView[] = [];
  const seen = new Set<string>();
  for (const session of doc.sessions) {
    const { speaker } = session;
    if (speaker.kind === "page") {
      const page = context.pages.get(speaker.speakerId);
      if (!page || seen.has(`page:${page.id}`)) continue;
      seen.add(`page:${page.id}`);
      cards.push({ key: `page:${page.id}`, name: page.name, role: page.role, photoUrl: page.photoUrl, logo: false, text: sentence(session.title, session.about || page.summary), href: page.href, partner: false });
    } else if (speaker.kind === "partner") {
      const partner = partnerOf(doc, speaker.partnerId);
      const name = speaker.name || partner?.name || "";
      const key = `partner:${speaker.partnerId}:${name.toLowerCase()}`;
      if (!name || seen.has(key)) continue;
      seen.add(key);
      const showPartner = context.partnersOn;
      cards.push({
        key,
        name,
        role: speaker.detail || (speaker.name && partner ? partner.name : ""),
        photoUrl: showPartner ? (partner?.logo?.url ?? null) : null,
        logo: showPartner && Boolean(partner?.logo),
        text: sentence(session.title, session.about),
        href: null,
        partner: showPartner,
      });
    } else if (speaker.kind === "name") {
      const key = `name:${speaker.name.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      cards.push({ key, name: speaker.name, role: speaker.detail, photoUrl: null, logo: false, text: sentence(session.title, session.about), href: null, partner: false });
    }
  }
  for (const id of context.attached) {
    const page = context.pages.get(id);
    if (!page || seen.has(`page:${page.id}`)) continue;
    seen.add(`page:${page.id}`);
    cards.push({ key: `page:${page.id}`, name: page.name, role: page.role, photoUrl: page.photoUrl, logo: false, text: sentence(page.talkTitle, page.summary), href: page.href, partner: false });
  }
  return cards;
}

/** The speaker pages the sessions name, for loading their cards. */
export function sessionSpeakerIds(doc: Pick<EventDoc, "sessions">): string[] {
  return [...new Set(doc.sessions.flatMap((session) => (session.speaker.kind === "page" ? [session.speaker.speakerId] : [])))];
}

/* ------------------------------------------------------------------ partners */

export type PartnerView = { id: string; name: string; about: string; href: string; logoUrl: string | null };

export function partnerViews(doc: Pick<EventDoc, "partners">): { presenting: PartnerView[]; supporting: PartnerView[] } {
  const view = (partner: Partner): PartnerView => ({ id: partner.id, name: partner.name, about: partner.about, href: websiteLink(partner.website), logoUrl: partner.logo?.url ?? null });
  return {
    presenting: doc.partners.filter((partner) => partner.level === "presenting").map(view),
    supporting: doc.partners.filter((partner) => partner.level === "supporting").map(view),
  };
}

/** Initials for a speaker with no photo: "Gia Guest" is "GG". */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return ((words[0]?.[0] ?? "") + (words.length > 1 ? (words[words.length - 1][0] ?? "") : "")).toUpperCase();
}
