'use client';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import {
  ALL_COSMETICS, DEFAULTS, KIND_LABEL, MAX_TIER, RARITY, REWARDS, SEASON, XP_PER_TIER,
  cosmetic, sanitizeEquipped, tierProgress, type Cosmetic, type CosmeticKind, type Equipped,
} from '@/lib/battlepass';
import { useAuth } from '@/store/auth';
import { useCosmetics } from '@/store/cosmetics';
import { useLoadout } from '@/store/loadout';
import { PageTitle } from '@/components/ui/Panel';

const CharacterPreview = dynamic(() => import('@/components/three/CharacterPreview'), {
  ssr: false,
  loading: () => <div className="grid h-full place-items-center font-display text-xs uppercase tracking-widest text-cyan-neon animate-pulse">Chargement…</div>,
});

const KINDS: CosmeticKind[] = ['armor', 'weapon', 'trail', 'title', 'banner'];
const KIND_ICON: Record<CosmeticKind, string> = { armor: '⛨', weapon: '⌖', trail: '➶', title: '❝', banner: '▤' };

/** Petit aperçu visuel d'un cosmétique. */
function Swatch({ item, size = 56 }: { item: Cosmetic; size?: number }) {
  const s = { width: size, height: size };
  if (item.armor) {
    const a = item.armor;
    const glow = a.glow ?? '#00f0ff';
    return (
      <div className="relative overflow-hidden rounded" style={{ ...s, background: `linear-gradient(160deg, ${a.plate} 0 55%, ${a.under} 55%)` }}>
        <div className="absolute left-1/2 top-[38%] h-1 w-2/3 -translate-x-1/2 rounded" style={{ background: glow, boxShadow: `0 0 8px ${glow}` }} />
        {a.anim === 'hue' && <div className="absolute inset-0 animate-pulse" style={{ background: 'linear-gradient(90deg,#ff2bd633,#00f0ff33,#b6ff0033)' }} />}
      </div>
    );
  }
  if (item.weapon) {
    const w = item.weapon;
    const pat = w.pattern === 'stripes' ? `repeating-linear-gradient(0deg, ${w.pattern2}55 0 1px, transparent 1px 3px)`
      : w.pattern === 'camo' ? `radial-gradient(circle at 30% 40%, ${w.pattern2} 0 18%, transparent 19%), radial-gradient(circle at 70% 70%, ${w.pattern2} 0 15%, transparent 16%)`
      : w.pattern === 'carbon' ? `repeating-linear-gradient(45deg, ${w.pattern2} 0 4px, transparent 4px 8px)`
      : w.pattern === 'damascus' ? `repeating-radial-gradient(ellipse at 0 50%, ${w.pattern2}88 0 2px, transparent 2px 6px)`
      : w.pattern === 'hex' ? `repeating-linear-gradient(60deg, ${w.pattern2}66 0 1px, transparent 1px 9px), repeating-linear-gradient(-60deg, ${w.pattern2}66 0 1px, transparent 1px 9px)`
      : w.pattern === 'circuit' ? `repeating-linear-gradient(90deg, ${w.pattern2}88 0 1px, transparent 1px 11px), repeating-linear-gradient(0deg, ${w.pattern2}55 0 1px, transparent 1px 13px)`
      : 'none';
    return (
      <div className="relative grid place-items-center rounded bg-black/40" style={s}>
        <div className="h-3 w-4/5 rounded-sm" style={{ backgroundColor: w.body, backgroundImage: pat, boxShadow: w.metal > 0.8 ? 'inset 0 1px 2px #ffffff88' : undefined }} />
        <div className="absolute bottom-2 h-0.5 w-1/2 rounded" style={{ background: w.glow ?? '#00f0ff', boxShadow: `0 0 6px ${w.glow ?? '#00f0ff'}` }} />
      </div>
    );
  }
  if (item.trail) {
    const t = item.trail;
    const bg = t.rainbow ? 'linear-gradient(90deg,#ff2bd6,#ff9d00,#b6ff00,#00f0ff,#7c5cff)'
      : t.color ? `linear-gradient(90deg, transparent, ${t.color}${t.color2 ? `, ${t.color2}` : ''})` : 'linear-gradient(90deg, transparent, #94a3b8)';
    return (
      <div className="grid place-items-center rounded bg-black/40" style={s}>
        <div className="h-1 w-4/5 rounded" style={{ background: bg, boxShadow: `0 0 8px ${t.color || '#94a3b8'}` }} />
      </div>
    );
  }
  if (item.banner) return <div className="rounded" style={{ ...s, background: item.banner }} />;
  return (
    <div className="grid place-items-center rounded bg-black/40 px-1 text-center font-display text-[8px] uppercase leading-tight tracking-wider" style={{ ...s, color: RARITY[item.rarity].color }}>
      {item.title}
    </div>
  );
}

export default function PassPage() {
  const profile = useAuth((s) => s.profile);
  const { equipped, equip, saving, error } = useCosmetics();
  const { classId, weaponId } = useLoadout();
  const xp = profile?.xp ?? 0;
  const prog = tierProgress(xp);
  const tier = profile ? prog.tier : 0;
  const worn = useMemo(() => sanitizeEquipped(equipped, tier), [equipped, tier]);
  const [selected, setSelected] = useState<Cosmetic | null>(null);
  const [filter, setFilter] = useState<CosmeticKind | 'all'>('all');

  // l'aperçu essaie l'objet sélectionné, même verrouillé
  const preview: Equipped = useMemo(() => (selected ? { ...worn, [selected.kind]: selected.id } : worn), [worn, selected]);
  const title = cosmetic(preview.title, 'title').title;
  const banner = cosmetic(preview.banner, 'banner').banner;
  const list = filter === 'all' ? REWARDS : ALL_COSMETICS.filter((x) => x.kind === filter);

  return (
    <div className="mx-auto max-w-7xl px-4 py-10">
      <PageTitle kicker={SEASON.tagline} title={`Pass de combat · ${SEASON.name}`}>
        Chaque point d’XP gagné en partie en ligne fait avancer le pass : {XP_PER_TIER} XP par palier, {MAX_TIER} paliers, une récompense à chaque palier.
      </PageTitle>

      {/* progression */}
      <div className="panel mb-8 flex flex-wrap items-center gap-6">
        <div>
          <p className="font-display text-[10px] uppercase tracking-[0.3em] text-slate-500">Palier</p>
          <p className="font-display text-5xl font-black text-cyan-neon neon-text">{tier}<span className="text-xl text-slate-500">/{MAX_TIER}</span></p>
        </div>
        <div className="min-w-[240px] flex-1">
          <div className="flex justify-between font-display text-[10px] uppercase tracking-widest text-slate-400">
            <span>{profile ? `${xp.toLocaleString('fr-FR')} XP au total` : 'Invité'}</span>
            <span>{tier >= MAX_TIER ? 'Pass terminé !' : profile ? `${prog.into} / ${prog.need} XP → palier ${tier + 1}` : ''}</span>
          </div>
          <div className="stat-bar mt-2 h-3"><span style={{ width: `${profile ? prog.ratio * 100 : 0}%` }} /></div>
          {!profile && (
            <p className="mt-2 text-sm text-slate-400">
              <Link href="/auth" className="text-cyan-neon underline">Connectez-vous</Link> pour progresser dans le pass et équiper vos récompenses. Vous pouvez déjà tout essayer dans l’aperçu.
            </p>
          )}
          {error && <p className="mt-2 text-sm text-red-400">{error}</p>}
        </div>
      </div>

      <div className="grid gap-8 lg:grid-cols-[0.9fr_1.4fr]">
        {/* aperçu */}
        <div className="lg:sticky lg:top-24 lg:self-start">
          <div className="panel relative h-[440px] overflow-hidden p-0">
            <CharacterPreview classId={classId} weaponId={weaponId} cosmetics={preview} />
          </div>
          <div className="panel mt-4 overflow-hidden p-0">
            <div className="h-20" style={{ background: banner }} />
            <div className="p-4">
              <p className="font-display text-lg font-black uppercase tracking-wider">{profile?.username ?? 'Pilote'}</p>
              <p className="font-display text-[11px] uppercase tracking-widest text-magenta-neon">{title}</p>
            </div>
          </div>
          {selected && (
            <div className="panel mt-4">
              <p className="font-display text-[10px] uppercase tracking-widest" style={{ color: RARITY[selected.rarity].color }}>
                {RARITY[selected.rarity].label} · {KIND_LABEL[selected.kind]} · {selected.tier ? `palier ${selected.tier}` : 'de base'}
              </p>
              <p className="mt-1 font-display text-xl font-bold uppercase">{selected.name}</p>
              <div className="mt-3 flex gap-3">
                {selected.tier <= tier || selected.tier === 0 ? (
                  <button className="btn-neon" disabled={saving || worn[selected.kind] === selected.id || (!worn[selected.kind] && selected.id === DEFAULTS[selected.kind].id)}
                    onClick={() => equip(selected.kind, selected.id)}>
                    {worn[selected.kind] === selected.id || (!worn[selected.kind] && selected.id === DEFAULTS[selected.kind].id) ? '✓ Équipé' : saving ? 'Enregistrement…' : 'Équiper'}
                  </button>
                ) : (
                  <span className="font-display text-xs uppercase tracking-widest text-slate-400">🔒 Débloqué au palier {selected.tier} ({((selected.tier - 1) * XP_PER_TIER).toLocaleString('fr-FR')} XP)</span>
                )}
                <button className="btn-ghost" onClick={() => setSelected(null)}>Fermer l’essai</button>
              </div>
            </div>
          )}
        </div>

        {/* récompenses */}
        <div>
          <div className="mb-4 flex flex-wrap gap-2">
            {(['all', ...KINDS] as const).map((k) => (
              <button key={k} className="select-card px-3 py-1.5 font-display text-[11px] uppercase tracking-widest" data-active={filter === k} onClick={() => setFilter(k)}>
                {k === 'all' ? 'Les 50 paliers' : `${KIND_ICON[k]} ${KIND_LABEL[k]}`}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
            {list.map((item) => {
              const unlocked = item.tier <= tier;
              const isWorn = worn[item.kind] === item.id || (!worn[item.kind] && item.id === DEFAULTS[item.kind].id);
              const rc = RARITY[item.rarity].color;
              return (
                <button key={item.id} onClick={() => setSelected(item)} data-testid={`reward-${item.id}`}
                  className={`group relative flex flex-col items-start gap-2 rounded-md border p-3 text-left transition hover:-translate-y-0.5 ${selected?.id === item.id ? 'bg-white/10' : 'bg-white/[0.03]'}`}
                  style={{ borderColor: selected?.id === item.id ? rc : `${rc}44`, boxShadow: item.rarity === 'mythic' || item.rarity === 'legendary' ? `0 0 14px ${rc}33` : undefined }}>
                  <div className="flex w-full items-center justify-between font-display text-[10px] uppercase tracking-widest">
                    <span className="text-slate-400">{item.tier ? `Palier ${item.tier}` : 'Base'}</span>
                    <span style={{ color: rc }}>{KIND_ICON[item.kind]}</span>
                  </div>
                  <div className={unlocked ? '' : 'opacity-40 grayscale-[60%]'}><Swatch item={item} /></div>
                  <p className="font-display text-xs font-bold uppercase leading-tight">{item.name}</p>
                  <p className="font-display text-[9px] uppercase tracking-widest" style={{ color: rc }}>{RARITY[item.rarity].label}</p>
                  {!unlocked && <span className="absolute right-2 top-8 text-sm">🔒</span>}
                  {isWorn && <span className="absolute right-2 top-8 font-display text-[9px] uppercase tracking-widest" style={{ color: "#b6ff00" }}>Équipé</span>}
                  {unlocked && !isWorn && tier > 0 && item.tier === tier && <span className="absolute -top-2 left-2 rounded bg-magenta-neon px-1.5 font-display text-[9px] uppercase text-black">Nouveau</span>}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
