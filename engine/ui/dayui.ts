// Diorama UI: everything you read lives here, the book is the scene.
//   header   date, title, info chips (weather, stops, transport, rain); top row: Oggi/Mappa + sound
//   timeline the day's stops as dots with times, ‹ › to change day
//   panel    day: the selected stop (when, when to leave, what, Google Maps, plan B, details);
//            on phones "Giornata" swaps it for the whole day's programme
//            map: the days + bookings · pocket: the bookings · cover: "Apri il libro"
import type { Day, Leg, Place, Stop, Trip } from '../types.ts';
import type { WeatherDay } from '../book/art.ts';
import { DAY_COLORS } from '../book/art.ts';
import { daysUntil, fmtMin, toMin, zoned } from '../core/time.ts';
import { mapsUrl, type TravelMode } from './overlay.ts';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const MODE = { walk: 'a piedi', drive: 'in auto', transit: 'coi mezzi', taxi: 'in taxi' } as const;
const shortDate = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).replace(/\./g, '');
const deg = (n: number) => `${Math.round(n)}°`.replace('-', '−');
const dur = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`);
/** Italian phone numbers in free text become tappable. */
const withTel = (s: string) => esc(s).replace(/\b(0\d{1,3}[\s.]?\d{5,8})\b/g, (m) => `<a href="tel:${m.replace(/[\s.]/g, '')}">${m}</a>`);
const km = (a: Place, b: Place) => {
  const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
};
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
/** A table still to book (required and not yet confirmed). */
const toDo = (s: Stop) => !!s.booking?.required && !s.booking.confirmed;
const hasBooking = (s: Stop) => !!(s.booking?.required || s.booking?.url || s.booking?.confirmed);
/** One rhythm for every double tap (bar, timeline dots, models in the book). */
export const DOUBLE_TAP_MS = 350;
/** Phones: next to the stop's bar, opens the whole day's programme. */
const PROGRAM_BTN = `<button class="dui-progbtn" type="button" data-program data-k="program" aria-expanded="false" aria-label="Giornata: tutto il programma"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5.5 4h8M5.5 8h8M5.5 12h8"/><circle cx="2.5" cy="4" r="1"/><circle cx="2.5" cy="8" r="1"/><circle cx="2.5" cy="12" r="1"/></svg><span class="dui-progbtn-t">Giornata</span></button>`;
// move focus programmatically only for people navigating with the keyboard (touch users would see a stray ring)
let keyboardUser = false;
addEventListener('keydown', (e) => { if (e.key === 'Tab' || e.key.startsWith('Arrow') || e.key === 'Enter') keyboardUser = true; }, true);
addEventListener('pointerdown', () => { keyboardUser = false; }, true);
const ls = {
  get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
};

export interface DayUIActions {
  openBook(): void;
  goDay(index: number): void;        // -1 map, 0..D-1 days, D pocket
  stepDay(delta: number): void;      // relative to where the book is heading
  goToday(): void;
  select(stop: Stop): void;
  openStop(stop: Stop): void;        // go to the stop's day with it selected
  togglePlanB(stop: Stop): boolean;
  isPlanB(stop: Stop): boolean;
  rainAt(stop: Stop): number | null;
  weatherFor(date: string): WeatherDay | undefined;
  weatherAgeH(): number | null;
  toggleSound(): boolean;
  soundOn(): boolean;
}

type Mode = 'cover' | 'endpaper' | 'day' | 'pocket';
type MapsPlace = Place & { maps?: string };

export class DayUI {
  readonly el: HTMLElement;
  private mode: Mode = 'cover';
  private day: Day | null = null;
  private dayIndex = -1;
  private stop: Stop | null = null;
  private expanded = false;
  private programOpen = false; // phones: the whole day's programme is open over the book
  private programFor: Day | null = null; // the day the open programme was rendered for (a new day starts at the top)
  private dotsFor: Day | null = null;
  private collapsedBottom = 0;
  private barH = 68; // compact bar height, measured whenever it shows
  private mapOpen = false; // phones: the map page's full day list is open over the book
  private mapBarH = 96;
  private pocketOpen = false; // phones: the bookings list is open over the book
  private pocketBarH = 68;
  private keepOpen = false; // a ‹ › step keeps the open panel open (so a second tap lands on the same button)
  private renderedStop: string | null = null;
  private barTimer = 0; // compact bar of a stop with a plan B: waits a moment for a second tap
  private flippedAt = 0; // a tap right after a double-tap flip is its third tap: ignored
  private closedAt = 0;
  private flipTimer = 0;
  /** Called when the bookings list closes (the pulled-out card goes back into the pocket). */
  onPocketClose: (() => void) | null = null;
  private lastTap = { key: '', t: 0 };
  onLayout: (() => void) | null = null;
  readonly trip: Trip; readonly act: DayUIActions;

  constructor(root: HTMLElement, trip: Trip, act: DayUIActions) {
    this.trip = trip; this.act = act;
    this.el = document.createElement('div');
    this.el.className = 'dui';
    this.el.innerHTML = `
      <header class="dui-head">
        <div class="dui-top"><p class="dui-kicker"></p><div class="dui-tools"><span class="dui-todayslot"></span><button class="dui-sound" type="button"></button></div></div>
        <h1 class="dui-title"></h1>
        <div class="dui-pills"></div>
      </header>
      <nav class="dui-tl" aria-label="Tappe del giorno">
        <button class="dui-day prev" type="button" aria-label="Giorno precedente">‹</button>
        <div class="dui-track"><div class="dui-bar"></div><div class="dui-fill"></div><div class="dui-dots"></div></div>
        <button class="dui-day next" type="button" aria-label="Giorno successivo">›</button>
      </nav>
      <section class="dui-panel"></section>
      <div class="dui-hint"></div>
      <p class="dui-live" aria-live="polite"></p>`;
    root.append(this.el);
    this.el.querySelector('.prev')!.addEventListener('click', () => { this.keepOpen = true; this.act.stepDay(-1); });
    this.el.querySelector('.next')!.addEventListener('click', () => { this.keepOpen = true; this.act.stepDay(1); });
    const snd = this.el.querySelector<HTMLButtonElement>('.dui-sound')!;
    const paintSound = () => { const on = this.act.soundOn(); snd.innerHTML = `<span aria-hidden="true">${on ? '🔊' : '🔇'}</span><span class="dui-sound-t" aria-hidden="true"> Suoni</span>`; snd.setAttribute('aria-label', 'Suoni'); snd.setAttribute('aria-pressed', String(on)); };
    snd.addEventListener('click', () => { this.act.toggleSound(); paintSound(); });
    paintSound();
    // rotating between phone and side-panel layouts re-renders the panel once, in the right form
    let wasWide = this.wide();
    addEventListener('resize', () => {
      this.collapsedBottom = 0;
      const w = this.wide();
      this.el.classList.toggle('phone', !w);
      if (w !== wasWide) { wasWide = w; this.expanded = w; this.programOpen = false; this.mapOpen = false; if (this.pocketOpen) this.onPocketClose?.(); this.pocketOpen = false; if (this.mode === 'day') this.renderPanel(); else if (this.mode === 'endpaper') this.showMap(); else if (this.mode === 'pocket') this.showPocket(); }
      this.relayout();
    });
    addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || this.wide()) return;
      if (this.mode === 'day' && this.sheetOpen) { this.expanded = false; this.programOpen = false; this.closedAt = performance.now(); this.renderPanel(); this.relayout(); }
      else if (this.mode === 'endpaper' && this.mapOpen) { this.mapOpen = false; this.showMap(); }
      else if (this.mode === 'pocket' && this.pocketOpen) { this.pocketOpen = false; this.onPocketClose?.(); this.showPocket(); }
    });
  }

  get current(): Stop | null { return this.stop; }

  /** Wide screens and landscape phones use a side panel. */
  private wide() { return matchMedia('(min-width: 900px), (orientation: landscape) and (max-height: 520px)').matches; }
  /** Phones: a sheet (the stop's details or the day's programme) is open over the book. */
  private get sheetOpen() { return this.expanded || this.programOpen; }

  /** Pixels covered by UI; the camera frames the book in what is left. Expanding the panel does not re-frame. */
  insets() {
    const h = innerHeight, w = innerWidth;
    // offsetTop/offsetHeight ignore the entry animation's transforms, so a mid-animation call frames the same as a settled one
    const headEl = this.el.querySelector<HTMLElement>('.dui-head')!, pe = this.el.querySelector<HTMLElement>('.dui-panel')!, tlEl = this.el.querySelector<HTMLElement>('.dui-tl')!;
    const headBottom = headEl.offsetTop + headEl.offsetHeight, panelTop = pe.offsetTop, panelBottom = pe.offsetTop + pe.offsetHeight, tlH = tlEl.offsetHeight;
    if (this.mode === 'cover') return { top: 40, bottom: 130, right: 0 };
    if (this.wide()) return { top: Math.round(headBottom + 8), bottom: this.mode === 'day' ? Math.round(h - tlEl.offsetTop + 8) : 24, right: Math.round(w - pe.offsetLeft + 16) };
    if (this.mode === 'day') {
      // framed for the compact bar: opening it lays the details over the book instead of shrinking it.
      // Measured from the panel, not the timeline, whose position is still sliding when this runs.
      if (!this.sheetOpen) this.barH = pe.offsetHeight;
      const barTop = this.sheetOpen ? panelBottom - this.barH : panelTop;
      this.collapsedBottom = Math.round(h - barTop + 12 + tlH + 6);
      return { top: Math.round(headBottom + 6), bottom: this.collapsedBottom, right: 0 };
    }
    if (this.mode === 'endpaper') {
      if (!this.mapOpen) this.mapBarH = pe.offsetHeight;
      const barTop = this.mapOpen ? panelBottom - this.mapBarH : panelTop;
      return { top: Math.round(headBottom + 6), bottom: Math.round(h - barTop + 6), right: 0 };
    }
    if (this.mode === 'pocket') {
      if (!this.pocketOpen) this.pocketBarH = pe.offsetHeight;
      const barTop = this.pocketOpen ? panelBottom - this.pocketBarH : panelTop;
      return { top: Math.round(headBottom + 6), bottom: Math.round(h - barTop + 12 + tlH + 6), right: 0 };
    }
    const lowest = tlH ? Math.min(tlEl.offsetTop, panelTop) : panelTop;
    return { top: Math.round(headBottom + 6), bottom: Math.round(h - lowest + 6), right: 0 };
  }

  private enterTimer = 0;
  private setMode(m: Mode) {
    clearTimeout(this.barTimer); this.barTimer = 0;
    if (this.mode === 'pocket' && m !== 'pocket' && this.pocketOpen) this.onPocketClose?.();
    if (this.mode !== m) {
      this.el.querySelector('.dui-panel')?.classList.remove('flip');
      this.el.classList.remove('enter'); void this.el.offsetWidth; this.el.classList.add('enter');
      // cleared once played, or closing a sheet would switch the panel back to this animation and replay it
      clearTimeout(this.enterTimer); this.enterTimer = window.setTimeout(() => this.el.classList.remove('enter'), 340);
      if (m !== 'day') this.renderedStop = null;
      if (m !== 'endpaper') this.mapOpen = false;
      if (m !== 'pocket') this.pocketOpen = false;
      if (m !== 'day') this.programOpen = false;
    }
    this.el.classList.toggle('phone', !this.wide());
    this.mode = m; this.el.dataset.mode = m;
    this.el.querySelector<HTMLElement>('.dui-head')!.inert = m === 'cover';
    if (m !== 'day') { this.el.dataset.open = 'false'; this.dotsFor = null; }
  }

  /** Re-frame the book now and once the panel's size transition has settled. */
  private relayout() {
    this.syncPanelHeight();
    this.onLayout?.();
    setTimeout(() => { this.syncPanelHeight(); this.onLayout?.(); }, 460);
    const anims = this.el.getAnimations?.({ subtree: true }) ?? [];
    if (anims.length) Promise.all(anims.map((a) => a.finished.catch(() => {}))).then(() => { this.syncPanelHeight(); this.onLayout?.(); });
  }

  /** The timeline rides just above the panel, whatever its height. */
  private syncPanelHeight() {
    const panel = this.el.querySelector<HTMLElement>('.dui-panel')!;
    this.el.style.setProperty('--panel-h', `${panel.offsetHeight}px`);
    this.el.style.setProperty('--bar-h', `${this.mode === 'endpaper' ? this.mapBarH : this.mode === 'pocket' ? this.pocketBarH : this.barH}px`);
  }

  private today() { return zoned(this.trip.timezone).date; }
  private todayIndex() { return this.trip.days.findIndex((d) => d.date === this.today()); }

  private paintToday() {
    const slot = this.el.querySelector('.dui-todayslot')!;
    const inTrip = this.todayIndex() >= 0;
    slot.innerHTML = this.mode === 'cover' ? '' : `<button class="dui-pill dui-today" type="button" aria-label="${inTrip ? 'Vai a oggi e alla prossima tappa' : 'Vai alla mappa del viaggio'}">${inTrip ? 'Oggi' : 'Mappa'}</button>`;
    slot.querySelector('button')?.addEventListener('click', () => this.act.goToday());
  }

  private announce(text: string) { this.el.querySelector('.dui-live')!.textContent = text; }

  /** Bookings still ahead: during the trip, meals and visits already past drop out. */
  private bookings() {
    const n = zoned(this.trip.timezone);
    const ahead = (d: Day, s: Stop) => d.date > n.date || (d.date === n.date && toMin(s.time.end) > n.minutes);
    return this.trip.days.flatMap((d) => d.stops.filter((s) => hasBooking(s) && ahead(d, s)).map((s) => ({ day: d, stop: s })));
  }
  private travelling() { return this.today() >= this.trip.days[0].date; }

  /** After a mode change the control a keyboard user pressed may be gone or hidden: land on the first useful one. */
  private keepFocus(...sels: string[]) {
    if (!keyboardUser) return;
    const a = document.activeElement as HTMLElement | null;
    const lost = !a || a === document.body || (this.el.contains(a) && (a as HTMLElement & { checkVisibility?: (o?: object) => boolean }).checkVisibility?.({ checkVisibilityCSS: true, visibilityProperty: true }) === false);
    if (lost) sels.map((s) => this.el.querySelector<HTMLElement>(s)).find(Boolean)?.focus({ preventScroll: true });
  }

  // ── cover ─────────────────────────────────────────────────────────
  showCover() {
    this.setMode('cover'); this.day = null; this.dayIndex = -1;
    this.el.querySelector('.dui-kicker')!.textContent = '';
    this.el.querySelector('.dui-title')!.textContent = '';
    this.el.querySelector('.dui-pills')!.innerHTML = '';
    (this.el.querySelector('.dui-panel') as HTMLElement).innerHTML = '';
    this.paintToday();
    const hint = this.el.querySelector('.dui-hint')!;
    hint.innerHTML = `<button class="dui-btn primary dui-open" type="button">Apri il libro</button><span>oppure trascina la copertina verso il basso</span>`;
    hint.querySelector('button')!.addEventListener('click', () => this.act.openBook());
    this.keepFocus('.dui-open');
    this.onLayout?.();
  }

  // ── endpaper map ──────────────────────────────────────────────────
  showMap() {
    this.setMode('endpaper'); this.day = null; this.dayIndex = -1;
    const left = daysUntil(this.trip, this.today());
    const ti = this.todayIndex();
    this.el.querySelector('.dui-kicker')!.textContent = ti >= 0 ? `OGGI · GIORNO ${ti + 1} DI ${this.trip.days.length}` : left > 1 ? `MANCANO ${left} GIORNI` : left === 1 ? 'SI PARTE DOMANI' : left === 0 ? 'SI PARTE OGGI' : 'IL VIAGGIO';
    this.el.querySelector('.dui-title')!.textContent = this.trip.title;
    const toBook = this.bookings().filter((b) => toDo(b.stop)).length;
    this.el.querySelector('.dui-pills')!.innerHTML = `<span class="dui-chip">${this.trip.days.length} giorni</span><span class="dui-chip">${this.trip.days.reduce((n, d) => n + d.stops.length, 0)} tappe</span>${toBook ? `<button class="dui-pill" type="button" data-pocket>${toBook} da prenotare</button>` : ''}`;
    this.el.querySelector('[data-pocket]')?.addEventListener('click', () => this.act.goDay(this.trip.days.length));
    this.paintToday();
    this.el.querySelector('.dui-hint')!.innerHTML = '';
    const firstTime = !ls.get('paperplane:hint-pages');
    const panel = this.el.querySelector('.dui-panel') as HTMLElement;
    const focusKey = (document.activeElement as HTMLElement | null)?.closest?.('.dui-panel [data-k]')?.getAttribute('data-k') ?? null;
    const pocketLabel = toBook ? `${toBook} da prenotare${this.travelling() ? '' : ' prima di partire'}` : 'Niente da prenotare';
    const bar = !this.wide();
    panel.classList.toggle('open', bar && this.mapOpen);
    panel.classList.toggle('bar', bar && !this.mapOpen);
    panel.classList.remove('just-opened');
    // phones: a compact bar with one chip per day (the map's pins are tappable too); the full list opens on demand
    const head = bar ? `<div class="dui-maphead"><p class="dui-now">${firstTime && !this.mapOpen ? 'Scegli un giorno o trascina il libro' : 'Scegli un giorno'}</p>
        <button class="dui-listbtn" type="button" data-maplist data-k="maplist" aria-expanded="${this.mapOpen}">${this.mapOpen ? 'Chiudi' : 'Elenco'}<span class="dui-caret" aria-hidden="true"></span></button></div>` : '';
    if (bar && !this.mapOpen) {
      panel.innerHTML = `${head}<ol class="dui-chips">${this.trip.days.map((d, i) => `<li><button type="button" class="dui-daychip${i === ti ? ' on' : ''}"${i === ti ? ' aria-current="date"' : ''} data-day="${i}" data-k="chip-${i}" style="--c:${DAY_COLORS[i % DAY_COLORS.length]}" aria-label="Giorno ${i + 1}: ${esc(d.title)}, ${esc(shortDate(d.date))}${i === ti ? ', oggi' : ''}">${i + 1}</button></li>`).join('')}
        <li><button type="button" class="dui-daychip pocket" data-day="${this.trip.days.length}" data-k="chip-pocket" aria-label="Prenotazioni: ${pocketLabel}">✓</button></li></ol>`;
    } else panel.innerHTML = `${head || '<p class="dui-now">Scegli un giorno</p>'}
      ${firstTime ? `<p class="dui-tip">Puoi anche trascinare il libro: giù per andare avanti, su per tornare indietro.</p>` : ''}
      <ol class="dui-list">${this.trip.days.map((d, i) => {
        const w = this.act.weatherFor(d.date);
        const isToday = i === ti;
        return `<li><button type="button" class="dui-row-btn${isToday ? ' on' : ''}"${isToday ? ' aria-current="date"' : ''} data-day="${i}" data-k="row-${i}">
          <span class="dui-num" style="background:${DAY_COLORS[i % DAY_COLORS.length]}">${i + 1}</span>
          <span class="dui-row-text"><b>${esc(d.title)}${isToday ? ' <em class="dui-tag">oggi</em>' : ''}</b><small>${esc(shortDate(d.date))} · ${d.stops.length} tappe${w ? ` · ${deg(w.min)} / ${deg(w.max)}` : ''}</small></span>
          <span class="dui-chev" aria-hidden="true">›</span></button></li>`;
      }).join('')}
      <li><button type="button" class="dui-row-btn" data-day="${this.trip.days.length}" data-k="row-pocket">
        <span class="dui-num dui-num-pocket" aria-hidden="true">✓</span>
        <span class="dui-row-text"><b>Prenotazioni</b><small>${pocketLabel}</small></span>
        <span class="dui-chev" aria-hidden="true">›</span></button></li></ol>`;
    panel.querySelectorAll<HTMLButtonElement>('[data-day]').forEach((b) => b.addEventListener('click', () => this.act.goDay(+b.dataset.day!)));
    panel.querySelector('[data-maplist]')?.addEventListener('click', () => {
      this.mapOpen = !this.mapOpen; this.showMap();
      if (this.mapOpen) this.guardOpen(panel);
    });
    panel.scrollTop = 0;
    if (focusKey) (panel.querySelector<HTMLElement>(`[data-k="${focusKey}"]`) ?? panel.querySelector<HTMLElement>('[data-k="maplist"]'))?.focus({ preventScroll: true });
    this.keepFocus('.dui-panel [data-day]');
    this.relayout();
  }

  // ── pocket ────────────────────────────────────────────────────────
  showPocket(focusId: string | null = null) {
    this.setMode('pocket'); this.day = null; this.dayIndex = this.trip.days.length;
    const ahead = this.bookings();
    const toBook = ahead.filter((b) => toDo(b.stop)).length;
    const past = this.trip.days.flatMap((d) => d.stops.filter((s) => hasBooking(s) && !ahead.some((a) => a.stop === s)).map((s) => ({ day: d, stop: s, past: true })));
    const list = [...ahead.map((a) => ({ ...a, past: false })), ...past];
    this.el.querySelector('.dui-kicker')!.textContent = 'IN TASCA';
    this.el.querySelector('.dui-title')!.textContent = 'Prenotazioni';
    this.el.querySelector('.dui-pills')!.innerHTML = toBook && this.wide() ? `<span class="dui-chip">${toBook} da prenotare</span>` : '';
    this.paintToday();
    this.el.querySelector('.dui-hint')!.innerHTML = '';
    this.el.querySelector<HTMLButtonElement>('.prev')!.setAttribute('aria-label', `Torna al giorno ${this.trip.days.length}`);
    const panel = this.el.querySelector('.dui-panel') as HTMLElement;
    const focusKey = (document.activeElement as HTMLElement | null)?.closest?.('.dui-panel [data-k]')?.getAttribute('data-k') ?? null;
    const bar = !this.wide();
    if (focusId && bar) this.pocketOpen = true;
    const open = !bar || this.pocketOpen;
    panel.classList.toggle('open', open);
    panel.classList.toggle('bar', !open);
    panel.classList.remove('just-opened');
    const nowText = !ahead.length ? 'Niente da sistemare' : this.travelling() ? 'Ancora da sistemare' : 'Da sistemare prima di partire';
    const name = toBook ? `${toBook} da prenotare` : ahead.length ? `${ahead.length} ${ahead.length === 1 ? 'prenotazione' : 'prenotazioni'}` : 'Tutto a posto';
    // phones: a compact bar like the day's; the list opens on tap
    const head = bar
      ? `<h2 class="dui-h"><button class="dui-toggle" type="button" data-pocketlist data-k="pocketlist" aria-expanded="${this.pocketOpen}" aria-labelledby="dui-pocket-name" aria-describedby="dui-pocket-now">
          <span class="dui-now" id="dui-pocket-now">${nowText}</span><span class="dui-stop" id="dui-pocket-name">${name}</span>
          <span class="dui-caret" aria-hidden="true"></span></button></h2>`
      : `<p class="dui-now">${nowText}</p>`;
    panel.innerHTML = !open ? head : `${head}<ul class="dui-list">${list.map(({ day, stop, past }) => `
      <li class="dui-booking${stop.id === focusId ? ' on' : ''}${past ? ' past' : ''}" data-id="${stop.id}">
        <b>${esc(stop.name)}${past ? ' <em class="dui-tag dui-tag-past">passata</em>' : stop.booking?.confirmed ? ' <em class="dui-tag dui-tag-ok">prenotato ✓</em>' : ''}</b><small>${esc(shortDate(day.date))}, ${stop.time.start}</small>
        ${stop.booking?.notes ? `<p>${withTel(stop.booking.notes)}</p>` : ''}
        <div class="dui-row">
          <a class="dui-btn primary" href="${mapsUrl(stop as MapsPlace, 'walk', false)}" target="_blank" rel="noopener" aria-label="Google Maps: ${esc(stop.name)}, orari e telefono (si apre fuori dal libro)">Google Maps</a>
          ${stop.booking?.url ? `<a class="dui-btn" href="${esc(stop.booking.url)}" target="_blank" rel="noopener" aria-label="Sito di ${esc(stop.name)} (si apre fuori dal libro)">Sito</a>` : ''}
          <button class="dui-btn" type="button" data-open="${stop.id}" data-k="open-${stop.id}">Vai alla tappa</button>
        </div></li>`).join('')}</ul>`;
    panel.querySelectorAll<HTMLButtonElement>('[data-open]').forEach((b) => b.addEventListener('click', () => {
      const hit = list.find((x) => x.stop.id === b.dataset.open);
      if (hit) this.act.openStop(hit.stop);
    }));
    panel.querySelector('[data-pocketlist]')?.addEventListener('click', () => {
      this.pocketOpen = !this.pocketOpen;
      if (!this.pocketOpen) { this.closedAt = performance.now(); this.onPocketClose?.(); }
      this.showPocket();
      if (this.pocketOpen) this.guardOpen(panel);
    });
    if (!focusId) panel.scrollTop = 0;
    if (focusId) panel.querySelector(`[data-id="${focusId}"]`)?.scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' });
    // closing the list from inside it returns focus to its opener, the bar
    if (focusKey) (panel.querySelector<HTMLElement>(`[data-k="${focusKey}"]`) ?? panel.querySelector<HTMLElement>('[data-k="pocketlist"]'))?.focus({ preventScroll: true });
    this.keepFocus('.dui-panel a, .dui-panel button', '.dui-day.prev');
    this.relayout();
  }

  // ── day ───────────────────────────────────────────────────────────
  showDay(day: Day, index: number, selected: Stop | null) {
    const changed = this.day !== day;
    this.setMode('day');
    this.day = day; this.dayIndex = index;
    this.el.querySelector('.dui-hint')!.innerHTML = '';
    if (changed) {
      // wide screens always show everything; on phones an open panel stays open only across a ‹ › step
      this.expanded = this.wide() || (this.expanded && this.keepOpen);
      this.programOpen = !this.wide() && this.programOpen && this.keepOpen;
      ls.set('paperplane:hint-pages', '1');
    }
    this.keepOpen = false;
    this.renderHead();
    this.select(selected ?? this.defaultStop(day), false);
    // the control the user pressed (a map row, a booking) is gone: keep keyboard focus in the timeline
    this.keepFocus('.dui-dot.on');
    this.relayout();
  }

  private defaultStop(day: Day): Stop {
    const n = zoned(this.trip.timezone);
    if (n.date === day.date) return day.stops.find((s) => toMin(s.time.end) > n.minutes) ?? day.stops[day.stops.length - 1];
    return day.stops[0];
  }

  /** Where a stop really happens: its plan B when that is on. */
  private placeOf(s: Stop): MapsPlace { return (this.act.isPlanB(s) && s.planB ? s.planB : s) as MapsPlace; }

  /** How you get to stop i: the previous stop's leg, or an estimate from the base (first stop) or when a plan B moved either end. */
  private legInto(day: Day, i: number): (Leg & { from: string }) | null {
    const s = day.stops[i], prev = day.stops[i - 1];
    const moved = this.act.isPlanB(s) || (!!prev && this.act.isPlanB(prev));
    if (prev && !moved) { const l = prev.legToNext; return l ? { ...l, from: `da ${prev.name}` } : null; }
    if (!prev && s.enRoute) return null;
    const origin = prev ? this.placeOf(prev) : this.trip.base;
    const d = km(origin, this.placeOf(s));
    const mode: TravelMode = d > 2 ? 'drive' : 'walk';
    const minutes = Math.max(3, Math.round(mode === 'drive' ? (d * 1.3 / (d < 8 ? 35 : 70)) * 60 + 5 : (d * 1.3 / 4.5) * 60));
    return { mode, minutes, distanceKm: Math.round(d * 13) / 10, mapsUrl: '', from: prev ? `da ${origin.name}` : 'dalla base' };
  }

  refreshWeather() { if (this.mode === 'day') this.renderHead(); else if (this.mode === 'endpaper') this.showMap(); }

  private renderHead() {
    const d = this.day;
    if (!d) return;
    this.el.querySelector('.dui-kicker')!.textContent = `${shortDate(d.date).toUpperCase()} — GIORNO ${this.dayIndex + 1} DI ${this.trip.days.length}`;
    this.el.querySelector('.dui-title')!.textContent = d.title;
    const w = this.act.weatherFor(d.date);
    const age = this.act.weatherAgeH();
    const anyDrive = d.stops.some((_, i) => (this.legInto(d, i)?.mode ?? 'walk') !== 'walk');
    const wet = d.stops.find((s) => !s.indoor && !this.act.isPlanB(s) && (this.act.rainAt(s) ?? 0) >= 60);
    const stale = !!w && w.kind === 'forecast' && age != null && age > 6;
    this.el.querySelector('.dui-pills')!.innerHTML = [
      w ? `<span class="dui-chip" title="${w.kind === 'climate' ? 'Medie del periodo' : stale ? 'Previsioni non aggiornate' : 'Previsioni'}">${w.kind === 'climate' || (age ?? 0) > 48 ? '≈ ' : ''}${deg(w.min)} / ${deg(w.max)}${stale ? ` · agg. ${age! >= 24 ? 'ieri' : `${Math.round(age!)} h fa`}` : ''}</span>` : '',
      `<span class="dui-chip">${d.stops.length} tappe</span>`,
      `<span class="dui-chip">${anyDrive ? 'in auto e a piedi' : 'a piedi'}</span>`,
      wet ? `<button class="dui-pill dui-rainpill" type="button" data-wet="${wet.id}">Pioggia alle ${wet.time.start}${wet.planB ? ': piano B' : ''}</button>` : '',
    ].join('');
    this.el.querySelector<HTMLButtonElement>('[data-wet]')?.addEventListener('click', () => this.act.select(wet!));
    this.paintToday();
    const prev = this.el.querySelector<HTMLButtonElement>('.prev')!, next = this.el.querySelector<HTMLButtonElement>('.next')!;
    prev.setAttribute('aria-label', this.dayIndex === 0 ? 'Torna alla mappa' : 'Giorno precedente');
    const last = this.dayIndex === this.trip.days.length - 1;
    next.setAttribute('aria-label', last ? 'Vai alle prenotazioni' : 'Giorno successivo');
    next.classList.toggle('to-pocket', last);
    next.textContent = last ? 'Prenotazioni ›' : '›';
  }

  /** Build the dots once per day; later selections only toggle classes, so keyboard focus survives. */
  private buildDots(d: Day) {
    const dots = this.el.querySelector('.dui-dots')!;
    dots.innerHTML = d.stops.map((s, j) => {
      const left = d.stops.length === 1 ? 50 : (j / (d.stops.length - 1)) * 100;
      return `<button type="button" class="dui-dot${s.planB ? ' has-b' : ''}" style="left:${left}%" aria-label="${s.time.start} ${esc(s.name)}${s.planB ? ', con piano B' : ''}" data-i="${j}"><span class="dui-dot-t" aria-hidden="true">${s.time.start}</span></button>`;
    }).join('');
    dots.querySelectorAll<HTMLButtonElement>('.dui-dot').forEach((b) => {
      b.addEventListener('click', (e) => {
        const s = d.stops[+b.dataset.i!];
        this.act.select(s);
        if (s.planB && (e as MouseEvent).detail !== 0 && this.isDoubleTap(`dot-${s.id}`)) this.flipPlanB(s);
      });
      b.addEventListener('keydown', (e) => {
        const i = +b.dataset.i!, n = d.stops.length;
        const to = e.key === 'ArrowRight' ? Math.min(n - 1, i + 1) : e.key === 'ArrowLeft' ? Math.max(0, i - 1) : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : -1;
        if (to < 0) return;
        e.preventDefault(); e.stopPropagation();
        this.act.select(d.stops[to]);
        dots.querySelector<HTMLButtonElement>(`[data-i="${to}"]`)?.focus();
      });
    });
    this.dotsFor = d;
  }

  select(stop: Stop, announce = true) {
    const d = this.day;
    if (!d) return;
    if (this.stop !== stop) { clearTimeout(this.barTimer); this.barTimer = 0; }
    this.stop = stop;
    if (this.dotsFor !== d) this.buildDots(d);
    const i = d.stops.indexOf(stop);
    const n = zoned(this.trip.timezone);
    const isToday = n.date === d.date;
    this.el.querySelectorAll<HTMLButtonElement>('.dui-dot').forEach((b, j) => {
      const sj = d.stops[j], onB = !!sj.planB && this.act.isPlanB(sj);
      b.setAttribute('aria-label', `${sj.time.start} ${this.placeOf(sj).name}${sj.planB ? (onB ? ', piano B attivo' : ', con piano B') : ''}`);
      b.classList.toggle('b-on', onB);
      b.classList.toggle('on', j === i);
      b.setAttribute('aria-current', String(j === i));
      b.tabIndex = j === i ? 0 : -1; // roving tab stop: arrows move inside the timeline
      b.classList.toggle('past', isToday && n.minutes >= toMin(d.stops[j].time.end));
    });
    // progress follows the clock on the day itself, nothing on other days
    let fill = 0;
    if (isToday && d.stops.length > 1) {
      const k = d.stops.findIndex((s) => toMin(s.time.end) > n.minutes);
      fill = k < 0 ? 100 : (k / (d.stops.length - 1)) * 100;
    }
    (this.el.querySelector('.dui-fill') as HTMLElement).style.width = `${fill}%`;
    if (announce) this.announce(`${stop.name}, ${stop.time.start}–${stop.time.end}`);
    this.renderPanel();
  }

  /** now: where the stop stands in time · leave: how and when to set off · short: the leave hint for the compact bar */
  private status(stop: Stop): { now: string; leave: string; late?: boolean; short?: string } {
    const d = this.day!;
    const n = zoned(this.trip.timezone);
    const i = d.stops.indexOf(stop);
    const into = this.legInto(d, i);
    const a = toMin(stop.time.start), b = toMin(stop.time.end);
    const how = into ? `${dur(into.minutes)} ${MODE[into.mode]}${this.expanded ? ` ${into.from}` : ''}` : '';
    if (n.date === d.date) {
      const lastEnd = toMin(d.stops[d.stops.length - 1].time.end);
      if (n.minutes >= lastEnd) {
        const tomorrow = this.trip.days[this.dayIndex + 1];
        return { now: 'Fatto', leave: `Giornata finita.${tomorrow ? ` Domani alle ${tomorrow.stops[0].time.start}: ${tomorrow.stops[0].name}.` : ' Buon rientro!'}` };
      }
      if (n.minutes >= a && n.minutes < b) return { now: `In corso · ancora ${dur(b - n.minutes)}`, leave: '' };
      if (n.minutes < a) {
        const leaveAt = a - (into?.minutes ?? 0);
        const late = n.minutes > leaveAt;
        return {
          late: !!into && late,
          short: into ? (late ? 'In ritardo' : `Parti alle ${fmtMin(leaveAt)}`) : undefined,
          now: `Tra ${dur(a - n.minutes)}`,
          leave: into ? (late ? `Sei in ritardo di ${dur(n.minutes - leaveAt)} · ${how}` : `Partire alle ${fmtMin(leaveAt)} · ${how}`) : '',
        };
      }
      return { now: 'Fatto', leave: '' };
    }
    return { now: `${stop.time.start}–${stop.time.end}`, leave: how ? `Si arriva in ${how}` : '' };
  }

  /** Update only the time-dependent bits (called every minute during the trip): no re-render, no focus loss. */
  refreshStatus() {
    if (this.mode !== 'day' || !this.stop) return;
    this.paintProgramClock();
    if (this.programOpen) {
      const d = this.day!, n = zoned(this.trip.timezone);
      if (n.date === d.date) this.el.querySelectorAll<HTMLButtonElement>('.dui-dot').forEach((b, j) => b.classList.toggle('past', n.minutes >= toMin(d.stops[j].time.end)));
      return;
    }
    const st = this.status(this.stop);
    // replace the line's contents, not the element, so a finger or keyboard focus on the bar is not lost
    const now = this.el.querySelector('.dui-panel .dui-now'), leave = this.el.querySelector('.dui-leave');
    if (now) now.innerHTML = this.nowLine(this.stop, st, !this.wide() && !this.expanded);
    if (leave) { leave.textContent = st.leave; leave.classList.toggle('late', !!st.late); }
    const d = this.day!, n = zoned(this.trip.timezone);
    if (n.date === d.date) this.el.querySelectorAll<HTMLButtonElement>('.dui-dot').forEach((b, j) => b.classList.toggle('past', n.minutes >= toMin(d.stops[j].time.end)));
  }

  private renderPanel() {
    const s = this.stop, d = this.day;
    const panel = this.el.querySelector('.dui-panel') as HTMLElement;
    if (!s || !d || this.mode !== 'day') return;
    // remember focus so re-rendering doesn't drop keyboard users on <body>
    const focusKey = (document.activeElement as HTMLElement | null)?.closest?.('.dui-panel [data-k]')?.getAttribute('data-k') ?? null;
    if (this.programOpen && !this.wide()) { this.renderProgram(panel, d, focusKey); return; }
    panel.classList.remove('prog'); this.programFor = null;
    const planB = this.act.isPlanB(s) && s.planB;
    const place = (planB ? s.planB! : s) as MapsPlace;
    const idx = d.stops.indexOf(s);
    const leg = s.legToNext, next = d.stops[idx + 1];
    const into = this.legInto(d, idx);
    const rain = !s.indoor ? this.act.rainAt(s) : null;
    const wet = rain != null && rain >= 60;
    const st = this.status(s);
    const navigate = zoned(this.trip.timezone).date === d.date; // on the day: directions; before: the place card (hours, phone)
    panel.classList.toggle('open', this.expanded);
    this.el.dataset.open = String(this.expanded);
    // phones: a compact bar (time + name) that opens on tap, so the book gets the screen; wide screens show everything
    const bar = !this.wide();
    const nowLine = this.nowLine(s, st, bar && !this.expanded);
    // the button is named by the stop alone (the status changes every minute and is only its description)
    const head = bar
      ? `<h2 class="dui-h"><button class="dui-toggle" type="button" data-toggle data-k="toggle" aria-expanded="${this.expanded}" aria-labelledby="dui-stop-name" aria-describedby="dui-stop-now">
          <span class="dui-now" id="dui-stop-now">${nowLine}</span><span class="dui-stop" id="dui-stop-name">${esc(place.name)}</span>
          <span class="dui-caret" aria-hidden="true"></span></button></h2>`
      : `<p class="dui-now">${nowLine}</p><h2 class="dui-stop">${esc(place.name)}</h2>`;
    panel.classList.toggle('bar', bar && !this.expanded);
    if (!this.expanded) panel.classList.remove('just-opened');
    this.el.classList.toggle('phone', bar);
    panel.innerHTML = bar && !this.expanded ? `<div class="dui-hrow">${head}${PROGRAM_BTN}</div>` : `${head}
      ${st.leave ? `<p class="dui-leave${st.late ? ' late' : ''}">${esc(st.leave)}</p>` : ''}
      <p class="dui-sub">${esc(planB ? s.planB!.summary : s.summary)}</p>
      ${this.expanded ? `<div class="dui-more">
        ${!planB && s.details ? `<p>${withTel(s.details)}</p>` : ''}
        ${s.booking?.notes ? `<p class="dui-note">${withTel(s.booking.notes)}</p>` : ''}
        ${into?.note ? `<p>Per arrivare: ${esc(into.note)}.</p>` : ''}
        ${leg && next && !planB ? `<p>Poi ${dur(leg.minutes)} ${MODE[leg.mode]} verso ${esc(next.name)}${leg.note ? `: ${esc(leg.note)}` : ''}.</p>` : ''}
        ${d.tips?.length ? `<h3>Consigli del giorno</h3><ul>${d.tips.map((t) => `<li>${withTel(t)}</li>`).join('')}</ul>` : ''}
        ${this.wide() ? `<h3>Programma del giorno</h3>${this.programList(d)}` : ''}
        <p><a class="dui-link" href="${this.dayRoute(d)}" target="_blank" rel="noopener" data-k="route">Tutto il percorso del giorno su Google Maps</a></p>
      </div>` : ''}
      <div class="dui-row">
        <a class="dui-btn primary" data-k="maps" href="${mapsUrl(place, into?.mode ?? 'walk', navigate)}" target="_blank" rel="noopener" aria-label="Google Maps, ${navigate ? 'indicazioni per' : 'scheda di'} ${esc(place.name)} (si apre fuori dal libro)">Google Maps</a>

        ${s.planB ? `<button class="dui-btn${wet && !planB ? ' suggest' : ''}" type="button" data-planb data-k="planb" aria-pressed="${!!planB}">Piano B</button>` : ''}
        ${!planB && s.booking?.url ? `<a class="dui-btn" data-k="book" href="${esc(s.booking.url)}" target="_blank" rel="noopener" aria-label="Prenota ${esc(s.name)} (sito esterno)">Prenota</a>` : ''}
        ${bar ? `<button class="dui-btn dui-close" type="button" data-toggle data-k="close" aria-label="Chiudi i dettagli"><span class="dui-caret" aria-hidden="true"></span></button>` : ''}
      </div>`;
    panel.querySelectorAll<HTMLElement>('[data-toggle]').forEach((b) => b.addEventListener('click', (e) => {
      const toggle = () => { this.expanded = !this.expanded; this.programOpen = false; if (!this.expanded) this.closedAt = performance.now(); this.renderPanel(); this.relayout(); if (this.expanded) this.guardOpen(panel); };
      // the compact bar of a stop with a plan B: a double tap shows the plan B instead of opening the details
      // (keyboard activation, detail 0, opens at once; the plan B button is in the open panel)
      if (bar && !this.expanded && s.planB && b.dataset.k === 'toggle' && (e as MouseEvent).detail !== 0) {
        if (performance.now() - this.flippedAt < DOUBLE_TAP_MS) return;
        if (this.barTimer) { clearTimeout(this.barTimer); this.barTimer = 0; this.flippedAt = performance.now(); this.flipPlanB(s); return; }
        const armed = s;
        this.barTimer = window.setTimeout(() => { this.barTimer = 0; if (this.mode === 'day' && this.stop === armed && !this.sheetOpen) toggle(); }, DOUBLE_TAP_MS);
        return;
      }
      toggle();
    }));
    panel.querySelector('[data-planb]')?.addEventListener('click', () => this.flipPlanB(s));
    panel.querySelector('[data-program]')?.addEventListener('click', () => this.setProgram(true));
    panel.querySelectorAll<HTMLButtonElement>('[data-stop]').forEach((b) => b.addEventListener('click', () => this.act.select(d.stops[+b.dataset.stop!])));
    this.paintProgramClock();
    // a new stop (or day) starts at the top of the open panel; plan B and minute refreshes keep the scroll
    if (this.renderedStop !== s.id) { panel.scrollTop = 0; this.renderedStop = s.id; }
    // keep keyboard focus: the same control if it still exists, else the bar that reopens what just closed
    if (focusKey) (panel.querySelector<HTMLElement>(`[data-k="${focusKey}"]`) ?? panel.querySelector<HTMLElement>('[data-k="toggle"], [data-k="maps"]'))?.focus({ preventScroll: true });
    this.syncPanelHeight();
  }

  private setProgram(open: boolean) {
    clearTimeout(this.barTimer); this.barTimer = 0;
    this.programOpen = open; this.expanded = false;
    if (!open) this.closedAt = performance.now();
    this.renderPanel(); this.relayout();
    if (open) this.guardOpen(this.el.querySelector<HTMLElement>('.dui-panel')!);
  }

  /** Phones: the whole day over the book, the way back pinned on top like the stop's sheet. */
  private renderProgram(panel: HTMLElement, d: Day, focusKey: string | null) {
    panel.classList.add('open', 'prog'); panel.classList.remove('bar');
    this.el.dataset.open = 'true';
    this.el.classList.add('phone');
    const fresh = this.programFor !== d;
    panel.innerHTML = `<h2 class="dui-h"><button class="dui-toggle" type="button" data-program data-k="program" aria-expanded="true" aria-labelledby="dui-prog-name" aria-describedby="dui-prog-now">
        <span class="dui-now" id="dui-prog-now">${esc(shortDate(d.date))} · ${d.stops.length} tappe</span><span class="dui-stop" id="dui-prog-name">Programma del giorno</span>
        <span class="dui-caret" aria-hidden="true"></span></button></h2>
      ${this.programList(d)}
      ${d.tips?.length ? `<div class="dui-more"><h3>Consigli del giorno</h3><ul>${d.tips.map((t) => `<li>${withTel(t)}</li>`).join('')}</ul></div>` : ''}
      <div class="dui-row">
        <a class="dui-btn primary" data-k="route" href="${this.dayRoute(d)}" target="_blank" rel="noopener" aria-label="Tutto il percorso del giorno su Google Maps (si apre fuori dal libro)">Percorso su Google Maps</a>
        <button class="dui-btn dui-close" type="button" data-program data-k="close" aria-label="Chiudi il programma"><span class="dui-caret" aria-hidden="true"></span></button>
      </div>`;
    panel.querySelectorAll('[data-program]').forEach((b) => b.addEventListener('click', () => this.setProgram(false)));
    // a stop in the list: close the programme and show that stop in the book and in the bar
    panel.querySelectorAll<HTMLButtonElement>('[data-stop]').forEach((b) => b.addEventListener('click', () => {
      this.programOpen = false; this.closedAt = performance.now();
      this.act.select(d.stops[+b.dataset.stop!]);
      this.relayout();
    }));
    this.paintProgramClock();
    if (fresh) { panel.scrollTop = 0; this.programFor = d; }
    panel.querySelector('.dui-pstop.on')?.scrollIntoView({ block: 'nearest' });
    if (focusKey) (panel.querySelector<HTMLElement>(`[data-k="${focusKey}"]`) ?? panel.querySelector<HTMLElement>('[data-k="program"]'))?.focus({ preventScroll: true });
    this.syncPanelHeight();
  }

  /** The day as a list: times, place (plan B aware), bookings, then how long to the next stop and any free time before it. */
  private programList(d: Day) {
    return `<ul class="dui-prog" role="list">${d.stops.map((x, j) => {
      const onB = !!x.planB && this.act.isPlanB(x);
      const p = onB ? x.planB! : x;
      const tags = onB ? '<em class="dui-tag dui-tag-b">piano B</em>'
        : x.booking?.confirmed ? '<em class="dui-tag dui-tag-ok">prenotato ✓</em>' : toDo(x) ? '<em class="dui-tag">da prenotare</em>' : '';
      const alt = onB ? `<small class="dui-palt">Invece di ${esc(x.name)}</small>` : x.planB ? `<small class="dui-palt">Piano B: ${esc(x.planB.name)}</small>` : '';
      const row = `<li class="dui-pstop${x === this.stop ? ' on' : ''}" data-j="${j}"><button type="button" class="dui-prow" data-stop="${j}" data-k="pstop-${j}">
        <span class="dui-ptime">${x.time.start}<small>${x.time.end}</small></span>
        <span class="dui-ptext"><b>${esc(p.name)}</b>${tags ? `<span class="dui-ptags">${tags}</span>` : ''}<small class="dui-psum">${esc(p.summary)}</small>${alt}</span></button></li>`;
      const next = d.stops[j + 1];
      if (!next) return row;
      const into = this.legInto(d, j + 1);
      const free = toMin(next.time.start) - (into?.minutes ?? 0) - toMin(x.time.end);
      const bits = [into ? `${dur(into.minutes)} ${MODE[into.mode]}` : '', free >= 30 ? `pausa di ${dur(free)}` : ''].filter(Boolean);
      const note = into?.note ? `<span class="dui-pnote">${esc(into.note)}</span>` : '';
      return row + (bits.length || note ? `<li class="dui-pleg">${bits.join(' · ')}${note}</li>` : '');
    }).join('')}</ul>`;
  }

  /** On the day itself: stops already over fade, the one under way stands out (also refreshed every minute). */
  private paintProgramClock() {
    const d = this.day;
    if (!d) return;
    const n = zoned(this.trip.timezone), today = n.date === d.date;
    this.el.querySelectorAll<HTMLElement>('.dui-pstop').forEach((li) => {
      const x = d.stops[+li.dataset.j!];
      if (!x) return;
      const past = today && n.minutes >= toMin(x.time.end), now = today && !past && n.minutes >= toMin(x.time.start);
      li.classList.toggle('past', past); li.classList.toggle('now', now);
      const b = li.querySelector('button');
      if (now) b?.setAttribute('aria-current', 'time'); else b?.removeAttribute('aria-current');
    });
  }

  /** The status line: flags, time, rain; in the compact bar the leave hint goes first, so a narrow screen trims the rest. */
  private nowLine(s: Stop, st: ReturnType<DayUI['status']>, compact: boolean) {
    const planB = this.act.isPlanB(s) && s.planB;
    const toBook = !planB && toDo(s);
    const rain = !s.indoor ? this.act.rainAt(s) : null;
    const wet = rain != null && rain >= 60;
    const hint = compact && st.short ? `<span class="dui-short${st.late ? ' late' : ''}">${esc(st.short)}</span> · ` : '';
    return `${hint}${planB ? 'Piano B · ' : ''}${toBook ? '<span class="dui-flag">Da prenotare</span> · ' : ''}<span class="dui-st">${esc(st.now)}</span>${wet && !planB ? ` · <span class="dui-rain">pioggia ${Math.round(rain!)}%</span>` : ''}`;
  }

  /** Swap a stop between plan A and plan B (book model, panel, header) and confirm it. Also used by a double tap on its model. */
  flipPlanB(stop: Stop) {
    if (!stop.planB) return;
    const on = this.act.togglePlanB(stop);
    this.announce(on ? `Piano B: ${stop.planB.name}` : `Piano A: ${stop.name}`);
    if (this.mode !== 'day') return;
    if (this.stop !== stop) { this.select(stop, false); } else this.renderPanel();
    this.renderHead();
    const panel = this.el.querySelector<HTMLElement>('.dui-panel')!;
    panel.classList.remove('flip'); void panel.offsetWidth; panel.classList.add('flip');
    clearTimeout(this.flipTimer); this.flipTimer = window.setTimeout(() => panel.classList.remove('flip'), 540);
  }

  /** True for a moment after a sheet closed: the second tap of a double tap must not land on the book. */
  get justClosed() { return performance.now() - this.closedAt < DOUBLE_TAP_MS; }

  /** True when the same target was tapped twice within a short interval. */
  private isDoubleTap(key: string) {
    const t = performance.now();
    const dbl = this.lastTap.key === key && t - this.lastTap.t < DOUBLE_TAP_MS;
    this.lastTap = dbl ? { key: '', t: 0 } : { key, t };
    return dbl;
  }

  /** Just after a sheet opens, its controls ignore taps for a moment: a quick second tap where the bar was must not fire them. */
  private guardTimer = 0;
  private guardOpen(panel: HTMLElement) {
    panel.classList.add('just-opened');
    clearTimeout(this.guardTimer);
    this.guardTimer = window.setTimeout(() => panel.classList.remove('just-opened'), 450);
  }

  /** The whole day as one Google Maps route (stops as waypoints). */
  private dayRoute(d: Day) {
    const pts = d.stops.map((s) => `${s.lat},${s.lng}`);
    const drive = d.stops.some((s) => s.legToNext && s.legToNext.mode !== 'walk');
    const way = pts.slice(1, -1).join('|');
    return `https://www.google.com/maps/dir/?api=1&origin=${pts[0]}&destination=${pts[pts.length - 1]}${way ? `&waypoints=${encodeURIComponent(way)}` : ''}&travelmode=${drive ? 'driving' : 'walking'}`;
  }

  refreshPanel() { this.renderPanel(); }
}
