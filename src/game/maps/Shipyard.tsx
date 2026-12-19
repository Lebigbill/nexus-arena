'use client';
import { useFrame } from '@react-three/fiber';
import { CuboidCollider, RigidBody, type RapierCollider, type RapierRigidBody } from '@react-three/rapier';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { Quality } from '@/store/settings';
import { fx } from '../combat/fx';
import { simulationFrozen } from '../CombatSystem';
import { matchRules, movingPlatforms } from '../modes/rules';
import { pbrMaterial } from '../pbr';
import { rbox } from '../shapes';
import { SkyDome, type SkyParams } from '../SkyDome';
import { Planet } from './extras';
import { Blocks, Ramps, buildMinimap, buildNav, hash, neonTube, rampEnds, type Block, type Ramp } from './kit';
import type { MapLayout } from './types';

// =====================================================================
//  CHANTIER ORBITAL — croiseurs en construction, gravité faible, le vide
// =====================================================================

const HULL_TOP = 3;

const BLOCKS: Block[] = [
  { x: 0, z: 0, w: 26, d: 26, top: 0, h: 1.5, accent: '#ffb347' },                 // 0 quai central
  { x: 0, z: -30, w: 88, d: 10, top: HULL_TOP, h: 6, accent: '#7cc4ff' },          // 1 coque nord
  { x: 0, z: 30, w: 88, d: 10, top: HULL_TOP, h: 6, accent: '#7cc4ff' },           // 2 coque sud
  { x: -46, z: 0, w: 14, d: 18, top: 0, h: 1.5, accent: '#ff3355' },              // 3 dock rouge
  { x: 46, z: 0, w: 14, d: 18, top: 0, h: 1.5, accent: '#00f0ff' },               // 4 dock cyan
  { x: -26, z: 0, w: 26, d: 3.5, top: 0, h: 0.5, accent: '#ffb347' },             // 5 passerelle ouest
  { x: 26, z: 0, w: 26, d: 3.5, top: 0, h: 0.5, accent: '#ffb347' },              // 6 passerelle est
  { x: -22, z: -30, w: 8, d: 8, top: HULL_TOP + 4, h: 4, accent: '#ffd24a' },     // 7 tourelle de grue N
  { x: 22, z: 30, w: 8, d: 8, top: HULL_TOP + 4, h: 4, accent: '#ffd24a' },       // 8 tourelle de grue S
];

const RAMPS: Ramp[] = [
  [0, 1, 4], [0, 2, 4],
  { a: 3, b: 1, p1: [-42, 0.02, -8.5], p2: [-42, HULL_TOP + 0.02, -25.5], w: 3 },
  { a: 3, b: 2, p1: [-42, 0.02, 8.5], p2: [-42, HULL_TOP + 0.02, 25.5], w: 3 },
  { a: 4, b: 1, p1: [42, 0.02, -8.5], p2: [42, HULL_TOP + 0.02, -25.5], w: 3 },
  { a: 4, b: 2, p1: [42, 0.02, 8.5], p2: [42, HULL_TOP + 0.02, 25.5], w: 3 },
  { a: 1, b: 7, p1: [-34, HULL_TOP + 0.02, -30], p2: [-25.5, HULL_TOP + 4.02, -30], w: 3 },
  { a: 2, b: 8, p1: [34, HULL_TOP + 0.02, 30], p2: [25.5, HULL_TOP + 4.02, 30], w: 3 },
];
const LINKS: [number, number][] = [[0, 5], [5, 3], [0, 6], [6, 4]];

/** Couvert : conteneurs et caissons de pièces [x, y, z, largeur, profondeur, hauteur]. */
const COVER: [number, number, number, number, number, number][] = [
  [-6, 0, -6, 3, 1.4, 1.3], [6, 0, 6, 3, 1.4, 1.3], [-7, 0, 6, 1.4, 3, 1.3], [7, 0, -6, 1.4, 3, 1.3],
  [-10, HULL_TOP, -28, 6, 2.4, 2.4], [10, HULL_TOP, 28, 6, 2.4, 2.4], [12, HULL_TOP, -32, 2.4, 2.4, 2.4], [-12, HULL_TOP, 32, 2.4, 2.4, 2.4],
  [28, HULL_TOP, -29, 2.6, 3, 1.4], [-28, HULL_TOP, 29, 2.6, 3, 1.4],
];

const blockedByProps = (x: number, z: number) =>
  COVER.some(([cx, , cz, w, d]) => Math.abs(x - cx) < w / 2 + 1 && Math.abs(z - cz) < d / 2 + 1);

/** Nacelles de grue : plateformes mobiles qui font la navette entre les deux coques. */
const CRANE_X = [-16, 16];
const CRANE_PERIOD = 16;
const CRANE_Z = 22.3;

let navCache: MapLayout['nav'] | null = null;

export const SHIPYARD_LAYOUT: MapLayout = {
  id: 'orbital_shipyard',
  spawns: [
    [-47, 1.2, -6], [47, 1.2, 6], [-4, HULL_TOP + 1.2, -30], [4, HULL_TOP + 1.2, 30], [20, HULL_TOP + 1.2, -30],
    [-20, HULL_TOP + 1.2, 30], [0, 1.2, -9], [0, 1.2, 9], [-22, HULL_TOP + 5.2, -30], [22, HULL_TOP + 5.2, 30],
  ],
  pickups: [
    { type: 'health', pos: [-49, 0, 6] }, { type: 'health', pos: [49, 0, -6] },
    { type: 'ammo', pos: [0, HULL_TOP, -30] }, { type: 'ammo', pos: [0, HULL_TOP, 30] },
    { type: 'damage', pos: [0, 0, 0] },
    { type: 'health', pos: [-22, HULL_TOP + 4, -30] }, { type: 'ammo', pos: [22, HULL_TOP + 4, 30] },
  ],
  killY: -30,
  bounds: 56,
  fog: { color: '#05070d', density: 0.0018 },
  background: '#000000',
  get nav() { return (navCache ??= buildNav(BLOCKS, RAMPS, 11, LINKS, blockedByProps)); },
  minimap: (() => {
    const m = buildMinimap(BLOCKS, []);
    m.lines = RAMPS.map((r) => { const e = rampEnds(BLOCKS, r); return [e.p1.x, e.p1.z, e.p2.x, e.p2.z] as [number, number, number, number]; });
    CRANE_X.forEach((x) => m.lines.push([x, -CRANE_Z, x, CRANE_Z]));
    return m;
  })(),
  objectives: {
    teamSpawns: {
      red: [[-48, 1.2, -6], [-48, 1.2, 6], [-43, 1.2, -4], [-43, 1.2, 4], [-50, 1.2, 0]],
      cyan: [[48, 1.2, -6], [48, 1.2, 6], [43, 1.2, -4], [43, 1.2, 4], [50, 1.2, 0]],
    },
    cores: { red: [-49, 0, 0], cyan: [49, 0, 0] },
    zones: [[4, HULL_TOP, -30], [0, 0, 0], [-4, HULL_TOP, 30]],
    ring: { center: [0, 0], start: 56, end: 9 },
  },
};

const SPACE_SKY: SkyParams = {
  zenith: '#000000', horizon: '#020308', ground: '#03060c',
  sunDir: [0.6, 0.45, -0.65], sun: '#ffffff', sunSize: 0.99985, halo: '#fff2dc', haloPower: 60, stars: 1.4,
};

// ---------------------------------------------------------------- nacelles mobiles

function CranePod({ x, phase }: { x: number; phase: number }) {
  const body = useRef<RapierRigidBody>(null);
  const col = useRef<RapierCollider>(null);
  const vel = useMemo(() => new THREE.Vector3(), []);
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#c98a2a', metalness: 0.6, roughness: 0.45 }), []);
  const dark = useMemo(() => new THREE.MeshStandardMaterial({ color: '#23262c', metalness: 0.85, roughness: 0.4 }), []);
  const w = (Math.PI * 2) / CRANE_PERIOD;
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
    const t = matchRules.elapsed() + phase;
    // aller-retour avec arrêts aux quais (profil adouci)
    const s = Math.max(-1, Math.min(1, Math.sin(t * w) * 1.6));
    const z = s * CRANE_Z;
    b.setNextKinematicTranslation({ x, y: HULL_TOP - 0.25, z });
    const ds = Math.abs(Math.sin(t * w) * 1.6) < 1 ? Math.cos(t * w) * 1.6 * w : 0;
    vel.set(0, 0, simulationFrozen() ? 0 : ds * CRANE_Z);
  });
  return (
    <RigidBody ref={body} type="kinematicPosition" colliders={false} position={[x, HULL_TOP - 0.25, 0]}>
      <CuboidCollider ref={col} args={[2.5, 0.25, 2.5]} />
      <mesh castShadow receiveShadow geometry={rbox(5, 0.5, 5, 0.2)} material={mat} />
      {/* câbles et chariot */}
      {[-2, 2].map((cx) => [-2, 2].map((cz) => (
        <mesh key={`${cx}${cz}`} material={dark} position={[cx, 6.5, cz]}><cylinderGeometry args={[0.04, 0.04, 13, 4]} /></mesh>
      )))}
      <mesh material={dark} position={[0, 13, 0]}><boxGeometry args={[5.2, 0.8, 3]} /></mesh>
      <mesh position={[0, 0.26, 0]} rotation={[-Math.PI / 2, 0, 0]}><ringGeometry args={[1.6, 1.8, 32]} /><meshBasicMaterial color="#ffb347" toneMapped={false} /></mesh>
    </RigidBody>
  );
}

/** Pont roulant : poutres au-dessus des nacelles, entre les deux coques. */
function Gantry({ quality }: { quality: Quality }) {
  const mat = useMemo(() => pbrMaterial('metal', quality, { color: '#d89a3a', metalness: 0.6, roughness: 0.5, repeat: [1, 6] }), [quality]);
  return (
    <>
      {CRANE_X.map((x) => (
        <group key={x}>
          <mesh material={mat} position={[x, HULL_TOP + 13.5, 0]} castShadow><boxGeometry args={[1.2, 1.4, 70]} /></mesh>
          {[-34, 34].map((z) => (
            <mesh key={z} material={mat} position={[x, HULL_TOP + 5, z]} castShadow><boxGeometry args={[1.2, 18, 1.2]} /></mesh>
          ))}
        </group>
      ))}
      <mesh material={mat} position={[0, HULL_TOP + 14.6, -34]}><boxGeometry args={[34, 1, 1]} /></mesh>
      <mesh material={mat} position={[0, HULL_TOP + 14.6, 34]}><boxGeometry args={[34, 1, 1]} /></mesh>
    </>
  );
}

// ---------------------------------------------------------------- coques en construction

/** Squelette des croiseurs : couples (membrures) en arc et lisses, avec postes de soudure. */
function ShipFrames({ quality }: { quality: Quality }) {
  const frame = useMemo(() => pbrMaterial('metal', quality, { color: '#7a8088', metalness: 0.9, roughness: 0.5, repeat: [6, 1] }), [quality]);
  const primer = useMemo(() => pbrMaterial('plate', quality, { color: '#6a4a3a', metalness: 0.5, roughness: 0.7 }), [quality]);
  const ribs = useMemo(() => Array.from({ length: 9 }, (_, i) => -32 + i * 8), []);
  const lastWeld = useRef(0);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    if (t - lastWeld.current < 0.35) return;
    lastWeld.current = t;
    const side = hash(Math.floor(t * 3), 1) > 0.5 ? 1 : -1;
    const x = ribs[Math.floor(hash(Math.floor(t * 3), 2) * ribs.length)];
    const a = 0.5 + hash(Math.floor(t * 3), 3) * 2;
    fx.sparks(new THREE.Vector3(x, HULL_TOP + Math.sin(a) * 13, side * (30 + Math.cos(a) * 13 * side)), '#ffe0a0', 10, 5);
  });
  return (
    <>
      {[-1, 1].map((side) => (
        <group key={side} position={[0, HULL_TOP, side * 30]}>
          {ribs.map((x) => (
            <mesh key={x} material={frame} position={[x, 0, 0]} rotation={[0, Math.PI / 2, 0]} castShadow>
              <torusGeometry args={[13, 0.35, 6, 40, Math.PI]} />
            </mesh>
          ))}
          {/* lisses longitudinales */}
          {[0.4, 0.9, 1.4, 2.0, 2.6].map((a, k) => (
            <mesh key={k} material={frame} position={[0, Math.sin(a) * 13, Math.cos(a) * 13]} castShadow>
              <boxGeometry args={[66, 0.35, 0.35]} />
            </mesh>
          ))}
          {/* bordé déjà posé sur une partie du flanc extérieur */}
          <mesh material={primer} position={[-14, 0, 0]} rotation={[0, Math.PI / 2, 0]}>
            <cylinderGeometry args={[13.2, 13.2, 32, 32, 1, true, side > 0 ? 0 : Math.PI, Math.PI * 0.35]} />
          </mesh>
        </group>
      ))}
    </>
  );
}

/** Dessous des quais : poutres et réservoirs, pour qu'ils ne flottent pas comme des dalles. */
function Undersides({ quality }: { quality: Quality }) {
  const mat = useMemo(() => pbrMaterial('metal', quality, { color: '#3a3f48', metalness: 0.85, roughness: 0.5 }), [quality]);
  const tank = useMemo(() => new THREE.MeshStandardMaterial({ color: '#b9bec6', metalness: 0.7, roughness: 0.35 }), []);
  return (
    <>
      {[[0, 0], [-46, 0], [46, 0]].map(([x, z], i) => (
        <group key={i} position={[x, -1.5, z]}>
          <mesh material={mat} position={[0, -1.4, 0]}><cylinderGeometry args={[i ? 5 : 8, i ? 2 : 3, 2.8, 8]} /></mesh>
          <mesh material={tank} position={[0, -3.8, 0]}><sphereGeometry args={[i ? 2 : 3.2, 20, 14]} /></mesh>
        </group>
      ))}
      {[-1, 1].map((s) => (
        <mesh key={s} material={mat} position={[0, HULL_TOP - 6, s * 30]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[3, 3, 88, 16]} />
        </mesh>
      ))}
    </>
  );
}

/** Feux de position clignotants sur les structures. */
function NavLights() {
  const red = useMemo(() => new THREE.MeshBasicMaterial({ color: '#2a0404' }), []);
  const green = useMemo(() => new THREE.MeshBasicMaterial({ color: '#042a08' }), []);
  useFrame(({ clock }) => {
    const on = clock.elapsedTime % 1.6 < 0.12;
    red.color.set(on ? '#ff3030' : '#2a0404').multiplyScalar(on ? 4 : 1);
    green.color.set(on ? '#30ff60' : '#042a08').multiplyScalar(on ? 4 : 1);
  });
  return (
    <>
      {[[-44, -30], [44, -30], [-44, 30], [44, 30]].map(([x, z], i) => (
        <mesh key={i} material={i % 2 ? green : red} position={[x, HULL_TOP + 0.4, z + (z > 0 ? 5 : -5)]}>
          <sphereGeometry args={[0.18, 8, 6]} />
        </mesh>
      ))}
    </>
  );
}

function Cover({ quality }: { quality: Quality }) {
  const mat = useMemo(() => pbrMaterial('plate', quality, { color: '#8b6d4a', metalness: 0.55, roughness: 0.6 }), [quality]);
  const blocks = useMemo<Block[]>(() => COVER.map(([x, y, z, w, d, h]) => ({ x, z, w, d, top: y + h, h, noNav: true })), []);
  return <Blocks blocks={blocks} material={mat} edgeGlow={false} radius={0.08} />;
}

export default function Shipyard({ quality }: { quality: Quality }) {
  const deck = useMemo(() => pbrMaterial('plate', quality, { color: '#8e959c', metalness: 0.8, roughness: 0.5 }), [quality]);
  const hull = useMemo(() => pbrMaterial('metal', quality, { color: '#6c737b', metalness: 0.85, roughness: 0.55 }), [quality]);
  return (
    <>
      <color attach="background" args={[SHIPYARD_LAYOUT.background]} />
      <fogExp2 attach="fog" args={[SHIPYARD_LAYOUT.fog.color, SHIPYARD_LAYOUT.fog.density]} />
      {/* dans le vide : un soleil dur, quasi pas de lumière d'ambiance, et la planète qui éclaire par en dessous */}
      <hemisphereLight args={['#0a0c14', '#2a4a7a', 0.5]} />
      <ambientLight intensity={0.08} />
      <directionalLight
        position={[60, 45, -65]} intensity={3} color="#fff6ea" castShadow={quality !== 'low'}
        shadow-mapSize={[quality === 'high' ? 2048 : 1024, quality === 'high' ? 2048 : 1024]}
        shadow-camera-left={-60} shadow-camera-right={60} shadow-camera-top={60} shadow-camera-bottom={-60} shadow-camera-far={220} shadow-bias={-0.0005}
      />
      <RigidBody type="fixed" colliders={false} friction={0.5}>
        <Blocks blocks={BLOCKS} tile={3} material={(b, i) => (i === 1 || i === 2 ? hull : deck)} radius={0.2} />
        <Ramps blocks={BLOCKS} ramps={RAMPS} color="#3a3f48" accent="#ffb347" />
        <Cover quality={quality} />
      </RigidBody>
      {CRANE_X.map((x, i) => <CranePod key={x} x={x} phase={i * CRANE_PERIOD * 0.5} />)}
      <Gantry quality={quality} />
      <ShipFrames quality={quality} />
      <Undersides quality={quality} />
      <NavLights />
      {/* projecteurs de travail */}
      {[[-30, -30], [30, 30], [0, 0]].map(([x, z], i) => (
        <pointLight key={i} position={[x, HULL_TOP + 10, z]} color="#ffe2b0" intensity={90} distance={40} decay={1.6} />
      ))}
      <mesh position={[0, -0.74, 0]} material={neonTube('#ffb347', 2)}><torusGeometry args={[18.5, 0.06, 6, 64]} /></mesh>
      <Planet position={[-200, -1500, -700]} radius={1450} kind="earth" light={[0.6, 0.45, -0.65]} />
      <SkyDome p={SPACE_SKY} />
    </>
  );
}
