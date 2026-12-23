import { cookies } from "next/headers";

/**
 * The student's own date. In Docker the server runs on UTC, so "today" would
 * change at the wrong hour; the browser leaves its time zone in a cookie.
 */
export function wallClock(now: Date, zone: string | undefined): Date {
  if (!zone) return now;
  try {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" }).formatToParts(now).map((x) => [x.type, Number(x.value)]));
    return new Date(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  } catch {
    return now; // not a time zone
  }
}

export async function studentNow(): Promise<Date> {
  const zone = (await cookies()).get("tz")?.value;
  return wallClock(new Date(), zone && decodeURIComponent(zone));
}
