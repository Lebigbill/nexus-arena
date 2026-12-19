import type * as THREE from 'three';
import type { WeaponId } from '@/lib/game/config';
import type { KillCause } from './events';

/**
 * Points d'accroche réseau du moteur de combat. Hors ligne, ce sont des no-op ;
 * <NetSync/> les remplace quand une partie en ligne est en cours.
 */
export interface NetHooks {
  online: boolean;
  /** Dégâts infligés par le joueur local à un joueur distant (déjà multipliés par le bonus). */
  sendHit(targetId: string, dmg: number, o: { cause: KillCause; headshot?: boolean; ignoresShield?: boolean; from?: THREE.Vector3 | null }): void;
  /** Recul appliqué à un joueur distant. */
  sendImpulse(targetId: string, v: THREE.Vector3): void;
  /** Un tir du joueur local (pour le rejouer visuellement chez les autres). */
  onFire(f: { w: WeaponId; o: THREE.Vector3; d: THREE.Vector3; mz: THREE.Vector3; c?: number; pts?: THREE.Vector3[] }): void;
  /** Déployable créé par le joueur local. */
  onDeploy(d: { kind: 'wall' | 'turret' | 'drone'; pos: [number, number, number]; yaw: number; dur: number; color: string }): void;
  /** Bonus ramassé par le joueur local. */
  onPickup(idx: number): void;
  /** Effet visuel d'une capacité (onde sismique, téléportation). */
  onFx(n: 'seismic' | 'phase', p: THREE.Vector3, q?: THREE.Vector3): void;
}

const noop = () => {};

export const netHooks: NetHooks = {
  online: false,
  sendHit: noop,
  sendImpulse: noop,
  onFire: noop,
  onDeploy: noop,
  onPickup: noop,
  onFx: noop,
};

export function resetNetHooks() {
  Object.assign(netHooks, { online: false, sendHit: noop, sendImpulse: noop, onFire: noop, onDeploy: noop, onPickup: noop, onFx: noop });
}
