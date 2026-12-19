import { RANK_STYLE } from '@/lib/progression';
import type { Rank } from '@/lib/supabase/types';

export default function RankBadge({ rank, level, size = 'md' }: { rank: Rank; level?: number; size?: 'sm' | 'md' }) {
  const s = RANK_STYLE[rank];
  return (
    <span
      className={`inline-flex items-center gap-1 rounded border font-display uppercase tracking-widest ${
        size === 'sm' ? 'px-1.5 py-0.5 text-[10px]' : 'px-2.5 py-1 text-xs'
      }`}
      style={{ color: s.color, borderColor: s.color, boxShadow: `0 0 10px ${s.glow}` }}
    >
      <svg viewBox="0 0 10 10" className="h-2.5 w-2.5" fill="currentColor"><path d="M5 0l5 5-5 5-5-5z" /></svg>
      {rank}
      {level !== undefined && <span className="opacity-70">· {level}</span>}
    </span>
  );
}
