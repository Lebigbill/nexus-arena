'use client';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type Quality = 'low' | 'medium' | 'high';
export type Layout = 'azerty' | 'qwerty';

export interface KeyBindings {
  forward: string; back: string; left: string; right: string;
  jump: string; sprint: string; ability: string; defense: string; reload: string; scoreboard: string;
}

export const LAYOUT_PRESETS: Record<Layout, KeyBindings> = {
  azerty: { forward: 'KeyW', back: 'KeyS', left: 'KeyA', right: 'KeyD', jump: 'Space', sprint: 'ShiftLeft', ability: 'KeyE', defense: 'KeyF', reload: 'KeyR', scoreboard: 'Tab' },
  qwerty: { forward: 'KeyW', back: 'KeyS', left: 'KeyA', right: 'KeyD', jump: 'Space', sprint: 'ShiftLeft', ability: 'KeyE', defense: 'KeyF', reload: 'KeyR', scoreboard: 'Tab' },
};
// NB : on utilise `event.code` (position physique de la touche). Sur AZERTY, la touche
// physique "KeyW" est le Z, "KeyA" est le Q : ZQSD et WASD fonctionnent donc nativement.
// La touche défense accepte F et, en AZERTY, la touche physique "KeyQ" (le A).

interface SettingsState {
  sensitivity: number;   // 0.1 – 3
  invertY: boolean;
  masterVolume: number;  // 0 – 1
  musicVolume: number;
  sfxVolume: number;
  quality: Quality;
  fov: number;           // 60 – 110
  showFps: boolean;
  layout: Layout;
  set: (patch: Partial<Omit<SettingsState, 'set' | 'reset'>>) => void;
  reset: () => void;
}

const DEFAULTS = {
  sensitivity: 1, invertY: false, masterVolume: 0.8, musicVolume: 0.5, sfxVolume: 0.9,
  quality: 'medium' as Quality, fov: 85, showFps: false, layout: 'azerty' as Layout,
};

export const useSettings = create<SettingsState>()(
  persist(
    (set) => ({
      ...DEFAULTS,
      set: (patch) => set(patch),
      reset: () => set(DEFAULTS),
    }),
    { name: 'nexus-settings' },
  ),
);
