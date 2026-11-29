// Printed page art, drawn on 2D canvases and mapped onto the leaves.
// Everything here is "ink on paper": flat colour, no gradients, slight wobble.
import type { Day, Theme, Trip } from '../types.ts';
import { craft, dayLayout, dayMapFrame, mapPages, E, FOOT, HIDE, K, PX, S, WALL } from './layout.ts';
import { fmtDayLong, fmtRange, daysUntil } from '../core/time.ts';

export interface WeatherDay { min: number; max: number; code: number; rainMax: number; kind: 'forecast' | 'climate'; ageH?: number }

const H = Math.round(E * K); // page canvas height in px
let fonts = { display: 'serif', body: 'sans-serif' };

/** Settles once the web fonts have loaded or failed (never rejects). */
export let fontsReady: Promise<void> = Promise.resolve();

/**
 * Waits at most 2 s for the web fonts, so a stalled connection never keeps the book
 * from opening. Resolves `{ late: true }` when it gave up waiting: the canvases are then
 * drawn with fallback fonts and should be redrawn once `fontsReady` settles.
 */
export async function loadFonts(theme: Theme): Promise<{ late: boolean }> {
  const fam = (f: string) => f.replace(/ /g, '+');
  const same = theme.typography.display === theme.typography.body;
  const href = same
    ? `https://fonts.googleapis.com/css2?family=${fam(theme.typography.body)}:wght@300;400;500;600;700&display=swap`
    : `https://fonts.googleapis.com/css2?family=${fam(theme.typography.display)}:ital,wght@0,400;0,700;1,400&family=${fam(theme.typography.body)}:wght@400;500;700&display=swap`;
  const link = Object.assign(document.createElement('link'), { rel: 'stylesheet', href });
  document.head.append(link);
  fonts = { display: `"${theme.typography.display}", Georgia, serif`, body: `"${theme.typography.body}", system-ui, sans-serif` };
  document.documentElement.style.setProperty('--font-display', fonts.display);
  document.documentElement.style.setProperty('--font-body', fonts.body);
  // Once the service worker controls the page, fetch the font CSS and files again so the
  // runtime cache keeps them: the first visit's requests happened before it was active.
  // Plain CORS fetches (gstatic sends ACAO: *): an opaque no-cors copy in the cache cannot
  // answer @font-face's CORS request, so the font would be missing offline.
  const warm = async () => {
    try {
      const css = await (await fetch(href)).text();
      for (const m of css.matchAll(/url\((https:[^)]+)\)/g)) fetch(m[1]).catch(() => {});
    } catch { /* offline: nothing to warm */ }
  };
  if (navigator.serviceWorker?.controller) warm();
  else navigator.serviceWorker?.addEventListener('controllerchange', warm, { once: true });
  fontsReady = (async () => {
    await new Promise((r) => (link.onload = link.onerror = r));
    await Promise.allSettled([
      document.fonts.load(`700 40px ${fonts.display}`), document.fonts.load(`400 40px ${fonts.display}`),
      document.fonts.load(`italic 400 40px ${fonts.display}`),
      document.fonts.load(`400 20px ${fonts.body}`), document.fonts.load(`700 20px ${fonts.body}`),
      // the diorama canvases also draw the body face at 300, 500 and 600
      document.fonts.load(`300 20px ${fonts.body}`), document.fonts.load(`500 20px ${fonts.body}`), document.fonts.load(`600 20px ${fonts.body}`),
    ]);
  })();
  const late = await Promise.race([fontsReady.then(() => false), new Promise<boolean>((r) => setTimeout(r, 2000, true))]);
  return { late };
}

function sheet(w = PX, h = H, fill?: string) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d')!;
  if (fill) { g.fillStyle = fill; g.fillRect(0, 0, w, h); }
  return { c, g };
}

const px = (u: number) => u * K;
const font = (g: CanvasRenderingContext2D, size: number, kind: 'display' | 'body' = 'body', weight = 400, italic = false) => {
  g.font = `${italic ? 'italic ' : ''}${weight} ${Math.round(size)}px ${kind === 'display' ? fonts.display : fonts.body}`;
};

function wrap(g: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const t = line ? `${line} ${w}` : w;
    if (g.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t;
  }
  if (line) lines.push(line);
  return lines;
}

function paragraph(g: CanvasRenderingContext2D, text: string, x: number, y: number, maxW: number, lh: number, maxLines = 99) {
  const lines = wrap(g, text, maxW);
  lines.slice(0, maxLines).forEach((l, i) => {
    const last = i === maxLines - 1 && lines.length > maxLines;
    g.fillText(last ? `${l.replace(/[,.;:]?$/, '')}…` : l, x, y + i * lh);
  });
  return Math.min(lines.length, maxLines) * lh;
}

// ── Maiolica ornament ────────────────────────────────────────────────
// A rosette band in the Pesaro/Urbino palette: cobalt scrolls, antimony
// yellow centres, copper-green leaves, iron-orange dots, manganese outline.
function rosette(g: CanvasRenderingContext2D, x: number, y: number, r: number, t: Theme) {
  const [yellow, green, orange] = t.palette.secondary;
  g.save();
  g.translate(x, y);
  g.lineWidth = r * 0.07;
  g.strokeStyle = t.palette.ink;
  for (let i = 0; i < 8; i++) {
    g.rotate(Math.PI / 4);
    g.fillStyle = i % 2 ? green : t.palette.accent;
    g.beginPath();
    g.ellipse(r * 0.55, 0, r * 0.42, r * 0.17, 0, 0, Math.PI * 2);
    g.fill(); g.stroke();
  }
  g.fillStyle = yellow;
  g.beginPath(); g.arc(0, 0, r * 0.28, 0, Math.PI * 2); g.fill(); g.stroke();
  g.fillStyle = orange;
  g.beginPath(); g.arc(0, 0, r * 0.1, 0, Math.PI * 2); g.fill();
  g.restore();
}

function band(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, t: Theme) {
  if (t.ornament === 'none') return;
  g.save();
  g.fillStyle = t.palette.accent;
  g.globalAlpha = 0.12;
  g.fillRect(x, y, w, h);
  g.globalAlpha = 1;
  g.strokeStyle = t.palette.ink;
  g.lineWidth = 2;
  g.strokeRect(x + 1, y + 1, w - 2, h - 2);
  const n = Math.max(3, Math.round(w / (h * 1.6)));
  const step = w / n;
  for (let i = 0; i < n; i++) {
    rosette(g, x + step * (i + 0.5), y + h / 2, h * 0.38, t);
    if (i < n - 1) { // cobalt scroll between rosettes
      g.strokeStyle = t.palette.accent; g.lineWidth = h * 0.06;
      const cx = x + step * (i + 1), cy = y + h / 2;
      g.beginPath(); g.moveTo(cx - step * 0.18, cy); g.bezierCurveTo(cx - 4, cy - h * 0.35, cx + 4, cy + h * 0.35, cx + step * 0.18, cy); g.stroke();
    }
  }
  g.restore();
}

function tilePattern(g: CanvasRenderingContext2D, w: number, h: number, t: Theme) {
  const cell = px(0.125);
  g.save();
  for (let y = -cell / 2; y < h + cell; y += cell) {
    for (let x = -cell / 2; x < w + cell; x += cell) {
      const odd = (Math.round(x / cell) + Math.round(y / cell)) % 2 === 0;
      if (odd) rosette(g, x, y, cell * 0.3, t);
      else {
        g.fillStyle = t.palette.secondary[1]; g.strokeStyle = t.palette.ink; g.lineWidth = 2;
        for (let i = 0; i < 4; i++) {
          g.save(); g.translate(x, y); g.rotate(Math.PI / 4 + (i * Math.PI) / 2);
          g.beginPath(); g.ellipse(cell * 0.2, 0, cell * 0.14, cell * 0.05, 0, 0, Math.PI * 2); g.fill(); g.stroke(); g.restore();
        }
      }
    }
  }
  g.restore();
}

function cartouche(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, t: Theme) {
  g.save();
  g.fillStyle = t.palette.paper; g.strokeStyle = t.palette.ink; g.lineWidth = 3;
  g.beginPath(); g.roundRect(x, y, w, h, 18); g.fill(); g.stroke();
  g.lineWidth = 1.5; g.beginPath(); g.roundRect(x + 10, y + 10, w - 20, h - 20, 12); g.stroke();
  g.restore();
}

// ── Cover ────────────────────────────────────────────────────────────
export function drawCover(trip: Trip, t: Theme) {
  const { c, g } = sheet(PX, H, t.palette.accent);
  // cloth weave
  for (let y = 0; y < H; y += 3) { g.fillStyle = `rgba(0,0,0,${0.03 + Math.random() * 0.04})`; g.fillRect(0, y, PX, 1); }
  for (let x = 0; x < PX; x += 3) { g.fillStyle = `rgba(255,255,255,${0.02 + Math.random() * 0.03})`; g.fillRect(x, 0, 1, H); }
  const emboss = (draw: () => void) => {
    if (t.cover.emboss) {
      g.save(); g.fillStyle = 'rgba(0,0,0,0.35)'; g.translate(3, 4); draw(); g.restore();
      g.save(); g.fillStyle = 'rgba(255,255,255,0.18)'; g.translate(-2, -2); draw(); g.restore();
    }
    g.fillStyle = t.palette.paper; draw();
  };
  g.textAlign = 'center';
  font(g, 210, 'display', 700);
  emboss(() => g.fillText(trip.title, PX / 2, H * 0.48));
  if (trip.subtitle) { font(g, 50, 'display', 400, true); emboss(() => g.fillText(trip.subtitle!, PX / 2, H * 0.6)); }
  font(g, 40, 'body', 500);
  emboss(() => g.fillText(fmtRange(trip), PX / 2, H * 0.72));
  rosette(g, PX / 2, H * 0.2, 70, t);
  if (trip.travellers?.length) { font(g, 34, 'body', 400); g.fillStyle = t.palette.paper; g.globalAlpha = 0.8; g.fillText(trip.travellers.join(', '), PX / 2, H * 0.9); }
  return c;
}

export function drawCloth(t: Theme) {
  const { c, g } = sheet(256, 256, t.palette.accent);
  for (let y = 0; y < 256; y += 3) { g.fillStyle = 'rgba(0,0,0,0.05)'; g.fillRect(0, y, 256, 1); }
  return c;
}

// ── Endpaper ─────────────────────────────────────────────────────────
export interface MapHit { dayIndex: number; x: number; y: number; w: number; h: number } // canvas px, wall canvas

export function drawEndpaperFloor(trip: Trip, t: Theme, today: string) {
  const { c, g } = sheet(PX, H, t.palette.paper);
  tilePattern(g, PX, H, t);
  const w = px(0.62), h = px(0.36), x = (PX - w) / 2, y = px(0.18);
  cartouche(g, x, y, w, h, t);
  g.fillStyle = t.palette.ink; g.textAlign = 'center';
  const left = daysUntil(trip, today);
  font(g, 62, 'display', 700);
  g.fillText(left > 1 ? `Mancano ${left} giorni` : left === 1 ? 'Si parte domani' : left === 0 ? 'Si parte oggi' : 'Buon viaggio', PX / 2, y + h * 0.36);
  font(g, 38, 'body', 400);
  g.fillText(fmtRange(trip), PX / 2, y + h * 0.56);
  font(g, 32, 'body', 400, true);
  g.globalAlpha = 0.75;
  g.fillText('Tocca un giorno sulla mappa per andarci', PX / 2, y + h * 0.78);
  return c;
}

const dayColor = (t: Theme, i: number) => [t.palette.accent, t.palette.secondary[2], t.palette.secondary[1], t.palette.secondary[0]][i % 4];

export function drawEndpaperWall(trip: Trip, t: Theme): { canvas: HTMLCanvasElement; hits: MapHit[] } {
  const { c, g } = sheet(PX, H, t.palette.paper);
  band(g, 0, 0, PX, px(0.05), t);
  // map area
  const mx = px(0.05), my = px(0.09), mw = PX - 2 * mx, mh = px(0.4);
  const pts = trip.days.flatMap((d) => d.stops.filter((s) => !s.enRoute)).concat([{ ...trip.base } as any]);
  const lat0 = Math.min(...pts.map((p) => p.lat)), lat1 = Math.max(...pts.map((p) => p.lat));
  const lng0 = Math.min(...pts.map((p) => p.lng)), lng1 = Math.max(...pts.map((p) => p.lng));
  const kx = Math.cos(((lat0 + lat1) / 2) * Math.PI / 180);
  const sx = (mw * 0.86) / Math.max(1e-6, (lng1 - lng0) * kx), sy = (mh * 0.8) / Math.max(1e-6, lat1 - lat0);
  const sc = Math.min(sx, sy);
  const cx = mx + mw / 2, cy = my + mh / 2;
  const proj = (p: { lat: number; lng: number }) => [cx + (p.lng - (lng0 + lng1) / 2) * kx * sc, cy - (p.lat - (lat0 + lat1) / 2) * sc] as const;
  g.strokeStyle = t.palette.ink; g.lineWidth = 2; g.setLineDash([]);
  g.beginPath(); g.roundRect(mx, my, mw, mh, 10); g.stroke();
  // compass mark
  g.fillStyle = t.palette.ink; font(g, 28, 'display', 700); g.textAlign = 'center';
  g.fillText('N', mx + mw - 40, my + 46);
  g.beginPath(); g.moveTo(mx + mw - 40, my + 54); g.lineTo(mx + mw - 48, my + 84); g.lineTo(mx + mw - 32, my + 84); g.fill();
  trip.days.forEach((d, i) => {
    g.strokeStyle = dayColor(t, i); g.fillStyle = dayColor(t, i); g.lineWidth = 5; g.setLineDash([10, 10]);
    g.beginPath();
    d.stops.forEach((s, j) => { const [x, y] = proj(s); j ? g.lineTo(x, y) : g.moveTo(x, y); });
    g.stroke(); g.setLineDash([]);
    d.stops.forEach((s) => { const [x, y] = proj(s); g.beginPath(); g.arc(x, y, 8, 0, Math.PI * 2); g.fill(); });
  });
  const [bx, by] = proj(trip.base);
  g.fillStyle = t.palette.ink; g.beginPath(); g.rect(bx - 9, by - 9, 18, 18); g.fill();
  // day chips: big tap targets
  const hits: MapHit[] = [];
  const n = trip.days.length, gap = px(0.015), cw = (PX - 2 * mx - gap * (n - 1)) / n, ch = px(0.17), top = my + mh + px(0.035);
  trip.days.forEach((d, i) => {
    const x = mx + i * (cw + gap);
    g.fillStyle = t.palette.paper; g.strokeStyle = dayColor(t, i); g.lineWidth = 6;
    g.beginPath(); g.roundRect(x, top, cw, ch, 14); g.fill(); g.stroke();
    g.fillStyle = dayColor(t, i); font(g, 64, 'display', 700); g.textAlign = 'left';
    g.fillText(String(i + 1), x + 18, top + 66);
    g.fillStyle = t.palette.ink; font(g, 26, 'body', 500);
    g.fillText(fmtDayLong(d.date, trip.timezone).replace(/ \d{4}$/, ''), x + 18, top + 104);
    font(g, 30, 'display', 400, true);
    paragraph(g, d.title, x + 18, top + 144, cw - 30, 32, 2);
    hits.push({ dayIndex: i, x, y: top, w: cw, h: ch });
  });
  return { canvas: c, hits };
}

// ── Day spread ───────────────────────────────────────────────────────
const MODE_LABEL = { walk: 'a piedi', drive: 'in auto', transit: 'coi mezzi', taxi: 'in taxi' } as const;

export function drawDayFloor(day: Day, t: Theme) {
  const { c, g } = sheet(PX, H, t.palette.paper);
  const slots = dayLayout(day);
  const cxOf = (x: number) => (x + S / 2) * K;
  // the path: a ribbon of dashes from morning (left edge) to evening (right edge)
  const pts: [number, number][] = [[0, px(0.36)], ...slots.map((s) => [cxOf(s.x), px(s.d + 0.03)] as [number, number]), [PX, px(0.36)]];
  g.strokeStyle = t.palette.accent; g.lineWidth = 9; g.lineCap = 'round'; g.setLineDash([2, 22]);
  g.beginPath(); g.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
    const mx = (x0 + x1) / 2;
    g.bezierCurveTo(mx, y0, mx, y1, x1, y1);
  }
  g.stroke(); g.setLineDash([]);
  // morning / evening marks
  font(g, 28, 'display', 400, true); g.fillStyle = t.palette.ink; g.globalAlpha = 0.7;
  g.textAlign = 'left'; g.fillText('mattina', 18, px(0.33));
  g.textAlign = 'right'; g.fillText('sera', PX - 18, px(0.33));
  g.globalAlpha = 1;
  slots.forEach((s, i) => {
    const x = cxOf(s.x), y = px(s.d);
    // printed footprint shadow (the model stands here)
    g.fillStyle = t.palette.shadow; g.globalAlpha = 0.07;
    g.beginPath(); g.ellipse(x, y + px(0.012), px(0.075), px(0.022), 0, 0, Math.PI * 2); g.fill(); g.globalAlpha = 1;
    // label under the model
    g.textAlign = 'center'; g.fillStyle = t.palette.ink;
    font(g, 42, 'body', 700);
    const lines = wrap(g, s.stop.name, px(0.2)).slice(0, 2);
    lines.forEach((l, j) => g.fillText(l, x, y + px(0.09) + j * 44));
    font(g, 36, 'body', 500); g.fillStyle = t.palette.accent;
    g.fillText(`${s.stop.time.start}–${s.stop.time.end}`, x, y + px(0.09) + lines.length * 44 + 2);
    // leg to the next stop
    const leg = s.stop.legToNext, next = slots[i + 1];
    if (leg && next) {
      const lx = (x + cxOf(next.x)) / 2, ly = px((s.d + next.d) / 2 + 0.03);
      g.fillStyle = t.palette.paper; g.strokeStyle = t.palette.accent; g.lineWidth = 3;
      font(g, 34, 'body', 700);
      const label = `${leg.minutes}′ ${MODE_LABEL[leg.mode]}`;
      const lw = g.measureText(label).width + 36;
      g.beginPath(); g.roundRect(lx - lw / 2, ly - 28, lw, 54, 27); g.fill(); g.stroke();
      g.fillStyle = t.palette.ink; g.textAlign = 'center';
      g.fillText(label, lx, ly + 11);
    }
  });
  return c;
}

export function drawDayWall(trip: Trip, day: Day, index: number, t: Theme, weather?: WeatherDay | null) {
  const { c, g } = sheet(PX, H, t.palette.paper);
  band(g, 0, 0, PX, px(0.05), t);
  const left = px(0.05);
  g.textAlign = 'left'; g.fillStyle = t.palette.ink;
  font(g, 34, 'body', 500);
  g.fillText(`Giorno ${index + 1} di ${trip.days.length}, ${fmtDayLong(day.date, trip.timezone)}`, left, px(0.11));
  font(g, 104, 'display', 700);
  paragraph(g, day.title, left, px(0.205), px(0.62), 108, 2);
  // tips, printed under the flap
  const f = WALL.flap;
  const fx = (f.x + S / 2) * K, fy = (E - f.y - f.h) * K, fw = f.w * K, fh = f.h * K;
  g.strokeStyle = t.palette.ink; g.lineWidth = 2; g.setLineDash([8, 8]);
  g.strokeRect(fx, fy, fw, fh); g.setLineDash([]);
  font(g, 31, 'body', 400); g.fillStyle = t.palette.ink;
  let ty = fy + 44;
  for (const tip of (day.tips ?? []).slice(0, 3)) {
    ty += paragraph(g, `• ${tip}`, fx + 18, ty, fw - 36, 36, 3) + 8;
    if (ty > fy + fh - 10) break;
  }
  // sky around the dial
  const d = WALL.dial, dx = (d.x + S / 2) * K, dy = (E - d.y) * K;
  g.strokeStyle = t.palette.accent; g.lineWidth = 3; g.setLineDash([3, 12]);
  g.beginPath(); g.arc(dx, dy, px(d.r + 0.03), 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
  // fixed index: the hour under it is the hour shown
  g.fillStyle = t.palette.accent;
  g.beginPath(); g.moveTo(dx - 20, dy - px(d.r + 0.035)); g.lineTo(dx + 20, dy - px(d.r + 0.035)); g.lineTo(dx, dy - px(d.r - 0.004)); g.closePath(); g.fill();
  // weather in ink
  g.textAlign = 'center'; g.fillStyle = t.palette.ink;
  if (weather) {
    font(g, 54, 'display', 700);
    g.fillText(`${Math.round(weather.min)}° / ${Math.round(weather.max)}°`, dx, dy + px(d.r + 0.085));
    font(g, 26, 'body', 400);
    const rain = weather.rainMax >= 60 ? `pioggia ${Math.round(weather.rainMax)}%` : weather.rainMax >= 30 ? `possibile pioggia ${Math.round(weather.rainMax)}%` : 'asciutto';
    g.fillText(weather.kind === 'climate' ? 'medie del periodo' : rain, dx, dy + px(d.r + 0.125));
  } else {
    font(g, 26, 'body', 400, false); g.globalAlpha = 0.6;
    g.fillText('meteo non ancora disponibile', dx, dy + px(d.r + 0.09)); g.globalAlpha = 1;
  }
  return c;
}

// ── Pocket ───────────────────────────────────────────────────────────
export function drawCredits(trip: Trip, t: Theme) {
  const { c, g } = sheet(PX, H, t.palette.paper);
  tilePattern(g, PX, H, t);
  const w = px(0.6), h = px(0.3), x = (PX - w) / 2, y = px(0.2);
  cartouche(g, x, y, w, h, t);
  g.fillStyle = t.palette.ink; g.textAlign = 'center';
  font(g, 52, 'display', 700); g.fillText(trip.title, PX / 2, y + h * 0.36);
  font(g, 30, 'body', 400); g.fillText(fmtRange(trip), PX / 2, y + h * 0.55);
  if (trip.generatedAt) {
    font(g, 26, 'body', 400, false); g.globalAlpha = 0.7;
    g.fillText(`Libro generato il ${new Date(trip.generatedAt).toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' })}`, PX / 2, y + h * 0.75);
  }
  return c;
}

export function drawPocketWall(t: Theme) {
  const { c, g } = sheet(PX, H, t.palette.paper);
  band(g, 0, 0, PX, px(0.05), t);
  g.fillStyle = t.palette.ink; g.textAlign = 'left';
  font(g, 80, 'display', 700); g.fillText('Prenotazioni', px(0.05), px(0.16));
  font(g, 30, 'body', 400); g.globalAlpha = 0.75;
  g.fillText('Sfila un cartoncino dalla tasca', px(0.05), px(0.215));
  return c;
}

export function drawCard(lines: { title: string; when: string; notes: string }, t: Theme, w = 512, h = 320) {
  const { c, g } = sheet(w, h, t.palette.paper);
  g.strokeStyle = t.palette.accent; g.lineWidth = 6; g.strokeRect(10, 10, w - 20, h - 20);
  g.fillStyle = t.palette.ink; g.textAlign = 'left';
  font(g, 40, 'display', 700); paragraph(g, lines.title, 30, 66, w - 60, 42, 2);
  font(g, 26, 'body', 500); g.fillStyle = t.palette.accent; g.fillText(lines.when, 30, 160);
  font(g, 24, 'body', 400); g.fillStyle = t.palette.ink; paragraph(g, lines.notes, 30, 200, w - 60, 28, 3);
  return c;
}

/** Panel face: flat fill, manganese outline and ink details, in a 100×100 path box. */
export function drawPanel(path: string, ink: string | undefined, fill: string, t: Theme, aspect: number, W = 256) {
  const Hh = Math.max(32, Math.round(W * aspect));
  const { c, g } = sheet(W, Hh, fill);
  g.save(); g.scale(W / 100, Hh / 100);
  g.strokeStyle = t.palette.ink; g.lineJoin = 'round'; g.lineCap = 'round';
  g.lineWidth = 1.6; g.stroke(new Path2D(path));
  if (ink) { g.lineWidth = 1.3; g.stroke(new Path2D(ink)); }
  g.restore();
  return c;
}

// ── Mechanics art ────────────────────────────────────────────────────
/** Volvella: a 24-hour disc. Hour h sits h·15° clockwise from the top. */
export function drawDial(t: Theme) {
  const N = 640, { c, g } = sheet(N, N);
  const r = N / 2;
  g.translate(r, r);
  g.fillStyle = t.palette.paper; g.strokeStyle = t.palette.ink; g.lineWidth = 4;
  g.beginPath(); g.arc(0, 0, r - 4, 0, Math.PI * 2); g.fill(); g.stroke();
  // night half tinted
  g.fillStyle = t.palette.accent; g.globalAlpha = 0.14;
  g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, r - 8, -Math.PI / 2 + (18 / 24) * Math.PI * 2, -Math.PI / 2 + (31 / 24) * Math.PI * 2); g.fill();
  g.globalAlpha = 1;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let h = 0; h < 24; h++) {
    const a = (h / 24) * Math.PI * 2 - Math.PI / 2;
    const major = h % 3 === 0;
    g.strokeStyle = t.palette.ink; g.lineWidth = major ? 4 : 2;
    g.beginPath(); g.moveTo(Math.cos(a) * (r - 14), Math.sin(a) * (r - 14)); g.lineTo(Math.cos(a) * (r - (major ? 44 : 30)), Math.sin(a) * (r - (major ? 44 : 30))); g.stroke();
    if (major) {
      g.save(); g.translate(Math.cos(a) * (r - 84), Math.sin(a) * (r - 84)); g.rotate(a + Math.PI / 2);
      font(g, 46, 'display', 700); g.fillStyle = t.palette.ink; g.fillText(String(h), 0, 0); g.restore();
    }
  }
  g.strokeStyle = t.palette.accent; g.lineWidth = 3; g.setLineDash([4, 10]);
  g.beginPath(); g.arc(0, 0, r * 0.52, 0, Math.PI * 2); g.stroke();
  return c;
}

export type Sky = 'sun' | 'cloud' | 'rain' | 'unknown';
export function drawSky(kind: Sky, t: Theme) {
  const N = 256, { c, g } = sheet(N, N);
  g.translate(N / 2, N / 2);
  g.lineWidth = 6; g.strokeStyle = t.palette.ink;
  const sun = (r: number) => {
    g.fillStyle = t.palette.secondary[0];
    for (let i = 0; i < 12; i++) {
      g.save(); g.rotate((i * Math.PI) / 6);
      g.beginPath(); g.moveTo(r * 0.9, -10); g.lineTo(r * 1.35, 0); g.lineTo(r * 0.9, 10); g.closePath(); g.fill(); g.stroke(); g.restore();
    }
    g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.fill(); g.stroke();
  };
  const cloud = (dx: number, dy: number, s: number) => {
    g.fillStyle = '#FBF9F3';
    g.beginPath();
    g.arc(dx - 34 * s, dy + 10 * s, 30 * s, Math.PI * 0.5, Math.PI * 1.5);
    g.arc(dx - 4 * s, dy - 16 * s, 38 * s, Math.PI, Math.PI * 2);
    g.arc(dx + 36 * s, dy + 6 * s, 30 * s, Math.PI * 1.4, Math.PI * 0.5);
    g.closePath(); g.fill(); g.stroke();
  };
  if (kind === 'sun') sun(62);
  else if (kind === 'cloud') { g.translate(-14, -14); sun(46); cloud(28, 36, 1.2); }
  else if (kind === 'rain') {
    cloud(0, -10, 1.5);
    g.strokeStyle = t.palette.accent; g.lineWidth = 7;
    for (const x of [-40, 0, 40]) { g.beginPath(); g.moveTo(x, 50); g.lineTo(x - 12, 92); g.stroke(); }
  } else { g.globalAlpha = 0.4; sun(56); }
  return c;
}

export function drawFlap(t: Theme, w: number, h: number) {
  const W = 768, Hh = Math.round((W * h) / w), { c, g } = sheet(W, Hh, t.palette.paper);
  g.fillStyle = t.palette.secondary[0]; g.globalAlpha = 0.22; g.fillRect(0, 0, W, Hh); g.globalAlpha = 1;
  g.strokeStyle = t.palette.ink; g.lineWidth = 4; g.strokeRect(2, 2, W - 4, Hh - 4);
  rosette(g, 70, Hh / 2, 40, t);
  g.fillStyle = t.palette.ink; g.textAlign = 'left'; g.textBaseline = 'middle';
  font(g, 64, 'display', 700); g.fillText('Consigli', 132, Hh / 2 - 14);
  font(g, 32, 'body', 400); g.globalAlpha = 0.75; g.fillText('solleva l’aletta', 134, Hh / 2 + 40);
  return c;
}

export function drawTab(t: Theme) {
  const bg = t.look ? '#FFFFFF' : t.palette.accent, fg = t.look ? t.palette.ink : t.palette.paper;
  const { c, g } = sheet(160, 256, bg);
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
  font(g, 92, 'display', 700); g.fillText('B', 80, 92);
  font(g, 30, 'body', 700); g.fillText('tira', 80, 176);
  g.strokeStyle = fg; g.lineWidth = 4;
  g.beginPath(); g.moveTo(56, 206); g.lineTo(80, 234); g.lineTo(104, 206); g.stroke();
  return c;
}

export function drawPocket(t: Theme, w: number, h: number) {
  const W = 1024, Hh = Math.round((W * h) / w), { c, g } = sheet(W, Hh, t.palette.secondary[0]);
  g.fillStyle = 'rgba(0,0,0,0.06)';
  for (let y = 0; y < Hh; y += 6) g.fillRect(0, y, W, 2);
  band(g, 0, 0, W, 70, t);
  g.fillStyle = t.palette.ink; g.textAlign = 'center';
  font(g, 54, 'display', 700); g.fillText('Prenotazioni', W / 2, Hh * 0.62);
  return c;
}

// ── Diorama look (theme.look) ────────────────────────────────────────
/** Standing page: a golden-hour sky with a soft sun and a few clouds. No text: it lives in the UI. */
export function drawSkyWall(t: Theme) {
  const L = t.look!;
  const { c, g } = sheet(PX, H);
  const sky = g.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, L.sky[0]); sky.addColorStop(1, L.sky[1]);
  g.fillStyle = sky; g.fillRect(0, 0, PX, H);
  const sx = PX * 0.76, sy = H * 0.3, r = px(0.07);
  const glow = g.createRadialGradient(sx, sy, r * 0.6, sx, sy, r * 3.2);
  glow.addColorStop(0, hexA(L.sun, 0.55)); glow.addColorStop(1, hexA(L.sun, 0));
  g.fillStyle = glow; g.fillRect(0, 0, PX, H);
  g.fillStyle = L.sun; g.beginPath(); g.arc(sx, sy, r, 0, Math.PI * 2); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.5)';
  for (const [x, y, w] of [[0.18, 0.2, 0.16], [0.26, 0.16, 0.1], [0.52, 0.12, 0.12], [0.36, 0.34, 0.09]] as const) {
    g.beginPath(); g.ellipse(px(x), H * y, px(w), px(w) * 0.2, 0, 0, Math.PI * 2); g.fill();
  }
  return c;
}

/** Lying page: warm ground, the day's path as white dots, quiet labels under each model. */
/**
 * With time-of-day moments the ground page is a neutral luminance ramp that the
 * engine tints live (material colour); the path is drawn on a separate overlay.
 */
export function drawGroundBase() {
  const { c, g } = sheet(256, 256);
  const gr = g.createLinearGradient(0, 0, 0, 256);
  gr.addColorStop(0, '#E6E6E6'); gr.addColorStop(1, '#FFFFFF');
  g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
  return c;
}

/** Transparent overlay: the day's path as white dots and a soft glow at each stop (or the day's map, with map pages on). */
export function drawPathOverlay(day: Day, t?: Theme) {
  const { c, g } = sheet(PX, H);
  const trip = mapPages();
  if (trip) drawDayMap(g, day, trip, t); else drawPath(g, day);
  return c;
}

export function drawGroundFloor(day: Day, t: Theme) {
  const L = t.look!;
  const { c, g } = sheet(PX, H);
  const gr = g.createLinearGradient(0, 0, 0, H);
  gr.addColorStop(0, L.ground[0]); gr.addColorStop(1, L.ground[1]);
  g.fillStyle = gr; g.fillRect(0, 0, PX, H);
  const trip = mapPages();
  if (trip) drawDayMap(g, day, trip, t); else drawPath(g, day);
  return c;
}

// ── map pages: the day's floor as a map ─────────────────────────────
const durTxt = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${String(m % 60).padStart(2, '0')}` : ''}` : `${m} min`);

/** Tiny pictograms for the leg labels: walking, car, shuttle bus. */
function legIcon(g: CanvasRenderingContext2D, mode: string, x: number, y: number, s: number, col: string) {
  g.save(); g.translate(x, y); g.scale(s / 40, s / 40); g.fillStyle = col; g.strokeStyle = col; g.lineCap = 'round'; g.lineJoin = 'round';
  if (mode === 'walk') {
    g.beginPath(); g.arc(2, -15, 5, 0, Math.PI * 2); g.fill();
    g.lineWidth = 6; g.beginPath(); g.moveTo(1, -8); g.lineTo(-2, 6); g.lineTo(-9, 18); g.moveTo(-2, 6); g.lineTo(6, 18); g.moveTo(-1, -4); g.lineTo(-10, 2); g.moveTo(0, -4); g.lineTo(9, 3); g.stroke();
  } else if (mode === 'transit') {
    g.beginPath(); g.roundRect(-16, -16, 32, 28, 6); g.fill();
    g.fillStyle = '#FFFFFF'; g.fillRect(-12, -11, 24, 9);
    g.fillStyle = col; g.beginPath(); g.arc(-9, 15, 4.5, 0, Math.PI * 2); g.arc(9, 15, 4.5, 0, Math.PI * 2); g.fill();
  } else {
    g.beginPath(); g.moveTo(-19, 6); g.lineTo(-19, -2); g.lineTo(-11, -4); g.lineTo(-6, -13); g.lineTo(8, -13); g.lineTo(14, -4); g.lineTo(19, -2); g.lineTo(19, 6); g.closePath(); g.fill();
    g.fillStyle = '#FFFFFF'; g.beginPath(); g.moveTo(-4, -10); g.lineTo(6, -10); g.lineTo(10, -4); g.lineTo(-8, -4); g.closePath(); g.fill();
    g.fillStyle = col; g.beginPath(); g.arc(-10, 7, 5.5, 0, Math.PI * 2); g.arc(10, 7, 5.5, 0, Math.PI * 2); g.fill();
  }
  g.restore();
}

/** Where each stop's name is printed on the day's map (floor-canvas px, by stop index): the selection lights it up. */
export const nameBoxes = new WeakMap<Day, { x0: number; y0: number; x1: number; y1: number }[]>();
/** Where the base is marked on the day's map (floor-canvas px); inside = it lies on the page, else the mark sits at the edge toward it. */
export const baseMarks = new WeakMap<Day, { x: number; y: number; inside: boolean }>();
/** Text the day's map printed (town names, minute pills), in floor-canvas px: props keep clear of it. */
export const mapBoxes = new WeakMap<Day, { x0: number; y0: number; x1: number; y1: number }[]>();

/** The day's sea on the floor canvas (px): the coast densified and projected, closed on the side away from the base. */
export function daySea(day: Day, trip: Trip): { sea: Path2D; shore: (readonly [number, number])[]; land(shift?: number): (readonly [number, number])[] } | null {
  const coast = trip.map?.coast ?? [];
  if (coast.length < 2) return null;
  const f = dayMapFrame(day, trip);
  type Pt = readonly [number, number];
  const P = (p: { lat: number; lng: number }): Pt => { const [x, d] = f.proj(p); return [(x + S / 2) * K, d * K]; };
  const shore: Pt[] = [];
  coast.forEach(([lat, lng], i) => {
    const [pLat, pLng] = coast[Math.max(0, i - 1)];
    for (let k = i ? 1 : 12; k <= 12; k++) shore.push(P({ lat: pLat + ((lat - pLat) * k) / 12, lng: pLng + ((lng - pLng) * k) / 12 }));
  });
  const far = 6 * (PX + H);
  const onward = (a: Pt, b: Pt): Pt => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [b[0] + ((b[0] - a[0]) / l) * far, b[1] + ((b[1] - a[1]) / l) * far]; };
  const s0 = onward(shore[1], shore[0]), s1 = onward(shore[shore.length - 2], shore[shore.length - 1]);
  const ring = (turn: 1 | -1, line: Pt[] = shore): Pt[] => {
    const pts: Pt[] = [s0, ...line, s1];
    const a0 = Math.atan2(s1[1] - H / 2, s1[0] - PX / 2), a1 = Math.atan2(s0[1] - H / 2, s0[0] - PX / 2);
    const da = ((((a1 - a0) * turn) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) * turn;
    for (let k = 0; k <= 32; k++) { const a = a0 + (da * k) / 32; pts.push([PX / 2 + Math.cos(a) * 2 * far, H / 2 + Math.sin(a) * 2 * far]); }
    return pts;
  };
  const path = (pts: Pt[]) => { const p = new Path2D(); pts.forEach(([x, y], i) => (i ? p.lineTo(x, y) : p.moveTo(x, y))); p.closePath(); return p; };
  const [bx, by] = P(trip.base);
  const probe = document.createElement('canvas').getContext('2d')!;
  const seaTurn: 1 | -1 = probe.isPointInPath(path(ring(1)), bx, by) ? -1 : 1;
  const sea = path(ring(seaTurn));
  // the land's outline (far beyond the page: clip it), its shore pushed `shift` px out to sea for a beach layer
  const land = (shift = 0): Pt[] => {
    if (!shift) return ring(seaTurn === 1 ? -1 : 1);
    const moved = shore.map((p, i): Pt => {
      const a = shore[Math.max(0, i - 1)], b = shore[Math.min(shore.length - 1, i + 1)];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / l, ny = (b[0] - a[0]) / l;
      const out = probe.isPointInPath(sea, p[0] + nx * 6, p[1] + ny * 6) ? 1 : -1;
      return [p[0] + nx * out * shift, p[1] + ny * out * shift];
    });
    return ring(seaTurn === 1 ? -1 : 1, moved);
  };
  return { sea, shore, land };
}

function drawDayMap(g: CanvasRenderingContext2D, day: Day, trip: Trip, t: Theme | undefined) {
  const f = dayMapFrame(day, trip);
  const slots = dayLayout(day);
  type Pt = readonly [number, number];
  const P = (p: { lat: number; lng: number }): Pt => { const [x, d] = f.proj(p); return [(x + S / 2) * K, d * K]; };
  const at = (s: { x: number; d: number }): Pt => [(s.x + S / 2) * K, s.d * K];
  const ink = t?.palette.ink ?? '#2a2440';
  g.lineCap = 'round'; g.lineJoin = 'round';

  // sea: the coast densified and projected like everything else, closed on the side away from the land
  const water = daySea(day, trip);
  if (water) {
    const { sea, shore } = water;
    const edge = () => { g.beginPath(); shore.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); };
    if (craft()) {
      // the sea and the land are real cards (book/ground.ts): nothing to print
    } else if (craft()) {
      g.fillStyle = t?.look?.sea ? shadeHex(t.look.sea, -0.18) : '#4F78C8'; g.fill(sea);
      g.save(); g.clip(sea);
      edge(); g.strokeStyle = 'rgba(16,30,70,0.16)'; g.lineWidth = 70; g.stroke();
      g.strokeStyle = 'rgba(16,30,70,0.22)'; g.lineWidth = 30; g.stroke();
      g.restore();
      g.save(); g.clip(sea); edge(); g.strokeStyle = '#CFC8BB'; g.lineWidth = 22; g.stroke(); g.restore(); // the land card's cut side
      edge(); g.strokeStyle = '#FFFFFF'; g.lineWidth = 7; g.stroke();
    } else {
      g.fillStyle = hexA(t?.look?.sea ?? '#8FA6E2', 0.42); g.fill(sea);
      edge(); g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 26; g.stroke();
      g.strokeStyle = 'rgba(255,255,255,0.95)'; g.lineWidth = 6; g.stroke();
    }
  }

  // a standing model hides the strip of floor behind it (toward the spine): text must keep out of it
  type Box = { x0: number; y0: number; x1: number; y1: number };
  const hidden: Box[] = slots.map((s) => {
    const [x, y] = at(s), e = s.ext, half = FOOT * s.scale * K * 0.62 + 36;
    if (e) return { x0: x + e.l * K - 22, x1: x + e.r * K + 22, y0: y - (e.back + e.h * HIDE + 0.015) * K, y1: y + e.front * K + 14 };
    return { x0: x - half, x1: x + half, y0: y - px(0.34), y1: y + 45 };
  });
  const overlap = (a: Box, b: Box) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
  const placed: Box[] = [{ x0: 50, x1: 235, y0: H - 200, y1: H - 62 }]; // the compass
  // the base: the same reference on every day's map (at the page edge, with an arrow, when it lies beyond it)
  const [rbx, rby] = P(trip.base), BM = 80;
  const base = { x: Math.max(BM, Math.min(PX - BM, rbx)), y: Math.max(BM + 40, Math.min(H - BM - 30, rby)), inside: rbx > BM && rbx < PX - BM && rby > BM && rby < H - BM };
  baseMarks.set(day, base);
  placed.push({ x0: base.x - 60, x1: base.x + 60, y0: base.y - 44, y1: base.y + 84 });
  const fixed = () => placed.slice(0, 2); // the compass and the base mark: nothing is printed over them
  const cost = (b: Box) => hidden.reduce((a, h) => a + overlap(b, h), 0) * 8 + placed.reduce((a, h) => a + overlap(b, h), 0) * 10 + fixed().reduce((a, h) => a + overlap(b, h), 0) * 60
    + (b.x0 < 10 || b.x1 > PX - 10 || b.y0 < 10 || b.y1 > H - 10 ? 1e7 : 0);

  // town names, quiet, behind everything else
  g.save(); font(g, 60, 'body', 600); g.textAlign = 'center'; g.textBaseline = 'middle';
  for (const l of trip.map?.labels ?? []) {
    const [x, y] = P(l);
    if (x < 80 || x > PX - 80 || y < 50 || y > H - 50) continue;
    const tw = g.measureText(l.name).width, box = { x0: x - tw / 2 - 10, x1: x + tw / 2 + 10, y0: y - 45, y1: y + 45 };
    if (cost(box) > tw * 20) continue;
    placed.push(box);
    g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 14; g.strokeText(l.name, x, y);
    g.fillStyle = hexA(ink, 0.4); g.fillText(l.name, x, y);
  }
  g.restore();

  // each stop's name on the floor just in front of its model (two short lines at most)
  const NAME = 42, NAME_LH = 46;
  font(g, NAME, 'body', 700);
  const names = slots.map((s, si) => {
    const words = s.stop.name.split(' ');
    let lines = [s.stop.name];
    if (g.measureText(s.stop.name).width > 330 && words.length > 1) {
      // the most even split in two
      let bestK = 1, bestW = Infinity;
      for (let k = 1; k < words.length; k++) { const w = Math.max(g.measureText(words.slice(0, k).join(' ')).width, g.measureText(words.slice(k).join(' ')).width); if (w < bestW) { bestW = w; bestK = k; } }
      lines = [words.slice(0, bestK).join(' '), words.slice(bestK).join(' ')];
    }
    const w = Math.max(...lines.map((l) => g.measureText(l).width)) + 36, h = lines.length * NAME_LH + 18;
    const [x, y] = at(s);
    // in front of the model; slid sideways when another model standing nearer the reader would hide it
    let box = { x0: 0, x1: 0, y0: 0, y1: 0 }, cx = x, bestC = Infinity;
    const front = s.ext ? s.ext.front * K + 18 : 62, mid = s.ext ? ((s.ext.l + s.ext.r) / 2) * K : 0;
    for (const dy of [front, front + 30]) for (const dx of [0, -50, 50, -100, 100, -150, 150, -210, 210]) {
      const c0 = Math.max(w / 2 + 8, Math.min(PX - w / 2 - 8, x + mid + dx)), top = Math.min(H - h - 8, y + dy);
      const b = { x0: c0 - w / 2, x1: c0 + w / 2, y0: top, y1: top + h };
      const c = hidden.reduce((a, hb, k) => a + (k === si ? 0 : overlap(b, hb)), 0) * 6 + placed.reduce((a, pb) => a + overlap(b, pb), 0) * 4 + fixed().reduce((a, pb) => a + overlap(b, pb), 0) * 60 + Math.abs(dx) * 25 + dy * 10;
      if (c < bestC) { bestC = c; box = b; cx = c0; }
    }
    placed.push(box);
    return { lines, box, cx };
  });
  nameBoxes.set(day, names.map((n) => n.box));

  // legs: roads for the car and the shuttle (their real shape when known), dotted paths on foot
  const LEG = 40;
  const labels: { x: number; y: number; mode: string; text: string }[] = [];
  slots.forEach((s, i) => {
    const leg = s.stop.legToNext, next = slots[i + 1];
    if (!leg || !next) return;
    const geo = leg.path && !s.edge ? leg.path.map(([lat, lng]) => P({ lat, lng })) : [];
    const pts: Pt[] = [at(s), ...geo.slice(1, -1), at(next)];
    const line = () => { g.beginPath(); pts.forEach(([x, y], k) => (k ? g.lineTo(x, y) : g.moveTo(x, y))); };
    if (craft()) {
      // a white paper strip laid on the card (its shadow first); walks are a row of punched dots
      if (leg.mode === 'walk') {
        g.strokeStyle = hexA(ink, 0.42); g.lineWidth = 9; g.setLineDash([0.1, 22]); line(); g.stroke(); g.setLineDash([]);
      } else {
        g.save(); g.translate(3, 5); g.strokeStyle = 'rgba(40,30,70,0.22)'; g.lineWidth = 24; line(); g.stroke(); g.restore();
        g.strokeStyle = '#FFFFFF'; g.lineWidth = 22; line(); g.stroke();
        g.strokeStyle = leg.mode === 'transit' ? hexA(ink, 0.5) : '#F2A65A'; g.lineWidth = 4; g.setLineDash([18, 16]); line(); g.stroke(); g.setLineDash([]);
      }
    } else if (leg.mode === 'walk') {
      g.strokeStyle = 'rgba(255,255,255,0.95)'; g.lineWidth = 9; g.setLineDash([0.1, 24]); line(); g.stroke(); g.setLineDash([]);
    } else if (leg.mode === 'transit') {
      g.strokeStyle = 'rgba(255,255,255,0.95)'; g.lineWidth = 10; g.setLineDash([28, 20]); line(); g.stroke(); g.setLineDash([]);
    } else {
      g.strokeStyle = 'rgba(255,255,255,0.95)'; g.lineWidth = 20; line(); g.stroke();
      g.strokeStyle = '#FFD9BF'; g.lineWidth = 8; line(); g.stroke();
    }
    // label halfway along the line, nudged off the models
    const seg = pts.slice(1).map((p, k) => Math.hypot(p[0] - pts[k][0], p[1] - pts[k][1]));
    const total = seg.reduce((a, b) => a + b, 0);
    const pointAt = (frac: number): Pt => {
      let left = total * frac;
      for (let k = 0; k < seg.length; k++) { if (left <= seg[k] || k === seg.length - 1) { const u = seg[k] ? Math.min(1, left / seg[k]) : 0; return [pts[k][0] + (pts[k + 1][0] - pts[k][0]) * u, pts[k][1] + (pts[k + 1][1] - pts[k][1]) * u]; } left -= seg[k]; }
      return pts[0];
    };
    if (!s.edge && leg.mode === 'walk' && leg.minutes <= 2) return; // next door: the dotted line says enough
    const text = s.edge ? `${durTxt(leg.minutes)} da ${s.stop.town ?? s.stop.name}` : durTxt(leg.minutes);
    font(g, LEG, 'body', 700);
    const lw = g.measureText(text).width + LEG * 1.9, lh = LEG * 1.5;
    // try points along the line, on it and to either side, and keep the one nothing covers
    let best: Pt = pointAt(0.5), bestCost = Infinity;
    for (const fr of [0.5, 0.44, 0.56, 0.38, 0.62, 0.32, 0.68, 0.26, 0.74, 0.2, 0.8, 0.14, 0.86]) {
      const [px0, py0] = pointAt(fr);
      for (const off of [0]) { // always on the stretch it measures
        const c = cost({ x0: px0 - lw / 2, x1: px0 + lw / 2, y0: py0 + off - lh / 2, y1: py0 + off + lh / 2 }) + Math.abs(fr - 0.5) * 2500;
        if (c < bestCost) { bestCost = c; best = [px0, py0 + off]; }
      }
    }
    placed.push({ x0: best[0] - lw / 2, x1: best[0] + lw / 2, y0: best[1] - lh / 2, y1: best[1] + lh / 2 });
    labels.push({ x: best[0], y: best[1], mode: leg.mode === 'taxi' ? 'drive' : leg.mode, text });
  });

  mapBoxes.set(day, placed.slice());

  // where a model had to step aside: a small dot at the real place and a thread to the model
  for (const s of slots) {
    if (s.ax == null || s.ad == null) continue;
    const [x, y] = at(s), [ax, ay] = at({ x: s.ax, d: s.ad });
    if (Math.hypot(x - ax, y - ay) < 40) continue;
    g.strokeStyle = 'rgba(255,255,255,0.8)'; g.lineWidth = 4; g.setLineDash([10, 10]);
    g.beginPath(); g.moveTo(ax, ay); g.lineTo(x, y); g.stroke(); g.setLineDash([]);
    g.fillStyle = '#FFFFFF'; g.beginPath(); g.arc(ax, ay, 11, 0, Math.PI * 2); g.fill();
    g.fillStyle = hexA(ink, 0.6); g.beginPath(); g.arc(ax, ay, 5, 0, Math.PI * 2); g.fill();
  }

  // soft footprint under each model
  for (const s of slots) {
    const [x, y] = at(s);
    if (craft()) {
      // contact shadow: the card darkens where the model stands on it
      const rx = (FOOT * s.scale * K) / 2 + 26;
      g.save(); g.translate(x + 8, y + 4); g.scale(1, 0.34);
      const sh = g.createRadialGradient(0, 0, rx * 0.35, 0, 0, rx);
      sh.addColorStop(0, 'rgba(38,30,62,0.30)'); sh.addColorStop(1, 'rgba(38,30,62,0)');
      g.fillStyle = sh; g.beginPath(); g.arc(0, 0, rx, 0, Math.PI * 2); g.fill(); g.restore();
      continue;
    }
    const glow = g.createRadialGradient(x, y + 20, 4, x, y + 20, px(0.09));
    glow.addColorStop(0, 'rgba(255,255,255,0.4)'); glow.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = glow; g.fillRect(x - px(0.1), y + 20 - px(0.1), px(0.2), px(0.2));
  }

  // the base mark: a white disc with a little house, "Base" under it
  {
    const { x, y, inside } = base, acc = '#F2673F';
    if (!inside) { // an arrow toward it
      const a = Math.atan2(rby - y, rbx - x);
      g.save(); g.translate(x + Math.cos(a) * 48, y + Math.sin(a) * 48); g.rotate(a);
      g.fillStyle = acc; g.beginPath(); g.moveTo(16, 0); g.lineTo(-8, -14); g.lineTo(-8, 14); g.closePath(); g.fill(); g.restore();
    }
    g.fillStyle = 'rgba(40,30,70,0.22)'; g.beginPath(); g.arc(x + 3, y + 5, 32, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#FFFFFF'; g.beginPath(); g.arc(x, y, 32, 0, Math.PI * 2); g.fill();
    g.strokeStyle = acc; g.lineWidth = 5; g.beginPath(); g.arc(x, y, 29, 0, Math.PI * 2); g.stroke();
    g.fillStyle = acc; g.beginPath(); g.moveTo(x - 19, y - 2); g.lineTo(x, y - 19); g.lineTo(x + 19, y - 2); g.lineTo(x + 13, y - 2); g.lineTo(x + 13, y + 15); g.lineTo(x + 4, y + 15); g.lineTo(x + 4, y + 4); g.lineTo(x - 4, y + 4); g.lineTo(x - 4, y + 15); g.lineTo(x - 13, y + 15); g.lineTo(x - 13, y - 2); g.closePath(); g.fill();
    font(g, 36, 'body', 700); g.textAlign = 'center'; g.textBaseline = 'middle';
    const ly = !inside && rby > y ? y - 56 : y + 58; // clear of the arrow
    g.strokeStyle = 'rgba(255,255,255,0.92)'; g.lineWidth = 10; g.lineJoin = 'round'; g.strokeText('Base', x, ly);
    g.fillStyle = acc; g.fillText('Base', x, ly);
  }

  // the stops' names
  font(g, NAME, 'body', 700); g.textAlign = 'center'; g.textBaseline = 'middle';
  for (const n of names) {
    n.lines.forEach((l, k) => {
      const y = n.box.y0 + 9 + NAME_LH * (k + 0.5) + 2;
      g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = 10; g.lineJoin = 'round'; g.strokeText(l, n.cx, y);
      g.fillStyle = ink; g.fillText(l, n.cx, y);
    });
  }

  // leg labels on top: pictogram + minutes in a small white pill on the stretch
  for (const l of labels) {
    font(g, LEG, 'body', 700);
    const tw = g.measureText(l.text).width, h = LEG * 1.5, w = tw + LEG * 1.9;
    const x = Math.max(8, Math.min(PX - w - 8, l.x - w / 2)), y = Math.max(8, Math.min(H - h - 8, l.y - h / 2));
    g.fillStyle = 'rgba(60,40,90,0.2)'; g.beginPath(); g.roundRect(x + 2, y + 4, w, h, h / 2); g.fill();
    g.fillStyle = '#FFFFFF'; g.beginPath(); g.roundRect(x, y, w, h, h / 2); g.fill();
    legIcon(g, l.mode, x + LEG * 0.8, y + h / 2, LEG * 0.82, ink);
    g.fillStyle = ink; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText(l.text, x + LEG * 1.45, y + h / 2 + 2);
  }

  // north (the map may be turned to fit the page): a small compass, the letter kept upright
  g.save(); g.translate(120, H - 130);
  g.fillStyle = 'rgba(255,255,255,0.9)'; g.beginPath(); g.arc(0, 0, 64, 0, Math.PI * 2); g.fill();
  g.save(); g.rotate(f.north);
  g.fillStyle = hexA(ink, 0.8); g.beginPath(); g.moveTo(0, -50); g.lineTo(17, 6); g.lineTo(0, -4); g.lineTo(-17, 6); g.closePath(); g.fill();
  g.fillStyle = hexA(ink, 0.3); g.beginPath(); g.moveTo(0, 46); g.lineTo(17, 6); g.lineTo(0, 14); g.lineTo(-17, 6); g.closePath(); g.fill();
  g.restore();
  font(g, 42, 'body', 700); g.fillStyle = ink; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('N', Math.sin(f.north) * 92, -Math.cos(f.north) * 92);
  g.restore();
}


function drawPath(g: CanvasRenderingContext2D, day: Day) {
  const slots = dayLayout(day);
  const cxOf = (x: number) => (x + S / 2) * K;
  const pts: [number, number][] = [[0, px(0.36)], ...slots.map((s) => [cxOf(s.x), px(s.d + 0.035)] as [number, number]), [PX, px(0.36)]];
  g.strokeStyle = 'rgba(255,255,255,0.95)'; g.lineWidth = 8; g.lineCap = 'round'; g.setLineDash([0.1, 22]);
  g.beginPath(); g.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], mx = (x0 + x1) / 2;
    g.bezierCurveTo(mx, y0, mx, y1, x1, y1);
  }
  g.stroke(); g.setLineDash([]);
  // names and times live in the UI panel; the page keeps only the path and a soft footprint
  for (const s of slots) {
    const glow = g.createRadialGradient(cxOf(s.x), px(s.d + 0.02), 4, cxOf(s.x), px(s.d + 0.02), px(0.09));
    glow.addColorStop(0, 'rgba(255,255,255,0.35)'); glow.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = glow; g.fillRect(cxOf(s.x) - px(0.1), px(s.d + 0.02) - px(0.1), px(0.2), px(0.2));
  }
}

function hexA(hex: string, a: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
/** k < 0 darkens toward black, k > 0 lightens toward white. */
function shadeHex(hex: string, k: number) {
  const n = parseInt(hex.slice(1), 16), to = k < 0 ? 0 : 255, a = Math.abs(k);
  const c = (v: number) => Math.round(v + (to - v) * a);
  return `rgb(${c((n >> 16) & 255)},${c((n >> 8) & 255)},${c(n & 255)})`;
}

// ── Diorama: cover, endpaper map, credits, pocket ─────────────────────
function skyScene(g: CanvasRenderingContext2D, W: number, Hh: number, t: Theme, horizon = 0.62) {
  const L = t.look!;
  const sky = g.createLinearGradient(0, 0, 0, Hh * horizon);
  sky.addColorStop(0, L.sky[0]); sky.addColorStop(1, L.sky[1]);
  g.fillStyle = sky; g.fillRect(0, 0, W, Hh);
  const sx = W * 0.74, sy = Hh * 0.26, r = W * 0.07;
  const glow = g.createRadialGradient(sx, sy, r * 0.5, sx, sy, r * 3.4);
  glow.addColorStop(0, hexA(L.sun, 0.55)); glow.addColorStop(1, hexA(L.sun, 0));
  g.fillStyle = glow; g.fillRect(0, 0, W, Hh);
  g.fillStyle = L.sun; g.beginPath(); g.arc(sx, sy, r, 0, Math.PI * 2); g.fill();
  const ridge = (pts: number[][], color: string) => {
    g.fillStyle = color; g.beginPath(); g.moveTo(0, Hh);
    for (const [x, y] of pts) g.lineTo(x * W, y * Hh);
    g.lineTo(W, Hh); g.closePath(); g.fill();
  };
  ridge([[0, horizon - 0.06], [0.12, horizon - 0.16], [0.22, horizon - 0.1], [0.36, horizon - 0.24], [0.5, horizon - 0.12], [0.62, horizon - 0.2], [0.76, horizon - 0.1], [0.88, horizon - 0.18], [1, horizon - 0.12]], L.hills[0]);
  ridge([[0, horizon - 0.02], [0.16, horizon - 0.08], [0.3, horizon - 0.03], [0.46, horizon - 0.1], [0.62, horizon - 0.03], [0.78, horizon - 0.08], [1, horizon - 0.04]], L.hills[1]);
  g.fillStyle = L.sea; g.fillRect(0, Hh * horizon, W, Hh * 0.08);
  const gr = g.createLinearGradient(0, Hh * (horizon + 0.08), 0, Hh);
  gr.addColorStop(0, L.ground[0]); gr.addColorStop(1, L.ground[1]);
  g.fillStyle = gr; g.fillRect(0, Hh * (horizon + 0.08), W, Hh);
}

export function drawDioramaCover(trip: Trip, t: Theme) {
  const { c, g } = sheet(PX, H);
  skyScene(g, PX, H, t, 0.78);
  g.textAlign = 'center';
  g.shadowColor = 'rgba(255,255,255,0.45)'; g.shadowBlur = 30;
  g.fillStyle = t.palette.ink;
  font(g, 230, 'display', 700); g.fillText(trip.title, PX * 0.42, H * 0.38);
  g.shadowBlur = 16;
  if (trip.subtitle) { font(g, 52, 'body', 500); g.fillStyle = hexA(t.palette.ink, 0.8); g.fillText(trip.subtitle, PX * 0.42, H * 0.49); }
  g.shadowColor = 'transparent';
  font(g, 44, 'body', 600); g.fillStyle = hexA(t.palette.ink, 0.75);
  g.fillText(fmtRange(trip), PX / 2, H * 0.94);
  return c;
}

export function drawDioramaBack(t: Theme) {
  const { c, g } = sheet(256, 256);
  const gr = g.createLinearGradient(0, 0, 0, 256);
  gr.addColorStop(0, t.look!.sky[1]); gr.addColorStop(1, t.look!.sky[0]);
  g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
  return c;
}

/** Inside cover / credits: soft ground with a few words in the centre. */
export function drawDioramaGround(t: Theme, lines: string[]) {
  const L = t.look!;
  const { c, g } = sheet(PX, H);
  const gr = g.createLinearGradient(0, 0, 0, H);
  gr.addColorStop(0, L.ground[0]); gr.addColorStop(1, L.ground[1]);
  g.fillStyle = gr; g.fillRect(0, 0, PX, H);
  g.fillStyle = 'rgba(255,255,255,0.35)';
  for (let y = 40; y < H; y += 60) for (let x = (y / 60) % 2 ? 30 : 60; x < PX; x += 60) { g.beginPath(); g.arc(x, y, 3, 0, Math.PI * 2); g.fill(); }
  g.textAlign = 'center'; g.fillStyle = hexA(t.palette.ink, 0.72);
  lines.forEach((l, i) => { font(g, i === 0 ? 76 : 40, i === 0 ? 'display' : 'body', i === 0 ? 600 : 400); g.fillText(l, PX / 2, H * 0.42 + i * 70); });
  return c;
}

export const DAY_COLORS = ['#FF8A9A', '#FF9670', '#6FC195', '#8FA6E2', '#B597CF'];

/**
 * Endpaper map: the sea and a few town names for orientation, each day's route as a soft
 * coloured line, numbered pins you can tap.
 */
export function drawDioramaMap(trip: Trip, t: Theme): { canvas: HTMLCanvasElement; hits: MapHit[] } {
  const L = t.look!;
  const { c, g } = sheet(PX, H);
  const bg = g.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, L.sky[1]); bg.addColorStop(1, L.ground[1]);
  g.fillStyle = bg; g.fillRect(0, 0, PX, H);
  // Travel-map projection: true directions from the base, distances compressed (d^0.5) so a
  // dense town centre and a day trip 40 km away both stay readable on one page.
  const kx = Math.cos((trip.base.lat * Math.PI) / 180);
  const local = (p: { lat: number; lng: number }) => {
    const dx = (p.lng - trip.base.lng) * kx, dy = p.lat - trip.base.lat;
    const r = Math.hypot(dx, dy), k = r > 0 ? Math.pow(r, 0.5) / r : 0;
    return [dx * k, dy * k] as const;
  };
  const onMap = (d: Trip['days'][number]) => d.stops.filter((s) => !s.enRoute);
  const all = trip.days.flatMap(onMap).map(local).concat([[0, 0] as const]);
  const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const mx = px(0.12), my = px(0.09), mw = PX - 2 * mx, mh = H - 2 * my;
  const sc = Math.min(mw / ((x1 - x0) || 1e-6), mh / ((y1 - y0) || 1e-6));
  const ox = mx + (mw - (x1 - x0) * sc) / 2, oy = my + (mh - (y1 - y0) * sc) / 2;
  const proj = (p: { lat: number; lng: number }) => { const [lx, ly] = local(p); return [ox + (lx - x0) * sc, oy + (y1 - ly) * sc] as const; };
  const [bx, by] = proj(trip.base);
  type Pt = readonly [number, number];
  const polyline = (pts: Pt[]) => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); };
  const smoothLine = (pts: Pt[]) => {
    g.beginPath(); g.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) {
      const [ax, ay] = pts[i - 1], [bx, by] = pts[i];
      g.quadraticCurveTo(ax, ay, (ax + bx) / 2, (ay + by) / 2);
      if (i === pts.length - 1) g.lineTo(bx, by);
    }
    g.stroke();
  };
  g.lineCap = 'round'; g.lineJoin = 'round';

  // Sea. The coast is densified before projecting so the d^0.5 squeeze bends it like the
  // routes, carried straight on past both ends, then closed with a wide arc around the page
  // on whichever side does not hold the base (the base is always on land).
  const coast = trip.map?.coast ?? [];
  if (coast.length > 1) {
    const shore: Pt[] = [];
    coast.forEach(([lat, lng], i) => {
      const [pLat, pLng] = coast[Math.max(0, i - 1)];
      for (let k = i ? 1 : 8; k <= 8; k++) shore.push(proj({ lat: pLat + ((lat - pLat) * k) / 8, lng: pLng + ((lng - pLng) * k) / 8 }));
    });
    const far = 4 * (PX + H);
    const onward = (a: Pt, b: Pt): Pt => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [b[0] + ((b[0] - a[0]) / l) * far, b[1] + ((b[1] - a[1]) / l) * far]; };
    const s0 = onward(shore[1], shore[0]), s1 = onward(shore[shore.length - 2], shore[shore.length - 1]);
    const side = (turn: 1 | -1) => {
      const p = new Path2D();
      [s0, ...shore, s1].forEach(([x, y], i) => (i ? p.lineTo(x, y) : p.moveTo(x, y)));
      const a0 = Math.atan2(s1[1] - H / 2, s1[0] - PX / 2), a1 = Math.atan2(s0[1] - H / 2, s0[0] - PX / 2);
      const da = ((((a1 - a0) * turn) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) * turn; // a0 → a1, one way round
      for (let k = 0; k <= 24; k++) { const a = a0 + (da * k) / 24; p.lineTo(PX / 2 + Math.cos(a) * 2 * far, H / 2 + Math.sin(a) * 2 * far); }
      p.closePath();
      return p;
    };
    const sea = [side(1), side(-1)].find((p) => !g.isPointInPath(p, bx, by)) ?? side(1);
    g.fillStyle = hexA(L.sea, 0.5); g.fill(sea);
    g.strokeStyle = 'rgba(255,255,255,0.3)'; g.lineWidth = 20; polyline(shore);
    g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 5; polyline(shore);
  }

  trip.days.forEach((d, i) => {
    const col = DAY_COLORS[i % DAY_COLORS.length];
    const pts = onMap(d).map(proj);
    if (!pts.length) return;
    g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 22; smoothLine(pts);
    g.strokeStyle = col; g.lineWidth = 10; smoothLine(pts);
    for (const [sx, sy] of pts) { g.fillStyle = '#FFFFFF'; g.beginPath(); g.arc(sx, sy, 15, 0, Math.PI * 2); g.fill(); g.fillStyle = col; g.beginPath(); g.arc(sx, sy, 8, 0, Math.PI * 2); g.fill(); }
  });

  // Areas the pins must keep clear of: stops, town names, the base marker with its pill.
  type Box = { x: number; y: number; w: number; h: number };
  const boxes: Box[] = trip.days.flatMap((d) => onMap(d).map(proj)).map(([x, y]) => ({ x: x - 16, y: y - 16, w: 32, h: 32 }));
  const overlaps = (b: Box) => boxes.some((o) => b.x < o.x + o.w && o.x < b.x + b.w && b.y < o.y + o.h && o.y < b.y + b.h);
  // town names: dark ink in a white halo (readable on pink and on the sea), just above their point
  g.save();
  font(g, 64, 'body', 600); g.textAlign = 'center'; g.lineJoin = 'round';
  for (const l of trip.map?.labels ?? []) {
    const [x, y] = proj(l), lw = g.measureText(l.name).width;
    g.strokeStyle = 'rgba(255,255,255,0.92)'; g.lineWidth = 14; g.strokeText(l.name, x, y - 30);
    g.fillStyle = '#3B2F55'; g.fillText(l.name, x, y - 30);
    boxes.push({ x: x - lw / 2 - 7, y: y - 84, w: lw + 14, h: 66 });
  }
  g.restore();
  font(g, 48, 'body', 700);
  const bw = g.measureText('Base').width + 48;
  const bpx = Math.min(PX - 16 - bw, Math.max(16, bx - bw / 2)), bpy = Math.min(H - 82, by + 32);
  boxes.push({ x: Math.min(bx - 26, bpx), y: by - 26, w: Math.max(52, bw), h: bpy + 66 - (by - 26) });

  // Pins: tried on a widening spiral above the day's middle stop until pin + title pill
  // overlap nothing already placed; the pill flips to the pin's left near the right edge.
  const PR = 60, GAP = 14;
  const hits: MapHit[] = [];
  trip.days.forEach((d, i) => {
    const col = DAY_COLORS[i % DAY_COLORS.length];
    const near = onMap(d).length ? onMap(d) : d.stops;
    const [sx, sy] = proj(near[Math.floor(near.length / 2)]);
    font(g, 54, 'body', 600);
    const lw = g.measureText(d.title).width + 56;
    let x = 0, y = 0, left = false, box: Box = { x: 0, y: 0, w: 0, h: 0 };
    for (let k = 0; k < 48; k++) {
      const a = -Math.PI / 2 + k * 2.4, r = 90 + k * 14;
      x = Math.min(PX - PR - 16, Math.max(PR + 16, sx + Math.cos(a) * r));
      y = Math.min(H - PR - 16, Math.max(PR + 16, sy + Math.sin(a) * r));
      left = x + PR + GAP + lw > PX - 16;
      box = { x: left ? x - PR - GAP - lw : x - PR, y: y - PR, w: 2 * PR + GAP + lw, h: 2 * PR };
      if (!overlaps(box)) break;
    }
    boxes.push(box);
    g.fillStyle = 'rgba(60,30,80,0.2)'; g.beginPath(); g.ellipse(x + 8, y + 16, PR + 4, 20, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = col; g.beginPath(); g.arc(x, y, PR, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#FFFFFF'; g.lineWidth = 9; g.stroke();
    g.fillStyle = '#FFFFFF'; g.textAlign = 'center'; font(g, 68, 'display', 700); g.fillText(String(i + 1), x, y + 24);
    font(g, 54, 'body', 600);
    const lx = left ? x - PR - GAP - lw : x + PR + GAP;
    g.fillStyle = 'rgba(255,255,255,0.92)'; g.beginPath(); g.roundRect(lx, y - 40, lw, 80, 40); g.fill();
    g.fillStyle = t.palette.ink; g.textAlign = 'left'; g.fillText(d.title, lx + 28, y + 19);
    hits.push({ dayIndex: i, ...box });
  });

  g.fillStyle = '#FFFFFF'; g.beginPath(); g.roundRect(bx - 24, by - 24, 48, 48, 10); g.fill();
  g.fillStyle = t.palette.ink; g.beginPath(); g.roundRect(bx - 14, by - 14, 28, 28, 6); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.94)'; g.beginPath(); g.roundRect(bpx, bpy, bw, 66, 33); g.fill();
  g.fillStyle = t.palette.ink; g.textAlign = 'center'; font(g, 48, 'body', 700); g.fillText('Base', bpx + bw / 2, bpy + 49);
  return { canvas: c, hits };
}

export function drawDioramaPocket(w: number, h: number) {
  const W = 1024, Hh = Math.round((W * h) / w), { c, g } = sheet(W, Hh);
  const gr = g.createLinearGradient(0, 0, 0, Hh);
  gr.addColorStop(0, '#FFB48A'); gr.addColorStop(1, '#FF8A9A');
  g.fillStyle = gr; g.fillRect(0, 0, W, Hh);
  g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(0, 0, W, 12);
  g.fillStyle = '#FFFFFF'; g.textAlign = 'center'; font(g, 64, 'display', 600); g.fillText('Prenotazioni', W / 2, Hh * 0.6);
  return c;
}

/**
 * Pocket card face. On the 3D pocket a card is a few centimetres wide and its lower half is
 * inside the pocket, so the name comes first, as large as two lines allow, and the day is a
 * small badge at the bottom; the notes live in the UI list.
 */
export function drawDioramaCard(lines: { title: string; when: string; notes: string }, t: Theme, w = 512, h = 320) {
  const { c, g } = sheet(w, h, '#FFFFFF');
  const top = g.createLinearGradient(0, 0, w, 0);
  top.addColorStop(0, '#FFB48A'); top.addColorStop(1, '#FF8A9A');
  g.fillStyle = top; g.fillRect(0, 0, w, 22);
  // title: the largest size (104 → 60 px) at which it fits in two lines
  const maxW = w - 60;
  let size = 104;
  for (; size > 60; size -= 4) {
    font(g, size, 'display', 700);
    const rows = wrap(g, lines.title, maxW);
    if (rows.length <= 2 && rows.every((r) => g.measureText(r).width <= maxW)) break;
  }
  font(g, size, 'display', 700); g.fillStyle = t.palette.ink; g.textAlign = 'left';
  paragraph(g, lines.title, 30, 30 + size * 0.82, maxW, size * 1.02, 2);
  // day badge
  font(g, 28, 'body', 600);
  const bw = Math.min(w - 60, g.measureText(lines.when).width + 32);
  g.fillStyle = '#C4466B'; g.beginPath(); g.roundRect(30, h - 70, bw, 44, 22); g.fill();
  g.fillStyle = '#FFFFFF'; g.fillText(lines.when, 46, h - 38, bw - 32);
  return c;
}
