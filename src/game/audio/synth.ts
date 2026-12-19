/**
 * Synthèse procédurale des effets sonores (aucun fichier audio).
 * Chaque son est calculé une seule fois en Float32Array puis mis en cache
 * sous forme d'AudioBuffer.
 */
export type SoundId =
  | 'fire_plasma' | 'fire_railgun' | 'fire_fusion_blade' | 'fire_pulse_launcher' | 'fire_arc_cannon'
  | 'fire_scatter_gun' | 'fire_flux_smg' | 'fire_burst_rifle' | 'fire_disc_launcher' | 'fire_ion_pistol' | 'ricochet'
  | 'explosion' | 'hit' | 'headshot' | 'kill' | 'hurt' | 'shield_break' | 'death'
  | 'reload' | 'overheat' | 'empty' | 'charge' | 'jump' | 'land' | 'jet'
  | 'cloak' | 'seismic' | 'deploy' | 'heal' | 'phase' | 'wall' | 'bubble'
  | 'pickup' | 'capture' | 'alarm' | 'countdown' | 'start' | 'victory' | 'defeat'
  | 'heartbeat' | 'ui_click' | 'ui_hover';

type Gen = (sr: number) => Float32Array;

const TAU = Math.PI * 2;
const rnd = () => Math.random() * 2 - 1;
const clamp = (v: number, a = -1, b = 1) => Math.max(a, Math.min(b, v));

/** Enveloppe attaque / déclin exponentiel. */
const env = (t: number, a: number, d: number) => (t < a ? t / a : Math.exp(-(t - a) / d));

function make(dur: number, sr: number, fn: (t: number, i: number) => number): Float32Array {
  const n = Math.floor(dur * sr);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = fn(i / sr, i);
  // fondu de sortie pour éviter les clics
  const fade = Math.min(n, Math.floor(0.01 * sr));
  for (let i = 0; i < fade; i++) out[n - 1 - i] *= i / fade;
  return out;
}

/** Oscillateur à fréquence variable (phase accumulée). */
function osc(shape: 'sine' | 'square' | 'saw' | 'tri') {
  let ph = 0;
  return (freq: number, sr: number) => {
    ph = (ph + freq / sr) % 1;
    switch (shape) {
      case 'sine': return Math.sin(ph * TAU);
      case 'square': return ph < 0.5 ? 1 : -1;
      case 'saw': return ph * 2 - 1;
      case 'tri': return 1 - 4 * Math.abs(ph - 0.5);
    }
  };
}

/** Passe-bas à un pôle (coupure en Hz, modifiable à chaque échantillon). */
function lowpass() {
  let y = 0;
  return (x: number, cut: number, sr: number) => {
    const a = 1 - Math.exp((-TAU * cut) / sr);
    y += a * (x - y);
    return y;
  };
}
function highpass() {
  const lp = lowpass();
  return (x: number, cut: number, sr: number) => x - lp(x, cut, sr);
}

/** Petite note avec enveloppe (pour les jingles). */
function notes(sr: number, seq: [number, number, number][], shape: 'sine' | 'square' | 'saw' | 'tri' = 'tri', total?: number) {
  const dur = total ?? Math.max(...seq.map(([, s, d]) => s + d)) + 0.05;
  const out = new Float32Array(Math.floor(dur * sr));
  for (const [f, start, d] of seq) {
    const o = osc(shape);
    const o2 = osc('sine');
    const s0 = Math.floor(start * sr);
    const n = Math.floor((d + 0.25) * sr);
    for (let i = 0; i < n && s0 + i < out.length; i++) {
      const t = i / sr;
      out[s0 + i] += (o(f, sr) * 0.6 + o2(f * 2, sr) * 0.25) * env(t, 0.005, d * 0.6) * 0.5;
    }
  }
  return out;
}

const GENS: Record<SoundId, Gen> = {
  fire_plasma: (sr) => {
    const o = osc('square'), o2 = osc('saw'), lp = lowpass();
    return make(0.16, sr, (t) => {
      const f = 1400 * Math.exp(-t * 22) + 220;
      const x = o(f, sr) * 0.5 + o2(f * 0.5, sr) * 0.4 + rnd() * 0.15 * Math.exp(-t * 60);
      return lp(x, 5000, sr) * env(t, 0.002, 0.05) * 0.8;
    });
  },
  fire_railgun: (sr) => {
    const ring = osc('sine'), sub = osc('sine'), lp = lowpass(), hp = highpass();
    return make(0.9, sr, (t) => {
      const crack = hp(rnd(), 2500, sr) * Math.exp(-t * 45);
      const zap = ring(3600 * Math.exp(-t * 4) + 500, sr) * Math.exp(-t * 6) * 0.35;
      const boom = sub(90 * Math.exp(-t * 3) + 35, sr) * Math.exp(-t * 5) * 0.8;
      const tail = lp(rnd(), 900, sr) * Math.exp(-t * 4) * 0.4;
      return clamp((crack * 0.9 + zap + boom + tail) * 0.85);
    });
  },
  fire_fusion_blade: (sr) => {
    const lp = lowpass(), hum = osc('saw'), lp2 = lowpass();
    return make(0.32, sr, (t) => {
      const sweep = 600 + 5000 * Math.sin(Math.min(1, t / 0.3) * Math.PI);
      const sw = lp(rnd(), sweep, sr) * Math.sin(Math.min(1, t / 0.3) * Math.PI);
      const h = lp2(hum(180 + t * 300, sr), 1200, sr) * Math.exp(-t * 8) * 0.4;
      return (sw * 0.9 + h) * 0.9;
    });
  },
  fire_pulse_launcher: (sr) => {
    const o = osc('sine'), lp = lowpass();
    return make(0.35, sr, (t) => {
      const thump = o(160 * Math.exp(-t * 14) + 45, sr) * Math.exp(-t * 9);
      const puff = lp(rnd(), 1200, sr) * Math.exp(-t * 25) * 0.6;
      return clamp((thump + puff) * 0.95);
    });
  },
  fire_arc_cannon: (sr) => {
    const buzz = osc('saw'), hp = highpass();
    let gate = 0;
    return make(0.28, sr, (t, i) => {
      if (i % 90 === 0) gate = Math.random() < 0.55 ? 1 : 0.15;
      const crackle = hp(rnd(), 1800, sr) * gate;
      const b = buzz(120 + Math.random() * 30, sr) * 0.35;
      return clamp((crackle * 0.8 + b) * env(t, 0.003, 0.09));
    });
  },
  fire_scatter_gun: (sr) => {
    // détonation large : bruit filtré + coup grave
    const lp = lowpass(), sub = osc('sine'), hp = highpass();
    return make(0.5, sr, (t) => {
      const blast = lp(rnd(), 3500 * Math.exp(-t * 10) + 300, sr) * env(t, 0.001, 0.08);
      const crack = hp(rnd(), 3000, sr) * Math.exp(-t * 70) * 0.6;
      const b = sub(110 * Math.exp(-t * 8) + 40, sr) * env(t, 0.002, 0.12) * 0.9;
      return clamp((blast * 1.3 + crack + b) * 0.85);
    });
  },
  fire_flux_smg: (sr) => {
    const o = osc('square'), lp = lowpass();
    return make(0.08, sr, (t) => {
      const f = 2200 * Math.exp(-t * 40) + 400;
      return lp(o(f, sr) * 0.5 + rnd() * 0.3 * Math.exp(-t * 90), 6000, sr) * env(t, 0.001, 0.025) * 0.7;
    });
  },
  fire_burst_rifle: (sr) => {
    const o = osc('saw'), hp = highpass(), sub = osc('sine');
    return make(0.18, sr, (t) => {
      const snap = hp(rnd(), 2200, sr) * Math.exp(-t * 55);
      const tone = o(900 * Math.exp(-t * 18) + 180, sr) * env(t, 0.001, 0.04) * 0.4;
      const thump = sub(140 * Math.exp(-t * 12) + 50, sr) * env(t, 0.001, 0.05) * 0.5;
      return clamp((snap * 0.8 + tone + thump) * 0.85);
    });
  },
  fire_disc_launcher: (sr) => {
    // sifflement de disque en rotation
    const o = osc('tri'), lp = lowpass(), am = osc('sine');
    return make(0.4, sr, (t) => {
      const whirl = o(700 + 500 * Math.exp(-t * 6), sr) * (0.6 + 0.4 * am(38, sr));
      const air = lp(rnd(), 1800, sr) * 0.4;
      return clamp((whirl * 0.5 + air) * env(t, 0.004, 0.14));
    });
  },
  fire_ion_pistol: (sr) => {
    const o = osc('square'), lp = lowpass(), hp = highpass();
    return make(0.16, sr, (t) => {
      const zap = o(1800 * Math.exp(-t * 30) + 300, sr) * env(t, 0.001, 0.03) * 0.5;
      const crack = hp(rnd(), 2600, sr) * Math.exp(-t * 60) * 0.6;
      return clamp(lp(zap + crack, 7000, sr) * 0.9);
    });
  },
  ricochet: (sr) => {
    const o = osc('sine');
    return make(0.22, sr, (t) => o(2400 - t * 5000, sr) * env(t, 0.001, 0.06) * 0.35);
  },
  explosion: (sr) => {
    const lp = lowpass(), sub = osc('sine'), lp2 = lowpass();
    return make(1.4, sr, (t) => {
      const body = lp(rnd(), 2400 * Math.exp(-t * 3) + 150, sr) * env(t, 0.004, 0.35);
      const rumble = lp2(rnd(), 120, sr) * env(t, 0.01, 0.6) * 3;
      const s = sub(70 * Math.exp(-t * 2) + 30, sr) * env(t, 0.005, 0.3) * 0.8;
      return clamp((body * 1.2 + rumble + s) * 0.9);
    });
  },
  hit: (sr) => {
    const o = osc('square');
    return make(0.06, sr, (t) => o(1900, sr) * env(t, 0.001, 0.015) * 0.35);
  },
  headshot: (sr) => {
    const o = osc('sine'), o2 = osc('square');
    return make(0.25, sr, (t) => (o(2600, sr) * 0.6 + o2(t < 0.04 ? 1500 : 3200, sr) * 0.2) * env(t, 0.001, 0.07) * 0.6);
  },
  kill: (sr) => notes(sr, [[880, 0, 0.08], [1320, 0.06, 0.08], [1760, 0.12, 0.18]], 'square'),
  hurt: (sr) => {
    const o = osc('sine'), lp = lowpass();
    return make(0.22, sr, (t) => clamp((o(110 * Math.exp(-t * 6) + 50, sr) * 0.9 + lp(rnd(), 700, sr) * 0.6) * env(t, 0.002, 0.06)));
  },
  shield_break: (sr) => {
    const o = osc('tri'), hp = highpass();
    return make(0.6, sr, (t) => (o(2200 * Math.exp(-t * 4) + 200, sr) * 0.5 + hp(rnd(), 4000, sr) * 0.5 * Math.exp(-t * 10)) * env(t, 0.002, 0.18));
  },
  death: (sr) => {
    const o = osc('saw'), lp = lowpass();
    return make(1.1, sr, (t) => lp(o(440 * Math.exp(-t * 2.2) + 40, sr), 1500, sr) * env(t, 0.01, 0.4) * 0.6);
  },
  reload: (sr) => {
    const servo = osc('saw'), lp = lowpass(), hp = highpass();
    return make(0.6, sr, (t) => {
      const click = (Math.abs(t - 0.02) < 0.01 || Math.abs(t - 0.48) < 0.012) ? hp(rnd(), 3000, sr) : 0;
      const whine = t > 0.08 && t < 0.42 ? lp(servo(300 + t * 900, sr), 2000, sr) * 0.25 : 0;
      return clamp(click * 0.8 + whine);
    });
  },
  overheat: (sr) => {
    const hp = highpass(), o = osc('square');
    return make(0.8, sr, (t) => hp(rnd(), 3000, sr) * env(t, 0.01, 0.3) * 0.5 + (t < 0.15 ? o(980, sr) * 0.15 : 0));
  },
  empty: (sr) => {
    const hp = highpass();
    return make(0.05, sr, (t) => hp(rnd(), 4000, sr) * env(t, 0.001, 0.01) * 0.5);
  },
  charge: (sr) => {
    const o = osc('saw'), lp = lowpass();
    return make(0.8, sr, (t) => lp(o(200 + t * 1400, sr), 2500, sr) * Math.min(1, t * 4) * 0.25);
  },
  jump: (sr) => {
    const lp = lowpass();
    return make(0.18, sr, (t) => lp(rnd(), 600 + t * 4000, sr) * env(t, 0.02, 0.05) * 0.85);
  },
  land: (sr) => {
    const o = osc('sine'), lp = lowpass();
    return make(0.15, sr, (t) => (o(80, sr) * 0.7 + lp(rnd(), 400, sr) * 0.5) * env(t, 0.002, 0.04) * 0.7);
  },
  jet: (sr) => {
    const lp = lowpass(), hp = highpass();
    return make(0.4, sr, (t) => hp(lp(rnd(), 1500, sr), 150, sr) * Math.sin(Math.PI * t / 0.4) * 0.5);
  },
  cloak: (sr) => {
    const o = osc('sine'), o2 = osc('sine');
    return make(0.8, sr, (t) => (o(1800 * Math.exp(-t * 2.5) + 200, sr) * (0.5 + 0.5 * Math.sin(t * 90))) * 0.4 * env(t, 0.02, 0.3) + o2(90, sr) * 0.2 * env(t, 0.02, 0.3));
  },
  seismic: (sr) => {
    const sub = osc('sine'), lp = lowpass();
    return make(1.6, sr, (t) => clamp((sub(55 * Math.exp(-t) + 28, sr) * 1.1 + lp(rnd(), 300, sr) * 2) * env(t, 0.01, 0.45) * 0.85));
  },
  deploy: (sr) => notes(sr, [[660, 0, 0.05], [990, 0.07, 0.05], [1320, 0.14, 0.12]], 'square'),
  heal: (sr) => notes(sr, [[784, 0, 0.15], [1046, 0.08, 0.15], [1568, 0.16, 0.3]], 'sine'),
  phase: (sr) => {
    const o = osc('saw'), lp = lowpass();
    return make(0.3, sr, (t) => lp(o(200 + t * 6000, sr), 6000, sr) * env(t, 0.005, 0.08) * 0.45);
  },
  wall: (sr) => {
    const o = osc('saw'), o2 = osc('sine'), lp = lowpass();
    return make(0.6, sr, (t) => (lp(o(110 + t * 200, sr), 900, sr) * 0.4 + o2(440 + t * 300, sr) * 0.2) * env(t, 0.05, 0.25));
  },
  bubble: (sr) => {
    const o = osc('sine');
    return make(0.12, sr, (t) => o(1200 - t * 3000, sr) * env(t, 0.002, 0.04) * 0.35);
  },
  pickup: (sr) => notes(sr, [[1046, 0, 0.08], [1568, 0.07, 0.2]], 'sine'),
  capture: (sr) => notes(sr, [[523, 0, 0.12], [659, 0.1, 0.12], [784, 0.2, 0.12], [1046, 0.3, 0.35]], 'square'),
  alarm: (sr) => {
    const o = osc('square'), lp = lowpass();
    return make(0.9, sr, (t) => lp(o(Math.floor(t * 6) % 2 ? 620 : 880, sr), 2500, sr) * 0.22 * Math.min(1, (0.9 - t) * 10));
  },
  countdown: (sr) => notes(sr, [[880, 0, 0.1]], 'square'),
  start: (sr) => notes(sr, [[392, 0, 0.15], [523, 0.12, 0.15], [659, 0.24, 0.15], [784, 0.36, 0.5]], 'saw'),
  victory: (sr) => notes(sr, [[523, 0, 0.18], [659, 0.15, 0.18], [784, 0.3, 0.18], [1046, 0.45, 0.25], [784, 0.7, 0.12], [1046, 0.82, 0.7]], 'square'),
  defeat: (sr) => notes(sr, [[523, 0, 0.3], [466, 0.3, 0.3], [415, 0.6, 0.3], [349, 0.9, 0.9]], 'saw'),
  heartbeat: (sr) => {
    const o = osc('sine');
    return make(0.45, sr, (t) => o(55, sr) * (env(t, 0.005, 0.05) + (t > 0.2 ? env(t - 0.2, 0.005, 0.06) * 0.7 : 0)) * 0.9);
  },
  ui_click: (sr) => {
    const o = osc('square');
    return make(0.05, sr, (t) => o(t < 0.015 ? 2400 : 1600, sr) * env(t, 0.001, 0.012) * 0.25);
  },
  ui_hover: (sr) => {
    const o = osc('sine');
    return make(0.04, sr, (t) => o(3200, sr) * env(t, 0.001, 0.01) * 0.12);
  },
};

export function renderSound(id: SoundId, sr: number): Float32Array {
  return GENS[id](sr);
}

export const ALL_SOUNDS = Object.keys(GENS) as SoundId[];
