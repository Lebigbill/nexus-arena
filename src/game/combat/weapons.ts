import * as THREE from 'three';
import { trailColor } from '@/lib/battlepass';
import { CLASSES, WEAPONS, buildWeaponDef, type CustomLoadout, type WeaponDef, type WeaponId } from '@/lib/game/config';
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
  /** Tirs déjà partis dans la rafale en cours. */
  burstShot = 0;

  constructor(id: WeaponId | WeaponDef) {
    this.def = typeof id === 'string' ? WEAPONS[id] : id;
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

  /** Une rafale est en cours : le tir continue sans nouvel appui. */
  get inBurst() { return this.burstShot > 0; }

  consume(t = now()) {
    this.nextFireAt = t + 1 / this.def.fireRate;
    if (this.def.burst) {
      this.burstShot++;
      if (this.burstShot < this.def.burst && (!this.usesAmmo || this.ammo > 1)) this.nextFireAt = t + (this.def.burstInterval ?? 0.07);
      else this.burstShot = 0;
    }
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
    this.burstShot = 0;
    this.ammo = this.def.magazine;
    this.reserve = this.def.magazine * 4;
    this.heat = 0;
    this.reloadEndsAt = 0;
    this.overheatedUntil = 0;
  }
}

/**
 * Équipe une entité avec un équipement personnalisé : deux armes (accessoires et
 * modules appliqués), défense, et effets passifs des modules.
 */
export function applyLoadout(e: Entity, l: CustomLoadout) {
  const cls = CLASSES[l.classId];
  e.classId = l.classId;
  e.defenseId = l.defenseId;
  e.modules = [...l.modules];
  e.weapons = [
    new WeaponState(buildWeaponDef(l.primary, l.primaryAtt, l.modules)),
    new WeaponState(buildWeaponDef(l.secondary, l.secondaryAtt, l.modules)),
  ];
  e.slot = 0;
  e.weapon = e.weapons[0];
  e.weaponId = l.primary;
  e.maxHp = cls.hp + (l.modules.includes('plating') ? 20 : 0);
  e.maxShield = cls.shield + (l.modules.includes('capacitor') ? 25 : 0);
  e.maxEnergy = cls.energy;
  e.speedMul = l.modules.includes('servos') ? 1.08 : 1;
  e.cdMul = l.modules.includes('overclock') ? 0.75 : 1;
  e.regenDelay = l.modules.includes('fast_regen') ? 2 : 4;
}

/** Change d'arme en main (0 = principale, 1 = secondaire). Renvoie vrai si l'arme a changé. */
export function switchWeapon(e: Entity, slot: number, t = now()) {
  if (slot === e.slot || !e.weapons[slot]) return false;
  const prev = e.weapon;
  if (prev) { prev.charge = 0; prev.burstShot = 0; if (prev.isReloading(t)) prev.reloadEndsAt = 0; }
  e.slot = slot;
  e.weapon = e.weapons[slot];
  e.weaponId = e.weapon.def.id;
  e.switchUntil = t + (e.modules.includes('quick_hands') ? 0.22 : 0.45);
  return true;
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

/** Intensité de l'éclair de bouche selon l'arme. */
const FLASH: Partial<Record<WeaponId, number>> = { railgun: 14, scatter_gun: 16, flux_smg: 4, burst_rifle: 7, ion_pistol: 6 };

/** Traçante d'une balle instantanée + impact. */
function tracer(from: THREE.Vector3, to: THREE.Vector3, col: string, hit: ReturnType<typeof raycast>) {
  fx.beam(from, to, col, 0.016, 0.07);
  if (hit) { fx.sparks(to, col, 5, 4); fx.mark(hit, col, 0.2); }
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
  if (def.id !== 'fusion_blade') fx.flash(muzzle, shotColor(shooter, def.color), FLASH[def.id] ?? 6, def.id === 'railgun' || def.id === 'scatter_gun' ? 10 : 6);

  switch (def.id) {
    case 'scatter_gun': {
      // 9 plombs instantanés ; dégâts regroupés par cible, atténués avec la distance
      const n = def.pellets ?? 9;
      const sp = Math.max(0.045, (ctx.spread ?? 0) * 1.5);
      const per = new Map<Entity, { dmg: number; hs: boolean }>();
      const ends: THREE.Vector3[] = [];
      for (let k = 0; k < n; k++) {
        const d = applySpread(ctx.dir, sp);
        const hit = raycast(ctx.origin, d, def.range, shooter.body);
        const end = hit ? hit.point : ctx.origin.clone().addScaledVector(d, def.range);
        ends.push(end);
        fx.beam(muzzle, end, col, 0.012, 0.07);
        if (hit) { fx.sparks(end, col, 2, 3); fx.mark(hit, '#ffb060', 0.14); }
        if (hit?.entity && isEnemy(shooter, hit.entity)) {
          const fall = 1 - 0.65 * Math.min(1, hit.distance / def.range);
          const hs = isHeadshot(hit.entity, hit.point);
          const cur = per.get(hit.entity) ?? { dmg: 0, hs: false };
          cur.dmg += def.damage * fall * (hs ? 1.25 : 1);
          cur.hs ||= hs;
          per.set(hit.entity, cur);
        }
      }
      report(shooter, def.id, ctx, ctx.dir, { pts: ends });
      per.forEach((v, target) => applyDamage(target, v.dmg, { attackerId: shooter.id, cause: def.id, from: ctx.origin, headshot: v.hs }));
      if (per.size) shooter.stats.shotsHit++;
      return per.size > 0;
    }
    case 'burst_rifle':
    case 'ion_pistol': {
      const d = applySpread(ctx.dir, (ctx.spread ?? 0));
      report(shooter, def.id, ctx, d);
      const hit = raycast(ctx.origin, d, def.range, shooter.body);
      const end = hit ? hit.point : ctx.origin.clone().addScaledVector(d, def.range);
      tracer(muzzle, end, col, hit);
      if (hit?.entity && isEnemy(shooter, hit.entity)) {
        const hs = isHeadshot(hit.entity, hit.point);
        applyDamage(hit.entity, def.damage * (hs ? (def.id === 'ion_pistol' ? 1.8 : 1.5) : 1), { attackerId: shooter.id, cause: def.id, from: ctx.origin, headshot: hs });
        shooter.stats.shotsHit++;
        return true;
      }
      return false;
    }
    case 'disc_launcher': {
      const d = applySpread(ctx.dir, (ctx.spread ?? 0) * 0.5);
      report(shooter, def.id, ctx, d);
      spawnProjectile({
        pos: ctx.origin.clone().addScaledVector(d, 0.6), visualFrom: muzzle.clone(), vel: d.multiplyScalar(def.projectileSpeed!),
        shooterId: shooter.id, weaponId: def.id, damage: def.damage, color: col, gravity: 0, life: def.range / def.projectileSpeed! + 0.6,
        bounces: def.bounces ?? 2,
      });
      return false;
    }
    case 'flux_smg':
    case 'plasma': {
      const d = applySpread(ctx.dir, (ctx.spread ?? 0.01));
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
    case 'scatter_gun':
      (f.pts ?? []).forEach((p) => { fx.beam(f.mz, p, col, 0.012, 0.07); fx.sparks(p, col, 2, 3); });
      break;
    case 'burst_rifle':
    case 'ion_pistol': {
      const hit = raycast(f.o, f.d, def.range, shooter.body);
      tracer(f.mz, hit ? hit.point : f.o.clone().addScaledVector(f.d, def.range), col, hit);
      break;
    }
    case 'disc_launcher':
      spawnProjectile({
        pos: f.o.clone().addScaledVector(f.d, 0.6), visualFrom: f.mz.clone(), vel: f.d.clone().multiplyScalar(def.projectileSpeed!),
        shooterId: shooter.id, weaponId: f.w, damage: 0, color: col, gravity: 0, life: def.range / def.projectileSpeed! + 0.6,
        bounces: def.bounces ?? 2, cosmetic: true,
      });
      break;
    case 'flux_smg':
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
  const base: Record<WeaponId, number> = {
    plasma: 0.018, railgun: 0.03, fusion_blade: 0, pulse_launcher: 0.01, arc_cannon: 0,
    scatter_gun: 0.05, flux_smg: 0.026, burst_rifle: 0.009, disc_launcher: 0.01, ion_pistol: 0.012,
  };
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
