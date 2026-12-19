'use client';
import ViewArms from './ViewArms';
import { currentEquipped } from '@/store/cosmetics';
import { useFrame, useThree } from '@react-three/fiber';
import { CapsuleCollider, RigidBody, useRapier, type RapierCollider, type RapierRigidBody } from '@react-three/rapier';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import type { KinematicCharacterController } from '@dimforge/rapier3d-compat';
import { input } from './input';
import { useGame } from '@/store/game';
import { useSettings } from '@/store/settings';
import { CLASSES, WEAPONS, type CustomLoadout, type WeaponId } from '@/lib/game/config';
import { useLoadout } from '@/store/loadout';
import { activeSession } from '@/net/session';
import { WeaponModel } from '@/components/three/CharacterModel';
import type { MapLayout } from './maps/types';
import { createEntity, entities, now, pickSafeSpawn, resetEntityVitals, type Entity, type Team } from './combat/entities';
import { killByEnvironment } from './combat/damage';
import { applyLoadout } from './combat/weapons';
import { fx } from './combat/fx';
import { raycast } from './combat/physics';
import { projectiles } from './combat/projectiles';
import { combatEvents } from './combat/events';
import { useDeployables } from './combat/deployables';
import { clearHazards, matchRules, platformVelocityBelow, spawnsFor } from './modes/rules';
import { audio } from '@/game/audio/sound';

// Dimensions de la capsule : hauteur totale 1.8 m
export const HALF_HEIGHT = 0.55;
export const RADIUS = 0.35;
const EYE = 0.65;            // hauteur des yeux au-dessus du centre de la capsule
const JUMP_HEIGHT = 1.35;
/** En gravité réduite on saute plus haut (et plus longtemps) : sensation d'apesanteur. */
const jumpHeight = (g: number) => JUMP_HEIGHT * Math.sqrt(20 / Math.max(4, Math.abs(g)));
const SPRINT_MULT = 1.5;
const GROUND_ACCEL = 14;
const AIR_ACCEL = 3.5;
const COYOTE_TIME = 0.12;
const JUMP_BUFFER = 0.12;
const RESPAWN_DELAY = 3;
const SPRINT_DRAIN = 14;
const ENERGY_REGEN = 22;

export const LOCAL_ID = 'local';

export interface PlayerHandle {
  position: THREE.Vector3;   // centre de la capsule
  velocity: THREE.Vector3;
  eye: THREE.Vector3;
  forward: THREE.Vector3;
  muzzle: THREE.Vector3;
  yaw: number;
  pitch: number;
  grounded: boolean;
  aiming: boolean;
  speed: number;
  impulse: THREE.Vector3;    // ajouté à la vitesse à la prochaine frame
  controlLockUntil: number;  // contrôle aérien réduit (après une poussée)
  hoverUntil: number;        // vol stationnaire du Voltigeur
  recoil: number;
  pitchKick: number;
  flash: number;
  swing: number;
  shake: number;
  teleportTo: (p: THREE.Vector3) => void;
}

/** Référence partagée vers l'état du joueur local (combat, HUD, minimap, réseau…). */
export const localPlayer: PlayerHandle = {
  position: new THREE.Vector3(), velocity: new THREE.Vector3(), eye: new THREE.Vector3(),
  forward: new THREE.Vector3(0, 0, -1), muzzle: new THREE.Vector3(),
  yaw: 0, pitch: 0, grounded: false, aiming: false, speed: 0,
  impulse: new THREE.Vector3(), controlLockUntil: 0, hoverUntil: 0,
  recoil: 0, pitchKick: 0, flash: 0, swing: 0, shake: 0,
  teleportTo: () => {},
};

interface Props {
  name: string;
  team?: Team;
  /** Équipement personnalisé de départ. */
  loadout: CustomLoadout;
  layout: MapLayout;
  gravity: number;
}

const yawToward = (x: number, z: number) => Math.atan2(x, z);
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _muzzleLocal = new THREE.Vector3(0, 0.05, -0.55);

export default function Player({ name, team = 'none', loadout, layout, gravity }: Props) {
  // l'équipement peut changer à la réapparition
  const [lo, setLo] = useState(loadout);
  const classId = lo.classId;
  const active = useGame((s) => s.activeWeapon) as WeaponId | null;
  const weaponId: WeaponId = active && active in WEAPONS ? active : lo.primary;
  const cosmetics = useMemo(() => currentEquipped(), []);
  const body = useRef<RapierRigidBody>(null);
  const collider = useRef<RapierCollider>(null);
  const controller = useRef<KinematicCharacterController | null>(null);
  const { world } = useRapier();
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const scene = useThree((s) => s.scene);
  const cls = CLASSES[classId];
  const spawn = useMemo(() => pickSafeSpawn(LOCAL_ID, spawnsFor({ team }, layout)), [layout, team]);

  const vel = useRef(new THREE.Vector3());
  const look = useRef({ yaw: 0, pitch: 0 });
  const state = useRef({ grounded: false, coyote: 0, jumpBuffer: 0, bob: 0, hudTimer: 0, landed: 0, extraJump: false, lastSprint: 0, roll: 0 });
  const vm = useRef<THREE.Group>(null);
  const vmInner = useRef<THREE.Group>(null);
  const vmLight = useRef<THREE.PointLight>(null);
  const entityRef = useRef<Entity | null>(null);

  // Contrôleur de personnage cinématique : gère pentes, marches et "collage" au sol.
  useEffect(() => {
    const c = world.createCharacterController(0.02);
    c.setUp({ x: 0, y: 1, z: 0 });
    c.setSlideEnabled(true);
    c.setMaxSlopeClimbAngle((55 * Math.PI) / 180);
    c.setMinSlopeSlideAngle((35 * Math.PI) / 180);
    c.enableAutostep(0.45, 0.2, true);
    c.enableSnapToGround(0.35);
    c.setApplyImpulsesToDynamicBodies(true);
    controller.current = c;
    return () => {
      world.removeCharacterController(c);
      controller.current = null;
    };
  }, [world]);

  // Enregistrement de l'entité de combat
  useEffect(() => {
    const e = createEntity({ id: LOCAL_ID, name, team, isLocal: true, classId: lo.classId, weaponId: lo.primary, defenseId: lo.defenseId, cosmetics });
    applyLoadout(e, lo);
    e.hp = e.maxHp;
    e.shield = e.maxShield;
    useGame.getState().set({ activeWeapon: lo.primary, otherWeapon: lo.secondary, slot: 0, nextLoadout: null });
    e.applyImpulse = (v) => {
      localPlayer.impulse.add(v);
      localPlayer.controlLockUntil = now() + 0.35;
    };
    e.onKilled = (killerId) => {
      const g = useGame.getState();
      const killer = killerId ? entities.get(killerId) : null;
      if (!matchRules.respawn) {
        // Dernier Survivant : élimination définitive, passage en spectateur
        g.set({ phase: 'dead', hp: 0, shield: 0, deaths: e.stats.deaths, respawnAt: 0, killedBy: killer?.name ?? null, spectating: true });
        return;
      }
      g.set({ phase: 'dead', hp: 0, shield: 0, deaths: e.stats.deaths, respawnAt: Date.now() + RESPAWN_DELAY * 1000, killedBy: killer?.name ?? null });
      setTimeout(respawn, RESPAWN_DELAY * 1000);
    };
    entities.set(LOCAL_ID, e);
    entityRef.current = e;
    look.current.yaw = yawToward(spawn[0], spawn[2]);
    useGame.getState().resetRun(e.maxHp, e.maxShield, e.maxEnergy);
    useGame.getState().set({ spectating: false, outOfZone: false });
    clearHazards();
    if (matchRules.spectator) {
      // arrivé en cours de Dernier Survivant : spectateur jusqu'à la prochaine partie
      e.alive = false;
      useGame.getState().set({ spectating: true });
    }
    return () => {
      entities.delete(LOCAL_ID);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const teleport = (x: number, y: number, z: number) => {
    body.current?.setTranslation({ x, y, z }, true);
    body.current?.setNextKinematicTranslation({ x, y, z });
  };

  const respawn = () => {
    const e = entityRef.current;
    if (!e) return;
    const s = pickSafeSpawn(LOCAL_ID, spawnsFor(e, layout));
    teleport(s[0], s[1] + 1.2, s[2]);
    vel.current.set(0, 0, 0);
    look.current.yaw = yawToward(s[0], s[2]);
    look.current.pitch = 0;
    // nouvel équipement choisi pendant la mort
    const next = useGame.getState().nextLoadout;
    if (next !== null) {
      const l = useLoadout.getState().loadouts[next];
      if (l) {
        applyLoadout(e, l);
        setLo(l);
        activeSession.current?.setLoadout(l);
      }
    }
    e.slot = 0;
    e.weapon = e.weapons[0] ?? e.weapon;
    e.weaponId = e.weapon?.def.id ?? e.weaponId;
    resetEntityVitals(e);
    useGame.getState().set({ nextLoadout: null, activeWeapon: e.weapons[0]?.def.id ?? null, otherWeapon: e.weapons[1]?.def.id ?? null, slot: 0, maxHp: e.maxHp, maxShield: e.maxShield });
    localPlayer.hoverUntil = 0;
    const g = useGame.getState();
    g.set({ hp: e.hp, shield: e.shield, energy: e.energy, killedBy: null, phase: input.locked ? 'playing' : 'paused' });
  };

  useEffect(() => {
    localPlayer.teleportTo = (p) => {
      teleport(p.x, p.y, p.z);
      vel.current.y = Math.max(vel.current.y, 0);
    };
    // Debug : /game?debug=1 expose l'état du joueur dans la console (window.__nexus)
    if (new URLSearchParams(window.location.search).has('debug')) {
      (window as unknown as { __nexus: unknown }).__nexus = {
        player: localPlayer,
        state: state.current,
        entities,
        raycast,
        projectiles,
        events: combatEvents,
        deployables: useDeployables,
        rules: matchRules,
        scene,
        camera,
        teleport: (x: number, y: number, z: number, yaw = 0, pitch = 0) => {
          teleport(x, y, z);
          vel.current.set(0, 0, 0);
          look.current.yaw = yaw;
          look.current.pitch = pitch;
        },
      };
    }
  }, []);

  useFrame((_, delta) => {
    const b = body.current;
    const col = collider.current;
    const ctrl = controller.current;
    const e = entityRef.current;
    if (!b || !col || !ctrl || !e) return;
    if (e.body !== b) e.body = b; // exclu des raycasts du joueur (l'œil est dans la capsule)
    const dt = Math.min(delta, 1 / 20);
    const t = now();
    const st = state.current;
    const settings = useSettings.getState();
    const game = useGame.getState();
    const active = game.phase === 'playing';
    const alive = e.alive;

    // ---- Visée souris -------------------------------------------------
    const m = input.consumeMouse();
    const aiming = active && alive && input.aim;
    const zoom = aiming ? (weaponId === 'railgun' ? 0.38 : 0.72) : 1;
    if (active) {
      const sens = 0.0022 * settings.sensitivity * zoom;
      look.current.yaw -= m.x * sens;
      look.current.pitch -= m.y * sens * (settings.invertY ? -1 : 1);
    }
    // recul : petit coup vers le haut à chaque tir (le joueur compense)
    look.current.pitch += localPlayer.pitchKick;
    look.current.yaw += localPlayer.pitchKick * (Math.random() - 0.5) * 0.6;
    localPlayer.pitchKick = 0;
    look.current.pitch = THREE.MathUtils.clamp(look.current.pitch, -1.5, 1.5);
    const { yaw, pitch } = look.current;

    // ---- Déplacement --------------------------------------------------
    const v = vel.current;
    let fx_ = 0;
    let fz = 0;
    let sprinting = false;
    if (active && alive) {
      const f = (input.isDown('forward') ? 1 : 0) - (input.isDown('back') ? 1 : 0);
      const s = (input.isDown('right') ? 1 : 0) - (input.isDown('left') ? 1 : 0);
      fx_ = -Math.sin(yaw) * f + Math.cos(yaw) * s;
      fz = -Math.cos(yaw) * f - Math.sin(yaw) * s;
      const len = Math.hypot(fx_, fz);
      if (len > 0) { fx_ /= len; fz /= len; }
      sprinting = input.isDown('sprint') && f > 0 && !aiming && e.energy > 2;
    }
    // énergie : le sprint consomme, régénération après 1 s
    if (sprinting) { e.energy = Math.max(0, e.energy - SPRINT_DRAIN * dt); st.lastSprint = t; }
    else if (t - st.lastSprint > 1) e.energy = Math.min(e.maxEnergy, e.energy + ENERGY_REGEN * dt);

    const speed = cls.speed * e.speedMul * (sprinting ? SPRINT_MULT : 1) * (aiming ? 0.6 : 1);
    const locked = t < localPlayer.controlLockUntil;
    const accel = st.grounded && !locked ? GROUND_ACCEL : locked ? 1 : AIR_ACCEL;
    const k = 1 - Math.exp(-accel * dt);
    v.x += (fx_ * speed - v.x) * k;
    v.z += (fz * speed - v.z) * k;

    // ---- Poussées externes (explosions, fente, onde de choc) ----------
    if (localPlayer.impulse.lengthSq() > 0) {
      v.add(localPlayer.impulse);
      if (localPlayer.impulse.y > 0) st.grounded = false;
      localPlayer.impulse.set(0, 0, 0);
    }

    // ---- Saut (coyote time + buffer) + double saut du Voltigeur -------
    if (st.grounded) st.extraJump = classId === 'voltigeur';
    st.coyote = st.grounded ? COYOTE_TIME : Math.max(0, st.coyote - dt);
    st.jumpBuffer = active && alive && input.consume('jump') ? JUMP_BUFFER : Math.max(0, st.jumpBuffer - dt);
    if (st.jumpBuffer > 0 && alive) {
      if (st.coyote > 0) {
        v.y = Math.sqrt(2 * Math.abs(gravity) * jumpHeight(gravity));
        st.jumpBuffer = 0; st.coyote = 0; st.grounded = false;
        audio.play('jump', null, { volume: 0.5 });
      } else if (st.extraJump) {
        v.y = Math.sqrt(2 * Math.abs(gravity) * jumpHeight(gravity) * 1.1);
        st.extraJump = false; st.jumpBuffer = 0;
        audio.play('jet', null, { volume: 0.8, rate: 1.2 });
        fx.sparks(e.position.clone().add(new THREE.Vector3(0, -0.9, 0)), cls.color, 16, 4);
      }
    }

    // ---- Gravité / vol stationnaire -----------------------------------
    const hovering = t < localPlayer.hoverUntil && alive;
    if (hovering) {
      const targetVy = input.isDown('jump') ? 2.5 : 0;
      v.y += (targetVy - v.y) * (1 - Math.exp(-6 * dt));
      audio.play('jet', null, { volume: 0.45 });
    } else {
      v.y += gravity * dt;
      if (st.grounded && v.y < 0) v.y = -0.5; // légère pression, le snap-to-ground fait le reste
    }
    v.y = Math.max(v.y, -60);

    // ---- Résolution des collisions ------------------------------------
    const desired = { x: v.x * dt, y: v.y * dt, z: v.z * dt };
    // plateforme mobile sous les pieds : elle emporte le joueur
    const plat = st.grounded ? platformVelocityBelow(e.position, b) : null;
    if (plat) { desired.x += plat.x * dt; desired.y += plat.y * dt; desired.z += plat.z * dt; }
    ctrl.computeColliderMovement(col, desired);
    const mv = ctrl.computedMovement();
    const wasGrounded = st.grounded;
    st.grounded = ctrl.computedGrounded();
    if (!wasGrounded && st.grounded && v.y < -8) {
      st.landed = Math.min(1, -v.y / 25);
      audio.play('land', null, { volume: 0.4 + st.landed * 0.6 });
    }
    if (v.y > 0 && mv.y < desired.y * 0.5) v.y = 0; // plafond
    if (dt > 0) {
      if (Math.abs(mv.x) < Math.abs(desired.x) * 0.5) v.x = mv.x / dt;
      if (Math.abs(mv.z) < Math.abs(desired.z) * 0.5) v.z = mv.z / dt;
    }
    const p = b.translation();
    const next = new THREE.Vector3(p.x + mv.x, p.y + mv.y, p.z + mv.z);
    b.setNextKinematicTranslation(next);

    // ---- Chute mortelle -----------------------------------------------
    if (next.y < layout.killY && alive) killByEnvironment(e, 'fall');
    // garde-fou : éjecté très loin hors de la zone (bug physique, lag extrême) → mort comme une chute
    else if (alive && (next.y > layout.killY + 90 || Math.hypot(next.x, next.z) > layout.bounds * 1.8 + 20)) killByEnvironment(e, 'fall');

    // ---- Caméra -------------------------------------------------------
    const hSpeed = Math.hypot(v.x, v.z);
    if (st.grounded && hSpeed > 0.5) st.bob += dt * hSpeed * 1.35;
    const bobY = st.grounded ? Math.sin(st.bob * 2) * 0.035 * Math.min(1, hSpeed / 6) : 0;
    st.landed = Math.max(0, st.landed - dt * 4);
    localPlayer.shake = Math.max(0, localPlayer.shake - dt * 3);
    const sh = localPlayer.shake * 0.08;
    camera.position.set(
      next.x + (Math.random() - 0.5) * sh,
      next.y + EYE + bobY - st.landed * 0.25 + (Math.random() - 0.5) * sh,
      next.z + (Math.random() - 0.5) * sh,
    );
    // légère inclinaison de la caméra en pas chassé (sensation de poids)
    const strafe = v.x * Math.cos(yaw) - v.z * Math.sin(yaw);
    st.roll += (THREE.MathUtils.clamp(-strafe / 9, -1, 1) * 0.022 * (st.grounded ? 1 : 0.4) - st.roll) * (1 - Math.exp(-8 * dt));
    camera.quaternion.setFromEuler(_euler.set(pitch, yaw, st.roll, 'YXZ'));
    const targetFov = settings.fov * zoom * (sprinting ? 1.06 : 1);
    if (Math.abs(camera.fov - targetFov) > 0.05) {
      camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-14 * dt));
      camera.updateProjectionMatrix();
    }

    // ---- Arme en vue subjective ---------------------------------------
    localPlayer.recoil = Math.max(0, localPlayer.recoil - dt * 6);
    localPlayer.flash = Math.max(0, localPlayer.flash - dt * 14);
    localPlayer.swing = Math.max(0, localPlayer.swing - dt * 5);
    if (vm.current && vmInner.current) {
      vm.current.position.copy(camera.position);
      vm.current.quaternion.copy(camera.quaternion);
      const swayX = Math.cos(st.bob) * 0.012 * Math.min(1, hSpeed / 6);
      const scoped = aiming && weaponId === 'railgun';
      const target = aiming ? new THREE.Vector3(0, -0.14, -0.38) : new THREE.Vector3(0.22 + swayX, -0.2 + bobY * 0.5, -0.45);
      if (sprinting) target.add(new THREE.Vector3(-0.05, -0.05, 0.05));
      target.z += localPlayer.recoil * 0.06;
      vmInner.current.position.lerp(target, 1 - Math.exp(-16 * dt));
      vmInner.current.rotation.y += (THREE.MathUtils.clamp(m.x * 0.0015, -0.08, 0.08) - vmInner.current.rotation.y) * 0.2;
      vmInner.current.rotation.x += ((sprinting ? -0.35 : 0) + localPlayer.recoil * 0.12 + THREE.MathUtils.clamp(m.y * 0.0015, -0.08, 0.08) - vmInner.current.rotation.x) * 0.2;
      vmInner.current.rotation.z = Math.sin(localPlayer.swing * Math.PI) * 1.4;
      vm.current.visible = alive && !scoped;
      if (vmLight.current) vmLight.current.intensity = 0.6 + localPlayer.flash * 8 + game.charge * 4;
      localPlayer.muzzle.copy(_muzzleLocal);
      vmInner.current.localToWorld(localPlayer.muzzle);
    }

    // ---- État partagé -------------------------------------------------
    e.position.copy(next);
    e.velocity.copy(v);
    e.yaw = yaw;
    localPlayer.position.copy(next);
    localPlayer.velocity.copy(v);
    localPlayer.eye.copy(camera.position);
    camera.getWorldDirection(localPlayer.forward);
    localPlayer.yaw = yaw;
    localPlayer.pitch = pitch;
    localPlayer.grounded = st.grounded;
    localPlayer.aiming = aiming;
    localPlayer.speed = hSpeed;

    st.hudTimer += dt;
    if (st.hudTimer > 0.08) {
      st.hudTimer = 0;
      game.set({
        speed: Math.round(hSpeed * 10) / 10, grounded: st.grounded, aiming,
        hp: e.hp, shield: e.shield, energy: e.energy, hovering,
        bubble: e.bubble && e.bubble.until > t ? e.bubble.hp : 0,
      });
    }
  });

  return (
    <>
      <RigidBody ref={body} type="kinematicPosition" colliders={false} position={[spawn[0], spawn[1] + 1.2, spawn[2]]}
        enabledRotations={[false, false, false]} userData={{ entityId: LOCAL_ID }}>
        <CapsuleCollider ref={collider} args={[HALF_HEIGHT, RADIUS]} />
      </RigidBody>
      <group ref={vm}>
        <group ref={vmInner} position={[0.22, -0.2, -0.45]}>
          {/* Les modèles d'arme pointent vers +Z : on les retourne vers l'avant de la caméra (-Z) */}
          <group rotation={[0, Math.PI, 0]} scale={0.72}>
            <WeaponModel weaponId={weaponId} cosmetics={cosmetics} />
            <ViewArms classId={classId} weaponId={weaponId} cosmetics={cosmetics} entityId={LOCAL_ID} />
          </group>
          <pointLight ref={vmLight} color={WEAPONS[weaponId].color} intensity={0.6} distance={2} position={[0, 0.1, -0.4]} />
        </group>
      </group>
    </>
  );
}
