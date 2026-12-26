import { sql } from "drizzle-orm";
import {
  bigserial,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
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
 * The addresses of one chair's account: the starter address (position 0)
 * and up to three domains of their own (positions 1 to 3). The database
 * holds it to that: each position once, and one main address at most.
 *
 * A domain is one row here and one or two in `site_domains`, its `www` and
 * bare forms. The starter row is made by the database with the site.
 *
 * The first domain is the one on the Domain card. A second and third, the
 * choice of the main one and what each one shows are offered under "More
 * domains", behind the switches `more_domains` and `domain_pages`. The main
 * address always shows the whole site.
 */
export const siteAddresses = pgTable(
  "site_addresses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    position: smallint("position").notNull(),
    /** The domain without "www". Empty for the starter address, which is `<site slug>.<platform root domain>`, and for a name. */
    baseDomain: text("base_domain"),
    /**
     * A name under the platform's root domain, such as "alpharetta" for
     * `alpharetta.<root domain>`: a group's or a city's, or a chair's own.
     * Places 4 to 9. No site's slug and no other name is ever the same
     * (the database holds to it), and only the super admin moves one to
     * another site.
     */
    label: text("label"),
    /** The address every page names as its real one. */
    isMain: boolean("is_main").notNull().default(false),
    /** The whole site, or one chair's own page (`memberId`). With no member left, the whole site. */
    shows: text("shows").$type<"site" | "chair_page">().notNull().default("site"),
    memberId: uuid("member_id").references(() => siteMembers.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("site_addresses_site_position_key").on(t.siteId, t.position),
    uniqueIndex("site_addresses_one_main").on(t.siteId).where(sql`${t.isMain}`),
    // Lets a hostname name its address together with its site, so it can never point at another site's.
    unique("site_addresses_site_id_key").on(t.siteId, t.id),
    uniqueIndex("site_addresses_label_key").on(t.label).where(sql`${t.label} is not null`),
    check("site_addresses_position_valid", sql`${t.position} between 0 and 9`),
    // Place 0 is the starter address, 1 to 3 are domains, 4 to 9 are names.
    check("site_addresses_kind_by_position", sql`(${t.position} between 1 and 3) = (${t.baseDomain} is not null) and (${t.position} >= 4) = (${t.label} is not null)`),
    check("site_addresses_label_format", sql`${t.label} is null or ${t.label} ~ '^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$'`),
    check("site_addresses_shows_valid", sql`${t.shows} in ('site','chair_page')`),
    check("site_addresses_main_shows_site", sql`not (${t.isMain} and ${t.shows} = 'chair_page')`),
  ],
);

/** The hostnames a chair owns: one row for each form of a domain, with its record and status. */
export const siteDomains = pgTable(
  "site_domains",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    /** Which of the account's addresses this is a form of. */
    siteAddressId: uuid("site_address_id"),
    hostname: text("hostname").notNull(),
    status: text("status")
      .$type<"pending" | "active" | "failed" | "removed">()
      .notNull()
      .default("pending"),
    /** The form of the main address the site answers on first, once every record is connected. */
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
    foreignKey({
      name: "site_domains_address_fk",
      columns: [t.siteId, t.siteAddressId],
      foreignColumns: [siteAddresses.siteId, siteAddresses.id],
    }).onDelete("cascade"),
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
    /**
     * What became of a message after SendGrid took it, as SendGrid said
     * (src/server/email-events.ts). Null until it says: "sent" alone means
     * only that SendGrid accepted the message.
     */
    delivery: text("delivery").$type<"deferred" | "delivered" | "bounced" | "dropped" | "spam">(),
    deliveryAt: timestamp("delivery_at", { withTimezone: true }),
    /** SendGrid's reason for a bounce or a drop, shortened. */
    deliveryDetail: text("delivery_detail"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("email_log_site_idx").on(t.siteId, t.createdAt),
    index("email_log_created_idx").on(t.createdAt),
    index("email_log_provider_message_idx").on(t.providerMessageId),
    check("email_log_status_valid", sql`${t.status} in ('sent','failed','logged')`),
    check("email_log_delivery_valid", sql`${t.delivery} is null or ${t.delivery} in ('deferred','delivered','bounced','dropped','spam')`),
  ],
);

/**
 * The address of a free chair's page on the main domain:
 * `<main domain>/of/<path>`, such as `ga/alpharetta/chief-executive/jane-doe`
 * (src/features/free-pages/rules.ts). One row is the site's current
 * address. Earlier ones are kept, so a link already shared leads on to
 * the page, and nobody else is ever given them. Written only by
 * `settleFreeAddress` (src/server/free-pages.ts).
 */
export const freePageAddresses = pgTable(
  "free_page_addresses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    /** The chair whose page it is. */
    memberId: uuid("member_id")
      .notNull()
      .references(() => siteMembers.id, { onDelete: "cascade" }),
    /** Without the "/of/" in front. */
    path: text("path").notNull(),
    isCurrent: boolean("is_current").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("free_page_addresses_path_key").on(t.path),
    uniqueIndex("free_page_addresses_one_current").on(t.siteId).where(sql`${t.isCurrent}`),
    check("free_page_addresses_path_format", sql`${t.path} ~ '^[a-z0-9-]+(/[a-z0-9-]+){3}$'`),
  ],
);
