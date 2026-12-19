'use client';
import { create } from 'zustand';
import type { Vec3 } from '../maps/types';

export interface HoloWall { id: number; ownerId: string; pos: Vec3; yaw: number; until: number; color: string }
export interface Turret { id: number; ownerId: string; pos: Vec3; until: number; color: string }
export interface Drone { id: number; ownerId: string; until: number; color: string }

interface DeployState {
  walls: HoloWall[];
  turrets: Turret[];
  drones: Drone[];
  addWall: (w: Omit<HoloWall, 'id'>) => void;
  addTurret: (t: Omit<Turret, 'id'>) => void;
  addDrone: (d: Omit<Drone, 'id'>) => void;
  prune: (t: number) => void;
  clear: () => void;
}

let nextId = 1;

/** Objets temporaires posés par les capacités et défenses. */
export const useDeployables = create<DeployState>((set, get) => ({
  walls: [], turrets: [], drones: [],
  addWall: (w) => set((s) => ({ walls: [...s.walls, { ...w, id: nextId++ }] })),
  addTurret: (t) => set((s) => ({ turrets: [...s.turrets.filter((x) => x.ownerId !== t.ownerId), { ...t, id: nextId++ }] })),
  addDrone: (d) => set((s) => ({ drones: [...s.drones.filter((x) => x.ownerId !== d.ownerId), { ...d, id: nextId++ }] })),
  prune: (t) => {
    const s = get();
    if (s.walls.some((w) => w.until <= t) || s.turrets.some((x) => x.until <= t) || s.drones.some((d) => d.until <= t)) {
      set({ walls: s.walls.filter((w) => w.until > t), turrets: s.turrets.filter((x) => x.until > t), drones: s.drones.filter((d) => d.until > t) });
    }
  },
  clear: () => set({ walls: [], turrets: [], drones: [] }),
}));
