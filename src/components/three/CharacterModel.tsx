'use client';
import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { ClassId, WeaponId } from '@/lib/game/config';
import { CLASSES, WEAPONS } from '@/lib/game/config';

/**
 * Personnage low-poly stylisé construit uniquement avec des primitives.
 * Réutilisé dans l'Arsenal, les bots et les joueurs distants.
 */
export interface CharacterModelProps {
  classId: ClassId;
  weaponId?: WeaponId;
  accent?: string;     // couleur d'équipe éventuelle
  animate?: boolean;   // respiration / idle
  opacity?: number;    // camouflage du Spectre
}

const BODY_SCALE: Record<ClassId, [number, number, number]> = {
  spectre: [0.85, 1.05, 0.8],
  titan: [1.45, 1.1, 1.3],
  technomancer: [1, 1, 1],
  voltigeur: [0.95, 1, 0.95],
};

export default function CharacterModel({ classId, weaponId = 'plasma', accent, animate = true, opacity = 1 }: CharacterModelProps) {
  const cls = CLASSES[classId];
  const glow = accent ?? cls.color;
  const group = useRef<THREE.Group>(null);
  const head = useRef<THREE.Group>(null);
  const [sx, sy, sz] = BODY_SCALE[classId];
  const transparent = opacity < 1;

  const mats = useMemo(() => {
    const armor = new THREE.MeshStandardMaterial({ color: '#1a1f33', metalness: 0.7, roughness: 0.35, transparent, opacity });
    const dark = new THREE.MeshStandardMaterial({ color: '#0b0d18', metalness: 0.5, roughness: 0.6, transparent, opacity });
    const neon = new THREE.MeshStandardMaterial({ color: glow, emissive: glow, emissiveIntensity: 2.2, toneMapped: false, transparent, opacity });
    return { armor, dark, neon };
  }, [glow, transparent, opacity]);

  useFrame(({ clock }) => {
    if (!animate || !group.current) return;
    const t = clock.elapsedTime;
    group.current.position.y = Math.sin(t * 2) * 0.02;
    if (head.current) head.current.rotation.y = Math.sin(t * 0.7) * 0.25;
  });

  return (
    <group ref={group}>
      <group scale={[sx, sy, sz]}>
        {/* Jambes */}
        {[-0.18, 0.18].map((x) => (
          <group key={x} position={[x, 0.45, 0]}>
            <mesh material={mats.armor} castShadow position={[0, 0.15, 0]}>
              <boxGeometry args={[0.2, 0.45, 0.22]} />
            </mesh>
            <mesh material={mats.dark} castShadow position={[0, -0.25, 0.02]}>
              <boxGeometry args={[0.18, 0.45, 0.2]} />
            </mesh>
            <mesh material={mats.neon} position={[0, 0.0, 0.12]}>
              <boxGeometry args={[0.12, 0.04, 0.02]} />
            </mesh>
          </group>
        ))}
        {/* Torse */}
        <mesh material={mats.armor} castShadow position={[0, 1.1, 0]}>
          <boxGeometry args={[0.62, 0.6, 0.36]} />
        </mesh>
        <mesh material={mats.dark} castShadow position={[0, 0.78, 0]}>
          <boxGeometry args={[0.48, 0.18, 0.3]} />
        </mesh>
        {/* Réacteur pectoral */}
        <mesh material={mats.neon} position={[0, 1.15, 0.19]}>
          <octahedronGeometry args={[0.07]} />
        </mesh>
        <mesh material={mats.neon} position={[0, 0.88, 0.16]}>
          <boxGeometry args={[0.4, 0.025, 0.02]} />
        </mesh>
        {/* Épaulières */}
        {[-0.42, 0.42].map((x) => (
          <group key={x} position={[x, 1.28, 0]}>
            <mesh material={mats.armor} castShadow>
              <boxGeometry args={[classId === 'titan' ? 0.32 : 0.22, 0.2, 0.32]} />
            </mesh>
            <mesh material={mats.neon} position={[0, 0.11, 0]}>
              <boxGeometry args={[classId === 'titan' ? 0.3 : 0.2, 0.02, 0.3]} />
            </mesh>
            {/* Bras */}
            <mesh material={mats.dark} castShadow position={[0, -0.35, 0]}>
              <boxGeometry args={[0.16, 0.55, 0.16]} />
            </mesh>
          </group>
        ))}
        {/* Tête */}
        <group ref={head} position={[0, 1.58, 0]}>
          <mesh material={mats.armor} castShadow>
            <boxGeometry args={[0.32, 0.3, 0.32]} />
          </mesh>
          <mesh material={mats.neon} position={[0, 0.02, 0.165]}>
            <boxGeometry args={[classId === 'spectre' ? 0.08 : 0.26, 0.05, 0.01]} />
          </mesh>
          {classId === 'spectre' && (
            <mesh material={mats.dark} position={[0, 0.05, -0.05]}>
              <coneGeometry args={[0.26, 0.45, 4]} />
            </mesh>
          )}
          {classId === 'technomancer' && (
            <mesh material={mats.neon} position={[0.2, 0.2, 0]}>
              <cylinderGeometry args={[0.01, 0.01, 0.3]} />
            </mesh>
          )}
        </group>
        {/* Spécificités de classe */}
        {classId === 'voltigeur' && (
          <group position={[0, 1.1, -0.28]}>
            {[-0.13, 0.13].map((x) => (
              <group key={x} position={[x, 0, 0]}>
                <mesh material={mats.armor} castShadow>
                  <cylinderGeometry args={[0.09, 0.11, 0.5, 8]} />
                </mesh>
                <mesh material={mats.neon} position={[0, -0.3, 0]}>
                  <coneGeometry args={[0.08, 0.2, 8]} />
                </mesh>
              </group>
            ))}
          </group>
        )}
        {classId === 'titan' && (
          <mesh material={mats.dark} castShadow position={[0, 1.2, -0.3]}>
            <boxGeometry args={[0.7, 0.55, 0.25]} />
          </mesh>
        )}
        {classId === 'technomancer' && <FloatingDrone mat={mats.neon} armor={mats.armor} />}
      </group>
      {/* Arme (main droite) */}
      <group position={[0.42 * sx, 0.85, 0.25]}>
        <WeaponModel weaponId={weaponId} />
      </group>
    </group>
  );
}

function FloatingDrone({ mat, armor }: { mat: THREE.Material; armor: THREE.Material }) {
  const ref = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (!ref.current) return;
    const t = clock.elapsedTime;
    ref.current.position.set(Math.cos(t) * 0.7, 1.9 + Math.sin(t * 2) * 0.08, Math.sin(t) * 0.7);
    ref.current.rotation.y = t * 2;
  });
  return (
    <group ref={ref}>
      <mesh material={armor}><octahedronGeometry args={[0.1]} /></mesh>
      <mesh material={mat} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[0.15, 0.012, 6, 16]} /></mesh>
    </group>
  );
}

/** Modèles d'armes low-poly (orientés vers -Z dans la main, +Z vers l'avant du perso). */
export function WeaponModel({ weaponId }: { weaponId: WeaponId }) {
  const w = WEAPONS[weaponId];
  const neon = useMemo(
    () => new THREE.MeshStandardMaterial({ color: w.color, emissive: w.color, emissiveIntensity: 2.5, toneMapped: false }),
    [w.color],
  );
  const body = useMemo(() => new THREE.MeshStandardMaterial({ color: '#4a5275', metalness: 0.45, roughness: 0.35 }), []);

  switch (weaponId) {
    case 'railgun':
      return (
        <group>
          <mesh material={body} position={[0, 0, 0.25]}><boxGeometry args={[0.08, 0.12, 0.9]} /></mesh>
          {[-0.05, 0.05].map((x) => (
            <mesh key={x} material={neon} position={[x, 0, 0.55]}><boxGeometry args={[0.015, 0.03, 0.8]} /></mesh>
          ))}
          <mesh material={body} position={[0, 0.1, 0.1]}><cylinderGeometry args={[0.03, 0.03, 0.25]} /></mesh>
        </group>
      );
    case 'fusion_blade':
      return (
        <group rotation={[Math.PI / 2.5, 0, 0]}>
          <mesh material={body}><cylinderGeometry args={[0.035, 0.035, 0.22, 6]} /></mesh>
          <mesh material={neon} position={[0, 0.55, 0]}><boxGeometry args={[0.02, 0.9, 0.09]} /></mesh>
        </group>
      );
    case 'pulse_launcher':
      return (
        <group>
          <mesh material={body} position={[0, 0, 0.15]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.1, 0.12, 0.6, 8]} /></mesh>
          <mesh material={neon} position={[0, 0, 0.46]} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[0.1, 0.02, 6, 12]} /></mesh>
        </group>
      );
    case 'arc_cannon':
      return (
        <group>
          <mesh material={body} position={[0, 0, 0.15]}><boxGeometry args={[0.14, 0.14, 0.45]} /></mesh>
          {[0, 1, 2].map((i) => (
            <mesh key={i} material={neon} position={[0, 0, 0.42]} rotation={[0, 0, (i * Math.PI) / 3]}>
              <boxGeometry args={[0.2, 0.015, 0.1]} />
            </mesh>
          ))}
          <mesh material={neon} position={[0, 0, 0.5]}><sphereGeometry args={[0.04, 8, 8]} /></mesh>
        </group>
      );
    default:
      return (
        <group>
          <mesh material={body} position={[0, 0, 0.18]}><boxGeometry args={[0.1, 0.14, 0.55]} /></mesh>
          <mesh material={body} position={[0, -0.12, 0.05]}><boxGeometry args={[0.06, 0.16, 0.08]} /></mesh>
          <mesh material={neon} position={[0, 0.075, 0.2]}><boxGeometry args={[0.04, 0.015, 0.4]} /></mesh>
          <mesh material={neon} position={[0, 0, 0.47]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.03, 0.03, 0.04, 8]} /></mesh>
        </group>
      );
  }
}
