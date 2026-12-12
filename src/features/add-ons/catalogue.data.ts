/**
 * The add-ons the platform starts with, worded as drawn in AddOns.dc.html.
 * The super admin edits them and adds more on Chair outreach; this list
 * is only where they begin. Each starts switched on, for every chair who
 * has joined, with no logo. Call Flow Tracker starts with no picture.
 */
export type StartingAddOn = {
  seedKey: string;
  name: string;
  description: string;
  link: string;
  /** A picture shipped with the app, under public/add-ons. */
  picturePath: string | null;
  sort: number;
};

export const STARTING_ADD_ONS: readonly StartingAddOn[] = [
  {
    seedKey: "authority_desk",
    name: "The Authority Desk",
    description:
      "A done-for-you newsroom: about twenty minutes of your input a month becomes published, search-ready articles in your voice.",
    link: "https://authority-desk.com/",
    picturePath: "/add-ons/the-authority-desk.jpg",
    sort: 10,
  },
  {
    seedKey: "premium_leads",
    name: "Premium Leads",
    description:
      "Finds verified decision-makers and reaches them by LinkedIn, email, phone and video, with a prompt to book a call.",
    link: "https://premiumleads.ai/",
    picturePath: "/add-ons/premium-leads.jpg",
    sort: 20,
  },
  {
    seedKey: "insta_newsletter",
    name: "Insta Newsletter",
    description: "Turns your ideas into a polished email newsletter in minutes, so you stay in touch with your audience.",
    link: "https://insta-newsletter.com/",
    picturePath: "/add-ons/insta-newsletter.jpg",
    sort: 30,
  },
  {
    seedKey: "call_flow_tracker",
    name: "Call Flow Tracker",
    description: "Tracks the phone calls your site brings in, so you can see which pages and campaigns make the phone ring.",
    link: "https://callflowtracker.com/",
    picturePath: null,
    sort: 40,
  },
];
