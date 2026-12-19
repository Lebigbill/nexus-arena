'use client';
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { TEAM_COLORS } from '@/lib/game/config';
import type { NetTeam, ObjState } from '@/net/protocol';
import type { NetSession } from '@/net/session';
import { useGame } from '@/store/game';
import { entities } from '../combat/entities';
import { applyDamage } from '../combat/damage';
import { LOCAL_ID } from '../Player';
import { simulationFrozen } from '../CombatSystem';
import type { MapLayout } from '../maps/types';
import { ZONE_LABELS, ZONE_RADIUS, createObjState, updateObjectives, type Participant } from './objectives';
import { matchRules, ringRadius } from './rules';
import { audio } from '@/game/audio/sound';

const teamName = (t: NetTeam) => (t === 'red' ? 'Rouge' : 'Cyan');

function labelTexture(text: string) {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const g = c.getContext('2d')!;
  g.font = 'bold 96px Orbitron, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#ffffff';
  g.shadowColor = '#ffffff'; g.shadowBlur = 12;
  g.fillText(text, 64, 70);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Messages à afficher quand l'état des objectifs change (identique pour tous les clients). */
function describeChanges(prev: ObjState | undefined, next: ObjState | undefined, names: (id: string) => string): string[] {
  const out: string[] = [];
  if (!prev || !next) return out;
  if (prev.cores && next.cores) {
    for (const t of ['red', 'cyan'] as NetTeam[]) {
      const a = prev.cores[t];
      const b = next.cores[t];
      if (a.s === b.s && a.by === b.by) continue;
      if (b.s === 'carried') out.push(`${names(b.by!)} vole le noyau ${teamName(t)} !`);
      else if (b.s === 'dropped') out.push(`Noyau ${teamName(t)} lâché`);
      else if (a.s === 'carried') out.push(`Noyau ${teamName(t)} capturé !`);
      else out.push(`Noyau ${teamName(t)} revenu à sa base`);
    }
  }
  if (prev.zones && next.zones) {
    next.zones.forEach((z, i) => {
      const before = prev.zones![i]?.o;
      if (z.o === before) return;
      out.push(z.o ? `Zone ${ZONE_LABELS[i]} capturée par l'équipe ${teamName(z.o)}` : `Zone ${ZONE_LABELS[i]} neutralisée`);
    });
  }
  return out;
}

// ------------------------------------------------------------------ Noyaux

function Pedestal({ pos, team }: { pos: [number, number, number]; team: NetTeam }) {
  const color = TEAM_COLORS[team];
  return (
    <group position={pos}>
      <mesh position={[0, 0.15, 0]}><cylinderGeometry args={[1.6, 1.9, 0.3, 24]} /><meshStandardMaterial color="#1c2033" metalness={0.8} roughness={0.3} /></mesh>
      <mesh position={[0, 0.32, 0]} rotation={[-Math.PI / 2, 0, 0]}><ringGeometry args={[1.25, 1.55, 40]} /><meshBasicMaterial color={color} toneMapped={false} /></mesh>
      <mesh position={[0, 8, 0]}><cylinderGeometry args={[0.08, 0.08, 16, 6]} /><meshBasicMaterial color={color} transparent opacity={0.35} toneMapped={false} depthWrite={false} /></mesh>
    </group>
  );
}

function Cores({ session }: { session: NetSession }) {
  const refs = { red: useRef<THREE.Group>(null), cyan: useRef<THREE.Group>(null) };
  useFrame(({ clock }) => {
    const cores = session.match?.obj?.cores;
    if (!cores) return;
    for (const t of ['red', 'cyan'] as NetTeam[]) {
      const g = refs[t].current;
      if (!g) continue;
      const c = cores[t];
      // au repos, le noyau flotte au-dessus du socle (au-dessus de la tête des joueurs)
      let x = c.p[0], y = c.p[1] + 2.6, z = c.p[2];
      if (c.s === 'carried' && c.by) {
        const e = entities.get(c.by === session.me.id ? LOCAL_ID : c.by);
        if (e) { x = e.position.x; y = e.position.y + 1.6; z = e.position.z; }
        g.visible = !(c.by === session.me.id); // pas devant la caméra du porteur
      } else g.visible = true;
      g.position.set(x, y + Math.sin(clock.elapsedTime * 2) * 0.12, z);
      g.rotation.y = clock.elapsedTime * 1.5;
      g.scale.setScalar(c.s === 'carried' ? 0.6 : 1);
    }
  });
  return (
    <>
      {(['red', 'cyan'] as NetTeam[]).map((t) => (
        <group key={t} ref={refs[t]}>
          <mesh><icosahedronGeometry args={[0.55, 0]} /><meshBasicMaterial color={TEAM_COLORS[t]} toneMapped={false} /></mesh>
          <mesh><icosahedronGeometry args={[0.8, 1]} /><meshBasicMaterial color={TEAM_COLORS[t]} wireframe transparent opacity={0.5} toneMapped={false} /></mesh>
          <pointLight color={TEAM_COLORS[t]} intensity={12} distance={9} />
        </group>
      ))}
    </>
  );
}

// ------------------------------------------------------------------ Zones

function Zone({ session, index, pos }: { session: NetSession; index: number; pos: [number, number, number] }) {
  const ring = useRef<THREE.MeshBasicMaterial>(null);
  const fill = useRef<THREE.Mesh>(null);
  const beam = useRef<THREE.MeshBasicMaterial>(null);
  const shown = useRef(0);
  const tex = useMemo(() => labelTexture(ZONE_LABELS[index]), [index]);
  const tmp = useMemo(() => new THREE.Color(), []);
  useFrame((_, dt) => {
    const z = session.match?.obj?.zones?.[index];
    if (!z) return;
    shown.current += (z.p - shown.current) * Math.min(1, dt * 2); // lissage des mises à jour à 1 Hz
    const p = shown.current;
    const color = z.o ? TEAM_COLORS[z.o] : '#e2e8f0';
    ring.current?.color.set(color);
    beam.current?.color.set(color);
    if (fill.current) {
      const k = Math.abs(p);
      fill.current.scale.setScalar(Math.max(0.001, k));
      (fill.current.material as THREE.MeshBasicMaterial).color.copy(tmp.set(p >= 0 ? TEAM_COLORS.cyan : TEAM_COLORS.red));
    }
  });
  return (
    <group position={pos}>
      <mesh position={[0, 0.05, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[ZONE_RADIUS - 0.25, ZONE_RADIUS, 64]} />
        <meshBasicMaterial ref={ring} color="#e2e8f0" toneMapped={false} />
      </mesh>
      <mesh ref={fill} position={[0, 0.04, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[ZONE_RADIUS - 0.3, 48]} />
        <meshBasicMaterial color="#00f0ff" transparent opacity={0.18} depthWrite={false} toneMapped={false} />
      </mesh>
      <mesh position={[0, 10, 0]}>
        <cylinderGeometry args={[0.15, 0.15, 20, 8]} />
        <meshBasicMaterial ref={beam} color="#e2e8f0" transparent opacity={0.3} depthWrite={false} toneMapped={false} />
      </mesh>
      <sprite position={[0, 4.2, 0]} scale={[1.6, 1.6, 1]}>
        <spriteMaterial map={tex} transparent depthWrite={false} toneMapped={false} />
      </sprite>
    </group>
  );
}

// ------------------------------------------------------------------ Zone qui rétrécit

function Ring({ layout }: { layout: MapLayout }) {
  const wall = useRef<THREE.Mesh>(null);
  const mat = useRef<THREE.MeshBasicMaterial>(null);
  const [cx, cz] = layout.objectives.ring.center;
  useFrame(({ clock }, dt) => {
    const r = ringRadius(layout, matchRules.elapsed(), matchRules.duration);
    if (wall.current) wall.current.scale.set(r, 1, r);
    if (mat.current) mat.current.opacity = 0.16 + Math.sin(clock.elapsedTime * 3) * 0.04;
    if (simulationFrozen()) return;
    // dégâts hors zone, appliqués par chaque machine à ses propres entités
    const dps = 6 + 14 * Math.min(1, matchRules.elapsed() / Math.max(1, matchRules.duration));
    entities.forEach((e) => {
      if (!e.alive || e.isRemote) return;
      if (Math.hypot(e.position.x - cx, e.position.z - cz) <= r) return;
      applyDamage(e, dps * Math.min(dt, 0.05), { attackerId: null, cause: 'zone', ignoresShield: true });
    });
    const me = entities.get(LOCAL_ID);
    const outside = !!me && me.alive && Math.hypot(me.position.x - cx, me.position.z - cz) > r;
    if (outside !== useGame.getState().outOfZone) useGame.getState().set({ outOfZone: outside });
  });
  return (
    <mesh ref={wall} position={[cx, 0, cz]}>
      <cylinderGeometry args={[1, 1, 160, 96, 1, true]} />
      <meshBasicMaterial ref={mat} color="#ff2bd6" transparent opacity={0.18} side={THREE.DoubleSide} depthWrite={false} toneMapped={false} />
    </mesh>
  );
}

// ------------------------------------------------------------------ Système

/**
 * Objectifs des modes de jeu : rendu pour tous, logique d'autorité pour l'hôte.
 * L'état circule dans `match.obj` (diffusé par l'hôte à chaque événement + 1 Hz).
 */
export default function ModeSystem({ session, layout }: { session: NetSession; layout: MapLayout }) {
  const mode = session.match?.mode;
  const acc = useRef<Record<NetTeam, number>>({ red: 0, cyan: 0 });
  const prev = useRef<string>('');
  const prevObj = useRef<ObjState | undefined>(undefined);

  useEffect(() => {
    const m = session.match;
    if (m && session.isHost && !m.obj) m.obj = createObjState(m.mode, layout);
  }, [session, layout]);

  useFrame((_, delta) => {
    const m = session.match;
    if (!m) return;
    // ---- autorité -------------------------------------------------------------
    if (session.isHost && !m.ended && !simulationFrozen()) {
      if (!m.obj) m.obj = createObjState(m.mode, layout);
      const players: Participant[] = [];
      entities.forEach((e) => {
        players.push({ id: e.id === LOCAL_ID ? session.me.id : e.id, team: e.team === 'none' ? null : e.team, pos: e.position, alive: e.alive });
      });
      const evs = updateObjectives(m, layout, players, Math.min(delta, 0.25), session.elapsed(), acc.current);
      if (evs.length) session.pushMatch();
    }
    // ---- annonces (diff de l'état, identique chez tous) ---------------------------
    const key = JSON.stringify(m.obj?.cores ? Object.values(m.obj.cores).map((c) => [c.s, c.by]) : m.obj?.zones?.map((z) => z.o));
    if (key !== prev.current) {
      const msgs = describeChanges(prevObj.current, m.obj, (id) => m.scores[id]?.name ?? '?');
      if (msgs.length) {
        useGame.getState().showToast(msgs[msgs.length - 1]);
        audio.play(/captur|ramen|prise|contr/i.test(msgs.join(' ')) ? 'capture' : 'countdown', null, { jitter: 0 });
      }
      prev.current = key;
      prevObj.current = m.obj ? JSON.parse(JSON.stringify(m.obj)) : undefined;
    }
  });

  if (mode === 'core_capture') {
    return (
      <>
        <Pedestal pos={layout.objectives.cores.red} team="red" />
        <Pedestal pos={layout.objectives.cores.cyan} team="cyan" />
        <Cores session={session} />
      </>
    );
  }
  if (mode === 'control_zone') {
    return <>{layout.objectives.zones.map((z, i) => <Zone key={i} session={session} index={i} pos={z} />)}</>;
  }
  if (mode === 'last_survivor') return <Ring layout={layout} />;
  return null;
}


