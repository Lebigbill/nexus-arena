'use client';
import { useFrame } from '@react-three/fiber';
import { CuboidCollider, RigidBody } from '@react-three/rapier';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { Quality } from '@/store/settings';
import { Motes } from '../Atmosphere';
import { entities } from '../combat/entities';
import { applyDamage } from '../combat/damage';
import { fx } from '../combat/fx';
import { simulationFrozen } from '../CombatSystem';
import { LOCAL_ID } from '../Player';
import { matchRules, setHazard } from '../modes/rules';
import { pbrMaterial } from '../pbr';
import { boulderGeometry, pipeGeometry } from '../shapes';
import { ArenaWalls } from './extras';
import { Blocks, Ramps, buildMinimap, buildNav, hash, rampEnds, type Block, type Ramp } from './kit';
import type { MapLayout } from './types';

// =====================================================================
//  STATION ABYSSALE — hall de recherche à 11 000 m de fond
// =====================================================================

const HALF = 46;
const CEIL = 12;
const POOL = 7;          // demi-côté du bassin central
const POOL_TOP = -0.8;   // fond praticable du bassin
const SHOCK_PERIOD = 40;
const SHOCK_WARN = 30;
const SHOCK_ON = 34;

const BLOCKS: Block[] = [
  { x: 0, z: -27, w: 94, d: 40, top: 0, h: 2 },                                   // 0 sol nord
  { x: 0, z: 27, w: 94, d: 40, top: 0, h: 2 },                                    // 1 sol sud
  { x: -27, z: 0, w: 40, d: 14, top: 0, h: 2 },                                   // 2 sol ouest
  { x: 27, z: 0, w: 40, d: 14, top: 0, h: 2 },                                    // 3 sol est
  { x: 0, z: 0, w: 14, d: 14, top: POOL_TOP, h: 1, noNav: true },                 // 4 fond du bassin
  { x: 0, z: 0, w: 3, d: 14.2, top: 0, h: 0.4, accent: '#ffd24a' },               // 5 passerelle sur le bassin
  { x: 0, z: -34, w: 56, d: 10, top: 4.5, h: 0.8, accent: '#00ffd5' },            // 6 mezzanine nord
  { x: 0, z: 34, w: 56, d: 10, top: 4.5, h: 0.8, accent: '#00ffd5' },             // 7 mezzanine sud
  { x: -38, z: 0, w: 14, d: 24, top: 1.5, h: 2, accent: '#ff3355' },              // 8 module rouge
  { x: 38, z: 0, w: 14, d: 24, top: 1.5, h: 2, accent: '#00f0ff' },               // 9 module cyan
];

const RAMPS: Ramp[] = [
  { a: 0, b: 6, p1: [-41, 0.02, -34], p2: [-27.5, 4.52, -34], w: 3.5 },
  { a: 0, b: 6, p1: [41, 0.02, -34], p2: [27.5, 4.52, -34], w: 3.5 },
  { a: 0, b: 6, p1: [0, 0.02, -15], p2: [0, 4.52, -29.5], w: 4 },
  { a: 1, b: 7, p1: [-41, 0.02, 34], p2: [-27.5, 4.52, 34], w: 3.5 },
  { a: 1, b: 7, p1: [41, 0.02, 34], p2: [27.5, 4.52, 34], w: 3.5 },
  { a: 1, b: 7, p1: [0, 0.02, 15], p2: [0, 4.52, 29.5], w: 4 },
  { a: 2, b: 8, p1: [-24, 0.02, 0], p2: [-31.5, 1.52, 0], w: 4 },
  { a: 3, b: 9, p1: [24, 0.02, 0], p2: [31.5, 1.52, 0], w: 4 },
  { a: 0, b: 8, p1: [-38, 0.02, -20], p2: [-38, 1.52, -11.5], w: 3.5 },
  { a: 1, b: 8, p1: [-38, 0.02, 20], p2: [-38, 1.52, 11.5], w: 3.5 },
  { a: 0, b: 9, p1: [38, 0.02, -20], p2: [38, 1.52, -11.5], w: 3.5 },
  { a: 1, b: 9, p1: [38, 0.02, 20], p2: [38, 1.52, 11.5], w: 3.5 },
];
const LINKS: [number, number][] = [[0, 2], [0, 3], [1, 2], [1, 3], [0, 5], [5, 1]];

/** Couvert : consoles, caissons, cuves [x, z, largeur, profondeur, hauteur]. */
const COVER: [number, number, number, number, number][] = [
  [-16, -14, 4, 1.4, 1.3], [16, 14, 4, 1.4, 1.3], [-16, 14, 1.4, 4, 1.3], [16, -14, 1.4, 4, 1.3],
  [-28, -22, 2.4, 2.4, 2.2], [28, 22, 2.4, 2.4, 2.2], [-28, 22, 2.4, 2.4, 2.2], [28, -22, 2.4, 2.4, 2.2],
  [-12, -40, 3, 1.4, 1.2], [12, 40, 3, 1.4, 1.2], [12, -40, 3, 1.4, 1.2], [-12, 40, 3, 1.4, 1.2],
  [-22, 0, 1.4, 3.5, 1.3], [22, 0, 1.4, 3.5, 1.3],
];

const blockedByProps = (x: number, z: number) =>
  COVER.some(([cx, cz, w, d]) => Math.abs(x - cx) < w / 2 + 1 && Math.abs(z - cz) < d / 2 + 1) ||
  (Math.abs(x) < POOL + 0.5 && Math.abs(z) < POOL + 0.5 && Math.abs(x) > 1.4);

let navCache: MapLayout['nav'] | null = null;

export const ABYSSAL_LAYOUT: MapLayout = {
  id: 'abyssal_station',
  spawns: [
    [-40, 2.8, -6], [40, 2.8, 6], [-20, 5.6, -34], [20, 5.6, 34], [20, 1, -24], [-20, 1, 24],
    [-36, 1, -40], [36, 1, 40], [0, 1, -12], [0, 1, 12],
  ],
  pickups: [
    { type: 'health', pos: [-40, 1.5, 9] }, { type: 'health', pos: [40, 1.5, -9] },
    { type: 'ammo', pos: [-22, 4.5, -34] }, { type: 'ammo', pos: [22, 4.5, 34] },
    { type: 'damage', pos: [0, 0, 0] },
    { type: 'health', pos: [22, 4.5, -34] }, { type: 'ammo', pos: [-22, 4.5, 34] },
  ],
  killY: -20,
  bounds: HALF,
  fog: { color: '#062a3a', density: 0.012 },
  background: '#01101a',
  get nav() { return (navCache ??= buildNav(BLOCKS, RAMPS, 11, LINKS, blockedByProps)); },
  minimap: (() => {
    const m = buildMinimap(BLOCKS.slice(4), []);
    m.rects.unshift({ x: 0, z: 0, w: POOL * 2, d: POOL * 2, color: '#1fb6ff' });
    m.lines = RAMPS.map((r) => { const e = rampEnds(BLOCKS, r); return [e.p1.x, e.p1.z, e.p2.x, e.p2.z] as [number, number, number, number]; });
    COVER.forEach(([x, z, w, d]) => { m.rects.push({ x, z, w, d, color: '#334155' }); });
    return m;
  })(),
  objectives: {
    teamSpawns: {
      red: [[-41, 2.8, -6], [-41, 2.8, 6], [-36, 2.8, -9], [-36, 2.8, 9], [-35, 2.8, 0]],
      cyan: [[41, 2.8, -6], [41, 2.8, 6], [36, 2.8, -9], [36, 2.8, 9], [35, 2.8, 0]],
    },
    cores: { red: [-41, 1.5, 0], cyan: [41, 1.5, 0] },
    zones: [[-20, 4.5, -34], [0, 0, 0], [20, 4.5, 34]],
    ring: { center: [0, 0], start: 46, end: 9 },
  },
};

export function shockState(elapsed: number) {
  const t = elapsed % SHOCK_PERIOD;
  if (t >= SHOCK_ON) return { state: 'on' as const, left: SHOCK_PERIOD - t };
  if (t >= SHOCK_WARN) return { state: 'warn' as const, left: SHOCK_ON - t };
  return { state: 'off' as const, left: SHOCK_WARN - t };
}

// ---------------------------------------------------------------- eau

const waterMaterial = () => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false,
  uniforms: { uTime: { value: 0 }, uShock: { value: 0 } },
  vertexShader: /* glsl */ `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
  fragmentShader: /* glsl */ `
    uniform float uTime, uShock; varying vec3 vW;
    vec2 hh(vec2 p){ p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return fract(sin(p) * 43758.5453); }
    float voro(vec2 x){ vec2 n = floor(x), f = fract(x); float m = 8.0;
      for (int j=-1;j<=1;j++) for (int i=-1;i<=1;i++){ vec2 g = vec2(i,j); vec2 o = hh(n+g); o = 0.5 + 0.5*sin(uTime*0.9 + 6.2831*o); m = min(m, length(g + o - f)); }
      return m; }
    void main(){
      float c = pow(1.0 - voro(vW.xz * 0.9), 6.0) + pow(1.0 - voro(vW.xz * 1.7 + 3.0), 8.0) * 0.6;
      vec3 deep = vec3(0.0, 0.08, 0.12), lite = vec3(0.3, 0.9, 1.0);
      vec3 col = deep + lite * c * 0.6;
      col += vec3(0.55, 0.85, 1.0) * uShock * (0.6 + c * 2.5);
      gl_FragColor = vec4(col, 0.82);
      #include <colorspace_fragment>
    }`,
});

/** Reflets de caustiques projetés sur le sol par les bassins et les hublots. */
const causticMaterial = () => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  uniforms: { uTime: { value: 0 } },
  vertexShader: /* glsl */ `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
  fragmentShader: /* glsl */ `
    uniform float uTime; varying vec3 vW;
    vec2 hh(vec2 p){ p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return fract(sin(p) * 43758.5453); }
    float voro(vec2 x){ vec2 n = floor(x), f = fract(x); float m = 8.0;
      for (int j=-1;j<=1;j++) for (int i=-1;i<=1;i++){ vec2 g = vec2(i,j); vec2 o = hh(n+g); o = 0.5 + 0.5*sin(uTime*0.6 + 6.2831*o); m = min(m, length(g + o - f)); }
      return m; }
    void main(){
      float c = pow(1.0 - voro(vW.xz * 0.35), 7.0);
      float fade = 1.0 - smoothstep(9.0, 20.0, length(vW.xz));
      gl_FragColor = vec4(vec3(0.25, 0.75, 0.85) * c * fade * 0.5, 1.0);
    }`,
});

function Pool() {
  const water = useMemo(waterMaterial, []);
  const caustics = useMemo(causticMaterial, []);
  const light = useRef<THREE.PointLight>(null);
  const lastArc = useRef(0);
  const bubbles = useRef<THREE.InstancedMesh>(null);
  const o = useMemo(() => new THREE.Object3D(), []);
  const rail = useMemo(() => new THREE.MeshStandardMaterial({ color: '#c9a227', metalness: 0.6, roughness: 0.4 }), []);
  useFrame(({ clock }, delta) => {
    const t = clock.elapsedTime;
    const st = shockState(matchRules.elapsed());
    const shock = st.state === 'on' ? 0.6 + Math.random() * 0.4 : st.state === 'warn' ? (Math.sin(t * 12) > 0.6 ? 0.25 : 0) : 0;
    water.uniforms.uTime.value = t;
    water.uniforms.uShock.value = shock;
    caustics.uniforms.uTime.value = t;
    if (light.current) light.current.intensity = 25 + shock * 300;
    const b = bubbles.current;
    if (b) {
      for (let i = 0; i < b.count; i++) {
        const k = (t * (0.4 + hash(i, 2) * 0.5) + hash(i, 3)) % 1;
        o.position.set((hash(i, 4) - 0.5) * POOL * 1.8, POOL_TOP + k * 0.75, (hash(i, 5) - 0.5) * POOL * 1.8);
        o.scale.setScalar(0.03 + hash(i, 6) * 0.05);
        o.updateMatrix();
        b.setMatrixAt(i, o.matrix);
      }
      b.instanceMatrix.needsUpdate = true;
    }
    const local = entities.get(LOCAL_ID);
    const inPool = (p: THREE.Vector3) => Math.abs(p.x) < POOL && Math.abs(p.z) < POOL && p.y - 0.9 < -0.25;
    setHazard('pool',
      st.state === 'on' && local?.alive && inPool(local.position) ? 'BASSIN ÉLECTRIFIÉ !'
        : st.state === 'warn' ? `Bassin central : décharge dans ${Math.ceil(st.left)} s` : null);
    if (st.state !== 'on') return;
    if (t - lastArc.current > 0.12) {
      lastArc.current = t;
      const a = new THREE.Vector3((Math.random() - 0.5) * POOL * 2, -0.3, (Math.random() - 0.5) * POOL * 2);
      const c = new THREE.Vector3((Math.random() - 0.5) * POOL * 2, -0.3, (Math.random() - 0.5) * POOL * 2);
      fx.arc([a, a.clone().lerp(c, 0.5).add(new THREE.Vector3(0, 0.6 + Math.random(), 0)), c], '#9fe8ff', 0.1);
    }
    if (simulationFrozen()) return;
    const dt = Math.min(delta, 0.05);
    entities.forEach((e) => {
      if (!e.alive || e.isRemote || !inPool(e.position)) return;
      applyDamage(e, 70 * dt, { attackerId: null, cause: 'zone', ignoresShield: true });
    });
  });
  return (
    <group>
      <mesh material={water} position={[0, -0.32, 0]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={2}>
        <planeGeometry args={[POOL * 2, POOL * 2]} />
      </mesh>
      <instancedMesh ref={bubbles} args={[undefined, undefined, 60]}>
        <sphereGeometry args={[1, 6, 4]} />
        <meshBasicMaterial color="#bff6ff" transparent opacity={0.5} />
      </instancedMesh>
      {/* garde-corps de la passerelle */}
      {[-1.45, 1.45].map((x) => (
        <group key={x}>
          <mesh material={rail} position={[x, 1, 0]}><boxGeometry args={[0.06, 0.06, 14.2]} /></mesh>
          {[-6.5, -3.2, 0, 3.2, 6.5].map((z) => <mesh key={z} material={rail} position={[x, 0.5, z]}><boxGeometry args={[0.06, 1, 0.06]} /></mesh>)}
        </group>
      ))}
      <mesh material={caustics} position={[0, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={1}>
        <planeGeometry args={[44, 44]} />
      </mesh>
      <pointLight ref={light} position={[0, 1.2, 0]} color="#7fe8ff" intensity={25} distance={26} decay={1.5} />
    </group>
  );
}

// ---------------------------------------------------------------- coque et hublots

/** Parois de la coque : soubassement, bandeau supérieur, montants et grandes baies vitrées. */
function Hull({ quality }: { quality: Quality }) {
  const plate = useMemo(() => pbrMaterial('plate', quality, { color: '#5d6870', metalness: 0.8, roughness: 0.55 }), [quality]);
  const dark = useMemo(() => pbrMaterial('metal', quality, { color: '#2a3036', metalness: 0.9, roughness: 0.6 }), [quality]);
  const glass = useMemo(() => new THREE.MeshPhysicalMaterial({ color: '#0d3b4a', roughness: 0.05, transparent: true, opacity: 0.25, clearcoat: 1, envMapIntensity: 1.2, depthWrite: false }), []);
  const strip = useMemo(() => new THREE.MeshBasicMaterial({ color: new THREE.Color('#00ffd5').multiplyScalar(1.6) }), []);
  const lamp = useMemo(() => new THREE.MeshBasicMaterial({ color: new THREE.Color('#e8f6ff').multiplyScalar(2.4) }), []);
  const sides = useMemo(() => [
    { pos: [0, 0, -HALF] as const, rot: 0 }, { pos: [0, 0, HALF] as const, rot: Math.PI },
    { pos: [-HALF, 0, 0] as const, rot: Math.PI / 2 }, { pos: [HALF, 0, 0] as const, rot: -Math.PI / 2 },
  ], []);
  const L = HALF * 2;
  const bays = 8;
  return (
    <>
      {sides.map((s, i) => (
        <group key={i} position={[s.pos[0], 0, s.pos[2]]} rotation={[0, s.rot, 0]}>
          <mesh material={plate} position={[0, 1.5, -0.4]} receiveShadow><boxGeometry args={[L, 3, 0.8]} /></mesh>
          <mesh material={plate} position={[0, CEIL - 1.5, -0.4]}><boxGeometry args={[L, 3, 0.8]} /></mesh>
          <mesh material={glass} position={[0, CEIL / 2, -0.2]} renderOrder={2}><planeGeometry args={[L, CEIL - 6]} /></mesh>
          {Array.from({ length: bays + 1 }, (_, k) => (
            <mesh key={k} material={dark} position={[-L / 2 + (k * L) / bays, CEIL / 2, -0.3]} castShadow><boxGeometry args={[1.1, CEIL, 1]} /></mesh>
          ))}
          <mesh material={strip} position={[0, 3.05, 0.02]}><boxGeometry args={[L, 0.05, 0.05]} /></mesh>
        </group>
      ))}
      {/* plafond : poutres et rampes lumineuses */}
      <mesh material={plate} position={[0, CEIL + 0.3, 0]}><boxGeometry args={[L, 0.6, L]} /></mesh>
      {Array.from({ length: 7 }, (_, k) => {
        const x = -L / 2 + ((k + 1) * L) / 8;
        return (
          <group key={k} position={[x, CEIL - 0.4, 0]}>
            <mesh material={dark}><boxGeometry args={[0.8, 0.8, L]} /></mesh>
            {[-30, -10, 10, 30].map((z) => <mesh key={z} material={lamp} position={[0, -0.42, z]}><boxGeometry args={[0.35, 0.04, 6]} /></mesh>)}
          </group>
        );
      })}
      {[-24, 0, 24].map((x) => [-24, 24].map((z) => <pointLight key={`${x}${z}`} position={[x, CEIL - 2, z]} color="#dff4ff" intensity={70} distance={30} decay={1.6} />))}
      <RigidBody type="fixed" colliders={false}>
        <CuboidCollider args={[HALF, 0.3, HALF]} position={[0, CEIL + 0.3, 0]} />
      </RigidBody>
    </>
  );
}

function Pipes({ quality }: { quality: Quality }) {
  const mat = useMemo(() => pbrMaterial('metal', quality, { color: '#8a6a3a', metalness: 0.85, roughness: 0.45, repeat: [1, 8] }), [quality]);
  const geos = useMemo(() => {
    const out: THREE.BufferGeometry[] = [];
    const y = [3.6, 4.1, 9.2];
    for (const s of [-1, 1]) for (const yy of y) {
      out.push(pipeGeometry([[-HALF + 1, yy, s * (HALF - 1.2)], [HALF - 1, yy, s * (HALF - 1.2)]], yy > 5 ? 0.35 : 0.18, 10));
      out.push(pipeGeometry([[s * (HALF - 1.2), yy, -HALF + 1], [s * (HALF - 1.2), yy, HALF - 1]], yy > 5 ? 0.35 : 0.18, 10));
    }
    return out;
  }, []);
  return <>{geos.map((g, i) => <mesh key={i} geometry={g} material={mat} castShadow />)}</>;
}

function Cover({ quality }: { quality: Quality }) {
  const mat = useMemo(() => pbrMaterial('plate', quality, { color: '#7c8790', metalness: 0.7, roughness: 0.5 }), [quality]);
  const screen = useMemo(() => new THREE.MeshBasicMaterial({ color: new THREE.Color('#1fb6ff').multiplyScalar(1.3) }), []);
  const blocks = useMemo<Block[]>(() => COVER.map(([x, z, w, d, h]) => ({ x, z, w, d, top: h, h, noNav: true })), []);
  return (
    <>
      <Blocks blocks={blocks} material={mat} edgeGlow={false} radius={0.1} />
      {COVER.filter(([, , , , h]) => h < 1.5).map(([x, z, w, d, h], i) => (
        <mesh key={i} material={screen} position={[x, h + 0.01, z]} rotation={[-Math.PI / 2, 0, w > d ? 0 : Math.PI / 2]}>
          <planeGeometry args={[Math.max(w, d) * 0.6, Math.min(w, d) * 0.4]} />
        </mesh>
      ))}
    </>
  );
}

/** Fond marin vu par les baies : rochers, cheminées hydrothermales, lueurs bioluminescentes. */
function Seabed({ quality }: { quality: Quality }) {
  const rock = useMemo(() => pbrMaterial('rock', quality, { color: '#2c3a40', roughness: 1, normalScale: 1.3 }), [quality]);
  const geo = useMemo(() => [0, 1, 2].map((k) => boulderGeometry(k * 9 + 4, quality === 'low' ? 1 : 2)), [quality]);
  const rocks = useMemo(() => Array.from({ length: 40 }, (_, i) => {
    const a = hash(i, 1) * Math.PI * 2, r = 60 + hash(i, 2) * 90;
    const s = 4 + hash(i, 3) ** 2 * 18;
    return { p: [Math.cos(a) * r, -4 + s * 0.3, Math.sin(a) * r] as [number, number, number], s, k: i % 3, h: 1 + hash(i, 4) * 2.5 };
  }), []);
  const glow = useMemo(() => new THREE.MeshBasicMaterial({ color: new THREE.Color('#00ffd5').multiplyScalar(1.5) }), []);
  return (
    <>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -3, 0]} material={rock}><planeGeometry args={[600, 600]} /></mesh>
      {rocks.map((r, i) => <mesh key={i} geometry={geo[r.k]} material={rock} position={r.p} scale={[r.s, r.s * r.h, r.s]} />)}
      {Array.from({ length: 24 }, (_, i) => {
        const a = hash(i, 7) * Math.PI * 2, r = 55 + hash(i, 8) * 60;
        return <mesh key={`g${i}`} material={glow} position={[Math.cos(a) * r, 1 + hash(i, 9) * 18, Math.sin(a) * r]}><sphereGeometry args={[0.15 + hash(i, 10) * 0.25, 6, 4]} /></mesh>;
      })}
    </>
  );
}

export default function Abyssal({ quality }: { quality: Quality }) {
  const floor = useMemo(() => pbrMaterial('plate', quality, { color: '#6d767c', metalness: 0.75, roughness: 0.55 }), [quality]);
  const deck = useMemo(() => pbrMaterial('metal', quality, { color: '#4f5960', metalness: 0.85, roughness: 0.45 }), [quality]);
  const mult = quality === 'low' ? 0.35 : quality === 'medium' ? 0.7 : 1;
  return (
    <>
      <color attach="background" args={[ABYSSAL_LAYOUT.background]} />
      <fogExp2 attach="fog" args={[ABYSSAL_LAYOUT.fog.color, ABYSSAL_LAYOUT.fog.density]} />
      <hemisphereLight args={['#9fd8ff', '#0a1a20', 0.45]} />
      <ambientLight intensity={0.18} color="#7fc8ff" />
      <directionalLight
        position={[20, CEIL + 30, 10]} intensity={0.6} color="#d8f0ff" castShadow={quality !== 'low'}
        shadow-mapSize={[quality === 'high' ? 2048 : 1024, quality === 'high' ? 2048 : 1024]}
        shadow-camera-left={-50} shadow-camera-right={50} shadow-camera-top={50} shadow-camera-bottom={-50} shadow-camera-far={120} shadow-bias={-0.0005}
      />
      <RigidBody type="fixed" colliders={false} friction={0.4}>
        <Blocks blocks={BLOCKS} tile={3}
          material={(b, i) => (i >= 5 ? deck : floor)}
          style={(b, i) => (i <= 4 ? 'box' : 'bevel')} radius={0.12} hidden={(b, i) => i === 4} />
        <Ramps blocks={BLOCKS} ramps={RAMPS} color="#3a444b" accent="#00ffd5" />
        <Cover quality={quality} />
      </RigidBody>
      <ArenaWalls half={HALF} height={CEIL + 2} />
      <Pool />
      <Hull quality={quality} />
      <Pipes quality={quality} />
      <Seabed quality={quality} />
      <Motes count={Math.round(400 * mult)} color="#d8f6ff" size={0.03} box={30} drift={0.3} rise={-0.05} />
    </>
  );
}
