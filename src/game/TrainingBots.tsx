'use client';
import { TEAM_COLORS, type ClassId, type DefenseId, type WeaponId } from '@/lib/game/config';
import type { NetTeam } from '@/net/protocol';
import Bot, { type Difficulty } from './Bot';
import type { MapLayout } from './maps/types';

const NAMES = ['KAGE', 'RONIN-7', 'VEX', 'NOVA', 'HEXA', 'ZER0', 'ORACLE', 'SHRIKE'];
const ACCENTS = ['#ff3355', '#ff9d00', '#ff2bd6', '#7c5cff', '#b6ff00', '#ffd24a', '#ff6b9d'];
const CLASS_IDS: ClassId[] = ['spectre', 'titan', 'technomancer', 'voltigeur'];
const WEAPON_IDS: WeaponId[] = ['plasma', 'railgun', 'pulse_launcher', 'arc_cannon', 'fusion_blade'];
const DEFENSE_IDS: DefenseId[] = ['energy_shield', 'reactive_armor', 'phase_dodge', 'holo_wall'];

export interface BotSpec { id: string; name: string; cls: ClassId; wpn: WeaponId; def: DefenseId; accent: string }

/** Équipements variés pour les bots d'entraînement. */
export function makeBots(count: number): BotSpec[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `bot-${i}`,
    name: NAMES[i % NAMES.length],
    cls: CLASS_IDS[(i + Math.floor(Math.random() * 4)) % 4],
    wpn: WEAPON_IDS[i % WEAPON_IDS.length],
    def: DEFENSE_IDS[Math.floor(Math.random() * 4)],
    accent: ACCENTS[i % ACCENTS.length],
  }));
}

export default function TrainingBots({ bots, teams, difficulty, layout, gravity }: { bots: BotSpec[]; teams?: Record<string, NetTeam>; difficulty: Difficulty; layout: MapLayout; gravity: number }) {
  return (
    <>
      {bots.map((b) => {
        const team = teams?.[b.id];
        return (
          <Bot key={b.id} id={b.id} name={b.name} team={team ?? 'none'} classId={b.cls} weaponId={b.wpn} defenseId={b.def}
            accent={team ? TEAM_COLORS[team] : b.accent} difficulty={difficulty} layout={layout} gravity={gravity} />
        );
      })}
    </>
  );
}
