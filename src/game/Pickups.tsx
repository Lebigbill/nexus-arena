'use client';
import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import * as THREE from 'three';
import { rbox } from './shapes';
import { now } from './combat/entities';
import type { PickupType, Vec3 } from './maps/types';

export const PICKUP_COLORS: Record<PickupType, string> = { health: '#b6ff00', ammo: '#00f0ff', damage: '#ff2bd6' };
export const PICKUP_RESPAWN: Record<PickupType, number> = { health: 20, ammo: 15, damage: 45 };

export interface PickupState { type: PickupType; pos: Vec3; activeAt: number }

/** Bonus à ramasser ; masqués tant qu'ils réapparaissent. */
export default function Pickups({ items }: { items: PickupState[] }) {
  return (
    <>
      {items.map((p, i) => (
        <Pickup key={i} state={p} />
      ))}
    </>
  );
}

// ---------------------------------------------------------------- modèles

/** Douille (laiton) et ogive (cuivre) en profils tournés : une vraie cartouche. */
const CASE = new THREE.LatheGeometry([
  [0, 0], [0.056, 0], [0.056, 0.018], [0.047, 0.024], [0.05, 0.032], [0.05, 0.24], [0.037, 0.27], [0.034, 0.275], [0.034, 0.31], [0, 0.31],
].map(([x, y]) => new THREE.Vector2(x, y)), 24);
const BULLET = new THREE.LatheGeometry(Array.from({ length: 12 }, (_, i) => {
  const t = i / 11;
  return new THREE.Vector2(0.0335 * Math.sqrt(1 - t * t * 0.98), 0.305 + t * 0.14);
}).concat([new THREE.Vector2(0, 0.447)]), 24);
const PAD = new THREE.CylinderGeometry(0.62, 0.7, 0.08, 6);
const CROSS_H = new THREE.BoxGeometry(0.34, 0.1, 0.03);
const CROSS_V = new THREE.BoxGeometry(0.1, 0.34, 0.03);

let mats: ReturnType<typeof makeMats> | null = null;
function makeMats() {
  return {
    brass: new THREE.MeshPhysicalMaterial({ color: '#d9a441', metalness: 1, roughness: 0.28, clearcoat: 0.6, clearcoatRoughness: 0.15 }),
    copper: new THREE.MeshPhysicalMaterial({ color: '#c8693a', metalness: 1, roughness: 0.22, clearcoat: 0.5 }),
    pad: new THREE.MeshStandardMaterial({ color: '#2a2e38', metalness: 0.85, roughness: 0.35 }),
    shell: new THREE.MeshPhysicalMaterial({ color: '#e8ebef', metalness: 0.1, roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.08 }),
    latch: new THREE.MeshStandardMaterial({ color: '#4a5060', metalness: 0.9, roughness: 0.3 }),
    crystal: new THREE.MeshPhysicalMaterial({ color: '#ff2bd6', emissive: '#ff2bd6', emissiveIntensity: 1.6, roughness: 0.05, metalness: 0, clearcoat: 1, flatShading: true }),
  };
}
const M = () => (mats ??= makeMats());

/** Trois cartouches debout, liées par un collier lumineux. */
function AmmoIcon({ color }: { color: string }) {
  const m = M();
  const spots: [number, number][] = [[0, 0.075], [-0.068, -0.04], [0.068, -0.04]];
  return (
    <group position={[0, -0.36, 0]} scale={1.7}>
      {spots.map(([x, z], i) => (
        <group key={i} position={[x, 0, z]}>
          <mesh geometry={CASE} material={m.brass} castShadow />
          <mesh geometry={BULLET} material={m.copper} castShadow />
        </group>
      ))}
      <mesh position={[0, 0.13, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.13, 0.008, 6, 32]} />
        <meshBasicMaterial color={color} toneMapped={false} />
      </mesh>
    </group>
  );
}

/** Trousse de soin : coque laquée blanche, croix lumineuse des deux côtés. */
function HealthIcon({ color }: { color: string }) {
  const m = M();
  return (
    <group>
      <mesh material={m.shell} geometry={rbox(0.56, 0.42, 0.2, 0.25)} castShadow />
      <mesh material={m.latch} position={[0, 0.25, 0]} geometry={rbox(0.22, 0.06, 0.08, 0.4)} />
      {[0.101, -0.101].map((z) => (
        <group key={z} position={[0, 0, z]}>
          <mesh geometry={CROSS_H}><meshBasicMaterial color={color} toneMapped={false} /></mesh>
          <mesh geometry={CROSS_V}><meshBasicMaterial color={color} toneMapped={false} /></mesh>
        </group>
      ))}
    </group>
  );
}

function Pickup({ state }: { state: PickupState }) {
  const root = useRef<THREE.Group>(null);
  const spin = useRef<THREE.Group>(null);
  const halo = useRef<THREE.Mesh>(null);
  const { type, pos } = state;
  const color = PICKUP_COLORS[type];
  useFrame(({ clock }) => {
    if (!root.current || !spin.current) return;
    const visible = now() >= state.activeAt;
    root.current.visible = visible;
    if (!visible) return;
    const t = clock.elapsedTime;
    spin.current.rotation.y = t * 1.2;
    spin.current.position.y = 1 + Math.sin(t * 2 + pos[0]) * 0.12;
    if (halo.current) (halo.current.material as THREE.MeshBasicMaterial).opacity = 0.09 + Math.sin(t * 3 + pos[2]) * 0.04;
  });
  return (
    <group ref={root} position={[pos[0], pos[1], pos[2]]}>
      {/* socle hexagonal métallique + anneau lumineux */}
      <mesh geometry={PAD} material={M().pad} position={[0, 0.04, 0]} receiveShadow />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.085, 0]}>
        <ringGeometry args={[0.46, 0.54, 6]} />
        <meshBasicMaterial color={color} toneMapped={false} />
      </mesh>
      {/* colonne de lumière douce */}
      <mesh ref={halo} position={[0, 0.7, 0]}>
        <cylinderGeometry args={[0.42, 0.5, 1.2, 24, 1, true]} />
        <meshBasicMaterial color={color} transparent opacity={0.09} depthWrite={false} side={THREE.DoubleSide} toneMapped={false} blending={THREE.AdditiveBlending} />
      </mesh>
      <group ref={spin}>
        {type === 'health' && <HealthIcon color={color} />}
        {type === 'ammo' && <AmmoIcon color={color} />}
        {type === 'damage' && <mesh material={M().crystal}><octahedronGeometry args={[0.32]} /></mesh>}
      </group>
    </group>
  );
}
