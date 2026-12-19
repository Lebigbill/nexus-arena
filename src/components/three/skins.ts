'use client';
import * as THREE from 'three';
import { pbrSet } from '@/game/pbr';
import { cosmetic, type Equipped, type WeaponSkin } from '@/lib/battlepass';

/**
 * Matériaux des cosmétiques (armures et skins d'armes), mis en cache.
 * Les motifs sont dessinés dans des canvas : aucun fichier externe.
 * Les skins animés (« hue », « pulse ») sont mis à jour par tickSkins().
 */

const animated = new Set<{ mat: THREE.MeshStandardMaterial; base: THREE.Color; mode: 'hue' | 'pulse'; field: 'emissive' | 'color'; intensity: number }>();
let lastTick = -1;
const _hsl = { h: 0, s: 0, l: 0 };

export function tickSkins(t: number) {
  if (t === lastTick) return;
  lastTick = t;
  animated.forEach((a) => {
    if (a.mode === 'hue') {
      a.base.getHSL(_hsl);
      a.mat[a.field].setHSL((_hsl.h + t * 0.08) % 1, Math.max(0.75, _hsl.s), a.field === 'color' ? 0.62 : Math.max(0.45, _hsl.l));
    } else {
      a.mat.emissiveIntensity = a.intensity * (0.55 + 0.45 * Math.sin(t * 3.2) ** 2);
    }
  });
}

// ------------------------------------------------------------ motifs

const patternCache = new Map<string, THREE.CanvasTexture>();

function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

export function patternTexture(kind: NonNullable<WeaponSkin['pattern']>, c1: string, c2: string) {
  const key = `${kind}|${c1}|${c2}`;
  const hit = patternCache.get(key);
  if (hit) return hit;
  const S = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d')!;
  const r = rng(kind.length * 977 + 13);
  g.fillStyle = c1;
  g.fillRect(0, 0, S, S);
  g.strokeStyle = c2;
  g.fillStyle = c2;
  switch (kind) {
    case 'stripes':
      for (let y = 0; y < S; y += 2) { g.globalAlpha = 0.15 + r() * 0.35; g.fillRect(0, y, S, 1); }
      break;
    case 'carbon':
      for (let y = 0; y < S; y += 16) for (let x = 0; x < S; x += 16) {
        const flip = ((x + y) / 16) % 2 === 0;
        const grad = g.createLinearGradient(x, y, flip ? x + 16 : x, flip ? y : y + 16);
        grad.addColorStop(0, c1); grad.addColorStop(0.5, c2); grad.addColorStop(1, c1);
        g.fillStyle = grad; g.fillRect(x, y, 16, 16);
      }
      break;
    case 'camo':
      for (let i = 0; i < 70; i++) {
        g.globalAlpha = 0.9;
        g.beginPath();
        const x = r() * S, y = r() * S, rad = 10 + r() * 28;
        for (let k = 0; k < 7; k++) {
          const a = (k / 7) * Math.PI * 2;
          const rr = rad * (0.6 + r() * 0.6);
          g[k ? 'lineTo' : 'moveTo'](x + Math.cos(a) * rr, y + Math.sin(a) * rr);
        }
        g.closePath(); g.fill();
      }
      break;
    case 'damascus':
      g.lineWidth = 2;
      for (let i = 0; i < 46; i++) {
        g.globalAlpha = 0.35 + r() * 0.5;
        g.beginPath();
        const y0 = (i / 46) * S * 1.3 - 30;
        for (let x = 0; x <= S; x += 4) {
          const y = y0 + Math.sin(x * 0.045 + i * 0.7) * 14 + Math.sin(x * 0.11 + i) * 5;
          g[x ? 'lineTo' : 'moveTo'](x, y);
        }
        g.stroke();
      }
      break;
    case 'hex': {
      g.lineWidth = 2.5;
      const R = 14, h = R * Math.sqrt(3);
      for (let row = -1; row < S / h + 1; row++) for (let col = -1; col < S / (R * 1.5) + 1; col++) {
        const cx = col * R * 1.5, cy = row * h + (col % 2 ? h / 2 : 0);
        g.globalAlpha = r() < 0.12 ? 0.9 : 0.35;
        g.beginPath();
        for (let k = 0; k <= 6; k++) {
          const a = (k / 6) * Math.PI * 2;
          g[k ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * (R - 2), cy + Math.sin(a) * (R - 2));
        }
        g.stroke();
      }
      break;
    }
    case 'circuit':
      g.lineWidth = 2;
      for (let i = 0; i < 60; i++) {
        g.globalAlpha = 0.5 + r() * 0.5;
        let x = Math.floor(r() * 16) * 16, y = Math.floor(r() * 16) * 16;
        g.beginPath(); g.moveTo(x, y);
        for (let k = 0; k < 4; k++) {
          if (r() < 0.5) x += (r() < 0.5 ? -1 : 1) * 16 * (1 + Math.floor(r() * 3));
          else y += (r() < 0.5 ? -1 : 1) * 16 * (1 + Math.floor(r() * 3));
          g.lineTo(x, y);
        }
        g.stroke();
        g.beginPath(); g.arc(x, y, 3, 0, Math.PI * 2); g.fill();
      }
      break;
  }
  g.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  patternCache.set(key, tex);
  return tex;
}

// ------------------------------------------------------------ armures

export interface ArmorMats { plate: THREE.MeshStandardMaterial; under: THREE.MeshStandardMaterial; joint: THREE.MeshStandardMaterial; neon: THREE.MeshStandardMaterial; visor: THREE.MeshStandardMaterial; skin: THREE.MeshStandardMaterial }
const armorCache = new Map<string, ArmorMats>();

export function armorMaterials(eq: Equipped | undefined, fallbackGlow: string, forcedGlow: string | undefined, opacity: number): ArmorMats {
  const sk = cosmetic(eq?.armor, 'armor');
  const a = sk.armor!;
  const glow = forcedGlow ?? a.glow ?? fallbackGlow;
  const key = `${sk.id}|${glow}|${opacity.toFixed(2)}`;
  const hit = armorCache.get(key);
  if (hit) return hit;
  const transparent = opacity < 1;
  const common = { transparent, opacity, depthWrite: !transparent };
  // métal plafonné : un métal pur ne montre que le décor (sombre dans une arène de nuit) et trahit la couleur du skin
  // armure peinte et vernie (clearcoat) avec usure et joints de panneaux en relief
  const wear = pbrSet('metal', 512);
  const tile = (t: THREE.Texture, r: number) => { const c = t.clone(); c.repeat.set(r, r); c.needsUpdate = true; return c; };
  const plate = new THREE.MeshPhysicalMaterial({
    color: a.plate, metalness: Math.min(a.metal, 0.72), roughness: Math.max(a.rough, 0.2), envMapIntensity: 1.4,
    normalMap: tile(wear.normalMap, 1.5), normalScale: new THREE.Vector2(0.35, 0.35),
    clearcoat: a.metal > 0.8 ? 0.4 : 0.85, clearcoatRoughness: 0.12, ...common,
  });
  // combinaison : tissu technique mat avec un léger lustre rasant (sheen)
  const under = new THREE.MeshPhysicalMaterial({
    color: a.under, metalness: 0.05, roughness: 0.9, sheen: 0.25, sheenRoughness: 0.7, sheenColor: new THREE.Color(a.under).lerp(new THREE.Color('#ffffff'), 0.15),
    normalMap: tile(pbrSet('rock', 512).normalMap, 4), normalScale: new THREE.Vector2(0.25, 0.25), ...common,
  });
  const joint = new THREE.MeshStandardMaterial({ color: '#101218', metalness: 0.85, roughness: 0.35, ...common });
  const neon = new THREE.MeshStandardMaterial({ color: glow, emissive: glow, emissiveIntensity: 2.4, toneMapped: false, ...common });
  // visière : verre traité à couche mince (reflets irisés), légèrement rétroéclairée
  const visor = new THREE.MeshPhysicalMaterial({
    color: '#05060a', emissive: glow, emissiveIntensity: 0.6, metalness: 0.9, roughness: 0.04, clearcoat: 1, clearcoatRoughness: 0.02,
    iridescence: 1, iridescenceIOR: 1.6, iridescenceThicknessRange: [180, 520], envMapIntensity: 2, ...common,
  });
  const skin = new THREE.MeshStandardMaterial({ color: '#1a1c24', metalness: 0.3, roughness: 0.6, ...common });
  if (a.anim) {
    animated.add({ mat: neon, base: new THREE.Color(glow), mode: a.anim, field: 'emissive', intensity: 2.4 });
    animated.add({ mat: visor, base: new THREE.Color(glow), mode: a.anim, field: 'emissive', intensity: 0.9 });
    if (a.anim === 'hue' && a.metal > 0.9 && a.rough < 0.1) animated.add({ mat: plate, base: new THREE.Color('#ff2bd6'), mode: 'hue', field: 'color', intensity: 1 });
  }
  const mats = { plate, under, joint, neon, visor, skin };
  armorCache.set(key, mats);
  return mats;
}

// ------------------------------------------------------------ armes

export interface WeaponMats { body: THREE.MeshStandardMaterial; dark: THREE.MeshStandardMaterial; neon: THREE.MeshStandardMaterial; grip: THREE.MeshStandardMaterial }
const weaponCache = new Map<string, WeaponMats>();

export function weaponMaterials(eq: Equipped | undefined, weaponColor: string): WeaponMats {
  const sk = cosmetic(eq?.weapon, 'weapon');
  const w = sk.weapon!;
  const glow = w.glow ?? weaponColor;
  const key = `${sk.id}|${glow}`;
  const hit = weaponCache.get(key);
  if (hit) return hit;
  const map = w.pattern ? patternTexture(w.pattern, w.body, w.pattern2 ?? '#ffffff') : null;
  const body = new THREE.MeshStandardMaterial({ color: map ? '#ffffff' : w.body, map, metalness: Math.min(w.metal, 0.78), roughness: Math.max(w.rough, 0.14), envMapIntensity: 1.4 });
  if (map && (w.pattern === 'circuit' || w.pattern === 'hex')) {
    body.emissive = new THREE.Color(w.pattern2 ?? glow);
    body.emissiveMap = map;
    body.emissiveIntensity = 0.25;
  }
  const dark = new THREE.MeshStandardMaterial({ color: '#15171f', metalness: 0.7, roughness: 0.45 });
  const grip = new THREE.MeshStandardMaterial({ color: '#1d1f26', metalness: 0.05, roughness: 0.9 });
  const neon = new THREE.MeshStandardMaterial({ color: glow, emissive: glow, emissiveIntensity: 2.6, toneMapped: false });
  if (w.anim) {
    animated.add({ mat: neon, base: new THREE.Color(glow), mode: w.anim, field: 'emissive', intensity: 2.6 });
    if (map && w.anim === 'hue') animated.add({ mat: body, base: new THREE.Color(w.pattern2 ?? glow), mode: 'hue', field: 'emissive', intensity: 0.25 });
  }
  const mats = { body, dark, neon, grip };
  weaponCache.set(key, mats);
  return mats;
}
