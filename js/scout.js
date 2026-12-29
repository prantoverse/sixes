// Scouting: the bot quietly learns how this player bats and bowls, from past balls only (never the current input).
// Used in vs Bot only (Quick Smash stays fixed so the leaderboard is fair; rooms are human vs human).
// Kept mild on purpose: it leans towards what works, it never only does that.

const KEY = 'sixes_scout';
let S = load();

function blank() { return { v: 1, bat: {}, sec: new Array(12).fill(0), early: 0, nT: 0, bowl: {}, nB: 0, nBat: 0 }; }
function load() { try { const j = JSON.parse(localStorage.getItem(KEY)); if (j && j.v === 1) return j; } catch (e) {} return blank(); }
function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} }

// a ball's "class": pace or spin, length band, at the stumps or not
const SPIN = new Set(['offbreak', 'legbreak', 'googly', 'sla', 'chinaman', 'wrongun', 'flight', 'arm']);
export function classOf(D) {
  if (!D) return null;
  const st = SPIN.has(D.kind) ? 's' : 'p', b = D.bounceDist;
  const len = D.kind === 'yorker' || b < 2 ? 'Y' : b < 4.5 ? 'F' : b < 7.5 ? 'G' : 'S';
  return st + len + (D.onStumps ? 'S' : 'O') + (D.kind === 'slower' || D.kind === 'flight' ? 'v' : '');
}

// new match: older habits count for less
export function newMatch() {
  const k = 0.85;
  for (const t of [S.bat, S.bowl]) for (const c in t) for (const f in t[c]) t[c][f] *= k;
  S.sec = S.sec.map(v => v * k); S.early *= k; S.nT *= k; S.nB *= k; S.nBat *= k;
  save();
}

// ---------- the human batting ----------
// runs: off the bat; out; beaten: swung and missed, or played and missed; dt: swing timing (negative = early)
export function noteBat(D, { runs, out, beaten, dt, theta }) {
  const c = classOf(D); if (!c) return;
  const r = S.bat[c] || (S.bat[c] = { n: 0, runs: 0, bad: 0 });
  r.n++; r.runs += runs; r.bad += (out ? 3 : 0) + (beaten ? 1 : 0) + (runs === 0 && !out ? 0.3 : 0);
  if (dt != null && Math.abs(dt) < 0.5) { S.early += dt < 0 ? 1 : -1; S.nT++; }
  if (theta != null && runs > 0) S.sec[Math.max(0, Math.min(11, Math.floor((theta * 180 / Math.PI + 120) / 20)))] += runs >= 4 ? 2 : 1;
  S.nBat++; save();
}
// how much trouble a class gives this player (smoothed so a couple of balls don't decide anything)
function trouble(c) {
  const r = S.bat[c]; if (!r) return 0;
  const n = r.n + 4, bad = r.bad / n, rpb = (r.runs + 4 * 1.4) / n;
  return bad * 1.2 - (rpb - 1.4) * 0.35;
}
// confidence: how much the bot has seen of this player (0..1)
const conf = () => Math.min(1, S.nBat / 36);

// bot bowling: take a few ordinary deliveries and lean towards the kind that troubles this player
// make: () => delivery. Returns one of them. last: the previous delivery this over (for set-ups)
let overLens = [];   // lengths bowled this over (reset at the start of each over)
export function pickDelivery(make, last, level = 0) {
  if (!last) overLens = [];
  const d = choose(make, last, level);
  overLens.push(classOf(d)[1]); return d;
}
// hard limits so it never feels rigged: no length three balls running, no more than three of one length in an over
function tooMuch(c) { const L = c[1], n = overLens.length; return (n >= 2 && overLens[n - 1] === L && overLens[n - 2] === L) || overLens.filter(x => x === L).length >= 3; }
function choose(make, last, level) {
  const lean = conf() * Math.min(0.55, 0.42 + level * 0.008);   // chance this ball is "thought about" at all
  const first = make();
  if (Math.random() > lean && !tooMuch(classOf(first))) return first;
  const cands = [first, make(), make(), make()];
  while (cands.every(d => tooMuch(classOf(d))) && cands.length < 12) cands.push(make());
  const tend = S.nT > 6 ? S.early / S.nT : 0;   // > 0: usually early, < 0: usually late
  const lastC = last ? classOf(last) : '';
  const score = d => {
    const c = classOf(d); let s = trouble(c) - (tooMuch(c) ? 9 : 0);
    if (tend > 0.25) s += (d.kind === 'slower' || d.kind === 'flight' ? 0.25 : 0) + (d.T - 0.9) * 0.3;   // early? take pace off
    if (tend < -0.25) s += (d.kind === 'yorker' || d.kind === 'pace' ? 0.15 : 0) - (d.T - 0.9) * 0.3;  // late? hurry him
    if (lastC && lastC[1] === 'S' && c[1] === 'Y') s += 0.25;   // the old bouncer-then-yorker
    if (lastC && c === lastC) s -= 0.2;   // don't be predictable
    return s + Math.random() * 0.35;      // and stay a little random
  };
  let best = cands[0], bs = -1e9;
  for (const d of cands) { const s = score(d); if (s > bs) { bs = s; best = d; } }
  return best;
}

// bot field: this innings' shots plus a little of the player's usual scoring zones
export function fieldHist(hist) {
  const tot = S.sec.reduce((a, b) => a + b, 0); if (tot < 8) return hist;
  const w = conf() * 5;   // at most about what five shots there this innings would add
  return hist.map((h, i) => h + S.sec[i] / tot * w);
}

// ---------- the human bowling ----------
export function noteBowl(D) {
  const c = classOf(D); if (!c) return;
  S.bowl[c] = S.bowl[c] || { n: 0 }; S.bowl[c].n++; S.nB++; save();
}
// bot batting: a ball of the kind this player bowls a lot is a little easier to read
export function readBonus(D, last) {
  const c = classOf(D); if (!c || S.nB < 8) return 0;
  const f = (S.bowl[c] ? S.bowl[c].n : 0) / S.nB;
  let b = Math.max(0, Math.min(0.06, (f - 0.1) * 0.25)) * Math.min(1, S.nB / 30);
  if (last && classOf(last) === c) b += 0.025;   // same again? he's seen it
  return b;
}

export function resetScout() { S = blank(); save(); }
export const scoutState = () => S;
