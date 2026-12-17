-- SIXES leaderboard. Run once in the Supabase SQL editor.
create table if not exists public.sixes_scores (
  id bigint generated always as identity primary key,
  name text not null check (char_length(name) between 1 and 16),
  score int not null check (score between 0 and 216),
  wickets int not null check (wickets between 0 and 5),
  sixes int not null default 0 check (sixes between 0 and 36),
  balls int not null check (balls between 1 and 36),
  created_at timestamptz not null default now()
);

create index if not exists sixes_scores_score_idx on public.sixes_scores (score desc, created_at);

alter table public.sixes_scores enable row level security;

drop policy if exists "anyone can read scores" on public.sixes_scores;
create policy "anyone can read scores" on public.sixes_scores
  for select to anon, authenticated using (true);

drop policy if exists "anyone can post a score" on public.sixes_scores;
create policy "anyone can post a score" on public.sixes_scores
  for insert to anon, authenticated
  with check (score <= balls * 6 and sixes * 6 <= score);

grant select, insert on public.sixes_scores to anon, authenticated;
