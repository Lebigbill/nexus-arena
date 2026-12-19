'use client';
import { useEffect, useSyncExternalStore } from 'react';
import XpReport from './XpReport';
import { entities } from '@/game/combat/entities';
import { reportMatchEnd } from '@/net/matchResult';
import { CLASSES, MODES, TEAM_COLORS, WEAPONS } from '@/lib/game/config';
import { input } from '@/game/input';
import { useGame } from '@/store/game';
import { useSettings } from '@/store/settings';
import { mvpScore, type NetSession } from '@/net/session';
import type { MatchState, NetTeam, ScoreRow } from '@/net/protocol';
import { ZONE_LABELS } from '@/game/modes/objectives';
import { audio } from '@/game/audio/sound';
import { music } from '@/game/audio/music';

export function useSession(session: NetSession) {
  useSyncExternalStore(session.subscribe, session.getVersion, session.getVersion);
  return session;
}

/** Indicateurs d'objectifs : noyaux, zones, survivants. */
function ObjectiveStrip({ m, meId }: { m: MatchState; meId: string }) {
  if (m.mode === 'core_capture' && m.obj?.cores) {
    const label = (t: NetTeam) => {
      const c = m.obj!.cores![t];
      if (c.s === 'home') return 'à la base';
      if (c.s === 'dropped') return 'au sol';
      return c.by === meId ? 'VOUS LE PORTEZ' : `porté par ${m.scores[c.by!]?.name ?? '?'}`;
    };
    return (
      <span className="flex gap-4 whitespace-nowrap text-[10px]">
        {(['red', 'cyan'] as NetTeam[]).map((t) => (
          <span key={t} style={{ color: TEAM_COLORS[t] }} className={m.obj!.cores![t].s !== 'home' ? 'animate-pulse' : ''}>◆ Noyau {t === 'red' ? 'Rouge' : 'Cyan'} : {label(t)}</span>
        ))}
      </span>
    );
  }
  if (m.mode === 'control_zone' && m.obj?.zones) {
    return (
      <span className="flex gap-2">
        {m.obj.zones.map((z, i) => (
          <span key={i} className="flex h-7 w-7 items-center justify-center rounded border text-sm font-black"
            style={{ borderColor: z.o ? TEAM_COLORS[z.o] : '#64748b', color: z.o ? TEAM_COLORS[z.o] : '#cbd5e1', background: z.o ? `${TEAM_COLORS[z.o]}22` : 'transparent' }}>
            {ZONE_LABELS[i]}
          </span>
        ))}
      </span>
    );
  }
  if (m.mode === 'last_survivor') {
    const alive = Object.values(m.scores).filter((r) => !r.out && r.connected).length;
    return <span className="text-[11px] text-magenta-neon">Survivants : {alive} / {Object.keys(m.scores).length}</span>;
  }
  return null;
}

const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function pingOf(session: NetSession, id: string) {
  if (id === session.me.id) return session.myPing;
  return session.peers.get(id)?.ping ?? 0;
}

export function PingBadge({ ms }: { ms: number }) {
  const color = ms === 0 ? 'text-slate-500' : ms < 80 ? 'text-acid' : ms < 160 ? 'text-amber-300' : 'text-danger';
  return <span className={`font-display text-[10px] ${color}`}>{ms ? `${ms} ms` : '— ms'}</span>;
}

function sortedRows(m: MatchState) {
  return Object.values(m.scores).sort((a, b) => b.k - a.k || a.d - b.d || b.dmg - a.dmg);
}

/** Barre du haut en ligne : chrono, score (équipes ou meneur), ping. */
export function OnlineTopBar({ session }: { session: NetSession }) {
  useSession(session);
  const fps = useGame((s) => s.fps);
  const showFps = useSettings((s) => s.showFps);
  const m = session.match;
  if (!m) return null;
  const mode = MODES[m.mode];
  const me = m.scores[session.me.id];
  const leader = sortedRows(m)[0];
  return (
    <div className="pointer-events-none absolute inset-x-0 top-3 flex items-start justify-between px-6 font-display text-[10px] uppercase tracking-[0.3em] text-slate-400">
      <span className="max-w-[30%]">{session.solo ? 'Entraînement · ' : ''}{mode.name}{m.mode !== 'last_survivor' ? ` · objectif ${mode.scoreLimit}` : ''}</span>
      <div className="flex flex-col items-center gap-1">
        <span className={`text-2xl font-black tracking-widest ${m.remaining <= 30 ? 'text-danger' : 'text-white'}`}>{fmtTime(m.remaining)}</span>
        {mode.teams ? (
          <span className="flex items-center gap-3 text-base font-black">
            <span style={{ color: TEAM_COLORS.red }}>{m.teamScore.red}</span>
            <span className="text-slate-600">—</span>
            <span style={{ color: TEAM_COLORS.cyan }}>{m.teamScore.cyan}</span>
          </span>
        ) : leader && m.mode !== 'last_survivor' && (
          <span className="text-[10px] text-slate-300">Meneur : <span className="text-magenta-neon">{leader.name}</span> ({leader.k})</span>
        )}
        <ObjectiveStrip m={m} meId={session.me.id} />
      </div>
      <span className="space-x-4">
        <span>K <span className="text-acid">{me?.k ?? 0}</span></span>
        <span>M <span className="text-danger">{me?.d ?? 0}</span></span>
        {!session.solo && <span>Ping <PingBadge ms={session.myPing} /></span>}
        {showFps && <span>FPS <span className={fps < 45 ? 'text-danger' : 'text-acid'}>{fps}</span></span>}
      </span>
    </div>
  );
}

function ScoreTable({ session, rows, highlight }: { session: NetSession; rows: ScoreRow[]; highlight?: string | null }) {
  return (
    <table className="w-full text-sm">
      <thead className="font-display text-[10px] uppercase tracking-widest text-slate-500">
        <tr><th className="py-1 text-left">Pilote</th><th className="text-left">Classe</th><th>K</th><th>M</th><th>A</th><th>Obj.</th><th>Dégâts</th><th>Préc.</th><th>Ping</th></tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id} className={`border-t border-white/5 ${r.id === session.me.id ? 'bg-cyan-neon/10' : ''} ${r.connected ? '' : 'opacity-40'}`}>
            <td className="py-1.5 font-display" style={r.team ? { color: TEAM_COLORS[r.team] } : undefined}>
              {r.id === highlight && <span className="mr-1 text-amber-300">★</span>}
              {r.name}{r.id === session.hostId && <span className="ml-1 text-[10px] text-amber-300">♛</span>}
              {!r.connected && <span className="ml-2 text-[10px] text-slate-500">déconnecté</span>}
              {r.out && <span className="ml-2 text-[10px] text-danger">éliminé</span>}
            </td>
            <td style={{ color: CLASSES[r.cls].color }}>{CLASSES[r.cls].name}</td>
            <td className="text-center text-acid">{r.k}</td>
            <td className="text-center text-danger">{r.d}</td>
            <td className="text-center">{r.a}</td>
            <td className="text-center text-amber-300">{r.o ?? 0}</td>
            <td className="text-center">{Math.round(r.dmg)}</td>
            <td className="text-center">{Math.round((100 * r.hit) / Math.max(1, r.fired))}%</td>
            <td className="text-center">{r.bot ? <span className="font-display text-[10px] text-slate-500">BOT</span> : <PingBadge ms={pingOf(session, r.id)} />}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Tableau des scores (Tab) alimenté par l'hôte. */
export function OnlineScoreboard({ session }: { session: NetSession }) {
  useSession(session);
  const open = useGame((s) => s.scoreboardOpen);
  const m = session.match;
  if (!open || !m) return null;
  const rows = sortedRows(m);
  const teams = MODES[m.mode].teams;
  return (
    <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-void/50">
      <div className="panel w-[min(94vw,820px)] space-y-4">
        <h2 className="font-display text-sm uppercase tracking-[0.4em] text-cyan-neon">Tableau des scores · salle {session.code}</h2>
        {teams ? (['red', 'cyan'] as const).map((t) => (
          <div key={t}>
            <p className="mb-1 font-display text-xs uppercase tracking-[0.3em]" style={{ color: TEAM_COLORS[t] }}>
              Équipe {t === 'red' ? 'Rouge' : 'Cyan'} · {m.teamScore[t]}
            </p>
            <ScoreTable session={session} rows={rows.filter((r) => r.team === t)} />
          </div>
        )) : <ScoreTable session={session} rows={rows} />}
      </div>
    </div>
  );
}

/** Écran de fin de partie : vainqueur, MVP, stats de chaque joueur. */
export function EndScreen({ session }: { session: NetSession }) {
  useSession(session);
  const m = session.match;
  useEffect(() => { input.unlock(); }, []);
  useEffect(() => { if (m?.ended) reportMatchEnd(session); }, [session, m?.id, m?.ended]);
  useEffect(() => {
    if (!m?.ended) return;
    const t = MODES[m.mode].teams;
    const w = m.winner != null && (t ? m.winner === m.scores[session.me.id]?.team : m.winner === session.me.id);
    audio.play(w ? 'victory' : 'defeat', null, { jitter: 0 });
    music.stop();
  }, [session, m?.id, m?.ended]);
  if (!m) return null;
  const rows = [...Object.values(m.scores)].sort((a, b) => mvpScore(b) - mvpScore(a));
  const mvp = m.mvp ? m.scores[m.mvp] : null;
  const teams = MODES[m.mode].teams;
  const myTeam = m.scores[session.me.id]?.team;
  const won = teams ? m.winner === myTeam : m.winner === session.me.id;
  const title = m.winner == null ? 'Égalité' : won ? 'Victoire' : 'Défaite';
  const winnerLabel = m.winner == null ? 'Aucun vainqueur'
    : teams ? `Équipe ${m.winner === 'red' ? 'Rouge' : 'Cyan'}`
    : m.scores[m.winner]?.name ?? '—';
  return (
    <div className="pointer-events-auto absolute inset-0 z-50 flex items-center justify-center overflow-y-auto bg-void/85 p-4 backdrop-blur-md" onClick={(e) => e.stopPropagation()}>
      <div className="panel w-[min(96vw,900px)] animate-rise">
        <p className="font-display text-xs uppercase tracking-[0.4em] text-magenta-neon">Fin de partie · {MODES[m.mode].name}</p>
        <h2 className={`mt-1 font-display text-5xl font-black uppercase ${won ? 'neon-text text-cyan-neon' : m.winner == null ? 'text-slate-200' : 'text-danger'}`}>{title}</h2>
        <p className="mt-2 text-slate-300">Vainqueur : <span className="font-display text-white">{winnerLabel}</span>
          {teams && <span className="ml-3 font-display">(<span style={{ color: TEAM_COLORS.red }}>{m.teamScore.red}</span> – <span style={{ color: TEAM_COLORS.cyan }}>{m.teamScore.cyan}</span>)</span>}
        </p>
        {mvp && (
          <div className="mt-5 flex items-center gap-4 rounded border border-amber-300/40 bg-amber-300/5 p-4">
            <span className="text-4xl">★</span>
            <div>
              <p className="font-display text-[10px] uppercase tracking-[0.4em] text-amber-300">MVP</p>
              <p className="font-display text-xl font-bold">{mvp.name}</p>
              <p className="text-xs text-slate-400">{CLASSES[mvp.cls].name} · {WEAPONS[mvp.wpn].name} · {mvp.k} élim. / {mvp.d} morts / {mvp.a} assist. · {Math.round(mvp.dmg)} dégâts</p>
            </div>
          </div>
        )}
        <div className="mt-5"><ScoreTable session={session} rows={rows} highlight={m.mvp} /></div>
        <XpReport />
        <MyMatchStats session={session} />
        <div className="mt-6 flex flex-wrap gap-3">
          {session.solo ? (
            <>
              <button className="btn-neon" onClick={() => session.returnToLobby()}>↺ Rejouer</button>
              <a href="/play" className="btn-ghost">Quitter</a>
            </>
          ) : session.isHost
            ? <button className="btn-neon" onClick={() => session.returnToLobby()}>↺ Retour au salon</button>
            : <p className="self-center text-sm text-slate-400">En attente de l’hôte pour revenir au salon…</p>}
          {!session.solo && <a href="/play" className="btn-ghost">Quitter la salle</a>}
        </div>
      </div>
    </div>
  );
}

/** Statistiques détaillées du joueur local pour cette partie. */
function MyMatchStats({ session }: { session: NetSession }) {
  const m = session.match;
  const me = m?.scores[session.me.id];
  if (!m || !me) return null;
  const taken = Math.round(entities.get('local')?.stats.damageTaken ?? 0);
  const acc = me.fired ? Math.round((100 * me.hit) / me.fired) : 0;
  const items: [string, string | number][] = [
    ['Éliminations', me.k], ['Morts', me.d], ['Assistances', me.a],
    ['K/D', (me.k / Math.max(1, me.d)).toFixed(2)], ['Précision', `${acc} %`],
    ['Dégâts infligés', Math.round(me.dmg)], ['Dégâts subis', taken],
    ...(m.mode === 'core_capture' || m.mode === 'control_zone' ? [['Objectifs', me.o] as [string, number]] : []),
  ];
  return (
    <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
      {items.map(([k, v]) => (
        <div key={k} className="rounded border border-white/10 bg-white/5 px-3 py-2">
          <p className="text-[10px] uppercase tracking-widest text-slate-500">{k}</p>
          <p className="font-display text-lg text-white">{v}</p>
        </div>
      ))}
    </div>
  );
}

/** Bandeau d'état de la connexion (reconnexion en cours…). */
export function ConnectionBanner({ session }: { session: NetSession }) {
  useSession(session);
  if (session.status === 'connected') return null;
  const text = session.status === 'connecting' ? 'Reconnexion au serveur temps réel…'
    : session.status === 'closed' ? 'Déconnecté de la salle' : 'Connexion perdue — nouvelle tentative…';
  return (
    <div className="pointer-events-none absolute inset-x-0 top-16 z-40 mx-auto w-fit animate-flicker rounded border border-danger/60 bg-danger/20 px-4 py-2 font-display text-xs uppercase tracking-[0.3em] text-danger">
      {text}
    </div>
  );
}
