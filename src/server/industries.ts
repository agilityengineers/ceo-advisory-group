import "server-only";
import { asc } from "drizzle-orm";
import { platformDb, schema } from "@/server/db/client";

/**
 * The narrow door into the platform's industry list. Feature code may not
 * open the platform's database itself, and the list belongs to no site,
 * so group meeting forms, landing pages and Trusted Advisor profiles all
 * read it here. Only the super admin changes it (src/features/admin).
 */
export async function loadIndustries(): Promise<string[]> {
  const rows = await platformDb().select({ name: schema.industries.name }).from(schema.industries).orderBy(asc(schema.industries.sort), asc(schema.industries.name));
  return rows.map((row) => row.name);
}
