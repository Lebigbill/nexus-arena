import * as THREE from 'three';
import { audio } from '@/game/audio/sound';
import type { RayHit } from './physics';

/**
 * File d'effets visuels : le gameplay pousse des requêtes, <FxLayer/> les consomme
 * et les anime avec des pools d'objets (aucune allocation React par tir).
 */
export type FxRequest =
  | { kind: 'sparks'; pos: THREE.Vector3; color: string; count: number; speed: number }
  | { kind: 'beam'; from: THREE.Vector3; to: THREE.Vector3; color: string; width: number; life: number }
  | { kind: 'arc'; points: THREE.Vector3[]; color: string; life: number }
  | { kind: 'explosion'; pos: THREE.Vector3; radius: number; color: string }
  | { kind: 'ring'; pos: THREE.Vector3; radius: number; color: string; life: number }
  | { kind: 'slash'; pos: THREE.Vector3; yaw: number; pitch: number; color: string }
  | { kind: 'decal'; pos: THREE.Vector3; normal: THREE.Vector3; color: string; size: number }
  | { kind: 'flash'; pos: THREE.Vector3; color: string; intensity: number; range: number };

export const fxQueue: FxRequest[] = [];

export const fx = {
  sparks(pos: THREE.Vector3, color: string, count = 10, speed = 6) {
    fxQueue.push({ kind: 'sparks', pos: pos.clone(), color, count, speed });
  },
  beam(from: THREE.Vector3, to: THREE.Vector3, color: string, width = 0.05, life = 0.25) {
    fxQueue.push({ kind: 'beam', from: from.clone(), to: to.clone(), color, width, life });
  },
  arc(points: THREE.Vector3[], color: string, life = 0.18) {
    fxQueue.push({ kind: 'arc', points: points.map((p) => p.clone()), color, life });
  },
  explosion(pos: THREE.Vector3, radius: number, color: string) {
    fxQueue.push({ kind: 'explosion', pos: pos.clone(), radius, color });
    audio.play('explosion', pos, { volume: Math.min(1.2, 0.5 + radius / 8) });
  },
  ring(pos: THREE.Vector3, radius: number, color: string, life = 0.6) {
    fxQueue.push({ kind: 'ring', pos: pos.clone(), radius, color, life });
  },
  /** Trace d'impact persistante sur une surface (brûlure + métal chauffé qui refroidit). */
  decal(pos: THREE.Vector3, normal: THREE.Vector3, color: string, size = 0.35) {
    fxQueue.push({ kind: 'decal', pos: pos.clone(), normal: normal.clone(), color, size });
  },
  /** Trace d'impact si le tir a touché le décor fixe (pas un joueur ni une plateforme mobile). */
  mark(hit: RayHit | null | undefined, color: string, size = 0.35) {
    if (!hit || hit.entity || hit.moving) return;
    fxQueue.push({ kind: 'decal', pos: hit.point.clone(), normal: hit.normal.clone(), color, size });
  },
  /** Éclair de lumière dynamique bref (bouche du canon, impact). */
  flash(pos: THREE.Vector3, color: string, intensity = 8, range = 7) {
    fxQueue.push({ kind: 'flash', pos: pos.clone(), color, intensity, range });
  },
  slash(pos: THREE.Vector3, yaw: number, pitch: number, color: string) {
    fxQueue.push({ kind: 'slash', pos: pos.clone(), yaw, pitch, color });
  },
};
