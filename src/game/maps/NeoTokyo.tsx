'use client';
import { useFrame } from '@react-three/fiber';
import { CuboidCollider, CylinderCollider, RigidBody } from '@react-three/rapier';
import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { Quality } from '@/store/settings';
import { useSettings } from '@/store/settings';
import { pbrMaterial } from '../pbr';
import { rbox } from '../shapes';
import { SkyDome, type SkyParams } from '../SkyDome';
import { RainSplashes } from '../Atmosphere';
import { helipadTexture, neonSignTexture } from '../textures';
import { facadeMaterial } from '../facade';

/** Ciel de nuit : smog bas éclairé par la ville (magenta), nuages qui défilent. */
const TOKYO_SKY: SkyParams = {
  zenith: '#030208', horizon: '#3a1238', ground: '#140818',
  sunDir: [120, 140, -260], sun: '#ffe6f6', sunSize: 0.9993, halo: '#7a3a8a', haloPower: 20,
  clouds: 0.75, cloudColor: '#2a1430', cloudSpeed: 0.02, cloudScale: 2.2, stars: 0,
};
import type { MapLayout, Vec3 } from './types';
import { RAMP_OVERLAP, neonTube } from './kit';

// =====================================================================
//  NÉO-TOKYO 2187 — Toits d'une mégalopole de nuit sous la pluie
// =====================================================================

interface Roof { x: number; z: number; w: number; d: number; top: number; accent: string; helipad?: boolean }

const ROOFS: Roof[] = [
  { x: 0, z: 0, w: 22, d: 22, top: 0, accent: '#00f0ff', helipad: true }, // 0 centre
  { x: -34, z: -6, w: 18, d: 26, top: 3, accent: '#ff2bd6' },             // 1 ouest
  { x: 32, z: 4, w: 20, d: 18, top: 2, accent: '#b6ff00' },               // 2 est
  { x: -8, z: -36, w: 24, d: 16, top: 5, accent: '#7c5cff' },             // 3 nord
  { x: 10, z: 34, w: 18, d: 20, top: -2, accent: '#ff9d00' },             // 4 sud
  { x: -30, z: 30, w: 16, d: 16, top: 1, accent: '#00f0ff' },             // 5 sud-ouest
  { x: 34, z: -30, w: 16, d: 18, top: 4, accent: '#ff2bd6' },             // 6 nord-est
];

/** Passerelles [toitA, toitB] */
const BRIDGES: [number, number][] = [[0, 1], [0, 2], [0, 3], [0, 4], [1, 5], [4, 5], [2, 6], [3, 6], [1, 3]];

type PropType = 'ac' | 'tank' | 'crate' | 'billboard' | 'vent';
/** Props en coordonnées locales au toit [type, x, z, rotationY] */
const PROPS: [number, PropType, number, number, number][] = [
  [0, 'crate', -6, -6, 0], [0, 'crate', 6, 6, 0.4], [0, 'ac', -7, 6, 0], [0, 'ac', 7, -6, 0], [0, 'vent', 0, -8.5, 0],
  [1, 'tank', -4, -8, 0], [1, 'ac', 3, 0, 0], [1, 'billboard', -6, 4, Math.PI / 2], [1, 'crate', 4, 9, 0.2],
  [2, 'ac', -4, -4, 0], [2, 'ac', -4, 0, 0], [2, 'tank', 5, 4, 0], [2, 'crate', 2, -5, 0.6],
  [3, 'billboard', 0, -5, 0], [3, 'crate', -7, 3, 0], [3, 'crate', 8, 2, 0.3], [3, 'vent', -3, 3, 0],
  [4, 'tank', -4, 5, 0], [4, 'ac', 4, 4, 0], [4, 'crate', 0, 0, 0.8],
  [5, 'ac', -3, -3, 0], [5, 'crate', 3, 3, 0],
  [6, 'tank', 3, -4, 0], [6, 'crate', -3, 3, 0.5], [6, 'vent', 4, 4, 0],
];

const SIGNS = ['ネオン', 'NEXUS', '電脳', '2187', 'RAMEN', 'サイバー', '未来', 'KEPLER', '夜'];
const SIGN_COLORS = ['#ff2bd6', '#00f0ff', '#b6ff00', '#ff9d00', '#7c5cff'];

const r = (i: number, j = 0) => {
  const x = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
  return x - Math.floor(x);
};

/** Graphe de nav : un nœud par toit + 2 nœuds par passerelle (une extrémité de chaque côté). */
function buildNav(): MapLayout['nav'] {
  const nodes: Vec3[] = ROOFS.map((r) => [r.x, r.top, r.z]);
  const edges: [number, number][] = [];
  BRIDGES.forEach(([a, b]) => {
    const g = bridgeGeometry(ROOFS[a], ROOFS[b]);
    const ia = nodes.push([g.p1.x, ROOFS[a].top, g.p1.z]) - 1;
    const ib = nodes.push([g.p2.x, ROOFS[b].top, g.p2.z]) - 1;
    edges.push([a, ia], [ia, ib], [ib, b]);
  });
  return { nodes, edges };
}

/** Éclairage public au sodium, mélangé aux néons pour des teintes moins saturées. */
const SODIUM = new THREE.Color('#ffcf9a');

export const NEO_TOKYO_LAYOUT: MapLayout = {
  id: 'neo_tokyo',
  spawns: [
    [-3, 1, 3], [3, 1, -3], [-38, 4, -14], [-30, 4, 4], [36, 3, 8], [-12, 6, -38], [12, -1, 38], [-30, 2, 30], [34, 5, -32],
  ],
  pickups: [
    { type: 'health', pos: [-34, 3, 2] }, { type: 'health', pos: [34, 4, -26] }, { type: 'health', pos: [8, -2, 30] },
    { type: 'ammo', pos: [30, 2, 0] }, { type: 'ammo', pos: [-28, 1, 28] }, { type: 'ammo', pos: [-14, 5, -34] },
    { type: 'damage', pos: [0, 0, 0] },
  ],
  killY: -22,
  bounds: 55,
  fog: { color: '#1a0b2e', density: 0.014 },
  background: '#08040f',
  get nav() { return (navCache ??= buildNav()); },
  minimap: {
    rects: ROOFS.map((r) => ({ x: r.x, z: r.z, w: r.w, d: r.d, color: r.accent })),
    lines: BRIDGES.map(([a, b]) => [ROOFS[a].x, ROOFS[a].z, ROOFS[b].x, ROOFS[b].z] as [number, number, number, number]),
  },
  objectives: {
    teamSpawns: {
      red: [[-38, 4, -14], [-30, 4, 4], [-36, 4, 8], [-30, 2, 30], [-26, 2, 26]],
      cyan: [[36, 3, 8], [28, 3, 10], [40, 3, 0], [34, 5, -32], [30, 5, -26]],
    },
    cores: { red: [-36, 3, -7], cyan: [38, 2, -2] },
    zones: [[-8, 5, -36], [0, 0, 0], [10, -2, 34]],
    ring: { center: [0, 0], start: 60, end: 9 },
  },
};
let navCache: MapLayout['nav'] | null = null;

// ---------------------------------------------------------------------

function bridgeGeometry(a: Roof, b: Roof) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len = Math.hypot(dx, dz);
  const ux = dx / len;
  const uz = dz / len;
  const edge = (roof: Roof, sx: number, sz: number) => Math.min(roof.w / 2 / Math.max(Math.abs(sx), 1e-4), roof.d / 2 / Math.max(Math.abs(sz), 1e-4));
  // Les passerelles s'arrêtent au bord des toits (léger recouvrement) au lieu de s'y enfoncer.
  const ta = edge(a, ux, uz) - RAMP_OVERLAP;
  const tb = edge(b, -ux, -uz) - RAMP_OVERLAP;
  const p1 = new THREE.Vector3(a.x + ux * ta, a.top + 0.02, a.z + uz * ta);
  const p2 = new THREE.Vector3(b.x - ux * tb, b.top + 0.02, b.z - uz * tb);
  const dir = p2.clone().sub(p1);
  const length = dir.length();
  const horiz = Math.hypot(dir.x, dir.z);
  const euler = new THREE.Euler(-Math.atan2(dir.y, horiz), Math.atan2(dir.x, dir.z), 0, 'YXZ');
  const quat = new THREE.Quaternion().setFromEuler(euler);
  // centre de la dalle : 0.15 sous la surface (épaisseur 0.3)
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(quat);
  const mid = p1.clone().add(p2).multiplyScalar(0.5).addScaledVector(up, -0.15);
  return { mid, quat, euler, length, p1, p2 };
}

function Buildings({ quality }: { quality: Quality }) {
  const ledgeMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#2a2d40', metalness: 0.8, roughness: 0.35 }), []);
  const helipad = useMemo(() => helipadTexture(), []);
  const materials = useMemo(
    () =>
      ROOFS.map((roof, i) => {
        const height = roof.top + 80;
        // façade réaliste : vitrage réfléchissant, allèges, bureaux allumés (à l'échelle réelle)
        const side = facadeMaterial({ base: ['#3b4152', '#4a4038', '#2f3a40', '#40384a'][i % 4], lit: 0.3, intensity: 1.5, seed: i + 3 });
        // toit en béton détrempé : flaques brillantes (rugosité basse) qui reflètent les néons
        const roofMat = pbrMaterial('concrete', quality, { color: '#8d90a8', roughness: 1, normalScale: 1.1, repeat: [roof.w / 5, roof.d / 5], envMapIntensity: 0.6 });
        return [side, side, roofMat, side, side, side];
      }),
    [quality],
  );

  return (
    <>
      {ROOFS.map((roof, i) => {
        const h = roof.top + 80;
        return (
          <group key={i}>
            <mesh position={[roof.x, roof.top - h / 2, roof.z]} material={materials[i]} receiveShadow castShadow>
              <boxGeometry args={[roof.w, h, roof.d]} />
            </mesh>
            <CuboidCollider args={[roof.w / 2, h / 2, roof.d / 2]} position={[roof.x, roof.top - h / 2, roof.z]} />
            {/* Liserés néon sur le pourtour du toit */}
            {[
              [0, roof.d / 2, roof.w, 0.08] as const, [0, -roof.d / 2, roof.w, 0.08] as const,
            ].map(([ox, oz, lw], k) => (
              <mesh key={`h${k}`} position={[roof.x + ox, roof.top + 0.04, roof.z + oz]}>
                <boxGeometry args={[lw, 0.08, 0.12]} />
                <meshBasicMaterial color={roof.accent} toneMapped={false} />
              </mesh>
            ))}
            {[roof.w / 2, -roof.w / 2].map((ox, k) => (
              <mesh key={`v${k}`} position={[roof.x + ox, roof.top + 0.04, roof.z]}>
                <boxGeometry args={[0.12, 0.08, roof.d]} />
                <meshBasicMaterial color={roof.accent} toneMapped={false} />
              </mesh>
            ))}
            {/* corniche chanfreinée et pilastres : la tour n'est plus un simple pavé */}
            <mesh material={ledgeMat} position={[roof.x, roof.top - 0.28, roof.z]} geometry={rbox(roof.w + 0.6, 0.4, roof.d + 0.6, 0.3)} castShadow receiveShadow />
            <mesh material={ledgeMat} position={[roof.x, roof.top - 2.6, roof.z]} geometry={rbox(roof.w + 0.35, 0.3, roof.d + 0.35, 0.3)} />
            {[[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([sx, sz], k) => (
              <mesh key={`c${k}`} material={ledgeMat} position={[roof.x + sx * (roof.w / 2), roof.top - 40.5, roof.z + sz * (roof.d / 2)]} geometry={rbox(0.9, 80, 0.9, 0.3)} />
            ))}
            {/* Bandeau lumineux sous le toit */}
            <mesh position={[roof.x, roof.top - 1.2, roof.z]}>
              <boxGeometry args={[roof.w + 0.2, 0.25, roof.d + 0.2]} />
              <primitive object={neonTube(roof.accent, 1.6)} attach="material" />
            </mesh>
            {roof.helipad && (
              <group position={[roof.x, roof.top + 0.02, roof.z]}>
                <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
                  <planeGeometry args={[10, 10]} />
                  <meshStandardMaterial map={helipad} transparent roughness={0.55} metalness={0} depthWrite={false} polygonOffset polygonOffsetFactor={-2} />
                </mesh>
                {/* balises de périmètre vertes encastrées */}
                {Array.from({ length: 16 }, (_, k) => {
                  const a = (k / 16) * Math.PI * 2;
                  return (
                    <mesh key={k} position={[Math.cos(a) * 5.15, 0.03, Math.sin(a) * 5.15]} material={neonTube('#5dff8a', 3)}>
                      <cylinderGeometry args={[0.09, 0.11, 0.06, 10]} />
                    </mesh>
                  );
                })}
              </group>
            )}
            {/* Enseignes verticales sur la façade */}
            <BuildingSigns roof={roof} index={i} />
          </group>
        );
      })}
    </>
  );
}

function BuildingSigns({ roof, index }: { roof: Roof; index: number }) {
  const signs = useMemo(() => {
    return [0, 1].map((k) => {
      const text = SIGNS[(index * 2 + k) % SIGNS.length];
      const color = SIGN_COLORS[(index + k) % SIGN_COLORS.length];
      const vertical = k === 0;
      const tex = neonSignTexture(text, color, vertical);
      const face = (index + k) % 4;
      const along = (r(index, k) - 0.5) * 0.6;
      let pos: Vec3;
      let rotY = 0;
      if (face === 0) { pos = [roof.x + along * roof.w, roof.top - 6, roof.z + roof.d / 2 + 0.3]; rotY = 0; }
      else if (face === 1) { pos = [roof.x + along * roof.w, roof.top - 6, roof.z - roof.d / 2 - 0.3]; rotY = Math.PI; }
      else if (face === 2) { pos = [roof.x + roof.w / 2 + 0.3, roof.top - 6, roof.z + along * roof.d]; rotY = Math.PI / 2; }
      else { pos = [roof.x - roof.w / 2 - 0.3, roof.top - 6, roof.z + along * roof.d]; rotY = -Math.PI / 2; }
      const aspect = tex.image.width / tex.image.height;
      const size: [number, number] = vertical ? [2.2, 2.2 / aspect] : [6, 6 / aspect];
      return { tex, pos, rotY, size, color, key: k };
    });
  }, [roof, index]);
  return (
    <>
      {signs.map((s) => (
        <mesh key={s.key} position={s.pos} rotation={[0, s.rotY, 0]}>
          <planeGeometry args={s.size} />
          <meshBasicMaterial map={s.tex} transparent toneMapped={false} color={new THREE.Color(s.color).multiplyScalar(1.6)} side={THREE.DoubleSide} />
        </mesh>
      ))}
    </>
  );
}

function Bridges() {
  const bridges = useMemo(() => BRIDGES.map(([a, b]) => ({ ...bridgeGeometry(ROOFS[a], ROOFS[b]), color: ROOFS[a].accent })), []);
  const quality = useSettings((st) => st.quality);
  const deck = useMemo(() => pbrMaterial('plate', quality, { color: '#4a5070', metalness: 0.85, roughness: 1, repeat: [1, 6] }), [quality]);
  return (
    <>
      {bridges.map((br, i) => (
        <group key={i}>
          <group position={br.mid} quaternion={br.quat}>
            <mesh material={deck} receiveShadow castShadow geometry={rbox(3, 0.3, br.length, 0.25)} />
            {/* bords néon + rambardes basses (visuelles : on peut tomber) */}
            {[-1.5, 1.5].map((x) => (
              <group key={x}>
                <mesh position={[x, 0.16, 0]}>
                  <boxGeometry args={[0.06, 0.04, br.length]} />
                  <meshBasicMaterial color={br.color} toneMapped={false} />
                </mesh>
                <mesh position={[x, 0.75, 0]} rotation={[Math.PI / 2, 0, 0]}>
                  <cylinderGeometry args={[0.03, 0.03, br.length, 8]} />
                  <meshStandardMaterial color="#3a3f5c" metalness={0.9} roughness={0.2} />
                </mesh>
                {Array.from({ length: Math.max(2, Math.floor(br.length / 2.5)) }, (_, k) => (
                  <mesh key={k} position={[x, 0.45, -br.length / 2 + 0.6 + (k * (br.length - 1.2)) / Math.max(1, Math.floor(br.length / 2.5) - 1)]}>
                    <cylinderGeometry args={[0.025, 0.025, 0.6, 6]} />
                    <meshStandardMaterial color="#3a3f5c" metalness={0.9} roughness={0.2} />
                  </mesh>
                ))}
              </group>
            ))}
            {/* poutre sous la passerelle : s'arrête 1,5 m avant les façades */}
            <mesh position={[0, -0.6, 0]}>
              <boxGeometry args={[0.4, 0.9, Math.max(1, br.length - 3)]} />
              <meshStandardMaterial color="#111421" metalness={0.7} roughness={0.5} />
            </mesh>
          </group>
          <CuboidCollider args={[1.5, 0.15, br.length / 2]} position={br.mid.toArray()} quaternion={br.quat} />
        </group>
      ))}
    </>
  );
}

function Props() {
  const mats = useMemo(() => ({
    metal: pbrMaterial('metal', useSettings.getState().quality, { color: '#5a6080', metalness: 0.8, roughness: 1 }),
    dark: new THREE.MeshStandardMaterial({ color: '#141725', metalness: 0.6, roughness: 0.6 }),
    crate: pbrMaterial('metal', useSettings.getState().quality, { color: '#6a4a8a', metalness: 0.5, roughness: 1 }),
  }), []);

  return (
    <>
      {PROPS.map(([ri, type, lx, lz, rot], i) => {
        const roof = ROOFS[ri];
        const x = roof.x + lx;
        const z = roof.z + lz;
        const y = roof.top;
        const accent = SIGN_COLORS[i % SIGN_COLORS.length];
        switch (type) {
          case 'crate':
            return (
              <group key={i} position={[x, y, z]} rotation={[0, rot, 0]}>
                <mesh material={mats.crate} position={[0, 0.6, 0]} castShadow receiveShadow geometry={rbox(2.2, 1.2, 1.4, 0.06)} />
                {[-0.75, 0, 0.75].map((px) => <mesh key={px} material={mats.dark} position={[px, 0.6, 0]} geometry={rbox(0.12, 1.24, 1.44, 0.3)} />)}
                <mesh position={[0, 1.21, 0]}><boxGeometry args={[2.2, 0.02, 0.1]} /><meshBasicMaterial color={accent} toneMapped={false} /></mesh>
                <CuboidCollider args={[1.1, 0.6, 0.7]} position={[0, 0.6, 0]} />
              </group>
            );
          case 'ac':
            return (
              <group key={i} position={[x, y, z]} rotation={[0, rot, 0]}>
                <mesh material={mats.metal} position={[0, 0.8, 0]} castShadow receiveShadow geometry={rbox(2.6, 1.6, 2, 0.06)} />
                {Array.from({ length: 9 }, (_, k) => <mesh key={k} material={mats.dark} position={[-1.1 + k * 0.275, 0.75, 1.01]} geometry={rbox(0.05, 1.1, 0.06, 0.3)} />)}
                <mesh material={mats.dark} position={[0, 1.66, 0]} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[0.72, 0.06, 8, 24]} /></mesh>
                <mesh material={mats.dark} position={[0, 1.61, 0]} rotation={[-Math.PI / 2, 0, 0]}><circleGeometry args={[0.7, 16]} /></mesh>
                <CuboidCollider args={[1.3, 0.8, 1]} position={[0, 0.8, 0]} />
              </group>
            );
          case 'vent':
            return (
              <group key={i} position={[x, y, z]}>
                <mesh material={mats.metal} position={[0, 0.5, 0]} castShadow><cylinderGeometry args={[0.5, 0.6, 1, 10]} /></mesh>
                <mesh position={[0, 1.02, 0]}><cylinderGeometry args={[0.45, 0.45, 0.04, 10]} /><meshBasicMaterial color={accent} toneMapped={false} /></mesh>
                <CylinderCollider args={[0.5, 0.6]} position={[0, 0.5, 0]} />
              </group>
            );
          case 'tank':
            return (
              <group key={i} position={[x, y, z]}>
                {[[-0.9, -0.9], [0.9, -0.9], [-0.9, 0.9], [0.9, 0.9]].map(([px, pz], k) => (
                  <mesh key={k} material={mats.dark} position={[px, 1, pz]}><boxGeometry args={[0.2, 2, 0.2]} /></mesh>
                ))}
                <mesh material={mats.metal} position={[0, 3, 0]} castShadow><cylinderGeometry args={[1.5, 1.5, 2.2, 14]} /></mesh>
                <mesh position={[0, 3, 0]}><cylinderGeometry args={[1.52, 1.52, 0.08, 14]} /><meshBasicMaterial color={accent} toneMapped={false} /></mesh>
                <CuboidCollider args={[1.1, 1, 1.1]} position={[0, 1, 0]} />
                <CylinderCollider args={[1.1, 1.5]} position={[0, 3, 0]} />
              </group>
            );
          case 'billboard': {
            const tex = neonSignTexture(SIGNS[i % SIGNS.length], accent);
            return (
              <group key={i} position={[x, y, z]} rotation={[0, rot, 0]}>
                {[-2.6, 2.6].map((px) => (
                  <mesh key={px} material={mats.dark} position={[px, 2, 0]} castShadow><boxGeometry args={[0.3, 4, 0.3]} /></mesh>
                ))}
                <mesh material={mats.dark} position={[0, 4.2, -0.06]} castShadow><boxGeometry args={[6, 2.4, 0.1]} /></mesh>
                <mesh position={[0, 4.2, 0.01]}>
                  <planeGeometry args={[5.8, 2.2]} />
                  <meshBasicMaterial map={tex} transparent toneMapped={false} color={new THREE.Color(accent).multiplyScalar(1.5)} />
                </mesh>
                <mesh position={[0, 4.2, -0.12]} rotation={[0, Math.PI, 0]}>
                  <planeGeometry args={[5.8, 2.2]} />
                  <meshBasicMaterial map={tex} transparent toneMapped={false} color={new THREE.Color(accent).multiplyScalar(1.5)} />
                </mesh>
                <CuboidCollider args={[0.15, 2, 0.15]} position={[-2.6, 2, 0]} />
                <CuboidCollider args={[0.15, 2, 0.15]} position={[2.6, 2, 0]} />
                <CuboidCollider args={[3, 1.2, 0.1]} position={[0, 4.2, -0.06]} />
              </group>
            );
          }
        }
      })}
    </>
  );
}

/** Ville lointaine instanciée (aucune collision). */
function DistantCity({ count }: { count: number }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const crowns = useRef<THREE.InstancedMesh>(null);
  const beacons = useRef<THREE.InstancedMesh>(null);
  const mat = useMemo(() => facadeMaterial({ base: '#2e3240', lit: 0.34, intensity: 1.8, seed: 42 }), []);
  const crownMat = useMemo(() => facadeMaterial({ base: '#262a36', lit: 0.2, intensity: 1.4, seed: 77 }), []);
  const beaconMat = useMemo(() => new THREE.MeshBasicMaterial({ color: '#ff2a2a', toneMapped: false }), []);
  useLayoutEffect(() => {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    for (let i = 0; i < count; i++) {
      const a = r(i, 1) * Math.PI * 2;
      const dist = 70 + r(i, 2) * 170;
      const top = -30 + Math.pow(r(i, 3), 1.6) * 110;
      const h = top + 120;
      const w = 6 + r(i, 4) * 14;
      const d = w * (0.6 + r(i, 6));
      const x = Math.cos(a) * dist, z = Math.sin(a) * dist;
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.round(r(i, 5) * 4) * (Math.PI / 2) + (r(i, 8) < 0.3 ? 0.4 : 0));
      m.compose(new THREE.Vector3(x, top - h / 2, z), q, new THREE.Vector3(w, h, d));
      ref.current!.setMatrixAt(i, m);
      // couronnement en retrait (silhouette moins cubique) + feu d'obstacle aérien
      const ch = 4 + r(i, 7) * 14;
      const k = 0.55 + r(i, 9) * 0.25;
      m.compose(new THREE.Vector3(x, top + ch / 2, z), q, new THREE.Vector3(w * k, ch, d * k));
      crowns.current!.setMatrixAt(i, m);
      m.compose(new THREE.Vector3(x, top + ch + 1.5, z), q, new THREE.Vector3(0.5, 3, 0.5));
      beacons.current!.setMatrixAt(i, m);
    }
    ref.current!.instanceMatrix.needsUpdate = true;
    crowns.current!.instanceMatrix.needsUpdate = true;
    beacons.current!.instanceMatrix.needsUpdate = true;
  }, [count]);
  useFrame(({ clock }) => { beaconMat.color.setRGB(Math.sin(clock.elapsedTime * 2.5) > 0.3 ? 2 : 0.15, 0.05, 0.05); });
  return (
    <>
      <instancedMesh ref={ref} args={[undefined, undefined, count]} material={mat} frustumCulled={false}><boxGeometry /></instancedMesh>
      <instancedMesh ref={crowns} args={[undefined, undefined, count]} material={crownMat} frustumCulled={false}><boxGeometry /></instancedMesh>
      <instancedMesh ref={beacons} args={[undefined, undefined, count]} material={beaconMat} frustumCulled={false}><boxGeometry /></instancedMesh>
    </>
  );
}

/** Trafic aérien : véhicules instanciés sur des orbites autour de l'arène. */
function FlyingTraffic({ count }: { count: number }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const lanes = useMemo(
    () => Array.from({ length: count }, (_, i) => ({
      radius: 65 + r(i, 7) * 80, height: 8 + r(i, 8) * 40, speed: (0.05 + r(i, 9) * 0.08) * (i % 2 ? 1 : -1), phase: r(i, 10) * Math.PI * 2,
    })),
    [count],
  );
  const color = useMemo(() => new THREE.Color(), []);
  useLayoutEffect(() => {
    lanes.forEach((_, i) => ref.current!.setColorAt(i, color.set(SIGN_COLORS[i % SIGN_COLORS.length]).multiplyScalar(3)));
    if (ref.current!.instanceColor) ref.current!.instanceColor.needsUpdate = true;
  }, [lanes, color]);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    lanes.forEach((l, i) => {
      const a = l.phase + t * l.speed;
      dummy.position.set(Math.cos(a) * l.radius, l.height, Math.sin(a) * l.radius);
      dummy.rotation.set(0, -a + (l.speed > 0 ? 0 : Math.PI), 0);
      dummy.scale.set(0.6, 0.35, 3.5);
      dummy.updateMatrix();
      ref.current!.setMatrixAt(i, dummy.matrix);
    });
    ref.current!.instanceMatrix.needsUpdate = true;
  });
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, count]} frustumCulled={false}>
      <boxGeometry />
      <meshBasicMaterial toneMapped={false} />
    </instancedMesh>
  );
}

/** Pluie : segments recyclés autour de la caméra. */
function Rain({ count }: { count: number }) {
  const ref = useRef<THREE.LineSegments>(null);
  const AREA = 50;
  const positions = useMemo(() => {
    const p = new Float32Array(count * 6);
    for (let i = 0; i < count; i++) {
      const x = (Math.random() - 0.5) * AREA;
      const y = Math.random() * 40 - 10;
      const z = (Math.random() - 0.5) * AREA;
      p.set([x, y, z, x + 0.05, y - 0.7, z + 0.02], i * 6);
    }
    return p;
  }, [count]);
  useFrame(({ camera }, dt) => {
    const geo = ref.current!.geometry;
    const a = geo.attributes.position.array as Float32Array;
    const fall = Math.min(dt, 0.05) * 32;
    for (let i = 0; i < a.length; i += 6) {
      a[i + 1] -= fall;
      a[i + 4] -= fall;
      if (a[i + 1] < -15) {
        a[i + 1] += 45;
        a[i + 4] += 45;
      }
    }
    geo.attributes.position.needsUpdate = true;
    ref.current!.position.set(camera.position.x, camera.position.y - 10, camera.position.z);
  });
  return (
    <lineSegments ref={ref} frustumCulled={false}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
      </bufferGeometry>
      <lineBasicMaterial color="#8fb8ff" transparent opacity={0.35} depthWrite={false} />
    </lineSegments>
  );
}

/** Tour-hologramme centrale avec anneaux et éclairs d'orage. */
function Skyline() {
  const towerMat = useMemo(() => facadeMaterial({ base: '#20242e', lit: 0.4, intensity: 1.8, seed: 9 }), []);
  const rings = useRef<THREE.Group>(null);
  const flash = useRef<THREE.HemisphereLight>(null);
  const next = useRef(4);
  const tex = useMemo(() => neonSignTexture('NEXUS', '#00f0ff', true), []);
  useFrame(({ clock }, dt) => {
    if (rings.current) rings.current.rotation.y += dt * 0.2;
    const t = clock.elapsedTime;
    if (flash.current) {
      if (t > next.current) {
        flash.current.intensity = 3;
        next.current = t + 6 + Math.random() * 10;
      }
      flash.current.intensity = Math.max(0.15, flash.current.intensity - dt * 6);
    }
  });
  return (
    <>
      <hemisphereLight ref={flash} args={['#8a7dff', '#0a0412', 0.15]} />
      <group position={[-60, 0, -110]}>
        <mesh position={[0, 20, 0]}>
          <boxGeometry args={[18, 200, 18]} />
          <primitive object={towerMat} attach="material" />
        </mesh>
        <mesh position={[0, 60, 9.1]}>
          <planeGeometry args={[8, 8 / (tex.image.width / tex.image.height)]} />
          <meshBasicMaterial map={tex} transparent toneMapped={false} color={new THREE.Color('#00f0ff').multiplyScalar(2)} />
        </mesh>
        <group ref={rings} position={[0, 110, 0]}>
          {[22, 28].map((rad, i) => (
            <mesh key={rad} rotation={[Math.PI / 2 + i * 0.3, 0, 0]}>
              <torusGeometry args={[rad, 0.3, 6, 80]} />
              <meshBasicMaterial color={i ? '#ff2bd6' : '#00f0ff'} toneMapped={false} />
            </mesh>
          ))}
        </group>
      </group>
      {/* Lune */}
      <mesh position={[120, 140, -260]}>
        <sphereGeometry args={[14, 24, 24]} />
        <meshBasicMaterial color="#ffd9f5" fog={false} toneMapped={false} />
      </mesh>
    </>
  );
}

export default function NeoTokyo({ quality }: { quality: Quality }) {
  const mult = quality === 'low' ? 0.4 : quality === 'medium' ? 0.7 : 1;
  const shadows = quality !== 'low';
  return (
    <>
      <color attach="background" args={[NEO_TOKYO_LAYOUT.background]} />
      <fogExp2 attach="fog" args={[NEO_TOKYO_LAYOUT.fog.color, NEO_TOKYO_LAYOUT.fog.density]} />
      {/* fond urbain : lumière diffuse neutre, la couleur vient des enseignes */}
      <ambientLight intensity={0.25} color="#6c7392" />
      <directionalLight
        position={[40, 60, 20]}
        intensity={0.6}
        color="#a9b6d8"
        castShadow={shadows}
        shadow-mapSize={[quality === 'high' ? 2048 : 1024, quality === 'high' ? 2048 : 1024]}
        shadow-camera-left={-60}
        shadow-camera-right={60}
        shadow-camera-top={60}
        shadow-camera-bottom={-60}
        shadow-camera-far={150}
        shadow-bias={-0.0005}
      />
      {ROOFS.slice(0, quality === 'low' ? 3 : 7).map((roof, i) => (
        <pointLight key={i} position={[roof.x, roof.top + 5, roof.z]} color={new THREE.Color(roof.accent).lerp(SODIUM, 0.45)} intensity={50} distance={26} decay={2} />
      ))}

      <RigidBody type="fixed" colliders={false} friction={0.2}>
        <Buildings quality={quality} />
        <Bridges />
        <Props />
      </RigidBody>

      <DistantCity count={Math.round(320 * mult)} />
      <FlyingTraffic count={Math.round(50 * mult)} />
      <Rain count={Math.round(3000 * mult)} />
      <Skyline />
      <SkyDome p={TOKYO_SKY} />
      {quality !== 'low' && <RainSplashes count={quality === 'high' ? 160 : 90} surfaces={ROOFS.map((r) => [r.x, r.z, r.w - 0.6, r.d - 0.6, r.top])} />}
    </>
  );
}
