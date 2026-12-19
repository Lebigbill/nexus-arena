import * as THREE from 'three';
import type { World, RigidBody, Collider } from '@dimforge/rapier3d-compat';
import type RAPIER from '@dimforge/rapier3d-compat';
import { entities, type Entity } from './entities';

/** Références vers le monde Rapier, renseignées par <CombatSystem/>. */
export const phys: { world: World | null; rapier: typeof RAPIER | null } = { world: null, rapier: null };

export interface RayHit {
  point: THREE.Vector3;
  distance: number;
  /** Normale de la surface touchée (monde). */
  normal: THREE.Vector3;
  entity: Entity | null;
  collider: Collider;
  /** Vrai si la surface appartient à un corps mobile (plateforme, joueur, objet). */
  moving: boolean;
}

/** Raycast physique ; renvoie l'entité touchée si le collider appartient à une entité vivante. */
export function raycast(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number, exclude?: RigidBody | null): RayHit | null {
  const { world, rapier } = phys;
  if (!world || !rapier) return null;
  const ray = new rapier.Ray({ x: origin.x, y: origin.y, z: origin.z }, { x: dir.x, y: dir.y, z: dir.z });
  const hit = world.castRayAndGetNormal(ray, maxDist, true, undefined, undefined, undefined, exclude ?? undefined);
  if (!hit) return null;
  const point = origin.clone().addScaledVector(dir, hit.timeOfImpact);
  const parent = hit.collider.parent();
  const ud = parent?.userData as { entityId?: string } | undefined;
  const ent = ud?.entityId ? entities.get(ud.entityId) ?? null : null;
  return { point, distance: hit.timeOfImpact, normal: new THREE.Vector3(hit.normal.x, hit.normal.y, hit.normal.z), entity: ent && ent.alive ? ent : null, collider: hit.collider, moving: !!parent && !parent.isFixed() };
}

const _d = new THREE.Vector3();
/** Ligne de vue entre deux points (ignore le corps `exclude`). */
export function hasLineOfSight(from: THREE.Vector3, to: THREE.Vector3, exclude?: RigidBody | null, target?: Entity) {
  _d.copy(to).sub(from);
  const dist = _d.length();
  if (dist < 0.01) return true;
  _d.divideScalar(dist);
  const hit = raycast(from, _d, dist, exclude);
  if (!hit) return true;
  if (target && hit.entity === target) return true;
  return hit.distance >= dist - 0.4;
}
