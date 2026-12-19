'use client';
import { useEffect, useState } from 'react';
import { useMatchResult } from '@/net/matchResult';
import { REWARDS, cosmetic, tierFromXp, tierProgress } from '@/lib/battlepass';
import { levelFromXp, levelProgress, nextRank, rankFromLevel, RANK_STYLE } from '@/lib/progression';

/** Bloc « XP gagnée » de l'écran de fin : détail, barre animée, montée de niveau / rang. */
export default function XpReport() {
  const r = useMatchResult();
  const [anim, setAnim] = useState(0); // 0 → 1
  const final = r.status === 'saved' || r.status === 'training' || r.status === 'guest';
  const gained = r.status === 'saved' ? (r.xp ?? r.estimate) : r.estimate;
  const before = r.xpBefore;
  const after = r.status === 'saved' ? r.xpAfter : before + gained;

  useEffect(() => {
    if (!final) return;
    setAnim(0);
    let raf = 0;
    const t0 = performance.now();
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / 1400);
      setAnim(1 - Math.pow(1 - k, 3));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [final, r.matchId, after]);

  if (r.status === 'idle') return null;

  const shown = Math.round(before + (after - before) * anim);
  const prog = levelProgress(shown);
  const lvlBefore = levelFromXp(before);
  const lvlAfter = levelFromXp(after);
  const rankBefore = rankFromLevel(lvlBefore);
  const rankAfter = rankFromLevel(lvlAfter);
  const counted = r.status === 'saved';
  const nr = nextRank(lvlAfter);

  return (
    <div className="mt-5 grid gap-4 rounded border border-cyan-neon/30 bg-cyan-neon/5 p-4 md:grid-cols-[1fr_1.3fr]" data-testid="xp-report">
      <div>
        <p className="font-display text-[10px] uppercase tracking-[0.4em] text-cyan-neon">Expérience</p>
        <p className="mt-1 font-display text-4xl font-black text-white">
          +{Math.round(gained * (final ? anim : 0))} <span className="text-base text-cyan-neon">XP</span>
        </p>
        <ul className="mt-2 space-y-0.5 text-xs text-slate-300">
          {r.lines.map((l) => (
            <li key={l.label} className="flex justify-between gap-4"><span>{l.label}</span><span className="font-display text-slate-100">+{l.value}</span></li>
          ))}
        </ul>
        {counted && r.xp != null && r.xp !== r.estimate && (
          <p className="mt-2 text-[11px] text-amber-300">Le serveur a ajusté le total ({r.xp} XP) après vérification.</p>
        )}
      </div>
      <div className="flex flex-col justify-center">
        {(counted || r.status === 'training' || r.status === 'guest') && (
          <>
            <div className="flex items-baseline justify-between">
              <p className="font-display text-sm">
                Niveau <span className="text-2xl font-black text-white" data-testid="xp-level">{prog.level}</span>
                <span className="ml-3 font-display text-xs uppercase tracking-widest" style={{ color: RANK_STYLE[rankFromLevel(prog.level)].color }}>
                  {rankFromLevel(prog.level)}
                </span>
              </p>
              <p className="text-xs text-slate-400">{prog.current} / {prog.needed} XP</p>
            </div>
            <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-white/10">
              <div className="h-full rounded-full bg-gradient-to-r from-cyan-neon to-magenta-neon shadow-[0_0_12px_rgba(0,240,255,.6)]"
                style={{ width: `${Math.round(prog.ratio * 100)}%` }} />
            </div>
            {counted && anim >= 1 && lvlAfter > lvlBefore && (
              <p className="mt-3 animate-rise font-display text-lg font-bold uppercase tracking-widest text-cyan-neon neon-text" data-testid="level-up">
                ▲ Niveau {lvlAfter} atteint !
              </p>
            )}
            {counted && anim >= 1 && rankAfter !== rankBefore && (
              <p className="mt-1 animate-rise font-display text-lg font-black uppercase tracking-widest"
                style={{ color: RANK_STYLE[rankAfter].color, textShadow: `0 0 14px ${RANK_STYLE[rankAfter].glow}` }}>
                ◆ Nouveau rang : {rankAfter}
              </p>
            )}
            {nr && anim >= 1 && (
              <p className="mt-2 text-[11px] text-slate-500">Prochain rang : {nr.rank} au niveau {nr.level}.</p>
            )}
            {/* pass de combat : même XP, progression par paliers */}
            <div className="mt-3 flex items-center gap-3 rounded border border-magenta-neon/30 bg-magenta-neon/5 px-3 py-2" data-testid="pass-progress">
              <span className="font-display text-[10px] uppercase tracking-widest text-magenta-neon">Pass</span>
              <span className="font-display text-sm font-black">Palier {tierProgress(shown).tier}</span>
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
                <div className="h-full bg-magenta-neon" style={{ width: `${Math.round(tierProgress(shown).ratio * 100)}%` }} />
              </div>
              {counted && anim >= 1 && tierFromXp(after) > tierFromXp(before) && (
                <span className="animate-rise font-display text-[11px] font-bold uppercase text-magenta-neon">
                  ★ {cosmetic(REWARDS[tierFromXp(after) - 1]?.id, REWARDS[tierFromXp(after) - 1]?.kind ?? 'title').name} débloqué !
                </span>
              )}
            </div>
          </>
        )}
        <p className="mt-3 text-xs" data-testid="xp-status">
          {r.status === 'sending' && <span className="animate-pulse text-slate-300">Enregistrement des statistiques…</span>}
          {r.status === 'saved' && <span className="text-emerald-300">✓ Statistiques et XP enregistrées sur votre profil.</span>}
          {r.status === 'training' && <span className="text-slate-400">Entraînement : XP indicative, non comptabilisée (seules les parties en ligne comptent).</span>}
          {r.status === 'guest' && <span className="text-slate-400">Partie non comptabilisée : connectez-vous et jouez en ligne pour gagner de l’XP.</span>}
          {r.status === 'error' && <span className="text-danger">{r.error}</span>}
        </p>
      </div>
    </div>
  );
}
