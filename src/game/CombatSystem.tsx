'use client';
import { useFrame } from '@react-three/fiber';
import { CuboidCollider, RigidBody, useRapier } from '@react-three/rapier';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useGame } from '@/store/game';
import { entities, isEnemy, now } from './combat/entities';
import { phys, hasLineOfSight } from './combat/physics';
import { projectiles, updateProjectiles } from './combat/projectiles';
import { SHIELD_REGEN_DELAY, SHIELD_REGEN_RATE, applyDamage } from './combat/damage';
import { combatEvents } from './combat/events';
import { useDeployables, type Drone, type HoloWall, type Turret } from './combat/deployables';
import { canTarget } from './combat/weapons';
import { fx } from './combat/fx';
import FxLayer from './FxLayer';
import Pickups, { PICKUP_RESPAWN, type PickupState } from './Pickups';
import type { MapLayout } from './maps/types';
import { netHooks } from './combat/net-hooks';

/** En ligne, le monde ne se fige jamais (les autres joueurs continuent). */
export function simulationFrozen() {
  const phase = useGame.getState().phase;
  if (phase === 'loading') return true;
  return !netHooks.online && (phase === 'ready' || phase === 'paused');
}

/** Bonus de la map en cours (pour les ramassages signalés par le réseau). */
const livePickups: { current: PickupState[] } = { current: [] };
export function markPickupTaken(idx: number) {
  const p = livePickups.current[idx];
  if (!p) return;
  p.activeAt = now() + PICKUP_RESPAWN[p.type];
  fx.sparks(new THREE.Vector3(p.pos[0], p.pos[1] + 1, p.pos[2]), '#ffffff', 10, 4);
}

const MAX_PROJ = 256;

/** Rendu instancié des projectiles (un seul draw call). */
function ProjectileMeshes() {
  const ref = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const color = useMemo(() => new THREE.Color(), []);
  const geo = useMemo(() => new THREE.CapsuleGeometry(0.06, 0.5, 2, 6).rotateX(Math.PI / 2), []);
  useLayoutEffect(() => {
    ref.current!.count = 0;
  }, []);
  useFrame(() => {
    const m = ref.current!;
    let n = 0;
    for (const p of projectiles) {
      if (n >= MAX_PROJ) break;
      dummy.position.copy(p.pos).add(p.visualOffset);
      dummy.lookAt(dummy.position.clone().add(p.vel));
      if (p.weaponId === 'disc_launcher') {
        // disque plat qui tourne sur lui-même
        dummy.rotateZ(performance.now() / 40);
        dummy.scale.set(3.2, 0.5, 0.35);
      } else {
        const big = p.splash ? 2.6 : p.weaponId === 'flux_smg' ? 0.8 : 1;
        dummy.scale.set(big, big, p.splash ? 0.8 : 1.4);
      }
      dummy.updateMatrix();
      m.setMatrixAt(n, dummy.matrix);
      m.setColorAt(n, color.set(p.color).multiplyScalar(3));
      n++;
    }
    m.count = n;
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  });
  return (
    <instancedMesh ref={ref} args={[geo, undefined, MAX_PROJ]} frustumCulled={false}>
      <meshBasicMaterial toneMapped={false} />
    </instancedMesh>
  );
}

// --------------------------------------------------------------- Déployables

function HoloWallView({ wall }: { wall: HoloWall }) {
  const mat = useRef<THREE.MeshBasicMaterial>(null);
  useFrame(({ clock }) => {
    if (!mat.current) return;
    const left = wall.until - now();
    mat.current.opacity = 0.28 + Math.sin(clock.elapsedTime * 20) * 0.04 - (left < 1 ? (Math.sin(clock.elapsedTime * 40) > 0 ? 0.2 : 0) : 0);
  });
  return (
    <RigidBody type="fixed" colliders={false} position={wall.pos} rotation={[0, wall.yaw, 0]} userData={{ holo: true }}>
      <CuboidCollider args={[2, 1.5, 0.12]} position={[0, 1.5, 0]} />
      <mesh position={[0, 1.5, 0]}>
        <planeGeometry args={[4, 3, 8, 6]} />
        <meshBasicMaterial ref={mat} color={wall.color} transparent opacity={0.3} side={THREE.DoubleSide} depthWrite={false} toneMapped={false} />
      </mesh>
      <mesh position={[0, 1.5, 0]}>
        <planeGeometry args={[4, 3, 8, 6]} />
        <meshBasicMaterial color={wall.color} wireframe transparent opacity={0.5} toneMapped={false} />
      </mesh>
      {[0.02, 3].map((y) => (
        <mesh key={y} position={[0, y, 0]}>
          <boxGeometry args={[4.1, 0.06, 0.06]} />
          <meshBasicMaterial color={wall.color} toneMapped={false} />
        </mesh>
      ))}
    </RigidBody>
  );
}

function TurretView({ turret }: { turret: Turret }) {
  const head = useRef<THREE.Group>(null);
  const next = useRef(0);
  const eye = useMemo(() => new THREE.Vector3(turret.pos[0], turret.pos[1] + 1.1, turret.pos[2]), [turret.pos]);
  useFrame(() => {
    if (simulationFrozen()) return;
    const owner = entities.get(turret.ownerId);
    if (!owner) return;
    if (owner.isRemote) return; // la machine du propriétaire fait tirer sa tourelle
    const t = now();
    let target = null as null | (typeof owner);
    let bd = 25;
    entities.forEach((e) => {
      if (!canTarget(owner, e)) return;
      const d = e.position.distanceTo(eye);
      if (d < bd && hasLineOfSight(eye, e.position, null, e)) { bd = d; target = e; }
    });
    if (!target || !head.current) return;
    const tg = target as typeof owner;
    head.current.rotation.y = Math.atan2(tg.position.x - eye.x, tg.position.z - eye.z);
    if (t >= next.current) {
      next.current = t + 0.25;
      const aimed = tg.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.6, (Math.random() - 0.3) * 0.8, (Math.random() - 0.5) * 0.6));
      fx.beam(eye, aimed, turret.color, 0.03, 0.12);
      if (Math.random() < 0.7) applyDamage(tg, 8, { attackerId: owner.id, cause: 'turret', from: eye });
    }
  });
  return (
    <group position={turret.pos}>
      <mesh position={[0, 0.3, 0]}><cylinderGeometry args={[0.35, 0.5, 0.6, 8]} /><meshStandardMaterial color="#2a2f45" metalness={0.8} roughness={0.3} /></mesh>
      <mesh position={[0, 0.62, 0]}><torusGeometry args={[0.36, 0.03, 6, 20]} /><meshBasicMaterial color={turret.color} toneMapped={false} /></mesh>
      <group ref={head} position={[0, 1.1, 0]}>
        <mesh><boxGeometry args={[0.5, 0.35, 0.5]} /><meshStandardMaterial color="#3a4060" metalness={0.7} roughness={0.3} /></mesh>
        <mesh position={[0, 0, 0.45]}><boxGeometry args={[0.1, 0.1, 0.5]} /><meshStandardMaterial color="#1a1d2c" /></mesh>
        <mesh position={[0, 0.05, 0.26]}><boxGeometry args={[0.3, 0.06, 0.02]} /><meshBasicMaterial color={turret.color} toneMapped={false} /></mesh>
      </group>
    </group>
  );
}

function HealDroneView({ drone }: { drone: Drone }) {
  const ref = useRef<THREE.Group>(null);
  const beamT = useRef(0);
  useFrame(({ clock }, dt) => {
    const owner = entities.get(drone.ownerId);
    if (!owner || !ref.current) return;
    const t = clock.elapsedTime;
    ref.current.position.set(owner.position.x + Math.cos(t * 2) * 0.9, owner.position.y + 1.3 + Math.sin(t * 3) * 0.1, owner.position.z + Math.sin(t * 2) * 0.9);
    ref.current.rotation.y = t * 4;
    if (simulationFrozen()) return;
    // soin : propriétaire + alliés proches (chaque machine soigne ses propres entités)
    entities.forEach((e) => {
      if (!e.alive || e.isRemote || isEnemy(owner, e)) return;
      if (e.position.distanceTo(owner.position) > 6) return;
      e.hp = Math.min(e.maxHp, e.hp + 15 * Math.min(dt, 0.05));
    });
    beamT.current -= dt;
    if (beamT.current <= 0 && owner.alive && owner.hp < owner.maxHp - 1) {
      beamT.current = 0.15;
      fx.beam(ref.current.position, owner.position, drone.color, 0.02, 0.15);
    }
  });
  return (
    <group ref={ref}>
      <mesh><octahedronGeometry args={[0.16]} /><meshStandardMaterial color="#3a4060" metalness={0.8} /></mesh>
      <mesh rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[0.26, 0.02, 6, 20]} /><meshBasicMaterial color={drone.color} toneMapped={false} /></mesh>
      <pointLight color={drone.color} intensity={2} distance={3} />
    </group>
  );
}

// --------------------------------------------------------------- Système

export default function CombatSystem({ layout }: { layout: MapLayout }) {
  const { world, rapier } = useRapier();
  const pickups = useMemo<PickupState[]>(() => layout.pickups.map((p) => ({ ...p, activeAt: 0 })), [layout]);
  livePickups.current = pickups;
  const walls = useDeployables((s) => s.walls);
  const turrets = useDeployables((s) => s.turrets);
  const drones = useDeployables((s) => s.drones);

  useEffect(() => {
    phys.world = world;
    phys.rapier = rapier;
    projectiles.length = 0;
    useDeployables.getState().clear();
    return () => {
      phys.world = null;
      projectiles.length = 0;
    };
  }, [world, rapier]);

  useFrame((_, delta) => {
    if (simulationFrozen()) return;
    const dt = Math.min(delta, 0.05);
    const t = now();
    updateProjectiles(dt);
    useDeployables.getState().prune(t);

    entities.forEach((e) => {
      if (!e.alive || e.isRemote) return;
      // régénération du bouclier
      if (t - e.lastDamageAt > (e.regenDelay ?? SHIELD_REGEN_DELAY) && e.shield < e.maxShield) e.shield = Math.min(e.maxShield, e.shield + SHIELD_REGEN_RATE * dt);
      // surcharge de bouclier : s'estompe à la fin de l'effet
      if (e.shield > e.maxShield && t > e.overshieldUntil) e.shield = Math.max(e.maxShield, e.shield - 30 * dt);
      // nano-réparation
      if (t < e.regenUntil && e.hp < e.maxHp) {
        e.hp = Math.min(e.maxHp, e.hp + e.regenRate * dt);
        if (Math.random() < dt * 12) fx.sparks(e.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.8, Math.random() * 0.8, (Math.random() - 0.5) * 0.8)), '#5dff8a', 1, 1.5);
      }
      if (e.bubble && e.bubble.until <= t) e.bubble = null;
      // bonus
      for (let i = 0; i < pickups.length; i++) {
        const p = pickups[i];
        if (t < p.activeAt) continue;
        const feetY = e.position.y - 0.9;
        if (Math.hypot(e.position.x - p.pos[0], e.position.z - p.pos[2]) > 1.3 || Math.abs(feetY - p.pos[1]) > 1.5) continue;
        if (p.type === 'health') {
          if (e.hp >= e.maxHp) continue;
          e.hp = Math.min(e.maxHp, e.hp + 50);
        } else if (p.type === 'ammo') {
          if (e.weapons.length) e.weapons.forEach((w) => w.refill());
          else e.weapon?.refill();
        } else {
          e.boostUntil = t + 10;
        }
        p.activeAt = t + PICKUP_RESPAWN[p.type];
        fx.sparks(new THREE.Vector3(p.pos[0], p.pos[1] + 1, p.pos[2]), '#ffffff', 14, 4);
        combatEvents.emit({ type: 'pickup', entityId: e.id, kind: p.type });
        if (e.isLocal) netHooks.onPickup(i);
      }
    });
  });

  return (
    <>
      <Pickups items={pickups} />
      <ProjectileMeshes />
      <FxLayer />
      {walls.map((w) => <HoloWallView key={w.id} wall={w} />)}
      {turrets.map((tu) => <TurretView key={tu.id} turret={tu} />)}
      {drones.map((d) => <HealDroneView key={d.id} drone={d} />)}
    </>
  );
}
