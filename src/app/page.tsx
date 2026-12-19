'use client';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { CLASSES, MAPS, MODES } from '@/lib/game/config';
import { useAuth } from '@/store/auth';

const HomeScene = dynamic(() => import('@/components/three/HomeScene'), { ssr: false });

export default function HomePage() {
  const { session, profile } = useAuth();
  return (
    <div>
      {/* HERO */}
      <section className="relative h-[calc(100vh-4rem)] min-h-[560px] overflow-hidden">
        <div className="absolute inset-0">
          <HomeScene />
        </div>
        <div className="absolute inset-0 bg-gradient-to-b from-void/30 via-transparent to-void" />
        <div className="relative z-10 mx-auto flex h-full max-w-7xl flex-col justify-center px-4">
          <p className="animate-rise font-display text-xs uppercase tracking-[0.5em] text-magenta-neon">
            Année 2187 · Mégastructure Orbitale Δ-7
          </p>
          <h1 className="mt-4 animate-rise font-display text-6xl font-black uppercase leading-none tracking-wider sm:text-8xl [animation-delay:.1s]">
            <span className="neon-text text-cyan-neon">Nexus</span>
            <br />
            <span className="neon-text-m text-magenta-neon">Arena</span>
          </h1>
          <p className="mt-6 max-w-xl animate-rise text-lg text-slate-300 [animation-delay:.2s]">
            Jusqu’à 8 combattants. 4 classes. 5 armes. 4 arènes mortelles.
            Une seule question : qui sortira vivant du Nexus ?
          </p>
          <div className="mt-10 flex flex-wrap gap-4 animate-rise [animation-delay:.3s]">
            <Link href="/play" className="btn-neon px-8 py-4 text-base">▶ Jouer</Link>
            <Link href="/arsenal" className="btn-magenta px-8 py-4 text-base">Arsenal</Link>
            {!session && <Link href="/auth" className="btn-ghost self-center px-5 py-3">Créer un compte</Link>}
          </div>
          {profile && (
            <p className="mt-6 font-display text-sm uppercase tracking-widest text-slate-400">
              Bon retour, <span className="text-cyan-neon">{profile.username}</span>
            </p>
          )}
        </div>
        <div className="absolute bottom-6 left-1/2 -translate-x-1/2 font-display text-[10px] uppercase tracking-[0.4em] text-slate-500 animate-pulse">
          ▼ Défiler
        </div>
      </section>

      {/* CLASSES */}
      <section className="mx-auto max-w-7xl px-4 py-20">
        <h2 className="font-display text-2xl font-black uppercase tracking-widest">
          <span className="text-magenta-neon">//</span> Classes de combat
        </h2>
        <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {Object.values(CLASSES).map((c) => (
            <div key={c.id} className="panel group transition hover:-translate-y-1">
              <div className="h-1 w-12" style={{ background: c.color, boxShadow: `0 0 10px ${c.color}` }} />
              <h3 className="mt-4 font-display text-xl font-bold uppercase" style={{ color: c.color }}>{c.name}</h3>
              <p className="font-display text-[11px] uppercase tracking-widest text-slate-500">{c.role}</p>
              <p className="mt-3 text-slate-300">{c.description}</p>
              <p className="mt-4 text-sm text-slate-400"><span className="text-white">{c.ability.name}</span> — {c.ability.description}</p>
            </div>
          ))}
        </div>
      </section>

      {/* MAPS + MODES */}
      <section className="mx-auto grid max-w-7xl gap-10 px-4 pb-24 lg:grid-cols-2">
        <div>
          <h2 className="font-display text-2xl font-black uppercase tracking-widest"><span className="text-cyan-neon">//</span> Arènes</h2>
          <div className="mt-6 space-y-3">
            {Object.values(MAPS).map((m) => (
              <div key={m.id} className="panel flex items-center gap-4 py-4">
                <div className="h-12 w-12 shrink-0" style={{ background: `linear-gradient(135deg, ${m.palette[0]}, ${m.palette[1]})` }} />
                <div>
                  <h3 className="font-display font-bold uppercase">{m.name}</h3>
                  <p className="text-sm text-slate-400">{m.description}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
        <div>
          <h2 className="font-display text-2xl font-black uppercase tracking-widest"><span className="text-magenta-neon">//</span> Modes de jeu</h2>
          <div className="mt-6 space-y-3">
            {Object.values(MODES).map((m) => (
              <div key={m.id} className="panel panel-m py-4">
                <h3 className="font-display font-bold uppercase text-magenta-neon">{m.name}</h3>
                <p className="text-sm text-slate-400">{m.description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <footer className="border-t border-white/5 py-8 text-center font-display text-[10px] uppercase tracking-[0.4em] text-slate-600">
        Nexus Arena · 2187 · Tous les combattants sont des volontaires (en théorie)
      </footer>
    </div>
  );
}
