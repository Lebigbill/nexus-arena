'use client';
import { useFrame } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { CLASSES, WEAPONS } from '@/lib/game/config';
import { useGame } from '@/store/game';
import { input } from './input';
import { LOCAL_ID, localPlayer } from './Player';
import { entities, now } from './combat/entities';
import { computeSpread, fireWeapon, type FireContext } from './combat/weapons';
import {
  activateEnergyShield, cloak, createCooldowns, deployHealDrone, deployHoloWall, deployTurret, phaseDodge, seismicCharge,
} from './combat/abilities';
import { combatEvents } from './combat/events';
import { audio } from '@/game/audio/sound';

/** Recul visuel de l'arme / coup de recul de la visée (radians) par tir. */
const KICK: Record<string, number> = { plasma: 0.25, railgun: 1.6, fusion_blade: 0, pulse_launcher: 1.1, arc_cannon: 0.12 };
const PITCH_KICK: Record<string, number> = { plasma: 0.004, railgun: 0.035, fusion_blade: 0, pulse_launcher: 0.02, arc_cannon: 0.0015 };
const TECH_HOLD = 0.35; // maintien de E pour la tourelle

/** Tir, capacité de classe et défense du joueur local. */
export default function PlayerCombat() {
  const cd = useRef(createCooldowns());
  const st = useRef({ charging: false, chargeStart: 0, eDownAt: -1, semiBuffer: 0, hud: 0, lastReload: 0, lastOverheat: 0 });

  useEffect(() => {
    // Relais des événements de combat vers le HUD (kill feed, hitmarkers, indicateurs)
    return combatEvents.on((ev) => {
      const g = useGame.getState();
      if (ev.type === 'damage') {
        if (ev.attackerId === LOCAL_ID && ev.targetId !== LOCAL_ID) {
          const target = entities.get(ev.targetId);
          g.set({ hitmarker: { id: Math.random(), kill: !!target && !target.alive, headshot: ev.headshot } });
        }
        if (ev.targetId === LOCAL_ID) {
          const dx = ev.fromX - localPlayer.position.x;
          const dz = ev.fromZ - localPlayer.position.z;
          const yaw = localPlayer.yaw;
          const front = -dx * Math.sin(yaw) - dz * Math.cos(yaw);
          const right = dx * Math.cos(yaw) - dz * Math.sin(yaw);
          if (Math.hypot(dx, dz) > 0.5) g.pushDamageDir(Math.atan2(right, front));
          localPlayer.shake = Math.min(1, localPlayer.shake + ev.amount / 40);
        }
      } else if (ev.type === 'kill') {
        const killer = ev.killerId ? entities.get(ev.killerId) : null;
        const victim = entities.get(ev.victimId);
        const causeName = ev.cause in WEAPONS ? WEAPONS[ev.cause as keyof typeof WEAPONS].name
          : ev.cause === 'fall' ? 'Chute' : ev.cause === 'turret' ? 'Tourelle' : ev.cause === 'ability' ? 'Capacité' : ev.cause === 'explosion' ? 'Explosion' : 'Zone';
        g.pushKill({
          killer: killer?.name ?? null, killerColor: killer ? CLASSES[killer.classId].color : '#fff',
          victim: victim?.name ?? '?', victimColor: victim ? CLASSES[victim.classId].color : '#fff',
          cause: causeName, headshot: ev.headshot, mine: ev.killerId === LOCAL_ID || ev.victimId === LOCAL_ID,
        });
        if (ev.killerId === LOCAL_ID) {
          g.set({ kills: entities.get(LOCAL_ID)?.stats.kills ?? g.kills + 1 });
          g.showToast(ev.headshot ? 'Élimination · Tir à la tête' : `${victim?.name ?? ''} éliminé`);
        }
        if (ev.victimId === LOCAL_ID && ev.cause === 'fall') g.showToast('Chute mortelle');
      } else if (ev.type === 'pickup' && ev.entityId === LOCAL_ID) {
        g.showToast(ev.kind === 'health' ? '+50 PV' : ev.kind === 'ammo' ? 'Munitions rechargées' : 'Dégâts ×1.5 · 10 s');
      }
    });
  }, []);

  useFrame((_, delta) => {
    const e = entities.get(LOCAL_ID);
    if (!e || !e.weapon) return;
    const ws = e.weapon;
    const def = ws.def;
    const t = now();
    const dt = Math.min(delta, 0.05);
    const s = st.current;
    const c = cd.current;
    ws.update(t, dt);
    const game = useGame.getState();

    const sb = input.isDown('scoreboard');
    if (sb !== game.scoreboardOpen) game.set({ scoreboardOpen: sb });

    const active = game.phase === 'playing' && e.alive;
    if (!active) {
      input.consumeFire();
      s.charging = false;
      ws.charge = 0;
    } else {
      if (input.consume('reload')) ws.startReload(t);
      // sons d'état de l'arme : rechargement (manuel ou auto), surchauffe, chargeur vide
      if (ws.reloadStartedAt !== s.lastReload) { if (ws.isReloading(t)) audio.play('reload', null, { volume: 0.7 }); s.lastReload = ws.reloadStartedAt; }
      if (ws.overheatedUntil !== s.lastOverheat) { if (ws.isOverheated(t)) audio.play('overheat', null, { volume: 0.7 }); s.lastOverheat = ws.overheatedUntil; }
      if (input.fire && ws.usesAmmo && ws.ammo <= 0 && ws.reserve <= 0) audio.play('empty');

      const ctx = (): FireContext => ({
        origin: localPlayer.eye.clone(),
        dir: localPlayer.forward.clone(),
        fxOrigin: localPlayer.muzzle.clone(),
        spread: computeSpread(def.id, localPlayer.aiming, localPlayer.speed, localPlayer.grounded),
      });
      const shoot = (extra?: Partial<FireContext>) => {
        fireWeapon(e, ws, { ...ctx(), ...extra });
        localPlayer.recoil = Math.min(2.5, localPlayer.recoil + KICK[def.id]);
        localPlayer.pitchKick += PITCH_KICK[def.id] * (localPlayer.aiming ? 0.6 : 1);
        localPlayer.flash = 1;
      };

      if (input.consumeFire()) s.semiBuffer = 0.15;
      else s.semiBuffer = Math.max(0, s.semiBuffer - dt);

      if (def.id === 'railgun') {
        // tir chargé : maintenir pour charger, relâcher pour tirer
        if (input.fire && ws.canFire(t)) {
          if (!s.charging) { s.charging = true; s.chargeStart = t; audio.play('charge', null, { volume: 0.6, jitter: 0 }); }
          ws.charge = Math.min(1, (t - s.chargeStart) / (def.chargeTime ?? 0.8));
        } else if (!input.fire && s.charging) {
          if (ws.charge > 0.2 && ws.canFire(t)) shoot({ charge: ws.charge });
          s.charging = false;
          ws.charge = 0;
        }
      } else if (def.automatic) {
        if (input.fire && ws.canFire(t)) shoot();
      } else if (s.semiBuffer > 0 && ws.canFire(t)) {
        s.semiBuffer = 0;
        if (def.id === 'fusion_blade') {
          // attaque en fente : propulsion vers l'avant
          const lunge = localPlayer.forward.clone().setY(0).normalize().multiplyScalar(13);
          lunge.y = localPlayer.grounded ? 2 : 1;
          e.applyImpulse?.(lunge);
          localPlayer.swing = 1;
        }
        shoot();
      }

      // ---- Capacité de classe (E) ------------------------------------
      const ready = t >= c.abilityReadyAt;
      if (e.classId === 'technomancer') {
        // appui court = drone de soin, maintien ≥ 0,35 s = tourelle
        const pressed = input.consume('ability');
        if (input.isDown('ability')) {
          if (s.eDownAt < 0) s.eDownAt = t;
          if (ready && t - s.eDownAt >= TECH_HOLD) { deployTurret(e, c); s.eDownAt = Infinity; }
        } else if (s.eDownAt >= 0 || pressed) {
          // `pressed` sans eDownAt : appui+relâchement entre deux images
          if (ready && s.eDownAt !== Infinity && (s.eDownAt < 0 || t - s.eDownAt < TECH_HOLD)) deployHealDrone(e, c);
          s.eDownAt = -1;
        }
      } else if (input.consume('ability')) {
        if (e.classId === 'voltigeur' && t < localPlayer.hoverUntil) {
          // annulation du vol
          localPlayer.hoverUntil = t;
          c.abilityActiveUntil = t;
          c.abilityReadyAt = t + CLASSES.voltigeur.ability.cooldown;
        } else if (ready) {
          if (e.classId === 'spectre') cloak(e, c);
          else if (e.classId === 'titan') { seismicCharge(e, c); localPlayer.shake = 0.8; }
          else if (e.classId === 'voltigeur') {
            const a = CLASSES.voltigeur.ability;
            localPlayer.hoverUntil = t + (a.duration ?? 3);
            c.abilityActiveUntil = localPlayer.hoverUntil;
            c.abilityReadyAt = localPlayer.hoverUntil + a.cooldown;
            const v = localPlayer.velocity;
            if (v.y < 0) e.applyImpulse?.(new THREE.Vector3(0, -v.y + 1.5, 0));
          }
        }
      }
      // fin de vol → recharge démarre à la fin réelle
      if (e.classId === 'voltigeur' && c.abilityActiveUntil > t && t >= localPlayer.hoverUntil) {
        c.abilityActiveUntil = t;
        c.abilityReadyAt = t + CLASSES.voltigeur.ability.cooldown;
      }

      // ---- Défense (A / F) -------------------------------------------
      if (input.consume('defense') && t >= c.defenseReadyAt) {
        switch (e.defenseId) {
          case 'energy_shield': activateEnergyShield(e, c); break;
          case 'holo_wall': deployHoloWall(e, c); break;
          case 'phase_dodge': {
            const v = localPlayer.velocity.clone().setY(0);
            const dir = v.lengthSq() > 1 ? v : localPlayer.forward.clone();
            const dest = phaseDodge(e, c, dir);
            localPlayer.teleportTo(dest);
            break;
          }
          case 'reactive_armor': game.showToast('Armure réactive : passive (-25 % dégâts)'); break;
        }
      }
    }

    // ---- HUD (~12 Hz) --------------------------------------------------
    s.hud += dt;
    if (s.hud > 0.08) {
      s.hud = 0;
      const reloading = ws.isReloading(t) ? (t - ws.reloadStartedAt) / def.reloadTime
        : ws.isOverheated(t) ? 1 - (ws.overheatedUntil - t) / def.reloadTime : -1;
      game.set({
        ammo: ws.ammo, reserve: ws.reserve, magazine: def.magazine, heat: ws.heat, overheated: ws.isOverheated(t),
        reloading, charge: ws.charge,
        abilityCd: Math.max(0, c.abilityReadyAt - t), abilityActive: c.abilityActiveUntil > t,
        defenseCd: Math.max(0, c.defenseReadyAt - t), defenseActive: c.defenseActiveUntil > t,
        techMode: e.classId === 'technomancer' ? (s.eDownAt >= 0 && s.eDownAt !== Infinity ? 'turret' : 'drone') : null,
        cloaked: e.cloakUntil > t, boosted: e.boostUntil > t,
      });
    }
  });

  return null;
}
