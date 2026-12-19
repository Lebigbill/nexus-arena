import * as THREE from 'three';
import { MODES, type ModeId } from '@/lib/game/config';
import type { CoreState, MatchState, NetTeam, ObjState, V3 } from '@/net/protocol';
import type { MapLayout } from '../maps/types';

export const CORE_PICK_RADIUS = 1.8;
export const CAPTURE_RADIUS = 2.6;
export const CORE_RETURN_AFTER = 25;   // s avant retour automatique d'un noyau tombé
export const ZONE_RADIUS = 5.5;
export const ZONE_CAPTURE_TIME = 5;    // s pour passer de neutre à capturé (seul)
export const OTHER: Record<NetTeam, NetTeam> = { red: 'cyan', cyan: 'red' };
export const ZONE_LABELS = ['A', 'B', 'C'];

/** Participant vu par l'autorité (hôte ou partie solo). */
export interface Participant { id: string; team: NetTeam | null; pos: THREE.Vector3; alive: boolean }

export function createObjState(mode: ModeId, layout: MapLayout): ObjState {
  const o = layout.objectives;
  if (mode === 'core_capture') {
    return {
      cores: {
        red: { s: 'home', p: [...o.cores.red] as V3 },
        cyan: { s: 'home', p: [...o.cores.cyan] as V3 },
      },
    };
  }
  if (mode === 'control_zone') return { zones: o.zones.map(() => ({ p: 0, o: null })) };
  return {};
}

export interface ObjEvent { text: string; team?: NetTeam }

const feet = (p: THREE.Vector3) => p.y - 0.9;

/**
 * Logique d'autorité des objectifs (exécutée uniquement par l'hôte, ou en solo).
 * Modifie `m` en place ; renvoie les événements marquants (pour diffusion immédiate).
 */
export function updateObjectives(m: MatchState, layout: MapLayout, players: Participant[], dt: number, elapsed: number, acc: Record<NetTeam, number>): ObjEvent[] {
  const events: ObjEvent[] = [];
  const obj = m.obj;
  if (!obj) return events;
  const credit = (id: string) => { if (m.scores[id]) m.scores[id].o++; };
  const nameOf = (id: string) => m.scores[id]?.name ?? '?';
  const teamName = (t: NetTeam) => (t === 'red' ? 'Rouge' : 'Cyan');

  // ---- Capture de Noyau ---------------------------------------------------
  if (obj.cores) {
    const cores = obj.cores;
    for (const t of ['red', 'cyan'] as NetTeam[]) {
      const c: CoreState = cores[t];
      const base = layout.objectives.cores[t];
      if (c.s === 'carried') {
        const carrier: Participant | undefined = players.find((p) => p.id === c.by);
        if (!carrier || !carrier.alive) {
          const last = carrier?.pos ?? new THREE.Vector3(...c.p);
          c.s = 'dropped';
          c.p = [last.x, carrier ? feet(last) : c.p[1], last.z];
          c.t = elapsed;
          c.by = undefined;
          events.push({ text: `Noyau ${teamName(t)} lâché`, team: t });
          continue;
        }
        c.p = [carrier.pos.x, feet(carrier.pos), carrier.pos.z];
        // capture : le porteur ramène le noyau ennemi à son propre socle (dont le noyau est présent)
        const own: NetTeam = carrier.team!;
        const ownBase = layout.objectives.cores[own];
        if (cores[own].s === 'home' && Math.hypot(carrier.pos.x - ownBase[0], carrier.pos.z - ownBase[2]) < CAPTURE_RADIUS && Math.abs(feet(carrier.pos) - ownBase[1]) < 3) {
          m.teamScore[own]++;
          credit(carrier.id);
          cores[t] = { s: 'home', p: [...base] as V3 };
          events.push({ text: `${nameOf(carrier.id)} capture le noyau ${teamName(t)} !`, team: own });
        }
        continue;
      }
      if (c.s === 'dropped' && elapsed - (c.t ?? elapsed) > CORE_RETURN_AFTER) {
        cores[t] = { s: 'home', p: [...base] as V3 };
        events.push({ text: `Noyau ${teamName(t)} revenu à sa base`, team: t });
        continue;
      }
      for (const p of players) {
        if (!p.alive || !p.team) continue;
        if (Math.hypot(p.pos.x - c.p[0], p.pos.z - c.p[2]) > CORE_PICK_RADIUS || Math.abs(feet(p.pos) - c.p[1]) > 2.2) continue;
        if (p.team !== t) {
          if (Object.values(cores).some((o) => o.by === p.id)) continue;
          cores[t] = { s: 'carried', by: p.id, p: c.p };
          events.push({ text: `${nameOf(p.id)} vole le noyau ${teamName(t)} !`, team: p.team });
          break;
        } else if (c.s === 'dropped') {
          cores[t] = { s: 'home', p: [...base] as V3 };
          credit(p.id);
          events.push({ text: `${nameOf(p.id)} renvoie le noyau ${teamName(t)}`, team: t });
          break;
        }
      }
    }
  }

  // ---- Zones de contrôle -------------------------------------------------
  if (obj.zones) {
    obj.zones.forEach((z, i) => {
      const c = layout.objectives.zones[i];
      let red = 0;
      let cyan = 0;
      for (const p of players) {
        if (!p.alive || !p.team) continue;
        if (Math.hypot(p.pos.x - c[0], p.pos.z - c[2]) > ZONE_RADIUS || Math.abs(feet(p.pos) - c[1]) > 3) continue;
        if (p.team === 'red') red++; else cyan++;
      }
      if (red > 0 !== cyan > 0) {
        const dir = cyan > 0 ? 1 : -1;
        const n = Math.max(red, cyan);
        const before = z.o;
        z.p = THREE.MathUtils.clamp(z.p + (dir * dt * (1 + 0.25 * (n - 1))) / ZONE_CAPTURE_TIME, -1, 1);
        if (z.p >= 1 && z.o !== 'cyan') z.o = 'cyan';
        else if (z.p <= -1 && z.o !== 'red') z.o = 'red';
        else if (z.o && Math.sign(z.p) !== (z.o === 'cyan' ? 1 : -1)) z.o = null;
        if (z.o !== before) {
          if (z.o) {
            players.forEach((p) => {
              if (p.alive && p.team === z.o && Math.hypot(p.pos.x - c[0], p.pos.z - c[2]) <= ZONE_RADIUS) credit(p.id);
            });
            events.push({ text: `Zone ${ZONE_LABELS[i]} capturée par ${teamName(z.o)}`, team: z.o });
          } else events.push({ text: `Zone ${ZONE_LABELS[i]} neutralisée` });
        }
      }
      if (z.o) acc[z.o] += dt;
    });
    for (const t of ['red', 'cyan'] as NetTeam[]) {
      const pts = Math.floor(acc[t]);
      if (pts > 0) { m.teamScore[t] += pts; acc[t] -= pts; }
    }
  }
  return events;
}

/** Les modes à score d'équipe utilisent teamScore ; DM et Dernier Survivant non. */
export const usesTeamScore = (mode: ModeId) => MODES[mode].teams;
