'use client';
import { randomEquipped } from '@/lib/battlepass';
import { useFrame, useThree } from '@react-three/fiber';
import { CapsuleCollider, RigidBody, useRapier, type RapierCollider, type RapierRigidBody } from '@react-three/rapier';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import type { KinematicCharacterController } from '@dimforge/rapier3d-compat';
import CharacterModel from '@/components/three/CharacterModel';
import { CLASSES, type ClassId, type DefenseId, type WeaponId } from '@/lib/game/config';
import { useGame } from '@/store/game';
import { HALF_HEIGHT, RADIUS } from './Player';
import { createEntity, entities, isCloaked, now, pickSafeSpawn, resetEntityVitals, type Entity, type Team } from './combat/entities';
import { killByEnvironment } from './combat/damage';
import { WeaponState, canTarget, fireWeapon } from './combat/weapons';
import { hasLineOfSight, raycast } from './combat/physics';
import {
  activateEnergyShield, cloak, createCooldowns, deflector, deployHealDrone, deployHoloWall, deployTurret, nanoRegen, overshield, phaseDodge, seismicCharge,
} from './combat/abilities';
import { fx } from './combat/fx';
import { findPath, nearestNode } from './ai/nav';
import type { MapLayout } from './maps/types';
import { matchRules, platformVelocityBelow, spawnsFor } from './modes/rules';
import { objectiveGoal } from './modes/goals';

export type Difficulty = 'easy' | 'normal' | 'hard';

const DIFF: Record<Difficulty, { reaction: number; aimError: number; burst: [number, number]; pause: [number, number]; lead: number; view: number }> = {
  easy: { reaction: 0.85, aimError: 0.09, burst: [0.4, 0.8], pause: [0.9, 1.6], lead: 0, view: 30 },
  normal: { reaction: 0.45, aimError: 0.05, burst: [0.6, 1.2], pause: [0.5, 1.0], lead: 0.5, view: 42 },
  hard: { reaction: 0.25, aimError: 0.025, burst: [0.9, 1.6], pause: [0.3, 0.6], lead: 0.9, view: 55 },
};

/** Distance de combat préférée par arme. */
const PREFERRED: Record<WeaponId, number> = {
  plasma: 16, railgun: 32, fusion_blade: 1.8, pulse_launcher: 14, arc_cannon: 8,
  scatter_gun: 6, flux_smg: 10, burst_rifle: 24, disc_launcher: 14, ion_pistol: 14,
};

const RESPAWN = 4;
const EYE = 0.65;

interface Props {
  id: string;
  name: string;
  team?: Team;
  classId: ClassId;
  weaponId: WeaponId;
  defenseId: DefenseId;
  difficulty: Difficulty;
  accent: string;
  layout: MapLayout;
  gravity: number;
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);

export default function Bot({ id, name, team = 'none', classId, weaponId, defenseId, difficulty, accent, layout, gravity }: Props) {
  const body = useRef<RapierRigidBody>(null);
  const collider = useRef<RapierCollider>(null);
  const ctrl = useRef<KinematicCharacterController | null>(null);
  const { world } = useRapier();
  const camera = useThree((s) => s.camera);
  const visual = useRef<THREE.Group>(null);
  const hpFill = useRef<THREE.Mesh>(null);
  const shFill = useRef<THREE.Mesh>(null);
  const bar = useRef<THREE.Group>(null);
  const bubbleMesh = useRef<THREE.Mesh>(null);
  const [cloaked, setCloaked] = useState(false);
  const [alive, setAlive] = useState(true);
  const cfg = DIFF[difficulty];
  const spawn = useMemo(() => pickSafeSpawn(id, spawnsFor({ team }, layout)), [id, layout, team]);
  const cls = CLASSES[classId];

  const ent = useRef<Entity | null>(null);
  const cd = useRef(createCooldowns());
  const ai = useRef({
    vel: new THREE.Vector3(),
    impulse: new THREE.Vector3(),
    grounded: false,
    path: [] as number[],
    pathIdx: 0,
    target: null as Entity | null,
    seenAt: 0,
    acquiredAt: 0,
    perceiveTimer: 0,
    strafe: 1,
    strafeTimer: 0,
    burstUntil: 0,
    pauseUntil: 0,
    stuckTimer: 0,
    lastPos: new THREE.Vector3(),
    respawnAt: 0,
    chargeStart: 0,
    lockUntil: 0,
  });

  const nameTex = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 48;
    const g = c.getContext('2d')!;
    g.font = 'bold 28px Orbitron, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.shadowColor = accent; g.shadowBlur = 8;
    g.fillStyle = '#ffffff';
    g.fillText(name, 128, 24);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }, [name, accent]);

  const botCosmetics = useMemo(() => randomEquipped(id.split('').reduce((a, ch) => a + ch.charCodeAt(0), 0)), [id]);

  useEffect(() => {
    const c = world.createCharacterController(0.02);
    c.setUp({ x: 0, y: 1, z: 0 });
    c.setSlideEnabled(true);
    c.setMaxSlopeClimbAngle((55 * Math.PI) / 180);
    c.enableAutostep(0.45, 0.2, true);
    c.enableSnapToGround(0.35);
    ctrl.current = c;

    const e = createEntity({ id, name, team, isBot: true, classId, weaponId, defenseId, cosmetics: botCosmetics });
    e.weapon = new WeaponState(weaponId);
    e.body = body.current;
    e.position.set(spawn[0], spawn[1] + 0.92, spawn[2]);
    e.applyImpulse = (v) => {
      ai.current.impulse.add(v);
      ai.current.lockUntil = now() + 0.4;
    };
    e.onKilled = () => {
      ai.current.respawnAt = now() + RESPAWN;
      fx.explosion(e.position, 1.8, accent);
      fx.sparks(e.position, accent, 30, 7);
      body.current?.setEnabled(false);
      setAlive(false);
    };
    entities.set(id, e);
    ent.current = e;
    return () => {
      world.removeCharacterController(c);
      entities.delete(id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const groundAhead = (from: THREE.Vector3, dir: THREE.Vector3, dist = 1.3) => {
    const p = from.clone().addScaledVector(dir, dist);
    return !!raycast(p, new THREE.Vector3(0, -1, 0), 3.2, body.current);
  };

  const newPath = (e: Entity) => {
    const nav = layout.nav;
    const from = nearestNode(nav, e.position.clone().setY(e.position.y - 0.9));
    // objectif du mode (noyau, zone, centre de la zone sûre) la plupart du temps
    const goal = Math.random() < 0.8 ? objectiveGoal(e, layout) : null;
    const to = goal ? nearestNode(nav, new THREE.Vector3(goal[0], goal[1], goal[2])) : Math.floor(Math.random() * nav.nodes.length);
    ai.current.path = findPath(nav, from, to);
    ai.current.pathIdx = 0;
  };

  useFrame((_, delta) => {
    const e = ent.current;
    const b = body.current;
    const col = collider.current;
    const kcc = ctrl.current;
    if (!e || !b || !col || !kcc) return;
    if (!e.body) e.body = b;
    const phase = useGame.getState().phase;
    const frozen = phase === 'ready' || phase === 'paused' || phase === 'loading';
    const dt = Math.min(delta, 1 / 20);
    const t = now();
    const s = ai.current;
    const ws = e.weapon!;

    // ---- Réapparition --------------------------------------------------
    if (!e.alive) {
      if (!frozen && matchRules.respawn && t >= s.respawnAt) {
        const sp = pickSafeSpawn(id, spawnsFor(e, layout));
        b.setEnabled(true);
        b.setTranslation({ x: sp[0], y: sp[1] + 1.2, z: sp[2] }, true);
        b.setNextKinematicTranslation({ x: sp[0], y: sp[1] + 1.2, z: sp[2] });
        e.position.set(sp[0], sp[1] + 1.2, sp[2]);
        resetEntityVitals(e);
        s.vel.set(0, 0, 0);
        s.path = [];
        s.target = null;
        setAlive(true);
      }
      return;
    }

    if (!frozen) {
      ws.update(t, dt);

      // ---- Perception (5 Hz) -------------------------------------------
      s.perceiveTimer -= dt;
      const eye = e.position.clone().add(new THREE.Vector3(0, EYE, 0));
      if (s.perceiveTimer <= 0) {
        s.perceiveTimer = 0.2;
        let best: Entity | null = null;
        let bd = cfg.view;
        entities.forEach((o) => {
          if (!canTarget(e, o)) return;
          const d = o.position.distanceTo(e.position);
          // les dégâts récents attirent l'attention même hors du champ de vision
          const attacked = e.recentAttackers.has(o.id) && t - (e.recentAttackers.get(o.id) ?? 0) < 3;
          if (d < bd && (attacked || d < cfg.view) && hasLineOfSight(eye, o.position, b, o)) { bd = d; best = o; }
        });
        if (best && best !== s.target) s.acquiredAt = t;
        if (best) s.seenAt = t;
        if (best) s.target = best;
        else if (s.target && t - s.seenAt > 2.5) s.target = null;
      }
      const target = s.target && s.target.alive && canTarget(e, s.target) ? s.target : null;
      const visible = !!target && t - s.seenAt < 0.3;

      // ---- Déplacement --------------------------------------------------
      const wish = new THREE.Vector3();
      let speed = cls.speed;
      if (target) {
        const to = target.position.clone().sub(e.position).setY(0);
        const dist = to.length();
        to.normalize();
        const pref = PREFERRED[weaponId];
        if (dist > pref + 3) wish.add(to);
        else if (dist < pref - 3) wish.addScaledVector(to, -0.8);
        s.strafeTimer -= dt;
        if (s.strafeTimer <= 0) { s.strafe = Math.random() < 0.5 ? -1 : 1; s.strafeTimer = rand(0.5, 1.4); }
        wish.add(new THREE.Vector3(-to.z, 0, to.x).multiplyScalar(s.strafe * 0.9));
        e.yaw = Math.atan2(-to.x, -to.z);
        e.pitch = Math.atan2(to.y, Math.hypot(to.x, to.z));
        if (!visible) {
          // poursuite par le graphe si la cible n'est plus visible
          if (s.path.length === 0 || s.pathIdx >= s.path.length) {
            const nav = layout.nav;
            s.path = findPath(nav, nearestNode(nav, e.position.clone().setY(e.position.y - 0.9)), nearestNode(nav, target.position.clone().setY(target.position.y - 0.9)));
            s.pathIdx = 0;
          }
        }
      }
      if (!target || !visible) {
        if (s.path.length === 0 || s.pathIdx >= s.path.length) newPath(e);
        const node = layout.nav.nodes[s.path[s.pathIdx]];
        if (node) {
          const to = new THREE.Vector3(node[0] - e.position.x, 0, node[2] - e.position.z);
          if (to.length() < 1.0) s.pathIdx++;
          else {
            wish.copy(to.normalize());
            if (!target) e.yaw = THREE.MathUtils.lerp(e.yaw, Math.atan2(-to.x, -to.z), 0.15);
          }
        }
        speed *= target ? 1 : 0.75;
      }
      if (wish.lengthSq() > 0) wish.normalize();
      // sécurité : ne pas marcher dans le vide
      if (wish.lengthSq() > 0 && s.grounded && !groundAhead(e.position, wish)) {
        wish.set(0, 0, 0);
        s.strafe *= -1;
        if (!target) s.path = [];
      }

      const locked = t < s.lockUntil;
      const k = 1 - Math.exp(-(s.grounded && !locked ? 10 : locked ? 1 : 3) * dt);
      s.vel.x += (wish.x * speed - s.vel.x) * k;
      s.vel.z += (wish.z * speed - s.vel.z) * k;
      if (s.impulse.lengthSq() > 0) {
        s.vel.add(s.impulse);
        if (s.impulse.y > 0) s.grounded = false;
        s.impulse.set(0, 0, 0);
      }
      // sauts occasionnels en combat (Voltigeur plus souvent)
      const horiz = new THREE.Vector3(s.vel.x, 0, s.vel.z);
      const safeJump = horiz.lengthSq() < 0.25 || groundAhead(e.position, horiz.normalize(), 3);
      if (target && s.grounded && safeJump && Math.random() < dt * (classId === 'voltigeur' ? 0.8 : 0.15)) {
        s.vel.y = Math.sqrt(2 * Math.abs(gravity) * 1.3);
        s.grounded = false;
      }
      s.vel.y += gravity * dt;
      if (s.grounded && s.vel.y < 0) s.vel.y = -0.5;

      const plat = s.grounded ? platformVelocityBelow(e.position, b) : null;
      kcc.computeColliderMovement(col, { x: (s.vel.x + (plat?.x ?? 0)) * dt, y: (s.vel.y + (plat?.y ?? 0)) * dt, z: (s.vel.z + (plat?.z ?? 0)) * dt });
      const mv = kcc.computedMovement();
      s.grounded = kcc.computedGrounded();
      const p = b.translation();
      const next = new THREE.Vector3(p.x + mv.x, p.y + mv.y, p.z + mv.z);
      b.setNextKinematicTranslation(next);
      e.position.copy(next);
      e.velocity.copy(s.vel);

      // bloqué ?
      s.stuckTimer += dt;
      if (s.stuckTimer > 1.5) {
        if (!target && s.lastPos.distanceTo(next) < 0.6) s.path = [];
        s.lastPos.copy(next);
        s.stuckTimer = 0;
      }
      if (next.y < layout.killY) killByEnvironment(e, 'fall');

      // ---- Tir ----------------------------------------------------------
      if (target && visible && t - s.acquiredAt > cfg.reaction) {
        const dist = target.position.distanceTo(e.position);
        const aim = target.position.clone();
        if (ws.def.projectileSpeed) aim.addScaledVector(target.velocity, (dist / ws.def.projectileSpeed) * cfg.lead);
        aim.add(new THREE.Vector3(rand(-1, 1), rand(-0.8, 1), rand(-1, 1)).multiplyScalar(cfg.aimError * dist));
        const dir = aim.sub(eye).normalize();
        const inRange = dist <= ws.def.range * 0.95;
        if (t > s.pauseUntil && t > s.burstUntil) {
          s.burstUntil = t + rand(...cfg.burst);
          s.pauseUntil = s.burstUntil + rand(...cfg.pause);
        }
        const bursting = t < s.burstUntil;
        if (inRange && bursting && ws.canFire(t)) {
          if (weaponId === 'railgun') {
            if (!s.chargeStart) s.chargeStart = t;
            if (t - s.chargeStart > 0.9) { fireWeapon(e, ws, { origin: eye, dir, charge: 1, spread: 0 }); s.chargeStart = 0; }
          } else if (weaponId === 'fusion_blade') {
            if (dist < 3.2) {
              const lunge = dir.clone().setY(0).normalize().multiplyScalar(10);
              e.applyImpulse?.(lunge);
              fireWeapon(e, ws, { origin: eye, dir, spread: 0 });
            }
          } else {
            fireWeapon(e, ws, { origin: eye, dir, fxOrigin: eye.clone().addScaledVector(dir, 0.6).add(new THREE.Vector3(0, -0.25, 0)), spread: 0 });
          }
        }
        if (ws.usesAmmo && ws.ammo === 0) ws.startReload(t);
      } else {
        s.chargeStart = 0;
        if (ws.usesAmmo && ws.ammo < ws.def.magazine * 0.5 && !target) ws.startReload(t);
      }

      // ---- Capacités & défenses -----------------------------------------
      const c = cd.current;
      if (t >= c.abilityReadyAt && difficulty !== 'easy') {
        const dist = target ? target.position.distanceTo(e.position) : Infinity;
        if (classId === 'titan' && dist < 6) seismicCharge(e, c);
        else if (classId === 'spectre' && target && dist > 10) cloak(e, c);
        else if (classId === 'technomancer' && e.hp < e.maxHp * 0.6) deployHealDrone(e, c);
        else if (classId === 'technomancer' && visible && dist < 20) deployTurret(e, c);
      }
      if (t >= c.defenseReadyAt && t - e.lastDamageAt < 0.5) {
        if (defenseId === 'energy_shield') activateEnergyShield(e, c);
        else if (defenseId === 'holo_wall' && e.hp < e.maxHp * 0.6) deployHoloWall(e, c);
        else if (defenseId === 'nano_regen' && e.hp < e.maxHp * 0.6) nanoRegen(e, c);
        else if (defenseId === 'overshield' && e.shield < e.maxShield * 0.3) overshield(e, c);
        else if (defenseId === 'deflector') deflector(e, c);
        else if (defenseId === 'phase_dodge' && e.hp < e.maxHp * 0.5) {
          const side = new THREE.Vector3(Math.cos(e.yaw), 0, -Math.sin(e.yaw)).multiplyScalar(s.strafe);
          if (groundAhead(e.position, side, 6)) {
            const dest = phaseDodge(e, c, side);
            b.setTranslation({ x: dest.x, y: dest.y, z: dest.z }, true);
            b.setNextKinematicTranslation({ x: dest.x, y: dest.y, z: dest.z });
            e.position.copy(dest);
          }
        }
      }
    }

    // ---- Visuel -----------------------------------------------------------
    const isCl = isCloaked(e, t);
    if (isCl !== cloaked) setCloaked(isCl);
    if (visual.current) {
      visual.current.position.set(e.position.x, e.position.y - 0.9, e.position.z);
      visual.current.rotation.y = e.yaw + Math.PI;
    }
    if (bar.current) {
      bar.current.position.set(e.position.x, e.position.y + 1.35, e.position.z);
      bar.current.quaternion.copy(camera.quaternion);
      bar.current.visible = !isCl && camera.position.distanceTo(e.position) < 45;
    }
    if (hpFill.current) {
      const r = Math.max(0.001, e.hp / e.maxHp);
      hpFill.current.scale.x = r;
      hpFill.current.position.x = -0.6 + 0.6 * r;
    }
    if (shFill.current) {
      const r = Math.max(0.001, e.shield / e.maxShield);
      shFill.current.scale.x = r;
      shFill.current.position.x = -0.6 + 0.6 * r;
    }
    if (bubbleMesh.current) {
      const on = !!e.bubble && e.bubble.until > t;
      bubbleMesh.current.visible = on;
      if (on) {
        bubbleMesh.current.position.set(e.position.x, e.position.y, e.position.z);
        bubbleMesh.current.rotation.y = e.yaw;
      }
    }
  });

  return (
    <>
      <RigidBody ref={body} type="kinematicPosition" colliders={false} position={[spawn[0], spawn[1] + 1.2, spawn[2]]}
        enabledRotations={[false, false, false]} userData={{ entityId: id }}>
        <CapsuleCollider ref={collider} args={[HALF_HEIGHT, RADIUS]} />
      </RigidBody>
      {alive && (
        <>
          <group ref={visual}>
            <CharacterModel classId={classId} weaponId={weaponId} accent={team !== 'none' ? accent : undefined} opacity={cloaked ? 0.06 : 1} cosmetics={botCosmetics} entityId={id} />
          </group>
          <group ref={bar}>
            <sprite position={[0, 0.32, 0]} scale={[1.6, 0.3, 1]}>
              <spriteMaterial map={nameTex} transparent depthWrite={false} toneMapped={false} />
            </sprite>
            <mesh position={[0, 0.08, 0]}><planeGeometry args={[1.24, 0.14]} /><meshBasicMaterial color="#000" transparent opacity={0.6} depthWrite={false} /></mesh>
            <mesh ref={hpFill} position={[0, 0.08, 0.001]}><planeGeometry args={[1.2, 0.1]} /><meshBasicMaterial color={accent} toneMapped={false} /></mesh>
            <mesh ref={shFill} position={[0, -0.02, 0.001]}><planeGeometry args={[1.2, 0.04]} /><meshBasicMaterial color="#00f0ff" toneMapped={false} /></mesh>
          </group>
          <mesh ref={bubbleMesh} visible={false}>
            <sphereGeometry args={[1.2, 20, 12, -Math.PI * 0.4 - Math.PI / 2, Math.PI * 0.8, Math.PI * 0.15, Math.PI * 0.7]} />
            <meshBasicMaterial color="#00f0ff" transparent opacity={0.22} side={THREE.DoubleSide} depthWrite={false} toneMapped={false} />
          </mesh>
        </>
      )}
    </>
  );
}
