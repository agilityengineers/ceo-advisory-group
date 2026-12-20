/**
 * The Vistage programs a group meeting page can be for, plus "Custom event".
 * Wording is taken from the design file MeetingSetup.dc.html and is not to
 * be reworded. `pdf` is the file name of the overview the design names;
 * the files themselves are uploaded by the super admin.
 */
export type ProgramSeed = {
  id: string;
  name: string;
  short: string;
  label: string;
  headline: string;
  lead: string;
  who: string;
  format: string;
  blurb: string;
  url: string;
  pdf: string;
  hasProgram: boolean;
  askRevenue: boolean;
  /** The guest form a new meeting page of this type starts with. The super admin can change it. */
  guestForm: { ask: Record<string, boolean>; firm: boolean };
};

/** The six fields drawn on the guest form, all ticked. */
const DRAWN = { phone: true, company: true, title: true, employees: true, revenue: true, profession: false, industries: false, idealClient: false, referredBy: false, message: true };

/**
 * Trusted Advisor groups are for leaders of professional service firms:
 * their profession and the industries they serve matter more than the
 * size of their firm, which their chair can still ask for.
 */
const ADVISOR = { phone: true, company: true, title: true, employees: false, revenue: false, profession: true, industries: true, idealClient: true, referredBy: true, message: true };

export const PROGRAMS: ProgramSeed[] = [
  {
    "id": "ce",
    "name": "Chief Executive Program",
    "short": "Chief Executive",
    "label": "For CEOs, presidents and founders",
    "headline": "Join us as a guest at our next Chief Executive group meeting",
    "lead": "Spend a day with a confidential group of CEOs, presidents and founders from non-competing companies, and see how they work through real decisions together.",
    "who": "CEOs, presidents and founders of companies with $5M or more in annual revenue.",
    "format": "Members meet for 12 full-day peer advisory meetings a year, with one-to-one coaching from the Chair.",
    "blurb": "A confidential group of peers from non-competing companies, guided by an experienced business leader, built to help CEOs make better decisions.",
    "url": "https://vistage.com/membership/programs/chief-executive-program/",
    "pdf": "One-Sheet-CE-2025.pdf",
    "hasProgram": true,
    "askRevenue": true,
    "guestForm": { "ask": DRAWN, "firm": false }
  },
  {
    "id": "sb",
    "name": "Small Business Program",
    "short": "Small Business",
    "label": "For small business owners",
    "headline": "Join us as a guest at our next Small Business group meeting",
    "lead": "Sit in with a confidential group of small business owners from non-competing companies as they work through the strategic decisions that move a business forward.",
    "who": "Owners of businesses with $1M to $4M in annual revenue.",
    "format": "Members meet for 8 half-day and 4 full-day meetings a year, with one-to-one coaching from the Chair.",
    "blurb": "Peer advisory and coaching that helps small business owners rise above the urgent and focus on the decisions that drive growth.",
    "url": "https://vistage.com/membership/programs/small-business-program/",
    "pdf": "One-Sheet-SB-2025.pdf",
    "hasProgram": true,
    "askRevenue": true,
    "guestForm": { "ask": DRAWN, "firm": false }
  },
  {
    "id": "ta",
    "name": "Trusted Advisor Program",
    "short": "Trusted Advisor",
    "label": "For professional service providers",
    "headline": "Join us as a guest at our next Trusted Advisor group meeting",
    "lead": "Meet a group of professional service leaders who work with CEOs and business owners, and see how they grow their practices through peer advisory.",
    "who": "Leaders in professional services, such as accounting, law and public relations, who work with CEOs and business owners.",
    "format": "Members meet for 12 half-day peer advisory meetings a year.",
    "blurb": "A referral-focused community where professional service leaders sharpen their leadership and deepen their connections with Vistage CEO members.",
    "url": "https://vistage.com/membership/programs/trusted-advisor-program/",
    "pdf": "TA-Product-One-Sheet-2026.pdf",
    "hasProgram": true,
    "askRevenue": true,
    "guestForm": { "ask": ADVISOR, "firm": true }
  },
  {
    "id": "ke",
    "name": "Key Executive Program",
    "short": "Key Executive",
    "label": "For senior executives and successor candidates",
    "headline": "Join us as a guest at our next Key Executive group meeting",
    "lead": "Join senior executives from non-competing companies for a facilitated working session on the complex issues they carry for their CEOs.",
    "who": "Executive leaders, CEO direct reports and successor candidates.",
    "format": "Members meet monthly for a full-day session with 12 to 18 peers.",
    "blurb": "The Vistage experience CEO members rely on, calibrated for the senior executives whose judgment shapes the direction of the company.",
    "url": "https://vistage.com/membership/programs/key-executive-program/",
    "pdf": "Product-One-Sheet-KE.pdf",
    "hasProgram": true,
    "askRevenue": false,
    "guestForm": { "ask": DRAWN, "firm": false }
  },
  {
    "id": "al",
    "name": "Advancing Leader Program",
    "short": "Advancing Leader",
    "label": "For VPs, directors and department heads",
    "headline": "Join us as a guest at our next Advancing Leader group meeting",
    "lead": "Join experienced managers and team leads for a full-day session on strategic thinking, communication and collaboration.",
    "who": "VPs, directors, department heads and experienced team leads.",
    "format": "Members meet for 6 full-day sessions a year, every other month.",
    "blurb": "Equips the operational leaders a CEO depends on to turn strategy into action and deliver results.",
    "url": "https://vistage.com/membership/programs/advancing-leader-program/",
    "pdf": "Product-One-Sheets-AL-2023-10.pdf",
    "hasProgram": true,
    "askRevenue": false,
    "guestForm": { "ask": DRAWN, "firm": false }
  },
  {
    "id": "el",
    "name": "Emerging Leader Program",
    "short": "Emerging Leader",
    "label": "For rising managers and high-potential contributors",
    "headline": "Join us as a guest at our next Emerging Leader group meeting",
    "lead": "Join rising managers and high-potential contributors for a full-day session that blends expert instruction, hands-on practice and peer discussion.",
    "who": "Rising managers and high-potential contributors.",
    "format": "Members meet every other month for a full-day session.",
    "blurb": "A structured peer advisory group that prepares rising managers for the next level of leadership.",
    "url": "https://vistage.com/membership/programs/emerging-leader-program/",
    "pdf": "Product-One-Sheet-EL.pdf",
    "hasProgram": true,
    "askRevenue": false,
    "guestForm": { "ask": DRAWN, "firm": false }
  },
  {
    "id": "vi",
    "name": "Vistage Inside Program",
    "short": "Vistage Inside",
    "label": "For organizations seeking a customized experience",
    "headline": "Join our next Vistage Inside session",
    "lead": "See the Vistage peer advisory model applied inside one company, with a Chair facilitating the leaders a CEO chooses.",
    "who": "A leadership team chosen by its CEO, meeting inside the company.",
    "format": "Teams typically meet 6 to 12 times a year, facilitated by a Vistage Chair.",
    "blurb": "The peer advisory experience brought inside a company, focused on the goals and initiatives that matter most to that business.",
    "url": "https://vistage.com/membership/programs/vistage-inside-program/",
    "pdf": "Product-One-Sheet-VI.pdf",
    "hasProgram": true,
    "askRevenue": false,
    "guestForm": { "ask": DRAWN, "firm": false }
  },
  {
    "id": "custom",
    "name": "Custom event",
    "short": "Custom event",
    "label": "Event",
    "headline": "Join us at our next event",
    "lead": "[One or two sentences on what this event is and why someone should come.]",
    "who": "[Who this event is for.]",
    "format": "[What guests can expect.]",
    "blurb": "",
    "url": "",
    "pdf": "",
    "hasProgram": false,
    "askRevenue": false,
    "guestForm": { "ask": DRAWN, "firm": false }
  }
];
