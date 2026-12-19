'use client';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { getSupabase } from '@/lib/supabase/client';
import { DEFAULTS, cosmetic, sanitizeEquipped, tierFromXp, type CosmeticKind, type Equipped } from '@/lib/battlepass';
import { useAuth } from './auth';

interface CosmeticsState {
  equipped: Equipped;
  saving: boolean;
  error: string | null;
  /** Équipe un objet (vérifié localement, puis enregistré sur le profil si connecté). */
  equip: (kind: CosmeticKind, id: string) => Promise<void>;
  /** Reprend l'équipement stocké sur le profil Supabase. */
  syncFromProfile: (cos: Equipped | null | undefined, xp: number) => void;
}

export const useCosmetics = create<CosmeticsState>()(
  persist(
    (set, get) => ({
      equipped: {},
      saving: false,
      error: null,
      equip: async (kind, id) => {
        const profile = useAuth.getState().profile;
        // invités : tout le pass est consultable mais seuls les objets de base sont équipables
        const tier = profile ? tierFromXp(profile.xp) : 0;
        const item = cosmetic(id, kind);
        if (item.tier > tier) { set({ error: `Débloqué au palier ${item.tier}` }); return; }
        const next = { ...get().equipped };
        if (item.id === DEFAULTS[kind].id) delete next[kind]; else next[kind] = item.id;
        const prev = get().equipped;
        set({ equipped: next, error: null });
        const sb = getSupabase();
        if (!profile || !sb) return;
        set({ saving: true });
        const { error } = await sb.from('profiles').update({ cosmetics: next }).eq('id', profile.id);
        set({ saving: false });
        if (error) set({ equipped: prev, error: 'Enregistrement impossible : ' + error.message });
        else useAuth.getState().setProfile({ ...profile, cosmetics: next });
      },
      syncFromProfile: (cos, xp) => set({ equipped: sanitizeEquipped(cos, tierFromXp(xp)) }),
    }),
    { name: 'nexus-cosmetics', partialize: (s) => ({ equipped: s.equipped }) },
  ),
);

/** Équipement réellement porté (les invités n'ont que la base). */
export function currentEquipped(): Equipped {
  const profile = useAuth.getState().profile;
  return sanitizeEquipped(useCosmetics.getState().equipped, profile ? tierFromXp(profile.xp) : 0);
}
