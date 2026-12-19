import * as THREE from 'three';
import type { MapLayout } from '../maps/types';

/** Recherche de chemin (BFS — le graphe est petit) entre les nœuds les plus proches. */
export function nearestNode(nav: MapLayout['nav'], p: THREE.Vector3) {
  let best = 0;
  let bd = Infinity;
  nav.nodes.forEach((n, i) => {
    const d = (n[0] - p.x) ** 2 + (n[2] - p.z) ** 2 + ((n[1] - p.y) * 2) ** 2;
    if (d < bd) { bd = d; best = i; }
  });
  return best;
}

export function findPath(nav: MapLayout['nav'], from: number, to: number): number[] {
  if (from === to) return [to];
  const adj = new Map<number, number[]>();
  nav.edges.forEach(([a, b]) => {
    (adj.get(a) ?? adj.set(a, []).get(a)!).push(b);
    (adj.get(b) ?? adj.set(b, []).get(b)!).push(a);
  });
  const prev = new Map<number, number>([[from, -1]]);
  const queue = [from];
  while (queue.length) {
    const n = queue.shift()!;
    if (n === to) break;
    for (const m of adj.get(n) ?? []) {
      if (!prev.has(m)) { prev.set(m, n); queue.push(m); }
    }
  }
  if (!prev.has(to)) return [];
  const path: number[] = [];
  for (let n = to; n !== -1; n = prev.get(n)!) path.unshift(n);
  return path;
}
