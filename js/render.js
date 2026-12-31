// three.js stadium, stick players, ball, trails, cameras.
import * as THREE from 'three';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { R, RING, BAT, STUMPS_Y, clamp, lerp, ringPath } from './sim.js?v=2612312333';
import { Player, OUTLINE } from './players.js?v=2612312333';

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
  hemiRef = new THREE.HemisphereLight(0xeaf6ff, 0x4f8a3a, 1.5); scene.add(hemiRef);
  const sun = new THREE.DirectionalLight(0xfff4e0, 2.6);
  sun.position.copy(V(-30, -20, 60)); sun.target.position.copy(V(0, 5, 0));
  sun.castShadow = true; sun.shadow.mapSize.set(1536, 1536); sunRef = sun;
  Object.assign(sun.shadow.camera, { left: -60, right: 60, top: 60, bottom: -60, near: 10, far: 160 });
  sun.shadow.bias = -0.0005;
  scene.add(sun, sun.target);
  buildStadium();
  buildDynamic();
  buildExtras();
  setLook({});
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
let crowd; const placards = [], fasciaMats = [];
// stands, going round from square leg (sim angle 0) anticlockwise; standAt() tells which one a ball landed in
export const STANDS = [
  { name: 'FUCHKA CORNER', icon: '🥟', bg: '#ffe14a', fg: '#111' },
  { name: 'DJ BHAI STAND', icon: '🔊', bg: '#b388ff', fg: '#111' },
  { name: 'BIG SCREEN END', icon: '📺', bg: '#111', fg: '#ffe14a' },
  { name: 'PAGLA SUPPORTER STAND', icon: '🤪', bg: '#ff3d6e', fg: '#fff' },
  { name: 'CHA-SHINGARA STAND', icon: '☕', bg: '#ff9f1c', fg: '#111' },
  { name: 'LOAD SHEDDING END', icon: '💡', bg: '#1b2440', fg: '#fff' },
  { name: 'RICKSHAW GARAGE', icon: '🛺', bg: '#1fbf5f', fg: '#fff' },
  { name: 'BIYE BARI PAVILION', icon: '💍', bg: '#e8323c', fg: '#fff' }
];
export function standAt(x, y) { const n = STANDS.length, a = (Math.atan2(y, x) + Math.PI * 2 + Math.PI / n) % (Math.PI * 2); return Math.floor(a / (Math.PI * 2) * n) % n; }
let spill = null, hemiRef = null, pitchMat = null, boardMatsRef = [], lampMats = [], glows = [];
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
  pitchMat = new THREE.MeshStandardMaterial({ map: pitchTexture('flat'), roughness: 1 });
  const pitch = new THREE.Mesh(new THREE.PlaneGeometry(3.05, 24), pitchMat);
  pitch.rotation.x = -Math.PI / 2; pitch.position.y = 0.01; pitch.receiveShadow = true; scene.add(pitch);
  buildStands();
}
// pitch surface per type: flat = pale, green = grassy, dusty = orange dust, cracked = dark cracks
function pitchTexture(type) {
  return canvasTex(128, 1024, (g, w, h) => {
    const base = { flat: '#e3cf96', green: '#b8c27a', dusty: '#d6a865', cracked: '#dcc48b' }[type] || '#e3cf96';
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2500; i++) { g.fillStyle = `rgba(${Math.random() < .5 ? '150,120,70' : '240,225,180'},.18)`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
    if (type === 'green') for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(${Math.random() < .6 ? '70,140,60' : '120,170,80'},.35)`; g.fillRect(Math.random() * w, Math.random() * h, 1.5, 4); }
    if (type === 'dusty') for (let i = 0; i < 70; i++) { const x = Math.random() * w, y = Math.random() * h, r = 6 + Math.random() * 18, gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(160,95,40,.45)'); gr.addColorStop(1, 'rgba(160,95,40,0)'); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2); }
    if (type === 'cracked') { g.strokeStyle = 'rgba(70,50,25,.75)'; g.lineWidth = 1.4; for (let i = 0; i < 46; i++) { let x = Math.random() * w, y = Math.random() * h; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 6; k++) { x += (Math.random() - .5) * 22; y += (Math.random() - .5) * 26; g.lineTo(x, y); } g.stroke(); } }
    g.fillStyle = '#fff';
    const Y = y => (y + 12) / 24 * h;
    for (const y of [-10, 10]) g.fillRect(0, Y(y) - 2, w, 4);
    for (const y of [-10.9, 10.9]) g.fillRect(w * 0.08, Y(y) - 2, w * 0.84, 4);
    for (const x of [0.2, 0.8]) for (const s of [-1, 1]) g.fillRect(w * x - 2, s < 0 ? Y(-12) : Y(10), 4, h * 2 / 24);
    const X = x => (x + 1.525) / 3.05 * w;
    for (const end of [-1, 1]) for (const x of [-0.89, 0.89]) { const y0 = end > 0 ? Y(8.6) : Y(-10); g.fillRect(X(x) - 2, y0, 4, h * 1.4 / 24); }
  });
}
function buildStands() {
  // ring (dashed)
  const pts = ringPath(128).map(p => V(p.x, p.y, 0.03));
  const ring = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineDashedMaterial({ color: 0xffffff, dashSize: 1.2, gapSize: 1.2, transparent: true, opacity: 0.8 }));
  ring.computeLineDistances(); scene.add(ring);
  // rope
  const rope = new THREE.Mesh(new THREE.TorusGeometry(R, 0.12, 6, 128), new THREE.MeshStandardMaterial({ color: 0xffffff }));
  rope.rotation.x = Math.PI / 2; rope.position.y = 0.1; scene.add(rope);
  // ad boards
  const words = [['SIXES!', '#ffe14a', '#111'], ['patiHash', '#ff3d6e', '#fff'], ['KABOOM', '#2f6bff', '#fff'], ['GULLY COLA', '#111', '#ffe14a']];
  const boardMats = boardMatsRef = words.map(([t, bg, fg]) => new THREE.MeshStandardMaterial({ map: canvasTex(256, 32, (g, w, h) => { g.fillStyle = bg; g.fillRect(0, 0, w, h); g.fillStyle = fg; g.font = 'bold 24px Impact, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, w / 2, h / 2 + 1); }), emissive: 0xffffff, emissiveIntensity: 0.3, roughness: 0.6 }));
  boardMats.forEach(m => { m.emissiveMap = m.map; });   // LED boards: they light up with their own artwork
  const N = 44, rB = R + 2;
  for (let i = 0; i < N; i++) {
    const a = (i + 0.5) / N * Math.PI * 2, wSeg = 2 * Math.PI * rB / N;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(wSeg * 0.98, 0.9), boardMats[i % 4]);
    m.position.copy(V(Math.cos(a) * rB, Math.sin(a) * rB, 0.45));
    m.lookAt(0, 0.45, 0); scene.add(m);
  }
  // light spill: a soft coloured glow on the grass in front of each board (only shows at night)
  {
    const pos = [], col = [], idx = [], c = new THREE.Color();
    for (let i = 0; i < N; i++) {   // one quad per board, in that board's colour, fading towards the middle
      c.set(words[i % 4][1]); const b = pos.length / 3;
      for (const a of [i / N * Math.PI * 2, (i + 1) / N * Math.PI * 2]) for (const [rr, k] of [[rB - 0.1, 1], [rB - 3.2, 0]]) { const v = V(Math.cos(a) * rr, Math.sin(a) * rr, 0.06); pos.push(v.x, v.y, v.z); col.push(c.r * k, c.g * k, c.b * k); }
      idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx);
    spill = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    spill.visible = false; scene.add(spill);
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
  // 2D cut-out people (one texture atlas: standing, waving, flag, arms up); shirts tinted per person
  // unlit: every fan is evenly visible whichever way the sun is; brightness follows day / cloud / night
  const crowdMat = new THREE.MeshBasicMaterial({ map: crowdAtlas(), alphaTest: 0.3, side: THREE.DoubleSide });
  crowdMat.onBeforeCompile = sh => {
    sh.uniforms.uTime = crowdU.uTime; sh.uniforms.uJump = crowdU.uJump; sh.uniforms.uLight = crowdU.uLight; sh.uniforms.uSun = crowdU.uSun; sh.uniforms.uSunAmt = crowdU.uSunAmt;
    // the sun still shapes the crowd (sunny side brighter), but wrapped so the far side never goes dark
    sh.fragmentShader = 'uniform float uLight; varying float vShade;\n' + sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n  diffuseColor.rgb *= uLight * vShade;');
    sh.vertexShader = 'uniform float uTime; uniform float uJump; uniform vec3 uSun; uniform float uSunAmt; attribute float aSil; varying float vShade;\n' + sh.vertexShader
      .replace('#include <uv_vertex>', '#include <uv_vertex>\n  float sil = aSil; if (uJump > 0.35 && mod(float(gl_InstanceID), 3.0) < 2.0) sil = 3.0;\n  vMapUv.x = (vMapUv.x + sil) / 4.0;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  transformed.y += max(0.0, sin(uTime * 14.0 + float(gl_InstanceID) * 1.7)) * 0.35 * uJump;\n  vec3 fN = normalize((instanceMatrix * vec4(0.0, 0.0, 1.0, 0.0)).xyz);\n  float wrap = dot(fN, uSun) * 0.5 + 0.5;\n  vShade = mix(1.0, 0.78 + 0.42 * wrap, uSunAmt) * (0.97 + 0.06 * fract(float(gl_InstanceID) * 0.618));');
  };
  crowdMat.customProgramCacheKey = () => 'crowdSil';
  const pg = new THREE.PlaneGeometry(0.95, 1.75); pg.translate(0, 0.86, 0);
  crowd = new THREE.InstancedMesh(pg, crowdMat, count);
  const sil = new Float32Array(count);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1), c = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const tierI = (Math.random() * 9) | 0, a = Math.random() * Math.PI * 2, r = R + 5 + tierI * 2 + 1 + Math.random() * 0.6, h = 1.6 + tierI * 1.3 - 0.05;
    const p = V(Math.cos(a) * r, Math.sin(a) * r, h);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(-Math.cos(a), -Math.sin(a)));   // face the middle
    const k = 0.88 + Math.random() * 0.22; s.set(k, k, k);
    m4.compose(p, q, s); crowd.setMatrixAt(i, m4); crowd.setColorAt(i, c.setHex(cols[(Math.random() * cols.length) | 0]));
    const r2 = Math.random(); sil[i] = r2 < 0.55 ? 0 : r2 < 0.8 ? 1 : r2 < 0.92 ? 2 : 3;
  }
  pg.setAttribute('aSil', new THREE.InstancedBufferAttribute(sil, 1));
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
  // named stands: a fascia banner above each section
  for (let i = 0; i < STANDS.length; i++) {
    const st = STANDS[i], a = i / STANDS.length * Math.PI * 2, r = R + 24.2;
    const tex = canvasTex(1024, 96, (g, w, h) => {
      g.fillStyle = st.bg; g.fillRect(0, 0, w, h); g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(0, h - 10, w, 10);
      g.fillStyle = st.fg; g.font = 'bold 62px Impact, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(st.icon + '  ' + st.name + '  ' + st.icon, w / 2, h / 2 - 2);
    });
    const wd = 2 * r * Math.sin(Math.PI / STANDS.length) * 0.78;
    const fas = new THREE.Mesh(new THREE.PlaneGeometry(wd, wd * 96 / 1024), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
    fas.position.copy(V(Math.cos(a) * r, Math.sin(a) * r, 17.6)); fas.lookAt(0, 17.6, 0); scene.add(fas); fasciaMats.push(fas.material);
    for (const sgn of [-1, 1]) {   // two posts
      const aa = a + sgn * Math.asin(wd * 0.47 / r), post = new THREE.Mesh(new THREE.BoxGeometry(0.35, 3.2, 0.35), new THREE.MeshStandardMaterial({ color: 0x2a3140 }));
      post.position.copy(V(Math.cos(aa) * (r + 0.2), Math.sin(aa) * (r + 0.2), 15.4)); scene.add(post);
    }
  }
  // floodlights
  for (let i = 0; i < 4; i++) {
    const a = (i + 0.5) / 4 * Math.PI * 2, r = R + 27;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.6, 34, 8), new THREE.MeshStandardMaterial({ color: 0x8a96a6 }));
    pole.position.copy(V(Math.cos(a) * r, Math.sin(a) * r, 17)); scene.add(pole);
    const lm = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff6c8, emissiveIntensity: 1.2 }); lampMats.push(lm);
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(7, 4, 0.8), lm);
    lamp.position.copy(V(Math.cos(a) * r, Math.sin(a) * r, 35)); lamp.lookAt(0, 0, 0); scene.add(lamp);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: 0xfff1c4, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }));
    glow.position.copy(V(Math.cos(a) * (r - 1.5), Math.sin(a) * (r - 1.5), 35)); glow.scale.set(26, 26, 1); glows.push(glow); scene.add(glow);
  }
}
const crowdU = { uTime: { value: 0 }, uJump: { value: 0 }, uLight: { value: 0.9 }, uSun: { value: new THREE.Vector3(0, 1, 0) }, uSunAmt: { value: 1 } };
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
  // new effects scale with the tier too: fewer rain streaks and fireworks sparks on weaker devices
  rainMax = { ultra: 1800, high: 1400, medium: 900, low: 500 }[q]; if (rain) setRainLevel(rainLevel);
  fxBudget = { ultra: 1, high: 0.8, medium: 0.55, low: 0.35 }[q];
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
    case 'sky': tmpP.copy(V(0, -30, 5)); tmpL.copy(V(0, 30, 21)); return portrait ? 62 : 46;   // looking up for fireworks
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
    const s = sticks.field[i]; s.root.visible = f.visible !== false && !view.offField;
    s.root.position.copy(V(f.x, f.y, 0)); s.root.rotation.y = f.face != null ? f.face : faceToward(f.x, f.y, BAT.x, BAT.y);
    s.setMirror(!!f.leftArm); s.pose(f.pose || 'idle', t + i, f.e || 0);
  });
  view.bat.forEach((b, i) => {
    const s = sticks.bat[i]; s.root.visible = !view.offField; s.root.position.copy(V(b.x, b.y, 0)); s.setMirror(!!b.left);
    if (b.pose === 'stance' || b.pose === 'back' || b.pose === 'swing') { s.root.rotation.y = Math.PI / 2; s.batPose(b.pose, b.e || 0, t, b.theta || 0, b.loft || 0, b.block); }
    else { s.root.rotation.y = b.face != null ? b.face : Math.PI; s.pose(b.pose, t + i * 3, b.e || 0); }
  });
  if (covers) {   // roll the covers on / off
    coverK += Math.sign(coverTo - coverK) * Math.min(Math.abs(coverTo - coverK), dt * 0.9);
    covers.visible = coverK > 0.01; covers.scale.set(1, Math.max(0.02, coverK), 1); covers.position.z = -13.5 * (1 - coverK);
  }
  const u = sticks.ump; u.root.visible = !view.offField; const up = view.ump || { x: 0.3, y: -13.2 }; u.root.position.copy(V(up.x, up.y, 0)); u.root.rotation.y = 0.05; u.pose(view.umpPose || 'idle', t * 0.8, 0);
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
  animConfetti(dt); animCrowd(t); autoTune(dt); animExtras(t, dt, view);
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
  const v = V(x, y, z).project(camera); return [(v.x + 1) / 2 * W, (1 - v.y) / 2 * H, v.z];   // z > 1: behind the camera
}


// ================= look: day / night, weather, pitch =================
function glowTex() {
  if (glowTex.t) return glowTex.t;
  return (glowTex.t = canvasTex(64, 64, (g, w, h) => { const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,240,200,.55)'); gr.addColorStop(1, 'rgba(255,240,200,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); }));
}
// crowd atlas: 4 cut-out people side by side (white shirt = tinted per instance; dark head/legs)
function crowdAtlas() {
  return canvasTex(256, 128, (g) => {
    const person = (ox, kind) => {
      g.save(); g.translate(ox, 0); g.lineJoin = 'round'; g.lineCap = 'round';
      const skin = '#a0705a', pants = '#5a6270', ink = '#1a1a20';
      // legs
      g.fillStyle = pants; g.fillRect(21, 94, 10, 32); g.fillRect(33, 94, 10, 32);
      // arms (drawn as thick strokes) under the shirt
      g.strokeStyle = '#ffffff'; g.lineWidth = 12;
      const arm = (sx, ex, ey) => { g.beginPath(); g.moveTo(sx, 52); g.lineTo(ex, ey); g.stroke(); g.fillStyle = skin; g.beginPath(); g.arc(ex, ey, 4.5, 0, 7); g.fill(); };
      if (kind === 0) { arm(16, 12, 92); arm(48, 52, 92); }
      if (kind === 1) { arm(16, 12, 92); arm(48, 58, 14); }
      if (kind === 2) { arm(16, 12, 92); arm(48, 54, 22); g.fillStyle = ink; g.fillRect(53, 2, 3, 40); g.fillStyle = '#ffffff'; g.fillRect(56, 4, 7, 14); }
      if (kind === 3) { arm(16, 6, 12); arm(48, 58, 12); }
      // torso (white: takes the shirt colour)
      g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(10, 50); g.quadraticCurveTo(32, 40, 54, 50); g.lineTo(50, 98); g.lineTo(14, 98); g.closePath(); g.fill();
      g.strokeStyle = ink; g.lineWidth = 1.5; g.stroke();
      // head + hair
      g.fillStyle = skin; g.beginPath(); g.arc(32, 31, 12, 0, 7); g.fill();
      g.fillStyle = '#2a2220'; g.beginPath(); g.arc(32, 27, 12.5, Math.PI * 1.05, Math.PI * 1.95); g.fill();
      g.restore();
    };
    for (let k = 0; k < 4; k++) person(k * 64, k);
  });
}
function skyTex(top, mid, bot, stars) {
  return canvasTex(256, 256, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, top); gr.addColorStop(0.55, mid); gr.addColorStop(1, bot); g.fillStyle = gr; g.fillRect(0, 0, w, h);
    if (stars) for (let i = 0; i < 160; i++) { g.fillStyle = `rgba(255,255,255,${0.3 + Math.random() * 0.7})`; const r = Math.random() < 0.9 ? 0.6 : 1.2; g.fillRect(Math.random() * w, Math.random() * h * 0.55, r, r); }
  });
}
let covers = null, coverK = 0, coverTo = 0, rainLevel = 0.45;
let fxBudget = 1, SKY = null, rain = null, rainU = { uTime: { value: 0 } };
let look = { night: false, weather: 'sunny', pitch: 'flat' }, lookTarget = null, cerem = 0, ceremTarget = 0;
const LIGHT = {
  day:      { crowd: 0.9, sunAmt: 1, hemi: [0xeaf6ff, 0x4f8a3a, 1.5], sun: [0xfff4e0, 2.6], exp: 1.05, fog: 0xbfe3ff, sky: 'day', lamp: 1.2, glow: 0, board: 0.3, spill: 0 },
  cloud:    { crowd: 0.72, sunAmt: 0.35, hemi: [0xd9e1ea, 0x55704a, 1.3], sun: [0xe2e8ef, 1.15], exp: 1.0, fog: 0xa9b4bf, sky: 'cloud', lamp: 1.6, glow: 0.12, board: 0.55, spill: 0.08 },
  night:    { crowd: 0.64, sunAmt: 0.2, hemi: [0x6a7fc4, 0x14200f, 0.42], sun: [0xeef3ff, 2.0], exp: 0.98, fog: 0x0a1230, sky: 'night', lamp: 4, glow: 0.9, board: 1.5, spill: 0.2 },
  nightRain:{ crowd: 0.56, sunAmt: 0.15, hemi: [0x5f70a5, 0x121c10, 0.4], sun: [0xe2e9fb, 1.7], exp: 0.95, fog: 0x0c1226, sky: 'nightCloud', lamp: 4, glow: 0.8, board: 1.35, spill: 0.17 }
};
function buildExtras() {
  SKY = { day: skyTexture(), cloud: skyTex('#7f8c99', '#aab4be', '#d4dae0'), night: skyTex('#02040e', '#0b1638', '#24345e', true), nightCloud: skyTex('#05070f', '#141b2e', '#2a3348') };
  // rain: streaks that fall in the vertex shader (no per-frame CPU work)
  const N = 1800, pos = new Float32Array(N * 6), top = new Float32Array(N * 2);
  for (let i = 0; i < N; i++) {
    const x = (Math.random() - .5) * 110, y = (Math.random() - .5) * 110, z = Math.random() * 36;
    pos.set([x, z, y, x + 0.06, z - 0.7, y], i * 6); top[i * 2] = top[i * 2 + 1] = z;
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aTop', new THREE.BufferAttribute(top, 1));
  const m = new THREE.LineBasicMaterial({ color: 0xcfe0ff, transparent: true, opacity: 0.4, depthWrite: false });
  // both ends of a streak move by the same amount, so a streak never stretches across the wrap
  m.onBeforeCompile = sh => { sh.uniforms.uTime = rainU.uTime; sh.vertexShader = 'uniform float uTime; attribute float aTop;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  transformed.y += mod(aTop - uTime * 22.0, 36.0) + 0.8 - aTop;'); };
  rain = new THREE.LineSegments(g, m); rain.frustumCulled = false; rain.visible = false; scene.add(rain);
  // pitch covers for a rain delay: a striped tarp that rolls out along the pitch
  const ct = canvasTex(64, 512, (c, w, h) => { for (let i = 0; i < 16; i++) { c.fillStyle = i % 2 ? '#1d6fd6' : '#2c86f0'; c.fillRect(0, i * h / 16, w, h / 16); } c.fillStyle = 'rgba(255,255,255,.5)'; c.fillRect(0, 0, 3, h); c.fillRect(w - 3, 0, 3, h); });
  covers = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 27), new THREE.MeshStandardMaterial({ map: ct, roughness: 0.25, metalness: 0.1 }));
  covers.rotation.x = -Math.PI / 2; covers.position.y = 0.08; covers.visible = false; scene.add(covers);
  buildScreen(); buildFireworks(); buildPuffs(); buildWear(); buildFlags();
}
let rainMax = 1400;
// 0..1: light drizzle (~0.45) up to the downpour that stops play
export function setRainLevel(k) {
  rainLevel = k; if (!rain) return;
  rain.material.opacity = 0.22 + 0.5 * k; rain.geometry.setDrawRange(0, 2 * Math.round(rainMax * (0.35 + 0.65 * k)));
}
export function setCovers(on) { coverTo = on ? 1 : 0; }
// c = { night, weather, pitch }
export function setLook(c) {
  look = { ...look, ...c };
  if (pitchMat && c.pitch && c.pitch !== pitchMat.userData.type) { pitchMat.map.dispose(); pitchMat.map = pitchTexture(c.pitch); pitchMat.userData.type = c.pitch; pitchMat.needsUpdate = true; }
  const wet = look.weather === 'overcast' || look.weather === 'drizzle';
  lookTarget = look.night ? (look.weather === 'drizzle' ? LIGHT.nightRain : LIGHT.night) : wet ? LIGHT.cloud : LIGHT.day;
  applyLight(cerem > 0.5 ? LIGHT.night : lookTarget);
  rain.visible = look.weather === 'drizzle'; if (rain.visible) setRainLevel(rainLevel);
  setFlags(look.weather === 'windy' && c.wind ? c.wind : look.weather === 'windy' ? look.wind : null);
}
function applyLight(L) {
  hemiRef.color.setHex(L.hemi[0]); hemiRef.groundColor.setHex(L.hemi[1]); hemiRef.intensity = L.hemi[2];
  sunRef.color.setHex(L.sun[0]); sunRef.intensity = L.sun[1];
  sunRef.position.copy(L === LIGHT.night || L === LIGHT.nightRain ? V(12, -18, 75) : V(-30, -20, 60));   // floodlights: from above
  renderer.toneMappingExposure = L.exp; scene.fog.color.setHex(L.fog); scene.background = SKY[L.sky];
  lampMats.forEach(m => { m.emissiveIntensity = L.lamp; });
  glows.forEach(g => { g.material.opacity = L.glow; });
  boardMatsRef.forEach(m => { m.emissiveIntensity = L.board; });
  if (spill) { spill.material.opacity = L.spill; spill.visible = L.spill > 0; }
  crowdU.uLight.value = L.crowd; crowdU.uSunAmt.value = L.sunAmt;
  crowdU.uSun.value.copy(sunRef.position).sub(sunRef.target.position).normalize();
  document.body.classList.toggle('nightLook', L === LIGHT.night || L === LIGHT.nightRain);
}
// fireworks ceremony: lights go down (night look), then back to the match look
export function ceremony(on) { ceremTarget = on ? 1 : 0; }

// ================= giant screen (far end, behind the batter) =================
let scr = null;
function buildScreen() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256;
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(13, 6.5), mat);
  const frame = new THREE.Mesh(new THREE.BoxGeometry(13.8, 7.2, 0.5), new THREE.MeshStandardMaterial({ color: 0x15181f, roughness: 0.6 }));
  const yy = R + 6.5, z = 6.2;
  frame.position.copy(V(0, yy + 0.3, z)); mesh.position.copy(V(0, yy, z)); mesh.lookAt(0, z, 0); frame.lookAt(0, z, 0);
  for (const x of [-4.5, 4.5]) { const leg = new THREE.Mesh(new THREE.BoxGeometry(0.5, z - 3.4, 0.5), frame.material); leg.position.copy(V(x, yy + 0.5, (z - 3.4) / 2)); scene.add(leg); }
  scene.add(frame, mesh);
  scr = { c, g: c.getContext('2d'), tex, msg: null, until: 0, score: 'SIXES!', sub: '', live: false, t: 0, drawn: '' };
  drawScreen(0);
}
// big message (milestones, sixes, wickets…) for ttl seconds; otherwise the scoreboard
export function screenShow(a, b, col, ttl = 4) { if (!scr) return; scr.msg = { a, b, col: col || '#ff3d6e' }; scr.until = scr.t + ttl; }
export function screenScore(score, sub) { if (!scr) return; scr.score = score; scr.sub = sub || ''; }
export function screenLive(on) { if (scr) scr.live = !!on; }   // while the ball is live it dims like a sightscreen
function drawScreen(t) {
  const { g, c } = scr, W2 = c.width, H2 = c.height;
  const showMsg = scr.msg && t < scr.until;
  const key = showMsg ? 'm' + scr.msg.a + scr.msg.b + (Math.floor(t * 4) % 2) : 's' + scr.score + scr.sub + scr.live;
  if (key === scr.drawn) return; scr.drawn = key;
  g.fillStyle = '#05070c'; g.fillRect(0, 0, W2, H2);
  // LED grid
  g.fillStyle = 'rgba(255,255,255,0.035)'; for (let x = 0; x < W2; x += 4) g.fillRect(x, 0, 1, H2); for (let y = 0; y < H2; y += 4) g.fillRect(0, y, W2, 1);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const fit = (txt, max, px) => { let s = px; g.font = '900 ' + s + 'px Bangers, Impact, sans-serif'; while (g.measureText(txt).width > max && s > 18) { s -= 4; g.font = '900 ' + s + 'px Bangers, Impact, sans-serif'; } };
  if (showMsg) {
    const flash = Math.floor(t * 4) % 2;
    g.fillStyle = scr.msg.col; g.fillRect(10, 10, W2 - 20, H2 - 20);
    g.fillStyle = flash ? '#ffe14a' : '#ffffff'; fit(scr.msg.a, W2 - 50, 110); g.lineWidth = 8; g.strokeStyle = '#111'; g.strokeText(scr.msg.a, W2 / 2, H2 * 0.44); g.fillText(scr.msg.a, W2 / 2, H2 * 0.44);
    if (scr.msg.b) { g.fillStyle = '#fff'; fit(scr.msg.b, W2 - 60, 40); g.strokeStyle = '#111'; g.lineWidth = 5; g.strokeText(scr.msg.b, W2 / 2, H2 * 0.8); g.fillText(scr.msg.b, W2 / 2, H2 * 0.8); }
  } else {
    const dim = scr.live ? 0.35 : 1;
    g.globalAlpha = dim;
    g.fillStyle = '#ffe14a'; fit(scr.score, W2 - 50, 120); g.fillText(scr.score, W2 / 2, H2 * 0.46);
    g.fillStyle = '#6ee7ff'; fit(scr.sub, W2 - 60, 36); g.fillText(scr.sub, W2 / 2, H2 * 0.82);
    g.globalAlpha = 1;
  }
  scr.tex.needsUpdate = true;
}

// ================= fireworks: rockets + the winner's name written in the sky =================
let fw = null;
function buildFireworks() {
  const N = 2600, geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
  const mat = new THREE.PointsMaterial({ size: 1.5, map: glowTex(), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true, toneMapped: false });
  const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; pts.visible = false; scene.add(pts);
  fw = { pts, N, P: [], rockets: [], t: 0, on: false, text: [] };
  for (let i = 0; i < N; i++) fw.P.push({ life: 0 });
}
const ROCKET_COL = new THREE.Color(0xffd28a);
const FW_COLS = [0xffe14a, 0xff3d6e, 0x6ee7ff, 0x1fe05a, 0xffffff, 0xff9f1c, 0xb388ff];
// text spelled with sparks, centred at sim (0, 34, 22), sized to fit the screen
export function fireworksShow(text, secs = 6) {
  if (!fw) return;
  fw.on = true; fw.t = 0; fw.end = secs; fw.textAt = 1.0; fw.textDone = false; fw.txt = String(text || '').toUpperCase().slice(0, 18);
  fw.nextRocket = 0; fw.pts.visible = true;
}
export function fireworksStop() { if (fw) { fw.on = false; } }
function sparkle(x, y, z, vx, vy, vz, col, life, target) {
  const p = fw.P.find(q => q.life <= 0); if (!p) return;
  Object.assign(p, { x, y, z, vx, vy, vz, col, life, max: life, target: target || null });
}
function burst(x, y, z, n, colHex) {
  const c = new THREE.Color(colHex); n = Math.round(n * fxBudget);
  for (let i = 0; i < n; i++) {
    const u = Math.random() * 2 - 1, th = Math.random() * Math.PI * 2, s = Math.sqrt(1 - u * u), sp = 9 + Math.random() * 5;
    sparkle(x, y, z, Math.cos(th) * s * sp, u * sp, Math.sin(th) * s * sp, c, 1.4 + Math.random() * 0.8);
  }
}
function spellText() {
  const txt = fw.txt; if (!txt) return;
  const cv = document.createElement('canvas'), g = cv.getContext('2d'); cv.width = 360; cv.height = 64;
  g.font = '900 54px Bangers, Impact, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff'; g.fillText(txt, 180, 34);
  const d = g.getImageData(0, 0, 360, 64).data, pts = [];
  let minX = 999, maxX = 0;
  for (let y = 0; y < 64; y += 2) for (let x = 0; x < 360; x += 2) if (d[(y * 360 + x) * 4 + 3] > 128) { pts.push([x, y]); minX = Math.min(minX, x); maxX = Math.max(maxX, x); }
  if (!pts.length) return;
  // fit the word inside the view: horizontal half-angle of the sky camera at the text distance
  const skyFov = W / H < 0.75 ? 62 : 46;   // size for the sky camera's final framing, not the zoom it's coming from
  const dist = 62, hv = Math.atan(Math.tan(skyFov * Math.PI / 360) * (W / H)), vis = 2 * dist * Math.tan(hv) * 0.8;
  const wpx = maxX - minX + 2, sc = Math.min(0.2, vis / wpx), cx = (minX + maxX) / 2;
  const step = Math.max(1, Math.ceil(pts.length / (1500 * Math.max(0.5, fxBudget))));
  const cols = [new THREE.Color(0xffe14a), new THREE.Color(0xff3d6e), new THREE.Color(0x6ee7ff)];
  for (let i = 0; i < pts.length; i += step) {
    const [px, py] = pts[i], tx = -(px - cx) * sc, tz = 22 + (32 - py) * sc;   // sky cam looks along +y: screen-right is -x
    const col = cols[Math.floor((px - minX) / Math.max(1, wpx) * 3) % 3];
    sparkle(0, 32, 22, 0, 0, 0, col.clone(), 3.6 + Math.random() * 0.4, { x: tx, y: 32, z: tz });
  }
  burst(0, 32, 22, 120, 0xffffff);
}
function animFireworks(dt) {
  if (!fw || (!fw.on && !fw.pts.visible)) return;
  if (fw.on) {
    fw.t += dt;
    if (fw.t > fw.nextRocket && fw.t < fw.end - 1) { fw.nextRocket = fw.t + 0.35 + Math.random() * 0.45; const a = (Math.random() - 0.5) * 1.6; fw.rockets.push({ x: Math.sin(a) * 40, y: 30 + Math.random() * 20, z: 2, vz: 26 + Math.random() * 6, col: FW_COLS[(Math.random() * FW_COLS.length) | 0] }); }
    if (!fw.textDone && fw.t > fw.textAt) { fw.textDone = true; spellText(); }
    if (fw.t > fw.end) fw.on = false;
  }
  for (let i = fw.rockets.length - 1; i >= 0; i--) {
    const r = fw.rockets[i]; r.z += r.vz * dt; r.vz -= 12 * dt;
    if (Math.random() < fxBudget) sparkle(r.x, r.y, r.z, (Math.random() - .5), (Math.random() - .5), -2, ROCKET_COL, 0.35);
    if (r.vz < 6) { burst(r.x, r.y, r.z, 150, r.col); fw.rockets.splice(i, 1); }
  }
  const pos = fw.pts.geometry.attributes.position.array, colA = fw.pts.geometry.attributes.color.array;
  let alive = 0;
  fw.P.forEach((p, i) => {
    if (p.life <= 0) { pos[i * 3 + 1] = -999; return; }
    alive++; p.life -= dt;
    if (p.target) {   // fly to its letter, hold and twinkle, then fall
      const age = p.max - p.life;
      if (age < 0.7) { const k = 1 - Math.exp(-dt * 7); p.x += (p.target.x - p.x) * k; p.y += (p.target.y - p.y) * k; p.z += (p.target.z - p.z) * k; }
      else if (p.life < 0.9) { p.vz -= 6 * dt; p.z += p.vz * dt; }
    } else { p.vz -= 5 * dt; p.vx *= 0.985; p.vy *= 0.985; p.vz *= 0.985; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; }
    const f = Math.min(1, p.life / 0.6) * (p.target ? (1.3 + Math.random() * 0.6) : 1.4);
    pos[i * 3] = p.x; pos[i * 3 + 1] = p.z; pos[i * 3 + 2] = p.y;
    colA[i * 3] = p.col.r * f; colA[i * 3 + 1] = p.col.g * f; colA[i * 3 + 2] = p.col.b * f;
  });
  fw.pts.geometry.attributes.position.needsUpdate = true; fw.pts.geometry.attributes.color.needsUpdate = true;
  if (!alive && !fw.on && !fw.rockets.length) fw.pts.visible = false;
}
function animExtras(t, dt, view) {
  rainU.uTime.value = t;
  if (scr) { scr.t = t; drawScreen(t); }
  animFireworks(dt); animPuffs(dt); animFlags(t);
  // ceremony lighting blend
  const prev = cerem; cerem += (ceremTarget - cerem) * Math.min(1, dt * 1.6);
  if ((prev <= 0.5) !== (cerem <= 0.5) && lookTarget) applyLight(cerem > 0.5 ? LIGHT.night : lookTarget);
}


// ================= pitch feedback: bounce puffs, footmarks that build with wear, wind flags =================
let puffs = null;
function buildPuffs() {
  const N = 160, g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
  const tex = canvasTex(32, 32, (c) => { const gr = c.createRadialGradient(16, 16, 0, 16, 16, 16); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.6, 'rgba(255,255,255,.6)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = gr; c.fillRect(0, 0, 32, 32); });
  const m = new THREE.PointsMaterial({ size: 1.7, map: tex, vertexColors: true, transparent: true, depthWrite: false, opacity: 0.9 });
  const pts = new THREE.Points(g, m); pts.frustumCulled = false; scene.add(pts);
  puffs = { pts, N, P: Array.from({ length: N }, () => ({ life: 0 })) };
}
const PUFF_BG = { dust: [0.84, 0.66, 0.4], grass: [0.72, 0.76, 0.48], water: [0.85, 0.8, 0.6], light: [0.89, 0.81, 0.59] };
const PUFF_COL = { dust: [0xc9955a, 0xe0b27a, 0xa8743f], grass: [0x5aa83c, 0x8bcf5a, 0x3f7f2a], water: [0xcfe6ff, 0xffffff, 0xa9cdf2], light: [0xe8d9a8, 0xd9c48c] };
export function pitchPuff(x, y, kind = 'dust', big = 1) {
  if (!puffs) return;
  const cols = PUFF_COL[kind] || PUFF_COL.dust, n = Math.round((kind === 'light' ? 8 : 20) * big * Math.max(0.5, fxBudget));
  for (let i = 0; i < n; i++) {
    const p = puffs.P.find(q => q.life <= 0); if (!p) return;
    const a = Math.random() * Math.PI * 2, sp = (0.6 + Math.random() * 1.6) * big;
    Object.assign(p, { x, y, z: 0.05, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.6 + 0.8, vz: (kind === 'water' ? 1.6 : 0.9) + Math.random() * 1.2 * big,
      life: 0.5 + Math.random() * 0.5, max: 1, col: new THREE.Color(cols[(Math.random() * cols.length) | 0]), kind });
  }
}
function animPuffs(dt) {
  if (!puffs) return;
  const pos = puffs.pts.geometry.attributes.position.array, col = puffs.pts.geometry.attributes.color.array;
  let any = false;
  puffs.P.forEach((p, i) => {
    if (p.life <= 0) { pos[i * 3 + 1] = -99; return; }
    any = true; p.life -= dt;
    p.vz -= (p.kind === 'water' ? 9 : 2.5) * dt; p.vx *= 0.96; p.vy *= 0.96;
    p.x += p.vx * dt; p.y += p.vy * dt; p.z = Math.max(0.02, p.z + p.vz * dt);
    pos[i * 3] = p.x; pos[i * 3 + 1] = p.z; pos[i * 3 + 2] = p.y;
    const f = Math.min(1, p.life * 2.2), bg = PUFF_BG[p.kind] || PUFF_BG.dust;   // fade into the pitch, not to grey
    col[i * 3] = p.col.r * f + (1 - f) * bg[0]; col[i * 3 + 1] = p.col.g * f + (1 - f) * bg[1]; col[i * 3 + 2] = p.col.b * f + (1 - f) * bg[2];
  });
  if (any || puffs.dirty) { puffs.pts.geometry.attributes.position.needsUpdate = true; puffs.pts.geometry.attributes.color.needsUpdate = true; puffs.dirty = any; }
}
// footmarks / rough patches on a length outside off stump at both ends; they darken as the pitch wears
let wearMat = null;
function buildWear() {
  const tex = canvasTex(128, 1024, (g, w, h) => {
    const Y = y => h / 2 - (y / 24) * h, X = x => w / 2 + (x / 3.05) * w;
    const patch = (cx, cy, rx, ry, n) => { for (let i = 0; i < n; i++) { const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()); const x = X(cx + Math.cos(a) * rx * r), y = Y(cy + Math.sin(a) * ry * r);
      g.fillStyle = `rgba(${90 + Math.random() * 40},${60 + Math.random() * 30},${30 + Math.random() * 20},${0.25 + Math.random() * 0.4})`; g.beginPath(); g.ellipse(x, y, 1.5 + Math.random() * 3, 2 + Math.random() * 5, Math.random() * 3, 0, 7); g.fill(); } };
    // bowlers' follow-through rough, outside both batters' off stumps, at both ends
    for (const end of [1, -1]) for (const side of [1, -1]) patch(side * 0.75, end * 7.6, 0.45, 1.6, 260);
    // scuffs in the middle on a good length
    patch(0, 4, 0.4, 1.4, 140); patch(0, -4, 0.4, 1.4, 90);
  });
  wearMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, depthWrite: false });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(3.05, 24), wearMat);
  m.rotation.x = -Math.PI / 2; m.position.y = 0.015; m.renderOrder = 1; scene.add(m);
}
export function setWearLook(wear, pitch) {
  if (!wearMat) return;
  const k = { dusty: 1, cracked: 0.9, green: 0.5, flat: 0.45 }[pitch] ?? 0.5;
  wearMat.opacity = Math.min(0.9, wear * k);
}
// four flags on the stand roofs: limp in still air, streaming downwind when it's windy
let flags = [], flagU = { uTime: { value: 0 }, uWind: { value: 0 } }, flagDir = null;
function buildFlags() {
  const cols = ['#e8323c', '#ffe14a', '#1557ff', '#1fbf5f'];
  const mat = c => {
    const m = new THREE.MeshLambertMaterial({ color: c, side: THREE.DoubleSide });
    m.onBeforeCompile = sh => { sh.uniforms.uTime = flagU.uTime; sh.uniforms.uWind = flagU.uWind;
      sh.vertexShader = 'uniform float uTime; uniform float uWind;\n' + sh.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\n  float u = clamp(position.x / 3.2, 0.0, 1.0);\n  transformed.z += sin(position.x * 2.2 - uTime * (3.0 + uWind * 5.0)) * (0.05 + 0.3 * uWind) * u;\n  transformed.y -= (1.0 - uWind) * u * u * 2.4;'); };
    m.customProgramCacheKey = () => 'flag';
    return m;
  };
  const poleMat = new THREE.MeshStandardMaterial({ color: 0xdddddd, metalness: 0.4, roughness: 0.5 });
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + i * Math.PI / 2, r = R + 22;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 9, 6), poleMat);
    pole.position.copy(V(Math.cos(a) * r, Math.sin(a) * r, 19.5)); scene.add(pole);
    const geo = new THREE.PlaneGeometry(3.2, 1.9, 12, 1); geo.translate(1.6, 0, 0);
    const fl = new THREE.Mesh(geo, mat(cols[i]));
    fl.position.copy(V(Math.cos(a) * r, Math.sin(a) * r, 23)); scene.add(fl); flags.push(fl);
  }
  setFlags(null);
}
function setFlags(wind) {
  flagDir = wind;
  const m = wind ? Math.hypot(wind.x, wind.y) : 0;
  flagU.uWind.value = Math.min(1, m / 4);
  // flags point downwind (sim wind (x,y) -> three (x, z)); still air: a gentle default direction
  const ang = wind && m > 0.1 ? Math.atan2(-wind.y, wind.x) : 0.4;
  flags.forEach(f => { f.rotation.set(0, ang, 0); });
}
function animFlags(t) { flagU.uTime.value = t; }
