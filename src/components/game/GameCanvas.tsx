'use client';
import { Canvas, useFrame } from '@react-three/fiber';
import { Physics } from '@react-three/rapier';
import { Bloom, BrightnessContrast, EffectComposer, HueSaturation, N8AO, SMAA, Vignette, ChromaticAberration, Noise } from '@react-three/postprocessing';
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { PerformanceMonitor } from '@react-three/drei';
import * as THREE from 'three';
import Player from '@/game/Player';
import PlayerCombat from '@/game/PlayerCombat';
import CombatSystem from '@/game/CombatSystem';
import TrainingBots, { type BotSpec } from '@/game/TrainingBots';
import ModeSystem from '@/game/modes/ModeSystem';
import RemotePlayers from '@/game/RemotePlayers';
import NetSync from '@/game/NetSync';
import type { NetSession } from '@/net/session';
import type { Difficulty } from '@/game/Bot';
import { useAuth } from '@/store/auth';
import { input } from '@/game/input';
import { getMap } from '@/game/maps';
import { MAPS, sanitizeLoadout, type MapId } from '@/lib/game/config';
import { useGame } from '@/store/game';
import { activeLoadout } from '@/store/loadout';
import { useSettings } from '@/store/settings';
import HUD from './HUD';
import AudioSystem from '@/game/audio/AudioSystem';
import { MapEnvironment, RealismPass } from '@/game/Realism';

/** Signale que la physique (WASM) et la scène sont prêtes. */
function ReadySignal() {
  const frames = useRef(0);
  useFrame(() => {
    frames.current++;
    if (frames.current === 3 && useGame.getState().phase === 'loading') useGame.getState().set({ phase: 'ready' });
  });
  return null;
}

function FpsMeter() {
  const acc = useRef({ t: 0, n: 0 });
  useFrame((_, dt) => {
    acc.current.t += dt;
    acc.current.n++;
    if (acc.current.t >= 0.5) {
      useGame.getState().set({ fps: Math.round(acc.current.n / acc.current.t) });
      acc.current = { t: 0, n: 0 };
    }
  });
  return null;
}

const DPR_RANGE: Record<'low' | 'medium' | 'high', [number, number]> = {
  low: [0.55, 0.85], medium: [0.75, 1.25], high: [1, 2],
};

export interface TrainingConfig { bots: BotSpec[]; difficulty: Difficulty }

/** Aberration chromatique très légère, sur les bords seulement (objectif réel). */
const CA_OFFSET = new THREE.Vector2(0.0007, 0.0007);

export default function GameCanvas({ mapId, training, session }: { mapId: MapId; training?: TrainingConfig; session?: NetSession }) {
  const profileName = useAuth((s) => s.profile?.username) ?? 'VOUS';
  const username = session ? session.me.name : profileName;
  const team = session?.match?.teams[session.me.id] ?? 'none';
  const container = useRef<HTMLDivElement>(null);
  const quality = useSettings((s) => s.quality);
  const fov = useSettings((s) => s.fov);
  // en ligne, l'équipement annoncé dans le salon fait foi
  const loadout = useMemo(() => session
    ? sanitizeLoadout(session.me.ld ?? { classId: session.me.cls, primary: session.me.wpn, defenseId: session.me.def })
    : activeLoadout(),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  []);
  const map = getMap(mapId);
  const gravity = MAPS[map.id].gravity;
  const MapComponent = map.Component;
  // résolution adaptative : la plage dépend de la qualité, le moniteur ajuste
  // en continu selon les FPS mesurés (baisse si < 40-60 FPS, remonte sinon)
  const [dprMin, dprMax] = DPR_RANGE[quality];
  const [perf, setPerf] = useState(1);
  const dpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, dprMin + (dprMax - dprMin) * perf);

  useEffect(() => {
    useGame.getState().set({ phase: 'loading' });
    const el = container.current!;
    input.attach(el);
    input.onLockChange = (locked) => {
      const g = useGame.getState();
      if (locked && (g.phase === 'ready' || g.phase === 'paused')) g.set({ phase: 'playing' });
      if (!locked && g.phase === 'playing') g.set({ phase: 'paused' });
    };
    return () => {
      input.onLockChange = undefined;
      input.detach();
    };
  }, []);

  return (
    <div ref={container} className="fixed inset-0 z-[200] select-none bg-black" onClick={() => {
      const p = useGame.getState().phase;
      if (p === 'ready' || p === 'paused') input.lock();
    }}>
      <Canvas
        shadows={quality !== 'low' ? { type: THREE.PCFSoftShadowMap } : false}
        dpr={dpr}
        gl={{ antialias: quality !== 'low', powerPreference: 'high-performance', stencil: false }}
        camera={{ fov, near: 0.05, far: 600 }}
      >
        <PerformanceMonitor factor={1} step={0.2} flipflops={4} onChange={({ factor }) => setPerf(factor)} onFallback={() => setPerf(0)} />
        <Suspense fallback={null}>
          <Physics gravity={[0, gravity, 0]} timeStep="vary">
            <MapComponent quality={quality} />
            <CombatSystem layout={map.layout} />
            <Player name={username} team={team} loadout={loadout} layout={map.layout} gravity={gravity} />
            <PlayerCombat />
            {training && <TrainingBots bots={training.bots} teams={session?.match?.teams} difficulty={training.difficulty} layout={map.layout} gravity={gravity} />}
            {session && <ModeSystem session={session} layout={map.layout} />}
            {session && <RemotePlayers session={session} />}
            {session && <NetSync session={session} />}
            <ReadySignal />
            <AudioSystem mapId={map.id} />
          </Physics>
          {quality !== 'low' && <MapEnvironment mapId={map.id} quality={quality} />}
          <RealismPass quality={quality} />
          {quality === 'high' && (
            <EffectComposer multisampling={4} enableNormalPass={false}>
              <N8AO aoRadius={2} distanceFalloff={0.9} intensity={2.6} quality="high" aoSamples={16} denoiseSamples={8} />
              <Bloom intensity={1.0} luminanceThreshold={0.85} luminanceSmoothing={0.2} mipmapBlur />
              <HueSaturation saturation={0.06} />
              <BrightnessContrast contrast={0.07} />
              <ChromaticAberration offset={CA_OFFSET} radialModulation modulationOffset={0.45} />
              <Noise premultiply opacity={0.12} />
              <Vignette offset={0.3} darkness={0.65} />
            </EffectComposer>
          )}
          {quality === 'medium' && (
            <EffectComposer multisampling={0} enableNormalPass={false}>
              <N8AO aoRadius={1.4} distanceFalloff={0.8} intensity={1.8} quality="performance" halfRes />
              <Bloom intensity={0.8} luminanceThreshold={0.85} luminanceSmoothing={0.2} mipmapBlur />
              <BrightnessContrast contrast={0.05} />
              <Vignette offset={0.3} darkness={0.65} />
              <SMAA />
            </EffectComposer>
          )}
        </Suspense>
        <FpsMeter />
      </Canvas>
      <HUD mapId={map.id} requestedMap={mapId} layout={map.layout} session={session} />
    </div>
  );
}
