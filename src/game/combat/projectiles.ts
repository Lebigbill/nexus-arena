import * as THREE from 'three';
import type { WeaponId } from '@/lib/game/config';
import { entities, isEnemy, type Entity } from './entities';
import { applyDamage } from './damage';
import { fx } from './fx';
import { hasLineOfSight, raycast } from './physics';
import { now } from './entities';
import { playAt } from '@/game/audio/sound';

export interface Projectile {
  pos: THREE.Vector3;
  prev: THREE.Vector3;
  vel: THREE.Vector3;
  visualOffset: THREE.Vector3; // décalage visuel bouche → trajectoire, qui s'estompe
  shooterId: string;
  weaponId: WeaponId;
  damage: number;
  color: string;
  gravity: number;
  life: number;
  age: number;
  splash?: number;
  /** Rebonds restants sur le décor. */
  bounces?: number;
  /** Projectile rejoué d'un joueur distant : purement visuel. */
  cosmetic?: boolean;
}

export const projectiles: Projectile[] = [];
const MAX = 256;

export function spawnProjectile(p: {
  pos: THREE.Vector3; visualFrom?: THREE.Vector3; vel: THREE.Vector3; shooterId: string; weaponId: WeaponId;
  damage: number; color: string; gravity: number; life: number; splash?: number; cosmetic?: boolean; bounces?: number;
}) {
  if (projectiles.length >= MAX) projectiles.shift();
  projectiles.push({
    ...p,
    prev: p.pos.clone(),
    visualOffset: p.visualFrom ? p.visualFrom.clone().sub(p.pos) : new THREE.Vector3(),
    age: 0,
  });
}

const _dir = new THREE.Vector3();
const _step = new THREE.Vector3();

/** Fait avancer les projectiles avec un raycast par frame (pas de traversée des murs). */
export function updateProjectiles(dt: number) {
  for (let i = projectiles.length - 1; i >= 0; i--) {
    const p = projectiles[i];
    p.age += dt;
    p.life -= dt;
    p.vel.y += p.gravity * dt;
    // champ déflecteur : les projectiles ennemis qui approchent sont pulvérisés
    if (deflected(p)) {
      fx.sparks(p.pos, '#ffd23f', 10, 5);
      projectiles.splice(i, 1);
      continue;
    }
    _step.copy(p.vel).multiplyScalar(dt);
    const len = _step.length();
    const shooter = entities.get(p.shooterId);
    p.prev.copy(p.pos);
    if (len > 0) {
      _dir.copy(_step).divideScalar(len);
      // le tireur est ignoré pendant les premières 0.15 s
      const hit = raycast(p.pos, _dir, len, p.age < 0.15 ? shooter?.body : null);
      if (hit && !hit.entity && p.bounces && p.bounces > 0) {
        // ricochet : réflexion de la vitesse sur la normale de la surface
        p.bounces--;
        const vn = p.vel.dot(hit.normal);
        p.vel.addScaledVector(hit.normal, -2 * vn).multiplyScalar(0.92);
        p.pos.copy(hit.point).addScaledVector(hit.normal, 0.06);
        p.visualOffset.set(0, 0, 0);
        fx.sparks(hit.point, p.color, 8, 5);
        fx.mark(hit, p.color, 0.3);
        playAt('ricochet', false, hit.point);
        continue;
      }
      if (hit) {
        fx.mark(hit, p.color, p.splash ? 1.8 : 0.45);
        impact(p, hit.point, hit.entity);
        projectiles.splice(i, 1);
        continue;
      }
    }
    p.pos.add(_step);
    p.visualOffset.multiplyScalar(Math.exp(-dt * 18));
    if (p.life <= 0) {
      if (p.splash) explode(p, p.pos);
      projectiles.splice(i, 1);
    }
  }
}

function impact(p: Projectile, point: THREE.Vector3, target: Entity | null) {
  if (p.splash) {
    explode(p, point);
    return;
  }
  fx.sparks(point, p.color, 8, 5);
  if (p.cosmetic) return;
  const shooter = entities.get(p.shooterId);
  if (target && shooter && isEnemy(shooter, target)) {
    const hs = point.y > target.position.y + 0.55;
    applyDamage(target, p.damage * (hs ? 1.5 : 1), { attackerId: p.shooterId, cause: p.weaponId, from: p.prev, headshot: hs });
    shooter.stats.shotsHit++;
  }
}

/** Le projectile entre-t-il dans le champ déflecteur d'un ennemi du tireur ? */
function deflected(p: Projectile) {
  const t = now();
  const shooter = entities.get(p.shooterId);
  let hit = false;
  entities.forEach((e) => {
    if (hit || !e.alive || e.deflectUntil <= t || e.id === p.shooterId) return;
    if (shooter && !isEnemy(shooter, e)) return;
    if (e.position.distanceToSquared(p.pos) < 2.6 * 2.6) hit = true;
  });
  return hit;
}

const _kb = new THREE.Vector3();
/** Explosion à dégâts de zone, avec recul (permet le rocket-jump à 30 % de dégâts). */
export function explode(p: Projectile, point: THREE.Vector3) {
  const r = p.splash ?? 4;
  fx.explosion(point, r, p.color);
  fx.sparks(point, p.color, 24, 10);
  if (p.cosmetic) return;
  const shooter = entities.get(p.shooterId);
  let hitSomeone = false;
  entities.forEach((e) => {
    if (!e.alive) return;
    const d = e.position.distanceTo(point);
    if (d > r) return;
    const self = e.id === p.shooterId;
    if (!self && shooter && !isEnemy(shooter, e)) return;
    if (!hasLineOfSight(point.clone().add(new THREE.Vector3(0, 0.3, 0)), e.position, null, e)) return;
    const falloff = 1 - (d / r) * 0.6;
    _kb.copy(e.position).sub(point).normalize().multiplyScalar(13 * (1 - d / r));
    _kb.y = Math.max(_kb.y, 4 * (1 - d / r));
    e.applyImpulse?.(_kb.clone().multiplyScalar((self ? 1.3 : 1) * (e.defenseId === 'kinetic_dampers' ? 0.4 : 1)));
    if (self) {
      applyDamage(e, p.damage * falloff * 0.3, { attackerId: null, cause: 'explosion', from: point });
    } else {
      applyDamage(e, p.damage * falloff, { attackerId: p.shooterId, cause: p.weaponId, from: point });
      hitSomeone = true;
    }
  });
  if (hitSomeone && shooter) shooter.stats.shotsHit++;
}
