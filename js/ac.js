// Anti-cheat client: every match gets a server ticket; at the end the ball-by-ball log goes to the server,
// which checks it (timing, totals, what each shot could really do) and only then lets a score onto the leaderboard.
let CFG = null, DEV = null, cur = null;
const h = () => ({ apikey: CFG.supabaseKey, Authorization: 'Bearer ' + CFG.supabaseKey, 'Content-Type': 'application/json' });
const rpc = (fn, p) => fetch(CFG.supabaseUrl + '/rest/v1/rpc/' + fn, { method: 'POST', headers: h(), body: JSON.stringify({ p }) })
  .then(r => r.ok ? r.json() : r.text().then(t => { throw new Error(fn + ' ' + r.status + ' ' + t.slice(0, 80)); }));

export function initAC(cfg, device) { CFG = cfg; DEV = device; }
export const acOn = () => !!(CFG && CFG.supabaseUrl && CFG.supabaseKey && DEV);

// a new match: ask for a ticket (in the background; the game never waits for it)
export function acBegin(mode, overs, session) {
  cur = { mode, overs, t0: performance.now(), log: [], ticket: null, verdict: null };
  if (!acOn()) return;
  const c = cur;
  c.ticketP = rpc('sixes_match_begin', { device: DEV, session, mode, overs }).then(r => { if (r && r.match) c.ticket = r.match; return c.ticket; }).catch(() => null);
}
// one ball. side = what the human was doing ('bat' | 'bowl' | '')
export function acBall(b) {
  if (!cur) return;
  const e = { t: Math.round(performance.now() - cur.t0), inn: b.inn, side: b.side, r: b.r | 0, x: b.x || null, o: !!b.o, bi: b.bi, wi: b.wi };
  if (b.side === 'bat') { e.tier = b.tier || null; if (b.dt != null && isFinite(b.dt)) e.dt = Math.round(b.dt * 10000) / 10000; }
  cur.log.push(e);
}
// end of match: send the log; resolves to { verdict: 'ok' | 'flagged' | 'rejected', reasons }
export async function acEnd(extra) {
  const c = cur; if (!c) return null;
  if (!acOn()) return null;
  const ticket = c.ticket || await c.ticketP;
  if (!ticket) { c.verdict = { verdict: 'offline' }; return c.verdict; }
  try { c.verdict = await rpc('sixes_match_end', { device: DEV, match: ticket, log: c.log, ...extra }); }
  catch (e) { c.verdict = { verdict: 'offline' }; }
  return c.verdict;
}
export const acVerdict = () => cur && cur.verdict;
// leaderboard: the server writes the score from its own verified copy of the match
export async function acPost(name) {
  const c = cur; if (!c || !acOn()) throw new Error('offline');
  if (!c.verdict) await new Promise(r => setTimeout(r, 1200));
  const ticket = c.ticket || await c.ticketP;
  if (!ticket) throw new Error('offline');
  const r = await rpc('sixes_post_score', { device: DEV, match: ticket, name });
  if (r && r.ok) return true;
  const err = new Error((r && r.error) || 'refused'); err.reasons = r && r.reasons; throw err;
}
