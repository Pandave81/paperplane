// Printed page art, drawn on 2D canvases and mapped onto the leaves.
// Everything here is "ink on paper": flat colour, no gradients, slight wobble.
import type { Day, Theme, Trip } from '../types.ts';
import { dayLayout, E, K, PX, S, WALL } from './layout.ts';
import { fmtDayLong, fmtRange, daysUntil } from '../core/time.ts';

export interface WeatherDay { min: number; max: number; code: number; rainMax: number; kind: 'forecast' | 'climate'; ageH?: number }

const H = Math.round(E * K); // page canvas height in px
let fonts = { display: 'serif', body: 'sans-serif' };

export async function loadFonts(theme: Theme) {
  const fam = (f: string) => f.replace(/ /g, '+');
  const href = `https://fonts.googleapis.com/css2?family=${fam(theme.typography.display)}:ital,wght@0,400;0,700;1,400&family=${fam(theme.typography.body)}:wght@400;500;700&display=swap`;
  const link = Object.assign(document.createElement('link'), { rel: 'stylesheet', href });
  document.head.append(link);
  fonts = { display: `"${theme.typography.display}", Georgia, serif`, body: `"${theme.typography.body}", system-ui, sans-serif` };
  document.documentElement.style.setProperty('--font-display', fonts.display);
  document.documentElement.style.setProperty('--font-body', fonts.body);
  // Once the service worker controls the page, fetch the font CSS and files again so the
  // runtime cache keeps them: the first visit's requests happened before it was active.
  const warm = async () => {
    try {
      const css = await (await fetch(href)).text();
      for (const m of css.matchAll(/url\((https:[^)]+)\)/g)) fetch(m[1], { mode: 'no-cors' }).catch(() => {});
    } catch { /* offline: nothing to warm */ }
  };
  if (navigator.serviceWorker?.controller) warm();
  else navigator.serviceWorker?.addEventListener('controllerchange', warm, { once: true });
  await new Promise((r) => (link.onload = link.onerror = r));
  await Promise.allSettled([
    document.fonts.load(`700 40px ${fonts.display}`), document.fonts.load(`400 40px ${fonts.display}`),
    document.fonts.load(`italic 400 40px ${fonts.display}`),
    document.fonts.load(`400 20px ${fonts.body}`), document.fonts.load(`700 20px ${fonts.body}`),
  ]);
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
  const pts = trip.days.flatMap((d) => d.stops).concat([{ ...trip.base } as any]);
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
  const { c, g } = sheet(160, 256, t.palette.accent);
  g.fillStyle = t.palette.paper; g.textAlign = 'center'; g.textBaseline = 'middle';
  font(g, 92, 'display', 700); g.fillText('B', 80, 92);
  font(g, 30, 'body', 700); g.fillText('tira', 80, 176);
  g.strokeStyle = t.palette.paper; g.lineWidth = 4;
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
