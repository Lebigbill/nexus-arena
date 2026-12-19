'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { getSupabase } from '@/lib/supabase/client';
import { MODES, type ModeId } from '@/lib/game/config';
import type { LeaderboardRow } from '@/lib/supabase/types';
import { useAuth } from '@/store/auth';
import RankBadge from '@/components/ui/RankBadge';
import { PageTitle, Panel } from '@/components/ui/Panel';

type Filter = 'all' | ModeId;
type Sort = 'xp' | 'wins' | 'kills' | 'kd';

// En mode filtré, « XP » trie sur l'XP gagnée dans ce mode.
const SORTS: { id: Sort; label: string }[] = [
  { id: 'xp', label: 'XP' }, { id: 'wins', label: 'Victoires' }, { id: 'kills', label: 'Éliminations' }, { id: 'kd', label: 'K/D' },
];

export default function LeaderboardPage() {
  const { session } = useAuth();
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<Sort>('xp');
  const [rows, setRows] = useState<LeaderboardRow[]>([]);
  const [loading, setLoading] = useState(true);
  /** Ligne du joueur connecté s'il est hors du top 100. */
  const [mine, setMine] = useState<{ row: LeaderboardRow; pos: number } | null>(null);

  useEffect(() => {
    const sb = getSupabase();
    if (!sb) { setLoading(false); return; }
    let cancelled = false;
    setLoading(true);
    const base = () => {
      const q = filter === 'all'
        ? sb.from('leaderboard_global').select('*', { count: 'exact' })
        : sb.from('leaderboard_by_mode').select('*', { count: 'exact' }).eq('mode', filter);
      return q.gt('games_played', 0);
    };
    (async () => {
      const { data } = await base().order(sort, { ascending: false }).order('xp', { ascending: false }).limit(100);
      const list = (data as LeaderboardRow[]) ?? [];
      let own: { row: LeaderboardRow; pos: number } | null = null;
      const uid = session?.user.id;
      if (uid && !list.some((r) => r.id === uid)) {
        const { data: me } = await base().eq('id', uid).maybeSingle();
        if (me) {
          const row = me as LeaderboardRow;
          const { count } = await sb
            .from(filter === 'all' ? 'leaderboard_global' : 'leaderboard_by_mode')
            .select('id', { count: 'exact', head: true })
            .match(filter === 'all' ? {} : { mode: filter })
            .gt('games_played', 0)
            .gt(sort, row[sort] as number);
          own = { row, pos: (count ?? 0) + 1 };
        }
      }
      if (cancelled) return;
      setRows(list);
      setMine(own);
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [filter, sort, session?.user.id]);

  const global = filter === 'all';
  const cols = global ? 9 : 8;

  return (
    <div className="mx-auto max-w-6xl px-4 py-10">
      <PageTitle kicker="Top 100" title="Classement">Les meilleurs pilotes du Nexus, tous modes confondus ou mode par mode.</PageTitle>

      <div className="mb-4 flex flex-wrap gap-2">
        {(['all', ...Object.keys(MODES)] as Filter[]).map((f) => (
          <button key={f} onClick={() => setFilter(f)} className="select-card px-3 py-1.5 font-display text-[11px] uppercase tracking-widest" data-active={filter === f}>
            {f === 'all' ? 'Global' : MODES[f].name}
          </button>
        ))}
      </div>
      <div className="mb-6 flex items-center gap-2 font-display text-[11px] uppercase tracking-widest text-slate-500">
        Trier par
        {SORTS.map((s) => (
          <button key={s.id} onClick={() => setSort(s.id)} className={sort === s.id ? 'text-cyan-neon' : 'hover:text-white'}>{s.label}</button>
        ))}
      </div>

      <Panel className="overflow-x-auto p-0">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="border-b border-white/10 font-display text-[10px] uppercase tracking-widest text-slate-500">
            <tr>
              <th className="px-4 py-3 text-left">#</th><th className="text-left">Pilote</th><th className="text-left">Rang</th>
              <th>XP</th><th>Parties</th><th>Victoires</th><th>Élim.</th><th className={global ? '' : 'pr-4'}>K/D</th>
              {global && <th className="pr-4">Précision</th>}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={cols} className="py-16 text-center text-slate-500 animate-pulse">Synchronisation…</td></tr>
            ) : rows.length === 0 ? (
              <tr><td colSpan={cols} className="py-16 text-center text-slate-500">Aucun pilote classé pour l’instant.</td></tr>
            ) : (
              <>
                {rows.map((r, i) => <Row key={r.id} r={r} pos={i + 1} mine={session?.user.id === r.id} global={global} />)}
                {mine && (
                  <>
                    <tr><td colSpan={cols} className="py-1 text-center text-slate-600">⋯</td></tr>
                    <Row r={mine.row} pos={mine.pos} mine global={global} />
                  </>
                )}
              </>
            )}
          </tbody>
        </table>
      </Panel>
    </div>
  );
}

function Row({ r, pos, mine, global }: { r: LeaderboardRow; pos: number; mine: boolean; global: boolean }) {
  const podium = ['#ffd24a', '#c9d6e3', '#cd7f32'][pos - 1];
  return (
    <tr className={`border-t border-white/5 transition hover:bg-white/5 ${mine ? 'bg-cyan-neon/10' : ''}`} data-testid={mine ? 'lb-mine' : undefined}>
      <td className="px-4 py-2.5 font-display font-bold" style={{ color: podium ?? (mine ? '#00f0ff' : '#64748b') }}>{pos}</td>
      <td>
        <Link href={`/profile?id=${r.id}`} className="flex items-center gap-2 hover:text-cyan-neon">
          <span className="h-2 w-2" style={{ background: r.avatar_color }} />
          <span className="font-display">{r.username}</span>
          {mine && <span className="font-display text-[10px] uppercase tracking-widest text-cyan-neon">(vous)</span>}
        </Link>
      </td>
      <td><RankBadge rank={r.rank} level={r.level} size="sm" /></td>
      <td className="text-center text-cyan-neon">{r.xp.toLocaleString('fr-FR')}</td>
      <td className="text-center">{r.games_played}</td>
      <td className="text-center text-acid">{r.wins}</td>
      <td className="text-center">{r.kills}</td>
      <td className={`text-center text-magenta-neon ${global ? '' : 'pr-4'}`}>{Number(r.kd).toFixed(2)}</td>
      {global && <td className="pr-4 text-center">{r.accuracy != null ? `${Number(r.accuracy).toFixed(1)} %` : '—'}</td>}
    </tr>
  );
}
