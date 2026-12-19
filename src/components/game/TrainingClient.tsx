'use client';
import { useEffect, useState, useSyncExternalStore } from 'react';
import GameCanvas from './GameCanvas';
import { LoadingOverlay } from '@/components/ui/LoadingScreen';
import type { MapId, ModeId } from '@/lib/game/config';
import type { Rank } from '@/lib/supabase/types';
import { NetSession } from '@/net/session';
import { useAuth } from '@/store/auth';
import { activeLoadout, useLoadout } from '@/store/loadout';
import { makeBots, type BotSpec } from '@/game/TrainingBots';
import type { Difficulty } from '@/game/Bot';

export interface TrainingParams { map: MapId; mode: ModeId; bots: number; difficulty: Difficulty; duration: number }

/**
 * Entraînement : une session « solo » (aucun pair) dont le joueur est l'hôte.
 * Les bots sont inscrits au tableau des scores ; chrono, modes et écran de fin
 * fonctionnent donc exactement comme en ligne.
 */
export default function TrainingClient({ params }: { params: TrainingParams }) {
  const profile = useAuth((s) => s.profile);
  const lo = useLoadout();
  const [state, setState] = useState<{ session: NetSession; bots: BotSpec[] } | null>(null);

  useEffect(() => {
    const code = `SOLO${Math.random().toString(36).slice(2, 8).toUpperCase()}`.slice(0, 10);
    const s = new NetSession(code, {
      id: profile?.id ?? 'player', name: profile?.username ?? 'VOUS', color: profile?.avatar_color ?? '#00f0ff',
      rank: (profile?.rank ?? 'Bronze') as Rank, level: profile?.level ?? 1, cls: lo.classId, wpn: lo.weaponId, def: lo.defenseId, ld: activeLoadout(),
    }, true, null, { name: 'Entraînement', map: params.map, mode: params.mode, duration: params.duration, maxPlayers: 8, isPrivate: true }, '');
    s.solo = true;
    const bots = makeBots(params.bots);
    let cancelled = false;
    s.connect().then(() => {
      if (cancelled) return;
      s.startMatch(bots);
      if (new URLSearchParams(window.location.search).has('debug')) (window as unknown as { __net: NetSession }).__net = s;
      setState({ session: s, bots });
    });
    return () => { cancelled = true; s.leave(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!state) return <LoadingOverlay label="Initialisation de l’entraînement" />;
  return <TrainingGame session={state.session} bots={state.bots} difficulty={params.difficulty} />;
}

function TrainingGame({ session, bots, difficulty }: { session: NetSession; bots: BotSpec[]; difficulty: Difficulty }) {
  useSyncExternalStore(session.subscribe, session.getVersion, session.getVersion);
  // « Rejouer » : le salon solo relance aussitôt une nouvelle partie
  useEffect(() => {
    if (session.roomPhase === 'lobby') session.startMatch(bots);
  }, [session, bots, session.roomPhase]);
  if (!session.match || session.roomPhase === 'lobby') return <LoadingOverlay label="Nouvelle partie" />;
  return <GameCanvas key={session.match.id} mapId={session.match.map} session={session} training={{ bots, difficulty }} />;
}
