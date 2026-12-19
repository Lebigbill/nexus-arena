export function Panel({ children, className = '', accent = 'cyan' }: { children: React.ReactNode; className?: string; accent?: 'cyan' | 'magenta' }) {
  return (
    <div className={`panel ${accent === 'magenta' ? 'panel-m' : ''} ${className}`}>
      {children}
    </div>
  );
}

export function PageTitle({ kicker, title, children }: { kicker: string; title: string; children?: React.ReactNode }) {
  return (
    <header className="mb-8 animate-rise">
      <p className="font-display text-xs uppercase tracking-[0.4em] text-magenta-neon">{kicker}</p>
      <h1 className="neon-text mt-1 font-display text-3xl font-black uppercase tracking-wider sm:text-4xl">{title}</h1>
      {children && <div className="mt-3 max-w-2xl text-slate-400">{children}</div>}
    </header>
  );
}
