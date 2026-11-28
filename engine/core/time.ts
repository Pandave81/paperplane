// All "today" logic runs in the trip's timezone, never the device's.
// `?now=2026-12-05T11:20` (local time at the destination) overrides the clock for testing.
import type { Day, Stop, Trip } from '../types.ts';

export function clockNow(): Date {
  const forced = new URLSearchParams(location.search).get('now');
  return forced ? new Date(`${forced}Z`) : new Date(); // forced value is read as destination wall time
}
const forced = () => new URLSearchParams(location.search).has('now');

/** Destination wall-clock parts for an instant. */
export function zoned(tz: string, at = clockNow()): { date: string; minutes: number } {
  if (forced()) {
    const iso = at.toISOString();
    return { date: iso.slice(0, 10), minutes: at.getUTCHours() * 60 + at.getUTCMinutes() };
  }
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(at).map((x) => [x.type, x.value]),
  );
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: +p.hour * 60 + +p.minute };
}

export const toMin = (hhmm: string) => +hhmm.slice(0, 2) * 60 + +hhmm.slice(3, 5);
export const fmtMin = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(Math.round(m) % 60).padStart(2, '0')}`;

const dateUTC = (iso: string) => new Date(`${iso}T12:00:00Z`);

export function fmtDayLong(iso: string, _tz: string): string {
  const s = dateUTC(iso).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function fmtRange(trip: Trip): string {
  const a = dateUTC(trip.dates.start), b = dateUTC(trip.dates.end);
  const month = (d: Date) => d.toLocaleDateString('it-IT', { month: 'long', timeZone: 'UTC' });
  const sameMonth = a.getUTCMonth() === b.getUTCMonth();
  return sameMonth
    ? `${a.getUTCDate()}–${b.getUTCDate()} ${month(b)} ${b.getUTCFullYear()}`
    : `${a.getUTCDate()} ${month(a)} – ${b.getUTCDate()} ${month(b)} ${b.getUTCFullYear()}`;
}

export function daysUntil(trip: Trip, today: string): number {
  return Math.round((dateUTC(trip.dates.start).getTime() - dateUTC(today).getTime()) / 86_400_000);
}

export type Mode = 'plan' | 'travel' | 'after';
export function tripMode(trip: Trip, today: string): Mode {
  if (today < trip.dates.start) return 'plan';
  if (today > trip.dates.end) return 'after';
  return 'travel';
}

export function todayDay(trip: Trip, today: string): { day: Day; index: number } | null {
  const index = trip.days.findIndex((d) => d.date === today);
  return index < 0 ? null : { day: trip.days[index], index };
}

/** Next stop = the first whose end is after now. */
export function nextStop(day: Day, minutes: number): Stop | null {
  return day.stops.find((s) => toMin(s.time.end) > minutes) ?? null;
}
