'use client';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  WEAPONS, sanitizeLoadout,
  type ClassId, type CustomLoadout, type DefenseId, type WeaponId,
} from '@/lib/game/config';

/** Nombre d'équipements personnalisés par joueur. */
export const LOADOUT_SLOTS = 5;

/** Équipements proposés au départ (modifiables). */
export const DEFAULT_LOADOUTS: CustomLoadout[] = [
  { name: 'Assaut', classId: 'voltigeur', primary: 'plasma', secondary: 'ion_pistol', primaryAtt: ['gyro_stock', 'ext_mag'], secondaryAtt: [], defenseId: 'energy_shield', modules: ['servos', 'quick_hands'] },
  { name: 'Tireur d’élite', classId: 'spectre', primary: 'railgun', secondary: 'ion_pistol', primaryAtt: ['speed_loader'], secondaryAtt: ['long_barrel'], defenseId: 'phase_dodge', modules: ['steady', 'fast_regen'] },
  { name: 'Brise-ligne', classId: 'titan', primary: 'scatter_gun', secondary: 'pulse_launcher', primaryAtt: ['ext_mag'], secondaryAtt: [], defenseId: 'kinetic_dampers', modules: ['plating', 'scavenger'] },
  { name: 'Soutien', classId: 'technomancer', primary: 'burst_rifle', secondary: 'ion_pistol', primaryAtt: ['long_barrel', 'gyro_stock'], secondaryAtt: [], defenseId: 'holo_wall', modules: ['overclock', 'capacitor'] },
  { name: 'Ricochet', classId: 'voltigeur', primary: 'disc_launcher', secondary: 'fusion_blade', primaryAtt: ['ext_mag'], secondaryAtt: ['dense_cells'], defenseId: 'deflector', modules: ['servos', 'overclock'] },
];

interface LoadoutState {
  loadouts: CustomLoadout[];
  active: number;
  /** Raccourcis vers l'équipement actif (compatibilité : salon, aperçu, HUD). */
  classId: ClassId;
  weaponId: WeaponId;
  defenseId: DefenseId;
  setActive: (i: number) => void;
  update: (i: number, patch: Partial<CustomLoadout>) => void;
  resetSlot: (i: number) => void;
  /** Modifient l'équipement actif. */
  setClass: (c: ClassId) => void;
  setWeapon: (w: WeaponId) => void;
  setDefense: (d: DefenseId) => void;
}

function derived(loadouts: CustomLoadout[], active: number) {
  const l = loadouts[active] ?? loadouts[0];
  return { classId: l.classId, weaponId: l.primary, defenseId: l.defenseId };
}

function normalize(list: unknown): CustomLoadout[] {
  const arr = Array.isArray(list) ? list : [];
  return Array.from({ length: LOADOUT_SLOTS }, (_, i) => sanitizeLoadout((arr[i] as Partial<CustomLoadout>) ?? DEFAULT_LOADOUTS[i], DEFAULT_LOADOUTS[i].name));
}

export const useLoadout = create<LoadoutState>()(
  persist(
    (set, get) => {
      const patchActive = (patch: Partial<CustomLoadout>) => get().update(get().active, patch);
      return {
        loadouts: DEFAULT_LOADOUTS.map((l) => ({ ...l })),
        active: 0,
        ...derived(DEFAULT_LOADOUTS, 0),
        setActive: (i) => {
          const active = Math.max(0, Math.min(LOADOUT_SLOTS - 1, i));
          set({ active, ...derived(get().loadouts, active) });
        },
        update: (i, patch) => {
          const loadouts = get().loadouts.slice();
          // changer d'arme retire les accessoires qui ne s'y montent pas
          loadouts[i] = sanitizeLoadout({ ...loadouts[i], ...patch }, loadouts[i].name);
          set({ loadouts, ...derived(loadouts, get().active) });
        },
        resetSlot: (i) => {
          const loadouts = get().loadouts.slice();
          loadouts[i] = { ...DEFAULT_LOADOUTS[i] };
          set({ loadouts, ...derived(loadouts, get().active) });
        },
        setClass: (classId) => patchActive({ classId }),
        setWeapon: (w) => patchActive(WEAPONS[w].slot === 'primary' ? { primary: w } : { secondary: w }),
        setDefense: (defenseId) => patchActive({ defenseId }),
      };
    },
    {
      name: 'nexus-loadout',
      version: 2,
      // v0/v1 : un seul choix classe/arme/défense → devient le premier équipement
      migrate: (persisted, version) => {
        const old = (persisted ?? {}) as Partial<{ classId: ClassId; weaponId: WeaponId; defenseId: DefenseId; loadouts: unknown; active: number }>;
        if (version < 2) {
          const loadouts = DEFAULT_LOADOUTS.map((l) => ({ ...l }));
          const w = old.weaponId && old.weaponId in WEAPONS ? old.weaponId : 'plasma';
          loadouts[0] = sanitizeLoadout({
            ...loadouts[0], name: 'Mon équipement',
            classId: old.classId, defenseId: old.defenseId,
            ...(WEAPONS[w].slot === 'primary' ? { primary: w } : { secondary: w }),
          });
          return { loadouts, active: 0, ...derived(loadouts, 0) } as unknown as LoadoutState;
        }
        return persisted as LoadoutState;
      },
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<LoadoutState>;
        const loadouts = normalize(p.loadouts);
        const active = typeof p.active === 'number' && p.active >= 0 && p.active < LOADOUT_SLOTS ? p.active : 0;
        return { ...current, loadouts, active, ...derived(loadouts, active) };
      },
      partialize: (s) => ({ loadouts: s.loadouts, active: s.active }) as unknown as LoadoutState,
    },
  ),
);

/** Équipement actif, lu hors React. */
export function activeLoadout(): CustomLoadout {
  const s = useLoadout.getState();
  return s.loadouts[s.active] ?? DEFAULT_LOADOUTS[0];
}
