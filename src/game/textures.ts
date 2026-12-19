'use client';
import * as THREE from 'three';

const cache = new Map<string, THREE.Texture>();

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!] as const;
}

/** Façade d'immeuble : fenêtres éclairées aléatoirement (utilisée comme emissiveMap). */
export function windowTexture(seed = 1): THREE.Texture {
  const key = `win-${seed}`;
  if (cache.has(key)) return cache.get(key)!;
  const [c, g] = canvas(128, 512);
  g.fillStyle = '#000';
  g.fillRect(0, 0, 128, 512);
  let s = seed * 9301;
  const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  const tints = ['#ffd9a0', '#9ff6ff', '#ff9ef0', '#ffffff', '#b6ff00'];
  for (let y = 4; y < 512; y += 10) {
    for (let x = 4; x < 128; x += 9) {
      if (rnd() < 0.42) {
        g.globalAlpha = 0.35 + rnd() * 0.65;
        g.fillStyle = tints[Math.floor(rnd() * tints.length)];
        g.fillRect(x, y, 5, 6);
      }
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  cache.set(key, t);
  return t;
}

/** Enseigne néon : texte lumineux sur fond transparent. */
export function neonSignTexture(text: string, color: string, vertical = false): THREE.Texture {
  const key = `sign-${text}-${color}-${vertical}`;
  if (cache.has(key)) return cache.get(key)!;
  const chars = [...text];
  const [w, h] = vertical ? [128, 110 * chars.length + 20] : [Math.max(256, 90 * chars.length + 40), 140];
  const [c, g] = canvas(w, h);
  g.font = 'bold 92px "Orbitron", "Hiragino Sans", "Noto Sans JP", "Yu Gothic", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.shadowColor = color;
  g.shadowBlur = 18;
  g.fillStyle = '#ffffff';
  g.strokeStyle = color;
  g.lineWidth = 6;
  if (vertical) {
    chars.forEach((ch, i) => {
      g.strokeText(ch, w / 2, 70 + i * 110);
      g.fillText(ch, w / 2, 70 + i * 110);
    });
  } else {
    g.strokeText(text, w / 2, h / 2);
    g.fillText(text, w / 2, h / 2);
  }
  g.shadowBlur = 0;
  g.strokeRect(6, 6, w - 12, h - 12);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  cache.set(key, t);
  return t;
}

/** Sol de toit : dalles + marquages (map + roughness). */
export function rooftopTexture(): THREE.Texture {
  const key = 'roof';
  if (cache.has(key)) return cache.get(key)!;
  const [c, g] = canvas(256, 256);
  g.fillStyle = '#1b1d2b';
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1400; i++) {
    g.fillStyle = `rgba(${Math.random() > 0.5 ? 255 : 0},${Math.random() > 0.5 ? 255 : 0},255,${Math.random() * 0.04})`;
    g.fillRect(Math.random() * 256, Math.random() * 256, 2 + Math.random() * 6, 2 + Math.random() * 6);
  }
  g.strokeStyle = 'rgba(255,255,255,0.06)';
  g.lineWidth = 2;
  for (let i = 0; i <= 256; i += 64) {
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 256); g.stroke();
    g.beginPath(); g.moveTo(0, i); g.lineTo(256, i); g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  cache.set(key, t);
  return t;
}

/** Plaque d'hélipad. */
/** Marquage d'héliport peint et usé (peinture blanche et jaune écaillée par le bruit). */
export function helipadTexture(): THREE.Texture {
  const key = 'heli';
  if (cache.has(key)) return cache.get(key)!;
  const S = 512;
  const [c, g] = canvas(S, S);
  g.clearRect(0, 0, S, S);
  g.lineCap = 'butt';
  // cercle jaune pointillé + cercle blanc continu
  g.strokeStyle = '#e8c23a';
  g.lineWidth = 16;
  g.setLineDash([46, 22]);
  g.beginPath(); g.arc(S / 2, S / 2, 236, 0, Math.PI * 2); g.stroke();
  g.setLineDash([]);
  g.strokeStyle = '#e9e7e0';
  g.lineWidth = 22;
  g.beginPath(); g.arc(S / 2, S / 2, 200, 0, Math.PI * 2); g.stroke();
  // H aux proportions réglementaires (barres pleines, pas une police)
  g.fillStyle = '#e9e7e0';
  g.fillRect(S / 2 - 92, S / 2 - 130, 44, 260);
  g.fillRect(S / 2 + 48, S / 2 - 130, 44, 260);
  g.fillRect(S / 2 - 48, S / 2 - 22, 96, 44);
  // usure : la peinture s'écaille par plaques et par grains
  const img = g.getImageData(0, 0, S, S);
  const d = img.data;
  const rnd = (x: number, y: number) => { const v = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453; return v - Math.floor(v); };
  const vn = (x: number, y: number) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const a0 = rnd(xi, yi), b0 = rnd(xi + 1, yi), c0 = rnd(xi, yi + 1), d0 = rnd(xi + 1, yi + 1);
    return a0 + (b0 - a0) * u + (c0 - a0) * v + (a0 - b0 - c0 + d0) * u * v;
  };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = (y * S + x) * 4;
    if (!d[i + 3]) continue;
    const n = vn(x / 40, y / 40) * 0.55 + vn(x / 9, y / 9) * 0.3 + rnd(x, y) * 0.15;
    const wear = Math.min(1, Math.max(0, (n - 0.38) / 0.25));
    d[i + 3] = Math.round(d[i + 3] * wear * 0.9);
    const dirt = 0.72 + vn(x / 16 + 7, y / 16) * 0.28;
    d[i] *= dirt; d[i + 1] *= dirt; d[i + 2] *= dirt;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  cache.set(key, t);
  return t;
}

function finish(c: HTMLCanvasElement, srgb = true) {
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Panneaux de coque de station spatiale (murs). */
export function hullPanelTexture(): THREE.Texture {
  const key = 'hull';
  if (cache.has(key)) return cache.get(key)!;
  const [c, g] = canvas(256, 256);
  g.fillStyle = '#9aa3b8';
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
    const shade = 150 + ((i * 7 + j * 13) % 4) * 8;
    g.fillStyle = `rgb(${shade},${shade + 6},${shade + 20})`;
    g.fillRect(i * 128 + 3, j * 128 + 3, 122, 122);
  }
  g.strokeStyle = '#4b5366';
  g.lineWidth = 3;
  for (let k = 0; k <= 256; k += 128) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k, 256); g.stroke(); g.beginPath(); g.moveTo(0, k); g.lineTo(256, k); g.stroke(); }
  g.fillStyle = '#5b6478';
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) for (const [dx, dy] of [[10, 10], [118, 10], [10, 118], [118, 118]]) {
    g.beginPath(); g.arc(i * 128 + dx, j * 128 + dy, 2.5, 0, Math.PI * 2); g.fill();
  }
  g.fillStyle = '#00f0ff';
  g.fillRect(20, 60, 6, 8);
  g.fillStyle = '#ff9d00';
  g.fillRect(150, 200, 30, 4);
  const t = finish(c);
  cache.set(key, t);
  return t;
}

/** Grille de sol métallique. */
export function floorGridTexture(): THREE.Texture {
  const key = 'floorgrid';
  if (cache.has(key)) return cache.get(key)!;
  const [c, g] = canvas(256, 256);
  g.fillStyle = '#2a3042';
  g.fillRect(0, 0, 256, 256);
  g.strokeStyle = '#1a1e2c';
  g.lineWidth = 4;
  for (let k = 0; k <= 256; k += 64) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k, 256); g.stroke(); g.beginPath(); g.moveTo(0, k); g.lineTo(256, k); g.stroke(); }
  g.strokeStyle = '#3c4560';
  g.lineWidth = 1;
  for (let k = 8; k < 256; k += 8) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k - 8, 8); g.stroke(); }
  const t = finish(c);
  cache.set(key, t);
  return t;
}

/** Verre rouge fissuré du désert de silice. */
export function silicaTexture(): THREE.Texture {
  const key = 'silica';
  if (cache.has(key)) return cache.get(key)!;
  const [c, g] = canvas(512, 512);
  const grad = g.createLinearGradient(0, 0, 512, 512);
  grad.addColorStop(0, '#8a2418');
  grad.addColorStop(0.5, '#a8361f');
  grad.addColorStop(1, '#7a1d14');
  g.fillStyle = grad;
  g.fillRect(0, 0, 512, 512);
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < 2200; i++) {
    g.fillStyle = `rgba(${200 + rnd() * 55},${80 + rnd() * 60},${50 + rnd() * 30},${0.08 + rnd() * 0.12})`;
    g.fillRect(rnd() * 512, rnd() * 512, 1 + rnd() * 3, 1 + rnd() * 3);
  }
  g.strokeStyle = 'rgba(255,190,150,0.35)';
  for (let i = 0; i < 40; i++) {
    let x = rnd() * 512, y = rnd() * 512;
    g.lineWidth = 0.5 + rnd();
    g.beginPath(); g.moveTo(x, y);
    for (let k = 0; k < 6; k++) { x += (rnd() - 0.5) * 60; y += (rnd() - 0.5) * 60; g.lineTo(x, y); }
    g.stroke();
  }
  const t = finish(c);
  cache.set(key, t);
  return t;
}

/** Tôle de réacteur avec bandes de danger. */
export function reactorPlateTexture(): THREE.Texture {
  const key = 'reactor';
  if (cache.has(key)) return cache.get(key)!;
  const [c, g] = canvas(256, 256);
  g.fillStyle = '#2b2026';
  g.fillRect(0, 0, 256, 256);
  g.strokeStyle = '#17111a';
  g.lineWidth = 3;
  g.strokeRect(4, 4, 248, 248);
  g.strokeRect(64, 64, 128, 128);
  for (let i = -256; i < 512; i += 32) {
    g.fillStyle = (i / 32) % 2 === 0 ? '#ffb000' : '#1a1418';
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 16, 0); g.lineTo(i + 16 - 14, 14); g.lineTo(i - 14, 14); g.fill();
  }
  g.fillStyle = 'rgba(255,90,40,0.15)';
  g.fillRect(100, 100, 56, 56);
  const t = finish(c);
  cache.set(key, t);
  return t;
}

/** Point lumineux rond et flou (particules) : évite les carrés des points WebGL. */
export function softDotTexture(): THREE.Texture {
  const key = 'softdot';
  if (cache.has(key)) return cache.get(key)!;
  const [c, g] = canvas(64, 64);
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.25, 'rgba(255,255,255,0.85)');
  grd.addColorStop(0.6, 'rgba(255,255,255,0.25)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  cache.set(key, t);
  return t;
}
