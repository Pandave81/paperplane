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
}
export interface ArchetypeDef { id: ArchetypeId; panels: PanelDef[] }

export const ARCHETYPES: Record<ArchetypeId, ArchetypeDef> = {
  castle: {
    id: 'castle',
    panels: [
      { hinge: 'parallel', w: 1, h: 0.62, color: 2,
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
      { hinge: 'parallel', w: 0.36, h: 0.95, color: 2,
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
      { hinge: 'parallel', w: 0.86, h: 0.78, color: 1,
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
      { hinge: 'parallel', w: 0.9, h: 0.6, color: 2,
        path: 'M0,100 V22 H6 V14 H94 V22 H100 V100 H72 V62 C72,44 62,36 50,36 C38,36 28,44 28,62 V100 Z',
        ink: 'M6,22 H94 M8,30 H92 M14,44 v40 M86,44 v40' },
    ],
  },
  bridge: {
    id: 'bridge',
    panels: [
      { hinge: 'parallel', w: 1.1, h: 0.36, color: 2,
        path: 'M0,100 V30 H100 V100 H90 C88,72 72,60 60,60 C52,60 50,66 50,66 C50,66 48,60 40,60 C28,60 12,72 10,100 Z',
        ink: 'M0,40 H100 M20,30 V40 M40,30 V40 M60,30 V40 M80,30 V40' },
      { hinge: 'layer', w: 1.2, h: 0.3, dz: 0.02, color: 0, path: 'M0,30 Q25,10 50,30 T100,30 V70 Q75,90 50,70 T0,70 Z' },
    ],
  },
  lighthouse: {
    id: 'lighthouse',
    panels: [
      { hinge: 'parallel', w: 0.34, h: 0.95, color: 'paper',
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
      { hinge: 'parallel', w: 1, h: 0.62, color: 'paper',
        path: 'M4,100 V42 H0 V36 L50,8 L100,36 V42 H96 V100 Z',
        ink: 'M0,42 H100 M12,48 V92 M28,48 V92 M44,48 V92 M56,48 V92 M72,48 V92 M88,48 V92 M4,94 H96 M42,28 a8,4 0 1 0 16,0 a8,4 0 1 0 -16,0' },
      { hinge: 'layer', w: 1.1, h: 0.18, dz: 0.03, color: 0, path: 'M0,0 H100 V100 H0 Z' },
    ],
  },
  'house-row': {
    id: 'house-row',
    panels: [
      { hinge: 'parallel', w: 1, h: 0.5, color: 2,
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
      { hinge: 'parallel', w: 0.66, h: 0.62, color: 2,
        path: 'M10,100 V34 L50,12 L90,34 V100 Z',
        ink: 'M24,46 h10 v12 h-10 z M45,46 h10 v12 h-10 z M66,46 h10 v12 h-10 z M24,68 h10 v12 h-10 z M66,68 h10 v12 h-10 z M44,100 V72 h12 V100' },
    ],
  },
};

export const archetype = (id: string) => ARCHETYPES[id as ArchetypeId] ?? ARCHETYPES['generic-building'];
