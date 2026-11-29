// Validates every trips/<slug>/{trip,theme}.json against the schemas plus
// semantic rules the schema cannot express. Exit code 1 on any error.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import Ajv from 'ajv';
import addFormats from 'ajv-formats';
import { contrastRatio } from '../engine/core/color.ts';
import { BUILTIN_ARCHETYPES } from '../engine/popups/archetypes.ts';

const root = join(import.meta.dirname, '..');
const ajv = new Ajv({ allErrors: true, strict: false });
addFormats(ajv);
const load = (p: string) => JSON.parse(readFileSync(p, 'utf8'));
const checkTrip = ajv.compile(load(join(root, 'schema/trip.schema.json')));
const checkTheme = ajv.compile(load(join(root, 'schema/theme.schema.json')));

let errors = 0;
let warnings = 0;
const err = (slug: string, msg: string) => { errors++; console.error(`✗ ${slug}: ${msg}`); };
const warn = (slug: string, msg: string) => { warnings++; console.warn(`! ${slug}: ${msg}`); };

const tripsDir = join(root, 'trips');
const slugs = readdirSync(tripsDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
if (slugs.length === 0) err('trips', 'no trips found');

for (const slug of slugs) {
  const tripPath = join(tripsDir, slug, 'trip.json');
  const themePath = join(tripsDir, slug, 'theme.json');
  if (!existsSync(tripPath) || !existsSync(themePath)) { err(slug, 'trip.json and theme.json are both required'); continue; }
  const trip = load(tripPath);
  const theme = load(themePath);

  if (!checkTrip(trip)) for (const e of checkTrip.errors ?? []) err(slug, `trip${e.instancePath} ${e.message}`);
  if (!checkTheme(theme)) for (const e of checkTheme.errors ?? []) err(slug, `theme${e.instancePath} ${e.message}`);
  if (errors) continue; // semantic checks assume a well-formed shape

  if (trip.slug !== slug) err(slug, `slug "${trip.slug}" must match folder name`);
  if (trip.dates.start > trip.dates.end) err(slug, 'dates.start is after dates.end');
  try { new Intl.DateTimeFormat('en', { timeZone: trip.timezone }); } catch { err(slug, `unknown timezone ${trip.timezone}`); }

  const ids = new Set<string>();
  let prevDate = '';
  const known = new Set([...BUILTIN_ARCHETYPES, ...Object.keys(trip.archetypes ?? {})]);
  const checkArch = (where: string, a: string) => { if (!known.has(a)) err(slug, `${where}: unknown archetype "${a}" (not built-in, not in trip.archetypes)`); };
  for (const day of trip.days) {
    if (day.date < trip.dates.start || day.date > trip.dates.end) err(slug, `${day.id} date ${day.date} outside trip dates`);
    if (prevDate && day.date <= prevDate) err(slug, `${day.id} is not after the previous day`);
    prevDate = day.date;
    let prevEnd = '00:00';
    day.stops.forEach((s: any, i: number) => {
      if (ids.has(s.id)) err(slug, `duplicate stop id ${s.id}`);
      ids.add(s.id);
      if (s.time.start >= s.time.end) err(slug, `${s.id} time.start must be before time.end`);
      if (s.time.start < prevEnd) warn(slug, `${s.id} starts before the previous stop ends`);
      prevEnd = s.time.end;
      const last = i === day.stops.length - 1;
      if (last && s.legToNext) err(slug, `${s.id} is the last stop of the day and must not have legToNext`);
      if (!last && !s.legToNext) err(slug, `${s.id} needs legToNext`);
      if (!s.indoor && !s.planB) warn(slug, `${s.id} (${s.name}) is outdoor without planB`);
      checkArch(s.id, s.archetype);
      if (s.planB) checkArch(`${s.id} planB`, s.planB.archetype);
    });
  }

  // Two venues on one coordinate usually means the geocoder fell back to the street centroid
  // (house number unknown). The same venue reused as a plan B is fine.
  const at = new Map<string, string>();
  for (const s of trip.days.flatMap((d: any) => d.stops)) {
    for (const p of s.planB ? [s, s.planB] : [s]) {
      const k = `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`, other = at.get(k);
      if (other && other !== p.name) warn(slug, `"${p.name}" and "${other}" share the coordinate ${k} (street centroid?)`);
      else at.set(k, p.name);
    }
  }

  // AA contrast: body text ink on paper ≥ 4.5, accent marks on paper ≥ 3.
  const p = theme.palette;
  const inkRatio = contrastRatio(p.ink, p.paper);
  if (inkRatio < 4.5) err(slug, `ink/paper contrast ${inkRatio.toFixed(2)} < 4.5 (AA)`);
  const accentRatio = contrastRatio(p.accent, p.paper);
  if (accentRatio < 3) warn(slug, `accent/paper contrast ${accentRatio.toFixed(2)} < 3`);

  if (!errors) console.log(`✓ ${slug}: ${trip.days.length} days, ${ids.size} stops, ink contrast ${inkRatio.toFixed(1)}:1`);
}

console.log(`\n${errors} error(s), ${warnings} warning(s)`);
process.exit(errors ? 1 : 0);
