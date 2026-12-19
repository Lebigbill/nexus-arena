'use client';
import { useProgress } from '@react-three/drei';

/** Écran de chargement plein écran (à placer HORS du <Canvas>). */
export default function LoadingScreen({ label = 'Initialisation du Nexus' }: { label?: string }) {
  const { progress, active } = useProgress();
  if (!active && progress >= 100) return null;
  return <LoadingOverlay label={label} progress={progress} />;
}

export function LoadingOverlay({ label, progress }: { label: string; progress?: number }) {
  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-void">
      <div className="relative h-24 w-24">
        <div className="absolute inset-0 animate-spin rounded-full border-2 border-cyan-neon/20 border-t-cyan-neon" />
        <div className="absolute inset-3 animate-spin rounded-full border-2 border-magenta-neon/20 border-b-magenta-neon [animation-direction:reverse] [animation-duration:1.4s]" />
      </div>
      <p className="mt-8 font-display text-sm uppercase tracking-[0.35em] text-cyan-neon animate-flicker">{label}</p>
      {progress !== undefined && (
        <div className="mt-4 h-1 w-64 overflow-hidden bg-white/10">
          <div className="h-full bg-gradient-to-r from-cyan-neon to-magenta-neon transition-all" style={{ width: `${progress}%` }} />
        </div>
      )}
    </div>
  );
}
