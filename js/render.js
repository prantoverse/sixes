// three.js stadium, stick players, ball, trails, cameras.
import * as THREE from 'three';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { R, RING, BAT, STUMPS_Y, clamp, lerp } from './sim.js';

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
  camera = new THREE.PerspectiveCamera(40, 1, 0.1, 600);
  camPos.copy(V(0, 70, 45)); camLook.copy(V(0, 0, 0));
  scene.add(new THREE.HemisphereLight(0xdff1ff, 0x3a6b2a, 1.2));
  const sun = new THREE.DirectionalLight(0xfff4e0, 2.6);
  sun.position.copy(V(-30, -20, 60)); sun.target.position.copy(V(0, 5, 0));
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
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
let crowd, crowdBase = [];
function buildStadium() {
  // grass
  const grass = canvasTex(1024, 1024, (g, w, h) => {
    g.fillStyle = '#3caa48'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 16; i++) { g.fillStyle = i % 2 ? '#46b952' : '#3caa48'; g.fillRect(i * w / 16, 0, w / 16, h); }
    for (let i = 0; i < 9000; i++) { g.fillStyle = `rgba(${Math.random() < .5 ? '20,80,20' : '120,200,110'},.08)`; g.fillRect(Math.random() * w, Math.random() * h, 3, 3); }
  });
  const field = new THREE.Mesh(new THREE.CircleGeometry(R + 4, 96), new THREE.MeshStandardMaterial({ map: grass, roughness: 0.95 }));
  field.rotation.x = -Math.PI / 2; field.receiveShadow = true; scene.add(field);
  // pitch
  const pitchTex = canvasTex(128, 1024, (g, w, h) => {
    g.fillStyle = '#d8c288'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2500; i++) { g.fillStyle = `rgba(${Math.random() < .5 ? '150,120,70' : '240,225,180'},.18)`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
    g.fillStyle = '#fff';
    const Y = y => (y + 12) / 24 * h;
    for (const y of [-10, 10]) g.fillRect(0, Y(y) - 2, w, 4);
    for (const y of [-10.9, 10.9]) g.fillRect(w * 0.08, Y(y) - 2, w * 0.84, 4);
    for (const x of [0.2, 0.8]) for (const s of [-1, 1]) g.fillRect(w * x - 2, s < 0 ? Y(-12) : Y(10), 4, h * 2 / 24);
  });
  const pitch = new THREE.Mesh(new THREE.PlaneGeometry(3.05, 24), new THREE.MeshStandardMaterial({ map: pitchTex, roughness: 1 }));
  pitch.rotation.x = -Math.PI / 2; pitch.position.y = 0.01; pitch.receiveShadow = true; scene.add(pitch);
  // ring (dashed)
  const pts = []; for (let i = 0; i <= 128; i++) { const a = i / 128 * Math.PI * 2; pts.push(V(Math.cos(a) * RING, Math.sin(a) * RING, 0.03)); }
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
  const count = 9000;
  crowd = new THREE.InstancedMesh(new THREE.BoxGeometry(0.6, 1.0, 0.45), new THREE.MeshStandardMaterial({ roughness: 0.8 }), count);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1), c = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const tierI = (Math.random() * 9) | 0, a = Math.random() * Math.PI * 2, r = R + 5 + tierI * 2 + 1 + Math.random() * 0.6, h = 1.6 + tierI * 1.3 + 0.4;
    const p = V(Math.cos(a) * r, Math.sin(a) * r, h);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -a + Math.PI / 2);
    m4.compose(p, q, s); crowd.setMatrixAt(i, m4); crowd.setColorAt(i, c.setHex(cols[(Math.random() * cols.length) | 0]));
    crowdBase.push(p.clone());
  }
  scene.add(crowd);
  // floodlights
  for (let i = 0; i < 4; i++) {
    const a = (i + 0.5) / 4 * Math.PI * 2, r = R + 27;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.6, 34, 8), new THREE.MeshStandardMaterial({ color: 0x8a96a6 }));
    pole.position.copy(V(Math.cos(a) * r, Math.sin(a) * r, 17)); scene.add(pole);
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(7, 4, 0.8), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff6c8, emissiveIntensity: 1.2 }));
    lamp.position.copy(V(Math.cos(a) * r, Math.sin(a) * r, 35)); lamp.lookAt(0, 0, 0); scene.add(lamp);
  }
}
let crowdJump = 0;
export function crowdCheer(power = 1) { crowdJump = Math.max(crowdJump, power); }
function animCrowd(t) {
  if (crowdJump <= 0.01) return;
  crowdJump *= 0.985;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
  for (let i = 0; i < crowdBase.length; i += 1) {
    p.copy(crowdBase[i]); p.y += Math.max(0, Math.sin(t * 14 + i * 1.7)) * 0.35 * crowdJump;
    crowd.getMatrixAt(i, m4); m4.decompose(new THREE.Vector3(), q, s); m4.compose(p, q, s); crowd.setMatrixAt(i, m4);
  }
  crowd.instanceMatrix.needsUpdate = true;
}

// ---------- stick players ----------
const SKIN = new THREE.MeshStandardMaterial({ color: 0xf1c27d, roughness: 0.7 });
const DARK = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.8 });
const BATMAT = new THREE.MeshStandardMaterial({ color: 0xe8cf98, roughness: 0.6 });
const GLOVE = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 });
const limbGeo = new THREE.CylinderGeometry(0.06, 0.05, 1, 6); limbGeo.translate(0, -0.5, 0);
function limb(len, mat) { const g = new THREE.Group(), m = new THREE.Mesh(limbGeo, mat || DARK); m.scale.y = len; m.castShadow = true; g.add(m); return g; }
class Stick {
  constructor(o = {}) {
    this.g = new THREE.Group(); this.body = new THREE.Group(); this.g.add(this.body);
    this.jersey = new THREE.MeshStandardMaterial({ color: o.jersey || 0x2f6bff, roughness: 0.6 });
    this.trim = new THREE.MeshStandardMaterial({ color: o.trim || 0xffe14a, roughness: 0.6 });
    this.hip = new THREE.Group(); this.hip.position.y = 0.92; this.body.add(this.hip);
    this.legL = limb(0.92, this.trim); this.legL.position.x = -0.1; this.hip.add(this.legL);
    this.legR = limb(0.92, this.trim); this.legR.position.x = 0.1; this.hip.add(this.legR);
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.42, 4, 8), this.jersey); torso.position.y = 0.33; torso.castShadow = true; this.hip.add(torso);
    const num = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.08, 0.02), this.trim); num.position.set(0, 0.42, -0.17); this.hip.add(num);
    this.chest = new THREE.Group(); this.chest.position.y = 0.6; this.hip.add(this.chest);
    this.head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 10), SKIN); this.head.position.y = 0.3; this.head.castShadow = true; this.chest.add(this.head);
    if (o.helmet) {
      this.helmetMat = new THREE.MeshStandardMaterial({ color: o.helmet, roughness: 0.4, metalness: 0.2 });
      const hm = new THREE.Mesh(new THREE.SphereGeometry(0.165, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), this.helmetMat); hm.position.y = 0.32; this.chest.add(hm);
      const grill = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.012, 4, 10, Math.PI), GLOVE); grill.position.set(0, 0.26, 0.1); grill.rotation.x = Math.PI / 2 + 0.6; this.chest.add(grill);
    } else {
      this.capMat = new THREE.MeshStandardMaterial({ color: o.cap || o.jersey || 0x2f6bff });
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.155, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.45), this.capMat); cap.position.y = 0.33; this.chest.add(cap);
      const brim = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.015, 0.14), this.capMat); brim.position.set(0, 0.36, 0.15); this.chest.add(brim);
      this.brimMat = this.capMat;
    }
    this.arms = new THREE.Group(); this.arms.position.y = 0.05; this.chest.add(this.arms);
    this.armL = limb(0.62); this.armL.position.x = -0.22; this.arms.add(this.armL);
    this.armR = limb(0.62); this.armR.position.x = 0.22; this.arms.add(this.armR);
    if (o.gloves) for (const a of [this.armL, this.armR]) { const gl = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), new THREE.MeshStandardMaterial({ color: 0xffe14a })); gl.position.y = -0.64; a.add(gl); }
    if (o.bat) {
      this.bat = new THREE.Group(); this.bat.position.y = -0.62; this.armR.add(this.bat);
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.28, 6), DARK); handle.position.y = -0.1; this.bat.add(handle);
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.6, 0.05), BATMAT); blade.position.y = -0.52; blade.castShadow = true; this.bat.add(blade);
    }
    this.shadow = new THREE.Mesh(new THREE.CircleGeometry(0.45, 16), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.18, depthWrite: false }));
    this.shadow.rotation.x = -Math.PI / 2; this.shadow.position.y = 0.02; this.g.add(this.shadow);
    scene.add(this.g);
  }
  // left-handed: bat in the other hand and mirrored swing
  setHand(left) {
    if (!this.bat || this.left === left) return;
    this.left = left; (left ? this.armL : this.armR).add(this.bat);
  }
  setColors(jersey, trim, helmet) {
    this.jersey.color.setHex(jersey); this.trim.color.setHex(trim);
    if (this.helmetMat && helmet != null) this.helmetMat.color.setHex(helmet);
    if (this.capMat) this.capMat.color.setHex(jersey);
  }
  reset() {
    this.body.position.set(0, 0, 0); this.body.rotation.set(0, 0, 0);
    this.hip.position.y = 0.92;
    for (const p of [this.legL, this.legR, this.armL, this.armR, this.arms, this.chest]) p.rotation.set(0, 0, 0);
  }
  // pose: idle | run | crouch | bowl | catch | cheer | sad | bat | swing | dive
  pose(name, t, e = 0) {
    this.reset();
    const s = Math.sin(t * 11);
    if (name === 'run') {
      this.legL.rotation.x = s * 0.8; this.legR.rotation.x = -s * 0.8;
      this.armL.rotation.x = -s * 0.7; this.armR.rotation.x = s * 0.7; this.chest.rotation.x = 0.15;
      this.body.position.y = Math.abs(Math.cos(t * 11)) * 0.06;
    } else if (name === 'crouch') {
      this.hip.position.y = 0.55; this.legL.rotation.z = -0.7; this.legR.rotation.z = 0.7; this.legL.rotation.x = this.legR.rotation.x = 0.3;
      this.chest.rotation.x = 0.35; this.armL.rotation.x = this.armR.rotation.x = -0.9; this.armL.rotation.z = 0.2; this.armR.rotation.z = -0.2;
    } else if (name === 'bowl') {
      // e: 0..1 through the delivery stride; this.lefty = left-arm bowler
      const bArm = this.lefty ? this.armL : this.armR, oArm = this.lefty ? this.armR : this.armL;
      this.legL.rotation.x = -0.6; this.legR.rotation.x = 0.5;
      bArm.rotation.x = -Math.PI * 2 * clamp(e, 0, 1) - 0.3; oArm.rotation.x = -2.6 + e * 2; this.chest.rotation.x = 0.2 * e;
    } else if (name === 'catch') {
      this.armL.rotation.x = this.armR.rotation.x = -2.3; this.armL.rotation.z = 0.25; this.armR.rotation.z = -0.25;
    } else if (name === 'dive') {
      this.body.rotation.z = 1.2; this.body.position.y = 0.3; this.armL.rotation.z = 2.8; this.armR.rotation.z = 2.4;
    } else if (name === 'cheer') {
      this.armL.rotation.z = -2.6 - s * 0.2; this.armR.rotation.z = 2.6 + s * 0.2; this.body.position.y = Math.max(0, s) * 0.25;
    } else if (name === 'sad') {
      this.armL.rotation.x = this.armR.rotation.x = -2.7; this.armL.rotation.z = 0.6; this.armR.rotation.z = -0.6; this.chest.rotation.x = 0.35;
    } else if (name === 'bat' || name === 'swing') {
      // batting stance: side-on, knees bent, bat down near back foot; e = swing progress 0..1
      const m = this.left ? -1 : 1, lead = this.left ? this.armR : this.armL, back = this.left ? this.armL : this.armR;
      this.hip.position.y = 0.86; this.legL.rotation.z = -0.22; this.legR.rotation.z = 0.22; this.chest.rotation.x = 0.25;
      lead.rotation.x = back.rotation.x = -0.45; lead.rotation.z = -0.35 * m; back.rotation.z = 0.05 * m;
      if (name === 'bat') { this.arms.rotation.y = (0.5 + e) * m; this.arms.rotation.x = 0.25 + e * 0.5; if (this.bat) this.bat.rotation.x = -0.2; }
      else {
        // backlift -> contact (e=.45) -> follow-through
        const k = e;
        this.arms.rotation.y = lerp(1.3, -1.9, k) * m;
        this.arms.rotation.x = k < 0.45 ? lerp(-1.6, 0.3, k / 0.45) : lerp(0.3, -2.2, (k - 0.45) / 0.55);
        this.chest.rotation.y = lerp(0.4, -0.7, k) * m;
        if (this.bat) this.bat.rotation.x = k < 0.45 ? lerp(-1.2, 0, k / 0.45) : lerp(0, -0.8, (k - 0.45) / 0.55);
      }
      this.armL.position.x = this.left ? -0.22 : -0.12; this.armR.position.x = this.left ? 0.12 : 0.22;
    } else {
      this.armL.rotation.z = 0.15 + Math.sin(t * 2) * 0.03; this.armR.rotation.z = -0.15;
    }
    if (name !== 'bat' && name !== 'swing') { this.armL.position.x = -0.22; this.armR.position.x = 0.22; }
  }
}

// ---------- dynamic objects ----------
export const sticks = { field: [], bat: [] };
let ball, ballShadow, stumpsBat = [], bailsBat = [], trailLine, trailGlow, aimLine, targetMark, confetti, confettiData = [];
const lineMats = [];
function buildDynamic() {
  for (let i = 0; i < 6; i++) sticks.field.push(new Stick({ jersey: 0x2f6bff, trim: 0xffe14a, gloves: i === 4, helmet: i === 4 ? 0x2f6bff : null }));
  for (let i = 0; i < 2; i++) sticks.bat.push(new Stick({ jersey: 0x1fbf5f, trim: 0xe8323c, bat: true, helmet: 0x0b5d2e }));
  ball = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 12), new THREE.MeshStandardMaterial({ color: 0xd31b1b, roughness: 0.35, emissive: 0x330000 }));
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
  targetMark = new THREE.Mesh(new THREE.RingGeometry(0.18, 0.3, 24), new THREE.MeshBasicMaterial({ color: 0xffe14a, transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthWrite: false }));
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
  sticks.field.forEach((s, i) => s.setColors(fieldCol, fieldTrim, fieldCol));
  sticks.bat.forEach(s => s.setColors(batCol, batTrim, batCol));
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
    case 'bat': tmpP.copy(V(-0.1, -4.5, 2.0)); tmpL.copy(V(0.2, 10.2, 0.85)); return portrait ? 34 : 26;
    case 'bowl': tmpP.copy(V(0.2, -31, 6.5)); tmpL.copy(V(0, 6, 0.3)); return portrait ? 30 : 22;
    case 'field': tmpP.copy(V(0, -62, 52)); tmpL.copy(V(0, 4, 0)); return portrait ? 62 : 44;
    case 'chase': {
      const b = view.chase.ball, d = view.chase.dir, far = Math.hypot(b.x - BAT.x, b.y - BAT.y);
      tmpP.copy(V(BAT.x - d.x * (9 + far * 0.15), BAT.y - d.y * (9 + far * 0.15), 5 + far * 0.32 + b.z * 0.25));
      tmpL.copy(V(b.x, b.y, b.z * 0.7)); return portrait ? 58 : 46;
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
    const s = sticks.field[i]; s.g.visible = f.visible !== false;
    s.g.position.copy(V(f.x, f.y, 0)); s.g.rotation.y = f.face != null ? f.face : faceToward(f.x, f.y, BAT.x, BAT.y); s.lefty = !!f.leftArm;
    s.pose(f.pose || 'idle', t + i, f.e || 0);
  });
  view.bat.forEach((b, i) => {
    const s = sticks.bat[i]; s.g.position.copy(V(b.x, b.y, 0)); s.setHand(!!b.left);
    s.g.rotation.y = b.face != null ? b.face : Math.PI - 0.75 * (b.left ? -1 : 1);
    s.pose(b.pose, t + i * 3, b.e || 0);
  });
  // ball
  if (view.ball) {
    ball.visible = ballShadow.visible = true;
    ball.position.copy(V(view.ball.x, view.ball.y, Math.max(0.11, view.ball.z)));
    ballShadow.position.copy(V(view.ball.x, view.ball.y, 0.025));
    const sc = clamp(1 - view.ball.z / 30, 0.3, 1); ballShadow.scale.set(sc, sc, sc);
    if (view.ballBig) ball.scale.setScalar(view.ballBig); else ball.scale.setScalar(1);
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
  if (view.target) { targetMark.visible = true; targetMark.position.copy(V(view.target.x, view.target.y, 0.03)); const p = 1 + Math.sin(t * 8) * 0.12; targetMark.scale.set(p, p, p); }
  else targetMark.visible = false;
  animConfetti(dt); animCrowd(t);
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
