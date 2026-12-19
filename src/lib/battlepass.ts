/**
 * PASS DE COMBAT — Saison 1 « Néon Éternel »
 *
 * Le palier dépend uniquement de l'XP totale du joueur (profil) : chaque partie
 * en ligne fait progresser le pass. 50 paliers, une récompense par palier.
 * Ce fichier est la source unique des cosmétiques : le SQL (table
 * battlepass_rewards) est généré à partir de lui (scripts/battlepass-sql.ts).
 */

export const SEASON = { id: 1, name: 'Néon Éternel', tagline: 'Saison 1 · 2187' };
export const XP_PER_TIER = 600;
export const MAX_TIER = 50;

export type CosmeticKind = 'armor' | 'weapon' | 'trail' | 'title' | 'banner';
export type Rarity = 'common' | 'rare' | 'epic' | 'legendary' | 'mythic';

export interface ArmorSkin {
  plate: string;        // plaques d'armure
  under: string;        // combinaison sous l'armure
  glow?: string;        // couleur néon (sinon couleur de classe / d'équipe)
  metal: number;
  rough: number;
  anim?: 'hue' | 'pulse';
}
export interface WeaponSkin {
  body: string;
  metal: number;
  rough: number;
  pattern?: 'stripes' | 'camo' | 'damascus' | 'carbon' | 'hex' | 'circuit';
  pattern2?: string;    // seconde couleur du motif
  glow?: string;        // remplace la couleur néon de l'arme
  anim?: 'hue' | 'pulse';
}
export interface TrailSkin { color: string; color2?: string; rainbow?: boolean }

export interface Cosmetic {
  id: string;
  kind: CosmeticKind;
  name: string;
  rarity: Rarity;
  tier: number;          // 0 = disponible d'office
  armor?: ArmorSkin;
  weapon?: WeaponSkin;
  trail?: TrailSkin;
  title?: string;
  banner?: string;      // dégradé CSS
}

export const RARITY: Record<Rarity, { label: string; color: string }> = {
  common: { label: 'Commun', color: '#94a3b8' },
  rare: { label: 'Rare', color: '#38bdf8' },
  epic: { label: 'Épique', color: '#a855f7' },
  legendary: { label: 'Légendaire', color: '#ff9d00' },
  mythic: { label: 'Mythique', color: '#ff2bd6' },
};

export const KIND_LABEL: Record<CosmeticKind, string> = {
  armor: 'Armure', weapon: 'Skin d’arme', trail: 'Traînée de tir', title: 'Titre', banner: 'Bannière',
};

const c = (x: Cosmetic) => x;

/** Objets de base, possédés par tous. */
export const DEFAULTS: Record<CosmeticKind, Cosmetic> = {
  armor: c({ id: 'armor_std', kind: 'armor', name: 'Exo standard', rarity: 'common', tier: 0, armor: { plate: '#2a3048', under: '#0d1019', metal: 0.7, rough: 0.38 } }),
  weapon: c({ id: 'wpn_std', kind: 'weapon', name: 'Alliage militaire', rarity: 'common', tier: 0, weapon: { body: '#4a5275', metal: 0.6, rough: 0.35 } }),
  trail: c({ id: 'trail_std', kind: 'trail', name: 'Signature d’usine', rarity: 'common', tier: 0, trail: { color: '' } }),
  title: c({ id: 'title_std', kind: 'title', name: 'Recrue du Nexus', rarity: 'common', tier: 0, title: 'Recrue du Nexus' }),
  banner: c({ id: 'banner_std', kind: 'banner', name: 'Nuit d’encre', rarity: 'common', tier: 0, banner: 'linear-gradient(135deg,#0b1020,#1a1f33)' }),
};

/** Une récompense par palier, de 1 à 50. */
export const REWARDS: Cosmetic[] = [
  c({ id: 'banner_grid', kind: 'banner', name: 'Grille néon', rarity: 'common', tier: 1, banner: 'linear-gradient(135deg,#041824,#00f0ff33),repeating-linear-gradient(90deg,#00f0ff22 0 1px,transparent 1px 18px)' }),
  c({ id: 'wpn_brushed', kind: 'weapon', name: 'Acier brossé', rarity: 'common', tier: 2, weapon: { body: '#8d95a8', metal: 0.95, rough: 0.28, pattern: 'stripes', pattern2: '#6b7386' } }),
  c({ id: 'trail_amber', kind: 'trail', name: 'Traceur ambre', rarity: 'common', tier: 3, trail: { color: '#ffb020' } }),
  c({ id: 'title_roofrunner', kind: 'title', name: 'Coureur de toits', rarity: 'common', tier: 4, title: 'Coureur de toits' }),
  c({ id: 'armor_urban', kind: 'armor', name: 'Kevlar urbain', rarity: 'rare', tier: 5, armor: { plate: '#4b5340', under: '#1c1f18', metal: 0.25, rough: 0.7 } }),
  c({ id: 'wpn_nightcamo', kind: 'weapon', name: 'Camo nocturne', rarity: 'rare', tier: 6, weapon: { body: '#232838', metal: 0.3, rough: 0.6, pattern: 'camo', pattern2: '#3c4560' } }),
  c({ id: 'banner_acidrain', kind: 'banner', name: 'Pluie acide', rarity: 'rare', tier: 7, banner: 'linear-gradient(160deg,#0a1f0a,#b6ff0055),repeating-linear-gradient(100deg,#b6ff0022 0 2px,transparent 2px 14px)' }),
  c({ id: 'trail_emerald', kind: 'trail', name: 'Traceur émeraude', rarity: 'rare', tier: 8, trail: { color: '#10ff8a' } }),
  c({ id: 'title_keplerghost', kind: 'title', name: 'Fantôme de Kepler', rarity: 'rare', tier: 9, title: 'Fantôme de Kepler' }),
  c({ id: 'armor_chrome', kind: 'armor', name: 'Chrome liquide', rarity: 'epic', tier: 10, armor: { plate: '#d5dbe6', under: '#20242e', metal: 1, rough: 0.08 } }),
  c({ id: 'wpn_carbon', kind: 'weapon', name: 'Carbone forgé', rarity: 'rare', tier: 11, weapon: { body: '#16181d', metal: 0.4, rough: 0.35, pattern: 'carbon', pattern2: '#2b2f38' } }),
  c({ id: 'trail_violet', kind: 'trail', name: 'Plasma violet', rarity: 'rare', tier: 12, trail: { color: '#a855f7' } }),
  c({ id: 'banner_marsdawn', kind: 'banner', name: 'Aube martienne', rarity: 'rare', tier: 13, banner: 'linear-gradient(180deg,#3a0d05,#ff5a1f 60%,#ffc46b)' }),
  c({ id: 'title_corebreaker', kind: 'title', name: 'Briseur de noyau', rarity: 'rare', tier: 14, title: 'Briseur de noyau' }),
  c({ id: 'armor_samurai', kind: 'armor', name: 'Samouraï écarlate', rarity: 'epic', tier: 15, armor: { plate: '#8e1020', under: '#140608', glow: '#ffcc66', metal: 0.55, rough: 0.25 } }),
  c({ id: 'wpn_damascus', kind: 'weapon', name: 'Damas néon', rarity: 'epic', tier: 16, weapon: { body: '#3a3f4a', metal: 0.95, rough: 0.2, pattern: 'damascus', pattern2: '#9aa3b5', glow: '#00f0ff' } }),
  c({ id: 'trail_helix', kind: 'trail', name: 'Double hélice', rarity: 'epic', tier: 17, trail: { color: '#00f0ff', color2: '#ff2bd6' } }),
  c({ id: 'banner_synthwave', kind: 'banner', name: 'Coucher synthwave', rarity: 'epic', tier: 18, banner: 'linear-gradient(180deg,#120024,#ff2bd6 55%,#ff9d00 56%,#2a0040)' }),
  c({ id: 'title_bounty', kind: 'title', name: 'Chasseur de primes', rarity: 'epic', tier: 19, title: 'Chasseur de primes' }),
  c({ id: 'armor_arctic', kind: 'armor', name: 'Opérateur arctique', rarity: 'epic', tier: 20, armor: { plate: '#e8edf2', under: '#7d8796', glow: '#7cc4ff', metal: 0.2, rough: 0.55 } }),
  c({ id: 'wpn_rosegold', kind: 'weapon', name: 'Or rose', rarity: 'epic', tier: 21, weapon: { body: '#e8a48c', metal: 1, rough: 0.18 } }),
  c({ id: 'trail_solar', kind: 'trail', name: 'Éruption solaire', rarity: 'epic', tier: 22, trail: { color: '#ff5a1f', color2: '#ffe066' } }),
  c({ id: 'banner_orbit', kind: 'banner', name: 'Orbite basse', rarity: 'epic', tier: 23, banner: 'radial-gradient(circle at 70% 120%,#7cc4ff 0 30%,#1b3a6b 31%,#050814 60%)' }),
  c({ id: 'title_untouchable', kind: 'title', name: 'Intouchable', rarity: 'epic', tier: 24, title: 'Intouchable' }),
  c({ id: 'armor_venom', kind: 'armor', name: 'Venin toxique', rarity: 'legendary', tier: 25, armor: { plate: '#1d2a12', under: '#0a0f06', glow: '#b6ff00', metal: 0.6, rough: 0.3, anim: 'pulse' } }),
  c({ id: 'wpn_hex', kind: 'weapon', name: 'Ruche hexagonale', rarity: 'epic', tier: 26, weapon: { body: '#1f2430', metal: 0.7, rough: 0.3, pattern: 'hex', pattern2: '#ff9d00', glow: '#ff9d00' } }),
  c({ id: 'trail_ice', kind: 'trail', name: 'Givre cryogénique', rarity: 'epic', tier: 27, trail: { color: '#bdf4ff', color2: '#3b82f6' } }),
  c({ id: 'banner_tokyo', kind: 'banner', name: 'Néo-Tokyo by night', rarity: 'epic', tier: 28, banner: 'linear-gradient(180deg,#05010d 40%,#2a0b3f),repeating-linear-gradient(90deg,#ff2bd633 0 3px,transparent 3px 22px,#00f0ff33 22px 25px,transparent 25px 41px)' }),
  c({ id: 'title_sandstorm', kind: 'title', name: 'Œil de la tempête', rarity: 'epic', tier: 29, title: 'Œil de la tempête' }),
  c({ id: 'armor_goldtitan', kind: 'armor', name: 'Garde dorée', rarity: 'legendary', tier: 30, armor: { plate: '#c9a227', under: '#2a2112', glow: '#fff2b0', metal: 1, rough: 0.16 } }),
  c({ id: 'wpn_circuit', kind: 'weapon', name: 'Circuit vivant', rarity: 'legendary', tier: 31, weapon: { body: '#0c1418', metal: 0.5, rough: 0.3, pattern: 'circuit', pattern2: '#00ffb3', glow: '#00ffb3', anim: 'pulse' } }),
  c({ id: 'trail_blood', kind: 'trail', name: 'Lune de sang', rarity: 'legendary', tier: 32, trail: { color: '#ff1133', color2: '#550011' } }),
  c({ id: 'banner_reactor', kind: 'banner', name: 'Cœur du réacteur', rarity: 'legendary', tier: 33, banner: 'radial-gradient(circle at 50% 50%,#fff3c4 0 6%,#ff9d00 14%,#ff2bd6 30%,#1a0510 62%)' }),
  c({ id: 'title_apex', kind: 'title', name: 'Prédateur alpha', rarity: 'legendary', tier: 34, title: 'Prédateur alpha' }),
  c({ id: 'armor_void', kind: 'armor', name: 'Marcheur du vide', rarity: 'legendary', tier: 35, armor: { plate: '#07070b', under: '#000000', glow: '#7c5cff', metal: 0.9, rough: 0.12, anim: 'pulse' } }),
  c({ id: 'wpn_obsidian', kind: 'weapon', name: 'Obsidienne', rarity: 'legendary', tier: 36, weapon: { body: '#0a0a10', metal: 0.85, rough: 0.06, glow: '#ff2bd6' } }),
  c({ id: 'trail_aurora', kind: 'trail', name: 'Aurore boréale', rarity: 'legendary', tier: 37, trail: { color: '#34ffb0', color2: '#7c5cff' } }),
  c({ id: 'banner_glitch', kind: 'banner', name: 'Glitch', rarity: 'legendary', tier: 38, banner: 'linear-gradient(90deg,#ff2bd6 0 8%,#05060d 8% 40%,#00f0ff 40% 43%,#05060d 43% 77%,#b6ff00 77% 79%,#05060d 79%)' }),
  c({ id: 'title_ghostprotocol', kind: 'title', name: 'Protocole fantôme', rarity: 'legendary', tier: 39, title: 'Protocole fantôme' }),
  c({ id: 'armor_neonronin', kind: 'armor', name: 'Rōnin néon', rarity: 'legendary', tier: 40, armor: { plate: '#151826', under: '#05060d', glow: '#ff2bd6', metal: 0.75, rough: 0.2, anim: 'hue' } }),
  c({ id: 'wpn_plasmaglass', kind: 'weapon', name: 'Verre de plasma', rarity: 'legendary', tier: 41, weapon: { body: '#8fe9ff', metal: 0.1, rough: 0.05, glow: '#ffffff' } }),
  c({ id: 'trail_thunder', kind: 'trail', name: 'Foudre noire', rarity: 'legendary', tier: 42, trail: { color: '#f0f4ff', color2: '#2a0a5a' } }),
  c({ id: 'banner_kepler', kind: 'banner', name: 'Baie de Kepler', rarity: 'legendary', tier: 43, banner: 'radial-gradient(ellipse at 30% 110%,#ffd9a0 0 18%,#c76b3a 30%,#1b0f2a 55%,#02030a 80%)' }),
  c({ id: 'title_warlord', kind: 'title', name: 'Seigneur de guerre', rarity: 'legendary', tier: 44, title: 'Seigneur de guerre' }),
  c({ id: 'armor_prism', kind: 'armor', name: 'Prisme quantique', rarity: 'mythic', tier: 45, armor: { plate: '#dfe6ff', under: '#1a1f33', metal: 1, rough: 0.05, anim: 'hue' } }),
  c({ id: 'wpn_singularity', kind: 'weapon', name: 'Singularité', rarity: 'mythic', tier: 46, weapon: { body: '#020205', metal: 1, rough: 0.02, pattern: 'circuit', pattern2: '#ff2bd6', anim: 'hue' } }),
  c({ id: 'trail_prism', kind: 'trail', name: 'Prisme', rarity: 'mythic', tier: 47, trail: { color: '#ffffff', rainbow: true } }),
  c({ id: 'banner_horizon', kind: 'banner', name: 'Horizon des événements', rarity: 'mythic', tier: 48, banner: 'radial-gradient(circle at 50% 50%,#000 0 18%,#ff9d00 20%,#ff2bd6 26%,#3b0a5a 40%,#02020a 70%)' }),
  c({ id: 'title_legend', kind: 'title', name: 'Légende du Nexus', rarity: 'mythic', tier: 49, title: 'Légende du Nexus' }),
  c({ id: 'armor_nexus', kind: 'armor', name: 'Avatar du Nexus', rarity: 'mythic', tier: 50, armor: { plate: '#0b0d18', under: '#000000', glow: '#00f0ff', metal: 1, rough: 0.1, anim: 'hue' } }),
];

export const ALL_COSMETICS: Cosmetic[] = [...Object.values(DEFAULTS), ...REWARDS];
const BY_ID = new Map(ALL_COSMETICS.map((x) => [x.id, x]));

export function cosmetic(id: string | undefined | null, kind: CosmeticKind): Cosmetic {
  const x = id ? BY_ID.get(id) : undefined;
  return x && x.kind === kind ? x : DEFAULTS[kind];
}

/** Objets équipés (identifiants). Transmis aux autres joueurs dans le salon. */
export type Equipped = Partial<Record<CosmeticKind, string>>;

/** Palier atteint (1 à 50) pour une XP totale. */
export function tierFromXp(xp: number) {
  return Math.min(MAX_TIER, 1 + Math.floor(Math.max(0, xp) / XP_PER_TIER));
}
export function tierProgress(xp: number) {
  const tier = tierFromXp(xp);
  if (tier >= MAX_TIER) return { tier, into: XP_PER_TIER, need: XP_PER_TIER, ratio: 1 };
  const into = Math.max(0, xp) - (tier - 1) * XP_PER_TIER;
  return { tier, into, need: XP_PER_TIER, ratio: into / XP_PER_TIER };
}
export const isUnlocked = (x: Cosmetic, tier: number) => x.tier <= tier;

/** Ne garde que des objets existants et débloqués. */
export function sanitizeEquipped(eq: Equipped | null | undefined, tier = MAX_TIER): Equipped {
  const out: Equipped = {};
  (Object.keys(DEFAULTS) as CosmeticKind[]).forEach((k) => {
    const x = cosmetic(eq?.[k], k);
    if (x.tier <= tier && x.id !== DEFAULTS[k].id) out[k] = x.id;
  });
  return out;
}

/** Équipement aléatoire pour les bots (variété visuelle). */
export function randomEquipped(seed: number): Equipped {
  const pick = (kind: CosmeticKind, j: number) => {
    const pool = ALL_COSMETICS.filter((x) => x.kind === kind);
    const v = Math.abs(Math.sin(seed * 91.7 + j * 13.3) * 43758.5453) % 1;
    return pool[Math.floor(v * pool.length)].id;
  };
  return { armor: pick('armor', 1), weapon: pick('weapon', 2), trail: pick('trail', 3), title: pick('title', 4) };
}

/** Couleur des traînées de tir (null = couleur de l'arme). `t` sert aux effets animés. */
export function trailColor(eq: Equipped | undefined, t = 0): string | null {
  const tr = cosmetic(eq?.trail, 'trail').trail!;
  if (tr.rainbow) return `hsl(${Math.floor((t * 120) % 360)},100%,62%)`;
  if (!tr.color) return null;
  if (tr.color2 && Math.floor(t * 12) % 2 === 1) return tr.color2;
  return tr.color;
}
