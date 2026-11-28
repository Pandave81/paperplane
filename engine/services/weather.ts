// Weather from Open-Meteo (no key). Within 16 days of the trip: hourly
// forecast. Earlier: averages of the same dates over the last 6 years
// (labelled "medie del periodo"). The last answer is cached with its age so
// the book still shows it offline.
import type { Stop, Trip } from '../types.ts';
import type { WeatherDay } from '../book/art.ts';
import { daysUntil, toMin } from '../core/time.ts';

export interface Weather {
  kind: 'forecast' | 'climate';
  fetchedAt: number;
  days: Record<string, WeatherDay & { hourlyRain: number[] }>; // hourlyRain[0..23], %
}

const key = (slug: string) => `paperplane:weather:${slug}`;
const FRESH_MS = 3 * 3600_000;

export function cachedWeather(trip: Trip): Weather | null {
  try { return JSON.parse(localStorage.getItem(key(trip.slug)) ?? 'null'); } catch { return null; }
}

export async function loadWeather(trip: Trip, today: string): Promise<Weather | null> {
  const cached = cachedWeather(trip);
  if (cached && Date.now() - cached.fetchedAt < FRESH_MS) return cached;
  if (!navigator.onLine) return cached;
  try {
    const ahead = daysUntil(trip, today);
    const endAhead = ahead + trip.days.length - 1;
    const w = endAhead <= 15 && today <= trip.dates.end ? await forecast(trip) : await climate(trip);
    localStorage.setItem(key(trip.slug), JSON.stringify(w));
    return w;
  } catch {
    return cached;
  }
}

async function forecast(trip: Trip): Promise<Weather> {
  const { lat, lng } = trip.base;
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&hourly=temperature_2m,precipitation_probability,weather_code&timezone=${encodeURIComponent(trip.timezone)}&start_date=${trip.dates.start}&end_date=${trip.dates.end}`;
  const j = await (await fetch(url)).json();
  const days: Weather['days'] = {};
  (j.hourly.time as string[]).forEach((t, i) => {
    const date = t.slice(0, 10), h = +t.slice(11, 13);
    const d = (days[date] ??= { min: 99, max: -99, code: 0, rainMax: 0, kind: 'forecast', hourlyRain: new Array(24).fill(0) });
    const temp = j.hourly.temperature_2m[i], rain = j.hourly.precipitation_probability[i] ?? 0, code = j.hourly.weather_code[i] ?? 0;
    d.min = Math.min(d.min, temp); d.max = Math.max(d.max, temp);
    d.hourlyRain[h] = rain;
    if (h >= 8 && h <= 20) { d.rainMax = Math.max(d.rainMax, rain); d.code = Math.max(d.code, code); }
  });
  return { kind: 'forecast', fetchedAt: Date.now(), days };
}

async function climate(trip: Trip): Promise<Weather> {
  const { lat, lng } = trip.base;
  const year = +trip.dates.start.slice(0, 4);
  const days: Weather['days'] = {};
  const acc: Record<string, { min: number[]; max: number[]; wet: number[] }> = {};
  const years = [1, 2, 3, 4, 5, 6].map((k) => year - k);
  await Promise.all(years.map(async (y) => {
    const s = `${y}${trip.dates.start.slice(4)}`, e = `${y}${trip.dates.end.slice(4)}`;
    const url = `https://archive-api.open-meteo.com/v1/archive?latitude=${lat}&longitude=${lng}&daily=temperature_2m_max,temperature_2m_min,precipitation_sum&timezone=${encodeURIComponent(trip.timezone)}&start_date=${s}&end_date=${e}`;
    const j = await (await fetch(url)).json();
    (j.daily?.time as string[] | undefined)?.forEach((t, i) => {
      const md = t.slice(4);
      const a = (acc[md] ??= { min: [], max: [], wet: [] });
      a.min.push(j.daily.temperature_2m_min[i]); a.max.push(j.daily.temperature_2m_max[i]); a.wet.push(j.daily.precipitation_sum[i] > 1 ? 1 : 0);
    });
  }));
  const avg = (v: number[]) => v.reduce((x, y) => x + y, 0) / Math.max(1, v.length);
  for (const d of trip.days) {
    const a = acc[d.date.slice(4)];
    if (!a) continue;
    const wetPct = avg(a.wet) * 100;
    days[d.date] = { min: avg(a.min), max: avg(a.max), code: wetPct > 50 ? 61 : 2, rainMax: wetPct, kind: 'climate', hourlyRain: new Array(24).fill(wetPct) };
  }
  return { kind: 'climate', fetchedAt: Date.now(), days };
}

/** Highest precipitation probability during the stop's time slot. */
export function rainDuring(w: Weather | null, date: string, stop: Stop): number | null {
  const d = w?.days[date];
  if (!d || w!.kind !== 'forecast') return null;
  const a = Math.floor(toMin(stop.time.start) / 60), b = Math.min(23, Math.ceil(toMin(stop.time.end) / 60));
  let m = 0;
  for (let h = a; h <= b; h++) m = Math.max(m, d.hourlyRain[h] ?? 0);
  return m;
}

export function skyOf(d: WeatherDay | undefined): 'sun' | 'cloud' | 'rain' | 'unknown' {
  if (!d) return 'unknown';
  if (d.rainMax >= 60 || (d.code >= 51 && d.code < 100 && d.kind === 'forecast')) return 'rain';
  if (d.code >= 2 || d.rainMax >= 30) return 'cloud';
  return 'sun';
}
