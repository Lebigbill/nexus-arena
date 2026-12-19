import * as THREE from 'three';
import { CLASSES, DEFENSES } from '@/lib/game/config';
import { entities, isEnemy, now, type Entity } from './entities';
import { applyDamage } from './damage';
import { fx } from './fx';
import { netHooks } from './net-hooks';
import { useDeployables } from './deployables';
import { raycast } from './physics';
import { audio, playAt } from '@/game/audio/sound';

/**
 * Capacités de classe et défenses, utilisables par n'importe quelle entité.
 * Les effets de mouvement propres au joueur (vol du Voltigeur, téléportation)
 * passent par les callbacks fournis par le contrôleur.
 */

export interface CooldownState { abilityReadyAt: number; defenseReadyAt: number; abilityActiveUntil: number; defenseActiveUntil: number }

export function createCooldowns(): CooldownState {
  return { abilityReadyAt: 0, defenseReadyAt: 0, abilityActiveUntil: 0, defenseActiveUntil: 0 };
}

const _v = new THREE.Vector3();

// ---------------------------------------------------------------- Capacités

export function cloak(e: Entity, cd: CooldownState) {
  const a = CLASSES.spectre.ability;
  const t = now();
  e.cloakUntil = t + (a.duration ?? 4);
  cd.abilityActiveUntil = e.cloakUntil;
  cd.abilityReadyAt = e.cloakUntil + a.cooldown;
  fx.sparks(e.position, '#a855f7', 20, 3);
  playAt('cloak', e.isLocal, e.position);
}

/** Visuel de l'onde sismique (aussi rejoué pour les joueurs distants). */
export function seismicFx(center: THREE.Vector3) {
  const feet = center.clone().add(new THREE.Vector3(0, -0.85, 0));
  fx.ring(feet, 8, '#ff3355', 0.6);
  fx.ring(feet, 8 * 0.6, '#ff9d00', 0.45);
  fx.sparks(feet, '#ff3355', 30, 9);
  audio.play('seismic', feet);
}

/** Visuel de l'esquive de phase. */
export function phaseFx(from: THREE.Vector3, to: THREE.Vector3) {
  const c = DEFENSES.phase_dodge.color;
  fx.sparks(from, c, 20, 4);
  fx.sparks(to, c, 20, 4);
  fx.beam(from, to, c, 0.3, 0.2);
  audio.play('phase', to);
}

export function seismicCharge(e: Entity, cd: CooldownState) {
  const t = now();
  const RADIUS = 8;
  seismicFx(e.position);
  if (e.isLocal) netHooks.onFx('seismic', e.position);
  entities.forEach((o) => {
    if (!o.alive || !isEnemy(e, o)) return;
    const d = o.position.distanceTo(e.position);
    if (d > RADIUS) return;
    _v.copy(o.position).sub(e.position).setY(0).normalize().multiplyScalar(16 * (1 - d / RADIUS) + 6);
    _v.y = 7;
    o.applyImpulse?.(_v.clone().multiplyScalar(o.defenseId === 'kinetic_dampers' ? 0.4 : 1));
    applyDamage(o, 40, { attackerId: e.id, cause: 'ability', from: e.position });
  });
  cd.abilityReadyAt = t + CLASSES.titan.ability.cooldown;
}

export function deployHealDrone(e: Entity, cd: CooldownState) {
  const t = now();
  playAt('heal', e.isLocal, e.position);
  useDeployables.getState().addDrone({ ownerId: e.id, until: t + 6, color: '#b6ff00' });
  if (e.isLocal) netHooks.onDeploy({ kind: 'drone', pos: [0, 0, 0], yaw: 0, dur: 6, color: '#b6ff00' });
  cd.abilityActiveUntil = t + 6;
  cd.abilityReadyAt = t + CLASSES.technomancer.ability.cooldown;
}

export function deployTurret(e: Entity, cd: CooldownState) {
  const t = now();
  const fwd = _v.set(-Math.sin(e.yaw), 0, -Math.cos(e.yaw));
  const base = e.position.clone().addScaledVector(fwd, 1.8);
  // pose au sol
  const ground = raycast(base.clone().add(new THREE.Vector3(0, 1, 0)), new THREE.Vector3(0, -1, 0), 6, e.body);
  const pos = ground ? ground.point : base.add(new THREE.Vector3(0, -0.9, 0));
  playAt('deploy', e.isLocal, pos);
  useDeployables.getState().addTurret({ ownerId: e.id, pos: [pos.x, pos.y, pos.z], until: t + 10, color: '#b6ff00' });
  if (e.isLocal) netHooks.onDeploy({ kind: 'turret', pos: [pos.x, pos.y, pos.z], yaw: 0, dur: 10, color: '#b6ff00' });
  cd.abilityActiveUntil = t + 10;
  cd.abilityReadyAt = t + CLASSES.technomancer.ability.cooldown;
}

// ---------------------------------------------------------------- Défenses

export function activateEnergyShield(e: Entity, cd: CooldownState) {
  const d = DEFENSES.energy_shield;
  const t = now();
  e.bubble = { hp: d.value!, until: t + d.duration! };
  audio.play('wall', e.isLocal ? null : e.position, { rate: 1.6, volume: 0.7 });
  cd.defenseActiveUntil = t + d.duration!;
  cd.defenseReadyAt = t + d.duration! + d.cooldown;
}

/**
 * Esquive de phase : téléportation de 8 m dans la direction donnée, bloquée par les murs.
 * Renvoie la destination (centre de capsule).
 */
export function phaseDodge(e: Entity, cd: CooldownState, dir: THREE.Vector3): THREE.Vector3 {
  const d = DEFENSES.phase_dodge;
  const t = now();
  const flat = dir.clone().setY(0);
  if (flat.lengthSq() < 0.01) flat.set(-Math.sin(e.yaw), 0, -Math.cos(e.yaw));
  flat.normalize();
  const hit = raycast(e.position, flat, d.value!, e.body);
  const dist = hit ? Math.max(0, hit.distance - 0.6) : d.value!;
  const dest = e.position.clone().addScaledVector(flat, dist);
  phaseFx(e.position, dest);
  if (e.isLocal) netHooks.onFx('phase', e.position, dest);
  e.invulnUntil = t + d.duration!;
  cd.defenseActiveUntil = t + d.duration!;
  cd.defenseReadyAt = t + d.cooldown;
  return dest;
}

export function deployHoloWall(e: Entity, cd: CooldownState) {
  const d = DEFENSES.holo_wall;
  const t = now();
  const fwd = new THREE.Vector3(-Math.sin(e.yaw), 0, -Math.cos(e.yaw));
  const p = e.position.clone().addScaledVector(fwd, 2.2);
  playAt('wall', e.isLocal, p);
  useDeployables.getState().addWall({ ownerId: e.id, pos: [p.x, p.y - 0.9, p.z], yaw: e.yaw, until: t + d.duration!, color: d.color });
  if (e.isLocal) netHooks.onDeploy({ kind: 'wall', pos: [p.x, p.y - 0.9, p.z], yaw: e.yaw, dur: d.duration!, color: d.color });
  cd.defenseActiveUntil = t + d.duration!;
  cd.defenseReadyAt = t + d.cooldown;
}

/** Nano-réparation : soin progressif (appliqué par CombatSystem). */
export function nanoRegen(e: Entity, cd: CooldownState) {
  const d = DEFENSES.nano_regen;
  const t = now();
  e.regenUntil = t + d.duration!;
  e.regenRate = d.value! / d.duration!;
  playAt('heal', e.isLocal, e.position);
  fx.sparks(e.position, d.color, 24, 3);
  cd.defenseActiveUntil = e.regenUntil;
  cd.defenseReadyAt = t + d.cooldown;
}

/** Surcharge : bouclier plein + 50 points temporaires. */
export function overshield(e: Entity, cd: CooldownState) {
  const d = DEFENSES.overshield;
  const t = now();
  e.shield = e.maxShield + d.value!;
  e.overshieldUntil = t + d.duration!;
  audio.play('bubble', e.isLocal ? null : e.position, { rate: 1.2 });
  fx.ring(e.position.clone().add(new THREE.Vector3(0, -0.85, 0)), 2.2, d.color, 0.5);
  cd.defenseActiveUntil = e.overshieldUntil;
  cd.defenseReadyAt = t + d.cooldown;
}

/** Champ déflecteur : pulvérise les projectiles ennemis proches, dégâts restants ÷2. */
export function deflector(e: Entity, cd: CooldownState) {
  const d = DEFENSES.deflector;
  const t = now();
  e.deflectUntil = t + d.duration!;
  audio.play('wall', e.isLocal ? null : e.position, { rate: 2, volume: 0.6 });
  cd.defenseActiveUntil = e.deflectUntil;
  cd.defenseReadyAt = t + d.duration! + d.cooldown;
}
