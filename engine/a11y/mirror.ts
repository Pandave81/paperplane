// Semantic DOM mirror of the book for screen readers and keyboard users.
// Days are sections, stops are lists; focusing a stop turns the book to its
// day and highlights it, Enter opens its detail, and each outdoor stop with a
// plan B has a button that does what the pull-tab does.
import type { Stop, Trip } from '../types.ts';
import { fmtDayLong } from '../core/time.ts';

export interface MirrorActions {
  focusDay(dayIndex: number): void;
  openDay(dayIndex: number): void;
  isPlanB?(stop: Stop): boolean;
  focusStop(dayIndex: number, stop: Stop): void;
  openStop(dayIndex: number, stop: Stop): void;
  togglePlanB(dayIndex: number, stop: Stop): void;
  blur(): void;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

export function buildMirror(el: HTMLElement, trip: Trip, act: MirrorActions) {
  el.setAttribute('role', 'region');
  el.setAttribute('aria-label', `Libro del viaggio: ${trip.title}`);
  el.innerHTML = `<h1>${esc(trip.title)}</h1>${trip.subtitle ? `<p>${esc(trip.subtitle)}</p>` : ''}` + trip.days.map((d, i) => `
    <section aria-labelledby="mday-${i}">
      <h2 id="mday-${i}"><button type="button" data-day="${i}">Giorno ${i + 1}: ${esc(d.title)}, ${esc(fmtDayLong(d.date, trip.timezone))}</button></h2>
      ${d.tips?.length ? `<ul class="tips">${d.tips.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
      <ol>${d.stops.map((s, j) => `
        <li>
          <button type="button" data-day="${i}" data-stop="${j}">${s.time.start}–${s.time.end} ${esc(s.name)}</button>
          <span>${esc(s.summary)}</span>
          ${s.legToNext ? `<span>Poi ${s.legToNext.minutes} minuti ${s.legToNext.mode === 'walk' ? 'a piedi' : s.legToNext.mode === 'drive' ? 'in auto' : 'coi mezzi'}.</span>` : ''}
          ${s.planB ? `<button type="button" data-day="${i}" data-planb="${j}" aria-pressed="${act.isPlanB?.(s) ?? false}">Piano B: ${esc(s.planB.name)}</button>` : ''}
        </li>`).join('')}</ol>
    </section>`).join('');

  const stopOf = (b: HTMLElement, attr: string) => trip.days[+b.dataset.day!].stops[+b.dataset[attr]!];
  el.addEventListener('focusin', (e) => {
    const b = e.target as HTMLElement;
    if (b.dataset.stop) act.focusStop(+b.dataset.day!, stopOf(b, 'stop'));
    else if (b.dataset.planb) act.focusStop(+b.dataset.day!, stopOf(b, 'planb'));
    else if (b.dataset.day) act.focusDay(+b.dataset.day);
  });
  el.addEventListener('focusout', (e) => { if (!el.contains(e.relatedTarget as Node)) act.blur(); });
  el.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button');
    if (!b) return;
    if (b.dataset.stop) act.openStop(+b.dataset.day!, stopOf(b, 'stop'));
    else if (b.dataset.planb) { const s = stopOf(b, 'planb'); act.togglePlanB(+b.dataset.day!, s); b.setAttribute('aria-pressed', String(act.isPlanB?.(s) ?? false)); }
    else if (b.dataset.day) act.openDay(+b.dataset.day);
  });
}
