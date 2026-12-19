'use client';
import { useFrame } from '@react-three/fiber';
import { useMemo } from 'react';
import * as THREE from 'three';
import { softDotTexture } from './textures';
import { fxQueue, type FxRequest } from './combat/fx';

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
