// Squad data: player generation, ratings, progression, storage.
export const ATTRS = ['TIM', 'POW', 'PLC', 'BWL', 'ACC', 'FLD'];
export const ROLE_NAME = { BAT: 'Batter', WK: 'Keeper', AR: 'All-rounder', FAST: 'Fast bowler', SPIN: 'Spinner' };

// street-cricket nicknames: unique per squad
const NICK = ['Tufan', 'Bijli', 'Chhakka', 'Dhoom', 'Pataka', 'Jhor', 'Rocket', 'Baagh', 'Agun', 'Danpite', 'Ghurni', 'Jadu', 'Shonar', 'Tornado', 'Boom', 'Gully',
  'Fuchka', 'Jhalmuri', 'Chotpoti', 'Rosogolla', 'Kancha Morich', 'Ilish', 'Mishti', 'Singara', 'Lungi', 'Gamchha', 'Rickshaw', 'Tempo', 'Bhoot', 'Haowa', 'Dhakai',
  'Chocolate', 'Pagla', 'Lal Mia', 'Kala Pahar', 'Chikon', 'Motu', 'Tokai', 'Bulbul', 'Golla', 'Batasha', 'Halim', 'Pitha', 'Shutki', 'Doi', 'Bakorkhani', 'Bombay Toast',
  'Load Shedding', 'Jam', 'Torkari', 'Uncle', 'Nana', 'Chacha', 'Mama', 'Kakku', 'Senior', 'Junior', 'Captain', 'Professor', 'Doctor', 'Hero', 'Chinaman'];
const FIRST = ['Rakib', 'Sajid', 'Nayeem', 'Tanvir', 'Imon', 'Rasel', 'Shuvo', 'Arif', 'Mahin', 'Ridoy', 'Sohel', 'Jisan', 'Opu', 'Rony', 'Babu', 'Polash', 'Mithun', 'Nafis', 'Zubair', 'Anik', 'Hridoy', 'Sabbir', 'Fahim', 'Rifat', 'Tushar', 'Sakil', 'Rumel', 'Ovi'];

const rint = (a, b) => Math.round(a + Math.random() * (b - a));
const pick = a => a[(Math.random() * a.length) | 0];

const TEMPL = {
  BAT:  { TIM: [68, 76], POW: [66, 75], PLC: [64, 72], BWL: [30, 44], ACC: [34, 48], FLD: [56, 70] },
  WK:   { TIM: [62, 70], POW: [56, 66], PLC: [60, 68], BWL: [20, 30], ACC: [28, 38], FLD: [68, 76] },
  AR:   { TIM: [60, 68], POW: [60, 70], PLC: [56, 64], BWL: [58, 66], ACC: [60, 68], FLD: [60, 70] },
  FAST: { TIM: [36, 48], POW: [40, 55], PLC: [36, 46], BWL: [70, 78], ACC: [64, 72], FLD: [56, 66] },
  SPIN: { TIM: [38, 50], POW: [36, 48], PLC: [40, 50], BWL: [68, 76], ACC: [66, 74], FLD: [56, 66] }
};
const WEIGHTS = {
  BAT:  { TIM: .35, POW: .3, PLC: .25, FLD: .1 },
  WK:   { TIM: .25, POW: .15, PLC: .2, FLD: .4 },
  AR:   { TIM: .2, POW: .15, PLC: .1, BWL: .25, ACC: .2, FLD: .1 },
  FAST: { BWL: .45, ACC: .4, FLD: .1, TIM: .05 },
  SPIN: { BWL: .45, ACC: .4, FLD: .1, TIM: .05 }
};

let uid = 0;
export function makeName(used) {
  let nick, first;
  for (let i = 0; i < 60; i++) { nick = pick(NICK); if (!used || !used.has('n:' + nick)) break; }
  for (let i = 0; i < 60; i++) { first = pick(FIRST); if (!used || !used.has('f:' + first)) break; }
  if (used) { used.add('n:' + nick); used.add('f:' + first); }
  return nick + ' ' + first;
}
export function genPlayer(role, bonus = 0, usedNames) {
  const name = makeName(usedNames);
  const t = TEMPL[role], s = {};
  for (const k of ATTRS) s[k] = Math.min(95, rint(t[k][0], t[k][1]) + bonus);
  const style = role === 'SPIN' ? 'spin' : role === 'FAST' ? 'pace' : role === 'AR' ? (Math.random() < 0.5 ? 'pace' : 'spin') : 'med';
  const p = { id: Date.now().toString(36) + (uid++) + Math.random().toString(36).slice(2, 5), name, role, style, s, xp: {}, games: 0, runs: 0, wkts: 0, sixes: 0 };
  assignHands(p);
  return p;
}
// handedness: ~22% left-handed bats, ~10% 'Zulu' (bat one hand, bowl the other)
export function assignHands(p) {
  if (p.bat) return p;
  p.bat = Math.random() < 0.22 ? 'L' : 'R';
  p.zulu = Math.random() < 0.1;
  p.arm = p.zulu ? (p.bat === 'L' ? 'R' : 'L') : p.bat;
  if (p.style === 'spin') p.spin = p.arm === 'L' ? (Math.random() < 0.75 ? 'SLA' : 'LWS') : (Math.random() < 0.6 ? 'OB' : 'LB');
  return p;
}
// cricket shorthand: RHB/LHB and RAF/LAF/RAM/LAM/OB/LB/SLA/LWS
export const batTag = p => (p.bat || 'R') + 'HB';
export function bowlTag(p) {
  if (p.style === 'spin') return p.spin || 'OB';
  return (p.arm || 'R') + 'A' + (p.style === 'pace' ? 'F' : 'M');
}
export const BOWL_NAME = { RAF: 'Right-arm fast', LAF: 'Left-arm fast', RAM: 'Right-arm medium', LAM: 'Left-arm medium', OB: 'Off-break', LB: 'Leg-break', SLA: 'Slow left-arm', LWS: 'Left-arm wrist spin' };
export function ovr(p) {
  const w = WEIGHTS[p.role]; let v = 0;
  for (const k in w) v += Math.floor(p.s[k]) * w[k];
  return Math.round(v);
}
export function attrLabel(p, k) {
  if (k === 'BWL') return p.style === 'spin' ? 'SPN' : 'PAC';
  if (k === 'FLD' && p.role === 'WK') return 'KPR';
  return k;
}
export function tier(o) { return o >= 80 ? 'elite' : o >= 72 ? 'gold' : o >= 64 ? 'silver' : 'bronze'; }
export const canBowl = p => p.role !== 'WK';
export const isBowler = p => p.role === 'FAST' || p.role === 'SPIN';

export function genPool() {
  const used = new Set();
  return ['BAT', 'BAT', 'WK', 'WK', 'AR', 'AR', 'FAST', 'FAST', 'SPIN', 'SPIN'].map(r => genPlayer(r, 0, used));
}
export function botSquad(level = 0) {
  const used = new Set();
  return ['BAT', 'BAT', 'AR', 'WK', 'FAST', 'SPIN'].map(r => genPlayer(r, level, used));
}
// squad rule: 6 players, at least 1 keeper, at least 2 specialist bowlers
export function squadProblem(sq) {
  if (sq.length !== 6) return 'Pick 6 players (' + sq.length + '/6)';
  const keepers = sq.filter(p => p.role === 'WK').length;
  if (!keepers) return 'You need a wicket-keeper';
  if (keepers > 1) return 'Only one wicket-keeper allowed';
  if (sq.filter(isBowler).length < 2) return 'You need at least 2 bowlers (fast or spin)';
  return null;
}

// ---- storage ----
const KEY = 'sixes_v2';
export function loadProfile() {
  let p = null;
  try { p = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) {}
  if (!p || !p.pool || p.pool.length !== 10) {
    p = { pool: genPool(), squad: [], record: { w: 0, l: 0, t: 0 }, name: '' };
    const auto = [p.pool[0], p.pool[1], p.pool[2], p.pool[4], p.pool[6], p.pool[8]];
    p.squad = auto.map(x => x.id);
    saveProfile(p);
  }
  let fixed = false;
  for (const pl of p.pool) if (!pl.bat) { assignHands(pl); fixed = true; }
  const used = new Set();
  for (const pl of p.pool) {
    const nick = pl.name.split(' ').slice(0, -1).join(' '), first = pl.name.split(' ').pop();
    if (used.has('n:' + nick) || used.has('f:' + first)) { pl.name = makeName(used); fixed = true; }
    else { used.add('n:' + nick); used.add('f:' + first); }
  }
  if (fixed) saveProfile(p);
  return p;
}
export function saveProfile(p) { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch (e) {} }
export function squadOf(profile) { return profile.squad.map(id => profile.pool.find(p => p.id === id)).filter(Boolean); }

// ---- progression ----
// stats: { [playerId]: { runs, balls, fours, sixes, wkts, overs, conceded, catches } }
export function progress(profile, stats) {
  const ups = [];
  for (const pl of profile.pool) {
    const m = stats[pl.id]; if (!m) continue;
    pl.games++; pl.runs += m.runs || 0; pl.wkts += m.wkts || 0; pl.sixes += m.sixes || 0;
    const add = (k, v) => {
      if (v <= 0) return;
      const before = Math.floor(pl.s[k]);
      pl.s[k] = Math.min(99, pl.s[k] + v);
      const after = Math.floor(pl.s[k]);
      if (after > before) ups.push({ name: pl.name, k: attrLabel(pl, k), d: after - before, v: after });
    };
    add('TIM', (m.runs || 0) / 20 + (m.balls ? 0.3 : 0));
    add('POW', (m.sixes || 0) * 0.6);
    add('PLC', (m.fours || 0) * 0.5 + (m.runs || 0) / 40);
    add('BWL', (m.wkts || 0) * 0.8 + (m.dots || 0) * 0.12 + (m.overs ? 0.3 : 0));
    if (m.overs) add('ACC', Math.max(0, (10 - (m.conceded || 0) / m.overs) * 0.12) + (m.wkts || 0) * 0.25);
    add('FLD', (m.catches || 0) * 0.8 + (m.fielded || 0) * 0.1 + 0.1);
  }
  saveProfile(profile);
  return ups;
}

// ---- stat -> gameplay effects ----
export const fx = {
  windowMul: b => 0.78 + (b.s.TIM - 40) / 60 * 0.45,          // TIM 70 ≈ 1.0
  powerMul: b => 1 + (b.s.POW - 70) * 0.008,
  dirErrMul: b => Math.max(0.4, 1 + (70 - b.s.PLC) * 0.025),
  paceMul: w => 1 - (w.s.BWL - 70) * 0.004,                  // <1 = quicker
  turnMul: w => w.s.BWL / 70,
  scatter: w => (100 - w.s.ACC) * 0.005,                     // metres
  bowlerPressure: w => 1 - ((w.s.BWL + w.s.ACC) / 2 - 70) * 0.004, // shrinks batter window
  runSpeed: f => 6.4 + f.s.FLD * 0.016,
  catchBonus: f => (f.s.FLD - 70) * 0.006
};
