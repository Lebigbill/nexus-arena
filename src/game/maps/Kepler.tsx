'use client';
import { useFrame } from '@react-three/fiber';
import { CuboidCollider, RigidBody } from '@react-three/rapier';
import { useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import type { Quality } from '@/store/settings';
import { useSettings } from '@/store/settings';
import { pbrMaterial } from '../pbr';
import { bevelBox, pipeGeometry, rbox } from '../shapes';
import { Motes } from '../Atmosphere';

import { entities } from '../combat/entities';
import { applyDamage } from '../combat/damage';
import { fx } from '../combat/fx';
import { simulationFrozen } from '../CombatSystem';
import { LOCAL_ID } from '../Player';
import { matchRules, setHazard } from '../modes/rules';
import { Blocks, neonTube, buildMinimap, buildNav, hash, type Block } from './kit';
import type { MapLayout, Vec3 } from './types';

// =====================================================================
//  STATION ORBITALE KEPLER — gravité réduite, couloirs étroits, sas piégés
// =====================================================================

const BLOCKS: Block[] = [
  { x: 0, z: 0, w: 24, d: 24, top: 0, accent: '#00f0ff' },      // 0 moyeu central
  { x: 0, z: -30, w: 16, d: 16, top: 0, accent: '#7c5cff' },    // 1 module nord (observatoire)
  { x: 0, z: 30, w: 16, d: 16, top: 0, accent: '#b6ff00' },     // 2 module sud (hydroponie)
  { x: 30, z: 0, w: 16, d: 16, top: 0, accent: '#00f0ff' },     // 3 module est (hangar cyan)
  { x: -30, z: 0, w: 16, d: 16, top: 0, accent: '#ff3355' },    // 4 module ouest (hangar rouge)
  { x: 0, z: -17, w: 4, d: 10, top: 0, accent: '#64748b' },     // 5 couloir N
  { x: 0, z: 17, w: 4, d: 10, top: 0, accent: '#64748b' },      // 6 couloir S
  { x: 17, z: 0, w: 10, d: 4, top: 0, accent: '#64748b' },      // 7 couloir E
  { x: -17, z: 0, w: 10, d: 4, top: 0, accent: '#64748b' },     // 8 couloir O
  { x: 42, z: 0, w: 8, d: 8, top: 0, accent: '#ff9d00' },       // 9 sas est
  { x: -42, z: 0, w: 8, d: 8, top: 0, accent: '#ff9d00' },      // 10 sas ouest
];
const LINKS: [number, number][] = [[0, 5], [5, 1], [0, 6], [6, 2], [0, 7], [7, 3], [0, 8], [8, 4], [3, 9], [4, 10]];

const ROOM_H = 7;
const CORR_H = 3.6;
const DOOR_H = 3.2;
const AIRLOCK_PERIOD = 45;
const AIRLOCK_WARN = 35;
const AIRLOCK_VENT = 40;

/** Phase des sas, calculée depuis l'horloge de partie partagée. */
export function airlockPhase(elapsed: number) {
  const t = elapsed % AIRLOCK_PERIOD;
  if (t >= AIRLOCK_VENT) return { state: 'vent' as const, left: AIRLOCK_PERIOD - t };
  if (t >= AIRLOCK_WARN) return { state: 'warn' as const, left: AIRLOCK_VENT - t };
  return { state: 'safe' as const, left: AIRLOCK_WARN - t };
}

export const KEPLER_LAYOUT: MapLayout = {
  id: 'kepler_station',
  spawns: [
    [-5, 1, -32], [5, 1, -28], [5, 1, 32], [-5, 1, 28], [28, 1, -5], [32, 1, 5], [-28, 1, 5], [-32, 1, -5], [8, 1, 8], [-8, 1, -8],
  ],
  pickups: [
    { type: 'health', pos: [5, 0, -34] }, { type: 'health', pos: [-5, 0, 34] },
    { type: 'ammo', pos: [-9, 0, 9] }, { type: 'ammo', pos: [9, 0, -9] },
    { type: 'damage', pos: [43, 0, 0] }, { type: 'damage', pos: [-43, 0, 0] },
  ],
  killY: -30,
  bounds: 50,
  fog: { color: '#05070f', density: 0.006 },
  background: '#01020a',
  get nav() { return (navCache ??= buildNav(BLOCKS, [], 8, LINKS, (x, z) => PROPS.some(([px, pz, w, d]) => Math.abs(x - px) < w / 2 + 1 && Math.abs(z - pz) < d / 2 + 1))); },
  minimap: buildMinimap(BLOCKS, []),
  objectives: {
    teamSpawns: {
      red: [[-27, 1, 5], [-27, 1, -5], [-33, 1, 6], [-33, 1, -6], [-24, 1, 0]],
      cyan: [[27, 1, 5], [27, 1, -5], [33, 1, 6], [33, 1, -6], [24, 1, 0]],
    },
    cores: { red: [-33, 0, 0], cyan: [33, 0, 0] },
    zones: [[0, 0, -30], [0, 0, 0], [0, 0, 30]],
    ring: { center: [0, 0], start: 48, end: 7 },
  },
};
let navCache: MapLayout['nav'] | null = null;

// ---------------------------------------------------------------- murs

type Side = 'n' | 's' | 'e' | 'w';
interface Seg { pos: Vec3; size: Vec3; glass?: boolean }

/** Murs d'une pièce rectangulaire, avec ouvertures (portes) centrées. */
function shell(b: Block, height: number, gaps: Partial<Record<Side, number>>, sides: Side[] = ['n', 's', 'e', 'w'], glass: Side[] = []): Seg[] {
  const segs: Seg[] = [];
  const T = 0.4;
  for (const side of sides) {
    const alongX = side === 'n' || side === 's';
    const len = alongX ? b.w : b.d;
    const c = alongX ? b.x : b.z;
    const fixed = side === 'n' ? b.z - b.d / 2 : side === 's' ? b.z + b.d / 2 : side === 'e' ? b.x + b.w / 2 : b.x - b.w / 2;
    const mk = (from: number, to: number, y0: number, y1: number, g = false) => {
      const mid = (from + to) / 2;
      const l = to - from;
      if (l <= 0.01) return;
      segs.push(alongX
        ? { pos: [mid, b.top + (y0 + y1) / 2, fixed], size: [l, y1 - y0, T], glass: g }
        : { pos: [fixed, b.top + (y0 + y1) / 2, mid], size: [T, y1 - y0, l], glass: g });
    };
    const gap = gaps[side];
    const isGlass = glass.includes(side);
    if (!gap) {
      if (isGlass) {
        mk(c - len / 2, c + len / 2, 0, 1, false);
        mk(c - len / 2, c + len / 2, 1, height - 0.6, true);
        mk(c - len / 2, c + len / 2, height - 0.6, height, false);
      } else mk(c - len / 2, c + len / 2, 0, height);
    } else {
      mk(c - len / 2, c - gap / 2, 0, height);
      mk(c + gap / 2, c + len / 2, 0, height);
      mk(c - gap / 2, c + gap / 2, DOOR_H, height); // linteau
    }
  }
  return segs;
}

const SEGMENTS: Seg[] = [
  ...shell(BLOCKS[0], ROOM_H, { n: 4, s: 4, e: 4, w: 4 }),
  ...shell(BLOCKS[1], ROOM_H, { s: 4 }, ['n', 's', 'e', 'w'], ['n']),
  ...shell(BLOCKS[2], ROOM_H, { n: 4 }, ['n', 's', 'e', 'w'], ['s']),
  ...shell(BLOCKS[3], ROOM_H, { w: 4, e: 4 }),
  ...shell(BLOCKS[4], ROOM_H, { e: 4, w: 4 }),
  ...shell(BLOCKS[5], CORR_H, {}, ['e', 'w']),
  ...shell(BLOCKS[6], CORR_H, {}, ['e', 'w']),
  ...shell(BLOCKS[7], CORR_H, {}, ['n', 's']),
  ...shell(BLOCKS[8], CORR_H, {}, ['n', 's']),
  ...shell(BLOCKS[9], 4, {}, ['n', 's']),
  ...shell(BLOCKS[10], 4, {}, ['n', 's']),
];

/** Obstacles : piliers du moyeu, caisses, consoles [x, z, w, d, h]. */
const PROPS: [number, number, number, number, number][] = [
  [-6, -6, 1.4, 1.4, ROOM_H], [6, -6, 1.4, 1.4, ROOM_H], [-6, 6, 1.4, 1.4, ROOM_H], [6, 6, 1.4, 1.4, ROOM_H],
  [0, 0, 3, 3, 1.1],                                         // table holographique
  [-4, -26, 2, 2, 1.6], [4, -34, 2, 4, 1.2], [3, 27, 3, 1.5, 1.4], [-4, 33, 2, 2, 2],
  [28, 5, 2, 2, 1.8], [33, -4, 3, 2, 1.2], [25, -4, 1.5, 1.5, 3],
  [-28, -5, 2, 2, 1.8], [-33, 4, 3, 2, 1.2], [-25, 4, 1.5, 1.5, 3],
];

function Walls({ quality }: { quality: Quality }) {
  const hull = useMemo(() => pbrMaterial('metal', quality, { color: '#b9c2d4', metalness: 0.75, roughness: 1, envMapIntensity: 1.3 }), [quality]);
  const pipeMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#7a8296', metalness: 0.9, roughness: 0.3 }), []);
  const bracket = useMemo(() => new THREE.MeshStandardMaterial({ color: '#2a3040', metalness: 0.8, roughness: 0.5 }), []);
  const glass = useMemo(() => new THREE.MeshPhysicalMaterial({
    color: '#9fe8ff', transparent: true, opacity: 0.12, roughness: 0.02, metalness: 0.1, depthWrite: false, clearcoat: 1, envMapIntensity: 2,
  }), []);
  const geos = useMemo(() => SEGMENTS.map((sg) => bevelBox(sg.size[0], sg.size[1], sg.size[2], 0.06, { x: sg.pos[0], y: sg.pos[1], z: sg.pos[2] }, 3)), []);
  // canalisations le long du haut des murs pleins (purement visuelles, au-dessus des têtes)
  const pipes = useMemo(() => {
    const out: { geo: THREE.BufferGeometry; brackets: Vec3[] }[] = [];
    SEGMENTS.forEach((sg, i) => {
      if (sg.glass || sg.size[1] < 3.5) return;
      const along = sg.size[0] > sg.size[2] ? 'x' : 'z';
      const len = along === 'x' ? sg.size[0] : sg.size[2];
      if (len < 3) return;
      const top = sg.pos[1] + sg.size[1] / 2 - 0.55;
      const thick = along === 'x' ? sg.size[2] : sg.size[0];
      for (const side of [-1, 1]) {
        for (const [k, dy, r] of [[0, 0, 0.09], [1, -0.28, 0.05]] as const) {
          const off = side * (thick / 2 + 0.16 + k * 0.05);
          const a: [number, number, number] = along === 'x' ? [sg.pos[0] - len / 2 + 0.3, top + dy, sg.pos[2] + off] : [sg.pos[0] + off, top + dy, sg.pos[2] - len / 2 + 0.3];
          const b2: [number, number, number] = along === 'x' ? [sg.pos[0] + len / 2 - 0.3, top + dy, sg.pos[2] + off] : [sg.pos[0] + off, top + dy, sg.pos[2] + len / 2 - 0.3];
          const brackets: Vec3[] = [];
          if (k === 0) for (let t = 0.15; t < 1; t += 2.5 / len) brackets.push([a[0] + (b2[0] - a[0]) * t, top - 0.12, a[2] + (b2[2] - a[2]) * t]);
          out.push({ geo: pipeGeometry([a, b2], r, 8), brackets });
        }
      }
      void i;
    });
    return out;
  }, []);
  return (
    <>
      {SEGMENTS.map((sg, i) => (
        <group key={i}>
          <CuboidCollider args={[sg.size[0] / 2, sg.size[1] / 2, sg.size[2] / 2]} position={sg.pos} />
          <mesh material={sg.glass ? glass : hull} geometry={geos[i]} position={sg.pos} castShadow={!sg.glass && quality === 'high'} receiveShadow={!sg.glass} />
        </group>
      ))}
      {quality !== 'low' && pipes.map((pp, i) => (
        <group key={`p${i}`}>
          <mesh geometry={pp.geo} material={pipeMat} />
          {pp.brackets.map((b2, k) => <mesh key={k} material={bracket} position={b2} geometry={rbox(0.14, 0.42, 0.14)} />)}
        </group>
      ))}
    </>
  );
}

function Ceilings() {
  // plafonds visuels (personne n'y saute en gravité réduite : murs de 7 m) + luminaires
  const quality = useSettings((st) => st.quality);
  const ceilMat = useMemo(() => {
    const m = pbrMaterial('plate', quality, { color: '#3a4152', metalness: 0.7, roughness: 0.9, repeat: [6, 6] });
    m.side = THREE.DoubleSide;
    return m;
  }, [quality]);
  // éclairage de station : blanc froid, le blanc chaud est réservé aux couloirs de service
  const lamp = neonTube('#e9f3ff', 2.2);
  const service = neonTube('#ffb466', 2);
  const rooms = [0, 1, 2, 3, 4].map((i) => BLOCKS[i]);
  const corridors = [5, 6, 7, 8, 9, 10].map((i) => BLOCKS[i]);
  return (
    <>
      {rooms.map((b, i) => (
        <group key={`r${i}`} position={[b.x, b.top + ROOM_H, b.z]}>
          <mesh rotation={[Math.PI / 2, 0, 0]}>
            <planeGeometry args={[b.w, b.d]} />
            {i === 0
              ? <meshPhysicalMaterial color="#8fdcff" transparent opacity={0.08} side={THREE.DoubleSide} depthWrite={false} />
              : <primitive object={ceilMat} attach="material" />}
          </mesh>
          {[-1, 1].map((k) => (
            <group key={k} position={[(k * b.w) / 4, -0.06, 0]}>
              <mesh material={ceilMat}><boxGeometry args={[0.55, 0.14, b.d * 0.82]} /></mesh>
              <mesh position={[0, -0.075, 0]} material={lamp}><boxGeometry args={[0.32, 0.02, b.d * 0.78]} /></mesh>
            </group>
          ))}
        </group>
      ))}
      {corridors.map((b, i) => (
        <group key={`c${i}`} position={[b.x, b.top + (i >= 4 ? 4 : CORR_H), b.z]}>
          <mesh rotation={[Math.PI / 2, 0, 0]} material={ceilMat}><planeGeometry args={[b.w, b.d]} /></mesh>
          <mesh position={[0, -0.05, 0]} material={i >= 4 ? service : lamp}>
            <boxGeometry args={b.w > b.d ? [b.w * 0.9, 0.03, 0.18] : [0.18, 0.03, b.d * 0.9]} />
          </mesh>
        </group>
      ))}
    </>
  );
}

function Props() {
  const quality = useSettings((st) => st.quality);
  const mat = useMemo(() => pbrMaterial('metal', quality, { color: '#6a7590', metalness: 0.8, roughness: 1 }), [quality]);
  const geos = useMemo(() => PROPS.map(([x, z, w, d, h]) => bevelBox(w, h, d, 0.08, { x, y: h / 2, z }, 2)), []);
  return (
    <>
      {PROPS.map(([x, z, w, d, h], i) => (
        <group key={i} position={[x, h / 2, z]}>
          <CuboidCollider args={[w / 2, h / 2, d / 2]} />
          <mesh material={mat} castShadow receiveShadow geometry={geos[i]} />
          <mesh position={[0, h / 2 + 0.01, 0]}>
            <boxGeometry args={[w * 0.7, 0.03, d * 0.7]} />
            <meshBasicMaterial color={i === 4 ? '#00f0ff' : hash(i) > 0.5 ? '#00f0ff' : '#ff9d00'} toneMapped={false} transparent opacity={0.8} />
          </mesh>
        </group>
      ))}
    </>
  );
}

// ---------------------------------------------------------------- sas de décompression

function Airlock({ side }: { side: 1 | -1 }) {
  const b = BLOCKS[side === 1 ? 9 : 10];
  const outerX = b.x + (side * b.w) / 2;
  const [open, setOpen] = useState(false);
  const door = useRef<THREE.Mesh>(null);
  const alarm = useRef<THREE.PointLight>(null);
  const beacon = useRef<THREE.MeshBasicMaterial>(null);
  const fxT = useRef(0);

  useFrame(({ clock }, delta) => {
    const ph = airlockPhase(matchRules.elapsed());
    const venting = ph.state === 'vent';
    if (venting !== open) setOpen(venting);
    const flash = ph.state !== 'safe' && Math.sin(clock.elapsedTime * 10) > 0;
    if (alarm.current) alarm.current.intensity = ph.state === 'safe' ? 4 : flash ? 40 : 6;
    if (alarm.current) alarm.current.color.set(ph.state === 'safe' ? '#ff9d00' : '#ff1030');
    beacon.current?.color.set(ph.state === 'safe' ? '#ff9d00' : flash ? '#ff1030' : '#400008');
    if (door.current) door.current.position.y = THREE.MathUtils.lerp(door.current.position.y, venting ? 6.5 : 2, 0.12);

    const local = entities.get(LOCAL_ID);
    const near = !!local && local.alive && Math.abs(local.position.x - b.x) < 14 && Math.abs(local.position.z - b.z) < 10;
    const text = ph.state === 'vent' ? 'DÉPRESSURISATION DU SAS !' : ph.state === 'warn' ? `Cycle du sas dans ${Math.ceil(ph.left)} s — évacuez` : null;
    setHazard(`airlock${side}`, near ? text : null);

    if (!venting || simulationFrozen()) return;
    const dt = Math.min(delta, 0.05);
    fxT.current -= dt;
    if (fxT.current <= 0) {
      fxT.current = 0.08;
      fx.sparks(new THREE.Vector3(outerX - side * 1.5, 1 + Math.random() * 2, (Math.random() - 0.5) * 6), '#d6f4ff', 6, 12);
    }
    // aspiration vers l'espace + dégâts (chaque machine gère ses propres entités)
    entities.forEach((e) => {
      if (!e.alive || e.isRemote) return;
      const inside = Math.abs(e.position.z - b.z) < b.d / 2 + 0.5 && (side === 1 ? e.position.x > b.x - b.w / 2 - 3 : e.position.x < b.x + b.w / 2 + 3);
      if (!inside) return;
      e.applyImpulse?.(new THREE.Vector3(side * 34 * dt, 0.6 * dt, -Math.sign(e.position.z - b.z) * 2 * dt));
      applyDamage(e, 18 * dt, { attackerId: null, cause: 'zone', ignoresShield: true });
    });
  });

  return (
    <group>
      {!open && (
        <RigidBody type="fixed" colliders={false} position={[outerX, 2, b.z]}>
          <CuboidCollider args={[0.2, 2, b.d / 2]} />
        </RigidBody>
      )}
      <mesh ref={door} position={[outerX, 2, b.z]}>
        <boxGeometry args={[0.3, 4, b.d]} />
        <meshStandardMaterial color="#59617a" metalness={0.8} roughness={0.3} />
      </mesh>
      {/* bandes de danger au sol */}
      {[0, 1, 2, 3, 4, 5].map((k) => (
        <mesh key={k} position={[b.x - b.w / 2 + 0.7 + k * 1.3, 0.02, b.z]} rotation={[-Math.PI / 2, 0, Math.PI / 4]}>
          <planeGeometry args={[0.4, b.d * 1.2]} />
          <meshBasicMaterial color="#ffb000" transparent opacity={0.5} />
        </mesh>
      ))}
      <mesh position={[b.x, 3.9, b.z]}>
        <cylinderGeometry args={[0.25, 0.25, 0.2, 12]} />
        <meshBasicMaterial ref={beacon} color="#ff9d00" toneMapped={false} />
      </mesh>
      <pointLight ref={alarm} position={[b.x, 3, b.z]} color="#ff9d00" intensity={4} distance={14} />
    </group>
  );
}

// ---------------------------------------------------------------- espace

function Planet() {
  const ref = useRef<THREE.Group>(null);
  const tex = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 256;
    const g = c.getContext('2d')!;
    const grad = g.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, '#1b3d7a'); grad.addColorStop(0.5, '#2d7bb8'); grad.addColorStop(1, '#122a55');
    g.fillStyle = grad; g.fillRect(0, 0, 512, 256);
    for (let i = 0; i < 60; i++) {
      g.fillStyle = `rgba(255,255,255,${0.15 + hash(i) * 0.35})`;
      g.beginPath();
      g.ellipse(hash(i, 1) * 512, hash(i, 2) * 256, 20 + hash(i, 3) * 70, 4 + hash(i, 4) * 10, 0, 0, Math.PI * 2);
      g.fill();
    }
    for (let i = 0; i < 14; i++) {
      g.fillStyle = 'rgba(60,140,80,0.55)';
      g.beginPath(); g.arc(hash(i, 7) * 512, 60 + hash(i, 8) * 140, 10 + hash(i, 9) * 30, 0, Math.PI * 2); g.fill();
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, []);
  useFrame((_, dt) => { if (ref.current) ref.current.rotation.y += dt * 0.01; });
  return (
    <group position={[120, -40, -420]}>
      <group ref={ref}>
        <mesh><sphereGeometry args={[170, 48, 32]} /><meshStandardMaterial map={tex} emissive="#0a2244" emissiveIntensity={0.6} roughness={0.9} /></mesh>
      </group>
      <mesh scale={1.06}><sphereGeometry args={[170, 48, 32]} /><meshBasicMaterial color="#5ab8ff" transparent opacity={0.12} side={THREE.BackSide} depthWrite={false} /></mesh>
    </group>
  );
}

function Stars({ count }: { count: number }) {
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const u = hash(i, 1) * 2 - 1;
      const th = hash(i, 2) * Math.PI * 2;
      const r = 500;
      const s = Math.sqrt(1 - u * u);
      pos.set([r * s * Math.cos(th), r * u, r * s * Math.sin(th)], i * 3);
    }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    return g;
  }, [count]);
  return (
    <points geometry={geo}>
      <pointsMaterial color="#ffffff" size={1.6} sizeAttenuation={false} fog={false} />
    </points>
  );
}

/** Coque extérieure visible depuis les baies : poutres et panneaux solaires. */
function Exterior() {
  return (
    <group>
      {[-1, 1].map((s) => (
        <group key={s} position={[s * 70, 4, -10]}>
          <mesh><boxGeometry args={[40, 0.3, 14]} /><meshStandardMaterial color="#1a2a6c" metalness={0.9} roughness={0.2} emissive="#0b1640" /></mesh>
          <mesh position={[-s * 16, 0, 0]}><boxGeometry args={[12, 0.6, 0.6]} /><meshStandardMaterial color="#555" /></mesh>
        </group>
      ))}
      <mesh position={[0, -6, 0]}><boxGeometry args={[100, 4, 8]} /><meshStandardMaterial color="#20242f" metalness={0.8} /></mesh>
      <mesh position={[0, -6, 0]}><boxGeometry args={[8, 4, 80]} /><meshStandardMaterial color="#20242f" metalness={0.8} /></mesh>
    </group>
  );
}

export default function Kepler({ quality }: { quality: Quality }) {
  const floorMat = useMemo(() => pbrMaterial('plate', quality, { color: '#a9b2c6', metalness: 0.75, roughness: 1, envMapIntensity: 1.2 }), [quality]);
  return (
    <>
      <color attach="background" args={[KEPLER_LAYOUT.background]} />
      <fogExp2 attach="fog" args={[KEPLER_LAYOUT.fog.color, KEPLER_LAYOUT.fog.density]} />
      <ambientLight intensity={0.55} color="#9fb4ff" />
      <hemisphereLight args={['#bcd4ff', '#1a1020', 0.4]} />
      <directionalLight position={[120, 40, -300]} intensity={0.9} color="#cfe4ff" />
      {BLOCKS.slice(0, quality === 'low' ? 1 : 5).map((b, i) => (
        <pointLight key={i} position={[b.x, ROOM_H - 1, b.z]} color={i === 0 ? '#e6f6ff' : new THREE.Color(b.accent).lerp(new THREE.Color('#e9f3ff'), 0.6)} intensity={50} distance={22} decay={2} />
      ))}
      <RigidBody type="fixed" colliders={false} friction={0.2}>
        <Blocks blocks={BLOCKS} material={floorMat} castShadow={false} radius={0.08} tile={3} />
        <Walls quality={quality} />
        <Props />
      </RigidBody>
      <Ceilings />
      <Airlock side={1} />
      <Airlock side={-1} />
      <Planet />
      <Exterior />
      <Stars count={quality === 'low' ? 800 : 2000} />
      {quality !== 'low' && <Motes count={quality === 'high' ? 700 : 350} color="#cfe8ff" size={0.035} box={26} drift={0.4} />}
    </>
  );
}
