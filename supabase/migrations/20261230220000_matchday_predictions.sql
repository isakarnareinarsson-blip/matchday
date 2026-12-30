-- Prediction game for Matchday. This database is shared with other games, so every name starts with matchday_.
-- Browsers can't touch these tables: only the matchday-predict function can.
create table public.matchday_players (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 20),
  pin_salt text not null,
  pin_hash text not null,
  failed_tries int not null default 0,
  locked_until timestamptz,
  created_at timestamptz not null default now()
);
create unique index matchday_players_name on public.matchday_players (lower(name));

create table public.matchday_sessions (
  token_hash text primary key,
  player_id uuid not null references public.matchday_players on delete cascade,
  created_at timestamptz not null default now()
);
create index matchday_sessions_player on public.matchday_sessions (player_id);

create table public.matchday_matches (
  id text primary key,
  league text not null check (league in ('eng.1', 'den.1')),
  kickoff timestamptz not null,
  time_tbc boolean not null default false,
  state text not null check (state in ('upcoming', 'live', 'finished', 'off')),
  label text not null default '',
  home jsonb not null,
  away jsonb not null,
  result text check (result in ('1', 'X', '2'))
);
create index matchday_matches_league on public.matchday_matches (league, kickoff);

create table public.matchday_picks (
  player_id uuid not null references public.matchday_players on delete cascade,
  match_id text not null references public.matchday_matches on delete cascade,
  pick text not null check (pick in ('1', 'X', '2')),
  updated_at timestamptz not null default now(),
  primary key (player_id, match_id)
);
create index matchday_picks_match on public.matchday_picks (match_id);

create table public.matchday_refreshes (
  key text primary key,
  at timestamptz not null default now()
);

alter table public.matchday_players enable row level security;
alter table public.matchday_sessions enable row level security;
alter table public.matchday_matches enable row level security;
alter table public.matchday_picks enable row level security;
alter table public.matchday_refreshes enable row level security;
revoke all on public.matchday_players, public.matchday_sessions, public.matchday_matches,
  public.matchday_picks, public.matchday_refreshes from anon, authenticated;
grant all on public.matchday_players, public.matchday_sessions, public.matchday_matches,
  public.matchday_picks, public.matchday_refreshes to service_role;

-- True for only one caller per period, so many visitors cause one fetch.
create function public.matchday_claim(p_key text, p_seconds int) returns boolean
language sql set search_path = '' as $$
  with claimed as (
    insert into public.matchday_refreshes as r (key, at) values (p_key, now())
    on conflict (key) do update set at = now() where r.at < now() - make_interval(secs => p_seconds)
    returning 1
  ) select exists (select 1 from claimed);
$$;

-- Counts a PIN attempt before it is checked. False while locked (5 tries, then 15 minutes).
create function public.matchday_try_pin(p_player uuid) returns boolean
language sql set search_path = '' as $$
  with counted as (
    update public.matchday_players set
      failed_tries = case when failed_tries >= 5 then 1 else failed_tries + 1 end,
      locked_until = case when failed_tries = 4 then now() + interval '15 minutes' end
    where id = p_player and (locked_until is null or locked_until < now())
    returning 1
  ) select exists (select 1 from counted);
$$;

-- Saves a pick only if the match hasn't started, judged by the database's clock.
create function public.matchday_save_pick(p_player uuid, p_match text, p_pick text) returns boolean
language sql set search_path = '' as $$
  with saved as (
    insert into public.matchday_picks (player_id, match_id, pick)
    select p_player, m.id, p_pick from public.matchday_matches m
    where m.id = p_match and m.state = 'upcoming' and m.kickoff > now()
    on conflict (player_id, match_id) do update set pick = excluded.pick, updated_at = now()
    returning 1
  ) select exists (select 1 from saved);
$$;

create function public.matchday_table(p_league text, p_round text[], p_since timestamptz)
returns table (player_id uuid, name text, round_points bigint, league_points bigint, total_points bigint, round_picks bigint)
language sql stable set search_path = '' as $$
  select p.id, p.name,
    count(*) filter (where k.pick = m.result and m.id = any (p_round)),
    count(*) filter (where k.pick = m.result and m.league = p_league),
    count(*) filter (where k.pick = m.result),
    count(*) filter (where m.id = any (p_round))
  from public.matchday_players p
  left join public.matchday_picks k on k.player_id = p.id
  left join public.matchday_matches m on m.id = k.match_id and m.kickoff >= p_since
  group by p.id, p.name;
$$;

revoke execute on function public.matchday_claim(text, int), public.matchday_try_pin(uuid),
  public.matchday_save_pick(uuid, text, text), public.matchday_table(text, text[], timestamptz)
  from public, anon, authenticated;
grant execute on function public.matchday_claim(text, int), public.matchday_try_pin(uuid),
  public.matchday_save_pick(uuid, text, text), public.matchday_table(text, text[], timestamptz)
  to service_role;
