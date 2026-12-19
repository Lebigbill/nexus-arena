// =====================================================================
//  NEXUS ARENA — Données de gameplay (source unique de vérité)
// =====================================================================

export type ClassId = 'spectre' | 'titan' | 'technomancer' | 'voltigeur';
export type WeaponId = 'plasma' | 'railgun' | 'fusion_blade' | 'pulse_launcher' | 'arc_cannon'
  | 'scatter_gun' | 'flux_smg' | 'burst_rifle' | 'disc_launcher' | 'ion_pistol';
export type DefenseId = 'energy_shield' | 'reactive_armor' | 'phase_dodge' | 'holo_wall'
  | 'nano_regen' | 'overshield' | 'deflector' | 'kinetic_dampers';
export type MapId = 'neo_tokyo' | 'kepler_station' | 'silica_desert' | 'the_core'
  | 'europa_gardens' | 'abyssal_station' | 'orbital_shipyard' | 'arctic_fortress';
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
  /** Emplacement de l'arme dans un équipement personnalisé. */
  slot: 'primary' | 'secondary';
  /** Plombs par tir (fusil à dispersion). */
  pellets?: number;
  /** Tirs par rafale et intervalle entre deux tirs d'une rafale (s). */
  burst?: number;
  burstInterval?: number;
  /** Rebonds sur le décor (lance-disques). */
  bounces?: number;
  /** Multiplicateurs appliqués par les accessoires et modules. */
  spreadMul?: number;
  recoilMul?: number;
}

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  plasma: {
    id: 'plasma', name: 'Fusil à plasma', type: 'Automatique', color: '#00f0ff',
    description: 'Polyvalent et fiable. Tir automatique de bolts de plasma.',
    damage: 14, fireRate: 9, range: 60, magazine: 36, reloadTime: 1.8, projectileSpeed: 120, automatic: true, slot: 'primary',
  },
  railgun: {
    id: 'railgun', name: 'Railgun', type: 'Sniper', color: '#ffffff',
    description: 'Tir chargé magnétique. Dégâts massifs, traverse les boucliers.',
    damage: 110, fireRate: 0.7, range: 250, magazine: 4, reloadTime: 2.6, chargeTime: 0.8, ignoresShield: true, automatic: false, slot: 'primary',
  },
  fusion_blade: {
    id: 'fusion_blade', name: 'Lame à fusion', type: 'Corps à corps', color: '#ff2bd6',
    description: 'Lame thermique. Attaque en fente qui propulse vers l’avant.',
    damage: 85, fireRate: 1.4, range: 3.5, magazine: 0, heatPerShot: 0, reloadTime: 0, automatic: false, slot: 'secondary',
  },
  pulse_launcher: {
    id: 'pulse_launcher', name: 'Lanceur à impulsions', type: 'Explosif', color: '#ff9d00',
    description: 'Projectiles à impulsion qui explosent en zone.',
    damage: 70, fireRate: 1.2, range: 80, magazine: 6, reloadTime: 2.4, projectileSpeed: 45, splashRadius: 4.5, automatic: false, slot: 'secondary',
  },
  arc_cannon: {
    id: 'arc_cannon', name: 'Canon à arc', type: 'Courte portée', color: '#7c5cff',
    description: 'Arc électrique qui rebondit sur 3 ennemis proches. Surchauffe.',
    damage: 22, fireRate: 6, range: 14, magazine: 0, heatPerShot: 7, reloadTime: 2.2, chainTargets: 3, automatic: true, slot: 'primary',
  },
  scatter_gun: {
    id: 'scatter_gun', name: 'Fusil à dispersion', type: 'Pompe', color: '#ffd23f',
    description: 'Gerbe de 9 éclats de plasma. Dévastateur au contact, inutile au loin.',
    damage: 11, fireRate: 1.1, range: 22, magazine: 6, reloadTime: 2.3, pellets: 9, automatic: false, slot: 'primary',
  },
  flux_smg: {
    id: 'flux_smg', name: 'Mitraillette à flux', type: 'Mitraillette', color: '#5dffb0',
    description: 'Cadence extrême, faible recul. Idéale en mouvement à courte portée.',
    damage: 9, fireRate: 14, range: 35, magazine: 45, reloadTime: 1.5, projectileSpeed: 150, automatic: true, slot: 'primary',
  },
  burst_rifle: {
    id: 'burst_rifle', name: 'Fusil à rafales', type: 'Précision', color: '#ff6b3d',
    description: 'Rafales de 3 tirs instantanés. Précis à moyenne et longue portée.',
    damage: 19, fireRate: 2.4, range: 110, magazine: 24, reloadTime: 2.0, burst: 3, burstInterval: 0.07, automatic: false, slot: 'primary',
  },
  disc_launcher: {
    id: 'disc_launcher', name: 'Lance-disques', type: 'Ricochet', color: '#ff4fa3',
    description: 'Disques tranchants qui rebondissent 2 fois sur les murs. Touchez derrière les couvertures.',
    damage: 48, fireRate: 1.6, range: 70, magazine: 5, reloadTime: 2.2, projectileSpeed: 55, bounces: 2, automatic: false, slot: 'primary',
  },
  ion_pistol: {
    id: 'ion_pistol', name: 'Pistolet ionique', type: 'Arme de poing', color: '#9fe8ff',
    description: 'Arme de poing semi-automatique fiable. Tirs à la tête redoutables.',
    damage: 26, fireRate: 4, range: 60, magazine: 12, reloadTime: 1.2, automatic: false, slot: 'secondary',
  },
};

export const PRIMARY_WEAPONS = (Object.values(WEAPONS) as WeaponDef[]).filter((w) => w.slot === 'primary').map((w) => w.id);
export const SECONDARY_WEAPONS = (Object.values(WEAPONS) as WeaponDef[]).filter((w) => w.slot === 'secondary').map((w) => w.id);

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
  nano_regen: {
    id: 'nano_regen', name: 'Nano-réparation', color: '#5dff8a',
    description: 'Des nanorobots réparent 70 PV en 3 s.', cooldown: 18, duration: 3, value: 70,
  },
  overshield: {
    id: 'overshield', name: 'Surcharge de bouclier', color: '#4fa8ff',
    description: 'Recharge le bouclier et ajoute 50 points de surcharge pendant 6 s.', cooldown: 20, duration: 6, value: 50,
  },
  deflector: {
    id: 'deflector', name: 'Champ déflecteur', color: '#ffd23f',
    description: 'Pendant 3 s, détruit les projectiles ennemis proches et divise les autres dégâts par deux.', cooldown: 16, duration: 3, value: 0.5,
  },
  kinetic_dampers: {
    id: 'kinetic_dampers', name: 'Amortisseurs cinétiques', color: '#c0c6d4',
    description: 'Passif : −50 % de dégâts d\'explosion et de capacité, recul des explosions réduit de 60 %.', cooldown: 0, value: 0.5,
  },
};

// ---------------------------------------------------------------- équipements personnalisés

export type ModuleId = 'quick_hands' | 'servos' | 'plating' | 'capacitor' | 'fast_regen' | 'overclock' | 'scavenger' | 'steady';
export interface ModuleDef { id: ModuleId; name: string; description: string }
/** Modules : améliorations passives, 2 par équipement. */
export const MODULES: Record<ModuleId, ModuleDef> = {
  quick_hands: { id: 'quick_hands', name: 'Mains agiles', description: 'Rechargement −30 %, changement d\'arme deux fois plus rapide.' },
  servos: { id: 'servos', name: 'Servo-moteurs', description: 'Vitesse de déplacement +8 %.' },
  plating: { id: 'plating', name: 'Blindage renforcé', description: '+20 PV maximum.' },
  capacitor: { id: 'capacitor', name: 'Condensateur', description: '+25 de bouclier maximum.' },
  fast_regen: { id: 'fast_regen', name: 'Régénération rapide', description: 'Le bouclier se recharge après 2 s au lieu de 4.' },
  overclock: { id: 'overclock', name: 'Surcadençage', description: 'Recharge de la capacité et de la défense −25 %.' },
  scavenger: { id: 'scavenger', name: 'Récupérateur', description: 'Chaque élimination remplit le chargeur et ajoute un chargeur en réserve.' },
  steady: { id: 'steady', name: 'Visée stable', description: 'Dispersion et recul −30 %.' },
};

export type AttachmentId = 'long_barrel' | 'ext_mag' | 'overclock_coils' | 'dense_cells' | 'gyro_stock' | 'speed_loader';
export interface AttachmentDef {
  id: AttachmentId; name: string; description: string;
  /** L'accessoire peut-il se monter sur cette arme ? */
  fits: (w: WeaponDef) => boolean;
  apply: (w: WeaponDef) => void;
}
const isBlade = (w: WeaponDef) => w.id === 'fusion_blade';
/** Accessoires d'arme : 2 par arme au maximum. */
export const ATTACHMENTS: Record<AttachmentId, AttachmentDef> = {
  long_barrel: {
    id: 'long_barrel', name: 'Canon allongé', description: 'Portée +30 %, projectiles +25 % plus rapides, dispersion −15 %.',
    fits: (w) => !isBlade(w),
    apply: (w) => { w.range *= 1.3; if (w.projectileSpeed) w.projectileSpeed *= 1.25; w.spreadMul = (w.spreadMul ?? 1) * 0.85; },
  },
  ext_mag: {
    id: 'ext_mag', name: 'Chargeur étendu', description: 'Chargeur +50 % (ou surchauffe −30 %).',
    fits: (w) => w.magazine > 0 || !!w.heatPerShot,
    apply: (w) => { if (w.magazine > 0) w.magazine = Math.round(w.magazine * 1.5); if (w.heatPerShot) w.heatPerShot *= 0.7; },
  },
  overclock_coils: {
    id: 'overclock_coils', name: 'Bobines surcadencées', description: 'Cadence +15 %, dispersion +15 %.',
    fits: () => true,
    apply: (w) => { w.fireRate *= 1.15; w.spreadMul = (w.spreadMul ?? 1) * 1.15; },
  },
  dense_cells: {
    id: 'dense_cells', name: 'Cellules denses', description: 'Dégâts +12 %, cadence −10 %.',
    fits: () => true,
    apply: (w) => { w.damage *= 1.12; w.fireRate *= 0.9; },
  },
  gyro_stock: {
    id: 'gyro_stock', name: 'Crosse gyroscopique', description: 'Dispersion −30 %, recul −40 %.',
    fits: (w) => !isBlade(w),
    apply: (w) => { w.spreadMul = (w.spreadMul ?? 1) * 0.7; w.recoilMul = (w.recoilMul ?? 1) * 0.6; },
  },
  speed_loader: {
    id: 'speed_loader', name: 'Chargeur rapide', description: 'Rechargement et refroidissement −30 %.',
    fits: (w) => w.reloadTime > 0,
    apply: (w) => { w.reloadTime *= 0.7; },
  },
};

/** Équipement personnalisé (« classe d'arme »). */
export interface CustomLoadout {
  name: string;
  classId: ClassId;
  primary: WeaponId;
  secondary: WeaponId;
  primaryAtt: AttachmentId[];
  secondaryAtt: AttachmentId[];
  defenseId: DefenseId;
  modules: ModuleId[];
}

export const MAX_ATTACHMENTS = 2;
export const MAX_MODULES = 2;

/** Statistiques finales d'une arme avec ses accessoires et les modules du pilote. */
export function buildWeaponDef(id: WeaponId, attachments: AttachmentId[] = [], modules: ModuleId[] = []): WeaponDef {
  const w: WeaponDef = { ...WEAPONS[id] };
  for (const a of attachments.slice(0, MAX_ATTACHMENTS)) {
    const def = ATTACHMENTS[a];
    if (def && def.fits(WEAPONS[id])) def.apply(w);
  }
  if (modules.includes('quick_hands')) w.reloadTime *= 0.7;
  if (modules.includes('steady')) { w.spreadMul = (w.spreadMul ?? 1) * 0.7; w.recoilMul = (w.recoilMul ?? 1) * 0.7; }
  return w;
}

/** Corrige un équipement venu du stockage ou du réseau (identifiants inconnus, doublons, slots). */
export function sanitizeLoadout(l: Partial<CustomLoadout> | null | undefined, fallbackName = 'Équipement'): CustomLoadout {
  const okW = (id: unknown, slot: 'primary' | 'secondary', d: WeaponId) =>
    typeof id === 'string' && id in WEAPONS && WEAPONS[id as WeaponId].slot === slot ? (id as WeaponId) : d;
  const primary = okW(l?.primary, 'primary', 'plasma');
  const secondary = okW(l?.secondary, 'secondary', 'ion_pistol');
  const att = (list: unknown, w: WeaponId) => [...new Set(Array.isArray(list) ? list : [])]
    .filter((a): a is AttachmentId => typeof a === 'string' && a in ATTACHMENTS && ATTACHMENTS[a as AttachmentId].fits(WEAPONS[w]))
    .slice(0, MAX_ATTACHMENTS);
  return {
    name: typeof l?.name === 'string' && l.name.trim() ? l.name.slice(0, 20) : fallbackName,
    classId: l?.classId && l.classId in CLASSES ? l.classId : 'voltigeur',
    primary, secondary,
    primaryAtt: att(l?.primaryAtt, primary),
    secondaryAtt: att(l?.secondaryAtt, secondary),
    defenseId: l?.defenseId && l.defenseId in DEFENSES ? l.defenseId : 'energy_shield',
    modules: [...new Set(Array.isArray(l?.modules) ? l!.modules : [])].filter((m): m is ModuleId => typeof m === 'string' && m in MODULES).slice(0, MAX_MODULES),
  };
}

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
  europa_gardens: {
    id: 'europa_gardens', name: 'Serres d’Europa', tagline: 'Jungle sous dôme',
    description: 'Serres hydroponiques sous un dôme de verre, sur la glace d’Europa. Des geysers propulsent les pilotes dans les airs.',
    gravity: -11, palette: ['#5dff8a', '#9fe8ff'],
  },
  abyssal_station: {
    id: 'abyssal_station', name: 'Station Abyssale', tagline: '11 000 m sous la mer',
    description: 'Base au fond de la fosse océanique. Tunnels vitrés, bassins électrifiés au cœur de la station.',
    gravity: -20, palette: ['#1fb6ff', '#00ffd5'],
  },
  orbital_shipyard: {
    id: 'orbital_shipyard', name: 'Chantier Orbital', tagline: 'Gravité faible, vide spatial',
    description: 'Coques de croiseurs en construction et grues géantes. Une chute dans le vide est mortelle.',
    gravity: -7, palette: ['#ffb347', '#7cc4ff'],
  },
  arctic_fortress: {
    id: 'arctic_fortress', name: 'Forteresse Arctique', tagline: 'Blizzard polaire',
    description: 'Bunkers et radars enfouis dans la banquise. Des blizzards réguliers effacent la visibilité.',
    gravity: -20, palette: ['#e6f6ff', '#4fa8ff'],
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
