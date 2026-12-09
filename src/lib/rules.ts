import type { DateOnly, WorkoutSet } from "./models";

const localDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Argentina/Buenos_Aires",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function gymDate(now = new Date()): DateOnly {
  const parts = localDate.formatToParts(now);
  const part = (type: string) => parts.find((entry) => entry.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}` as DateOnly;
}

export function addCalendarDays(from: DateOnly, days: number): DateOnly {
  const date = new Date(`${from}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10) as DateOnly;
}

export function ageFromBirthDate(birthDate: DateOnly, today = gymDate()): number {
  const birthYear = Number(birthDate.slice(0, 4));
  const hasHadBirthday = today.slice(5) >= birthDate.slice(5);
  return Number(today.slice(0, 4)) - birthYear - (hasHadBirthday ? 0 : 1);
}

export function renewUntil(today: DateOnly, expiry: DateOnly | null, days: number): DateOnly {
  return addCalendarDays(expiry && expiry > today ? expiry : today, days);
}

export function isExpired(expiry: DateOnly | null, today: DateOnly): boolean {
  return expiry === null || expiry <= today;
}

export function nextRecord(record: WorkoutSet | null, set: WorkoutSet): WorkoutSet {
  return !record || set.weight > record.weight || (set.weight === record.weight && set.reps > record.reps)
    ? set
    : record;
}
