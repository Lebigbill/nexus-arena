import * as THREE from 'three';
import type { Equipped } from '@/lib/battlepass';
import type { RapierRigidBody } from '@react-three/rapier';
import { CLASSES, type ClassId, type DefenseId, type ModuleId, type WeaponId } from '@/lib/game/config';
import type { WeaponState } from './weapons';

export type Team = 'none' | 'red' | 'cyan';

export interface EntityStats {
  kills: number; deaths: number; assists: number; damage: number; damageTaken: number;
  shotsFired: number; shotsHit: number; objectives: number;
}

/** Tout ce qui peut prendre des dégâts : joueur local, bots, joueurs distants. */
export interface Entity {
  id: string;
  name: string;
  team: Team;
  isBot: boolean;
  isLocal: boolean;
  /** Joueur distant (simulé sur une autre machine). */
  isRemote: boolean;
  classId: ClassId;
  weaponId: WeaponId;
  defenseId: DefenseId;
  hp: number; maxHp: number;
  shield: number; maxShield: number;
  energy: number; maxEnergy: number;
  alive: boolean;
  /** Centre de la capsule (mis à jour chaque frame par le propriétaire). */
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  yaw: number;
  /** Inclinaison de la visée (animation du haut du corps). */
  pitch: number;
  /** Cosmétiques équipés (armure, skin d'arme, traînée…). */
  cosmetics: Equipped;
  body: RapierRigidBody | null;
  /** Arme en main (= weapons[slot]). */
  weapon: WeaponState | null;
  /** Arme principale et arme secondaire. */
  weapons: WeaponState[];
  slot: number;
  /** Impossible de tirer pendant le changement d'arme. */
  switchUntil: number;
  modules: ModuleId[];
  /** Effets des modules. */
  speedMul: number;
  cdMul: number;
  regenDelay: number;
  /** Défenses actives : nano-réparation, surcharge, déflecteur. */
  regenUntil: number;
  regenRate: number;
  overshieldUntil: number;
  deflectUntil: number;
  cloakUntil: number;
  invulnUntil: number;
  boostUntil: number;
  bubble: { hp: number; until: number } | null;
  lastDamageAt: number;
  lastFiredAt: number;
  recentAttackers: Map<string, number>;
  stats: EntityStats;
  onKilled?: (killerId: string | null) => void;
  applyImpulse?: (v: THREE.Vector3) => void;
}

export const entities = new Map<string, Entity>();

export const now = () => performance.now() / 1000;

export function emptyStats(): EntityStats {
  return { kills: 0, deaths: 0, assists: 0, damage: 0, damageTaken: 0, shotsFired: 0, shotsHit: 0, objectives: 0 };
}

export function createEntity(p: {
  id: string; name: string; team?: Team; isBot?: boolean; isLocal?: boolean; isRemote?: boolean;
  classId: ClassId; weaponId: WeaponId; defenseId: DefenseId; cosmetics?: Equipped;
}): Entity {
  const cls = CLASSES[p.classId];
  return {
    id: p.id, name: p.name, team: p.team ?? 'none', isBot: !!p.isBot, isLocal: !!p.isLocal, isRemote: !!p.isRemote,
    classId: p.classId, weaponId: p.weaponId, defenseId: p.defenseId,
    hp: cls.hp, maxHp: cls.hp, shield: cls.shield, maxShield: cls.shield, energy: cls.energy, maxEnergy: cls.energy,
    alive: true,
    position: new THREE.Vector3(), velocity: new THREE.Vector3(), yaw: 0, pitch: 0, cosmetics: p.cosmetics ?? {},
    body: null, weapon: null, weapons: [], slot: 0, switchUntil: 0, modules: [],
    speedMul: 1, cdMul: 1, regenDelay: 4,
    regenUntil: 0, regenRate: 0, overshieldUntil: 0, deflectUntil: 0,
    cloakUntil: 0, invulnUntil: 0, boostUntil: 0, bubble: null,
    lastDamageAt: 0, lastFiredAt: 0, recentAttackers: new Map(), stats: emptyStats(),
  };
}

export function resetEntityVitals(e: Entity) {
  e.hp = e.maxHp;
  e.shield = e.maxShield;
  e.energy = e.maxEnergy;
  e.alive = true;
  e.bubble = null;
  e.cloakUntil = 0;
  e.boostUntil = 0;
  e.invulnUntil = now() + 1.5; // protection de réapparition
  e.regenUntil = e.overshieldUntil = e.deflectUntil = 0;
  if (e.weapons.length) e.weapons.forEach((w) => w.refill());
  else e.weapon?.refill();
}

export function isEnemy(a: Entity, b: Entity) {
  if (a.id === b.id) return false;
  return a.team === 'none' || a.team !== b.team;
}

export function isCloaked(e: Entity, t = now()) {
  return t < e.cloakUntil;
}

export function forwardOf(e: Entity, out = new THREE.Vector3()) {
  return out.set(-Math.sin(e.yaw), 0, -Math.cos(e.yaw));
}

/** Point d'apparition le plus éloigné des ennemis vivants. */
export function pickSafeSpawn(forId: string, spawns: [number, number, number][]): [number, number, number] {
  const self = entities.get(forId);
  let best = spawns[Math.floor(Math.random() * spawns.length)];
  let bestScore = -Infinity;
  for (const s of spawns) {
    let minD = Infinity;
    entities.forEach((e) => {
      if (!e.alive || e.id === forId || (self && !isEnemy(self, e))) return;
      minD = Math.min(minD, Math.hypot(e.position.x - s[0], e.position.z - s[2]));
    });
    const score = (minD === Infinity ? 50 : minD) + Math.random() * 8;
    if (score > bestScore) { bestScore = score; best = s; }
  }
  return best;
}
