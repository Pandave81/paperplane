// Minimal HTML overlay: the "Oggi" ribbon, the travel banner, the detail
// actions, the booking card, and a first-use hint. Everything else is paper.
import type { Stop, Trip } from '../types.ts';

export type TravelMode = 'walk' | 'drive' | 'transit' | 'taxi';
const GMODE: Record<TravelMode, string> = { walk: 'walking', drive: 'driving', transit: 'transit', taxi: 'driving' };

/**
 * Google Maps on every platform (the app opens it when installed, the website otherwise).
 * `navigate` → directions from where you are; otherwise the place card (hours, phone, reviews).
 * The trip can name the exact Google place (`maps`, e.g. "Sfera Grande Arnaldo Pomodoro, Pesaro");
 * without it we use the exact coordinates rather than guess from the stop's display name.
 */
export function mapsUrl(p: { lat: number; lng: number; name: string; maps?: string }, mode: TravelMode = 'walk', navigate = true): string {
  const q = encodeURIComponent(p.maps ?? `${p.lat},${p.lng}`);
  return navigate
    ? `https://www.google.com/maps/dir/?api=1&destination=${q}&travelmode=${GMODE[mode]}`
    : `https://www.google.com/maps/search/?api=1&query=${q}`;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

export class Overlay {
  readonly root: HTMLElement;
  private ribbon: HTMLButtonElement;
  private banner: HTMLElement;
  private hint: HTMLElement;
  private actions: HTMLElement;
  private sheet: HTMLElement;
  onRibbon: (() => void) | null = null;
  onCloseDetail: (() => void) | null = null;
  onCloseSheet: (() => void) | null = null;

  constructor(root: HTMLElement) {
    this.root = root;
    root.innerHTML = `
      <button class="ribbon" type="button" aria-label="Vai a oggi"><span>Oggi</span></button>
      <p class="banner" role="status" hidden></p>
      <p class="hint" aria-hidden="true"></p>
      <div class="actions" role="toolbar" aria-label="Azioni della tappa" hidden></div>
      <div class="sheet" role="dialog" aria-modal="true" aria-label="Prenotazione" hidden></div>`;
    this.ribbon = root.querySelector('.ribbon')!;
    this.banner = root.querySelector('.banner')!;
    this.hint = root.querySelector('.hint')!;
    this.actions = root.querySelector('.actions')!;
    this.sheet = root.querySelector('.sheet')!;
    this.ribbon.addEventListener('click', () => this.onRibbon?.());
    window.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (!this.sheet.hidden) this.onCloseSheet?.();
      else if (!this.actions.hidden) this.onCloseDetail?.();
    });
  }

  setRibbonLabel(text: string, aria: string) { this.ribbon.querySelector('span')!.textContent = text; this.ribbon.setAttribute('aria-label', aria); }

  setBanner(text: string | null) {
    this.banner.hidden = !text;
    if (text) this.banner.textContent = text;
  }

  setHint(text: string | null) {
    this.hint.textContent = text ?? '';
    this.hint.classList.toggle('on', !!text);
  }

  showActions(stop: Stop, planB: boolean) {
    const place = planB && stop.planB ? stop.planB : stop;
    const links = [`<a class="btn primary" href="${mapsUrl(place)}" target="_blank" rel="noopener">Apri in Mappe</a>`];
    if (!planB && stop.booking?.url) links.push(`<a class="btn" href="${esc(stop.booking.url)}" target="_blank" rel="noopener">Prenota</a>`);
    links.push(`<button class="btn" type="button" data-close>Chiudi</button>`);
    this.actions.innerHTML = links.join('');
    this.actions.hidden = false;
    this.actions.querySelector<HTMLButtonElement>('[data-close]')!.addEventListener('click', () => this.onCloseDetail?.());
    this.actions.querySelector<HTMLElement>('.btn')!.focus({ preventScroll: true });
  }
  hideActions() { this.actions.hidden = true; this.actions.innerHTML = ''; }

  showBooking(trip: Trip, stop: Stop, dayLabel: string) {
    const b = stop.booking ?? { required: false };
    this.sheet.innerHTML = `
      <article class="card">
        <h2>${esc(stop.name)}</h2>
        <p class="when">${esc(dayLabel)}, ${stop.time.start}–${stop.time.end}</p>
        ${b.notes ? `<p>${esc(b.notes)}</p>` : ''}
        <div class="row">
          ${b.url ? `<a class="btn primary" href="${esc(b.url)}" target="_blank" rel="noopener">Apri il sito</a>` : ''}
          <a class="btn${b.url ? '' : ' primary'}" href="${mapsUrl(stop)}" target="_blank" rel="noopener">Apri in Mappe</a>
          <button class="btn" type="button" data-close>Rimetti in tasca</button>
        </div>
      </article>`;
    this.sheet.hidden = false;
    const close = this.sheet.querySelector<HTMLButtonElement>('[data-close]')!;
    close.addEventListener('click', () => this.onCloseSheet?.());
    this.sheet.addEventListener('click', (e) => { if (e.target === this.sheet) this.onCloseSheet?.(); }, { once: true });
    close.focus({ preventScroll: true });
    void trip;
  }
  hideBooking() { this.sheet.hidden = true; this.sheet.innerHTML = ''; }
}
