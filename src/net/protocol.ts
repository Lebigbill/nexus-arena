import type { Equipped } from '@/lib/battlepass';
import type { ClassId, CustomLoadout, DefenseId, MapId, ModeId, WeaponId } from '@/lib/game/config';
import type { Rank } from '@/lib/supabase/types';

/** Fréquence d'envoi de l'état des joueurs. */
export const TICK_HZ = 20;
/** Retard d'interpolation des joueurs distants (ms). */
export const INTERP_DELAY = 100;
/** Délai sans nouvelles avant de considérer un pair inactif (ms). */
export const STALE_AFTER = 4000;

export type NetTeam = 'red' | 'cyan';

export interface RoomSettings {
  name: string;
  map: MapId;
  mode: ModeId;
  duration: number;     // minutes
  maxPlayers: number;
  isPrivate: boolean;
}

/** Métadonnées de présence (diffusées à tous, mises à jour au changement). */
export interface PeerMeta {
  id: string;
  name: string;
  color: string;
  rank: Rank;
  level: number;
  cls: ClassId;
  wpn: WeaponId;
  def: DefenseId;
  /** Équipement personnalisé complet (armes, accessoires, modules). */
  ld?: CustomLoadout;
  ready: boolean;
  joinedAt: number;
  phase: 'lobby' | 'playing';
  /** Cosmétiques du pass de combat (identifiants, validés à l'affichage). */
  cos?: Equipped;
  /** Seul l'hôte publie les réglages de la salle. */
  settings?: RoomSettings;
}

/** Bits du champ `f` d'un tick. */
export const FLAG = { cloak: 1, bubble: 2, invuln: 4, boost: 8, hover: 16, deflect: 32, regen: 64 } as const;

export type V3 = [number, number, number];

/** Événements de jeu, regroupés dans le tick (≤ 50 ms de latence ajoutée). */
export type NetEvent =
  | { k: 'fire'; w: WeaponId; o: V3; d: V3; mz: V3; c?: number; pts?: V3[] }
  | { k: 'hit'; to: string; dmg: number; c: string; hs?: 1; is?: 1; fr?: V3 }
  | { k: 'push'; to: string; v: V3 }
  | { k: 'death'; by: string | null; c: string; hs?: 1; as: string[] }
  | { k: 'dep'; kind: 'wall' | 'turret' | 'drone'; pos: V3; yaw: number; dur: number; color: string }
  | { k: 'pick'; idx: number }
  | { k: 'fx'; n: 'seismic' | 'phase'; p: V3; q?: V3 };

/** État d'un joueur envoyé à 20 Hz. */
export interface TickMsg {
  i: string;           // id
  t: number;           // horodatage expéditeur (ms, Date.now)
  s: number[];         // [x, y, z, vx, vy, vz, yaw, pitch]
  h: number;           // PV
  sh: number;          // bouclier
  a: 0 | 1;            // vivant
  f: number;           // drapeaux FLAG
  b: number;           // PV de la bulle
  p: number;           // ping (ms)
  st: [number, number, number]; // dégâts, tirs, touches (cumul de la partie)
  w?: WeaponId;        // arme en main
  e?: NetEvent[];
  m?: MatchState;      // hôte uniquement, ~1 Hz
}

export interface ScoreRow {
  id: string;
  name: string;
  cls: ClassId;
  wpn: WeaponId;
  team: NetTeam | null;
  k: number; d: number; a: number;
  dmg: number; fired: number; hit: number;
  /** Objectifs (captures, retours de noyau, prises de zone). */
  o: number;
  connected: boolean;
  /** Éliminé définitivement (Dernier Survivant). */
  out?: boolean;
  bot?: boolean;
}

/** Noyau d'une équipe (Capture de Noyau). */
export interface CoreState { s: 'home' | 'carried' | 'dropped'; by?: string; p: V3; t?: number }
/** Zone de contrôle : progression -1 (Rouge) … +1 (Cyan), propriétaire. */
export interface ZoneState { p: number; o: NetTeam | null }
/** État des objectifs, calculé par l'hôte et diffusé avec le match. */
export interface ObjState { cores?: Record<NetTeam, CoreState>; zones?: ZoneState[] }

export interface MatchState {
  id: string;
  map: MapId;
  mode: ModeId;
  duration: number;
  remaining: number;           // secondes restantes (décompté par l'hôte)
  scores: Record<string, ScoreRow>;
  teams: Record<string, NetTeam>;
  teamScore: Record<NetTeam, number>;
  ended: boolean;
  winner?: string | null;      // id joueur, 'red', 'cyan' ou null (égalité)
  mvp?: string | null;
  obj?: ObjState;
}

export interface ChatMsg { id: string; from: string; name: string; color: string; text: string; t: number; system?: boolean }

/** Messages hors tick (salon, hôte). */
export type RoomMessage =
  | { type: 'chat'; msg: ChatMsg }
  | { type: 'status'; i: string; p: number }
  | { type: 'start'; match: MatchState }
  | { type: 'sync_req'; i: string }
  | { type: 'sync'; to: string; match: MatchState }
  | { type: 'match'; match: MatchState }
  | { type: 'end'; match: MatchState }
  | { type: 'lobby' };

export const r2 = (n: number) => Math.round(n * 100) / 100;
export const v3 = (v: { x: number; y: number; z: number }): V3 => [r2(v.x), r2(v.y), r2(v.z)];
