'use client';
import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import type * as THREE from 'three';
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

function Pickup({ state }: { state: PickupState }) {
  const root = useRef<THREE.Group>(null);
  const spin = useRef<THREE.Group>(null);
  const { type, pos } = state;
  const color = PICKUP_COLORS[type];
  useFrame(({ clock }) => {
    if (!root.current || !spin.current) return;
    const visible = now() >= state.activeAt;
    root.current.visible = visible;
    if (!visible) return;
    spin.current.rotation.y = clock.elapsedTime * 1.5;
    spin.current.position.y = 1 + Math.sin(clock.elapsedTime * 2 + pos[0]) * 0.15;
  });
  return (
    <group ref={root} position={[pos[0], pos[1], pos[2]]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 0]}>
        <ringGeometry args={[0.7, 0.85, 32]} />
        <meshBasicMaterial color={color} toneMapped={false} />
      </mesh>
      <group ref={spin}>
        {type === 'health' && (
          <>
            <mesh><boxGeometry args={[0.6, 0.18, 0.18]} /><meshBasicMaterial color={color} toneMapped={false} /></mesh>
            <mesh><boxGeometry args={[0.18, 0.6, 0.18]} /><meshBasicMaterial color={color} toneMapped={false} /></mesh>
          </>
        )}
        {type === 'ammo' && (
          <mesh><boxGeometry args={[0.45, 0.45, 0.45]} /><meshStandardMaterial color="#111" emissive={color} emissiveIntensity={2} toneMapped={false} wireframe /></mesh>
        )}
        {type === 'damage' && (
          <mesh><octahedronGeometry args={[0.38]} /><meshStandardMaterial color={color} emissive={color} emissiveIntensity={2.5} toneMapped={false} /></mesh>
        )}
      </group>
    </group>
  );
}
