'use client';
import { CuboidCollider } from '@react-three/rapier';
import { useEffect, useMemo } from 'react';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { useSettings } from '@/store/settings';
import { pbrMaterial, worldBoxUV } from '../pbr';
import { bevelBox, organicBox } from '../shapes';
import * as THREE from 'three';
import type { MapLayout, Vec3 } from './types';

/**
 * Boîte à outils des maps : plateformes (blocs), rampes entre blocs, graphe de
 * navigation et minimap générés automatiquement à partir des mêmes données.
 */
export interface Block {
  x: number; z: number; w: number; d: number;
  top: number;            // altitude de la surface praticable
  h?: number;             // épaisseur (par défaut 1)
  color?: string;
  accent?: string;
  /** Exclu du graphe de navigation (décor, obstacle). */
  noNav?: boolean;
  rotY?: number;
}

/** Rampe entre deux blocs séparés : [blocA, blocB, largeur], ou rampe libre entre deux points. */
export type Ramp = [number, number, number?] | FreeRamp;
export interface FreeRamp { p1: Vec3; p2: Vec3; w?: number; a: number; b: number }

const isFree = (r: Ramp): r is FreeRamp => !Array.isArray(r);

/** Extrémités d'une rampe (surface praticable). */
export function rampEnds(blocks: Block[], r: Ramp) {
  if (isFree(r)) {
    const p1 = new THREE.Vector3(...r.p1), p2 = new THREE.Vector3(...r.p2);
    // L'extrémité haute s'arrête exactement au bord de son bloc, à sa hauteur : sinon la
    // rampe, encore en pente sous la surface, laisse une marche visible au raccord.
    const [lo, hi, hb] = p1.y <= p2.y ? [p1, p2, blocks[r.b]] : [p2, p1, blocks[r.a]];
    if (hb && !hb.rotY) clipToBlockEdge(lo, hi, hb);
    return { p1, p2, a: r.a, b: r.b, w: r.w ?? 3 };
  }
  const g = rampGeometry(blocks[r[0]], blocks[r[1]]);
  return { p1: g.p1, p2: g.p2, a: r[0], b: r[1], w: r[2] ?? 3 };
}

/** Ramène `hi` sur le bord du bloc (point d'entrée du segment lo→hi), à la hauteur du bloc. */
function clipToBlockEdge(lo: THREE.Vector3, hi: THREE.Vector3, b: Block) {
  const dx = hi.x - lo.x, dz = hi.z - lo.z;
  const inside = (x: number, z: number) => Math.abs(x - b.x) <= b.w / 2 + 1e-3 && Math.abs(z - b.z) <= b.d / 2 + 1e-3;
  if (!inside(hi.x, hi.z) || inside(lo.x, lo.z)) { hi.y = b.top + 0.02; return; }
  // plus petit t où le segment entre dans le rectangle
  let t = 1;
  for (const [o, d, half, c] of [[lo.x, dx, b.w / 2, b.x], [lo.z, dz, b.d / 2, b.z]] as const) {
    if (Math.abs(d) < 1e-6) continue;
    for (const side of [-1, 1]) {
      const tt = (c + side * half - o) / d;
      if (tt > 0 && tt < t && inside(lo.x + dx * tt, lo.z + dz * tt)) t = tt;
    }
  }
  const len = Math.hypot(dx, dz);
  const back = len > 0 ? RAMP_OVERLAP / len : 0;
  t = Math.min(1, t + back);
  hi.set(lo.x + dx * t, b.top + 0.02, lo.z + dz * t);
}

/** Orientation et centre d'une dalle entre deux points. */
export function slabBetween(p1: THREE.Vector3, p2: THREE.Vector3) {
  const dir = p2.clone().sub(p1);
  const length = dir.length();
  const horiz = Math.hypot(dir.x, dir.z);
  const euler = new THREE.Euler(-Math.atan2(dir.y, horiz), Math.atan2(dir.x, dir.z), 0, 'YXZ');
  const quat = new THREE.Quaternion().setFromEuler(euler);
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(quat);
  const mid = p1.clone().add(p2).multiplyScalar(0.5).addScaledVector(up, -0.15);
  // Rallonge de la dalle : uniquement côté bas, où elle disparaît sous le sol (jamais côté haut).
  const ext = Math.abs(dir.y) > 0.05 ? 0.4 : 0;
  const lowSign = p1.y <= p2.y ? -1 : 1; // -1 : le bas est côté p1
  const along = dir.clone().normalize();
  const slabMid = mid.clone().addScaledVector(along, (lowSign * ext) / 2);
  return { mid, quat, euler, length, ext, slabMid };
}

export const hash = (i: number, j = 0) => {
  const x = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
  return x - Math.floor(x);
};

export const RAMP_OVERLAP = 0.05;

export function rampGeometry(a: Block, b: Block) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len = Math.hypot(dx, dz);
  const ux = dx / len;
  const uz = dz / len;
  const edge = (bl: Block, sx: number, sz: number) => Math.min(bl.w / 2 / Math.max(Math.abs(sx), 1e-4), bl.d / 2 / Math.max(Math.abs(sz), 1e-4));
  // Les extrémités s'arrêtent au bord des blocs (5 cm de recouvrement pour éviter une fente) :
  // une rampe ne doit jamais s'enfoncer dans une plateforme ni dépasser de sa surface.
  const ta = edge(a, ux, uz) - RAMP_OVERLAP;
  const tb = edge(b, -ux, -uz) - RAMP_OVERLAP;
  const p1 = new THREE.Vector3(a.x + ux * ta, a.top + 0.02, a.z + uz * ta);
  const p2 = new THREE.Vector3(b.x - ux * tb, b.top + 0.02, b.z - uz * tb);
  const dir = p2.clone().sub(p1);
  const length = dir.length();
  const horiz = Math.hypot(dir.x, dir.z);
  const euler = new THREE.Euler(-Math.atan2(dir.y, horiz), Math.atan2(dir.x, dir.z), 0, 'YXZ');
  const quat = new THREE.Quaternion().setFromEuler(euler);
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(quat);
  const mid = p1.clone().add(p2).multiplyScalar(0.5).addScaledVector(up, -0.15);
  return { mid, quat, euler, length, p1, p2 };
}

/**
 * Graphe de navigation : grille de nœuds (pas ~14 m) sur chaque bloc praticable,
 * reliée aux voisins, + 2 nœuds par rampe reliés au nœud le plus proche de chaque bloc.
 */
export function buildNav(blocks: Block[], ramps: Ramp[], step = 14, links: [number, number][] = [], blocked?: (x: number, z: number) => boolean): MapLayout['nav'] {
  const nodes: Vec3[] = [];
  const edges: [number, number][] = [];
  const perBlock: number[][] = [];
  blocks.forEach((b) => {
    const ids: number[] = [];
    if (!b.noNav) {
      const nx = Math.max(1, Math.round(b.w / step));
      const nz = Math.max(1, Math.round(b.d / step));
      const grid: number[][] = [];
      for (let i = 0; i < nx; i++) {
        grid[i] = [];
        for (let j = 0; j < nz; j++) {
          const x = b.x - b.w / 2 + (b.w / nx) * (i + 0.5);
          const z = b.z - b.d / 2 + (b.d / nz) * (j + 0.5);
          // nœud recouvert par un bloc plus haut ou par un obstacle : ignoré
          const covered = blocks.some((o) => o !== b && o.top > b.top && Math.abs(x - o.x) < o.w / 2 + 1 && Math.abs(z - o.z) < o.d / 2 + 1);
          if (covered || blocked?.(x, z)) { grid[i][j] = -1; continue; }
          const id = nodes.push([x, b.top, z]) - 1;
          grid[i][j] = id;
          ids.push(id);
          if (i > 0 && grid[i - 1][j] >= 0) edges.push([grid[i - 1][j], id]);
          if (j > 0 && grid[i][j - 1] >= 0) edges.push([grid[i][j - 1], id]);
        }
      }
    }
    perBlock.push(ids);
  });
  const nearestOf = (bi: number, p: THREE.Vector3) => {
    let best = -1;
    let bd = Infinity;
    for (const id of perBlock[bi]) {
      const n = nodes[id];
      const d = Math.hypot(n[0] - p.x, n[2] - p.z);
      if (d < bd) { bd = d; best = id; }
    }
    return best;
  };
  ramps.forEach((r) => {
    const { p1, p2, a, b } = rampEnds(blocks, r);
    const ia = nodes.push([p1.x, blocks[a].top, p1.z]) - 1;
    const ib = nodes.push([p2.x, blocks[b].top, p2.z]) - 1;
    edges.push([ia, ib]);
    const na = nearestOf(a, p1);
    const nb = nearestOf(b, p2);
    if (na >= 0) edges.push([na, ia]);
    if (nb >= 0) edges.push([ib, nb]);
  });
  // blocs voisins de même hauteur (couloirs, sas) : un nœud « porte » au milieu de la
  // frontière commune, relié au nœud le plus proche de chaque côté (évite de couper les coins)
  links.forEach(([a, b]) => {
    const A = blocks[a];
    const B = blocks[b];
    const alongX = Math.abs(A.x - B.x) * (A.d + B.d) > Math.abs(A.z - B.z) * (A.w + B.w);
    const overlap = (c1: number, s1: number, c2: number, s2: number) => (Math.max(c1 - s1 / 2, c2 - s2 / 2) + Math.min(c1 + s1 / 2, c2 + s2 / 2)) / 2;
    const door = alongX
      ? new THREE.Vector3(A.x + (Math.sign(B.x - A.x) * A.w) / 2, A.top, overlap(A.z, A.d, B.z, B.d))
      : new THREE.Vector3(overlap(A.x, A.w, B.x, B.w), A.top, A.z + (Math.sign(B.z - A.z) * A.d) / 2);
    const id = nodes.push([door.x, A.top, door.z]) - 1;
    const na = nearestOf(a, door);
    const nb = nearestOf(b, door);
    if (na >= 0) edges.push([na, id]);
    if (nb >= 0) edges.push([id, nb]);
  });
  return { nodes, edges };
}

export function buildMinimap(blocks: Block[], ramps: Ramp[]): MapLayout['minimap'] {
  return {
    rects: blocks.filter((b) => !b.noNav || b.w * b.d > 30).map((b) => ({ x: b.x, z: b.z, w: b.w, d: b.d, color: b.accent ?? '#64748b' })),
    lines: ramps.map((r) => {
      const { p1, p2 } = rampEnds(blocks, r);
      return [p1.x, p1.z, p2.x, p2.z] as [number, number, number, number];
    }),
  };
}

/** Blocs avec collisions, regroupés par matériau. À placer dans un <RigidBody type="fixed">. */
export type BlockStyle = 'bevel' | 'rock' | 'box';

/**
 * Blocs de décor : collision en boîte exacte, visuel aux arêtes chanfreinées
 * (« bevel ») ou érodé (« rock »), textures projetées à l'échelle du monde.
 */
/** Tube lumineux : matériau émissif qui passe par l'étalonnage (cœur blanc, bords colorés). */
const tubeCache = new Map<string, THREE.MeshBasicMaterial>();
export function neonTube(color: string, intensity = 3) {
  const k = color + intensity;
  let m = tubeCache.get(k);
  if (!m) {
    m = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity) });
    tubeCache.set(k, m);
  }
  return m;
}

export function Blocks({ blocks, material, edgeGlow = true, castShadow = true, style = 'bevel', radius = 0.18, tile = 4, hidden }: {
  blocks: Block[]; material: THREE.Material | ((b: Block, i: number) => THREE.Material); edgeGlow?: boolean; castShadow?: boolean;
  style?: BlockStyle | ((b: Block, i: number) => BlockStyle); radius?: number; tile?: number; hidden?: (b: Block, i: number) => boolean;
}) {
  const geos = useMemo(() => blocks.map((b, i) => {
    const h = b.h ?? 1;
    const st = typeof style === 'function' ? style(b, i) : style;
    const world = { x: b.x, y: b.top - h / 2, z: b.z, rotY: b.rotY ?? 0 };
    if (st === 'rock') return organicBox(b.w, h, b.d, { radius: 0.3, amp: 0.45, freq: 0.28, seed: i * 7 + 3, world, tile });
    if (st === 'box') {
      const g = new THREE.BoxGeometry(b.w, h, b.d);
      worldBoxUV(g, new THREE.Matrix4().compose(new THREE.Vector3(world.x, world.y, world.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), world.rotY), new THREE.Vector3(1, 1, 1)), tile);
      return g;
    }
    return bevelBox(b.w, h, b.d, radius, world, tile);
  }), [blocks, style, radius, tile]);
  useEffect(() => () => geos.forEach((g) => g.dispose()), [geos]);
  return (
    <>
      {blocks.map((b, i) => {
        const h = b.h ?? 1;
        const mat = typeof material === 'function' ? material(b, i) : material;
        const ins = Math.min(radius, 0.3) * 0.7;
        return (
          <group key={i} position={[b.x, b.top - h / 2, b.z]} rotation={[0, b.rotY ?? 0, 0]}>
            <CuboidCollider args={[b.w / 2, h / 2, b.d / 2]} />
            {!hidden?.(b, i) && <mesh material={mat} geometry={geos[i]} castShadow={castShadow} receiveShadow />}
            {edgeGlow && b.accent && (
              <>
                {[[0, b.d / 2 - ins], [0, -b.d / 2 + ins]].map(([x, z], k) => (
                  <mesh key={`x${k}`} position={[x, h / 2 + 0.01, z]} material={neonTube(b.accent!)}><boxGeometry args={[b.w - ins * 2, 0.03, 0.045]} /></mesh>
                ))}
                {[[b.w / 2 - ins, 0], [-b.w / 2 + ins, 0]].map(([x, z], k) => (
                  <mesh key={`z${k}`} position={[x, h / 2 + 0.01, z]} material={neonTube(b.accent!)}><boxGeometry args={[0.045, 0.03, b.d - ins * 2]} /></mesh>
                ))}
              </>
            )}
          </group>
        );
      })}
    </>
  );
}

export function Ramps({ blocks, ramps, color = '#2a2f45', accent = '#00f0ff' }: { blocks: Block[]; ramps: Ramp[]; color?: string; accent?: string }) {
  const geoms = useMemo(() => ramps.map((r) => {
    const e = rampEnds(blocks, r);
    const g = slabBetween(e.p1, e.p2);
    // positions locales (le groupe est centré sur mid)
    const slabOffset = g.slabMid.clone().sub(g.mid).applyQuaternion(g.quat.clone().invert());
    return { ...g, w: e.w, slabOffset };
  }), [blocks, ramps]);
  const quality = useSettings((st) => st.quality);
  const mat = useMemo(() => pbrMaterial('plate', quality, { color: new THREE.Color(color).multiplyScalar(1.6), metalness: 0.8, roughness: 0.9, envMapIntensity: 1.2 }), [color, quality]);
  const slabs = useMemo(() => geoms.map((g) => {
    const geo = new RoundedBoxGeometry(g.w, 0.3, g.length + g.ext, 2, 0.06);
    worldBoxUV(geo, new THREE.Matrix4(), 3);
    return geo;
  }), [geoms]);
  useEffect(() => () => slabs.forEach((x) => x.dispose()), [slabs]);
  const trim = useMemo(() => new THREE.MeshStandardMaterial({ color: '#15151c', metalness: 0.9, roughness: 0.25 }), []);
  return (
    <>
      {geoms.map((g, i) => (
        <group key={i} position={g.mid} quaternion={g.quat}>
          <CuboidCollider args={[g.w / 2, 0.15, g.length / 2]} />
          <mesh material={mat} geometry={slabs[i]} position={g.slabOffset} receiveShadow castShadow />
          {/* poutres longitudinales sous le tablier */}
          {[-1, 1].map((s) => (
            <mesh key={`b${s}`} material={trim} position={[s * (g.w / 2 - 0.35), -0.28, 0]} castShadow>
              <boxGeometry args={[0.16, 0.26, Math.max(0.5, g.length - 0.6)]} />
            </mesh>
          ))}
          {Array.from({ length: Math.max(0, Math.floor(g.length / 3) - 1) }, (_, k) => (
            <mesh key={`t${k}`} material={trim} position={[0, -0.22, -g.length / 2 + ((k + 1) * g.length) / Math.floor(g.length / 3)]}>
              <boxGeometry args={[g.w - 0.6, 0.12, 0.14]} />
            </mesh>
          ))}
          {[-1, 1].map((s) => (
            <group key={s}>
              {/* bordure métallique + liseré néon, limités à la longueur utile de la rampe */}
              <mesh material={trim} position={[(s * (g.w / 2 - 0.06)), 0.18, 0]}>
                <boxGeometry args={[0.12, 0.06, g.length - 0.1]} />
              </mesh>
              <mesh position={[(s * (g.w / 2 - 0.06)), 0.215, 0]}>
                <boxGeometry args={[0.04, 0.012, g.length - 0.1]} />
                <meshBasicMaterial color={accent} toneMapped={false} />
              </mesh>
            </group>
          ))}
        </group>
      ))}
    </>
  );
}

export function Wall({ pos, size, rotY = 0, material }: { pos: Vec3; size: Vec3; rotY?: number; material: THREE.Material }) {
  return (
    <group position={pos} rotation={[0, rotY, 0]}>
      <CuboidCollider args={[size[0] / 2, size[1] / 2, size[2] / 2]} />
      <mesh material={material} castShadow receiveShadow><boxGeometry args={size} /></mesh>
    </group>
  );
}
