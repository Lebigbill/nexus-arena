# NEXUS ARENA — 2187

Jeu de combat en arène multijoueur 3D dans le navigateur.
Next.js 14 (App Router) · TypeScript · React Three Fiber · Rapier · Supabase (Auth, Postgres, Realtime) · Zustand · Tailwind.

## Démarrage local

```bash
npm install
cp .env.example .env.local   # puis renseigner les 2 variables
npm run dev                  # http://localhost:3000
```

## Configuration Supabase

1. Créez un projet sur https://supabase.com.
2. **SQL Editor → New query** : collez `supabase/schema.sql` puis **Run**.
3. **Project Settings → API** : copiez `Project URL` et la clé `anon public` dans `.env.local`.
4. **Authentication → URL Configuration** : ajoutez `http://localhost:3000` (et plus tard votre URL Vercel) dans *Site URL* / *Redirect URLs*.
5. (Optionnel, en dev) **Authentication → Providers → Email** : désactivez *Confirm email* pour tester plus vite.
6. La table `lobbies` est ajoutée automatiquement à la publication `supabase_realtime` par le script (liste des parties en direct).

## Structure

```
supabase/schema.sql          Tables, fonctions, triggers, vues de classement, RLS
src/app/                     Pages : / · /auth · /play · /arsenal · /profile · /leaderboard · /options
src/components/three/        Scènes 3D (fond d'accueil, personnages low-poly, aperçu Arsenal)
src/components/ui/           Composants d'interface néon
src/game/                    Moteur : input.ts (clavier/souris), Player.tsx (contrôleur FPS Rapier), maps/, textures procédurales
src/game/combat/             Noyau de combat sans React : entités, dégâts, armes, projectiles, capacités, effets
src/game/Bot.tsx, ai/         Bots d'entraînement (perception, navigation par graphe, combat)
src/components/game/         Canvas de jeu (physique + post-process) et HUD
src/lib/game/config.ts       Données de gameplay : classes, armes, défenses, maps, modes
src/lib/progression.ts       Courbe d'XP, niveaux, rangs (identique au SQL)
src/lib/supabase/            Client navigateur + types
src/store/                   Zustand : auth, équipement, options (persistés)
```

## Avancement

- [x] Étape 1 — Structure, SQL Supabase, auth, pages d'interface
- [x] Étape 2 — Moteur 3D FPS, physique, première map (Néo-Tokyo, mode entraînement : `/game`)
- [x] Étape 3 — Classes, armes, défenses, bots d'entraînement (`/game?bots=4&difficulty=normal`)
- [x] Étape 4 — Multijoueur temps réel + lobby (`/room?code=XXXXXX`, ou `&local=1` pour le mode multi-onglets)
- [x] Étape 5 — 4 maps et 5 modes (aussi jouables en entraînement : `/game?map=the_core&mode=control_zone&bots=5`)
- [x] Étape 6 — Stats, progression, classement (XP en fin de partie en ligne, profil, top 100)
- [x] Étape 7 — Sons et musique procéduraux, annonces, résolution adaptative, déploiement Vercel

## Déploiement sur Vercel (pas à pas)

Prérequis : un compte [GitHub](https://github.com), un compte [Vercel](https://vercel.com) (connexion avec GitHub conseillée) et le projet Supabase configuré (section précédente, `supabase/schema.sql` exécuté).

### 1. Pousser le code sur GitHub

1. Sur github.com : **New repository** → nom `nexus-arena` → *Private* ou *Public* → **ne cochez pas** « Add a README » → **Create repository**.
2. Dans le dossier du projet, sur votre machine :

```bash
git init
git add .
git commit -m "NEXUS ARENA"
git branch -M main
git remote add origin https://github.com/<votre-compte>/nexus-arena.git
git push -u origin main
```

Le `.gitignore` exclut déjà `node_modules`, `.next` et surtout `.env.local` : **vos clés ne partent pas sur GitHub**.

### 2. Importer le projet sur Vercel

1. Sur vercel.com : **Add New… → Project**.
2. Dans *Import Git Repository*, autorisez l'accès à GitHub si demandé, puis cliquez **Import** à côté de `nexus-arena`.
3. Vercel détecte **Next.js** automatiquement : laissez *Framework Preset*, *Root Directory* (`./`), *Build Command* (`next build`) et *Output Directory* par défaut.

### 3. Variables d'environnement

Toujours sur l'écran d'import, ouvrez **Environment Variables** et ajoutez (valeurs dans Supabase → *Project Settings → API*) :

| Nom | Valeur |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | `https://xxxx.supabase.co` (*Project URL*) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | la clé `anon` `public` |

Laissez les environnements *Production*, *Preview* et *Development* cochés. N'utilisez **jamais** la clé `service_role` côté client.

> Ces variables sont intégrées au moment du build (préfixe `NEXT_PUBLIC_`). Si vous les modifiez plus tard (*Settings → Environment Variables*), relancez un déploiement : *Deployments → ⋯ → Redeploy*.

### 4. Déployer

Cliquez **Deploy**. Le build prend 1 à 3 minutes ; à la fin, Vercel affiche l'URL de production, par exemple `https://nexus-arena-xxxx.vercel.app`.

### 5. Autoriser l'URL Vercel dans Supabase

Supabase → **Authentication → URL Configuration** :
- **Site URL** : `https://nexus-arena-xxxx.vercel.app`
- **Redirect URLs** : ajoutez `https://nexus-arena-xxxx.vercel.app/**` (et gardez `http://localhost:3000/**` pour le développement).

Sans cette étape, le lien de confirmation d'email renverrait vers `localhost`.

### 6. Vérifier

1. Ouvrez l'URL, créez un compte, confirmez l'email, connectez-vous.
2. **Jouer → Entraînement** : la partie se charge, le son démarre après le clic « Entrer dans l'arène ».
3. **Jouer → Créer une partie** dans un navigateur, puis **Rejoindre** depuis un autre (ou une fenêtre privée avec un second compte) : les deux joueurs se voient dans le salon, puis en jeu.
4. En fin de partie en ligne, l'écran affiche « ✓ Statistiques et XP enregistrées » ; le **Profil** et le **Classement** se mettent à jour.

### Ensuite

- **Mises à jour** : chaque `git push` sur `main` redéploie automatiquement la production ; chaque autre branche ou pull request obtient une URL de prévisualisation.
- **Nom de domaine** : *Settings → Domains → Add*, puis ajoutez aussi ce domaine dans les *Redirect URLs* de Supabase.
- **Dépannage** :

| Symptôme | Cause probable |
|---|---|
| Bandeau « Supabase non configuré » en ligne | variables absentes ou ajoutées après le build → *Redeploy* |
| Inscription impossible (« Database error saving new user »), profil introuvable | `supabase/schema.sql` non exécuté |
| Liste des parties qui ne se met pas à jour seule | table `lobbies` non activée dans *Database → Publications → supabase_realtime* |
| Joueurs qui « sautent » ou se déconnectent dans les salles pleines | quota Realtime du plan gratuit atteint (voir *Multijoueur → Quotas*) |
| « Enregistrement impossible : function submit_match_result … does not exist » | ancien schéma : relancez `supabase/schema.sql` |

## Pass de combat (Saison 1 « Néon Éternel »)

- **Progression** : le palier dépend de l'XP totale du profil (600 XP par palier, 50 paliers). Chaque partie en ligne fait donc avancer le pass ; l'écran de fin affiche le palier et l'objet débloqué.
- **55 cosmétiques** dont 50 récompenses, en 5 raretés (Commun → Mythique) :
  - armures (couleurs, métal, néon, effets animés) ;
  - skins d'armes à motifs générés en code (carbone, damas, camouflage, hexagones, circuits) ;
  - traînées de tir (couleur des projectiles, rayons et arcs, visible par tous) ;
  - titres et bannières.
- **Page `/pass`** : aperçu 3D pour essayer n'importe quel objet, même verrouillé, et bouton « Équiper ».
- **Côté serveur** : l'équipement est stocké dans `profiles.cosmetics`. Un trigger refuse tout objet inconnu ou non débloqué (table `battlepass_rewards`).
- **Source unique** : la liste des objets est dans `src/lib/battlepass.ts`. Après une modification, regénérez la section SQL avec `npx tsx scripts/battlepass-sql.ts`.

## Rendu et animation

- **Personnages articulés** : les mouvements suivent la vitesse réelle du personnage.
  - Foulée, flexion des genoux, roulis du bassin et rebond.
  - Pas chassés et marche arrière : les hanches suivent la direction du déplacement, le buste reste tourné vers la visée.
  - Poses en l'air, amorti à l'atterrissage, respiration à l'arrêt.
  - Les bras placent les deux mains sur l'arme ; recul au tir, arme baissée en sprint, buste et tête qui suivent la visée.
- **Vue subjective** : bras et mains gantés tiennent l'arme ; la main gauche va chercher la cellule pendant le rechargement. La caméra s'incline légèrement en pas chassé.
- **Réalisme** (qualité moyenne et élevée) :
  - reflets d'environnement générés pour chaque map ;
  - relief et rugosité calculés à partir des textures ;
  - occlusion ambiante (N8AO) ;
  - ombres plus fines et étalonnage filmique AgX : les sources très lumineuses virent au blanc en leur cœur, comme sur une photo, au lieu de rester saturées.
- **Matériaux PBR procéduraux** (`src/game/pbr.ts`) : béton (pores, fissures, flaques), tôle rivetée, grès stratifié, sable de verre ondulé et plaques antidérapantes. Chaque matériau a une carte de couleur, de relief et de rugosité, calculées en code et raccordables. Les textures sont projetées à l'échelle du monde, sans étirement. Elles font 1024 px en qualité élevée et 512 px sinon ; en qualité basse, pas de carte de relief.
- **Décor moins cubique** (`src/game/shapes.ts`) : arêtes chanfreinées partout ; roches et murs de ruine érodés ; rochers instanciés ; dunes en relief autour de l'arène du désert ; canalisations dans Kepler ; quilles sous les plateformes du Noyau ; corniches, pilastres et rambardes à Néo-Tokyo. Armes et personnages ont aussi des arêtes arrondies. Les collisions restent des boîtes, le gameplay ne change pas.
- **Ciels procéduraux** (`src/game/SkyDome.tsx`) : ciel martien poussiéreux avec soleil au halo bleuté, qui s'assombrit pendant les tempêtes ; ciel de nuit à Néo-Tokyo avec smog éclairé par la ville.
- **Tempête de sable** : grains ronds et flous emportés par le vent, nappes de poussière en volume qui défilent, sable qui file au ras du sol, soleil voilé et ciel assombri.
- **Ambiance** : éclaboussures de pluie sur les toits de Néo-Tokyo, poussière en suspension dans Kepler, braises qui montent dans le Noyau.
- **Façades réalistes** (`src/game/facade.ts`) : fenêtres calculées au mètre près (travées de 1,8 m, étages de 3,6 m), vitrage sombre et réfléchissant, allèges et meneaux, plateaux de bureaux allumés en lumière chaude ou froide, stores baissés. Au loin, les fenêtres se fondent sans moiré. Les tours lointaines ont un couronnement en retrait et un feu d'obstacle clignotant.
- **Armures** : peinture vernie avec usure et joints de panneaux, combinaison en tissu technique, visière à reflets irisés, torse sculpté. Les plaques sont galbées et épousent les membres (cuissards, jambières, avant-bras, biceps, abdominaux). Le casque a une arête frontale, des protège-oreilles et un protège-nuque. S'y ajoutent des épaulières à deux étages, un ceinturon à poches et des bottes coquées.
- **Armes sculptées** : les cinq armes ont une carcasse, une crosse et une poignée taillées dans une silhouette de profil. La lame à fusion a une vraie forme effilée, un tranchant lumineux et une garde. Avec la lame, le bras gauche libre ne pend plus devant la caméra.
- **Bonus** : cartouches en laiton et cuivre pour les munitions, trousse de soin laquée, sur un socle hexagonal métallique.
- **Particules** : les étincelles de tir sont des points ronds et flous.
- **Traces d'impact** : chaque tir qui touche le décor laisse une brûlure noire à contour irrégulier, orientée selon la surface. Son centre de métal chauffé passe de l'orange vif au rouge sombre en refroidissant. Les 96 dernières traces restent visibles (2 appels de rendu au total) ; rien ne s'affiche sur les joueurs ni sur les plateformes mobiles.
- **Éclairage au tir** : la bouche du canon émet un bref éclair de lumière qui éclaire le décor (plus fort au railgun). Désactivé en qualité basse.
- **Éclairage plus crédible** :
  - les liserés des plateformes sont des tubes lumineux fins qui passent par l'étalonnage ;
  - Néo-Tokyo : lumière ambiante neutre, éclairage public au sodium mêlé aux néons, ciel sans étoiles (pollution lumineuse), héliport en peinture blanche et jaune usée avec balises vertes encastrées ;
  - Kepler : plafonds en tôle avec rampes de néons blancs et couloirs de service en lumière chaude ;
  - Le Noyau : luminaires industriels encastrés dans la paroi (cadre métallique et diffuseur, quelques-uns faiblissent, témoins d'alerte rouges) ;
  - colonnes de lumière des bonus plus discrètes.
- **Cœur du réacteur** (Le Noyau) : plasma animé avec cellules de convection et assombrissement du bord, couronne lumineuse, trois cardans de confinement en métal avec bobines, décharges électriques entre le plasma et les anneaux, faisceaux d'énergie qui s'estompent.
- **Qualité élevée** : occlusion ambiante en pleine résolution, léger grain de film et légère aberration chromatique sur les bords.
- **Rampes et passerelles** : elles s'arrêtent au bord des plateformes au lieu de s'y enfoncer. Les plateformes mobiles du Noyau font des allers-retours dans leur quart de cercle et ne croisent plus les rampes.

## Sons, effets et performances

- **Audio 100 % procédural** (Web Audio, aucun fichier) : 36 effets synthétisés en code au premier lancement (~0,1 s, calculés par petits paquets pour ne pas bloquer une image), spatialisés en 3D pour les autres joueurs et les bots. Musique générée en temps réel, une ambiance par map (tempo, gamme, timbres), qui s'intensifie pendant les combats (percussions, arpèges, filtre). Volumes général / musique / effets dans **Options**, avec boutons d'écoute.
- **Annonces** : double, triple, quadra élimination, carnage ; séries de 5, 8, 12 et 20 éliminations sans mourir.
- **Résolution adaptative** : la résolution de rendu baisse automatiquement quand les FPS chutent et remonte ensuite, dans une plage fixée par la qualité choisie (basse 0,55–0,85 ; moyenne 0,75–1,25 ; élevée 1–2).
- **Déjà en place** : géométries instanciées (villes, débris, cristaux : un appel de rendu chacune), pools d'effets sans allocation par tir, ombres désactivées en qualité basse et limitées à 1024 px en moyenne, post-traitement (bloom, vignette) uniquement en moyenne/élevée, moteur physique et 3D chargés uniquement sur les pages de jeu.

### Dépendances et sécurité

Next.js est épinglé sur **14.2.35**, la dernière version corrigée de la branche 14 (mise à jour de sécurité de décembre 2025). `npm audit` signale encore des avis qui ne sont corrigés qu'à partir de Next 16 : ils concernent `next/image`, les réécritures d'URL, les Server Actions et l'hébergement hors Vercel, que ce projet n'utilise pas (toutes les pages sont statiques et rendues côté client). Passer à Next 16 implique React 19 et les versions majeures suivantes de React Three Fiber, drei et Rapier : c'est une migration à part entière.

## Multijoueur

Toute la synchronisation passe par **Supabase Realtime** (Vercel ne garde pas de WebSocket ouvert) :

| Canal | Contenu |
|---|---|
| `nexus:<CODE>` · presence | qui est dans la salle : pseudo, équipement, prêt, phase (salon / en jeu), réglages publiés par l'hôte |
| `nexus:<CODE>` · broadcast `tick` | état de chaque joueur à **20 Hz** (position, vitesse, visée, PV, bouclier, effets) + événements regroupés : tirs, touches, poussées, morts, déployables, bonus |
| `nexus:<CODE>` · broadcast `room` | chat, lancement, état du match (1 Hz), fin de partie, retour au salon |
| `nexus-ping:<CODE>:<id>` | mesure du ping (aller-retour acquitté par le serveur) |

- **Interpolation** : les joueurs distants sont affichés 100 ms dans le passé, entre deux états reçus (extrapolation courte si un paquet manque). Le décalage d'horloge entre machines est estimé automatiquement.
- **Tirs** : la machine du tireur détecte les touches et envoie un événement `hit` ; la victime applique les dégâts avec ses propres protections (bouclier, bulle, armure, invulnérabilité) puis annonce sa mort. Les autres rejouent le tir visuellement.
- **Hôte** : le joueur présent arrivé le plus tôt. Il compte les éliminations, décompte le chrono, détecte la fin (limite de score ou temps écoulé) et désigne le MVP. S'il part, le suivant reprend automatiquement (et la ligne `lobbies` est mise à jour via `claim_lobby_host`).
- **Reconnexion** : le canal se reconnecte seul ; un joueur qui recharge la page ou revient en cours de partie demande une synchronisation à l'hôte et retrouve son score et son équipe.
- **Mode local** : *Jouer → Salle locale* relie plusieurs onglets du même navigateur par `BroadcastChannel`, sans compte ni Supabase. Pratique pour tester.
- **Quotas** : 8 joueurs × 20 messages/s = 160 messages/s par salle. Le plan gratuit de Supabase limite le débit Realtime ; pour beaucoup de salles simultanées, passez au plan Pro ou baissez `TICK_HZ` dans `src/net/protocol.ts`.

## Progression et statistiques

À la fin d'une **partie en ligne**, chaque joueur connecté envoie sa propre ligne de résultat via la fonction SQL `submit_match_result` (une seule fois par partie). Le serveur recalcule l'XP, met à jour `player_stats`, `mode_stats`, le niveau et le rang, puis l'écran de fin affiche le détail de l'XP, la barre de niveau animée et les montées de niveau / rang. Les parties d'entraînement et les salles locales ne sont **pas** comptabilisées (XP affichée à titre indicatif).

| Gain | XP |
|---|---|
| Participation | 50 |
| Élimination / assistance | 20 / 8 |
| Objectif (capture de noyau, prise de zone) | 40 |
| Victoire / MVP | 150 / 75 |
| Minute jouée | 5 |

Niveau *n* atteint à `100 × (n−1)^1,6` XP cumulés (niveau 100 max). Rangs : Bronze (1–9), Argent (10–19), Or (20–34), Platine (35–49), Nexus (50+).

**Contrôles anti-triche côté serveur** : partie d'au moins 30 s ; un envoi par partie et au plus un toutes les 45 s ; valeurs bornées selon la durée (élims ≤ 3 + durée/6 s, dégâts ≤ 1000/min…) ; mode, map, durée et vainqueur fixés par le premier envoi, victoire recalculée pour les suivants ; un seul MVP par partie ; objectifs ignorés dans les modes sans objectif ; XP/niveau/rang non modifiables directement (trigger). Ces garde-fous limitent les abus sans les rendre impossibles : le jeu reste client-autoritaire.

**Mise à jour d'une base existante** : le script `supabase/schema.sql` est idempotent, relancez-le simplement dans le SQL Editor (il ajoute les nouvelles colonnes et remplace l'ancienne signature de `submit_match_result`).

## Arsenal : classes personnalisées

La page **Arsenal** permet de créer 5 classes personnalisées (renommables) :

- **classe** de personnage (4) ;
- **arme principale** (7) : fusil à plasma, railgun, canon à arc, fusil à dispersion (9 plombs), mitraillette à flux, fusil à rafales (3 coups), lance-disques (2 ricochets) ;
- **arme secondaire** (3) : pistolet ionique, lame à fusion, lanceur à impulsions ;
- **2 accessoires par arme** : canon allongé, chargeur étendu, bobines surcadencées, cellules denses, crosse gyroscopique, chargeur rapide (seuls ceux compatibles avec l'arme sont proposés) ;
- **défense** (8) : bouclier énergétique, armure réactive, esquive de phase, mur holographique, nano-réparation, surcharge de bouclier, champ déflecteur, amortisseurs cinétiques ;
- **2 modules** passifs : mains agiles, servo-moteurs, blindage renforcé, condensateur, régénération rapide, surcadençage, récupérateur, visée stable.

Les statistiques affichées tiennent compte des accessoires et des modules (gain en vert, perte en rouge). En partie : **1 / 2**, **X** ou la molette changent d'arme ; à l'écran de mort, **1 à 5** choisissent la classe de la prochaine réapparition. La classe active est aussi sélectionnable dans le salon. L'ancien équipement unique est converti automatiquement en première classe.

## Maps et modes

| Map | Gravité | Particularité (synchronisée entre joueurs par l'horloge de partie) |
|---|---|---|
| Néo-Tokyo 2187 | normale | toits sous la pluie, passerelles, chute = mort |
| Station Orbitale Kepler | réduite (sauts plus hauts) | couloirs étroits, baies sur une planète ; les **sas** se dépressurisent toutes les 45 s (alerte 5 s avant) et aspirent dans l'espace |
| Désert de Silice | martienne | verre rouge, ruines de colonie ; **tempête de sable** toutes les 100 s (≈ 25 s de visibilité réduite, alerte 10 s avant) |
| Le Noyau | forte | plateformes autour du cœur (contact mortel), 4 plateformes **en orbite** qui transportent les joueurs, **coulées de plasma** sur 3 plateformes, qui changent toutes les 60 s (alerte 6 s avant) |
| Serres d'Europa | faible (−11) | jungle hydroponique sous un dôme de verre, Jupiter dans le ciel ; 4 **geysers** projettent le joueur à ~9 m |
| Station Abyssale | normale | hall de recherche à 11 000 m de fond, baies sur les abysses ; le **bassin central** s'électrifie 6 s toutes les 40 s (alerte 4 s avant), la passerelle reste sûre |
| Chantier Orbital | très faible (−7) | coques de croiseurs en construction, 2 **nacelles de grue** qui font la navette entre les coques ; chute dans le vide = mort |
| Forteresse Arctique | normale | bunkers, radars et fortifications dans la banquise ; **blizzard** toutes les 90 s (≈ 25 s de visibilité quasi nulle, alerte 10 s avant) |

| Mode | Règle | Autorité |
|---|---|---|
| Deathmatch | 25 éliminations | l'hôte compte les morts |
| Team Deathmatch | 50 éliminations d'équipe | idem, équipes Rouge / Cyan alternées |
| Capture de Noyau | voler le noyau adverse et le ramener à son socle (le sien doit y être), 3 captures ; un noyau lâché revient seul après 25 s ou au contact d'un allié | l'hôte détecte prises, chutes et captures |
| Zone de Contrôle | 3 zones A/B/C, ~5 s pour capturer seul, 1 pt/s par zone tenue, 500 pts | l'hôte |
| Dernier Survivant | une seule vie, la zone rétrécit après 30 s, dégâts croissants hors zone ; dernier debout | l'hôte ; un joueur arrivé en cours de partie est spectateur |

L'état des objectifs (`match.obj`) est calculé par l'hôte et diffusé à chaque événement. L'entraînement utilise le même moteur dans une session « solo » : les bots apparaissent au tableau des scores et vont vers les objectifs.

## Débogage

- `/room?code=XXXXXX&local=1&debug=1` expose aussi la session réseau dans `window.__net`.

`/game?debug=1` expose `window.__nexus` dans la console :
`__nexus.player.position`, `__nexus.state.grounded`, `__nexus.teleport(x, y, z, yaw, pitch)`,
`__nexus.entities` (joueur + bots), `__nexus.raycast`, `__nexus.projectiles`, `__nexus.events`, `__nexus.deployables`.

## Règles de combat (résumé)

| Élément | Règle |
|---|---|
| Ordre des protections | invulnérabilité → bonus ×1,5 → armure réactive −25 % → bulle frontale (150) → bouclier → PV |
| Bouclier | se régénère à 20/s après 4 s sans dégâts ; ignoré par le railgun |
| Tir à la tête | ×1,5 (plasma, railgun) |
| Lanceur à impulsions | rayon 4,5 m, recul ; 30 % de dégâts sur soi (rocket-jump) |
| Canon à arc | cible dans un cône de 18°, 2 rebonds à 7 m max, −25 % par rebond |
| Énergie | consommée par le sprint, régénérée après 1 s |
| Bonus | soin +50 (20 s), munitions (15 s), dégâts ×1,5 pendant 10 s (45 s) |
| Assistance | avoir infligé des dégâts dans les 8 s avant l'élimination |
| Chute | le kill revient au dernier attaquant des 6 dernières secondes |
