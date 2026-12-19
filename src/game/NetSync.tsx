'use client';
import { useFrame } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { FLAG, TICK_HZ, r2, v3, type NetEvent } from '@/net/protocol';
import { activeSession, type NetSession } from '@/net/session';
import { entities, now } from './combat/entities';
import { applyDamage } from './combat/damage';
import { combatEvents, type KillCause } from './combat/events';
import { netHooks, resetNetHooks } from './combat/net-hooks';
import { replayFire } from './combat/weapons';
import { phaseFx, seismicFx } from './combat/abilities';
import { useDeployables } from './combat/deployables';
import { markPickupTaken } from './CombatSystem';
import { LOCAL_ID, localPlayer } from './Player';
import { matchRules } from './modes/rules';
import { MODES } from '@/lib/game/config';
import { useGame } from '@/store/game';

const vec = (a: number[]) => new THREE.Vector3(a[0], a[1], a[2]);

/**
 * Pont entre le moteur de combat et la session réseau :
 * - envoie l'état du joueur local à 20 Hz (+ événements regroupés) ;
 * - applique les événements reçus (touches, morts, tirs rejoués, déployables, bonus).
 * Ids : l'entité locale s'appelle 'local' dans le moteur et `session.me.id` sur le réseau.
 */
export default function NetSync({ session }: { session: NetSession }) {
  const acc = useRef(0);
  const myId = session.me.id;
  const toNet = (id: string | null) => (id === LOCAL_ID ? myId : id);
  const fromNet = (id: string | null) => (id === myId ? LOCAL_ID : id);

  useEffect(() => {
    // ---- règles de la partie -------------------------------------------------
    const m = session.match;
    if (m) {
      matchRules.mode = m.mode;
      matchRules.respawn = MODES[m.mode].respawn;
      matchRules.duration = m.duration * 60;
      matchRules.spectator = !!m.scores[myId]?.out;
    }
    matchRules.elapsed = () => session.elapsed();
    activeSession.current = session;
    session.botStats = (id) => {
      const e = entities.get(id);
      return e ? [Math.round(e.stats.damage), e.stats.shotsFired, e.stats.shotsHit] : null;
    };

    // ---- sortant -----------------------------------------------------------
    // en solo, rien ne part sur le réseau et le monde se fige pendant la pause
    netHooks.online = !session.solo;
    netHooks.sendHit = (to, dmg, o) => session.queue({
      k: 'hit', to, dmg: r2(dmg), c: o.cause, ...(o.headshot ? { hs: 1 as const } : {}),
      ...(o.ignoresShield ? { is: 1 as const } : {}), ...(o.from ? { fr: v3(o.from) } : {}),
    });
    netHooks.sendImpulse = (to, v) => session.queue({ k: 'push', to, v: v3(v) });
    netHooks.onFire = (f) => session.queue({
      k: 'fire', w: f.w, o: v3(f.o), d: [Math.round(f.d.x * 1000) / 1000, Math.round(f.d.y * 1000) / 1000, Math.round(f.d.z * 1000) / 1000],
      mz: v3(f.mz), ...(f.c !== undefined ? { c: r2(f.c) } : {}), ...(f.pts ? { pts: f.pts.map(v3) } : {}),
    });
    netHooks.onDeploy = (d) => session.queue({ k: 'dep', kind: d.kind, pos: d.pos.map(r2) as [number, number, number], yaw: r2(d.yaw), dur: d.dur, color: d.color });
    netHooks.onPickup = (idx) => session.queue({ k: 'pick', idx });
    netHooks.onFx = (n, p, q) => session.queue({ k: 'fx', n, p: v3(p), ...(q ? { q: v3(q) } : {}) });

    // Toute élimination vue ici (joueur local, bots, joueurs distants relayés) est
    // comptée par l'hôte ; la mort du joueur local est en plus diffusée aux autres.
    const off = combatEvents.on((ev) => {
      if (ev.type !== 'kill') return;
      const victim = toNet(ev.victimId)!;
      const by = toNet(ev.killerId);
      const as = (ev.assisters ?? []).map((a) => toNet(a)!).filter(Boolean);
      if (ev.victimId === LOCAL_ID) session.queue({ k: 'death', by, c: ev.cause, ...(ev.headshot ? { hs: 1 as const } : {}), as });
      if (session.isHost) session.hostOnDeath(victim, by, as);
    });

    // ---- entrant -----------------------------------------------------------
    session.gameHandler = (from: string, ev: NetEvent) => {
      const local = entities.get(LOCAL_ID);
      const src = entities.get(from);
      switch (ev.k) {
        case 'hit':
          if (ev.to === myId && local) {
            applyDamage(local, ev.dmg, {
              attackerId: src ? from : null, cause: ev.c as KillCause, headshot: !!ev.hs, ignoresShield: !!ev.is,
              from: ev.fr ? vec(ev.fr) : src?.position ?? null, preBoosted: true,
            });
          }
          break;
        case 'push':
          if (ev.to === myId && local?.alive) local.applyImpulse?.(vec(ev.v));
          break;
        case 'fire':
          if (src) replayFire(src, { w: ev.w, o: vec(ev.o), d: vec(ev.d), mz: vec(ev.mz), c: ev.c, pts: ev.pts?.map(vec) });
          break;
        case 'death': {
          if (src) { src.alive = false; src.hp = 0; }
          const killer = fromNet(ev.by);
          if (killer === LOCAL_ID && local) local.stats.kills++;
          if (ev.as.includes(myId) && local) local.stats.assists++;
          combatEvents.emit({ type: 'kill', killerId: killer, victimId: from, cause: ev.c as KillCause, headshot: !!ev.hs, assisters: ev.as.map((a) => fromNet(a)!) });
          break;
        }
        case 'dep': {
          const st = useDeployables.getState();
          const until = now() + ev.dur;
          if (ev.kind === 'wall') st.addWall({ ownerId: from, pos: ev.pos, yaw: ev.yaw, until, color: ev.color });
          else if (ev.kind === 'turret') st.addTurret({ ownerId: from, pos: ev.pos, until, color: ev.color });
          else st.addDrone({ ownerId: from, until, color: ev.color });
          break;
        }
        case 'pick':
          markPickupTaken(ev.idx);
          break;
        case 'fx':
          if (ev.n === 'seismic') seismicFx(vec(ev.p));
          else if (ev.q) phaseFx(vec(ev.p), vec(ev.q));
          break;
      }
    };
    session.peerLeftHandler = (id) => {
      const e = entities.get(id);
      if (e) e.alive = false;
    };

    return () => {
      off();
      session.gameHandler = null;
      session.peerLeftHandler = null;
      if (activeSession.current === session) activeSession.current = null;
      matchRules.elapsed = () => 0;
      resetNetHooks();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);

  // ---- état local à 20 Hz ------------------------------------------------
  useFrame((_, dt) => {
    if (session.solo) {
      const ph = useGame.getState().phase;
      session.frozen = ph === 'ready' || ph === 'paused' || ph === 'loading';
      return; // pas d'état à diffuser
    }
    acc.current += dt;
    if (acc.current < 1 / TICK_HZ) return;
    acc.current = Math.min(acc.current - 1 / TICK_HZ, 1 / TICK_HZ);
    const e = entities.get(LOCAL_ID);
    if (!e) return;
    const t = now();
    let f = 0;
    if (t < e.cloakUntil) f |= FLAG.cloak;
    if (e.bubble && t < e.bubble.until) f |= FLAG.bubble;
    if (t < e.invulnUntil) f |= FLAG.invuln;
    if (t < e.boostUntil) f |= FLAG.boost;
    if (t < localPlayer.hoverUntil) f |= FLAG.hover;
    if (t < e.deflectUntil) f |= FLAG.deflect;
    if (t < e.regenUntil) f |= FLAG.regen;
    const p = e.position;
    const v = e.velocity;
    const st: [number, number, number] = [Math.round(e.stats.damage), e.stats.shotsFired, e.stats.shotsHit];
    session.sendTick({
      s: [r2(p.x), r2(p.y), r2(p.z), r2(v.x), r2(v.y), r2(v.z), r2(localPlayer.yaw), r2(localPlayer.pitch)],
      h: Math.round(e.hp), sh: Math.round(e.shield), a: e.alive ? 1 : 0, f, b: Math.round(e.bubble?.hp ?? 0), st, w: e.weaponId,
    });
    session.setHostOwnStats(st);
  });

  return null;
}
