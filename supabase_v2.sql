-- SIXES v2: clean names, keep only the top 10 scores, Hall of Fame / Shame.
-- Run once in the Supabase SQL editor (after supabase.sql). Safe to re-run.

-- ---------- shared name filter (same list as the game) ----------
create or replace function public.sixes_name_ok(n text) returns boolean
language sql immutable as $$
  select regexp_replace(translate(lower(coalesce(n, '')), '0@41!|3$57', 'oaaiiiesst'), '[^a-z]', '', 'g')
    !~ '(hitler|nazi(?![amr])|heil|kkk|isis|nigg|fag(?!un)|cunt|bitch|fuck|whore|slut|khanki|chudi|chuda|choda|bokachod|bainchod|madarchod|motherchod|harami|shuorer|kuttarbach|rapist)'
$$;

-- ---------- leaderboard: rude names out, then keep only the best 10 ----------
delete from public.sixes_scores where not public.sixes_name_ok(name);

alter table public.sixes_scores drop constraint if exists sixes_clean_name;
alter table public.sixes_scores add constraint sixes_clean_name check (public.sixes_name_ok(name));

create or replace function public.sixes_trim_scores() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from public.sixes_scores
  where id not in (select id from public.sixes_scores order by score desc, created_at asc limit 10);
  return null;
end $$;

drop trigger if exists sixes_trim on public.sixes_scores;
create trigger sixes_trim after insert on public.sixes_scores
  for each statement execute function public.sixes_trim_scores();

delete from public.sixes_scores
where id not in (select id from public.sixes_scores order by score desc, created_at asc limit 10);

-- ---------- Hall of Fame / Shame: one row per device, career totals ----------
create table if not exists public.sixes_hall (
  device uuid primary key,
  name text not null check (char_length(name) between 1 and 16),
  matches int not null default 0, runs int not null default 0, sixes int not null default 0,
  fifties int not null default 0, hundreds int not null default 0, wkts int not null default 0,
  hattricks int not null default 0, fifers int not null default 0, ducks int not null default 0,
  golden_ducks int not null default 0, run_atm int not null default 0, extras int not null default 0,
  sixes_conceded int not null default 0,
  updated_at timestamptz not null default now()
);
alter table public.sixes_hall enable row level security;   -- no direct access; only the two functions below
revoke all on public.sixes_hall from anon, authenticated;

-- post career totals (values can only go up, so a device can't wipe or lower anyone's row)
create or replace function public.sixes_hall_post(p_device uuid, p_name text, s jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare c int := 0;
begin
  if p_device is null or not public.sixes_name_ok(p_name) or char_length(coalesce(p_name, '')) not between 1 and 16 then return; end if;
  insert into public.sixes_hall as h (device, name, matches, runs, sixes, fifties, hundreds, wkts, hattricks, fifers, ducks, golden_ducks, run_atm, extras, sixes_conceded)
  values (p_device, p_name,
    least(coalesce((s->>'matches')::int, 0), 100000), least(coalesce((s->>'runs')::int, 0), 10000000),
    least(coalesce((s->>'sixes')::int, 0), 1000000), least(coalesce((s->>'fifties')::int, 0), 100000),
    least(coalesce((s->>'hundreds')::int, 0), 100000), least(coalesce((s->>'wkts')::int, 0), 1000000),
    least(coalesce((s->>'hattricks')::int, 0), 100000), least(coalesce((s->>'fifers')::int, 0), 100000),
    least(coalesce((s->>'ducks')::int, 0), 100000), least(coalesce((s->>'goldenDucks')::int, 0), 100000),
    least(coalesce((s->>'runATM')::int, 0), 100000), least(coalesce((s->>'extras')::int, 0), 1000000),
    least(coalesce((s->>'sixesConceded')::int, 0), 1000000))
  on conflict (device) do update set
    name = excluded.name,
    matches = greatest(h.matches, excluded.matches), runs = greatest(h.runs, excluded.runs),
    sixes = greatest(h.sixes, excluded.sixes), fifties = greatest(h.fifties, excluded.fifties),
    hundreds = greatest(h.hundreds, excluded.hundreds), wkts = greatest(h.wkts, excluded.wkts),
    hattricks = greatest(h.hattricks, excluded.hattricks), fifers = greatest(h.fifers, excluded.fifers),
    ducks = greatest(h.ducks, excluded.ducks), golden_ducks = greatest(h.golden_ducks, excluded.golden_ducks),
    run_atm = greatest(h.run_atm, excluded.run_atm), extras = greatest(h.extras, excluded.extras),
    sixes_conceded = greatest(h.sixes_conceded, excluded.sixes_conceded),
    updated_at = now();
end $$;

-- top N for one stat (whitelisted column names only)
create or replace function public.sixes_hall_top(p_stat text, p_limit int default 5)
returns table (name text, value int)
language plpgsql security definer set search_path = public stable as $$
begin
  if p_stat not in ('sixes','fifties','hundreds','wkts','hattricks','fifers','runs','ducks','golden_ducks','run_atm','extras','sixes_conceded') then return; end if;
  return query execute format('select name, %I as value from public.sixes_hall where %I > 0 order by %I desc, updated_at asc limit %s', p_stat, p_stat, p_stat, least(greatest(p_limit, 1), 10));
end $$;

grant execute on function public.sixes_hall_post(uuid, text, jsonb) to anon, authenticated;
grant execute on function public.sixes_hall_top(text, int) to anon, authenticated;
