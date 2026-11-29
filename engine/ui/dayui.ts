// Diorama UI: everything you read lives here, the book is the scene.
//   header   date, title, info chips (weather, stops, transport, rain); top row: Oggi/Mappa + sound
//   timeline the day's stops as dots with times, ‹ › to change day
//   panel    day: the selected stop (when, when to leave, what, Google Maps, plan B, details)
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
  private dotsFor: Day | null = null;
  private collapsedBottom = 0;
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
    this.el.querySelector('.prev')!.addEventListener('click', () => this.act.stepDay(-1));
    this.el.querySelector('.next')!.addEventListener('click', () => this.act.stepDay(1));
    const snd = this.el.querySelector<HTMLButtonElement>('.dui-sound')!;
    const paintSound = () => { const on = this.act.soundOn(); snd.innerHTML = `<span aria-hidden="true">${on ? '🔊' : '🔇'}</span><span class="dui-sound-t" aria-hidden="true"> Suoni</span>`; snd.setAttribute('aria-label', 'Suoni'); snd.setAttribute('aria-pressed', String(on)); };
    snd.addEventListener('click', () => { this.act.toggleSound(); paintSound(); });
    paintSound();
    addEventListener('resize', () => { this.collapsedBottom = 0; this.relayout(); });
    addEventListener('keydown', (e) => { if (e.key === 'Escape' && this.expanded && !this.wide()) { this.expanded = false; this.renderPanel(); this.relayout(); } });
  }

  get current(): Stop | null { return this.stop; }

  /** Wide screens and landscape phones use a side panel. */
  private wide() { return innerWidth >= 900 || (innerWidth > innerHeight && innerHeight < 520); }

  /** Pixels covered by UI; the camera frames the book in what is left. Expanding the panel does not re-frame. */
  insets() {
    const h = innerHeight, w = innerWidth;
    const head = this.el.querySelector('.dui-head')!.getBoundingClientRect();
    const panel = this.el.querySelector('.dui-panel')!.getBoundingClientRect();
    const tl = this.el.querySelector('.dui-tl')!.getBoundingClientRect();
    if (this.mode === 'cover') return { top: 40, bottom: 130, right: 0 };
    if (this.wide()) return { top: Math.round(head.bottom + 8), bottom: this.mode === 'day' ? Math.round(h - tl.top + 8) : 24, right: Math.round(w - panel.left + 16) };
    if (this.mode === 'day') {
      if (!this.expanded || !this.collapsedBottom) this.collapsedBottom = Math.round(h - tl.top + 6);
      return { top: Math.round(head.bottom + 6), bottom: this.collapsedBottom, right: 0 };
    }
    const lowest = this.mode === 'pocket' && tl.height ? Math.min(tl.top, panel.top) : panel.top;
    return { top: Math.round(head.bottom + 6), bottom: Math.round(h - lowest + 6), right: 0 };
  }

  private setMode(m: Mode) {
    if (this.mode !== m) { this.el.classList.remove('enter'); void this.el.offsetWidth; this.el.classList.add('enter'); }
    this.mode = m; this.el.dataset.mode = m;
    this.el.querySelector<HTMLElement>('.dui-head')!.inert = m === 'cover';
    if (m !== 'day') { this.el.dataset.open = 'false'; this.dotsFor = null; }
  }

  /** Re-frame the book now and once the panel's size transition has settled. */
  private relayout() {
    this.syncPanelHeight();
    this.onLayout?.();
    setTimeout(() => { this.syncPanelHeight(); this.onLayout?.(); }, 460);
  }

  /** The timeline rides just above the panel, whatever its height. */
  private syncPanelHeight() {
    const panel = this.el.querySelector<HTMLElement>('.dui-panel')!;
    this.el.style.setProperty('--panel-h', `${panel.offsetHeight}px`);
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
    return this.trip.days.flatMap((d) => d.stops.filter((s) => (s.booking?.required || s.booking?.url) && ahead(d, s)).map((s) => ({ day: d, stop: s })));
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
    const toBook = this.bookings().filter((b) => b.stop.booking?.required).length;
    this.el.querySelector('.dui-pills')!.innerHTML = `<span class="dui-chip">${this.trip.days.length} giorni</span><span class="dui-chip">${this.trip.days.reduce((n, d) => n + d.stops.length, 0)} tappe</span>${toBook ? `<button class="dui-pill" type="button" data-pocket>${toBook} da prenotare</button>` : ''}`;
    this.el.querySelector('[data-pocket]')?.addEventListener('click', () => this.act.goDay(this.trip.days.length));
    this.paintToday();
    this.el.querySelector('.dui-hint')!.innerHTML = '';
    const firstTime = !ls.get('paperplane:hint-pages');
    const panel = this.el.querySelector('.dui-panel') as HTMLElement;
    panel.classList.remove('open');
    panel.innerHTML = `<p class="dui-now">Scegli un giorno</p>
      ${firstTime ? `<p class="dui-tip">Puoi anche trascinare il libro: giù per andare avanti, su per tornare indietro.</p>` : ''}
      <ol class="dui-list">${this.trip.days.map((d, i) => {
        const w = this.act.weatherFor(d.date);
        const isToday = i === ti;
        return `<li><button type="button" class="dui-row-btn${isToday ? ' on' : ''}" data-day="${i}">
          <span class="dui-num" style="background:${DAY_COLORS[i % DAY_COLORS.length]}">${i + 1}</span>
          <span class="dui-row-text"><b>${esc(d.title)}${isToday ? ' <em class="dui-tag">oggi</em>' : ''}</b><small>${esc(shortDate(d.date))} · ${d.stops.length} tappe${w ? ` · ${deg(w.min)} / ${deg(w.max)}` : ''}</small></span>
          <span class="dui-chev" aria-hidden="true">›</span></button></li>`;
      }).join('')}
      <li><button type="button" class="dui-row-btn" data-day="${this.trip.days.length}">
        <span class="dui-num dui-num-pocket" aria-hidden="true">✓</span>
        <span class="dui-row-text"><b>Prenotazioni</b><small>${toBook ? `${toBook} da prenotare${this.travelling() ? '' : ' prima di partire'}` : 'Niente da prenotare'}</small></span>
        <span class="dui-chev" aria-hidden="true">›</span></button></li></ol>`;
    panel.querySelectorAll<HTMLButtonElement>('[data-day]').forEach((b) => b.addEventListener('click', () => this.act.goDay(+b.dataset.day!)));
    this.keepFocus('.dui-panel [data-day]');
    this.relayout();
  }

  // ── pocket ────────────────────────────────────────────────────────
  showPocket(focusId: string | null = null) {
    this.setMode('pocket'); this.day = null; this.dayIndex = this.trip.days.length;
    const list = this.bookings();
    const toBook = list.filter((b) => b.stop.booking?.required).length;
    this.el.querySelector('.dui-kicker')!.textContent = 'IN TASCA';
    this.el.querySelector('.dui-title')!.textContent = 'Prenotazioni';
    this.el.querySelector('.dui-pills')!.innerHTML = toBook ? `<span class="dui-chip">${toBook} da prenotare</span>` : '';
    this.paintToday();
    this.el.querySelector('.dui-hint')!.innerHTML = '';
    this.el.querySelector<HTMLButtonElement>('.prev')!.setAttribute('aria-label', `Torna al giorno ${this.trip.days.length}`);
    const panel = this.el.querySelector('.dui-panel') as HTMLElement;
    panel.classList.add('open');
    panel.innerHTML = `<p class="dui-now">${!list.length ? 'Niente da sistemare' : this.travelling() ? 'Ancora da sistemare' : 'Da sistemare prima di partire'}</p><ul class="dui-list">${list.map(({ day, stop }) => `
      <li class="dui-booking${stop.id === focusId ? ' on' : ''}" data-id="${stop.id}">
        <b>${esc(stop.name)}</b><small>${esc(shortDate(day.date))}, ${stop.time.start}</small>
        ${stop.booking?.notes ? `<p>${withTel(stop.booking.notes)}</p>` : ''}
        <div class="dui-row">
          <a class="dui-btn primary" href="${mapsUrl(stop as MapsPlace, 'walk', false)}" target="_blank" rel="noopener" aria-label="Google Maps: ${esc(stop.name)}, orari e telefono (si apre fuori dal libro)">Google Maps</a>
          ${stop.booking?.url ? `<a class="dui-btn" href="${esc(stop.booking.url)}" target="_blank" rel="noopener" aria-label="Sito di ${esc(stop.name)} (si apre fuori dal libro)">Sito</a>` : ''}
          <button class="dui-btn" type="button" data-open="${stop.id}">Vai alla tappa</button>
        </div></li>`).join('')}</ul>`;
    panel.querySelectorAll<HTMLButtonElement>('[data-open]').forEach((b) => b.addEventListener('click', () => {
      const hit = list.find((x) => x.stop.id === b.dataset.open);
      if (hit) this.act.openStop(hit.stop);
    }));
    if (focusId) panel.querySelector(`[data-id="${focusId}"]`)?.scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' });
    this.keepFocus('.dui-panel a, .dui-panel button', '.dui-day.prev');
    this.relayout();
  }

  // ── day ───────────────────────────────────────────────────────────
  showDay(day: Day, index: number, selected: Stop | null) {
    const changed = this.day !== day;
    this.setMode('day');
    this.day = day; this.dayIndex = index;
    this.el.querySelector('.dui-hint')!.innerHTML = '';
    if (changed) { if (this.wide()) this.expanded = true; ls.set('paperplane:hint-pages', '1'); }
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
      b.addEventListener('click', () => this.act.select(d.stops[+b.dataset.i!]));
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
    this.stop = stop;
    if (this.dotsFor !== d) this.buildDots(d);
    const i = d.stops.indexOf(stop);
    const n = zoned(this.trip.timezone);
    const isToday = n.date === d.date;
    this.el.querySelectorAll<HTMLButtonElement>('.dui-dot').forEach((b, j) => {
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

  private status(stop: Stop): { now: string; leave: string; late?: boolean } {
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
    const st = this.status(this.stop);
    const now = this.el.querySelector('.dui-now .dui-st'), leave = this.el.querySelector('.dui-leave');
    if (now) now.textContent = st.now;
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
    const planB = this.act.isPlanB(s) && s.planB;
    const place = (planB ? s.planB! : s) as MapsPlace;
    const idx = d.stops.indexOf(s);
    const leg = s.legToNext, next = d.stops[idx + 1];
    const into = this.legInto(d, idx);
    const rain = !s.indoor ? this.act.rainAt(s) : null;
    const wet = rain != null && rain >= 60;
    const st = this.status(s);
    const toBook = !planB && s.booking?.required;
    const navigate = zoned(this.trip.timezone).date === d.date; // on the day: directions; before: the place card (hours, phone)
    panel.classList.toggle('open', this.expanded);
    this.el.dataset.open = String(this.expanded);
    panel.innerHTML = `
      <p class="dui-now">${planB ? 'Piano B · ' : ''}${toBook ? '<span class="dui-flag">Da prenotare</span> · ' : ''}<span class="dui-st">${esc(st.now)}</span>${wet && !planB ? ` · <span class="dui-rain">pioggia ${Math.round(rain!)}%</span>` : ''}</p>
      <h2 class="dui-stop">${esc(place.name)}</h2>
      ${st.leave ? `<p class="dui-leave${st.late ? ' late' : ''}">${esc(st.leave)}</p>` : ''}
      <p class="dui-sub">${esc(planB ? s.planB!.summary : s.summary)}</p>
      ${this.expanded ? `<div class="dui-more">
        ${!planB && s.details ? `<p>${withTel(s.details)}</p>` : ''}
        ${s.booking?.notes ? `<p class="dui-note">${withTel(s.booking.notes)}</p>` : ''}
        ${into?.note ? `<p>Per arrivare: ${esc(into.note)}.</p>` : ''}
        ${leg && next && !planB ? `<p>Poi ${dur(leg.minutes)} ${MODE[leg.mode]} verso ${esc(next.name)}${leg.note ? `: ${esc(leg.note)}` : ''}.</p>` : ''}
        ${d.tips?.length ? `<h3>Consigli del giorno</h3><ul>${d.tips.map((t) => `<li>${withTel(t)}</li>`).join('')}</ul>` : ''}
        ${this.wide() ? `<h3>Tappe del giorno</h3><ol class="dui-list">${d.stops.map((x, j) => `<li><button type="button" class="dui-row-btn${x === s ? ' on' : ''}" data-stop="${j}" data-k="stop-${j}"><span class="dui-row-text"><b>${esc(x.name)}</b><small>${x.time.start}–${x.time.end}</small></span></button></li>`).join('')}</ol>` : ''}
        <p><a class="dui-link" href="${this.dayRoute(d)}" target="_blank" rel="noopener" data-k="route">Tutto il percorso del giorno su Google Maps</a></p>
      </div>` : ''}
      <div class="dui-row">
        <a class="dui-btn primary" data-k="maps" href="${mapsUrl(place, into?.mode ?? 'walk', navigate)}" target="_blank" rel="noopener" aria-label="Google Maps, ${navigate ? 'indicazioni per' : 'scheda di'} ${esc(place.name)} (si apre fuori dal libro)">Google Maps</a>
        ${this.wide() ? '' : `<button class="dui-btn" type="button" data-more data-k="more" aria-expanded="${this.expanded}">${this.expanded ? 'Chiudi' : 'Dettagli'}</button>`}
        ${s.planB ? `<button class="dui-btn${wet && !planB ? ' suggest' : ''}" type="button" data-planb data-k="planb" aria-pressed="${!!planB}">Piano B</button>` : ''}
        ${!planB && s.booking?.url ? `<a class="dui-btn" data-k="book" href="${esc(s.booking.url)}" target="_blank" rel="noopener" aria-label="Prenota ${esc(s.name)} (sito esterno)">Prenota</a>` : ''}
      </div>`;
    panel.querySelector('[data-more]')?.addEventListener('click', () => { this.expanded = !this.expanded; this.renderPanel(); this.relayout(); });
    panel.querySelector('[data-planb]')?.addEventListener('click', () => { const on = this.act.togglePlanB(s); this.announce(on ? `Piano B: ${s.planB!.name}` : `Piano A: ${s.name}`); this.renderHead(); this.renderPanel(); });
    panel.querySelectorAll<HTMLButtonElement>('[data-stop]').forEach((b) => b.addEventListener('click', () => this.act.select(d.stops[+b.dataset.stop!])));
    if (focusKey) panel.querySelector<HTMLElement>(`[data-k="${focusKey}"]`)?.focus({ preventScroll: true });
    this.syncPanelHeight();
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
