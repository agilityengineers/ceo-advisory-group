import { z } from "zod";
import type { DnsRecordStatus } from "@/server/db/schema";
import type { DomainStage } from "@/server/services/domains";

/**
 * Dashboards, as the super admin's screen shows them. No server imports
 * here, so the screen and the tests can use it.
 */

export const dashboardSchema = z.object({
  name: z.string().trim().min(1, "Enter the dashboard's name.").max(60, "Keep the name to 60 characters or fewer."),
  madeFor: z.string().trim().max(120, "Keep this to 120 characters or fewer.").default(""),
});
export type DashboardInput = z.infer<typeof dashboardSchema>;

/**
 * A new dashboard's place in the super admin's addresses, from its name:
 * "Speaker Dashboard" gives "speaker". `taken` are the ones in use.
 */
export function dashboardKey(name: string, taken: readonly string[]): string {
  const words = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-");
  const whole = words.replace(/^-+|-+$/g, "");
  const base = (whole.replace(/-dashboard$/, "") || whole || "dashboard").slice(0, 50).replace(/-+$/, "");
  for (let n = 1; ; n += 1) {
    const key = n === 1 ? base : `${base}-${n}`;
    if (!taken.includes(key)) return key;
  }
}

export type AddressRecordView = { type: "CNAME" | "TXT"; name: string; value: string };

export type AddressView = {
  id: string;
  hostname: string;
  isMain: boolean;
  status: DnsRecordStatus;
  stage: DomainStage;
  /** In plain words, when Cloudflare has refused or given up. */
  detail: string | null;
  /** The records to add at the domain's host. Empty until they are first asked for. */
  records: AddressRecordView[];
  lastCheckedAt: string | null;
};

export type DashboardView = {
  id: string;
  key: string;
  name: string;
  madeFor: string;
  /** Held for later: nobody's screens are behind it yet. */
  later: boolean;
  /** Its landing page has been published at least once. */
  published: boolean;
  /** Switched on: its addresses answer visitors. */
  on: boolean;
  /** "Let search engines list this page" is on. It counts only while the dashboard is on and its main address connected. */
  listed: boolean;
  addresses: AddressView[];
};

/** Why an address cannot be made the main one now, or null when it can. */
export function mainAddressProblem(target: Pick<AddressView, "status">, main: Pick<AddressView, "status" | "hostname"> | undefined): string | null {
  // Visitors are being served on the main address: moving it to one that does not answer would lose them all.
  if (target.status !== "connected" && main?.status === "connected") return `Connect this address first. Visitors use ${main.hostname} until then.`;
  return null;
}
