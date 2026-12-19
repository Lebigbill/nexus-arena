'use client';
import { currentEquipped } from '@/store/cosmetics';
import Link from 'next/link';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import GameCanvas from '@/components/game/GameCanvas';
import { PingBadge } from '@/components/game/OnlineHUD';
import { LoadingOverlay } from '@/components/ui/LoadingScreen';
import { PageTitle, Panel } from '@/components/ui/Panel';
import RankBadge from '@/components/ui/RankBadge';
import { CLASSES, DEFENSES, MAPS, MODES, TEAM_COLORS, WEAPONS, type ClassId, type DefenseId, type MapId, type ModeId, type WeaponId } from '@/lib/game/config';
import { ENABLED_MAPS, ENABLED_MODES } from '@/lib/game/availability';
import { getSupabase, supabaseConfigured } from '@/lib/supabase/client';
import type { Rank } from '@/lib/supabase/types';
import { DEFAULT_SETTINGS, NetSession } from '@/net/session';
import type { PeerMeta, RoomSettings } from '@/net/protocol';
import { useAuth } from '@/store/auth';
import { useLoadout } from '@/store/loadout';

/** Identifiant invité stable par onglet (permet la reconnexion après rechargement). */
function guestIdentity() {
  let id = sessionStorage.getItem('nexus-guest-id');
  if (!id) {
    id = `guest-${crypto.randomUUID().slice(0, 8)}`;
    sessionStorage.setItem('nexus-guest-id', id);
  }
  return { id, name: `Pilote-${id.slice(6, 10).toUpperCase()}` };
}

type Boot =
  | { state: 'loading' }
  | { state: 'error'; message: string }
  | { state: 'ready'; session: NetSession };

export default function RoomClient({ code, local }: { code: string; local: boolean }) {
  const { profile, session: auth, loading: authLoading } = useAuth();
  const loadout = useLoadout();
  const [boot, setBoot] = useState<Boot>({ state: 'loading' });

  useEffect(() => {
    if (code.length !== 6) { setBoot({ state: 'error', message: 'Code de salle invalide (6 caractères).' }); return; }
    if (!local && authLoading) return;
    let cancelled = false;
    let created: NetSession | null = null;

    (async () => {
      let settings: RoomSettings = { ...DEFAULT_SETTINGS, name: `Salle ${code}` };
      let lobbyId: string | null = null;
      let initialHost = '';
      let me: Omit<PeerMeta, 'joinedAt' | 'phase' | 'ready'>;

      if (!local) {
        if (!supabaseConfigured) return setBoot({ state: 'error', message: 'Supabase n’est pas configuré : utilisez le mode local (plusieurs onglets) ou ajoutez les variables d’environnement.' });
        if (!auth || !profile) return setBoot({ state: 'error', message: 'Connectez-vous pour rejoindre une partie en ligne.' });
        const { data, error } = await getSupabase()!.rpc('find_lobby_by_code', { p_code: code });
        const row = Array.isArray(data) ? data[0] : null;
        if (error || !row) return setBoot({ state: 'error', message: 'Salle introuvable ou terminée.' });
        lobbyId = row.id;
        initialHost = row.host_id;
        settings = { name: row.name, map: row.map, mode: row.mode, duration: row.duration_min, maxPlayers: row.max_players, isPrivate: row.is_private };
        me = { id: profile.id, name: profile.username, color: profile.avatar_color, rank: profile.rank, level: profile.level, cls: loadout.classId, wpn: loadout.weaponId, def: loadout.defenseId, cos: currentEquipped() };
      } else {
        const g = guestIdentity();
        me = {
          id: profile?.id ?? g.id, name: profile?.username ?? g.name, color: profile?.avatar_color ?? '#00f0ff',
          rank: (profile?.rank ?? 'Bronze') as Rank, level: profile?.level ?? 1, cls: loadout.classId, wpn: loadout.weaponId, def: loadout.defenseId,
          cos: currentEquipped(),
        };
        // en local, plusieurs onglets d'un même compte doivent rester distincts
        if (profile) me.id = `${profile.id.slice(0, 8)}-${g.id.slice(6)}`;
      }
      if (cancelled) return;
      const s = new NetSession(code, me, local, lobbyId, settings, initialHost);
      created = s;
      try {
        await s.connect();
        if (cancelled) { s.leave(); return; }
        // debug : /room?...&debug=1 expose la session (window.__net)
        if (new URLSearchParams(window.location.search).has('debug')) (window as unknown as { __net: NetSession }).__net = s;
        setBoot({ state: 'ready', session: s });
      } catch (e) {
        setBoot({ state: 'error', message: `Connexion impossible : ${(e as Error).message}` });
      }
    })();

    const onUnload = () => created?.leave();
    window.addEventListener('beforeunload', onUnload);
    return () => {
      cancelled = true;
      window.removeEventListener('beforeunload', onUnload);
      created?.leave();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, local, authLoading, auth?.user.id, profile?.id]);

  if (boot.state === 'loading') return <LoadingOverlay label={`Connexion à la salle ${code}`} />;
  if (boot.state === 'error') {
    return (
      <div className="mx-auto max-w-xl px-6 py-24">
        <Panel accent="magenta">
          <p className="font-display text-xs uppercase tracking-[0.3em] text-danger">Connexion refusée</p>
          <p className="mt-3 text-slate-200">{boot.message}</p>
          <div className="mt-6 flex gap-3">
            <Link href="/play" className="btn-neon">Retour au lobby</Link>
            {!local && <Link href="/auth" className="btn-ghost">Connexion</Link>}
          </div>
        </Panel>
      </div>
    );
  }
  return <Room session={boot.session} />;
}

function Room({ session }: { session: NetSession }) {
  useSyncExternalStore(session.subscribe, session.getVersion, session.getVersion);
  if (session.status === 'full') {
    return (
      <div className="mx-auto max-w-xl px-6 py-24">
        <Panel accent="magenta">
          <p className="font-display text-xs uppercase tracking-[0.3em] text-danger">Salle pleine</p>
          <p className="mt-3 text-slate-200">La salle {session.code} a atteint {session.settings.maxPlayers} joueurs.</p>
          <Link href="/play" className="btn-neon mt-6 inline-block">Retour au lobby</Link>
        </Panel>
      </div>
    );
  }
  if (session.roomPhase !== 'lobby' && session.match) {
    return <GameCanvas key={session.match.id} mapId={session.match.map} session={session} />;
  }
  return <Lobby session={session} />;
}

// ------------------------------------------------------------------ Salon

function Lobby({ session }: { session: NetSession }) {
  const s = session.settings;
  const players = [session.me, ...[...session.peers.values()].map((p) => p.meta)].sort((a, b) => a.joinedAt - b.joinedAt);
  const others = players.filter((p) => p.id !== session.hostId);
  const allReady = others.every((p) => p.ready);
  const canStart = session.isHost && players.length >= 2 && allReady;
  const inProgress = players.some((p) => p.phase === 'playing');
  const [copied, setCopied] = useState(false);
  const isTeam = MODES[s.mode].teams;

  const copy = () => {
    navigator.clipboard?.writeText(session.code).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); });
  };

  return (
    <div className="mx-auto max-w-7xl px-6 py-10">
      <PageTitle kicker={session.local ? 'Salle locale (multi-onglets)' : s.isPrivate ? 'Salle privée' : 'Salle publique'} title={s.name}>
        <div className="flex items-center gap-3">
          <button onClick={copy} className="rounded border border-cyan-neon/40 bg-cyan-neon/5 px-4 py-2 font-display text-2xl font-black tracking-[0.4em] text-cyan-neon hover:bg-cyan-neon/10" title="Copier le code">
            {session.code}
          </button>
          <span className="text-xs text-slate-400">{copied ? 'Copié !' : 'Code à partager'}</span>
          <span className="ml-4 text-xs text-slate-400">Votre ping <PingBadge ms={session.myPing} /></span>
        </div>
      </PageTitle>

      {session.status !== 'connected' && (
        <p className="mb-4 animate-flicker rounded border border-danger/50 bg-danger/10 px-4 py-2 text-sm text-danger">Connexion temps réel interrompue — reconnexion…</p>
      )}
      {inProgress && session.roomPhase === 'lobby' && (
        <p className="mb-4 rounded border border-amber-300/40 bg-amber-300/10 px-4 py-2 text-sm text-amber-200">Une partie est en cours : synchronisation pour la rejoindre…</p>
      )}

      <div className="grid gap-6 lg:grid-cols-[1.3fr_1fr]">
        <div className="space-y-6">
          <Panel>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-display text-sm uppercase tracking-[0.3em]">Pilotes · {players.length}/{s.maxPlayers}</h2>
              {isTeam && <span className="text-xs text-slate-400">Équipes réparties au lancement</span>}
            </div>
            <ul className="space-y-2">
              {players.map((p, i) => {
                const team = isTeam ? (i % 2 === 0 ? 'red' : 'cyan') : null;
                const ping = p.id === session.me.id ? session.myPing : session.peers.get(p.id)?.ping ?? 0;
                return (
                  <li key={p.id} data-testid="player-row" className={`flex items-center gap-3 rounded border px-3 py-2 ${p.id === session.me.id ? 'border-cyan-neon/40 bg-cyan-neon/5' : 'border-white/10 bg-white/[0.02]'}`}>
                    <span className="h-8 w-1 rounded" style={{ background: team ? TEAM_COLORS[team] : p.color }} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-display text-sm">
                        {p.id === session.hostId && <span className="mr-1 text-amber-300" title="Hôte">♛</span>}
                        {p.name}{p.id === session.me.id && <span className="ml-1 text-[10px] text-slate-500">(vous)</span>}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        <span style={{ color: CLASSES[p.cls].color }}>{CLASSES[p.cls].name}</span> · {WEAPONS[p.wpn].name} · {DEFENSES[p.def].name}
                      </p>
                    </div>
                    <RankBadge rank={p.rank} level={p.level} />
                    <PingBadge ms={ping} />
                    <span className={`w-20 text-right font-display text-[10px] uppercase tracking-widest ${p.phase === 'playing' ? 'text-magenta-neon' : p.id === session.hostId ? 'text-amber-300' : p.ready ? 'text-acid' : 'text-slate-500'}`}>
                      {p.phase === 'playing' ? 'En jeu' : p.id === session.hostId ? 'Hôte' : p.ready ? 'Prêt' : 'Attente'}
                    </span>
                  </li>
                );
              })}
            </ul>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              {session.isHost ? (
                <button className="btn-neon" data-testid="start" disabled={!canStart} onClick={() => session.startMatch()}>▶ Lancer la partie</button>
              ) : (
                <button className={session.me.ready ? 'btn-magenta' : 'btn-neon'} data-testid="ready" onClick={() => session.setReady(!session.me.ready)}>
                  {session.me.ready ? '✕ Annuler' : '✓ Je suis prêt'}
                </button>
              )}
              <Link href="/play" className="btn-ghost">Quitter</Link>
              {session.isHost && !canStart && (
                <span className="text-xs text-slate-400">{players.length < 2 ? 'Il faut au moins 2 joueurs.' : 'Tous les joueurs doivent être prêts.'}</span>
              )}
            </div>
          </Panel>
          <LoadoutPanel session={session} />
        </div>
        <div className="space-y-6">
          <SettingsPanel session={session} />
          <Chat session={session} />
        </div>
      </div>
    </div>
  );
}

function LoadoutPanel({ session }: { session: NetSession }) {
  const lo = useLoadout();
  const set = (cls: ClassId, wpn: WeaponId, def: DefenseId) => session.setLoadout(cls, wpn, def);
  return (
    <Panel accent="magenta">
      <h2 className="mb-3 font-display text-sm uppercase tracking-[0.3em]">Équipement</h2>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block">
          <span className="label-neon">Classe</span>
          <select className="input-neon mt-1" value={session.me.cls} onChange={(e) => { const v = e.target.value as ClassId; lo.setClass(v); set(v, session.me.wpn, session.me.def); }}>
            {Object.values(CLASSES).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label className="block">
          <span className="label-neon">Arme</span>
          <select className="input-neon mt-1" value={session.me.wpn} onChange={(e) => { const v = e.target.value as WeaponId; lo.setWeapon(v); set(session.me.cls, v, session.me.def); }}>
            {Object.values(WEAPONS).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
        </label>
        <label className="block">
          <span className="label-neon">Défense</span>
          <select className="input-neon mt-1" value={session.me.def} onChange={(e) => { const v = e.target.value as DefenseId; lo.setDefense(v); set(session.me.cls, session.me.wpn, v); }}>
            {Object.values(DEFENSES).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </label>
      </div>
      <p className="mt-3 text-xs text-slate-400">{CLASSES[session.me.cls].ability.name} · {CLASSES[session.me.cls].ability.description}</p>
      <Link href="/arsenal" className="mt-2 inline-block text-xs text-cyan-neon hover:underline">Ouvrir l’Arsenal (aperçu 3D)</Link>
    </Panel>
  );
}

function SettingsPanel({ session }: { session: NetSession }) {
  const s = session.settings;
  const host = session.isHost;
  const up = (p: Partial<RoomSettings>) => session.updateSettings(p);
  return (
    <Panel>
      <h2 className="mb-3 font-display text-sm uppercase tracking-[0.3em]">Réglages {host ? '' : <span className="text-[10px] text-slate-500">(choisis par l’hôte)</span>}</h2>
      <div className="space-y-3">
        <label className="block">
          <span className="label-neon">Carte</span>
          <select className="input-neon mt-1" disabled={!host} value={s.map} onChange={(e) => up({ map: e.target.value as MapId })}>
            {Object.values(MAPS).map((m) => <option key={m.id} value={m.id} disabled={!ENABLED_MAPS.includes(m.id)}>{m.name}{ENABLED_MAPS.includes(m.id) ? '' : ' (étape 5)'}</option>)}
          </select>
        </label>
        <label className="block">
          <span className="label-neon">Mode</span>
          <select className="input-neon mt-1" disabled={!host} value={s.mode} onChange={(e) => up({ mode: e.target.value as ModeId })}>
            {Object.values(MODES).map((m) => <option key={m.id} value={m.id} disabled={!ENABLED_MODES.includes(m.id)}>{m.name}{ENABLED_MODES.includes(m.id) ? '' : ' (étape 5)'}</option>)}
          </select>
          <span className="mt-1 block text-[11px] text-slate-400">{MODES[s.mode].description}</span>
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="label-neon">Durée</span>
            <select className="input-neon mt-1" disabled={!host} value={s.duration} onChange={(e) => up({ duration: +e.target.value })}>
              {[3, 5, 10, 15, 20].map((d) => <option key={d} value={d}>{d} min</option>)}
            </select>
          </label>
          <label className="block">
            <span className="label-neon">Joueurs max</span>
            <select className="input-neon mt-1" disabled={!host} value={s.maxPlayers} onChange={(e) => up({ maxPlayers: +e.target.value })}>
              {[2, 3, 4, 5, 6, 7, 8].map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </label>
        </div>
      </div>
    </Panel>
  );
}

function Chat({ session }: { session: NetSession }) {
  const [text, setText] = useState('');
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.scrollTo({ top: box.current.scrollHeight }); }, [session.chat.length]);
  return (
    <Panel accent="magenta">
      <h2 className="mb-3 font-display text-sm uppercase tracking-[0.3em]">Canal de communication</h2>
      <div ref={box} data-testid="chat" className="h-64 space-y-1 overflow-y-auto rounded border border-white/10 bg-black/30 p-3 text-sm">
        {session.chat.map((m) => (
          <p key={m.id} className={m.system ? 'text-xs italic text-slate-500' : ''}>
            {!m.system && <span className="font-display text-xs" style={{ color: m.color }}>{m.name} › </span>}
            <span className={m.system ? '' : 'text-slate-200'}>{m.text}</span>
          </p>
        ))}
      </div>
      <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); session.sendChat(text); setText(''); }}>
        <input className="input-neon flex-1" data-testid="chat-input" maxLength={200} value={text} onChange={(e) => setText(e.target.value)} placeholder="Message…" />
        <button className="btn-neon" disabled={!text.trim()}>Envoyer</button>
      </form>
    </Panel>
  );
}
