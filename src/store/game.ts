'use client';
import { create } from 'zustand';

export type GamePhase = 'loading' | 'ready' | 'playing' | 'paused' | 'dead';

export interface KillFeedEntry { id: number; killer: string | null; killerColor: string; victim: string; victimColor: string; cause: string; headshot: boolean; mine: boolean }

interface GameState {
  phase: GamePhase;
  // vitals
  hp: number; maxHp: number; shield: number; maxShield: number; energy: number; maxEnergy: number;
  bubble: number;
  // déplacement
  speed: number; grounded: boolean; aiming: boolean;
  // arme
  ammo: number; reserve: number; magazine: number; heat: number; overheated: boolean;
  reloading: number; // progression 0..1, -1 si pas de rechargement
  charge: number;
  /** Arme en main et autre arme de l'équipement. */
  activeWeapon: string | null; otherWeapon: string | null; slot: number;
  /** Équipement choisi pour la prochaine réapparition (index), null = inchangé. */
  nextLoadout: number | null;
  // capacités : temps restant de recharge (s) et ratio actif
  abilityCd: number; abilityActive: boolean; defenseCd: number; defenseActive: boolean;
  techMode: 'drone' | 'turret' | null;
  cloaked: boolean; boosted: boolean; hovering: boolean;
  // méta
  fps: number;
  deaths: number; kills: number;
  killFeed: KillFeedEntry[];
  hitmarker: { id: number; kill: boolean; headshot: boolean } | null;
  damageDirs: { id: number; angle: number }[];
  scoreboardOpen: boolean;
  killedBy: string | null;
  toast: { text: string; id: number } | null;
  /** Grande annonce centrale (multi-éliminations, séries). */
  announce: { title: string; sub?: string; color: string; id: number } | null;
  respawnAt: number;
  /** Hors de la zone (Dernier Survivant). */
  outOfZone: boolean;
  /** Éliminé définitivement : mode spectateur. */
  spectating: boolean;
  /** Effet de map affiché à l'écran (tempête, alerte de sas, plasma…). */
  hazard: string | null;
  set: (p: Partial<GameState>) => void;
  showToast: (text: string) => void;
  pushKill: (k: Omit<KillFeedEntry, 'id'>) => void;
  pushDamageDir: (angle: number) => void;
  resetRun: (hp: number, shield: number, energy: number) => void;
}

let uid = 1;

export const useGame = create<GameState>((set) => ({
  phase: 'loading',
  hp: 100, maxHp: 100, shield: 50, maxShield: 50, energy: 100, maxEnergy: 100, bubble: 0,
  speed: 0, grounded: true, aiming: false,
  ammo: 0, reserve: 0, magazine: 0, heat: 0, overheated: false, reloading: -1, charge: 0,
  activeWeapon: null, otherWeapon: null, slot: 0, nextLoadout: null,
  abilityCd: 0, abilityActive: false, defenseCd: 0, defenseActive: false, techMode: null,
  cloaked: false, boosted: false, hovering: false,
  fps: 0, deaths: 0, kills: 0,
  killFeed: [], hitmarker: null, damageDirs: [], scoreboardOpen: false, killedBy: null,
  toast: null, announce: null, respawnAt: 0, outOfZone: false, spectating: false, hazard: null,
  set: (p) => set(p),
  showToast: (text) => set({ toast: { text, id: uid++ } }),
  pushKill: (k) => set((s) => ({ killFeed: [...s.killFeed.slice(-5), { ...k, id: uid++ }] })),
  pushDamageDir: (angle) => set((s) => ({ damageDirs: [...s.damageDirs.slice(-4), { id: uid++, angle }] })),
  resetRun: (hp, shield, energy) =>
    set({ hp, maxHp: hp, shield, maxShield: shield, energy, maxEnergy: energy, deaths: 0, kills: 0, killFeed: [], phase: 'ready' }),
}));
