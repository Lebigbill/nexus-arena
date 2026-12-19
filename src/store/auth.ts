'use client';
import { create } from 'zustand';
import type { Session } from '@supabase/supabase-js';
import type { Profile } from '@/lib/supabase/types';

interface AuthState {
  session: Session | null;
  profile: Profile | null;
  loading: boolean;
  setSession: (s: Session | null) => void;
  setProfile: (p: Profile | null) => void;
  setLoading: (l: boolean) => void;
}

export const useAuth = create<AuthState>((set) => ({
  session: null,
  profile: null,
  loading: true,
  setSession: (session) => set({ session }),
  setProfile: (profile) => set({ profile }),
  setLoading: (loading) => set({ loading }),
}));
