import * as THREE from 'three';
import { trailColor } from '@/lib/battlepass';
import { WEAPONS, type WeaponDef, type WeaponId } from '@/lib/game/config';
import { entities, isCloaked, isEnemy, now, type Entity } from './entities';
import { applyDamage } from './damage';
import { fx } from './fx';
import { hasLineOfSight, raycast } from './physics';
import { spawnProjectile } from './projectiles';
import { netHooks } from './net-hooks';
import { playAt } from '@/game/audio/sound';

const HEAT_COOL_RATE = 45;     // %/s
const HEAT_COOL_DELAY = 0.25;  // s

/** État d'une arme pour un tireur (munitions, surchauffe, recharge, charge). */
export class WeaponState {
  def: WeaponDef;
  ammo: number;
  reserve: number;
  heat = 0;
  overheatedUntil = 0;
  reloadEndsAt = 0;
  reloadStartedAt = 0;
  nextFireAt = 0;
  lastShotAt = 0;
  charge = 0;   // 0..1 (railgun)

  constructor(id: WeaponId) {
    this.def = WEAPONS[id];
    this.ammo = this.def.magazine;
    this.reserve = this.def.magazine * 4;
  }

  get usesAmmo() { return this.def.magazine > 0; }
  get usesHeat() { return !!this.def.heatPerShot; }
  isReloading(t = now()) { return this.reloadEndsAt > t; }
  isOverheated(t = now()) { return this.overheatedUntil > t; }

  canFire(t = now()) {
    if (t < this.nextFireAt || this.isReloading(t) || this.isOverheated(t)) return false;
    return !this.usesAmmo || this.ammo > 0;
  }

  startReload(t = now()) {
    if (!this.usesAmmo || this.isReloading(t) || this.ammo >= this.def.magazine || this.reserve <= 0) return false;
    this.reloadStartedAt = t;
    this.reloadEndsAt = t + this.def.reloadTime;
    return true;
  }

  update(t: number, dt: number) {
    if (this.reloadEndsAt && t >= this.reloadEndsAt) {
      const n = Math.min(this.def.magazine - this.ammo, this.reserve);
      this.ammo += n;
      this.reserve -= n;
      this.reloadEndsAt = 0;
    }
    if (this.usesHeat && t - this.lastShotAt > HEAT_COOL_DELAY) this.heat = Math.max(0, this.heat - HEAT_COOL_RATE * dt);
  }

  consume(t = now()) {
    this.nextFireAt = t + 1 / this.def.fireRate;
    this.lastShotAt = t;
    if (this.usesAmmo) {
      this.ammo--;
      if (this.ammo <= 0) this.startReload(t);
    }
    if (this.usesHeat) {
      this.heat += this.def.heatPerShot!;
      if (this.heat >= 100) {
        this.heat = 100;
        this.overheatedUntil = t + this.def.reloadTime;
      }
    }
  }

  refill() {
    this.ammo = this.def.magazine;
    this.reserve = this.def.magazine * 4;
    this.heat = 0;
    this.reloadEndsAt = 0;
    this.overheatedUntil = 0;
  }
}

export interface FireContext {
  origin: THREE.Vector3;       // point de départ logique (œil)
  dir: THREE.Vector3;          // direction normalisée
  fxOrigin?: THREE.Vector3;    // bouche du canon (visuel)
  spread?: number;             // dispersion en radians
  charge?: number;             // 0..1 pour le railgun
}

const _tmp = new THREE.Vector3();

/** Signale un tir du joueur local au réseau (rejoué visuellement chez les autres). */
function report(shooter: Entity, w: WeaponId, ctx: FireContext, d: THREE.Vector3, extra?: { c?: number; pts?: THREE.Vector3[] }) {
  if (!shooter.isLocal || !netHooks.online) return;
  netHooks.onFire({ w, o: ctx.origin, d, mz: ctx.fxOrigin ?? ctx.origin, ...extra });
}

function applySpread(dir: THREE.Vector3, spread: number) {
  if (spread <= 0) return dir.clone();
  const d = dir.clone();
  d.x += (Math.random() - 0.5) * 2 * spread;
  d.y += (Math.random() - 0.5) * 2 * spread;
  d.z += (Math.random() - 0.5) * 2 * spread;
  return d.normalize();
}

function isHeadshot(target: Entity, point: THREE.Vector3) {
  return point.y > target.position.y + 0.55;
}

/**
 * Tir générique, indépendant du tireur (joueur, bot, joueur distant rejoué).
 * Renvoie true si au moins une cible a été touchée immédiatement (hitscan, arc, mêlée).
 */
/** Couleur des tirs : traînée du pass de combat si équipée, sinon couleur de l'arme. */
function shotColor(shooter: Entity, base: string) {
  return trailColor(shooter.cosmetics, performance.now() / 1000) ?? base;
}

export function fireWeapon(shooter: Entity, ws: WeaponState, ctx: FireContext): boolean {
  const t = now();
  const def = ws.def;
  const col = shotColor(shooter, def.color);
  ws.consume(t);
  shooter.lastFiredAt = t;
  shooter.cloakUntil = 0; // attaquer révèle le Spectre
  shooter.stats.shotsFired++;
  const muzzle = ctx.fxOrigin ?? ctx.origin;
  playAt(`fire_${def.id}`, shooter.isLocal, muzzle, shooter.isLocal ? 0.7 : 1);
  if (def.id !== 'fusion_blade') fx.flash(muzzle, shotColor(shooter, def.color), def.id === 'railgun' ? 14 : 6, def.id === 'railgun' ? 10 : 6);

  switch (def.id) {
    case 'plasma': {
      const d = applySpread(ctx.dir, ctx.spread ?? 0.01);
      report(shooter, def.id, ctx, d);
      spawnProjectile({
        pos: ctx.origin.clone().addScaledVector(d, 0.6), visualFrom: muzzle.clone(), vel: d.multiplyScalar(def.projectileSpeed!),
        shooterId: shooter.id, weaponId: def.id, damage: def.damage, color: col, gravity: 0, life: def.range / def.projectileSpeed! + 0.2,
      });
      return false;
    }
    case 'pulse_launcher': {
      const d = applySpread(ctx.dir, (ctx.spread ?? 0) * 0.5);
      report(shooter, def.id, ctx, d);
      spawnProjectile({
        pos: ctx.origin.clone().addScaledVector(d, 0.6), visualFrom: muzzle.clone(), vel: d.multiplyScalar(def.projectileSpeed!),
        shooterId: shooter.id, weaponId: def.id, damage: def.damage, color: col, gravity: -6, life: 3, splash: def.splashRadius,
      });
      return false;
    }
    case 'railgun': {
      const charge = THREE.MathUtils.clamp(ctx.charge ?? 1, 0, 1);
      const d = applySpread(ctx.dir, (ctx.spread ?? 0) * 0.2);
      report(shooter, def.id, ctx, d, { c: charge });
      const hit = raycast(ctx.origin, d, def.range, shooter.body);
      const end = hit ? hit.point : ctx.origin.clone().addScaledVector(d, def.range);
      fx.beam(muzzle, end, col, 0.04 + charge * 0.05, 0.45);
      fx.beam(muzzle, end, '#7cc4ff', 0.12 + charge * 0.1, 0.25);
      fx.sparks(end, col, 14, 7);
      fx.mark(hit, col, 0.5 + charge * 0.25);
      if (hit?.entity && isEnemy(shooter, hit.entity)) {
        const hs = isHeadshot(hit.entity, hit.point);
        applyDamage(hit.entity, def.damage * (0.35 + 0.65 * charge) * (hs ? 1.5 : 1), {
          attackerId: shooter.id, cause: 'railgun', ignoresShield: true, from: ctx.origin, headshot: hs,
        });
        shooter.stats.shotsHit++;
        return true;
      }
      return false;
    }
    case 'fusion_blade': {
      report(shooter, def.id, ctx, ctx.dir);
      fx.slash(ctx.origin.clone().addScaledVector(ctx.dir, 1.4), shooter.yaw, Math.asin(THREE.MathUtils.clamp(ctx.dir.y, -1, 1)), col);
      let touched = false;
      entities.forEach((e) => {
        if (!e.alive || !isEnemy(shooter, e)) return;
        _tmp.copy(e.position).sub(ctx.origin);
        const dist = _tmp.length();
        if (dist > def.range + 0.6) return;
        if (_tmp.normalize().dot(ctx.dir) < Math.cos((55 * Math.PI) / 180) && dist > 1.2) return;
        if (!hasLineOfSight(ctx.origin, e.position, shooter.body, e)) return;
        applyDamage(e, def.damage, { attackerId: shooter.id, cause: 'fusion_blade', from: ctx.origin });
        fx.sparks(e.position, col, 16, 6);
        touched = true;
      });
      if (touched) shooter.stats.shotsHit++;
      return touched;
    }
    case 'arc_cannon': {
      const targets = findArcTargets(shooter, ctx.origin, ctx.dir, def.range, def.chainTargets ?? 3);
      if (targets.length === 0) {
        const hit = raycast(ctx.origin, ctx.dir, def.range, shooter.body);
        const end = hit ? hit.point : ctx.origin.clone().addScaledVector(ctx.dir, def.range * 0.7);
        fx.arc([muzzle, end], col, 0.08);
        if (hit) fx.sparks(end, col, 4, 3);
        fx.mark(hit, col, 0.3);
        report(shooter, def.id, ctx, ctx.dir, { pts: [end] });
        return false;
      }
      const pts = [muzzle];
      targets.forEach((e, i) => {
        pts.push(e.position.clone());
        applyDamage(e, def.damage * Math.pow(0.75, i), { attackerId: shooter.id, cause: 'arc_cannon', from: i === 0 ? ctx.origin : targets[i - 1].position });
        fx.sparks(e.position, col, 5, 4);
      });
      fx.arc(pts, col, 0.12);
      report(shooter, def.id, ctx, ctx.dir, { pts: pts.slice(1) });
      shooter.stats.shotsHit++;
      return true;
    }
  }
}

/**
 * Rejoue visuellement le tir d'un joueur distant (aucun dégât : les touches
 * arrivent séparément, calculées par la machine du tireur).
 */
export function replayFire(shooter: Entity, f: { w: WeaponId; o: THREE.Vector3; d: THREE.Vector3; mz: THREE.Vector3; c?: number; pts?: THREE.Vector3[] }) {
  const def = WEAPONS[f.w];
  const col = shotColor(shooter, def.color);
  shooter.lastFiredAt = now();
  shooter.cloakUntil = 0;
  playAt(`fire_${f.w}`, false, f.mz);
  if (f.w !== 'fusion_blade') fx.flash(f.mz, col, f.w === 'railgun' ? 14 : 6, f.w === 'railgun' ? 10 : 6);
  switch (f.w) {
    case 'plasma':
    case 'pulse_launcher': {
      const splash = f.w === 'pulse_launcher';
      spawnProjectile({
        pos: f.o.clone().addScaledVector(f.d, 0.6), visualFrom: f.mz.clone(), vel: f.d.clone().multiplyScalar(def.projectileSpeed!),
        shooterId: shooter.id, weaponId: f.w, damage: 0, color: col, gravity: splash ? -6 : 0,
        life: splash ? 3 : def.range / def.projectileSpeed! + 0.2, splash: splash ? def.splashRadius : undefined, cosmetic: true,
      });
      break;
    }
    case 'railgun': {
      const charge = f.c ?? 1;
      const hit = raycast(f.o, f.d, def.range, shooter.body);
      const end = hit ? hit.point : f.o.clone().addScaledVector(f.d, def.range);
      fx.beam(f.mz, end, col, 0.04 + charge * 0.05, 0.45);
      fx.beam(f.mz, end, '#7cc4ff', 0.12 + charge * 0.1, 0.25);
      fx.sparks(end, col, 14, 7);
      fx.mark(hit, col, 0.5 + charge * 0.25);
      break;
    }
    case 'fusion_blade':
      fx.slash(f.o.clone().addScaledVector(f.d, 1.4), Math.atan2(-f.d.x, -f.d.z), Math.asin(THREE.MathUtils.clamp(f.d.y, -1, 1)), col);
      break;
    case 'arc_cannon': {
      const pts = [f.mz, ...(f.pts ?? [])];
      if (pts.length > 1) {
        fx.arc(pts, col, pts.length > 2 ? 0.12 : 0.08);
        pts.slice(1).forEach((p) => fx.sparks(p, col, 4, 3));
      }
      break;
    }
  }
}

/** Cibles de l'arc électrique : la plus proche dans un cône, puis rebonds vers les ennemis voisins. */
function findArcTargets(shooter: Entity, origin: THREE.Vector3, dir: THREE.Vector3, range: number, max: number): Entity[] {
  const result: Entity[] = [];
  let best: Entity | null = null;
  let bestScore = Infinity;
  entities.forEach((e) => {
    if (!e.alive || !isEnemy(shooter, e)) return;
    _tmp.copy(e.position).sub(origin);
    const dist = _tmp.length();
    if (dist > range) return;
    const cos = _tmp.normalize().dot(dir);
    if (cos < Math.cos((18 * Math.PI) / 180)) return;
    const score = dist * (2 - cos);
    if (score < bestScore && hasLineOfSight(origin, e.position, shooter.body, e)) { best = e; bestScore = score; }
  });
  if (!best) return result;
  result.push(best);
  while (result.length < max) {
    const last = result[result.length - 1];
    let next: Entity | null = null;
    let nd = 7;
    entities.forEach((e) => {
      if (!e.alive || !isEnemy(shooter, e) || result.includes(e)) return;
      const d = e.position.distanceTo(last.position);
      if (d < nd && hasLineOfSight(last.position, e.position, last.body, e)) { next = e; nd = d; }
    });
    if (!next) break;
    result.push(next);
  }
  return result;
}

/** Dispersion selon l'arme, le mouvement et la visée. */
export function computeSpread(id: WeaponId, aiming: boolean, speed: number, grounded: boolean) {
  const base: Record<WeaponId, number> = { plasma: 0.018, railgun: 0.03, fusion_blade: 0, pulse_launcher: 0.01, arc_cannon: 0 };
  let s = base[id] * (aiming ? 0.3 : 1);
  s *= 1 + Math.min(1.2, speed / 8);
  if (!grounded) s *= 1.6;
  if (id === 'railgun' && aiming) s = 0;
  return s;
}

export function canTarget(viewer: Entity, target: Entity) {
  if (!target.alive || !isEnemy(viewer, target)) return false;
  if (isCloaked(target)) return viewer.position.distanceTo(target.position) < 4;
  return true;
}
