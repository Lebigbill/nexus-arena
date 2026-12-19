'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useGame } from '@/store/game';
import { useLoadout } from '@/store/loadout';
import { useSettings } from '@/store/settings';
import { CLASSES, DEFENSES, MAPS, WEAPONS, type MapId, type WeaponId } from '@/lib/game/config';
import { input } from '@/game/input';
import { LOCAL_ID, localPlayer } from '@/game/Player';
import { entities, isCloaked, now } from '@/game/combat/entities';
import type { MapLayout } from '@/game/maps/types';
import { LoadingOverlay } from '@/components/ui/LoadingScreen';
import type { NetSession } from '@/net/session';
import { ConnectionBanner, EndScreen, OnlineScoreboard, OnlineTopBar, useSession } from './OnlineHUD';

// ------------------------------------------------------------------ Réticule

function Crosshair() {
  const aiming = useGame((s) => s.aiming);
  const speed = useGame((s) => s.speed);
  const charge = useGame((s) => s.charge);
  const hit = useGame((s) => s.hitmarker);
  const weaponId = useActiveWeapon();
  const [showHit, setShowHit] = useState(false);
  useEffect(() => {
    if (!hit) return;
    setShowHit(true);
    const t = setTimeout(() => setShowHit(false), hit.kill ? 400 : 160);
    return () => clearTimeout(t);
  }, [hit]);

  if (aiming && weaponId === 'railgun') return <Scope charge={charge} />;
  const gap = aiming ? 3 : 6 + Math.min(10, speed * 0.8);
  const hitColor = hit?.kill ? '#ff3355' : hit?.headshot ? '#ffd24a' : '#ffffff';
  return (
    <div className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
      <div className="relative h-0 w-0">
        <span className="absolute h-1 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-cyan-neon shadow-neon" />
        {weaponId !== 'fusion_blade' && [0, 90, 180, 270].map((r) => (
          <span key={r} className="absolute left-0 top-0 h-[2px] w-2.5 bg-cyan-neon/90 transition-transform duration-75"
            style={{ transform: `rotate(${r}deg) translateX(${gap}px) translateY(-1px)`, transformOrigin: '0 50%' }} />
        ))}
        {showHit && [45, 135, 225, 315].map((r) => (
          <span key={r} className="absolute left-0 top-0 h-[2px] w-3"
            style={{ background: hitColor, boxShadow: `0 0 6px ${hitColor}`, transform: `rotate(${r}deg) translateX(7px) translateY(-1px)`, transformOrigin: '0 50%' }} />
        ))}
        {charge > 0 && (
          <svg className="absolute -left-6 -top-6 h-12 w-12 -rotate-90" viewBox="0 0 48 48">
            <circle cx="24" cy="24" r="20" fill="none" stroke="rgba(255,255,255,.15)" strokeWidth="3" />
            <circle cx="24" cy="24" r="20" fill="none" stroke={charge >= 1 ? '#ffffff' : '#7cc4ff'} strokeWidth="3" strokeDasharray={`${charge * 125.6} 200`} />
          </svg>
        )}
      </div>
    </div>
  );
}

function Scope({ charge }: { charge: number }) {
  return (
    <div className="pointer-events-none absolute inset-0" style={{ background: 'radial-gradient(circle at center, transparent 0 34vh, rgba(0,0,0,.92) 34.3vh)' }}>
      <div className="absolute left-1/2 top-0 h-full w-px -translate-x-1/2 bg-cyan-neon/40" />
      <div className="absolute left-0 top-1/2 h-px w-full -translate-y-1/2 bg-cyan-neon/40" />
      <div className="absolute left-1/2 top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-danger shadow-[0_0_8px_#ff3355]" />
      <div className="absolute left-1/2 top-[calc(50%+40px)] h-1 w-40 -translate-x-1/2 bg-white/10">
        <div className="h-full bg-white shadow-[0_0_10px_#7cc4ff]" style={{ width: `${charge * 100}%` }} />
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ Vitales

function Bar({ value, max, color, height = 'h-3', glow }: { value: number; max: number; color: string; height?: string; glow?: boolean }) {
  return (
    <div className={`${height} skew-x-[-20deg] border border-white/20 bg-black/50`}>
      <div className="h-full transition-[width] duration-150" style={{ width: `${Math.max(0, Math.min(1, value / Math.max(1, max))) * 100}%`, background: color, boxShadow: glow ? `0 0 10px ${color}` : undefined }} />
    </div>
  );
}

function Vitals() {
  const { hp, maxHp, shield, maxShield, energy, maxEnergy, bubble, boosted, cloaked, hovering } = useGame();
  const { classId } = useLoadout();
  const cls = CLASSES[classId];
  return (
    <div className="pointer-events-none absolute bottom-6 left-6 w-80">
      <div className="mb-1 flex items-center gap-2 font-display text-[10px] uppercase tracking-[0.3em]">
        <span style={{ color: cls.color }}>{cls.name}</span>
        {boosted && <span className="animate-pulse text-magenta-neon">Dégâts ×1.5</span>}
        {cloaked && <span className="text-purple-400">Camouflé</span>}
        {hovering && <span className="text-cyan-neon">Vol stationnaire</span>}
        {bubble > 0 && <span className="text-cyan-neon">Bulle {Math.ceil(bubble)}</span>}
      </div>
      <div className="mb-1.5"><Bar value={shield} max={maxShield} color="#00f0ff" height="h-2" glow /></div>
      <div className="flex items-end gap-3">
        <div className="flex-1"><Bar value={hp} max={maxHp} color={hp / maxHp < 0.3 ? '#ff3355' : '#b6ff00'} height="h-4" /></div>
        <span className="w-14 text-right font-display text-3xl font-black leading-none">{Math.ceil(hp)}</span>
      </div>
      <div className="mt-1.5 w-2/3"><Bar value={energy} max={maxEnergy} color="#ffd24a" height="h-1" /></div>
      <Abilities />
    </div>
  );
}

function CooldownBox({ keyLabel, name, color, cd, total, active, passive }: { keyLabel: string; name: string; color: string; cd: number; total: number; active: boolean; passive?: boolean }) {
  const ready = cd <= 0 && !active;
  return (
    <div className={`relative overflow-hidden border px-2.5 py-1.5 font-display text-[10px] uppercase tracking-widest ${ready || passive ? 'bg-black/60' : 'bg-black/40'}`}
      style={{ borderColor: active ? color : ready || passive ? `${color}aa` : 'rgba(255,255,255,.15)', boxShadow: active ? `0 0 12px ${color}` : undefined }}>
      {!ready && !passive && !active && (
        <div className="absolute inset-y-0 left-0 bg-white/10" style={{ width: `${(1 - cd / Math.max(1, total)) * 100}%` }} />
      )}
      <span className="relative">
        <span style={{ color }}>{keyLabel}</span>{' '}
        <span className={ready || active || passive ? 'text-white' : 'text-slate-500'}>{name}</span>
        {!ready && !passive && !active && <span className="ml-1 text-slate-300">{cd.toFixed(1)}s</span>}
      </span>
    </div>
  );
}

function Abilities() {
  const { abilityCd, abilityActive, defenseCd, defenseActive, techMode } = useGame();
  const { classId, defenseId } = useLoadout();
  const layout = useSettings((s) => s.layout);
  const cls = CLASSES[classId];
  const def = DEFENSES[defenseId];
  const abilityName = classId === 'technomancer' ? (techMode === 'turret' ? 'Tourelle' : 'Drone · maintenir: Tourelle') : cls.ability.name;
  return (
    <div className="mt-3 flex flex-wrap gap-2">
      <CooldownBox keyLabel="E" name={abilityName} color={cls.color} cd={abilityCd} total={cls.ability.cooldown} active={abilityActive} />
      <CooldownBox keyLabel={layout === 'azerty' ? 'A/F' : 'Q/F'} name={def.name} color={def.color} cd={defenseCd} total={def.cooldown + (def.duration ?? 0)} active={defenseActive} passive={defenseId === 'reactive_armor'} />
    </div>
  );
}

/** Arme en main (le HUD suit le changement d'arme). */
function useActiveWeapon(): WeaponId {
  const { weaponId } = useLoadout();
  const active = useGame((s) => s.activeWeapon);
  return active && active in WEAPONS ? (active as WeaponId) : weaponId;
}

function WeaponPanel() {
  const weaponId = useActiveWeapon();
  const other = useGame((s) => s.otherWeapon);
  const slot = useGame((s) => s.slot);
  const { ammo, reserve, heat, overheated, reloading } = useGame();
  const w = WEAPONS[weaponId];
  const o = other && other in WEAPONS ? WEAPONS[other as WeaponId] : null;
  return (
    <div className="pointer-events-none absolute bottom-6 right-6 w-64 text-right">
      {o && (
        <p className="font-display text-[10px] uppercase tracking-widest text-slate-500">
          <span className="mr-1 border border-white/20 px-1">{slot === 0 ? 2 : 1}</span>{o.name}
        </p>
      )}
      <p className="font-display text-lg font-bold uppercase" style={{ color: w.color, textShadow: `0 0 10px ${w.color}` }}>
        {o && <span className="mr-2 border border-current px-1 text-xs align-middle">{slot + 1}</span>}{w.name}
      </p>
      {w.magazine > 0 ? (
        <p className="font-display text-5xl font-black leading-none">
          <span className={ammo <= w.magazine * 0.25 ? 'text-danger' : ''}>{ammo}</span>
          <span className="text-xl text-slate-500"> / {reserve}</span>
        </p>
      ) : w.heatPerShot ? (
        <div className="mt-2">
          <div className="flex justify-between font-display text-[10px] uppercase tracking-widest text-slate-400">
            <span>{overheated ? <span className="text-danger">Surchauffe</span> : 'Chaleur'}</span><span>{Math.round(heat)}%</span>
          </div>
          <div className="mt-1 h-2 bg-white/10">
            <div className="h-full transition-all" style={{ width: `${heat}%`, background: overheated ? '#ff3355' : heat > 70 ? '#ff9d00' : w.color }} />
          </div>
        </div>
      ) : (
        <p className="font-display text-5xl font-black leading-none">∞</p>
      )}
      {reloading >= 0 && (
        <div className="mt-2">
          <p className="font-display text-[10px] uppercase tracking-[0.3em] text-amber-300">{overheated ? 'Refroidissement' : 'Rechargement'}</p>
          <div className="ml-auto mt-1 h-1 w-40 bg-white/10"><div className="h-full bg-amber-300" style={{ width: `${Math.min(1, reloading) * 100}%` }} /></div>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ Kill feed / indicateurs

function KillFeed() {
  const feed = useGame((s) => s.killFeed);
  const [, force] = useState(0);
  useEffect(() => {
    const iv = setInterval(() => force((n) => n + 1), 1000);
    return () => clearInterval(iv);
  }, []);
  const born = useRef(new Map<number, number>());
  const t = Date.now();
  feed.forEach((k) => { if (!born.current.has(k.id)) born.current.set(k.id, t); });
  const visible = feed.filter((k) => t - (born.current.get(k.id) ?? t) < 6000);
  return (
    <div className="pointer-events-none absolute right-6 top-12 flex flex-col items-end gap-1">
      {visible.map((k) => (
        <div key={k.id} className={`animate-rise border bg-black/60 px-3 py-1 font-display text-[11px] uppercase tracking-wider ${k.mine ? 'border-cyan-neon/60' : 'border-white/10'}`}>
          {k.killer && <span style={{ color: k.killerColor }}>{k.killer}</span>}
          <span className="mx-2 text-slate-400">[{k.cause}{k.headshot ? ' ◎' : ''}]</span>
          <span style={{ color: k.victimColor }}>{k.victim}</span>
        </div>
      ))}
    </div>
  );
}

function DamageIndicators() {
  const dirs = useGame((s) => s.damageDirs);
  const [live, setLive] = useState<{ id: number; angle: number; at: number }[]>([]);
  useEffect(() => {
    const last = dirs[dirs.length - 1];
    if (!last) return;
    setLive((l) => [...l.filter((x) => Date.now() - x.at < 1000), { ...last, at: Date.now() }]);
    const tm = setTimeout(() => setLive((l) => l.filter((x) => Date.now() - x.at < 1000)), 1100);
    return () => clearTimeout(tm);
  }, [dirs]);
  return (
    <div className="pointer-events-none absolute left-1/2 top-1/2">
      {live.map((d) => (
        <div key={d.id} className="absolute left-0 top-0" style={{ transform: `rotate(${d.angle}rad)` }}>
          <div className="absolute -left-10 -top-[150px] h-6 w-20 animate-pulse"
            style={{ background: 'radial-gradient(ellipse at center bottom, rgba(255,51,85,.9), transparent 70%)', clipPath: 'polygon(0 100%, 50% 0, 100% 100%)' }} />
        </div>
      ))}
    </div>
  );
}

function ScreenEffects() {
  const { hp, maxHp, cloaked, boosted, bubble } = useGame();
  const low = hp / maxHp < 0.3 && hp > 0;
  return (
    <>
      {low && <div className="pointer-events-none absolute inset-0 animate-pulse" style={{ boxShadow: 'inset 0 0 160px rgba(255,51,85,.65)' }} />}
      {cloaked && <div className="pointer-events-none absolute inset-0" style={{ background: 'rgba(168,85,247,.12)', boxShadow: 'inset 0 0 120px rgba(168,85,247,.5)' }} />}
      {boosted && <div className="pointer-events-none absolute inset-0" style={{ boxShadow: 'inset 0 0 60px rgba(255,43,214,.35)' }} />}
      {bubble > 0 && (
        <div className="pointer-events-none absolute inset-x-[12%] top-[8%] h-[84%] rounded-[50%] border-2 border-cyan-neon/30"
          style={{ boxShadow: `inset 0 0 ${20 + bubble / 4}px rgba(0,240,255,.25)` }} />
      )}
    </>
  );
}

// ------------------------------------------------------------------ Minimap

function Minimap({ layout }: { layout: MapLayout }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const SIZE = 180;
    const iv = setInterval(() => {
      const c = ref.current;
      if (!c) return;
      const g = c.getContext('2d')!;
      const scale = (SIZE / 2 - 6) / layout.bounds;
      const px = localPlayer.position.x;
      const pz = localPlayer.position.z;
      const yaw = localPlayer.yaw;
      g.clearRect(0, 0, SIZE, SIZE);
      g.save();
      g.beginPath();
      g.arc(SIZE / 2, SIZE / 2, SIZE / 2 - 2, 0, Math.PI * 2);
      g.clip();
      g.fillStyle = 'rgba(5,6,13,.75)';
      g.fillRect(0, 0, SIZE, SIZE);
      // repère centré sur le joueur, avant vers le haut
      g.translate(SIZE / 2, SIZE / 2);
      g.rotate(yaw);
      g.scale(scale, scale);
      g.translate(-px, -pz);
      layout.minimap.lines.forEach(([x1, z1, x2, z2]) => {
        g.strokeStyle = 'rgba(255,255,255,.35)';
        g.lineWidth = 3 / scale;
        g.beginPath(); g.moveTo(x1, z1); g.lineTo(x2, z2); g.stroke();
      });
      layout.minimap.rects.forEach((r) => {
        g.fillStyle = 'rgba(20,24,45,.95)';
        g.fillRect(r.x - r.w / 2, r.z - r.d / 2, r.w, r.d);
        g.strokeStyle = r.color;
        g.lineWidth = 1.5 / scale;
        g.strokeRect(r.x - r.w / 2, r.z - r.d / 2, r.w, r.d);
      });
      const t = now();
      const me = entities.get(LOCAL_ID);
      entities.forEach((e) => {
        if (!e.alive || e.isLocal) return;
        const ally = me && me.team !== 'none' && me.team === e.team;
        const near = Math.hypot(e.position.x - px, e.position.z - pz) < 18;
        const loud = t - e.lastFiredAt < 2.5;
        if (!ally && (isCloaked(e, t) || !(near || loud))) return;
        g.fillStyle = ally ? '#00f0ff' : '#ff3355';
        g.beginPath(); g.arc(e.position.x, e.position.z, 3.5 / scale, 0, Math.PI * 2); g.fill();
      });
      g.restore();
      // joueur
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.moveTo(SIZE / 2, SIZE / 2 - 7); g.lineTo(SIZE / 2 + 5, SIZE / 2 + 5); g.lineTo(SIZE / 2, SIZE / 2 + 2); g.lineTo(SIZE / 2 - 5, SIZE / 2 + 5);
      g.closePath(); g.fill();
      g.strokeStyle = 'rgba(0,240,255,.6)';
      g.lineWidth = 2;
      g.beginPath(); g.arc(SIZE / 2, SIZE / 2, SIZE / 2 - 2, 0, Math.PI * 2); g.stroke();
    }, 100);
    return () => clearInterval(iv);
  }, [layout]);
  return <canvas ref={ref} width={180} height={180} className="pointer-events-none absolute left-6 top-10 h-[180px] w-[180px]" />;
}

// ------------------------------------------------------------------ Tableau des scores

function Scoreboard() {
  const open = useGame((s) => s.scoreboardOpen);
  const [rows, setRows] = useState<{ id: string; name: string; cls: string; color: string; k: number; d: number; a: number; dmg: number; acc: number; alive: boolean }[]>([]);
  useEffect(() => {
    if (!open) return;
    const update = () => setRows([...entities.values()].map((e) => ({
      id: e.id, name: e.name, cls: CLASSES[e.classId].name, color: CLASSES[e.classId].color, k: e.stats.kills, d: e.stats.deaths,
      a: e.stats.assists, dmg: Math.round(e.stats.damage), acc: Math.round((100 * e.stats.shotsHit) / Math.max(1, e.stats.shotsFired)), alive: e.alive,
    })).sort((x, y) => y.k - x.k || x.d - y.d));
    update();
    const iv = setInterval(update, 250);
    return () => clearInterval(iv);
  }, [open]);
  if (!open) return null;
  return (
    <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-void/50">
      <div className="panel w-[min(94vw,720px)]">
        <h2 className="mb-4 font-display text-sm uppercase tracking-[0.4em] text-cyan-neon">Tableau des scores</h2>
        <table className="w-full text-sm">
          <thead className="font-display text-[10px] uppercase tracking-widest text-slate-500">
            <tr><th className="py-1 text-left">Pilote</th><th className="text-left">Classe</th><th>K</th><th>M</th><th>A</th><th>Dégâts</th><th>Préc.</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className={`border-t border-white/5 ${r.id === LOCAL_ID ? 'bg-cyan-neon/10' : ''} ${r.alive ? '' : 'opacity-50'}`}>
                <td className="py-1.5 font-display">{r.name}</td>
                <td style={{ color: r.color }}>{r.cls}</td>
                <td className="text-center text-acid">{r.k}</td>
                <td className="text-center text-danger">{r.d}</td>
                <td className="text-center">{r.a}</td>
                <td className="text-center">{r.dmg}</td>
                <td className="text-center">{r.acc}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ Divers

function TopBar({ mapId }: { mapId: MapId }) {
  const fps = useGame((s) => s.fps);
  const showFps = useSettings((s) => s.showFps);
  const kills = useGame((s) => s.kills);
  const deaths = useGame((s) => s.deaths);
  return (
    <div className="pointer-events-none absolute inset-x-0 top-3 flex justify-between px-6 font-display text-[10px] uppercase tracking-[0.3em] text-slate-400">
      <span>Entraînement · {MAPS[mapId].name}</span>
      <span className="space-x-4">
        <span>Éliminations <span className="text-acid">{kills}</span></span>
        <span>Morts <span className="text-danger">{deaths}</span></span>
        {showFps && <span>FPS <span className={fps < 45 ? 'text-danger' : 'text-acid'}>{fps}</span></span>}
      </span>
    </div>
  );
}

function Toast() {
  const toast = useGame((s) => s.toast);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!toast) return;
    setVisible(true);
    const t = setTimeout(() => setVisible(false), 1800);
    return () => clearTimeout(t);
  }, [toast]);
  if (!toast || !visible) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 top-[28%] flex justify-center">
      <div key={toast.id} className="animate-rise whitespace-nowrap font-display text-xl font-black uppercase tracking-[0.3em] text-magenta-neon neon-text-m">
        {toast.text}
      </div>
    </div>
  );
}

function Announce() {
  const a = useGame((s) => s.announce);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!a) return;
    setVisible(true);
    const t = setTimeout(() => setVisible(false), 2200);
    return () => clearTimeout(t);
  }, [a]);
  if (!a || !visible) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 top-[17%] flex justify-center">
     <div key={a.id} className="animate-slam text-center" data-testid="announce">
      <p className="whitespace-nowrap font-display text-3xl font-black uppercase italic tracking-[0.2em] md:text-4xl"
        style={{ color: a.color, textShadow: `0 0 18px ${a.color}, 0 0 40px ${a.color}66` }}>{a.title}</p>
      {a.sub && <p className="mt-1 font-display text-xs uppercase tracking-[0.5em] text-slate-200/80">{a.sub}</p>}
     </div>
    </div>
  );
}

function DeathScreen() {
  const respawnAt = useGame((s) => s.respawnAt);
  const killedBy = useGame((s) => s.killedBy);
  const spectating = useGame((s) => s.spectating);
  const [left, setLeft] = useState(0);
  useEffect(() => {
    const iv = setInterval(() => setLeft(Math.max(0, (respawnAt - Date.now()) / 1000)), 100);
    return () => clearInterval(iv);
  }, [respawnAt]);
  return (
    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center bg-danger/20 backdrop-grayscale">
      <p className="font-display text-5xl font-black uppercase tracking-[0.3em] text-danger">Éliminé</p>
      {killedBy && <p className="mt-3 font-display text-sm uppercase tracking-[0.3em] text-slate-200">par <span className="text-magenta-neon">{killedBy}</span></p>}
      {spectating
        ? <p className="mt-4 font-display text-sm uppercase tracking-[0.3em] text-slate-300">Éliminé de la partie · mode spectateur</p>
        : <p className="mt-4 font-display text-sm uppercase tracking-[0.3em] text-slate-300">Réapparition dans {left.toFixed(1)} s</p>}
      {!spectating && <RespawnLoadouts />}
    </div>
  );
}

/** Choix de l'équipement de la prochaine réapparition (touches 1 à 5). */
function RespawnLoadouts() {
  const lo = useLoadout();
  const next = useGame((s) => s.nextLoadout);
  const chosen = next ?? lo.active;
  useEffect(() => {
    const kd = (e: KeyboardEvent) => {
      const m = /^(?:Digit|Numpad)([1-5])$/.exec(e.code);
      if (!m) return;
      const i = +m[1] - 1;
      useLoadout.getState().setActive(i);
      useGame.getState().set({ nextLoadout: i });
    };
    window.addEventListener('keydown', kd);
    return () => window.removeEventListener('keydown', kd);
  }, []);
  return (
    <div className="mt-8 flex gap-2">
      {lo.loadouts.map((l, i) => (
        <div key={i} className={`w-36 border px-3 py-2 text-left ${i === chosen ? 'border-cyan-neon bg-cyan-neon/15' : 'border-white/15 bg-black/50'}`}>
          <p className="font-display text-[10px] text-slate-400">{i + 1}</p>
          <p className="truncate font-display text-xs font-bold uppercase" style={{ color: CLASSES[l.classId].color }}>{l.name}</p>
          <p className="truncate text-[10px] text-slate-300">{WEAPONS[l.primary].name}</p>
          <p className="truncate text-[10px] text-slate-500">{WEAPONS[l.secondary].name}</p>
        </div>
      ))}
    </div>
  );
}

/** Alertes d'environnement : hors zone, tempête, sas, plasma. */
function Alerts() {
  const out = useGame((s) => s.outOfZone);
  const hazard = useGame((s) => s.hazard);
  if (!out && !hazard) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 top-[18%] flex flex-col items-center gap-2">
      {out && <p className="animate-flicker rounded border border-magenta-neon/60 bg-magenta-neon/15 px-4 py-2 font-display text-sm uppercase tracking-[0.3em] text-magenta-neon">Hors de la zone · retournez vers le centre</p>}
      {hazard && <p className="animate-pulse rounded border border-amber-300/60 bg-amber-300/10 px-4 py-1.5 font-display text-xs uppercase tracking-[0.3em] text-amber-200">{hazard}</p>}
    </div>
  );
}

function PauseMenu({ first, online }: { first: boolean; online?: boolean }) {
  const s = useSettings();
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-void/75 backdrop-blur-sm" onClick={(e) => e.stopPropagation()}>
      <div className="panel w-[min(92vw,460px)]">
        <p className="font-display text-xs uppercase tracking-[0.4em] text-magenta-neon">{first ? (online ? 'Partie en ligne' : 'Entraînement') : 'Pause'}</p>
        <h2 className="neon-text mt-1 font-display text-3xl font-black uppercase">{first ? 'Prêt ?' : 'Système en veille'}</h2>
        {online && !first && <p className="mt-2 text-xs text-amber-300">La partie continue pendant la pause : vous restez vulnérable.</p>}
        <button className="btn-neon mt-6 w-full py-4" onClick={() => input.lock()}>
          {first ? '▶ Entrer dans l’arène' : '▶ Reprendre'}
        </button>
        <div className="mt-6 space-y-4">
          <div>
            <div className="flex justify-between"><span className="label-neon">Sensibilité</span><span className="font-display text-xs text-cyan-neon">{s.sensitivity.toFixed(2)}</span></div>
            <input type="range" className="range-neon" min={0.1} max={3} step={0.05} value={s.sensitivity} onChange={(e) => s.set({ sensitivity: +e.target.value })} />
          </div>
          <div>
            <div className="flex justify-between"><span className="label-neon">FOV</span><span className="font-display text-xs text-cyan-neon">{s.fov}°</span></div>
            <input type="range" className="range-neon" min={60} max={110} step={1} value={s.fov} onChange={(e) => s.set({ fov: +e.target.value })} />
          </div>
        </div>
        <div className="mt-6 grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-slate-400">
          <span><kbd className="text-cyan-neon">ZQSD / WASD</kbd> déplacement</span>
          <span><kbd className="text-cyan-neon">Espace</kbd> saut</span>
          <span><kbd className="text-cyan-neon">Clic gauche</kbd> tirer</span>
          <span><kbd className="text-cyan-neon">Clic droit</kbd> viser</span>
          <span><kbd className="text-cyan-neon">E</kbd> capacité</span>
          <span><kbd className="text-cyan-neon">A / F</kbd> défense</span>
          <span><kbd className="text-cyan-neon">R</kbd> recharger</span>
          <span><kbd className="text-cyan-neon">Maj</kbd> sprint</span>
          <span><kbd className="text-cyan-neon">Tab</kbd> scores</span>
          <span><kbd className="text-cyan-neon">Échap</kbd> pause</span>
        </div>
        <Link href="/play" className="btn-ghost mt-6 block text-center text-xs">{online ? 'Quitter la salle' : 'Quitter la partie'}</Link>
      </div>
    </div>
  );
}

function OnlineEnd({ session }: { session: NetSession }) {
  useSession(session);
  return session.roomPhase === 'ended' ? <EndScreen session={session} /> : null;
}

export default function HUD({ mapId, requestedMap, layout, session }: { mapId: MapId; requestedMap: MapId; layout: MapLayout; session?: NetSession }) {
  const phase = useGame((s) => s.phase);
  const [started, setStarted] = useState(false);
  useEffect(() => { if (phase === 'playing') setStarted(true); }, [phase]);

  if (phase === 'loading') return <LoadingOverlay label={`Chargement · ${MAPS[mapId].name}`} />;

  return (
    <div className="hud-legible pointer-events-none absolute inset-0 overflow-hidden text-white">
      <ScreenEffects />
      {session ? <OnlineTopBar session={session} /> : <TopBar mapId={mapId} />}
      {session && <ConnectionBanner session={session} />}
      <Minimap layout={layout} />
      <KillFeed />
      {phase !== 'dead' && <Crosshair />}
      <DamageIndicators />
      <Vitals />
      <WeaponPanel />
      <Toast />
      <Announce />
      {phase === 'dead' && <DeathScreen />}
      <Alerts />
      {session ? <OnlineScoreboard session={session} /> : <Scoreboard />}
      {(phase === 'ready' || phase === 'paused') && (
        <div className="pointer-events-auto"><PauseMenu first={!started} online={!!session} /></div>
      )}
      {session && <OnlineEnd session={session} />}
    </div>
  );
}
