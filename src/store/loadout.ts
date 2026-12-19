'use client';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { ClassId, DefenseId, WeaponId } from '@/lib/game/config';

interface LoadoutState {
  classId: ClassId;
  weaponId: WeaponId;
  defenseId: DefenseId;
  setClass: (c: ClassId) => void;
  setWeapon: (w: WeaponId) => void;
  setDefense: (d: DefenseId) => void;
}

export const useLoadout = create<LoadoutState>()(
  persist(
    (set) => ({
      classId: 'voltigeur',
      weaponId: 'plasma',
      defenseId: 'energy_shield',
      setClass: (classId) => set({ classId }),
      setWeapon: (weaponId) => set({ weaponId }),
      setDefense: (defenseId) => set({ defenseId }),
    }),
    { name: 'nexus-loadout' },
  ),
);
