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

// Plasma du cœur : granulation turbulente animée, assombrissement du limbe.
const PLASMA_NOISE = /* glsl */ `
  vec3 h3(vec3 p){ p = vec3(dot(p,vec3(127.1,311.7,74.7)), dot(p,vec3(269.5,183.3,246.1)), dot(p,vec3(113.5,271.9,124.6))); return fract(sin(p)*43758.5453)*2.0-1.0; }
  float gn(vec3 p){
    vec3 i = floor(p), f = fract(p), u = f*f*(3.0-2.0*f);
    return mix(mix(mix(dot(h3(i),f), dot(h3(i+vec3(1,0,0)),f-vec3(1,0,0)),u.x),
                   mix(dot(h3(i+vec3(0,1,0)),f-vec3(0,1,0)), dot(h3(i+vec3(1,1,0)),f-vec3(1,1,0)),u.x),u.y),
               mix(mix(dot(h3(i+vec3(0,0,1)),f-vec3(0,0,1)), dot(h3(i+vec3(1,0,1)),f-vec3(1,0,1)),u.x),
                   mix(dot(h3(i+vec3(0,1,1)),f-vec3(0,1,1)), dot(h3(i+vec3(1,1,1)),f-vec3(1,1,1)),u.x),u.y),u.z);
  }
  float fbm(vec3 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++){ s += a*gn(p); p = p*2.03 + 1.7; a *= 0.5; } return s; }
`;

function plasmaMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec3 vP; varying vec3 vN; varying vec3 vV;
      void main(){
        vP = position;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vN = normalize(mat3(modelMatrix) * normal);
        vV = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; varying vec3 vP; varying vec3 vN; varying vec3 vV;
      ${PLASMA_NOISE}
      void main(){
        vec3 p = normalize(vP) * 2.2;
        // déformation du domaine : flux convectif
        vec3 w = vec3(fbm(p + uTime*0.12), fbm(p + vec3(5.2,1.3,2.8) - uTime*0.1), fbm(p + vec3(1.7,9.2,4.1) + uTime*0.08));
        float n = fbm(p*1.6 + w*1.8 + uTime*0.05);
        float cells = 0.5 + 0.5*n;
        float mu = clamp(dot(vN, vV), 0.0, 1.0);
        float limb = 0.55 + 0.45*pow(mu, 0.6);
        vec3 deep = vec3(0.9, 0.18, 0.02);
        vec3 mid = vec3(1.0, 0.55, 0.12);
        vec3 hot = vec3(1.0, 0.92, 0.7);
        vec3 col = mix(deep, mid, smoothstep(0.25, 0.55, cells));
        col = mix(col, hot, smoothstep(0.55, 0.85, cells));
        // filaments sombres entre les cellules
        col *= 0.65 + 0.35*smoothstep(0.15, 0.4, cells);
        gl_FragColor = vec4(col * limb * 1.15, 1.0);
      }`,
    toneMapped: false,
  });
}

function coronaMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec3 vN; varying vec3 vV; varying vec3 vP;
      void main(){
        vP = position;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vN = normalize(mat3(modelMatrix) * normal);
        vV = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; varying vec3 vN; varying vec3 vV; varying vec3 vP;
      ${PLASMA_NOISE}
      void main(){
        float mu = abs(dot(vN, vV));
        // halo : nul au bord extérieur, fort près du disque
        float g = pow(mu, 2.2);
        float flick = 0.75 + 0.5*fbm(normalize(vP)*3.0 + uTime*0.4);
        vec3 col = mix(vec3(1.0,0.25,0.05), vec3(1.0,0.6,0.25), g) * g * flick;
        gl_FragColor = vec4(col * 1.1, 1.0);
      }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.BackSide, toneMapped: false,
  });
}

/** Faisceau d'énergie doux : s'estompe sur les bords et vers l'extrémité. */
function beamMaterial(color: string) {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(color) } },
    vertexShader: /* glsl */ `
      varying vec2 vUv; varying float vFacing;
      void main(){
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vec3 n = normalize(mat3(modelMatrix) * normal);
        vFacing = abs(dot(n, normalize(cameraPosition - wp.xyz)));
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform vec3 uColor; varying vec2 vUv; varying float vFacing;
      void main(){
        float along = smoothstep(0.0, 0.15, vUv.y) * (1.0 - smoothstep(0.55, 1.0, vUv.y));
        float bands = 0.75 + 0.25*sin(vUv.y*60.0 - uTime*12.0);
        float a = pow(vFacing, 1.5) * along * bands;
        gl_FragColor = vec4(uColor * a * 0.7, 1.0);
      }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
  });
}

const RING_RADII = [9, 11, 13];

function EnergyCore({ quality }: { quality: Quality }) {
  const plasma = useMemo(plasmaMaterial, []);
  const corona = useMemo(coronaMaterial, []);
  const beamUp = useMemo(() => beamMaterial('#ff9d3a'), []);
  const beamDown = useMemo(() => beamMaterial('#ff5a1f'), []);
  const ringMat = useMemo(() => pbrMaterial('metal', quality, { color: '#3a3438', metalness: 0.9, roughness: 0.9, repeat: [12, 1] }), [quality]);
  const clampMat = useMemo(() => pbrMaterial('plate', quality, { color: '#26262c', metalness: 0.85, roughness: 0.8 }), [quality]);
  const inner = useRef<THREE.Mesh>(null);
  const light = useRef<THREE.PointLight>(null);
  const rings = useRef<THREE.Group>(null);
  const nextArc = useRef(0);
  const _a = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ clock }, delta) => {
    const t = clock.elapsedTime;
    plasma.uniforms.uTime.value = t;
    corona.uniforms.uTime.value = t;
    beamUp.uniforms.uTime.value = t;
    beamDown.uniforms.uTime.value = t;
    const pulse = 1 + Math.sin(t * 2.2) * 0.03 + Math.sin(t * 7) * 0.01;
    inner.current?.scale.setScalar(pulse);
    if (light.current) light.current.intensity = 380 + Math.sin(t * 2.2) * 80 + Math.sin(t * 23) * 15;
    const rg = rings.current;
    if (rg) rg.children.forEach((c, i) => { c.rotation.x = t * (0.3 + i * 0.15); c.rotation.y = t * (0.2 - i * 0.1); });
    // décharges entre le plasma et les anneaux de confinement
    if (rg && t > nextArc.current) {
      nextArc.current = t + 0.25 + Math.random() * 0.9;
      const ring = rg.children[Math.floor(Math.random() * rg.children.length)];
      const r = RING_RADII[rg.children.indexOf(ring)] ?? 11;
      const ang = Math.random() * Math.PI * 2;
      ring.updateMatrixWorld();
      const end = new THREE.Vector3(Math.cos(ang) * r, Math.sin(ang) * r, 0).applyMatrix4(ring.matrixWorld);
      _a.copy(end).sub(CORE_POS).normalize();
      const start = CORE_POS.clone().addScaledVector(_a, CORE_R * 0.98);
      const mid = start.clone().lerp(end, 0.5).add(new THREE.Vector3((Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2));
      fx.arc([start, mid, end], Math.random() < 0.7 ? '#ffb060' : '#9fe8ff', 0.12);
    }
    // contact avec le cœur : désintégration
    if (simulationFrozen()) return;
    const dt = Math.min(delta, 0.05);
    entities.forEach((e) => {
      if (!e.alive || e.isRemote) return;
      if (e.position.distanceTo(CORE_POS) < CORE_R + 1.5) applyDamage(e, 250 * dt, { attackerId: null, cause: 'zone', ignoresShield: true });
    });
  });
  const seg = quality === 'low' ? 32 : 64;
  return (
    <group position={CORE_POS}>
      <mesh ref={inner} material={plasma}><sphereGeometry args={[CORE_R, seg, seg / 2]} /></mesh>
      <mesh material={corona} scale={1.5}><sphereGeometry args={[CORE_R, 48, 24]} /></mesh>
      {/* anneaux de confinement : cardans métalliques avec bobines et liseré émissif */}
      <group ref={rings}>
        {RING_RADII.map((r, i) => (
          <group key={i}>
            <mesh material={ringMat} castShadow><torusGeometry args={[r, 0.32, 14, 96]} /></mesh>
            <mesh><torusGeometry args={[r - 0.3, 0.05, 6, 96]} /><meshBasicMaterial color={i === 1 ? '#7fe8ff' : '#ffb060'} toneMapped={false} /></mesh>
            {Array.from({ length: 6 }, (_, k) => {
              const a = (k / 6) * Math.PI * 2;
              return (
                <mesh key={k} material={clampMat} geometry={rbox(1.1, 0.95, 0.95, 0.12)} position={[Math.cos(a) * r, Math.sin(a) * r, 0]} rotation={[0, 0, a]} />
              );
            })}
          </group>
        ))}
      </group>
      {/* faisceaux vers le haut et le bas */}
      <mesh position={[0, 30, 0]} material={beamUp}><cylinderGeometry args={[1.2, 3, 50, 24, 1, true]} /></mesh>
      <mesh position={[0, -30, 0]} rotation={[Math.PI, 0, 0]} material={beamDown}><cylinderGeometry args={[1.2, 3, 40, 24, 1, true]} /></mesh>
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

/**
 * Luminaires industriels encastrés dans la paroi : cadre métallique + diffuseur
 * émissif (passe par l'étalonnage, donc cœur presque blanc). Deux appels de rendu.
 */
function WallLights({ count, quality }: { count: number; quality: Quality }) {
  const { frames, diffusers } = useMemo(() => {
    const frameMat = pbrMaterial('metal', quality, { color: '#2c2a2e', metalness: 0.85, roughness: 0.8 });
    const diffMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffc68a').multiplyScalar(2.4) });
    const frames = new THREE.InstancedMesh(rbox(1.6, 5.6, 0.5, 0.12), frameMat, count);
    const diffusers = new THREE.InstancedMesh(rbox(1.1, 5, 0.12, 0.3), diffMat, count);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
    const tint = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -a - Math.PI / 2);
      const y = 4 + (i % 3) * 9;
      frames.setMatrixAt(i, m.compose(p.set(Math.cos(a) * 51.7, y, Math.sin(a) * 51.7), q, one));
      diffusers.setMatrixAt(i, m.compose(p.set(Math.cos(a) * 51.4, y, Math.sin(a) * 51.4), q, one));
      // un luminaire sur quatre est un témoin d'alerte rouge, quelques-uns faiblissent
      diffusers.setColorAt(i, i % 4 === 0 ? tint.set('#ff3a2a') : tint.setScalar(i % 7 === 3 ? 0.35 : 1));
    }
    return { frames, diffusers };
  }, [count, quality]);
  return (<><primitive object={frames} /><primitive object={diffusers} /></>);
}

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
      <WallLights count={panels} quality={quality} />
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
      <EnergyCore quality={quality} />
      <Containment quality={quality} />
      {quality !== 'low' && <Motes count={quality === 'high' ? 600 : 300} color="#ff8a3a" size={0.05} box={40} rise={1.2} drift={0.8} glow />}
    </>
  );
}
