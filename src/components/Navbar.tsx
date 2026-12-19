'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState } from 'react';
import { useAuth } from '@/store/auth';
import { getSupabase } from '@/lib/supabase/client';
import RankBadge from './ui/RankBadge';

const LINKS = [
  { href: '/', label: 'Accueil' },
  { href: '/play', label: 'Jouer' },
  { href: '/arsenal', label: 'Arsenal' },
  { href: '/pass', label: 'Pass' },
  { href: '/profile', label: 'Profil' },
  { href: '/leaderboard', label: 'Classement' },
  { href: '/options', label: 'Options' },
];

export default function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const { session, profile } = useAuth();
  const [open, setOpen] = useState(false);

  const logout = async () => {
    await getSupabase()?.auth.signOut();
    router.push('/');
  };

  return (
    <nav className="sticky top-0 z-40 border-b border-cyan-neon/20 bg-void/80 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4">
        <Link href="/" className="group flex items-center gap-2">
          <span className="grid h-8 w-8 rotate-45 place-items-center border border-cyan-neon shadow-neon">
            <span className="-rotate-45 font-display text-sm font-black text-cyan-neon">N</span>
          </span>
          <span className="font-display text-lg font-black tracking-[0.25em]">
            NEXUS<span className="text-magenta-neon">ARENA</span>
          </span>
        </Link>

        <div className="hidden items-center gap-1 md:flex">
          {LINKS.map((l) => {
            const active = l.href === '/' ? pathname === '/' : pathname.startsWith(l.href);
            return (
              <Link
                key={l.href}
                href={l.href}
                className={`relative px-3 py-2 font-display text-xs uppercase tracking-widest transition-colors ${
                  active ? 'text-cyan-neon' : 'text-slate-400 hover:text-white'
                }`}
              >
                {l.label}
                {active && <span className="absolute inset-x-3 -bottom-[13px] h-0.5 bg-cyan-neon shadow-neon" />}
              </Link>
            );
          })}
        </div>

        <div className="hidden items-center gap-3 md:flex">
          {session && profile ? (
            <>
              <Link href="/profile" className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full" style={{ background: profile.avatar_color, boxShadow: `0 0 8px ${profile.avatar_color}` }} />
                <span className="font-display text-sm">{profile.username}</span>
                <RankBadge rank={profile.rank} level={profile.level} size="sm" />
              </Link>
              <button onClick={logout} className="btn-ghost text-xs">Quitter</button>
            </>
          ) : (
            <Link href="/auth" className="btn-neon text-xs">Connexion</Link>
          )}
        </div>

        <button className="md:hidden" onClick={() => setOpen(!open)} aria-label="Menu">
          <svg viewBox="0 0 24 24" className="h-7 w-7 stroke-cyan-neon" fill="none" strokeWidth="2">
            <path d={open ? 'M6 6l12 12M6 18L18 6' : 'M4 7h16M4 12h16M4 17h16'} />
          </svg>
        </button>
      </div>

      {open && (
        <div className="border-t border-cyan-neon/20 bg-void/95 px-4 py-3 md:hidden">
          {LINKS.map((l) => (
            <Link key={l.href} href={l.href} onClick={() => setOpen(false)} className="block py-2 font-display text-sm uppercase tracking-widest text-slate-300">
              {l.label}
            </Link>
          ))}
          {session ? (
            <button onClick={logout} className="mt-2 font-display text-sm uppercase text-magenta-neon">Déconnexion</button>
          ) : (
            <Link href="/auth" onClick={() => setOpen(false)} className="mt-2 block font-display text-sm uppercase text-cyan-neon">Connexion</Link>
          )}
        </div>
      )}
    </nav>
  );
}
