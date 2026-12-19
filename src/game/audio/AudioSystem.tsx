'use client';
import { useFrame } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import type { MapId } from '@/lib/game/config';
import { combatEvents } from '@/game/combat/events';
import { entities } from '@/game/combat/entities';
import { useGame } from '@/store/game';
import { audio } from './sound';
import { music } from './music';
import { activeSession } from '@/net/session';

const MULTI = ['', '', 'Double élimination', 'Triple élimination', 'Quadra élimination', 'Carnage'];
const STREAK: Record<number, [string, string]> = {
  5: ['Série de 5', '#ff9d00'], 8: ['Inarrêtable', '#ff2bd6'], 12: ['Légende du Nexus', '#7ff6ff'], 20: ['Divin', '#ffd24a'],
};
let announceId = 1;

/** Multi-éliminations (4 s entre deux) et séries sans mourir. */
const streaks = {
  multi: 0, lastKill: 0, streak: 0,
  onKill() {
    const t = performance.now() / 1000;
    this.multi = t - this.lastKill < 4 ? this.multi + 1 : 1;
    this.lastKill = t;
    this.streak++;
    const set = useGame.getState().set;
    if (STREAK[this.streak]) {
      const [title, color] = STREAK[this.streak];
      set({ announce: { title, sub: `${this.streak} éliminations sans mourir`, color, id: announceId++ } });
      audio.play('capture', null, { jitter: 0, rate: 1.15 });
    } else if (this.multi >= 2) {
      set({ announce: { title: MULTI[Math.min(this.multi, 5)], sub: this.streak > 2 ? `Série de ${this.streak}` : undefined, color: this.multi >= 3 ? '#ff2bd6' : '#00f0ff', id: announceId++ } });
      audio.play('start', null, { jitter: 0, rate: 1 + this.multi * 0.12, volume: 0.6 });
    }
  },
  onDeath() { this.streak = 0; this.multi = 0; },
};

/**
 * Relie l'audio au jeu : auditeur sur la caméra, réactions aux événements
 * de combat, battements de cœur à PV bas, alarmes, musique de la map.
 */
export default function AudioSystem({ mapId }: { mapId: MapId }) {
  const st = useRef({ shield: 0, heart: 0, hazard: null as string | null, started: false });

  useEffect(() => {
    const off = combatEvents.on((e) => {
      switch (e.type) {
        case 'damage': {
          const target = entities.get(e.targetId);
          if (e.attackerId === 'local' && e.targetId !== 'local') {
            audio.play(e.headshot ? 'headshot' : 'hit', null, { jitter: 0.03 });
            music.bump(0.08);
          } else if (e.targetId === 'local') {
            audio.play('hurt', null, { volume: Math.min(1, 0.4 + e.amount / 60) });
            music.bump(0.12);
          } else if (target) {
            audio.play('hit', target.position, { volume: 0.4 });
          }
          break;
        }
        case 'kill':
          if (e.killerId === 'local' && e.victimId !== 'local') { audio.play('kill'); music.bump(0.3); streaks.onKill(); }
          if (e.victimId === 'local') { audio.play('death'); streaks.onDeath(); }
          else {
            const v = entities.get(e.victimId);
            if (v && e.killerId !== 'local') audio.play('death', v.position, { volume: 0.5 });
          }
          break;
        case 'pickup':
          if (e.entityId === 'local') audio.play('pickup');
          break;
        case 'bubble': {
          const t = entities.get(e.targetId);
          if (t) audio.play('bubble', e.targetId === 'local' ? null : t.position, { volume: 0.6 });
          break;
        }
      }
    });
    streaks.onDeath();
    return () => { off(); music.stop(); };
  }, []);

  useFrame(({ camera }, dt) => {
    audio.setListener(camera);
    const s = st.current;
    const g = useGame.getState();

    // musique : démarre dès que le contexte audio est actif (après le clic « Entrer »),
    // s'arrête en fin de partie et repart à la partie suivante
    const ended = !!activeSession.current?.match?.ended;
    if (!music.playing && audio.ready && g.phase === 'playing' && !ended) music.start(mapId);
    if (!s.started && g.phase === 'playing' && audio.ready) { s.started = true; audio.play('start', null, { volume: 0.6, jitter: 0 }); }

    const me = entities.get('local');
    if (me) {
      if (s.shield > 0 && me.shield <= 0 && me.alive) audio.play('shield_break', null, { volume: 0.7 });
      s.shield = me.shield;
      // battements de cœur sous 30 % de PV
      const ratio = me.hp / Math.max(1, me.maxHp);
      if (me.alive && ratio < 0.3 && g.phase === 'playing') {
        s.heart -= dt;
        if (s.heart <= 0) { audio.play('heartbeat', null, { volume: 0.9 - ratio * 2, jitter: 0 }); s.heart = 0.55 + ratio * 2; }
      } else s.heart = 0;
    }

    if (g.hazard && g.hazard !== s.hazard) audio.play('alarm', null, { volume: 0.7, jitter: 0 });
    s.hazard = g.hazard;
  });

  return null;
}
