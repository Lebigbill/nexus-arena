// =====================================================================
//  NEXUS ARENA — Données de gameplay (source unique de vérité)
// =====================================================================

export type ClassId = 'spectre' | 'titan' | 'technomancer' | 'voltigeur';
export type WeaponId = 'plasma' | 'railgun' | 'fusion_blade' | 'pulse_launcher' | 'arc_cannon';
export type DefenseId = 'energy_shield' | 'reactive_armor' | 'phase_dodge' | 'holo_wall';
export type MapId = 'neo_tokyo' | 'kepler_station' | 'silica_desert' | 'the_core';
export type ModeId = 'deathmatch' | 'team_deathmatch' | 'core_capture' | 'control_zone' | 'last_survivor';

export interface ClassDef {
  id: ClassId;
  name: string;
  role: string;
  description: string;
  color: string;
  hp: number;
  shield: number;
  speed: number;      // m/s au pas
  energy: number;
  ability: { name: string; description: string; cooldown: number; duration?: number };
}

export const CLASSES: Record<ClassId, ClassDef> = {
  spectre: {
    id: 'spectre', name: 'Spectre', role: 'Assassin', color: '#a855f7',
    description: 'Infiltrateur furtif. Frappe vite, disparaît plus vite encore.',
    hp: 80, shield: 40, speed: 8.5, energy: 100,
    ability: { name: 'Camouflage optique', description: 'Devient quasi invisible pendant 4 s. Attaquer révèle la position.', cooldown: 16, duration: 4 },
  },
  titan: {
    id: 'titan', name: 'Titan', role: 'Tank', color: '#ff3355',
    description: 'Exosquelette lourd. Encaisse tout, écrase tout.',
    hp: 200, shield: 75, speed: 5.2, energy: 80,
    ability: { name: 'Charge sismique', description: 'Onde de choc qui repousse et inflige 40 dégâts aux ennemis à 8 m.', cooldown: 14 },
  },
  technomancer: {
    id: 'technomancer', name: 'Technomancien', role: 'Soutien', color: '#b6ff00',
    description: 'Maître des drones. Soigne ses alliés, verrouille les zones.',
    hp: 100, shield: 50, speed: 6.5, energy: 140,
    ability: { name: 'Drone / Tourelle', description: 'Déploie un drone de soin (15 PV/s, 6 s) ou une tourelle automatique (10 s).', cooldown: 20, duration: 8 },
  },
  voltigeur: {
    id: 'voltigeur', name: 'Voltigeur', role: 'Mobilité', color: '#00f0ff',
    description: 'Pilote à réaction. Domine les airs et les angles verticaux.',
    hp: 100, shield: 50, speed: 7.2, energy: 120,
    ability: { name: 'Jetpack', description: 'Double saut et vol stationnaire jusqu’à 3 s.', cooldown: 10, duration: 3 },
  },
};

export interface WeaponDef {
  id: WeaponId;
  name: string;
  type: string;
  description: string;
  color: string;
  damage: number;
  fireRate: number;        // tirs / seconde
  range: number;           // mètres
  magazine: number;        // munitions (0 = surchauffe)
  heatPerShot?: number;    // % de surchauffe par tir
  reloadTime: number;      // secondes
  projectileSpeed?: number;// m/s (absent = hitscan)
  splashRadius?: number;
  chargeTime?: number;
  chainTargets?: number;
  ignoresShield?: boolean;
  automatic: boolean;
}

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  plasma: {
    id: 'plasma', name: 'Fusil à plasma', type: 'Automatique', color: '#00f0ff',
    description: 'Polyvalent et fiable. Tir automatique de bolts de plasma.',
    damage: 14, fireRate: 9, range: 60, magazine: 36, reloadTime: 1.8, projectileSpeed: 120, automatic: true,
  },
  railgun: {
    id: 'railgun', name: 'Railgun', type: 'Sniper', color: '#ffffff',
    description: 'Tir chargé magnétique. Dégâts massifs, traverse les boucliers.',
    damage: 110, fireRate: 0.7, range: 250, magazine: 4, reloadTime: 2.6, chargeTime: 0.8, ignoresShield: true, automatic: false,
  },
  fusion_blade: {
    id: 'fusion_blade', name: 'Lame à fusion', type: 'Corps à corps', color: '#ff2bd6',
    description: 'Lame thermique. Attaque en fente qui propulse vers l’avant.',
    damage: 85, fireRate: 1.4, range: 3.5, magazine: 0, heatPerShot: 0, reloadTime: 0, automatic: false,
  },
  pulse_launcher: {
    id: 'pulse_launcher', name: 'Lanceur à impulsions', type: 'Explosif', color: '#ff9d00',
    description: 'Projectiles à impulsion qui explosent en zone.',
    damage: 70, fireRate: 1.2, range: 80, magazine: 6, reloadTime: 2.4, projectileSpeed: 45, splashRadius: 4.5, automatic: false,
  },
  arc_cannon: {
    id: 'arc_cannon', name: 'Canon à arc', type: 'Courte portée', color: '#7c5cff',
    description: 'Arc électrique qui rebondit sur 3 ennemis proches. Surchauffe.',
    damage: 22, fireRate: 6, range: 14, magazine: 0, heatPerShot: 7, reloadTime: 2.2, chainTargets: 3, automatic: true,
  },
};

export interface DefenseDef {
  id: DefenseId;
  name: string;
  description: string;
  color: string;
  cooldown: number;
  duration?: number;
  value?: number;
}

export const DEFENSES: Record<DefenseId, DefenseDef> = {
  energy_shield: {
    id: 'energy_shield', name: 'Bouclier énergétique', color: '#00f0ff',
    description: 'Bulle frontale qui absorbe 150 dégâts.', cooldown: 12, duration: 6, value: 150,
  },
  reactive_armor: {
    id: 'reactive_armor', name: 'Armure réactive', color: '#ff9d00',
    description: 'Passif : réduit tous les dégâts subis de 25 %.', cooldown: 0, value: 0.25,
  },
  phase_dodge: {
    id: 'phase_dodge', name: 'Esquive de phase', color: '#a855f7',
    description: 'Téléportation de 8 m, invulnérable pendant 0,5 s.', cooldown: 6, duration: 0.5, value: 8,
  },
  holo_wall: {
    id: 'holo_wall', name: 'Mur holographique', color: '#ff2bd6',
    description: 'Déploie un mur qui bloque tous les tirs pendant 5 s.', cooldown: 15, duration: 5,
  },
};

export interface MapDef {
  id: MapId;
  name: string;
  tagline: string;
  description: string;
  gravity: number;
  palette: [string, string];
}

export const MAPS: Record<MapId, MapDef> = {
  neo_tokyo: {
    id: 'neo_tokyo', name: 'Néo-Tokyo 2187', tagline: 'Toits sous la pluie',
    description: 'Toits d’une mégalopole nocturne. Passerelles entre les tours, enseignes néon. Chute = mort.',
    gravity: -20, palette: ['#ff2bd6', '#00f0ff'],
  },
  kepler_station: {
    id: 'kepler_station', name: 'Station Orbitale Kepler', tagline: 'Gravité réduite',
    description: 'Couloirs étroits, baies vitrées sur une géante gazeuse, sas de décompression piégés.',
    gravity: -8, palette: ['#7cc4ff', '#ffffff'],
  },
  silica_desert: {
    id: 'silica_desert', name: 'Désert de Silice', tagline: 'Mars, verre rouge',
    description: 'Ruines d’une colonie martienne sur un désert de verre. Tempêtes de sable régulières.',
    gravity: -12, palette: ['#ff5a1f', '#ffc46b'],
  },
  the_core: {
    id: 'the_core', name: 'Le Noyau', tagline: 'Cœur de réacteur',
    description: 'Plateformes mobiles autour d’un cœur d’énergie. Les coulées de plasma changent toutes les 60 s.',
    gravity: -18, palette: ['#b6ff00', '#ff9d00'],
  },
};

export interface ModeDef {
  id: ModeId;
  name: string;
  description: string;
  teams: boolean;
  scoreLimit: number;
  respawn: boolean;
}

export const MODES: Record<ModeId, ModeDef> = {
  deathmatch: { id: 'deathmatch', name: 'Deathmatch', description: 'Chacun pour soi. Premier à 25 éliminations.', teams: false, scoreLimit: 25, respawn: true },
  team_deathmatch: { id: 'team_deathmatch', name: 'Team Deathmatch', description: 'Rouge contre Cyan. Première équipe à 50 éliminations.', teams: true, scoreLimit: 50, respawn: true },
  core_capture: { id: 'core_capture', name: 'Capture de Noyau', description: 'Volez le noyau adverse et ramenez-le. 3 captures pour gagner.', teams: true, scoreLimit: 3, respawn: true },
  control_zone: { id: 'control_zone', name: 'Zone de Contrôle', description: '3 zones à tenir. Points par seconde de contrôle. 500 pts pour gagner.', teams: true, scoreLimit: 500, respawn: true },
  last_survivor: { id: 'last_survivor', name: 'Dernier Survivant', description: 'Une seule vie. La zone rétrécit. Le dernier debout gagne.', teams: false, scoreLimit: 1, respawn: false },
};

export const TEAM_COLORS = { red: '#ff3355', cyan: '#00f0ff' } as const;
