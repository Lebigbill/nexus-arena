import type { WeaponId } from '@/lib/game/config';

export type KillCause = WeaponId | 'ability' | 'turret' | 'fall' | 'zone' | 'explosion';

export type CombatEvent =
  | { type: 'damage'; targetId: string; attackerId: string | null; amount: number; headshot: boolean; fromX: number; fromZ: number }
  | { type: 'kill'; killerId: string | null; victimId: string; cause: KillCause; headshot: boolean; assisters?: string[] }
  | { type: 'pickup'; entityId: string; kind: 'health' | 'ammo' | 'damage' }
  | { type: 'bubble'; targetId: string };

type Listener = (e: CombatEvent) => void;
const listeners = new Set<Listener>();

export const combatEvents = {
  emit(e: CombatEvent) {
    listeners.forEach((l) => l(e));
  },
  on(l: Listener) {
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  },
};
