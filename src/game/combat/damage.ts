import * as THREE from 'three';
import { entities, forwardOf, isEnemy, now, type Entity } from './entities';
import { combatEvents, type KillCause } from './events';
import { fx } from './fx';
import { netHooks } from './net-hooks';

export interface DamageOpts {
  attackerId: string | null;
  cause: KillCause;
  ignoresShield?: boolean;
  from?: THREE.Vector3 | null;
  headshot?: boolean;
  /** Dégâts infligés à soi-même (ex. explosion de son propre lanceur) */
  selfHit?: boolean;
  /** Dégâts reçus du réseau : le bonus du tireur est déjà appliqué. */
  preBoosted?: boolean;
}

export const SHIELD_REGEN_DELAY = 4;
export const SHIELD_REGEN_RATE = 20;
const ASSIST_WINDOW = 8;

const _dir = new THREE.Vector3();
const _fwd = new THREE.Vector3();

/**
 * Applique des dégâts en respectant l'ordre des protections :
 * invulnérabilité → bonus de dégâts → armure réactive → bulle frontale → bouclier → PV.
 * Renvoie les dégâts réellement infligés.
 */
export function applyDamage(target: Entity, raw: number, o: DamageOpts): number {
  if (!target.alive || raw <= 0) return 0;
  const t = now();
  if (t < target.invulnUntil) return 0;
  const attacker = o.attackerId ? entities.get(o.attackerId) ?? null : null;
  if (attacker && attacker !== target && !isEnemy(attacker, target)) return 0;

  let dmg = raw;
  if (attacker && !o.preBoosted && t < attacker.boostUntil) dmg *= 1.5;

  // Joueur distant : sa machine fait autorité sur ses PV. On envoie le coup et on prédit l'effet.
  if (target.isRemote) {
    if (attacker && attacker.isLocal) {
      netHooks.sendHit(target.id, dmg, { cause: o.cause, headshot: o.headshot, ignoresShield: o.ignoresShield, from: o.from });
      attacker.stats.damage += dmg;
    }
    target.lastDamageAt = t;
    combatEvents.emit({
      type: 'damage', targetId: target.id, attackerId: o.attackerId, amount: dmg, headshot: !!o.headshot,
      fromX: o.from?.x ?? target.position.x, fromZ: o.from?.z ?? target.position.z,
    });
    return dmg;
  }
  if (target.defenseId === 'reactive_armor') dmg *= 0.75;
  if (target.defenseId === 'kinetic_dampers' && (o.cause === 'pulse_launcher' || o.cause === 'explosion' || o.cause === 'ability')) dmg *= 0.5;
  if (t < target.deflectUntil) dmg *= 0.5;

  // Bouclier énergétique : bulle frontale (angle ~70° de chaque côté)
  if (target.bubble && t < target.bubble.until && o.from) {
    _dir.copy(o.from).sub(target.position).setY(0).normalize();
    if (_dir.dot(forwardOf(target, _fwd)) > 0.3) {
      const absorbed = Math.min(target.bubble.hp, dmg);
      target.bubble.hp -= absorbed;
      dmg -= absorbed;
      if (target.bubble.hp <= 0) target.bubble = null;
      combatEvents.emit({ type: 'bubble', targetId: target.id });
      fx.sparks(target.position.clone().addScaledVector(_fwd, 1.1), '#00f0ff', 6, 4);
    }
  }

  let dealt = 0;
  if (!o.ignoresShield && target.shield > 0 && dmg > 0) {
    const s = Math.min(target.shield, dmg);
    target.shield -= s;
    dmg -= s;
    dealt += s;
  }
  const h = Math.min(target.hp, dmg);
  target.hp -= h;
  dealt += h;
  if (dealt <= 0) return 0;

  target.lastDamageAt = t;
  target.stats.damageTaken += dealt;
  if (attacker && attacker !== target) {
    attacker.stats.damage += dealt;
    target.recentAttackers.set(attacker.id, t);
  }
  combatEvents.emit({
    type: 'damage', targetId: target.id, attackerId: o.attackerId, amount: dealt, headshot: !!o.headshot,
    fromX: o.from?.x ?? target.position.x, fromZ: o.from?.z ?? target.position.z,
  });

  if (target.hp <= 0) killEntity(target, o.attackerId && o.attackerId !== target.id ? o.attackerId : null, o.cause, !!o.headshot);
  return dealt;
}

/** Élimine une entité ; attribue le kill et les assistances. */
export function killEntity(target: Entity, killerId: string | null, cause: KillCause, headshot = false) {
  if (!target.alive) return;
  const t = now();
  target.alive = false;
  target.hp = 0;
  target.stats.deaths++;
  const killer = killerId ? entities.get(killerId) ?? null : null;
  if (killer && killer !== target) killer.stats.kills++;
  const assisters: string[] = [];
  target.recentAttackers.forEach((when, id) => {
    if (id !== killerId && t - when < ASSIST_WINDOW) {
      const a = entities.get(id);
      if (a) a.stats.assists++;
      assisters.push(id);
    }
  });
  target.recentAttackers.clear();
  combatEvents.emit({ type: 'kill', killerId: killer?.id ?? null, victimId: target.id, cause, headshot, assisters });
  target.onKilled?.(killer?.id ?? null);
}

/** Mort environnementale (chute, zone) : le dernier attaquant récent récupère le kill. */
export function killByEnvironment(target: Entity, cause: KillCause) {
  const t = now();
  let killer: string | null = null;
  let latest = 0;
  target.recentAttackers.forEach((when, id) => {
    if (t - when < 6 && when > latest) { latest = when; killer = id; }
  });
  killEntity(target, killer, cause);
}
