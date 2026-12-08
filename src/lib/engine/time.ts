export type ZonedParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  /** 0 = Sunday … 6 = Saturday, in the given time zone. */
  weekday: number;
};

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function zonedParts(date: Date, timeZone: string): ZonedParts {
  const dtf = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    weekday: "short",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const map: Record<string, string> = {};
  for (const part of dtf.formatToParts(date)) {
    if (part.type !== "literal") map[part.type] = part.value;
  }
  let hour = Number(map.hour);
  if (hour === 24) hour = 0;
  const weekday = WEEKDAYS.indexOf(map.weekday);
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour,
    minute: Number(map.minute),
    second: Number(map.second),
    weekday: weekday < 0 ? 0 : weekday,
  };
}

export function localDateKey(parts: Pick<ZonedParts, "year" | "month" | "day">): string {
  const month = String(parts.month).padStart(2, "0");
  const day = String(parts.day).padStart(2, "0");
  return `${parts.year}-${month}-${day}`;
}

export function localDateKeyInZone(date: Date, timeZone: string): string {
  return localDateKey(zonedParts(date, timeZone));
}

/** Convert a wall-clock time in an IANA zone to a UTC instant. DST-safe. */
export function zonedTimeToUtc(
  local: { year: number; month: number; day: number; hour: number; minute?: number },
  timeZone: string,
): Date {
  const minute = local.minute ?? 0;
  let utc = Date.UTC(local.year, local.month - 1, local.day, local.hour, minute, 0);
  for (let i = 0; i < 4; i++) {
    const parts = zonedParts(new Date(utc), timeZone);
    const asUtc = Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute,
      parts.second,
    );
    const desired = Date.UTC(local.year, local.month - 1, local.day, local.hour, minute, 0);
    const delta = desired - asUtc;
    utc += delta;
    if (delta === 0) break;
  }
  return new Date(utc);
}

export type DeliveryWindow = {
  /** If set, delivery only happens on this weekday (0 = Sunday). */
  weekday?: number;
  hour: number;
  windowMinutes?: number;
};

export function isWithinLocalWindow(date: Date, timeZone: string, window: DeliveryWindow): boolean {
  const parts = zonedParts(date, timeZone);
  const span = window.windowMinutes ?? 15;
  if (window.weekday !== undefined && parts.weekday !== window.weekday) return false;
  if (parts.hour !== window.hour) return false;
  return parts.minute < span;
}

export const MORNING_BRIEF: DeliveryWindow = { hour: 7, windowMinutes: 15 };
export const WEEKLY_RECAP: DeliveryWindow = { weekday: 0, hour: 18, windowMinutes: 15 };

export function isMorningBriefDue(date: Date, timeZone: string): boolean {
  return isWithinLocalWindow(date, timeZone, MORNING_BRIEF);
}

export function isWeeklyRecapDue(date: Date, timeZone: string): boolean {
  return isWithinLocalWindow(date, timeZone, WEEKLY_RECAP);
}

/**
 * Quiet hours may cross midnight. 22 → 7 means 22:00 inclusive through 07:00 exclusive.
 * Equal start and end means quiet hours are off.
 */
export function isQuietHours(
  date: Date,
  timeZone: string,
  startHour: number,
  endHour: number,
): boolean {
  if (startHour === endHour) return false;
  const parts = zonedParts(date, timeZone);
  const mins = parts.hour * 60 + parts.minute;
  const start = startHour * 60;
  const end = endHour * 60;
  if (start < end) return mins >= start && mins < end;
  return mins >= start || mins < end;
}

export function addDays(dateKey: string, days: number): string {
  const [year, month, day] = dateKey.split("-").map(Number);
  const next = new Date(Date.UTC(year, month - 1, day + days));
  return next.toISOString().slice(0, 10);
}

export function greetingForHour(hour: number): "Good morning" | "Good afternoon" | "Good evening" {
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

export function usEquitySession(date: Date): "pre-market" | "open" | "after-hours" | "closed" {
  const parts = zonedParts(date, "America/New_York");
  if (parts.weekday === 0 || parts.weekday === 6) return "closed";
  const mins = parts.hour * 60 + parts.minute;
  if (mins >= 4 * 60 && mins < 9 * 60 + 30) return "pre-market";
  if (mins >= 9 * 60 + 30 && mins < 16 * 60) return "open";
  if (mins >= 16 * 60 && mins < 20 * 60) return "after-hours";
  return "closed";
}

export function deliveryId(userId: string, kind: string, localDate: string): string {
  return `${kind}:${userId}:${localDate}`;
}
