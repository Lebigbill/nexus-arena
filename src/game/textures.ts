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
export function helipadTexture(): THREE.Texture {
  const key = 'heli';
  if (cache.has(key)) return cache.get(key)!;
  const [c, g] = canvas(256, 256);
  g.clearRect(0, 0, 256, 256);
  g.strokeStyle = '#00f0ff';
  g.shadowColor = '#00f0ff';
  g.shadowBlur = 12;
  g.lineWidth = 10;
  g.beginPath(); g.arc(128, 128, 110, 0, Math.PI * 2); g.stroke();
  g.font = 'bold 150px sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#00f0ff';
  g.fillText('H', 128, 136);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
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
