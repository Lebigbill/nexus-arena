'use client';
import dynamic from 'next/dynamic';
import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { LoadingOverlay } from '@/components/ui/LoadingScreen';
import { MAPS, MODES, type MapId, type ModeId } from '@/lib/game/config';

const TrainingClient = dynamic(() => import('@/components/game/TrainingClient'), {
  ssr: false,
  loading: () => <LoadingOverlay label="Initialisation du moteur" />,
});

function GameInner() {
  const params = useSearchParams();
  const m = params.get('map');
  const map: MapId = m && m in MAPS ? (m as MapId) : 'neo_tokyo';
  const md = params.get('mode');
  const mode: ModeId = md && md in MODES ? (md as ModeId) : 'deathmatch';
  const bots = Math.max(0, Math.min(7, Number(params.get('bots') ?? 4) || 0));
  const d = params.get('difficulty');
  const difficulty = d === 'easy' || d === 'hard' ? d : 'normal';
  const duration = Math.max(1, Math.min(30, Number(params.get('duration') ?? 10) || 10));
  return <TrainingClient params={{ map, mode, bots, difficulty, duration }} />;
}

export default function GamePage() {
  return (
    <Suspense fallback={<LoadingOverlay label="Initialisation" />}>
      <GameInner />
    </Suspense>
  );
}
