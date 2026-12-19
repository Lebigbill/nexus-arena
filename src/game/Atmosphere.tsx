'use client';
import { useFrame } from '@react-three/fiber';
import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';

const h = (i: number, j: number) => { const x = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return x - Math.floor(x); };

/**
 * Particules en suspension autour du joueur (poussière dans les rais de lumière, braises…).
 * Points ronds et flous qui scintillent, dérivent et se replacent dans une boîte qui suit
 * la caméra : aucune particule n'apparaît ou ne disparaît brutalement.
 */
export function Motes({ count, color, size = 0.05, box = 30, rise = 0, drift = 0.3, glow = false }: {
  count: number; color: string; size?: number; box?: number; rise?: number; drift?: number; glow?: boolean;
}) {
  const mat = useMemo(() => new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: glow ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(color) }, uBox: { value: box }, uCam: { value: new THREE.Vector3() }, uRise: { value: rise }, uDrift: { value: drift }, uSize: { value: size } },
    vertexShader: /* glsl */ `
      attribute vec4 aSeed; uniform float uTime, uBox, uRise, uDrift, uSize; uniform vec3 uCam; varying float vA;
      void main() {
        vec3 p = aSeed.xyz * uBox;
        p.y += uTime * uRise * (0.5 + aSeed.w);
        p += vec3(sin(uTime * 0.3 + aSeed.w * 30.0), sin(uTime * 0.23 + aSeed.x * 20.0), cos(uTime * 0.27 + aSeed.z * 25.0)) * uDrift;
        // boîte enroulée autour de la caméra
        p = uCam + mod(p - uCam + uBox * 0.5, uBox) - uBox * 0.5;
        vec4 mv = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float d = -mv.z;
        gl_PointSize = clamp(uSize * (0.5 + aSeed.w) * 600.0 / d, 1.0, 24.0);
        float tw = 0.55 + 0.45 * sin(uTime * (1.0 + aSeed.w * 3.0) + aSeed.x * 50.0);
        vA = tw * smoothstep(0.5, 2.0, d) * (1.0 - smoothstep(uBox * 0.35, uBox * 0.5, d));
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; varying float vA;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float a = exp(-dot(c, c) * 16.0) * vA;
        if (a < 0.01) discard;
        gl_FragColor = vec4(uColor, a);
        #include <colorspace_fragment>
      }`,
  }), [color, box, rise, drift, size, glow]);
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const seed = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) seed.set([h(i, 1) - 0.5, h(i, 2) - 0.5, h(i, 3) - 0.5, h(i, 4)], i * 4);
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    return g;
  }, [count]);
  useFrame(({ clock, camera }) => {
    mat.uniforms.uTime.value = clock.elapsedTime;
    mat.uniforms.uCam.value.copy(camera.position);
  });
  return <points geometry={geo} material={mat} frustumCulled={false} />;
}

/**
 * Éclaboussures de pluie : anneaux qui s'élargissent et s'effacent sur les surfaces
 * données (rectangles [x, z, largeur, profondeur, hauteur]) près du joueur.
 */
export function RainSplashes({ surfaces, count }: { surfaces: [number, number, number, number, number][]; count: number }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const state = useMemo(() => Array.from({ length: count }, (_, i) => ({ t: h(i, 9), x: 0, y: -100, z: 0, life: 0.35 + h(i, 8) * 0.3 })), [count]);
  const o = useMemo(() => new THREE.Object3D(), []);
  const col = useMemo(() => new THREE.Color(), []);
  useLayoutEffect(() => {
    const m = ref.current!;
    for (let i = 0; i < count; i++) m.setColorAt(i, col.setRGB(0, 0, 0));
  }, [count, col]);
  useFrame(({ camera }, dt) => {
    const m = ref.current;
    if (!m) return;
    for (let i = 0; i < count; i++) {
      const s = state[i];
      s.t += dt / s.life;
      if (s.t >= 1) {
        s.t = 0;
        // nouvelle goutte : une surface au hasard, près de la caméra de préférence
        for (let k = 0; k < 4; k++) {
          const [x, z, w, d, y] = surfaces[Math.floor(Math.random() * surfaces.length)];
          const px = x + (Math.random() - 0.5) * w, pz = z + (Math.random() - 0.5) * d;
          if (Math.hypot(px - camera.position.x, pz - camera.position.z) < 28 || k === 3) { s.x = px; s.z = pz; s.y = y + 0.025; break; }
        }
      }
      const r = 0.05 + s.t * 0.28;
      o.position.set(s.x, s.y, s.z);
      o.scale.set(r, r, r);
      o.rotation.set(-Math.PI / 2, 0, 0);
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
      const a = (1 - s.t) * (1 - s.t) * 0.9;
      m.setColorAt(i, col.setRGB(0.55 * a, 0.7 * a, 0.95 * a));
    }
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  });
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, count]} frustumCulled={false}>
      <ringGeometry args={[0.8, 1, 20]} />
      <meshBasicMaterial blending={THREE.AdditiveBlending} transparent depthWrite={false} toneMapped={false} />
    </instancedMesh>
  );
}
