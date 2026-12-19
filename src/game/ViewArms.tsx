'use client';
import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { CLASSES, type ClassId, type WeaponId } from '@/lib/game/config';
import type { Equipped } from '@/lib/battlepass';
import { G, GRIPS, Hand, orient, solveIK } from '@/components/three/CharacterModel';
import { armorMaterials } from '@/components/three/skins';
import { entities, now } from './combat/entities';

/**
 * Bras et mains en vue subjective. Placés dans le repère de l'arme (+Z vers l'avant),
 * les épaules sont hors champ, en bas de l'écran ; la cinématique inverse place la main
 * droite sur la poignée et la main gauche sur la garde (ou sur le chargeur pendant le
 * rechargement). La lame à fusion se tient d'une main.
 */
const UPPER = 0.5;
const FORE = 0.5;
const SHOULDER_R = new THREE.Vector3(0.1, -0.2, -0.66);
const SHOULDER_L = new THREE.Vector3(0.6, -0.2, -0.6);
const POLE_R = new THREE.Vector3(-0.5, -1, -0.1);
const POLE_L = new THREE.Vector3(0.7, -1, -0.1);

export default function ViewArms({ classId, weaponId, cosmetics, entityId }: { classId: ClassId; weaponId: WeaponId; cosmetics?: Equipped; entityId: string }) {
  const mats = useMemo(() => armorMaterials(cosmetics, CLASSES[classId].color, undefined, 1), [cosmetics, classId]);
  const parts = useRef<Record<string, THREE.Group | null>>({});
  const set = (k: string) => (o: THREE.Group | null) => { parts.current[k] = o; };
  const v = useMemo(() => ({ elbow: new THREE.Vector3(), hand: new THREE.Vector3(), target: new THREE.Vector3() }), []);
  const g = GRIPS[weaponId];

  useFrame(({ clock }) => {
    const p = parts.current;
    const e = entities.get(entityId);
    const ws = e?.weapon;
    const t = now();
    // rechargement : la main gauche descend chercher une cellule d'énergie puis remonte
    let reload = 0;
    if (ws && ws.reloadEndsAt > t) {
      const k = THREE.MathUtils.clamp((t - ws.reloadStartedAt) / Math.max(0.1, ws.reloadEndsAt - ws.reloadStartedAt), 0, 1);
      reload = Math.sin(k * Math.PI);
    }
    const breathe = Math.sin(clock.elapsedTime * 1.6) * 0.004;

    const arm = (u: string, f: string, h: string, sh: THREE.Vector3, pole: THREE.Vector3, tgt: THREE.Vector3) => {
      const up = p[u], fo = p[f], hd = p[h];
      if (!up || !fo || !hd) return;
      solveIK(sh, tgt, UPPER, FORE, pole, v.elbow, v.hand);
      orient(up, sh, v.elbow);
      orient(fo, v.elbow, v.hand);
      hd.position.copy(v.hand);
      hd.quaternion.identity();
    };
    v.target.set(g.grip[0], g.grip[1] + breathe, g.grip[2]);
    arm('uR', 'fR', 'hR', SHOULDER_R, POLE_R, v.target);
    if (g.fore) {
      v.target.set(g.fore[0], g.fore[1] - reload * 0.28, g.fore[2] - reload * 0.12);
      v.target.x += reload * 0.12;
    } else {
      v.target.set(0.42, -0.42, -0.1); // main libre, le long du corps
    }
    arm('uL', 'fL', 'hL', SHOULDER_L, POLE_L, v.target);
  });

  // Proportions : l'arme en vue subjective est à ~0,6 de l'échelle réelle, les bras suivent.
  const segment = (u: string, f: string, h: string) => (
    <>
      <group ref={set(u)}>
        <mesh geometry={G.upper} material={mats.under} position={[0, -UPPER / 2, 0]} scale={[0.7, UPPER / 0.31, 0.7]} />
      </group>
      <group ref={set(f)}>
        <mesh geometry={G.fore} material={mats.under} position={[0, -FORE / 2, 0]} scale={[0.62, FORE / 0.3, 0.62]} />
        <mesh geometry={G.gauntlet} material={mats.plate} position={[0, -FORE * 0.7, 0]} scale={[0.55, 1.5, 0.55]} />
        <mesh material={mats.neon} position={[0, -FORE * 0.7, 0.031]}><boxGeometry args={[0.028, 0.008, 0.004]} /></mesh>
      </group>
      <group ref={set(h)}>
        <group scale={0.78}><Hand mats={mats} /></group>
      </group>
    </>
  );

  return (
    <group>
      {segment('uR', 'fR', 'hR')}
      {/* arme à une main (lame) : le bras gauche reste hors champ au lieu de pendre devant l'objectif */}
      <group visible={!!g.fore}>{segment('uL', 'fL', 'hL')}</group>
    </group>
  );
}
