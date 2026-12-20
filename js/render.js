// three.js stadium, stick players, ball, trails, cameras.
import * as THREE from 'three';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { R, RING, BAT, STUMPS_Y, clamp, lerp, ringPath } from './sim.js?v=2612202331';
import { Player, OUTLINE } from './players.js?v=2612202331';

// sim (x, y, z-up) -> three (x, z, y)
export const V = (x, y, z = 0) => new THREE.Vector3(x, z, y);

let renderer, scene, camera, W = 1, H = 1;
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
let camMode = 'menu', camFov = 40;

export function initRender(canvas) {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  scene = new THREE.Scene();
  scene.background = skyTexture();
  scene.fog = new THREE.Fog(0xbfe3ff, 120, 260);
  camera = new THREE.PerspectiveCamera(40, 1, 0.5, 700);
  camPos.copy(V(0, 70, 45)); camLook.copy(V(0, 0, 0));
  scene.add(new THREE.HemisphereLight(0xeaf6ff, 0x4f8a3a, 1.5));
  const sun = new THREE.DirectionalLight(0xfff4e0, 2.6);
  sun.position.copy(V(-30, -20, 60)); sun.target.position.copy(V(0, 5, 0));
  sun.castShadow = true; sun.shadow.mapSize.set(1536, 1536); sunRef = sun;
  Object.assign(sun.shadow.camera, { left: -60, right: 60, top: 60, bottom: -60, near: 10, far: 160 });
  sun.shadow.bias = -0.0005;
  scene.add(sun, sun.target);
  buildStadium();
  buildDynamic();
  resize();
  addEventListener('resize', resize);
  return { renderer, scene, camera };
}
function resize() {
  W = innerWidth; H = innerHeight;
  renderer.setSize(W, H);
  camera.aspect = W / H; camera.updateProjectionMatrix();
  for (const m of lineMats) m.resolution.set(W, H);
}
function skyTexture() {
  const c = document.createElement('canvas'); c.width = 4; c.height = 256;
  const g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 256);
  gr.addColorStop(0, '#2f8cff'); gr.addColorStop(0.55, '#8fd0ff'); gr.addColorStop(1, '#e8f7ff');
  g.fillStyle = gr; g.fillRect(0, 0, 4, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function canvasTex(w, h, draw, repeat) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); }
  return t;
}

// ---------- static stadium ----------
let crowd; const placards = [];
function buildStadium() {
  // grass
  const grass = canvasTex(1024, 1024, (g, w, h) => {
    g.fillStyle = '#45bd52'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 16; i++) { g.fillStyle = i % 2 ? '#52cc5f' : '#45bd52'; g.fillRect(i * w / 16, 0, w / 16, h); }
    for (let i = 0; i < 9000; i++) { g.fillStyle = `rgba(${Math.random() < .5 ? '20,80,20' : '120,200,110'},.08)`; g.fillRect(Math.random() * w, Math.random() * h, 3, 3); }
  });
  const field = new THREE.Mesh(new THREE.CircleGeometry(R + 4, 96), new THREE.MeshStandardMaterial({ map: grass, roughness: 0.95 }));
  field.rotation.x = -Math.PI / 2; field.receiveShadow = true; scene.add(field);
  // pitch
  const pitchTex = canvasTex(128, 1024, (g, w, h) => {
    g.fillStyle = '#e3cf96'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2500; i++) { g.fillStyle = `rgba(${Math.random() < .5 ? '150,120,70' : '240,225,180'},.18)`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
    g.fillStyle = '#fff';
    const Y = y => (y + 12) / 24 * h;
    for (const y of [-10, 10]) g.fillRect(0, Y(y) - 2, w, 4);
    for (const y of [-10.9, 10.9]) g.fillRect(w * 0.08, Y(y) - 2, w * 0.84, 4);
    for (const x of [0.2, 0.8]) for (const s of [-1, 1]) g.fillRect(w * x - 2, s < 0 ? Y(-12) : Y(10), 4, h * 2 / 24);
    const X = x => (x + 1.525) / 3.05 * w;
    for (const end of [-1, 1]) for (const x of [-0.89, 0.89]) { const y0 = end > 0 ? Y(8.6) : Y(-10); g.fillRect(X(x) - 2, y0, 4, h * 1.4 / 24); }
  });
  const pitch = new THREE.Mesh(new THREE.PlaneGeometry(3.05, 24), new THREE.MeshStandardMaterial({ map: pitchTex, roughness: 1 }));
  pitch.rotation.x = -Math.PI / 2; pitch.position.y = 0.01; pitch.receiveShadow = true; scene.add(pitch);
  // ring (dashed)
  const pts = ringPath(128).map(p => V(p.x, p.y, 0.03));
  const ring = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineDashedMaterial({ color: 0xffffff, dashSize: 1.2, gapSize: 1.2, transparent: true, opacity: 0.8 }));
  ring.computeLineDistances(); scene.add(ring);
  // rope
  const rope = new THREE.Mesh(new THREE.TorusGeometry(R, 0.12, 6, 128), new THREE.MeshStandardMaterial({ color: 0xffffff }));
  rope.rotation.x = Math.PI / 2; rope.position.y = 0.1; scene.add(rope);
  // ad boards
  const words = [['SIXES!', '#ffe14a', '#111'], ['patiHash', '#ff3d6e', '#fff'], ['KABOOM', '#2f6bff', '#fff'], ['GULLY COLA', '#111', '#ffe14a']];
  const boardMats = words.map(([t, bg, fg]) => new THREE.MeshStandardMaterial({ map: canvasTex(256, 32, (g, w, h) => { g.fillStyle = bg; g.fillRect(0, 0, w, h); g.fillStyle = fg; g.font = 'bold 24px Impact, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, w / 2, h / 2 + 1); }), emissive: 0x222222, roughness: 0.6 }));
  const N = 44, rB = R + 2;
  for (let i = 0; i < N; i++) {
    const a = (i + 0.5) / N * Math.PI * 2, wSeg = 2 * Math.PI * rB / N;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(wSeg * 0.98, 0.9), boardMats[i % 4]);
    m.position.copy(V(Math.cos(a) * rB, Math.sin(a) * rB, 0.45));
    m.lookAt(0, 0.45, 0); scene.add(m);
  }
  // stands (lathe) + crowd
  const prof = [[R + 3.2, 0], [R + 3.3, 1.6], [R + 5, 1.6]];
  for (let i = 1; i <= 9; i++) prof.push([R + 5 + i * 2, 1.6 + i * 1.3], [R + 5 + i * 2 + 0.01, 1.6 + i * 1.3]);
  prof.push([R + 24, 15], [R + 24.5, 15], [R + 25, 0]);
  const stand = new THREE.Mesh(new THREE.LatheGeometry(prof.map(([r, h]) => new THREE.Vector2(r, h)), 96), new THREE.MeshStandardMaterial({ color: 0x5d6f86, side: THREE.DoubleSide, roughness: 0.9 }));
  stand.receiveShadow = true; scene.add(stand);
  const cols = [0xff3d6e, 0xffe14a, 0x6ee7ff, 0xffffff, 0x1fbf5f, 0xe8323c, 0xff9f1c, 0xb388ff, 0x2f6bff];
  const count = 8000;   // allocated for Ultra; lower tiers draw fewer
  // crowd bounce runs on the GPU (vertex shader), not 9000 matrix updates per frame on the CPU
  const crowdMat = new THREE.MeshLambertMaterial();
  crowdMat.onBeforeCompile = sh => {
    sh.uniforms.uTime = crowdU.uTime; sh.uniforms.uJump = crowdU.uJump;
    sh.vertexShader = 'uniform float uTime; uniform float uJump;\n' + sh.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n  transformed.y += max(0.0, sin(uTime * 14.0 + float(gl_InstanceID) * 1.7)) * 0.35 * uJump;');
  };
  crowd = new THREE.InstancedMesh(new THREE.BoxGeometry(0.6, 1.0, 0.45), crowdMat, count);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1), c = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const tierI = (Math.random() * 9) | 0, a = Math.random() * Math.PI * 2, r = R + 5 + tierI * 2 + 1 + Math.random() * 0.6, h = 1.6 + tierI * 1.3 + 0.4;
    const p = V(Math.cos(a) * r, Math.sin(a) * r, h);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -a + Math.PI / 2);
    m4.compose(p, q, s); crowd.setMatrixAt(i, m4); crowd.setColorAt(i, c.setHex(cols[(Math.random() * cols.length) | 0]));
  }
  scene.add(crowd);
  // placard fans in the front rows
  const SIGNS = [['MAMA CHHAKKA!', '#ffe14a', '#111'], ['AMMU HI 👋', '#fff', '#e8323c'], ['4 6 4 6', '#111', '#ffe14a'], ['BOWLER BHAI\nBASAY JAO', '#ff3d6e', '#fff'], ['OUT HOILE\nBIYE NAI', '#6ee7ff', '#111'],
    ['KABOOM!', '#ff9f1c', '#111'], ['FREE FUCHKA\nFOR SIX', '#1fbf5f', '#fff'], ['LOAD SHEDDING\nSHESH, SHOT SHURU', '#fff', '#2f6bff'], ['DHAMAKA!', '#e8323c', '#fff'], ['PICK ME\nCAPTAIN 🙋', '#b388ff', '#111']];
  for (let i = 0; i < 22; i++) {
    const [txt, bg, fg] = SIGNS[i % SIGNS.length];
    const tex = canvasTex(256, 128, (g, w, h) => { g.fillStyle = bg; g.fillRect(0, 0, w, h); g.strokeStyle = '#111'; g.lineWidth = 8; g.strokeRect(4, 4, w - 8, h - 8); g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle'; const ls = txt.split('\n'); g.font = 'bold ' + (ls.length > 1 ? 30 : 42) + 'px Impact, sans-serif'; ls.forEach((l, k) => g.fillText(l, w / 2, h / 2 + (k - (ls.length - 1) / 2) * 36)); });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.1), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
    const a = (i / 22) * Math.PI * 2 + Math.random() * 0.15, tierI = (Math.random() * 3) | 0, r = R + 6 + tierI * 2;
    sign.position.copy(V(Math.cos(a) * r, Math.sin(a) * r, 1.6 + tierI * 1.3 + 1.9));
    sign.lookAt(0, sign.position.y, 0);
    sign.userData = { y0: sign.position.y, ph: Math.random() * 6 };
    placards.push(sign); scene.add(sign);
  }
  // floodlights
  for (let i = 0; i < 4; i++) {
    const a = (i + 0.5) / 4 * Math.PI * 2, r = R + 27;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.6, 34, 8), new THREE.MeshStandardMaterial({ color: 0x8a96a6 }));
    pole.position.copy(V(Math.cos(a) * r, Math.sin(a) * r, 17)); scene.add(pole);
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(7, 4, 0.8), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff6c8, emissiveIntensity: 1.2 }));
    lamp.position.copy(V(Math.cos(a) * r, Math.sin(a) * r, 35)); lamp.lookAt(0, 0, 0); scene.add(lamp);
  }
}
const crowdU = { uTime: { value: 0 }, uJump: { value: 0 } };
export function crowdCheer(power = 1) { crowdU.uJump.value = Math.max(crowdU.uJump.value, power); }
function animCrowd(t) {
  crowdU.uTime.value = t; crowdU.uJump.value *= 0.985;
  const j = crowdU.uJump.value;
  for (const p of placards) p.position.y = p.userData.y0 + Math.max(0, Math.sin(t * (6 + j * 8) + p.userData.ph)) * (0.08 + 0.5 * j);
}

// ---------- graphics quality: auto-detect, step down if frames are slow ----------
let sunRef = null, quality = 'high';
export const QUALITY = ['ultra', 'high', 'medium', 'low'];
export function setQuality(q) {
  quality = q;
  const dpr = window.devicePixelRatio || 1;
  renderer.setPixelRatio({ ultra: Math.min(dpr, 2), high: Math.min(dpr, 1.5), medium: Math.min(dpr, 1), low: Math.min(dpr, 0.8) }[q]);
  renderer.setSize(W, H);
  if (sunRef) {
    sunRef.castShadow = q === 'ultra' || q === 'high';    // players always have blob shadows
    const ms = q === 'ultra' ? 2048 : 1536;
    if (sunRef.shadow.mapSize.x !== ms) { sunRef.shadow.mapSize.set(ms, ms); if (sunRef.shadow.map) { sunRef.shadow.map.dispose(); sunRef.shadow.map = null; } }
  }
  if (crowd) crowd.count = { ultra: 8000, high: 5000, medium: 4000, low: 2200 }[q];
  for (const m of lineMats) m.resolution.set(W, H);
}
export const getQuality = () => quality;
let ftAcc = 0, ftN = 0, slowWins = 0, autoQ = true;
export function setAutoQuality(on) { autoQ = on; slowWins = 0; ftAcc = ftN = 0; }
function autoTune(dt) {
  if (!autoQ || dt <= 0) return;
  ftAcc += dt; ftN++;
  if (ftAcc < 2) return;
  const avg = ftAcc / ftN; ftAcc = ftN = 0;
  if (document.hidden) return;
  slowWins = avg > 1 / 45 ? slowWins + 1 : 0;              // under ~45 fps for 2 windows in a row: step down
  if (slowWins >= 2 && quality !== 'low') { setQuality(QUALITY[QUALITY.indexOf(quality) + 1]); slowWins = 0; onQualityChange && onQualityChange(quality); }
}
let onQualityChange = null;
export function onQuality(f) { onQualityChange = f; }

// ---------- dynamic objects ----------
export const sticks = { field: [], bat: [], ump: null };
let ball, ballShadow, stumpsBat = [], bailsBat = [], trailLine, trailGlow, aimLine, guideLine, bounceMark, targetMark, confetti, confettiData = [];
const lineMats = [];
function buildDynamic() {
  for (let i = 0; i < 6; i++) sticks.field.push(new Player(scene, { jersey: 0x2f6bff, trim: 0xffe14a, gloves: i === 4, keeper: i === 4, pads: i === 4, helmet: i === 4 ? 0x2f6bff : null }));
  for (let i = 0; i < 2; i++) sticks.bat.push(new Player(scene, { jersey: 0x1fbf5f, trim: 0xe8323c, bat: true, pads: true, gloves: true, helmet: 0x0b5d2e }));
  sticks.ump = new Player(scene, { jersey: 0xf4f4f0, pants: 0x2b2f3a, trim: 0xf4f4f0, umpire: true });
  ball = new THREE.Mesh(new THREE.SphereGeometry(0.1, 16, 12), new THREE.MeshStandardMaterial({ color: 0xd31b1b, roughness: 0.35, emissive: 0x330000 }));
  ball.castShadow = true; scene.add(ball);
  ballShadow = new THREE.Mesh(new THREE.CircleGeometry(0.14, 12), new THREE.MeshBasicMaterial({ color: 0, transparent: true, opacity: 0.35, depthWrite: false }));
  ballShadow.rotation.x = -Math.PI / 2; scene.add(ballShadow);
  // stumps
  const stumpMat = new THREE.MeshStandardMaterial({ color: 0xf5e6c4, roughness: 0.5 });
  const stumpGeo = new THREE.CylinderGeometry(0.02, 0.02, 0.72, 8); stumpGeo.translate(0, 0.36, 0);
  for (const end of [-1, 1]) for (const x of [-0.11, 0, 0.11]) {
    const m = new THREE.Mesh(stumpGeo, stumpMat); m.position.copy(V(x, end * STUMPS_Y, 0)); m.castShadow = true; scene.add(m);
    if (end > 0) stumpsBat.push(m);
  }
  const bailGeo = new THREE.BoxGeometry(0.11, 0.025, 0.025);
  for (const end of [-1, 1]) for (const x of [-0.055, 0.055]) {
    const b = new THREE.Mesh(bailGeo, new THREE.MeshStandardMaterial({ color: 0xc98a3b })); b.position.copy(V(x, end * STUMPS_Y, 0.73)); scene.add(b);
    if (end > 0) bailsBat.push(b);
  }
  // trail lines
  const mk = (w, color, opacity, dashed) => { const m = new LineMaterial({ color, linewidth: w, transparent: true, opacity, dashed: !!dashed, dashSize: 0.8, gapSize: 0.5, depthWrite: false, worldUnits: false }); lineMats.push(m); const l = new Line2(new LineGeometry(), m); l.visible = false; l.frustumCulled = false; scene.add(l); return l; };
  trailGlow = mk(16, 0xff3d6e, 0.35); trailLine = mk(6, 0xffe14a, 1);
  aimLine = mk(5, 0x6ee7ff, 0.95, true);
  guideLine = mk(3, 0xffffff, 0.55, true);
  bounceMark = new THREE.Mesh(new THREE.RingGeometry(0.16, 0.26, 24), new THREE.MeshBasicMaterial({ color: 0xff3d6e, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
  bounceMark.rotation.x = -Math.PI / 2; bounceMark.visible = false; scene.add(bounceMark);
  // blue core + white rim + dark outline: readable on the tan pitch and for colour-blind players
  targetMark = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.5, 32), new THREE.MeshBasicMaterial({ color: 0x1557ff, side: THREE.DoubleSide, depthWrite: false }));
  const rim = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.6, 32), new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, depthWrite: false })); rim.position.z = 0.001; targetMark.add(rim);
  const edge = new THREE.Mesh(new THREE.RingGeometry(0.6, 0.66, 32), new THREE.MeshBasicMaterial({ color: 0x0a0f2c, side: THREE.DoubleSide, depthWrite: false })); targetMark.add(edge);
  const dot = new THREE.Mesh(new THREE.CircleGeometry(0.1, 16), new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, depthWrite: false })); targetMark.add(dot);
  targetMark.rotation.x = -Math.PI / 2; targetMark.visible = false; scene.add(targetMark);
  // confetti
  const N = 400, geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
  const colArr = new Float32Array(N * 3), cols = [0xff3d6e, 0xffe14a, 0x6ee7ff, 0xffffff, 0x1fbf5f], c = new THREE.Color();
  for (let i = 0; i < N; i++) { c.setHex(cols[i % cols.length]); colArr.set([c.r, c.g, c.b], i * 3); confettiData.push({ life: 0 }); }
  geo.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
  confetti = new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.5, vertexColors: true, sizeAttenuation: true }));
  confetti.frustumCulled = false; scene.add(confetti);
}
export function burstConfetti(x, y, z, n = 160, spread = 7) {
  let k = 0;
  for (const d of confettiData) {
    if (d.life > 0) continue;
    Object.assign(d, { x, y, z, vx: (Math.random() - .5) * spread * 2, vy: (Math.random() - .5) * spread * 2, vz: 4 + Math.random() * 10, life: 1.6 + Math.random() });
    if (++k >= n) break;
  }
}
function animConfetti(dt) {
  const pos = confetti.geometry.attributes.position.array;
  confettiData.forEach((d, i) => {
    if (d.life > 0) {
      d.life -= dt; d.vz -= 9.81 * dt * 0.6; d.vx *= 0.99; d.vy *= 0.99;
      d.x += d.vx * dt; d.y += d.vy * dt; d.z = Math.max(0, d.z + d.vz * dt);
      pos[i * 3] = d.x; pos[i * 3 + 1] = d.z; pos[i * 3 + 2] = d.y;
    } else { pos[i * 3 + 1] = -100; }
  });
  confetti.geometry.attributes.position.needsUpdate = true;
}
export function setTeams(fieldCol, fieldTrim, batCol, batTrim) {
  sticks.field.forEach(s => s.setColors(fieldCol, fieldTrim));
  sticks.bat.forEach(s => s.setColors(batCol, batTrim));
}
function setLine(l, ptsSim) {
  if (!ptsSim || ptsSim.length < 2) { l.visible = false; return; }
  const arr = []; for (const p of ptsSim) arr.push(p.x, p.z, p.y);
  l.geometry.dispose(); l.geometry = new LineGeometry(); l.geometry.setPositions(arr);
  l.computeLineDistances(); l.visible = true;
}

// ---------- cameras ----------
// view.cam: 'menu' | 'bat' | 'bowl' | 'field' | 'chase' ; view.chase: {ball, dir}
const tmpP = new THREE.Vector3(), tmpL = new THREE.Vector3();
function camTargets(view, t) {
  const portrait = W / H < 0.75;
  switch (view.cam) {
    // broadcast: long lens, high behind the bowler, looking down the pitch
    case 'bat': tmpP.copy(V(0.1, -34, 10.5));
      if (view.batZoom) { tmpL.copy(V(0, 7.5, 0.6)); return portrait ? 17 : 11; }   // TV zooms in as the bowler delivers
      tmpL.copy(V(0, 5.5, 0.4)); return portrait ? 25 : 16;
    case 'bowl': tmpP.copy(V(0.1, -36, 11)); tmpL.copy(V(0, 3.5, 0.3)); return portrait ? 28 : 18;
    case 'hero': { // close-up on a celebrating player (view.hero = {x, y}), slow drift
      const h = view.hero, sw = Math.sin(t * 0.5) * 1.6;
      tmpP.copy(V(h.x + 1.2 + sw, h.y - 7.5, 2.4)); tmpL.copy(V(h.x, h.y, 1.75)); return portrait ? 44 : 30;
    }
    case 'field': tmpP.copy(V(0, -62, 52)); tmpL.copy(V(0, 4, 0)); return portrait ? 62 : 44;
    case 'chase': {
      const b = view.chase.ball, d = view.chase.dir, far = Math.hypot(b.x - BAT.x, b.y - BAT.y);
      tmpP.copy(V(BAT.x - d.x * (12 + far * 0.2), BAT.y - d.y * (12 + far * 0.2), 9 + far * 0.4 + b.z * 0.35));
      tmpL.copy(V(b.x, b.y, b.z * 0.85)); return portrait ? 60 : 46;
    }
    default: { const a = t * 0.08; tmpP.copy(V(Math.cos(a) * 62, Math.sin(a) * 62, 26)); tmpL.copy(V(0, 0, 2)); return portrait ? 60 : 42; }
  }
}
export function snapCamera(view, t) { camFov = camTargets(view, t); camPos.copy(tmpP); camLook.copy(tmpL); }

// ---------- frame ----------
let shakeAmt = 0;
export function shake(a) { shakeAmt = Math.max(shakeAmt, a); }
export function render(view, t, dt) {
  // players
  view.field.forEach((f, i) => {
    const s = sticks.field[i]; s.root.visible = f.visible !== false;
    s.root.position.copy(V(f.x, f.y, 0)); s.root.rotation.y = f.face != null ? f.face : faceToward(f.x, f.y, BAT.x, BAT.y);
    s.setMirror(!!f.leftArm); s.pose(f.pose || 'idle', t + i, f.e || 0);
  });
  view.bat.forEach((b, i) => {
    const s = sticks.bat[i]; s.root.position.copy(V(b.x, b.y, 0)); s.setMirror(!!b.left);
    if (b.pose === 'stance' || b.pose === 'back' || b.pose === 'swing') { s.root.rotation.y = Math.PI / 2; s.batPose(b.pose, b.e || 0, t, b.theta || 0, b.loft || 0, b.block); }
    else { s.root.rotation.y = b.face != null ? b.face : Math.PI; s.pose(b.pose, t + i * 3, b.e || 0); }
  });
  const u = sticks.ump; const up = view.ump || { x: 0.3, y: -13.2 }; u.root.position.copy(V(up.x, up.y, 0)); u.root.rotation.y = 0.05; u.pose(view.umpPose || 'idle', t * 0.8, 0);
  // ball
  if (view.ball) {
    ball.visible = ballShadow.visible = true;
    ball.position.copy(V(view.ball.x, view.ball.y, Math.max(0.11, view.ball.z)));
    ballShadow.position.copy(V(view.ball.x, view.ball.y, 0.025));
    const sc = clamp(1 - view.ball.z / 30, 0.3, 1); ballShadow.scale.set(sc, sc, sc);
    // only boost the ball when it's far from the camera, so it never balloons near the lens
    if (view.ballBig) { const d = camera.position.distanceTo(ball.position); ball.scale.setScalar(clamp(d / 30, 1, view.ballBig)); } else ball.scale.setScalar(1);
  } else ball.visible = ballShadow.visible = false;
  // stumps
  const sh = view.stumps;
  stumpsBat.forEach((m, i) => {
    if (sh) { const e = Math.min(1, sh.e * 3); m.rotation.z = -sh.dir * (0.4 + i * 0.25) * e; m.rotation.x = 0.9 * e * (0.6 + i * 0.2); }
    else m.rotation.set(0, 0, 0);
  });
  bailsBat.forEach((b, i) => {
    const x = i ? 0.055 : -0.055;
    if (sh) { const e = sh.e; b.position.copy(V(x + sh.dir * e * 2.2 * (1 + i * 0.4), STUMPS_Y + e * 2.5, Math.max(0.02, 0.73 + e * 4 - e * e * 9))); b.rotation.z = e * 12; }
    else { b.position.copy(V(x, STUMPS_Y, 0.73)); b.rotation.set(0, 0, 0); }
  });
  // lines
  if (view.trail && view.trail.length > 1) { setLine(trailLine, view.trail); setLine(trailGlow, view.trail); trailLine.material.opacity = view.trailA; trailGlow.material.opacity = 0.35 * view.trailA; }
  else { trailLine.visible = trailGlow.visible = false; }
  if (view.aim) {
    const a = view.aim, len = a.defend ? 1.2 : 5 + a.loft * 20, pts = [];
    for (let i = 0; i <= 20; i++) { const u = i / 20; pts.push({ x: BAT.x + Math.sin(a.theta) * len * u, y: BAT.y - Math.cos(a.theta) * len * u, z: 0.15 + a.loft * len * 0.3 * Math.sin(Math.PI * u) }); }
    setLine(aimLine, pts); aimLine.material.color.setHex(a.defend ? 0xffffff : a.loft > 0 ? 0xffb347 : 0x6ee7ff);
  } else aimLine.visible = false;
  if (view.guide) { if (view.guide.pts.length > 1) setLine(guideLine, view.guide.pts); else guideLine.visible = false; if (view.guide.bounce) { bounceMark.visible = true; bounceMark.position.copy(V(view.guide.bounce.x, view.guide.bounce.y, 0.03)); } else bounceMark.visible = false; }
  else { guideLine.visible = false; bounceMark.visible = false; }
  if (view.target) { targetMark.visible = true; targetMark.position.copy(V(view.target.x, view.target.y, 0.03)); const p = 1 + Math.sin(t * 8) * 0.12; targetMark.scale.set(p, p, p); }
  else targetMark.visible = false;
  animConfetti(dt); animCrowd(t); autoTune(dt);
  // camera
  const fov = camTargets(view, t);
  const k = 1 - Math.exp(-dt * (view.cam === 'chase' ? 3.5 : view.camSnap ? 50 : 3));
  camPos.lerp(tmpP, k); camLook.lerp(tmpL, k); camFov = lerp(camFov, fov, k);
  shakeAmt *= Math.exp(-dt * 6);
  camera.position.copy(camPos).add(new THREE.Vector3((Math.random() - .5) * shakeAmt, (Math.random() - .5) * shakeAmt, 0));
  camera.lookAt(camLook);
  if (Math.abs(camera.fov - camFov) > 0.01) { camera.fov = camFov; camera.updateProjectionMatrix(); }
  renderer.render(scene, camera);
}
function faceToward(x, y, tx, ty) { return Math.atan2(tx - x, ty - y); }

// ---------- picking ----------
const ray = new THREE.Raycaster(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), ndc = new THREE.Vector2(), hit = new THREE.Vector3();
export function screenToGround(sx, sy) {
  ndc.set(sx / W * 2 - 1, -(sy / H) * 2 + 1); ray.setFromCamera(ndc, camera);
  return ray.ray.intersectPlane(plane, hit) ? { x: hit.x, y: hit.z } : null;
}
export function worldToScreen(x, y, z) {
  const v = V(x, y, z).project(camera); return [(v.x + 1) / 2 * W, (1 - v.y) / 2 * H];
}
