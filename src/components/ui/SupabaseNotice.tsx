'use client';
import { supabaseConfigured } from '@/lib/supabase/client';

export default function SupabaseNotice() {
  if (supabaseConfigured) return null;
  return (
    <div className="border-b border-amber-500/40 bg-amber-500/10 px-4 py-2 text-center text-sm text-amber-300">
      Supabase non configuré : copiez <code>.env.example</code> en <code>.env.local</code> et renseignez
      NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY. Le mode hors-ligne reste disponible.
    </div>
  );
}
