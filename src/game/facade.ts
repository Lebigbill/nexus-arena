'use client';
import * as THREE from 'three';

/**
 * Façade de gratte-ciel procédurale (aucune texture, à l'échelle réelle) :
 * - travées de 1,8 m et étages de 3,6 m calculés en coordonnées monde, donc les
 *   fenêtres gardent la même taille quelle que soit la tour (plus d'étirement) ;
 * - vitrage sombre et réfléchissant (reflète le ciel et les néons), allèges et
 *   montants mats ;
 * - bureaux allumés par plateaux entiers ou au hasard, teintes chaudes/froides,
 *   stores à moitié baissés, fond de pièce plus sombre ;
 * - au loin, les fenêtres se fondent en une moyenne pour éviter le moiré.
 */
export interface FacadeOpts {
  base?: THREE.ColorRepresentation; // couleur des allèges / montants
  lit?: number;                     // proportion de fenêtres allumées (0..1)
  intensity?: number;               // luminosité des fenêtres
  bay?: number; floor?: number;     // taille d'une fenêtre (m)
  seed?: number;
}

export function facadeMaterial(o: FacadeOpts = {}) {
  const m = new THREE.MeshStandardMaterial({ color: o.base ?? '#3a3f4e', roughness: 0.6, metalness: 0.4, envMapIntensity: 1.2 });
  const uniforms = {
    uBay: { value: o.bay ?? 1.8 }, uFloor: { value: o.floor ?? 3.6 },
    uLit: { value: o.lit ?? 0.28 }, uGlow: { value: o.intensity ?? 1.6 }, uSeed: { value: o.seed ?? 1 },
  };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFPos;\nvarying vec3 vFN;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec4 fpos = vec4(transformed, 1.0);
        vec3 fnrm = objectNormal;
        #ifdef USE_INSTANCING
          fpos = instanceMatrix * fpos;
          fnrm = mat3(instanceMatrix) * fnrm;
        #endif
        vFPos = (modelMatrix * fpos).xyz;
        vFN = normalize(mat3(modelMatrix) * fnrm);`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vFPos; varying vec3 vFN;
        uniform float uBay, uFloor, uLit, uGlow, uSeed;
        float fh(vec2 p) { return fract(sin(dot(p, vec2(41.37, 289.11)) + uSeed * 13.7) * 43758.5453); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 fN = normalize(vFN);
        bool fWall = abs(fN.y) < 0.5;
        bool fAlongZ = abs(fN.x) > abs(fN.z);
        float fu = fAlongZ ? vFPos.z * sign(fN.x) : -vFPos.x * sign(fN.z);
        float fPerp = floor((fAlongZ ? vFPos.x : vFPos.z) * 0.5 + 0.5) + (fAlongZ ? 17.0 : 53.0) * sign(fAlongZ ? fN.x : fN.z);
        vec2 fCell = vec2(fu / uBay, vFPos.y / uFloor);
        vec2 fId = floor(fCell); vec2 fF = fract(fCell);
        // anticrénelage : taille d'une cellule à l'écran
        float fW = max(fwidth(fCell.x), fwidth(fCell.y));
        float fFar = smoothstep(0.25, 0.9, fW);
        float fAA = max(fW * 1.5, 0.01);
        float fGlass = smoothstep(0.1 - fAA, 0.1 + fAA, fF.x) * smoothstep(0.9 + fAA, 0.9 - fAA, fF.x)
                     * smoothstep(0.24 - fAA, 0.24 + fAA, fF.y) * smoothstep(0.92 + fAA, 0.92 - fAA, fF.y);
        // meneau central d'une fenêtre sur deux
        float fMull = mod(fId.x, 2.0) < 1.0 ? smoothstep(0.03 + fAA, 0.03 - fAA, abs(fF.x - 0.5)) : 0.0;
        fGlass *= 1.0 - fMull;
        if (!fWall) fGlass = 0.0;
        // éclairage intérieur : plateaux de bureaux allumés + fenêtres isolées
        float fFloorOn = step(0.62, fh(vec2(fId.y, fPerp)));
        float fR = fh(fId + vec2(fPerp * 3.1, fPerp * 1.7));
        float fOn = max(step(1.0 - uLit * 0.7, fR), fFloorOn * step(0.25, fh(fId.yx + fPerp)));
        float fTemp = fh(fId * 1.3 + 7.0);
        vec3 fCol = fTemp < 0.6 ? vec3(1.0, 0.78, 0.5) : fTemp < 0.85 ? vec3(0.85, 0.92, 1.0) : vec3(0.6, 0.8, 1.0);
        float fBlind = fh(fId + 3.3) < 0.35 ? smoothstep(0.55, 0.5, fF.y) * 0.9 + 0.1 : 1.0;
        float fRoom = 0.55 + 0.45 * smoothstep(0.92, 0.3, fF.y);           // fond de pièce plus sombre en haut
        float fDim = 0.45 + 0.55 * fh(fId + 9.1);
        vec3 fEmit = fCol * fOn * fBlind * fRoom * fDim * fGlass;
        // au loin : moyenne (≈ proportion vitrée × fenêtres allumées)
        vec3 fAvg = vec3(1.0, 0.85, 0.65) * uLit * 0.42 * 0.5;
        fEmit = mix(fEmit, fWall ? fAvg : vec3(0.0), fFar);
        fGlass = mix(fGlass, fWall ? 0.55 : 0.0, fFar);
        // vitrage très sombre légèrement bleuté, allèges à la couleur de base
        diffuseColor.rgb = mix(diffuseColor.rgb * (0.85 + 0.3 * fh(vec2(fId.y, fPerp))), vec3(0.015, 0.02, 0.03), fGlass);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.06, fGlass);`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        metalnessFactor = mix(metalnessFactor, 0.9, fGlass);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += fEmit * uGlow;`);
  };
  m.customProgramCacheKey = () => 'facade-v1';
  return m;
}
