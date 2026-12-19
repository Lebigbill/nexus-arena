'use client';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { CLASSES, DEFENSES, WEAPONS, type ClassId, type DefenseId, type WeaponId } from '@/lib/game/config';
import { useLoadout } from '@/store/loadout';
import { useCosmetics } from '@/store/cosmetics';
import { useAuth } from '@/store/auth';
import { sanitizeEquipped, tierFromXp } from '@/lib/battlepass';
import { PageTitle } from '@/components/ui/Panel';

const CharacterPreview = dynamic(() => import('@/components/three/CharacterPreview'), {
  ssr: false,
  loading: () => <div className="grid h-full place-items-center font-display text-xs uppercase tracking-widest text-cyan-neon animate-pulse">Chargement du modèle…</div>,
});

function Bar({ label, value, max }: { label: string; value: number; max: number }) {
  return (
    <div>
      <div className="flex justify-between font-display text-[10px] uppercase tracking-widest text-slate-400">
        <span>{label}</span><span className="text-white">{value}</span>
      </div>
      <div className="stat-bar mt-1"><span style={{ width: `${Math.min(100, (value / max) * 100)}%` }} /></div>
    </div>
  );
}

export default function ArsenalPage() {
  const { classId, weaponId, defenseId, setClass, setWeapon, setDefense } = useLoadout();
  const equipped = useCosmetics((s) => s.equipped);
  const xp = useAuth((s) => s.profile?.xp);
  const worn = sanitizeEquipped(equipped, xp === undefined ? 0 : tierFromXp(xp));
  const cls = CLASSES[classId];
  const weapon = WEAPONS[weaponId];
  const defense = DEFENSES[defenseId];

  return (
    <div className="mx-auto max-w-7xl px-4 py-10">
      <PageTitle kicker="Configuration" title="Arsenal">
        Choisissez votre classe, votre arme et votre défense. Votre équipement est sauvegardé automatiquement.
      </PageTitle>

      <div className="grid gap-8 lg:grid-cols-[1fr_1.1fr]">
        {/* Aperçu 3D */}
        <div className="lg:sticky lg:top-24 lg:self-start">
          <div className="panel h-[460px] p-0 overflow-hidden">
            <CharacterPreview classId={classId} weaponId={weaponId} cosmetics={worn} />
            <div className="pointer-events-none absolute left-4 top-4">
              <p className="font-display text-2xl font-black uppercase" style={{ color: cls.color, textShadow: `0 0 12px ${cls.color}` }}>{cls.name}</p>
              <p className="font-display text-[11px] uppercase tracking-widest text-slate-400">{cls.role} · {weapon.name} · {defense.name}</p>
            </div>
          </div>
          <div className="panel mt-4 grid grid-cols-2 gap-4">
            <Bar label="Points de vie" value={cls.hp} max={200} />
            <Bar label="Bouclier" value={cls.shield} max={100} />
            <Bar label="Vitesse" value={cls.speed} max={9} />
            <Bar label="Énergie" value={cls.energy} max={150} />
          </div>
          <Link href="/play" className="btn-neon mt-4 w-full py-4">Prêt au combat ▶</Link>
        </div>

        <div className="space-y-10">
          {/* Classes */}
          <section>
            <h2 className="mb-4 font-display text-sm uppercase tracking-[0.3em] text-magenta-neon">01 · Classe</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {Object.values(CLASSES).map((c) => (
                <button key={c.id} className="select-card" data-active={c.id === classId} onClick={() => setClass(c.id as ClassId)}>
                  <div className="flex items-center justify-between">
                    <span className="font-display font-bold uppercase" style={{ color: c.color }}>{c.name}</span>
                    <span className="font-display text-[10px] uppercase tracking-widest text-slate-500">{c.role}</span>
                  </div>
                  <p className="mt-1 text-sm text-slate-400">PV {c.hp} · Vitesse {c.speed}</p>
                  <p className="mt-2 text-sm text-slate-300"><span className="text-white">{c.ability.name}</span> ({c.ability.cooldown}s)</p>
                  <p className="text-xs text-slate-500">{c.ability.description}</p>
                </button>
              ))}
            </div>
          </section>

          {/* Armes */}
          <section>
            <h2 className="mb-4 font-display text-sm uppercase tracking-[0.3em] text-magenta-neon">02 · Arme</h2>
            <div className="grid gap-3">
              {Object.values(WEAPONS).map((w) => (
                <button key={w.id} className="select-card" data-active={w.id === weaponId} onClick={() => setWeapon(w.id as WeaponId)}>
                  <div className="flex items-center justify-between">
                    <span className="font-display font-bold uppercase" style={{ color: w.color, textShadow: `0 0 8px ${w.color}` }}>{w.name}</span>
                    <span className="font-display text-[10px] uppercase tracking-widest text-slate-500">{w.type}</span>
                  </div>
                  <p className="mt-1 text-sm text-slate-400">{w.description}</p>
                  <div className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-4">
                    <Bar label="Dégâts" value={w.damage} max={110} />
                    <Bar label="Cadence" value={w.fireRate} max={9} />
                    <Bar label="Portée" value={w.range} max={250} />
                    <div className="font-display text-[10px] uppercase tracking-widest text-slate-400">
                      {w.magazine > 0 ? <>Chargeur <span className="text-white">{w.magazine}</span></> : w.heatPerShot ? <>Surchauffe <span className="text-white">{w.heatPerShot}%</span></> : <>Munitions <span className="text-white">∞</span></>}
                      <br />Recharge <span className="text-white">{w.reloadTime}s</span>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </section>

          {/* Défenses */}
          <section>
            <h2 className="mb-4 font-display text-sm uppercase tracking-[0.3em] text-magenta-neon">03 · Défense</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {Object.values(DEFENSES).map((d) => (
                <button key={d.id} className="select-card" data-active={d.id === defenseId} onClick={() => setDefense(d.id as DefenseId)}>
                  <span className="font-display font-bold uppercase" style={{ color: d.color }}>{d.name}</span>
                  <p className="mt-1 text-sm text-slate-400">{d.description}</p>
                  <p className="mt-2 font-display text-[10px] uppercase tracking-widest text-slate-500">
                    {d.cooldown ? `Recharge ${d.cooldown}s` : 'Passif'}
                  </p>
                </button>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
