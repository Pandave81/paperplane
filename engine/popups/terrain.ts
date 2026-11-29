// Backdrop layers that stand just in front of the wall (floating layers:
// parallel folds very close to the spine), chosen by theme.terrain.
// Units match archetypes: w, h in footprint units; the backdrop spans the page.
import type { Theme } from '../types.ts';
import type { PanelDef } from './archetypes.ts';
import { FOOT, S } from '../book/layout.ts';

const W = (S * 0.98) / FOOT;

const hills = 'M0,100 V62 C10,40 20,36 30,48 C40,30 52,26 62,44 C72,34 84,30 92,46 C96,50 98,52 100,54 V100 Z';
const mountains = 'M0,100 V70 L12,40 L22,56 L36,18 L50,50 L60,34 L74,58 L86,26 L100,60 V100 Z';
const waves = 'M0,100 V50 Q5,30 10,50 T20,50 T30,50 T40,50 T50,50 T60,50 T70,50 T80,50 T90,50 T100,50 V100 Z';
const lagoon = 'M0,100 V60 H20 V48 H24 V60 H50 V40 H54 V60 H78 V52 H82 V60 H100 V100 Z';
// diorama: clean faceted ridges and a flat sea band
const ridgeBack = 'M0,100 V52 L12,30 L22,42 L36,14 L50,40 L62,24 L76,44 L88,28 L100,40 V100 Z';
const ridgeFront = 'M0,100 V66 L16,52 L30,62 L46,46 L62,62 L78,50 L100,60 V100 Z';
const seaBand = 'M0,100 V40 H100 V100 Z';

export function terrainPanels(t: Theme): (PanelDef & { d: number })[] {
  const layer = (path: string, h: number, d: number, color: PanelDef['color'], hex?: string) => ({ hinge: 'parallel' as const, path, w: W, h, d, color, hex });
  if (t.look) {
    const L = t.look;
    if (t.terrain === 'flat') return [];
    const withSea = t.terrain === 'coast' || t.terrain === 'coast-hills' || t.terrain === 'lagoon';
    return [
      layer(ridgeBack, t.terrain === 'mountains' ? 1.5 : 1.1, 0.015, 1, L.hills[0]),
      layer(ridgeFront, 0.7, 0.04, 1, L.hills[1]),
      ...(withSea ? [layer(seaBand, 0.32, 0.07, 'accent', L.sea)] : []),
    ];
  }
  switch (t.terrain) {
    case 'flat': return [];
    case 'hills': return [layer(hills, 0.9, 0.02, 1)];
    case 'mountains': return [layer(mountains, 1.3, 0.02, 1), layer(hills, 0.6, 0.05, 1)];
    case 'coast': return [layer(waves, 0.45, 0.04, 'accent')];
    case 'lagoon': return [layer(lagoon, 0.7, 0.02, 2), layer(waves, 0.3, 0.05, 'accent')];
    case 'coast-hills': default: return [layer(hills, 0.85, 0.02, 1), layer(waves, 0.38, 0.05, 'accent')];
  }
}
