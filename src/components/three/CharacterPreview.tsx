'use client';
import { Canvas, useFrame } from '@react-three/fiber';
import { ContactShadows, Environment, Lightformer } from '@react-three/drei';
import { Suspense, useRef } from 'react';
import type * as THREE from 'three';
import CharacterModel from './CharacterModel';
import type { ClassId, WeaponId } from '@/lib/game/config';
import type { Equipped } from '@/lib/battlepass';
import { CLASSES } from '@/lib/game/config';

function Turntable({ classId, weaponId, cosmetics }: { classId: ClassId; weaponId: WeaponId; cosmetics?: Equipped }) {
  const ref = useRef<THREE.Group>(null);
  useFrame((_, dt) => {
    if (ref.current) ref.current.rotation.y += dt * 0.6;
  });
  const color = CLASSES[classId].color;
  return (
    <>
      <group ref={ref} position={[0, -1, 0]}>
        <CharacterModel classId={classId} weaponId={weaponId} cosmetics={cosmetics} />
      </group>
      {/* Socle holographique */}
      <mesh position={[0, -1.01, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.9, 1, 48]} />
        <meshBasicMaterial color={color} toneMapped={false} />
      </mesh>
      <mesh position={[0, -1.02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.9, 48]} />
        <meshBasicMaterial color={color} transparent opacity={0.08} />
      </mesh>
      <pointLight position={[0, 0.5, 1.5]} intensity={6} color={color} distance={5} />
    </>
  );
}

export default function CharacterPreview({ classId, weaponId, cosmetics }: { classId: ClassId; weaponId: WeaponId; cosmetics?: Equipped }) {
  return (
    <Canvas shadows dpr={[1, 2]} camera={{ position: [0, 0.4, 3.6], fov: 40 }}>
      <color attach="background" args={['#070914']} />
      <fog attach="fog" args={['#070914', 4, 10]} />
      <ambientLight intensity={0.7} />
      <hemisphereLight args={["#00f0ff", "#ff2bd6", 0.6]} />
      <directionalLight position={[3, 5, 2]} intensity={1.2} castShadow />
      <Suspense fallback={null}>
        <Environment resolution={64}>
          <Lightformer form="rect" intensity={3} color="#00f0ff" position={[-3, 1, 2]} scale={[2, 4, 1]} />
          <Lightformer form="rect" intensity={3} color="#ff2bd6" position={[3, 1, 2]} scale={[2, 4, 1]} />
        </Environment>
        <Turntable classId={classId} weaponId={weaponId} cosmetics={cosmetics} />
        <ContactShadows position={[0, -1, 0]} opacity={0.6} blur={2} far={2} />
      </Suspense>
    </Canvas>
  );
}
