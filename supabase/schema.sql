-- =====================================================================
--  NEXUS ARENA — Schéma Supabase complet (tables, fonctions, RLS)
--  À exécuter dans Supabase → SQL Editor → New query → Run
--  Idempotent : peut être relancé sans casser l'existant.
-- =====================================================================

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------
-- 1. PROFILS
-- ---------------------------------------------------------------------
create table if not exists public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  username    text not null unique
              check (char_length(username) between 3 and 16 and username ~ '^[A-Za-z0-9_\-]+$'),
  avatar_color text not null default '#00f0ff',
  xp          integer not null default 0 check (xp >= 0),
  level       integer not null default 1 check (level >= 1),
  rank        text not null default 'Bronze'
              check (rank in ('Bronze','Argent','Or','Platine','Nexus')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 2. STATS GLOBALES (1 ligne par joueur)
-- ---------------------------------------------------------------------
create table if not exists public.player_stats (
  user_id           uuid primary key references public.profiles(id) on delete cascade,
  games_played      integer not null default 0,
  wins              integer not null default 0,
  kills             integer not null default 0,
  deaths            integer not null default 0,
  assists           integer not null default 0,
  shots_fired       integer not null default 0,
  shots_hit         integer not null default 0,
  damage_dealt      bigint  not null default 0,
  damage_taken      bigint  not null default 0,
  objectives        integer not null default 0,
  playtime_seconds  bigint  not null default 0,
  class_usage       jsonb   not null default '{}'::jsonb,  -- {"spectre": 12, ...}
  weapon_usage      jsonb   not null default '{}'::jsonb,  -- {"plasma": 30, ...}
  updated_at        timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 3. STATS PAR MODE (pour le classement filtrable)
-- ---------------------------------------------------------------------
create table if not exists public.mode_stats (
  user_id   uuid not null references public.profiles(id) on delete cascade,
  mode      text not null check (mode in ('deathmatch','team_deathmatch','core_capture','control_zone','last_survivor')),
  games     integer not null default 0,
  wins      integer not null default 0,
  kills     integer not null default 0,
  deaths    integer not null default 0,
  xp        integer not null default 0,
  primary key (user_id, mode)
);

-- ---------------------------------------------------------------------
-- 4. LOBBIES (parties ouvertes)  — la synchro live passe par Realtime,
--    cette table sert uniquement à la liste / recherche de parties.
-- ---------------------------------------------------------------------
create table if not exists public.lobbies (
  id            uuid primary key default gen_random_uuid(),
  code          text not null unique check (code ~ '^[A-Z0-9]{6}$'),
  name          text not null check (char_length(name) between 3 and 32),
  host_id       uuid not null references public.profiles(id) on delete cascade,
  is_private    boolean not null default false,
  map           text not null default 'neo_tokyo'
                check (map in ('neo_tokyo','kepler_station','silica_desert','the_core','europa_gardens','abyssal_station','orbital_shipyard','arctic_fortress')),
  mode          text not null default 'deathmatch'
                check (mode in ('deathmatch','team_deathmatch','core_capture','control_zone','last_survivor')),
  duration_min  integer not null default 10 check (duration_min between 3 and 30),
  max_players   integer not null default 8 check (max_players between 2 and 8),
  player_count  integer not null default 1 check (player_count between 0 and 8),
  status        text not null default 'waiting' check (status in ('waiting','playing','finished')),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists lobbies_status_idx on public.lobbies (status, is_private, created_at desc);

-- ---------------------------------------------------------------------
-- 5. HISTORIQUE DES PARTIES
-- ---------------------------------------------------------------------
create table if not exists public.matches (
  id            uuid primary key default gen_random_uuid(),
  lobby_code    text,
  map           text not null,
  mode          text not null,
  host_id       uuid references public.profiles(id) on delete set null,
  winner        text,               -- user_id, 'red', 'cyan'
  mvp_id        uuid references public.profiles(id) on delete set null,
  duration_s    integer not null default 0,
  created_at    timestamptz not null default now()
);

create table if not exists public.match_players (
  match_id      uuid not null references public.matches(id) on delete cascade,
  user_id       uuid not null references public.profiles(id) on delete cascade,
  team          text,
  class_id      text not null,
  weapon_id     text not null,
  defense_id    text not null,
  kills         integer not null default 0,
  deaths        integer not null default 0,
  assists       integer not null default 0,
  damage_dealt  integer not null default 0,
  shots_fired   integer not null default 0,
  shots_hit     integer not null default 0,
  objectives    integer not null default 0,
  won           boolean not null default false,
  xp_gained     integer not null default 0,
  created_at    timestamptz not null default now(),
  primary key (match_id, user_id)
);
create index if not exists match_players_user_idx on public.match_players (user_id, created_at desc);

-- ---------------------------------------------------------------------
-- 6. FONCTIONS UTILITAIRES
-- ---------------------------------------------------------------------
-- Courbe d'XP : XP cumulée pour atteindre le niveau n = 100 * (n-1)^1.6 (arrondi)
create or replace function public.level_from_xp(p_xp integer)
returns integer language plpgsql immutable as $$
declare lvl integer := 1;
begin
  while lvl < 100 and p_xp >= round(100 * power(lvl, 1.6)) loop
    lvl := lvl + 1;
  end loop;
  return lvl;
end $$;

create or replace function public.rank_from_level(p_level integer)
returns text language sql immutable as $$
  select case
    when p_level >= 50 then 'Nexus'
    when p_level >= 35 then 'Platine'
    when p_level >= 20 then 'Or'
    when p_level >= 10 then 'Argent'
    else 'Bronze' end
$$;

-- Création automatique du profil à l'inscription
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare uname text;
begin
  uname := coalesce(nullif(new.raw_user_meta_data->>'username', ''),
                    'Pilote_' || substr(replace(new.id::text, '-', ''), 1, 6));
  -- évite les collisions de pseudo
  if exists (select 1 from public.profiles where lower(username) = lower(uname)) then
    uname := left(uname, 10) || '_' || substr(replace(new.id::text, '-', ''), 1, 5);
  end if;
  insert into public.profiles (id, username) values (new.id, uname);
  insert into public.player_stats (user_id) values (new.id);
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Unicité insensible à la casse
create unique index if not exists profiles_username_lower_idx on public.profiles (lower(username));

-- Vérification de disponibilité d'un pseudo (appelable sans être connecté)
create or replace function public.username_available(p_username text)
returns boolean language sql stable security definer set search_path = public as $$
  select not exists (select 1 from public.profiles where lower(username) = lower(p_username));
$$;

-- updated_at automatique
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

drop trigger if exists profiles_touch on public.profiles;
create trigger profiles_touch before update on public.profiles
  for each row execute function public.touch_updated_at();
drop trigger if exists lobbies_touch on public.lobbies;
create trigger lobbies_touch before update on public.lobbies
  for each row execute function public.touch_updated_at();

-- Empêche un joueur de modifier lui-même son XP / niveau / rang
create or replace function public.protect_profile_progress()
returns trigger language plpgsql as $$
begin
  if current_setting('nexus.trusted', true) is distinct from 'on' then
    new.xp := old.xp; new.level := old.level; new.rank := old.rank;
  end if;
  return new;
end $$;
drop trigger if exists profiles_protect on public.profiles;
create trigger profiles_protect before update on public.profiles
  for each row execute function public.protect_profile_progress();

-- Rejoindre une partie privée par code (contourne la RLS de lecture)
create or replace function public.find_lobby_by_code(p_code text)
returns setof public.lobbies language sql stable security definer set search_path = public as $$
  select * from public.lobbies where code = upper(p_code) and status <> 'finished' limit 1;
$$;

-- Migration d'hôte : n'importe quel joueur présent peut reprendre l'hôte
-- si l'hôte actuel a quitté (la présence Realtime est vérifiée côté client).
create or replace function public.claim_lobby_host(p_lobby uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  update public.lobbies set host_id = auth.uid() where id = p_lobby and status <> 'finished';
end $$;

-- ---------------------------------------------------------------------
-- 7. ENREGISTREMENT D'UN RÉSULTAT DE PARTIE
--    Chaque joueur envoie SA ligne (auth.uid()) à la fin d'une partie en
--    ligne. L'XP est calculée côté serveur et les valeurs sont contrôlées :
--      * bornes par rapport à la durée réelle de la partie ;
--      * 1 envoi par partie et au plus 1 envoi toutes les 45 s ;
--      * le vainqueur est figé par le premier envoi, les suivants doivent
--        être cohérents ; un seul MVP par partie.
--    Barème (repris à l'identique dans src/lib/progression.ts) :
--      50 participation + 20/élim + 8/assist + 40/objectif
--      + 150 victoire + 75 MVP + 5 par minute jouée
-- ---------------------------------------------------------------------
alter table public.matches       add column if not exists player_count integer not null default 0;
alter table public.match_players add column if not exists damage_taken integer not null default 0;
alter table public.match_players add column if not exists is_mvp boolean not null default false;
alter table public.match_players add column if not exists duration_s integer not null default 0;
create unique index if not exists match_players_one_mvp on public.match_players (match_id) where is_mvp;

-- ancienne signature (étapes 1-5)
drop function if exists public.submit_match_result(uuid,text,text,text,integer,text,text,text,text,integer,integer,integer,integer,integer,integer,integer,integer,boolean,boolean);

create or replace function public.submit_match_result(
  p_match_id    uuid,
  p_lobby_code  text,
  p_map         text,
  p_mode        text,
  p_duration_s  integer,
  p_team        text,
  p_class_id    text,
  p_weapon_id   text,
  p_defense_id  text,
  p_kills       integer,
  p_deaths      integer,
  p_assists     integer,
  p_damage      integer,
  p_damage_taken integer,
  p_shots_fired integer,
  p_shots_hit   integer,
  p_objectives  integer,
  p_won         boolean,
  p_is_mvp      boolean,
  p_winner      text default null,   -- id du vainqueur, ou 'red' / 'cyan'
  p_player_count integer default 2
) returns integer
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  v_xp integer;
  v_new_xp integer;
  v_lvl integer;
  v_winner text;
  d integer := greatest(0, least(coalesce(p_duration_s, 0), 1800));
  v_min integer;
begin
  if uid is null then raise exception 'not authenticated'; end if;
  if p_match_id is null then raise exception 'invalid match'; end if;
  if p_mode not in ('deathmatch','team_deathmatch','core_capture','control_zone','last_survivor') then
    raise exception 'invalid mode';
  end if;
  if p_map not in ('neo_tokyo','kepler_station','silica_desert','the_core','europa_gardens','abyssal_station','orbital_shipyard','arctic_fortress') then
    raise exception 'invalid map';
  end if;
  if p_class_id not in ('spectre','titan','technomancer','voltigeur')
     or p_weapon_id not in ('plasma','railgun','fusion_blade','pulse_launcher','arc_cannon',
                         'scatter_gun','flux_smg','burst_rifle','disc_launcher','ion_pistol')
     or p_defense_id not in ('energy_shield','reactive_armor','phase_dodge','holo_wall',
                          'nano_regen','overshield','deflector','kinetic_dampers') then
    raise exception 'invalid loadout';
  end if;
  if p_team is not null and p_team not in ('red','cyan') then p_team := null; end if;
  if d < 30 then raise exception 'match too short'; end if;
  if exists (select 1 from public.match_players where match_id = p_match_id and user_id = uid) then
    raise exception 'already submitted';
  end if;
  if exists (select 1 from public.match_players
             where user_id = uid and created_at > now() - interval '45 seconds') then
    raise exception 'rate limited';
  end if;

  insert into public.matches (id, lobby_code, map, mode, duration_s, winner, player_count)
    values (p_match_id, left(p_lobby_code, 12), p_map, p_mode, d, left(p_winner, 64),
            greatest(2, least(coalesce(p_player_count, 2), 8)))
    on conflict (id) do nothing;

  -- la partie (mode, map, durée, vainqueur) est fixée par le premier envoi :
  -- les envois suivants sont alignés dessus
  select winner, mode, map, least(d, duration_s + 30)
    into v_winner, p_mode, p_map, d
    from public.matches where id = p_match_id;
  if d < 30 then raise exception 'match too short'; end if;

  -- bornes anti-triche, relatives à la durée de la partie
  v_min := ceil(d / 60.0);
  p_kills       := greatest(0, least(coalesce(p_kills, 0), 100, 3 + d / 6));
  p_deaths      := greatest(0, least(coalesce(p_deaths, 0), 100, 3 + d / 6));
  p_assists     := greatest(0, least(coalesce(p_assists, 0), 100, 3 + d / 6));
  p_damage      := greatest(0, least(coalesce(p_damage, 0), 50000, 1000 * v_min + 500));
  p_damage_taken:= greatest(0, least(coalesce(p_damage_taken, 0), 50000));
  p_shots_fired := greatest(0, least(coalesce(p_shots_fired, 0), 20000, 15 * d));
  p_shots_hit   := greatest(0, least(coalesce(p_shots_hit, 0), p_shots_fired));
  p_objectives  := greatest(0, least(coalesce(p_objectives, 0), 50, 2 + d / 20));

  if p_mode in ('deathmatch','team_deathmatch','last_survivor') then p_objectives := 0; end if;

  if v_winner is not null then
    p_won := (v_winner = uid::text) or (p_team is not null and v_winner = p_team);
  else
    p_won := false;
  end if;

  -- un seul MVP par partie : le premier qui le revendique (et qui l'est chez l'hôte)
  if p_is_mvp and exists (select 1 from public.match_players where match_id = p_match_id and is_mvp) then
    p_is_mvp := false;
  end if;

  v_xp := 50
        + p_kills * 20 + p_assists * 8
        + p_objectives * 40
        + case when p_won then 150 else 0 end
        + case when p_is_mvp then 75 else 0 end
        + (d / 60) * 5;

  insert into public.match_players (match_id, user_id, team, class_id, weapon_id, defense_id,
      kills, deaths, assists, damage_dealt, damage_taken, shots_fired, shots_hit, objectives,
      won, is_mvp, duration_s, xp_gained)
    values (p_match_id, uid, p_team, p_class_id, p_weapon_id, p_defense_id,
      p_kills, p_deaths, p_assists, p_damage, p_damage_taken, p_shots_fired, p_shots_hit, p_objectives,
      p_won, p_is_mvp, d, v_xp);

  if p_is_mvp then
    update public.matches set mvp_id = uid where id = p_match_id and mvp_id is null;
  end if;

  insert into public.player_stats (user_id) values (uid) on conflict (user_id) do nothing;
  update public.player_stats set
      games_played     = games_played + 1,
      wins             = wins + (case when p_won then 1 else 0 end),
      kills            = kills + p_kills,
      deaths           = deaths + p_deaths,
      assists          = assists + p_assists,
      shots_fired      = shots_fired + p_shots_fired,
      shots_hit        = shots_hit + p_shots_hit,
      damage_dealt     = damage_dealt + p_damage,
      damage_taken     = damage_taken + p_damage_taken,
      objectives       = objectives + p_objectives,
      playtime_seconds = playtime_seconds + d,
      class_usage  = jsonb_set(class_usage,  array[p_class_id],
                       to_jsonb(coalesce((class_usage->>p_class_id)::int, 0) + 1)),
      weapon_usage = jsonb_set(weapon_usage, array[p_weapon_id],
                       to_jsonb(coalesce((weapon_usage->>p_weapon_id)::int, 0) + 1)),
      updated_at = now()
    where user_id = uid;

  insert into public.mode_stats (user_id, mode, games, wins, kills, deaths, xp)
    values (uid, p_mode, 1, case when p_won then 1 else 0 end, p_kills, p_deaths, v_xp)
    on conflict (user_id, mode) do update set
      games  = mode_stats.games + 1,
      wins   = mode_stats.wins + excluded.wins,
      kills  = mode_stats.kills + excluded.kills,
      deaths = mode_stats.deaths + excluded.deaths,
      xp     = mode_stats.xp + excluded.xp;

  perform set_config('nexus.trusted', 'on', true);
  update public.profiles set xp = xp + v_xp where id = uid returning xp into v_new_xp;
  v_lvl := public.level_from_xp(v_new_xp);
  update public.profiles set level = v_lvl, rank = public.rank_from_level(v_lvl) where id = uid;
  perform set_config('nexus.trusted', 'off', true);

  return v_xp;
end $$;

-- Position d'un joueur dans le classement (même hors du top 100)
create or replace function public.leaderboard_position(p_user uuid, p_mode text default null)
returns integer language sql stable security definer set search_path = public as $$
  select case
    when p_mode is null then
      (select count(*)::int + 1 from public.profiles
        where xp > (select xp from public.profiles where id = p_user))
    else
      (select count(*)::int + 1 from public.mode_stats
        where mode = p_mode
          and xp > coalesce((select xp from public.mode_stats where user_id = p_user and mode = p_mode), -1))
  end
$$;

-- ---------------------------------------------------------------------
-- 8. VUES DE CLASSEMENT
-- ---------------------------------------------------------------------
create or replace view public.leaderboard_global
with (security_invoker = true) as
select p.id, p.username, p.avatar_color, p.level, p.rank, p.xp,
       s.games_played, s.wins, s.kills, s.deaths,
       round(s.kills::numeric / greatest(s.deaths, 1), 2) as kd,
       round(100 * s.shots_hit::numeric / greatest(s.shots_fired, 1), 1) as accuracy
from public.profiles p join public.player_stats s on s.user_id = p.id;

create or replace view public.leaderboard_by_mode
with (security_invoker = true) as
select p.id, p.username, p.avatar_color, p.level, p.rank, m.mode, m.xp,
       m.games as games_played, m.wins, m.kills, m.deaths,
       round(m.kills::numeric / greatest(m.deaths, 1), 2) as kd
from public.profiles p join public.mode_stats m on m.user_id = p.id;

-- ---------------------------------------------------------------------
-- 9. ROW LEVEL SECURITY
-- ---------------------------------------------------------------------
alter table public.profiles      enable row level security;
alter table public.player_stats  enable row level security;
alter table public.mode_stats    enable row level security;
alter table public.lobbies       enable row level security;
-- maps ajoutées après coup : on remplace la contrainte des bases déjà installées
alter table public.lobbies drop constraint if exists lobbies_map_check;
alter table public.lobbies add constraint lobbies_map_check
  check (map in ('neo_tokyo','kepler_station','silica_desert','the_core','europa_gardens','abyssal_station','orbital_shipyard','arctic_fortress'));
alter table public.matches       enable row level security;
alter table public.match_players enable row level security;

-- profils : lecture publique, modification de son propre profil
drop policy if exists "profiles_read"   on public.profiles;
drop policy if exists "profiles_update" on public.profiles;
create policy "profiles_read"   on public.profiles for select using (true);
create policy "profiles_update" on public.profiles for update
  using (auth.uid() = id) with check (auth.uid() = id);

-- stats : lecture publique, écriture uniquement via submit_match_result()
drop policy if exists "stats_read" on public.player_stats;
create policy "stats_read" on public.player_stats for select using (true);
drop policy if exists "mode_stats_read" on public.mode_stats;
create policy "mode_stats_read" on public.mode_stats for select using (true);

-- lobbies : liste publique (hors privées), l'hôte gère sa partie
drop policy if exists "lobbies_read"   on public.lobbies;
drop policy if exists "lobbies_insert" on public.lobbies;
drop policy if exists "lobbies_update" on public.lobbies;
drop policy if exists "lobbies_delete" on public.lobbies;
create policy "lobbies_read" on public.lobbies for select
  using (not is_private or host_id = auth.uid());
create policy "lobbies_insert" on public.lobbies for insert to authenticated
  with check (host_id = auth.uid());
create policy "lobbies_update" on public.lobbies for update to authenticated
  using (host_id = auth.uid()) with check (host_id = auth.uid());
create policy "lobbies_delete" on public.lobbies for delete to authenticated
  using (host_id = auth.uid());

-- historique : lecture publique, écriture via la fonction uniquement
drop policy if exists "matches_read" on public.matches;
create policy "matches_read" on public.matches for select using (true);
drop policy if exists "match_players_read" on public.match_players;
create policy "match_players_read" on public.match_players for select using (true);

-- ---------------------------------------------------------------------
-- 10. DROITS D'EXÉCUTION
-- ---------------------------------------------------------------------
revoke all on function public.submit_match_result(uuid,text,text,text,integer,text,text,text,text,integer,integer,integer,integer,integer,integer,integer,integer,boolean,boolean,text,integer) from public, anon;
grant execute on function public.submit_match_result(uuid,text,text,text,integer,text,text,text,text,integer,integer,integer,integer,integer,integer,integer,integer,boolean,boolean,text,integer) to authenticated;
grant execute on function public.leaderboard_position(uuid,text) to anon, authenticated;
grant execute on function public.find_lobby_by_code(text) to authenticated;
grant execute on function public.claim_lobby_host(uuid) to authenticated;
grant execute on function public.username_available(text) to anon, authenticated;
grant select on public.leaderboard_global, public.leaderboard_by_mode to anon, authenticated;

-- Nettoyage des lobbies abandonnés (à planifier avec pg_cron si disponible) :
-- select cron.schedule('nexus-cleanup', '*/15 * * * *',
--   $$ delete from public.lobbies where updated_at < now() - interval '2 hours' $$);

-- ---------------------------------------------------------------------
-- 11. TEMPS RÉEL : la liste des parties se met à jour en direct
-- ---------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'lobbies') then
    alter publication supabase_realtime add table public.lobbies;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 12. DURCISSEMENT (recommandations de l'audit de sécurité Supabase)
-- ---------------------------------------------------------------------
alter function public.touch_updated_at() set search_path = public;
alter function public.level_from_xp(integer) set search_path = public;
alter function public.rank_from_level(integer) set search_path = public;
alter function public.protect_profile_progress() set search_path = public;

-- fonction de trigger : jamais appelable via l'API
revoke execute on function public.handle_new_user() from public, anon, authenticated;
-- réservées aux joueurs connectés
revoke execute on function public.claim_lobby_host(uuid) from public, anon;
revoke execute on function public.find_lobby_by_code(text) from public, anon;
grant execute on function public.claim_lobby_host(uuid) to authenticated;
grant execute on function public.find_lobby_by_code(text) to authenticated;

-- =====================================================================
-- 13. PASS DE COMBAT (généré par scripts/battlepass-sql.ts — ne pas éditer à la main)
--     Palier = 1 + floor(xp / 600), plafonné à 50.
--     Les cosmétiques équipés sont stockés dans profiles.cosmetics (jsonb) ;
--     un trigger refuse tout objet inconnu ou non débloqué.
-- =====================================================================
create table if not exists public.battlepass_rewards (
  id text primary key,
  kind text not null check (kind in ('armor','weapon','trail','title','banner')),
  tier integer not null check (tier between 0 and 50),
  rarity text not null
);
alter table public.battlepass_rewards enable row level security;
drop policy if exists "battlepass_read" on public.battlepass_rewards;
create policy "battlepass_read" on public.battlepass_rewards for select using (true);

insert into public.battlepass_rewards (id, kind, tier, rarity) values
  ('armor_std', 'armor', 0, 'common'),
  ('wpn_std', 'weapon', 0, 'common'),
  ('trail_std', 'trail', 0, 'common'),
  ('title_std', 'title', 0, 'common'),
  ('banner_std', 'banner', 0, 'common'),
  ('banner_grid', 'banner', 1, 'common'),
  ('wpn_brushed', 'weapon', 2, 'common'),
  ('trail_amber', 'trail', 3, 'common'),
  ('title_roofrunner', 'title', 4, 'common'),
  ('armor_urban', 'armor', 5, 'rare'),
  ('wpn_nightcamo', 'weapon', 6, 'rare'),
  ('banner_acidrain', 'banner', 7, 'rare'),
  ('trail_emerald', 'trail', 8, 'rare'),
  ('title_keplerghost', 'title', 9, 'rare'),
  ('armor_chrome', 'armor', 10, 'epic'),
  ('wpn_carbon', 'weapon', 11, 'rare'),
  ('trail_violet', 'trail', 12, 'rare'),
  ('banner_marsdawn', 'banner', 13, 'rare'),
  ('title_corebreaker', 'title', 14, 'rare'),
  ('armor_samurai', 'armor', 15, 'epic'),
  ('wpn_damascus', 'weapon', 16, 'epic'),
  ('trail_helix', 'trail', 17, 'epic'),
  ('banner_synthwave', 'banner', 18, 'epic'),
  ('title_bounty', 'title', 19, 'epic'),
  ('armor_arctic', 'armor', 20, 'epic'),
  ('wpn_rosegold', 'weapon', 21, 'epic'),
  ('trail_solar', 'trail', 22, 'epic'),
  ('banner_orbit', 'banner', 23, 'epic'),
  ('title_untouchable', 'title', 24, 'epic'),
  ('armor_venom', 'armor', 25, 'legendary'),
  ('wpn_hex', 'weapon', 26, 'epic'),
  ('trail_ice', 'trail', 27, 'epic'),
  ('banner_tokyo', 'banner', 28, 'epic'),
  ('title_sandstorm', 'title', 29, 'epic'),
  ('armor_goldtitan', 'armor', 30, 'legendary'),
  ('wpn_circuit', 'weapon', 31, 'legendary'),
  ('trail_blood', 'trail', 32, 'legendary'),
  ('banner_reactor', 'banner', 33, 'legendary'),
  ('title_apex', 'title', 34, 'legendary'),
  ('armor_void', 'armor', 35, 'legendary'),
  ('wpn_obsidian', 'weapon', 36, 'legendary'),
  ('trail_aurora', 'trail', 37, 'legendary'),
  ('banner_glitch', 'banner', 38, 'legendary'),
  ('title_ghostprotocol', 'title', 39, 'legendary'),
  ('armor_neonronin', 'armor', 40, 'legendary'),
  ('wpn_plasmaglass', 'weapon', 41, 'legendary'),
  ('trail_thunder', 'trail', 42, 'legendary'),
  ('banner_kepler', 'banner', 43, 'legendary'),
  ('title_warlord', 'title', 44, 'legendary'),
  ('armor_prism', 'armor', 45, 'mythic'),
  ('wpn_singularity', 'weapon', 46, 'mythic'),
  ('trail_prism', 'trail', 47, 'mythic'),
  ('banner_horizon', 'banner', 48, 'mythic'),
  ('title_legend', 'title', 49, 'mythic'),
  ('armor_nexus', 'armor', 50, 'mythic')
on conflict (id) do update set kind = excluded.kind, tier = excluded.tier, rarity = excluded.rarity;

alter table public.profiles add column if not exists cosmetics jsonb not null default '{}'::jsonb;

create or replace function public.battlepass_tier(p_xp integer)
returns integer language sql immutable set search_path = public as $$
  select least(50, 1 + floor(greatest(coalesce(p_xp, 0), 0) / 600.0)::integer);
$$;

create or replace function public.validate_profile_cosmetics()
returns trigger language plpgsql set search_path = public as $$
declare
  k text;
  v text;
  r record;
  tier integer := public.battlepass_tier(new.xp);
begin
  if new.cosmetics is null or jsonb_typeof(new.cosmetics) <> 'object' then
    new.cosmetics := '{}'::jsonb;
    return new;
  end if;
  for k, v in select key, value #>> '{}' from jsonb_each(new.cosmetics) loop
    select * into r from public.battlepass_rewards where id = v;
    if not found or r.kind <> k then
      raise exception 'cosmétique inconnu : %', v using errcode = '22023';
    end if;
    if r.tier > tier then
      raise exception 'cosmétique non débloqué : % (palier %)', v, r.tier using errcode = '42501';
    end if;
  end loop;
  return new;
end $$;
drop trigger if exists profiles_cosmetics on public.profiles;
create trigger profiles_cosmetics before insert or update of cosmetics on public.profiles
  for each row execute function public.validate_profile_cosmetics();
revoke execute on function public.validate_profile_cosmetics() from public, anon, authenticated;
