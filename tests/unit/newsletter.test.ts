import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  fromNewsletterAnswers,
  NEWSLETTER_KEYS,
  NEWSLETTER_PERSONA,
  NEWSLETTER_SEED_VERSION,
  newsletterGroupId,
  toNewsletterAnswers,
  type ChairSetup,
  type NewsletterPrefill,
} from "@/features/onboarding/newsletter";
import { CADENCES, NO_USUAL_MEETING, ORDINALS, venueLine, WEEKDAYS, type UsualMeeting } from "@/features/onboarding/rules";

/**
 * Get started and Insta Newsletter: this platform's data said in the
 * answer keys of Insta Newsletter's Chair questionnaire, and read back.
 *
 * No database: the translation is plain values in and plain values out.
 * Nothing is imported from Insta Newsletter either. What this platform
 * depends on there is pinned at the foot of this file, as THE CONTRACT.
 */

type Meeting = ChairSetup["meetings"][number];
type Answers = Record<string, unknown>;
type Item = Record<string, unknown>;

const ORIGIN = "https://nora.ceo-advisory-group.com";

const USUAL: UsualMeeting = {
  cadence: "monthly",
  ordinal: "second",
  weekday: "tuesday",
  note: "",
  startTime: "08:00",
  endTime: "16:00",
  venueName: "The Capital Club",
  venueAddress: "12 Peachtree St NE, Atlanta, GA 30303",
};
/** The place a meeting page drafted by Get started holds. */
const USUAL_PLACE = "The Capital Club, 12 Peachtree St NE, Atlanta, GA 30303";

const CE = { id: "0b9d5c1e-7a34-4f2b-9c66-1d2e3f405162", name: "CE 4417", programId: "ce", customType: "" };
const KE = { id: "5e2a7f90-13bc-4d68-a1f4-9b8c7d6e5f40", name: "Key Executives of Midtown", programId: "ke", customType: "" };
const FAMILY = { id: "c4d1e8a2-6b5f-4093-8e7d-a1b2c3d4e5f6", name: "Family business owners", programId: null, customType: "Family business" };
// Written out, not worked out with the function under test.
const CE_ID = "0b9d5c1e7a344f2b9c661d2e";
const KE_ID = "5e2a7f9013bc4d68a1f49b8c";
const FAMILY_ID = "c4d1e8a26b5f40938e7da1b2";

/** A meeting as Get started drafts one: the usual times and place, not yet published. */
const meeting = (date: string, more: Partial<Meeting> = {}): Meeting => ({
  date,
  startTime: USUAL.startTime,
  endTime: USUAL.endTime,
  where: USUAL_PLACE,
  programId: "ce",
  published: false,
  path: `/meetings/chief-executive-${date}`,
  ...more,
});

const NORA: ChairSetup = {
  profile: {
    firstName: "Nora",
    lastName: "Whitfield",
    phone: "(404) 555-0142",
    publicEmail: "Nora.Whitfield@Example.com",
    cityState: "Atlanta, GA",
    linkedinUrl: "https://www.linkedin.com/in/nora-whitfield",
    bookingUrl: "https://calendly.com/nora-whitfield/ceo-interview",
    shortBio: "Nora chairs three Vistage groups in Atlanta. Before that she ran a packaging plant for eleven years.",
    photoUrl: `${ORIGIN}/files/3f6c1a52-9d0e-4b7a-8c1d-2e5f60718293/nora.jpg`,
  },
  siteOrigin: ORIGIN,
  timeZone: "America/New_York",
  usual: USUAL,
  groups: [CE, KE, FAMILY],
  meetings: [
    meeting("2027-03-09", { speakerName: "Dana Okafor", speakerTopic: "Pricing with confidence" }),
    meeting("2027-03-18", {
      startTime: "09:00",
      endTime: "15:00",
      where: "Midtown Exchange, 800 West Peachtree St NW, Atlanta, GA 30308",
      programId: "ke",
      published: true,
      path: "/meetings/key-executive-2027-03-18",
    }),
    meeting("2027-04-13", { published: true }),
    meeting("2027-04-22", { where: "", programId: "custom", path: "/meetings/family-business-2027-04-22" }),
  ],
};

const NO_PROFILE: ChairSetup["profile"] = {
  firstName: "",
  lastName: "",
  phone: "",
  publicEmail: "",
  cityState: "",
  linkedinUrl: "",
  bookingUrl: "",
  shortBio: "",
  photoUrl: null,
};

/** A chair who has only just signed in: a site, and nothing said yet. */
const NEW_CHAIR: ChairSetup = { profile: NO_PROFILE, siteOrigin: ORIGIN, timeZone: "America/Chicago", usual: NO_USUAL_MEETING, groups: [], meetings: [] };

const withProfile = (more: Partial<ChairSetup["profile"]>): ChairSetup => ({ ...NORA, profile: { ...NORA.profile, ...more } });
const withUsual = (more: Partial<UsualMeeting>): ChairSetup => ({ ...NORA, usual: { ...USUAL, ...more } });
const withMeetings = (meetings: Meeting[], more: Partial<ChairSetup> = {}): ChairSetup => ({ ...NORA, ...more, meetings });

const groupsOf = (answers: Answers) => (answers.groups ?? []) as Item[];
const meetingsOf = (answers: Answers) => (answers.upcoming_speakers ?? []) as Item[];
/** The one meeting a set-up sends, as Insta Newsletter would hold it. */
const onlyMeeting = (setup: ChairSetup): Item => {
  const sent = meetingsOf(toNewsletterAnswers(setup));
  expect(sent).toHaveLength(1);
  return sent[0];
};

const ABOUT_KEYS = ["full_name", "email", "mobile_phone", "headshot", "linkedin_url", "website_url", "bio"];
const FOOTER_KEYS = ["footer_phone", "footer_email", "footer_linkedin", "footer_booking_link"];

describe("a chair's set-up, said in Insta Newsletter's answer keys", () => {
  it("gives exactly the answers of a full set-up", () => {
    expect(toNewsletterAnswers(NORA)).toEqual({
      // About you
      full_name: "Nora Whitfield",
      email: "nora.whitfield@example.com",
      mobile_phone: "(404) 555-0142",
      headshot: "https://nora.ceo-advisory-group.com/files/3f6c1a52-9d0e-4b7a-8c1d-2e5f60718293/nora.jpg",
      linkedin_url: "https://www.linkedin.com/in/nora-whitfield",
      website_url: "https://nora.ceo-advisory-group.com/",
      bio: "Nora chairs three Vistage groups in Atlanta. Before that she ran a packaging plant for eleven years.",
      // Your group(s)
      groups: [
        { id: CE_ID, name: "CE 4417", type: "CE", city: "Atlanta", state: "GA" },
        { id: KE_ID, name: "Key Executives of Midtown", type: "KE", city: "Atlanta", state: "GA" },
        { id: FAMILY_ID, name: "Family business owners", type: "other", city: "Atlanta", state: "GA" },
      ],
      // Meeting logistics
      cadence: "monthly",
      recurrence_ordinal: "second",
      recurrence_weekday: "tuesday",
      start_time: "08:00",
      end_time: "16:00",
      timezone: "America/New_York",
      venue_name: "The Capital Club",
      venue_address: "12 Peachtree St NE, Atlanta, GA 30303",
      upcoming_speakers: [
        { date: "2027-03-09", name: "Dana Okafor", topic: "Pricing with confidence", group: CE_ID },
        {
          date: "2027-03-18",
          start_time: "09:00",
          end_time: "15:00",
          venue: "Midtown Exchange",
          venue_address: "800 West Peachtree St NW, Atlanta, GA 30308",
          group: KE_ID,
        },
        { date: "2027-04-13", group: CE_ID },
        { date: "2027-04-22", group: FAMILY_ID },
      ],
      // Audience and growth: the soonest page visitors can open, not the soonest meeting
      guest_link: "https://nora.ceo-advisory-group.com/meetings/key-executive-2027-03-18",
      // Newsletter preferences
      footer_phone: "(404) 555-0142",
      footer_email: "nora.whitfield@example.com",
      footer_linkedin: "https://www.linkedin.com/in/nora-whitfield",
      footer_booking_link: "https://calendly.com/nora-whitfield/ceo-interview",
    });
  });

  it("sends only what is known: a new chair has a site and a time zone, and nothing else", () => {
    expect(toNewsletterAnswers(NEW_CHAIR)).toEqual({ website_url: "https://nora.ceo-advisory-group.com/", timezone: "America/Chicago" });
  });

  it("never sends an empty value, at any depth", () => {
    const walk = (value: unknown): void => {
      if (Array.isArray(value)) return value.forEach(walk);
      if (value && typeof value === "object") return Object.values(value).forEach(walk);
      expect(typeof value).toBe("string");
      expect(value).not.toBe("");
    };
    for (const setup of SAMPLES) {
      const answers = toNewsletterAnswers(setup);
      walk(answers);
      for (const list of [groupsOf(answers), meetingsOf(answers)]) expect(list.every((item) => Object.keys(item).length > 0)).toBe(true);
      // No list at all rather than an empty one.
      for (const value of Object.values(answers)) if (Array.isArray(value)) expect(value.length).toBeGreaterThan(0);
    }
  });

  it("does not change what it was given", () => {
    const before = JSON.stringify(NORA);
    toNewsletterAnswers(NORA);
    expect(JSON.stringify(NORA)).toBe(before);
  });
});

describe("About you", () => {
  it("leaves out every About you key but the site's address when the profile is empty", () => {
    const answers = toNewsletterAnswers({ ...NORA, profile: NO_PROFILE });
    expect(Object.keys(answers).filter((key) => ABOUT_KEYS.includes(key))).toEqual(["website_url"]);
    expect(Object.keys(answers).filter((key) => FOOTER_KEYS.includes(key))).toEqual([]);
    // What is not the profile's is still sent.
    expect(groupsOf(answers).map((group) => group.name)).toEqual(["CE 4417", "Key Executives of Midtown", "Family business owners"]);
  });

  it.each([
    ["Nora", "Whitfield", "Nora Whitfield"],
    ["  Nora ", " Whitfield  ", "Nora Whitfield"],
    ["Nora", "", "Nora"],
    ["", "Whitfield", "Whitfield"],
    ["Mary Ann", "de la Cruz", "Mary Ann de la Cruz"],
  ])("joins the first name %j and the last name %j", (firstName, lastName, fullName) => {
    expect(toNewsletterAnswers(withProfile({ firstName, lastName })).full_name).toBe(fullName);
  });

  it("writes the email in lower case, in About you and in the footer", () => {
    const answers = toNewsletterAnswers(withProfile({ publicEmail: "  Nora@Example.COM " }));
    expect(answers.email).toBe("nora@example.com");
    expect(answers.footer_email).toBe("nora@example.com");
  });

  it.each(["nora at example.com", "nora@example", "nora@@example.com", "nora @example.com", "@example.com"])(
    "leaves out %j, which Insta Newsletter would refuse as an email",
    (publicEmail) => {
      const answers = toNewsletterAnswers(withProfile({ publicEmail }));
      expect(answers).not.toHaveProperty("email");
      expect(answers).not.toHaveProperty("footer_email");
    },
  );

  it("sends the phone number as typed, trimmed", () => {
    const answers = toNewsletterAnswers(withProfile({ phone: "  404.555.0142 ext. 7 " }));
    expect(answers.mobile_phone).toBe("404.555.0142 ext. 7");
    expect(answers.footer_phone).toBe("404.555.0142 ext. 7");
  });

  describe("the bio: 1,000 characters here, 600 there", () => {
    const bioOf = (shortBio: string) => toNewsletterAnswers(withProfile({ shortBio })).bio as string;

    it("sends a bio of exactly 600 characters whole", () => {
      const bio = `${"a".repeat(299)}. ${"b".repeat(298)}.`;
      expect(bio).toHaveLength(600);
      expect(bioOf(bio)).toBe(bio);
    });

    it("cuts a bio of 601 characters at the end of the last whole sentence that fits", () => {
      const bio = `${"a".repeat(299)}. ${"b".repeat(299)}.`;
      expect(bio).toHaveLength(601);
      expect(bioOf(bio)).toBe(`${"a".repeat(299)}.`);
    });

    it("keeps a sentence that ends exactly at the limit", () => {
      const fits = `${"a".repeat(299)}. ${"b".repeat(298)}.`;
      expect(bioOf(`${fits} And one more sentence.`)).toBe(fits);
    });

    it("keeps every whole sentence that fits, closing quotes included", () => {
      const start = "She asks one thing of every member: \u201cWhat will you do by Friday?\u201d Then she holds them to it!";
      expect(bioOf(`${start} ${"word ".repeat(150)}`)).toBe(start);
    });

    it("cuts one long sentence after the last whole word that fits", () => {
      const cut = bioOf("word ".repeat(150));
      expect(cut).toBe(Array.from({ length: 120 }, () => "word").join(" "));
      expect(cut).toHaveLength(599);
    });

    it("keeps a word that ends exactly at the limit, and leaves no comma behind", () => {
      expect(bioOf(`${"x".repeat(600)} tail`)).toBe("x".repeat(600));
      expect(bioOf(`${"x".repeat(590)}, ${"y".repeat(50)}`)).toBe("x".repeat(590));
    });

    it("cuts a single word longer than the limit at the limit", () => {
      expect(bioOf("x".repeat(1000))).toBe("x".repeat(600));
    });

    it("never sends more than 600 characters, whatever the bio", () => {
      const sentence = "Nora has chaired Vistage groups since 2014, and before that she ran a plant. ";
      for (let length = 590; length <= 1000; length += 7) {
        const bio = sentence.repeat(14).slice(0, length).trim();
        const sent = bioOf(bio);
        expect(sent.length).toBeLessThanOrEqual(600);
        expect(sent.length).toBeGreaterThan(0);
        expect(bio.startsWith(sent)).toBe(true);
      }
    });
  });

  describe("links", () => {
    /** The answers that carry the photo, the LinkedIn link and the booking link. */
    const linksOf = (address: string) => {
      const answers = toNewsletterAnswers(withProfile({ photoUrl: address, linkedinUrl: address, bookingUrl: address }));
      return [answers.headshot, answers.linkedin_url, answers.footer_linkedin, answers.footer_booking_link];
    };

    it.each([
      ["https://www.linkedin.com/in/nora-whitfield", "https://www.linkedin.com/in/nora-whitfield"],
      // Insta Newsletter's link rule takes http as well as https, so an http link is not refused.
      ["http://www.linkedin.com/in/nora-whitfield", "http://www.linkedin.com/in/nora-whitfield"],
      // Written out in full, as Insta Newsletter stores a link.
      ["HTTPS://WWW.LinkedIn.com/in/Nora", "https://www.linkedin.com/in/Nora"],
      ["  https://linkedin.com  ", "https://linkedin.com/"],
      ["https://calendly.com/nora/ceo interview", "https://calendly.com/nora/ceo%20interview"],
    ])("sends %j as %j", (address, stored) => {
      expect(linksOf(address)).toEqual([stored, stored, stored, stored]);
    });

    it.each([
      ["another kind of address", "ftp://files.example.com/nora.jpg"],
      ["an email link", "mailto:nora@example.com"],
      ["a script", "javascript:alert(1)"],
      ["a host with no dot in it", "https://intranet/nora"],
      ["a path on this site, which is not a whole address", "/files/3f6c1a52/nora.photo.jpg"],
      ["a link with no https:// in front, which is not guessed at", "linkedin.com/in/nora"],
      ["a link with a name and password in it", "https://nora:secret@example.com/me"],
      ["words", "not a link"],
    ])("leaves out %s", (_what, address) => {
      expect(linksOf(address)).toEqual([undefined, undefined, undefined, undefined]);
    });

    it("leaves out the photo when there is none", () => {
      expect(toNewsletterAnswers(withProfile({ photoUrl: null }))).not.toHaveProperty("headshot");
    });

    it("gives the site's own address as the website, without a path", () => {
      expect(toNewsletterAnswers({ ...NORA, siteOrigin: "https://nora.ceo-advisory-group.com/dashboard?x=1" }).website_url).toBe("https://nora.ceo-advisory-group.com/");
      expect(toNewsletterAnswers({ ...NORA, siteOrigin: "https://www.norawhitfield.com" }).website_url).toBe("https://www.norawhitfield.com/");
    });

    it("sends no website and no guest link when the site's address is not an address", () => {
      const answers = toNewsletterAnswers({ ...NORA, siteOrigin: "nora" });
      expect(answers).not.toHaveProperty("website_url");
      expect(answers).not.toHaveProperty("guest_link");
    });
  });
});

describe("Your groups", () => {
  it.each([
    ["ce", "CE"],
    ["ke", "KE"],
    ["sb", "SB"],
    ["ta", "TA"],
    ["el", "EL"],
    ["al", "AL"],
    // Vistage Inside has no type of its own in Insta Newsletter.
    ["vi", "other"],
  ])("sends a %s group as type %s", (programId, type) => {
    const answers = toNewsletterAnswers({ ...NORA, groups: [{ ...CE, programId }] });
    expect(groupsOf(answers)).toEqual([{ id: CE_ID, name: "CE 4417", type, city: "Atlanta", state: "GA" }]);
  });

  it("sends a type the chair typed as Other, without the words: Insta Newsletter has nowhere to keep them", () => {
    const answers = toNewsletterAnswers({ ...NORA, groups: [FAMILY] });
    expect(groupsOf(answers)).toEqual([{ id: FAMILY_ID, name: "Family business owners", type: "other", city: "Atlanta", state: "GA" }]);
    expect(JSON.stringify(answers)).not.toContain("Family business\"");
  });

  it.each([
    ["Atlanta, GA", "Atlanta", "GA"],
    ["St. Louis, MO", "St. Louis", "MO"],
    ["Winston-Salem,NC", "Winston-Salem", "NC"],
    ["  Portland ,  or ", "Portland", "OR"],
  ])("splits %j into a city and a state", (cityState, city, state) => {
    for (const group of groupsOf(toNewsletterAnswers(withProfile({ cityState })))) {
      expect(group.city).toBe(city);
      expect(group.state).toBe(state);
    }
  });

  it.each(["Greater Atlanta area", "Atlanta, Georgia", "Atlanta", "Dallas, Fort Worth, TX", ", GA", "Atlanta, G1", ""])(
    "sends no city and no state for %j, which is not written as City, ST",
    (cityState) => {
      for (const group of groupsOf(toNewsletterAnswers(withProfile({ cityState })))) {
        expect(group).not.toHaveProperty("city");
        expect(group).not.toHaveProperty("state");
      }
    },
  );

  it("sends no groups key for a chair with no group", () => {
    expect(toNewsletterAnswers({ ...NORA, groups: [] })).not.toHaveProperty("groups");
  });

  it("sends the first six groups: Insta Newsletter takes six and refuses a longer list whole", () => {
    const twelve = Array.from({ length: 12 }, (_, index) => ({ id: randomUUID(), name: `Group ${index + 1}`, programId: "ce", customType: "" }));
    const sent = groupsOf(toNewsletterAnswers({ ...NORA, groups: twelve }));
    expect(sent.map((group) => group.name)).toEqual(["Group 1", "Group 2", "Group 3", "Group 4", "Group 5", "Group 6"]);
  });

  describe("a group's id there", () => {
    it("is the first 24 characters of the id here, without hyphens, in lower case", () => {
      expect(newsletterGroupId("0b9d5c1e-7a34-4f2b-9c66-1d2e3f405162")).toBe("0b9d5c1e7a344f2b9c661d2e");
      expect(newsletterGroupId("0B9D5C1E-7A34-4F2B-9C66-1D2E3F405162")).toBe("0b9d5c1e7a344f2b9c661d2e");
    });

    it("is the same every time, and different for different groups", () => {
      // A known id gives a known name: the first twenty-four characters, hyphens gone.
      expect(newsletterGroupId("9A8B7C6D-5E4F-4A3B-8C2D-1E0F9A8B7C6D")).toBe("9a8b7c6d5e4f4a3b8c2d1e0f");
      const ids = Array.from({ length: 200 }, () => randomUUID());
      expect(new Set(ids.map(newsletterGroupId)).size).toBe(ids.length);
    });

    it("is left out, with the group still sent, when the id here is not an id", () => {
      const answers = toNewsletterAnswers(withMeetings([meeting("2027-03-09")], { groups: [{ ...CE, id: "" }] }));
      expect(groupsOf(answers)).toEqual([{ name: "CE 4417", type: "CE", city: "Atlanta", state: "GA" }]);
      // With no id to name, the meeting is every group's.
      expect(meetingsOf(answers)).toEqual([{ date: "2027-03-09" }]);
    });
  });
});

describe("Meeting logistics", () => {
  it("keeps the same choices as Get started, under the same stored values", () => {
    for (const cadence of CADENCES) expect(toNewsletterAnswers(withUsual({ cadence })).cadence).toBe(cadence);
    for (const ordinal of ORDINALS) expect(toNewsletterAnswers(withUsual({ ordinal })).recurrence_ordinal).toBe(ordinal);
    for (const weekday of WEEKDAYS) expect(toNewsletterAnswers(withUsual({ weekday })).recurrence_weekday).toBe(weekday);
  });

  it("sends a week and a day only for a monthly group", () => {
    const answers = toNewsletterAnswers(withUsual({ cadence: "six_weeks", ordinal: "second", weekday: "tuesday", note: "Left over" }));
    expect(answers.cadence).toBe("six_weeks");
    for (const key of ["recurrence_ordinal", "recurrence_weekday", "recurrence_note"]) expect(answers).not.toHaveProperty(key);
  });

  it("sends how the schedule works only for Other", () => {
    const answers = toNewsletterAnswers(withUsual({ cadence: "other", ordinal: "second", weekday: "tuesday", note: " The Thursday after the first Monday " }));
    expect(answers.cadence).toBe("other");
    expect(answers.recurrence_note).toBe("The Thursday after the first Monday");
    for (const key of ["recurrence_ordinal", "recurrence_weekday"]) expect(answers).not.toHaveProperty(key);
  });

  it("sends nothing about the schedule until the chair has said how often they meet", () => {
    const answers = toNewsletterAnswers(withUsual({ cadence: "", ordinal: "second", weekday: "tuesday", note: "Left over" }));
    for (const key of ["cadence", "recurrence_ordinal", "recurrence_weekday", "recurrence_note"]) expect(answers).not.toHaveProperty(key);
    // The rest of the usual meeting does not wait for it.
    expect(answers.start_time).toBe("08:00");
    expect(answers.venue_name).toBe("The Capital Club");
  });

  it("leaves out a choice Insta Newsletter does not offer", () => {
    const odd = { cadence: "weekly", ordinal: "fifth", weekday: "saturday" } as unknown as Partial<UsualMeeting>;
    expect(toNewsletterAnswers(withUsual(odd))).not.toHaveProperty("cadence");
    const monthly = toNewsletterAnswers(withUsual({ ...odd, cadence: "monthly" }));
    expect(monthly).not.toHaveProperty("recurrence_ordinal");
    expect(monthly).not.toHaveProperty("recurrence_weekday");
  });

  it("writes the usual times as HH:MM, and leaves out what is not a time", () => {
    expect(toNewsletterAnswers(withUsual({ startTime: "9:00", endTime: "13:30" }))).toMatchObject({ start_time: "09:00", end_time: "13:30" });
    const answers = toNewsletterAnswers(withUsual({ startTime: "8am", endTime: "24:00" }));
    expect(answers).not.toHaveProperty("start_time");
    expect(answers).not.toHaveProperty("end_time");
  });

  it("leaves out a time zone that is not one", () => {
    expect(toNewsletterAnswers({ ...NORA, timeZone: "Mars/Olympus_Mons" })).not.toHaveProperty("timezone");
    expect(toNewsletterAnswers({ ...NORA, timeZone: "" })).not.toHaveProperty("timezone");
  });

  it("holds the venue's address to 300 characters, stopping after a whole word", () => {
    const address = Array.from({ length: 70 }, (_, index) => `Suite ${100 + index},`).join(" ");
    expect(address.length).toBeGreaterThan(300);
    const sent = toNewsletterAnswers(withUsual({ venueAddress: address })).venue_address as string;
    expect(sent.length).toBeLessThanOrEqual(300);
    expect(address.startsWith(`${sent},`)).toBe(true);
    expect(sent.endsWith("Suite 126")).toBe(true);
  });

  describe("the meetings still to come", () => {
    it("sends no meetings key when there is none", () => {
      expect(toNewsletterAnswers(withMeetings([]))).not.toHaveProperty("upcoming_speakers");
    });

    it("sends a meeting with a date and nothing else when all the rest is the usual", () => {
      expect(onlyMeeting(withMeetings([meeting("2027-03-09")], { groups: [] }))).toEqual({ date: "2027-03-09" });
    });

    it("sends a speaker's name and topic once they are known", () => {
      const named = onlyMeeting(withMeetings([meeting("2027-03-09", { speakerName: " Dana Okafor ", speakerTopic: "" })], { groups: [] }));
      expect(named).toEqual({ date: "2027-03-09", name: "Dana Okafor" });
      const both = onlyMeeting(withMeetings([meeting("2027-03-09", { speakerName: "Dana Okafor", speakerTopic: "Pricing with confidence" })], { groups: [] }));
      expect(both).toEqual({ date: "2027-03-09", name: "Dana Okafor", topic: "Pricing with confidence" });
    });

    it.each([
      ["the usual times", "08:00", "16:00", {}],
      ["a different start", "09:00", "16:00", { start_time: "09:00", end_time: "16:00" }],
      ["a different end", "08:00", "15:00", { start_time: "08:00", end_time: "15:00" }],
      ["both different", "13:00", "17:30", { start_time: "13:00", end_time: "17:30" }],
      // A start alone reads there as "no end time", which is what the page says.
      ["a start and no end", "09:00", "", { start_time: "09:00" }],
      ["the usual start and no end", "08:00", "", { start_time: "08:00" }],
      // With no start of its own the usual pair stands: an end alone would be laid over the usual start.
      ["no times", "", "", {}],
      ["an end and no start", "", "15:00", {}],
      ["a start that is not a time", "25:00", "16:00", {}],
    ])("for a meeting with %s, sends both times or neither", (_what, startTime, endTime, times) => {
      expect(onlyMeeting(withMeetings([meeting("2027-03-09", { startTime, endTime })], { groups: [] }))).toEqual({ date: "2027-03-09", ...times });
    });

    it("sends a meeting's times when the chair has given no usual times", () => {
      const setup = withMeetings([meeting("2027-03-09")], { groups: [], usual: { ...USUAL, startTime: "", endTime: "" } });
      expect(onlyMeeting(setup)).toEqual({ date: "2027-03-09", start_time: "08:00", end_time: "16:00" });
    });

    it.each([
      ["the usual place", USUAL_PLACE, {}],
      ["no place", "", {}],
      ["another venue", "Midtown Exchange, 800 West Peachtree St NW, Atlanta, GA 30308", { venue: "Midtown Exchange", venue_address: "800 West Peachtree St NW, Atlanta, GA 30308" }],
      // Insta Newsletter reads an address only beside a venue, so a line with no comma is the venue.
      ["a place with no address", "The Capital Club", { venue: "The Capital Club" }],
      ["a Zoom link", "https://zoom.us/j/5550142", { venue: "https://zoom.us/j/5550142" }],
      ["a line that starts with a comma", ", 800 West Peachtree St NW", { venue: ", 800 West Peachtree St NW" }],
    ])("for a meeting at %s, sends a venue of its own only when it is not the usual one", (_what, where, place) => {
      expect(onlyMeeting(withMeetings([meeting("2027-03-09", { where })], { groups: [] }))).toEqual({ date: "2027-03-09", ...place });
    });

    it("reads the usual place the way Get started writes it on a meeting page", () => {
      expect(venueLine(USUAL)).toBe(USUAL_PLACE);
      const nameOnly = { ...USUAL, venueAddress: "" };
      expect(onlyMeeting(withMeetings([meeting("2027-03-09", { where: "The Capital Club" })], { groups: [], usual: nameOnly }))).toEqual({ date: "2027-03-09" });
    });

    it("holds a meeting's own address to 300 characters, stopping after a whole word", () => {
      const where = `Midtown Exchange, ${"800 West Peachtree St NW ".repeat(20)}`;
      const sent = onlyMeeting(withMeetings([meeting("2027-03-09", { where })], { groups: [] }));
      expect(sent.venue).toBe("Midtown Exchange");
      expect(sent.venue_address).toBe("800 West Peachtree St NW ".repeat(12).trim());
      expect(sent.venue_address).toHaveLength(299);
    });

    it("gives a meeting to every group of its type, so that no group's newsletter goes without", () => {
      const second = { id: "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d", name: "CE 5120", programId: "ce", customType: "" };
      const setup = withMeetings([meeting("2027-03-09"), meeting("2027-03-18", { programId: "ke" }), meeting("2027-04-22", { programId: "custom" })], {
        groups: [KE, CE, second, FAMILY],
      });
      // Here a meeting page belongs to a type, so both Chief Executive groups have the first one. There a meeting
      // names one group, and a group's newsletter lists only its own: so it is sent once for each.
      expect(meetingsOf(toNewsletterAnswers(setup))).toEqual([
        { date: "2027-03-09", group: CE_ID },
        { date: "2027-03-09", group: newsletterGroupId(second.id) },
        { date: "2027-03-18", group: KE_ID },
        // A group with a typed type meets on "Custom event" pages.
        { date: "2027-04-22", group: FAMILY_ID },
      ]);
    });

    it("names only the group a meeting was set up for, when that is known and the group was sent", () => {
      const second = { id: "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d", name: "CE 5120", programId: "ce", customType: "" };
      const groups = [CE, second];
      const forSecond = withMeetings([meeting("2027-03-09", { groupId: second.id }), meeting("2027-03-18")], { groups });
      expect(meetingsOf(toNewsletterAnswers(forSecond))).toEqual([
        { date: "2027-03-09", group: newsletterGroupId(second.id) },
        { date: "2027-03-18", group: CE_ID },
        { date: "2027-03-18", group: newsletterGroupId(second.id) },
      ]);
      // A group that is not among the ones sent cannot be named: the meeting falls back to its type.
      const stranger = withMeetings([meeting("2027-03-09", { groupId: "0f0e0d0c-0b0a-4908-8706-050403020100" })], { groups });
      expect(meetingsOf(toNewsletterAnswers(stranger))).toEqual([
        { date: "2027-03-09", group: CE_ID },
        { date: "2027-03-09", group: newsletterGroupId(second.id) },
      ]);
    });

    it("still sends no more meetings than the questionnaire takes, once each group has its own", () => {
      const second = { id: "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d", name: "CE 5120", programId: "ce", customType: "" };
      const many = Array.from({ length: 30 }, (_, index) => meeting(`2027-${String(1 + Math.floor(index / 28)).padStart(2, "0")}-${String(1 + (index % 28)).padStart(2, "0")}`));
      const sent = meetingsOf(toNewsletterAnswers(withMeetings(many, { groups: [CE, second] })));
      expect(sent).toHaveLength(48);
      // Soonest first, and a date is never split: both groups have each of the first twenty-four.
      expect(sent.slice(0, 2)).toEqual([
        { date: "2027-01-01", group: CE_ID },
        { date: "2027-01-01", group: newsletterGroupId(second.id) },
      ]);
    });

    it("names no group for a meeting of a type no group has, which makes it every group's", () => {
      const setup = withMeetings([meeting("2027-03-09", { programId: "sb" }), meeting("2027-03-18", { programId: "custom" })], { groups: [CE, KE] });
      expect(meetingsOf(toNewsletterAnswers(setup))).toEqual([{ date: "2027-03-09" }, { date: "2027-03-18" }]);
    });

    it("never names a group that was not sent", () => {
      const six = Array.from({ length: 6 }, (_, index) => ({ id: randomUUID(), name: `Group ${index + 1}`, programId: "ce", customType: "" }));
      const setup = withMeetings([meeting("2027-03-09", { programId: "ke" })], { groups: [...six, KE] });
      const answers = toNewsletterAnswers(setup);
      expect(groupsOf(answers)).toHaveLength(6);
      expect(meetingsOf(answers)).toEqual([{ date: "2027-03-09" }]);
    });

    it("leaves out a meeting with no date, and lists the rest soonest first", () => {
      const setup = withMeetings([meeting("2027-04-13"), meeting(""), meeting("2027-02-30"), meeting("2027-03-09"), meeting("next week")], { groups: [] });
      expect(meetingsOf(toNewsletterAnswers(setup))).toEqual([{ date: "2027-03-09" }, { date: "2027-04-13" }]);
    });

    it("sends the soonest 48 meetings: Insta Newsletter takes 48 and refuses a longer list whole", () => {
      // 60 Tuesdays, the latest first, with only the very last one published.
      const dates = Array.from({ length: 60 }, (_, index) => new Date(Date.UTC(2027, 0, 5 + index * 7)).toISOString().slice(0, 10));
      const all = dates.map((date, index) => meeting(date, { published: index === 59 })).reverse();
      const answers = toNewsletterAnswers(withMeetings(all, { groups: [] }));
      expect(meetingsOf(answers).map((item) => item.date)).toEqual(dates.slice(0, 48));
      // The page a guest asks on is looked for among every meeting, not only the 48 sent.
      expect(answers.guest_link).toBe(`${ORIGIN}/meetings/chief-executive-${dates[59]}`);
    });
  });
});

describe("Audience and growth: where a guest asks for a seat", () => {
  it("is the soonest published meeting page, as a full address", () => {
    const setup = withMeetings([meeting("2027-04-13", { published: true }), meeting("2027-03-09"), meeting("2027-03-18", { published: true })]);
    expect(toNewsletterAnswers(setup).guest_link).toBe("https://nora.ceo-advisory-group.com/meetings/chief-executive-2027-03-18");
  });

  it("is left out when no meeting page is published", () => {
    expect(toNewsletterAnswers(withMeetings([meeting("2027-03-09"), meeting("2027-04-13")]))).not.toHaveProperty("guest_link");
    expect(toNewsletterAnswers(withMeetings([]))).not.toHaveProperty("guest_link");
  });

  it("is not the booking link: that goes in the footer", () => {
    const answers = toNewsletterAnswers(withMeetings([meeting("2027-03-09")]));
    expect(answers).not.toHaveProperty("guest_link");
    expect(answers.footer_booking_link).toBe("https://calendly.com/nora-whitfield/ceo-interview");
  });

  it.each(["meetings/chief-executive-2027-03-09", "//elsewhere.example/meetings/x", "/\\elsewhere.example/x", "https://elsewhere.example/x", ""])(
    "is never an address off the chair's own site: the path %j is refused",
    (path) => {
      expect(toNewsletterAnswers(withMeetings([meeting("2027-03-09", { published: true, path })]))).not.toHaveProperty("guest_link");
    },
  );
});

describe("there and back", () => {
  it("gives back the same names, groups, usual meeting, zone and meeting dates", () => {
    const back = fromNewsletterAnswers(toNewsletterAnswers(NORA));
    expect({ firstName: back.firstName, lastName: back.lastName }).toEqual({ firstName: "Nora", lastName: "Whitfield" });
    expect(back.groups).toEqual([
      { newsletterId: CE_ID, name: "CE 4417", programId: "ce", customType: "" },
      { newsletterId: KE_ID, name: "Key Executives of Midtown", programId: "ke", customType: "" },
      // "Other" there is a type to choose again here: the typed words did not travel.
      { newsletterId: FAMILY_ID, name: "Family business owners", programId: null, customType: "" },
    ]);
    expect(back.usual).toEqual(NORA.usual);
    expect(back.timeZone).toBe(NORA.timeZone);
    expect(back.meetings.map((item) => item.date)).toEqual(NORA.meetings.map((item) => item.date));
  });

  it("gives back the whole prefill of a full set-up", () => {
    expect(fromNewsletterAnswers(toNewsletterAnswers(NORA))).toEqual({
      firstName: "Nora",
      lastName: "Whitfield",
      phone: "(404) 555-0142",
      publicEmail: "nora.whitfield@example.com",
      linkedinUrl: "https://www.linkedin.com/in/nora-whitfield",
      bookingUrl: "https://calendly.com/nora-whitfield/ceo-interview",
      shortBio: "Nora chairs three Vistage groups in Atlanta. Before that she ran a packaging plant for eleven years.",
      cityState: "Atlanta, GA",
      timeZone: "America/New_York",
      usual: USUAL,
      groups: [
        { newsletterId: CE_ID, name: "CE 4417", programId: "ce", customType: "" },
        { newsletterId: KE_ID, name: "Key Executives of Midtown", programId: "ke", customType: "" },
        { newsletterId: FAMILY_ID, name: "Family business owners", programId: null, customType: "" },
      ],
      meetings: [
        { date: "2027-03-09", groupNewsletterId: CE_ID },
        { date: "2027-03-18", groupNewsletterId: KE_ID },
        { date: "2027-04-13", groupNewsletterId: CE_ID },
        { date: "2027-04-22", groupNewsletterId: FAMILY_ID },
      ],
    } satisfies NewsletterPrefill);
  });

  it.each([
    withUsual({ cadence: "six_weeks", ordinal: "", weekday: "" }),
    withUsual({ cadence: "other", ordinal: "", weekday: "", note: "The Thursday after the first Monday" }),
    withUsual({ cadence: "monthly", ordinal: "last", weekday: "friday", startTime: "", endTime: "", venueName: "", venueAddress: "" }),
    { ...NORA, usual: NO_USUAL_MEETING },
  ])("gives back the usual meeting, however the group meets (%#)", (setup) => {
    expect(fromNewsletterAnswers(toNewsletterAnswers(setup)).usual).toEqual(setup.usual);
  });

  it("gives back every program a group can follow there, and Vistage Inside as a type to choose again", () => {
    const programs = ["ce", "ke", "sb", "ta", "el", "al"];
    const groups = programs.map((programId) => ({ id: randomUUID(), name: `A ${programId} group`, programId, customType: "" }));
    expect(fromNewsletterAnswers(toNewsletterAnswers({ ...NORA, groups })).groups.map((group) => group.programId)).toEqual(programs);
    const inside = fromNewsletterAnswers(toNewsletterAnswers({ ...NORA, groups: [{ ...CE, programId: "vi" }] })).groups;
    expect(inside).toEqual([{ newsletterId: CE_ID, name: "CE 4417", programId: null, customType: "" }]);
  });

  it("gives back a full name split after its first word, as the chair page's one Name field does", () => {
    const back = fromNewsletterAnswers(toNewsletterAnswers(withProfile({ firstName: "Mary Ann", lastName: "de la Cruz" })));
    expect(back).toMatchObject({ firstName: "Mary", lastName: "Ann de la Cruz" });
  });

  it("gives back nothing for a chair who has said nothing", () => {
    expect(fromNewsletterAnswers(toNewsletterAnswers(NEW_CHAIR))).toEqual({ ...NOTHING, timeZone: "America/Chicago" });
  });
});

/** What a newsletter set-up with nothing in it says to Get started. */
const NOTHING: NewsletterPrefill = {
  firstName: "",
  lastName: "",
  phone: "",
  publicEmail: "",
  linkedinUrl: "",
  bookingUrl: "",
  shortBio: "",
  cityState: "",
  timeZone: "",
  usual: NO_USUAL_MEETING,
  groups: [],
  meetings: [],
};

describe("reading a chair's newsletter set-up", () => {
  it("reads the answers a chair gave in Insta Newsletter", () => {
    const prefill = fromNewsletterAnswers({
      full_name: "Nora Whitfield",
      display_name: "Nora",
      email: "nora@example.com",
      mobile_phone: "(404) 555-0142",
      linkedin_url: "https://www.linkedin.com/in/nora-whitfield",
      bio: "Nora chairs two Vistage groups in Atlanta.",
      years_as_chair: 11,
      groups: [
        { id: "k3v9x2m1q8zt", name: "CE 4417", number: "4417", type: "CE", city: "Atlanta", state: "GA", member_count: 14, industries: ["manufacturing"] },
        { id: "p7c4n6b2w5ya", name: "Trusted Advisors of Buckhead", type: "TA", city: "Marietta", state: "GA", own_logistics: true, start_time: "12:00" },
      ],
      newsletter_mode: "per_group",
      cadence: "monthly",
      recurrence_ordinal: "second",
      recurrence_weekday: "tuesday",
      start_time: "08:00",
      end_time: "16:00",
      timezone: "America/New_York",
      venue_name: "The Capital Club",
      venue_address: "12 Peachtree St NE\nAtlanta, GA 30303",
      upcoming_speakers: [
        { id: "m1", date: "2027-04-13", group: "k3v9x2m1q8zt" },
        { id: "m2", date: "2027-03-09", name: "Dana Okafor", topic: "Pricing with confidence", group: "k3v9x2m1q8zt" },
        { id: "m3", date: "2027-03-18", group: "p7c4n6b2w5ya", start_time: "12:00" },
        { id: "m4", date: "2026-11-10" },
      ],
      guest_link: "https://calendly.com/nora-whitfield/guest",
      footer_booking_link: "https://calendly.com/nora-whitfield/ceo-interview",
      confidentiality_confirmed: true,
    });
    expect(prefill).toEqual({
      firstName: "Nora",
      lastName: "Whitfield",
      phone: "(404) 555-0142",
      publicEmail: "nora@example.com",
      linkedinUrl: "https://www.linkedin.com/in/nora-whitfield",
      bookingUrl: "https://calendly.com/nora-whitfield/ceo-interview",
      shortBio: "Nora chairs two Vistage groups in Atlanta.",
      // The first group's city: a chair has one here.
      cityState: "Atlanta, GA",
      timeZone: "America/New_York",
      usual: {
        cadence: "monthly",
        ordinal: "second",
        weekday: "tuesday",
        note: "",
        startTime: "08:00",
        endTime: "16:00",
        venueName: "The Capital Club",
        venueAddress: "12 Peachtree St NE Atlanta, GA 30303",
      },
      groups: [
        { newsletterId: "k3v9x2m1q8zt", name: "CE 4417", programId: "ce", customType: "" },
        { newsletterId: "p7c4n6b2w5ya", name: "Trusted Advisors of Buckhead", programId: "ta", customType: "" },
      ],
      // Soonest first, past ones too: this file does not know what today is.
      meetings: [
        { date: "2026-11-10", groupNewsletterId: null },
        { date: "2027-03-09", groupNewsletterId: "k3v9x2m1q8zt" },
        { date: "2027-03-18", groupNewsletterId: "p7c4n6b2w5ya" },
        { date: "2027-04-13", groupNewsletterId: "k3v9x2m1q8zt" },
      ],
    } satisfies NewsletterPrefill);
  });

  it("lets the newsletter's footer stand in for what About you leaves empty", () => {
    const footer = { footer_phone: "(404) 555-0199", footer_email: "Office@Example.com", footer_linkedin: "https://www.linkedin.com/company/whitfield" };
    expect(fromNewsletterAnswers(footer)).toMatchObject({ phone: "(404) 555-0199", publicEmail: "office@example.com", linkedinUrl: "https://www.linkedin.com/company/whitfield" });
    const both = { ...footer, mobile_phone: "(404) 555-0142", email: "nora@example.com", linkedin_url: "https://www.linkedin.com/in/nora-whitfield" };
    expect(fromNewsletterAnswers(both)).toMatchObject({ phone: "(404) 555-0142", publicEmail: "nora@example.com", linkedinUrl: "https://www.linkedin.com/in/nora-whitfield" });
  });

  it.each([
    [{ city: "Atlanta", state: "GA" }, "Atlanta, GA"],
    [{ city: "Greater Atlanta area" }, "Greater Atlanta area"],
    [{ state: "GA" }, "GA"],
    [{}, ""],
    [{ city: 30303, state: ["GA"] }, ""],
  ])("writes the first group's city and state %j as %j", (place, cityState) => {
    const answers = { groups: [{ name: "CE 4417", type: "CE", ...place }, { name: "KE 12", type: "KE", city: "Savannah", state: "GA" }] };
    expect(fromNewsletterAnswers(answers).cityState).toBe(cityState);
  });

  it("reads a time written without its leading zero", () => {
    expect(fromNewsletterAnswers({ start_time: "8:00", end_time: " 16:30 " }).usual).toMatchObject({ startTime: "08:00", endTime: "16:30" });
  });

  it("keeps a week and a day only for a monthly group, and a note only for Other, as Get started stores them", () => {
    const left = { recurrence_ordinal: "second", recurrence_weekday: "tuesday", recurrence_note: "The Thursday after the first Monday" };
    expect(fromNewsletterAnswers({ ...left, cadence: "monthly" }).usual).toMatchObject({ cadence: "monthly", ordinal: "second", weekday: "tuesday", note: "" });
    expect(fromNewsletterAnswers({ ...left, cadence: "six_weeks" }).usual).toMatchObject({ cadence: "six_weeks", ordinal: "", weekday: "", note: "" });
    expect(fromNewsletterAnswers({ ...left, cadence: "other" }).usual).toMatchObject({ cadence: "other", ordinal: "", weekday: "", note: "The Thursday after the first Monday" });
    expect(fromNewsletterAnswers(left).usual).toMatchObject({ cadence: "", ordinal: "", weekday: "", note: "" });
  });

  it.each([[null], [undefined], ["a string"], [42], [true], [[]], [[{ full_name: "Nora Whitfield" }]], [{}], [() => ({ full_name: "Nora Whitfield" })]])(
    "reads %j as a set-up with nothing in it",
    (rubbish: unknown) => {
      expect(fromNewsletterAnswers(rubbish)).toEqual(NOTHING);
    },
  );

  it("ignores values of the wrong kind, choices it does not know and a zone that is not one", () => {
    const prefill = fromNewsletterAnswers({
      full_name: ["Nora", "Whitfield"],
      email: "not an email",
      footer_email: { address: "nora@example.com" },
      mobile_phone: 4045550142,
      linkedin_url: "javascript:alert(1)",
      footer_linkedin: "linkedin",
      footer_booking_link: {},
      bio: null,
      timezone: "Mars/Olympus_Mons",
      cadence: "weekly",
      recurrence_ordinal: "fifth",
      recurrence_weekday: "saturday",
      recurrence_note: 7,
      start_time: "8am",
      end_time: "25:00",
      venue_name: 12,
      venue_address: ["12 Peachtree St NE"],
      // An object where a list belongs.
      groups: { name: "CE 4417", type: "CE" },
      upcoming_speakers: { date: "2027-03-09" },
    });
    expect(prefill).toEqual(NOTHING);
  });

  it("reads a list of groups with rubbish in it", () => {
    const prefill = fromNewsletterAnswers({
      groups: [
        null,
        "CE 4417",
        ["CE 4417"],
        7,
        // Saved before items had ids: still a group, with no id to follow.
        { name: "No id yet", type: "CE" },
        { id: "0b9d5c1e7a344f2b9c661d2e", name: "  A type from   somewhere else ", type: "ZZ" },
        { id: "Not An Id", name: "A bad id", type: "constructor" },
        { id: 12345678, name: "A number for an id", type: 3 },
        { id: "5e2a7f9013bc4d68a1f49b8c", name: "Other by choice", type: "other" },
        // A group is its name here: one with none is not offered.
        { id: "c4d1e8a26b5f40938e7da1b2", type: "KE" },
        { id: "aaaaaaaaaaaa", name: ["KE 12"], type: "KE" },
      ],
    });
    expect(prefill.groups).toEqual([
      { newsletterId: "", name: "No id yet", programId: "ce", customType: "" },
      { newsletterId: "0b9d5c1e7a344f2b9c661d2e", name: "A type from somewhere else", programId: null, customType: "" },
      { newsletterId: "", name: "A bad id", programId: null, customType: "" },
      { newsletterId: "", name: "A number for an id", programId: null, customType: "" },
      { newsletterId: "5e2a7f9013bc4d68a1f49b8c", name: "Other by choice", programId: null, customType: "" },
    ]);
  });

  it("reads a list of meetings with rubbish in it", () => {
    const prefill = fromNewsletterAnswers({
      groups: [{ id: "0b9d5c1e7a344f2b9c661d2e", name: "CE 4417", type: "CE" }],
      upcoming_speakers: [
        null,
        "2027-03-09",
        ["2027-03-09"],
        { name: "No date" },
        { date: 20270309 },
        { date: "2027-02-30" },
        { date: "09/03/2027" },
        { date: "2027-03-10", group: "nobody000000" },
        { date: " 2027-03-09 ", group: "0b9d5c1e7a344f2b9c661d2e" },
        { date: "2027-01-12", group: 7 },
        { date: "2027-05-11", group: ["0b9d5c1e7a344f2b9c661d2e"] },
      ],
    });
    expect(prefill.meetings).toEqual([
      { date: "2027-01-12", groupNewsletterId: null },
      { date: "2027-03-09", groupNewsletterId: "0b9d5c1e7a344f2b9c661d2e" },
      // A group that is not in the list is no group Get started can follow.
      { date: "2027-03-10", groupNewsletterId: null },
      { date: "2027-05-11", groupNewsletterId: null },
    ]);
  });

  it("holds what it reads to this platform's own lengths", () => {
    const prefill = fromNewsletterAnswers({
      full_name: `${"N".repeat(120)} ${"W".repeat(120)}`,
      mobile_phone: "5".repeat(80),
      email: `${"n".repeat(300)}@example.com`,
      linkedin_url: `https://www.linkedin.com/in/${"n".repeat(600)}`,
      bio: "b".repeat(1500),
      recurrence_note: "n".repeat(400),
      cadence: "other",
      venue_name: "v".repeat(400),
      venue_address: "a".repeat(400),
      groups: Array.from({ length: 40 }, (_, index) => ({ name: `${"G".repeat(200)} ${index}`, type: "CE", city: "c".repeat(200), state: "s".repeat(200) })),
      upcoming_speakers: Array.from({ length: 200 }, () => ({ date: "2027-03-09" })),
    });
    expect(prefill.firstName).toHaveLength(80);
    expect(prefill.lastName).toHaveLength(80);
    expect(prefill.phone).toHaveLength(40);
    expect(prefill.publicEmail).toBe("");
    expect(prefill.linkedinUrl).toBe("");
    expect(prefill.shortBio).toHaveLength(1000);
    expect(prefill.cityState).toHaveLength(120);
    expect(prefill.usual.note).toHaveLength(160);
    expect(prefill.usual.venueName).toHaveLength(120);
    expect(prefill.usual.venueAddress).toHaveLength(300);
    expect(prefill.groups).toHaveLength(12);
    expect(prefill.groups.every((group) => group.name.length === 120)).toBe(true);
    expect(prefill.meetings).toHaveLength(48);
  });
});

/* ------------------------------------------------------------------ THE CONTRACT */

/**
 * THE CONTRACT with Insta Newsletter.
 *
 * A copy, made by hand, of the facts `src/features/onboarding/newsletter.ts`
 * depends on. It was taken from Insta Newsletter's repository
 * (github.com/agilityengineers/InstaNewsletter):
 *
 * - `shared/personas/seeds/vistageChair.ts`, the "vistage_chair" persona
 *   at seedVersion 8: for each answer key this platform writes, its field
 *   type, a choice's stored values, when the question is asked (`showIf`)
 *   and its limits (`validation.maxLength`, `maxItems`);
 * - `shared/personas/definition.ts`: GROUP_ITEM_ID_PATTERN, the shape of
 *   a list item's id;
 * - `shared/personas/answers.ts`: EMAIL_PATTERN, DATE_PATTERN and
 *   TIME_PATTERN, and what its `cleanAnswer` keeps for each field type.
 *
 * The two repositories are separate, so nothing is imported from there:
 * this copy is the contract. It must be refreshed from that seed file
 * whenever the Chair questionnaire changes (its seedVersion goes up).
 * Refresh this copy first, then bring `newsletter.ts`, NEWSLETTER_KEYS and
 * NEWSLETTER_SEED_VERSION into line with it until these tests pass again.
 */
type Pinned = { showIf?: { field: string; equals: string } } & (
  | { type: "text" | "textarea" | "phone"; maxLength?: number }
  | { type: "email" | "url" | "image" | "date" | "time" | "timezone" }
  | { type: "select"; options: readonly string[] }
  /** A choice among the items of another list: the answer is that item's id. */
  | { type: "select"; optionsFrom: string }
  | { type: "group"; maxItems: number }
  /** Not a question: the reserved `id` every item of a list carries. */
  | { type: "item id" }
);

const CONTRACT = {
  persona: "vistage_chair",
  seedVersion: 8,
  /** definition.ts, GROUP_ITEM_ID_PATTERN. */
  itemId: /^[a-z0-9]{6,24}$/,
  /** answers.ts, EMAIL_PATTERN, DATE_PATTERN and TIME_PATTERN. */
  email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
  date: /^\d{4}-\d{2}-\d{2}$/,
  time: /^(\d{1,2}):(\d{2})$/,
  fields: {
    // Step "about".
    full_name: { type: "text" },
    email: { type: "email" },
    mobile_phone: { type: "phone" },
    headshot: { type: "image" },
    linkedin_url: { type: "url" },
    website_url: { type: "url" },
    bio: { type: "textarea", maxLength: 600 },
    // Step "groups".
    groups: { type: "group", maxItems: 6 },
    "groups.id": { type: "item id" },
    "groups.name": { type: "text" },
    "groups.type": { type: "select", options: ["CE", "KE", "SB", "TA", "EL", "AL", "other"] },
    "groups.city": { type: "text" },
    "groups.state": { type: "text" },
    // Step "logistics".
    cadence: { type: "select", options: ["monthly", "six_weeks", "other"] },
    recurrence_ordinal: { type: "select", options: ["first", "second", "third", "fourth", "last"], showIf: { field: "cadence", equals: "monthly" } },
    recurrence_weekday: { type: "select", options: ["monday", "tuesday", "wednesday", "thursday", "friday"], showIf: { field: "cadence", equals: "monthly" } },
    recurrence_note: { type: "text", showIf: { field: "cadence", equals: "other" } },
    start_time: { type: "time" },
    end_time: { type: "time" },
    timezone: { type: "timezone" },
    venue_name: { type: "text" },
    venue_address: { type: "textarea", maxLength: 300 },
    upcoming_speakers: { type: "group", maxItems: 48 },
    "upcoming_speakers.date": { type: "date" },
    "upcoming_speakers.name": { type: "text" },
    "upcoming_speakers.topic": { type: "text" },
    "upcoming_speakers.start_time": { type: "time" },
    "upcoming_speakers.end_time": { type: "time" },
    "upcoming_speakers.venue": { type: "text" },
    "upcoming_speakers.venue_address": { type: "text", maxLength: 300 },
    "upcoming_speakers.group": { type: "select", optionsFrom: "groups" },
    // Step "audience".
    guest_link: { type: "url" },
    // Step "newsletter".
    footer_phone: { type: "phone" },
    footer_email: { type: "email" },
    footer_linkedin: { type: "url" },
    footer_booking_link: { type: "url" },
  } satisfies Record<string, Pinned>,
};

const pinnedFor = (key: string): Pinned | undefined => (Object.hasOwn(CONTRACT.fields, key) ? (CONTRACT.fields as Record<string, Pinned>)[key] : undefined);

/** A link as Insta Newsletter stores one: http or https, a host with a dot, written out in full. */
function isStoredLink(value: string): boolean {
  try {
    const url = new URL(value);
    return (url.protocol === "https:" || url.protocol === "http:") && (url.hostname.includes(".") || url.hostname === "localhost") && url.toString() === value;
  } catch {
    return false;
  }
}

function isRealDate(value: string): boolean {
  if (!CONTRACT.date.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const made = new Date(Date.UTC(year, month - 1, day));
  return made.getUTCFullYear() === year && made.getUTCMonth() === month - 1 && made.getUTCDate() === day;
}

function isZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/**
 * Holds one answer against the pinned copy: the key is there, and the
 * value is what Insta Newsletter keeps for that kind of question, so its
 * own check would neither refuse it nor change it. `scope` is the answers
 * around it (the whole map, or one item of a list) and `all` the whole map.
 */
function checkAnswer(key: string, value: unknown, scope: Answers, all: Answers, seen: Set<string>): void {
  const pinned = pinnedFor(key);
  expect(pinned, `"${key}" is not in the pinned copy of the Chair questionnaire`).toBeDefined();
  if (!pinned) return;
  seen.add(key);
  const where = `${key} = ${JSON.stringify(value)}`;
  if (pinned.showIf) expect(scope[pinned.showIf.field], `${key} is only asked when ${pinned.showIf.field} is ${pinned.showIf.equals}`).toBe(pinned.showIf.equals);

  if (pinned.type === "group") {
    expect(Array.isArray(value), where).toBe(true);
    const items = value as unknown[];
    expect(items.length, where).toBeGreaterThan(0);
    expect(items.length, where).toBeLessThanOrEqual(pinned.maxItems);
    for (const item of items) {
      expect(item && typeof item === "object" && !Array.isArray(item), where).toBe(true);
      const entries = Object.entries(item as Item);
      // An id alone is nothing to Insta Newsletter: an item says something.
      expect(entries.some(([sub]) => sub !== "id"), where).toBe(true);
      for (const [sub, inner] of entries) checkAnswer(`${key}.${sub}`, inner, item as Item, all, seen);
    }
    return;
  }

  expect(typeof value, where).toBe("string");
  const text = value as string;
  expect(text, where).not.toBe("");
  expect(text, where).toBe(text.trim());
  switch (pinned.type) {
    case "text":
    case "textarea":
    case "phone":
      if (pinned.maxLength !== undefined) expect(text.length, where).toBeLessThanOrEqual(pinned.maxLength);
      break;
    case "email":
      expect(text, where).toMatch(CONTRACT.email);
      expect(text, where).toBe(text.toLowerCase());
      break;
    case "url":
    case "image":
      expect(isStoredLink(text), where).toBe(true);
      break;
    case "date":
      expect(isRealDate(text), where).toBe(true);
      break;
    case "time": {
      const match = CONTRACT.time.exec(text);
      expect(match, where).not.toBeNull();
      expect(Number(match?.[1]), where).toBeLessThanOrEqual(23);
      expect(Number(match?.[2]), where).toBeLessThanOrEqual(59);
      // Stored with two digits for the hour.
      expect(text, where).toHaveLength(5);
      break;
    }
    case "timezone":
      expect(isZone(text), where).toBe(true);
      break;
    case "select":
      if ("options" in pinned) {
        expect(pinned.options, where).toContain(text);
      } else {
        expect(text, where).toMatch(CONTRACT.itemId);
        // The id names an item that is really in the list it is chosen from.
        const offered = ((all[pinned.optionsFrom] ?? []) as Item[]).map((item) => item.id);
        expect(offered, where).toContain(text);
      }
      break;
    case "item id":
      expect(text, where).toMatch(CONTRACT.itemId);
      break;
  }
}

/** Set-ups that between them make this platform write every key it can, and lean on every limit. */
const SAMPLES: ChairSetup[] = [
  NORA,
  NEW_CHAIR,
  { ...NORA, profile: NO_PROFILE },
  withUsual({ cadence: "other", ordinal: "", weekday: "", note: "The Thursday after the first Monday" }),
  withUsual({ cadence: "six_weeks", ordinal: "second", weekday: "tuesday", note: "Left over" }),
  withUsual({ cadence: "", ordinal: "second", weekday: "tuesday", startTime: "9:00", endTime: "", venueName: "", venueAddress: "a ".repeat(400) }),
  withProfile({
    shortBio: "Nora has chaired Vistage groups since 2014, and before that she ran a plant. ".repeat(13).trim(),
    publicEmail: "NORA@EXAMPLE.COM",
    linkedinUrl: "HTTP://WWW.LinkedIn.com/in/Nora",
    bookingUrl: "https://calendly.com/nora/ceo interview",
    photoUrl: "ftp://files.example.com/nora.jpg",
    cityState: "Greater Atlanta area",
  }),
  withProfile({ shortBio: "x".repeat(1000), phone: " 404 ", publicEmail: "nora", cityState: "St. Louis,mo" }),
  {
    ...NORA,
    siteOrigin: "http://localhost:3000",
    timeZone: "UTC",
    groups: Array.from({ length: 12 }, (_, index) => ({
      id: randomUUID().toUpperCase(),
      name: `Group ${index + 1}`,
      programId: ["ce", "ke", "sb", "ta", "el", "al", "vi", null][index % 8],
      customType: index % 8 === 7 ? "Family business" : "",
    })),
    meetings: Array.from({ length: 60 }, (_, index) =>
      meeting(new Date(Date.UTC(2027, 0, 5 + index * 7)).toISOString().slice(0, 10), {
        programId: ["ce", "ke", "vi", "custom", "sb", "zz"][index % 6],
        startTime: ["08:00", "9:30", "", "25:00"][index % 4],
        endTime: ["16:00", "", "15:00"][index % 3],
        where: [USUAL_PLACE, "", "Midtown Exchange, 800 West Peachtree St NW", "https://zoom.us/j/5550142", `Hall, ${"long ".repeat(80)}`][index % 5],
        published: index % 7 === 3,
        speakerName: index % 2 ? "Dana Okafor" : undefined,
        speakerTopic: index % 4 === 1 ? "Pricing with confidence" : "",
      }),
    ),
  },
  { ...NORA, groups: [{ ...CE, id: "not-a-uuid" }, { ...KE, name: "   " }], meetings: [meeting("2027-03-09"), meeting("2027-03-18", { programId: "ke" })] },
];

describe("THE CONTRACT with Insta Newsletter's Chair questionnaire", () => {
  it("was written against the pinned questionnaire, at the pinned version", () => {
    expect(NEWSLETTER_PERSONA).toBe(CONTRACT.persona);
    expect(NEWSLETTER_SEED_VERSION).toBe(CONTRACT.seedVersion);
  });

  it("lists exactly the keys the pinned copy holds", () => {
    expect(new Set(NEWSLETTER_KEYS).size).toBe(NEWSLETTER_KEYS.length);
    expect([...NEWSLETTER_KEYS].sort()).toEqual(Object.keys(CONTRACT.fields).sort());
  });

  it("writes only pinned keys, each with a value Insta Newsletter keeps as it is", () => {
    const seen = new Set<string>();
    for (const setup of SAMPLES) {
      const answers = toNewsletterAnswers(setup);
      for (const [key, value] of Object.entries(answers)) checkAnswer(key, value, answers, answers, seen);
    }
    // Every listed key was really written by one sample or another: the list is not padded.
    expect([...seen].sort()).toEqual([...NEWSLETTER_KEYS].sort());
  });

  it("offers Get started's own choices under the stored values pinned here", () => {
    expect([...CADENCES]).toEqual(CONTRACT.fields.cadence.options);
    expect([...ORDINALS]).toEqual(CONTRACT.fields.recurrence_ordinal.options);
    expect([...WEEKDAYS]).toEqual(CONTRACT.fields.recurrence_weekday.options);
  });

  it("sends a group type for every program a group can follow here, and only pinned ones", () => {
    for (const programId of ["ce", "sb", "ta", "ke", "al", "el", "vi", "custom", "something-new", null]) {
      const [group] = groupsOf(toNewsletterAnswers({ ...NORA, groups: [{ ...CE, programId }] }));
      expect(CONTRACT.fields["groups.type"].options).toContain(group.type);
    }
  });

  it("reads back every pinned group type, and nothing else, as a program", () => {
    const programs = CONTRACT.fields["groups.type"].options.map((type) => fromNewsletterAnswers({ groups: [{ name: "A group", type }] }).groups[0].programId);
    expect(programs).toEqual(["ce", "ke", "sb", "ta", "el", "al", null]);
  });

  it("makes ids Insta Newsletter accepts for a list item", () => {
    for (let count = 0; count < 200; count += 1) expect(newsletterGroupId(randomUUID())).toMatch(CONTRACT.itemId);
  });

  it("stays inside the pinned limits", () => {
    const most = toNewsletterAnswers(SAMPLES[8]);
    expect(groupsOf(most)).toHaveLength(CONTRACT.fields.groups.maxItems);
    expect(meetingsOf(most)).toHaveLength(CONTRACT.fields.upcoming_speakers.maxItems);
    expect((toNewsletterAnswers(SAMPLES[7]).bio as string).length).toBe(CONTRACT.fields.bio.maxLength);
    expect((toNewsletterAnswers(SAMPLES[5]).venue_address as string).length).toBeLessThanOrEqual(CONTRACT.fields.venue_address.maxLength);
  });
});
