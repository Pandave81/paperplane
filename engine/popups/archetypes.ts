// Archetypes are data, not models: each panel is a 2D silhouette (SVG path in a
// 100×100 box, y down, base on y=100) with optional ink detail strokes. The
// engine extrudes nothing: it cuts the silhouette and folds it with the page.
//   hinge  parallel → stands on the floor parallel to the wall (box fold + hidden strut)
//          layer    → printed flat on the floor (shadows, paving, water)
//   w, h   size in footprint units (1 = the stop's footprint width)
//   dx     offset along the spine, dz extra distance from the spine (toward the camera)
//   color  palette.secondary index, or 'accent' | 'paper' | 'ink'
import type { ArchetypeId } from '../types.ts';

export type ColorSlot = 0 | 1 | 2 | 'accent' | 'paper' | 'ink';
export interface PanelDef {
  path: string;
  ink?: string;
  hinge: 'parallel' | 'layer';
  w: number;
  h: number;
  dx?: number;
  dz?: number;
  color: ColorSlot;
  hex?: string; // explicit colour (terrain layers in the diorama look)
  /** Paper craft: the piece is a box this deep (footprint units) instead of a flat card: a building's body. */
  deep?: number;
  /** Paper craft: colour of the roof cards laid on the body's top edges (needs deep). */
  roof?: string;
}
export interface ArchetypeDef { id: ArchetypeId; panels: PanelDef[] }

export const ARCHETYPES: Record<ArchetypeId, ArchetypeDef> = {
  castle: {
    id: 'castle',
    panels: [
      { hinge: 'parallel', w: 1, h: 0.62, color: 2, deep: 0.45,
        path: 'M0,100 V18 H6 V10 H12 V18 H18 V10 H24 V18 H30 V36 H38 V30 H44 V36 H50 V30 H56 V36 H62 V30 H70 V18 H76 V10 H82 V18 H88 V10 H94 V18 H100 V100 Z',
        ink: 'M13,34 v10 M87,34 v10 M30,52 H70 M14,60 v8 M86,60 v8' },
      { hinge: 'parallel', w: 0.62, h: 0.34, dz: 0.03, color: 0,
        path: 'M0,100 V20 H10 V10 H20 V20 H30 V10 H40 V20 H50 V10 H60 V20 H70 V10 H80 V20 H90 V10 H100 V20 V100 Z',
        ink: 'M38,100 V62 Q50,44 62,62 V100 M20,40 v10 M80,40 v10' },
    ],
  },
  tower: {
    id: 'tower',
    panels: [
      { hinge: 'parallel', w: 0.36, h: 0.95, color: 2, deep: 0.32,
        path: 'M18,100 V26 H10 V20 L50,0 L90,20 V26 H82 V100 Z',
        ink: 'M36,34 V44 Q50,36 64,44 V34 M30,60 H70 M42,74 v12 M58,74 v12' },
      { hinge: 'parallel', w: 0.9, h: 0.3, dz: 0.03, color: 0,
        path: 'M0,100 V40 L12,28 L24,40 V34 H40 V24 L52,14 L64,24 V36 H80 V30 H100 V100 Z',
        ink: 'M10,60 v12 M30,56 v12 M56,52 v12 M88,58 v12' },
    ],
  },
  dome: {
    id: 'dome',
    panels: [
      { hinge: 'parallel', w: 0.86, h: 0.78, color: 1, deep: 0.5,
        path: 'M10,100 V58 H18 V52 C18,24 34,12 46,10 V2 H54 V10 C66,12 82,24 82,52 V58 H90 V100 Z',
        ink: 'M30,52 C32,30 40,20 50,18 C60,20 68,30 70,52 M50,18 V52 M24,70 v14 M38,70 v14 M62,70 v14 M76,70 v14' },
      { hinge: 'parallel', w: 1, h: 0.26, dz: 0.03, color: 'accent',
        path: 'M0,100 V40 H100 V100 Z',
        ink: 'M0,60 H100 M12,72 v14 M30,72 v14 M50,72 v14 M70,72 v14 M88,72 v14' },
    ],
  },
  arch: {
    id: 'arch',
    panels: [
      { hinge: 'parallel', w: 0.9, h: 0.6, color: 2, deep: 0.26,
        path: 'M0,100 V22 H6 V14 H94 V22 H100 V100 H72 V62 C72,44 62,36 50,36 C38,36 28,44 28,62 V100 Z',
        ink: 'M6,22 H94 M8,30 H92 M14,44 v40 M86,44 v40' },
    ],
  },
  bridge: {
    id: 'bridge',
    panels: [
      { hinge: 'parallel', w: 1.1, h: 0.36, color: 2, deep: 0.2,
        path: 'M0,100 V30 H100 V100 H90 C88,72 72,60 60,60 C52,60 50,66 50,66 C50,66 48,60 40,60 C28,60 12,72 10,100 Z',
        ink: 'M0,40 H100 M20,30 V40 M40,30 V40 M60,30 V40 M80,30 V40' },
      { hinge: 'layer', w: 1.2, h: 0.3, dz: 0.02, color: 0, path: 'M0,30 Q25,10 50,30 T100,30 V70 Q75,90 50,70 T0,70 Z' },
    ],
  },
  lighthouse: {
    id: 'lighthouse',
    panels: [
      { hinge: 'parallel', w: 0.34, h: 0.95, color: 'paper', deep: 0.3,
        path: 'M26,100 L36,30 H30 V22 H38 V12 L50,4 L62,12 V22 H70 V30 H64 L74,100 Z',
        ink: 'M33,50 H67 M31,70 H69 M42,22 V30 M58,22 V30' },
      { hinge: 'parallel', w: 1, h: 0.22, dz: 0.03, color: 1,
        path: 'M0,100 V60 Q20,30 40,52 Q60,24 80,50 Q90,40 100,46 V100 Z' },
    ],
  },
  'ferris-wheel': {
    id: 'ferris-wheel',
    panels: [
      { hinge: 'parallel', w: 0.9, h: 0.95, color: 'paper',
        path: 'M50,4 A40,40 0 1 1 49.9,4 Z M36,100 L48,86 H52 L64,100 Z',
        ink: 'M50,10 V82 M14,44 H86 M24,18 L76,70 M76,18 L24,70 M50,44 m-8,0 a8,8 0 1 0 16,0 a8,8 0 1 0 -16,0' },
    ],
  },
  colonnade: {
    id: 'colonnade',
    panels: [
      { hinge: 'parallel', w: 1, h: 0.62, color: 'paper', deep: 0.45, roof: '#C9B79C',
        path: 'M4,100 V42 H0 V36 L50,8 L100,36 V42 H96 V100 Z',
        // columns and frieze as closed shapes so the diorama look can cut them as volumes
        ink: 'M0,42 H100 M10,48 h5 v44 h-5 z M26,48 h5 v44 h-5 z M42,48 h5 v44 h-5 z M53,48 h5 v44 h-5 z M69,48 h5 v44 h-5 z M85,48 h5 v44 h-5 z M4,94 H96 M42,28 a8,4 0 1 0 16,0 a8,4 0 1 0 -16,0 z' },
      { hinge: 'layer', w: 1.1, h: 0.18, dz: 0.03, color: 0, path: 'M0,0 H100 V100 H0 Z' },
    ],
  },
  'house-row': {
    id: 'house-row',
    panels: [
      { hinge: 'parallel', w: 1, h: 0.5, color: 2, deep: 0.36, roof: '#C8553D',
        path: 'M0,100 V44 L12,30 L24,44 V36 H38 V22 H52 V40 L64,28 L76,40 V32 H88 V46 H100 V100 Z',
        ink: 'M6,56 h6 v8 h-6 z M42,32 h6 v8 h-6 z M42,56 h6 v8 h-6 z M64,52 h6 v8 h-6 z M90,58 h5 v8 h-5 z M24,70 v30 h8 v-30 z' },
      { hinge: 'parallel', w: 0.7, h: 0.28, dz: 0.03, dx: 0.12, color: 0,
        path: 'M0,100 V38 L16,22 L32,38 V30 H58 V44 L76,28 L100,44 V100 Z',
        ink: 'M10,56 h8 v10 h-8 z M40,50 h8 v10 h-8 z M70,58 h8 v10 h-8 z' },
    ],
  },
  'tree-cluster': {
    id: 'tree-cluster',
    panels: [
      { hinge: 'parallel', w: 1, h: 0.6, color: 1,
        path: 'M8,100 V80 C-4,74 0,52 16,50 C12,30 34,22 44,34 C48,10 76,10 78,32 C96,28 104,52 90,62 C100,76 88,90 76,84 V100 H56 V86 C50,92 40,92 36,86 V100 Z',
        ink: 'M24,60 q6,-4 12,0 M58,40 q6,-4 12,0 M70,64 q6,-4 12,0' },
      { hinge: 'parallel', w: 0.5, h: 0.32, dz: 0.03, dx: -0.2, color: 1,
        path: 'M30,100 V82 C10,80 6,56 22,48 C24,28 56,22 66,40 C88,40 96,66 80,78 C74,86 62,86 58,82 V100 Z' },
    ],
  },
  'sea-waves': {
    id: 'sea-waves',
    panels: [
      { hinge: 'parallel', w: 1.1, h: 0.3, color: 'accent',
        path: 'M0,100 V40 Q12,20 25,40 T50,40 T75,40 T100,40 V100 Z', ink: 'M10,62 q8,-6 16,0 M46,70 q8,-6 16,0 M76,60 q8,-6 16,0' },
      { hinge: 'parallel', w: 1.1, h: 0.2, dz: 0.03, color: 0,
        path: 'M0,100 V44 Q12,24 25,44 T50,44 T75,44 T100,44 V100 Z' },
      { hinge: 'parallel', w: 0.5, h: 0.42, dz: -0.03, dx: 0.25, color: 'paper',
        path: 'M20,100 V60 L50,8 L80,60 V100 Z', ink: 'M50,8 V100' },
    ],
  },
  mountain: {
    id: 'mountain',
    panels: [
      { hinge: 'parallel', w: 1.1, h: 0.6, color: 1,
        path: 'M0,100 L26,40 L38,54 L60,10 L80,46 L90,36 L100,100 Z',
        ink: 'M60,10 L52,26 L58,24 L62,30 L68,22 Z' },
      { hinge: 'parallel', w: 0.9, h: 0.3, dz: 0.03, color: 2,
        path: 'M0,100 V60 L12,48 L24,60 V54 H40 L48,40 L58,54 H70 V62 L84,48 L100,62 V100 Z',
        ink: 'M12,70 h6 v8 h-6 z M60,70 h6 v8 h-6 z' },
    ],
  },
  'generic-building': {
    id: 'generic-building',
    panels: [
      { hinge: 'parallel', w: 0.66, h: 0.62, color: 2, deep: 0.5, roof: '#E07A5F',
        path: 'M10,100 V34 L50,12 L90,34 V100 Z',
        ink: 'M24,46 h10 v12 h-10 z M45,46 h10 v12 h-10 z M66,46 h10 v12 h-10 z M24,68 h10 v12 h-10 z M66,68 h10 v12 h-10 z M44,100 V72 h12 V100' },
    ],
  },
  // Food stops get their own silhouettes so breakfast and dinner read apart from the houses.
  cafe: {
    id: 'cafe',
    panels: [
      { hinge: 'parallel', w: 0.6, h: 0.5, color: 'paper', deep: 0.42, roof: '#8FB8C9',
        path: 'M10,100 V24 H6 V16 H94 V24 H90 V100 Z',
        ink: 'M22,32 h14 v14 h-14 z M43,32 h14 v14 h-14 z M64,32 h14 v14 h-14 z M18,74 h36 v22 h-36 z M62,72 h16 v28 h-16 z' },
      // striped awning over the shop window: same box as the facade, floating at its height
      { hinge: 'parallel', w: 0.6, h: 0.5, dz: 0.02, color: 'accent',
        path: 'M14,56 H86 L92,66 Q85,73 78,66 Q71,73 64,66 Q57,73 50,66 Q43,73 36,66 Q29,73 22,66 Q15,73 8,66 Z',
        ink: 'M26,56 H38 L36,66 H22 Z M50,56 H62 L64,66 H50 Z M74,56 H86 L92,66 H78 Z' },
      // table under a parasol, a chair each side, out on the pavement
      { hinge: 'parallel', w: 0.42, h: 0.36, dz: 0.07, dx: 0.3, color: 1,
        path: 'M8,34 Q50,0 92,34 H52 V70 H78 V76 H53 V96 H60 V100 H40 V96 H47 V76 H22 V70 H48 V34 Z M10,100 V62 H14 V80 H28 V84 H26 V100 H23 V84 H14 V100 Z M90,100 V62 H86 V80 H72 V84 H74 V100 H77 V84 H86 V100 Z',
        ink: 'M50,18 L22,34 H34 Z M50,18 L44,34 H56 Z M50,18 L66,34 H78 Z' },
    ],
  },
  // Generic children's playground (reusable on any trip): A-frame swings, slide with ladder, a tree.
  // Explicit hexes keep the four-colour playground reading on any theme.
  playground: {
    id: 'playground',
    panels: [
      {
        "path": "M44,100 L46,74 C34,78 18,74 14,62 C4,58 4,40 14,34 C12,20 26,10 38,14 C44,2 64,2 70,12 C84,10 96,22 90,36 C100,44 98,62 86,66 C80,76 64,78 54,74 L56,100 Z",
        "hinge": "parallel",
        "w": 0.36,
        "h": 0.27,
        "color": 1,
        "ink": "M26,50 Q34,43 42,50 Q34,46.5 26,50 Z M56,28 Q64,21 72,28 Q64,24.5 56,28 Z M62,56 Q70,49 78,56 Q70,52.5 62,56 Z",
        "dx": 0.21,
        "dz": -0.03,
        "hex": "#7DC59A"
      },
      {
        "path": "M31.8,7 H33 V76.07 Q38,77.93 43,76.07 V7 H57 V76.07 Q62,77.93 67,76.07 V7 H68.2 V75.58 L71,74 V78 Q62,84 53,78 V74 L55.8,75.58 V10 H44.2 V75.58 L47,74 V78 Q38,84 29,78 V74 L31.8,75.58 Z",
        "hinge": "parallel",
        "w": 0.58,
        "h": 0.26,
        "color": "accent",
        "dx": -0.21,
        "dz": -0.002,
        "hex": "#FF8E9B"
      },
      {
        "path": "M0,100 L11.6,11 H8 V4 H92 V11 H88.4 L100,100 H95 L85.5,27.2 L76,100 H71 L82.6,11 H17.4 L29,100 H24 L14.5,27.2 L5,100 Z",
        "hinge": "parallel",
        "w": 0.58,
        "h": 0.26,
        "color": 0,
        "ink": "M13,17.5 a1.5,2 0 1 0 3,0 a1.5,2 0 1 0 -3,0 Z M84,17.5 a1.5,2 0 1 0 3,0 a1.5,2 0 1 0 -3,0 Z",
        "dx": -0.21,
        "dz": 0,
        "hex": "#8DB4EA"
      },
      {
        "path": "M4,100 L18.7,14 Q20,4 29,4 Q37,4 37,12 V18 H34 V12.5 Q34,7.5 29,7.5 Q23.5,7.5 22.5,14 L21,28 H30 C52,28 62,86 84,88 H97 Q100,88 100,92 V100 H93 V96 H84 C60,94 50,35 30,35 L27.1,35 L16,100 Z",
        "hinge": "parallel",
        "w": 0.42,
        "h": 0.18,
        "color": 2,
        "ink": "M17.8,37 H23.8 L22.1,47 H16.1 Z M15.5,50 H21.5 L19.5,62 H13.5 Z M13,65 H19 L16.9,77 H10.9 Z M10.4,80 H16.4 L13,100 H7 Z M32,30.5 C52,30.5 62,88.5 84,90.5 H96 V93 H84 C60,91 50,33 32,33 Z",
        "dx": 0.3,
        "dz": 0.04,
        "hex": "#FFD27A"
      }
    ],
  },
  restaurant: {
    id: 'restaurant',
    panels: [
      { hinge: 'parallel', w: 0.8, h: 0.55, color: 0, deep: 0.5, roof: '#C8553D',
        path: 'M8,100 V42 H2 L50,12 L80,30.75 V18 H88 V35.75 L98,42 H92 V100 Z',
        ink: 'M46,30 a4,4 0 1 0 8,0 a4,4 0 1 0 -8,0 z M20,48 h12 v14 h-12 z M44,48 h12 v14 h-12 z M68,48 h12 v14 h-12 z M16,82 h16 v12 h-16 z M68,82 h16 v12 h-16 z M42,80 h16 v20 h-16 z' },
      { hinge: 'parallel', w: 0.8, h: 0.55, dz: 0.02, color: 1,
        path: 'M14,66 H86 L92,76 Q86.75,82 81.5,76 Q76.25,82 71,76 Q65.75,82 60.5,76 Q55.25,82 50,76 Q44.75,82 39.5,76 Q34.25,82 29,76 Q23.75,82 18.5,76 Q13.25,82 8,76 Z',
        ink: 'M23,66 H32 L29,76 H18.5 Z M41,66 H50 L50,76 H39.5 Z M59,66 H68 L71,76 H60.5 Z M77,66 H86 L92,76 H81.5 Z' },
      // hanging sign on an iron arm, sticking out past the left wall
      { hinge: 'parallel', w: 0.3, h: 0.55, dz: 0.03, dx: -0.45, color: 'paper',
        path: 'M30,48 H100 V52 H43 V56 H64 V78 H20 V56 H41 V52 H30 Z',
        ink: 'M35,67 a7,7 0 1 0 14,0 a7,7 0 1 0 -14,0 z' },
    ],
  },
};

// Trip-specific landmark silhouettes (trip.archetypes) take precedence over the built-ins.
const custom = new Map<string, ArchetypeDef>();
export function registerArchetypes(defs: Record<string, { panels: PanelDef[] }> | undefined) {
  custom.clear();
  for (const [id, d] of Object.entries(defs ?? {})) custom.set(id, { id: id as ArchetypeId, panels: d.panels });
}
export const archetype = (id: string) => custom.get(id) ?? ARCHETYPES[id as ArchetypeId] ?? ARCHETYPES['generic-building'];

// Generic food stops come in a few facades and colours, so two meals on one page never look alike.
const VARIANTS: Record<string, PanelDef[][]> = {
  restaurant: [
    // osteria: flat cornice, arched door, short awning, a potted tree out front
    [
      { hinge: 'parallel', w: 0.78, h: 0.58, color: 2, deep: 0.45, roof: '#C8553D',
        path: 'M6,100 V30 H2 V22 H98 V30 H94 V100 Z',
        ink: 'M18,38 h14 v16 h-14 z M43,38 h14 v16 h-14 z M68,38 h14 v16 h-14 z M40,100 V82 Q50,70 60,82 V100 Z M14,80 h18 v14 h-18 z M68,80 h18 v14 h-18 z' },
      { hinge: 'parallel', w: 0.78, h: 0.58, dz: 0.02, color: 'accent',
        path: 'M10,62 H90 L95,70 V74 H5 V70 Z',
        ink: 'M22,62 H34 L33,74 H19 Z M46,62 H56 L57,74 H45 Z M68,62 H80 L84,74 H71 Z' },
      { hinge: 'parallel', w: 0.3, h: 0.4, dz: 0.07, dx: 0.34, color: 1,
        path: 'M40,100 V92 H46 V70 C30,70 26,52 38,44 C40,30 60,30 62,44 C74,52 70,70 54,70 V92 H60 V100 Z' },
    ],
    // trattoria: low hipped roof, timber pergola, sign on the right
    [
      { hinge: 'parallel', w: 0.92, h: 0.46, color: 1, deep: 0.5, roof: '#E9C46A',
        path: 'M6,100 V46 L20,24 H80 L94,46 V100 Z',
        ink: 'M24,33 h52 v3 h-52 z M16,56 h12 v14 h-12 z M72,56 h12 v14 h-12 z M42,100 V62 h16 V100 Z' },
      { hinge: 'parallel', w: 0.92, h: 0.46, dz: 0.05, color: 'paper',
        path: 'M4,58 H96 V62 H90 V100 H86 V62 H14 V100 H10 V62 H4 Z' },
      { hinge: 'parallel', w: 0.3, h: 0.55, dz: 0.03, dx: 0.44, color: 'accent',
        path: 'M0,48 H70 V52 H59 V56 H80 V78 H36 V56 H57 V52 H0 Z',
        ink: 'M51,67 a7,7 0 1 0 14,0 a7,7 0 1 0 -14,0 z' },
    ],
  ],
  cafe: [
    // pasticceria: curved Liberty top, arched shop windows, short awning, the table in the other colour
    [
      { hinge: 'parallel', w: 0.6, h: 0.52, color: 2, deep: 0.42, roof: '#B5838D',
        path: 'M10,100 V28 Q50,6 90,28 V100 Z',
        ink: 'M22,36 h14 v12 h-14 z M43,30 h14 v14 h-14 z M64,36 h14 v12 h-14 z M14,100 V80 Q25,68 36,80 V100 Z M64,100 V80 Q75,68 86,80 V100 Z M42,100 V74 h16 V100 Z' },
      { hinge: 'parallel', w: 0.6, h: 0.52, dz: 0.02, color: 0,
        path: 'M12,58 H88 L93,66 H7 Z',
        ink: 'M24,58 H34 L32,66 H20 Z M46,58 H54 L55,66 H45 Z M66,58 H76 L80,66 H68 Z' },
      { ...ARCHETYPES.cafe.panels[2], dx: -0.3, color: 'accent' },
    ],
  ],
};

/** Panels for a stop: trip-defined silhouettes win; generic food stops rotate through their variants. */
export function archetypePanels(id: string, variant = 0): PanelDef[] {
  if (custom.has(id)) return custom.get(id)!.panels;
  const v = VARIANTS[id];
  const k = v ? variant % (v.length + 1) : 0;
  return k === 0 ? archetype(id).panels : v![k - 1];
}
export const BUILTIN_ARCHETYPES = Object.keys(ARCHETYPES);
