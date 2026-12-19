'use client';
import { Environment, Lightformer } from '@react-three/drei';
import { useThree } from '@react-three/fiber';
import { useEffect } from 'react';
import * as THREE from 'three';
import { MAPS, type MapId } from '@/lib/game/config';
import type { Quality } from '@/store/settings';

/**
 * Rendu plus réaliste, sans aucun fichier externe :
 *  1. Carte d'environnement générée par map (panneaux lumineux aux couleurs de l'arène) :
 *     les métaux, les vitres et les armures reflètent enfin leur décor.
 *  2. Relief des surfaces : une carte de normales et une carte de rugosité sont calculées
 *     à partir des textures existantes (dalles, toits, plaques), ce qui donne du grain
 *     aux matériaux sous la lumière.
 *  3. Ombres plus fines (résolution et biais ajustés selon la qualité).
 */

const ENV: Record<MapId, { sky: string; ground: string; key: string; rim: string; intensity: number }> = {
  neo_tokyo: { sky: '#2a1450', ground: '#0a0612', key: '#ff2bd6', rim: '#00f0ff', intensity: 0.85 },
  kepler_station: { sky: '#cfe6ff', ground: '#1a2236', key: '#ffffff', rim: '#7cc4ff', intensity: 1.0 },
  silica_desert: { sky: '#ffb070', ground: '#5a2410', key: '#ffd9a0', rim: '#ff5a1f', intensity: 1.1 },
  the_core: { sky: '#ff7a2a', ground: '#2a0612', key: '#ffb347', rim: '#ff2bd6', intensity: 0.95 },
  europa_gardens: { sky: '#dff6ff', ground: '#16301a', key: '#fff2d6', rim: '#5dff8a', intensity: 1.05 },
  abyssal_station: { sky: '#3a8cff', ground: '#020a14', key: '#7fe8ff', rim: '#00ffd5', intensity: 0.8 },
  orbital_shipyard: { sky: '#fff4e0', ground: '#05070c', key: '#ffb347', rim: '#7cc4ff', intensity: 1.0 },
  arctic_fortress: { sky: '#e9f3ff', ground: '#8a9cb0', key: '#ffffff', rim: '#4fa8ff', intensity: 1.15 },
};

export function MapEnvironment({ mapId, quality }: { mapId: MapId; quality: Quality }) {
  const e = ENV[mapId] ?? ENV.neo_tokyo;
  const [c1, c2] = MAPS[mapId].palette;
  return (
    <Environment resolution={quality === 'high' ? 256 : 128} frames={1} background={false} environmentIntensity={e.intensity}>
      <color attach="background" args={[e.ground]} />
      {/* voûte et sol */}
      <Lightformer form="rect" intensity={1.2} color={e.sky} position={[0, 12, 0]} rotation-x={Math.PI / 2} scale={[40, 40, 1]} />
      <Lightformer form="rect" intensity={0.35} color={e.ground} position={[0, -6, 0]} rotation-x={-Math.PI / 2} scale={[40, 40, 1]} />
      {/* panneaux colorés : reflets néon sur les surfaces métalliques */}
      <Lightformer form="rect" intensity={3} color={e.key} position={[-10, 3, -6]} rotation-y={Math.PI / 3} scale={[8, 2.5, 1]} />
      <Lightformer form="rect" intensity={3} color={e.rim} position={[10, 2, 6]} rotation-y={-Math.PI / 1.5} scale={[8, 2.5, 1]} />
      <Lightformer form="ring" intensity={2.2} color={c1} position={[0, 4, -12]} scale={4} />
      <Lightformer form="rect" intensity={1.6} color={c2} position={[0, 1.5, 12]} rotation-y={Math.PI} scale={[14, 1, 1]} />
    </Environment>
  );
}

// ---------------------------------------------------------------- relief procédural

const derived = new WeakMap<object, { normal: THREE.CanvasTexture; rough: THREE.CanvasTexture } | null>();

function deriveMaps(tex: THREE.Texture) {
  const img = tex.image as (HTMLCanvasElement | HTMLImageElement | ImageBitmap | undefined);
  if (!img || !('width' in img) || !img.width) return null;
  if (derived.has(img)) return derived.get(img)!;
  const W = Math.min(512, img.width), H = Math.min(512, img.height);
  const src = document.createElement('canvas');
  src.width = W; src.height = H;
  const sg = src.getContext('2d', { willReadFrequently: true });
  if (!sg) { derived.set(img, null); return null; }
  try {
    sg.drawImage(img as CanvasImageSource, 0, 0, W, H);
  } catch { derived.set(img, null); return null; }
  const data = sg.getImageData(0, 0, W, H).data;
  const lum = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) lum[i] = (data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114) / 255;
  const at = (x: number, y: number) => lum[((y + H) % H) * W + ((x + W) % W)];
  const nCv = document.createElement('canvas'); nCv.width = W; nCv.height = H;
  const rCv = document.createElement('canvas'); rCv.width = W; rCv.height = H;
  const nImg = nCv.getContext('2d')!.createImageData(W, H);
  const rImg = rCv.getContext('2d')!.createImageData(W, H);
  const strength = 2.2;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    // filtre de Sobel : pente de la « hauteur » (luminance)
    const dx = (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1));
    const dy = (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1));
    let nx = -dx * strength, ny = -dy * strength;
    const nz = 1;
    const len = Math.hypot(nx, ny, nz);
    nx /= len; ny /= len;
    const i = (y * W + x) * 4;
    nImg.data[i] = (nx * 0.5 + 0.5) * 255;
    nImg.data[i + 1] = (ny * 0.5 + 0.5) * 255;
    nImg.data[i + 2] = (nz / len * 0.5 + 0.5) * 255;
    nImg.data[i + 3] = 255;
    // rugosité : zones sombres (joints, saleté) plus mates, zones claires plus lisses
    const l = lum[y * W + x];
    const rv = THREE.MathUtils.clamp(0.95 - l * 0.7 + (Math.abs(dx) + Math.abs(dy)) * 0.4, 0.15, 1);
    rImg.data[i] = rImg.data[i + 1] = rImg.data[i + 2] = rv * 255;
    rImg.data[i + 3] = 255;
  }
  nCv.getContext('2d')!.putImageData(nImg, 0, 0);
  rCv.getContext('2d')!.putImageData(rImg, 0, 0);
  const normal = new THREE.CanvasTexture(nCv);
  const rough = new THREE.CanvasTexture(rCv);
  [normal, rough].forEach((t) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; });
  const out = { normal, rough };
  derived.set(img, out);
  return out;
}

function enhance(mat: THREE.Material) {
  if (!(mat instanceof THREE.MeshStandardMaterial) || mat.userData.enhanced) return;
  mat.userData.enhanced = true;
  const map = mat.map;
  if (map && !mat.normalMap) {
    const d = deriveMaps(map);
    if (d) {
      const normal = d.normal.clone(); normal.needsUpdate = true;
      normal.repeat.copy(map.repeat); normal.offset.copy(map.offset);
      mat.normalMap = normal;
      mat.normalScale.set(0.9, 0.9);
      if (!mat.roughnessMap) {
        const rough = d.rough.clone(); rough.needsUpdate = true;
        rough.repeat.copy(map.repeat); rough.offset.copy(map.offset);
        mat.roughnessMap = rough;
        mat.roughness = Math.max(mat.roughness, 0.55);
      }
    }
  }
  if (mat.envMapIntensity === 1) mat.envMapIntensity = mat.metalness > 0.5 ? 1.1 : 0.7;
  mat.needsUpdate = true;
}

/** Passe d'amélioration des matériaux et des ombres (relancée quand la scène change). */
export function RealismPass({ quality }: { quality: Quality }) {
  const scene = useThree((s) => s.scene);
  const gl = useThree((s) => s.gl);
  useEffect(() => {
    // AgX : réponse filmique proche d'un capteur photo ; les sources très lumineuses
    // virent au blanc au lieu de rester saturées.
    gl.toneMapping = THREE.AgXToneMapping;
    gl.toneMappingExposure = 1.35;
    const run = () => {
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh && quality !== 'low') {
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          mats.forEach((x) => x && enhance(x));
        }
        const l = o as THREE.DirectionalLight;
        if (l.isDirectionalLight && l.castShadow && !l.userData.tuned) {
          l.userData.tuned = true;
          const size = quality === 'high' ? 4096 : 2048;
          l.shadow.mapSize.set(size, size);
          l.shadow.bias = -0.0004;
          l.shadow.normalBias = 0.03;
          l.shadow.radius = 3;
          l.shadow.map?.dispose();
          (l.shadow as { map: THREE.WebGLRenderTarget | null }).map = null;
        }
      });
    };
    run();
    // les éléments chargés plus tard (bots, joueurs, bonus) sont traités au fil de l'eau
    const id = window.setInterval(run, 2500);
    return () => window.clearInterval(id);
  }, [scene, gl, quality]);
  return null;
}
