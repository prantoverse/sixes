CREATE OR REPLACE FUNCTION public.sixes_match_end(p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  m record; d uuid; L jsonb; b jsonb; reasons text[] := '{}'; reject boolean := false; flag boolean := false;
  t numeric; last_t numeric := -1e9; tier text; r int; ex int; o boolean; dt numeric; side text;
  legal int := 0; v_runs int := 0; wk int := 0; sx int := 0; perf numeric[] := '{}'; perf_n int := 0;
  elapsed numeric; inns int; v_verdict text; sd numeric; nm text; prev jsonb; sq jsonb; pl jsonb; k text; pv numeric; nv numeric;
  hs_six int := 0; hs_runs int := 0; hs_fifty int := 0; hs_hund int := 0; hs_duck int := 0; hs_gduck int := 0;
  hs_wk int := 0; hs_hat int := 0; hs_fifer int := 0; hs_atm int := 0; hs_ext int := 0; hs_sxc int := 0;
  streak jsonb := '{}'; s_now int;
begin
  begin d := (p->>'device')::uuid; exception when others then return jsonb_build_object('verdict', 'rejected', 'reasons', array['bad device']); end;
  select * into m from public.sixes_matches where id = (p->>'match')::uuid for update;
  if not found or m.device <> d then return jsonb_build_object('verdict', 'rejected', 'reasons', array['no ticket']); end if;
  if m.finished_at is not null then return jsonb_build_object('verdict', m.verdict, 'reasons', m.reasons); end if;
  L := p->'log';
  if jsonb_typeof(L) <> 'array' or jsonb_array_length(L) > 240 then reject := true; reasons := reasons || 'bad log'; L := '[]'; end if;
  elapsed := extract(epoch from now() - m.started_at);
  inns := case when m.mode = 'smash' then 1 else 2 end;

  for b in select * from jsonb_array_elements(L) loop
    t := coalesce((b->>'t')::numeric, 0) / 1000; tier := b->>'tier'; r := coalesce((b->>'r')::int, 0);
    ex := case when b->>'x' in ('wd', 'nb') then 1 else 0 end; o := coalesce((b->>'o')::boolean, false); side := coalesce(b->>'side', '');
    dt := (b->>'dt')::numeric;
    if t < last_t + 1.1 then reject := true; reasons := reasons || 'balls too fast'; end if;
    last_t := t;
    if r not in (0, 1, 2, 3, 4, 6) then reject := true; reasons := reasons || 'impossible runs'; end if;
    if side = 'bat' then
      if tier = 'perfect' then
        if dt is null or abs(dt) > 0.12 then reject := true; reasons := reasons || 'timing does not match a perfect'; end if;
        if r <> 6 or o then reject := true; reasons := reasons || 'perfect that was not a six'; end if;
        if dt is not null then perf := perf || dt; perf_n := perf_n + 1; end if;
      elsif tier = 'good' then if dt is null or abs(dt) > 0.2 then reject := true; reasons := reasons || 'timing mismatch'; end if;
      elsif tier = 'ok' then if dt is null or abs(dt) > 0.3 then reject := true; reasons := reasons || 'timing mismatch'; end if;
      elsif tier = 'edge' then if dt is null or abs(dt) > 0.4 then reject := true; reasons := reasons || 'timing mismatch'; end if;
      elsif tier = 'block' then if r > 1 then reject := true; reasons := reasons || 'runs off a block'; end if;
      elsif tier = 'miss' or tier is null then if r > 0 then reject := true; reasons := reasons || 'runs without hitting'; end if;
      else reject := true; reasons := reasons || 'unknown shot';
      end if;
      v_runs := v_runs + r + ex; if o then wk := wk + 1; end if; if r = 6 then sx := sx + 1; end if;
    end if;
    if ex = 0 then legal := legal + 1; end if;
  end loop;

  if legal > m.overs * 6 * inns then reject := true; reasons := reasons || 'too many balls'; end if;
  if m.mode = 'smash' then
    if wk > 5 then reject := true; reasons := reasons || 'too many wickets'; end if;
    if v_runs <> coalesce((p->>'runs')::int, -1) or wk <> coalesce((p->>'wkts')::int, -1) then reject := true; reasons := reasons || 'totals do not add up'; end if;
  end if;
  if legal > 0 and elapsed < legal * 1.8 then reject := true; reasons := reasons || 'match too short for its balls'; end if;
  if last_t > elapsed + 15 then reject := true; reasons := reasons || 'clock mismatch'; end if;
  -- inhuman timing: lots of perfects with almost no spread in timing
  if perf_n >= 12 then
    select stddev_pop(x) into sd from unnest(perf) x;
    if sd < 0.004 then flag := true; reasons := reasons || 'robotic timing'; end if;
  end if;
  -- player stats: can only grow a little per match
  sq := p->'squad';
  select last_stats into prev from public.sixes_devices where device = d;
  if jsonb_typeof(sq) = 'array' then
    for pl in select * from jsonb_array_elements(sq) loop
      for k in select * from jsonb_object_keys(coalesce(pl->'s', '{}'::jsonb)) loop
        nv := (pl->'s'->>k)::numeric;
        if nv > 99.5 or nv < 0 then flag := true; reasons := reasons || 'stats out of range'; end if;
        pv := (prev->(pl->>'id')->>k)::numeric;
        if pv is not null and nv - pv > 6 then flag := true; reasons := reasons || 'stats jumped'; end if;
      end loop;
    end loop;
  end if;

  v_verdict := case when reject then 'rejected' when flag then 'flagged' else 'ok' end;
  update public.sixes_matches set finished_at = now(), balls = legal, runs = v_runs, wkts = wk, sixes = sx, verdict = v_verdict,
    reasons = (select array_agg(distinct x) from unnest(reasons) x), log = L where id = m.id;
  update public.sixes_devices set matches = matches + 1, flags = flags + case when v_verdict = 'ok' then 0 else 1 end,
    last_stats = case when jsonb_typeof(sq) = 'array' then (select jsonb_object_agg(e->>'id', e->'s') from jsonb_array_elements(sq) e) else last_stats end
    where device = d;

  -- Hall of Fame / Shame totals come from verified matches only (the game can't send its own numbers)
  if v_verdict = 'ok' then
    select coalesce(sum(case when (e->>'r')::int = 6 then 1 else 0 end), 0), coalesce(sum((e->>'r')::int), 0) into hs_six, hs_runs
      from jsonb_array_elements(L) e where e->>'side' = 'bat';
    select count(*) filter (where rr >= 50 and rr < 100), count(*) filter (where rr >= 100), count(*) filter (where outd and rr = 0), count(*) filter (where outd and rr = 0 and bf <= 1)
      into hs_fifty, hs_hund, hs_duck, hs_gduck
      from (select e->>'inn' i, e->>'bi' bi, sum((e->>'r')::int) rr, bool_or(coalesce((e->>'o')::boolean, false)) outd, count(*) filter (where coalesce(e->>'x', '') <> 'wd') bf
            from jsonb_array_elements(L) e where e->>'side' = 'bat' group by 1, 2) x;
    select count(*) filter (where coalesce((e->>'o')::boolean, false)), count(*) filter (where e->>'x' in ('wd', 'nb')), count(*) filter (where (e->>'r')::int = 6)
      into hs_wk, hs_ext, hs_sxc from jsonb_array_elements(L) e where e->>'side' = 'bowl';
    select count(*) filter (where w >= 5), count(*) filter (where c >= 50) into hs_fifer, hs_atm
      from (select e->>'inn' i, e->>'wi' wi, count(*) filter (where coalesce((e->>'o')::boolean, false)) w,
                   sum((e->>'r')::int + case when e->>'x' in ('wd', 'nb') then 1 else 0 end) c
            from jsonb_array_elements(L) e where e->>'side' = 'bowl' group by 1, 2) y;
    for b in select * from jsonb_array_elements(L) loop
      if b->>'side' = 'bowl' then
        k := coalesce(b->>'inn', '0') || ':' || coalesce(b->>'wi', '0');
        s_now := case when coalesce((b->>'o')::boolean, false) then coalesce((streak->>k)::int, 0) + 1 else 0 end;
        if s_now > 0 and s_now % 3 = 0 then hs_hat := hs_hat + 1; end if;
        streak := streak || jsonb_build_object(k, s_now);
      end if;
    end loop;
    nm := left(coalesce(nullif(trim(p->>'name'), ''), 'Player'), 16);
    if not public.sixes_name_ok(nm) then nm := 'Player'; end if;
    insert into public.sixes_hall as h (device, name, matches, runs, sixes, fifties, hundreds, wkts, hattricks, fifers, ducks, golden_ducks, run_atm, extras, sixes_conceded)
    values (d, nm, 1, hs_runs, hs_six, hs_fifty, hs_hund, hs_wk, hs_hat, hs_fifer, hs_duck, hs_gduck, hs_atm, hs_ext, hs_sxc)
    on conflict (device) do update set name = case when excluded.name <> 'Player' then excluded.name else h.name end,
      matches = h.matches + 1, runs = h.runs + excluded.runs, sixes = h.sixes + excluded.sixes, fifties = h.fifties + excluded.fifties,
      hundreds = h.hundreds + excluded.hundreds, wkts = h.wkts + excluded.wkts, hattricks = h.hattricks + excluded.hattricks,
      fifers = h.fifers + excluded.fifers, ducks = h.ducks + excluded.ducks, golden_ducks = h.golden_ducks + excluded.golden_ducks,
      run_atm = h.run_atm + excluded.run_atm, extras = h.extras + excluded.extras, sixes_conceded = h.sixes_conceded + excluded.sixes_conceded,
      updated_at = now();
  end if;
  return jsonb_build_object('verdict', v_verdict, 'reasons', (select array_agg(distinct x) from unnest(reasons) x), 'runs', v_runs, 'wkts', wk);
end $function$
