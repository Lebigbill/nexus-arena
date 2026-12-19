'use client';
import * as THREE from 'three';

/**
 * Matériaux PBR procéduraux (aucun fichier externe) : pour chaque surface on calcule
 * une carte de couleur (avec occlusion intégrée), une carte de normales et une carte
 * de rugosité, toutes raccordables (bruit périodique) pour se répéter sans couture.
 *
 *  concrete : béton coulé, pores, fissures, taches d'humidité et flaques (rugosité basse)
 *  metal    : tôles rivetées, joints de panneaux, rayures, usure
 *  rock     : grès stratifié, érodé, fissuré
 *  sand     : sable de verre ondulé par le vent
 *  plate    : plaques antidérapantes de réacteur, boulons, traces de chaleur
 *
 * La couleur est quasi neutre (moyenne ~0,85) : elle est multipliée par la couleur
 * d'origine du matériau, ce qui garde la direction artistique de chaque map.
 */
export type Surface = 'concrete' | 'metal' | 'rock' | 'sand' | 'plate';

export interface PbrSet { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture }

// ---------------------------------------------------------------- bruit périodique
function makeNoise(seed: number, period: number) {
  const P = period;
  const g = new Float32Array(P * P);
  let s = seed * 9301 + 49297;
  for (let i = 0; i < P * P; i++) { s = (s * 16807) % 2147483647; g[i] = s / 2147483647; }
  return (x: number, y: number) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const at = (a: number, b: number) => g[(((b % P) + P) % P) * P + (((a % P) + P) % P)];
    const a = at(xi, yi), b = at(xi + 1, yi), c = at(xi, yi + 1), d = at(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
}

/** fbm raccordable : la fréquence de base `f` doit diviser la période. */
function fbm(noises: ((x: number, y: number) => number)[], x: number, y: number, f: number, oct: number) {
  let sum = 0, amp = 0.5, norm = 0, freq = f;
  for (let o = 0; o < oct; o++) {
    sum += noises[o](x * freq, y * freq) * amp;
    norm += amp; amp *= 0.5; freq *= 2;
  }
  return sum / norm;
}

const cache = new Map<string, PbrSet>();

export function pbrSet(kind: Surface, size = 1024): PbrSet {
  const key = `${kind}|${size}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const S = size;
  const H = new Float32Array(S * S);   // hauteur
  const A = new Float32Array(S * S);   // albédo (luminance)
  const R = new Float32Array(S * S);   // rugosité
  const T = new Float32Array(S * S * 3); // teinte (multiplicateur RVB)
  T.fill(1);
  const BASE = 8; // période du bruit en cellules à la fréquence 1
  const N = Array.from({ length: 7 }, (_, o) => makeNoise(kind.length * 31 + o * 7 + 1, BASE << o));
  const N2 = Array.from({ length: 7 }, (_, o) => makeNoise(kind.length * 57 + o * 13 + 5, BASE << o));
  let seed = kind.charCodeAt(0) * 131;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x;
    const u = (x / S) * BASE, v = (y / S) * BASE;
    const big = fbm(N, u, v, 1, 5);
    const fine = fbm(N2, u, v, 8, 3);
    switch (kind) {
      case 'concrete': {
        const pores = fine < 0.3 ? (0.3 - fine) * 2.5 : 0;
        const wet = THREE.MathUtils.smoothstep(fbm(N2, u, v, 1, 4), 0.6, 0.7); // flaques
        H[i] = big * 0.35 + fine * 0.15 - pores * 0.4 - wet * 0.15;
        A[i] = 0.78 + (big - 0.5) * 0.35 + (fine - 0.5) * 0.12 - pores * 0.35 - wet * 0.18;
        R[i] = THREE.MathUtils.lerp(0.82 + (fine - 0.5) * 0.2, 0.3, wet);
        break;
      }
      case 'metal': {
        const gx = x % (S / 4), gy = y % (S / 2);
        const seam = (gx < 3 || gy < 3) ? 1 : 0;
        const rx = gx - S / 8, ry = gy - 12;
        const rivet = (Math.abs(ry) < 6 || Math.abs(gy - (S / 2 - 12)) < 6) && (gx % 32 > 13 && gx % 32 < 19) ? 1 : 0;
        const brushed = makeLine(N2[3], x, y, S);
        H[i] = 0.5 - seam * 0.45 + rivet * 0.25 + brushed * 0.03 + big * 0.05;
        A[i] = 0.82 + (big - 0.5) * 0.25 + brushed * 0.06 - seam * 0.4 + rivet * 0.05;
        R[i] = 0.38 + (big - 0.5) * 0.35 + (fine - 0.5) * 0.1 + seam * 0.3;
        void rx;
        break;
      }
      case 'rock': {
        const strata = Math.sin((v * 6 + big * 3.5) * Math.PI) * 0.5 + 0.5;
        const crack = Math.abs(fbm(N, u, v, 2, 4) - 0.5) < 0.012 ? 1 : 0;
        H[i] = strata * 0.3 + big * 0.45 + fine * 0.15 - crack * 0.5;
        A[i] = 0.72 + strata * 0.16 + (big - 0.5) * 0.3 + (fine - 0.5) * 0.1 - crack * 0.35;
        R[i] = 0.88 + (fine - 0.5) * 0.15;
        T[i * 3] = 1.06; T[i * 3 + 1] = 0.97 + strata * 0.03; T[i * 3 + 2] = 0.9;
        break;
      }
      case 'sand': {
        const warp = fbm(N, u, v, 1, 3) * 2.2;
        const ripple = Math.sin((u * 5 + warp) * Math.PI * 2) * 0.5 + 0.5;
        H[i] = ripple * 0.35 + big * 0.35 + fine * 0.3;
        A[i] = 0.8 + (big - 0.5) * 0.3 + (fine - 0.5) * 0.25 + ripple * 0.05;
        R[i] = 0.72 + (fine - 0.5) * 0.3 - (fine > 0.82 ? 0.45 : 0); // grains de verre brillants
        break;
      }
      case 'plate': {
        const cx = (x % 64) - 32, cy = (y % 64) - 32;
        const diag1 = Math.abs(((cx + cy) & 31) - 16) < 3 && Math.abs(cx) < 26 && Math.abs(cy) < 26 && ((x >> 6) + (y >> 6)) % 2 === 0;
        const diag2 = Math.abs(((cx - cy) & 31) - 16) < 3 && Math.abs(cx) < 26 && Math.abs(cy) < 26 && ((x >> 6) + (y >> 6)) % 2 === 1;
        const seam = (x % (S / 2) < 3 || y % (S / 2) < 3) ? 1 : 0;
        const heat = THREE.MathUtils.smoothstep(big, 0.55, 0.8);
        H[i] = 0.45 + (diag1 || diag2 ? 0.3 : 0) - seam * 0.4 + fine * 0.05;
        A[i] = 0.8 + (big - 0.5) * 0.2 + (diag1 || diag2 ? 0.06 : 0) - seam * 0.4 - heat * 0.12;
        R[i] = 0.45 + (fine - 0.5) * 0.2 + seam * 0.3 - heat * 0.1;
        T[i * 3] = 1 + heat * 0.08; T[i * 3 + 2] = 1 + heat * 0.12;
        break;
      }
    }
  }
  // fissures dessinées (béton et grès)
  if (kind === 'concrete' || kind === 'rock') {
    for (let c = 0; c < (kind === 'rock' ? 22 : 14); c++) {
      let x = rnd() * S, y = rnd() * S, a = rnd() * Math.PI * 2;
      const len = 60 + rnd() * 220;
      for (let k = 0; k < len; k++) {
        a += (rnd() - 0.5) * 0.6; x += Math.cos(a); y += Math.sin(a);
        const xi = ((Math.round(x) % S) + S) % S, yi = ((Math.round(y) % S) + S) % S;
        const i = yi * S + xi;
        H[i] -= 0.35; A[i] *= 0.55; R[i] = Math.min(1, R[i] + 0.1);
      }
    }
  }

  // ---- écriture des canvas
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = S; return c; };
  const cA = mk(), cN = mk(), cR = mk();
  const iA = cA.getContext('2d')!.createImageData(S, S);
  const iN = cN.getContext('2d')!.createImageData(S, S);
  const iR = cR.getContext('2d')!.createImageData(S, S);
  const at = (x: number, y: number) => H[(((y % S) + S) % S) * S + (((x % S) + S) % S)];
  const strength = kind === 'sand' ? 3 : 5;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x, p = i * 4;
    const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
    const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
    const len = Math.hypot(dx, dy, 1);
    iN.data[p] = (-dx / len * 0.5 + 0.5) * 255;
    iN.data[p + 1] = (dy / len * 0.5 + 0.5) * 255;
    iN.data[p + 2] = (1 / len * 0.5 + 0.5) * 255;
    iN.data[p + 3] = 255;
    // occlusion de cavité : les creux sont plus sombres
    const cavity = THREE.MathUtils.clamp(1 - (((at(x - 2, y) + at(x + 2, y) + at(x, y - 2) + at(x, y + 2)) / 4 - H[i]) * 2.5), 0.55, 1);
    const a = THREE.MathUtils.clamp(A[i] * cavity, 0, 1) * 255;
    iA.data[p] = Math.min(255, a * T[i * 3]);
    iA.data[p + 1] = Math.min(255, a * T[i * 3 + 1]);
    iA.data[p + 2] = Math.min(255, a * T[i * 3 + 2]);
    iA.data[p + 3] = 255;
    const r = THREE.MathUtils.clamp(R[i], 0.03, 1) * 255;
    iR.data[p] = iR.data[p + 1] = iR.data[p + 2] = r;
    iR.data[p + 3] = 255;
  }
  cA.getContext('2d')!.putImageData(iA, 0, 0);
  cN.getContext('2d')!.putImageData(iN, 0, 0);
  cR.getContext('2d')!.putImageData(iR, 0, 0);
  const tex = (c: HTMLCanvasElement, srgb: boolean) => {
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    return t;
  };
  const set = { map: tex(cA, true), normalMap: tex(cN, false), roughnessMap: tex(cR, false) };
  cache.set(key, set);
  return set;
}

/** Rayures de métal brossé (lignes horizontales irrégulières). */
function makeLine(n: (x: number, y: number) => number, x: number, y: number, S: number) {
  return n((x / S) * 2, y * 0.9) - 0.5;
}

// ---------------------------------------------------------------- projection UV

/**
 * Projection « boîte » en coordonnées monde : chaque face reçoit une texture à
 * l'échelle réelle (tile mètres par répétition), sans étirement, continue d'un
 * objet à l'autre.
 */
export function worldBoxUV(geo: THREE.BufferGeometry, matrix: THREE.Matrix4, tile: number) {
  const pos = geo.getAttribute('position');
  const nor = geo.getAttribute('normal');
  if (!pos || !nor) return;
  const nm = new THREE.Matrix3().getNormalMatrix(matrix);
  const uv = new Float32Array(pos.count * 2);
  const p = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i).applyMatrix4(matrix);
    n.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize();
    const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
    let a: number, b: number;
    if (ay >= ax && ay >= az) { a = p.x; b = p.z; }
    else if (ax >= az) { a = p.z * Math.sign(n.x || 1); b = p.y; }
    else { a = -p.x * Math.sign(n.z || 1); b = p.y; }
    uv[i * 2] = a / tile;
    uv[i * 2 + 1] = b / tile;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

// ---------------------------------------------------------------- matériaux

export type PbrQuality = 'low' | 'medium' | 'high';
const texSize = (q: PbrQuality) => (q === 'high' ? 1024 : 512);

/**
 * Matériau PBR prêt à l'emploi. Les UV doivent être en mètres / tile
 * (worldBoxUV) ou on règle `repeat` pour une géométrie aux UV 0..1.
 */
export function pbrMaterial(kind: Surface, quality: PbrQuality, o: {
  color?: THREE.ColorRepresentation; metalness?: number; roughness?: number; normalScale?: number;
  repeat?: [number, number]; envMapIntensity?: number; physical?: boolean; clearcoat?: number;
} = {}) {
  const set = pbrSet(kind, texSize(quality));
  const clone = (t: THREE.Texture) => {
    if (!o.repeat) return t;
    const c = t.clone();
    c.repeat.set(o.repeat[0], o.repeat[1]);
    c.needsUpdate = true;
    return c;
  };
  const params: THREE.MeshPhysicalMaterialParameters = {
    color: o.color ?? '#ffffff',
    map: clone(set.map),
    roughnessMap: clone(set.roughnessMap),
    roughness: o.roughness ?? 1,
    metalness: o.metalness ?? 0,
    envMapIntensity: o.envMapIntensity ?? 1,
  };
  if (quality !== 'low') {
    params.normalMap = clone(set.normalMap);
    params.normalScale = new THREE.Vector2(o.normalScale ?? 1, o.normalScale ?? 1);
  }
  if (o.physical && quality === 'high') return new THREE.MeshPhysicalMaterial({ ...params, clearcoat: o.clearcoat ?? 0.3, clearcoatRoughness: 0.25 });
  return new THREE.MeshStandardMaterial(params);
}
