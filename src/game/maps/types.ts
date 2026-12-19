import type { MapId } from '@/lib/game/config';

export type Vec3 = [number, number, number];
export type PickupType = 'health' | 'ammo' | 'damage';

/** Points d'intérêt utilisés par les modes de jeu. */
export interface MapObjectives {
  /** Apparitions par équipe (modes en équipes). */
  teamSpawns: { red: Vec3[]; cyan: Vec3[] };
  /** Socles des noyaux (Capture de Noyau), au niveau du sol. */
  cores: { red: Vec3; cyan: Vec3 };
  /** Les 3 zones de contrôle (A, B, C), au niveau du sol. */
  zones: [Vec3, Vec3, Vec3];
  /** Zone jouable de Dernier Survivant : centre et rayon de départ / final. */
  ring: { center: [number, number]; start: number; end: number };
}

export interface MapLayout {
  id: MapId;
  spawns: Vec3[];
  pickups: { type: PickupType; pos: Vec3 }[];
  killY: number;          // en dessous : mort
  bounds: number;         // rayon de la zone jouable (minimap)
  fog: { color: string; density: number };
  background: string;
  /** Graphe de navigation des bots (positions au niveau du sol). */
  nav: { nodes: Vec3[]; edges: [number, number][] };
  /** Formes 2D pour la minimap (vue de dessus). */
  minimap: { rects: { x: number; z: number; w: number; d: number; color: string }[]; lines: [number, number, number, number][] };
  objectives: MapObjectives;
}
