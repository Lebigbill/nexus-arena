'use client';
import { Canvas, useFrame } from '@react-three/fiber';
import { Stars } from '@react-three/drei';
import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useSettings } from '@/store/settings';

/** Skyline instanciée : ~600 tours avec un seul draw call. */
function City({ count = 600 }: { count?: number }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const windows = useRef<THREE.InstancedMesh>(null);

  useLayoutEffect(() => {
    const m = new THREE.Matrix4();
    const c = new THREE.Color();
    const palette = ['#00f0ff', '#ff2bd6', '#7c5cff', '#b6ff00'];
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const radius = 18 + Math.random() * 70;
      const h = 4 + Math.pow(Math.random(), 2) * 40;
      const w = 1.5 + Math.random() * 3;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      m.compose(new THREE.Vector3(x, h / 2 - 8, z), new THREE.Quaternion(), new THREE.Vector3(w, h, w));
      mesh.current!.setMatrixAt(i, m);
      // bande de néon au sommet
      m.compose(new THREE.Vector3(x, h - 8 + 0.1, z), new THREE.Quaternion(), new THREE.Vector3(w * 1.02, 0.15, w * 1.02));
      windows.current!.setMatrixAt(i, m);
      windows.current!.setColorAt(i, c.set(palette[i % palette.length]));
    }
    mesh.current!.instanceMatrix.needsUpdate = true;
    windows.current!.instanceMatrix.needsUpdate = true;
    if (windows.current!.instanceColor) windows.current!.instanceColor.needsUpdate = true;
  }, [count]);

  return (
    <>
      <instancedMesh ref={mesh} args={[undefined, undefined, count]}>
        <boxGeometry />
        <meshStandardMaterial color="#0a0c18" metalness={0.6} roughness={0.5} />
      </instancedMesh>
      <instancedMesh ref={windows} args={[undefined, undefined, count]}>
        <boxGeometry />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
    </>
  );
}

/** Mégastructure orbitale : anneaux concentriques en rotation. */
function OrbitalRing() {
  const ref = useRef<THREE.Group>(null);
  useFrame((_, dt) => {
    if (!ref.current) return;
    ref.current.children.forEach((c, i) => (c.rotation.z += dt * (0.05 + i * 0.03) * (i % 2 ? -1 : 1)));
  });
  return (
    <group ref={ref} position={[0, 22, -60]} rotation={[0.35, 0, 0]}>
      {[20, 24, 27].map((r, i) => (
        <mesh key={r}>
          <torusGeometry args={[r, i === 0 ? 0.6 : 0.15, 8, 128]} />
          <meshStandardMaterial
            color={i === 1 ? '#ff2bd6' : '#00f0ff'}
            emissive={i === 1 ? '#ff2bd6' : '#00f0ff'}
            emissiveIntensity={i === 0 ? 0.6 : 2}
            toneMapped={false}
          />
        </mesh>
      ))}
    </group>
  );
}

/** Pluie de particules néon (un seul objet Points). */
function Rain({ count = 2500 }: { count?: number }) {
  const ref = useRef<THREE.Points>(null);
  const positions = useMemo(() => {
    const p = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      p[i * 3] = (Math.random() - 0.5) * 80;
      p[i * 3 + 1] = Math.random() * 40;
      p[i * 3 + 2] = (Math.random() - 0.5) * 80;
    }
    return p;
  }, [count]);
  useFrame((_, dt) => {
    const attr = ref.current!.geometry.attributes.position as THREE.BufferAttribute;
    const a = attr.array as Float32Array;
    for (let i = 1; i < a.length; i += 3) {
      a[i] -= dt * 25;
      if (a[i] < -8) a[i] = 40;
    }
    attr.needsUpdate = true;
  });
  return (
    <points ref={ref}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
      </bufferGeometry>
      <pointsMaterial color="#7ff6ff" size={0.08} transparent opacity={0.55} depthWrite={false} />
    </points>
  );
}

function CameraRig() {
  useFrame(({ camera, clock, pointer }) => {
    const t = clock.elapsedTime * 0.05;
    camera.position.x = Math.sin(t) * 14 + pointer.x * 2;
    camera.position.z = Math.cos(t) * 14;
    camera.position.y = 4 + pointer.y * 1.5;
    camera.lookAt(0, 8, -20);
  });
  return null;
}

export default function HomeScene() {
  const quality = useSettings((s) => s.quality);
  const mult = quality === 'low' ? 0.4 : quality === 'medium' ? 0.7 : 1;
  return (
    <Canvas dpr={quality === 'high' ? [1, 2] : 1} camera={{ position: [0, 4, 14], fov: 60 }} gl={{ antialias: quality !== 'low' }}>
      <color attach="background" args={['#05060d']} />
      <fog attach="fog" args={['#0a0520', 15, 90]} />
      <ambientLight intensity={0.25} />
      <pointLight position={[0, 20, -40]} intensity={600} color="#ff2bd6" distance={120} />
      <pointLight position={[-30, 10, 10]} intensity={300} color="#00f0ff" distance={80} />
      <Stars radius={150} depth={40} count={Math.round(3000 * mult)} factor={4} fade speed={0.5} />
      <City count={Math.round(600 * mult)} />
      <OrbitalRing />
      <Rain count={Math.round(2500 * mult)} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -8, 0]}>
        <planeGeometry args={[300, 300]} />
        <meshStandardMaterial color="#05060d" metalness={0.9} roughness={0.2} />
      </mesh>
      <CameraRig />
    </Canvas>
  );
}
