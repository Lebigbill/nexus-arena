'use client';
import { create } from 'zustand';
import { getSupabase, supabaseConfigured } from '@/lib/supabase/client';
import { refreshProfile } from '@/components/AuthProvider';
import { useAuth } from '@/store/auth';
import { MODES } from '@/lib/game/config';
import { xpBreakdown, type XpLine } from '@/lib/progression';
import { entities } from '@/game/combat/entities';
import type { NetSession } from './session';

/**
 * Enregistrement du résultat d'une partie en ligne.
 * Chaque joueur connecté envoie SA ligne une seule fois par match.id ;
 * le serveur recalcule l'XP et contrôle les valeurs (voir schema.sql §7).
 */
export type ResultStatus =
  | 'idle'
  | 'training'       // entraînement : non comptabilisé
  | 'guest'          // salle locale / non connecté
  | 'sending'
  | 'saved'
  | 'error';

export interface MatchResultState {
  matchId: string | null;
  status: ResultStatus;
  error?: string;
  lines: XpLine[];
  /** XP estimée côté client (barème identique au serveur). */
  estimate: number;
  /** XP réellement accordée par le serveur. */
  xp: number | null;
  xpBefore: number;
  xpAfter: number;
}

export const useMatchResult = create<MatchResultState>(() => ({
  matchId: null, status: 'idle', lines: [], estimate: 0, xp: null, xpBefore: 0, xpAfter: 0,
}));

const ERRORS: Record<string, string> = {
  'already submitted': 'Résultat déjà enregistré pour cette partie.',
  'rate limited': 'Trop d’envois rapprochés — partie non comptabilisée.',
  'match too short': 'Partie trop courte (moins de 30 s) — non comptabilisée.',
  'not authenticated': 'Session expirée — reconnectez-vous.',
};

export function myOutcome(session: NetSession) {
  const m = session.match!;
  const me = m.scores[session.me.id];
  const teams = MODES[m.mode].teams;
  const won = m.winner != null && (teams ? m.winner === me?.team : m.winner === session.me.id);
  return { me, won, mvp: m.mvp === session.me.id, durationS: Math.round(m.duration * 60 - m.remaining) };
}

/** Appelé une fois quand la partie se termine (idempotent par match.id). */
export async function reportMatchEnd(session: NetSession) {
  const m = session.match;
  if (!m || !m.ended) return;
  if (useMatchResult.getState().matchId === m.id) return;

  const { me, won, mvp, durationS } = myOutcome(session);
  if (!me) return;
  const { lines, total } = xpBreakdown({
    kills: me.k, assists: me.a, objectives: m.mode === 'core_capture' || m.mode === 'control_zone' ? me.o : 0,
    won, mvp, durationS,
  });
  const auth = useAuth.getState();
  const xpBefore = auth.profile?.xp ?? 0;
  const base = { matchId: m.id, lines, estimate: total, xp: null, xpBefore, xpAfter: xpBefore + total };

  if (session.solo) { useMatchResult.setState({ ...base, status: 'training' }); return; }
  const sb = getSupabase();
  if (session.local || !supabaseConfigured || !sb || !auth.session || auth.session.user.id !== session.me.id) {
    useMatchResult.setState({ ...base, status: 'guest' });
    return;
  }

  useMatchResult.setState({ ...base, status: 'sending' });
  const local = entities.get('local');
  const { data, error } = await sb.rpc('submit_match_result', {
    p_match_id: m.id,
    p_lobby_code: session.code,
    p_map: m.map,
    p_mode: m.mode,
    p_duration_s: durationS,
    p_team: me.team ?? null,
    p_class_id: session.me.cls,
    p_weapon_id: session.me.wpn,
    p_defense_id: session.me.def,
    p_kills: me.k,
    p_deaths: me.d,
    p_assists: me.a,
    p_damage: Math.round(me.dmg),
    p_damage_taken: Math.round(local?.stats.damageTaken ?? 0),
    p_shots_fired: me.fired,
    p_shots_hit: me.hit,
    p_objectives: me.o,
    p_won: won,
    p_is_mvp: mvp,
    p_winner: m.winner ?? null,
    p_player_count: Object.values(m.scores).filter((s) => !s.bot).length,
  });
  if (useMatchResult.getState().matchId !== m.id) return; // une autre partie a commencé
  if (error) {
    const key = Object.keys(ERRORS).find((k) => error.message.includes(k));
    useMatchResult.setState({ status: 'error', error: key ? ERRORS[key] : `Enregistrement impossible : ${error.message}` });
    return;
  }
  const xp = typeof data === 'number' ? data : total;
  await refreshProfile(auth.session.user.id);
  const after = useAuth.getState().profile?.xp ?? xpBefore + xp;
  useMatchResult.setState({ status: 'saved', xp, xpAfter: after });
}
