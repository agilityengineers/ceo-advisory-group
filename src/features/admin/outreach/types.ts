import type { AddOnAudience } from "@/features/add-ons/rules";
import type { OutreachStage } from "./rules";

/** One chair as the Chairs table shows them. */
export type ChairRowView = {
  id: string;
  /** Their name, or their email address when the list has no name for them. */
  title: string;
  /** "Email address · City, State", or what is known of it. */
  sub: string;
  stage: OutreachStage;
  unsubscribed: boolean;
  /** "Invitation · Dec 11, 2026", or null for none yet. */
  lastMessage: string | null;
  addOns: string[];
};

/** One chair's latest answers, for See answers. */
export type AnswerView = { chairId: string; title: string; date: string; pairs: { question: string; answer: string }[] };

/** An add-on as the super admin's list shows it. */
export type AddOnRowView = {
  id: string;
  seedKey: string | null;
  name: string;
  description: string;
  link: string;
  host: string;
  logoUrl: string | null;
  pictureUrl: string | null;
  promoted: boolean;
  audience: AddOnAudience;
};
