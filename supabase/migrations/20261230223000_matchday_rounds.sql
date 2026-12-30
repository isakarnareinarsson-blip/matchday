-- Real round numbers, and a lock time that can be earlier than kick-off when kick-off isn't confirmed.
alter table public.matchday_matches add column round int not null, add column locks_at timestamptz not null;

create or replace function public.matchday_save_pick(p_player uuid, p_match text, p_pick text) returns boolean
language sql set search_path = '' as $$
  with saved as (
    insert into public.matchday_picks (player_id, match_id, pick)
    select p_player, m.id, p_pick from public.matchday_matches m
    where m.id = p_match and m.state = 'upcoming' and m.locks_at > now()
    on conflict (player_id, match_id) do update set pick = excluded.pick, updated_at = now()
    returning 1
  ) select exists (select 1 from saved);
$$;
