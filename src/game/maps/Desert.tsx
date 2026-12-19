'use client';
import { useFrame, useThree } from '@react-three/fiber';
import { CuboidCollider, RigidBody } from '@react-three/rapier';
import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { Quality } from '@/store/settings';
import { matchRules, setHazard } from '../modes/rules';
import { pbrMaterial } from '../pbr';
import { boulderGeometry, fbm3, organicBox } from '../shapes';
import { SkyDome, type SkyParams } from '../SkyDome';
import { Blocks, Ramps, buildMinimap, buildNav, hash, type Block, type Ramp } from './kit';
import type { MapLayout, Vec3 } from './types';

// =====================================================================
//  DÉSERT DE SILICE — verre rouge de Mars, ruines de colonie, tempêtes
// =====================================================================

const BLOCKS: Block[] = [
  { x: 0, z: 0, w: 150, d: 150, top: 0, h: 2 },                                  // 0 sol de verre
  { x: -35, z: -35, w: 12, d: 12, top: 5, h: 6, accent: '#ff9d00' },           // 1 tour en ruine NO
  { x: 35, z: 35, w: 12, d: 12, top: 5, h: 6, accent: '#ff9d00' },             // 2 tour en ruine SE
  { x: 35, z: -35, w: 10, d: 14, top: 3.5, h: 4.5, accent: '#ffd24a' },        // 3 plateau NE
  { x: -35, z: 35, w: 10, d: 14, top: 3.5, h: 4.5, accent: '#ffd24a' },        // 4 plateau SO
  { x: 0, z: 0, w: 14, d: 14, top: 1.2, h: 2.2, accent: '#ff3355' },           // 5 place centrale
];
const RAMPS: Ramp[] = [
  { a: 0, b: 1, p1: [-35, 0.02, -18], p2: [-35, 5.02, -29.6], w: 3.5 },
  { a: 0, b: 2, p1: [35, 0.02, 18], p2: [35, 5.02, 29.6], w: 3.5 },
  { a: 0, b: 3, p1: [19, 0.02, -35], p2: [30.6, 3.52, -35], w: 3.5 },
  { a: 0, b: 4, p1: [-19, 0.02, 35], p2: [-30.6, 3.52, 35], w: 3.5 },
  { a: 0, b: 5, p1: [-12, 0.02, 0], p2: [-6.4, 1.22, 0], w: 4 },
  { a: 0, b: 5, p1: [12, 0.02, 0], p2: [6.4, 1.22, 0], w: 4 },
  { a: 0, b: 5, p1: [0, 0.02, -12], p2: [0, 1.22, -6.4], w: 4 },
  { a: 0, b: 5, p1: [0, 0.02, 12], p2: [0, 1.22, 6.4], w: 4 },
];

/** Murs en ruine [x, z, longueur, hauteur, rotation]. */
const RUINS: [number, number, number, number, number][] = [
  // bâtiments de la colonie (coques sans toit)
  [-18, 16, 10, 3.2, 0], [-18, 26, 10, 2.2, 0], [-23, 21, 10, 3.6, Math.PI / 2], [-13, 18, 4, 3, Math.PI / 2],
  [18, -16, 10, 3.2, 0], [18, -26, 10, 2.2, 0], [23, -21, 10, 3.6, Math.PI / 2], [13, -18, 4, 3, Math.PI / 2],
  // bases d'équipe (abris en U)
  [-66, 0, 14, 4, Math.PI / 2], [-61, -7, 8, 3, 0], [-61, 7, 8, 3, 0],
  [66, 0, 14, 4, Math.PI / 2], [61, -7, 8, 3, 0], [61, 7, 8, 3, 0],
  // couverture éparse
  [-45, -8, 6, 1.6, 0.3], [45, 8, 6, 1.6, 0.3], [-10, -30, 7, 2, 0.1], [10, 30, 7, 2, 0.1],
  [-28, 0, 5, 1.4, Math.PI / 2], [28, 0, 5, 1.4, Math.PI / 2], [-50, 30, 6, 2.4, 1.1], [50, -30, 6, 2.4, 1.1],
  [0, -55, 10, 2.5, 0], [0, 55, 10, 2.5, 0], [-55, -48, 6, 3, 0.7], [55, 48, 6, 3, 0.7],
];

/** Formations de cristaux [x, z, rayon, hauteur]. */
const CRYSTALS: [number, number, number, number][] = [
  [20, 10, 1.6, 7], [-20, -10, 1.6, 7], [-8, 42, 1.3, 5], [8, -42, 1.3, 5], [-48, 18, 1.8, 9], [48, -18, 1.8, 9],
  [-60, -40, 2.2, 11], [60, 40, 2.2, 11], [30, -58, 1.5, 6], [-30, 58, 1.5, 6],
];

const blockedByProps = (x: number, z: number) =>
  CRYSTALS.some(([cx, cz, r]) => Math.hypot(x - cx, z - cz) < r + 1.5) ||
  RUINS.some(([rx, rz, len]) => Math.hypot(x - rx, z - rz) < Math.min(len / 2, 3) + 1);

export const DESERT_LAYOUT: MapLayout = {
  id: 'silica_desert',
  spawns: [
    [-58, 1, -20], [-58, 1, 20], [58, 1, -20], [58, 1, 20], [-20, 1, -50], [20, 1, 50], [-35, 6, -35], [35, 6, 35], [0, 2.2, 0], [-40, 1, 50], [40, 1, -50],
  ],
  pickups: [
    { type: 'health', pos: [-18, 0, 21] }, { type: 'health', pos: [18, 0, -21] },
    { type: 'ammo', pos: [-35, 3.5, 38] }, { type: 'ammo', pos: [35, 3.5, -38] },
    { type: 'damage', pos: [0, 1.2, 0] },
    { type: 'health', pos: [-35, 5, -35] }, { type: 'health', pos: [35, 5, 35] },
  ],
  killY: -20,
  bounds: 75,
  fog: { color: '#b8603c', density: 0.0045 },
  background: '#c7714a',
  get nav() { return (navCache ??= buildNav(BLOCKS, RAMPS, 13, [], blockedByProps)); },
  minimap: (() => {
    const m = buildMinimap(BLOCKS.slice(1), []);
    m.lines = RAMPS.map((r) => { const f = r as { p1: Vec3; p2: Vec3 }; return [f.p1[0], f.p1[2], f.p2[0], f.p2[2]]; });
    RUINS.forEach(([x, z, len, , rot]) => {
      const dx = Math.cos(rot) * len / 2, dz = -Math.sin(rot) * len / 2;
      m.lines.push([x - dx, z - dz, x + dx, z + dz]);
    });
    return m;
  })(),
  objectives: {
    teamSpawns: {
      red: [[-60, 1, -12], [-60, 1, 12], [-54, 1, -4], [-54, 1, 4], [-50, 1, 0]],
      cyan: [[60, 1, -12], [60, 1, 12], [54, 1, -4], [54, 1, 4], [50, 1, 0]],
    },
    cores: { red: [-61, 0, 0], cyan: [61, 0, 0] },
    zones: [[-35, 5, -35], [0, 1.2, 0], [35, 5, 35]],
    ring: { center: [0, 0], start: 72, end: 10 },
  },
};
let navCache: MapLayout['nav'] | null = null;

// ---------------------------------------------------------------- tempête

const STORM_PERIOD = 100;

/** Ciel martien : jour poussiéreux couleur caramel, soleil petit au halo bleuté. */
const MARS_SKY: SkyParams = {
  zenith: '#5a3a30', horizon: '#c9987a', ground: '#7a4130',
  sunDir: [90, 120, 50], sun: '#fff6e8', sunSize: 0.99965, halo: '#a9c4e8', haloPower: 14,
  clouds: 0.35, cloudColor: '#e8b28a', cloudSpeed: 0.006, cloudScale: 1.6,
};
/** Intensité de la tempête (0..1) selon l'horloge de partie partagée. */
export function stormLevel(elapsed: number) {
  const t = elapsed % STORM_PERIOD;
  if (t < 60) return 0;
  if (t < 64) return (t - 60) / 4;
  if (t < 85) return 1;
  if (t < 89) return 1 - (t - 85) / 4;
  return 0;
}

function Sandstorm({ count, sky }: { count: number; sky: React.MutableRefObject<THREE.ShaderMaterial | null> }) {
  const { scene, camera } = useThree();
  const pts = useRef<THREE.Points>(null);
  const mat = useRef<THREE.PointsMaterial>(null);
  const base = useMemo(() => ({ fog: new THREE.Color('#b8603c'), storm: new THREE.Color('#9a4a26'), sky: new THREE.Color('#c7714a'), skyStorm: new THREE.Color('#8a4122') }), []);
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) pos.set([(hash(i, 1) - 0.5) * 80, hash(i, 2) * 18, (hash(i, 3) - 0.5) * 80], i * 3);
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    return g;
  }, [count]);
  useFrame((_, dt) => {
    const lvl = stormLevel(matchRules.elapsed());
    const fog = scene.fog as THREE.FogExp2 | null;
    if (fog) {
      fog.density = THREE.MathUtils.lerp(DESERT_LAYOUT.fog.density, 0.055, lvl);
      fog.color.copy(base.fog).lerp(base.storm, lvl);
    }
    if (scene.background instanceof THREE.Color) scene.background.copy(base.sky).lerp(base.skyStorm, lvl);
    if (sky.current) { sky.current.uniforms.uHaze.value = lvl * 0.92; sky.current.uniforms.uHazeColor.value.copy(base.storm); }
    const t = matchRules.elapsed() % STORM_PERIOD;
    setHazard('storm', lvl > 0.5 ? 'Tempête de sable — visibilité réduite' : t > 50 && t < 60 ? `Tempête de sable imminente (${Math.ceil(60 - t)} s)` : null);
    if (!pts.current || !mat.current) return;
    pts.current.visible = lvl > 0.01;
    mat.current.opacity = 0.55 * lvl;
    pts.current.position.set(camera.position.x, camera.position.y - 4, camera.position.z);
    const arr = geo.attributes.position.array as Float32Array;
    for (let i = 0; i < count; i++) {
      arr[i * 3] += dt * (38 + (i % 7) * 4);
      arr[i * 3 + 2] += dt * ((i % 5) - 2) * 2;
      if (arr[i * 3] > 40) arr[i * 3] -= 80;
    }
    geo.attributes.position.needsUpdate = true;
  });
  return (
    <points ref={pts} geometry={geo} frustumCulled={false}>
      <pointsMaterial ref={mat} color="#e0a070" size={0.18} transparent opacity={0} depthWrite={false} />
    </points>
  );
}

// ---------------------------------------------------------------- décor

function Ruins({ quality }: { quality: Quality }) {
  const mat = useMemo(() => pbrMaterial('rock', quality, { color: '#c49a84', roughness: 1, normalScale: 1.4 }), [quality]);
  const geos = useMemo(() => RUINS.map(([x, z, len, h, rot], i) =>
    organicBox(len, h, 0.7, { radius: 0.2, amp: 0.12, freq: 0.9, seed: 40 + i, seg: 2.4, breakTop: 0.9, world: { x, y: h / 2, z, rotY: rot }, tile: 3 })), []);
  const rubble = useMemo(() => [0, 1, 2].map((k) => boulderGeometry(k * 5 + 11, 1)), []);
  return (
    <>
      {RUINS.map(([x, z, len, h, rot], i) => (
        <group key={i} position={[x, h / 2, z]} rotation={[0, rot, 0]}>
          <CuboidCollider args={[len / 2, h / 2, 0.35]} />
          <mesh material={mat} geometry={geos[i]} castShadow receiveShadow />
          {/* gravats au pied du mur */}
          {Array.from({ length: Math.max(2, Math.floor(len / 2.5)) }, (_, k) => {
            const s = 0.18 + hash(i, k + 3) * 0.35;
            return (
              <mesh key={k} material={mat} geometry={rubble[(i + k) % 3]} castShadow receiveShadow
                position={[-len / 2 + 0.5 + hash(k, i + 1) * (len - 1), -h / 2 + s * 0.4, (hash(i + 2, k) > 0.5 ? 1 : -1) * (0.5 + hash(k, i) * 0.5)]}
                rotation={[0, hash(i, k) * 6, 0]} scale={[s * 1.3, s, s]} />
            );
          })}
        </group>
      ))}
    </>
  );
}

function Crystals() {
  const mat = useMemo(() => new THREE.MeshPhysicalMaterial({ color: '#ff4a2a', emissive: '#7a0c04', emissiveIntensity: 0.9, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.85, clearcoat: 1, clearcoatRoughness: 0.05, ior: 1.6, flatShading: true, envMapIntensity: 2 }), []);
  return (
    <>
      {CRYSTALS.map(([x, z, r, h], i) => (
        <group key={i} position={[x, 0, z]}>
          <CuboidCollider args={[r * 0.8, h / 2, r * 0.8]} position={[0, h / 2, 0]} />
          {[0, 1, 2, 3].map((k) => {
            const sc = k === 0 ? 1 : 0.45 + hash(i, k) * 0.35;
            const a = (k / 3) * Math.PI * 2 + i;
            return (
              <mesh key={k} material={mat} castShadow position={[k === 0 ? 0 : Math.cos(a) * r * 0.9, (h * sc) / 2, k === 0 ? 0 : Math.sin(a) * r * 0.9]}
                rotation={[k === 0 ? 0 : (hash(k, i) - 0.5) * 0.6, a, k === 0 ? 0 : (hash(i, k) - 0.5) * 0.6]}>
                <cylinderGeometry args={[r * sc * 0.12, r * sc * 0.7, h * sc, 6, 3]} />
              </mesh>
            );
          })}
        </group>
      ))}
    </>
  );
}

/** Éclats de verre au sol (instanciés, sans collision). */
function Shards({ count }: { count: number }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const m = ref.current!;
    const d = new THREE.Object3D();
    let n = 0;
    for (let i = 0; i < count * 3 && n < count; i++) {
      const x = (hash(i, 11) - 0.5) * 300;
      const z = (hash(i, 12) - 0.5) * 300;
      if (Math.abs(x) < 9 && Math.abs(z) < 9) continue;
      d.position.set(x, 0, z);
      d.rotation.set((hash(i, 13) - 0.5) * 0.8, hash(i, 14) * 6, (hash(i, 15) - 0.5) * 0.8);
      const s = 0.2 + hash(i, 16) * 0.7;
      d.scale.set(s, s * (1 + hash(i, 17) * 2), s);
      d.updateMatrix();
      m.setMatrixAt(n++, d.matrix);
    }
    m.count = n;
    m.instanceMatrix.needsUpdate = true;
  }, [count]);
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, count]} castShadow={false}>
      <coneGeometry args={[0.35, 1, 5]} />
      <meshStandardMaterial color="#ff5a3a" emissive="#5a0a04" roughness={0.1} metalness={0.2} />
    </instancedMesh>
  );
}

/** Hauteur du terrain : plat dans l'arène, dunes au-delà. */
export function duneHeight(x: number, z: number) {
  const d = Math.max(Math.abs(x), Math.abs(z)) - 77;
  if (d <= 0) return 0;
  const t = THREE.MathUtils.smoothstep(d, 0, 45);
  const ridge = 1 - Math.abs(fbm3(x * 0.012, 0, z * 0.02, 4, 5) * 2 - 1);
  const swell = fbm3(x * 0.006, 3, z * 0.006, 3, 9);
  return (ridge * ridge * 24 + swell * 18) * t + Math.max(0, d - 120) * 0.12;
}

/** Sol de verre et dunes (un seul maillage) + bords invisibles. */
function Terrain({ quality }: { quality: Quality }) {
  const geo = useMemo(() => {
    const seg = quality === 'high' ? 280 : quality === 'medium' ? 200 : 120;
    const g = new THREE.PlaneGeometry(760, 760, seg, seg);
    g.rotateX(-Math.PI / 2);
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    const uv = g.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      pos.setY(i, duneHeight(x, z));
      uv.setXY(i, x / 7, z / 7);
    }
    g.computeVertexNormals();
    return g;
  }, [quality]);
  const mat = useMemo(() => pbrMaterial('sand', quality, { color: '#c47a5e', roughness: 1, normalScale: 0.9, physical: true, clearcoat: 0.35 }), [quality]);
  return (
    <>
      <mesh geometry={geo} material={mat} receiveShadow />
      {/* murs invisibles en bord de zone */}
      <RigidBody type="fixed" colliders={false}>
        {[[0, -74], [0, 74], [-74, 0], [74, 0]].map(([x, z], i) => (
          <CuboidCollider key={i} position={[x, 10, z]} args={x === 0 ? [75, 12, 0.5] : [0.5, 12, 75]} />
        ))}
      </RigidBody>
    </>
  );
}

/** Rochers instanciés : gros blocs dans les dunes, cailloux dans l'arène (sans collision). */
function Boulders({ quality }: { quality: Quality }) {
  const mat = useMemo(() => pbrMaterial('rock', quality, { color: '#8f5a48', roughness: 1, normalScale: 1.2 }), [quality]);
  const sets = useMemo(() => [0, 1, 2].map((k) => {
    const geo = boulderGeometry(k * 13 + 2, quality === 'low' ? 2 : 3);
    const n = quality === 'low' ? 30 : quality === 'medium' ? 60 : 90;
    const list: THREE.Matrix4[] = [];
    const o = new THREE.Object3D();
    for (let i = 0; i < n * 4 && list.length < n; i++) {
      const inside = i % 3 === 0;
      const x = (hash(i, 31 + k) - 0.5) * (inside ? 146 : 520);
      const z = (hash(i, 41 + k) - 0.5) * (inside ? 146 : 520);
      const edge = Math.max(Math.abs(x), Math.abs(z));
      if (!inside && edge < 82) continue;
      if (inside && (blockedByProps(x, z) || BLOCKS.slice(1).some((b) => Math.abs(x - b.x) < b.w / 2 + 2 && Math.abs(z - b.z) < b.d / 2 + 2) || Math.abs(x) < 14 && Math.abs(z) < 14)) continue;
      const s = inside ? 0.12 + hash(i, 7) * 0.3 : 1.2 + hash(i, 8) ** 2 * 7;
      o.position.set(x, duneHeight(x, z) + s * 0.15, z);
      o.rotation.set(0, hash(i, 9) * 6.28, 0);
      o.scale.set(s * (0.8 + hash(i, 10) * 0.6), s, s * (0.8 + hash(i, 11) * 0.6));
      o.updateMatrix();
      list.push(o.matrix.clone());
    }
    return { geo, list };
  }), [quality]);
  return (
    <>
      {sets.map((st, k) => (
        <instancedMesh key={k} args={[st.geo, mat, st.list.length]} castShadow={quality === 'high'} receiveShadow
          ref={(m) => { if (m) { st.list.forEach((mx, i) => m.setMatrixAt(i, mx)); m.instanceMatrix.needsUpdate = true; m.computeBoundingSphere(); } }} />
      ))}
    </>
  );
}

function Sky() {
  return (
    <>
      <mesh position={[-180, 140, -260]}><sphereGeometry args={[9, 16, 12]} /><meshBasicMaterial color="#d9c2a8" fog={false} /></mesh>
      <mesh position={[220, 90, -300]}><sphereGeometry args={[4, 12, 8]} /><meshBasicMaterial color="#b9a088" fog={false} /></mesh>
    </>
  );
}

/** Habitats effondrés (décor en hauteur, hors de portée). */
function Domes() {
  return (
    <>
      {[[-18, 21], [18, -21]].map(([x, z], i) => (
        <mesh key={i} position={[x, 3.4, z]} rotation={[0.35 * (i ? 1 : -1), 0, 0.25]}>
          <sphereGeometry args={[6, 16, 8, 0, Math.PI * 1.2, 0, Math.PI / 2]} />
          <meshStandardMaterial color="#9aa0ac" metalness={0.6} roughness={0.4} side={THREE.DoubleSide} wireframe={false} />
        </mesh>
      ))}
      <mesh position={[0, 7.5, 0]}>
        <torusGeometry args={[9, 0.35, 8, 40, Math.PI * 1.4]} />
        <meshStandardMaterial color="#5c5560" metalness={0.7} roughness={0.4} />
      </mesh>
    </>
  );
}

export default function Desert({ quality }: { quality: Quality }) {
  const skyRef = useRef<THREE.ShaderMaterial | null>(null);
  const mult = quality === 'low' ? 0.35 : quality === 'medium' ? 0.7 : 1;
  const rockMat = useMemo(() => pbrMaterial('rock', quality, { color: '#a06a55', roughness: 1, normalScale: 1.3 }), [quality]);
  const plazaMat = useMemo(() => pbrMaterial('concrete', quality, { color: '#a99088', roughness: 1 }), [quality]);
  return (
    <>
      <color attach="background" args={[DESERT_LAYOUT.background]} />
      <fogExp2 attach="fog" args={[DESERT_LAYOUT.fog.color, DESERT_LAYOUT.fog.density]} />
      <hemisphereLight args={['#ffcfa8', '#5a1a10', 0.7]} />
      <ambientLight intensity={0.35} color="#ffb48a" />
      <directionalLight
        position={[90, 120, 50]} intensity={1.8} color="#ffe2c2" castShadow={quality !== 'low'}
        shadow-mapSize={[quality === 'high' ? 2048 : 1024, quality === 'high' ? 2048 : 1024]}
        shadow-camera-left={-80} shadow-camera-right={80} shadow-camera-top={80} shadow-camera-bottom={-80} shadow-camera-far={300} shadow-bias={-0.0005}
      />
      <RigidBody type="fixed" colliders={false} friction={0.3}>
        <Blocks blocks={BLOCKS} material={(b, i) => (i === 5 ? plazaMat : rockMat)} style={(b, i) => (i === 5 ? 'bevel' : 'rock')} radius={0.25} hidden={(b, i) => i === 0} />
        <Ramps blocks={BLOCKS} ramps={RAMPS} color="#4a3a38" accent="#ff9d00" />
        <Ruins quality={quality} />
        <Crystals />
      </RigidBody>
      <Domes />
      <Shards count={Math.round(900 * mult)} />
      <Terrain quality={quality} />
      <Boulders quality={quality} />
      <Sky />
      <SkyDome p={MARS_SKY} onReady={(h) => { skyRef.current = h.material; }} />
      <pointLight position={[0, 4, 0]} color="#ff3355" intensity={30} distance={18} />
      <Sandstorm count={Math.round(2500 * mult)} sky={skyRef} />
    </>
  );
}
