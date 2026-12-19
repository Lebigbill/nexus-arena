'use client';
import { RigidBody } from '@react-three/rapier';
import { useCallback, useMemo } from 'react';
import * as THREE from 'three';
import type { Quality } from '@/store/settings';
import { Motes } from '../Atmosphere';
import { pbrMaterial } from '../pbr';
import { SkyDome, type SkyParams } from '../SkyDome';
import { ArenaWalls, GlassDome, GrassField, LaunchPads, Planet, Trees } from './extras';
import { Blocks, Ramps, buildMinimap, buildNav, hash, rampEnds, type Block, type Ramp } from './kit';
import type { MapLayout } from './types';

// =====================================================================
//  SERRES D'EUROPA — jungle hydroponique sous un dôme, sur la glace
// =====================================================================

const HALF = 60;

const BLOCKS: Block[] = [
  { x: 0, z: 0, w: 124, d: 124, top: 0, h: 2 },                                   // 0 sol de culture
  { x: 0, z: 0, w: 22, d: 22, top: 3, h: 4, accent: '#5dff8a' },                 // 1 jardin central surélevé
  { x: -34, z: -34, w: 16, d: 16, top: 6, h: 7, accent: '#9fe8ff' },             // 2 terrasse NO
  { x: 34, z: -34, w: 16, d: 16, top: 6, h: 7, accent: '#9fe8ff' },              // 3 terrasse NE
  { x: -34, z: 34, w: 16, d: 16, top: 6, h: 7, accent: '#9fe8ff' },              // 4 terrasse SO
  { x: 34, z: 34, w: 16, d: 16, top: 6, h: 7, accent: '#9fe8ff' },               // 5 terrasse SE
  { x: 0, z: -34, w: 52, d: 4, top: 6, h: 0.6, accent: '#fff2d6' },              // 6 passerelle nord
  { x: 0, z: 34, w: 52, d: 4, top: 6, h: 0.6, accent: '#fff2d6' },               // 7 passerelle sud
  { x: -50, z: 0, w: 12, d: 20, top: 1.2, h: 2, accent: '#ff3355' },             // 8 serre rouge
  { x: 50, z: 0, w: 12, d: 20, top: 1.2, h: 2, accent: '#00f0ff' },              // 9 serre cyan
];

const RAMPS: Ramp[] = [
  // jardin central
  { a: 0, b: 1, p1: [-20, 0.02, 0], p2: [-10.5, 3.02, 0], w: 4 },
  { a: 0, b: 1, p1: [20, 0.02, 0], p2: [10.5, 3.02, 0], w: 4 },
  { a: 0, b: 1, p1: [0, 0.02, -20], p2: [0, 3.02, -10.5], w: 4 },
  { a: 0, b: 1, p1: [0, 0.02, 20], p2: [0, 3.02, 10.5], w: 4 },
  // terrasses (rampe intérieure + rampe extérieure)
  { a: 0, b: 2, p1: [-9, 0.02, -40], p2: [-26.5, 6.02, -40], w: 3.5 },
  { a: 0, b: 3, p1: [9, 0.02, -40], p2: [26.5, 6.02, -40], w: 3.5 },
  { a: 0, b: 4, p1: [-9, 0.02, 40], p2: [-26.5, 6.02, 40], w: 3.5 },
  { a: 0, b: 5, p1: [9, 0.02, 40], p2: [26.5, 6.02, 40], w: 3.5 },
  { a: 0, b: 2, p1: [-38, 0.02, -9], p2: [-38, 6.02, -26.5], w: 3.5 },
  { a: 0, b: 3, p1: [38, 0.02, -9], p2: [38, 6.02, -26.5], w: 3.5 },
  { a: 0, b: 4, p1: [-38, 0.02, 9], p2: [-38, 6.02, 26.5], w: 3.5 },
  { a: 0, b: 5, p1: [38, 0.02, 9], p2: [38, 6.02, 26.5], w: 3.5 },
  // serres d'équipe
  { a: 0, b: 8, p1: [-38.5, 0.02, 4], p2: [-44.3, 1.22, 4], w: 3.5 },
  { a: 0, b: 8, p1: [-38.5, 0.02, -4], p2: [-44.3, 1.22, -4], w: 3.5 },
  { a: 0, b: 9, p1: [38.5, 0.02, 4], p2: [44.3, 1.22, 4], w: 3.5 },
  { a: 0, b: 9, p1: [38.5, 0.02, -4], p2: [44.3, 1.22, -4], w: 3.5 },
];
const LINKS: [number, number][] = [[2, 6], [6, 3], [4, 7], [7, 5]];

/** Bacs de culture [x, z, longueur, rotation] : couvert à hauteur de taille. */
const PLANTERS: [number, number, number, number][] = [
  [-20, -26, 8, 0], [20, 26, 8, 0], [-26, 20, 8, Math.PI / 2], [26, -20, 8, Math.PI / 2],
  [-48, -30, 7, Math.PI / 2], [48, 30, 7, Math.PI / 2], [-48, 30, 7, Math.PI / 2], [48, -30, 7, Math.PI / 2],
  [-14, 50, 9, 0], [14, -50, 9, 0], [14, 50, 9, 0], [-14, -50, 9, 0],
  [-28, 0, 6, Math.PI / 2], [28, 0, 6, Math.PI / 2],
];

const PADS: [number, number, number][] = [[-20, 0, -20], [20, 0, 20], [-20, 0, 20], [20, 0, -20]];

const TREE_SPOTS: [number, number, number, number][] = [
  [-6, 3, -6, 1.1], [6, 3, 6, 0.9], [-6, 3, 7, 0.8],
  [-52, 0, -48, 1.3], [52, 0, 48, 1.3], [-52, 0, 48, 1.2], [52, 0, -48, 1.2],
  [-24, 0, -54, 1], [24, 0, 54, 1], [-30, 0, 16, 0.9], [30, 0, -16, 0.9],
  [-12, 0, 28, 0.8], [12, 0, -28, 0.8], [-54, 0, 18, 1.1], [54, 0, -18, 1.1], [0, 0, -56, 1.2], [0, 0, 56, 1.2],
];

const onBlock = (x: number, z: number, b: Block, m = 0) => Math.abs(x - b.x) < b.w / 2 + m && Math.abs(z - b.z) < b.d / 2 + m;

const blockedByProps = (x: number, z: number) =>
  PLANTERS.some(([px, pz, len, rot]) => Math.abs(rot) < 0.1 ? Math.abs(x - px) < len / 2 + 1 && Math.abs(z - pz) < 2 : Math.abs(z - pz) < len / 2 + 1 && Math.abs(x - px) < 2) ||
  TREE_SPOTS.some(([tx, , tz]) => Math.hypot(x - tx, z - tz) < 1.8);

let navCache: MapLayout['nav'] | null = null;

export const EUROPA_LAYOUT: MapLayout = {
  id: 'europa_gardens',
  spawns: [
    [-50, 2.4, -6], [50, 2.4, 6], [-34, 7, -34], [34, 7, 34], [-34, 7, 34], [34, 7, -34],
    [0, 4, 0], [-40, 1, 48], [40, 1, -48], [0, 1, -44], [0, 1, 44],
  ],
  pickups: [
    { type: 'health', pos: [-34, 6, -30] }, { type: 'health', pos: [34, 6, 30] },
    { type: 'ammo', pos: [-34, 6, 30] }, { type: 'ammo', pos: [34, 6, -30] },
    { type: 'damage', pos: [0, 3, 0] },
    { type: 'health', pos: [0, 6, -34] }, { type: 'ammo', pos: [0, 6, 34] },
  ],
  killY: -20,
  bounds: HALF,
  fog: { color: '#a9c8c0', density: 0.006 },
  background: '#0a1220',
  get nav() { return (navCache ??= buildNav(BLOCKS, RAMPS, 12, LINKS, blockedByProps)); },
  minimap: (() => {
    const m = buildMinimap(BLOCKS.slice(1), []);
    m.lines = RAMPS.map((r) => { const e = rampEnds(BLOCKS, r); return [e.p1.x, e.p1.z, e.p2.x, e.p2.z] as [number, number, number, number]; });
    PLANTERS.forEach(([x, z, len, rot]) => {
      const dx = Math.cos(rot) * len / 2, dz = -Math.sin(rot) * len / 2;
      m.lines.push([x - dx, z - dz, x + dx, z + dz]);
    });
    return m;
  })(),
  objectives: {
    teamSpawns: {
      red: [[-52, 2.4, -6], [-52, 2.4, 6], [-48, 2.4, 0], [-46, 2.4, -7], [-46, 2.4, 7]],
      cyan: [[52, 2.4, -6], [52, 2.4, 6], [48, 2.4, 0], [46, 2.4, -7], [46, 2.4, 7]],
    },
    cores: { red: [-52, 1.2, 0], cyan: [52, 1.2, 0] },
    zones: [[-34, 6, -34], [0, 3, 0], [34, 6, 34]],
    ring: { center: [0, 0], start: 60, end: 10 },
  },
};

/** Ciel d'Europa : quasi pas d'atmosphère, ciel noir étoilé, Soleil lointain et Jupiter. */
const EUROPA_SKY: SkyParams = {
  zenith: '#02040a', horizon: '#121a2c', ground: '#1c2630',
  sunDir: [-0.5, 0.55, -0.6], sun: '#fff8ec', sunSize: 0.99993, halo: '#8fb0d8', haloPower: 40, stars: 1,
};

// ---------------------------------------------------------------- décor

function Planters({ quality }: { quality: Quality }) {
  const box = useMemo(() => pbrMaterial('concrete', quality, { color: '#b9b4a8', roughness: 0.9 }), [quality]);
  const soil = useMemo(() => new THREE.MeshStandardMaterial({ color: '#2b1d14', roughness: 1 }), []);
  const leaf = useMemo(() => new THREE.MeshStandardMaterial({ color: '#4f8a2e', roughness: 0.75, flatShading: true }), []);
  const blocks = useMemo<Block[]>(() => PLANTERS.map(([x, z, len, rot]) => ({ x, z, w: len, d: 1.6, top: 1, h: 1, rotY: rot, noNav: true })), []);
  return (
    <>
      <Blocks blocks={blocks} material={box} edgeGlow={false} radius={0.08} />
      {PLANTERS.map(([x, z, len, rot], i) => (
        <group key={i} position={[x, 1, z]} rotation={[0, rot, 0]}>
          <mesh material={soil} position={[0, 0.01, 0]} rotation={[-Math.PI / 2, 0, 0]}><planeGeometry args={[len - 0.3, 1.3]} /></mesh>
          {Array.from({ length: Math.floor(len * 1.2) }, (_, k) => {
            const s = 0.25 + hash(i, k) * 0.3;
            return (
              <mesh key={k} material={leaf} position={[-len / 2 + 0.5 + (k / (len * 1.2)) * (len - 1), s * 0.6, (hash(k, i) - 0.5) * 0.7]}
                scale={[s, s * 1.4, s]} rotation={[0, hash(i + 1, k) * 6, 0]}>
                <icosahedronGeometry args={[1, 0]} />
              </mesh>
            );
          })}
        </group>
      ))}
    </>
  );
}

/** Rampes de lampes de croissance au-dessus des terrasses (lumière chaude). */
function GrowLamps() {
  const frame = useMemo(() => new THREE.MeshStandardMaterial({ color: '#2a2e33', metalness: 0.8, roughness: 0.4 }), []);
  const lamp = useMemo(() => new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffd9a8').multiplyScalar(2.2) }), []);
  return (
    <>
      {[[-34, -34], [34, -34], [-34, 34], [34, 34], [0, 0]].map(([x, z], i) => {
        const y = i === 4 ? 12 : 14;
        return (
          <group key={i} position={[x, y, z]}>
            {[-4, 0, 4].map((o) => (
              <group key={o} position={[o, 0, 0]}>
                <mesh material={frame}><boxGeometry args={[0.5, 0.2, 14]} /></mesh>
                <mesh material={lamp} position={[0, -0.12, 0]}><boxGeometry args={[0.32, 0.04, 13.4]} /></mesh>
              </group>
            ))}
            {[-6, 6].map((o) => (
              <mesh key={o} material={frame} position={[0, (30 - y) / 2, o]}><cylinderGeometry args={[0.05, 0.05, 30 - y, 4]} /></mesh>
            ))}
            <pointLight position={[0, -2, 0]} color="#ffd9a8" intensity={60} distance={22} decay={1.6} />
          </group>
        );
      })}
    </>
  );
}

/** Banquise hors du dôme : glace striée et blocs de glace. */
function IceField({ quality }: { quality: Quality }) {
  const geo = useMemo(() => {
    const seg = quality === 'low' ? 80 : 160;
    const g = new THREE.PlaneGeometry(900, 900, seg, seg);
    g.rotateX(-Math.PI / 2);
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    const uv = g.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      const d = Math.hypot(x, z);
      const ridges = Math.abs(Math.sin(x * 0.05 + Math.sin(z * 0.02) * 3)) * 2 + Math.abs(Math.sin(z * 0.03 + x * 0.01)) * 3;
      pos.setY(i, d < 95 ? -0.6 : -0.6 + ridges * THREE.MathUtils.smoothstep(d, 95, 160));
      uv.setXY(i, x / 9, z / 9);
    }
    g.computeVertexNormals();
    return g;
  }, [quality]);
  const mat = useMemo(() => pbrMaterial('rock', quality, { color: '#dfe7ea', roughness: 0.55, normalScale: 0.6, physical: true, clearcoat: 0.6 }), [quality]);
  return <mesh geometry={geo} material={mat} receiveShadow />;
}

export default function Europa({ quality }: { quality: Quality }) {
  const soil = useMemo(() => pbrMaterial('sand', quality, { color: '#4a3e2c', roughness: 1, normalScale: 1.1 }), [quality]);
  const terrace = useMemo(() => pbrMaterial('concrete', quality, { color: '#c8c2b4', roughness: 0.85 }), [quality]);
  const walk = useMemo(() => pbrMaterial('plate', quality, { color: '#8a9097', metalness: 0.7, roughness: 0.5 }), [quality]);
  const mult = quality === 'low' ? 0.3 : quality === 'medium' ? 0.6 : 1;
  const grassAt = useCallback((x: number, z: number) => {
    if (Math.abs(x) > HALF - 1 || Math.abs(z) > HALF - 1) return null;
    if (onBlock(x, z, BLOCKS[1], -1.2)) return BLOCKS[1].top;
    for (let i = 1; i < BLOCKS.length; i++) if (onBlock(x, z, BLOCKS[i], 0.6)) return null;
    if (PADS.some(([px, , pz]) => Math.hypot(x - px, z - pz) < 2.2)) return null;
    if (RAMPS.some((r) => { const e = rampEnds(BLOCKS, r); const t = Math.max(0, Math.min(1, ((x - e.p1.x) * (e.p2.x - e.p1.x) + (z - e.p1.z) * (e.p2.z - e.p1.z)) / ((e.p2.x - e.p1.x) ** 2 + (e.p2.z - e.p1.z) ** 2))); return Math.hypot(x - (e.p1.x + (e.p2.x - e.p1.x) * t), z - (e.p1.z + (e.p2.z - e.p1.z) * t)) < e.w / 2 + 0.4; })) return null;
    if (blockedByProps(x, z)) return null;
    return 0;
  }, []);
  return (
    <>
      <color attach="background" args={[EUROPA_LAYOUT.background]} />
      <fogExp2 attach="fog" args={[EUROPA_LAYOUT.fog.color, EUROPA_LAYOUT.fog.density]} />
      <hemisphereLight args={['#dff3ff', '#2c3a1c', 0.75]} />
      <ambientLight intensity={0.25} color="#cfe6ff" />
      <directionalLight
        position={[-60, 80, -70]} intensity={1.7} color="#fff4e2" castShadow={quality !== 'low'}
        shadow-mapSize={[quality === 'high' ? 2048 : 1024, quality === 'high' ? 2048 : 1024]}
        shadow-camera-left={-70} shadow-camera-right={70} shadow-camera-top={70} shadow-camera-bottom={-70} shadow-camera-far={260} shadow-bias={-0.0005}
      />
      {/* lumière orangée renvoyée par Jupiter */}
      <directionalLight position={[80, 40, 60]} intensity={0.35} color="#ffc48a" />
      <RigidBody type="fixed" colliders={false} friction={0.4}>
        <Blocks blocks={BLOCKS} tile={4}
          material={(b, i) => (i === 0 ? soil : i === 6 || i === 7 ? walk : terrace)}
          style={(b, i) => (i === 0 ? 'box' : 'bevel')} radius={0.2} />
        <Ramps blocks={BLOCKS} ramps={RAMPS} color="#3c4348" accent="#5dff8a" />
        <Planters quality={quality} />
      </RigidBody>
      <ArenaWalls half={HALF} height={40} />
      <Trees spots={TREE_SPOTS} quality={quality} />
      <GrassField count={Math.round(14000 * mult)} area={HALF * 2} allowed={grassAt} colors={['#26451a', '#8db648']} />
      <LaunchPads pads={PADS} power={15} color="#e8f6ff" />
      <GrowLamps />
      <GlassDome radius={100} centerY={-30} />
      <IceField quality={quality} />
      <Planet position={[260, 210, 420]} radius={170} kind="gas" light={[-0.6, 0.3, -0.7]} />
      <Planet position={[-300, 160, -380]} radius={22} kind="ice" light={[-0.6, 0.3, -0.7]} />
      <SkyDome p={EUROPA_SKY} />
      <Motes count={Math.round(500 * mult)} color="#f4ffe8" size={0.035} box={36} drift={0.6} rise={0.15} />
    </>
  );
}

