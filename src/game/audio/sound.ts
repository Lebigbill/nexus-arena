'use client';
import * as THREE from 'three';
import { useSettings } from '@/store/settings';
import { ALL_SOUNDS, renderSound, type SoundId } from './synth';

/**
 * Moteur audio : un AudioContext partagé, trois bus (master / sfx / musique),
 * sons positionnels (PannerNode) et limitation du nombre de voix.
 * Le contexte n'est créé qu'après une interaction (politique d'autoplay).
 */
let ctx: AudioContext | null = null;
let master: GainNode, sfxBus: GainNode, musicBus: GainNode, comp: DynamicsCompressorNode;
const buffers = new Map<SoundId, AudioBuffer>();
const lastPlayed = new Map<SoundId, number>();
let voices = 0;
const MAX_VOICES = 28;

/** Intervalle minimal entre deux lectures du même son (évite la saturation). */
const MIN_GAP: Partial<Record<SoundId, number>> = {
  hit: 0.05, headshot: 0.05, fire_plasma: 0.03, fire_arc_cannon: 0.05, fire_flux_smg: 0.02, fire_burst_rifle: 0.02, hurt: 0.12, jet: 0.22, ui_hover: 0.04,
  explosion: 0.04, empty: 0.15, bubble: 0.1,
};

function applyVolumes() {
  if (!ctx) return;
  const s = useSettings.getState();
  const t = ctx.currentTime;
  master.gain.setTargetAtTime(s.masterVolume, t, 0.05);
  sfxBus.gain.setTargetAtTime(s.sfxVolume, t, 0.05);
  musicBus.gain.setTargetAtTime(s.musicVolume * 0.55, t, 0.05);
}

function buffer(id: SoundId): AudioBuffer {
  let b = buffers.get(id);
  if (!b) {
    const data = renderSound(id, ctx!.sampleRate);
    b = ctx!.createBuffer(1, data.length, ctx!.sampleRate);
    b.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
    buffers.set(id, b);
  }
  return b;
}

/** Pré-calcule les sons par petits paquets pour ne pas bloquer une image. */
function warmup() {
  const queue = ALL_SOUNDS.filter((id) => !buffers.has(id));
  const step = () => {
    const t0 = performance.now();
    while (queue.length && performance.now() - t0 < 6) buffer(queue.shift()!);
    if (queue.length) setTimeout(step, 30);
  };
  setTimeout(step, 50);
}

export const audio = {
  /** Crée / réveille le contexte audio (à appeler sur un geste utilisateur). */
  unlock() {
    if (typeof window === 'undefined') return;
    if (!ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      ctx = new AC({ latencyHint: 'interactive' });
      comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14; comp.knee.value = 12; comp.ratio.value = 4;
      comp.attack.value = 0.004; comp.release.value = 0.2;
      master = ctx.createGain();
      sfxBus = ctx.createGain();
      musicBus = ctx.createGain();
      sfxBus.connect(comp);
      musicBus.connect(comp);
      comp.connect(master);
      master.connect(ctx.destination);
      ctx.listener.positionX && (ctx.listener.positionX.value = 0);
      applyVolumes();
      useSettings.subscribe(applyVolumes);
      warmup();
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  },
  get ctx() { return ctx; },
  get musicBus() { return musicBus; },
  get ready() { return !!ctx && ctx.state === 'running'; },

  /**
   * Joue un son. `pos` = null → son « dans la tête » (joueur local, interface) ;
   * sinon son spatialisé dans le monde.
   */
  play(id: SoundId, pos?: THREE.Vector3 | null, opts: { volume?: number; rate?: number; jitter?: number } = {}) {
    if (!ctx || ctx.state !== 'running' || voices >= MAX_VOICES) return;
    const now = ctx.currentTime;
    const gap = MIN_GAP[id] ?? 0.02;
    if (now - (lastPlayed.get(id) ?? -1) < gap) return;
    lastPlayed.set(id, now);

    const src = ctx.createBufferSource();
    src.buffer = buffer(id);
    const jitter = opts.jitter ?? 0.06;
    src.playbackRate.value = (opts.rate ?? 1) * (1 + (Math.random() - 0.5) * 2 * jitter);
    const g = ctx.createGain();
    g.gain.value = opts.volume ?? 1;
    src.connect(g);
    let tail: AudioNode = g;
    if (pos) {
      const p = ctx.createPanner();
      p.panningModel = 'equalpower';
      p.distanceModel = 'inverse';
      p.refDistance = 4;
      p.rolloffFactor = 1.3;
      p.maxDistance = 120;
      p.positionX.value = pos.x; p.positionY.value = pos.y; p.positionZ.value = pos.z;
      g.connect(p);
      tail = p;
    }
    tail.connect(sfxBus);
    voices++;
    src.onended = () => { voices--; src.disconnect(); tail.disconnect(); };
    src.start();
  },

  /** Place l'auditeur sur la caméra. */
  setListener(cam: THREE.Camera) {
    if (!ctx) return;
    const l = ctx.listener;
    const p = cam.position;
    const f = _fwd.set(0, 0, -1).applyQuaternion(cam.quaternion);
    const u = _up.set(0, 1, 0).applyQuaternion(cam.quaternion);
    const t = ctx.currentTime;
    if (l.positionX) {
      l.positionX.setTargetAtTime(p.x, t, 0.02); l.positionY.setTargetAtTime(p.y, t, 0.02); l.positionZ.setTargetAtTime(p.z, t, 0.02);
      l.forwardX.setTargetAtTime(f.x, t, 0.02); l.forwardY.setTargetAtTime(f.y, t, 0.02); l.forwardZ.setTargetAtTime(f.z, t, 0.02);
      l.upX.setTargetAtTime(u.x, t, 0.02); l.upY.setTargetAtTime(u.y, t, 0.02); l.upZ.setTargetAtTime(u.z, t, 0.02);
    } else {
      l.setPosition(p.x, p.y, p.z);
      l.setOrientation(f.x, f.y, f.z, u.x, u.y, u.z);
    }
  },
};

const _fwd = new THREE.Vector3();
const _up = new THREE.Vector3();

/** Raccourci : son d'un tireur (local → non spatialisé). */
export function playAt(id: SoundId, isLocal: boolean, pos: THREE.Vector3, volume = 1) {
  audio.play(id, isLocal ? null : pos, { volume });
}

// Déverrouillage automatique au premier geste, et clics d'interface.
if (typeof window !== 'undefined') {
  const unlock = () => audio.unlock();
  window.addEventListener('pointerdown', unlock, { capture: true });
  window.addEventListener('keydown', unlock, { capture: true });
  window.addEventListener('click', (e) => {
    const el = (e.target as HTMLElement | null)?.closest?.('button, a, [role=button], select');
    if (el && !(el as HTMLButtonElement).disabled) audio.play('ui_click', null, { jitter: 0.02 });
  }, { capture: true });
}
