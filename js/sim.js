// Cricket simulation. World: x (+ = off side for the right-hander), y (+ toward the striker), z up. Metres.
import { fx } from './data.js?v=2612312333';

export const R = 38, RING = 17, G = 9.81;   // small 6-a-side ground; RING = inner-circle radius around each set of stumps
// the inner ring is a 'stadium' shape: semicircles round each end's stumps joined by straight lines
const RING_HALF = 10;
export const ringDist = o => Math.hypot(o.x, Math.max(0, Math.abs(o.y) - RING_HALF));
export function ringPath(n = 128) {   // points around the ring, in order
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const a = i / n * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    pts.push({ x: c * RING, y: s * RING + (s >= 0 ? RING_HALF : -RING_HALF) });
  }
  pts.push({ ...pts[0] });   // close the straight on the +x side
  return pts;
}
// striker's feet: just outside leg stump (leg side = -x for a right-hander); bat grounds near middle stump
export const BAT_OFFSET = -0.5;
export const STANCE_Y = 0.45;   // feet sit behind the popping crease, back foot near the stumps
export const BAT = { x: BAT_OFFSET, y: 10, hand: 1 };
export const CONTACT_Y = 9.4, STUMPS_Y = 10.9, RELEASE_Y = -9;
export const BPO = 6, MAX_WKTS = 5, RETIRE = 31, PP_OVERS = 2, MAX_OVERS_PER_BOWLER = 2;
export const REACTION = 0.3;
export const DEG = Math.PI / 180;
export const rand = (a, b) => a + Math.random() * (b - a);
// seeded random (mulberry32): both players in a room roll the same fielding luck for a ball, so a result can be re-checked
export function seeded(seed) { let a = (seed >>> 0) || 1; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// a delivery from the other player: keep every value inside what the game can really produce
const LIM = { T: [0.7, 1.9], win: [0.45, 1.3], cx: [-1.95, 1.95], zc: [0.05, 2.2], turn: [-1.6, 1.6], swing: [-1.6, 1.6], extraZ: [0, 2], bx: [-2.6, 2.6], by: [-2.5, 9.8] };
export function sanitizeDelivery(d) {
  let bad = false;
  for (const k in LIM) { const v = d[k]; if (typeof v !== 'number' || !isFinite(v)) { if (k === 'T' || k === 'win') { d[k] = k === 'T' ? 1.1 : 1; bad = true; } continue; } const c = clamp(v, LIM[k][0], LIM[k][1]); if (c !== v) { d[k] = c; bad = true; } }
  if (!(d.t1 > 0.15 && d.t1 < d.T)) { d.t1 = clamp(d.t1 || d.T * 0.6, 0.2, d.T * 0.95); bad = true; }
  return bad;
}
// launch speed a shot of this tier can really have (with the strongest batter stats)
export function launchOk(tier, v) {
  const sp = Math.hypot(v.x, v.y, v.z);
  if (!isFinite(sp)) return false;
  if (tier === 'perfect') return sp >= 30.5 && sp <= 46;
  if (tier === 'block') return sp <= 7;
  if (tier === 'edge') return sp <= 25;
  return sp <= 36;
}
export const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export const lerp = (a, b, t) => a + (b - a) * t;
export const pick = a => a[(Math.random() * a.length) | 0];

// ---------- match conditions: pitch + weather (same for both sides; rooms share the host's roll) ----------
export const PITCHES = {
  flat:    { name: 'FLAT TRACK', icon: '🛣️', line: 'Batting paradise. Bowlers, pray.', tip: 'Stays good all match. Big totals either way.', win: 1.1, turn: 0.7, swing: 0.8 },
  green:   { name: 'GREEN TOP', icon: '🌱', line: 'Grass on it. Pacers will seam it and make it bounce.', tip: 'Nastiest early. Gets better for batting as the grass wears: bowl first?', paceWin: 0.86, swing: 1.6, turn: 0.8, seam: 0.17, paceBounce: 0.2 },
  dusty:   { name: 'DUSTY TURNER', icon: '🌵', line: 'Dry dust. Spinners will rip it square.', tip: 'Turns more every over. Batting second is hard: bat first?', spinWin: 0.84, turn: 1.7, paceWin: 1.02 },
  cracked: { name: 'UNEVEN BOUNCE', icon: '🧱', line: 'Cracks everywhere. Some shoot along the ground, some fly at your helmet.', tip: 'The cracks open up as it wears: bat first?', win: 0.92, uneven: 0.3, shooter: 0.08 }
};
export const WEATHERS = {
  sunny:    { name: 'SUNNY', icon: '☀️', line: 'Clear skies, true bounce.' },
  overcast: { name: 'OVERCAST', icon: '☁️', line: 'Heavy clouds. The ball will swing big and late.', swing: 1.8, paceWin: 0.9 },
  windy:    { name: 'WINDY', icon: '💨', line: 'Strong wind. Lofted shots drift; hit with it, not into it.', wind: true },
  dew:      { name: 'DEW', icon: '💧', line: 'Wet ball. Bowlers can\'t grip it, and it gets worse every over.', tip: 'Chasing is easier: bowl first?', night: true },
  drizzle:  { name: 'DRIZZLE', icon: '🌦️', line: 'Light rain, more on the way. Skiddy bounce, slow outfield, slippery hands.', skid: 0.14, catchPen: 0.1, drag: 5.2 }
};
export const COND = { pitch: 'flat', weather: 'sunny', night: false, wind: { x: 0, y: 0 }, wear: 0 };
// pref = { pitch, weather }: a key picks it, 'random' (or missing) rolls it. Dew forces a night match.
export function rollConditions(night, pref = {}) {
  const ws = Object.keys(WEATHERS).filter(k => !WEATHERS[k].night || night);
  const weather = WEATHERS[pref.weather] ? pref.weather : pick(ws);
  const c = { pitch: PITCHES[pref.pitch] ? pref.pitch : pick(Object.keys(PITCHES)), weather, night: !!night || !!WEATHERS[weather].night, wind: { x: 0, y: 0 } };
  // a drizzle gets heavier at some point and stops play for a bit (same moment for both players in a room)
  if (c.weather === 'drizzle') c.rainStop = { inn: Math.random() < 0.5 ? 0 : 1, f: rand(0.25, 0.7) };
  if (c.weather === 'windy') { const a = Math.random() * Math.PI * 2, m = rand(2.2, 4); c.wind = { x: Math.cos(a) * m, y: Math.sin(a) * m }; }
  return c;
}
export function setConditions(c) { Object.assign(COND, { pitch: 'flat', weather: 'sunny', night: false, wind: { x: 0, y: 0 }, wear: 0 }, c || {}); }
// wear: 0 = fresh pitch, 1 = last ball of the match. Pitches change as they wear; dew builds through a night match.
export function setWear(w) { COND.wear = clamp(w, 0, 1); }
export function dewLevel() { const w = COND.wear || 0; return COND.weather === 'dew' ? 0.4 + 0.6 * w : (COND.night && w > 0.5 ? (w - 0.5) * 0.7 : 0); }
export function condFx(isSpin) {
  const p = PC(), w = WC(), wear = COND.wear || 0;
  const o = { turn: (p.turn || 1) * (w.turn || 1), swing: (p.swing || 1) * (w.swing || 1),
    win: (p.win || 1) * (isSpin ? (p.spinWin || 1) : (p.paceWin || 1) * (w.paceWin || 1)),
    seam: 0, bounce: 0, uneven: p.uneven || 0, shooter: p.shooter || 0, scatter: w.scatter || 1, skid: w.skid || 0 };
  if (COND.pitch === 'dusty' && isSpin) { o.turn *= 1 + 0.5 * wear; o.win *= 1 - 0.1 * wear; }
  if (COND.pitch === 'green' && !isSpin) { o.seam = p.seam * (1 - 0.6 * wear); o.bounce = p.paceBounce * (1 - 0.5 * wear); o.win = 1 - (1 - o.win) * (1 - 0.6 * wear); }
  if (COND.pitch === 'cracked') { o.uneven *= 1 + 0.5 * wear; o.shooter *= 1 + 0.6 * wear; }
  if (COND.pitch === 'flat') o.win *= 1 - 0.04 * wear;
  const dew = dewLevel();
  if (dew) { o.scatter *= 1 + 0.7 * dew; o.turn *= 1 - 0.45 * dew; o.swing *= 1 - 0.3 * dew; o.win *= 1 + 0.1 * dew; }
  return o;
}
const PC = () => PITCHES[COND.pitch] || PITCHES.flat, WC = () => WEATHERS[COND.weather] || WEATHERS.sunny;

// ---------- field ----------
function rayToBoundary(theta, margin) {
  const dx = Math.sin(theta), dy = -Math.cos(theta), px = 0, py = BAT.y, r = R - margin;
  const b = px * dx + py * dy, c = px * px + py * py - r * r;
  return -b + Math.sqrt(b * b - c);
}
const INNER = [[22, 14], [-22, 14], [62, 14], [-62, 14], [98, 13], [-98, 13], [-150, 10], [150, 10]];
const DEEP = [12, -12, 40, -40, 70, -70, 105, -105, 150, -150];
// hist: 12 bins of where the batter has hit (-120..120 deg), used to place the deep fielders
// ---------- field presets + naming (canonical = right-handed batter) ----------
export const maxOutside = over => over < PP_OVERS ? 2 : 3;
export const isOutside = o => ringDist(o) > RING;
const polar = (a, d) => ({ x: +(Math.sin(a * DEG) * d).toFixed(2), y: +(BAT.y - Math.cos(a * DEG) * d).toFixed(2) });
const deepAt = a => { const d = rayToBoundary(a * DEG, 5); return { ...polar(a, d), deep: true }; };
const inAt = (a, d) => ({ ...polar(a, d), deep: false });
export const FIELD_PRESETS = {
  attack:   o => [inAt(150, 9), inAt(118, 10), inAt(55, 13), inAt(-35, 13)],
  balanced: o => [deepAt(42), deepAt(-42), inAt(18, 14), inAt(-75, 13)],
  defend:   o => maxOutside(o) > 2 ? [deepAt(50), deepAt(-50), deepAt(-8), inAt(20, 14)] : [deepAt(48), deepAt(-48), inAt(-18, 14), inAt(70, 13)],
  offside:  o => maxOutside(o) > 2 ? [deepAt(55), deepAt(15), deepAt(100), inAt(-40, 13)] : [deepAt(55), deepAt(100), inAt(25, 14), inAt(-45, 13)],
  legside:  o => maxOutside(o) > 2 ? [deepAt(-55), deepAt(-15), deepAt(-100), inAt(40, 13)] : [deepAt(-55), deepAt(-100), inAt(-25, 14), inAt(45, 13)]
};
export function posName(o) {
  const a = Math.atan2(o.x, BAT.y - o.y) / DEG, deep = isOutside(o), off = a >= 0, b = Math.abs(a);
  const T = off ? [['mid-off', 'long-off'], ['cover', 'deep cover'], ['point', 'deep point'], ['gully', 'third man'], ['slip', 'third man']]
                : [['mid-on', 'long-on'], ['mid-wicket', 'deep mid-wicket'], ['square leg', 'deep square'], ['short fine', 'fine leg'], ['leg slip', 'fine leg']];
  const i = b < 25 ? 0 : b < 60 ? 1 : b < 100 ? 2 : b < 140 ? 3 : 4;
  return T[i][deep ? 1 : 0];
}
export function makeField(over, hist) {
  const nDeep = over < PP_OVERS ? 2 : 3, out = [], pool = DEEP.slice();
  let guard = 0;
  while (out.length < nDeep && pool.length && guard++ < 50) {
    const w = pool.map(a => (hist ? hist[clamp(Math.floor((a + 120) / 20), 0, 11)] : 1) + 0.4);
    let r = Math.random() * w.reduce((s, v) => s + v, 0), i = 0;
    while (i < w.length - 1 && r > w[i]) r -= w[i++];
    const a = pool.splice(i, 1)[0];
    if (out.some(o => Math.abs(o.a - a) < 45)) continue;
    const th = (a + rand(-6, 6)) * DEG, d = rayToBoundary(th, 5);
    out.push({ a, x: Math.sin(th) * d, y: BAT.y - Math.cos(th) * d, deep: true });
  }
  const inner = INNER.slice().sort(() => Math.random() - 0.5);
  for (const [a, d] of inner) {
    if (out.length >= 4) break;
    if (out.some(o => Math.abs(o.a - a) < 35)) continue;
    out.push({ a, x: Math.sin(a * DEG) * d, y: BAT.y - Math.cos(a * DEG) * d, deep: false });
  }
  const maxOut = over < PP_OVERS ? 2 : 3; let outside = 0;
  for (const o of out) if (isOutside(o) && ++outside > maxOut) { const cy = clamp(o.y, -RING_HALF, RING_HALF), d = ringDist(o), k = (RING - 3) / d; o.x *= k; o.y = cy + (o.y - cy) * k; o.deep = false; }
  return out.map(o => ({ x: +o.x.toFixed(2), y: +o.y.toFixed(2), deep: o.deep }));
}

// ---------- deliveries ----------
// kinds per bowler style
const KIND_SETS = {
  pace: [['pace', 'PACE'], ['slower', 'SLOWER'], ['yorker', 'YORKER'], ['bouncer', 'BOUNCER']],
  med:  [['medium', 'MEDIUM'], ['slower', 'SLOWER'], ['yorker', 'YORKER']],
  OB:  [['offbreak', 'OFF BREAK'], ['flight', 'FLIGHTED'], ['arm', 'ARM BALL']],
  LB:  [['legbreak', 'LEG BREAK'], ['googly', 'GOOGLY'], ['flight', 'FLIGHTED']],
  SLA: [['sla', 'LEFT-ARM SPIN'], ['flight', 'FLIGHTED'], ['arm', 'ARM BALL']],
  LWS: [['chinaman', 'CHINAMAN'], ['wrongun', "WRONG'UN"], ['flight', 'FLIGHTED']]
};
export const kindsFor = b => KIND_SETS[b.style === 'spin' ? (b.spin || 'OB') : b.style];
// stock turn direction in world x (+x = off side of a right-hander): off-break turns into a RHB
const STOCK_TURN = { OB: -1, LB: 1, SLA: 1, LWS: -1 };
// target: {x, y} bounce point on the pitch (y < BAT.y). bowler: player
// speed 0..1 from the meter (>0.92 = overstep no-ball); swing in metres of lateral movement (+ = towards +x)
// around = bowling around the wicket (arm further from the stumps, wider angle in)
export const releaseX = (arm, around) => (arm === 'L' ? -1 : 1) * (around ? -0.78 : 0.5);
// turnOverride (m, world x): spin amount picked by the bowler. Movement now drifts the ball off the aimed line,
// so an unplanned heavy swing/turn can end up a wide.
export function makeDelivery(kind, target, bowler, scatterMul = 1, speed = 0.6, swing = 0, around = false, turnOverride = null) {
  const sp = clamp(speed, 0, 1);
  const pm = fx.paceMul(bowler), sc = fx.scatter(bowler) * scatterMul * lerp(0.8, 1.4, sp) * condFx(bowler.style === 'spin').scatter, tm = fx.turnMul(bowler);
  const stock = STOCK_TURN[bowler.spin || 'OB'];
  const d = { kind, manualSwing: turnOverride === 'swing', rx: releaseX(bowler.arm, around), around: !!around, rz: 2.15, turn: 0, extraZ: 0.3, win: 1, leftArm: bowler.arm === 'L' };
  let T = 1;
  switch (kind) {
    case 'pace': T = rand(0.92, 1.0) * pm; d.win = 0.88; break;
    case 'medium': T = rand(1.05, 1.12) * pm; break;
    case 'slower': T = rand(1.22, 1.3); d.win = 0.9; d.extraZ = 0.7; break;
    case 'yorker': T = rand(0.95, 1.02) * pm; d.win = 0.74; target = { x: target.x, y: BAT.y - 0.6 }; break;
    case 'bouncer': T = rand(0.95, 1.02) * pm; d.win = 0.9; target = { x: target.x, y: BAT.y - 11.5 }; break;
    case 'offbreak': case 'legbreak': case 'sla': case 'chinaman':
      T = rand(1.25, 1.36); d.turn = 0.38 * stock * tm; d.extraZ = 1.1; d.win = kind === 'legbreak' || kind === 'chinaman' ? 0.93 : 0.97; break;
    case 'googly': case 'wrongun': T = rand(1.25, 1.34); d.turn = -0.32 * stock * tm; d.extraZ = 1.1; d.win = 0.82; break;
    case 'flight': T = rand(1.38, 1.48); d.turn = 0.25 * stock * tm; d.extraZ = 1.6; d.win = 1.02; break;
    case 'arm': T = rand(1.08, 1.15); d.extraZ = 0.6; d.win = 0.85; break;
  }
  const isSpin = bowler.style === 'spin';
  const cf = condFx(isSpin), turnC = cf.turn, swingC = cf.swing;
  d.turn *= turnC;
  d.win *= cf.win;
  if (turnOverride === 'swing') turnOverride = null;
  if (turnOverride != null) d.turn = turnOverride * tm * turnC;
  d.T = T * lerp(1.12, 0.9, sp);
  d.speed = sp; d.noBall = sp > 0.92;
  d.kmh = Math.round(isSpin ? 74 + sp * 22 : bowler.style === 'pace' ? 122 + sp * 30 + (bowler.s.BWL - 70) * 0.5 : 104 + sp * 22);
  if (kind === 'slower') d.kmh = Math.round(d.kmh * 0.78);
  d.swing = isSpin ? 0 : clamp(swing, -1, 1) * 0.45 * fx.turnMul(bowler) * swingC;
  if (d.swing) d.win *= 0.94;
  const drift = (turnOverride != null || d.manualSwing) ? (d.turn + d.swing) * 0.75 : 0;
  const line = clamp(target.x + rand(-sc, sc) + drift, -1.9, 1.9);          // where it will pass the batter
  const bounceDist = clamp(BAT.y - (target.y + rand(-sc, sc) * 2), 0.4, 12);
  d.by = BAT.y - bounceDist;
  // straight path from the hand to (line - turn); the spin then takes it onto the line after pitching.
  // swing curves it late in the air (see ballAt), so it still lands where intended.
  const k1 = (d.by - RELEASE_Y) / (CONTACT_Y - RELEASE_Y);
  d.bx = lerp(d.rx, line - d.turn, k1);
  d.cx = line;
  d.zc = kind === 'yorker' || bounceDist < 1 ? 0.12 : bounceDist > 10 ? 1.65 : 0.3 + bounceDist * 0.06;
  d.event = null;   // something the pitch did, for commentary and the bounce puff
  if (kind !== 'yorker') {
    if (cf.seam) { const dev = rand(-1, 1) * cf.seam; d.cx = clamp(line + dev, -1.9, 1.9); if (Math.abs(dev) > 0.11) d.event = 'seam'; }   // green top: moves off the seam after pitching
    if (cf.bounce) d.zc += cf.bounce;
    if (cf.uneven) {
      const r = Math.random();
      if (r < cf.shooter) { d.zc = 0.08; d.event = 'shooter'; }                       // keeps dead low
      else if (r > 1 - cf.shooter) { d.zc = Math.min(1.75, d.zc + 0.5); d.event = 'kick'; }                  // spits off a crack
      else d.zc = Math.max(0.1, d.zc + rand(-1, 1) * cf.uneven);
    }
    if (cf.skid) d.zc = Math.max(0.1, d.zc - cf.skid);
  }
  if (isSpin && Math.abs(d.turn) > 0.8) d.event = 'rip';
  d.onStumps = Math.abs(d.cx) < 0.2 && d.zc < 0.72;
  const d1 = d.by - RELEASE_Y, d2 = CONTACT_Y - d.by;
  d.t1 = d.T * d1 / (d1 + d2);
  d.bounceDist = bounceDist;
  return d;
}
export function ballAt(d, t) {
  if (t <= d.t1) {
    const u = clamp(t / d.t1, 0, 1);
    const sw = d.swing || 0;
    return { x: lerp(d.rx, d.bx - sw, u) + sw * u * u, y: lerp(RELEASE_Y, d.by, u), z: d.rz * (1 - u) + d.extraZ * Math.sin(Math.PI * u) };
  }
  const t2 = d.T - d.t1 || 1e-3;
  if (t <= d.T) {
    const u = (t - d.t1) / t2;
    return { x: lerp(d.bx, d.cx, u), y: lerp(d.by, CONTACT_Y, u), z: d.zc * Math.sin(u * Math.PI / 2) };
  }
  const vy = (CONTACT_Y - d.by) / t2, vx = (d.cx - d.bx) / t2, e = t - d.T;
  return { x: d.cx + vx * e, y: CONTACT_Y + vy * e, z: Math.max(0.05, d.zc + 0.8 * e - 4 * e * e) };
}

// ---------- AI bowling ----------
// wide: past the off-side guideline (0.89m), or drifting down the leg side behind the batter
export const WIDE_OFF = 0.89, WIDE_LEG = 0.62;   // leg: passing behind the batter's legs
export function isWide(d, batterHand) {
  const off = d.cx * batterHand;          // + = batter's off side
  return off > WIDE_OFF || off < -WIDE_LEG || d.zc > 1.9;
}
export function botDelivery(bowler, over, scatterMul) {
  const kinds = kindsFor(bowler);
  const w = bowler.style === 'spin' ? [0.55, 0.25, 0.2] : bowler.style === 'pace' ? [0.5, 0.2, 0.18, 0.12] : [0.6, 0.25, 0.15];
  let r = Math.random(), k = kinds[0][0];
  for (let i = 0; i < kinds.length; i++) if ((r -= w[i]) <= 0) { k = kinds[i][0]; break; }
  const onLine = Math.random() < 0.5;
  const off = BAT.hand;   // aim outside the batter's off stump
  let tx = onLine ? rand(-0.12, 0.12) : off * (Math.random() < 0.8 ? rand(0.2, 0.65) : rand(-0.45, -0.2));
  if (Math.random() < 0.045) tx = Math.random() < 0.5 ? off * rand(0.95, 1.25) : -off * rand(0.7, 0.95);   // the odd wide
  const ty = BAT.y - rand(3, 7.5) - over * 0.1;
  const speed = Math.random() < 0.03 ? 0.95 : rand(0.35, 0.88);
  const swing = bowler.style === 'spin' ? 0 : (Math.random() < 0.5 ? 0 : (Math.random() < 0.5 ? -1 : 1) * rand(0.4, 1));
  return makeDelivery(k, { x: tx, y: ty }, bowler, scatterMul, speed, swing, Math.random() < 0.2);
}

// ---------- batting ----------
// returns tier from timing error dt (s)
// half-widths (seconds) of each timing zone around the perfect moment
export function timingZones(D, batter, bowler, assistMul = 1) {
  const w = D.win * fx.windowMul(batter) * fx.bowlerPressure(bowler) * assistMul;
  return { perfect: 0.055 * w, good: 0.11 * w, ok: 0.165 * w, edge: 0.225 * w };
}
export function timingTier(dt, D, batter, bowler, defend, assistMul = 1) {
  const w = D.win * fx.windowMul(batter) * fx.bowlerPressure(bowler) * assistMul;
  const a = Math.abs(dt);
  const Z = timingZones(D, batter, bowler, assistMul);
  let tier = a <= Z.perfect ? 'perfect' : a <= Z.good ? 'good' : a <= Z.ok ? 'ok' : a <= Z.edge ? 'edge' : 'miss';
  if (defend && tier !== 'miss') tier = a <= 0.2 * w ? 'block' : 'edge';
  return tier;
}
// aim: {theta, loft}. returns launch velocity
export const hand = b => b && b.bat === 'L' ? -1 : 1;
export const mirrorHomes = (homes, h) => h > 0 ? homes : homes.map(o => ({ ...o, x: -o.x }));
export function shotVelocity(tier, dt, aim, D, batter) {
  let theta = aim.theta, v, elev, big = false;
  if (tier === 'block') { theta += rand(-10, 10) * DEG; v = rand(3, 6); elev = 2 * DEG; }
  else if (tier === 'edge') { theta = (dt < 0 ? -1 : 1) * hand(batter) * rand(130, 172) * DEG; v = rand(14, 24); elev = (Math.random() < 0.55 ? rand(-6, 3) : rand(6, 22)) * DEG; }
  else {
    const pw = { perfect: 1, good: 0.78, ok: 0.42 }[tier] * fx.powerMul(batter);
    const err = { perfect: 3, good: 9, ok: 16 }[tier] * fx.dirErrMul(batter);
    const bias = { perfect: 0, good: 7, ok: 16 }[tier] * Math.sign(dt) * hand(batter);
    theta += (rand(-err, err) + bias) * DEG;
    let p = pw;
    if (D.kind === 'yorker' && aim.loft > 0.4) p *= 0.8;
    if (tier === 'perfect') { elev = (30 + 14 * aim.loft) * DEG; v = Math.max(31, 34 * fx.powerMul(batter)); big = true; }   // sweet spot = six, every time
    else if (D.kind === 'bouncer' && aim.loft < 0.4) { elev = rand(55, 72) * DEG; v = rand(13, 17); }
    else if (aim.loft < 0.4) { elev = (rand(2, 6) + (tier === 'ok' ? 9 : 0)) * DEG; v = 15 + 15 * p; }
    else { elev = (18 + 30 * aim.loft + (tier === 'ok' ? 12 : 0)) * DEG; v = tier === 'ok' ? 9 + 21 * p : 10 + 22 * p; big = tier === 'perfect'; }
  }
  return { v: { x: v * Math.cos(elev) * Math.sin(theta), y: -v * Math.cos(elev) * Math.cos(theta), z: v * Math.sin(elev) }, big };
}

// fielders: [{x,y,role:'field'|'keeper'|'bowler', pl}]
const reactOf = f => f.role === 'keeper' ? 0.08 : REACTION;
export function simulate(p0, v0, tier, fielders, forced, rng = Math.random) {
  const dt = 1 / 60, path = [];
  let x = p0.x, y = p0.y, z = p0.z, vx = v0.x, vy = v0.y, vz = v0.z, air = true, rolling = false, cross = -1, kind = null, land = -1;
  for (let i = 0; i < 600; i++) {
    path.push({ t: i * dt, x, y, z, air });
    if (cross < 0 && Math.hypot(x, y) > R) { cross = i; kind = air ? 'six' : 'four'; }
    if (kind === 'four' && Math.hypot(x, y) > R + 1.3) break;
    if (kind === 'six' && z <= 0) { land = i; break; }
    if (rolling) { const sp = Math.hypot(vx, vy); if (sp < 0.3) vx = vy = 0; else { const k = Math.max(0, sp - (WC().drag || 3.6) * dt) / sp; vx *= k; vy *= k; } }
    else { vz -= G * dt; if (air && z > 0.5) { vx += COND.wind.x * 0.5 * dt; vy += COND.wind.y * 0.5 * dt; } }   // wind pushes lofted shots
    x += vx * dt; y += vy * dt; z += vz * dt;
    if (!rolling && z <= 0 && kind !== 'six') {
      z = 0; air = false; const kk = vz > -4 ? 0.82 : 0.7;
      vz = -vz * 0.38; vx *= kk; vy *= kk;
      if (vz < 1.2) { vz = 0; rolling = true; }
      path[path.length - 1].bounce = true;
    }
  }
  const lastIdx = cross >= 0 ? cross : path.length - 1;
  let best = null;
  for (let i = 3; i <= lastIdx && !best; i++) {
    const s = path[i];
    if (!(s.air ? s.z < 2.9 && (s.z > 0.25 || i > 20) : s.z < 1.0)) continue;
    for (let f = 0; f < fielders.length; f++) {
      const fl = fielders[f], reach = fl.role === 'keeper' ? 2.4 : s.air ? 1.7 : 2.0;
      const tReq = reactOf(fl) + Math.max(0, Math.hypot(fl.x - s.x, fl.y - s.y) - reach) / fx.runSpeed(fl.pl);
      if (tReq <= s.t) { best = { i, f, tReq, margin: s.t - tReq, s }; break; }
    }
  }
  const res = { path, cross, land, tier, runs: 0, kind: kind || 'run', fielder: -1, p0, v0 };
  if (best && (cross < 0 || best.i < cross)) {
    Object.assign(res, { fielder: best.f, ti: best.i, margin: best.margin, tReq: best.tReq });
    const fl = fielders[best.f];
    if (best.s.air) {
      const sp = Math.hypot(path[Math.max(0, best.i - 1)].x - best.s.x, path[Math.max(0, best.i - 1)].y - best.s.y) * 60;
      // regulation catches stick; only hard, last-second chances go down
      const base = fl.role === 'keeper' ? 0.88 : best.margin > 0.6 ? 0.97 : best.margin > 0.25 ? 0.91 : 0.72;
      const p = clamp(base + fx.catchBonus(fl.pl) - Math.min(0.2, Math.max(0, sp - 24) * 0.015) - (WC().catchPen || 0), 0.4, 0.98);
      res.kind = rng() < p ? 'caught' : 'dropped';
      res.runs = res.kind === 'dropped' ? (rng() < 0.6 ? 1 : 0) : 0;
    } else {
      const s = best.s, throwT = 0.4 + Math.hypot(s.x, s.y - BAT.y) / 28, total = s.t + throwT;
      res.kind = 'run'; res.throwT = throwT;
      res.runs = tier === 'block' ? 0 : clamp(Math.floor((total - 0.6) / 2.6), 0, 3);
    }
  } else if (kind === 'six') {
    res.runs = 6; const L = path[land >= 0 ? land : path.length - 1];
    res.dist = Math.round(Math.hypot(L.x - BAT.x, L.y - BAT.y));
  } else if (kind === 'four') res.runs = 4;
  if (forced) { res.kind = forced.kind; res.runs = forced.runs; if (forced.dist) res.dist = forced.dist; }
  // timeline
  if (res.fielder >= 0) {
    const s = path[res.ti];
    if (res.kind === 'caught') res.end = s.t + 1.4;
    else if (res.kind === 'dropped') res.end = s.t + 1.6;
    else res.end = Math.max(s.t + (res.throwT || 1) + 0.3, res.runs * 1.4 + 0.4);
  } else if (res.kind === 'six') res.end = Math.min(path[path.length - 1].t + 1.2, 5);
  else if (res.kind === 'four') res.end = path[path.length - 1].t + 1.0;
  else res.end = 2;
  if (res.fielder < 0 && cross >= 0) {
    let b = 0, bd = 1e9; const c = path[cross];
    fielders.forEach((f, i) => { if (f.role === 'field') { const d = Math.hypot(f.x - c.x, f.y - c.y); if (d < bd) { bd = d; b = i; } } });
    res.chaser = b;
  }
  return res;
}
export function hitBallPos(h, t, fielders) {
  const path = h.path;
  if (h.fielder >= 0 && t >= path[h.ti].t) {
    const fl = fielders[h.fielder], s = path[h.ti], since = t - s.t;
    if (h.kind === 'caught') return { x: fl.x, y: fl.y, z: 1.6 };
    if (h.kind === 'dropped') return { x: fl.x + 1.2, y: fl.y + 0.6, z: Math.max(0.05, 1.4 - since * 3) };
    if (since < 0.4) return { x: fl.x, y: fl.y, z: 1.2 };
    const u = clamp((since - 0.4) / ((h.throwT || 1) - 0.4), 0, 1);
    return { x: lerp(fl.x, 0, u), y: lerp(fl.y, BAT.y + 0.6, u), z: 1.2 + Math.sin(u * Math.PI) * 3 };
  }
  return path[Math.min(path.length - 1, Math.floor(t * 60))];
}

// ---------- AI batting ----------
// decides timing tier + aim for the bot batter against delivery D
export function botShot(D, batter, bowler, fielders, need) {
  let diff = 0;
  if (D.kind === 'yorker' && D.onStumps) diff += 0.25;
  if (D.kind === 'bouncer') diff += 0.12;
  if (D.kind === 'slower' || D.kind === 'flight') diff += 0.12;
  if (D.bounceDist > 4.5 && D.bounceDist < 7.5) diff += 0.1;
  if (D.bounceDist < 2 && D.kind !== 'yorker') diff -= 0.15;
  if (D.bounceDist > 8 && D.kind !== 'bouncer') diff -= 0.1;
  diff += ((bowler.s.BWL + bowler.s.ACC) / 2 - 70) / 100;
  diff += clamp((1 - (D.win || 1)) * 1.1, -0.12, 0.3);   // tough conditions (narrower timing window) hurt the bot too
  const skill = (batter.s.TIM * 0.6 + batter.s.PLC * 0.4 - 70) / 100 + (need && need.read || 0);   // read: has seen this kind of ball from this bowler before
  const pMiss = clamp(0.12 + diff * 0.6 - skill, 0.04, 0.6);
  const pEdge = clamp(0.1 + diff * 0.3 - skill * 0.5, 0.03, 0.35);
  const rest = 1 - pMiss - pEdge;
  const pPerf = rest * clamp(0.22 + skill * 1.2, 0.08, 0.45), pGood = rest * 0.45;
  let r = Math.random(), tier;
  if ((r -= pMiss) < 0) tier = 'miss'; else if ((r -= pEdge) < 0) tier = 'edge'; else if ((r -= pPerf) < 0) tier = 'perfect'; else if ((r -= pGood) < 0) tier = 'good'; else tier = 'ok';
  if (isWide(D, hand(batter)) && Math.random() < 0.65) tier = 'miss';
  if (need && need.freeHit) tier = tier === 'miss' ? 'ok' : tier;
  const sgn = Math.random() < 0.5 ? -1 : 1;
  const dt = sgn * ({ perfect: 0.02, good: 0.07, ok: 0.12, edge: 0.18, miss: 0.3 }[tier]);
  // aggression from required rate
  const tough = (D.win || 1) < 0.9 || D.event === 'rip' || D.event === 'seam';   // respects a nasty pitch unless the chase demands it
  const aggr = clamp(0.35 + (need ? (need.rpb - 1.2) * 0.25 : 0.1) + (batter.s.POW - 70) / 80 - (tough ? 0.15 : 0), 0.1, 0.95);
  const loft = Math.random() < aggr ? rand(0.45, 1) : 0;
  // aim at the biggest gap
  const ang = fielders.filter(f => f.role === 'field' && (loft > 0 ? f.deep : !f.deep || true)).map(f => Math.atan2(f.x - BAT.x, BAT.y - f.y));
  let bestT = 0, bestGap = -1;
  for (let a = -110; a <= 110; a += 10) {
    const th = a * DEG, gap = ang.length ? Math.min(...ang.map(b => Math.abs(b - th))) : 1;
    const score = gap + rand(0, 0.25) - Math.abs(th) * 0.05;
    if (score > bestGap) { bestGap = score; bestT = th; }
  }
  return { tier, dt, aim: { theta: bestT, loft, defend: false } };
}
