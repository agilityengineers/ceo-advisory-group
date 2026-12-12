/**
 * A site's time zone: the zone its meeting times are written in, and the
 * zone every date on its dashboard is shown in.
 *
 * A meeting's date and times are kept as the chair typed them ("2026-03-12",
 * "08:00"), so a change of clocks never moves a meeting. The zone is only
 * needed to say which zone that is, and to know what "today" is there.
 *
 * No server imports here: the screens and the tests read it too.
 */

export const DEFAULT_TIME_ZONE = "America/New_York";

/** The zones most chairs are in, named the way people say them. */
export const COMMON_TIME_ZONES: { value: string; label: string }[] = [
  { value: "America/New_York", label: "Eastern Time" },
  { value: "America/Chicago", label: "Central Time" },
  { value: "America/Denver", label: "Mountain Time" },
  { value: "America/Phoenix", label: "Arizona (no daylight saving)" },
  { value: "America/Los_Angeles", label: "Pacific Time" },
  { value: "America/Anchorage", label: "Alaska Time" },
  { value: "Pacific/Honolulu", label: "Hawaii Time" },
];

export function isTimeZone(value: string): boolean {
  if (!value || value.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/** Every zone to choose from: the common ones first, then the rest of the world by name. */
export function timeZoneOptions(): { value: string; label: string }[] {
  const common = new Set(COMMON_TIME_ZONES.map((zone) => zone.value));
  const rest = Intl.supportedValuesOf("timeZone")
    .filter((zone) => !common.has(zone))
    .map((zone) => ({ value: zone, label: zone.replace(/_/g, " ") }));
  return [...COMMON_TIME_ZONES, ...rest];
}

/** "Eastern Time" for a common zone, else the zone's own name. */
export function timeZoneLabel(zone: string): string {
  return COMMON_TIME_ZONES.find((known) => known.value === zone)?.label ?? zone.replace(/_/g, " ");
}

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isDate(value: string): boolean {
  const match = DATE.exec(value);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const made = new Date(Date.UTC(year, month - 1, day));
  return made.getUTCFullYear() === year && made.getUTCMonth() === month - 1 && made.getUTCDate() === day;
}

export function isClock(value: string): boolean {
  return TIME.test(value);
}

/** Today's date in a zone, as YYYY-MM-DD. */
export function todayIn(zone: string, now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** "Thursday, March 12, 2026" for "2026-03-12". Empty for anything that is not a date. */
export function formatDay(date: string): string {
  if (!isDate(date)) return "";
  const [year, month, day] = date.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric", year: "numeric" }).format(
    new Date(Date.UTC(year, month - 1, day)),
  );
}

/** "Mar 12, 2026" for "2026-03-12". */
export function formatShortDay(date: string): string {
  if (!isDate(date)) return "";
  const [year, month, day] = date.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" }).format(
    new Date(Date.UTC(year, month - 1, day)),
  );
}

/** "8:00 AM" for "08:00". */
export function formatClock(time: string): string {
  const match = TIME.exec(time);
  if (!match) return "";
  const hour = Number(match[1]);
  return `${hour % 12 === 0 ? 12 : hour % 12}:${match[2]} ${hour < 12 ? "AM" : "PM"}`;
}

/** The moment a wall-clock date and time happens in a zone. */
export function zonedInstant(date: string, time: string, zone: string): Date {
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = (isClock(time) ? time : "12:00").split(":").map(Number);
  const wanted = Date.UTC(year, month - 1, day, hour, minute);
  const wallClockAt = (instant: number) => {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).formatToParts(new Date(instant));
    const get = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
    return Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"));
  };
  // Two passes settle the offset even on a day the clocks change.
  let guess = wanted;
  for (let pass = 0; pass < 2; pass += 1) guess += wanted - wallClockAt(guess);
  return new Date(guess);
}

/** "EST" or "EDT": what the zone is called on that day. */
export function zoneAbbreviation(date: string, time: string, zone: string): string {
  if (!isDate(date)) return "";
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "short" }).formatToParts(zonedInstant(date, time, zone));
  return parts.find((part) => part.type === "timeZoneName")?.value ?? "";
}

/** "8:00 AM to 4:00 PM EDT", or the part that is known. */
export function formatTimeRange(date: string, start: string, end: string, zone: string): string {
  const from = formatClock(start);
  const to = formatClock(end);
  if (!from && !to) return "";
  const range = from && to ? `${from} to ${to}` : from || `Until ${to}`;
  const abbreviation = zoneAbbreviation(date, start || end, zone);
  return abbreviation ? `${range} ${abbreviation}` : range;
}

/** A moment as the dashboard prints it: "Mar 12, 2026, 2:15 PM". */
export function formatStamp(at: Date | string, zone: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(typeof at === "string" ? new Date(at) : at);
}

/** A moment's date as the dashboard writes it in a sentence: "December 1, 2026". */
export function formatLongDate(at: Date | string, zone: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: zone, month: "long", day: "numeric", year: "numeric" }).format(typeof at === "string" ? new Date(at) : at);
}
