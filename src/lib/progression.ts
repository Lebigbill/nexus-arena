import type { Rank } from './supabase/types';

/** XP cumulée nécessaire pour atteindre le niveau `level` (identique à la fonction SQL). */
export function xpForLevel(level: number): number {
  if (level <= 1) return 0;
  return Math.round(100 * Math.pow(level - 1, 1.6));
}

export function levelFromXp(xp: number): number {
  let lvl = 1;
  while (lvl < 100 && xp >= xpForLevel(lvl + 1)) lvl++;
  return lvl;
}

export function levelProgress(xp: number) {
  const level = levelFromXp(xp);
  const cur = xpForLevel(level);
  const next = xpForLevel(level + 1);
  return { level, current: xp - cur, needed: next - cur, ratio: (xp - cur) / Math.max(1, next - cur) };
}

export function rankFromLevel(level: number): Rank {
  if (level >= 50) return 'Nexus';
  if (level >= 35) return 'Platine';
  if (level >= 20) return 'Or';
  if (level >= 10) return 'Argent';
  return 'Bronze';
}

export const RANK_STYLE: Record<Rank, { color: string; glow: string }> = {
  Bronze: { color: '#cd7f32', glow: 'rgba(205,127,50,.5)' },
  Argent: { color: '#c9d6e3', glow: 'rgba(201,214,227,.5)' },
  Or: { color: '#ffd24a', glow: 'rgba(255,210,74,.55)' },
  Platine: { color: '#7ff6ff', glow: 'rgba(127,246,255,.55)' },
  Nexus: { color: '#ff2bd6', glow: 'rgba(255,43,214,.7)' },
};

/* ------------------------------------------------------------------ */
/*  Barème d'XP — identique à public.submit_match_result() (SQL)       */
/* ------------------------------------------------------------------ */
export interface XpInput {
  kills: number; assists: number; objectives: number;
  won: boolean; mvp: boolean; durationS: number;
}
export interface XpLine { label: string; value: number }

export const XP_RULES = {
  participation: 50, kill: 20, assist: 8, objective: 40, win: 150, mvp: 75, perMinute: 5,
} as const;

export function xpBreakdown(i: XpInput): { lines: XpLine[]; total: number } {
  const minutes = Math.floor(Math.max(0, Math.min(i.durationS, 1800)) / 60);
  const lines: XpLine[] = [
    { label: 'Participation', value: XP_RULES.participation },
    { label: `Éliminations ×${i.kills}`, value: i.kills * XP_RULES.kill },
    { label: `Assistances ×${i.assists}`, value: i.assists * XP_RULES.assist },
    { label: `Objectifs ×${i.objectives}`, value: i.objectives * XP_RULES.objective },
    { label: 'Victoire', value: i.won ? XP_RULES.win : 0 },
    { label: 'MVP', value: i.mvp ? XP_RULES.mvp : 0 },
    { label: `Temps de jeu (${minutes} min)`, value: minutes * XP_RULES.perMinute },
  ].filter((l) => l.value > 0 || l.label === 'Participation');
  return { lines, total: lines.reduce((s, l) => s + l.value, 0) };
}

/** Rang suivant et niveau requis (null au rang maximal). */
export function nextRank(level: number): { rank: Rank; level: number } | null {
  const steps: [number, Rank][] = [[10, 'Argent'], [20, 'Or'], [35, 'Platine'], [50, 'Nexus']];
  for (const [lvl, rank] of steps) if (level < lvl) return { rank, level: lvl };
  return null;
}
