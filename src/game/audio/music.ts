'use client';
import type { MapId } from '@/lib/game/config';
import { audio } from './sound';

/**
 * Musique procédurale : séquenceur à anticipation (lookahead) qui programme
 * des oscillateurs Web Audio. Une ambiance par map ; l'intensité (0..1)
 * monte pendant les combats et ajoute percussions et arpèges.
 */
interface Profile {
  bpm: number;
  root: number;          // Hz de la tonique (basse)
  scale: number[];       // demi-tons
  progression: number[]; // degrés (index dans scale) par mesure
  pad: OscillatorType;
  lead: OscillatorType;
  cutoff: number;
  swing: number;
}

const PROFILES: Record<MapId, Profile> = {
  // synthwave nocturne sous la pluie
  neo_tokyo: { bpm: 104, root: 55, scale: [0, 2, 3, 5, 7, 8, 10], progression: [0, 5, 3, 4], pad: 'sawtooth', lead: 'square', cutoff: 1400, swing: 0.04 },
  // ambiance spatiale, lente et aérée
  kepler_station: { bpm: 84, root: 49, scale: [0, 2, 4, 7, 9], progression: [0, 3, 1, 4], pad: 'triangle', lead: 'sine', cutoff: 900, swing: 0 },
  // désert martien : mode phrygien, plus sec
  silica_desert: { bpm: 96, root: 46.25, scale: [0, 1, 4, 5, 7, 8, 10], progression: [0, 1, 0, 6], pad: 'sawtooth', lead: 'triangle', cutoff: 1100, swing: 0.06 },
  // réacteur : rapide, industriel
  the_core: { bpm: 124, root: 41.2, scale: [0, 1, 3, 5, 6, 8, 10], progression: [0, 0, 1, 5], pad: 'square', lead: 'sawtooth', cutoff: 1700, swing: 0 },
  // serres : lydien lumineux, végétal
  europa_gardens: { bpm: 92, root: 52, scale: [0, 2, 4, 6, 7, 9, 11], progression: [0, 4, 5, 3], pad: 'triangle', lead: 'sine', cutoff: 1000, swing: 0.05 },
  // abysses : très lent, sourd
  abyssal_station: { bpm: 76, root: 38.9, scale: [0, 2, 3, 7, 8], progression: [0, 3, 0, 4], pad: 'sine', lead: 'triangle', cutoff: 650, swing: 0 },
  // chantier orbital : pulsé, mécanique
  orbital_shipyard: { bpm: 112, root: 43.65, scale: [0, 2, 3, 5, 7, 9, 10], progression: [0, 3, 4, 3], pad: 'sawtooth', lead: 'square', cutoff: 1300, swing: 0.02 },
  // arctique : mineur, tendu
  arctic_fortress: { bpm: 100, root: 49, scale: [0, 2, 3, 5, 7, 8, 11], progression: [0, 5, 4, 0], pad: 'triangle', lead: 'sawtooth', cutoff: 1200, swing: 0 },
};

const semis = (root: number, s: number) => root * Math.pow(2, s / 12);

class MusicPlayer {
  private profile: Profile | null = null;
  private out: GainNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private delay: DelayNode | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private step = 0;
  private nextTime = 0;
  private noise: AudioBuffer | null = null;
  private seed = 1;
  intensity = 0;
  get playing() { return !!this.timer; }
  private targetIntensity = 0;

  private rand() { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647; }

  start(map: MapId) {
    const ctx = audio.ctx;
    if (!ctx || !audio.musicBus) return false;
    if (this.profile === PROFILES[map] && this.timer) return true;
    this.stop();
    this.profile = PROFILES[map];
    this.seed = map.length * 7919;
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.out.gain.setTargetAtTime(1, ctx.currentTime, 1.5);
    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = this.profile.cutoff;
    this.filter.Q.value = 2;
    this.delay = ctx.createDelay(1);
    this.delay.delayTime.value = (60 / this.profile.bpm) * 0.75;
    const fb = ctx.createGain(); fb.gain.value = 0.32;
    const wet = ctx.createGain(); wet.gain.value = 0.35;
    this.filter.connect(this.out);
    this.delay.connect(fb); fb.connect(this.delay); this.delay.connect(wet); wet.connect(this.out);
    this.out.connect(audio.musicBus);
    const n = Math.floor(ctx.sampleRate * 0.2);
    this.noise = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    this.step = 0;
    this.nextTime = ctx.currentTime + 0.1;
    this.timer = setInterval(() => this.schedule(), 50);
    return true;
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    const ctx = audio.ctx;
    if (ctx && this.out) {
      const o = this.out;
      o.gain.setTargetAtTime(0, ctx.currentTime, 0.4);
      setTimeout(() => o.disconnect(), 2000);
    }
    this.out = null;
    this.profile = null;
  }

  /** Signale de l'action (tirs, dégâts) : la musique s'intensifie puis retombe. */
  bump(amount = 0.25) { this.targetIntensity = Math.min(1, this.targetIntensity + amount); }

  private schedule() {
    const ctx = audio.ctx;
    const p = this.profile;
    if (!ctx || !p || !this.out) return;
    const sixteenth = 60 / p.bpm / 4;
    // intensité lissée, qui redescend lentement
    this.targetIntensity = Math.max(0, this.targetIntensity - 0.012);
    this.intensity += (this.targetIntensity - this.intensity) * 0.08;
    this.filter!.frequency.setTargetAtTime(p.cutoff * (0.7 + this.intensity * 1.6), ctx.currentTime, 0.5);
    while (this.nextTime < ctx.currentTime + 0.2) {
      this.playStep(this.step, this.nextTime + (this.step % 2 ? p.swing * sixteenth * 4 : 0), sixteenth);
      this.nextTime += sixteenth;
      this.step = (this.step + 1) % 64;
    }
  }

  private tone(type: OscillatorType, f: number, t: number, dur: number, vol: number, dest: AudioNode, detune = 0) {
    const ctx = audio.ctx!;
    const o = ctx.createOscillator();
    o.type = type; o.frequency.value = f; o.detune.value = detune;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + Math.min(0.02, dur * 0.2));
    g.gain.setTargetAtTime(0, t + dur * 0.5, dur * 0.25);
    o.connect(g); g.connect(dest);
    o.start(t); o.stop(t + dur + 0.3);
    o.onended = () => { o.disconnect(); g.disconnect(); };
  }

  private perc(t: number, kind: 'kick' | 'hat' | 'snare', vol: number) {
    const ctx = audio.ctx!;
    if (kind === 'kick') {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.setValueAtTime(140, t);
      o.frequency.exponentialRampToValueAtTime(40, t + 0.12);
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
      o.connect(g); g.connect(this.out!);
      o.start(t); o.stop(t + 0.3);
      o.onended = () => { o.disconnect(); g.disconnect(); };
      return;
    }
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = kind === 'hat' ? 'highpass' : 'bandpass';
    f.frequency.value = kind === 'hat' ? 7000 : 1800;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + (kind === 'hat' ? 0.05 : 0.16));
    s.connect(f); f.connect(g); g.connect(this.out!);
    s.start(t); s.stop(t + 0.2);
    s.onended = () => { s.disconnect(); f.disconnect(); g.disconnect(); };
  }

  private playStep(step: number, t: number, sixteenth: number) {
    const p = this.profile!;
    const bar = Math.floor(step / 16) % p.progression.length;
    const deg = p.progression[bar];
    const rootSemi = p.scale[deg % p.scale.length] + 12 * Math.floor(deg / p.scale.length);
    const I = this.intensity;
    const beat = step % 16;

    // nappe : accord tenu au début de chaque mesure
    if (beat === 0) {
      [0, 7, 12 + (p.scale.includes(3) ? 3 : 4)].forEach((iv, k) => {
        const f = semis(p.root * 4, rootSemi + iv);
        this.tone(p.pad, f, t, sixteenth * 16, 0.035, this.filter!, k * 7 - 7);
        this.tone(p.pad, f, t, sixteenth * 16, 0.025, this.filter!, 9 - k * 5);
      });
    }
    // basse : croches
    if (beat % 2 === 0) {
      const oct = beat % 8 === 6 ? 12 : 0;
      this.tone('sawtooth', semis(p.root, rootSemi + oct), t, sixteenth * 1.6, 0.09 + I * 0.04, this.filter!);
    }
    // arpège : apparaît avec l'intensité
    if (I > 0.15 || beat % 4 === 0) {
      if (this.rand() < 0.45 + I * 0.4) {
        const deg2 = Math.floor(this.rand() * p.scale.length);
        const f = semis(p.root * 8, rootSemi + p.scale[deg2]);
        this.tone(p.lead, f, t, sixteenth * 0.9, 0.018 + I * 0.02, this.delay!);
        this.tone(p.lead, f, t, sixteenth * 0.9, 0.012 + I * 0.015, this.filter!);
      }
    }
    // percussions
    if (I > 0.3 && beat % 4 === 0) this.perc(t, 'kick', 0.35 * I);
    if (I > 0.5 && (beat === 4 || beat === 12)) this.perc(t, 'snare', 0.18 * I);
    if (beat % 2 === 1) this.perc(t, 'hat', 0.03 + I * 0.05);
  }
}

export const music = new MusicPlayer();
