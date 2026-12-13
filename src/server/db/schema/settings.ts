import { sql } from "drizzle-orm";
import {
  bigserial,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { files } from "./files";
import { siteMembers, sites, users } from "./platform";

/**
 * Site settings: one profile per chair or co-chair; domain, email and
 * integrations shared by the site.
 */

export const chairProfiles = pgTable(
  "chair_profiles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    memberId: uuid("member_id")
      .notNull()
      .references(() => siteMembers.id, { onDelete: "cascade" }),
    photoFileId: uuid("photo_file_id").references(() => files.id, { onDelete: "set null" }),
    firstName: text("first_name"),
    lastName: text("last_name"),
    title: text("title"),
    company: text("company"),
    phone: text("phone"),
    publicEmail: text("public_email"),
    cityState: text("city_state"),
    linkedinUrl: text("linkedin_url"),
    bookingUrl: text("booking_url"),
    /** The chair's page on vistage.com, behind "Click HERE for More Information About Vistage". */
    vistageUrl: text("vistage_url"),
    shortBio: text("short_bio"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("chair_profiles_member_key").on(t.memberId), index("chair_profiles_site_idx").on(t.siteId)],
);

export type DnsRecordStatus = "waiting" | "connected" | "problem";
export type DnsRecordStage = "pending_dns" | "verifying" | "ssl_issuing" | "live" | "failed";
export type DnsRecord = {
  type: string;
  name: string;
  value: string;
  status: DnsRecordStatus;
  stage?: DnsRecordStage;
  detail?: string;
};

/**
 * Addresses a chair owns. The starter address is not stored: it is always
 * `<site slug>.<platform root domain>`.
 */
export const siteDomains = pgTable(
  "site_domains",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    hostname: text("hostname").notNull(),
    status: text("status")
      .$type<"pending" | "active" | "failed" | "removed">()
      .notNull()
      .default("pending"),
    isPrimary: boolean("is_primary").notNull().default(false),
    /** Cloudflare's id for the custom hostname, once it has been created. */
    cloudflareHostnameId: text("cloudflare_hostname_id"),
    records: jsonb("records").$type<DnsRecord[]>().notNull().default([]),
    lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
    activatedAt: timestamp("activated_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("site_domains_hostname_key").on(t.hostname),
    index("site_domains_site_idx").on(t.siteId),
    check("site_domains_hostname_lowercase", sql`${t.hostname} = lower(${t.hostname})`),
    check("site_domains_status_valid", sql`${t.status} in ('pending','active','failed','removed')`),
  ],
);

export const siteEmailSettings = pgTable(
  "site_email_settings",
  {
    siteId: uuid("site_id")
      .primaryKey()
      .references(() => sites.id, { onDelete: "cascade" }),
    mode: text("mode").$type<"platform" | "own_domain">().notNull().default("platform"),
    fromName: text("from_name"),
    fromAddress: text("from_address"),
    replyTo: text("reply_to"),
    sendingDomain: text("sending_domain"),
    sendingDomainStatus: text("sending_domain_status")
      .$type<"none" | "waiting" | "verified">()
      .notNull()
      .default("none"),
    sendgridDomainId: text("sendgrid_domain_id"),
    records: jsonb("records").$type<DnsRecord[]>().notNull().default([]),
    lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("site_email_mode_valid", sql`${t.mode} in ('platform','own_domain')`),
    check(
      "site_email_domain_status_valid",
      sql`${t.sendingDomainStatus} in ('none','waiting','verified')`,
    ),
  ],
);

/**
 * The catalogue of services a chair may connect. It is a list the super
 * admin extends, so a new integration needs a row here and no redesign.
 * Each row's switch is the feature key `integration:<key>`.
 */
export const integrations = pgTable(
  "integrations",
  {
    key: text("key").primaryKey(),
    name: text("name").notNull(),
    /** Shown in the super admin's Feature access table. */
    switchName: text("switch_name").notNull(),
    switchDescription: text("switch_description").notNull(),
    /** Shown to the chair on Profile & integrations. */
    chairDescription: text("chair_description").notNull(),
    credentialLabel: text("credential_label"),
    credentialHelp: text("credential_help"),
    availability: text("availability")
      .$type<"available" | "coming_soon">()
      .notNull()
      .default("available"),
    isAddon: boolean("is_addon").notNull().default(false),
    sort: integer("sort").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("integrations_key_format", sql`${t.key} ~ '^[a-z0-9_]+$'`),
    check("integrations_availability_valid", sql`${t.availability} in ('available','coming_soon')`),
  ],
);

/**
 * A site's connection to one service. The key or token is stored
 * encrypted; only its last four characters are ever shown again.
 */
export const siteIntegrations = pgTable(
  "site_integrations",
  {
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    integrationKey: text("integration_key").notNull(),
    secretCiphertext: text("secret_ciphertext").notNull(),
    secretLast4: text("secret_last4").notNull(),
    meta: jsonb("meta").$type<Record<string, unknown>>().notNull().default({}),
    connectedByUserId: uuid("connected_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    connectedAt: timestamp("connected_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.siteId, t.integrationKey] })],
);

export const emailLog = pgTable(
  "email_log",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    siteId: uuid("site_id").references(() => sites.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    toEmail: text("to_email").notNull(),
    fromEmail: text("from_email").notNull(),
    fromName: text("from_name"),
    replyTo: text("reply_to"),
    subject: text("subject").notNull(),
    status: text("status").$type<"sent" | "failed" | "logged">().notNull(),
    providerMessageId: text("provider_message_id"),
    error: text("error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("email_log_site_idx").on(t.siteId, t.createdAt),
    check("email_log_status_valid", sql`${t.status} in ('sent','failed','logged')`),
  ],
);
