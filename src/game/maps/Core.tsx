'use client';
import { useFrame } from '@react-three/fiber';
import { CuboidCollider, RigidBody, type RapierCollider, type RapierRigidBody } from '@react-three/rapier';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { Quality } from '@/store/settings';
import { entities } from '../combat/entities';
import { applyDamage } from '../combat/damage';
import { fx } from '../combat/fx';
import { simulationFrozen } from '../CombatSystem';
import { LOCAL_ID } from '../Player';
import { matchRules, movingPlatforms, setHazard } from '../modes/rules';
import { pbrMaterial } from '../pbr';
import { rbox } from '../shapes';
import { Motes } from '../Atmosphere';
import { Blocks, Ramps, buildMinimap, buildNav, hash, type Block, type Ramp } from './kit';
import type { MapLayout } from './types';

// =====================================================================
//  LE NOYAU — intérieur d'un réacteur, plateformes mobiles, coulées de plasma
// =====================================================================

const R_OUT = 28;
const R_IN = 12;
const OUTER: Block[] = Array.from({ length: 8 }, (_, k) => {
  const a = (k * Math.PI) / 4;
  return { x: Math.round(Math.cos(a) * R_OUT * 100) / 100, z: Math.round(Math.sin(a) * R_OUT * 100) / 100, w: 12, d: 12, top: k % 2 === 0 ? 3 : 0, h: 2.5, accent: k % 2 === 0 ? '#ff9d00' : '#ff2bd6' };
});
const INNER: Block[] = [0, 1, 2, 3].map((k) => {
  const a = (k * Math.PI) / 2;
  return { x: Math.round(Math.cos(a) * R_IN), z: Math.round(Math.sin(a) * R_IN), w: 8, d: 8, top: 6, h: 2, accent: '#00f0ff' };
});
const BLOCKS: Block[] = [...OUTER, ...INNER, { x: 0, z: 0, w: 8, d: 8, top: 3, h: 2, accent: '#ff3355' }];
// index : 0-7 anneau extérieur, 8-11 intérieur (E, S, O, N), 12 centre
const RAMPS: Ramp[] = [
  ...Array.from({ length: 8 }, (_, k) => [k, (k + 1) % 8, 4] as Ramp),
  [0, 8, 4], [2, 9, 4], [4, 10, 4], [6, 11, 4],         // extérieur (pair) → intérieur
  [8, 12, 4], [9, 12, 4], [10, 12, 4], [11, 12, 4],     // intérieur → centre
];

const CORE_POS = new THREE.Vector3(0, 16, 0);
const CORE_R = 6;
const PLASMA_PERIOD = 60;
const PLASMA_WARN = 6;
const ORBIT_R = 19.5;
const ORBIT_TOP = 6;
const ORBIT_PERIOD = 16;
/** Les plateformes font des allers-retours dans leur quart de cercle : elles ne croisent jamais les rampes radiales (0°, 90°, 180°, 270°). */
const ORBIT_SWING = (27 * Math.PI) / 180;

/** Couloirs de plasma actifs pendant le cycle n (3 plateformes extérieures sur 8). */
export function plasmaLanes(cycle: number): number[] {
  const order = Array.from({ length: 8 }, (_, i) => i).sort((a, b) => hash(cycle * 13 + a, 5) - hash(cycle * 13 + b, 5));
  return order.slice(0, 3);
}

export const CORE_LAYOUT: MapLayout = {
  id: 'the_core',
  spawns: OUTER.map((b) => [b.x * 0.92, b.top + 1, b.z * 0.92] as [number, number, number]).concat([[0, 7, -12], [0, 7, 12]]),
  pickups: [
    { type: 'damage', pos: [0, 3, 0] },
    { type: 'health', pos: [12, 6, 0] }, { type: 'health', pos: [-12, 6, 0] },
    { type: 'ammo', pos: [OUTER[2].x, 3, OUTER[2].z] }, { type: 'ammo', pos: [OUTER[6].x, 3, OUTER[6].z] },
    { type: 'health', pos: [OUTER[1].x, 0, OUTER[1].z] }, { type: 'health', pos: [OUTER[5].x, 0, OUTER[5].z] },
  ],
  killY: -18,
  bounds: 38,
  fog: { color: '#160509', density: 0.011 },
  background: '#07020a',
  get nav() { return (navCache ??= buildNav(BLOCKS, RAMPS, 14)); },
  minimap: buildMinimap(BLOCKS, RAMPS),
  objectives: {
    teamSpawns: {
      red: [[-25, 4, 0], [-29, 4, 3], [OUTER[3].x * 0.9, 1, OUTER[3].z * 0.9], [OUTER[5].x * 0.9, 1, OUTER[5].z * 0.9]],
      cyan: [[25, 4, 0], [29, 4, -3], [OUTER[7].x * 0.9, 1, OUTER[7].z * 0.9], [OUTER[1].x * 0.9, 1, OUTER[1].z * 0.9]],
    },
    cores: { red: [-30, 3, 0], cyan: [30, 3, 0] },
    zones: [[0, 6, -12], [0, 3, 0], [0, 6, 12]],
    ring: { center: [0, 0], start: 36, end: 6 },
  },
};
let navCache: MapLayout['nav'] | null = null;

// ---------------------------------------------------------------- cœur d'énergie

function EnergyCore() {
  const inner = useRef<THREE.Mesh>(null);
  const shell = useRef<THREE.Mesh>(null);
  const light = useRef<THREE.PointLight>(null);
  const rings = useRef<THREE.Group>(null);
  useFrame(({ clock }, delta) => {
    const t = clock.elapsedTime;
    const pulse = 1 + Math.sin(t * 2.2) * 0.05 + Math.sin(t * 7) * 0.015;
    inner.current?.scale.setScalar(pulse);
    if (shell.current) shell.current.rotation.y = t * 0.3;
    if (light.current) light.current.intensity = 380 + Math.sin(t * 2.2) * 80;
    if (rings.current) rings.current.children.forEach((c, i) => { c.rotation.x = t * (0.3 + i * 0.15); c.rotation.y = t * (0.2 - i * 0.1); });
    // contact avec le cœur : désintégration
    if (simulationFrozen()) return;
    const dt = Math.min(delta, 0.05);
    entities.forEach((e) => {
      if (!e.alive || e.isRemote) return;
      if (e.position.distanceTo(CORE_POS) < CORE_R + 1.5) applyDamage(e, 250 * dt, { attackerId: null, cause: 'zone', ignoresShield: true });
    });
  });
  return (
    <group position={CORE_POS}>
      <mesh ref={inner}><sphereGeometry args={[CORE_R, 48, 32]} /><meshBasicMaterial color="#ffb347" toneMapped={false} /></mesh>
      <mesh ref={shell} scale={1.18}><icosahedronGeometry args={[CORE_R, 2]} /><meshBasicMaterial color="#ff2bd6" wireframe transparent opacity={0.35} toneMapped={false} /></mesh>
      <mesh scale={1.45}><sphereGeometry args={[CORE_R, 32, 16]} /><meshBasicMaterial color="#ff5a1f" transparent opacity={0.08} side={THREE.BackSide} depthWrite={false} toneMapped={false} /></mesh>
      <group ref={rings}>
        {[9, 11, 13].map((r, i) => (
          <mesh key={i}><torusGeometry args={[r, 0.12, 6, 80]} /><meshBasicMaterial color={i === 1 ? '#00f0ff' : '#ff9d00'} toneMapped={false} /></mesh>
        ))}
      </group>
      {/* faisceaux vers le haut et le bas */}
      <mesh position={[0, 30, 0]}><cylinderGeometry args={[1.2, 3, 50, 16, 1, true]} /><meshBasicMaterial color="#ff9d00" transparent opacity={0.25} side={THREE.DoubleSide} depthWrite={false} toneMapped={false} /></mesh>
      <mesh position={[0, -30, 0]}><cylinderGeometry args={[3, 1.2, 40, 16, 1, true]} /><meshBasicMaterial color="#ff2bd6" transparent opacity={0.2} side={THREE.DoubleSide} depthWrite={false} toneMapped={false} /></mesh>
      <pointLight ref={light} color="#ff8a3a" intensity={400} distance={70} decay={1.6} />
    </group>
  );
}

// ---------------------------------------------------------------- plateformes en orbite

function OrbitPlatform({ phase }: { phase: number }) {
  const body = useRef<RapierRigidBody>(null);
  const col = useRef<RapierCollider>(null);
  const vel = useMemo(() => new THREE.Vector3(), []);
  const w = (Math.PI * 2) / ORBIT_PERIOD;
  const angleAt = (t: number) => phase + Math.sin(t * w) * ORBIT_SWING;
  useEffect(() => {
    const c = col.current;
    if (!c) return;
    const h = c.handle;
    movingPlatforms.set(h, vel);
    return () => { movingPlatforms.delete(h); };
  }, [vel]);
  useFrame(() => {
    const b = body.current;
    if (!b) return;
    const t = matchRules.elapsed();
    const a = angleAt(t);
    const da = Math.cos(t * w) * ORBIT_SWING * w; // vitesse angulaire
    b.setNextKinematicTranslation({ x: Math.cos(a) * ORBIT_R, y: ORBIT_TOP - 0.25, z: Math.sin(a) * ORBIT_R });
    vel.set(-Math.sin(a) * ORBIT_R * da, 0, Math.cos(a) * ORBIT_R * da);
    if (simulationFrozen()) vel.set(0, 0, 0);
  });
  return (
    <RigidBody ref={body} type="kinematicPosition" colliders={false} position={[Math.cos(phase) * ORBIT_R, ORBIT_TOP - 0.25, Math.sin(phase) * ORBIT_R]}>
      <CuboidCollider ref={col} args={[2.25, 0.25, 2.25]} />
      <mesh castShadow receiveShadow geometry={rbox(4.5, 0.5, 4.5, 0.3)} material={orbitMat()} />
      <mesh position={[0, -0.45, 0]} material={orbitMat()}><cylinderGeometry args={[1.9, 0.9, 0.5, 8]} /></mesh>
      <mesh position={[0, 0.26, 0]} rotation={[-Math.PI / 2, 0, 0]}><ringGeometry args={[1.4, 1.7, 32]} /><meshBasicMaterial color="#00f0ff" toneMapped={false} /></mesh>
      <mesh position={[0, -0.6, 0]}><coneGeometry args={[1, 1.2, 12, 1, true]} /><meshBasicMaterial color="#00f0ff" transparent opacity={0.35} toneMapped={false} depthWrite={false} /></mesh>
    </RigidBody>
  );
}

// ---------------------------------------------------------------- coulées de plasma

function PlasmaLane({ index }: { index: number }) {
  const b = OUTER[index];
  const a = (index * Math.PI) / 4;
  const floor = useRef<THREE.MeshBasicMaterial>(null);
  const fall = useRef<THREE.Mesh>(null);
  const u = useMemo(() => new THREE.Vector2(Math.cos(a), Math.sin(a)), [a]);
  const lastBurst = useRef(0);
  useFrame(({ clock }, delta) => {
    const el = matchRules.elapsed();
    const cycle = Math.floor(el / PLASMA_PERIOD);
    const active = plasmaLanes(cycle).includes(index);
    const upcoming = PLASMA_PERIOD - (el % PLASMA_PERIOD) < PLASMA_WARN && plasmaLanes(cycle + 1).includes(index);
    const t = clock.elapsedTime;
    if (floor.current) {
      floor.current.opacity = active ? 0.85 + Math.sin(t * 9 + index) * 0.1 : upcoming ? (Math.sin(t * 14) > 0 ? 0.35 : 0.1) : 0;
      floor.current.color.set(active ? '#ff6a1a' : '#ffd24a');
    }
    if (fall.current) {
      fall.current.visible = active;
      fall.current.scale.y = 1 + Math.sin(t * 6 + index) * 0.05;
    }
    // alerte et dégâts pour les entités locales
    const local = entities.get(LOCAL_ID);
    const onIt = (p: THREE.Vector3, margin = 0) => {
      const dx = p.x - b.x, dz = p.z - b.z;
      const along = dx * u.x + dz * u.y;
      const across = -dx * u.y + dz * u.x;
      return Math.abs(across) < 1.6 + margin && Math.abs(along) < 6 && p.y - 0.9 < b.top + 1.2 && p.y - 0.9 > b.top - 0.5;
    };
    setHazard(`plasma${index}`, local?.alive && upcoming && onIt(local.position, 2) ? 'Coulée de plasma imminente — dégagez !' : local?.alive && active && onIt(local.position) ? 'PLASMA !' : null);
    if (!active || simulationFrozen()) return;
    const dt = Math.min(delta, 0.05);
    entities.forEach((e) => {
      if (!e.alive || e.isRemote || !onIt(e.position)) return;
      applyDamage(e, 45 * dt, { attackerId: null, cause: 'zone', ignoresShield: true });
    });
    if (t - lastBurst.current > 0.25) {
      lastBurst.current = t;
      fx.sparks(new THREE.Vector3(b.x + (Math.random() - 0.5) * u.x * 10, b.top + 0.2, b.z + (Math.random() - 0.5) * u.y * 10), '#ff7a1a', 4, 3);
    }
  });
  return (
    <group position={[b.x, b.top + 0.03, b.z]} rotation={[0, -a, 0]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[12, 3.2]} />
        <meshBasicMaterial ref={floor} color="#ff6a1a" transparent opacity={0} depthWrite={false} toneMapped={false} />
      </mesh>
      {/* chute de plasma depuis le plafond */}
      <mesh ref={fall} position={[0, 14, 0]} visible={false}>
        <boxGeometry args={[1.2, 28, 3]} />
        <meshBasicMaterial color="#ff8a2a" transparent opacity={0.55} depthWrite={false} toneMapped={false} />
      </mesh>
    </group>
  );
}

// ---------------------------------------------------------------- dessous des plateformes

let _orbitMat: THREE.Material | null = null;
const orbitMat = () => (_orbitMat ??= new THREE.MeshStandardMaterial({ color: '#2d3550', metalness: 0.85, roughness: 0.3 }));

/** Quilles et nervures sous les plateformes : elles ne flottent plus comme des dalles. */
function Undersides() {
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#2a2028', metalness: 0.85, roughness: 0.4 }), []);
  const glow = useMemo(() => new THREE.MeshBasicMaterial({ color: '#ff9d00', toneMapped: false }), []);
  return (
    <>
      {BLOCKS.map((b, i) => {
        const h = b.h ?? 1;
        const r = Math.min(b.w, b.d) * 0.42;
        const depth = Math.min(5, 1.5 + r * 0.5);
        return (
          <group key={i} position={[b.x, b.top - h, b.z]} rotation={[0, b.rotY ?? 0, 0]}>
            <mesh material={mat} position={[0, -depth / 2, 0]} rotation={[0, Math.PI / 4, 0]} scale={[b.w / Math.min(b.w, b.d), 1, b.d / Math.min(b.w, b.d)]}>
              <cylinderGeometry args={[r * 1.3, r * 0.25, depth, 4, 1]} />
            </mesh>
            <mesh material={glow} position={[0, -depth - 0.05, 0]}><cylinderGeometry args={[r * 0.3, r * 0.3, 0.1, 16]} /></mesh>
          </group>
        );
      })}
    </>
  );
}

// ---------------------------------------------------------------- enceinte du réacteur

function Containment({ quality }: { quality: Quality }) {
  const panels = quality === 'low' ? 24 : 40;
  const wallMat = useMemo(() => {
    const m = pbrMaterial('metal', quality, { color: '#5a4048', metalness: 0.8, roughness: 1, repeat: [70, 20] });
    m.side = THREE.BackSide;
    return m;
  }, [quality]);
  const armMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#3a2e34', metalness: 0.85, roughness: 0.35 }), []);
  return (
    <group>
      <mesh position={[0, 10, 0]}>
        <cylinderGeometry args={[52, 52, 90, panels, 1, true]} />
        <primitive object={wallMat} attach="material" />
      </mesh>
      {Array.from({ length: panels }, (_, i) => {
        const a = (i / panels) * Math.PI * 2;
        return (
          <mesh key={i} position={[Math.cos(a) * 51.5, 4 + (i % 3) * 9, Math.sin(a) * 51.5]} rotation={[0, -a + Math.PI / 2, 0]}>
            <planeGeometry args={[1.2, 5]} />
            <meshBasicMaterial color={i % 4 === 0 ? '#ff2bd6' : '#ff9d00'} toneMapped={false} side={THREE.DoubleSide} />
          </mesh>
        );
      })}
      {/* bain de plasma au fond du puits */}
      <mesh position={[0, -26, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[52, 48]} />
        <meshBasicMaterial color="#ff4a10" toneMapped={false} />
      </mesh>
      <pointLight position={[0, -20, 0]} color="#ff4a10" intensity={200} distance={60} decay={1.5} />
      {/* bras de maintien des plateformes */}
      {OUTER.map((b, i) => (
        <group key={i} position={[b.x * 1.35, b.top - 4, b.z * 1.35]} rotation={[0, -(i * Math.PI) / 4, Math.PI / 2 - 0.5]}>
          <mesh material={armMat} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.45, 0.6, 18, 12]} /></mesh>
          {[-6, 0, 6].map((x) => (
            <mesh key={x} material={armMat} position={[x, 0, 0]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.75, 0.75, 0.5, 12]} /></mesh>
          ))}
        </group>
      ))}
    </group>
  );
}

export default function Core({ quality }: { quality: Quality }) {
  const plateMat = useMemo(() => pbrMaterial('plate', quality, { color: '#c4b0ba', metalness: 0.8, roughness: 1, envMapIntensity: 1.3 }), [quality]);
  return (
    <>
      <color attach="background" args={[CORE_LAYOUT.background]} />
      <fogExp2 attach="fog" args={[CORE_LAYOUT.fog.color, CORE_LAYOUT.fog.density]} />
      <ambientLight intensity={0.4} color="#ff9db0" />
      <hemisphereLight args={['#ffb38a', '#300818', 0.5]} />
      <directionalLight position={[0, 40, 0]} intensity={0.6} color="#ffd0a0" castShadow={quality === 'high'}
        shadow-camera-left={-40} shadow-camera-right={40} shadow-camera-top={40} shadow-camera-bottom={-40} shadow-camera-far={80} />
      <RigidBody type="fixed" colliders={false} friction={0.25}>
        <Blocks blocks={BLOCKS} material={plateMat} radius={0.15} tile={3} />
        <Ramps blocks={BLOCKS} ramps={RAMPS} color="#3a2a32" accent="#ff9d00" />
      </RigidBody>
      {[0, 1, 2, 3].map((k) => <OrbitPlatform key={k} phase={Math.PI / 4 + (k * Math.PI) / 2} />)}
      {OUTER.map((_, i) => <PlasmaLane key={i} index={i} />)}
      <Undersides />
      <EnergyCore />
      <Containment quality={quality} />
      {quality !== 'low' && <Motes count={quality === 'high' ? 600 : 300} color="#ff8a3a" size={0.05} box={40} rise={1.2} drift={0.8} glow />}
    </>
  );
}
