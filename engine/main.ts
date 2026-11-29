import './ui/style.css';
import * as THREE from 'three';
import { Stage } from './core/stage.ts';
import { Book, type ArtProvider, type Hit, type SpreadFactory } from './book/Book.ts';
import * as art from './book/art.ts';
import { E, PX, K, spreadKind, setMapPages, setCraft, craft } from './book/layout.ts';
import { fmtDayLong, nextStop, todayDay, toMin, tripMode, zoned } from './core/time.ts';
import { store } from './core/store.ts';
import { TimeOfDay } from './core/tod.ts';
import { reducedMotion } from './core/spring.ts';
import { DaySpread, type Interactive } from './mechanics/day.ts';
import { PocketSpread } from './mechanics/pocket.ts';
import { DetailView } from './ui/detail.ts';
import { Overlay } from './ui/overlay.ts';
import { DayUI, DOUBLE_TAP_MS } from './ui/dayui.ts';
import { buildMirror } from './a11y/mirror.ts';
import { cachedWeather, loadWeather, rainDuring, skyOf, type Weather } from './services/weather.ts';
import { sound } from './services/sound.ts';
import { registerArchetypes } from './popups/archetypes.ts';
import type { StopRig } from './popups/rig.ts';
import type { Stop, Theme, Trip } from './types.ts';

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
  registerArchetypes(trip.archetypes);
  // map pages (preview: ?mappe): each day's floor becomes a map of the day, models at their places
  const qs = new URLSearchParams(location.search);
  // the paper craft look (theme.look.craft, or ?carta) implies map pages; ?classico opens the earlier diorama instead
  const classic = qs.has('classico'), paper = !classic && (!!theme.look?.craft || qs.has('carta'));
  if (paper || (!classic && theme.look?.mapPages) || qs.has('mappe')) setMapPages(trip);
  if (paper) setCraft(true);
  store.loadPlanB(trip.slug);
  const root = document.documentElement.style;
  root.setProperty('--paper', theme.palette.paper);
  root.setProperty('--ink', theme.palette.ink);
  root.setProperty('--accent', theme.palette.accent);
  // never waits more than ~2 s: on a stalled connection the book opens with fallback fonts
  const { late: fontsLate } = await art.loadFonts(theme);

  const now = zoned(trip.timezone);
  const mode = tripMode(trip, now.date);
  const today = todayDay(trip, now.date);
  let weather: Weather | null = cachedWeather(trip);
  const weatherFor = (date: string) => weather?.days[date];

  const mirrorEl = document.getElementById('mirror')!;
  const uiEl = document.getElementById('ui')!;
  const overlay = new Overlay(uiEl);

  if (!webgl2()) { // flat fallback: the mirror becomes the book
    document.body.classList.add('flat');
    buildMirror(mirrorEl, trip, { focusDay() {}, openDay() {}, focusStop() {}, openStop() {}, togglePlanB() {}, blur() {} });
    return;
  }

  const look = theme.look ?? null;
  if (look) document.body.classList.add('diorama');
  const stage = new Stage(document.getElementById('stage') as HTMLCanvasElement, '#3a2c22', look);
  const tod = look?.moments ? new TimeOfDay(look) : null;
  let mapHits: art.MapHit[] = [];

  // ── printed faces ────────────────────────────────────────────────
  const provider: ArtProvider = look ? {
    cover: () => art.drawDioramaCover(trip, theme),
    cloth: () => art.drawDioramaBack(theme),
    floor: (_s, k) =>
      k.kind === 'endpaper' ? art.drawDioramaGround(theme, [])
        : k.kind === 'day' ? (tod ? art.drawGroundBase() : art.drawGroundFloor(k.day, theme))
          : art.drawDioramaGround(theme, ['Buon viaggio', trip.subtitle ?? '']),
    wall: (_s, k) => {
      if (k.kind === 'endpaper') { const r = art.drawDioramaMap(trip, theme); mapHits = r.hits; return r.canvas; }
      if (k.kind === 'day') return art.drawSkyWall(theme);
      return art.drawSkyWall(theme);
    },
  } : {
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

  // ── spread rigs ──────────────────────────────────────────────────
  let book!: Book;
  let dui: DayUI | null = null;
  const detail = new DetailView(stage, trip, theme);
  let pocket: PocketSpread | null = null;
  let lastStopTap = { id: '', t: 0 };

  const factory: SpreadFactory = (s, k) => {
    if (k.kind === 'day') {
      const ds = new DaySpread(k.day, k.index, {
        theme, camera: stage.camera, canvas: stage.canvas,
        rainAt: (stop) => rainDuring(weather, k.day.date, stop),
        sky: skyOf(weatherFor(k.day.date)),
        poke: () => book.poke(),
        // only the spread in front reacts: neighbours stay mounted (hidden) for smooth turns
        onStopTap: (rig) => {
          if (book.spread !== s) return;
          if (!dui) { openDetail(rig, k.day.date); return; }
          // a double tap on a model with a plan B swaps it; a single tap selects it
          const t = performance.now(), dbl = lastStopTap.id === rig.stop.id && t - lastStopTap.t < DOUBLE_TAP_MS;
          lastStopTap = dbl ? { id: '', t: 0 } : { id: rig.stop.id, t };
          if (dbl && rig.stop.planB) dui.flipPlanB(rig.stop); else selectStop(rig.stop);
        },
        tod: tod ?? undefined,
        floorMat: () => book.leaves[s]?.backMat ?? null,
      });
      for (const r of ds.popups.rigs) if (store.planB.has(r.stop.id)) r.swap.snap(1); // remembered plan B
      return ds;
    }
    if (k.kind === 'pocket') {
      pocket = new PocketSpread(trip, theme, () => book.poke(), (stop) => {
        if (dui) { dui.showPocket(stop.id); return; }
        const day = trip.days.find((d) => d.stops.includes(stop))!;
        overlay.showBooking(trip, stop, fmtDayLong(day.date, trip.timezone));
      });
      return pocket;
    }
    return null;
  };

  book = new Book(stage, trip, theme, provider, factory);
  Object.assign(window as object, { book, store }); // dev handles
  if (fontsLate) art.fontsReady.then(() => { book.refreshAll(); book.redrawCover(); }); // redraw the printed faces once the real fonts arrive

  // ── print look: 3D detail card ───────────────────────────────────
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
    if (dui?.justClosed) return; // the second tap of a double tap that just closed a sheet
    if (book.spread < 0) return book.goTo(0); // a tap on the closed cover opens it
    const h = hit as unknown as Interactive | null;
    if (h?.tap) return h.tap();
    // endpaper map: numbered pins / day chips
    if (hit?.type === 'page' && i?.uv) {
      const face = book.faceOf(i);
      if (face?.spread === 0 && face.face === 'wall') {
        const x = i.uv.x * PX, y = (1 - i.uv.y) * E * K;
        const chip = mapHits.find((m) => x >= m.x && x <= m.x + m.w && y >= m.y && y <= m.y + m.h);
        if (chip) { navigator.vibrate?.(8); goDay(chip.dayIndex); }
      }
    }
  };
  book.onDragStart = (hit, i) => (detail.isOpen ? null : (hit as unknown as Interactive).drag?.(i) ?? null);

  // ── time of day (diorama) ────────────────────────────────────────
  let todRunning = false;
  const applyTod = () => {
    if (!tod) return;
    const s = tod.state;
    // paper craft: a stronger key and less fill, so every card throws a readable shadow
    const kKey = craft() ? 1.25 : 1, kFill = craft() ? 0.6 + 0.5 * s.night : 1;
    stage.lamp.position.copy(s.lightPos); stage.lamp.color.copy(s.light); stage.lamp.intensity = s.lightIntensity * kKey;
    // ...and it comes from the side, lower, so the shadows lie across the ground where they can be seen
    if (craft()) { const p = stage.lamp.position; p.set(Math.sign(p.x || -1) * Math.max(1.5, Math.abs(p.x) * 1.9), p.y * 0.72, 0.95); }
    if (stage.hemi) { stage.hemi.color.copy(s.fillSky); stage.hemi.groundColor.copy(s.fillGround); stage.hemi.intensity = s.hemi * kFill; }
    if (stage.ambient) stage.ambient.intensity = s.ambient * kFill;
  };
  const runTod = () => {
    if (!tod || todRunning) return;
    todRunning = true;
    stage.animate((dt) => {
      const moving = tod.step(dt);
      applyTod();
      book.poke();
      if (!moving) todRunning = false;
      return moving;
    });
  };
  const timeFor = (stop: Stop) => {
    const day = trip.days.find((d) => d.stops.includes(stop));
    const n = zoned(trip.timezone);
    if (day && n.date === day.date && n.minutes >= toMin(stop.time.start) && n.minutes < toMin(stop.time.end)) return n.minutes;
    return toMin(stop.time.start) + 20;
  };
  const lightFor = (stop: Stop | null) => { if (tod && stop) { tod.target(timeFor(stop)); runTod(); } };

  // ── navigation & selection ───────────────────────────────────────
  const rigOfStop = (stop: Stop) => {
    const di = trip.days.findIndex((d) => d.stops.includes(stop));
    return (book.rigOf(di + 1) as DaySpread | null)?.popups.rigs.find((r) => r.stop.id === stop.id) ?? null;
  };
  /** -1 → endpaper map, 0..D-1 → day, D → pocket */
  function goDay(i: number) { book.goTo(THREE.MathUtils.clamp(i + 1, 0, trip.days.length + 1), true); }
  function goToday() {
    if (detail.isOpen) closeDetail();
    const n = zoned(trip.timezone);
    const td = todayDay(trip, n.date);
    store.manualTime = false;
    store.selectedStopId = td ? nextStop(td.day, n.minutes)?.id ?? null : null;
    const target = td ? td.index + 1 : 0;
    if (td) { store.setMinutes(n.minutes); refreshTravel(); }
    // already there: re-select the current stop and reset the light instead of doing nothing
    if (book.heading === target) syncUI(target); else goDay(target - 1);
  }
  function togglePlanB(stop: Stop): boolean {
    const on = !store.planB.has(stop.id);
    store.setPlanB(stop.id, on);
    const di = trip.days.findIndex((d) => d.stops.includes(stop)), sj = di >= 0 ? trip.days[di].stops.indexOf(stop) : -1;
    mirrorEl.querySelector(`[data-day="${di}"][data-planb="${sj}"]`)?.setAttribute('aria-pressed', String(on));
    const r = rigOfStop(stop);
    if (r) r.swap.target = on ? 1 : 0;
    navigator.vibrate?.(8); sound.tick();
    book.poke();
    return on;
  }
  function selectStop(stop: Stop) {
    lightFor(stop);
    store.selectedStopId = stop.id;
    dui?.select(stop);
    navigator.vibrate?.(6);
    sound.tick();
    store.emit();
    book.poke();
  }

  if (look) {
    dui = new DayUI(uiEl, trip, {
      openBook: () => book.goTo(0),
      goDay, goToday, select: selectStop,
      stepDay: (delta) => goDay(book.heading + delta - 1),
      openStop: (stop) => {
        const di = trip.days.findIndex((d) => d.stops.includes(stop));
        store.selectedStopId = stop.id;
        if (book.heading === di + 1) syncUI(di + 1); else goDay(di);
      },
      isPlanB: (stop) => store.planB.has(stop.id),
      togglePlanB: (stop) => togglePlanB(stop),
      weatherAgeH: () => (weather ? (Date.now() - weather.fetchedAt) / 3600_000 : null),
      rainAt: (stop) => { const d = trip.days.find((x) => x.stops.includes(stop)); return d ? rainDuring(weather, d.date, stop) : null; },
      weatherFor,
      toggleSound: () => sound.toggle(),
      soundOn: () => sound.enabled,
    });
    dui.onLayout = () => { book.insets = dui!.insets(); book.poke(); };
    dui.onPocketClose = () => { pocket?.reset(); book.poke(); };
    book.insetsClosed = { top: 40, bottom: 130, right: 0 }; // same as DayUI's cover insets
  }

  const syncUI = (s: number) => {
    if (!dui) return;
    const k = s < 0 ? null : spreadKind(trip, s);
    if (!k) dui.showCover();
    else if (k.kind === 'endpaper') dui.showMap();
    else if (k.kind === 'pocket') dui.showPocket();
    else {
      const sel = k.day.stops.find((x) => x.id === store.selectedStopId) ?? null;
      dui.showDay(k.day, k.index, sel); // null → the panel picks the current (or first) stop
      store.selectedStopId = dui.current?.id ?? null;
      lightFor(dui.current);
      store.emit();
    }
    book.insets = dui.insets();
    book.poke();
  };

  // ── print look lamp (follows the volvella) ───────────────────────
  const placeLamp = () => {
    if (tod) return;
    if (look) { stage.lamp.position.set(-1.7, 1.9, 1.6); stage.invalidate(); return; }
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

  // ── travel mode ──────────────────────────────────────────────────
  function refreshTravel() {
    const n = zoned(trip.timezone);
    const td = todayDay(trip, n.date);
    if (!td) { overlay.setBanner(null); store.nextStopId = null; return; }
    const next = nextStop(td.day, n.minutes);
    store.nextStopId = next?.id ?? null;
    if (dui) { dui.refreshStatus(); store.emit(); return; } // only the time lines change, no re-render
    if (!next) { overlay.setBanner('Giornata finita: buona serata'); return; }
    const startsIn = toMin(next.time.start) - n.minutes;
    const prev = td.day.stops[td.day.stops.indexOf(next) - 1];
    const leg = prev?.legToNext;
    const when = startsIn > 0 ? `tra ${startsIn >= 60 ? `${Math.floor(startsIn / 60)} h ${startsIn % 60}′` : `${startsIn}′`}` : 'adesso';
    overlay.setBanner(`Prossima tappa: ${next.name}, ${when}${leg ? `. ${leg.minutes}′ ${leg.mode === 'walk' ? 'a piedi' : leg.mode === 'drive' ? 'in auto' : 'coi mezzi'}` : ''}`);
    store.emit();
  }

  overlay.onRibbon = goToday;
  if (mode === 'travel' && today) {
    store.setMinutes(now.minutes);
    refreshTravel();
    setInterval(refreshTravel, 60_000);
    overlay.setRibbonLabel('Oggi', 'Vai a oggi e alla prossima tappa');
    // open straight on today with the next stop selected (no fly-through the cover and earlier days)
    store.selectedStopId = nextStop(today.day, now.minutes)?.id ?? null;
    book.setP(today.index + 2);
  } else {
    overlay.setRibbonLabel('Mappa', 'Vai alla mappa del viaggio');
    overlay.setHint('Trascina la copertina verso il basso per aprire');
  }
  placeLamp();

  book.onSpreadChange = (s) => {
    if (s >= 0) overlay.setHint(null);
    if (detail.isOpen) closeDetail();
    sound.page();
    // a fast flip passes through other spreads: only the destination updates the UI, otherwise the
    // in-between days would overwrite the stop the user asked for (e.g. "Vai alla tappa")
    if (s !== book.heading) return;
    syncUI(s);
  };
  syncUI(book.spread);
  if (tod) { applyTod(); runTod(); }

  // ── parallax: pointer on desktop, device tilt on phones ──────────
  if (!reducedMotion()) {
    const target = new THREE.Vector2();
    let drifting = false;
    const drift = () => {
      if (drifting) return;
      drifting = true;
      stage.animate(() => {
        book.parallax.lerp(target, 0.08);
        book.poke();
        const moving = book.parallax.distanceTo(target) > 0.002;
        if (!moving) drifting = false;
        return moving;
      });
    };
    addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse' || e.buttons) return;
      target.set((e.clientX / innerWidth) * 2 - 1, -((e.clientY / innerHeight) * 2 - 1));
      drift();
    });
    const onTilt = (e: DeviceOrientationEvent) => {
      if (e.gamma == null || e.beta == null) return;
      target.set(THREE.MathUtils.clamp(e.gamma / 25, -1, 1), THREE.MathUtils.clamp((e.beta - 45) / 30, -1, 1));
      drift();
    };
    // iOS asks permission, and only inside a user gesture: ask on the first tap
    const DOE = (window as unknown as { DeviceOrientationEvent?: { requestPermission?: () => Promise<string> } }).DeviceOrientationEvent;
    if (DOE?.requestPermission) {
      addEventListener('pointerup', () => { DOE.requestPermission!().then((r) => { if (r === 'granted') addEventListener('deviceorientation', onTilt); }).catch(() => {}); }, { once: true });
    } else addEventListener('deviceorientation', onTilt);
  }

  // ── accessibility mirror ─────────────────────────────────────────
  buildMirror(mirrorEl, trip, {
    // with the diorama UI, focus only highlights: pages turn on Enter/click, never on Tab
    focusDay: (d) => { if (!dui) book.goTo(d + 1); },
    openDay: (d) => goDay(d),
    isPlanB: (stop) => store.planB.has(stop.id),
    focusStop: (d, stop) => { store.focusStopId = stop.id; if (!dui && book.spread !== d + 1) book.goTo(d + 1); store.emit(); },
    openStop: (d, stop) => {
      book.goTo(d + 1);
      setTimeout(() => {
        if (dui) { selectStop(stop); return; }
        const r = rigOfStop(stop); if (r) openDetail(r, trip.days[d].date);
      }, reducedMotion() ? 50 : 700);
    },
    togglePlanB: (_d, stop) => { togglePlanB(stop); dui?.refreshPanel(); },
    blur: () => { store.focusStopId = null; store.emit(); },
  });

  // ── weather ──────────────────────────────────────────────────────
  loadWeather(trip, now.date).then((w) => {
    if (!w || w === weather) return;
    weather = w;
    book.refreshAll();
    syncUI(book.spread);
  });

  stage.invalidate();
}

function showLibrary(slugs: string[]) {
  const ui = document.getElementById('ui')!;
  ui.innerHTML = `<nav class="library"><h1>Paperplane</h1><ul>${slugs
    .map((s) => `<li><a href="${import.meta.env.BASE_URL}${s}/">${s}</a></li>`)
    .join('')}</ul></nav>`;
}

boot();
