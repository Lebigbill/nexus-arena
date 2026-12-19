'use client';
import { useFrame, useThree } from '@react-three/fiber';
import { CuboidCollider, RigidBody } from '@react-three/rapier';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { Quality } from '@/store/settings';
import { matchRules, setHazard } from '../modes/rules';
import { pbrMaterial } from '../pbr';
import { boulderGeometry, fbm3 } from '../shapes';
import { SkyDome, type SkyParams } from '../SkyDome';
import { ArenaWalls } from './extras';
import { Blocks, Ramps, buildMinimap, buildNav, hash, neonTube, rampEnds, type Block, type Ramp } from './kit';
import type { MapLayout } from './types';

// =====================================================================
//  FORTERESSE ARCTIQUE — bunkers dans la banquise, blizzards réguliers
// =====================================================================

const HALF = 64;

const BLOCKS: Block[] = [
  { x: 0, z: 0, w: 132, d: 132, top: 0, h: 2 },                                   // 0 banquise
  { x: 0, z: 0, w: 20, d: 20, top: 4, h: 4, accent: '#4fa8ff' },                  // 1 fort central (toit)
  { x: 0, z: 0, w: 6, d: 6, top: 10, h: 6, accent: '#ff9d00' },                   // 2 tour radar
  { x: -40, z: -30, w: 14, d: 10, top: 3, h: 3, accent: '#e6f6ff' },             // 3 bunker NO
  { x: 40, z: 30, w: 14, d: 10, top: 3, h: 3, accent: '#e6f6ff' },               // 4 bunker SE
  { x: 40, z: -30, w: 10, d: 14, top: 2, h: 2, accent: '#e6f6ff' },              // 5 casemate NE
  { x: -40, z: 30, w: 10, d: 14, top: 2, h: 2, accent: '#e6f6ff' },              // 6 casemate SO
  { x: -54, z: 0, w: 12, d: 22, top: 1.5, h: 1.5, accent: '#ff3355' },           // 7 base rouge
  { x: 54, z: 0, w: 12, d: 22, top: 1.5, h: 1.5, accent: '#00f0ff' },            // 8 base cyan
];

const RAMPS: Ramp[] = [
  { a: 0, b: 1, p1: [-22, 0.02, 0], p2: [-9.5, 4.02, 0], w: 4 },
  { a: 0, b: 1, p1: [22, 0.02, 0], p2: [9.5, 4.02, 0], w: 4 },
  { a: 0, b: 1, p1: [0, 0.02, -22], p2: [0, 4.02, -9.5], w: 4 },
  { a: 0, b: 1, p1: [0, 0.02, 22], p2: [0, 4.02, 9.5], w: 4 },
  { a: 1, b: 2, p1: [-9, 4.02, -9], p2: [-2.5, 10.02, -2.4], w: 2.2 },
  { a: 0, b: 3, p1: [-40, 0.02, -15], p2: [-40, 3.02, -25.5], w: 3.5 },
  { a: 0, b: 4, p1: [40, 0.02, 15], p2: [40, 3.02, 25.5], w: 3.5 },
  { a: 0, b: 5, p1: [26, 0.02, -30], p2: [35.5, 2.02, -30], w: 3.5 },
  { a: 0, b: 6, p1: [-26, 0.02, 30], p2: [-35.5, 2.02, 30], w: 3.5 },
  { a: 0, b: 7, p1: [-42, 0.02, 0], p2: [-48.5, 1.52, 0], w: 4 },
  { a: 0, b: 8, p1: [42, 0.02, 0], p2: [48.5, 1.52, 0], w: 4 },
];

/** Murs de fortification et blocs de glace [x, z, longueur, hauteur, rotation]. */
const WALLS: [number, number, number, number, number][] = [
  [-16, -16, 8, 2.2, 0], [16, 16, 8, 2.2, 0], [-16, 16, 8, 2.2, Math.PI / 2], [16, -16, 8, 2.2, Math.PI / 2],
  [-28, -6, 6, 1.4, Math.PI / 2], [28, 6, 6, 1.4, Math.PI / 2], [-6, -32, 8, 1.6, 0], [6, 32, 8, 1.6, 0],
  [-20, -46, 10, 2.6, 0.2], [20, 46, 10, 2.6, 0.2], [-46, 46, 8, 2.4, 0.8], [46, -46, 8, 2.4, 0.8],
  [-58, -16, 8, 2, 0], [-58, 16, 8, 2, 0], [58, -16, 8, 2, 0], [58, 16, 8, 2, 0],
];

/** Radôme et paraboles (décor). */
const DISHES: [number, number, number, number][] = [[-45, 3, -33, 2.4], [45, 3, 33, 2.4], [0, 10, 0, 2.2]];

const blockedByProps = (x: number, z: number) =>
  WALLS.some(([wx, wz, len, , rot]) => {
    const c = Math.cos(rot), s = Math.sin(rot);
    const lx = (x - wx) * c - (z - wz) * s, lz = (x - wx) * s + (z - wz) * c;
    return Math.abs(lx) < len / 2 + 1 && Math.abs(lz) < 1.5;
  });

let navCache: MapLayout['nav'] | null = null;

export const ARCTIC_LAYOUT: MapLayout = {
  id: 'arctic_fortress',
  spawns: [
    [-56, 2.7, -6], [56, 2.7, 6], [-40, 4.2, -30], [40, 4.2, 30], [40, 3.2, -30], [-40, 3.2, 30],
    [0, 5.2, -6], [-20, 1, 40], [20, 1, -40], [0, 1, -50], [0, 1, 50],
  ],
  pickups: [
    { type: 'health', pos: [-40, 3, -33] }, { type: 'health', pos: [40, 3, 33] },
    { type: 'ammo', pos: [40, 2, -26] }, { type: 'ammo', pos: [-40, 2, 26] },
    { type: 'damage', pos: [1.8, 10, 1.8] },
    { type: 'health', pos: [6, 4, 6] }, { type: 'ammo', pos: [0, 0, -40] },
  ],
  killY: -20,
  bounds: HALF,
  fog: { color: '#c9d6e2', density: 0.006 },
  background: '#aab8c8',
  get nav() { return (navCache ??= buildNav(BLOCKS, RAMPS, 12, [], blockedByProps)); },
  minimap: (() => {
    const m = buildMinimap(BLOCKS.slice(1), []);
    m.lines = RAMPS.map((r) => { const e = rampEnds(BLOCKS, r); return [e.p1.x, e.p1.z, e.p2.x, e.p2.z] as [number, number, number, number]; });
    WALLS.forEach(([x, z, len, , rot]) => {
      const dx = Math.cos(rot) * len / 2, dz = -Math.sin(rot) * len / 2;
      m.lines.push([x - dx, z - dz, x + dx, z + dz]);
    });
    return m;
  })(),
  objectives: {
    teamSpawns: {
      red: [[-56, 2.7, -8], [-56, 2.7, 8], [-52, 2.7, -4], [-52, 2.7, 4], [-58, 2.7, 0]],
      cyan: [[56, 2.7, -8], [56, 2.7, 8], [52, 2.7, -4], [52, 2.7, 4], [58, 2.7, 0]],
    },
    cores: { red: [-56, 1.5, 0], cyan: [56, 1.5, 0] },
    zones: [[-40, 3, -30], [0, 4, 0], [40, 3, 30]],
    ring: { center: [0, 0], start: 62, end: 10 },
  },
};

// ---------------------------------------------------------------- blizzard

const BLIZZARD_PERIOD = 90;
export function blizzardLevel(elapsed: number) {
  const t = elapsed % BLIZZARD_PERIOD;
  if (t < 50) return 0;
  if (t < 55) return (t - 50) / 5;
  if (t < 75) return 1;
  if (t < 80) return 1 - (t - 75) / 5;
  return 0;
}

const WIND = new THREE.Vector3(-1, 0, 0.35).normalize();

const POLAR_SKY: SkyParams = {
  zenith: '#5d7a9a', horizon: '#d6e2ec', ground: '#b9c6d2',
  sunDir: [0.7, 0.12, 0.55], sun: '#fff1d8', sunSize: 0.9997, halo: '#ffd9a8', haloPower: 10,
  clouds: 0.55, cloudColor: '#e8eef4', cloudSpeed: 0.008, cloudScale: 1.8,
};

/** Flocons : points ronds de tailles variées qui tombent en tourbillonnant, poussés par le vent. */
const flakeMaterial = () => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false,
  uniforms: { uTime: { value: 0 }, uLevel: { value: 0 }, uCam: { value: new THREE.Vector3() }, uWind: { value: WIND.clone() } },
  vertexShader: /* glsl */ `
    attribute vec4 aSeed; uniform float uTime, uLevel; uniform vec3 uCam, uWind; varying float vA;
    void main() {
      float box = 60.0;
      float speed = mix(1.2, 14.0, uLevel);
      vec3 p = aSeed.xyz * box;
      p += uWind * uTime * speed * (0.6 + aSeed.w * 0.8);
      p.y -= uTime * (1.0 + aSeed.w * 1.5) * mix(1.0, 2.2, uLevel);
      p.x += sin(uTime * 1.3 + aSeed.w * 40.0) * 0.6;
      p.z += cos(uTime * 1.1 + aSeed.x * 30.0) * 0.6;
      p = uCam + mod(p - uCam + box * 0.5, box) - box * 0.5;
      vec4 mv = viewMatrix * vec4(p, 1.0);
      gl_Position = projectionMatrix * mv;
      float d = -mv.z;
      gl_PointSize = clamp((0.05 + aSeed.w * 0.08) * 700.0 / d, 1.0, 30.0);
      vA = smoothstep(0.4, 2.0, d) * (1.0 - smoothstep(box * 0.3, box * 0.5, d)) * mix(0.35, 1.0, uLevel);
    }`,
  fragmentShader: /* glsl */ `
    varying float vA;
    void main() {
      vec2 c = gl_PointCoord - 0.5;
      float a = exp(-dot(c, c) * 18.0) * vA;
      if (a < 0.01) discard;
      gl_FragColor = vec4(vec3(1.0), a);
      #include <colorspace_fragment>
    }`,
});

/** Rafales de neige soufflée : voiles de bruit 3D qui défilent avec le vent. */
const gustMaterial = () => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
  uniforms: { uLevel: { value: 0 }, uTime: { value: 0 }, uWind: { value: WIND.clone() }, uCam: { value: new THREE.Vector3() } },
  vertexShader: /* glsl */ `varying vec3 vW; varying vec2 vUv; void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
  fragmentShader: /* glsl */ `
    uniform float uLevel, uTime; uniform vec3 uWind, uCam; varying vec3 vW; varying vec2 vUv;
    float h(vec3 p){ p = fract(p*0.3183099 + .1); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
    float n(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.-2.*f);
      return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),
                 mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z); }
    float fbm(vec3 p){ float s=0., a=.5; for(int i=0;i<5;i++){ s+=n(p)*a; p=p*2.02+vec3(1.7,9.2,3.1); a*=.5; } return s; }
    void main() {
      vec3 p = vW - uWind * uTime * 18.0; p.y *= 1.6;
      float d = smoothstep(0.35, 0.85, fbm(p * 0.05));
      float edge = smoothstep(0.0, 0.25, vUv.x) * smoothstep(1.0, 0.75, vUv.x) * smoothstep(0.0, 0.3, vUv.y) * smoothstep(1.0, 0.6, vUv.y);
      float near = smoothstep(1.5, 7.0, distance(vW, uCam));
      float a = d * edge * near * uLevel * 0.75;
      if (a < 0.003) discard;
      gl_FragColor = vec4(vec3(0.92, 0.95, 1.0), a);
      #include <colorspace_fragment>
    }`,
});

function Blizzard({ count, veils, sky, sun }: { count: number; veils: number; sky: React.MutableRefObject<THREE.ShaderMaterial | null>; sun: React.MutableRefObject<THREE.DirectionalLight | null> }) {
  const { scene, camera } = useThree();
  const flakes = useMemo(flakeMaterial, []);
  const gust = useMemo(gustMaterial, []);
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const seed = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) seed.set([hash(i, 1) - 0.5, hash(i, 2) - 0.5, hash(i, 3) - 0.5, hash(i, 4)], i * 4);
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    return g;
  }, [count]);
  const spots = useMemo(() => Array.from({ length: veils }, (_, i) => ({ r: 6 + hash(i, 21) * 34, a: hash(i, 22) * Math.PI * 2, y: 1.5 + hash(i, 23) * 8, s: 26 + hash(i, 24) * 26 })), [veils]);
  const group = useRef<THREE.Group>(null);
  const base = useMemo(() => ({ fog: new THREE.Color(ARCTIC_LAYOUT.fog.color), storm: new THREE.Color('#e4ebf2') }), []);
  useFrame(({ clock }) => {
    const lvl = blizzardLevel(matchRules.elapsed());
    const t = clock.elapsedTime;
    const fog = scene.fog as THREE.FogExp2 | null;
    if (fog) { fog.density = THREE.MathUtils.lerp(ARCTIC_LAYOUT.fog.density, 0.055, lvl); fog.color.copy(base.fog).lerp(base.storm, lvl); }
    if (scene.background instanceof THREE.Color) scene.background.copy(base.fog).lerp(base.storm, lvl);
    if (sky.current) { sky.current.uniforms.uHaze.value = lvl; sky.current.uniforms.uHazeColor.value.copy(base.storm); }
    if (sun.current) sun.current.intensity = THREE.MathUtils.lerp(2.1, 0.5, lvl);
    const ph = matchRules.elapsed() % BLIZZARD_PERIOD;
    setHazard('blizzard', lvl > 0.5 ? 'Blizzard — visibilité quasi nulle' : ph > 40 && ph < 50 ? `Blizzard imminent (${Math.ceil(50 - ph)} s)` : null);
    flakes.uniforms.uTime.value = t;
    flakes.uniforms.uLevel.value = lvl;
    flakes.uniforms.uCam.value.copy(camera.position);
    gust.uniforms.uTime.value = t;
    gust.uniforms.uLevel.value = lvl;
    gust.uniforms.uCam.value.copy(camera.position);
    const g = group.current;
    if (g) {
      g.visible = lvl > 0.01;
      g.children.forEach((m, i) => {
        const v = spots[i];
        const dr = ((t * 10 + v.a * 30) % 90) - 45;
        m.position.set(camera.position.x + Math.cos(v.a) * v.r + WIND.x * dr, v.y, camera.position.z + Math.sin(v.a) * v.r + WIND.z * dr);
        m.quaternion.copy(camera.quaternion);
      });
    }
  });
  return (
    <>
      <points geometry={geo} material={flakes} frustumCulled={false} />
      <group ref={group}>
        {spots.map((v, i) => (
          <mesh key={i} material={gust} frustumCulled={false} scale={[v.s, v.s * 0.45, 1]} renderOrder={5}><planeGeometry args={[1, 1]} /></mesh>
        ))}
      </group>
    </>
  );
}

// ---------------------------------------------------------------- décor

/** Hauteur de la neige : plate dans l'arène, congères et reliefs au-delà. */
function snowHeight(x: number, z: number) {
  const d = Math.max(Math.abs(x), Math.abs(z)) - (HALF + 2);
  const drift = fbm3(x * 0.05, 0, z * 0.05, 3, 4) * 0.25;
  if (d <= 0) return drift - 0.12;
  const t = THREE.MathUtils.smoothstep(d, 0, 50);
  return drift + (fbm3(x * 0.01, 1, z * 0.01, 4, 8) * 40 + Math.max(0, d - 80) * 0.3) * t;
}

function Terrain({ quality }: { quality: Quality }) {
  const geo = useMemo(() => {
    const seg = quality === 'high' ? 260 : quality === 'medium' ? 180 : 110;
    const g = new THREE.PlaneGeometry(800, 800, seg, seg);
    g.rotateX(-Math.PI / 2);
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    const uv = g.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      pos.setY(i, snowHeight(x, z));
      uv.setXY(i, x / 6, z / 6);
    }
    g.computeVertexNormals();
    return g;
  }, [quality]);
  // neige : grain fin, légèrement brillante (cristaux)
  const mat = useMemo(() => pbrMaterial('sand', quality, { color: '#f4f8fc', roughness: 0.75, normalScale: 0.5, physical: true, clearcoat: 0.25 }), [quality]);
  return <mesh geometry={geo} material={mat} receiveShadow />;
}

/** Fortifications en béton coiffées de neige. */
function Walls({ quality }: { quality: Quality }) {
  const conc = useMemo(() => pbrMaterial('concrete', quality, { color: '#9aa1a8', roughness: 0.95 }), [quality]);
  const snow = useMemo(() => new THREE.MeshStandardMaterial({ color: '#f6f9fc', roughness: 0.7 }), []);
  return (
    <>
      {WALLS.map(([x, z, len, h, rot], i) => (
        <group key={i} position={[x, h / 2, z]} rotation={[0, rot, 0]}>
          <CuboidCollider args={[len / 2, h / 2, 0.5]} />
          <mesh material={conc} castShadow receiveShadow><boxGeometry args={[len, h, 1]} /></mesh>
          <mesh material={snow} position={[0, h / 2 + 0.06, 0]} scale={[len / 2, 0.14, 0.6]}><sphereGeometry args={[1, 16, 6, 0, Math.PI * 2, 0, Math.PI / 2]} /></mesh>
        </group>
      ))}
    </>
  );
}

/** Neige accumulée sur les toits (dôme aplati sur chaque bloc). */
function RoofSnow() {
  const snow = useMemo(() => new THREE.MeshStandardMaterial({ color: '#f6f9fc', roughness: 0.65 }), []);
  return (
    <>
      {BLOCKS.slice(1).map((b, i) => (
        <mesh key={i} material={snow} position={[b.x, b.top + 0.02, b.z]} scale={[b.w / 2 - 0.3, 0.12, b.d / 2 - 0.3]} receiveShadow>
          <sphereGeometry args={[1, 20, 6, 0, Math.PI * 2, 0, Math.PI / 2]} />
        </mesh>
      ))}
    </>
  );
}

function Radars() {
  const white = useMemo(() => new THREE.MeshStandardMaterial({ color: '#e9eef2', metalness: 0.3, roughness: 0.45 }), []);
  const mast = useMemo(() => new THREE.MeshStandardMaterial({ color: '#3a3f44', metalness: 0.8, roughness: 0.4 }), []);
  const spin = useRef<THREE.Group>(null);
  useFrame(({ clock }) => { if (spin.current) spin.current.rotation.y = clock.elapsedTime * 0.6; });
  return (
    <>
      {DISHES.map(([x, y, z, s], i) => (
        <group key={i} position={[x, y, z]}>
          <mesh material={mast} position={[0, s * 0.6, 0]}><cylinderGeometry args={[0.15, 0.25, s * 1.2, 8]} /></mesh>
          {i === 2 ? (
            <group ref={spin} position={[0, s * 1.25, 0]}>
              <mesh material={white} rotation={[0.4, 0, 0]}><sphereGeometry args={[s, 24, 12, 0, Math.PI * 2, 0, 0.9]} /></mesh>
            </group>
          ) : (
            <mesh material={white} position={[0, s * 1.4, 0]}><sphereGeometry args={[s * 0.8, 24, 16]} /></mesh>
          )}
          <mesh position={[0, s * 2.3, 0]} material={neonTube('#ff3030', 3)}><sphereGeometry args={[0.1, 8, 6]} /></mesh>
        </group>
      ))}
    </>
  );
}

/** Pics de glace et rochers autour de l'arène. */
function IceCliffs({ quality }: { quality: Quality }) {
  const ice = useMemo(() => new THREE.MeshPhysicalMaterial({ color: '#bfe2f4', roughness: 0.15, metalness: 0, clearcoat: 1, transmission: 0, flatShading: true, envMapIntensity: 1.6 }), []);
  const rock = useMemo(() => pbrMaterial('rock', quality, { color: '#5a6168', roughness: 1, normalScale: 1.2 }), [quality]);
  const geos = useMemo(() => [0, 1, 2].map((k) => boulderGeometry(k * 11 + 3, quality === 'low' ? 1 : 2)), [quality]);
  const items = useMemo(() => Array.from({ length: 46 }, (_, i) => {
    const a = (i / 46) * Math.PI * 2 + hash(i, 1) * 0.1;
    const r = 82 + hash(i, 2) * 60;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const s = 5 + hash(i, 3) ** 2 * 16;
    return { p: [x, snowHeight(x, z) + s * 0.2, z] as [number, number, number], s, h: 1 + hash(i, 4) * 1.8, k: i % 3, ice: hash(i, 5) > 0.55 };
  }), []);
  return (
    <>
      {items.map((it, i) => (
        <mesh key={i} geometry={geos[it.k]} material={it.ice ? ice : rock} position={it.p} scale={[it.s, it.s * it.h, it.s]} rotation={[0, hash(i, 6) * 6, 0]} castShadow={quality === 'high'} />
      ))}
    </>
  );
}

export default function Arctic({ quality }: { quality: Quality }) {
  const skyRef = useRef<THREE.ShaderMaterial | null>(null);
  const sunRef = useRef<THREE.DirectionalLight | null>(null);
  const conc = useMemo(() => pbrMaterial('concrete', quality, { color: '#a4abb2', roughness: 0.95 }), [quality]);
  const steel = useMemo(() => pbrMaterial('plate', quality, { color: '#6c747c', metalness: 0.7, roughness: 0.55 }), [quality]);
  const mult = quality === 'low' ? 0.35 : quality === 'medium' ? 0.7 : 1;
  return (
    <>
      <color attach="background" args={[ARCTIC_LAYOUT.background]} />
      <fogExp2 attach="fog" args={[ARCTIC_LAYOUT.fog.color, ARCTIC_LAYOUT.fog.density]} />
      <hemisphereLight args={['#cfe2f6', '#e8eef4', 0.85]} />
      <ambientLight intensity={0.2} color="#dbe8f6" />
      {/* soleil polaire rasant : ombres longues */}
      <directionalLight
        ref={sunRef}
        position={[90, 22, 70]} intensity={2.1} color="#fff0d6" castShadow={quality !== 'low'}
        shadow-mapSize={[quality === 'high' ? 2048 : 1024, quality === 'high' ? 2048 : 1024]}
        shadow-camera-left={-75} shadow-camera-right={75} shadow-camera-top={75} shadow-camera-bottom={-75} shadow-camera-far={300} shadow-bias={-0.0006}
      />
      <RigidBody type="fixed" colliders={false} friction={0.25}>
        <Blocks blocks={BLOCKS} tile={4} material={(b, i) => (i === 2 ? steel : conc)} radius={0.2} hidden={(b, i) => i === 0} />
        <Ramps blocks={BLOCKS} ramps={RAMPS} color="#4a5058" accent="#4fa8ff" />
        <Walls quality={quality} />
      </RigidBody>
      <ArenaWalls half={HALF} height={30} />
      <RoofSnow />
      <Radars />
      <Terrain quality={quality} />
      <IceCliffs quality={quality} />
      <SkyDome p={POLAR_SKY} onReady={(h) => { skyRef.current = h.material; }} />
      <Blizzard count={Math.round(5000 * mult)} veils={quality === 'low' ? 6 : quality === 'medium' ? 12 : 18} sky={skyRef} sun={sunRef} />
    </>
  );
}
