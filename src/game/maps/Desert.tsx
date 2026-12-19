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

const WIND = new THREE.Vector3(1, 0, 0.25).normalize();

/** Grains de sable : points ronds et flous, tailles et opacités variées, emportés par le vent. */
const grainMaterial = () => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false,
  uniforms: { uLevel: { value: 0 }, uColor: { value: new THREE.Color('#d9925e') }, uScale: { value: 400 } },
  vertexShader: /* glsl */ `
    attribute float aSize; attribute float aAlpha;
    uniform float uScale; varying float vAlpha;
    void main() {
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * mv;
      gl_PointSize = clamp(aSize * uScale / -mv.z, 1.0, 48.0);
      vAlpha = aAlpha * smoothstep(0.4, 2.5, -mv.z); // pas de grain collé à l'objectif
    }`,
  fragmentShader: /* glsl */ `
    uniform float uLevel; uniform vec3 uColor; varying float vAlpha;
    void main() {
      vec2 c = gl_PointCoord - 0.5;
      float a = exp(-dot(c, c) * 14.0) * vAlpha * uLevel;
      if (a < 0.004) discard;
      gl_FragColor = vec4(uColor, a);
      #include <colorspace_fragment>
    }`,
});

/**
 * Voiles de poussière : grands panneaux tournés vers la caméra dont la densité est un
 * bruit 3D en coordonnées monde qui défile avec le vent. Superposés, ils forment un
 * nuage volumique continu (on « traverse » les rafales).
 */
const veilMaterial = () => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
  uniforms: {
    uLevel: { value: 0 }, uTime: { value: 0 }, uWind: { value: WIND.clone() },
    uColor: { value: new THREE.Color('#b9693c') }, uLight: { value: new THREE.Color('#f0b07a') }, uCam: { value: new THREE.Vector3() },
  },
  vertexShader: /* glsl */ `
    varying vec3 vWorld; varying vec2 vUv;
    void main() {
      vUv = uv;
      vec4 w = modelMatrix * vec4(position, 1.0);
      vWorld = w.xyz;
      gl_Position = projectionMatrix * viewMatrix * w;
    }`,
  fragmentShader: /* glsl */ `
    uniform float uLevel, uTime; uniform vec3 uWind, uColor, uLight, uCam;
    varying vec3 vWorld; varying vec2 vUv;
    float h(vec3 p){ p = fract(p*0.3183099 + .1); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
    float n(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.-2.*f);
      return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),
                 mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z); }
    float fbm(vec3 p){ float s=0., a=.5; for(int i=0;i<5;i++){ s+=n(p)*a; p=p*2.02+vec3(1.7,9.2,3.1); a*=.5; } return s; }
    void main() {
      vec3 p = vWorld - uWind * uTime * 22.0;           // rafales emportées par le vent
      p.y *= 1.8;                                         // nappes étirées à l'horizontale
      float d = fbm(p * 0.045 + vec3(0.0, uTime * 0.05, 0.0));
      d = smoothstep(0.35, 0.85, d);
      float edge = smoothstep(0.0, 0.25, vUv.x) * smoothstep(1.0, 0.75, vUv.x) * smoothstep(0.0, 0.3, vUv.y) * smoothstep(1.0, 0.6, vUv.y);
      float near = smoothstep(1.5, 7.0, distance(vWorld, uCam));
      float ground = mix(1.0, 0.45, smoothstep(0.0, 18.0, vWorld.y));   // plus dense près du sol
      float a = d * edge * near * ground * uLevel * 0.8;
      if (a < 0.003) discard;
      vec3 col = mix(uColor, uLight, d * 0.6);
      gl_FragColor = vec4(col, a);
      #include <colorspace_fragment>
    }`,
});

/** Ruissellement de sable au ras du sol : traînées étirées dans le sens du vent. */
const driftMaterial = () => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, fog: false,
  uniforms: { uLevel: { value: 0 }, uTime: { value: 0 }, uColor: { value: new THREE.Color('#e0a070') }, uCam: { value: new THREE.Vector3() } },
  vertexShader: /* glsl */ `
    varying vec3 vWorld;
    void main() { vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
  fragmentShader: /* glsl */ `
    uniform float uLevel, uTime; uniform vec3 uColor, uCam; varying vec3 vWorld;
    float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float n(vec2 x){ vec2 i=floor(x), f=fract(x); f=f*f*(3.-2.*f);
      return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
    void main() {
      // repère aligné sur le vent : u le long du vent, v en travers
      vec2 w = normalize(vec2(1.0, 0.25));
      vec2 q = vec2(dot(vWorld.xz, w), dot(vWorld.xz, vec2(-w.y, w.x)));
      float s = n(vec2(q.x * 0.08 - uTime * 3.2, q.y * 1.4)) * 0.6 + n(vec2(q.x * 0.2 - uTime * 6.0, q.y * 3.1)) * 0.4;
      s = smoothstep(0.45, 0.95, s);
      float fade = 1.0 - smoothstep(25.0, 60.0, distance(vWorld.xz, uCam.xz));
      float a = s * fade * uLevel * 0.5;
      if (a < 0.003) discard;
      gl_FragColor = vec4(uColor, a);
      #include <colorspace_fragment>
    }`,
});

function Sandstorm({ count, veils, sky, sun }: { count: number; veils: number; sky: React.MutableRefObject<THREE.ShaderMaterial | null>; sun: React.MutableRefObject<THREE.DirectionalLight | null> }) {
  const { scene, camera } = useThree();
  const pts = useRef<THREE.Points>(null);
  const veilGroup = useRef<THREE.Group>(null);
  const drift = useRef<THREE.Mesh>(null);
  const grains = useMemo(grainMaterial, []);
  const veilMat = useMemo(veilMaterial, []);
  const driftMat = useMemo(driftMaterial, []);
  const base = useMemo(() => ({ fog: new THREE.Color('#b8603c'), storm: new THREE.Color('#8f4a28'), sky: new THREE.Color('#c7714a'), skyStorm: new THREE.Color('#8a4122') }), []);
  const BOX = 70;
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(count * 3), size = new Float32Array(count), alpha = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      pos.set([(hash(i, 1) - 0.5) * BOX, Math.pow(hash(i, 2), 1.8) * 16, (hash(i, 3) - 0.5) * BOX], i * 3);
      size[i] = 0.04 + Math.pow(hash(i, 4), 3) * 0.3;
      alpha[i] = 0.25 + hash(i, 5) * 0.75;
    }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));
    return g;
  }, [count]);
  const veilSpots = useMemo(() => Array.from({ length: veils }, (_, i) => ({
    r: 6 + hash(i, 21) * 38, a: hash(i, 22) * Math.PI * 2, y: 2 + hash(i, 23) * 9, s: 30 + hash(i, 24) * 30,
  })), [veils]);
  const tmp = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ clock }, dt) => {
    const lvl = stormLevel(matchRules.elapsed());
    const fog = scene.fog as THREE.FogExp2 | null;
    if (fog) {
      fog.density = THREE.MathUtils.lerp(DESERT_LAYOUT.fog.density, 0.05, lvl);
      fog.color.copy(base.fog).lerp(base.storm, lvl);
    }
    if (scene.background instanceof THREE.Color) scene.background.copy(base.sky).lerp(base.skyStorm, lvl);
    if (sky.current) { sky.current.uniforms.uHaze.value = lvl * 0.95; sky.current.uniforms.uHazeColor.value.copy(base.storm); }
    if (sun.current) sun.current.intensity = THREE.MathUtils.lerp(1.8, 0.55, lvl); // le soleil est voilé
    const t = matchRules.elapsed() % STORM_PERIOD;
    setHazard('storm', lvl > 0.5 ? 'Tempête de sable — visibilité réduite' : t > 50 && t < 60 ? `Tempête de sable imminente (${Math.ceil(60 - t)} s)` : null);
    const time = clock.elapsedTime;
    const on = lvl > 0.01;
    grains.uniforms.uLevel.value = lvl;
    veilMat.uniforms.uLevel.value = lvl;
    veilMat.uniforms.uTime.value = time;
    veilMat.uniforms.uCam.value.copy(camera.position);
    driftMat.uniforms.uLevel.value = lvl;
    driftMat.uniforms.uTime.value = time;
    driftMat.uniforms.uCam.value.copy(camera.position);
    if (drift.current) { drift.current.visible = on; drift.current.position.set(Math.round(camera.position.x), 0.08, Math.round(camera.position.z)); }
    if (veilGroup.current) {
      veilGroup.current.visible = on;
      veilGroup.current.children.forEach((m, i) => {
        const v = veilSpots[i];
        // les voiles dérivent avec le vent et se replacent autour du joueur
        const drift2 = ((time * 9 + v.a * 30) % 90) - 45;
        tmp.set(camera.position.x + Math.cos(v.a) * v.r + WIND.x * drift2, v.y, camera.position.z + Math.sin(v.a) * v.r + WIND.z * drift2);
        m.position.copy(tmp);
        m.quaternion.copy(camera.quaternion);
      });
    }
    if (!pts.current) return;
    pts.current.visible = on;
    if (!on) return;
    pts.current.position.set(camera.position.x, 0, camera.position.z);
    const arr = geo.attributes.position.array as Float32Array;
    for (let i = 0; i < count; i++) {
      const sp = 26 + (i % 7) * 5;
      arr[i * 3] += dt * WIND.x * sp;
      arr[i * 3 + 2] += dt * (WIND.z * sp + Math.sin(time * 2 + i) * 1.5);
      arr[i * 3 + 1] += dt * Math.sin(time * 3 + i * 0.7) * 0.8;
      if (arr[i * 3] > BOX / 2) arr[i * 3] -= BOX;
      if (arr[i * 3 + 2] > BOX / 2) arr[i * 3 + 2] -= BOX;
      if (arr[i * 3 + 2] < -BOX / 2) arr[i * 3 + 2] += BOX;
    }
    geo.attributes.position.needsUpdate = true;
  });
  return (
    <>
      <points ref={pts} geometry={geo} material={grains} frustumCulled={false} />
      <group ref={veilGroup}>
        {veilSpots.map((v, i) => (
          <mesh key={i} material={veilMat} frustumCulled={false} scale={[v.s, v.s * 0.45, 1]} renderOrder={5}>
            <planeGeometry args={[1, 1]} />
          </mesh>
        ))}
      </group>
      <mesh ref={drift} material={driftMat} rotation={[-Math.PI / 2, 0, 0]} frustumCulled={false} renderOrder={4}>
        <planeGeometry args={[130, 130]} />
      </mesh>
    </>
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
  const sunRef = useRef<THREE.DirectionalLight | null>(null);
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
        ref={sunRef}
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
      <Sandstorm count={Math.round(4500 * mult)} veils={quality === 'low' ? 6 : quality === 'medium' ? 12 : 18} sky={skyRef} sun={sunRef} />
    </>
  );
}
