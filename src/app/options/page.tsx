'use client';
import { useSettings, type Quality, type Layout } from '@/store/settings';
import { PageTitle, Panel } from '@/components/ui/Panel';
import { audio } from '@/game/audio/sound';

function Slider({ label, value, min, max, step, onChange, format }: {
  label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; format?: (v: number) => string;
}) {
  return (
    <div>
      <div className="flex justify-between">
        <span className="label-neon">{label}</span>
        <span className="font-display text-xs text-cyan-neon">{format ? format(value) : value}</span>
      </div>
      <input type="range" className="range-neon" min={min} max={max} step={step} value={value} onChange={(e) => onChange(+e.target.value)} />
    </div>
  );
}

const CONTROLS: Record<Layout, [string, string][]> = {
  azerty: [['Z Q S D', 'Se déplacer'], ['Souris', 'Viser'], ['Clic gauche', 'Tirer'], ['Clic droit', 'Viser / zoom'], ['Espace', 'Sauter'], ['Maj', 'Sprinter'], ['E', 'Capacité de classe'], ['A / F', 'Défense'], ['R', 'Recharger'], ['Tab', 'Tableau des scores'], ['Échap', 'Menu pause']],
  qwerty: [['W A S D', 'Se déplacer'], ['Souris', 'Viser'], ['Clic gauche', 'Tirer'], ['Clic droit', 'Viser / zoom'], ['Espace', 'Sauter'], ['Shift', 'Sprinter'], ['E', 'Capacité de classe'], ['Q / F', 'Défense'], ['R', 'Recharger'], ['Tab', 'Tableau des scores'], ['Esc', 'Menu pause']],
};

export default function OptionsPage() {
  const s = useSettings();
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  return (
    <div className="mx-auto max-w-5xl px-4 py-10">
      <PageTitle kicker="Système" title="Options">Réglages sauvegardés localement dans votre navigateur.</PageTitle>
      <div className="grid gap-6 md:grid-cols-2">
        <Panel>
          <h2 className="mb-5 font-display text-sm uppercase tracking-[0.3em] text-magenta-neon">Contrôles</h2>
          <div className="space-y-5">
            <Slider label="Sensibilité souris" value={s.sensitivity} min={0.1} max={3} step={0.05} onChange={(v) => s.set({ sensitivity: v })} format={(v) => v.toFixed(2)} />
            <label className="flex items-center justify-between text-sm">
              <span className="label-neon mb-0">Inverser l’axe Y</span>
              <input type="checkbox" className="h-4 w-4 accent-cyan-neon" checked={s.invertY} onChange={(e) => s.set({ invertY: e.target.checked })} />
            </label>
            <div>
              <span className="label-neon">Disposition du clavier</span>
              <div className="grid grid-cols-2 gap-2">
                {(['azerty', 'qwerty'] as Layout[]).map((l) => (
                  <button key={l} className="select-card py-2 text-center font-display text-xs uppercase tracking-widest" data-active={s.layout === l} onClick={() => s.set({ layout: l })}>
                    {l === 'azerty' ? 'AZERTY (ZQSD)' : 'QWERTY (WASD)'}
                  </button>
                ))}
              </div>
              <p className="mt-2 text-xs text-slate-500">Les touches sont détectées par position physique : ZQSD et WASD fonctionnent quel que soit ce réglage, qui ne change que l’affichage.</p>
            </div>
          </div>
        </Panel>

        <Panel>
          <h2 className="mb-5 font-display text-sm uppercase tracking-[0.3em] text-magenta-neon">Graphismes</h2>
          <div className="space-y-5">
            <div>
              <span className="label-neon">Qualité</span>
              <div className="grid grid-cols-3 gap-2">
                {(['low', 'medium', 'high'] as Quality[]).map((q) => (
                  <button key={q} className="select-card py-2 text-center font-display text-xs uppercase tracking-widest" data-active={s.quality === q} onClick={() => s.set({ quality: q })}>
                    {q === 'low' ? 'Bas' : q === 'medium' ? 'Moyen' : 'Élevé'}
                  </button>
                ))}
              </div>
            </div>
            <Slider label="Champ de vision (FOV)" value={s.fov} min={60} max={110} step={1} onChange={(v) => s.set({ fov: v })} format={(v) => `${v}°`} />
            <label className="flex items-center justify-between text-sm">
              <span className="label-neon mb-0">Afficher les FPS</span>
              <input type="checkbox" className="h-4 w-4 accent-cyan-neon" checked={s.showFps} onChange={(e) => s.set({ showFps: e.target.checked })} />
            </label>
          </div>
        </Panel>

        <Panel>
          <h2 className="mb-5 font-display text-sm uppercase tracking-[0.3em] text-magenta-neon">Audio</h2>
          <div className="space-y-5">
            <Slider label="Volume général" value={s.masterVolume} min={0} max={1} step={0.01} onChange={(v) => { s.set({ masterVolume: v }); audio.play('hit'); }} format={pct} />
            <Slider label="Musique" value={s.musicVolume} min={0} max={1} step={0.01} onChange={(v) => s.set({ musicVolume: v })} format={pct} />
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-ghost px-3 py-1 text-[11px]" onClick={() => { audio.unlock(); audio.play('fire_plasma'); }}>▶ Tir</button>
              <button type="button" className="btn-ghost px-3 py-1 text-[11px]" onClick={() => { audio.unlock(); audio.play('explosion'); }}>▶ Explosion</button>
              <button type="button" className="btn-ghost px-3 py-1 text-[11px]" onClick={() => { audio.unlock(); audio.play('victory', null, { jitter: 0 }); }}>▶ Victoire</button>
            </div>
            <Slider label="Effets" value={s.sfxVolume} min={0} max={1} step={0.01} onChange={(v) => { s.set({ sfxVolume: v }); audio.play('hit'); }} format={pct} />
          </div>
        </Panel>

        <Panel>
          <h2 className="mb-5 font-display text-sm uppercase tracking-[0.3em] text-magenta-neon">Touches</h2>
          <ul className="space-y-1.5 text-sm">
            {CONTROLS[s.layout].map(([k, a]) => (
              <li key={a} className="flex justify-between border-b border-white/5 pb-1.5">
                <span className="text-slate-400">{a}</span>
                <kbd className="font-display text-xs text-cyan-neon">{k}</kbd>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
      <div className="mt-6 text-right">
        <button className="btn-ghost text-xs" onClick={s.reset}>Réinitialiser</button>
      </div>
    </div>
  );
}
