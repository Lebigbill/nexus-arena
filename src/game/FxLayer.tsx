'use client';
import { useFrame } from '@react-three/fiber';
import { useMemo } from 'react';
import * as THREE from 'three';
import { softDotTexture } from './textures';
import { fxQueue, type FxRequest } from './combat/fx';
import { useSettings } from '@/store/settings';

const DECAL_MAX = 96;

/** Brûlure d'impact : centre noir, bord irrégulier, éclats rayonnants (alpha seul). */
let scorchTex: THREE.Texture | null = null;
function scorchTexture() {
  if (scorchTex) return scorchTex;
  const S = 128;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  const img = g.createImageData(S, S);
  // bruit de valeur simple pour un contour irrégulier
  const rnd = (x: number, y: number) => { const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return v - Math.floor(v); };
  const noise = (x: number, y: number) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const a = rnd(xi, yi), b = rnd(xi + 1, yi), cc = rnd(xi, yi + 1), d = rnd(xi + 1, yi + 1);
    return a + (b - a) * u + (cc - a) * v + (a - b - cc + d) * u * v;
  };
  const streaks = Array.from({ length: 9 }, () => ({ a: Math.random() * Math.PI * 2, w: 0.08 + Math.random() * 0.12, l: 0.55 + Math.random() * 0.4 }));
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const dx = (x + 0.5) / S * 2 - 1, dy = (y + 0.5) / S * 2 - 1;
    const r = Math.hypot(dx, dy);
    const ang = Math.atan2(dy, dx);
    const n = noise(x / 10, y / 10) * 0.6 + noise(x / 4, y / 4) * 0.4;
    let a = 1 - smooth(0.18, 0.62 + (n - 0.5) * 0.35, r);
    for (const st of streaks) {
      let da = Math.abs(ang - st.a); da = Math.min(da, Math.PI * 2 - da);
      a = Math.max(a, (1 - smooth(0, st.w * (1 - r), da)) * (1 - smooth(0.2, st.l, r)) * 0.7);
    }
    a *= 0.7 + n * 0.3;
    const core = 1 - smooth(0, 0.22, r); // trou noir au centre
    a = Math.min(1, a + core * 0.4);
    const i = (y * S + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = Math.round(18 * (1 - core));
    img.data[i + 3] = Math.round(Math.max(0, Math.min(1, a * 1.15)) * 250);
  }
  g.putImageData(img, 0, 0);
  scorchTex = new THREE.CanvasTexture(c);
  scorchTex.colorSpace = THREE.SRGBColorSpace;
  return scorchTex;
}
function smooth(e0: number, e1: number, x: number) { const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); }

const SPARK_MAX = 800;
const BEAM_POOL = 24;
const ARC_POOL = 16;
const ARC_POINTS = 48;
const EXPLO_POOL = 10;
const RING_POOL = 10;
const SLASH_POOL = 6;

interface Slot { active: boolean; life: number; max: number }

/** Rendu de tous les effets de combat, à base de pools pré-alloués. */
export default function FxLayer() {
  const sys = useMemo(() => {
    const group = new THREE.Group();

    // --- Étincelles : un seul Points, couleurs par particule
    const sparkPos = new Float32Array(SPARK_MAX * 3);
    const sparkCol = new Float32Array(SPARK_MAX * 3);
    const sparkVel = new Float32Array(SPARK_MAX * 3);
    const sparkLife = new Float32Array(SPARK_MAX);
    const sparkGeo = new THREE.BufferGeometry();
    sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
    sparkGeo.setAttribute('color', new THREE.BufferAttribute(sparkCol, 3));
    const sparks = new THREE.Points(sparkGeo, new THREE.PointsMaterial({
      size: 0.2, map: softDotTexture(), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    }));
    sparks.frustumCulled = false;
    group.add(sparks);
    for (let i = 0; i < SPARK_MAX; i++) sparkPos[i * 3 + 1] = -9999;

    // --- Faisceaux (cylindres orientés)
    const beamGeo = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true).translate(0, 0.5, 0).rotateX(Math.PI / 2);
    const beams = Array.from({ length: BEAM_POOL }, () => {
      const m = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      m.visible = false;
      m.frustumCulled = false;
      group.add(m);
      return { mesh: m, active: false, life: 0, max: 1, width: 0.05 } as Slot & { mesh: THREE.Mesh; width: number };
    });

    // --- Arcs électriques (lignes brisées régénérées chaque frame)
    const arcs = Array.from({ length: ARC_POOL }, () => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ARC_POINTS * 3), 3));
      const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      line.visible = false;
      line.frustumCulled = false;
      group.add(line);
      return { line, active: false, life: 0, max: 1, points: [] as THREE.Vector3[] };
    });

    // --- Explosions (sphère + coque)
    const sphereGeo = new THREE.SphereGeometry(1, 16, 12);
    const explos = Array.from({ length: EXPLO_POOL }, () => {
      const core = new THREE.Mesh(sphereGeo, new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      const shell = new THREE.Mesh(sphereGeo, new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, wireframe: true }));
      core.visible = shell.visible = false;
      group.add(core, shell);
      return { core, shell, active: false, life: 0, max: 0.5, radius: 1 };
    });

    // --- Ondes de choc au sol
    const ringGeo = new THREE.RingGeometry(0.85, 1, 48).rotateX(-Math.PI / 2);
    const rings = Array.from({ length: RING_POOL }, () => {
      const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
      m.visible = false;
      group.add(m);
      return { mesh: m, active: false, life: 0, max: 0.6, radius: 1 };
    });

    // --- Coups de lame (arc de cercle plat)
    const slashGeo = new THREE.RingGeometry(1.1, 1.6, 24, 1, -Math.PI / 3, (2 * Math.PI) / 3).rotateX(-Math.PI / 2).rotateY(Math.PI / 2);
    const slashes = Array.from({ length: SLASH_POOL }, () => {
      const m = new THREE.Mesh(slashGeo, new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
      m.visible = false;
      group.add(m);
      return { mesh: m, active: false, life: 0, max: 0.2 };
    });

    // --- Traces d'impact persistantes : brûlure sombre + cœur de métal chauffé
    const decalGeo = new THREE.PlaneGeometry(1, 1);
    const scorch = new THREE.InstancedMesh(decalGeo, new THREE.MeshBasicMaterial({
      map: scorchTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    }), DECAL_MAX);
    const glow = new THREE.InstancedMesh(decalGeo, new THREE.MeshBasicMaterial({
      map: softDotTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
      polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5,
    }), DECAL_MAX);
    for (const m of [scorch, glow]) {
      m.frustumCulled = false;
      m.count = 0;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      group.add(m);
    }
    scorch.renderOrder = 1;
    glow.renderOrder = 2;
    const zero = new THREE.Color(0, 0, 0);
    for (let i = 0; i < DECAL_MAX; i++) glow.setColorAt(i, zero);
    const decalHeat = new Float32Array(DECAL_MAX);
    const decalHot = Array.from({ length: DECAL_MAX }, () => new THREE.Color());
    let decalCursor = 0;
    const _m = new THREE.Matrix4();
    const _q = new THREE.Quaternion();
    const _q2 = new THREE.Quaternion();
    const _p = new THREE.Vector3();
    const _sc = new THREE.Vector3();
    const Z = new THREE.Vector3(0, 0, 1);
    const _ember = new THREE.Color();

    // --- Éclairs lumineux au tir et à l'impact (désactivés en qualité basse)
    const flashLights = (useSettings.getState().quality === 'low' ? [] : [0, 1, 2]).map(() => {
      const l = new THREE.PointLight('#ffffff', 0, 6, 2);
      group.add(l);
      return { light: l, life: 0, max: 0.06, peak: 0 };
    });
    let flashCursor = 0;

    // Lumière partagée pour les explosions
    const flash = new THREE.PointLight('#ff9d00', 0, 18, 2);
    group.add(flash);

    let sparkCursor = 0;
    const color = new THREE.Color();

    const take = <T extends { active: boolean; life: number }>(pool: T[]) => {
      let slot = pool.find((s) => !s.active);
      if (!slot) slot = pool.reduce((a, b) => (a.life < b.life ? a : b));
      return slot;
    };

    const fillArc = (line: THREE.Line, pts: THREE.Vector3[]) => {
      const arr = (line.geometry.attributes.position as THREE.BufferAttribute).array as Float32Array;
      const segs = pts.length - 1;
      const per = Math.floor((ARC_POINTS - 1) / Math.max(1, segs));
      let k = 0;
      for (let s = 0; s < segs; s++) {
        const a = pts[s];
        const b = pts[s + 1];
        const len = a.distanceTo(b);
        for (let j = 0; j < per; j++) {
          const f = j / per;
          const jitter = j === 0 ? 0 : Math.min(0.5, len * 0.06);
          arr[k * 3] = a.x + (b.x - a.x) * f + (Math.random() - 0.5) * jitter;
          arr[k * 3 + 1] = a.y + (b.y - a.y) * f + (Math.random() - 0.5) * jitter;
          arr[k * 3 + 2] = a.z + (b.z - a.z) * f + (Math.random() - 0.5) * jitter;
          k++;
        }
      }
      const last = pts[pts.length - 1];
      for (; k < ARC_POINTS; k++) {
        arr[k * 3] = last.x; arr[k * 3 + 1] = last.y; arr[k * 3 + 2] = last.z;
      }
      line.geometry.attributes.position.needsUpdate = true;
    };

    const spawn = (r: FxRequest) => {
      switch (r.kind) {
        case 'sparks': {
          color.set(r.color).multiplyScalar(2);
          for (let n = 0; n < r.count; n++) {
            const i = sparkCursor;
            sparkCursor = (sparkCursor + 1) % SPARK_MAX;
            sparkPos.set([r.pos.x, r.pos.y, r.pos.z], i * 3);
            const th = Math.random() * Math.PI * 2;
            const ph = Math.acos(2 * Math.random() - 1);
            const sp = r.speed * (0.3 + Math.random() * 0.7);
            sparkVel.set([Math.sin(ph) * Math.cos(th) * sp, Math.abs(Math.cos(ph)) * sp * 0.8 + 1, Math.sin(ph) * Math.sin(th) * sp], i * 3);
            sparkCol.set([color.r, color.g, color.b], i * 3);
            sparkLife[i] = 0.25 + Math.random() * 0.35;
          }
          break;
        }
        case 'beam': {
          const s = take(beams);
          const len = r.from.distanceTo(r.to);
          s.mesh.position.copy(r.from);
          s.mesh.lookAt(r.to);
          s.width = r.width;
          s.mesh.scale.set(r.width, r.width, len);
          (s.mesh.material as THREE.MeshBasicMaterial).color.set(r.color).multiplyScalar(2.5);
          s.active = true; s.life = s.max = r.life; s.mesh.visible = true;
          break;
        }
        case 'arc': {
          const s = take(arcs);
          s.points = r.points;
          (s.line.material as THREE.LineBasicMaterial).color.set(r.color).multiplyScalar(3);
          fillArc(s.line, r.points);
          s.active = true; s.life = s.max = r.life; s.line.visible = true;
          break;
        }
        case 'explosion': {
          const s = take(explos);
          s.core.position.copy(r.pos);
          s.shell.position.copy(r.pos);
          s.radius = r.radius;
          (s.core.material as THREE.MeshBasicMaterial).color.set(r.color).multiplyScalar(2);
          (s.shell.material as THREE.MeshBasicMaterial).color.set('#ffffff');
          s.active = true; s.life = s.max = 0.5; s.core.visible = s.shell.visible = true;
          flash.position.copy(r.pos);
          flash.color.set(r.color);
          flash.intensity = 60;
          break;
        }
        case 'ring': {
          const s = take(rings);
          s.mesh.position.copy(r.pos).add(new THREE.Vector3(0, 0.08, 0));
          s.radius = r.radius;
          (s.mesh.material as THREE.MeshBasicMaterial).color.set(r.color).multiplyScalar(2);
          s.active = true; s.life = s.max = r.life; s.mesh.visible = true;
          break;
        }
        case 'decal': {
          const i = decalCursor;
          decalCursor = (decalCursor + 1) % DECAL_MAX;
          _q.setFromUnitVectors(Z, r.normal);
          _q2.setFromAxisAngle(Z, Math.random() * Math.PI * 2);
          _q.multiply(_q2);
          _p.copy(r.pos).addScaledVector(r.normal, 0.012);
          const sz = r.size * (0.85 + Math.random() * 0.3);
          scorch.setMatrixAt(i, _m.compose(_p, _q, _sc.set(sz, sz, 1)));
          _p.addScaledVector(r.normal, 0.004);
          glow.setMatrixAt(i, _m.compose(_p, _q, _sc.set(sz * 0.55, sz * 0.55, 1)));
          decalHeat[i] = 1;
          // métal chauffé : blanc-jaune vers la couleur de l'arme
          decalHot[i].set(r.color).lerp(new THREE.Color('#ff7a2a'), 0.7).multiplyScalar(1.8);
          scorch.count = glow.count = Math.max(scorch.count, i + 1);
          scorch.instanceMatrix.needsUpdate = glow.instanceMatrix.needsUpdate = true;
          break;
        }
        case 'flash': {
          if (!flashLights.length) break;
          const f = flashLights[flashCursor];
          flashCursor = (flashCursor + 1) % flashLights.length;
          f.light.position.copy(r.pos);
          f.light.color.set(r.color).lerp(new THREE.Color('#ffffff'), 0.35);
          f.light.distance = r.range;
          f.peak = r.intensity;
          f.life = f.max = 0.07;
          f.light.intensity = r.intensity;
          break;
        }
        case 'slash': {
          const s = take(slashes);
          s.mesh.position.copy(r.pos);
          s.mesh.rotation.set(r.pitch, r.yaw, (Math.random() - 0.5) * 1.2, 'YXZ');
          (s.mesh.material as THREE.MeshBasicMaterial).color.set(r.color).multiplyScalar(2.5);
          s.active = true; s.life = s.max = 0.2; s.mesh.visible = true;
          break;
        }
      }
    };

    const update = (dt: number) => {
      while (fxQueue.length) spawn(fxQueue.shift()!);

      for (let i = 0; i < SPARK_MAX; i++) {
        if (sparkLife[i] <= 0) continue;
        sparkLife[i] -= dt;
        if (sparkLife[i] <= 0) { sparkPos[i * 3 + 1] = -9999; continue; }
        sparkVel[i * 3 + 1] -= 14 * dt;
        sparkPos[i * 3] += sparkVel[i * 3] * dt;
        sparkPos[i * 3 + 1] += sparkVel[i * 3 + 1] * dt;
        sparkPos[i * 3 + 2] += sparkVel[i * 3 + 2] * dt;
      }
      sparkGeo.attributes.position.needsUpdate = true;
      sparkGeo.attributes.color.needsUpdate = true;

      for (const s of beams) {
        if (!s.active) continue;
        s.life -= dt;
        const k = Math.max(0, s.life / s.max);
        (s.mesh.material as THREE.MeshBasicMaterial).opacity = k;
        s.mesh.scale.x = s.mesh.scale.y = s.width * (0.4 + 0.6 * k);
        if (s.life <= 0) { s.active = false; s.mesh.visible = false; }
      }
      for (const s of arcs) {
        if (!s.active) continue;
        s.life -= dt;
        (s.line.material as THREE.LineBasicMaterial).opacity = Math.max(0, s.life / s.max);
        fillArc(s.line, s.points);
        if (s.life <= 0) { s.active = false; s.line.visible = false; }
      }
      for (const s of explos) {
        if (!s.active) continue;
        s.life -= dt;
        const p = 1 - Math.max(0, s.life / s.max);
        s.core.scale.setScalar(s.radius * (0.3 + 0.5 * Math.sqrt(p)));
        s.shell.scale.setScalar(s.radius * (0.4 + 0.7 * p));
        (s.core.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.9;
        (s.shell.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.5;
        if (s.life <= 0) { s.active = false; s.core.visible = s.shell.visible = false; }
      }
      flash.intensity = Math.max(0, flash.intensity - dt * 240);
      for (const f of flashLights) {
        if (f.life <= 0) continue;
        f.life -= dt;
        f.light.intensity = f.life > 0 ? f.peak * (f.life / f.max) : 0;
      }
      let glowDirty = false;
      for (let i = 0; i < scorch.count; i++) {
        if (decalHeat[i] <= 0) continue;
        decalHeat[i] = Math.max(0, decalHeat[i] - dt * 0.6);
        const k = decalHeat[i] * decalHeat[i];
        // le métal refroidit : orange vif → rouge sombre
        glow.setColorAt(i, color.copy(decalHot[i]).multiplyScalar(k).lerp(_ember.setRGB(0.6, 0.05, 0).multiplyScalar(k), 1 - decalHeat[i]));
        glowDirty = true;
      }
      if (glowDirty && glow.instanceColor) glow.instanceColor.needsUpdate = true;
      for (const s of rings) {
        if (!s.active) continue;
        s.life -= dt;
        const p = 1 - Math.max(0, s.life / s.max);
        s.mesh.scale.setScalar(Math.max(0.01, s.radius * Math.sqrt(p)));
        (s.mesh.material as THREE.MeshBasicMaterial).opacity = 1 - p;
        if (s.life <= 0) { s.active = false; s.mesh.visible = false; }
      }
      for (const s of slashes) {
        if (!s.active) continue;
        s.life -= dt;
        (s.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, s.life / s.max);
        s.mesh.rotateY(dt * 9);
        if (s.life <= 0) { s.active = false; s.mesh.visible = false; }
      }
    };

    return { group, update };
  }, []);

  useFrame((_, dt) => sys.update(Math.min(dt, 0.05)));

  return <primitive object={sys.group} />;
}
