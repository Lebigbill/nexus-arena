'use client';
import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';

/**
 * Ciel procédural physique-ish : dégradé zénith/horizon, disque solaire avec halo
 * (diffusion de Mie), nuages / poussière en bruit animé et étoiles optionnelles.
 * Suit la caméra (toujours à l'infini), sans brouillard.
 */
export interface SkyParams {
  zenith: string; horizon: string; ground: string;
  sunDir?: [number, number, number]; sun?: string; sunSize?: number; halo?: string; haloPower?: number;
  clouds?: number; cloudColor?: string; cloudSpeed?: number; cloudScale?: number;
  stars?: number; haze?: string;
}

export interface SkyHandle { material: THREE.ShaderMaterial }

export function SkyDome({ p, onReady }: { p: SkyParams; onReady?: (h: SkyHandle) => void }) {
  const material = useMemo(() => {
    const m = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uZenith: { value: new THREE.Color(p.zenith) },
        uHorizon: { value: new THREE.Color(p.horizon) },
        uGround: { value: new THREE.Color(p.ground) },
        uSunDir: { value: new THREE.Vector3(...(p.sunDir ?? [0.3, 0.4, -0.8])).normalize() },
        uSun: { value: new THREE.Color(p.sun ?? '#ffffff') },
        uSunSize: { value: p.sunSize ?? 0.9995 },
        uHalo: { value: new THREE.Color(p.halo ?? p.sun ?? '#ffffff') },
        uHaloPow: { value: p.haloPower ?? 8 },
        uClouds: { value: p.clouds ?? 0 },
        uCloudColor: { value: new THREE.Color(p.cloudColor ?? '#ffffff') },
        uCloudScale: { value: p.cloudScale ?? 2.5 },
        uStars: { value: p.stars ?? 0 },
        uHaze: { value: 0 },
        uHazeColor: { value: new THREE.Color(p.haze ?? p.horizon) },
        uTime: { value: 0 },
        uSpeed: { value: p.cloudSpeed ?? 0.01 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          vec4 wp = modelMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * viewMatrix * wp;
          gl_Position.z = gl_Position.w; // toujours au fond
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uZenith, uHorizon, uGround, uSunDir, uSun, uHalo, uCloudColor, uHazeColor;
        uniform float uSunSize, uHaloPow, uClouds, uCloudScale, uStars, uHaze, uTime, uSpeed;
        varying vec3 vDir;
        float h(vec3 p){ p = fract(p*0.3183099 + .1); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
        float n(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.-2.*f);
          return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),
                     mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z); }
        float fbm(vec3 p){ float s=0., a=.5; for(int i=0;i<5;i++){ s+=n(p)*a; p*=2.03; a*=.5; } return s; }
        void main() {
          vec3 d = normalize(vDir);
          float y = d.y;
          vec3 col = y > 0.0
            ? mix(uHorizon, uZenith, pow(clamp(y, 0.0, 1.0), 0.45))
            : mix(uHorizon, uGround, pow(clamp(-y * 3.0, 0.0, 1.0), 0.6));
          float sd = max(dot(d, uSunDir), 0.0);
          // halo (Mie) + disque
          col += uHalo * (pow(sd, uHaloPow) * 0.55 + pow(sd, uHaloPow * 12.0) * 0.8);
          col += uSun * smoothstep(uSunSize, uSunSize + 0.0004, sd) * 6.0;
          // étoiles
          if (uStars > 0.0 && y > -0.05) {
            vec3 sp = d * 420.0;
            float st = pow(h(floor(sp)), 60.0) * uStars * smoothstep(-0.05, 0.25, y);
            col += vec3(st) * (0.7 + 0.3 * sin(uTime * 3.0 + h(floor(sp)) * 40.0));
          }
          // nuages / poussière : projection sur un plan haut
          if (uClouds > 0.0 && y > 0.0) {
            vec2 uv = d.xz / (y + 0.12) * uCloudScale;
            vec3 q = vec3(uv + uTime * uSpeed * vec2(1.0, 0.4), uTime * uSpeed * 0.5);
            float c = smoothstep(0.42, 0.85, fbm(q));
            float lit = 0.6 + 0.6 * pow(sd, 4.0);
            col = mix(col, uCloudColor * lit, c * uClouds * smoothstep(0.0, 0.25, y));
          }
          col = mix(col, uHazeColor, uHaze);
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    onReady?.({ material: m });
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const ref = useRef<THREE.Mesh>(null);
  useFrame(({ camera, clock }) => {
    material.uniforms.uTime.value = clock.elapsedTime;
    ref.current?.position.copy(camera.position);
  });
  return (
    <mesh ref={ref} material={material} frustumCulled={false} renderOrder={-1000}>
      <sphereGeometry args={[500, 48, 24]} />
    </mesh>
  );
}
