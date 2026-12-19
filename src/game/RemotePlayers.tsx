'use client';
import { sanitizeEquipped } from '@/lib/battlepass';
import { useFrame, useThree } from '@react-three/fiber';
import { CapsuleCollider, RigidBody, type RapierRigidBody } from '@react-three/rapier';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import * as THREE from 'three';
import CharacterModel from '@/components/three/CharacterModel';
import { TEAM_COLORS, WEAPONS, sanitizeLoadout, type WeaponId } from '@/lib/game/config';
import { fx } from './combat/fx';
import { FLAG, type PeerMeta } from '@/net/protocol';
import type { NetSession } from '@/net/session';
import { createEntity, entities, isEnemy, now, type Entity } from './combat/entities';
import { netHooks } from './combat/net-hooks';
import { HALF_HEIGHT, LOCAL_ID, RADIUS } from './Player';

function nameTexture(name: string, color: string) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 48;
  const g = c.getContext('2d')!;
  g.font = 'bold 28px Orbitron, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.shadowColor = color; g.shadowBlur = 8;
  g.fillStyle = '#ffffff';
  g.fillText(name.slice(0, 16), 128, 24);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const HIDDEN_Y = -500;

/** Avatar d'un joueur distant : position interpolée, collider pour les tirs, barres de vie. */
function RemoteAvatar({ session, meta, team }: { session: NetSession; meta: PeerMeta; team: Entity['team'] }) {
  const body = useRef<RapierRigidBody>(null);
  const visual = useRef<THREE.Group>(null);
  const bar = useRef<THREE.Group>(null);
  const hpFill = useRef<THREE.Mesh>(null);
  const shFill = useRef<THREE.Mesh>(null);
  const bubbleMesh = useRef<THREE.Mesh>(null);
  const entRef = useRef<Entity | null>(null);
  const [visible, setVisible] = useState(false);
  const [cloaked, setCloaked] = useState(false);
  const [held, setHeld] = useState<WeaponId>(meta.wpn);
  const deflectMesh = useRef<THREE.Mesh>(null);
  const camera = useThree((s) => s.camera);
  const accent = team !== 'none' ? TEAM_COLORS[team] : meta.color;
  const nameTex = useMemo(() => nameTexture(meta.name, accent), [meta.name, accent]);

  useEffect(() => {
    const e = createEntity({ id: meta.id, name: meta.name, team, isRemote: true, classId: meta.cls, weaponId: meta.wpn, defenseId: meta.def, cosmetics: sanitizeEquipped(meta.cos) });
    // PV et bouclier max selon les modules de son équipement
    if (meta.ld) {
      const l = sanitizeLoadout(meta.ld);
      e.maxHp += l.modules.includes('plating') ? 20 : 0;
      e.maxShield += l.modules.includes('capacitor') ? 25 : 0;
      e.modules = l.modules;
    }
    e.alive = false;
    e.position.set(0, HIDDEN_Y, 0);
    e.applyImpulse = (v) => netHooks.sendImpulse(meta.id, v);
    entities.set(meta.id, e);
    entRef.current = e;
    return () => { if (entities.get(meta.id) === e) entities.delete(meta.id); };
  }, [meta.id, meta.name, meta.cls, meta.wpn, meta.def, meta.cos, meta.ld, team]);

  useFrame(() => {
    const e = entRef.current;
    const b = body.current;
    const peer = session.peers.get(meta.id);
    if (!e || !b || !peer) return;
    if (e.body !== b) e.body = b;
    const smp = session.sample(peer);
    const last = peer.snaps[peer.snaps.length - 1];
    const t = now();
    // état « vital » = dernier état reçu (pas d'interpolation)
    // (l'événement de mort voyage dans le même tick que l'état a=0)
    const alive = !!last && last.a === 1 && !session.isStale(peer);
    if (smp && alive) {
      const [x, y, z, vx, vy, vz, yaw, pitch] = smp.s;
      e.pitch = pitch ?? 0;
      e.position.set(x, y, z);
      e.velocity.set(vx, vy, vz);
      e.yaw = yaw;
      b.setNextKinematicTranslation({ x, y, z });
      e.hp = last.h; e.shield = last.sh;
      const f = last.f;
      e.cloakUntil = f & FLAG.cloak ? t + 0.25 : 0;
      e.invulnUntil = f & FLAG.invuln ? t + 0.25 : 0;
      e.boostUntil = f & FLAG.boost ? t + 0.25 : 0;
      e.bubble = f & FLAG.bubble ? { hp: last.b, until: t + 0.25 } : null;
      e.deflectUntil = f & FLAG.deflect ? t + 0.25 : 0;
      e.regenUntil = f & FLAG.regen ? t + 0.25 : 0;
      // arme en main
      if (last.w && last.w in WEAPONS && last.w !== held) { setHeld(last.w); e.weaponId = last.w; }
      if (!e.alive) b.setTranslation({ x, y, z }, true);
    } else {
      b.setNextKinematicTranslation({ x: 0, y: HIDDEN_Y, z: 0 });
    }
    e.alive = alive && !!smp;
    if (e.alive !== visible) setVisible(e.alive);

    const isCl = e.cloakUntil > t;
    if (isCl !== cloaked) setCloaked(isCl);
    if (visual.current) {
      visual.current.position.set(e.position.x, e.position.y - 0.9, e.position.z);
      visual.current.rotation.y = e.yaw + Math.PI;
    }
    const local = entities.get(LOCAL_ID);
    if (bar.current) {
      bar.current.position.set(e.position.x, e.position.y + 1.35, e.position.z);
      bar.current.quaternion.copy(camera.quaternion);
      const ally = local ? !isEnemy(local, e) : false;
      bar.current.visible = !isCl && camera.position.distanceTo(e.position) < (ally ? 120 : 45);
    }
    if (hpFill.current) {
      const r = Math.max(0.001, e.hp / e.maxHp);
      hpFill.current.scale.x = r;
      hpFill.current.position.x = -0.6 + 0.6 * r;
    }
    if (shFill.current) {
      const r = Math.max(0.001, e.shield / e.maxShield);
      shFill.current.scale.x = r;
      shFill.current.position.x = -0.6 + 0.6 * r;
    }
    if (deflectMesh.current) {
      const on = e.deflectUntil > t && e.alive;
      deflectMesh.current.visible = on;
      if (on) { deflectMesh.current.position.copy(e.position); deflectMesh.current.rotation.y = t * 3; }
    }
    if (e.regenUntil > t && Math.random() < 0.3) fx.sparks(e.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.8, Math.random() * 0.8, (Math.random() - 0.5) * 0.8)), '#5dff8a', 1, 1.5);
    if (bubbleMesh.current) {
      const on = !!e.bubble;
      bubbleMesh.current.visible = on;
      if (on) {
        bubbleMesh.current.position.copy(e.position);
        bubbleMesh.current.rotation.y = e.yaw;
      }
    }
  });

  return (
    <>
      <RigidBody ref={body} type="kinematicPosition" colliders={false} position={[0, HIDDEN_Y, 0]}
        enabledRotations={[false, false, false]} userData={{ entityId: meta.id }}>
        <CapsuleCollider args={[HALF_HEIGHT, RADIUS]} />
      </RigidBody>
      {visible && (
        <>
          <group ref={visual}>
            <CharacterModel classId={meta.cls} weaponId={held} accent={team !== 'none' ? accent : undefined} opacity={cloaked ? 0.06 : 1} cosmetics={meta.cos} entityId={meta.id} />
          </group>
          <group ref={bar}>
            <sprite position={[0, 0.32, 0]} scale={[1.6, 0.3, 1]}>
              <spriteMaterial map={nameTex} transparent depthWrite={false} toneMapped={false} />
            </sprite>
            <mesh position={[0, 0.08, 0]}><planeGeometry args={[1.24, 0.14]} /><meshBasicMaterial color="#000" transparent opacity={0.6} depthWrite={false} /></mesh>
            <mesh ref={hpFill} position={[0, 0.08, 0.001]}><planeGeometry args={[1.2, 0.1]} /><meshBasicMaterial color={accent} toneMapped={false} /></mesh>
            <mesh ref={shFill} position={[0, -0.02, 0.001]}><planeGeometry args={[1.2, 0.04]} /><meshBasicMaterial color="#00f0ff" toneMapped={false} /></mesh>
          </group>
          <mesh ref={deflectMesh} visible={false}>
            <icosahedronGeometry args={[1.5, 2]} />
            <meshBasicMaterial color="#ffd23f" wireframe transparent opacity={0.25} depthWrite={false} />
          </mesh>
          <mesh ref={bubbleMesh} visible={false}>
            <sphereGeometry args={[1.2, 20, 12, -Math.PI * 0.4 - Math.PI / 2, Math.PI * 0.8, Math.PI * 0.15, Math.PI * 0.7]} />
            <meshBasicMaterial color="#00f0ff" transparent opacity={0.22} side={THREE.DoubleSide} depthWrite={false} toneMapped={false} />
          </mesh>
        </>
      )}
    </>
  );
}

/** Tous les joueurs distants actuellement en partie. */
export default function RemotePlayers({ session }: { session: NetSession }) {
  useSyncExternalStore(session.subscribe, session.getVersion, session.getVersion);
  const teams = session.match?.teams ?? {};
  const list = [...session.peers.values()].filter((p) => p.meta.phase === 'playing');
  return (
    <>
      {list.map((p) => (
        <RemoteAvatar key={`${p.meta.id}-${p.meta.cls}-${p.meta.wpn}`} session={session} meta={p.meta} team={teams[p.meta.id] ?? 'none'} />
      ))}
    </>
  );
}
