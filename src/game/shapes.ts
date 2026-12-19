'use client';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { worldBoxUV } from './pbr';

/**
 * Formes « non cubiques » pour le décor : arêtes chanfreinées, roches érodées,
 * murs cassés, rochers. Purement visuelles : les collisions restent des boîtes.
 */

// ---------------------------------------------------------------- bruit 3D
function hash3(x: number, y: number, z: number, seed: number) {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
export function noise3(x: number, y: number, z: number, seed = 0) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  const c = (dx: number, dy: number, dz: number) => hash3(xi + dx, yi + dy, zi + dz, seed);
  return l(
    l(l(c(0, 0, 0), c(1, 0, 0), u), l(c(0, 1, 0), c(1, 1, 0), u), v),
    l(l(c(0, 0, 1), c(1, 0, 1), u), l(c(0, 1, 1), c(1, 1, 1), u), v),
    w,
  );
}
export function fbm3(x: number, y: number, z: number, oct = 4, seed = 0) {
  let s = 0, a = 0.5, n = 0, f = 1;
  for (let o = 0; o < oct; o++) { s += noise3(x * f, y * f, z * f, seed + o) * a; n += a; a *= 0.5; f *= 2; }
  return s / n;
}

const blockMatrix = (x: number, y: number, z: number, rotY: number) =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotY), new THREE.Vector3(1, 1, 1));

/** Boîte aux arêtes arrondies, UV projetées en coordonnées monde (texture à l'échelle). */
export function bevelBox(w: number, h: number, d: number, radius: number, world?: { x: number; y: number; z: number; rotY?: number }, tile = 4) {
  const r = Math.min(radius, w / 2 - 0.01, h / 2 - 0.01, d / 2 - 0.01);
  const g = new RoundedBoxGeometry(w, h, d, 2, Math.max(0.01, r));
  worldBoxUV(g, world ? blockMatrix(world.x, world.y, world.z, world.rotY ?? 0) : new THREE.Matrix4(), tile);
  return g;
}

export interface OrganicOpts {
  radius?: number;   // arrondi des arêtes
  amp?: number;      // amplitude de l'érosion des flancs
  freq?: number;     // fréquence du bruit (par mètre)
  seed?: number;
  seg?: number;      // subdivisions par mètre
  breakTop?: number; // profondeur des cassures du sommet (murs en ruine)
  keepTop?: boolean; // garder le dessus parfaitement plat (surface de marche)
  world?: { x: number; y: number; z: number; rotY?: number };
  tile?: number;
}

/**
 * Bloc « organique » : boîte subdivisée, arrondie puis érodée par du bruit.
 * Le dessus reste plat (on y marche) ; les flancs bombent un peu vers
 * l'extérieur pour que le visuel couvre toujours la boîte de collision.
 */
export function organicBox(w: number, h: number, d: number, o: OrganicOpts = {}) {
  const radius = Math.min(o.radius ?? 0.4, w / 2 - 0.05, d / 2 - 0.05, h / 2 - 0.05);
  const amp = o.amp ?? 0.35, freq = o.freq ?? 0.35, seed = o.seed ?? 1, seg = o.seg ?? 1.2;
  const sx = Math.min(48, Math.max(2, Math.round(w * seg)));
  const sy = Math.min(32, Math.max(2, Math.round(h * seg)));
  const sz = Math.min(48, Math.max(2, Math.round(d * seg)));
  let g: THREE.BufferGeometry = new THREE.BoxGeometry(w, h, d, sx, sy, sz);
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  g = mergeVertices(g, 1e-4);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const hw = w / 2, hh = h / 2, hd = d / 2;
  const inner = new THREE.Vector3(hw - radius, hh - radius, hd - radius);
  const p = new THREE.Vector3(), q = new THREE.Vector3(), n = new THREE.Vector3();
  const off = o.world ? new THREE.Vector3(o.world.x, o.world.y, o.world.z) : new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    // arrondi des arêtes
    q.set(THREE.MathUtils.clamp(p.x, -inner.x, inner.x), THREE.MathUtils.clamp(p.y, -inner.y, inner.y), THREE.MathUtils.clamp(p.z, -inner.z, inner.z));
    n.subVectors(p, q);
    if (n.lengthSq() > 1e-8) { n.normalize(); p.copy(q).addScaledVector(n, radius); }
    // érosion : poussée le long de la normale horizontale (vers l'extérieur surtout)
    const hx = n.x, hz = n.z;
    const hl = Math.hypot(hx, hz);
    const wx = p.x + off.x, wy = p.y + off.y, wz = p.z + off.z;
    if (hl > 0.2) {
      const e = fbm3(wx * freq, wy * freq * 1.6, wz * freq, 4, seed);
      const k = (e - 0.35) * amp * 2;
      // pas d'érosion sur l'arête haute si le dessus doit rester plat
      const fade = o.keepTop !== false ? THREE.MathUtils.smoothstep(hh - p.y, 0, 0.6) : 1;
      p.x += (hx / hl) * k * fade;
      p.z += (hz / hl) * k * fade;
    }
    if (o.breakTop && p.y > hh - radius - 1e-3) {
      const b = fbm3(wx * 0.7, 0, wz * 0.7, 3, seed + 9);
      p.y -= Math.max(0, b - 0.35) * o.breakTop * 2.4;
    }
    pos.setXYZ(i, p.x, p.y, p.z);
  }
  g.computeVertexNormals();
  worldBoxUV(g, o.world ? blockMatrix(o.world.x, o.world.y, o.world.z, o.world.rotY ?? 0) : new THREE.Matrix4(), o.tile ?? 4);
  return g;
}

/** Rocher : icosaèdre subdivisé et déformé (plat dessous). */
export function boulderGeometry(seed: number, detail = 3) {
  const g = new THREE.IcosahedronGeometry(1, detail);
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  const m = mergeVertices(g, 1e-4);
  const pos = m.getAttribute('position') as THREE.BufferAttribute;
  const p = new THREE.Vector3();
  const sq = 0.72 + (seed % 5) * 0.07;
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    const big = fbm3(p.x * 1.3 + seed, p.y * 1.3, p.z * 1.3, 4, seed);
    const r = 0.7 + big * 0.6;
    // facettes : quantification douce pour un aspect de roche fracturée
    const facet = Math.round(r * 6) / 6;
    p.multiplyScalar(THREE.MathUtils.lerp(r, facet, 0.45));
    p.y *= sq;
    if (p.y < -0.35) p.y = -0.35 + (p.y + 0.35) * 0.3;
    pos.setXYZ(i, p.x, p.y, p.z);
  }
  m.computeVertexNormals();
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) { uv[i * 2] = pos.getX(i) * 0.5 + pos.getZ(i) * 0.3; uv[i * 2 + 1] = pos.getY(i) * 0.5; }
  m.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return m;
}

/** Tuyau le long d'un chemin polyligne (coudes arrondis). */
export function pipeGeometry(points: [number, number, number][], radius: number, radial = 10) {
  const curve = new THREE.CurvePath<THREE.Vector3>();
  const v = points.map((p) => new THREE.Vector3(...p));
  for (let i = 0; i < v.length - 1; i++) curve.add(new THREE.LineCurve3(v[i], v[i + 1]));
  const len = curve.getLength();
  return new THREE.TubeGeometry(curve as unknown as THREE.Curve<THREE.Vector3>, Math.max(4, Math.round(len / 1.5)), radius, radial, false);
}

// ---------------------------------------------------------------- boîtes arrondies partagées
const rboxCache = new Map<string, THREE.BufferGeometry>();
/** Boîte arrondie mise en cache (arêtes ~22 % de la plus petite dimension). */
export function rbox(w: number, h: number, d: number, k = 0.22) {
  const key = `${w.toFixed(4)}|${h.toFixed(4)}|${d.toFixed(4)}|${k}`;
  let g = rboxCache.get(key);
  if (!g) {
    const r = Math.max(0.001, Math.min(w, h, d) * k);
    g = new RoundedBoxGeometry(w, h, d, 2, r);
    rboxCache.set(key, g);
  }
  return g;
}

// ---------------------------------------------------------------- profils extrudés (armes)
const profileCache = new Map<string, THREE.BufferGeometry>();
/**
 * Pièce sculptée à partir d'une silhouette de profil (points [z, y], vue de côté),
 * extrudée sur la largeur avec un chanfrein : crosses, carcasses, garde-mains.
 */
export function profileBody(points: [number, number][], width: number, bevel = 0.006) {
  const key = JSON.stringify(points) + width + bevel;
  let g = profileCache.get(key);
  if (g) return g;
  const shape = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y)));
  const depth = Math.max(0.001, width - bevel * 2);
  g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 6 });
  g.rotateY(-Math.PI / 2);
  g.translate(depth / 2, 0, 0);
  g.computeVertexNormals();
  profileCache.set(key, g);
  return g;
}

// ---------------------------------------------------------------- plaques d'armure galbées
const shellCache = new Map<string, THREE.BufferGeometry>();
/**
 * Plaque d'armure épaisse et galbée (secteur d'anneau extrudé à la verticale),
 * centrée, tournée vers +z : cuissards, jambières, avant-bras, protège-nuque.
 */
export function shellPlate(rIn: number, thick: number, arc: number, height: number, bevel = 0.006) {
  const key = [rIn, thick, arc, height, bevel].join('|');
  let g = shellCache.get(key);
  if (g) return g;
  const rOut = rIn + thick;
  const a0 = -Math.PI / 2 - arc / 2, a1 = -Math.PI / 2 + arc / 2;
  const s = new THREE.Shape();
  s.absarc(0, 0, rOut, a0, a1, false);
  s.absarc(0, 0, rIn, a1, a0, true);
  s.closePath();
  const depth = Math.max(0.001, height - bevel * 2);
  g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: Math.min(bevel, thick * 0.4), bevelSegments: 2, curveSegments: 16 });
  g.rotateX(-Math.PI / 2);
  g.translate(0, -depth / 2, 0);
  g.computeVertexNormals();
  shellCache.set(key, g);
  return g;
}
