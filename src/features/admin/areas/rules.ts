import { z } from "zod";
import { publicPageName } from "@/features/addresses/rules";
import { VISITOR_NAME } from "@/features/dashboard-landing/invitation";
import { stateSegment } from "@/features/free-pages/rules";
import { stateName, US_STATE_CODES } from "@/features/leads/rules";

/**
 * An area page's address follows a free chair's: the state, the city and,
 * for a narrower page, the group type, in the same words. So an area page
 * is always a step up from the chairs' own addresses under it.
 */

/** The group types an area page can be about, in the words a visitor would use. */
export const AREA_TYPES: readonly string[] = Object.values(VISITOR_NAME);

const word = (text: string) => publicPageName(text).slice(0, 40).replace(/-+$/g, "");

export const newAreaSchema = z.object({
  state: z.enum(US_STATE_CODES, "Choose a state."),
  city: z.string().trim().min(2, "Enter the city.").max(80, "Keep the city to 80 characters."),
  /** "" for every group type. */
  type: z.string().trim().max(60),
});
export type NewArea = z.infer<typeof newAreaSchema>;

/** "ga/alpharetta", or with a group type, "ga/alpharetta/chief-executive". Null when the city leaves no word. */
export function areaPath(area: NewArea): string | null {
  const city = word(area.city);
  if (!city) return null;
  const type = area.type ? word(area.type) : "";
  return [stateSegment(area.state), city, ...(type ? [type] : [])].join("/");
}

/** The heading a new area page starts with. */
export function areaTitle(area: NewArea): string {
  const place = `${area.city.trim()}, ${stateName(area.state)}`;
  return area.type ? `${area.type} groups in ${place}` : `CEO peer groups in ${place}`;
}

export const areaSchema = z.object({
  title: z.string().trim().min(3, "Enter a heading.").max(120, "Keep the heading to 120 characters."),
  intro: z.string().trim().max(600, "Keep the opening to 600 characters."),
  /** The chairs on the page, in order. */
  memberIds: z.array(z.uuid()).max(60),
  published: z.boolean(),
});
export type AreaInput = z.infer<typeof areaSchema>;
