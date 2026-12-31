// SIXES — game flow, input, modes, HUD. patiHash prototype.
import { initRender, render, snapCamera, shake, crowdCheer, burstConfetti, setTeams, screenToGround, worldToScreen, setQuality, setAutoQuality, onQuality, getQuality, setLook, pitchPuff, setWearLook, ceremony, screenShow, screenScore, screenLive, fireworksShow, fireworksStop, STANDS, standAt, setRainLevel, setCovers } from './render.js?v=2612312333';
import * as SIM from './sim.js?v=2612312333';
import { BAT, BPO, MAX_WKTS, RETIRE, PP_OVERS, MAX_OVERS_PER_BOWLER, STUMPS_Y, CONTACT_Y, clamp, lerp, rand, pick, DEG } from './sim.js?v=2612312333';
import { loadProfile, saveProfile, squadOf, botSquad, ovr, tier, attrLabel, ATTRS, ROLE_NAME, squadProblem, canBowl, isBowler, progress, batTag, bowlTag, BOWL_NAME } from './data.js?v=2612312333';
import { joinRoom, makeCode } from './net.js?v=2612312333';
import * as SC from './scout.js?v=2612312333';
import { initAC, acBegin, acBall, acEnd, acPost } from './ac.js?v=2612312333';
import { initTracking, track } from './track.js?v=2612312333';

const CFG = window.SIXES_CONFIG || {};
CFG.localRooms = new URLSearchParams(location.search).has('localroom');
const $ = id => document.getElementById(id);
initRender($('game'));
let profile = loadProfile();
let oversSetting = 6;

// ================= audio =================
const AU = { ctx: null, muted: false, noise: null };
function audioUnlock() {
  if (AU.ctx) { if (AU.ctx.state === 'suspended') AU.ctx.resume(); return; }
  try {
    AU.ctx = new (window.AudioContext || window.webkitAudioContext)();
    const len = AU.ctx.sampleRate * 2, b = AU.ctx.createBuffer(1, len, AU.ctx.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1; AU.noise = b;
  } catch (e) { AU.ctx = null; }
}
function env(g, t, peak, a, d) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d); }
function noise(t, dur, peak, type, freq, q) { const a = AU.ctx, s = a.createBufferSource(); s.buffer = AU.noise; const f = a.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q || 1; const g = a.createGain(); env(g, t, peak, Math.min(0.3, dur * 0.2), dur); s.connect(f); f.connect(g); g.connect(a.destination); s.start(t, Math.random()); s.stop(t + dur + 0.4); }
function tone(t, f0, f1, dur, peak, type) { const a = AU.ctx, o = a.createOscillator(); o.type = type || 'sine'; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur); const g = a.createGain(); env(g, t, peak, 0.004, dur); o.connect(g); g.connect(a.destination); o.start(t); o.stop(t + dur + 0.05); }
function sfx(k) {
  if (!AU.ctx || AU.muted) return; const t = AU.ctx.currentTime;
  if (k === 'bat') { tone(t, 900, 200, 0.12, 0.5, 'triangle'); noise(t, 0.05, 0.4, 'highpass', 2500); }
  if (k === 'big') { tone(t, 600, 120, 0.2, 0.7, 'triangle'); noise(t, 0.08, 0.6, 'highpass', 1800); tone(t + 0.02, 110, 30, 0.7, 0.8); }
  if (k === 'crowd') { noise(t, 2.2, 0.35, 'bandpass', 900, 0.6); noise(t + 0.1, 1.8, 0.2, 'bandpass', 1700, 0.8); }
  if (k === 'ooh') noise(t, 1.0, 0.18, 'bandpass', 600, 1);
  if (k === 'stumps') { for (let i = 0; i < 4; i++) noise(t + i * 0.05, 0.08, 0.5, 'bandpass', 2000 + i * 400, 3); tone(t, 300, 80, 0.3, 0.3, 'square'); }
  if (k === 'bounce') tone(t, 180, 90, 0.06, 0.2);
  if (k === 'catch') tone(t, 220, 120, 0.08, 0.4);
  if (k === 'woosh') noise(t, 0.18, 0.15, 'bandpass', 1200, 2);
  if (k === 'step') noise(t, 0.04, 0.08, 'lowpass', 400);
}
function setAssist(v) { profile.assist = v; saveProfile(profile); $('assistBtn').classList.toggle('off', !v); $('assistBtn').title = 'Batting guide (path line, timing ring, wider window) ' + (v ? 'ON' : 'OFF'); const m = $('assistMenu'); if (m) m.textContent = 'Batting guide: ' + (v ? 'ON' : 'OFF'); }
$('mute').onclick = e => { e.stopPropagation(); audioUnlock(); AU.muted = !AU.muted; $('mute').textContent = AU.muted ? '🔇' : '🔊'; };

// ================= state =================
const TEAM_COL = [[0x1fbf5f, 0xe8323c], [0x2f6bff, 0xffe14a]];
let M = null;                 // match
let state = 'menu', st = 0, stateT0 = 0, now = 0, timeScale = 1, lastReal = performance.now();
// scouting is vs Bot only: Quick Smash stays the same for everyone (leaderboard), rooms are two humans
const scouting = () => !!(M && M.mode === 'bot');
let prevD = null;
let D = null, HIT = null, swung = false, pending = null, swingT = -1, botPlan = null, launchedAt = 0;
let ptr = null, bowlKind = null, bowlTarget = null, swingAim = { theta: 0, loft: 0, block: false };
let trail = [], trailA = 0, hitFlags = {}, stumpsHit = null, resultWait = 0;
let fielders = [];
let room = null, remoteRes = null, remoteBowl = null;
const me = { id: Math.random().toString(36).slice(2, 10), name: '' };

const cur = () => M.inn[M.cur];
const batTeam = () => M.teams[cur().bat];
const bowlTeam = () => M.teams[cur().bowl];
const striker = () => batTeam().players[cur().striker];
const bowlerP = () => bowlTeam().players[cur().curBowler];
const nonStriker = () => batTeam().players[cur().non];
const mixedPair = () => (striker().bat || 'R') !== (nonStriker().bat || 'R') ? 1.25 : 1;
function setState(s) { state = s; st = 0; stateT0 = now; }
function gameNow() { return now + (performance.now() - lastReal) / 1000 * timeScale; }
const localBats = () => M && batTeam().side === 'human';
const localBowls = () => M && bowlTeam().side === 'human';
const ppOv = () => M ? M.pp : PP_OVERS;                                   // quick smash: 1-over powerplay
const fo = over => over < ppOv() ? 0 : Math.max(over, PP_OVERS);          // over as the field rules see it

// ================= match setup =================
function team(name, players, side, ci) { return { name, players, side, col: TEAM_COL[ci] }; }
function newInnings(bat, bowl, target) {
  return {
    bat, bowl, target, runs: 0, wkts: 0, balls: 0, sixes: 0, fours: 0, perfects: 0, longest: 0,
    b: M.teams[bat].players.map(() => ({ runs: 0, balls: 0, fours: 0, sixes: 0, out: false, retired: false })),
    striker: 0, non: 1, queue: [2, 3, 4, 5], fig: {}, curBowler: -1, lastBowler: -1, overBalls: [], over: 0,
    hist: new Array(12).fill(1), homes: null, done: false
  };
}
const TRANS_LINES = ['Pitch-e jacchi… 🏏', 'Stump pute dewa hocche…', 'Helmet-er fita bandha hocche ⛑️', 'Crowd jaiga nicche 🏟️', 'Umpire coin khujche 🪙', 'Captain-er pep talk cholche 📣'];
function startMatch(mode, teams, firstBat, overs) {
  // scene transition: lets go of any text box / held keys from the lobby, then walks out
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  keys.clear(); tapKeys.clear(); kbPending = false;
  hideAll(); $('transLine').textContent = pick(TRANS_LINES); $('transScr').classList.add('show');
  setTimeout(() => { $('transScr').classList.remove('show'); realStartMatch(mode, teams, firstBat, overs); }, 1100);
}
function realStartMatch(mode, teams, firstBat, overs) {
  M = { mode, teams, overs, inn: [], cur: 0, stats: {}, result: null, pp: mode === 'smash' ? 1 : PP_OVERS, to: [false, false], cond: pendingCond || SIM.rollConditions(isNight()) };
  if (mode === 'bot') SC.newMatch();
  pendingCond = null; SIM.setConditions(M.cond); setLook(M.cond); updateCondChip();
  M.t0 = performance.now();
  acBegin(mode, overs, null);
  track('match_start', mode, { overs, pitch: M.cond.pitch, weather: M.cond.weather, night: !!M.cond.night });
  M.inn.push(newInnings(firstBat, 1 - firstBat, null));
  hideAll(); $('hud').classList.remove('hide'); $('quit').classList.remove('hide'); $('sledgeBtn').classList.remove('hide'); $('quit').textContent = mode === 'room' ? '⏱' : '⏸';
  fx_ = []; trail = []; trailA = 0;
  beginInnings();
}
function beginInnings() {
  if (M && !M.reported) { M.reported = true; const { p, w } = condText(M.cond); banner(p.icon + ' ' + p.name, w.icon + ' ' + w.name + (M.cond.weather === 'windy' ? ' ' + windKmh(M.cond) + ' km/h' : '') + ' · ' + p.line, '#0b5d2e'); }
  const I = cur();
  setTeams(M.teams[I.bowl].col[0], M.teams[I.bowl].col[1], M.teams[I.bat].col[0], M.teams[I.bat].col[1]);
  fielders = [];
  const bt = M.teams[I.bat];
  ticker(bt.players[0].name + ' and ' + bt.players[1].name + ' walk out for ' + bt.name + (I.target ? '. Target: ' + I.target + '.' : '.'));
  updateHUD();
  startOver();
}
function mstat(p) { return M.stats[p.id] || (M.stats[p.id] = { runs: 0, balls: 0, fours: 0, sixes: 0, wkts: 0, overs: 0, conceded: 0, dots: 0, catches: 0, fielded: 0 }); }

// ================= overs & bowlers =================
function eligibleBowlers(I) {
  const t = M.teams[I.bowl];
  return t.players.map((p, i) => i).filter(i => canBowl(t.players[i]) && i !== I.lastBowler && Math.floor(((I.fig[i] || {}).balls || 0) / BPO) < MAX_OVERS_PER_BOWLER);
}
function botPickBowler(I) {
  const t = M.teams[I.bowl]; let el = eligibleBowlers(I);
  if (!el.length) el = t.players.map((p, i) => i).filter(i => canBowl(t.players[i]) && i !== I.lastBowler);
  // reads the conditions: spin on a turner (more as it wears), pace on a green top or under cloud; dew hurts spinners
  const c = SIM.COND, cfit = p => p.style === 'spin' ? (c.pitch === 'dusty' ? 22 + 20 * c.wear : 0) - (c.pitch === 'green' || c.weather === 'overcast' ? 12 : 0) - SIM.dewLevel() * 15
                                   : p.style === 'pace' ? (c.pitch === 'green' ? 20 - 10 * c.wear : 0) + (c.weather === 'overcast' ? 15 : 0) + (c.pitch === 'cracked' ? 8 : 0) : 0;
  const score = i => t.players[i].s.BWL + t.players[i].s.ACC + cfit(t.players[i]);
  el.sort((a, b) => score(b) - score(a));
  // keep the best one for the last over if possible
  return el[0];
}
function startOver() {
  const I = cur(), side = bowlTeam().side;
  if (side === 'bot') { I.curBowler = botPickBowler(I); beginOver(); }
  else if (side === 'human') { setState('picking'); showBowlerPicker(I, i => { I.curBowler = i; beginOver(); }); }   // idle state: don't rebuild the picker every frame
  else { setState('await_bowl'); hint('Waiting for opponent to bowl…'); }
}
function beginOver(homes) {
  const I = cur();
  updateWear();
  const keep = I.customField && I.homes && I.homes.filter(SIM.isOutside).length <= SIM.maxOutside(fo(I.over));
  I.homes = homes || (keep ? I.homes : SIM.makeField(fo(I.over), scouting() && bowlTeam().side === 'bot' ? SC.fieldHist(I.hist) : I.hist));
  prevD = null;
  placeFielders(I);
  if (rainDue(I)) { rainDelay(); return; }
  overIntro();
}
function overIntro() {
  const I = cur();
  setState('overstart');
  const last = I.over === M.overs - 1;
  banner('OVER ' + (I.over + 1), I.over < ppOv() ? 'POWERPLAY · max 2 out' : last ? 'LAST OVER!' : I.over === ppOv() ? 'POWERPLAY DONE · field spreads' : bowlerP().name, I.over < ppOv() ? '#ff3d6e' : '#111', 1800);
  updateHUD();
}
function placeFielders(I) {
  const ft = M.teams[I.bowl];
  let k = ft.players.findIndex(p => p.role === 'WK');
  if (k < 0 || k === I.curBowler) k = ft.players.findIndex((p, i) => i !== I.curBowler);
  const others = ft.players.map((p, i) => i).filter(i => i !== k && i !== I.curBowler);
  const old = fielders, hs = SIM.mirrorHomes(I.homes, SIM.hand(striker()));
  BAT.hand = SIM.hand(striker()); BAT.x = SIM.BAT_OFFSET * BAT.hand;
  fielders = [0, 1, 2, 3].map(j => ({ x: old[j] ? old[j].x : hs[j].x, y: old[j] ? old[j].y : hs[j].y, hx: hs[j].x, hy: hs[j].y, deep: hs[j].deep, role: 'field', pl: ft.players[others[j]], pose: 'idle' }));
  // keeper: just off-side of the stumps; up close to spinners, back for pace
  const kx = 0.35 * SIM.hand(striker()), ky = ft.players[I.curBowler].style === 'spin' ? 12.4 : 14.6;
  fielders.push({ x: kx, y: ky, hx: kx, hy: ky, role: 'keeper', pl: ft.players[k], pose: 'crouch' });
  const la = ft.players[I.curBowler].arm === 'L';
  fielders.push({ x: la ? -0.7 : 0.7, y: -24, hx: la ? -0.9 : 0.9, hy: -7.5, role: 'bowler', pl: ft.players[I.curBowler], pose: 'idle', leftArm: la });
}
// flip the field when a batter of the other hand is on strike
let lastHand = 1;
function applyHand(announce) {
  if (!M || fielders.length < 6 || !cur().homes) return;
  const h = SIM.hand(striker()), hs = SIM.mirrorHomes(cur().homes, h);
  BAT.hand = h; BAT.x = SIM.BAT_OFFSET * h;
  for (let j = 0; j < 4; j++) { fielders[j].hx = hs[j].x; fielders[j].hy = hs[j].y; }
  fielders[4].hx = 0.35 * h;
  if (announce && h !== lastHand) ticker((h < 0 ? 'Left-hander' : 'Right-hander') + ' on strike. Field flips!');
  lastHand = h;
}
function walkHome(dt, sp) {
  if (fielders.length < 6) return;
  for (let i = 0; i < 5; i++) {
    const f = fielders[i], dx = f.hx - f.x, dy = f.hy - f.y, d = Math.hypot(dx, dy);
    if (d > 0.05) { const m = Math.min(d, sp * dt); f.x += dx / d * m; f.y += dy / d * m; f.pose = d > 0.4 ? 'run' : (f.role === 'keeper' ? 'crouch' : 'idle'); f.face = d > 0.4 ? Math.atan2(dx, dy) : null; }
    else { f.pose = f.role === 'keeper' ? 'crouch' : 'idle'; f.face = null; }
  }
}
function snapHome() { for (let i = 0; i < 5; i++) { const f = fielders[i]; f.x = f.hx; f.y = f.hy; f.face = null; f.pose = f.role === 'keeper' ? 'crouch' : 'idle'; } }

// ================= bowling =================
let runupMic = 0;
function startDelivery(d) {
  runupMic = 0;
  umpSignal = null;
  prevD = D; D = d; HIT = null; swung = false; pending = null; swingT = -1; botPlan = null; remoteRes = null; resultWait = 0; acTier = null; acDt = null;
  applyHand(false); snapHome();
  fielders[5].x = d.rx * 1.4; fielders[5].y = -24;
  $('bowlbar').classList.add('hide'); hint('');
  setState('runup');
}
let bowlSwing = 0, meterOn = false, meterT0 = 0, kbTarget = null, bowlAround = false;
// which side of the stumps the bowler runs in (+x or -x); non-striker stands on the other side
const runSide = () => { const rx = D && state !== 'await_bowl' && state !== 'overstart' ? D.rx : SIM.releaseX(bowlerP() ? bowlerP().arm : 'R', localBowls() ? bowlAround : false); return Math.sign(rx) || 1; };
function meterVal() { const x = ((now - meterT0) / 1.15) % 2; return x < 1 ? x : 2 - x; }
// bowling flow: aim (drag/arrows) -> movement gauge (tap) -> speed meter (tap) -> bowl
let bowlStage = 'aim', moveT0 = 0, moveSlot = 0;
const MOVE_N = 5, MOVE_DWELL = 0.17;            // slots: 0 ⇇ heavy left · 1 ← · 2 • · 3 → · 4 ⇉ heavy right (screen directions)
// hollow fan of arrows (like a hand-drawn fan): outer = cutters / big turn, inner = swing / turn, middle = straight
const FAN = [[112, 122, 108, 88, 80, 66, 24, 62], [122, 122, 120, 92, 108, 62, 76, 38], [130, 122, 130, 90, 130, 52, 130, 20]];
FAN.push(FAN[1].map((v, i) => i % 2 ? v : 260 - v), FAN[0].map((v, i) => i % 2 ? v : 260 - v));
function arrowPath(c, w = 6.5, head = 13) {
  const P = t => { const u = 1 - t; return [u*u*u*c[0] + 3*u*u*t*c[2] + 3*u*t*t*c[4] + t*t*t*c[6], u*u*u*c[1] + 3*u*u*t*c[3] + 3*u*t*t*c[5] + t*t*t*c[7]]; };
  const L = [], R = []; let last, tan;
  for (let i = 0; i <= 24; i++) {
    const t = i / 24, p = P(t), q = P(Math.min(1, t + 0.01)), r = P(Math.max(0, t - 0.01));
    tan = [q[0] - r[0], q[1] - r[1]]; const n = Math.hypot(...tan); tan = [tan[0] / n, tan[1] / n];
    const nx = -tan[1], ny = tan[0], ww = w * (0.7 + 0.3 * t);
    if (i < 24) { L.push([p[0] + nx * ww, p[1] + ny * ww]); R.push([p[0] - nx * ww, p[1] - ny * ww]); }
    last = p;
  }
  const nx = -tan[1], ny = tan[0], hw = w + 7;
  const pts = [...L, [last[0] + nx * hw, last[1] + ny * hw], [last[0] + tan[0] * head, last[1] + tan[1] * head], [last[0] - nx * hw, last[1] - ny * hw], ...R.reverse()];
  return 'M' + pts.map(p => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join('L') + 'Z';
}
function buildFan(spin, svg = $('moveSvg')) {
  const lab = spin ? ['BIG TURN', 'TURN', 'STRAIGHT', 'TURN', 'BIG TURN'] : ['CUTTER', 'SWING', 'STRAIGHT', 'SWING', 'CUTTER'];
  const lx = [30, 70, 130, 190, 230];
  svg.innerHTML = FAN.map((c, i) => '<path class="mv' + (i % 4 === 0 ? ' heavy' : '') + '" d="' + arrowPath(c) + '"/>').join('') +
    lab.map((t, i) => '<text x="' + lx[i] + '" y="' + (i === 2 ? 142 : i % 4 === 0 ? 84 : 142) + '" text-anchor="middle">' + t + '</text>').join('');
}
function moveIdx() { const k = Math.floor((now - moveT0) / MOVE_DWELL) % (2 * MOVE_N - 2); return k < MOVE_N ? k : 2 * MOVE_N - 2 - k; }
function startMove() { buildFan(bowlerP().style === 'spin'); bowlStage = 'move'; meterOn = true; moveT0 = now; $('move').classList.remove('hide'); hint(isTouch ? 'TAP to lock the movement' : 'SPACE to lock the movement'); }
function lockMove() { moveSlot = moveIdx() - 2; $('move').classList.add('hide'); bowlStage = 'speed'; startMeter(); }
function bowlTap() { if (bowlStage === 'move') lockMove(); else if (bowlStage === 'speed') lockMeter(); }
function startMeter() { meterOn = true; meterT0 = now; $('meter').classList.remove('hide'); hint(isTouch ? 'TAP to bowl · stop before the red!' : 'SPACE to bowl · stop before the red!'); }
function lockMeter() { const sp = meterVal(); meterOn = false; bowlStage = 'aim'; $('meter').classList.add('hide'); const t = bowlTarget || kbTarget; bowlTarget = null; humanBowl(t, sp); }
function lengthZone(t, spin) {
  const bd = BAT.y - t.y;
  return bd < 1.3 ? 'YORKER' : bd < 3.2 ? 'FULL' : bd < 6.5 ? 'GOOD LENGTH' : bd < 9.5 ? 'SHORT' : spin ? 'LONG HOP' : 'BOUNCER';
}
function humanBowl(target, speed = 0.6) {
  profile.bowledBalls = (profile.bowledBalls || 0) + 1; if (profile.bowledBalls <= 3) saveProfile(profile);
  const b = bowlerP(), spin = b.style === 'spin', lvl = Math.abs(moveSlot), dirW = -Math.sign(moveSlot);   // screen-left = +x
  const zone = lengthZone(target, spin), stock = { OB: -1, LB: 1, SLA: 1, LWS: -1 }[b.spin || 'OB'];
  let kind, sw = 0, turn = null, label = '';
  if (spin) {
    turn = dirW * (lvl === 2 ? 0.45 : lvl === 1 ? 0.25 : 0.04);
    const against = lvl > 0 && Math.sign(turn) !== stock;
    kind = against ? 'googly' : speed < 0.25 ? 'flight' : ({ OB: 'offbreak', LB: 'legbreak', SLA: 'sla', LWS: 'chinaman' })[b.spin || 'OB'];
    label = against ? ({ OB: 'DOOSRA', LB: 'GOOGLY', SLA: 'ARM BALL', LWS: "WRONG'UN" })[b.spin || 'OB'] : lvl === 2 ? 'BIG TURN' : lvl === 1 ? 'TURN' : 'STRAIGHTER ONE';
  } else {
    kind = zone === 'YORKER' ? 'yorker' : zone === 'BOUNCER' ? 'bouncer' : speed < 0.3 ? 'slower' : b.style === 'pace' ? 'pace' : 'medium';
    const toLeg = dirW * SIM.hand(striker()) < 0;     // moving into the batter's legs
    if (lvl === 2) { turn = dirW * 0.38; label = toLeg ? 'OFF CUTTER' : 'LEG CUTTER'; }       // cutters grip off the pitch
    else { sw = dirW * (lvl === 1 ? 0.6 : 0); turn = 'swing'; label = lvl === 1 ? (toLeg ? 'IN-SWING' : 'OUT-SWING') : 'SEAM UP'; }
    if (kind === 'slower') label = 'SLOWER · ' + label;
  }
  const d = SIM.makeDelivery(kind, target, b, mixedPair() * (lvl === 2 ? 1.3 : 1), speed, sw, bowlAround, turn);
  d.label = label; moveSlot = 0;
  // cutters and big-turners come out slower and loopier
  if (lvl === 2) { const k = spin ? 1.07 : 1.12; d.T *= k; d.t1 *= k; d.kmh = Math.round(d.kmh / k); d.win *= 0.92; if (spin) d.extraZ += 0.3; }
  if (room) { d.seed = (Math.random() * 4294967296) >>> 0; room.send('bowl', { D: d, bowler: cur().curBowler, homes: cur().homes, over: cur().over, ball: cur().balls }); }
  startDelivery(d);
}
function showBowlUI() {
  meterOn = false; bowlStage = 'aim'; $('meter').classList.add('hide'); $('move').classList.add('hide');
  $('sideBtn').textContent = bowlAround ? 'AROUND THE WICKET' : 'OVER THE WICKET';
  $('sideBtn').onclick = e => { e.stopPropagation(); bowlAround = !bowlAround; showBowlUI(); };
  const tip = (profile.bowledBalls || 0) < 3;
  $('bh').textContent = tip ? (isTouch ? 'Drag the target: length picks the ball (yorker · bouncer…) · let go · tap the swing · tap the speed' : '🖱️ Drag the target · click for the arrow · click for the speed (or keys: ←→↑↓ aim · SPACE · R side · F field)') : '';
  if (!kbTarget) kbTarget = { x: 0.15 * SIM.hand(striker()), y: BAT.y - 5 };
  $('bowlbar').classList.remove('hide');
}

// ================= batting =================
function aimFrom(p) {
  // short flick (<~45px) = along the ground, anything longer = LOFT (longer = higher)
  const dx = p.x - p.sx, dy = p.y - p.sy, len = Math.hypot(dx, dy), unit = Math.min(innerWidth, innerHeight) * 0.18;
  return { theta: clamp(Math.atan2(-dx, dy), -150 * DEG, 150 * DEG), len, defend: len < 14, loft: len < 45 ? 0 : clamp(0.45 + (len - 45) / unit * 0.55, 0.45, 1) };
}
function humanSwing(aim, tAt) {
  swung = true; swingT = now; swingAim = { theta: aim.theta, loft: aim.loft, block: aim.defend };
  const dt = ((tAt != null ? tAt : gameNow()) - stateT0) - D.T;
  const tier = SIM.timingTier(dt, D, striker(), bowlerP(), aim.defend, assistMul());
  lastSwingDt = dt; acTier = tier; acDt = dt;
  showTiming(tier, dt); sfx('woosh');
  if (tier !== 'miss') pending = { tier, dt, aim };
}
function doLaunch(tier, dt, aim) {
  const b = SIM.ballAt(D, Math.min(st, D.T + 0.05));
  const p0 = { x: b.x, y: b.y, z: Math.max(0.3, b.z) };
  const { v, big } = SIM.shotVelocity(tier, dt, aim, D, striker());
  if (tier !== 'block' && tier !== 'edge') cur().hist[clamp(Math.floor((aim.theta / DEG + 120) / 20), 0, 11)] += 1;
  startHit(SIM.simulate(p0, v, tier, room ? simField() : fielders, null, room && D.seed != null ? SIM.seeded(D.seed) : Math.random), big);
  if (room && localBats()) room.send('res', { launch: { p0, v, tier, big, dt }, kind: HIT.kind, runs: HIT.runs, dist: HIT.dist || 0, extra: D.noBall ? 'nb' : null });
}
function startHit(h, big) {
  HIT = h; HIT.big = big || h.kind === 'six';
  if (h.tier === 'perfect') { cur().perfects++; career(batTeam(), 'perfects'); }
  sfx(h.kind === 'six' || h.tier === 'perfect' ? 'big' : 'bat');
  if (h.tier === 'perfect') { comic(pop(['PERFECT!'], ['EKDOM PERFECT!', 'KHAAAS!']), '#ffe14a', 30, false, '58%'); timeScale = h.kind === 'six' ? 0.35 : 1; }
  trail = []; trailA = 1; hitFlags = {};
  for (const f of fielders) { f.sx = f.x; f.sy = f.y; }
  setState('hit');
}

// ================= input =================
const cv = $('game');
cv.addEventListener('pointerdown', e => {
  audioUnlock();
  if (!M) return;
  if (localBats() && (state === 'await_bowl' || state === 'runup' || state === 'delivery' || state === 'overstart') && !swung) {
    ptr = { sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY, mode: 'bat' };
  } else if (localBowls() && state === 'await_bowl' && (meterOn || !fxBusy())) {
    if (meterOn) { bowlTap(); return; }
    ptr = { sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY, mode: 'bowl' };
    bowlTarget = clampTarget(screenToGround(e.clientX, e.clientY));
  } else return;
  try { cv.setPointerCapture(e.pointerId); } catch (_) {}
});
cv.addEventListener('pointermove', e => {
  if (!ptr) return; ptr.x = e.clientX; ptr.y = e.clientY;
  if (ptr.mode === 'bowl') bowlTarget = clampTarget(screenToGround(e.clientX, e.clientY)) || bowlTarget;
});
cv.addEventListener('pointerup', () => {
  if (!ptr) return; const p = ptr; ptr = null;
  if (p.mode === 'bat') { if (state === 'delivery' && !swung) humanSwing(aimFrom(p)); }
  else if (p.mode === 'bowl' && state === 'await_bowl' && bowlTarget) { kbTarget = bowlTarget; startMove(); }
});
cv.addEventListener('pointercancel', () => { ptr = null; bowlTarget = null; });
// ---- keyboard ----
const isTouch = matchMedia('(pointer: coarse)').matches;
const keys = new Set(); let kbPending = false, tapKeys = new Set();
const KEYMAP = { ArrowUp: 'u', KeyW: 'u', ArrowDown: 'd', KeyS: 'd', ArrowLeft: 'l', KeyA: 'l', ArrowRight: 'r', KeyD: 'r' };
function aimFromKeys(shift, ks = keys) {
  const u = ks.has('u'), d = ks.has('d'), l = ks.has('l'), r = ks.has('r');
  if (!u && !d && !l && !r) return { theta: 0, loft: 0, defend: true };
  const vx = (l ? 1 : 0) - (r ? 1 : 0), vy = u ? 1 : d ? -1 : 0;   // screen-left = +x in the TV view
  let theta = Math.atan2(vx, vy);
  if (d && !l && !r) theta = -150 * DEG * SIM.hand(striker());       // plain DOWN = glance fine on the leg side
  // no modifier keys: UP means go aerial (alone = straight, with ←/→ = over cover / midwicket)
  return { theta: clamp(theta, -150 * DEG, 150 * DEG), loft: u ? 0.9 : 0, defend: false };
}
const typing = e => { const t = e.target; return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable); };
addEventListener('keydown', e => { if (typing(e)) e.stopImmediatePropagation(); }, true);   // name / code boxes keep W A S D, space, G, F…
addEventListener('keyup', e => { if (typing(e)) e.stopImmediatePropagation(); }, true);
addEventListener('keydown', e => {
  if (!M || e.repeat || frozen) return;
  const k = KEYMAP[e.code];
  if (k || e.code === 'Space') e.preventDefault();
  if (k) { keys.add(k); if (kbPending) tapKeys.add(k); }
  if (localBats() && state === 'delivery' && !swung && !kbPending && (k || e.code === 'Space')) {
    // timing is taken now; direction a few ms later so diagonals (two keys) register
    const tAt = gameNow(); kbPending = true; tapKeys = new Set(keys);
    setTimeout(() => { kbPending = false; if (state === 'delivery' && !swung) humanSwing(aimFromKeys(false, tapKeys), tAt); }, 45);
    return;
  }
  if (localBowls() && state === 'await_bowl' && (meterOn || !fxBusy())) {
    if (e.code === 'Space') { if (meterOn) bowlTap(); else startMove(); }
    if (e.code === 'KeyR') { bowlAround = !bowlAround; showBowlUI(); }
  }
});
addEventListener('keyup', e => { const k = KEYMAP[e.code]; if (k) keys.delete(k); });
function kbMoveTarget(dt) {
  if (!kbTarget || !(localBowls() && state === 'await_bowl') || meterOn) return;
  const sp = 4 * dt;
  // TV view: up on screen = towards the batter (fuller), left on screen = +x
  if (keys.has('u')) kbTarget.y += sp; if (keys.has('d')) kbTarget.y -= sp;
  if (keys.has('l')) kbTarget.x += sp * 0.4; if (keys.has('r')) kbTarget.x -= sp * 0.4;
  kbTarget = clampTarget(kbTarget);
}
function clampTarget(p) { if (!p) return null; return { x: clamp(p.x, -1.4, 1.4), y: clamp(p.y, BAT.y - 11.5, BAT.y - 0.4) }; }

// ================= scoring =================
function applyBall(o) {
  const I = cur(), bt = batTeam(), bw = bowlTeam(); lastRuns = o.out ? 'W' : o.runs;
  // anti-cheat log (what the human did this ball, and what came of it)
  { const side = bt.side === 'human' ? 'bat' : bw.side === 'human' ? 'bowl' : '';
    acBall({ inn: M.cur, side, tier: side === 'bat' ? (HIT ? HIT.tier : acTier) : null, dt: side === 'bat' ? acDt : null, r: o.runs, x: o.extra, o: o.out, bi: I.striker, wi: I.curBowler }); }
  if (scouting() && D && o.extra !== 'wd') {   // what this ball tells the bot about the human (used from the next ball on)
    if (bt.side === 'human') SC.noteBat(D, { runs: o.runs, out: !!o.out, beaten: swung ? (!HIT || HIT.tier === 'edge') : (o.runs === 0 && D.onStumps), dt: swung ? acDt : null, theta: HIT && swingAim ? swingAim.theta : null });
    else if (bw.side === 'human') SC.noteBowl(D);
  }
  const sb = I.b[I.striker], spl = bt.players[I.striker], bpl = bw.players[I.curBowler];
  const fig = I.fig[I.curBowler] || (I.fig[I.curBowler] = { balls: 0, runs: 0, wkts: 0, dots: 0 });
  const legal = !o.extra, ex = o.extra ? 1 : 0, runsBefore = I.runs, batBefore = sb.runs, figBefore = { runs: fig.runs, wkts: fig.wkts };
  I.runs += o.runs + ex; I.extras = (I.extras || 0) + ex; sb.runs += o.runs;
  if (o.extra !== 'wd') sb.balls++;
  if (legal) { I.balls++; fig.balls++; }
  fig.runs += o.runs + ex;
  const ms = mstat(spl), mb = mstat(bpl);
  ms.runs += o.runs; if (o.extra !== 'wd') ms.balls++; mb.conceded += o.runs + ex;
  if (o.runs === 0 && !o.out && legal) { fig.dots++; mb.dots++; }
  I.freeHit = o.extra === 'nb' ? true : o.extra === 'wd' ? I.freeHit : false;
  if (o.runs === 6) { I.sixes++; sb.sixes++; ms.sixes++; }
  if (o.runs === 4) { I.fours++; sb.fours++; ms.fours++; }
  if (o.fielder) mstat(o.fielder).fielded++;
  streaks(I, fig, o);
  sb.p = spl;
  milestones(I, runsBefore, batBefore, sb, spl.name);
  bowlerMilestones(fig, figBefore, bpl, o);
  // career totals for the human side (Hall of Fame / Shame)
  if (bt.side === 'human') { career(bt, 'runs', o.runs); if (o.runs === 6) career(bt, 'sixes'); }
  if (bw.side === 'human') { if (o.extra) career(bw, 'extras'); if (o.runs === 6) career(bw, 'sixesConceded'); if (o.out) career(bw, 'wkts'); }
  if (o.out && sb.runs === 0) {
    const golden = sb.balls <= 1;
    banner(golden ? 'GOLDEN DUCK! 🦆✨' : 'DUCK! 🦆', spl.name.split(' ').pop() + ' · ' + pick(DUCK_LINES), '#6b7280');
    career(bt, golden ? 'goldenDucks' : 'ducks');
  }
  I.overBalls.push(o.out ? 'W' : o.extra ? (o.extra === 'wd' ? 'Wd' : 'Nb' + (o.runs ? o.runs : '')) : String(o.runs));
  if (o.out) {
    I.wkts++; sb.out = true; fig.wkts++; mb.wkts++;
    if (o.catcher) mstat(o.catcher).catches++;
    const nx = nextBatter(I);
    if (I.wkts >= MAX_WKTS || nx < 0) I.done = true; else { I.striker = nx; I.pickNext = nx; }
  } else if (o.runs % 2 === 1) [I.striker, I.non] = [I.non, I.striker];
  for (const w of ['striker', 'non']) {
    const b = I.b[I[w]];
    if (!I.done && b.runs >= RETIRE && !b.retired && I.queue.length) {
      b.retired = true; const out = bt.players[I[w]].name; I[w] = I.queue.shift();
      banner('RETIRED @ 31', out + ' takes a bow', '#2f6bff');
    }
  }
  if (I.target && I.runs >= I.target) I.done = true;
  if (I.balls >= M.overs * BPO) I.done = true;
  let overEnd = false;
  if (!I.done && legal && I.balls % BPO === 0) {
    mb.overs++; I.lastBowler = I.curBowler; I.over++; I.overBalls = [];
    [I.striker, I.non] = [I.non, I.striker]; overEnd = true;
  } else if (legal && I.balls % BPO === 0) mb.overs++;
  I.longest = Math.max(I.longest, o.dist || 0);
  updateHUD();
  return overEnd;
}
function nextBatter(I) {
  if (I.queue.length) return I.queue.shift();
  const r = I.b.findIndex((b, i) => b.retired && !b.out && i !== I.non);
  if (r >= 0) { I.b[r].retired = false; return r; }
  return -1;
}
let overEndFlag = false;
function finishBall(o) { overEndFlag = applyBall(o); setState('result'); }
function afterResult() {
  const I = cur(); stumpsHit = null; timeScale = 1;
  if (I.done) {
    if (M.mode !== 'smash' && M.cur === 0) {
      const t = I.runs + 1;
      M.inn.push(newInnings(I.bowl, I.bat, t)); M.cur = 1;
      banner('INNINGS BREAK', M.teams[I.bowl].name + ' need ' + t + ' off ' + M.overs * BPO, '#ff3d6e');
      setState('break'); return;
    }
    endMatch(); return;
  }
  const go = () => { if (overEndFlag) startOver(); else { applyHand(true); setState('await_bowl'); } };
  // your batting team: choose who walks in (not in online rooms, where squad order is used)
  if (I.pickNext != null && batTeam().side === 'human' && !room && I.queue.length) { const nx = I.pickNext; I.pickNext = null; setState('picking'); showBatterPicker(I, nx, go); return; }
  I.pickNext = null;
  go();
}
function showBatterPicker(I, tentative, done) {
  const t = batTeam(), opts = [tentative, ...I.queue];
  $('bpList').innerHTML = opts.map(i => { const p = t.players[i]; return '<div class="pc mini ' + tier(ovr(p)) + '" data-i="' + i + '"><div class="ovr">' + ovr(p) + '</div><div class="nm">' + p.name + '<br><small>' + ROLE_NAME[p.role] + ' · ' + batTag(p) + ' · TIM ' + Math.floor(p.s.TIM) + ' · POW ' + Math.floor(p.s.POW) + '</small></div></div>'; }).join('');
  let picked = false;
  $('bpList').querySelectorAll('.pc').forEach(c => c.onclick = () => {
    if (picked) return; picked = true;
    const ch = +c.dataset.i;
    if (ch !== tentative) {
      const qi = I.queue.indexOf(ch); I.queue[qi] = tentative;          // tentative goes back in the queue, in the chosen one's place
      if (I.striker === tentative) I.striker = ch; else if (I.non === tentative) I.non = ch;
    }
    hideAll(true); updateHUD(); ticker(t.players[ch].name + ' walks in. ' + pick(['Shubho kamona!', 'Let\'s go!', 'Ebar dekhi ki hoy…']));
    done();
  });
  show('batPickScr', true);
}

// ================= main update =================
const LINES = {
  six: ['Into the crowd! Somebody get that ball back!', 'Out of the stadium. Out of the postcode!', 'Massive! The bowler is checking his life choices.', 'KABOOM! Row Z says thank you.', 'Pure timing. Pure violence. Lovely.'],
  four: ['Bisected the gap. Four!', 'Races away to the rope!', 'Didn\'t need to hit that hard. Did anyway.', 'Fielder gave chase, rope won.'],
  caught: ['Straight down his throat! Gone!', 'Tried to go big, found a fielder instead.', 'Up, up… and into safe hands. Out!', 'Skied it! Caught!'],
  dropped: ['DROPPED! Butterfingers!', 'Put down! That could cost them.', 'Hands like a colander. Dropped!'],
  bowled: ['Timber! Stumps everywhere!', 'Missed it, the stumps didn\'t. Bowled!', 'Cleaned up! Middle stump cartwheeling!'],
  dot: ['Dot ball. Bowler wins that one.', 'Nothing doing.', 'Beaten! Swing and a miss.', 'Left alone. Patience. Or panic.'],
  run: ['Pushed into the gap for {r}.', 'Quick running, {r} taken.', 'Worked away for {r}.'],
  block: ['Solid defence.', 'Blocked. Boring but alive.']
};
// deshi commentary box 🇧🇩 (Banglish), mixed in ~60% of the time
const DESHI = {
  six: ['Mama eta to chhade giye porlo! 🚀', 'Ball ta Buriganga-y pore gese, nouka pathao!', 'Ki marlo re bhai, ball ar khuje pabe na!', 'Eita chhakka na, eita bhalobasha ❤️', 'Bowler er mukh ta dekhen, kanna chole ashche 😭', 'Gallery-r mama ball dhore selfie nitese!', 'Ball ta space-e pathay dilo mama, NASA call dise!', 'DHAMAKA! Puro stadium nachtese!'],
  four: ['Char! Fielder shudhu dekhlo, kichu korte parlo na', 'Gap-e dhukaye dilo, ekdom GPS diye!', 'Ki shundor timing, makhon-e chhuri cholar moto!', 'Fielder dourai dourai shesh, ball boundary-te 😮‍💨', 'Rope er dike jaitese… jaitese… CHAR!'],
  caught: ['Dhore felse! Ar chalaki koris na mama 😂', 'Boro shot marte giye bipode porlo!', 'Uporei uthse, nichei namse fielder er hate!', 'Jaa! Bari jaa, bhaat kha ar ghuma 😴', 'Eto upore marle to dhorbei mama!'],
  dropped: ['Ki korli re! Haat-e tel makha naki? 🫠', 'Ball dhorte pare na, biye korbe kemne?', 'Hatt! Makhon er moto haat theke pichle gelo', 'Captain er matha gorom, eita to sohoj catch chilo!'],
  bowled: ['Stump uira gese mama, khuje pabi na! 💥', 'Kiire mama ball chokhe dekhos na?', 'Kalboishakhi! Stump-e shob ulot palot!', 'Bowled! Ja, cha kha aisha ☕', 'Middle stump nai! Dorja khola rakhle to hobei'],
  dot: ['Kiire mama ball chokhe dehina, aise moa bowler! 🔥', 'Dot! Bat ta ki shudhu shajano?', 'Ball gelo, run gelo na 🙃', 'Ektu dekhe khel mama, eta gully na!', 'Bowler hashtese, batter ghamtese 😅'],
  run: ['Dour dour dour! {r} nilo', 'Chupchap {r} niye nilo, kew tero pailo na', 'Thela dhakka kore {r}!'],
  block: ['Dorja bondho, kichu dhukbe na 🚪', 'Tuk tuk khelte ashse naki mama?', 'Block! Test match er practice cholche'],
  wideLeg: ['Wide! Bowler bhai, stump ta oi dike 👉', 'Leg side-e! Eita ki ball, naki GPS nosto?'],
  wideOff: ['Wide! Eto bahire keno mama, batter ke bhoy pao?', 'Tramline er baire! Ektu kache dao na ball ta'],
  noball: ['No ball! Pa ta ektu kom bara mama 🦶', 'Line pore gese! Free hit, ebar moja hobe 😈'],
  notout: ['Bachlo! Bhagyo bhalo, no ball chilo 😅', 'Free hit-e ki out hoy mama? Hoy na!']
};
const line = (k, r) => {
  const pool = DESHI[k] && Math.random() < 0.6 ? DESHI[k] : LINES[k] || DESHI[k];
  return pick(pool).replace('{r}', r + (r === 1 ? ' run' : ' runs'));
};
const pop = (en, bn) => Math.random() < 0.45 ? pick(bn) : pick(en);

function update(dt) {
  st += dt;
  kbMoveTarget(dt);
  if (meterOn && bowlStage === 'speed') $('needle').style.left = (meterVal() * 100) + '%';
  if (bowlStage === 'move') { const k = moveIdx(); document.querySelectorAll('#move .mv').forEach((el, i) => el.classList.toggle('on', i === k)); }
  lengthLabel();
  const I = M && cur();
  switch (state) {
    case 'rain':   // rain stops play: players off, covers on, then it clears
      if (st > 1.2 && !rainOff) { rainOff = 1; setCovers(true); }
      if (st > 3.5 && rainOff === 1) { rainOff = 2; setRainLevel(0.55); }
      if (st > 6.2 && rainOff === 2) { rainOff = 3; setCovers(false); setRainLevel(0.15); }
      if (st > 8.2) rainClear();
      break;
    case 'overstart':
      walkHome(dt, 12);
      if (st > 2.0 && !fxBusy()) { setState('await_bowl'); }
      break;
    case 'await_bowl': {
      walkHome(dt, 10);
      const side = bowlTeam().side;
      if (st > 1.2 && Math.random() < 0.004) heckle('idle', 1);
      if (fxBusy()) hint('');
      else if (localBats() && side !== 'remote') hint(I.balls < 2 ? (isTouch ? 'SHORT FLICK = GROUND · LONGER DRAG = LOFT · LET GO TO SWING' : '🖱️ CLICK-HOLD · DRAG · LET GO TO SWING') : '');
      if (fxBusy()) { if (side === 'human' && !$('bowlbar').classList.contains('hide') && !meterOn) $('bowlbar').classList.add('hide'); break; }   // nobody bowls during a banner
      if (side === 'bot' && st > (room ? 0.4 : 0.9)) startDelivery(scouting() && batTeam().side === 'human' ? SC.pickDelivery(() => SIM.botDelivery(bowlerP(), I.over, mixedPair()), prevD, botLevel()) : SIM.botDelivery(bowlerP(), I.over, mixedPair()));
      else if (side === 'human') { if ($('bowlbar').classList.contains('hide')) showBowlUI(); }
      else if (side === 'remote' && remoteBowl) { const m = remoteBowl; remoteBowl = null; applyRemoteBowl(m); }
      break;
    }
    case 'runup': {
      if (!runupMic) { runupMic = 1; stumpMic('runup', 0.12, 0); }
      const u = clamp(st / 1.15, 0, 1), f = fielders[5];
      f.x = D.rx * 1.4; f.y = lerp(-24, -10.4, u); f.pose = u < 0.8 ? 'run' : 'bowl'; f.e = (u - 0.8) / 0.4; f.face = 0;
      if (Math.floor(st * 6) !== Math.floor((st - dt) * 6)) sfx('step');
      if (u >= 1) {
        setState('delivery'); showSpeed(D);
        if (batTeam().side === 'bot') botPlan = SIM.botShot(D, striker(), bowlerP(), fielders, Object.assign(needInfo() || { rpb: 1.3 }, { freeHit: cur().freeHit, read: scouting() && bowlTeam().side === 'human' ? SC.readBonus(D, prevD) : 0 }));
      }
      break;
    }
    case 'delivery': deliveryUpdate(dt); break;
    case 'hit': hitUpdate(dt); break;
    case 'result':
      walkHome(dt, 4);
      if ((st > 1.3 && !fxBusy()) || st > 25) afterResult();
      break;
    case 'break':
      if (st > 2.6 && !fxBusy()) beginInnings();
      break;
  }
}
function needInfo() {
  const I = cur(); if (!I.target) return null;
  const left = M.overs * BPO - I.balls; return { runs: I.target - I.runs, balls: left, rpb: (I.target - I.runs) / Math.max(1, left) };
}
function deliveryUpdate(dt) {
  const I = cur(), f = fielders[5];
  if (D && !D.bounced && st >= D.t1) { D.bounced = true; onBounce(D); }
  f.e = 0.5 + st * 2; f.pose = st < 0.25 ? 'bowl' : 'run'; f.y = lerp(f.y, -7.5, 1 - Math.exp(-dt * 2)); if (st > 0.6) { f.pose = 'idle'; f.face = null; }
  const side = batTeam().side;
  // bot batter
  if (side === 'bot' && botPlan && !swung && st >= D.T + botPlan.dt - 0.13) { swung = true; swingT = now; swingAim = { theta: botPlan.aim.theta, loft: botPlan.aim.loft, block: false }; sfx('woosh'); if (botPlan.tier !== 'miss') pending = { tier: botPlan.tier, dt: botPlan.dt, aim: botPlan.aim }; }
  // remote batter result
  if (side === 'remote') {
    if (remoteRes && remoteRes.launch && st >= D.T - 0.05) {
      const r = remoteRes; remoteRes = null; swung = true; swingT = now - 0.12; swingAim = { theta: Math.atan2(r.launch.v.x, -r.launch.v.y), loft: r.launch.v.z > 6 ? 0.8 : 0, block: r.launch.tier === 'block' };
      const mine = peerCheck(r);   // re-run the shot with the shared seed: null if theirs checks out
      startHit(mine || SIM.simulate(r.launch.p0, r.launch.v, r.launch.tier, fielders, { kind: r.kind, runs: r.runs, dist: r.dist }), r.launch.big);
      HIT.extra = r.extra || null;
      return;
    }
    if (remoteRes && !remoteRes.launch && st > D.T + 0.1) {
      const r = remoteRes; remoteRes = null;
      if (r.bowled) bowledFx(!r.out); else if (!r.extra) dotFx(r.swung);
      extraFx(r.extra);
      finishBall({ runs: 0, out: !!r.out, extra: r.extra || null }); return;
    }
    if (st > D.T + 0.45) { st = D.T + 0.45; resultWait += dt; if (resultWait > 8) { hint('Waiting for opponent…'); } }
    return;
  }
  if (pending && st >= Math.min(D.T + Math.max(0, pending.dt), D.T + 0.25)) { const p = pending; pending = null; doLaunch(p.tier, p.dt, p.aim); return; }
  const b = SIM.ballAt(D, st);
  if (!pending && b.y >= STUMPS_Y && D.onStumps && !stumpsHit) {
    const safe = D.noBall || I.freeHit, extra = D.noBall ? 'nb' : null;
    bowledFx(safe); extraFx(extra);
    if (room && localBats()) room.send('res', { out: !safe, bowled: true, extra });
    finishBall({ runs: 0, out: !safe, extra }); return;
  }
  if (st > D.T + 0.45) {
    const extra = D.noBall ? 'nb' : SIM.isWide(D, SIM.hand(striker())) ? 'wd' : null;
    if (!extra) dotFx(swung); extraFx(extra);
    if (room && localBats()) room.send('res', { out: false, swung, extra });
    finishBall({ runs: 0, out: false, extra });
  }
}
let umpSignal = null;
function extraFx(extra) { if (extra) { setTimeout(() => heckle('extra', 0.6), 1300); stumpMic('extra', 0.6, 500); }
  if (extra === 'wd') { umpSignal = 'wide'; comic('WIDE!', '#6ee7ff', 56, true, '30%', false, sledge('wide')); const legSide = SIM.ballAt(D, D.T).x * SIM.hand(striker()) < 0; ticker(Math.random() < 0.6 ? pick(DESHI[legSide ? 'wideLeg' : 'wideOff']) : legSide ? 'Wide! Drifting down the leg side.' : 'Wide! Outside the tramline.'); }
  if (extra === 'nb') { umpSignal = 'noball'; comic('NO BALL!', '#ff9f1c', 56, true, '30%', false, sledge('noball')); setTimeout(() => banner('FREE HIT', 'next ball · can\'t be out', '#ff9f1c'), 700); ticker(Math.random() < 0.6 ? pick(DESHI.noball) : 'Overstepped! No ball. Free hit coming up!'); }
}
function bowledFx(safe) {
  stumpsHit = { t: now, dir: Math.sign(SIM.ballAt(D, D.T).x || 1) }; sfx('stumps'); shake(0.25);
  if (safe) { comic('NOT OUT!', '#ffe14a', 54, true, null, false, sledge('notout')); ticker(Math.random() < 0.6 ? pick(DESHI.notout) : 'Stumps shattered… but it\'s a ' + (D.noBall ? 'no ball' : 'free hit') + '. Survives!'); return; }
  setTimeout(() => heckle('wicket', 0.8), 1700); stumpMic('wicket', 0.5, 2600);
  comic(pop(['TIMBER!', 'BOWLED!', 'CLEANED UP!'], ['UIRA GESE!', 'GELO RE!', 'SHESH!']), '#ff3d3d', 64, true, null, false, sledge('bowled')); ticker(line('bowled'));
}
function dotFx(sw) { setTimeout(() => heckle('dot', 0.45), 700); stumpMic(sw ? 'beaten' : 'dot', sw ? 0.55 : 0.3, 1100); if (!sw) comic('DOT', '#cfd8d3', 28, false, '45%', true); else if (Math.random() < 0.6) comic('BEATEN!', '#cfd8d3', 34, false, '42%', false, sledge('beaten')); ticker(line('dot')); sfx('catch'); }

function hitUpdate(dt) {
  const h = HIT, t = st;
  if (timeScale < 1 && t > 0.5) timeScale = Math.min(1, timeScale + dt * 2.5);
  const b = SIM.hitBallPos(h, t, fielders);
  if (h.big && b.z > 0.2 && (h.fielder < 0 || t < h.path[h.ti].t)) trail.push({ x: b.x, y: b.y, z: b.z });
  const i = Math.min(h.path.length - 1, Math.floor(t * 60));
  if (h.path[i] && h.path[i].bounce && !hitFlags['b' + i]) { hitFlags['b' + i] = 1; sfx('bounce'); }
  // bowler follow-through
  const bw = fielders[5]; if (bw.pose !== 'sad') bw.pose = 'idle';
  if (h.fielder >= 0) {
    const fl = fielders[h.fielder], s = h.path[h.ti], rc = fl.role === 'keeper' ? 0.08 : SIM.REACTION;
    if (t > rc) {
      const u = clamp((t - rc) / Math.max(0.01, h.tReq - rc), 0, 1), reach = fl.role === 'keeper' ? 2.4 : 1.7, dd = Math.hypot(s.x - fl.sx, s.y - fl.sy);
      const k = dd > reach ? (dd - reach * 0.6) / dd : 0;
      fl.x = lerp(fl.sx, fl.sx + (s.x - fl.sx) * k, u); fl.y = lerp(fl.sy, fl.sy + (s.y - fl.sy) * k, u);
      fl.face = Math.atan2(s.x - fl.sx, s.y - fl.sy);
      if (u < 1) fl.pose = 'run'; else if (t < s.t + 0.4) fl.pose = h.margin < 0.25 && fl.role !== 'keeper' ? 'dive' : 'catch';
    }
    if (t >= s.t && !hitFlags.event) {
      hitFlags.event = 1;
      if (h.kind === 'caught') { sfx('catch'); sfx('crowd'); shake(0.15); comic(pop(['CAUGHT!', 'GONE!', 'OUT!'], ['DHORSE!', 'JAA BARI JAA!', 'OUT RE!']), '#ff3d3d', 66, true, null, false, sledge('caught')); ticker(line('caught')); stumpMic('wicket', 0.5, 2600); hitFlags.catchPose = 1; setTimeout(() => heckle('wicket', 0.8), 1700); }
      else if (h.kind === 'dropped') { sfx('ooh'); comic(pop(['BUTTERFINGERS!'], ['HAAT-E TEL!', 'KI KORLI RE!']), '#ff9f1c', 46, true, null, false, sledge('dropped')); ticker(line('dropped')); hitFlags.sad = 1; setTimeout(() => heckle('drop', 0.9), 1500); }
      else sfx('catch');
    }
    if (hitFlags.catchPose && t > s.t + 0.4) fl.pose = 'cheer';
    if (hitFlags.sad && t > s.t + 0.4) fl.pose = 'sad';
  } else if (h.chaser != null && h.cross >= 0) {
    const fl = fielders[h.chaser], c = h.path[h.cross];
    if (t > SIM.REACTION) { const dx = c.x - fl.x, dy = c.y - fl.y, d = Math.hypot(dx, dy); if (d > 2) { fl.x += dx / d * 7.5 * dt; fl.y += dy / d * 7.5 * dt; fl.pose = 'run'; fl.face = Math.atan2(dx, dy); } else fl.pose = 'sad'; }
  }
  if (h.cross >= 0 && t >= h.path[h.cross].t && !hitFlags.cross) {
    hitFlags.cross = 1;
    if (h.kind === 'six') {
      shake(0.35); sfx('crowd'); crowdCheer(1);
      comic(pop(['KABOOM!', 'KAPOW!', 'SMAAASH!', 'BOOM!', 'WHAM!'], ['DHAMAKA!', 'JOSHHH!', 'CHHAKKA!', 'BOOM BOOM!', 'MAAMA!!']), '#ffe14a', 80, true, null, false, sledge('six'));
      if (h.dist) setTimeout(() => comic(h.dist + 'm', '#fff', 38, false, '52%', true), 250);
      fielders[5].pose = 'sad'; ticker(line('six')); stumpMic('boundary', 0.45, 2200);
      const lp = h.path[h.land >= 0 ? h.land : h.path.length - 1], si = standAt(lp.x, lp.y);
      setTimeout(() => { ticker(pick(INTO).replace('#', STANDS[si].name)); standHeckle(si); }, 1500);
    } else if (h.kind === 'four') {
      shake(0.12); sfx('crowd'); crowdCheer(0.5);
      comic(pop(['THWACK!', 'CRACK!', 'ZING!', 'FOUR!'], ['CHAAR!', 'JHAKAAS!', 'SHEI!']), '#6ee7ff', 58, true, null, false, sledge('four')); ticker(line('four')); setTimeout(() => heckle('four', 0.6), 1500); stumpMic('boundary', 0.35, 2200);
    }
  }
  if (h.kind === 'six' && h.land >= 0 && t >= h.path[h.land].t && !hitFlags.land) { hitFlags.land = 1; const L = h.path[h.land]; burstConfetti(L.x, L.y, 2, 160, 7); }
  if (t >= h.end) {
    const safe = D.noBall || cur().freeHit, extra = D.noBall ? 'nb' : null;
    const out = h.kind === 'caught' && !safe;
    if (h.kind === 'caught' && safe) setTimeout(() => comic('NOT OUT!', '#ffe14a', 50, true), 300);
    if (extra) extraFx(extra);
    if (h.kind === 'run') {
      if (h.tier === 'block') ticker(line('block'));
      else if (h.runs > 0) { ticker(line('run', h.runs)); comic('+' + h.runs, '#fff', 34, false, '45%', true); }
      else ticker(line('dot'));
    }
    const fpl = h.fielder >= 0 ? fielders[h.fielder].pl : null;
    finishBall({ runs: out || h.kind === 'caught' ? 0 : h.runs, out, extra, catcher: out ? fpl : null, fielder: !out && fpl ? fpl : null, dist: h.kind === 'six' ? h.dist : 0 });
    trailA = 0.999;
  }
}

// ================= remote (room) =================
// room anti-cheat: the bowler's side replays each shot with the ball's shared seed and its own fielders.
// A result that doesn't match (or a shot faster than the game allows) is replaced by the replay.
// Perfect timing that is too exact over many balls gets flagged.
// fielders at their set positions: identical on both screens, so a replay gives the same answer
const simField = () => fielders.map(f => ({ ...f, x: f.hx != null ? f.hx : f.x, y: f.hy != null ? f.hy : f.y }));
function peerWarn(kind, msg) {
  if (!M) return;
  M.peer = M.peer || { bad: 0, warned: {}, perf: [] };
  if (!M.peer.warned[kind]) { M.peer.warned[kind] = true; banner('⚠️ CHECK', msg, '#b45309'); }
  track('room', 'room', { cheat: kind });
}
function peerCheck(r) {
  M.peer = M.peer || { bad: 0, warned: {}, perf: [] };
  const L = r.launch;
  if (L.tier === 'perfect' && typeof L.dt === 'number') {
    M.peer.perf.push(L.dt);
    const P = M.peer.perf;
    if (P.length >= 10) { const m = P.reduce((a, b) => a + b, 0) / P.length, sd = Math.sqrt(P.reduce((a, b) => a + (b - m) ** 2, 0) / P.length); if (sd < 0.004) peerWarn('robot', 'Opponent\'s timing is too perfect to be human'); }
  }
  if (!SIM.launchOk(L.tier, L.v)) { M.peer.bad++; peerWarn('launch', 'Opponent\'s shot was impossible: replaced with a dot ball'); return SIM.simulate(L.p0, { x: 0, y: -3, z: 0 }, 'block', simField(), null, SIM.seeded(D.seed || 1)); }
  if (D.seed == null) return null;
  const mine = SIM.simulate(L.p0, L.v, L.tier, simField(), null, SIM.seeded(D.seed));
  if (mine.kind !== r.kind || mine.runs !== r.runs) {
    M.peer.bad++;
    if (M.peer.bad >= 2) peerWarn('result', 'Opponent\'s results don\'t add up: using the replay');
    return mine;
  }
  return null;
}
function applyRemoteBowl(m) {
  const I = cur();
  if (I.curBowler !== m.bowler || fielders.length < 6 || JSON.stringify(I.homes) !== JSON.stringify(m.homes)) {
    const newOver = I.curBowler !== m.bowler;
    I.curBowler = m.bowler; I.homes = m.homes; placeFielders(I); updateHUD();
    if (newOver) banner('OVER ' + (I.over + 1), bowlerP().name + (I.over < ppOv() ? ' · POWERPLAY' : ''), I.over < ppOv() ? '#ff3d6e' : '#111');
  }
  hint('');
  if (SIM.sanitizeDelivery(m.D)) peerWarn('bowl', '⚠️ Opponent\'s delivery was out of range: corrected');
  startDelivery(m.D);
}

// ================= view building =================
function buildView(dt) {
  const v = { field: [], bat: [], ball: null, cam: 'menu' };
  if (!M) {
    v.cam = 'menu';
    v.field = menuFielders; v.bat = [{ x: BAT.x, y: BAT.y + SIM.STANCE_Y, pose: 'stance', e: 0 }, { x: -0.9, y: -10.3, pose: 'idle', face: 0.4 }];
    return v;
  }
  const I = cur();
  const tense = state === 'runup' || state === 'delivery';
  v.field = fielders.map(f => ({ x: f.x, y: f.y, pose: tense && f.role === 'field' && f.pose === 'idle' ? 'ready' : f.pose, e: f.e, face: f.face, leftArm: f.leftArm }));
  v.ump = { x: -runSide() * 0.3, y: -13.2 };
  if (state === 'result' && umpSignal) v.umpPose = umpSignal;
  else if (state === 'result' && HIT && HIT.kind === 'six') v.umpPose = 'sixsig';
  else if (state === 'result' && ((HIT && HIT.kind === 'caught') || stumpsHit) && I.b[I.striker] && (I.wkts > 0)) v.umpPose = 'appeal';
  // batters
  let prog = 0; const runs = HIT && (HIT.kind === 'run' || HIT.kind === 'dropped') ? HIT.runs : 0;
  if (state === 'hit' && runs) prog = clamp((st - (HIT.kind === 'dropped' ? HIT.path[HIT.ti].t : 0.2)) / 1.4, 0, runs);
  const runY = (a, b) => { if (prog >= runs) return runs % 2 ? b : a; const k = Math.floor(prog), fr = prog - k; return k % 2 === 0 ? lerp(a, b, fr) : lerp(b, a, fr); };
  const running = prog > 0 && prog < runs;
  let pose = 'stance', e = 0;
  if (swingT >= 0 && (state === 'delivery' || state === 'hit' || state === 'result') && (now - swingT) < 1.6) { pose = 'swing'; e = clamp((now - swingT) / 0.42, 0, 1); }
  else if (state === 'runup') { pose = 'back'; e = clamp((st - 0.55) / 0.5, 0, 1); }
  else if (state === 'delivery') { pose = 'back'; e = 1; }
  else if (ptr && ptr.mode === 'bat') e = 1;
  if (running) pose = 'run';
  if (HIT && HIT.kind === 'six' && (state === 'hit' && st > 0.6 || state === 'result')) pose = 'cheer';
  if (HIT && HIT.kind === 'caught' && state === 'result') pose = 'sad';
  if (stumpsHit && state === 'result') pose = 'sad';
  const sY = prog > 0 ? runY(BAT.y, -10.3) : BAT.y, nY = prog > 0 ? runY(-10.3, BAT.y) : -10.3;
  v.bat.push({ x: prog > 0 ? 0.9 : BAT.x, y: sY + (prog > 0 ? 0 : SIM.STANCE_Y), pose, e, theta: swingAim.theta, loft: swingAim.loft, block: swingAim.block, left: striker().bat === 'L', face: running ? (Math.floor(prog) % 2 ? 0 : Math.PI) : null });
  const nsx = -runSide() * 1.1;
  v.bat.push({ x: running ? -0.9 : nsx, y: nY, pose: running ? 'run' : 'idle', left: nonStriker().bat === 'L', face: running ? (Math.floor(prog) % 2 ? Math.PI : 0) : 0.4 });
  if (celebrating()) {
    let hero = null;
    if (celeb.who === 'bat') { const k = celeb.p === nonStriker() ? 1 : 0; Object.assign(v.bat[k], { pose: celeb.pose, e: celeb.e, face: Math.PI }); hero = v.bat[k]; }
    else if (celeb.who === 'bowl' && v.field[5]) { Object.assign(v.field[5], { pose: celeb.pose, e: celeb.e, face: Math.PI }); hero = v.field[5]; }
    else if (celeb.who === 'team') { v.field.forEach(f => { f.pose = 'cheer'; }); if (v.field[5]) { Object.assign(v.field[5], { pose: 'fist', face: Math.PI }); hero = v.field[5]; } }
    if (hero) v.hero = { x: hero.x, y: hero.y };
  }
  // ball
  if (state === 'delivery' && D) v.ball = SIM.ballAt(D, st);
  else if ((state === 'hit' || state === 'result') && HIT) { v.ball = SIM.hitBallPos(HIT, state === 'hit' ? st : HIT.end, fielders); if (HIT.kind === 'six' && state === 'result') v.ball = null; }
  else if (state === 'result' && D) v.ball = SIM.ballAt(D, D.T + 0.45);
  if (state === 'runup' && fielders[5]) { const f = fielders[5]; v.ball = { x: f.x + 0.25, y: f.y + 0.1, z: 1.0 + (f.e > 0 ? f.e * 1.2 : 0) }; }
  // stumps
  if (stumpsHit) v.stumps = { e: now - stumpsHit.t, dir: stumpsHit.dir };
  v.trail = trail; v.trailA = trailA;
  if (ptr && ptr.mode === 'bat') v.aim = aimFrom(ptr);
  if (localBowls() && state === 'await_bowl') v.target = bowlTarget || kbTarget;
  if (localBats() && D && (state === 'delivery' || state === 'runup')) {
    v.batZoom = true;
    v.ballBig = profile.assist !== false ? 1.75 : 1.45;          // max boost; render scales it by distance
    if (state === 'delivery' && st < D.T + 0.1) {
      // pitch marker always (bat or bowl, any mode); the path line only with the batting guide
      const pts = [];
      if (profile.assist !== false) for (let t = Math.max(0, st); t <= D.T + 0.12; t += 0.03) pts.push(SIM.ballAt(D, t));
      v.guide = { pts, bounce: st < D.t1 + 0.15 ? { x: D.bx, y: D.by } : null };
    }
  }
  if (!v.guide && localBowls() && D && state === 'delivery' && st < D.t1 + 0.25) v.guide = { pts: [], bounce: { x: D.bx, y: D.by } };   // bowler sees where it pitched
  // camera
  screenLive(state === 'runup' || state === 'delivery' || state === 'hit');
  if (state === 'end' && now < fwUntil) v.cam = 'sky';
  else if (celebrating() && v.hero) v.cam = 'hero';
  else if (state === 'overstart' || state === 'break' || state === 'rain') v.cam = 'field';
  if (state === 'rain' && rainOff >= 1 && rainOff < 3) v.offField = true;
  else if ((state === 'hit' || state === 'result') && HIT) {
    v.cam = 'chase';
    const b = v.ball || SIM.hitBallPos(HIT, HIT.end, fielders), d = { x: HIT.v0.x, y: HIT.v0.y }, n = Math.hypot(d.x, d.y) || 1;
    v.chase = { ball: b || { x: BAT.x, y: BAT.y, z: 0 }, dir: { x: d.x / n, y: d.y / n } };
  } else v.cam = localBats() || !localBowls() ? 'bat' : 'bowl';
  return v;
}
const menuFielders = SIM.makeField(0).map(h => ({ x: h.x, y: h.y, pose: 'idle' })).concat([{ x: 0, y: 14.2, pose: 'crouch' }, { x: 0.9, y: -12, pose: 'idle', face: 0 }]);

// ================= loop =================
function frame(tReal) {
  const rawDt = Math.max(0, (tReal - lastReal) / 1000);
  const rdt = Math.min(0.05, rawDt); lastReal = tReal;
  if (bench) benchTick(rawDt);
  if (frozen) { frozenTick(); requestAnimationFrame(frame); return; }
  pumpBanners();
  const dt = rdt * timeScale; now += dt;
  if (M && state !== 'end') update(dt);
  if (trailA > 0 && trailA < 1) trailA = Math.max(0, trailA - rdt * 0.6);
  render(buildView(dt), now, rdt);
  if ((miniT += rdt) > 0.08) { miniT = 0; drawMini(); }
  timingRing(); timingBar();
  requestAnimationFrame(frame);
}
requestAnimationFrame(t => { lastReal = t; frame(t); });

// ================= HUD / FX =================
function lengthLabel() {
  const el = $('lenTag'), t = M && localBowls() && state === 'await_bowl' && (bowlTarget || kbTarget);
  if (!t) { el.style.opacity = 0; return; }
  const [x, y] = worldToScreen(t.x, t.y, 0.9); el.textContent = lengthZone(t, bowlerP().style === 'spin');
  el.style.left = x + 'px'; el.style.top = y + 'px'; el.style.opacity = 1;
}
function showSpeed(d) { const el = $('speed'); el.textContent = d.kmh + ' km/h' + (d.label ? ' · ' + d.label : d.swing ? (d.swing * SIM.hand(striker()) > 0 ? ' · OUT-SWING' : ' · IN-SWING') : ''); el.classList.add('on'); clearTimeout(showSpeed.t); showSpeed.t = setTimeout(() => el.classList.remove('on'), 2200); }
function ticker(s) { $('ticker').textContent = s; }
function hint(s) { $('hint').textContent = s || ''; }
let fx_ = [];
// sledging: a speech bubble under the big pop-ups
const SLEDGE = {
  six: ['Mama ball ta khuje niye ay 😏', 'Ei bowling niye para-r match-o jitbi na', 'Bowling na, net practice dichhis naki?', 'Ammu-ke bol, ar bowling korbo na 😭', 'Ei ball-e to amar nani-o chhakka marto', 'Ball ta chhade, tor career-o chhade 📉', 'Dhaka theke Chittagong pathay dilam!'],
  four: ['Fielding na, morning walk korcho?', 'Dour de mama, dour! 🏃', 'Gap ta to tor matha-r moto, faka', 'Ball ta boundary-r dike, tui tea break-er dike'],
  bowled: ['Stump dekhechis? Ar dekhbi na 😂', 'Jaa, pavilion-e giye cha kha ☕', 'Bat ta ki shudhu selfie-r jonno?', 'Ball ashlo, gelo, tui dekhlina!', 'Stump ta tor ex-er moto, chole gese 💔'],
  caught: ['Eto upore marli, akashe ghor bandhbi naki?', 'Jaa bari jaa, bhaat thanda hoye jacche 🍚', 'Hero hote giye zero!', 'Ar boro shot? Ebar bari jao 👋', 'Taka diye o eto shundor catch kinte parbi na'],
  dropped: ['Haat-e tel mara kahini! 🫠', 'Catch dhorte pare na, biye korbe kemne?', 'Ghumay porsish naki mama? 😴', 'Butter mekhe ashsis naki haat-e? 🧈', 'Ei haat diye to bhaat-o khaite parbi na'],
  beaten: ['Kiire mama, ball chokhe dekhos na? 👀', 'Bat ta ghuraiya dekh, kaj kore kina', 'Chosma lagbe mama? 🤓', 'Ball dekhlei bhoy lage, na?'],
  wide: ['Stump ta oi dike, mama 👉', 'GPS nosto naki?', 'Keeper-o dhorte parlo na eita'],
  noball: ['Pa ta ektu kom lamba kor 🦶', 'Line ta ki dekhte pao na?'],
  notout: ['Bachli! Agami ball-e dekha hobe 😤']
};
const sledge = k => Math.random() < 0.85 ? pick(SLEDGE[k]) : '';
// ---------- player sledging: press Z (or the 🗣️ button) to talk trash; the other side talks back ----------
const TRASH = {
  bat: ['Ei speed-e to amar rickshaw-o chole 🛺', 'Bowling na, cha bananor speed 🍵', 'Next ball ta Fuchka Corner-e pathabo 🥟', 'Mama, ball ta ektu jore de, ghum ashe 😴', 'Field ta abar shajao, kaj hobe na', 'Tor bowling dekhe keeper-o hashe 😂', 'Ei over-e 36 hobe, likhe rakh ✍️', 'Bowling coach ke? Taka ferot chao', 'Line-length khujte Google Maps lagbe? 🗺️', 'Ami ekhane ghumaite ashsi, tui jagaite parbi na'],
  batBrag: ['Ball ta khuje pais? 🔭', 'Abar ashbo, ready thak 😎', 'Next one bigger, promise 💥', 'DJ Bhai, gaan chalao! 🎶', 'Eita to warm-up chilo mama'],
  bowl: ['Bat ta ki dhar korsish? 🏏', 'Stump ta ektu dekhe rakh, shesh bar 👋', 'Ei ball-e bari jabi, bag gochha 🎒', 'Tor footwork dekhe stump-o hashe', 'Helmet ta shokto kore bandh 🪖', 'Next ball ta tor jonno special 🎁', 'Shot khelbi, na shudhu darai thakbi?', 'Ball dekhle chokh bondho koros naki? 🙈', 'Tor average amar bowling speed-er cheye kom', 'Pavilion-er rasta ta mone ase to?'],
  bowlBrag: ['Ball ta dekhechis? Ami-o dekhi nai 😏', 'Ar ekta erokom, tarpor bari 👋', 'Bat ta ki decoration? 🎀', 'Sweet spot khujte khujte match shesh 😂', 'Ki holo, bhoy paisos? 😈']
};
const COMEBACK = {   // the other side's reply
  bat: ['Bola sohoj, khela kothin 😤', 'Wait kor, stump uraitesi', 'Kotha kom, bat chalao', 'Ei kotha scoreboard-e dekhao'],
  batBrag: ['Ekta lucky shot, eto lafalafi? 🙄', 'Next ball-e dekha hobe', 'Chhakka marle-o tui out hobi'],
  bowl: ['Ball kor age, kotha pore 😴', 'Tor ball Rickshaw Garage-e jabe', 'Eto kotha bolle over shesh hobe na', 'Haha, bhoy pailam na 😂'],
  bowlBrag: ['Ekta dot ball-e eto? 🙄', 'Ar ekta dao, sixer hobe', 'Luck chilo, skill na']
};
let trashUntil = 0, lastRuns = null;
function mySide() { return localBats() ? 'bat' : localBowls() ? 'bowl' : null; }
function speakerPos(side) { if (side === 'bat') return [BAT.x, BAT.y, 2.3]; const b = fielders[5]; return b ? [b.x, b.y, 2.4] : [0, -10, 2.4]; }
function speechBubble(side, txt, who, mine) {
  const [x, y, z] = speakerPos(side); let [sx, sy, sz] = worldToScreen(x, y, z);
  // speaker off screen (e.g. the bowler behind the batting camera): talk from the side
  if (!(sz < 1 && sx > 0 && sx < innerWidth && sy > 40 && sy < innerHeight - 60)) { sx = innerWidth * (side === 'bat' ? 0.3 : 0.7); sy = innerHeight * 0.3; }
  for (const o of document.querySelectorAll('.trash')) { const r = o.getBoundingClientRect(); if (Math.abs(r.left + r.width / 2 - sx) < 230 && Math.abs(r.bottom - (sy - 12)) < 70) sy = r.top - 14; }   // stack above, never on top
  const el = document.createElement('div'); el.className = 'trash' + (mine ? ' mine' : '');
  el.style.left = Math.max(110, Math.min(innerWidth - 110, sx)) + 'px'; el.style.top = Math.max(50, sy - 12) + 'px';
  el.innerHTML = '<b>' + who + '</b>' + txt;
  $('fxLayer').appendChild(el); setTimeout(() => el.remove(), 2800);
}
function talkTrash() {
  const side = mySide();
  if (!side || frozen || nowMs() < trashUntil || state === 'end') return;
  trashUntil = nowMs() + 6000; $('sledgeBtn').classList.add('cool'); setTimeout(() => $('sledgeBtn').classList.remove('cool'), 6000);
  const brag = side === 'bat' ? lastRuns >= 4 : lastRuns === 0 || lastRuns === 'W';
  const kind = side + (brag && Math.random() < 0.7 ? 'Brag' : ''), i = (Math.random() * TRASH[kind].length) | 0;
  speechBubble(side, TRASH[kind][i], 'YOU', true);
  sfx('ooh'); crowdCheer(0.25); M.sledges = (M.sledges || 0) + 1;
  if (room) { room.send('trash', { kind, i, side }); return; }
  // the bot doesn't take it lying down
  if (Math.random() < 0.65) setTimeout(() => { if (M && !frozen) speechBubble(side === 'bat' ? 'bowl' : 'bat', pick(COMEBACK[kind]), side === 'bat' ? 'BOWLER' : 'BATTER', false); }, 1500);
}
function remoteTrash(d) {
  if (!M || !TRASH[d.kind] || !TRASH[d.kind][d.i]) return;   // fixed lines only: nothing typed travels between players
  speechBubble(d.side === 'bat' ? 'bat' : 'bowl', TRASH[d.kind][d.i], 'THEM', false); sfx('ooh'); crowdCheer(0.25);
}
// ---------- FX queue: event pop-ups show instantly; banners queue behind them instead of stacking ----------
let bannerQ = [], bannerUntil = 0, comicUntil = 0;
const nowMs = () => performance.now();
// true while a pop-up, banner or celebration is on screen or waiting: nobody bowls until it's clear
const fxBusy = () => bannerQ.length > 0 || nowMs() < bannerUntil || nowMs() < comicUntil || now < celebrateUntil;
function comic(text, color, size, burst, top, small, sub) {
  if (burst && !small) screenShow(text, sub || '', '#111', 2.2);
  if (burst || sub) comicUntil = Math.max(comicUntil, nowMs() + (sub ? 2200 : 1300));
  const el = document.createElement('div'); el.className = 'fx' + (small ? ' small' : '') + (sub ? ' withsub' : '');
  const sz = Math.min(size, innerWidth * 0.16 * size / 60);
  el.style.top = top || '38%';
  el.innerHTML = (burst ? '<div class="b" style="background-color:' + (color === '#ffe14a' ? '#ff3d6e' : '#ffe14a') + '"></div>' : '') + '<div class="t" style="font-size:' + sz + 'px;color:' + color + '">' + text + '</div>' + (sub ? '<div class="sl">' + sub + '</div>' : '');
  $('fxLayer').appendChild(el); setTimeout(() => el.remove(), sub ? 2300 : 1500);
}
// ---------- streaks: sixes in a row, hat-tricks ----------
const SIX_STREAK = {
  2: ['DOUBLE DHAMAKA!', ['Ek-e chhakka, dui-e boom! Bowler-er BP barche 📈', 'Back to back! Bowler ekhon jaanalar baire takay 🪟', 'Abar?! Mama shanti dao 😩']],
  3: ['HAT-TRICK OF SIXES!', ['Bowler ammu-ke phone dicche 📞', 'Teen-ta chhakka, teen-ta chayer cup khali ☕☕☕', 'Ei bowler-er bari kothay? Shanto-na dite jabo 🙏']],
  4: ['FOUR IN A ROW!', ['Stadium-er bahire chayer dokan-e ball porche ☕', 'Gallery-te ekhon helmet pore boshte hobe ⛑️', 'Captain bowler-ke dhore niye gese 🫢']],
  5: ['FIVE! FIVE!!', ['Bowler resign letter likhche ✍️', 'Ball shesh, notun ball anao! 🛒', 'Ei over-e TV channel-er TRP double 📺']],
  6: ['SIX SIXES!!!', ['Ei over ta museum-e rakha hobe 🏛️', 'Itihash! Nana-nati shobai golpo korbe 👴👶', 'Bowler ar kono din bowling korbe na 🕊️']]
};
const WK_STREAK = {
  2: ['ON A HAT-TRICK!', ['Next batter er haat kapche 🥶', 'Pavilion-e line lege gese 🚶🚶', 'Batter-ra helmet na, doa pore ashche 🤲']],
  3: ['HAT-TRICK!!!', ['Teen bar out! Batting line-up na, tash-er ghor 🃏', 'Hat-trick! Bowler ke kandhe tulo 🙌', 'Teen-ta wicket, ekta o run na. Bhalo bhalo 😈']],
  4: ['FOUR IN FOUR!', ['Bowler na, eita to bulldozer 🚜', 'Batting team bari jacche, gari dakao 🚐']],
  5: ['FIVE IN FIVE!', ['Puro team bari ja, bhaat kha 🍚', 'Record book-e naam uthlo! 📖']]
};
const XTRA_STREAK = {
  2: ['DUI TA TANA!', ['Bowler ki free-te run dicche? 🎁', 'Mama tumi bowler na donor? 💸', 'Umpire er haat byatha shuru 💪']],
  3: ['TIN TA TANA!!', ['Wide er dokan khule bosheche 🏪', 'Ei rate-e to batting-i lagbe na 😂', 'Captain matha-y haat diye boshe ase 🤦']],
  4: ['EXTRAS PARTY!', ['Run-er Eid mubarak! 🎉', 'Umpire ekhon gym kore ashche, haat dui ta ekdom fit 🏋️', 'Bowler ke ekta GPS kine dao keu 🛰️']]
};
// ---------- milestones: team 50/100/150/200, batter 50/100 ----------
const TEAM_MS = {
  50: ['FIFTY UP!', ['Gallery-te dhol baje 🥁', 'Hafsenchuri team-er! Chalo chalo 🚀']],
  100: ['HUNDRED UP!', ['Para-r shobai chhade utheche 🏠', 'Shotok! Mishti bitoron hobe 🍬']],
  150: ['150 UP!', ['Scoreboard operator ghame bhije gese 😅', 'Ei rate-e to 200 o hobe mama!']],
  200: ['200!!!', ['Eita cricket na, carnival 🎡', 'Bowler-der jonno ekta minute nirobota 🕯️']]
};
const BAT_MS = {
  50: ['FIFTY!', ['Hafsenchuri! Bat tulo, helmet khulo 🎩', 'Fifty! Ammu TV-r shamne kandche 🥹', 'Ei to amader chele! 💪']],
  100: ['CENTURY!!!', ['SHOTOK! Ei innings-er golpo nati-natni shunbe 👴', 'Century! Biye-r proposal ashte shuru korbe 💍']]
};
let celebrateUntil = 0, celeb = null, fwUntil = 0, fwTimer = null;
// a short celebration (3–5 s): the next ball waits for it
function celebrate(who, pose, secs, e = 0, p = null) { const from = now + 1.1; celeb = { who, pose, secs, e, p, from, until: from + secs }; celebrateUntil = Math.max(celebrateUntil, celeb.until); }
const celebrating = () => !!celeb && now >= celeb.from && now < celeb.until;
function milestones(I, before, batBefore, batter, name) {
  for (const m of [50, 100, 150, 200]) if (before < m && I.runs >= m) {
    const [t, subs] = TEAM_MS[m]; banner(t, pick(subs), '#1fbf5f'); crowdCheer(0.8); burstConfetti(0, 0, 3, 160, 9);
  }
  for (const m of [50, 100]) if (batBefore < m && batter.runs >= m) {
    const [t, subs] = BAT_MS[m]; banner(t + ' · ' + name.split(' ').pop().toUpperCase(), pick(subs), '#d4a017');
    crowdCheer(1); burstConfetti(BAT.x, BAT.y, 2, 260, 8); celebrate('bat', 'raisebat', m === 100 ? 4.5 : 3.2, m === 100 ? 1 : 0, batter.p); sfx('crowd');
    career(batTeam(), m === 50 ? 'fifties' : 'hundreds');
    ticker(name + ' brings up ' + (m === 50 ? 'a fifty' : 'a HUNDRED') + '! Bat raised to the dressing room.');
  }
}
function streaks(I, fig, o) {
  fig.xStreak = o.extra ? (fig.xStreak || 0) + 1 : 0;   // wides / no-balls in a row from this bowler
  if (fig.xStreak >= 2) {
    const n = fig.xStreak, [t, subs] = XTRA_STREAK[Math.min(n, 4)];
    banner(n > 4 ? n + ' TANA EXTRAS!' : t, pick(subs), '#ff9f1c');
    ticker(n + (o.extra === 'wd' ? ' wides' : ' extras') + ' in a row! ' + pick(['Gift er pore gift!', 'Free runs, free runs!', 'Batting team chill korche 😎']));
  }
  if (o.extra === 'wd') return;                      // wides don't break the six/wicket streaks
  I.sixStreak = o.runs === 6 ? (I.sixStreak || 0) + 1 : 0;
  fig.wStreak = o.out ? (fig.wStreak || 0) + 1 : 0;
  const n6 = I.sixStreak, nw = fig.wStreak;
  if (n6 >= 2) {
    const [t, subs] = SIX_STREAK[Math.min(n6, 6)];
    banner(n6 > 6 ? n6 + ' IN A ROW?!' : t, pick(subs), '#ff3d6e'); crowdCheer(1);
    ticker(n6 + ' sixes in a row! ' + pick(['Kono thamathami nai!', 'Ki shuru holo eta!', 'The bowler wants his mum.']));
  }
  if (nw >= 2) {
    const [t, subs] = WK_STREAK[Math.min(nw, 5)];
    banner(t, pick(subs), nw >= 3 ? '#e8323c' : '#2f6bff'); if (nw >= 3) { crowdCheer(1); burstConfetti(0, 0, 3, 220, 10); celebrate('team', 'cheer', 3.5); }
    if (nw === 3) career(bowlTeam(), 'hattricks');
  }
}
// ttl: drop the banner if it would have to wait longer than this (e.g. 'OVER 3' once the next ball is under way)
// ---------- crowd heckles: little speech bubbles from the stands ----------
const FANS = ['🧔', '👳‍♂️', '👩', '🧕', '👴', '🧒', '👨‍🦱', '👵', '🤓', '😎'];
const HECKLE = {
  six: ['Eta ki marlo re bhai!! 🔥', 'Mama ball ta amar dike! 🙌', 'Ammu ami TV te! 📺', 'Ar ekta! Ar ekta!', 'Bowler-ke bari pathao!'],
  four: ['Shabash! 👏', 'Fielder bhai, ghum theke utho!', 'Char! Char! Char!'],
  wicket: ['Jaa jaa, bari jaa! 👋', 'Ki khela dekhte ashlam re 😩', 'Batting-e ke anse eitare?!', 'Out! Out! Out!'],
  dot: ['Eii halare bowling-e ke anse?! 😤', 'Mama ekta chhakka maro na!', 'Ghum pacche… 😴', 'Taka ferot chai! 💸', 'Bat ta ghuraiya dekh!'],
  extra: ['Wide er dokan! 🏪', 'Bowler bhai, chosma lagbe? 🤓', 'Free run, free run! 🎁'],
  drop: ['Ami dhortam eita! 🙋', 'Haat-e tel! 🫠', 'Bhai tumi bari jao!'],
  idle: ['Chhakka chai! Chhakka chai! 🎶', 'Ole ole ole 🎵', 'Bhai ekta selfie! 🤳', 'Captain, amake namao! 🙋', 'Fuchka wala kothay? 🥟']
};
let lastHeckle = 0;
// ---------- rain stops play ----------
let rainOff = 0;
function rainDue(I) {
  const r = M.cond.rainStop; if (!r || M.rainDone || M.cond.weather !== 'drizzle') return false;
  const ov = Math.min(M.overs - 1, Math.max(1, Math.floor(r.f * M.overs)));
  return M.inn.indexOf(I) === (M.mode === 'smash' ? 0 : r.inn) && I.over === ov;
}
const RAIN_SAY = ['It\'s pouring now. The umpires take them off!', 'Brishti eshe gelo! Covers on, everyone runs for shelter.', 'Rain stops play. Ground staff sprinting with the covers!', 'Heavens open over the stadium. Players off the field!'];
const RAIN_CROWD = [['☂️', 'Chhata ber koro, chhata!'], ['🌧️', 'Khichuri weather, mama! 🍲'], ['🥟', 'Fuchka bhije gelo re!'], ['🔊', 'DJ bhai, brishti-r gaan chalao! 🎶'], ['☕', 'Ekhon ekta gorom cha lagbe ☕']];
function rainDelay() {
  M.rainDone = true; rainOff = 0; setState('rain');
  setRainLevel(1); sfx('crowd');
  banner('☔ RAIN STOPS PLAY', 'covers coming on', '#1b2440', 2600);
  ticker(pick(RAIN_SAY));
  [1500, 3800].forEach((t, k) => setTimeout(() => { if (state !== 'rain') return; const [f, txt] = pick(RAIN_CROWD); const el = document.createElement('div'); el.className = 'heckle'; el.style.left = (25 + k * 40 + Math.random() * 10) + '%'; el.style.top = 14 + Math.random() * 8 + '%'; el.innerHTML = '<span class="face">' + f + '</span><span>' + txt + '</span>'; $('fxLayer').appendChild(el); setTimeout(() => el.remove(), 2800); }, t));
}
function rainClear() {
  // the rain has gone: overcast from here
  M.cond.weather = 'overcast'; SIM.COND.weather = 'overcast'; setLook({ weather: 'overcast' }); updateCondChip();
  setCovers(false); banner('PLAY RESUMES', 'the rain has cleared', '#1fbf5f', 1800);
  ticker(pick(['The rain\'s gone, covers off, we\'re back!', 'Brishti thamse, khela abar shuru!', 'Sun peeking through. Let\'s go again!']));
  overIntro();
}
// sixes call out the stand they landed in, and a fan from that stand reacts
const INTO = ['Into the # — what a hit!', 'That\'s gone into the #!', 'Straight into the #! Somebody catch it!', 'Row Z of the #!'];
const STAND_SAY = [
  ['Fuchka-r tok-e porse ball! 🥟', 'Mama, ball ta tetul pani diye khabo!', 'Ekta fuchka free dao, ball dhorsi!'],
  ['DJ bhai, bass barao!! 🔊', 'Gaan chalao, chhakka hoise! 🎶', 'Ei shot-er upor ekta remix hobe!'],
  ['Ammu dekho, ami TV te!! 📺', 'Screen-e amar mukh! Hi Bangladesh! 👋', 'Replay dekhao, replay!'],
  ['AMI BALL DHORSI!! 🤪', 'Gaye rong makhsi ki emni emni?!', 'Ole ole ole, chhakka chhakka!'],
  ['Cha-e ball porse, notun cha dao! ☕', 'Shingara ar ball, dui-tai gorom! 🔥', 'Mama, ar ek cup, ei shot-er jonno!'],
  ['Current gelo, ball-o gelo! 💡', 'Andhare ball khuji kemne?!', 'IPS on koro, ball khujte hobe!'],
  ['Rickshaw mama, ball ta niye ashen! 🛺', 'Ei ball ekhon Mohakhali jabe!', 'Bhara koto, ball ferot dite?'],
  ['Bor-er mathay porse!! 💍', 'Biryani-r dekchi-te ball! 🍛', 'Biye bari-te chhakka, dowry-te ball!']
];
function standHeckle(i) {
  if (!M) return; lastHeckle = nowMs();
  const el = document.createElement('div'); el.className = 'heckle';
  el.style.left = (innerWidth < 600 ? 34 + Math.random() * 32 : 25 + Math.random() * 50) + '%'; el.style.top = (innerWidth < 600 ? 17 : 12) + Math.random() * 9 + '%';
  el.innerHTML = '<span class="face">' + STANDS[i].icon + '</span><span><b class="hstand">' + STANDS[i].name + '</b>' + pick(STAND_SAY[i]) + '</span>';
  $('fxLayer').appendChild(el); setTimeout(() => el.remove(), 3000);
}
// ---------- stump mic: what the fielding side says near the stumps ----------
// shown as a broadcast caption with a little mic crackle; real voice clips play if audio/stump/clips.json lists them
const STUMP = {
  runup: ['খুটিতে কর ব্যাডা!', 'চল চল, শুরু কর!', 'একটু ফুল রাখ, ফুল!', 'আস্তে দে, আস্তে!'],
  dot: ['ভালো বল, ভালো বল!', 'আরেকটা ওইখানেই দে!', 'ডট! চাপ রাখ!', 'লাইনে আছিস, থাম না!'],
  beaten: ['ব্যাটসম্যান ডরাইসে!', 'দেখ দেখ, পা নড়ে না!', 'বল দেখেই নাই!'],
  boundary: ['কি বল করস!', 'খুটিতে কর ব্যাডা!', 'ফিল্ডার ঘুমাইতেসে নাকি?', 'লাইনে রাখ, লাইনে!', 'উফফ, অল্পের জন্য!'],
  extra: ['কি বল করস!', 'বল টা কই দিলি?!', 'খুটিতে কর ব্যাডা!', 'আম্পায়ার ও হাসতেসে!'],
  wicket: ['ইয়েস! ইয়েস!', 'কইছিলাম না!', 'এইটাই চাইছিলাম!']
};
const MIC_WHO = { runup: ['Keeper', 'Slip'], dot: ['Keeper', 'Point'], beaten: ['Keeper', 'Slip'], boundary: ['Keeper', 'Mid-off'], extra: ['Keeper', 'Cover'], wicket: ['Keeper', 'Bowler'] };
let micUntil = 0, micClips = null;
const micAudio = {};   // one Audio per file, loaded up front so the voice lands with the caption
fetch('audio/stump/clips.json').then(r => r.ok ? r.json() : null).then(j => {
  micClips = j; if (!j) return;
  for (const k in j) for (const f of j[k]) if (f && !micAudio[f]) { const a = new Audio('audio/stump/' + f); a.preload = 'auto'; micAudio[f] = a; }
}).catch(() => {});
function stumpMic(kind, chance = 0.4, delay = 0) {
  if (!M || Math.random() > chance || nowMs() < micUntil) return;
  micUntil = nowMs() + 5500;
  setTimeout(() => {
    if (!M || frozen) return;
    const i = (Math.random() * STUMP[kind].length) | 0, txt = STUMP[kind][i];
    // the voice carries it; the caption only shows when there's no voice (muted, or a clip that won't play)
    const caption = () => {
      const el = document.createElement('div'); el.className = 'stumpmic';
      el.innerHTML = '<span class="mi">🎙️ STUMP MIC · ' + pick(MIC_WHO[kind]) + '</span><span class="tx">' + txt + '</span>';
      $('fxLayer').appendChild(el); setTimeout(() => el.remove(), 2900);
    };
    const clip = micClips && micClips[kind] && micClips[kind][i];
    if (clip && AU.ctx && !AU.muted) { const a = micAudio[clip] || new Audio('audio/stump/' + clip); a.currentTime = 0; a.volume = 1; noise(AU.ctx.currentTime, 0.06, 0.05, 'highpass', 3000); a.play().catch(() => { caption(); micMurmur(); }); }
    else { caption(); micMurmur(); }
  }, delay);
}
// no recorded clip: a short radio crackle + muffled voice-like murmur under the caption
function micMurmur() {
  if (!AU.ctx || AU.muted) return; const a = AU.ctx, t = a.currentTime;
  noise(t, 0.12, 0.12, 'highpass', 3000);
  const bp = a.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1100; bp.Q.value = 1.4;
  const g = a.createGain(); g.gain.value = 0.0001; bp.connect(g); g.connect(a.destination);
  const o = a.createOscillator(); o.type = 'sawtooth'; o.connect(bp);
  let tt = t + 0.08; const base = 150 + Math.random() * 60;
  for (let k = 0; k < 5 + (Math.random() * 3 | 0); k++) {
    const d = 0.09 + Math.random() * 0.1;
    o.frequency.setValueAtTime(base * (0.85 + Math.random() * 0.4), tt);
    g.gain.setValueAtTime(0.0001, tt); g.gain.exponentialRampToValueAtTime(0.09, tt + 0.02); g.gain.exponentialRampToValueAtTime(0.004, tt + d);
    tt += d + 0.02;
  }
  o.start(t + 0.08); o.stop(tt + 0.05); noise(tt, 0.08, 0.08, 'highpass', 3000);
}
function heckle(kind, chance = 0.7) {
  if (!M || Math.random() > chance || nowMs() - lastHeckle < 1400) return;
  lastHeckle = nowMs();
  const el = document.createElement('div'); el.className = 'heckle';
  el.style.left = (innerWidth < 600 ? 34 + Math.random() * 32 : 25 + Math.random() * 50) + '%'; el.style.top = (innerWidth < 600 ? 17 : 12) + Math.random() * 9 + '%';
  el.innerHTML = '<span class="face">' + pick(FANS) + '</span>' + pick(HECKLE[kind]);
  $('fxLayer').appendChild(el); setTimeout(() => el.remove(), 2600);
}
// banners: one at a time, each shown in full (up to ~4 can queue after a big ball)
function banner(a, s, col, ttl = 15000) { bannerQ.push({ a, s, col, ttl, at: nowMs() }); pumpBanners(); }
function pumpBanners() {
  const t = nowMs();
  if (frozen || t < bannerUntil || t < comicUntil) return;
  while (bannerQ.length) {
    const b = bannerQ.shift();
    if (t - b.at > b.ttl) continue;
    bannerUntil = t + 2500;
    const el = document.createElement('div'); el.className = 'banner';
    el.style.background = b.col || '#111';
    el.innerHTML = '<div class="a">' + b.a + '</div>' + (b.s ? '<div class="s">' + b.s + '</div>' : '');
    $('fxLayer').appendChild(el); setTimeout(() => el.remove(), 2300);
    screenShow(b.a.replace(/<[^>]+>/g, ''), (b.s || '').replace(/<[^>]+>/g, ''), b.col, 2.6);
    break;
  }
}
// ---------- bowler milestones: 3-fer, 5-fer, and the reverse praise for 50+ conceded ----------
const DUCK_LINES = ['Haash-er dim niye bari jao 🥚', 'Quack quack! Pavilion oi dike 🦆', 'Khata khulte parlo na mama', 'Scoreboard-e ekta boro shunno ⭕'];
const RUN_ATM = [
  ['RUN ATM 🏧', ['Shubho fifty, bowler bhai! Batter-ra dhonnobad janacche 🙏', 'Ei bowler ke Bangladesh Bank-e chakri dao 🏦', 'Batting team-er MVP: the bowler 🏆', 'PIN lagbe na, run free 💸', 'Charity award goes to… eii bowler 🎗️']],
];
function bowlerMilestones(fig, before, bpl, o) {
  const name = bpl.name.split(' ').pop().toUpperCase();
  if (before.wkts < 3 && fig.wkts >= 3 && fig.wkts < 5) { banner('3-FER · ' + name, pick(['Teen-ta tule nilo! 🎯', 'Bowler-er din aaj 😎', 'Batter-der ghum haram']), '#2f6bff'); celebrate('bowl', 'fist', 3, 0, bpl); }
  if (before.wkts < 5 && fig.wkts >= 5) {
    banner('FIVE-FOR!!! · ' + name, pick(['Panch-e panch! Ball ta tulo, crowd-ke dekhao 🖐️', 'Puro team ekai shesh korlo 🔥', 'Honours board-e naam likho ✍️']), '#e8323c');
    celebrate('bowl', 'fist', 4.5, 0, bpl); crowdCheer(1); burstConfetti(0, -10, 3, 240, 10); career(bowlTeam(), 'fifers');
  }
  if (before.runs < 50 && fig.runs >= 50) {
    const [t, subs] = RUN_ATM[0];
    banner(t + ' · ' + name, pick(subs), '#8a5cf6'); celebrate('bowl', 'sad', 2.6, 0, bpl);
    setTimeout(() => heckle('extra', 1), 900); career(bowlTeam(), 'runATM');
    ticker(bpl.name + ' has gone for 50! ' + pick(['Ki daan-khoyrat!', 'The batters send a thank-you card.', 'Generous to a fault.']));
  }
}
let timingTO = 0;
function showTiming(tierN, dt) {
  const ms = Math.round(Math.abs(dt) * 1000);
  const map = { perfect: ['PERFECT', '#ffe14a'], good: ['GOOD', '#7CFF8A'], ok: [dt < 0 ? 'EARLY' : 'LATE', '#ffb347'], edge: ['EDGED · ' + (dt < 0 ? 'EARLY' : 'LATE'), '#ff6b6b'], miss: [dt < 0 ? 'WAY TOO EARLY' : 'WAY TOO LATE', '#ff6b6b'], block: ['BLOCK', '#cfd8d3'] };
  const [txt, col] = map[tierN], el = $('timing');
  el.textContent = txt + (tierN === 'block' ? '' : ' · ' + (dt < 0 ? '-' : '+') + ms + 'ms');
  el.style.color = col; el.style.opacity = 1;
  clearTimeout(timingTO); timingTO = setTimeout(() => el.style.opacity = 0, 1300);
}
const short = n => (n.split(' ').pop() || n).toUpperCase();
const initials = n => n.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase();
const hexCol = c => '#' + c.toString(16).padStart(6, '0');
function updateHUD() {
  if (!M) return;
  const I = cur(), bt = batTeam(), bw = bowlTeam();
  $('sbTeam').textContent = bt.name.replace(/[^A-Za-z0-9 ]/g, '').slice(0, 3).toUpperCase() || 'YOU';
  $('score').textContent = I.runs + '-' + I.wkts;
  $('overs').textContent = Math.floor(I.balls / BPO) + '.' + (I.balls % BPO) + ' (' + M.overs + ')';
  const n = needInfo();
  $('need').textContent = n && n.runs > 0 ? 'NEED ' + n.runs + ' OFF ' + n.balls : 'RUN RATE ' + (I.balls ? (I.runs / (I.balls / 6)).toFixed(2) : '0.00');
  screenScore(bt.name.toUpperCase().slice(0, 10) + '  ' + I.runs + '/' + I.wkts, 'OVER ' + Math.floor(I.balls / BPO) + '.' + (I.balls % BPO) + (n && n.runs > 0 ? ' · NEED ' + n.runs + ' OFF ' + n.balls : ''));
  $('pp').style.display = I.over < ppOv() && !I.done ? 'inline-block' : 'none';
  $('fh').style.display = I.freeHit && !I.done ? 'inline-block' : 'none';
  const bc = hexCol(bt.col[0]), wc = hexCol(bw.col[0]);
  const batCell = (i, on) => { const p = bt.players[i], b = I.b[i]; return '<div class="av" style="background:' + bc + '">' + initials(p.name) + '</div><span class="nm">' + short(p.name) + '</span>' + (p.bat === 'L' ? '<span class="tag">LHB</span>' : '') + '<span class="fig">' + b.runs + ' <small>(' + b.balls + ')</small></span>'; };
  $('b1').innerHTML = batCell(I.striker); $('b1').className = 'cell on';
  $('b2').innerHTML = batCell(I.non); $('b2').className = 'cell';
  if (I.curBowler >= 0) { const p = bw.players[I.curBowler], f = I.fig[I.curBowler] || { balls: 0, runs: 0, wkts: 0 }; $('bw').innerHTML = '<div class="av" style="background:' + wc + '">' + initials(p.name) + '</div><span class="nm">' + short(p.name) + '</span><span class="tag">' + bowlTag(p) + '</span><span class="fig">' + f.wkts + '-' + f.runs + ' <small>(' + Math.floor(f.balls / 6) + '.' + f.balls % 6 + ')</small></span>'; }
  else $('bw').innerHTML = '';
  $('balls').innerHTML = I.overBalls.map(b => '<span class="' + (b === 'W' ? 'w' : b === '6' ? 's6' : b === '4' ? 's4' : b === '0' ? 'd' : b[0] === 'W' || b[0] === 'N' ? 'x' : '') + '">' + (b === '0' ? '•' : b) + '</span>').join('');
}
// ---------- timing ring (batting guide): closes on the bat at the perfect moment ----------
const assistMul = () => profile.assist !== false ? 1.3 : 1;
let lastSwingDt = null, tbarKey = null, acTier = null, acDt = null;
function timingBar() {
  const bar = $('tbar');
  const on = M && localBats() && D && (state === 'delivery' || (state === 'hit' || state === 'result') && lastSwingDt != null);
  if (!on) { bar.classList.remove('on'); if (state !== 'delivery') lastSwingDt = null; return; }
  const A = 0.6, B = 0.3, span = A + B, Z = SIM.timingZones(D, striker(), bowlerP(), assistMul());
  const pos = dt => clamp((dt + A) / span * 100, 0, 100);
  const key = D.T + ':' + Z.perfect;
  if (tbarKey !== key) {
    tbarKey = key;
    const s = [['#55606e', -A], ['#e8323c', -Z.edge], ['#ffb347', -Z.ok], ['#9be77a', -Z.good], ['#1fe05a', -Z.perfect], ['#9be77a', Z.perfect], ['#ffb347', Z.good], ['#e8323c', Z.ok], ['#55606e', Z.edge]];
    let g = []; for (let i = 0; i < s.length; i++) { const a = pos(s[i][1]), b = i + 1 < s.length ? pos(s[i + 1][1]) : 100; g.push(s[i][0] + ' ' + a + '%', s[i][0] + ' ' + b + '%'); }
    $('tzones').style.background = 'linear-gradient(90deg,' + g.join(',') + ')';
    $('tsweet').style.left = pos(-Z.perfect) + '%'; $('tsweet').style.width = (pos(Z.perfect) - pos(-Z.perfect)) + '%';
  }
  const dt = swung && lastSwingDt != null ? lastSwingDt : (state === 'delivery' ? st - D.T : null);
  if (dt == null) { bar.classList.remove('on'); return; }
  $('tmark').style.left = pos(dt) + '%';
  $('tmark').classList.toggle('hit', swung && lastSwingDt != null);
  bar.classList.add('on');
}
function timingRing() {
  const on = M && profile.assist !== false && localBats() && state === 'delivery' && D && !swung && st > D.T - 0.7 && st < D.T + 0.2;
  const T = $('ringT'), S = $('ringS');
  if (!on) { T.style.opacity = S.style.opacity = 0; return; }
  const c = SIM.ballAt(D, D.T), [x, y] = worldToScreen(c.x, CONTACT_Y, Math.max(0.5, c.z));
  const left = D.T - st, r = 20 + Math.max(0, left) * 190, perfect = Math.abs(left) < SIM.timingZones(D, striker(), bowlerP(), assistMul()).perfect;
  T.style.left = S.style.left = x + 'px'; T.style.top = S.style.top = y + 'px';
  S.style.width = S.style.height = (r * 2) + 'px';
  T.style.opacity = 1; S.style.opacity = left < -0.05 ? 0 : 1;
  S.style.borderColor = perfect ? '#7CFF8A' : left > 0.12 ? '#ffffff' : '#ffe14a';
}
// ---------- minimap (bottom right): live field, tap to open the full map ----------
let miniT = 0;
function drawMini() {
  if (!M || fielders.length < 6) return;
  const cv = $('mini'), g = cv.getContext('2d'), W = cv.width, c = W / 2, s = c / (SIM.R + 2);
  const P = o => [c - o.x * s, c - o.y * s];
  g.clearRect(0, 0, W, W);
  g.fillStyle = '#3fae4b'; g.beginPath(); g.arc(c, c, SIM.R * s, 0, 7); g.fill();
  g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineWidth = 3; g.stroke();
  g.setLineDash([6, 6]); g.lineWidth = 2; g.beginPath(); SIM.ringPath(64).forEach((p, i) => { const x = c - p.x * s, y = c - p.y * s; i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.stroke(); g.setLineDash([]);
  g.fillStyle = '#e3cf96'; g.fillRect(c - 1.6 * s, c - 11 * s, 3.2 * s, 22 * s);
  const fcol = hexCol(bowlTeam().col[0]), bcol = hexCol(batTeam().col[0]);
  fielders.forEach(f => { const [x, y] = P(f); g.fillStyle = fcol; g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 7, 0, 7); g.fill(); g.stroke(); });
  const [bx, by] = P({ x: BAT.x, y: BAT.y }); g.fillStyle = bcol; g.beginPath(); g.arc(bx, by, 6, 0, 7); g.fill();
  if ((state === 'hit' || state === 'delivery') && (HIT || D)) { const b = HIT && state === 'hit' ? SIM.hitBallPos(HIT, st, fielders) : SIM.ballAt(D, st); const [x, y] = P(b); g.fillStyle = '#fff'; g.strokeStyle = '#e8323c'; g.lineWidth = 3; g.beginPath(); g.arc(x, y, 5, 0, 7); g.fill(); g.stroke(); }
}
$('miniWrap').addEventListener('click', e => {
  e.stopPropagation();
  if (!M || fielders.length < 6) return;
  openFieldEditor(!(localBowls() && state === 'await_bowl' && !meterOn));
});
// ================= cards UI =================
const ICON = { BAT: '🏏', WK: '🧤', AR: '⚡', FAST: '🔥', SPIN: '🌀' };
function cardHTML(p, extra) {
  const o = ovr(p);
  return '<div class="pc ' + tier(o) + ' ' + (extra || '') + '" data-id="' + p.id + '"><div class="top"><div><div class="ovr">' + o + '</div><div class="role">' + p.role + '</div></div><div class="sil">' + ICON[p.role] + '</div></div><div class="nm">' + p.name + '</div><div class="hd"><span>' + batTag(p) + '</span>' + (canBowl(p) ? '<span>' + bowlTag(p) + '</span>' : '') + (p.zulu ? '<span class="zulu">⚡ZULU</span>' : '') + '</div><div class="at">' +
    ATTRS.map(k => '<div><b>' + Math.floor(p.s[k]) + '</b>' + attrLabel(p, k) + '</div>').join('') + '</div></div>';
}
let squadSel = [];
// one screen for squad + batting order; opens before every match (opts.match) or from the menu
let squadMode = null, lastAdded = null;
function openSquad(opts) {
  squadMode = opts || null; lastAdded = null;
  squadSel = profile.squad.slice();
  $('squadTitle').textContent = squadMode ? 'PICK YOUR SIX' : 'MY SQUAD';
  $('saveSquad').textContent = squadMode ? "LET'S PLAY" : 'SAVE';
  renderSquad(); show('squadScr');
}
function renderSquad() {
  const order = ['BAT', 'WK', 'AR', 'FAST', 'SPIN'];
  const pool = profile.pool.slice().sort((a, b) => order.indexOf(a.role) - order.indexOf(b.role) || ovr(b) - ovr(a));
  $('cards').innerHTML = pool.map(p => { const i = squadSel.indexOf(p.id); return cardHTML(p, i >= 0 ? 'sel' : '').replace('</div></div></div>', '</div></div>' + (i >= 0 ? '<div class="ord' + (p.id === lastAdded ? ' pop' : '') + '">' + (i + 1) + '</div>' : '') + '</div>'); }).join('');
  $('cards').querySelectorAll('.pc').forEach(c => c.onclick = () => {
    audioUnlock();
    const id = c.dataset.id, i = squadSel.indexOf(id);
    if (i >= 0) { squadSel.splice(i, 1); lastAdded = null; sfx('catch'); }
    else if (squadSel.length < 6) { squadSel.push(id); lastAdded = id; sfx(squadSel.length === 6 ? 'big' : 'bat'); }
    renderSquad();
  });
  const sel = squadSel.map(id => profile.pool.find(p => p.id === id));
  const cnt = r => sel.filter(p => p.role === r).length;
  $('squadMix').innerHTML = [['BAT', '🏏'], ['WK', '🧤'], ['AR', '⚡'], ['FAST', '🔥'], ['SPIN', '🌀']].map(([r, ic]) => '<span class="' + (r === 'WK' && cnt('WK') !== 1 ? 'bad' : '') + '">' + ic + ' ' + cnt(r) + '</span>').join('') +
    '<span class="rt">' + (sel.length ? Math.round(sel.reduce((s, p) => s + ovr(p), 0) / sel.length) : '–') + ' TEAM</span>' +
    '<span class="op">' + (sel[0] ? 'Openers: ' + sel.slice(0, 2).map(p => p.name.split(' ').pop()).join(' & ') : 'Tap your opener') + '</span>';
  const prob = squadProblem(sel);
  $('squadMsg').textContent = prob || (squadMode ? '✓ Ready! ' + sel[0].name + ' takes strike.' : '✓ Squad ready');
  $('squadMsg').style.color = prob ? '#e8323c' : '#1fbf5f';
  $('saveSquad').disabled = !!prob;
}
$('openSquad').onclick = () => openSquad();
// home panels: leaderboard and settings open over the menu; ✕, the dark backdrop or Esc closes them
function openPanel(id) { $(id).classList.add('show'); if (id === 'lbPanel') renderLB('lbMenu'); }
$('openLB').onclick = () => openPanel('lbPanel'); $('openSet').onclick = () => openPanel('setPanel');
document.querySelectorAll('.mpanel').forEach(pn => { pn.onclick = e => { if (e.target === pn || e.target.classList.contains('pX')) pn.classList.remove('show'); }; });
addEventListener('keydown', e => { if (e.key === 'Escape') document.querySelectorAll('.mpanel.show').forEach(pn => pn.classList.remove('show')); });
$('clearSquad').onclick = () => { squadSel = []; lastAdded = null; renderSquad(); };
$('squadBack').onclick = () => { squadMode = null; show('menu'); refreshMenu(); };
$('saveSquad').onclick = () => {
  if (squadProblem(squadSel.map(id => profile.pool.find(p => p.id === id)))) return;
  profile.squad = squadSel.slice(); saveProfile(profile);
  const m = squadMode; squadMode = null;
  if (m) { hideAll(); m.done(squadOf(profile)); } else { show('menu'); refreshMenu(); }
};

function showBowlerPicker(I, cb) {
  const t = M.teams[I.bowl], el = eligibleBowlers(I);
  let list = el.length ? el : t.players.map((p, i) => i).filter(i => canBowl(t.players[i]) && i !== I.lastBowler);
  const idx = t.players.map((p, i) => i).sort((a, b) => t.players[b].s.BWL - t.players[a].s.BWL);
  $('pickList').innerHTML = idx.map(i => { const p = t.players[i];
    if (!canBowl(p)) return '';
    const f = I.fig[i] || { balls: 0, runs: 0, wkts: 0 }, ok = list.includes(i);
    return '<div class="pc mini ' + tier(ovr(p)) + (ok ? '' : ' dis') + '" data-i="' + i + '"><div class="ovr">' + Math.floor(p.s.BWL) + '</div><div class="nm">' + p.name + '<br><small>' + BOWL_NAME[bowlTag(p)] + ' · ' + attrLabel(p, 'BWL') + ' ' + Math.floor(p.s.BWL) + ' · ACC ' + Math.floor(p.s.ACC) + '</small></div><div>' + Math.floor(f.balls / 6) + ' ov<br>' + f.wkts + '-' + f.runs + '</div></div>';
  }).join('');
  let picked = false;
  $('pickList').querySelectorAll('.pc').forEach(c => c.onclick = () => { if (picked) return; picked = true; hideAll(true); cb(+c.dataset.i); });
  show('pickScr', true);
}

// ================= menus =================
function hideAll(keepHud) { document.querySelectorAll('.overlay, .mpanel').forEach(o => o.classList.remove('show')); if (!keepHud) { $('bowlbar').classList.add('hide'); } }
function show(id, keep) { hideAll(keep); $(id).classList.add('show'); }
document.querySelectorAll('.oversSel span').forEach(s => s.onclick = () => { oversSetting = +s.dataset.ov; document.querySelectorAll('.oversSel span').forEach(x => x.classList.toggle('on', x === s)); });
function refreshMenu() {
  const r = profile.record;
  const sq = squadOf(profile);
  $('record').textContent = 'Squad rating ' + (sq.length ? Math.round(sq.reduce((s, p) => s + ovr(p), 0) / sq.length) : '-') + ' · vs Bot W' + r.w + ' L' + r.l + (r.t ? ' T' + r.t : '');
}
function mySquadOrPrompt() {
  const sq = squadOf(profile);
  if (squadProblem(sq)) { openSquad(); return null; }
  return sq;
}
function botLevel() { const sq = squadOf(profile); const avg = sq.reduce((s, p) => s + ovr(p), 0) / Math.max(1, sq.length); return Math.round(clamp((avg - 62) + profile.record.w * 0.5 - profile.record.l * 0.3, -6, 14)); }
document.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => {
  audioUnlock();
  const mode = b.dataset.mode;
  openSquad({ match: true, done: sq => openMatchSettings(mode, () => startMode(mode, sq)) });
});
// ---------- batting order before every match ----------
function chooseOrder(sq, done) {
  let order = sq.map(p => p.id), fresh = false;
  const draw = () => {
    $('orderList').innerHTML = sq.slice().sort((a, b) => (order.indexOf(a.id) + 1 || 99) - (order.indexOf(b.id) + 1 || 99)).map(p => {
      const n = order.indexOf(p.id);
      return '<div class="pc mini ' + tier(ovr(p)) + '" data-id="' + p.id + '"><div class="ovr">' + (n >= 0 ? n + 1 : '–') + '</div><div class="nm">' + p.name + '<br><small>' + ROLE_NAME[p.role] + ' · ' + batTag(p) + ' · TIM ' + Math.floor(p.s.TIM) + ' · POW ' + Math.floor(p.s.POW) + ' · PLC ' + Math.floor(p.s.PLC) + '</small></div><div class="bo">' + ovr(p) + '</div></div>';
    }).join('');
    $('orderList').querySelectorAll('.pc').forEach(c => c.onclick = () => {
      if (!fresh) { order = []; fresh = true; }
      if (!order.includes(c.dataset.id)) order.push(c.dataset.id);
      draw();
    });
    $('orderGo').disabled = order.length !== 6;
    $('orderSub').textContent = fresh && order.length < 6 ? 'Tap #' + (order.length + 1) + ' (' + (6 - order.length) + ' left)' : 'Tap players in the order they bat · openers first';
  };
  $('orderReset').onclick = () => { order = []; fresh = true; draw(); };
  $('orderGo').onclick = () => {
    if (order.length !== 6) return;
    profile.squad = order.slice(); saveProfile(profile);
    hideAll(); done(order.map(id => sq.find(p => p.id === id)));
  };
  show('orderScr'); draw();
}
// ---------- match conditions: time of day setting, pitch report ----------
let pendingCond = null;
const TOD = ['auto', 'day', 'night', 'mix'];
const TOD_LABEL = { auto: '🕖 Time: AUTO', day: '🌞 Time: DAY', night: '🌙 Time: NIGHT', mix: '🎲 Time: MIX' };
// auto: night after 6 pm and before 6 am (your clock) · mix: random each match
function isNight() { const t = profile.tod || 'auto'; if (t === 'day') return false; if (t === 'night') return true; if (t === 'mix') return Math.random() < 0.5; const h = new Date().getHours(); return h >= 18 || h < 6; }
function menuLook() { const t = profile.tod || 'auto'; setLook({ night: t === 'mix' ? false : isNight(), weather: 'sunny', pitch: 'flat' }); }
$('todBtn').onclick = () => { profile.tod = TOD[(TOD.indexOf(profile.tod || 'auto') + 1) % TOD.length]; saveProfile(profile); $('todBtn').textContent = TOD_LABEL[profile.tod]; menuLook(); };
$('todBtn').textContent = TOD_LABEL[profile.tod || 'auto'];
menuLook();
const condText = c => { const P = SIM.PITCHES[c.pitch], Wt = SIM.WEATHERS[c.weather]; return { p: P, w: Wt }; };
function pitchReportHTML(c) {
  const { p, w } = condText(c);
  return '<div class="prHead">📋 PITCH REPORT ' + (c.night ? '· 🌙 NIGHT MATCH' : '· 🌞 DAY MATCH') + '</div>' +
    '<div class="prRow"><b>' + p.icon + ' ' + p.name + '</b><span>' + p.line + '</span></div>' +
    '<div class="prRow"><b>' + w.icon + ' ' + w.name + (c.weather === 'windy' ? ' ' + windKmh(c) + ' km/h' : '') + '</b><span>' + w.line + '</span></div>' +
    ((p.tip || w.tip || c.night) ? '<div class="prRow prTip"><span>💡 ' + [p.tip, w.tip, c.night && c.weather !== 'dew' ? 'Dew may settle late in the night: easier to bat second.' : ''].filter(Boolean).join(' ') + '</span></div>' : '');
}
// bot's toss call reads the pitch report: worn turners/cracks → bat first; green, clouds, dew → bowl first
function botTossBat(c) {
  const lean = { dusty: 0.85, cracked: 0.8, flat: 0.65, green: 0.2 }[c.pitch] ?? 0.5;
  let p = lean; if (c.weather === 'overcast') p -= 0.25; if (c.weather === 'dew') p -= 0.45; else if (c.night) p -= 0.2;
  const bat = Math.random() < clamp(p, 0.08, 0.92);
  const why = bat ? ({ dusty: 'it will turn square later', cracked: 'the cracks will open up', flat: 'runs on the board on a road' }[c.pitch] || 'set a target')
                  : (c.weather === 'dew' || c.night ? 'chasing under lights with dew' : c.pitch === 'green' ? 'grass on it, use the new ball' : c.weather === 'overcast' ? 'the clouds will swing it' : 'chase it down');
  return { bat, why };
}
// ---------- match settings screen (Cricket 07 style): pitch, weather, time; 🎲 = random ----------
const condPref = () => profile.cond || { pitch: 'random', weather: 'random' };
function openMatchSettings(mode, go) {
  const pref = { ...condPref(), tod: profile.tod || 'auto' };
  const row = (key, opts) => '<div class="msRow"><b>' + ({ pitch: 'PITCH', weather: 'WEATHER', tod: 'TIME OF DAY' }[key]) + '</b><div class="msOpts" data-k="' + key + '">' +
    opts.map(([v, label]) => '<span data-v="' + v + '" class="' + (pref[key] === v ? 'on' : '') + '">' + label + '</span>').join('') + '</div></div>';
  $('msBody').innerHTML =
    row('pitch', [['random', '🎲 Random'], ...Object.entries(SIM.PITCHES).map(([k, p]) => [k, p.icon + ' ' + p.name])]) +
    row('weather', [['random', '🎲 Random'], ...Object.entries(SIM.WEATHERS).map(([k, w]) => [k, w.icon + ' ' + w.name + (w.night ? ' (night)' : '')])]) +
    row('tod', [['auto', '🕖 Auto'], ['day', '🌞 Day'], ['night', '🌙 Night'], ['mix', '🎲 Random']]);
  const info = () => {
    const p = SIM.PITCHES[pref.pitch], w = SIM.WEATHERS[pref.weather];
    $('msInfo').innerHTML = (p ? '<div>' + p.icon + ' ' + p.line + '</div>' : '<div>🎲 Pitch is a surprise.</div>') + (w ? '<div>' + w.icon + ' ' + w.line + '</div>' : '<div>🎲 Weather is a surprise.</div>');
  };
  $('msBody').querySelectorAll('.msOpts span').forEach(sp => sp.onclick = () => {
    const k = sp.parentNode.dataset.k; pref[k] = sp.dataset.v;
    sp.parentNode.querySelectorAll('span').forEach(x => x.classList.toggle('on', x === sp));
    if (k === 'weather' && pref.weather === 'dew' && pref.tod === 'day') { pref.tod = 'night'; $('msBody').querySelectorAll('[data-k="tod"] span').forEach(x => x.classList.toggle('on', x.dataset.v === 'night')); }
    info();
  });
  info();
  $('msNote').textContent = mode === 'room' ? 'Online rooms use the host\'s settings.' : '';
  $('msGo').onclick = () => {
    profile.cond = { pitch: pref.pitch, weather: pref.weather }; profile.tod = pref.tod; saveProfile(profile);
    track('settings', mode, { pitch: pref.pitch, weather: pref.weather, tod: pref.tod });
    $('todBtn').textContent = TOD_LABEL[profile.tod]; go();
  };
  $('msBack').onclick = () => { show('menu'); refreshMenu(); };
  show('matchSet');
}
const windKmh = c => Math.round(Math.hypot(c.wind.x, c.wind.y) * 3.6);
function updateCondChip() {
  if (!M) return;
  const { p, w } = condText(M.cond);
  let wind = '';
  if (M.cond.weather === 'windy') { const deg = Math.atan2(-M.cond.wind.x, M.cond.wind.y) * 180 / Math.PI; wind = ' <i class="windA" style="transform:rotate(' + deg.toFixed(0) + 'deg)">↑</i> ' + windKmh(M.cond); }
  const wear = SIM.COND.wear || 0, dew = SIM.dewLevel();
  const state_ = M.cond.pitch === 'dusty' && wear > 0.35 ? ' · <b>TURNING ' + (wear > 0.7 ? 'SQUARE' : 'MORE') + '</b>' : M.cond.pitch === 'cracked' && wear > 0.4 ? ' · <b>CRACKS OPENING</b>' :
    M.cond.pitch === 'green' && wear > 0.5 ? ' · <b>GRASS WEARING</b>' : '';
  $('condChip').innerHTML = p.icon + ' ' + p.name + state_ + ' · ' + w.icon + wind + (dew > 0.25 ? ' · 💧 <b>DEW</b>' : '');
}
// pitch wear: 0 at the first ball, 1 at the last ball of the match (Quick Smash only uses the first half)
function updateWear() {
  if (!M) return;
  const I = cur(), inns = M.mode === 'smash' ? 1 : 2;
  const w = (M.cur * M.overs + I.over + I.balls % BPO / BPO) / (2 * M.overs);
  SIM.setWear(Math.min(1, w * (inns === 1 ? 1 : 1)));
  setWearLook(SIM.COND.wear, M.cond.pitch);
  updateCondChip();
  if (I.over === 0 && M.cur === 1 && !I.wearSaid) { I.wearSaid = true; const line = wearLine(); if (line) banner('PITCH UPDATE', line, '#0b5d2e'); }
}
function wearLine() {
  const c = M.cond;
  if (c.pitch === 'dusty') return '🌵 It\'s turning more now. Spinners rubbing their hands.';
  if (c.pitch === 'cracked') return '🧱 The cracks are opening up. Watch the shooters.';
  if (c.pitch === 'green') return '🌱 The grass has worn off. Better for batting now.';
  if (SIM.dewLevel() > 0.25) return '💧 Dew is setting in. The ball is like soap.';
  return null;
}
// the pitch did something: puff on the bounce, a word from the commentators
const PITCH_SAY = {
  rip: ['Ball ta ghurlo 90 degree! 🌵', 'Dhulo uriye square turn!', 'Ki turn mama, ki turn!', 'Pitch e jadu ase!'],
  seam: ['Seam-e lege dik bodlalo! 🌱', 'Late movement off the seam!', 'Ghash theke chhutlo!'],
  shooter: ['Mati kamre gelo! 🐍 Shooter!', 'Ball ta ekdom nichu! Crack e lagse!', 'Gorto te porlo!'],
  kick: ['Crack theke lafiye uthlo! 🚀', 'Helmet bachao! Ki bounce!', 'Spat off a crack!']
};
function onBounce(D) {
  const c = M ? M.cond : SIM.COND;
  const kind = c.weather === 'drizzle' || SIM.dewLevel() > 0.25 ? 'water' : c.pitch === 'green' ? 'grass' : c.pitch === 'flat' ? 'light' : 'dust';
  pitchPuff(D.bx, D.by, kind, D.event ? 1.6 : 1);
  if (D.event) { ticker(pick(PITCH_SAY[D.event])); if (Math.random() < 0.45) comic(pick(PITCH_SAY[D.event]).split('!')[0] + '!', D.event === 'seam' ? '#1fbf5f' : '#ff9f1c', 24, false, false, true); }
}
function startMode(mode, sq) {
  const myName = profile.name || 'You';
  pendingCond = mode === 'room' ? null : SIM.rollConditions(isNight(), condPref());
  $('pitchRep').innerHTML = pendingCond ? pitchReportHTML(pendingCond) : '';
  if (mode === 'smash') startMatch('smash', [team(myName, sq, 'human', 0), team('Bot XI', botSquad(botLevel()), 'bot', 1)], 0, oversSetting);
  if (mode === 'bot') {
    const teams = [team(myName, sq, 'human', 0), team('Bot XI', botSquad(botLevel()), 'bot', 1)];
    coinToss('Call it!', true, (won, done) => {
      if (won) tossChoose(c => startMatch('bot', teams, c === 'bat' ? 0 : 1, oversSetting));
      else { const { bat, why } = botTossBat(pendingCond || { pitch: 'flat', weather: 'sunny' }); tossResult('BOT WON THE TOSS', 'Bot chose to ' + (bat ? 'bat' : 'bowl') + ' first: “' + why + '”.', () => startMatch('bot', teams, bat ? 1 : 0, oversSetting)); }
    });
  }
  if (mode === 'room') { show('roomScr'); $('pname').value = profile.name || ''; $('roomStatus').textContent = ''; $('roomCode').textContent = ''; $('shareRoom').style.display = 'none'; }
}
$('quit').onclick = e => { e.stopPropagation(); if (!M || state === 'end') return; if (M.mode === 'room') openPz('menu'); else freeze('pause'); };
addEventListener('keydown', e => {
  if (typing(e) || !M || state === 'end' || e.repeat) return;
  if (e.code !== 'Escape' && e.code !== 'KeyP') return;
  if (frozen && frozen.kind === 'pause') unfreeze();
  else if (!frozen && M.mode !== 'room') freeze('pause');
  else if (!frozen && M.mode === 'room') openPz($('pauseScr').classList.contains('hide') ? 'menu' : null);
});
function toMenu() {
  if (room) { try { room.send('bye', {}); } catch (e) {} room.leave(); room = null; }
  if (M && state !== 'end') track('quit', M.mode, { over: cur() ? cur().over : 0, secs: Math.round((performance.now() - (M.t0 || performance.now())) / 1000) });
  if (frozen) unfreeze(true); closePz();
  clearTimeout(fwTimer); fwUntil = 0; $('fwTitle').classList.remove('show'); fireworksStop(); ceremony(false); SIM.setConditions(null); setWearLook(0, 'flat'); menuLook();
  M = null; state = 'menu'; HIT = null; D = null; fielders = []; trail = []; stumpsHit = null; timeScale = 1;
  bannerQ = []; celeb = null; celebrateUntil = 0;
  $('hud').classList.add('hide'); $('quit').classList.add('hide'); $('sledgeBtn').classList.add('hide'); hint(''); ticker('');
  setTeams(0x2f6bff, 0xffe14a, 0x1fbf5f, 0xe8323c);
  show('menu'); refreshMenu(); renderLB('lbMenu');
}
$('toMenu').onclick = toMenu;
$('roomBack').onclick = () => { if (room) { room.leave(); room = null; } show('menu'); };

// ================= end of match =================
function endMatch() {
  setState('end'); hint('');
  const I0 = M.inn[0], I1 = M.inn[1];
  let title, sub = '';
  const human = M.teams.findIndex(t => t.side === 'human');
  if (M.mode === 'smash') { title = I0.wkts >= MAX_WKTS ? 'ALL OUT!' : 'INNINGS OVER'; sub = 'vs Bot XI · ' + M.overs + ' overs'; }
  else {
    const winner = I1.runs >= I1.target ? I1.bat : I1.runs === I1.target - 1 ? -1 : I1.bowl;
    title = winner < 0 ? 'TIED!' : winner === human ? 'YOU WIN!' : (M.mode === 'room' ? M.teams[winner].name + ' WINS' : 'BOT WINS');
    if (winner >= 0) sub = winner === I1.bat ? M.teams[winner].name + ' won by ' + (MAX_WKTS - I1.wkts) + ' wkts' : M.teams[winner].name + ' won by ' + (I1.target - 1 - I1.runs) + ' runs';
    if (M.mode === 'bot') { if (winner < 0) profile.record.t++; else if (winner === human) profile.record.w++; else profile.record.l++; }
    if (winner === human) { crowdCheer(1); burstConfetti(0, 0, 3, 300, 12); }
  }
  // anti-cheat: send the ball-by-ball log for checking (in the background)
  { const hi = M.teams.findIndex(t => t.side === 'human');
    M.acP = acEnd({ runs: M.inn[0].runs, wkts: M.inn[0].wkts, name: (profile.name || '').trim(), squad: (M.teams[hi] ? M.teams[hi].players : []).map(pl => ({ id: pl.id, s: pl.s })) }); }
  // analytics: result from my side
  { const hi = M.teams.findIndex(t => t.side === 'human'); let result = null;
    if (M.mode !== 'smash' && M.inn[1]) { const I1x = M.inn[1]; result = I1x.runs === I1x.target - 1 ? 'tied' : ((I1x.runs >= I1x.target ? I1x.bat : I1x.bowl) === hi ? 'won' : 'lost'); }
    track('match_end', M.mode, { runs: M.inn[0].runs, wkts: M.inn[0].wkts, result, sledges: M.sledges || 0, secs: Math.round((performance.now() - (M.t0 || performance.now())) / 1000) }); }
  // career: matches, wins, losses; new badges
  const badgesBefore = badgeTiers();
  career(M.teams[human], 'matches');
  if (M.mode !== 'smash') { const w = M.inn[1].runs >= M.inn[1].target ? M.inn[1].bat : M.inn[1].runs === M.inn[1].target - 1 ? -1 : M.inn[1].bowl; if (w === human) career(M.teams[human], 'wins'); else if (w >= 0) career(M.teams[human], 'losses'); }
  const newBadges = badgeTiers().filter((b, i) => b.tier > badgesBefore[i].tier);
  HALL.post();
  // progression for my players
  const ups = progress(profile, M.stats);
  const H = M.inn.find(I => I.bat === human) || I0;
  $('endTitle').textContent = title;
  $('endScore').textContent = M.mode === 'smash' ? I0.runs + '/' + I0.wkts : M.inn.map(I => I.runs + '/' + I.wkts).join('  v  ');
  $('endSub').textContent = sub;
  const sr = H.balls ? Math.round(H.runs / H.balls * 100) : 0;
  $('stats').innerHTML = [['SIXES', H.sixes], ['FOURS', H.fours], ['STRIKE RATE', sr], ['LONGEST', H.longest ? H.longest + 'm' : '-'], ['PERFECTS', H.perfects], ['OVERS', Math.floor(H.balls / 6) + '.' + H.balls % 6]].map(([k, v]) => '<div><b>' + v + '</b>' + k + '</div>').join('');
  $('ups').innerHTML = newBadges.map(b => '<span class="badgeNew ' + (b.shame ? 'shame' : '') + '">' + b.icon + ' NEW BADGE: ' + b.name + ' · ' + TIER_NAME[b.tier] + '</span>').join('') +
    (ups.length ? ups.slice(0, 14).map(u => '<span>▲ ' + u.name.split(' ')[0] + ' ' + u.k + ' ' + u.v + '</span>').join('') : '<span style="background:#999">No stat gains this time. Keep grinding!</span>');
  $('postBox').style.display = M.mode === 'smash' ? '' : 'none';
  $('name').value = profile.name || '';
  $('submit').disabled = false; $('submit').textContent = 'POST';
  M.posted = false;
  saveProfile(profile);
  $('again').style.display = M.mode === 'room' ? 'none' : '';
  // finale: lights down, fireworks spell the winner, then the scorecard
  const fwText = M.mode === 'smash' ? I0.runs + '/' + I0.wkts : (title === 'TIED!' ? 'TIE!' : (M.inn[1].runs >= M.inn[1].target ? M.teams[M.inn[1].bat] : M.teams[M.inn[1].bowl]).name);
  hideAll(); $('hud').classList.add('hide');
  $('fwTitle').innerHTML = (M.mode === 'smash' ? '💥 ' + title : title === 'TIED!' ? '🤝 TIED!' : '🏆 ' + esc(fwText) + ' WINS!') + '<small>tap to continue</small>';
  $('fwTitle').classList.add('show');
  ceremony(true); fireworksShow(fwText, 6.5); fwUntil = now + 6.8; crowdCheer(1);
  snapCamera({ cam: 'sky' }, now);   // hard cut, so the sky text is never seen from behind (mirrored)
  const showCard = () => { if (!M || $('endScr').classList.contains('show')) return; $('fwTitle').classList.remove('show'); fwUntil = 0; show('endScr', true); };
  clearTimeout(fwTimer); fwTimer = setTimeout(showCard, 6800);
  $('fwTitle').onclick = showCard;
  if (M.mode === 'smash') renderLB('lbOver');
  M.lastMode = M.mode;
}
$('again').onclick = () => { const mode = M ? M.mode : 'smash'; toMenu(); document.querySelector('[data-mode="' + mode + '"]').click(); };

// ================= leaderboard =================
const LB = {
  on: !!(CFG.supabaseUrl && CFG.supabaseKey),
  h() { return { apikey: CFG.supabaseKey, Authorization: 'Bearer ' + CFG.supabaseKey, 'Content-Type': 'application/json' }; },
  local() { try { return JSON.parse(localStorage.getItem('sixes_local') || '[]'); } catch (e) { return []; } },
  async top() {
    if (!this.on) return this.local();
    const r = await fetch(CFG.supabaseUrl + '/rest/v1/sixes_scores?select=name,score,wickets,sixes&order=score.desc,created_at.asc&limit=10', { headers: this.h() });
    if (!r.ok) throw new Error('lb ' + r.status); return r.json();
  },
  saveLocal(e) { const loc = this.local(); loc.push(e); loc.sort((a, b) => b.score - a.score); try { localStorage.setItem('sixes_local', JSON.stringify(loc.slice(0, 10))); } catch (x) {} }
};
// ---------- name filter: hate symbols, slurs, gali (English + Bangla), incl. l33t spellings ----------
const BAD = /(hitler|nazi(?![amr])|heil|1488|kkk|isis|nigg|n1gg|fag(?!un)|cunt|bitch|fuck|whore|slut|khanki|chudi|chuda|choda|chudir|bokachod|bainchod|madarchod|motherchod|harami|shuorer|shuar|kuttarbach|rapist)/;
const normName = n => String(n).toLowerCase().replace(/[0@4]/g, m => ({ '0': 'o', '@': 'a', '4': 'a' }[m])).replace(/[1!|]/g, 'i').replace(/3/g, 'e').replace(/[5$]/g, 's').replace(/7/g, 't').replace(/[^a-z]/g, '');
export const nameOk = n => !BAD.test(normName(n));
const showName = n => nameOk(n) ? n : 'Anonymous fan';
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
async function renderLB(id) {
  const el = $(id);
  el.innerHTML = '<h3>' + (LB.on ? 'QUICK SMASH · GLOBAL TOP 10' : 'YOUR BEST') + '</h3><ol><li class="muted">loading…</li></ol>';
  try {
    const rows = await LB.top();
    el.querySelector('ol').innerHTML = rows.length ? rows.slice(0, 10).map((r, i) => '<li><span>' + (i + 1) + '. ' + esc(showName(r.name)) + '</span><span>' + r.score + '/' + r.wickets + ' · ' + r.sixes + '×6</span></li>').join('') : '<li class="muted">No scores yet. Be the first legend.</li>';
  } catch (e) { el.querySelector('ol').innerHTML = '<li class="muted">Leaderboard offline right now.</li>'; }
}
$('submit').onclick = async () => {
  if (!M || M.posted) return;
  const I = M.inn[0], name = $('name').value.trim().slice(0, 16) || 'Anonymous';
  if (!nameOk(name)) { $('submit').textContent = 'NAME NOT ALLOWED'; setTimeout(() => $('submit').textContent = 'POST', 1800); return; }
  profile.name = name; saveProfile(profile);
  $('submit').disabled = true; $('submit').textContent = '…';
  LB.saveLocal({ name, score: I.runs, wickets: I.wkts, sixes: I.sixes });
  try {
    if (M.acP) await M.acP;
    await acPost(name); M.posted = true; $('submit').textContent = 'POSTED!';
  } catch (e) {
    const why = { 'not verified': 'NOT VERIFIED', 'name not allowed': 'NAME NOT ALLOWED', 'already posted': 'POSTED!', 'too late': 'TOO LATE' }[e.message];
    if (why) { M.posted = e.message === 'already posted'; $('submit').textContent = why; if (e.message === 'not verified') ticker('⚠️ This score could not be verified, so it stays off the global board.'); }
    else { $('submit').disabled = false; $('submit').textContent = 'RETRY'; }
  }
  renderLB('lbOver');
};
$('share').onclick = async () => {
  const I = M ? M.inn[0] : null; if (!I) return;
  const txt = M.mode === 'smash' ? 'I smashed ' + I.runs + '/' + I.wkts + ' with ' + I.sixes + ' sixes in SIXES 🏏💥 Beat that:' : $('endTitle').textContent + ' ' + $('endScore').textContent + ' in SIXES 🏏 Play me:';
  const url = location.href.split('#')[0].split('?')[0];
  try { if (navigator.share) await navigator.share({ title: 'SIXES', text: txt, url }); else { await navigator.clipboard.writeText(txt + ' ' + url); $('share').textContent = 'COPIED!'; setTimeout(() => $('share').textContent = 'SHARE', 1500); } } catch (e) {}
};

// ================= rooms =================
function roomStatus(s, ok) { $('roomStatus').textContent = s; $('roomStatus').style.color = ok ? '#1fbf5f' : '#e8323c'; }
async function enterRoom(code, host) {
  const sq = mySquadOrPrompt(); if (!sq) return;
  if (!LB.on) { roomStatus('Online rooms need Supabase config.'); return; }
  me.name = ($('pname').value.trim() || 'Player').slice(0, 16); if (!nameOk(me.name)) me.name = 'Player'; profile.name = me.name; saveProfile(profile);
  roomStatus('Connecting…', true);
  track('room', 'room', { role: host ? 'host' : 'guest' });
  try { room = await joinRoom(CFG, code, me); }
  catch (e) { roomStatus('Could not connect (' + e.message + ').'); room = null; return; }
  room.host = host; room.code = code; room.peerHello = null; room.overs = oversSetting;
  $('roomCode').textContent = code; $('shareRoom').style.display = '';
  roomStatus(host ? 'Room ready. Send the code to your mate…' : 'Joined. Waiting for host…', true);
  const hello = () => room.send('hello', { name: me.name, squad: sq });
  room.on('peer', () => { hello(); });
  room.on('hello', d => {
    if (!room.peerHello) hello();
    room.peerHello = d;
    roomStatus(d.name + ' is here!', true);
    if (room.host && !room.tossed) {
      // host flips the coin; the guest calls it, like a visiting captain
      room.tossed = true;
      room.cond = SIM.rollConditions(isNight(), condPref()); pendingCond = room.cond; $('pitchRep').innerHTML = pitchReportHTML(room.cond);
      room.send('toss', { coin: Math.random() < 0.5 ? 'H' : 'T', cond: room.cond });
      coinToss(d.name + ' is calling…', false);
    }
  });
  const go = hostBats => { if (room.started) return; room.started = true; room.send('start', { overs: room.overs, hostBats, hostSquad: sq, hostName: me.name, cond: room.cond }); setTimeout(() => beginRoomMatch(hostBats, sq, me.name, room.peerHello.squad, room.peerHello.name, room.overs), 400); };
  room.on('toss', d => { if (room.host) return; room.coin = d.coin; room.cond = d.cond; $('pitchRep').innerHTML = d.cond ? pitchReportHTML(d.cond) : ''; coinToss('Call it!', true, null, d.coin); });
  room.on('call', d => {   // host: guest called
    if (!room.host) return;
    spinCoin(d.coin);
    const guestWon = d.call === d.coin;
    setTimeout(() => {
      if (guestWon) tossResult(room.peerHello.name + ' WON THE TOSS', 'Waiting for their choice…');
      else tossChoose(c => go(c === 'bat'), 'YOU WON THE TOSS!');
    }, 1400);
  });
  room.on('choice', d => { if (room.host) go(!d.bat); });
  room.on('start', d => { if (room.host || room.started) return; room.started = true; if (d.cond) room.cond = d.cond; beginRoomMatch(d.hostBats, d.hostSquad, d.hostName, sq, me.name, d.overs); });
  room.on('bowl', d => { remoteBowl = d; });
  room.on('res', d => { remoteRes = d; });
  room.on('timeout', () => remoteTimeout());
  room.on('trash', d => remoteTrash(d));
  room.on('resume', () => { if (frozen && frozen.kind === 'timeout') unfreeze(); });
  room.on('left', () => { if (M && state !== 'end') { banner('OPPONENT LEFT', 'match abandoned', '#e8323c'); setTimeout(toMenu, 2000); } else roomStatus('Opponent left.'); });
  room.on('bye', () => { if (M && state !== 'end') { banner('OPPONENT LEFT', 'match abandoned', '#e8323c'); setTimeout(toMenu, 2000); } });
  hello();
}
// ---------- coin toss ----------
function spinCoin(face) {
  const c = $('coin'); c.classList.remove('spin'); void c.offsetWidth;
  c.style.setProperty('--end', (1800 + (face === 'T' ? 180 : 0)) + 'deg'); c.classList.add('spin');
}
// call=true shows HEADS/TAILS. cb(won) for local tosses; forcedCoin for room guests
function coinToss(text, call, cb, forcedCoin) {
  show('tossScr'); $('tossTitle').textContent = 'TOSS'; $('tossText').textContent = text;
  $('tossCall').style.display = call ? '' : 'none'; $('tossBtns').style.display = 'none'; $('tossGo').style.display = 'none';
  $('coin').classList.remove('spin'); $('coin').style.transform = '';
  const pickCall = myCall => {
    $('tossCall').style.display = 'none';
    const coin = forcedCoin || (Math.random() < 0.5 ? 'H' : 'T');
    spinCoin(coin); sfx('woosh');
    if (room && forcedCoin) room.send('call', { call: myCall, coin });
    setTimeout(() => {
      const won = myCall === coin;
      $('tossText').textContent = (coin === 'H' ? 'Heads' : 'Tails') + '!';
      if (room && forcedCoin) { if (won) tossChoose(c => { room.send('choice', { bat: c === 'bat' }); tossResult('YOU WON THE TOSS!', 'Starting…'); }, 'YOU WON THE TOSS!'); else tossResult('YOU LOST THE TOSS', 'Waiting for their choice…'); }
      else if (cb) cb(won);
    }, 1400);
  };
  $('callH').onclick = () => pickCall('H'); $('callT').onclick = () => pickCall('T');
}
function tossChoose(cb, title) {
  $('tossTitle').textContent = title || 'YOU WON THE TOSS!'; $('tossText').textContent = 'Bat or bowl first?';
  $('tossBtns').style.display = ''; $('tossGo').style.display = 'none';
  $('tossBat').onclick = () => { $('tossBtns').style.display = 'none'; cb('bat'); };
  $('tossBowl').onclick = () => { $('tossBtns').style.display = 'none'; cb('bowl'); };
}
function tossResult(title, text, onGo) {
  $('tossTitle').textContent = title; $('tossText').textContent = text; $('tossBtns').style.display = 'none';
  $('tossGo').style.display = onGo ? '' : 'none'; if (onGo) $('tossGo').onclick = onGo;
}
// ---------- field editor (bowling side) ----------
// edits the field as the bowler sees it (TV view: batter at top, screen-left = +x); stored canonical (right-hander)
let fe = null;
function openFieldEditor(readOnly) {
  const I = cur(), h = SIM.hand(striker());
  // read-only (batting / mid-delivery): show where everyone actually is
  const homes = readOnly ? fielders.slice(0, 4).map(f => ({ x: f.x, y: f.y, deep: SIM.isOutside(f) })) : SIM.mirrorHomes(I.homes, h).map(o => ({ ...o }));
  fe = { h, homes, drag: -1, readOnly: !!readOnly };
  document.querySelector('#fieldScr .presets').style.display = readOnly ? 'none' : '';
  document.querySelector('#fieldScr .big2').textContent = readOnly ? 'FIELD MAP' : 'SET YOUR FIELD';
  $('fieldDone').textContent = readOnly ? 'CLOSE' : 'DONE';
  $('fieldMsg').textContent = '';
  show('fieldScr', true); drawField();
}
function feScale(cv) { return cv.width / 2 / (SIM.R + 3); }
function feToScreen(cv, o) { const s = feScale(cv); return [cv.width / 2 - o.x * s, cv.height / 2 - o.y * s]; }
function feToWorld(cv, px, py) { const s = feScale(cv); return { x: (cv.width / 2 - px) / s, y: (cv.height / 2 - py) / s }; }
function feRuleCheck(homes) {
  const max = SIM.maxOutside(fo(cur().over)), out = homes.filter(SIM.isOutside).length;
  return { out, max, ok: out <= max };
}
function drawField() {
  const cv = $('fieldCv'), g = cv.getContext('2d'), W = cv.width, s = feScale(cv), c = W / 2;
  g.clearRect(0, 0, W, W);
  g.fillStyle = '#45bd52'; g.beginPath(); g.arc(c, c, SIM.R * s, 0, 7); g.fill();
  g.strokeStyle = '#fff'; g.lineWidth = 3; g.stroke();
  g.setLineDash([6, 6]); g.lineWidth = 2; g.beginPath(); SIM.ringPath(64).forEach((p, i) => { const x = c - p.x * s, y = c - p.y * s; i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.stroke(); g.setLineDash([]);
  g.fillStyle = '#e3cf96'; g.fillRect(c - 1.5 * s, c - 11 * s, 3 * s, 22 * s);
  const dot = (o, col, r, label) => { const [x, y] = feToScreen(cv, o); g.fillStyle = col; g.strokeStyle = '#111'; g.lineWidth = 2; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.stroke(); if (label) { g.font = '800 11px Nunito, sans-serif'; g.textAlign = 'center'; g.lineWidth = 3; g.strokeStyle = 'rgba(0,0,0,.6)'; g.strokeText(label, x, y - r - 4); g.fillStyle = '#fff'; g.fillText(label, x, y - r - 4); } };
  dot({ x: SIM.BAT_OFFSET * fe.h, y: SIM.BAT.y }, '#1fbf5f', 7);
  dot({ x: 0, y: 14.2 }, '#2f6bff', 6);
  dot({ x: 0.9, y: -9 }, '#2f6bff', 6);
  const chk = feRuleCheck(fe.homes);
  fe.homes.forEach((o, i) => dot(o, SIM.isOutside(o) ? '#ffe14a' : '#6ee7ff', 11, SIM.posName({ x: o.x * fe.h, y: o.y })));
  $('fieldInfo').textContent = 'Outside the ring: ' + chk.out + ' / ' + chk.max + (cur().over < ppOv() ? ' (powerplay)' : '') + (fe.readOnly ? '' : ' · drag to move');
}
(function fieldInput() {
  const cv = $('fieldCv');
  const pos = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * cv.width / r.width, (e.clientY - r.top) * cv.height / r.height]; };
  cv.addEventListener('pointerdown', e => {
    if (!fe || fe.readOnly) return; const [px, py] = pos(e);
    let best = -1, bd = 30;
    fe.homes.forEach((o, i) => { const [x, y] = feToScreen(cv, o); const d = Math.hypot(x - px, y - py); if (d < bd) { bd = d; best = i; } });
    fe.drag = best; if (best >= 0) { fe.prev = { ...fe.homes[best] }; cv.setPointerCapture(e.pointerId); }
  });
  cv.addEventListener('pointermove', e => {
    if (!fe || fe.drag < 0) return; const [px, py] = pos(e); let p = feToWorld(cv, px, py);
    const r = Math.hypot(p.x, p.y); if (r > SIM.R - 3) { p.x *= (SIM.R - 3) / r; p.y *= (SIM.R - 3) / r; }
    if (Math.abs(p.x) < 2.2 && Math.abs(p.y) < 12) p.x = p.x < 0 ? -2.2 : 2.2;   // keep off the pitch
    fe.homes[fe.drag] = { x: +p.x.toFixed(2), y: +p.y.toFixed(2), deep: SIM.isOutside(p) };
    $('fieldMsg').textContent = feRuleCheck(fe.homes).ok ? '' : 'Too many outside the ring!';
    drawField();
  });
  const up = () => {
    if (!fe || fe.drag < 0) return;
    if (!feRuleCheck(fe.homes).ok) { fe.homes[fe.drag] = fe.prev; $('fieldMsg').textContent = 'Powerplay rule: max ' + SIM.maxOutside(fo(cur().over)) + ' outside the ring'; }
    fe.drag = -1; drawField();
  };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  document.querySelectorAll('.presets button').forEach(b => b.onclick = () => {
    if (!fe) return;
    fe.homes = SIM.FIELD_PRESETS[b.dataset.p](fo(cur().over)).map(o => ({ ...o, x: o.x * fe.h }));
    $('fieldMsg').textContent = ''; drawField();
  });
  $('fieldDone').onclick = () => {
    if (!fe) return; const I = cur();
    if (fe.readOnly) { fe = null; hideAll(true); return; }
    I.homes = SIM.mirrorHomes(fe.homes, fe.h);           // back to canonical
    I.customField = true; fe = null;
    hideAll(true); applyHand(false); showBowlUI();
    ticker('Field set. ' + I.homes.filter(SIM.isOutside).length + ' out on the boundary.');
  };
  addEventListener('keydown', e => { if (e.code === 'KeyF' && M && !frozen && localBowls() && state === 'await_bowl' && !meterOn && !fe) openFieldEditor(); });
})();
function beginRoomMatch(hostBats, hostSquad, hostName, guestSquad, guestName, overs) {
  const host = room.host;
  const teams = [team(hostName, hostSquad, host ? 'human' : 'remote', 0), team(guestName, guestSquad, host ? 'remote' : 'human', 1)];
  banner('TOSS', (hostBats ? hostName : guestName) + ' bats first', '#ff3d6e');
  pendingCond = room.cond || null;
  startMatch('room', teams, hostBats ? 0 : 1, overs);
}
$('createRoom').onclick = () => { audioUnlock(); if (room) { room.leave(); room = null; } enterRoom(makeCode(), true); };
$('joinRoom').onclick = () => { audioUnlock(); const c = $('joinCode').value.trim().toUpperCase(); if (c.length !== 4) { roomStatus('Enter the 4-letter code.'); return; } if (room) { room.leave(); room = null; } enterRoom(c, false); };
$('shareRoom').onclick = async () => {
  const url = location.href.split('#')[0].split('?')[0] + '?room=' + room.code, txt = 'Play me in SIXES 🏏 Room code ' + room.code + ':';
  try { if (navigator.share) await navigator.share({ title: 'SIXES room', text: txt, url }); else { await navigator.clipboard.writeText(txt + ' ' + url); $('shareRoom').textContent = 'COPIED!'; } } catch (e) {}
};
// deep link ?room=CODE
const qCode = new URLSearchParams(location.search).get('room');
if (qCode) { show('roomScr'); $('joinCode').value = qCode.toUpperCase().slice(0, 4); $('pname').value = profile.name || ''; roomStatus('Enter your name and hit JOIN.', true); }

$('assistBtn').onclick = e => { e.stopPropagation(); setAssist(profile.assist === false); };
$('assistMenu').onclick = () => setAssist(profile.assist === false);
addEventListener('keydown', e => { if (e.code === 'KeyG') setAssist(profile.assist === false); });
addEventListener('keydown', e => { if (e.code === 'KeyZ' && !e.repeat && M) talkTrash(); });
$('sledgeBtn').onclick = e => { e.stopPropagation(); talkTrash(); };
setAssist(profile.assist !== false);
// graphics: Auto (starts medium on phones, high on desktop, steps down if it lags) or a fixed level
// ---------- "Optimising for your device": time the stadium at Ultra for ~2s, then pick a tier ----------
let bench = null, detected = null;
const BENCH_LINES = ['Pitch roller chalano hocche…', 'Crowd-ke cha dewa hocche ☕', 'Umpire-er chosma mucha hocche 👓', 'Stump-e glue lagano hocche 🧴', 'Floodlight-er bulb bodlano hocche 💡', 'Ball-e thuthu dewa nishedh, polish hocche ✨'];
function startBench() {
  setAutoQuality(false); setQuality('ultra');
  bench = { t: 0, n: 0, sum: 0, warm: 0.6, len: 2.2, line: 0 };
  $('loadScr').classList.add('show'); $('loadLine').textContent = BENCH_LINES[0];
}
function benchTick(raw) {
  const b = bench; b.t += Math.min(raw, 0.25);
  if (b.t > b.warm) { b.n++; b.sum += raw; }
  $('loadBar').style.width = Math.min(100, b.t / b.len * 100) + '%';
  const li = Math.min(BENCH_LINES.length - 1, Math.floor(b.t / b.len * BENCH_LINES.length));
  if (li !== b.line) { b.line = li; $('loadLine').textContent = BENCH_LINES[li]; }
  if (b.t < b.len) return;
  const ms = b.n ? b.sum / b.n * 1000 : 50;
  detected = ms < 13 ? 'ultra' : ms < 20 ? 'high' : ms < 34 ? 'medium' : 'low';
  bench = null;
  $('loadTier').textContent = detected.toUpperCase() + ' mode · ' + Math.round(1000 / ms) + ' fps at full settings';
  setTimeout(() => { $('loadScr').classList.remove('show'); applyGfx(); }, 700);
}
function applyGfx() {
  const g = profile.gfx || 'auto';
  if (g === 'auto') { setQuality(detected || (matchMedia('(pointer: coarse)').matches ? 'medium' : 'high')); setAutoQuality(true); }
  else { setAutoQuality(false); setQuality(g); }
  $('gfxBtn').textContent = 'Graphics: ' + (g === 'auto' ? 'AUTO (' + (detected || 'auto') + ')' : g.toUpperCase());
}
$('gfxBtn').onclick = () => { const order = ['auto', 'ultra', 'high', 'medium', 'low']; profile.gfx = order[(order.indexOf(profile.gfx || 'auto') + 1) % order.length]; saveProfile(profile); applyGfx(); };
onQuality(q => { $('gfxBtn').textContent = 'Graphics: AUTO (' + q + ')'; });
if ((profile.gfx || 'auto') === 'auto') startBench(); else applyGfx();
refreshMenu(); renderLB('lbMenu');
if (document.fonts && document.fonts.load) document.fonts.load('40px Bangers').catch(() => {});

// test hook
window.__sixes = { rain: () => rainDelay(), trash: () => { trashUntil = 0; talkTrash(); }, mic: (k, d) => stumpMic(k, 1, d || 0), standSay: i => standHeckle(i), standAt: (x, y) => standAt(x, y), get state() { return state; }, get st() { return st; }, get D() { return D; }, get HIT() { return HIT; }, get M() { return M; }, humanSwing: a => humanSwing(a), humanBowl: t => humanBowl(t), profile: () => profile, get frozen() { return frozen; }, fxBusy: () => fxBusy(), banner: (a, b, c) => banner(a, b, c), endMatch: () => endMatch(), get now() { return now; }, celebrate: (...a) => celebrate(...a), applyBall: o => applyBall(o), openHall: t => openHall(t), openHelp: p => openHelp(p), wear: w => { SIM.setWear(w); setWearLook(w, M ? M.cond.pitch : 'dusty'); updateCondChip(); }, cond: () => SIM.COND, botToss: c => botTossBat(c), fw: t => { setState('end'); ceremony(true); fireworksShow(t, 6); fwUntil = now + 6; snapCamera({ cam: 'sky' }, now); }, setCond: c => { SIM.setConditions(c); setLook(c); if (M) { M.cond = { ...SIM.COND }; updateCondChip(); } }, pickBowler: i => { $('pickList').querySelector('[data-i="' + i + '"]').click(); } };


// ================= career, badges, Hall of Fame / Shame =================
function career(t, k, n = 1) {
  if (!t || t.side !== 'human' || !n) return;
  const c = profile.career || (profile.career = {});
  c[k] = (c[k] || 0) + n;
}
const TIER_NAME = ['', 'BRONZE', 'SILVER', 'GOLD'];
const BADGES = [
  { k: 'sixes', icon: '💥', name: 'Chhakka Machine', lv: [10, 100, 500], desc: 'sixes hit' },
  { k: 'fifties', icon: '🏏', name: 'Half-Ton Hero', lv: [1, 10, 50], desc: 'fifties' },
  { k: 'hundreds', icon: '👑', name: 'Shotok Shamrat', lv: [1, 5, 20], desc: 'hundreds' },
  { k: 'wkts', icon: '🎯', name: 'Wicket Shikari', lv: [10, 50, 200], desc: 'wickets' },
  { k: 'hattricks', icon: '🎩', name: 'Hat-trick Hero', lv: [1, 3, 10], desc: 'hat-tricks' },
  { k: 'fifers', icon: '🖐️', name: 'Panch-Phoron', lv: [1, 3, 10], desc: 'five-wicket hauls' },
  { k: 'perfects', icon: '⏱️', name: 'Timing Ustad', lv: [25, 200, 1000], desc: 'perfect shots' },
  { k: 'wins', icon: '🏆', name: 'Match Winner', lv: [5, 25, 100], desc: 'wins' },
  { k: 'ducks', icon: '🦆', name: 'Haash-er Dim', lv: [1, 10, 50], desc: 'ducks', shame: true },
  { k: 'goldenDucks', icon: '🥚', name: 'Sonar Haash', lv: [1, 5, 20], desc: 'golden ducks', shame: true },
  { k: 'runATM', icon: '🏧', name: 'Run ATM', lv: [1, 5, 20], desc: 'spells of 50+ conceded', shame: true },
  { k: 'extras', icon: '🏪', name: 'Wide-er Dokan', lv: [10, 50, 200], desc: 'wides & no-balls', shame: true },
  { k: 'sixesConceded', icon: '🎁', name: 'Chhakka Donor', lv: [10, 50, 200], desc: 'sixes conceded', shame: true },
  { k: 'losses', icon: '🍽️', name: 'Harer Khaddo', lv: [5, 25, 100], desc: 'losses', shame: true }
];
function badgeTiers() {
  const c = profile.career || {};
  return BADGES.map(b => { const v = c[b.k] || 0; return { ...b, v, tier: b.lv.filter(x => v >= x).length }; });
}
const HALL = {
  dev() { if (!profile.device) { profile.device = (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => (Math.random() * 16 | 0).toString(16))); saveProfile(profile); } return profile.device; },
  async post() {
    const name = (profile.name || '').trim();
    if (!LB.on || !name || !nameOk(name)) return;
    try { await fetch(CFG.supabaseUrl + '/rest/v1/rpc/sixes_hall_post', { method: 'POST', headers: LB.h(), body: JSON.stringify({ p_device: this.dev(), p_name: name.slice(0, 16), s: profile.career || {} }) }); } catch (e) {}
  },
  async top(stat) {
    const r = await fetch(CFG.supabaseUrl + '/rest/v1/rpc/sixes_hall_top', { method: 'POST', headers: LB.h(), body: JSON.stringify({ p_stat: stat, p_limit: 5 }) });
    if (!r.ok) throw new Error('hall ' + r.status); return r.json();
  }
};
const GLOBAL_FAME = [['sixes', 'Most sixes 💥'], ['hundreds', 'Most hundreds 👑'], ['fifties', 'Most fifties 🏏'], ['wkts', 'Most wickets 🎯'], ['hattricks', 'Hat-tricks 🎩']];
const GLOBAL_SHAME = [['ducks', 'Most ducks 🦆'], ['golden_ducks', 'Golden ducks 🥚'], ['run_atm', 'Run ATM spells 🏧'], ['extras', 'Most extras 🏪'], ['sixes_conceded', 'Sixes donated 🎁']];
let hallTab = 'fame';
function openHall(tab) {
  if (tab) hallTab = tab;
  const shame = hallTab === 'shame';
  document.querySelectorAll('#hallTabs span').forEach(x => x.classList.toggle('on', x.dataset.t === hallTab));
  $('hallScr').classList.toggle('shameMode', shame);
  $('hallTitle').textContent = shame ? 'HALL OF SHAME' : 'HALL OF FAME';
  $('hallBadges').innerHTML = badgeTiers().filter(b => !!b.shame === shame).map(b => {
    const next = b.lv[b.tier], prev = b.tier ? b.lv[b.tier - 1] : 0, pct = next ? clamp((b.v - prev) / (next - prev), 0, 1) * 100 : 100;
    return '<div class="bdg t' + b.tier + '"><div class="ic">' + b.icon + '</div><div class="bn">' + b.name + '<small>' + (b.tier ? TIER_NAME[b.tier] : 'LOCKED') + ' · ' + b.v + ' ' + b.desc + '</small><div class="bp"><i style="width:' + pct + '%"></i></div><small>' + (next ? 'next: ' + next : 'maxed out!') + '</small></div></div>';
  }).join('');
  const boards = shame ? GLOBAL_SHAME : GLOBAL_FAME;
  $('hallGlobal').innerHTML = LB.on ? boards.map(([k, t]) => '<div class="hb"><b>' + t + '</b><ol data-k="' + k + '"><li class="muted">…</li></ol></div>').join('') : '<div class="muted">Global hall needs Supabase.</div>';
  show('hallScr');
  if (LB.on) boards.forEach(async ([k]) => {
    const ol = $('hallGlobal').querySelector('[data-k="' + k + '"]');
    try { const rows = await HALL.top(k); ol.innerHTML = rows.length ? rows.map((r, i) => '<li><span>' + (i + 1) + '. ' + esc(showName(r.name)) + '</span><span>' + r.value + '</span></li>').join('') : '<li class="muted">Nobody yet. Be the first!</li>'; }
    catch (e) { ol.innerHTML = '<li class="muted">Opening soon 🚧</li>'; }
  });
}
$('openHall').onclick = () => openHall('fame');
document.querySelectorAll('#hallTabs span').forEach(x => x.onclick = () => openHall(x.dataset.t));
$('hallBack').onclick = () => { show('menu'); refreshMenu(); };

// ================= pause (solo) & timeouts (rooms) =================
// frozen: the whole game stops — no sim time, no render, sound suspended; canvas goes grey + blurred
let frozen = null;
const TIMEOUT_MS = 60000;
const TO_LINES = ['Drinks break! Pani khao, plan koro 💧', 'Captain-er strategy meeting 🧠', 'Coach board-e arrow aakche ✍️', 'Bowler juta-r fita bandhche 👟', 'Batter glove bodlacche 🧤'];
function freeze(kind, opts = {}) {
  if (frozen) return;
  frozen = { kind, t0: nowMs(), ...opts };
  keys.clear(); tapKeys.clear();
  document.body.classList.add('frozen');
  try { AU.ctx && AU.ctx.suspend(); } catch (e) {}
  openPz(kind);
}
function unfreeze(silent) {
  if (!frozen) return;
  const d = nowMs() - frozen.t0;
  bannerUntil += d; comicUntil += d; bannerQ.forEach(b => b.at += d); lastHeckle += d;
  frozen = null; lastReal = performance.now();
  document.body.classList.remove('frozen');
  try { AU.ctx && !AU.muted && AU.ctx.resume(); } catch (e) {}
  closePz();
  if (!silent && M) comic(pop(['PLAY!'], ['CHOLO!', 'KHELA HOBE!']), '#ffe14a', 40, true);
}
function frozenTick() {
  if (frozen.kind !== 'timeout') return;
  const left = Math.max(0, frozen.until - nowMs());
  $('pzClock').textContent = '0:' + String(Math.ceil(left / 1000)).padStart(2, '0');
  if (left <= 0) unfreeze();
}
const humanIdx = () => M ? M.teams.findIndex(t => t.side === 'human') : -1;
function callTimeout() {
  const ti = humanIdx();
  if (!M || !room || ti < 0 || M.to[ti] || frozen) return;
  M.to[ti] = true;
  room.send('timeout', { t: Date.now() });
  closePz(); freeze('timeout', { until: nowMs() + TIMEOUT_MS, mine: true, who: M.teams[ti].name });
}
function remoteTimeout() {
  if (!M) return;
  const ri = M.teams.findIndex(t => t.side === 'remote'); if (ri >= 0) M.to[ri] = true;
  if (frozen) return;
  closePz(); freeze('timeout', { until: nowMs() + TIMEOUT_MS, mine: false, who: ri >= 0 ? M.teams[ri].name : 'Opponent' });
}
let pzQuitArm = false;
function openPz(kind) {
  if (!kind) { closePz(); return; }
  pzQuitArm = false; $('pzQuit').textContent = 'QUIT MATCH';
  const P = $('pauseScr'); P.classList.remove('hide'); P.dataset.kind = kind;
  const show_ = (id, on) => $(id).style.display = on ? '' : 'none';
  if (kind === 'pause') {
    $('pzTitle').textContent = 'PAUSED'; $('pzSub').textContent = pick(['Cha break ☕', 'Ektu jiriye nao 😮‍💨', 'Game thamano ase. Bhoy nai.']); $('pzClock').textContent = '';
    show_('pzResume', true); $('pzResume').textContent = 'RESUME'; show_('pzTimeout', false); show_('pzGuide', true); show_('pzSound', true); show_('pzClose', false);
  } else if (kind === 'timeout') {
    $('pzTitle').textContent = 'TIMEOUT'; $('pzSub').textContent = frozen.who + ' called a timeout · ' + pick(TO_LINES);
    show_('pzResume', !!frozen.mine); $('pzResume').textContent = 'BACK TO PLAY'; show_('pzTimeout', false); show_('pzGuide', true); show_('pzSound', true); show_('pzClose', false);
  } else { // room match menu (game keeps running)
    const used = M.to[humanIdx()];
    $('pzTitle').textContent = 'MATCH MENU'; $('pzSub').textContent = used ? 'You have used your timeout for this match.' : 'One 60-second timeout per side, per match.'; $('pzClock').textContent = '';
    show_('pzResume', false); show_('pzTimeout', true); $('pzTimeout').disabled = !!used; $('pzTimeout').textContent = used ? 'TIMEOUT USED' : '⏱ CALL TIMEOUT';
    show_('pzGuide', true); show_('pzSound', true); show_('pzClose', true);
  }
  $('pzGuide').textContent = 'Batting guide: ' + (profile.assist !== false ? 'ON' : 'OFF');
  $('pzSound').textContent = 'Sound: ' + (AU.muted ? 'OFF' : 'ON');
}
function closePz() { $('pauseScr').classList.add('hide'); }
$('pzResume').onclick = () => {
  if (!frozen) return;
  if (frozen.kind === 'timeout') { if (!frozen.mine) return; if (room) room.send('resume', {}); }
  unfreeze();
};
$('pzTimeout').onclick = callTimeout;
$('pzClose').onclick = closePz;
$('pzGuide').onclick = () => { setAssist(profile.assist === false); $('pzGuide').textContent = 'Batting guide: ' + (profile.assist !== false ? 'ON' : 'OFF'); };
$('pzSound').onclick = () => { audioUnlock(); AU.muted = !AU.muted; $('mute').textContent = AU.muted ? '🔇' : '🔊'; $('pzSound').textContent = 'Sound: ' + (AU.muted ? 'OFF' : 'ON'); };
$('pzQuit').onclick = () => { if (!pzQuitArm) { pzQuitArm = true; $('pzQuit').textContent = 'TAP AGAIN TO QUIT'; return; } toMenu(); };
addEventListener('blur', () => { if (M && state !== 'end' && !frozen && M.mode !== 'room') freeze('pause'); });   // tab switch / alt-tab pauses solo games


// ================= how to play =================
let helpPage = 0;
const helpPages = () => [...document.querySelectorAll('#hPages .hp')];
// three panels: 📱 Touch (phones) · 🖱️ Mouse (computers, recommended: plays exactly like touch) · ⌨️ Keys
function setHelpDev(mode) {
  const H = $('helpScr');
  H.classList.toggle('kbMode', mode === 'kb'); H.classList.toggle('msMode', mode === 'ms');
  document.querySelectorAll('#helpScr .tw').forEach(el => { const t = el.dataset.t || (el.dataset.t = el.textContent); el.textContent = mode === 'ms' ? (t[0] === 'T' ? 'Click' : 'click') : t; });
  document.querySelectorAll('#hDev span').forEach(x => { x.classList.toggle('on', x.dataset.d === mode); if (x.dataset.d === 'ms') x.textContent = '🖱️ Mouse' + (isTouch ? '' : ' (recommended)'); });
}
function helpGo(i) {
  const P = helpPages(); helpPage = clamp(i, 0, P.length - 1);
  P.forEach((p, k) => p.classList.toggle('on', k === helpPage));
  $('hDots').innerHTML = P.map((_, k) => '<i class="' + (k === helpPage ? 'on' : '') + '" data-k="' + k + '"></i>').join('');
  $('hDots').querySelectorAll('i').forEach(d => d.onclick = () => helpGo(+d.dataset.k));
  $('hPrev').disabled = helpPage === 0;
  $('hNext').textContent = helpPage === P.length - 1 ? (innerWidth < 360 ? 'PLAY! 🏏' : "LET'S PLAY! 🏏") : 'NEXT ▶';
  $('hPages').scrollTop = 0;
}
// the bowling page shows the real in-game movement gauge (pace + spin), lighting up like in a match
let helpFanT = null;
function helpFanStart() {
  const svgs = [$('hFanPace'), $('hFanSpin')];
  buildFan(false, svgs[0]); buildFan(true, svgs[1]);
  clearInterval(helpFanT); let k = 0;
  helpFanT = setInterval(() => {
    if (!$('helpScr').classList.contains('show')) { clearInterval(helpFanT); return; }
    const c = k % (2 * MOVE_N - 2), i = c < MOVE_N ? c : 2 * MOVE_N - 2 - c; k++;
    svgs.forEach(sv => sv.querySelectorAll('.mv').forEach((el, j) => el.classList.toggle('on', j === i)));
  }, 280);
}
function openHelp(page = 0) { setHelpDev(isTouch ? 'tc' : 'ms'); $('helpScr').classList.add('show'); helpGo(page); helpFanStart(); }
function closeHelp() { track('help', null, { page: helpPage + 1, done: helpPage === helpPages().length - 1 }); clearInterval(helpFanT); $('helpScr').classList.remove('show'); if (!profile.seenHelp) { profile.seenHelp = true; saveProfile(profile); } }
$('openHelp').onclick = () => openHelp(0);
$('pzHelp').onclick = () => openHelp(M && localBowls() ? 3 : 1);
$('hPrev').onclick = () => helpGo(helpPage - 1);
$('hNext').onclick = () => { if (helpPage === helpPages().length - 1) closeHelp(); else helpGo(helpPage + 1); };
$('hClose').onclick = closeHelp;
document.querySelectorAll('#hDev span').forEach(x => x.onclick = () => setHelpDev(x.dataset.d));
addEventListener('keydown', e => {
  if (!$('helpScr').classList.contains('show')) return;
  if (e.code === 'ArrowRight' || e.code === 'Enter') { e.stopImmediatePropagation(); $('hNext').click(); }
  else if (e.code === 'ArrowLeft') { e.stopImmediatePropagation(); helpGo(helpPage - 1); }
  else if (e.code === 'Escape') { e.stopImmediatePropagation(); closeHelp(); }
}, true);
{ let sx = null; const hp = $('hPages');
  hp.addEventListener('touchstart', e => { sx = e.touches[0].clientX; }, { passive: true });
  hp.addEventListener('touchend', e => { if (sx == null) return; const dx = e.changedTouches[0].clientX - sx; sx = null; if (Math.abs(dx) > 50) helpGo(helpPage + (dx < 0 ? 1 : -1)); }); }
// first visit: show it once the device check is done
{ const t = setInterval(() => { if (!profile.seenHelp && !$('loadScr').classList.contains('show') && !M && $('menu').classList.contains('show')) { clearInterval(t); openHelp(0); } else if (profile.seenHelp) clearInterval(t); }, 500); }

// anonymous analytics (see js/track.js)
initTracking(CFG, HALL.dev(), () => getQuality(), () => { const n = (profile.name || '').trim(); return n && n !== 'Player' && nameOk(n) ? n : ''; });

initAC(CFG, HALL.dev());
