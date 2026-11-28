import './ui/style.css';
import * as THREE from 'three';
import { Stage } from './core/stage.ts';
import { Book, type ArtProvider, type Hit, type SpreadFactory } from './book/Book.ts';
import * as art from './book/art.ts';
import { E, PX, K } from './book/layout.ts';
import { fmtDayLong, nextStop, todayDay, toMin, tripMode, zoned } from './core/time.ts';
import { store } from './core/store.ts';
import { DaySpread, type Interactive } from './mechanics/day.ts';
import { PocketSpread } from './mechanics/pocket.ts';
import { DetailView } from './ui/detail.ts';
import { Overlay } from './ui/overlay.ts';
import { buildMirror } from './a11y/mirror.ts';
import { cachedWeather, loadWeather, rainDuring, skyOf, type Weather } from './services/weather.ts';
import type { StopRig } from './popups/rig.ts';
import type { Theme, Trip } from './types.ts';

// Trips are bundled at build time: one build serves every trip, and the
// service worker precaches them for offline use.
const tripFiles = import.meta.glob<Trip>('../trips/*/trip.json', { import: 'default' });
const themeFiles = import.meta.glob<Theme>('../trips/*/theme.json', { import: 'default' });

function slugFromPath(): string | null {
  const rest = location.pathname.slice(import.meta.env.BASE_URL.length);
  return rest.split('/').filter(Boolean)[0] ?? null;
}

const webgl2 = () => { try { return !!document.createElement('canvas').getContext('webgl2'); } catch { return false; } };

async function boot() {
  const slugs = Object.keys(tripFiles).map((p) => p.split('/')[2]);
  const slug = slugFromPath() ?? (slugs.length === 1 ? slugs[0] : null);
  if (!slug || !slugs.includes(slug)) return showLibrary(slugs);

  const [trip, theme] = await Promise.all([
    tripFiles[`../trips/${slug}/trip.json`](),
    themeFiles[`../trips/${slug}/theme.json`](),
  ]);
  document.title = `${trip.title} · Paperplane`;
  document.documentElement.style.setProperty('--paper', theme.palette.paper);
  document.documentElement.style.setProperty('--ink', theme.palette.ink);
  document.documentElement.style.setProperty('--accent', theme.palette.accent);
  await art.loadFonts(theme);

  const now = zoned(trip.timezone);
  const mode = tripMode(trip, now.date);
  const today = todayDay(trip, now.date);
  let weather: Weather | null = cachedWeather(trip);

  const mirrorEl = document.getElementById('mirror')!;
  const overlay = new Overlay(document.getElementById('ui')!);

  if (!webgl2()) { // flat fallback: the mirror becomes the book
    document.body.classList.add('flat');
    buildMirror(mirrorEl, trip, { focusDay() {}, focusStop() {}, openStop() {}, togglePlanB() {}, blur() {} });
    return;
  }

  const stage = new Stage(document.getElementById('stage') as HTMLCanvasElement, '#3a2c22');
  let mapHits: art.MapHit[] = [];
  const weatherFor = (date: string) => weather?.days[date];

  const provider: ArtProvider = {
    cover: () => art.drawCover(trip, theme),
    cloth: () => art.drawCloth(theme),
    floor: (_s, k) =>
      k.kind === 'endpaper' ? art.drawEndpaperFloor(trip, theme, now.date)
        : k.kind === 'day' ? art.drawDayFloor(k.day, theme)
          : art.drawCredits(trip, theme),
    wall: (_s, k) => {
      if (k.kind === 'endpaper') { const r = art.drawEndpaperWall(trip, theme); mapHits = r.hits; return r.canvas; }
      if (k.kind === 'day') {
        const w = weatherFor(k.day.date);
        return art.drawDayWall(trip, k.day, k.index, theme, w ? { ...w, ageH: weather ? (Date.now() - weather.fetchedAt) / 3600_000 : undefined } : null);
      }
      return art.drawPocketWall(theme);
    },
  };

  let book: Book;
  const detail = new DetailView(stage, trip, theme);
  let pocket: PocketSpread | null = null;

  const factory: SpreadFactory = (_s, k) => {
    if (k.kind === 'day') {
      return new DaySpread(k.day, k.index, {
        theme, camera: stage.camera, canvas: stage.canvas,
        rainAt: (stop) => rainDuring(weather, k.day.date, stop),
        sky: skyOf(weatherFor(k.day.date)),
        poke: () => book.poke(),
        onStopTap: (rig) => openDetail(rig, k.day.date),
      });
    }
    if (k.kind === 'pocket') {
      pocket = new PocketSpread(trip, theme, () => book.poke(), (stop) => {
        const day = trip.days.find((d) => d.stops.includes(stop))!;
        overlay.showBooking(trip, stop, fmtDayLong(day.date, trip.timezone));
      });
      return pocket;
    }
    return null;
  };

  book = new Book(stage, trip, theme, provider, factory);
  Object.assign(window as object, { book, store }); // dev handles

  function openDetail(rig: StopRig, date: string) {
    if (detail.isOpen) return;
    detail.open(rig, date);
    overlay.showActions(rig.stop, rig.swap.target > 0.5);
  }
  const closeDetail = () => { detail.close(); overlay.hideActions(); };
  overlay.onCloseDetail = closeDetail;
  overlay.onCloseSheet = () => { overlay.hideBooking(); pocket?.reset(); book.poke(); };

  book.onTap = (hit: Hit | null, i) => {
    if (detail.isOpen) return closeDetail();
    const h = hit as unknown as Interactive | null;
    if (h?.tap) return h.tap();
    // endpaper day chips
    if (hit?.type === 'page' && i?.uv) {
      const face = book.faceOf(i);
      if (face?.spread === 0 && face.face === 'wall') {
        const x = i.uv.x * PX, y = (1 - i.uv.y) * E * K;
        const chip = mapHits.find((m) => x >= m.x && x <= m.x + m.w && y >= m.y && y <= m.y + m.h);
        if (chip) { navigator.vibrate?.(8); book.goTo(chip.dayIndex + 1, true); }
      }
    }
  };
  book.onDragStart = (hit, i) => {
    if (detail.isOpen) return null;
    return (hit as unknown as Interactive).drag?.(i) ?? null;
  };

  // lamp follows the dial: sunrise on the left, sunset on the right
  const placeLamp = () => {
    const h = store.minutes / 60;
    const day = THREE.MathUtils.clamp((h - 7) / 10, 0, 1);
    const ang = Math.PI * (0.12 + 0.76 * day);
    const night = h < 7 || h > 17.5;
    stage.lamp.position.set(-Math.cos(ang) * 2.6, 1.6 + Math.sin(ang) * 2.0, 2.0);
    stage.lamp.intensity = night ? 1.6 : 2.6;
    stage.lamp.color.set(night ? 0xffd9a8 : 0xfff1dc);
    stage.invalidate();
  };
  store.on(placeLamp);

  // ── modes ────────────────────────────────────────────────────────
  const refreshTravel = () => {
    const n = zoned(trip.timezone);
    const td = todayDay(trip, n.date);
    if (!td) { overlay.setBanner(null); store.nextStopId = null; return; }
    const next = nextStop(td.day, n.minutes);
    store.nextStopId = next?.id ?? null;
    if (!next) { overlay.setBanner('Giornata finita: buona serata'); return; }
    const startsIn = toMin(next.time.start) - n.minutes;
    const prev = td.day.stops[td.day.stops.indexOf(next) - 1];
    const leg = prev?.legToNext;
    const when = startsIn > 0 ? `tra ${startsIn >= 60 ? `${Math.floor(startsIn / 60)} h ${startsIn % 60}′` : `${startsIn}′`}` : 'adesso';
    overlay.setBanner(`Prossima tappa: ${next.name}, ${when}${leg ? `. ${leg.minutes}′ ${leg.mode === 'walk' ? 'a piedi' : leg.mode === 'drive' ? 'in auto' : 'coi mezzi'}` : ''}`);
    store.emit();
  };

  if (mode === 'travel' && today) {
    store.setMinutes(now.minutes);
    refreshTravel();
    setInterval(refreshTravel, 60_000);
    overlay.setRibbonLabel('Oggi', 'Vai a oggi e alla prossima tappa');
    book.setP(0);
    setTimeout(() => book.goTo(today.index + 1, true), 350);
  } else {
    overlay.setRibbonLabel(mode === 'plan' ? 'Mappa' : 'Mappa', 'Vai alla mappa del viaggio');
    overlay.setHint('Trascina la copertina verso il basso per aprire');
  }
  placeLamp();
  overlay.onRibbon = () => {
    if (detail.isOpen) closeDetail();
    const td = todayDay(trip, zoned(trip.timezone).date);
    store.manualTime = false;
    if (td) { store.setMinutes(zoned(trip.timezone).minutes); refreshTravel(); book.goTo(td.index + 1, true); }
    else book.goTo(0, true);
  };
  book.onSpreadChange = (s) => {
    if (s >= 0) overlay.setHint(null);
    if (detail.isOpen) closeDetail();
  };

  // ── accessibility mirror ─────────────────────────────────────────
  const rigFor = (dayIndex: number, stopId: string) => (book.rigOf(dayIndex + 1) as DaySpread | null)?.popups.rigs.find((r) => r.stop.id === stopId) ?? null;
  buildMirror(mirrorEl, trip, {
    focusDay: (d) => book.goTo(d + 1),
    focusStop: (d, stop) => { store.focusStopId = stop.id; if (book.spread !== d + 1) book.goTo(d + 1); store.emit(); },
    openStop: (d, stop) => {
      book.goTo(d + 1);
      setTimeout(() => { const r = rigFor(d, stop.id); if (r) openDetail(r, trip.days[d].date); }, reducedMotionDelay());
    },
    togglePlanB: (d, stop) => {
      const r = rigFor(d, stop.id);
      if (r) { r.swap.target = r.swap.target > 0.5 ? 0 : 1; book.poke(); }
    },
    blur: () => { store.focusStopId = null; store.emit(); },
  });

  // ── weather ──────────────────────────────────────────────────────
  loadWeather(trip, now.date).then((w) => {
    if (!w || w === weather) return;
    weather = w;
    book.refreshAll();
  });

  stage.invalidate();
}

const reducedMotionDelay = () => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 50 : 700);

function showLibrary(slugs: string[]) {
  const ui = document.getElementById('ui')!;
  ui.innerHTML = `<nav class="library"><h1>Paperplane</h1><ul>${slugs
    .map((s) => `<li><a href="${import.meta.env.BASE_URL}${s}/">${s}</a></li>`)
    .join('')}</ul></nav>`;
}

boot();
