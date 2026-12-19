'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ENABLED_MAPS, ENABLED_MODES } from '@/lib/game/availability';
import { getSupabase } from '@/lib/supabase/client';
import { useAuth } from '@/store/auth';
import { useLoadout } from '@/store/loadout';
import { CLASSES, MAPS, MODES, WEAPONS, DEFENSES, type MapId, type ModeId } from '@/lib/game/config';
import { PageTitle, Panel } from '@/components/ui/Panel';

interface LobbyRow {
  id: string; code: string; name: string; map: MapId; mode: ModeId;
  duration_min: number; max_players: number; player_count: number; status: string; is_private: boolean;
  profiles: { username: string } | null;
}

function generateCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => chars[b % chars.length]).join('');
}

export default function PlayPage() {
  const { session, profile } = useAuth();
  const router = useRouter();
  const [localCode, setLocalCode] = useState('');
  const { classId, weaponId, defenseId } = useLoadout();
  const [lobbies, setLobbies] = useState<LobbyRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [joinCode, setJoinCode] = useState('');
  const [trainingMap, setTrainingMap] = useState<MapId>('neo_tokyo');
  const [trainingMode, setTrainingMode] = useState<ModeId>('deathmatch');
  const [trainingDuration, setTrainingDuration] = useState(5);
  const [botCount, setBotCount] = useState(4);
  const [difficulty, setDifficulty] = useState<'easy' | 'normal' | 'hard'>('normal');
  const [msg, setMsg] = useState<string | null>(null);
  const [form, setForm] = useState({
    name: '', map: 'neo_tokyo' as MapId, mode: 'deathmatch' as ModeId, duration: 10, maxPlayers: 8, isPrivate: false,
  });

  const load = useCallback(async () => {
    const sb = getSupabase();
    if (!sb) return setLoading(false);
    const { data } = await sb
      .from('lobbies')
      .select('id,code,name,map,mode,duration_min,max_players,player_count,status,is_private,profiles(username)')
      .in('status', ['waiting', 'playing'])
      .eq('is_private', false)
      .order('created_at', { ascending: false })
      .limit(50);
    setLobbies((data as unknown as LobbyRow[]) ?? []);
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
    const sb = getSupabase();
    if (!sb) return;
    // Rafraîchit la liste à chaque changement de la table (Realtime postgres_changes)
    const ch = sb.channel('lobby-list')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'lobbies' }, () => load())
      .subscribe();
    const iv = setInterval(load, 15000);
    return () => { sb.removeChannel(ch); clearInterval(iv); };
  }, [load]);

  const createLobby = async (e: React.FormEvent) => {
    e.preventDefault();
    const sb = getSupabase();
    if (!sb || !session) return;
    const { data, error } = await sb.from('lobbies').insert({
      code: generateCode(),
      name: form.name || `Arène de ${profile?.username ?? 'pilote'}`,
      host_id: session.user.id,
      is_private: form.isPrivate,
      map: form.map, mode: form.mode, duration_min: form.duration, max_players: form.maxPlayers,
    }).select('code').single();
    if (error) return setMsg(error.message);
    router.push(`/room?code=${data.code}`);
  };

  const joinByCode = async () => {
    const sb = getSupabase();
    if (!sb) return;
    const { data, error } = await sb.rpc('find_lobby_by_code', { p_code: joinCode.trim() });
    if (error) return setMsg(error.message);
    if (!data?.length) return setMsg('Aucune partie active avec ce code.');
    router.push(`/room?code=${data[0].code}`);
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-10">
      <PageTitle kicker="Lobby" title="Jouer">Créez une partie, rejoignez-en une, ou entraînez-vous contre des bots.</PageTitle>

      <div className="mb-6 flex flex-wrap items-center gap-3 font-display text-xs uppercase tracking-widest text-slate-400">
        Équipement :
        <span style={{ color: CLASSES[classId].color }}>{CLASSES[classId].name}</span>·
        <span style={{ color: WEAPONS[weaponId].color }}>{WEAPONS[weaponId].name}</span>·
        <span style={{ color: DEFENSES[defenseId].color }}>{DEFENSES[defenseId].name}</span>
        <Link href="/arsenal" className="btn-ghost text-[10px]">Modifier</Link>
      </div>

      {msg && <p className="mb-6 border border-cyan-neon/40 bg-cyan-neon/10 px-4 py-2 text-sm text-cyan-neon">{msg}</p>}

      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <Panel>
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-display text-sm uppercase tracking-[0.3em]">Parties ouvertes</h2>
            <button onClick={load} className="btn-ghost text-[10px]">Rafraîchir</button>
          </div>
          {loading ? (
            <p className="py-10 text-center text-slate-500 animate-pulse">Scan du réseau…</p>
          ) : lobbies.length === 0 ? (
            <p className="py-10 text-center text-slate-500">Aucune partie publique. Créez la vôtre !</p>
          ) : (
            <ul className="divide-y divide-white/5">
              {lobbies.map((l) => (
                <li key={l.id} className="flex items-center justify-between gap-4 py-3">
                  <div>
                    <p className="font-display font-bold">{l.name}</p>
                    <p className="text-sm text-slate-400">
                      {MODES[l.mode].name} · {MAPS[l.map].name} · {l.duration_min} min · hôte {l.profiles?.username ?? '?'}
                      {l.status === 'playing' && <span className="ml-2 text-magenta-neon">· en cours</span>}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-display text-sm text-cyan-neon">{l.player_count}/{l.max_players}</span>
                    <button className="btn-neon px-3 py-1.5 text-[11px]" disabled={!session || l.player_count >= l.max_players}
                      onClick={() => router.push(`/room?code=${l.code}`)}>
                      Rejoindre
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <div className="space-y-6">
          <Panel accent="magenta">
            <h2 className="mb-3 font-display text-sm uppercase tracking-[0.3em]">Entraînement</h2>
            <p className="mb-4 text-sm text-slate-400">Affrontez des bots hors-ligne pour tester votre équipement. Aucun compte requis.</p>
            <select className="input-neon mb-3" value={trainingMap} onChange={(e) => setTrainingMap(e.target.value as MapId)}>
              {Object.values(MAPS).map((m) => (
                <option key={m.id} value={m.id} disabled={!ENABLED_MAPS.includes(m.id)}>{m.name}{ENABLED_MAPS.includes(m.id) ? '' : ' (étape 5)'}</option>
              ))}
            </select>
            <select className="input-neon mb-3" value={trainingMode} onChange={(e) => setTrainingMode(e.target.value as ModeId)}>
              {Object.values(MODES).map((m) => <option key={m.id} value={m.id} disabled={!ENABLED_MODES.includes(m.id)}>{m.name}</option>)}
            </select>
            <p className="-mt-2 mb-3 text-xs text-slate-500">{MODES[trainingMode].description}</p>
            <div className="mb-3 grid grid-cols-3 gap-3">
              <div>
                <label className="label-neon">Durée</label>
                <select className="input-neon" value={trainingDuration} onChange={(e) => setTrainingDuration(+e.target.value)}>
                  {[3, 5, 10, 15].map((d) => <option key={d} value={d}>{d} min</option>)}
                </select>
              </div>
              <div>
                <label className="label-neon">Bots</label>
                <select className="input-neon" value={botCount} onChange={(e) => setBotCount(+e.target.value)}>
                  {[0, 1, 2, 3, 4, 5, 6, 7].map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </div>
              <div>
                <label className="label-neon">Difficulté</label>
                <select className="input-neon" value={difficulty} onChange={(e) => setDifficulty(e.target.value as 'easy' | 'normal' | 'hard')}>
                  <option value="easy">Facile</option>
                  <option value="normal">Normal</option>
                  <option value="hard">Difficile</option>
                </select>
              </div>
            </div>
            <Link href={`/game?map=${trainingMap}&mode=${trainingMode}&bots=${botCount}&difficulty=${difficulty}&duration=${trainingDuration}`} className="btn-magenta w-full">▶ Lancer l’entraînement</Link>
          </Panel>

          <Panel>
            <h2 className="mb-2 font-display text-sm uppercase tracking-[0.3em]">Salle locale</h2>
            <p className="mb-3 text-sm text-slate-400">Multijoueur entre plusieurs onglets de ce navigateur, sans compte ni serveur. Idéal pour tester.</p>
            <div className="flex gap-2">
              <input className="input-neon font-display uppercase tracking-[0.4em]" maxLength={6} value={localCode}
                onChange={(e) => setLocalCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} placeholder="XXXXXX" />
              <button className="btn-ghost" disabled={localCode.length !== 6} onClick={() => router.push(`/room?code=${localCode}&local=1`)}>Rejoindre</button>
            </div>
            <button className="btn-neon mt-3 w-full" onClick={() => router.push(`/room?code=${generateCode()}&local=1`)}>+ Créer une salle locale</button>
          </Panel>

          {!session ? (
            <Panel>
              <p className="text-slate-300">Connectez-vous pour créer ou rejoindre une partie en ligne.</p>
              <Link href="/auth" className="btn-neon mt-4 w-full">Connexion</Link>
            </Panel>
          ) : (
            <>
              <Panel>
                <h2 className="mb-3 font-display text-sm uppercase tracking-[0.3em]">Rejoindre par code</h2>
                <div className="flex gap-2">
                  <input className="input-neon font-display uppercase tracking-[0.4em]" maxLength={6} value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase())} placeholder="XXXXXX" />
                  <button className="btn-neon" disabled={joinCode.length !== 6} onClick={joinByCode}>OK</button>
                </div>
              </Panel>
              <Panel>
                <h2 className="mb-4 font-display text-sm uppercase tracking-[0.3em]">Créer une partie</h2>
                <form onSubmit={createLobby} className="space-y-3">
                  <input className="input-neon" placeholder="Nom de la partie" maxLength={32} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="label-neon">Map</label>
                      <select className="input-neon" value={form.map} onChange={(e) => setForm({ ...form, map: e.target.value as MapId })}>
                        {Object.values(MAPS).map((m) => <option key={m.id} value={m.id} disabled={!ENABLED_MAPS.includes(m.id)}>{m.name}{ENABLED_MAPS.includes(m.id) ? '' : ' (étape 5)'}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="label-neon">Mode</label>
                      <select className="input-neon" value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value as ModeId })}>
                        {Object.values(MODES).map((m) => <option key={m.id} value={m.id} disabled={!ENABLED_MODES.includes(m.id)}>{m.name}{ENABLED_MODES.includes(m.id) ? '' : ' (étape 5)'}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="label-neon">Durée (min)</label>
                      <select className="input-neon" value={form.duration} onChange={(e) => setForm({ ...form, duration: +e.target.value })}>
                        {[5, 10, 15, 20].map((d) => <option key={d} value={d}>{d}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="label-neon">Joueurs max</label>
                      <select className="input-neon" value={form.maxPlayers} onChange={(e) => setForm({ ...form, maxPlayers: +e.target.value })}>
                        {[2, 3, 4, 5, 6, 7, 8].map((d) => <option key={d} value={d}>{d}</option>)}
                      </select>
                    </div>
                  </div>
                  <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-300">
                    <input type="checkbox" className="accent-magenta-neon" checked={form.isPrivate} onChange={(e) => setForm({ ...form, isPrivate: e.target.checked })} />
                    Partie privée (accessible uniquement par code)
                  </label>
                  <button className="btn-neon w-full">Créer</button>
                </form>
              </Panel>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
