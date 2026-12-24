import "server-only";
import { eq } from "drizzle-orm";
import { platformDb, schema } from "@/server/db/client";
import { DEFAULT_TIME_ZONE, formatShortDay, todayIn } from "@/features/time/zones";
import type { Viewer } from "@/server/auth/viewer";
import { findSiteBySlug } from "@/server/tenancy/sites";
import { loadAdminAddOns } from "./add-ons-admin";
import { KIND_LABEL, type OutreachStage } from "./rules";
import { loadOutreachChairs, loadQuestions, stageCounts } from "./store";
import type { AddOnRowView, AnswerView, ChairRowView } from "./types";

/** The super admin's own time zone (their own site's), and the name their messages are signed with: the one on their chair profile, else their account's. */
export async function ownVoice(viewer: Viewer) {
  const own = viewer.memberships.find((m) => m.role === "chair" || m.role === "co_chair");
  const ownSite = own ? await findSiteBySlug(own.siteSlug) : null;
  const zone = ownSite?.timeZone ?? DEFAULT_TIME_ZONE;
  const profile = own
    ? (await platformDb().select().from(schema.chairProfiles).where(eq(schema.chairProfiles.memberId, own.memberId)).limit(1))[0]
    : undefined;
  const profileName = [profile?.firstName, profile?.lastName].filter(Boolean).join(" ").trim();
  return { own, day: (at: Date) => formatShortDay(todayIn(zone, at)), signature: profileName || viewer.name };
}

/** Everything the Chair outreach screen shows, ready to print. Dates are in the super admin's own site's time zone. */
export async function loadOutreachScreen(viewer: Viewer): Promise<{
  counts: Record<OutreachStage, number>;
  chairs: ChairRowView[];
  answers: AnswerView[];
  questions: string[];
  addOns: AddOnRowView[];
  ownAddOnsPage: string | null;
  /** How messages are signed: the name on their own chair profile, else their account's. */
  signature: string;
}> {
  const { own, day, signature } = await ownVoice(viewer);
  const [chairs, questions, addOns] = await Promise.all([loadOutreachChairs(), loadQuestions(), loadAdminAddOns()]);
  const title = (chair: (typeof chairs)[number]) => chair.name || chair.email;
  return {
    counts: stageCounts(chairs),
    chairs: chairs.map((chair) => ({
      id: chair.id,
      title: title(chair),
      sub: [chair.name ? chair.email : "", chair.place].filter(Boolean).join(" · "),
      stage: chair.stage,
      unsubscribed: chair.unsubscribed,
      lastMessage: chair.lastMessage ? `${KIND_LABEL[chair.lastMessage.kind]} · ${day(chair.lastMessage.at)}` : null,
      addOns: chair.addOns,
    })),
    answers: chairs
      .filter((chair) => chair.feedback && chair.feedbackAt)
      .sort((a, b) => (b.feedbackAt?.getTime() ?? 0) - (a.feedbackAt?.getTime() ?? 0))
      .map((chair) => ({ chairId: chair.id, title: title(chair), date: day(chair.feedbackAt!), pairs: chair.feedback ?? [] })),
    questions,
    addOns: addOns.map((addOn) => ({
      id: addOn.id,
      seedKey: addOn.seedKey,
      name: addOn.name,
      description: addOn.description,
      link: addOn.link,
      host: addOn.host,
      logoUrl: addOn.logoUrl,
      pictureUrl: addOn.pictureUrl,
      promoted: addOn.promoted,
      audience: addOn.audience,
    })),
    ownAddOnsPage: own ? `/dashboard/${own.siteSlug}/add-ons` : null,
    signature,
  };
}
