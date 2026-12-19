/**
 * Génère la section SQL du pass de combat à partir de src/lib/battlepass.ts.
 *   npx tsx scripts/battlepass-sql.ts > supabase/battlepass.sql
 */
import { ALL_COSMETICS, XP_PER_TIER, MAX_TIER } from '../src/lib/battlepass';

const q = (s: string) => `'${s.replace(/'/g, "''")}'`;
const rows = ALL_COSMETICS.map((c) => `  (${q(c.id)}, ${q(c.kind)}, ${c.tier}, ${q(c.rarity)})`).join(',\n');

console.log(`-- =====================================================================
-- 13. PASS DE COMBAT (généré par scripts/battlepass-sql.ts — ne pas éditer à la main)
--     Palier = 1 + floor(xp / ${XP_PER_TIER}), plafonné à ${MAX_TIER}.
--     Les cosmétiques équipés sont stockés dans profiles.cosmetics (jsonb) ;
--     un trigger refuse tout objet inconnu ou non débloqué.
-- =====================================================================
create table if not exists public.battlepass_rewards (
  id text primary key,
  kind text not null check (kind in ('armor','weapon','trail','title','banner')),
  tier integer not null check (tier between 0 and ${MAX_TIER}),
  rarity text not null
);
alter table public.battlepass_rewards enable row level security;
drop policy if exists "battlepass_read" on public.battlepass_rewards;
create policy "battlepass_read" on public.battlepass_rewards for select using (true);

insert into public.battlepass_rewards (id, kind, tier, rarity) values
${rows}
on conflict (id) do update set kind = excluded.kind, tier = excluded.tier, rarity = excluded.rarity;

alter table public.profiles add column if not exists cosmetics jsonb not null default '{}'::jsonb;

create or replace function public.battlepass_tier(p_xp integer)
returns integer language sql immutable set search_path = public as $$
  select least(${MAX_TIER}, 1 + floor(greatest(coalesce(p_xp, 0), 0) / ${XP_PER_TIER}.0)::integer);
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
revoke execute on function public.validate_profile_cosmetics() from public, anon, authenticated;`);
