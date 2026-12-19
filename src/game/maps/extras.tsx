'use client';
import { useFrame } from '@react-three/fiber';
import { CuboidCollider, RigidBody } from '@react-three/rapier';
import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { Quality } from '@/store/settings';
import { entities } from '../combat/entities';
import { fx } from '../combat/fx';
import { localPlayer, LOCAL_ID } from '../Player';
import { playAt } from '../audio/sound';
import { boulderGeometry } from '../shapes';
import { hash } from './kit';

/**
 * Éléments de décor partagés par les maps ajoutées après l'étape 5 :
 * végétation, planètes, dôme de verre, bords invisibles, propulseurs.
 */

// ---------------------------------------------------------------- bords

/** Murs invisibles autour d'une arène carrée de demi-côté `half`. */
export function ArenaWalls({ half, height = 30 }: { half: number; height?: number }) {
  return (
    <RigidBody type="fixed" colliders={false}>
      {[[0, -half], [0, half], [-half, 0], [half, 0]].map(([x, z], i) => (
        <CuboidCollider key={i} position={[x, height / 2 - 2, z]} args={x === 0 ? [half + 1, height / 2, 0.5] : [0.5, height / 2, half + 1]} />
      ))}
    </RigidBody>
  );
}

// ---------------------------------------------------------------- herbe

/**
 * Brins d'herbe instanciés (triangles effilés), ondulant au vent dans le shader.
 * `allowed(x, z)` renvoie la hauteur du sol, ou null pour ne rien planter.
 */
export function GrassField({ count, area, allowed, colors = ['#2f5a1e', '#7fa83a'] }: {
  count: number; area: number; allowed: (x: number, z: number) => number | null; colors?: [string, string];
}) {
  const mat = useMemo(() => {
    const m = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.85, metalness: 0, side: THREE.DoubleSide, vertexColors: true });
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = { value: 0 };
      m.userData.shader = sh;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vec4 wp = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          float sway = sin(uTime * 1.7 + wp.x * 0.35 + wp.z * 0.2) * 0.5 + sin(uTime * 3.1 + wp.x * 0.9) * 0.2;
          transformed.x += sway * 0.12 * position.y * position.y;
          transformed.z += sway * 0.06 * position.y * position.y;`);
    };
    return m;
  }, []);
  const geo = useMemo(() => {
    // brin : 5 sommets, pied sombre, pointe claire
    const g = new THREE.BufferGeometry();
    const p = [-0.035, 0, 0, 0.035, 0, 0, -0.022, 0.45, 0, 0.022, 0.45, 0, 0, 1, 0];
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    const a = new THREE.Color(colors[0]), b = new THREE.Color(colors[1]);
    const mid = a.clone().lerp(b, 0.55);
    g.setAttribute('color', new THREE.Float32BufferAttribute([a.r, a.g, a.b, a.r, a.g, a.b, mid.r, mid.g, mid.b, mid.r, mid.g, mid.b, b.r, b.g, b.b], 3));
    g.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4]);
    g.computeVertexNormals();
    return g;
  }, [colors]);
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const m = ref.current!;
    const o = new THREE.Object3D();
    let n = 0;
    for (let i = 0; i < count * 3 && n < count; i++) {
      // touffes : plusieurs brins autour d'un même point
      const c = Math.floor(i / 6);
      const x = (hash(c, 71) - 0.5) * area + (hash(i, 72) - 0.5) * 1.6;
      const z = (hash(c, 73) - 0.5) * area + (hash(i, 74) - 0.5) * 1.6;
      const y = allowed(x, z);
      if (y === null) continue;
      o.position.set(x, y, z);
      o.rotation.set((hash(i, 75) - 0.5) * 0.5, hash(i, 76) * 6.28, (hash(i, 77) - 0.5) * 0.5);
      const s = 0.35 + hash(i, 78) * 0.55;
      o.scale.set(1 + hash(i, 79), s, 1);
      o.updateMatrix();
      m.setMatrixAt(n++, o.matrix);
    }
    m.count = n;
    m.instanceMatrix.needsUpdate = true;
    m.computeBoundingSphere();
  }, [count, area, allowed]);
  useFrame(({ clock }) => { const sh = mat.userData.shader; if (sh) sh.uniforms.uTime.value = clock.elapsedTime; });
  return <instancedMesh ref={ref} args={[geo, mat, count]} receiveShadow frustumCulled={false} />;
}

// ---------------------------------------------------------------- arbres

/** Arbres : tronc effilé + houppier de plusieurs masses de feuillage. Tronc avec collision. */
export function Trees({ spots, quality, leaf = '#3d6b2a', bark = '#4a3426' }: {
  spots: [number, number, number, number][]; // x, y, z, taille
  quality: Quality; leaf?: string; bark?: string;
}) {
  const trunkMat = useMemo(() => new THREE.MeshStandardMaterial({ color: bark, roughness: 0.95 }), [bark]);
  const leafMat = useMemo(() => new THREE.MeshStandardMaterial({ color: leaf, roughness: 0.8, flatShading: true }), [leaf]);
  const canopy = useMemo(() => [0, 1, 2].map((k) => boulderGeometry(k * 17 + 5, quality === 'low' ? 1 : 2)), [quality]);
  return (
    <RigidBody type="fixed" colliders={false}>
      {spots.map(([x, y, z, s], i) => (
        <group key={i} position={[x, y, z]} rotation={[0, hash(i, 3) * 6, 0]}>
          <CuboidCollider args={[0.35 * s, 2.5 * s, 0.35 * s]} position={[0, 2.5 * s, 0]} />
          <mesh material={trunkMat} position={[0, 2.6 * s, 0]} castShadow>
            <cylinderGeometry args={[0.16 * s, 0.38 * s, 5.2 * s, 9]} />
          </mesh>
          {/* branches maîtresses */}
          {[0, 1, 2].map((k) => (
            <mesh key={k} material={trunkMat} position={[Math.cos(k * 2.1) * 0.6 * s, 4.4 * s, Math.sin(k * 2.1) * 0.6 * s]}
              rotation={[Math.sin(k * 2.1) * 0.7, 0, -Math.cos(k * 2.1) * 0.7]} castShadow>
              <cylinderGeometry args={[0.06 * s, 0.13 * s, 1.8 * s, 6]} />
            </mesh>
          ))}
          {Array.from({ length: 5 }, (_, k) => {
            const a = k * 1.3 + i;
            const r = k === 0 ? 0 : 1.3 * s;
            const sc = (k === 0 ? 2.2 : 1.5 + hash(i, k) * 0.6) * s;
            return (
              <mesh key={k} geometry={canopy[(i + k) % 3]} material={leafMat} castShadow receiveShadow
                position={[Math.cos(a) * r, (5.4 + (k === 0 ? 0.8 : hash(k, i) * 0.8)) * s, Math.sin(a) * r]} scale={[sc, sc * 0.75, sc]} />
            );
          })}
        </group>
      ))}
    </RigidBody>
  );
}

// ---------------------------------------------------------------- planètes

/** Planète vue depuis l'espace : géante gazeuse à bandes ou planète tellurique (océans, continents, nuages). */
export function Planet({ position, radius, kind, light = [1, 0.4, 0.3] }: {
  position: [number, number, number]; radius: number; kind: 'gas' | 'earth' | 'ice'; light?: [number, number, number];
}) {
  const mat = useMemo(() => new THREE.ShaderMaterial({
    fog: false,
    uniforms: { uTime: { value: 0 }, uKind: { value: kind === 'gas' ? 0 : kind === 'earth' ? 1 : 2 }, uLight: { value: new THREE.Vector3(...light).normalize() } },
    vertexShader: /* glsl */ `
      varying vec3 vN; varying vec3 vP; varying vec3 vView;
      void main() {
        vN = normalize(normalMatrix * normal);
        vP = position;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vView = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime, uKind; uniform vec3 uLight;
      varying vec3 vN; varying vec3 vP; varying vec3 vView;
      float h(vec3 p){ p = fract(p*0.3183099 + .1); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
      float n(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.-2.*f);
        return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),
                   mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z); }
      float fbm(vec3 p){ float s=0., a=.5; for(int i=0;i<6;i++){ s+=n(p)*a; p=p*2.03+1.7; a*=.5; } return s; }
      void main() {
        vec3 p = normalize(vP);
        vec3 col;
        float spec = 0.0;
        if (uKind < 0.5) {
          // géante gazeuse : bandes de latitude déformées par la turbulence
          float t = fbm(p * 3.0 + vec3(uTime * 0.01, 0.0, 0.0));
          float lat = p.y * 9.0 + t * 1.6;
          float b = sin(lat) * 0.5 + 0.5;
          vec3 c1 = vec3(0.82, 0.68, 0.52), c2 = vec3(0.55, 0.36, 0.24), c3 = vec3(0.93, 0.88, 0.8);
          col = mix(mix(c2, c1, b), c3, smoothstep(0.6, 0.9, sin(lat * 0.37 + 1.0) * 0.5 + 0.5) * 0.6);
          // grande tache tourbillonnaire
          float spot = smoothstep(0.16, 0.0, length(vec2(atan(p.z, p.x) - 0.8, (p.y + 0.35) * 2.2)));
          col = mix(col, vec3(0.72, 0.32, 0.2), spot * 0.8);
        } else if (uKind < 1.5) {
          float land = fbm(p * 2.2);
          float cloud = smoothstep(0.5, 0.75, fbm(p * 4.0 + vec3(uTime * 0.004, 0.0, uTime * 0.002)));
          vec3 ocean = mix(vec3(0.01, 0.06, 0.16), vec3(0.03, 0.14, 0.3), fbm(p * 8.0));
          vec3 ground = mix(vec3(0.18, 0.24, 0.1), vec3(0.42, 0.33, 0.2), fbm(p * 6.0 + 3.0));
          float isLand = smoothstep(0.52, 0.55, land);
          ground = mix(ground, vec3(0.9), smoothstep(0.72, 0.85, abs(p.y)));
          col = mix(ocean, ground, isLand);
          spec = (1.0 - isLand) * (1.0 - cloud);
          col = mix(col, vec3(0.95), cloud * 0.9);
        } else {
          // lune de glace striée
          float cr = fbm(p * 5.0);
          float lines = smoothstep(0.02, 0.0, abs(fbm(p * 2.0 + 4.0) - 0.5)) * 0.6;
          col = mix(vec3(0.85, 0.82, 0.75), vec3(0.62, 0.5, 0.4), cr * 0.6 + lines);
        }
        float ndl = dot(normalize(vN), normalize((viewMatrix * vec4(uLight, 0.0)).xyz));
        float lit = smoothstep(-0.15, 0.6, ndl);
        vec3 c = col * (0.03 + lit * 1.1);
        // reflet du soleil sur les océans
        vec3 hv = normalize(normalize((viewMatrix * vec4(uLight, 0.0)).xyz) + vView);
        c += vec3(1.0, 0.95, 0.85) * pow(max(dot(normalize(vN), hv), 0.0), 60.0) * spec * 0.8 * lit;
        // atmosphère au limbe
        float rim = pow(1.0 - max(dot(normalize(vN), vView), 0.0), 3.0);
        vec3 atm = uKind > 0.5 && uKind < 1.5 ? vec3(0.35, 0.6, 1.0) : vec3(0.9, 0.75, 0.6);
        c += atm * rim * (0.15 + lit * 0.9) * (uKind > 1.5 ? 0.3 : 1.0);
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  }), [kind, light]);
  useFrame(({ clock }) => { mat.uniforms.uTime.value = clock.elapsedTime; });
  return <mesh position={position} material={mat} rotation={[0.2, 0, 0.35]}><sphereGeometry args={[radius, 96, 64]} /></mesh>;
}

// ---------------------------------------------------------------- dôme

/** Dôme de verre géodésique : verre légèrement teinté + nervures métalliques. */
export function GlassDome({ radius, centerY, ribs = 18, rings = 4 }: { radius: number; centerY: number; ribs?: number; rings?: number }) {
  const glass = useMemo(() => new THREE.MeshPhysicalMaterial({
    color: '#cfe8ff', roughness: 0.05, metalness: 0, transparent: true, opacity: 0.12, side: THREE.DoubleSide,
    clearcoat: 1, envMapIntensity: 1.5, depthWrite: false,
  }), []);
  const steel = useMemo(() => new THREE.MeshStandardMaterial({ color: '#9aa3ad', metalness: 0.9, roughness: 0.35 }), []);
  const ground = Math.asin(Math.min(1, Math.max(-1, -centerY / radius)));
  return (
    <group position={[0, centerY, 0]}>
      <mesh material={glass} renderOrder={2}>
        <sphereGeometry args={[radius, 64, 32, 0, Math.PI * 2, 0, Math.PI / 2 - ground]} />
      </mesh>
      {Array.from({ length: ribs }, (_, i) => (
        <mesh key={i} material={steel} rotation={[0, (i / ribs) * Math.PI, 0]}>
          <torusGeometry args={[radius - 0.2, 0.22, 6, 96, Math.PI]} />
        </mesh>
      ))}
      {Array.from({ length: rings }, (_, k) => {
        const lat = ground + ((k + 1) / (rings + 1)) * (Math.PI / 2 - ground);
        return (
          <mesh key={`r${k}`} material={steel} position={[0, Math.sin(lat) * (radius - 0.2), 0]} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[Math.cos(lat) * (radius - 0.2), 0.18, 6, 128]} />
          </mesh>
        );
      })}
    </group>
  );
}

// ---------------------------------------------------------------- propulseurs

/**
 * Propulseurs (geysers, plaques de saut) : projettent le joueur local vers le haut.
 * Les bots suivent le graphe de navigation et ne les utilisent pas.
 */
export function LaunchPads({ pads, power, color = '#bfefff', kind = 'geyser' }: {
  pads: [number, number, number][]; power: number; color?: string; kind?: 'geyser' | 'pad';
}) {
  const last = useRef<Map<string, number>>(new Map());
  const plumes = useRef<THREE.Group>(null);
  const steam = useMemo(() => new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(color) } },
    vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform vec3 uColor; varying vec2 vUv;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n(vec2 x){ vec2 i=floor(x), f=fract(x); f=f*f*(3.-2.*f);
        return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
      void main(){
        float s = n(vec2(vUv.x * 8.0, vUv.y * 3.0 - uTime * 2.5)) * 0.6 + n(vec2(vUv.x * 16.0, vUv.y * 6.0 - uTime * 4.0)) * 0.4;
        float a = smoothstep(0.3, 0.8, s) * (1.0 - vUv.y) * smoothstep(0.0, 0.08, vUv.y) * 0.55;
        gl_FragColor = vec4(uColor, a);
        #include <colorspace_fragment>
      }`,
  }), [color]);
  const rim = useMemo(() => new THREE.MeshStandardMaterial({ color: kind === 'pad' ? '#2a2f38' : '#6b7a86', metalness: kind === 'pad' ? 0.85 : 0.1, roughness: kind === 'pad' ? 0.4 : 0.9 }), [kind]);
  useFrame(({ clock }) => {
    steam.uniforms.uTime.value = clock.elapsedTime;
    const t = clock.elapsedTime;
    entities.forEach((e) => {
      if (!e.alive || e.isRemote) return;
      for (const [x, y, z] of pads) {
        const feet = e.position.y - 0.9;
        if (Math.hypot(e.position.x - x, e.position.z - z) > 1.5 || feet > y + 0.8 || feet < y - 0.6) continue;
        const k = e.id + x + z;
        if (t - (last.current.get(k) ?? -9) < 0.8) continue;
        last.current.set(k, t);
        if (e.id === LOCAL_ID) {
          localPlayer.impulse.y += power - localPlayer.velocity.y;
        }
        fx.sparks(new THREE.Vector3(x, y + 0.3, z), color, 14, 6);
        playAt('jump', e.id === LOCAL_ID, new THREE.Vector3(x, y, z));
      }
    });
    plumes.current?.children.forEach((c, i) => { c.scale.y = 1 + Math.sin(t * 3 + i) * 0.08; });
  });
  return (
    <group>
      {pads.map(([x, y, z], i) => (
        <group key={i} position={[x, y, z]}>
          <mesh material={rim} position={[0, 0.08, 0]} receiveShadow>
            <cylinderGeometry args={[1.5, 1.8, 0.2, 24]} />
          </mesh>
          <mesh position={[0, 0.19, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[0.6, 1.25, 32]} />
            <meshBasicMaterial color={new THREE.Color(color).multiplyScalar(kind === 'pad' ? 2.5 : 0.8)} transparent opacity={0.8} />
          </mesh>
        </group>
      ))}
      <group ref={plumes}>
        {pads.map(([x, y, z], i) => (
          <mesh key={i} material={steam} position={[x, y + 4.2, z]} renderOrder={3}>
            <cylinderGeometry args={[1.6, 0.7, 8, 20, 1, true]} />
          </mesh>
        ))}
      </group>
    </group>
  );
}
