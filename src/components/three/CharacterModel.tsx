'use client';
import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { profileBody, rbox, shellPlate } from '@/game/shapes';
import type { Equipped } from '@/lib/battlepass';
import type { ClassId, WeaponId } from '@/lib/game/config';
import { CLASSES, WEAPONS } from '@/lib/game/config';
import { entities } from '@/game/combat/entities';
import { armorMaterials, tickSkins, weaponMaterials, type ArmorMats, type WeaponMats } from './skins';

/**
 * Personnage articulé (bassin, cuisses, genoux, pieds, buste, épaules, coudes, mains),
 * construit uniquement avec des primitives et animé procéduralement :
 *  - cycle de marche / course calé sur la vitesse réelle (foulée, flexion des genoux,
 *    balancement du bassin, rebond vertical) ;
 *  - déplacement latéral et en arrière (les hanches s'orientent vers la direction de
 *    marche, le buste reste tourné vers la visée) ;
 *  - poses en l'air, amorti à l'atterrissage, respiration à l'arrêt ;
 *  - bras en cinématique inverse : les mains tiennent réellement l'arme (poignée + garde),
 *    le buste et la tête suivent l'inclinaison de la visée, recul au tir, arme baissée en sprint.
 * Le personnage regarde vers +Z ; sa droite est -X.
 */
export interface CharacterModelProps {
  classId: ClassId;
  weaponId?: WeaponId;
  /** Couleur imposée (équipe). Sinon : couleur du skin d'armure ou de la classe. */
  accent?: string;
  animate?: boolean;
  opacity?: number;
  cosmetics?: Equipped;
  /** Entité dont la vitesse et la visée pilotent l'animation. */
  entityId?: string;
}

const CLASS_SCALE: Record<ClassId, [number, number, number]> = {
  spectre: [0.9, 1.0, 0.9],
  titan: [1.24, 1.07, 1.18],
  technomancer: [1, 1, 1],
  voltigeur: [0.96, 1, 0.96],
};

// ---------------------------------------------------------------- dimensions
const HIP_Y = 0.98;
const THIGH = 0.46;
const SHIN = 0.45;
const UPPER = 0.31;
const FORE = 0.3;
const SHOULDER: [number, number, number] = [0.205, 0.25, -0.01];
/** Ancrage de l'arme dans le repère du buste. */
const WEAPON_ANCHOR = new THREE.Vector3(-0.11, 0.1, 0.2);

/** Points de prise (repère de l'arme : +Z vers l'avant). */
export const GRIPS: Record<WeaponId, { grip: [number, number, number]; fore: [number, number, number] | null }> = {
  plasma: { grip: [0, -0.09, 0.0], fore: [0, -0.065, 0.22] },
  railgun: { grip: [0, -0.08, -0.02], fore: [0, -0.07, 0.24] },
  pulse_launcher: { grip: [0, -0.13, 0.0], fore: [0, -0.11, 0.2] },
  arc_cannon: { grip: [0, -0.1, -0.02], fore: [0, -0.1, 0.18] },
  fusion_blade: { grip: [0, 0, 0], fore: null },
  scatter_gun: { grip: [0, -0.1, -0.02], fore: [0, -0.09, 0.26] },
  flux_smg: { grip: [0, -0.1, 0.0], fore: [0, -0.1, 0.13] },
  burst_rifle: { grip: [0, -0.09, -0.01], fore: [0, -0.07, 0.24] },
  disc_launcher: { grip: [0, -0.13, -0.02], fore: [0, -0.11, 0.18] },
  ion_pistol: { grip: [0, -0.09, -0.02], fore: [0, -0.11, -0.02] },
};

// ---------------------------------------------------------------- géométries partagées
export const G = {
  pelvis: rbox(0.34, 0.15, 0.22, 0.4),
  belt: rbox(0.36, 0.05, 0.24),
  thigh: new THREE.CapsuleGeometry(0.085, THIGH - 0.17, 4, 10),
  thighPlate: rbox(0.15, 0.24, 0.05),
  knee: new THREE.SphereGeometry(0.075, 10, 8),
  shin: new THREE.CapsuleGeometry(0.07, SHIN - 0.14, 4, 10),
  shinPlate: rbox(0.12, 0.3, 0.05),
  boot: rbox(0.12, 0.09, 0.27, 0.4),
  sole: rbox(0.125, 0.025, 0.28),
  abdomen: new THREE.CapsuleGeometry(0.13, 0.1, 4, 12),
  chest: profileBody([[-0.125, -0.15], [-0.125, 0.11], [-0.07, 0.15], [0.06, 0.15], [0.12, 0.09], [0.13, -0.01], [0.1, -0.12], [0.06, -0.15]], 0.42, 0.035),
  chestFront: rbox(0.3, 0.2, 0.04, 0.45),
  collar: new THREE.CylinderGeometry(0.12, 0.15, 0.08, 12),
  neck: new THREE.CylinderGeometry(0.055, 0.065, 0.1, 10),
  helmet: new THREE.SphereGeometry(0.135, 28, 20),
  visor: new THREE.SphereGeometry(0.137, 28, 14, -Math.PI * 0.32 + Math.PI / 2, Math.PI * 0.64, Math.PI * 0.36, Math.PI * 0.22),
  jaw: rbox(0.17, 0.07, 0.1),
  pad: new THREE.SphereGeometry(0.1, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55),
  upper: new THREE.CapsuleGeometry(0.058, UPPER - 0.12, 4, 10),
  fore: new THREE.CapsuleGeometry(0.052, FORE - 0.1, 4, 10),
  gauntlet: rbox(0.11, FORE * 0.55, 0.11),
  hand: rbox(0.075, 0.1, 0.09),
  finger: new THREE.CapsuleGeometry(0.014, 0.05, 2, 6),
  strip: rbox(0.3, 0.02, 0.01),
  // plaques galbées (armure réaliste qui épouse les membres)
  thighShell: shellPlate(0.088, 0.02, 2.4, 0.24),
  thighSide: shellPlate(0.088, 0.014, 1.0, 0.16),
  shinShell: shellPlate(0.074, 0.018, 2.6, 0.3),
  foreShell: shellPlate(0.056, 0.016, 3.6, FORE * 0.55),
  bicep: shellPlate(0.06, 0.012, 2.2, 0.12),
  abPlate: shellPlate(0.13, 0.016, 2.0, 0.055),
  nape: shellPlate(0.12, 0.016, 2.4, 0.09),
  toe: rbox(0.125, 0.06, 0.08, 0.45),
  ankle: shellPlate(0.06, 0.014, 4.4, 0.06),
  pouch: rbox(0.08, 0.075, 0.045, 0.35),
  codpiece: rbox(0.12, 0.1, 0.03, 0.45),
  brow: new THREE.TorusGeometry(0.128, 0.016, 8, 28, Math.PI * 0.75).rotateZ(Math.PI * 0.125).rotateX(-Math.PI / 2).rotateY(Math.PI),
  ear: new THREE.CylinderGeometry(0.045, 0.05, 0.03, 16),
};

const UP = new THREE.Vector3(0, -1, 0);
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _pole = new THREE.Vector3();

/** IK à deux os : renvoie la position du coude (et ajuste la cible si hors de portée). */
export function solveIK(s: THREE.Vector3, t: THREE.Vector3, a: number, b: number, pole: THREE.Vector3, outElbow: THREE.Vector3, outHand: THREE.Vector3) {
  const dir = _a.copy(t).sub(s);
  let d = dir.length();
  dir.divideScalar(Math.max(d, 1e-4));
  d = THREE.MathUtils.clamp(d, Math.abs(a - b) + 0.01, a + b - 0.002);
  outHand.copy(s).addScaledVector(dir, d);
  const cosA = THREE.MathUtils.clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1);
  const along = a * cosA;
  const h = Math.sqrt(Math.max(0, a * a - along * along));
  const p = _pole.copy(pole).addScaledVector(dir, -pole.dot(dir)).normalize();
  outElbow.copy(s).addScaledVector(dir, along).addScaledVector(p, h);
}

export function orient(seg: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3) {
  seg.position.copy(from);
  _b.copy(to).sub(from).normalize();
  seg.quaternion.setFromUnitVectors(UP, _b);
}

interface Rig {
  root: THREE.Group | null; hips: THREE.Group | null; legYaw: THREE.Group | null;
  thighL: THREE.Group | null; thighR: THREE.Group | null; kneeL: THREE.Group | null; kneeR: THREE.Group | null;
  footL: THREE.Group | null; footR: THREE.Group | null;
  spine: THREE.Group | null; chest: THREE.Group | null; head: THREE.Group | null; weapon: THREE.Group | null;
  upperL: THREE.Group | null; upperR: THREE.Group | null; foreL: THREE.Group | null; foreR: THREE.Group | null;
  handL: THREE.Group | null; handR: THREE.Group | null;
}

export default function CharacterModel({ classId, weaponId = 'plasma', accent, animate = true, opacity = 1, cosmetics, entityId }: CharacterModelProps) {
  const cls = CLASSES[classId];
  const mats = useMemo(() => armorMaterials(cosmetics, cls.color, accent, opacity), [cosmetics, cls.color, accent, opacity]);
  const rig = useRef<Rig>({} as Rig);
  const r = rig.current;
  const ref = <K extends keyof Rig>(k: K) => (o: THREE.Group | null) => { r[k] = o; };
  const st = useRef({ phase: 0, legYaw: 0, air: 0, land: 0, wasAir: false, lean: 0, side: 0, speed: 0, pitch: 0, kick: 0, sprint: 0, lastFired: 0 });
  const grips = GRIPS[weaponId];

  const elbow = useMemo(() => new THREE.Vector3(), []);
  const hand = useMemo(() => new THREE.Vector3(), []);
  const target = useMemo(() => new THREE.Vector3(), []);
  const shoulderL = useMemo(() => new THREE.Vector3(SHOULDER[0], SHOULDER[1], SHOULDER[2]), []);
  const shoulderR = useMemo(() => new THREE.Vector3(-SHOULDER[0], SHOULDER[1], SHOULDER[2]), []);
  const poleL = useMemo(() => new THREE.Vector3(0.6, -1, -0.25), []);
  const poleR = useMemo(() => new THREE.Vector3(-0.8, -1, -0.3), []);

  useFrame(({ clock }, delta) => {
    const t = clock.elapsedTime;
    tickSkins(t);
    if (!r.root || !r.hips || !r.chest || !r.weapon) return;
    const dt = Math.min(delta, 0.05);
    const s = st.current;
    const e = entityId ? entities.get(entityId) : undefined;

    // ---- mesure du mouvement (repère du personnage)
    let fwd = 0, right = 0, vy = 0, pitch = 0;
    if (e && animate) {
      const sy = Math.sin(e.yaw), cy = Math.cos(e.yaw);
      fwd = -e.velocity.x * sy - e.velocity.z * cy;
      right = e.velocity.x * cy - e.velocity.z * sy;
      vy = e.velocity.y;
      pitch = e.pitch ?? 0;
      if (e.lastFiredAt > s.lastFired) { s.lastFired = e.lastFiredAt; s.kick = 1; }
    }
    const speedRaw = Math.hypot(fwd, right);
    s.speed += (speedRaw - s.speed) * (1 - Math.exp(-10 * dt));
    const speed = s.speed;
    const airborne = Math.abs(vy) > 1.6;
    s.air += ((airborne ? 1 : 0) - s.air) * (1 - Math.exp(-8 * dt));
    if (s.wasAir && !airborne && vy > -0.5) s.land = Math.min(1, s.land + 0.9);
    s.wasAir = airborne;
    s.land = Math.max(0, s.land - dt * 3.2);
    s.kick = Math.max(0, s.kick - dt * 9);
    s.pitch += (pitch - s.pitch) * (1 - Math.exp(-12 * dt));
    s.sprint += ((speed > 6.6 && fwd > 4 ? 1 : 0) - s.sprint) * (1 - Math.exp(-6 * dt));

    // ---- direction des jambes (marche latérale / arrière)
    let moveAng = speedRaw > 0.4 ? Math.atan2(right, fwd) : 0;
    let dirSign = 1;
    if (moveAng > Math.PI * 0.6) { moveAng -= Math.PI; dirSign = -1; }
    else if (moveAng < -Math.PI * 0.6) { moveAng += Math.PI; dirSign = -1; }
    const legYawTarget = THREE.MathUtils.clamp(-moveAng, -1.05, 1.05) * Math.min(1, speed / 1.2);
    s.legYaw += (legYawTarget - s.legYaw) * (1 - Math.exp(-8 * dt));

    // ---- cycle de foulée
    const amp = THREE.MathUtils.clamp(speed / 7.5, 0, 1) * (1 - s.air);
    const stride = 1.05 + speed * 0.09;
    s.phase += (dt * speed * Math.PI) / stride;
    const idle = speed < 0.3 ? 1 : 0;

    const leg = (thigh: THREE.Group | null, knee: THREE.Group | null, foot: THREE.Group | null, ph: number, airPose: [number, number]) => {
      if (!thigh || !knee || !foot) return;
      const sw = Math.sin(ph) * dirSign;
      const swing = Math.max(0, Math.cos(ph) * dirSign);
      let tx = -sw * (0.22 + 0.62 * amp) * Math.min(1, speed / 0.6);
      let kx = (0.08 + swing * (0.35 + 1.05 * amp)) * Math.min(1, speed / 0.6) + 0.04;
      tx = THREE.MathUtils.lerp(tx, airPose[0], s.air) - s.land * 0.35;
      kx = THREE.MathUtils.lerp(kx, airPose[1], s.air) + s.land * 0.7;
      thigh.rotation.x = tx;
      knee.rotation.x = kx;
      foot.rotation.x = -(tx + kx) * 0.75 + (swing * 0.25 * amp);
    };
    leg(r.thighL, r.kneeL, r.footL, s.phase, [-0.7, 1.15]);
    leg(r.thighR, r.kneeR, r.footR, s.phase + Math.PI, [-0.25, 0.55]);
    if (r.legYaw) r.legYaw.rotation.y = s.legYaw;

    // ---- bassin
    const bob = Math.abs(Math.cos(s.phase)) * (0.02 + 0.055 * amp);
    r.hips.position.y = HIP_Y - bob - s.land * 0.13 - idle * Math.sin(t * 1.7) * 0.005;
    r.hips.rotation.z = Math.sin(s.phase) * 0.06 * amp;

    // ---- buste : penché vers l'avant en course, sur le côté en pas chassé, suit la visée
    const leanTarget = (fwd > 0 ? 0.2 : 0.06) * amp + s.sprint * 0.12 + s.land * 0.15;
    s.lean += (leanTarget - s.lean) * (1 - Math.exp(-6 * dt));
    s.side += (THREE.MathUtils.clamp(-right / 8, -1, 1) * 0.12 - s.side) * (1 - Math.exp(-6 * dt));
    if (r.spine) {
      r.spine.rotation.y = -s.legYaw + Math.sin(s.phase) * 0.07 * amp;
      r.spine.rotation.x = s.lean - s.pitch * 0.35;
      r.spine.rotation.z = s.side - r.hips.rotation.z;
    }
    r.chest.rotation.x = -s.pitch * 0.25;
    r.chest.scale.y = 1 + idle * Math.sin(t * 1.8) * 0.012;
    if (r.head) {
      r.head.rotation.x = -s.pitch * 0.35 - s.lean * 0.6;
      r.head.rotation.y = e ? 0 : Math.sin(t * 0.6) * 0.25;
    }

    // ---- arme : visée, recul, sprint
    r.weapon.position.copy(WEAPON_ANCHOR);
    r.weapon.position.z -= s.kick * 0.06;
    r.weapon.position.y -= s.sprint * 0.06;
    r.weapon.rotation.set(s.sprint * 0.75 - s.kick * 0.12, s.sprint * 0.5, s.sprint * 0.2);
    if (weaponId === 'fusion_blade') r.weapon.rotation.x += 0.35;
    r.weapon.updateMatrix();

    // ---- bras en IK
    const arm = (upper: THREE.Group | null, fore: THREE.Group | null, hd: THREE.Group | null, sh: THREE.Vector3, grip: [number, number, number] | null, pole: THREE.Vector3, free: boolean) => {
      if (!upper || !fore || !hd) return;
      if (grip && !free) target.set(grip[0], grip[1], grip[2]).applyMatrix4(r.weapon!.matrix);
      else target.set(sh.x * 1.15, sh.y - 0.52 + Math.sin(s.phase) * 0.06 * amp, sh.z + 0.08 - Math.sin(s.phase) * 0.18 * amp);
      solveIK(sh, target, UPPER, FORE, pole, elbow, hand);
      orient(upper, sh, elbow);
      orient(fore, elbow, hand);
      hd.position.copy(hand);
      if (grip && !free) hd.quaternion.copy(r.weapon!.quaternion);
      else hd.quaternion.copy(fore.quaternion);
    };
    arm(r.upperR, r.foreR, r.handR, shoulderR, grips.grip, poleR, false);
    arm(r.upperL, r.foreL, r.handL, shoulderL, grips.fore, poleL, !grips.fore);
  });

  const [sx, sy, sz] = CLASS_SCALE[classId];
  const legMeshes = (side: 'L' | 'R') => (
    <group ref={ref(side === 'L' ? 'thighL' : 'thighR')} position={[side === 'L' ? 0.11 : -0.11, -0.04, 0]}>
      <mesh geometry={G.thigh} material={mats.under} position={[0, -THIGH / 2, 0]} castShadow />
      <mesh geometry={G.thighShell} material={mats.plate} position={[0, -THIGH * 0.42, 0]} castShadow />
      <mesh geometry={G.thighSide} material={mats.joint} position={[0, -THIGH * 0.3, 0]} rotation={[0, side === 'L' ? Math.PI / 2 : -Math.PI / 2, 0]} />
      <group ref={ref(side === 'L' ? 'kneeL' : 'kneeR')} position={[0, -THIGH, 0]}>
        <mesh geometry={G.knee} material={mats.plate} position={[0, 0, 0.04]} />
        <mesh geometry={G.shin} material={mats.under} position={[0, -SHIN / 2, 0]} castShadow />
        <mesh geometry={G.shinShell} material={mats.plate} position={[0, -SHIN * 0.45, 0]} castShadow />
        <mesh material={mats.neon} position={[0, -SHIN * 0.3, 0.096]} geometry={rbox(0.07, 0.015, 0.008)} />
        <group ref={ref(side === 'L' ? 'footL' : 'footR')} position={[0, -SHIN, 0]}>
          <mesh geometry={G.boot} material={mats.joint} position={[0, -0.02, 0.05]} castShadow />
          <mesh geometry={G.sole} material={mats.under} position={[0, -0.065, 0.05]} />
          <mesh geometry={G.toe} material={mats.plate} position={[0, -0.005, 0.15]} />
          <mesh geometry={G.ankle} material={mats.plate} position={[0, 0.04, 0]} />
        </group>
      </group>
    </group>
  );
  const armMeshes = (side: 'L' | 'R') => (
    <>
      <group ref={ref(side === 'L' ? 'upperL' : 'upperR')}>
        <mesh geometry={G.upper} material={mats.under} position={[0, -UPPER / 2, 0]} castShadow />
        <mesh geometry={G.pad} material={mats.plate} position={[0, -0.02, 0]} scale={classId === 'titan' ? 1.45 : 1.1} castShadow />
        <mesh geometry={G.pad} material={mats.plate} position={[0, -0.085, 0]} scale={classId === 'titan' ? [1.3, 0.8, 1.3] : [1.0, 0.7, 1.0]} castShadow />
        <mesh geometry={G.bicep} material={mats.plate} position={[0, -UPPER * 0.55, 0]} />
      </group>
      <group ref={ref(side === 'L' ? 'foreL' : 'foreR')}>
        <mesh geometry={G.fore} material={mats.under} position={[0, -FORE / 2, 0]} castShadow />
        <mesh geometry={G.foreShell} material={mats.plate} position={[0, -FORE * 0.55, 0]} castShadow />
        <mesh material={mats.neon} position={[0, -FORE * 0.55, 0.073]} geometry={rbox(0.05, 0.012, 0.006)} />
      </group>
      <group ref={ref(side === 'L' ? 'handL' : 'handR')}>
        <Hand mats={mats} />
      </group>
    </>
  );

  return (
    <group ref={ref('root')} scale={[sx * 0.98, sy * 0.98, sz * 0.98]}>
      <group ref={ref('hips')} position={[0, HIP_Y, 0]}>
        {/* bassin et jambes (orientés vers la direction de marche) */}
        <group ref={ref('legYaw')}>
          <mesh geometry={G.pelvis} material={mats.under} castShadow />
          <mesh geometry={G.belt} material={mats.joint} position={[0, 0.06, 0]} />
          {[[-0.17, 0.02, 0.05, 0.5], [0.17, 0.02, 0.05, -0.5], [-0.12, 0.02, -0.11, 2.6], [0.12, 0.02, -0.11, -2.6]].map(([x, y, z, ry], k) => (
            <mesh key={k} geometry={G.pouch} material={mats.joint} position={[x, y, z]} rotation={[0, ry, 0]} />
          ))}
          <mesh geometry={G.codpiece} material={mats.plate} position={[0, -0.04, 0.1]} rotation={[0.15, 0, 0]} />
          {legMeshes('L')}
          {legMeshes('R')}
          {classId === 'spectre' && [-1, 0, 1].map((k) => (
            <mesh key={k} material={mats.under} position={[k * 0.1, -0.22, -0.12]} rotation={[0.15, 0, k * 0.08]}>
              <boxGeometry args={[0.09, 0.4, 0.01]} />
            </mesh>
          ))}
        </group>
        {/* buste */}
        <group ref={ref('spine')} position={[0, 0.06, 0]}>
          <mesh geometry={G.abdomen} material={mats.under} position={[0, 0.14, 0]} castShadow />
          {[0.08, 0.15].map((y) => <mesh key={y} geometry={G.abPlate} material={mats.plate} position={[0, y, 0]} />)}
          <group ref={ref('chest')} position={[0, 0.28, 0]}>
            <mesh geometry={G.chest} material={mats.plate} position={[0, 0.1, 0]} castShadow />
            <mesh geometry={G.chestFront} material={mats.plate} position={[0, 0.08, 0.135]} />
            <mesh geometry={G.strip} material={mats.neon} position={[0, 0.0, 0.158]} />
            <mesh material={mats.neon} position={[0, 0.13, 0.158]}><octahedronGeometry args={[0.035]} /></mesh>
            <mesh geometry={G.collar} material={mats.joint} position={[0, 0.27, 0]} />
            <group ref={ref('head')} position={[0, 0.4, 0.01]}>
              <mesh geometry={G.neck} material={mats.joint} position={[0, -0.09, 0]} />
              <mesh geometry={G.helmet} material={mats.plate} scale={[0.95, 1.05, 1.05]} castShadow />
              <mesh geometry={G.visor} material={mats.visor} scale={[0.96, 1.05, 1.06]} />
              <mesh geometry={G.jaw} material={mats.joint} position={[0, -0.075, 0.06]} />
              <mesh geometry={G.brow} material={mats.plate} position={[0, 0.035, 0]} rotation={[0.25, 0, 0]} />
              {[-1, 1].map((k) => (
                <mesh key={k} geometry={G.ear} material={mats.joint} position={[k * 0.128, -0.01, -0.01]} rotation={[0, 0, Math.PI / 2]} />
              ))}
              <mesh geometry={G.nape} material={mats.plate} position={[0, -0.06, 0]} rotation={[0, Math.PI, 0]} />
              {classId === 'spectre' && (
                <mesh material={mats.under} position={[0, 0.02, -0.03]} scale={[1, 1.15, 1.2]}>
                  <sphereGeometry args={[0.16, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.62]} />
                </mesh>
              )}
              {classId === 'technomancer' && (
                <mesh material={mats.neon} position={[0.12, 0.13, -0.02]} rotation={[0, 0, -0.3]}>
                  <cylinderGeometry args={[0.008, 0.008, 0.22]} />
                </mesh>
              )}
              {classId === 'voltigeur' && (
                <mesh material={mats.plate} position={[0, 0.12, -0.04]}>
                  <boxGeometry args={[0.03, 0.08, 0.2]} />
                </mesh>
              )}
            </group>
            {/* sac / réacteurs selon la classe */}
            {classId === 'voltigeur' && [-0.1, 0.1].map((x) => (
              <group key={x} position={[x, 0.05, -0.2]}>
                <mesh material={mats.plate} castShadow><cylinderGeometry args={[0.07, 0.085, 0.38, 12]} /></mesh>
                <mesh material={mats.neon} position={[0, -0.22, 0]}><coneGeometry args={[0.06, 0.12, 12]} /></mesh>
              </group>
            ))}
            {classId === 'spectre' && (
              <mesh material={mats.plate} position={[0, 0.08, -0.15]} geometry={rbox(0.3, 0.26, 0.05, 0.4)} castShadow />
            )}
            {classId === 'titan' && (
              <mesh material={mats.joint} position={[0, 0.08, -0.22]} castShadow geometry={rbox(0.46, 0.4, 0.2)} />
            )}
            {classId === 'technomancer' && (
              <mesh material={mats.joint} position={[0, 0.05, -0.17]} castShadow geometry={rbox(0.3, 0.32, 0.1)} />
            )}
            {armMeshes('L')}
            {armMeshes('R')}
            <group ref={ref('weapon')}>
              <WeaponModel weaponId={weaponId} cosmetics={cosmetics} />
            </group>
          </group>
        </group>
      </group>
      {classId === 'technomancer' && <FloatingDrone mat={mats.neon} armor={mats.plate} />}
    </group>
  );
}

export function Hand({ mats }: { mats: ArmorMats }) {
  // gant : paume + 4 doigts repliés autour de la poignée + pouce
  return (
    <group>
      <mesh geometry={G.hand} material={mats.joint} position={[0, 0.01, -0.02]} />
      {[-0.027, -0.009, 0.009, 0.027].map((z, i) => (
        <mesh key={i} geometry={G.finger} material={mats.joint} position={[0.035, -0.03, z - 0.01]} rotation={[0, 0, 0.9]} />
      ))}
      <mesh geometry={G.finger} material={mats.joint} position={[-0.03, 0.0, 0.03]} rotation={[0.9, 0, 0]} />
    </group>
  );
}

function FloatingDrone({ mat, armor }: { mat: THREE.Material; armor: THREE.Material }) {
  const ref = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (!ref.current) return;
    const t = clock.elapsedTime;
    ref.current.position.set(Math.cos(t) * 0.7, 1.95 + Math.sin(t * 2) * 0.08, Math.sin(t) * 0.7);
    ref.current.rotation.y = t * 2;
  });
  return (
    <group ref={ref}>
      <mesh material={armor}><octahedronGeometry args={[0.1]} /></mesh>
      <mesh material={mat} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[0.15, 0.012, 6, 16]} /></mesh>
    </group>
  );
}

// =====================================================================
//  ARMES — modèles détaillés (+Z vers l'avant, poignée à l'origine)
// =====================================================================

// Silhouettes de profil [z, y] (vue de côté, canon vers +z)
const PLASMA_BODY: [number, number][] = [[-0.08, -0.045], [-0.08, 0.05], [-0.04, 0.062], [0.3, 0.062], [0.37, 0.045], [0.38, 0], [0.36, -0.035], [0.33, -0.05], [0.33, -0.095], [0.3, -0.105], [0.17, -0.105], [0.15, -0.06], [0.07, -0.055], [-0.03, -0.055]];
const PLASMA_STOCK: [number, number][] = [[-0.29, -0.075], [-0.29, 0.04], [-0.24, 0.05], [-0.07, 0.04], [-0.07, -0.03], [-0.14, -0.02], [-0.2, -0.05], [-0.26, -0.08]];
const RAIL_BODY: [number, number][] = [[-0.17, -0.05], [-0.17, 0.05], [-0.1, 0.06], [0.45, 0.055], [0.62, 0.03], [0.62, -0.02], [0.5, -0.04], [0.1, -0.05], [0.05, -0.06], [-0.05, -0.055]];
const RAIL_STOCK: [number, number][] = [[-0.37, -0.09], [-0.37, 0.04], [-0.3, 0.05], [-0.14, 0.04], [-0.14, -0.04], [-0.2, -0.035], [-0.26, -0.08], [-0.32, -0.1]];

const PULSE_STOCK: [number, number][] = [[-0.36, -0.1], [-0.36, 0.03], [-0.3, 0.05], [-0.12, 0.04], [-0.12, -0.04], [-0.2, -0.03], [-0.28, -0.1]];
const PULSE_GRIP: [number, number][] = [[-0.03, -0.07], [0.04, -0.07], [0.03, -0.2], [-0.01, -0.21], [-0.05, -0.19]];
const ARC_BODY: [number, number][] = [[-0.12, -0.06], [-0.12, 0.05], [-0.06, 0.075], [0.25, 0.075], [0.32, 0.05], [0.34, 0], [0.32, -0.05], [0.25, -0.07], [0.06, -0.07], [0.02, -0.08], [-0.06, -0.075]];
const ARC_STOCK: [number, number][] = [[-0.3, -0.09], [-0.3, 0.03], [-0.24, 0.045], [-0.1, 0.035], [-0.1, -0.04], [-0.16, -0.035], [-0.22, -0.09]];
const ARC_GRIP: [number, number][] = [[-0.06, -0.065], [0.01, -0.065], [0.0, -0.19], [-0.04, -0.2], [-0.08, -0.18]];

// fusil à dispersion : carcasse massive, double canon superposé, pompe
const SCATTER_BODY: [number, number][] = [[-0.1, -0.06], [-0.1, 0.06], [-0.04, 0.075], [0.22, 0.075], [0.26, 0.06], [0.26, -0.02], [0.2, -0.065], [0.05, -0.07], [0.0, -0.075], [-0.06, -0.07]];
const SCATTER_STOCK: [number, number][] = [[-0.34, -0.1], [-0.34, 0.035], [-0.28, 0.05], [-0.09, 0.045], [-0.09, -0.04], [-0.18, -0.035], [-0.26, -0.1]];
// mitraillette : compacte, chargeur vertical, crosse rétractée
const SMG_BODY: [number, number][] = [[-0.06, -0.05], [-0.06, 0.055], [-0.02, 0.065], [0.24, 0.06], [0.28, 0.035], [0.28, -0.02], [0.22, -0.05], [0.04, -0.05]];
const SMG_STOCK: [number, number][] = [[-0.24, -0.05], [-0.24, 0.035], [-0.2, 0.04], [-0.05, 0.03], [-0.05, 0.0], [-0.2, 0.005], [-0.21, -0.05]];
// fusil à rafales : bullpup allongé, garde-main ventilé
const BURST_BODY: [number, number][] = [[-0.26, -0.07], [-0.26, 0.05], [-0.2, 0.065], [0.36, 0.06], [0.44, 0.04], [0.45, -0.01], [0.4, -0.045], [0.12, -0.05], [0.06, -0.07], [-0.12, -0.075], [-0.2, -0.085]];
// lance-disques : bras d'éjection plats de part et d'autre d'un tambour
const DISC_BODY: [number, number][] = [[-0.12, -0.06], [-0.12, 0.05], [-0.05, 0.07], [0.3, 0.05], [0.36, 0.02], [0.36, -0.03], [0.28, -0.06], [0.04, -0.07], [-0.06, -0.07]];
// pistolet ionique : glissière + carcasse
const PISTOL_SLIDE: [number, number][] = [[-0.06, 0.0], [-0.06, 0.05], [-0.04, 0.06], [0.17, 0.055], [0.19, 0.035], [0.19, 0.0]];
const PISTOL_FRAME: [number, number][] = [[-0.05, -0.01], [0.16, -0.01], [0.16, -0.03], [0.06, -0.035], [0.03, -0.06], [-0.05, -0.04]];

/** Lame : silhouette effilée (vue de face), cœur sombre, tranchant lumineux, halo. */
function bladeGeo(w: number, len: number, thick: number) {
  const sh = new THREE.Shape();
  sh.moveTo(-w / 2, 0.14);
  sh.lineTo(w / 2, 0.14);
  sh.lineTo(w / 2, 0.14 + len * 0.78);
  sh.quadraticCurveTo(w / 2, 0.14 + len * 0.92, 0, 0.14 + len);
  sh.lineTo(-w / 2, 0.14 + len * 0.7);
  sh.closePath();
  const g = new THREE.ExtrudeGeometry(sh, { depth: thick, bevelEnabled: true, bevelThickness: thick * 0.4, bevelSize: thick * 0.4, bevelSegments: 2 });
  g.translate(0, 0, -thick / 2);
  g.rotateY(Math.PI / 2);
  return g;
}
const BLADE_CORE = bladeGeo(0.06, 0.86, 0.008);
const BLADE_EDGE = bladeGeo(0.075, 0.88, 0.003);
const BLADE_GLOW = bladeGeo(0.11, 0.92, 0.03);

export function WeaponModel({ weaponId, cosmetics }: { weaponId: WeaponId; cosmetics?: Equipped }) {
  const m: WeaponMats = useMemo(() => weaponMaterials(cosmetics, WEAPONS[weaponId].color), [cosmetics, weaponId]);
  switch (weaponId) {
    case 'railgun':
      return (
        <group>
          <mesh material={m.body} castShadow geometry={profileBody(RAIL_BODY, 0.072)} />
          <mesh material={m.dark} geometry={profileBody(RAIL_STOCK, 0.054)} />
          <mesh material={m.grip} position={[0, -0.1, -0.02]} rotation={[0.25, 0, 0]} geometry={rbox(0.05, 0.14, 0.06)} />
          {[-0.045, 0.045].map((x) => (
            <mesh key={x} material={m.dark} position={[x, 0, 0.72]} geometry={rbox(0.02, 0.06, 0.55)} />
          ))}
          {[-0.045, 0.045].map((x) => (
            <mesh key={`n${x}`} material={m.neon} position={[x, 0, 0.72]} geometry={rbox(0.022, 0.012, 0.5)} />
          ))}
          <mesh material={m.dark} position={[0, 0.1, 0.12]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.03, 0.03, 0.26, 12]} /></mesh>
          <mesh material={m.neon} position={[0, 0.1, 0.255]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.022, 0.022, 0.01, 12]} /></mesh>
          {[0.32, 0.42, 0.52].map((z) => (
            <mesh key={z} material={m.neon} position={[0, 0.067, z]} geometry={rbox(0.05, 0.008, 0.02)} />
          ))}
        </group>
      );
    case 'fusion_blade':
      return (
        <group rotation={[Math.PI / 2.4, 0, 0]}>
          <mesh material={m.grip}><cylinderGeometry args={[0.03, 0.034, 0.2, 10]} /></mesh>
          <mesh material={m.body} position={[0, 0.12, 0]} geometry={rbox(0.17, 0.045, 0.065, 0.4)} />
          {[-1, 1].map((k) => <mesh key={k} material={m.body} position={[k * 0.085, 0.14, 0]} rotation={[0, 0, k * -0.5]} geometry={rbox(0.03, 0.07, 0.05, 0.4)} />)}
          <mesh material={m.body} position={[0, -0.11, 0]}><sphereGeometry args={[0.035, 10, 8]} /></mesh>
          <mesh material={m.dark} geometry={BLADE_CORE} />
          <mesh material={m.neon} geometry={BLADE_EDGE} />
          <mesh geometry={BLADE_GLOW}>
            <meshBasicMaterial color={WEAPONS.fusion_blade.color} transparent opacity={0.18} depthWrite={false} toneMapped={false} blending={THREE.AdditiveBlending} />
          </mesh>
        </group>
      );
    case 'pulse_launcher':
      return (
        <group>
          <mesh material={m.body} position={[0, 0, 0.14]} rotation={[Math.PI / 2, 0, 0]} castShadow><cylinderGeometry args={[0.085, 0.1, 0.58, 14]} /></mesh>
          {[0.0, 0.14, 0.28].map((z) => (
            <mesh key={z} material={m.dark} position={[0, 0, z]} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[0.1, 0.012, 6, 18]} /></mesh>
          ))}
          <mesh material={m.neon} position={[0, 0, 0.44]} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[0.08, 0.018, 8, 18]} /></mesh>
          <mesh material={m.dark} geometry={profileBody(PULSE_STOCK, 0.06)} />
          <mesh material={m.grip} geometry={profileBody(PULSE_GRIP, 0.05)} />
          <mesh material={m.grip} position={[0, -0.12, 0.2]} geometry={rbox(0.045, 0.1, 0.05, 0.35)} />
          <mesh material={m.dark} position={[0, -0.04, 0.48]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.07, 0.085, 0.06, 18]} /></mesh>
          <mesh material={m.dark} position={[0, 0.11, 0.05]} geometry={rbox(0.03, 0.04, 0.16)} />
        </group>
      );
    case 'arc_cannon':
      return (
        <group>
          <mesh material={m.body} castShadow geometry={profileBody(ARC_BODY, 0.12, 0.012)} />
          {[0.0, 0.08, 0.16, 0.24].map((z) => (
            <mesh key={z} material={m.dark} position={[0, 0.02, z]} geometry={rbox(0.135, 0.09, 0.025, 0.3)} />
          ))}
          <mesh material={m.dark} geometry={profileBody(ARC_STOCK, 0.06)} />
          <mesh material={m.dark} position={[0, 0, 0.34]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.05, 0.06, 0.1, 12]} /></mesh>
          {[0, 1, 2].map((i) => (
            <mesh key={i} material={m.neon} position={[0, 0, 0.4]} rotation={[0, 0, (i * Math.PI) / 3]}>
              <boxGeometry args={[0.18, 0.012, 0.08]} />
            </mesh>
          ))}
          <mesh material={m.neon} position={[0, 0, 0.47]}><sphereGeometry args={[0.035, 12, 10]} /></mesh>
          <mesh material={m.grip} geometry={profileBody(ARC_GRIP, 0.05)} />
          <mesh material={m.dark} position={[0, -0.09, 0.18]} geometry={rbox(0.05, 0.05, 0.1, 0.35)} />
          {[-0.068, 0.068].map((x) => (
            <mesh key={x} material={m.neon} position={[x, 0.02, 0.1]} geometry={rbox(0.004, 0.02, 0.3)} />
          ))}
        </group>
      );
    case 'scatter_gun':
      return (
        <group>
          <mesh material={m.body} castShadow geometry={profileBody(SCATTER_BODY, 0.08)} />
          <mesh material={m.dark} geometry={profileBody(SCATTER_STOCK, 0.055)} />
          <mesh material={m.grip} position={[0, -0.11, -0.02]} rotation={[0.25, 0, 0]} geometry={rbox(0.05, 0.14, 0.065)} />
          {/* double canon superposé */}
          {[0.035, -0.02].map((y) => (
            <mesh key={y} material={m.dark} position={[0, y, 0.45]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.027, 0.027, 0.42, 14]} /></mesh>
          ))}
          {/* pompe */}
          <mesh material={m.grip} position={[0, -0.075, 0.3]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.036, 0.036, 0.16, 12]} /></mesh>
          {[0.25, 0.29, 0.33].map((z) => (
            <mesh key={z} material={m.dark} position={[0, -0.075, z]} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[0.037, 0.004, 6, 14]} /></mesh>
          ))}
          <mesh material={m.neon} position={[0, 0.035, 0.665]} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[0.027, 0.005, 6, 14]} /></mesh>
          <mesh material={m.neon} position={[0, 0.076, 0.1]} geometry={rbox(0.03, 0.006, 0.2)} />
        </group>
      );
    case 'flux_smg':
      return (
        <group>
          <mesh material={m.body} castShadow geometry={profileBody(SMG_BODY, 0.064)} />
          <mesh material={m.dark} geometry={profileBody(SMG_STOCK, 0.04)} />
          <mesh material={m.grip} position={[0, -0.1, 0.0]} rotation={[0.2, 0, 0]} geometry={rbox(0.045, 0.13, 0.055)} />
          <mesh material={m.dark} position={[0, -0.12, 0.13]} rotation={[-0.12, 0, 0]} geometry={rbox(0.035, 0.17, 0.05)} />
          <mesh material={m.dark} position={[0, 0.0, 0.34]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.022, 0.026, 0.13, 12]} /></mesh>
          <mesh material={m.neon} position={[0, 0, 0.405]} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[0.022, 0.005, 6, 14]} /></mesh>
          {[-0.033, 0.033].map((x) => (
            <mesh key={x} material={m.neon} position={[x, 0.01, 0.12]} geometry={rbox(0.004, 0.012, 0.18)} />
          ))}
          <mesh material={m.dark} position={[0, 0.075, 0.08]} geometry={rbox(0.03, 0.025, 0.1)} />
        </group>
      );
    case 'burst_rifle':
      return (
        <group>
          <mesh material={m.body} castShadow geometry={profileBody(BURST_BODY, 0.07)} />
          <mesh material={m.grip} position={[0, -0.1, -0.01]} rotation={[0.25, 0, 0]} geometry={rbox(0.05, 0.14, 0.06)} />
          <mesh material={m.dark} position={[0, -0.1, -0.16]} rotation={[-0.15, 0, 0]} geometry={rbox(0.04, 0.12, 0.07)} />
          {/* lunette */}
          <mesh material={m.dark} position={[0, 0.1, 0.08]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.026, 0.03, 0.2, 14]} /></mesh>
          <mesh material={m.neon} position={[0, 0.1, 0.182]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.02, 0.02, 0.006, 14]} /></mesh>
          {/* garde-main ventilé */}
          {[0.2, 0.25, 0.3, 0.35].map((z) => (
            <mesh key={z} material={m.dark} position={[0, -0.035, z]} geometry={rbox(0.074, 0.02, 0.02)} />
          ))}
          <mesh material={m.dark} position={[0, 0.0, 0.53]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.018, 0.022, 0.16, 12]} /></mesh>
          {[0.58, 0.6].map((z) => (
            <mesh key={z} material={m.neon} position={[0, 0, z]} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[0.02, 0.004, 6, 12]} /></mesh>
          ))}
          {[-0.036, 0.036].map((x) => (
            <mesh key={x} material={m.neon} position={[x, 0.02, 0.1]} geometry={rbox(0.004, 0.012, 0.22)} />
          ))}
        </group>
      );
    case 'disc_launcher':
      return (
        <group>
          <mesh material={m.body} castShadow geometry={profileBody(DISC_BODY, 0.07)} />
          <mesh material={m.dark} geometry={profileBody(PULSE_STOCK, 0.05)} />
          <mesh material={m.grip} geometry={profileBody(PULSE_GRIP, 0.05)} />
          {/* tambour */}
          <mesh material={m.dark} position={[0, 0.0, 0.08]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.085, 0.085, 0.1, 18]} /></mesh>
          <mesh material={m.neon} position={[0, 0.0, 0.08]} rotation={[0, 0, Math.PI / 2]}><torusGeometry args={[0.085, 0.006, 6, 24]} /></mesh>
          {/* bras d'éjection */}
          {[-0.06, 0.06].map((x) => (
            <mesh key={x} material={m.body} position={[x, 0.0, 0.38]} geometry={rbox(0.018, 0.1, 0.3)} />
          ))}
          {/* disque chargé */}
          <mesh material={m.neon} position={[0, 0.0, 0.42]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.07, 0.07, 0.012, 20]} /></mesh>
        </group>
      );
    case 'ion_pistol':
      return (
        <group>
          <mesh material={m.body} castShadow geometry={profileBody(PISTOL_SLIDE, 0.045)} />
          <mesh material={m.dark} geometry={profileBody(PISTOL_FRAME, 0.042)} />
          <mesh material={m.grip} position={[0, -0.1, -0.02]} rotation={[0.3, 0, 0]} geometry={rbox(0.042, 0.13, 0.055)} />
          <mesh material={m.dark} position={[0, 0.025, 0.2]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.014, 0.016, 0.04, 10]} /></mesh>
          <mesh material={m.neon} position={[0, 0.025, 0.22]} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[0.014, 0.003, 6, 12]} /></mesh>
          {[-0.024, 0.024].map((x) => (
            <mesh key={x} material={m.neon} position={[x, 0.03, 0.06]} geometry={rbox(0.003, 0.008, 0.12)} />
          ))}
        </group>
      );
    default: // fusil à plasma
      return (
        <group>
          <mesh material={m.body} castShadow geometry={profileBody(PLASMA_BODY, 0.072)} />
          <mesh material={m.dark} geometry={profileBody(PLASMA_STOCK, 0.052)} />
          <mesh material={m.grip} position={[0, -0.1, 0.0]} rotation={[0.25, 0, 0]} geometry={rbox(0.05, 0.14, 0.065)} />
          <mesh material={m.dark} position={[0, -0.1, 0.12]} geometry={rbox(0.045, 0.12, 0.07)} />
          <mesh material={m.dark} position={[0, 0.0, 0.42]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.024, 0.03, 0.12, 12]} /></mesh>
          <mesh material={m.neon} position={[0, 0, 0.485]} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[0.024, 0.006, 6, 14]} /></mesh>
          <mesh material={m.neon} position={[0, 0.069, 0.14]} geometry={rbox(0.03, 0.006, 0.3)} />
          <mesh material={m.dark} position={[0, 0.085, 0.05]} geometry={rbox(0.035, 0.04, 0.12)} />
          <mesh material={m.neon} position={[0, 0.085, 0.112]} geometry={rbox(0.02, 0.02, 0.004)} />
          {[-0.039, 0.039].map((x) => (
            <mesh key={x} material={m.neon} position={[x, 0.0, 0.2]} geometry={rbox(0.004, 0.015, 0.14)} />
          ))}
        </group>
      );
  }
}
