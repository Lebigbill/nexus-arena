import * as THREE from 'three';
import { useGame } from '@/store/game';
import type { ModeId } from '@/lib/game/config';
import type { Entity } from '../combat/entities';
import type { MapLayout, Vec3 } from '../maps/types';
import { raycast } from '../combat/physics';

/**
 * Règles de la partie en cours, lisibles par tout le moteur (joueur, bots, maps).
 * `elapsed()` est l'horloge de partie partagée : en ligne, elle suit le chrono de l'hôte,
 * ce qui synchronise les pièges des maps (sas, tempêtes, plasma, plateformes) entre joueurs.
 */
export const matchRules = {
  mode: 'deathmatch' as ModeId,
  respawn: true,
  /** Arrivé en cours de Dernier Survivant : spectateur. */
  spectator: false,
  duration: 600,
  elapsed: () => 0,
};

export function spawnsFor(e: Pick<Entity, 'team'> | null, layout: MapLayout): Vec3[] {
  if (e && e.team !== 'none') return layout.objectives.teamSpawns[e.team];
  return layout.spawns;
}

/** Rayon de la zone de Dernier Survivant : stable 30 s, puis rétrécit jusqu'à 80 % de la durée. */
export function ringRadius(layout: MapLayout, elapsed: number, duration: number) {
  const { start, end } = layout.objectives.ring;
  const k = THREE.MathUtils.clamp((elapsed - 30) / Math.max(30, duration * 0.8 - 30), 0, 1);
  return start + (end - start) * k;
}

// ---------------------------------------------------------------- plateformes mobiles

/** Vitesse de chaque plateforme mobile, indexée par le handle de son collider. */
export const movingPlatforms = new Map<number, THREE.Vector3>();
const DOWN = new THREE.Vector3(0, -1, 0);

/** Vitesse de la plateforme sous une capsule (pour la transporter), ou null. */
export function platformVelocityBelow(center: THREE.Vector3, exclude: Parameters<typeof raycast>[3]) {
  if (movingPlatforms.size === 0) return null;
  const hit = raycast(center, DOWN, 1.4, exclude);
  if (!hit?.collider) return null;
  return movingPlatforms.get(hit.collider.handle) ?? null;
}

// ---------------------------------------------------------------- alertes d'environnement

const hazardSources = new Map<string, string>();
/** Alerte affichée au joueur local ; plusieurs sources (sas, tempête, plasma…) peuvent coexister. */
export function setHazard(source: string, text: string | null) {
  if (text) hazardSources.set(source, text); else hazardSources.delete(source);
  const first = hazardSources.values().next().value ?? null;
  if (useGame.getState().hazard !== first) useGame.getState().set({ hazard: first });
}
export function clearHazards() {
  hazardSources.clear();
  useGame.getState().set({ hazard: null });
}
