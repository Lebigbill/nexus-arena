'use client';
import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { getSupabase } from '@/lib/supabase/client';
import { useAuth } from '@/store/auth';
import { refreshProfile } from '@/components/AuthProvider';
import type { MatchPlayerRow, ModeStatsRow, PlayerStats, Profile } from '@/lib/supabase/types';
import { CLASSES, MAPS, MODES, WEAPONS, type ClassId, type MapId, type ModeId, type WeaponId } from '@/lib/game/config';
import { levelProgress, nextRank, RANK_STYLE } from '@/lib/progression';
import RankBadge from '@/components/ui/RankBadge';
import { Panel } from '@/components/ui/Panel';

const COLORS = ['#00f0ff', '#ff2bd6', '#b6ff00', '#ff9d00', '#a855f7', '#ff3355', '#ffffff'];

function favorite(usage: Record<string, number> | undefined) {
  if (!usage) return null;
  const e = Object.entries(usage).sort((a, b) => b[1] - a[1])[0];
  return e ? e[0] : null;
}

function formatTime(s: number) {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h} h ${m} min` : `${m} min`;
}

function StatTile({ label, value, accent }: { label: string; value: string | number; accent?: string }) {
  return (
    <div className="border border-white/10 bg-void/50 p-4">
      <p className="font-display text-[10px] uppercase tracking-[0.25em] text-slate-500">{label}</p>
      <p className="mt-1 font-display text-2xl font-bold" style={{ color: accent ?? '#fff' }}>{value}</p>
    </div>
  );
}

function ProfileContent() {
  const params = useSearchParams();
  const { session, profile: me, loading } = useAuth();
  const targetId = params.get('id') ?? session?.user.id ?? null;
  const isMe = !!session && targetId === session.user.id;

  const [profile, setProfile] = useState<Profile | null>(null);
  const [stats, setStats] = useState<PlayerStats | null>(null);
  const [history, setHistory] = useState<MatchPlayerRow[]>([]);
  const [modeStats, setModeStats] = useState<ModeStatsRow[]>([]);
  const [position, setPosition] = useState<number | null>(null);
  const [fetching, setFetching] = useState(true);

  useEffect(() => {
    const sb = getSupabase();
    if (!sb || !targetId) { setFetching(false); return; }
    (async () => {
      const [p, s, h, ms, pos] = await Promise.all([
        sb.from('profiles').select('*').eq('id', targetId).maybeSingle(),
        sb.from('player_stats').select('*').eq('user_id', targetId).maybeSingle(),
        sb.from('match_players').select('match_id,class_id,weapon_id,kills,deaths,assists,won,is_mvp,xp_gained,created_at,matches(map,mode)')
          .eq('user_id', targetId).order('created_at', { ascending: false }).limit(10),
        sb.from('mode_stats').select('*').eq('user_id', targetId),
        sb.rpc('leaderboard_position', { p_user: targetId }),
      ]);
      setModeStats((ms.data as ModeStatsRow[]) ?? []);
      setPosition(typeof pos.data === 'number' ? pos.data : null);
      setProfile(p.data as Profile);
      setStats(s.data as PlayerStats);
      setHistory((h.data as unknown as MatchPlayerRow[]) ?? []);
      setFetching(false);
    })();
  }, [targetId, me?.xp]);

  const setColor = async (c: string) => {
    const sb = getSupabase();
    if (!sb || !session) return;
    await sb.from('profiles').update({ avatar_color: c }).eq('id', session.user.id);
    setProfile((p) => (p ? { ...p, avatar_color: c } : p));
    refreshProfile(session.user.id);
  };

  if (loading || fetching) return <p className="py-32 text-center font-display uppercase tracking-widest text-cyan-neon animate-pulse">Chargement du dossier…</p>;
  if (!targetId) {
    return (
      <div className="mx-auto max-w-md px-4 py-32 text-center">
        <p className="text-slate-300">Connectez-vous pour consulter votre profil.</p>
        <Link href="/auth" className="btn-neon mt-6">Connexion</Link>
      </div>
    );
  }
  if (!profile) return <p className="py-32 text-center text-slate-400">Pilote introuvable.</p>;

  const prog = levelProgress(profile.xp);
  const kd = stats ? (stats.kills / Math.max(1, stats.deaths)).toFixed(2) : '0.00';
  const acc = stats ? ((100 * stats.shots_hit) / Math.max(1, stats.shots_fired)).toFixed(1) : '0.0';
  const winRate = stats ? ((100 * stats.wins) / Math.max(1, stats.games_played)).toFixed(0) : '0';
  const favClass = favorite(stats?.class_usage) as ClassId | null;
  const favWeapon = favorite(stats?.weapon_usage) as WeaponId | null;

  return (
    <div className="mx-auto max-w-6xl px-4 py-10">
      <Panel className="mb-6">
        <div className="flex flex-wrap items-center gap-6">
          <div className="grid h-24 w-24 rotate-45 place-items-center border-2" style={{ borderColor: profile.avatar_color, boxShadow: `0 0 24px ${profile.avatar_color}` }}>
            <span className="-rotate-45 font-display text-3xl font-black" style={{ color: profile.avatar_color }}>
              {profile.username.slice(0, 2).toUpperCase()}
            </span>
          </div>
          <div className="flex-1">
            <p className="font-display text-xs uppercase tracking-[0.4em] text-magenta-neon">Dossier pilote</p>
            <h1 className="font-display text-3xl font-black uppercase tracking-wider">{profile.username}</h1>
            <div className="mt-2 flex items-center gap-3">
              <RankBadge rank={profile.rank} />
              <span className="font-display text-sm text-slate-400">Niveau {prog.level}</span>
              {position != null && (stats?.games_played ?? 0) > 0 && (
                <Link href="/leaderboard" className="font-display text-sm text-cyan-neon hover:underline">#{position} mondial</Link>
              )}
            </div>
            <div className="mt-3 max-w-md">
              <div className="stat-bar h-2"><span style={{ width: `${prog.ratio * 100}%` }} /></div>
              <p className="mt-1 font-display text-[10px] uppercase tracking-widest text-slate-500">
                {prog.current} / {prog.needed} XP vers le niveau {prog.level + 1} · {profile.xp} XP au total
              </p>
              {(() => {
                const nr = nextRank(prog.level);
                return nr ? (
                  <p className="mt-1 text-[11px] text-slate-500">
                    Prochain rang : <span style={{ color: RANK_STYLE[nr.rank].color }}>{nr.rank}</span> au niveau {nr.level}
                  </p>
                ) : <p className="mt-1 text-[11px]" style={{ color: RANK_STYLE.Nexus.color }}>Rang maximal atteint</p>;
              })()}
            </div>
          </div>
          {isMe && (
            <div>
              <p className="label-neon">Couleur</p>
              <div className="flex gap-2">
                {COLORS.map((c) => (
                  <button key={c} onClick={() => setColor(c)} aria-label={c}
                    className={`h-6 w-6 border-2 ${profile.avatar_color === c ? 'border-white' : 'border-transparent'}`} style={{ background: c }} />
                ))}
              </div>
            </div>
          )}
        </div>
      </Panel>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatTile label="Parties jouées" value={stats?.games_played ?? 0} />
        <StatTile label="Victoires" value={`${stats?.wins ?? 0} (${winRate}%)`} accent="#b6ff00" />
        <StatTile label="Éliminations" value={stats?.kills ?? 0} accent="#00f0ff" />
        <StatTile label="Morts" value={stats?.deaths ?? 0} accent="#ff3355" />
        <StatTile label="Ratio K/D" value={kd} accent="#ff2bd6" />
        <StatTile label="Précision" value={`${acc}%`} />
        <StatTile label="Dégâts totaux" value={(stats?.damage_dealt ?? 0).toLocaleString('fr-FR')} />
        <StatTile label="Temps de jeu" value={formatTime(stats?.playtime_seconds ?? 0)} />
        <StatTile label="Classe favorite" value={favClass ? CLASSES[favClass]?.name ?? favClass : '—'} accent={favClass ? CLASSES[favClass]?.color : undefined} />
        <StatTile label="Arme favorite" value={favWeapon ? WEAPONS[favWeapon]?.name ?? favWeapon : '—'} accent={favWeapon ? WEAPONS[favWeapon]?.color : undefined} />
        <StatTile label="Assistances" value={stats?.assists ?? 0} />
        <StatTile label="Objectifs" value={stats?.objectives ?? 0} />
      </div>

      <Panel className="mt-6">
        <h2 className="mb-4 font-display text-sm uppercase tracking-[0.3em]">Statistiques par mode</h2>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] text-sm">
            <thead className="font-display text-[10px] uppercase tracking-widest text-slate-500">
              <tr><th className="py-2 text-left">Mode</th><th>Parties</th><th>Victoires</th><th>Élim.</th><th>Morts</th><th>K/D</th><th className="text-right">XP</th></tr>
            </thead>
            <tbody>
              {(Object.keys(MODES) as ModeId[]).map((id) => {
                const r = modeStats.find((x) => x.mode === id);
                return (
                  <tr key={id} className={`border-t border-white/5 ${r ? '' : 'text-slate-600'}`}>
                    <td className="py-2 font-display">{MODES[id].name}</td>
                    <td className="text-center">{r?.games ?? 0}</td>
                    <td className="text-center">{r ? `${r.wins} (${Math.round((100 * r.wins) / Math.max(1, r.games))}%)` : 0}</td>
                    <td className="text-center">{r?.kills ?? 0}</td>
                    <td className="text-center">{r?.deaths ?? 0}</td>
                    <td className="text-center">{r ? (r.kills / Math.max(1, r.deaths)).toFixed(2) : '—'}</td>
                    <td className="text-right text-cyan-neon">{r?.xp ?? 0}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel className="mt-6" accent="magenta">
        <h2 className="mb-4 font-display text-sm uppercase tracking-[0.3em]">Dernières parties</h2>
        {history.length === 0 ? (
          <p className="py-6 text-center text-slate-500">Aucune partie enregistrée pour l’instant.</p>
        ) : (
          <div className="overflow-x-auto"><table className="w-full min-w-[520px] text-sm">
            <thead className="font-display text-[10px] uppercase tracking-widest text-slate-500">
              <tr><th className="py-2 text-left">Résultat</th><th className="text-left">Mode</th><th className="text-left">Map</th><th className="text-left">Classe</th><th>É/M/A</th><th className="text-right">XP</th></tr>
            </thead>
            <tbody>
              {history.map((h) => (
                <tr key={h.match_id} className="border-t border-white/5">
                  <td className={`py-2 font-display font-bold ${h.won ? 'text-acid' : 'text-danger'}`}>{h.won ? 'Victoire' : 'Défaite'}{h.is_mvp && <span className="ml-2 text-amber-300" title="MVP">★</span>}</td>
                  <td>{h.matches ? MODES[h.matches.mode as ModeId]?.name : '—'}</td>
                  <td>{h.matches ? MAPS[h.matches.map as MapId]?.name : '—'}</td>
                  <td style={{ color: CLASSES[h.class_id as ClassId]?.color }}>{CLASSES[h.class_id as ClassId]?.name}</td>
                  <td className="text-center">{h.kills}/{h.deaths}/{h.assists ?? 0}</td>
                  <td className="text-right text-cyan-neon">+{h.xp_gained}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </Panel>
    </div>
  );
}

export default function ProfilePage() {
  return (
    <Suspense fallback={null}>
      <ProfileContent />
    </Suspense>
  );
}
