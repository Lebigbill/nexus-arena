import { activeSession } from '@/net/session';
import type { Entity } from '../combat/entities';
import type { MapLayout, Vec3 } from '../maps/types';
import { matchRules, ringRadius } from './rules';

/**
 * Destination « objectif » d'un bot selon le mode (null = errance libre).
 * Utilisé uniquement en entraînement (les bots tournent chez l'hôte solo).
 */
export function objectiveGoal(e: Entity, layout: MapLayout): Vec3 | null {
  const m = activeSession.current?.match;
  const o = layout.objectives;
  if (!m) return null;
  if (m.mode === 'core_capture' && m.obj?.cores && e.team !== 'none') {
    const mine = m.obj.cores[e.team];
    const enemyTeam = e.team === 'red' ? 'cyan' : 'red';
    const theirs = m.obj.cores[enemyTeam];
    if (theirs.by === e.id) return o.cores[e.team];                  // ramener le noyau volé
    if (mine.s === 'dropped') return mine.p;                          // récupérer notre noyau
    if (mine.s === 'carried' && Math.random() < 0.5) return null;     // chasser le voleur (combat)
    return Math.random() < 0.65 ? theirs.p : o.cores[e.team];         // attaque ou défense
  }
  if (m.mode === 'control_zone' && m.obj?.zones && e.team !== 'none') {
    const candidates = o.zones
      .map((z, i) => ({ z, owned: m.obj!.zones![i].o === e.team, d: Math.hypot(z[0] - e.position.x, z[2] - e.position.z) }))
      .sort((a, b) => Number(a.owned) - Number(b.owned) || a.d - b.d);
    return candidates[Math.random() < 0.75 ? 0 : Math.floor(Math.random() * 3)].z;
  }
  if (m.mode === 'last_survivor') {
    const r = ringRadius(layout, matchRules.elapsed(), matchRules.duration);
    const [cx, cz] = o.ring.center;
    if (Math.hypot(e.position.x - cx, e.position.z - cz) > r * 0.7) return [cx, e.position.y - 0.9, cz];
  }
  return null;
}
