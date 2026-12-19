'use client';
import dynamic from 'next/dynamic';
import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { LoadingOverlay } from '@/components/ui/LoadingScreen';

// Le salon et le jeu manipulent WebGL, BroadcastChannel et Realtime : rendu client uniquement.
const RoomClient = dynamic(() => import('@/components/room/RoomClient'), {
  ssr: false,
  loading: () => <LoadingOverlay label="Connexion à la salle" />,
});

function RoomInner() {
  const params = useSearchParams();
  const code = (params.get('code') ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  const local = params.get('local') === '1';
  return <RoomClient key={`${code}-${local}`} code={code} local={local} />;
}

export default function RoomPage() {
  return (
    <Suspense fallback={<LoadingOverlay label="Connexion à la salle" />}>
      <RoomInner />
    </Suspense>
  );
}
