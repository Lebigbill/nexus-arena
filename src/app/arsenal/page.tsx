'use client';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useState } from 'react';
import {
  ATTACHMENTS, CLASSES, DEFENSES, MAX_ATTACHMENTS, MAX_MODULES, MODULES, PRIMARY_WEAPONS, SECONDARY_WEAPONS, WEAPONS,
  buildWeaponDef,
  type AttachmentId, type ClassId, type CustomLoadout, type DefenseId, type ModuleId, type WeaponDef, type WeaponId,
} from '@/lib/game/config';
import { LOADOUT_SLOTS, useLoadout } from '@/store/loadout';
import { useCosmetics } from '@/store/cosmetics';
import { useAuth } from '@/store/auth';
import { sanitizeEquipped, tierFromXp } from '@/lib/battlepass';
import { PageTitle } from '@/components/ui/Panel';

const CharacterPreview = dynamic(() => import('@/components/three/CharacterPreview'), {
  ssr: false,
  loading: () => <div className="grid h-full place-items-center font-display text-xs uppercase tracking-widest text-cyan-neon animate-pulse">Chargement du modèle…</div>,
});

/** Barre de stat avec la valeur de base en gris et le gain/la perte des accessoires en couleur. */
function Bar({ label, value, base, max, unit = '', invert = false }: { label: string; value: number; base?: number; max: number; unit?: string; invert?: boolean }) {
  const b = base ?? value;
  const diff = value - b;
  const better = invert ? diff < 0 : diff > 0;
  const fmt = (n: number) => (Number.isInteger(n) ? n : n.toFixed(n < 10 ? 2 : 1));
  return (
    <div>
      <div className="flex justify-between font-display text-[10px] uppercase tracking-widest text-slate-400">
        <span>{label}</span>
        <span className="text-white">
          {fmt(value)}{unit}
          {Math.abs(diff) > 1e-3 && <span className={better ? 'ml-1 text-emerald-400' : 'ml-1 text-rose-400'}>({diff > 0 ? '+' : ''}{fmt(diff)})</span>}
        </span>
      </div>
      <div className="stat-bar mt-1"><span style={{ width: `${Math.min(100, (value / max) * 100)}%` }} /></div>
    </div>
  );
}

function WeaponStats({ id, att, modules }: { id: WeaponId; att: AttachmentId[]; modules: ModuleId[] }) {
  const base = WEAPONS[id];
  const w = buildWeaponDef(id, att, modules);
  const dmg = (d: WeaponDef) => d.damage * (d.pellets ?? 1);
  return (
    <div className="grid grid-cols-2 gap-x-6 gap-y-2">
      <Bar label={base.pellets ? `Dégâts (${base.pellets} plombs)` : 'Dégâts'} value={dmg(w)} base={dmg(base)} max={110} />
      <Bar label="Cadence" value={w.fireRate} base={base.fireRate} max={14} unit="/s" />
      <Bar label="Portée" value={w.range} base={base.range} max={250} unit=" m" />
      <Bar label="Rechargement" value={w.reloadTime} base={base.reloadTime} max={3} unit=" s" invert />
      {w.magazine > 0 && <Bar label="Chargeur" value={w.magazine} base={base.magazine} max={60} />}
      {(w.spreadMul ?? 1) !== 1 && <Bar label="Dispersion" value={Math.round((w.spreadMul ?? 1) * 100)} base={100} max={150} unit=" %" invert />}
    </div>
  );
}

function Section({ n, title, children, note }: { n: string; title: string; children: React.ReactNode; note?: string }) {
  return (
    <section>
      <div className="mb-3 flex items-baseline justify-between">
        <h2 className="font-display text-sm uppercase tracking-[0.3em] text-magenta-neon">{n} · {title}</h2>
        {note && <span className="font-display text-[10px] uppercase tracking-widest text-slate-500">{note}</span>}
      </div>
      {children}
    </section>
  );
}

function WeaponPicker({ list, value, onPick }: { list: WeaponId[]; value: WeaponId; onPick: (w: WeaponId) => void }) {
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {list.map((id) => {
        const w = WEAPONS[id];
        return (
          <button key={id} className="select-card py-3" data-active={id === value} onClick={() => onPick(id)}>
            <div className="flex items-center justify-between">
              <span className="font-display font-bold uppercase" style={{ color: w.color, textShadow: `0 0 8px ${w.color}` }}>{w.name}</span>
              <span className="font-display text-[10px] uppercase tracking-widest text-slate-500">{w.type}</span>
            </div>
            <p className="mt-1 text-xs text-slate-400">{w.description}</p>
          </button>
        );
      })}
    </div>
  );
}

function AttachmentPicker({ weapon, value, onChange }: { weapon: WeaponId; value: AttachmentId[]; onChange: (a: AttachmentId[]) => void }) {
  const fits = (Object.values(ATTACHMENTS)).filter((a) => a.fits(WEAPONS[weapon]));
  if (!fits.length) return <p className="text-xs text-slate-500">Aucun accessoire ne se monte sur cette arme.</p>;
  return (
    <div className="grid gap-2 sm:grid-cols-3">
      {fits.map((a) => {
        const on = value.includes(a.id);
        const full = !on && value.length >= MAX_ATTACHMENTS;
        return (
          <button key={a.id} className="select-card py-2 text-left disabled:opacity-40" data-active={on} disabled={full}
            onClick={() => onChange(on ? value.filter((x) => x !== a.id) : [...value, a.id])}>
            <span className="font-display text-xs font-bold uppercase text-white">{on ? '✓ ' : ''}{a.name}</span>
            <p className="mt-0.5 text-[11px] leading-snug text-slate-400">{a.description}</p>
          </button>
        );
      })}
    </div>
  );
}

export default function ArsenalPage() {
  const { loadouts, active, setActive, update, resetSlot } = useLoadout();
  const [sel, setSel] = useState(active);
  const l: CustomLoadout = loadouts[sel] ?? loadouts[0];
  const set = (patch: Partial<CustomLoadout>) => update(sel, patch);
  const equipped = useCosmetics((s) => s.equipped);
  const xp = useAuth((s) => s.profile?.xp);
  const worn = sanitizeEquipped(equipped, xp === undefined ? 0 : tierFromXp(xp));
  const cls = CLASSES[l.classId];
  const hp = cls.hp + (l.modules.includes('plating') ? 20 : 0);
  const shield = cls.shield + (l.modules.includes('capacitor') ? 25 : 0);
  const speed = +(cls.speed * (l.modules.includes('servos') ? 1.08 : 1)).toFixed(2);

  return (
    <div className="mx-auto max-w-7xl px-4 py-10">
      <PageTitle kicker="Configuration" title="Arsenal">
        Créez jusqu’à {LOADOUT_SLOTS} classes personnalisées : classe, arme principale, arme secondaire, accessoires, défense et modules.
        L’équipement actif est celui avec lequel vous entrez en partie ; vous pouvez en changer à chaque réapparition (touches 1 à {LOADOUT_SLOTS}).
      </PageTitle>

      {/* emplacements */}
      <div className="mb-6 grid grid-cols-2 gap-2 sm:grid-cols-5">
        {loadouts.map((lo, i) => (
          <button key={i} className="select-card py-3" data-active={i === sel} onClick={() => setSel(i)}>
            <div className="flex items-center justify-between">
              <span className="font-display text-[10px] uppercase tracking-widest text-slate-500">Classe {i + 1}</span>
              {i === active && <span className="rounded bg-cyan-neon/20 px-1.5 font-display text-[9px] uppercase tracking-widest text-cyan-neon">Active</span>}
            </div>
            <p className="mt-1 truncate font-display font-bold uppercase text-white">{lo.name}</p>
            <p className="truncate text-[11px] text-slate-400">{WEAPONS[lo.primary].name} · {WEAPONS[lo.secondary].name}</p>
          </button>
        ))}
      </div>

      <div className="grid gap-8 lg:grid-cols-[1fr_1.15fr]">
        {/* Aperçu 3D et résumé */}
        <div className="lg:sticky lg:top-24 lg:self-start">
          <div className="panel relative h-[420px] overflow-hidden p-0">
            <CharacterPreview classId={l.classId} weaponId={l.primary} cosmetics={worn} />
            <div className="pointer-events-none absolute left-4 top-4">
              <p className="font-display text-2xl font-black uppercase" style={{ color: cls.color, textShadow: `0 0 12px ${cls.color}` }}>{l.name}</p>
              <p className="font-display text-[11px] uppercase tracking-widest text-slate-400">{cls.name} · {DEFENSES[l.defenseId].name}</p>
            </div>
          </div>
          <div className="panel mt-4 grid grid-cols-3 gap-4">
            <Bar label="Points de vie" value={hp} base={cls.hp} max={220} />
            <Bar label="Bouclier" value={shield} base={cls.shield} max={125} />
            <Bar label="Vitesse" value={speed} base={cls.speed} max={9} />
          </div>
          <div className="panel mt-4 space-y-4">
            <div>
              <p className="mb-2 font-display text-xs uppercase tracking-widest" style={{ color: WEAPONS[l.primary].color }}>Principale · {WEAPONS[l.primary].name}</p>
              <WeaponStats id={l.primary} att={l.primaryAtt} modules={l.modules} />
            </div>
            <div>
              <p className="mb-2 font-display text-xs uppercase tracking-widest" style={{ color: WEAPONS[l.secondary].color }}>Secondaire · {WEAPONS[l.secondary].name}</p>
              <WeaponStats id={l.secondary} att={l.secondaryAtt} modules={l.modules} />
            </div>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <button className="btn-neon py-3 disabled:opacity-50" disabled={sel === active} onClick={() => setActive(sel)}>
              {sel === active ? 'Équipement actif' : 'Équiper cette classe'}
            </button>
            <button className="btn-ghost py-3" onClick={() => resetSlot(sel)}>Réinitialiser</button>
          </div>
          <Link href="/play" className="btn-neon mt-3 w-full py-4">Prêt au combat ▶</Link>
        </div>

        <div className="space-y-8">
          <Section n="00" title="Nom">
            <input className="input-neon w-full" maxLength={20} value={l.name}
              onChange={(e) => set({ name: e.target.value })} onBlur={(e) => { if (!e.target.value.trim()) set({ name: `Classe ${sel + 1}` }); }} />
          </Section>

          <Section n="01" title="Classe">
            <div className="grid gap-2 sm:grid-cols-2">
              {Object.values(CLASSES).map((c) => (
                <button key={c.id} className="select-card py-3" data-active={c.id === l.classId} onClick={() => set({ classId: c.id as ClassId })}>
                  <div className="flex items-center justify-between">
                    <span className="font-display font-bold uppercase" style={{ color: c.color }}>{c.name}</span>
                    <span className="font-display text-[10px] uppercase tracking-widest text-slate-500">{c.role}</span>
                  </div>
                  <p className="mt-1 text-xs text-slate-400">PV {c.hp} · Bouclier {c.shield} · Vitesse {c.speed}</p>
                  <p className="mt-1 text-xs text-slate-300"><span className="text-white">{c.ability.name}</span> ({c.ability.cooldown}s) — {c.ability.description}</p>
                </button>
              ))}
            </div>
          </Section>

          <Section n="02" title="Arme principale">
            <WeaponPicker list={PRIMARY_WEAPONS} value={l.primary} onPick={(primary) => set({ primary })} />
          </Section>
          <Section n="03" title="Accessoires principale" note={`${l.primaryAtt.length}/${MAX_ATTACHMENTS}`}>
            <AttachmentPicker weapon={l.primary} value={l.primaryAtt} onChange={(primaryAtt) => set({ primaryAtt })} />
          </Section>

          <Section n="04" title="Arme secondaire">
            <WeaponPicker list={SECONDARY_WEAPONS} value={l.secondary} onPick={(secondary) => set({ secondary })} />
          </Section>
          <Section n="05" title="Accessoires secondaire" note={`${l.secondaryAtt.length}/${MAX_ATTACHMENTS}`}>
            <AttachmentPicker weapon={l.secondary} value={l.secondaryAtt} onChange={(secondaryAtt) => set({ secondaryAtt })} />
          </Section>

          <Section n="06" title="Défense">
            <div className="grid gap-2 sm:grid-cols-2">
              {Object.values(DEFENSES).map((d) => (
                <button key={d.id} className="select-card py-3" data-active={d.id === l.defenseId} onClick={() => set({ defenseId: d.id as DefenseId })}>
                  <div className="flex items-center justify-between">
                    <span className="font-display font-bold uppercase" style={{ color: d.color }}>{d.name}</span>
                    <span className="font-display text-[10px] uppercase tracking-widest text-slate-500">{d.cooldown ? `${d.cooldown}s` : 'Passif'}</span>
                  </div>
                  <p className="mt-1 text-xs text-slate-400">{d.description}</p>
                </button>
              ))}
            </div>
          </Section>

          <Section n="07" title="Modules" note={`${l.modules.length}/${MAX_MODULES}`}>
            <div className="grid gap-2 sm:grid-cols-2">
              {Object.values(MODULES).map((m) => {
                const on = l.modules.includes(m.id);
                const full = !on && l.modules.length >= MAX_MODULES;
                return (
                  <button key={m.id} className="select-card py-2 text-left disabled:opacity-40" data-active={on} disabled={full}
                    onClick={() => set({ modules: on ? l.modules.filter((x) => x !== m.id) : [...l.modules, m.id] })}>
                    <span className="font-display text-xs font-bold uppercase text-white">{on ? '✓ ' : ''}{m.name}</span>
                    <p className="mt-0.5 text-[11px] leading-snug text-slate-400">{m.description}</p>
                  </button>
                );
              })}
            </div>
          </Section>
        </div>
      </div>
    </div>
  );
}
