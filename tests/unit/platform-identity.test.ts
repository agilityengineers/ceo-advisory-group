import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { LEGAL_EFFECTIVE_DATE, legalFingerprint, resolveLegalText, STANDARD_PRIVACY_POLICY, STANDARD_TERMS_OF_SERVICE } from "@/features/front-page/legal-defaults";
import { PLATFORM, platformCredit, platformIcons } from "@/features/platform/identity";
import { STANDARD_PRIVACY_POLICY as PRIVACY_OF_DEC_13, STANDARD_TERMS_OF_SERVICE as TERMS_OF_DEC_13 } from "./fixtures/legal-2026-12-13";

/**
 * The platform is Chair Dashboard: the product a chair signs in to. A
 * visitor's side keeps its own names (CEO Advisory Group for the general
 * site, and each chair's own). These tests hold the two apart.
 */

const ROOT = path.resolve(__dirname, "../..");
function walk(dir: string, found: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full, found);
    else if (/\.(ts|tsx|css)$/.test(name)) found.push(full);
  }
  return found;
}

describe("the platform's name", () => {
  it("is said in one place", () => {
    expect(PLATFORM).toMatchObject({ name: "Chair Dashboard", team: "The Chair Dashboard team", company: "Agility Engineers, LLC" });
    expect(platformCredit(2027)).toBe("© 2027 Chair Dashboard | an Agility Engineers, LLC Platform");
  });

  it("has icons at paths of their own, so one path never answers with two pictures", () => {
    const paths = [...platformIcons().icon, ...platformIcons().apple].map((icon) => icon.url);
    expect(paths).toEqual(["/brand/dashboard-favicon.ico", "/brand/dashboard-icon.png", "/brand/dashboard-apple-icon.png"]);
    for (const file of [...paths, PLATFORM.logo, PLATFORM.logoOnDark, PLATFORM.sharePicture]) {
      expect(statSync(path.join(ROOT, "public", file)).size, file).toBeGreaterThan(1000);
      // Never the paths a chair's public site uses.
      expect(["/favicon.ico", "/icon.png", "/apple-touch-icon.png"]).not.toContain(file);
    }
  });

  it("is the only name the sign-in screens, the dashboards' frame and the platform's emails carry", () => {
    // The platform's own screens and plumbing. A chair's public site, and the general site, are not in this list.
    const own = ["src/app/(app)", "src/features/auth", "src/features/platform", "src/features/dashboard-landing", "src/features/admin/outreach", "src/features/add-ons", "src/features/slack", "src/ui", "src/server/services", "src/server/account-levels.ts", "src/server/billing.ts", "src/server/platform-pages.ts"];
    const files = own.flatMap((entry) => {
      const full = path.join(ROOT, entry);
      return statSync(full).isDirectory() ? walk(full) : [full];
    });
    expect(files.length).toBeGreaterThan(80);
    const problems: string[] = [];
    for (const file of files) {
      const name = path.relative(ROOT, file).split(path.sep).join("/");
      // What the file says to people: comments explain the two names, and may use both.
      const said = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
      for (const [index, line] of said.split("\n").entries()) {
        if (/CEO Advisory Group|ceo-advisory-group\.com|chair-dashboard\.com/.test(line)) problems.push(`${name}:${index + 1} ${line.trim().slice(0, 90)}`);
      }
    }
    // The dashboards a new platform starts with name their addresses once, as data.
    expect(problems.filter((problem) => !problem.startsWith("src/server/services/"))).toEqual([]);
  });

  it("never names Vistage on the screens a chair meets before they have a site", async () => {
    const { CHAIR_PANEL, advisorPanel } = await import("@/features/auth/AuthFrame");
    const { OUTREACH_PANEL } = await import("@/features/admin/outreach/PublicPages");
    const { startingMessage } = await import("@/features/admin/outreach/rules");
    const said = [CHAIR_PANEL, OUTREACH_PANEL, advisorPanel(null)].map((panel) => [panel.brandName, panel.heading, panel.lead, ...panel.points].join(" "));
    const invitation = startingMessage("invitation", "Olive Owner");
    for (const text of [...said, invitation.subject, invitation.body]) expect(text).not.toMatch(/Vistage/);
    expect([CHAIR_PANEL.brandName, OUTREACH_PANEL.brandName, advisorPanel(null).brandName]).toEqual(["Chair Dashboard", "Chair Dashboard", "Chair Dashboard"]);
    expect(advisorPanel(null).vistage).toBe(false);
    // A link that names a chair's site speaks for that chair's group, and keeps its own words.
    const named = advisorPanel({ groupName: "North Atlanta Advisors", chairNames: "Zed Chair", vistage: true, brandName: "Zulu CEO Group" });
    expect(named).toMatchObject({ brandName: "Zulu CEO Group", vistage: true, lead: "For members of North Atlanta Advisors, the Vistage Trusted Advisor group chaired by Zed Chair." });
  });
});

describe("the Terms of Service and the Privacy Policy", () => {
  it("say how payment works, and no longer that there is none", () => {
    expect(STANDARD_TERMS_OF_SERVICE).toContain("## 7. Plans, Add-Ons, and Payments");
    expect(STANDARD_TERMS_OF_SERVICE).toContain("Payment is taken by Stripe, on Stripe's own pages. We never receive or store card numbers.");
    expect(STANDARD_TERMS_OF_SERVICE).not.toMatch(/No Payments Processed|No paid transactions/);
    expect(STANDARD_PRIVACY_POLICY).toContain("- Stripe: Takes payment for the plans and add-ons a Chair enrolls in");
    expect(STANDARD_PRIVACY_POLICY).toContain("We never receive or store card numbers.");
    for (const text of [STANDARD_TERMS_OF_SERVICE, STANDARD_PRIVACY_POLICY]) {
      expect(text.startsWith(`Effective date: ${LEGAL_EFFECTIVE_DATE}`)).toBe(true);
      // The application by its name, who keeps it, and no address that could go out of date.
      expect(text).toContain("Chair Dashboard");
      expect(text).toContain('operated by Agility Engineers, LLC ("we", "us")');
      expect(text).not.toMatch(/app\.ceo-advisory-group\.com|\$\{/);
    }
  });

  it("reach a site that still holds the earlier standard text word for word, and leave a chair's own words alone", () => {
    expect(TERMS_OF_DEC_13).toContain("## 7. No Payments Processed on This Platform");
    expect(resolveLegalText("terms", TERMS_OF_DEC_13)).toBe(STANDARD_TERMS_OF_SERVICE);
    expect(resolveLegalText("privacy", PRIVACY_OF_DEC_13)).toBe(STANDARD_PRIVACY_POLICY);
    // As a browser's text box hands it back.
    expect(resolveLegalText("terms", `${TERMS_OF_DEC_13.replace(/\n/g, "\r\n")}\r\n`)).toBe(STANDARD_TERMS_OF_SERVICE);
    expect(resolveLegalText("terms", "")).toBe(STANDARD_TERMS_OF_SERVICE);
    // One word changed by the chair: it is theirs now, and stays.
    const edited = TERMS_OF_DEC_13.replace("Informational Only", "For Information Only");
    expect(resolveLegalText("terms", edited)).toBe(edited);
    expect(resolveLegalText("privacy", "We keep what you send us.")).toBe("We keep what you send us.");
    expect(legalFingerprint(STANDARD_TERMS_OF_SERVICE)).not.toBe(legalFingerprint(TERMS_OF_DEC_13));
  });
});
