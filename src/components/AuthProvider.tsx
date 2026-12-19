'use client';
import { useEffect } from 'react';
import { getSupabase } from '@/lib/supabase/client';
import { useAuth } from '@/store/auth';
import type { Profile } from '@/lib/supabase/types';
import { useCosmetics } from '@/store/cosmetics';

export async function refreshProfile(userId: string) {
  const sb = getSupabase();
  if (!sb) return;
  const { data } = await sb.from('profiles').select('*').eq('id', userId).maybeSingle();
  useAuth.getState().setProfile((data as Profile) ?? null);
  if (data) useCosmetics.getState().syncFromProfile((data as Profile).cosmetics, (data as Profile).xp);
}

export default function AuthProvider({ children }: { children: React.ReactNode }) {
  const { setSession, setProfile, setLoading } = useAuth();

  useEffect(() => {
    const sb = getSupabase();
    if (!sb) {
      setLoading(false);
      return;
    }
    sb.auth.getSession().then(async ({ data }) => {
      setSession(data.session);
      if (data.session) await refreshProfile(data.session.user.id);
      setLoading(false);
    });
    const { data: sub } = sb.auth.onAuthStateChange((_evt, session) => {
      setSession(session);
      if (session) refreshProfile(session.user.id);
      else setProfile(null);
    });
    return () => sub.subscription.unsubscribe();
  }, [setSession, setProfile, setLoading]);

  return <>{children}</>;
}
