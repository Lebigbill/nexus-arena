export type Rank = 'Bronze' | 'Argent' | 'Or' | 'Platine' | 'Nexus';

export interface Profile {
  id: string;
  username: string;
  avatar_color: string;
  xp: number;
  level: number;
  rank: Rank;
  created_at: string;
  /** Cosmétiques du pass de combat équipés (identifiants). */
  cosmetics?: Partial<Record<'armor' | 'weapon' | 'trail' | 'title' | 'banner', string>>;
}

export interface PlayerStats {
  user_id: string;
  games_played: number;
  wins: number;
  kills: number;
  deaths: number;
  assists: number;
  shots_fired: number;
  shots_hit: number;
  damage_dealt: number;
  damage_taken: number;
  objectives: number;
  playtime_seconds: number;
  class_usage: Record<string, number>;
  weapon_usage: Record<string, number>;
}

export interface LeaderboardRow {
  id: string;
  username: string;
  avatar_color: string;
  level: number;
  rank: Rank;
  xp: number;
  games_played: number;
  wins: number;
  kills: number;
  deaths: number;
  kd: number;
  accuracy?: number;
}

export interface MatchPlayerRow {
  match_id: string;
  class_id: string;
  weapon_id: string;
  kills: number;
  deaths: number;
  assists?: number;
  won: boolean;
  is_mvp?: boolean;
  xp_gained: number;
  created_at: string;
  matches: { map: string; mode: string } | null;
}

export interface ModeStatsRow {
  user_id: string;
  mode: string;
  games: number;
  wins: number;
  kills: number;
  deaths: number;
  xp: number;
}
