// Toon cricket players: jointed skeleton, outlines, IK hands on the bat.
import * as THREE from 'three';

const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const ease = t => t * t * (3 - 2 * t);

// ---------- materials ----------
const grad = (() => { const d = new Uint8Array([90, 170, 255]); const t = new THREE.DataTexture(d, 3, 1, THREE.RedFormat); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t; })();
// toon shading + a rim 'ink line' done in the fragment shader: no duplicate outline meshes needed
const rimInk = sh => {
  sh.fragmentShader = sh.fragmentShader.replace('#include <dithering_fragment>',
    '#include <dithering_fragment>\n  float facing = abs(dot(normalize(normal), normalize(vViewPosition)));\n  gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.05, 0.05, 0.07), smoothstep(0.42, 0.22, facing));');
};
export const toon = c => { const m = new THREE.MeshToonMaterial({ color: c, gradientMap: grad }); m.onBeforeCompile = rimInk; m.customProgramCacheKey = () => 'toonRim'; return m; };
export const OUTLINE = new THREE.ShaderMaterial({
  uniforms: { thick: { value: 0.022 } },
  vertexShader: 'uniform float thick; void main(){ vec3 p = position + normal * thick; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }',
  fragmentShader: 'void main(){ gl_FragColor = vec4(0.06, 0.06, 0.08, 1.0); }',
  side: THREE.BackSide
});
const SKIN = toon(0xe8b37f), WHITE = toon(0xf4f4f0), SHOE = toon(0x22252b), BATM = toon(0xeed29a), GRIP = toon(0x1d1d1d), HAT = toon(0xf4f4f0);
function part(geo, mat, parent, pos) {
  const m = new THREE.Mesh(geo, mat); m.castShadow = true; if (pos) m.position.copy(pos);
  parent.add(m); return m;
}
const v3 = (x, y, z) => new THREE.Vector3(x, y, z);

// ---------- dimensions ----------
const THIGH = 0.44, SHIN = 0.44, UPPER = 0.3, FORE = 0.28, HIP_H = 0.95;

// ---------- IK helpers ----------
const DOWN = v3(0, -1, 0), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _w = new THREE.Vector3();
function pointBone(bone, dirW) {
  bone.parent.getWorldQuaternion(_q).invert();
  _v.copy(dirW).applyQuaternion(_q).normalize();
  bone.quaternion.setFromUnitVectors(DOWN, _v);
}
// two-bone IK: upper/lower point along -Y. target, pole in world space.
function ik2(upper, lower, la, lb, target, pole) {
  upper.updateWorldMatrix(true, false);
  const S = upper.getWorldPosition(new THREE.Vector3());
  const toT = target.clone().sub(S);
  const d = clamp(toT.length(), 0.05, la + lb - 0.002);
  const n = toT.normalize();
  const m = pole.clone().sub(S); m.sub(n.clone().multiplyScalar(m.dot(n))).normalize();
  const cosA = clamp((la * la + d * d - lb * lb) / (2 * la * d), -1, 1), sinA = Math.sqrt(1 - cosA * cosA);
  const E = S.clone().add(n.clone().multiplyScalar(cosA * la)).add(m.multiplyScalar(sinA * la));
  pointBone(upper, E.clone().sub(S));
  upper.updateWorldMatrix(false, false); lower.updateWorldMatrix(false, false);
  pointBone(lower, S.add(n.multiplyScalar(d)).sub(E));
}

// ---------- bat keyframes (batter-local: +X toward bowler, +Z chest/off side, Y up) ----------
// [handle, tip]
const K = {
  stance:  [v3(0.04, 0.92, 0.30), v3(-0.20, 0.05, 0.40)],
  back:    [v3(-0.12, 1.28, 0.20), v3(-0.5, 1.9, 0.08)],
  contact: [v3(0.30, 0.80, 0.40), v3(0.40, 0.06, 0.52)],
  followG: [v3(0.36, 1.32, 0.28), v3(0.62, 1.95, 0.05)],
  followL: [v3(0.10, 1.58, 0.12), v3(-0.05, 2.25, -0.5)],
  block:   [v3(0.32, 0.78, 0.36), v3(0.36, 0.05, 0.42)]
};
const rotY = (p, a) => v3(p.x * Math.cos(a) + p.z * Math.sin(a), p.y, -p.x * Math.sin(a) + p.z * Math.cos(a));
const mix = (a, b, t) => [a[0].clone().lerp(b[0], t), a[1].clone().lerp(b[1], t)];

export class Player {
  constructor(scene, o = {}) {
    this.o = o;
    this.root = new THREE.Group(); scene.add(this.root);
    this.g = new THREE.Group(); this.root.add(this.g);       // mirror (scale.x) lives here
    this.jersey = toon(o.jersey || 0x2f6bff); this.pants = toon(o.pants || 0xf4f4f0); this.trim = toon(o.trim || 0xffe14a);
    this.helmetMat = toon(o.helmet || o.jersey || 0x2f6bff);
    // pelvis
    this.pelvis = new THREE.Group(); this.pelvis.position.y = HIP_H; this.g.add(this.pelvis);
    part(new THREE.CapsuleGeometry(0.15, 0.12, 4, 10), this.pants, this.pelvis, v3(0, 0.02, 0));
    // legs
    this.leg = {};
    for (const s of [-1, 1]) {
      const thigh = new THREE.Group(); thigh.position.set(0.1 * s, -0.04, 0); this.pelvis.add(thigh);
      part(new THREE.CapsuleGeometry(0.075, THIGH - 0.1, 4, 8), this.pants, thigh, v3(0, -THIGH / 2, 0));
      const shin = new THREE.Group(); shin.position.y = -THIGH; thigh.add(shin);
      if (o.pads) part(new THREE.BoxGeometry(0.17, SHIN + 0.08, 0.12), WHITE, shin, v3(0, -SHIN / 2 + 0.02, 0.04));
      else part(new THREE.CapsuleGeometry(0.06, SHIN - 0.1, 4, 8), this.pants, shin, v3(0, -SHIN / 2, 0));
      const foot = new THREE.Group(); foot.position.y = -SHIN; shin.add(foot);
      part(new THREE.BoxGeometry(0.12, 0.08, 0.27), SHOE, foot, v3(0, -0.03, 0.06));
      this.leg[s] = { thigh, shin, foot };
    }
    // spine / torso
    this.spine = new THREE.Group(); this.spine.position.y = 0.08; this.pelvis.add(this.spine);
    part(new THREE.CapsuleGeometry(0.19, 0.3, 6, 12), this.jersey, this.spine, v3(0, 0.3, 0));
    part(new THREE.BoxGeometry(0.4, 0.06, 0.02), this.trim, this.spine, v3(0, 0.38, 0.18), false);
    // head
    this.neck = new THREE.Group(); this.neck.position.y = 0.62; this.spine.add(this.neck);
    this.headM = part(new THREE.SphereGeometry(0.155, 16, 12), SKIN, this.neck, v3(0, 0.14, 0));
    if (o.helmet) {
      part(new THREE.SphereGeometry(0.172, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), this.helmetMat, this.neck, v3(0, 0.16, -0.005));
      const grill = new THREE.Mesh(new THREE.TorusGeometry(0.135, 0.012, 4, 12, Math.PI), toon(0xd8d8d8));
      grill.position.set(0, 0.1, 0.09); grill.rotation.set(Math.PI / 2 + 0.5, 0, 0); this.neck.add(grill);
      part(new THREE.BoxGeometry(0.26, 0.025, 0.12), this.helmetMat, this.neck, v3(0, 0.2, 0.14), false);
    } else if (o.umpire) {
      part(new THREE.CylinderGeometry(0.24, 0.24, 0.02, 16), HAT, this.neck, v3(0, 0.24, 0));
      part(new THREE.CylinderGeometry(0.13, 0.15, 0.1, 12), HAT, this.neck, v3(0, 0.29, 0));
    } else {
      part(new THREE.SphereGeometry(0.162, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.42), this.helmetMat, this.neck, v3(0, 0.155, 0), false);
      part(new THREE.BoxGeometry(0.24, 0.02, 0.15), this.helmetMat, this.neck, v3(0, 0.205, 0.15), false);
    }
    // eyes (cartoon)
    for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), toon(0x111111)); e.position.set(0.055 * s, 0.15, 0.142); this.neck.add(e); }
    // arms
    this.arm = {};
    for (const s of [-1, 1]) {
      const upper = new THREE.Group(); upper.position.set(0.24 * s, 0.5, 0); this.spine.add(upper);
      part(new THREE.CapsuleGeometry(0.065, UPPER - 0.08, 4, 8), this.jersey, upper, v3(0, -UPPER / 2, 0));
      const fore = new THREE.Group(); fore.position.y = -UPPER; upper.add(fore);
      part(new THREE.CapsuleGeometry(0.055, FORE - 0.08, 4, 8), o.umpire ? WHITE : SKIN, fore, v3(0, -FORE / 2, 0));
      const hand = part(new THREE.SphereGeometry(o.gloves ? 0.085 : 0.06, 10, 8), o.gloves ? (o.keeper ? toon(0xffe14a) : WHITE) : SKIN, fore, v3(0, -FORE - 0.02, 0));
      this.arm[s] = { upper, fore, hand };
    }
    // bat (positioned directly, hands IK to it)
    if (o.bat) {
      this.bat = new THREE.Group(); this.g.add(this.bat);
      part(new THREE.CylinderGeometry(0.018, 0.02, 0.3, 8), GRIP, this.bat, v3(0, -0.15, 0));
      part(new THREE.BoxGeometry(0.11, 0.56, 0.05), BATM, this.bat, v3(0, -0.58, 0));
      part(new THREE.BoxGeometry(0.11, 0.03, 0.052), toon(0xe8323c), this.bat, v3(0, -0.36, 0), false);
    }
    // blob shadow
    this.shadow = new THREE.Mesh(new THREE.CircleGeometry(0.42, 16), new THREE.MeshBasicMaterial({ color: 0, transparent: true, opacity: 0.16, depthWrite: false }));
    this.shadow.rotation.x = -Math.PI / 2; this.shadow.position.y = 0.02; this.root.add(this.shadow);
    this.left = false;
  }
  setColors(jersey, trim) { this.jersey.color.setHex(jersey); this.trim.color.setHex(trim); this.helmetMat.color.setHex(jersey); }
  setMirror(left) { this.left = left; }
  reset() {
    this.g.position.set(0, 0, 0); this.g.rotation.set(0, 0, 0);
    this.pelvis.position.set(0, HIP_H, 0); this.pelvis.rotation.set(0, 0, 0);
    this.spine.rotation.set(0, 0, 0); this.neck.rotation.set(0, 0, 0);
    for (const s of [-1, 1]) {
      const l = this.leg[s], a = this.arm[s];
      l.thigh.quaternion.identity(); l.shin.quaternion.identity(); l.foot.quaternion.identity();
      a.upper.quaternion.identity(); a.fore.quaternion.identity();
      l.thigh.rotation.set(0, 0, 0); l.shin.rotation.set(0, 0, 0); l.foot.rotation.set(0, 0, 0);
      a.upper.rotation.set(0, 0, 0.12 * s); a.fore.rotation.set(-0.15, 0, 0);
    }
  }
  // ---------- FK poses ----------
  pose(name, t, e = 0) {
    this.reset(); this.g.scale.x = this.left ? -1 : 1;
    const L = this.leg, A = this.arm;
    switch (name) {
      case 'run': {
        const c = t * 11, s = Math.sin(c);
        this.pelvis.position.y = HIP_H - 0.04 + Math.abs(Math.cos(c)) * 0.06; this.spine.rotation.x = 0.22;
        for (const k of [-1, 1]) {
          const ph = Math.sin(c + (k > 0 ? Math.PI : 0));
          L[k].thigh.rotation.x = -ph * 0.8; L[k].shin.rotation.x = 0.4 + Math.max(0, ph) * 1.0;
          A[k].upper.rotation.x = ph * 0.9; A[k].fore.rotation.x = -1.2;
        }
        break;
      }
      case 'ready': // fielder walk-in crouch
        this.pelvis.position.y = HIP_H - 0.12; this.spine.rotation.x = 0.45;
        for (const k of [-1, 1]) { L[k].thigh.rotation.set(-0.45, 0, 0.12 * k); L[k].shin.rotation.x = 0.7; L[k].foot.rotation.x = -0.25; A[k].upper.rotation.set(-0.5, 0, 0.15 * k); A[k].fore.rotation.x = -0.5; }
        break;
      case 'crouch': // keeper
        this.pelvis.position.y = 0.5; this.spine.rotation.x = 0.55;
        for (const k of [-1, 1]) { L[k].thigh.rotation.set(-1.35, 0, 0.45 * k); L[k].shin.rotation.x = 1.9; L[k].foot.rotation.x = -0.5; A[k].upper.rotation.set(-1.0, 0, 0.2 * k); A[k].fore.rotation.x = -0.4; }
        break;
      case 'bowl': { // e 0..1 delivery stride; right arm bowls (mirror for left-arm)
        const k = clamp(e, 0, 1);
        this.spine.rotation.x = lerp(-0.2, 0.6, k); this.pelvis.position.y = HIP_H - 0.08;
        L[-1].thigh.rotation.x = -0.7; L[-1].shin.rotation.x = 0.2; L[1].thigh.rotation.x = 0.5; L[1].shin.rotation.x = 0.6;
        A[1].upper.rotation.x = lerp(0.8, -2 * Math.PI + 0.9, ease(k)); A[1].fore.rotation.x = -0.05;
        A[-1].upper.rotation.x = lerp(-2.9, 0.4, ease(k)); A[-1].fore.rotation.x = -0.3;
        break;
      }
      case 'catch':
        this.spine.rotation.x = 0.15;
        for (const k of [-1, 1]) { A[k].upper.rotation.set(-2.5, 0, -0.18 * k); A[k].fore.rotation.x = -0.3; L[k].thigh.rotation.x = -0.25; L[k].shin.rotation.x = 0.4; }
        break;
      case 'dive':
        this.g.rotation.z = 1.25; this.g.position.y = 0.25;
        for (const k of [-1, 1]) { A[k].upper.rotation.set(0, 0, 2.8 * -k * -1); A[k].fore.rotation.x = 0; L[k].thigh.rotation.x = 0.3 * k; }
        break;
      case 'cheer': {
        const b = Math.max(0, Math.sin(t * 9));
        this.g.position.y = b * 0.22;
        for (const k of [-1, 1]) { A[k].upper.rotation.set(0, 0, (2.7 + Math.sin(t * 9) * 0.2) * k); A[k].fore.rotation.x = -0.2; L[k].thigh.rotation.x = -b * 0.3; L[k].shin.rotation.x = b * 0.6; }
        break;
      }
      case 'raisebat': { // milestone: bat raised high to the dressing room, other arm waving; e=1 adds jumps (hundred)
        const j = e > 0.5 ? Math.max(0, Math.sin(t * 7)) * 0.3 : 0;
        this.g.position.y = j; this.spine.rotation.x = -0.12; this.neck.rotation.x = -0.35;
        A[1].upper.rotation.set(-0.25, 0, 2.75 + Math.sin(t * 3) * 0.08); A[1].fore.rotation.x = -0.15;
        A[-1].upper.rotation.set(0, 0, -(2.3 + Math.sin(t * 8) * 0.35)); A[-1].fore.rotation.x = -0.5;
        L[1].thigh.rotation.x = -j * 0.6; L[1].shin.rotation.x = j * 1.2;
        this.raised = true;
        break;
      }
      case 'fist': { // bowler's fist pump / ball held up to the crowd
        const b = Math.max(0, Math.sin(t * 9));
        this.g.position.y = b * 0.12; this.spine.rotation.x = -0.18; this.neck.rotation.x = -0.3;
        A[1].upper.rotation.set(-0.3, 0, 2.5 + b * 0.4); A[1].fore.rotation.x = -0.9 + b * 0.6;
        A[-1].upper.rotation.set(-0.6, 0, -0.5); A[-1].fore.rotation.x = -1.6;
        L[-1].thigh.rotation.x = -0.35; L[-1].shin.rotation.x = 0.5;
        break;
      }
      case 'sad':
        this.spine.rotation.x = 0.4; this.neck.rotation.x = 0.4;
        for (const k of [-1, 1]) { A[k].upper.rotation.set(-2.3, 0, 0.55 * k); A[k].fore.rotation.x = -2.1; }
        break;
      case 'wide':
        for (const k of [-1, 1]) { A[k].upper.rotation.set(0, 0, 1.57 * k); A[k].fore.rotation.x = 0; }
        break;
      case 'noball':
        A[1].upper.rotation.set(0, 0, 1.57); A[1].fore.rotation.x = 0;
        break;
      case 'sixsig':
        for (const k of [-1, 1]) { A[k].upper.rotation.set(0, 0, 2.95 * k); A[k].fore.rotation.x = 0; }
        break;
      case 'appeal':
        A[1].upper.rotation.set(-3.0, 0, 0.2); A[1].fore.rotation.x = 0; A[-1].upper.rotation.set(-0.4, 0, -0.5);
        this.spine.rotation.x = -0.25;
        break;
      default: // idle
        this.neck.rotation.y = Math.sin(t * 0.7) * 0.25;
        for (const k of [-1, 1]) { A[k].upper.rotation.z = (0.14 + Math.sin(t * 1.6) * 0.02) * k; L[k].thigh.rotation.z = 0.05 * k; }
    }
    if (this.bat) {
      this.bat.visible = !!this.raised;
      if (this.raised) {   // put the bat in the right hand, blade up
        this.g.updateWorldMatrix(true, true);
        const hand = this.g.worldToLocal(this.arm[1].fore.localToWorld(v3(0, -FORE, 0)));
        const elbow = this.g.worldToLocal(this.arm[1].fore.localToWorld(v3(0, 0, 0)));
        this.bat.position.copy(hand);
        this.bat.quaternion.setFromUnitVectors(v3(0, -1, 0), hand.clone().sub(elbow).normalize());
      }
    }
    this.raised = false;
  }
  // ---------- batting (IK) ----------
  // phase: 'stance' | 'back' | 'swing' ; e 0..1 ; theta shot angle (world, + = off side for RHB) ; loft 0..1
  batPose(phase, e, t, theta = 0, loft = 0, block = false) {
    this.reset(); this.g.scale.x = 1;
    this.bat.visible = true;
    // batter-local frame: +X faces the bowler, +Z = chest (off side of a RHB). Left-handers mirror z.
    const m = this.left ? -1 : 1, Z = p => v3(p.x, p.y, p.z * m);
    const a = clamp(theta * m, -1.7, 1.7);       // + = towards the batter's own off side
    const turn = p => { const q = rotY(p, -a * 0.75); if (Math.abs(a) > 0.9) q.y += (Math.abs(a) - 0.9) * 0.5; return q; };
    const C = [turn(block ? K.block[0] : K.contact[0]), turn(block ? K.block[1] : K.contact[1])];
    const Fk = block ? K.block : loft > 0.3 ? K.followL : K.followG;
    const F = [turn(Fk[0]), turn(Fk[1])];
    let kf;
    if (phase === 'stance') kf = mix(K.stance, K.back, e * 0.35);
    else if (phase === 'back') kf = mix(K.stance, K.back, ease(e));
    else kf = e < 0.3 ? mix(K.back, C, ease(e / 0.3)) : mix(C, F, ease((e - 0.3) / 0.7));
    kf = [Z(kf[0]), Z(kf[1])];
    // body
    const stride = phase === 'swing' ? clamp(e / 0.3, 0, 1) * (block ? 0.25 : 0.32) : 0;
    this.pelvis.position.set(stride * 0.45, 0.84 - stride * 0.06, 0);
    const twist = phase === 'swing' ? lerp(0.25, -0.5 - loft * 0.3, clamp(e, 0, 1)) : 0.25 + Math.sin(t * 2) * 0.02;
    this.spine.rotation.set(0.28 * m, 0, 0);
    this.spine.rotation.order = 'YXZ';
    this.spine.rotation.y = twist * m;
    this.neck.rotation.set(0, (1.15 - (phase === 'swing' ? e * 0.4 : 0)) * m, 0);
    // feet planted with IK
    this.g.updateWorldMatrix(true, true);
    const W = p => this.g.localToWorld(Z(p));
    const fl = this.left ? 1 : -1;                 // front leg: left for RHB, right for LHB
    ik2(this.leg[fl].thigh, this.leg[fl].shin, THIGH, SHIN, W(v3(0.3 + stride, 0.1, 0.02)), W(v3(0.6, 0.5, 1)));
    ik2(this.leg[-fl].thigh, this.leg[-fl].shin, THIGH, SHIN, W(v3(-0.32, 0.1, 0.06)), W(v3(-0.1, 0.5, 1)));
    this.leg[fl].foot.quaternion.identity(); this.leg[-fl].foot.quaternion.identity();
    // bat transform (kf already in mirrored local space)
    const h = kf[0], tip = kf[1], dir = tip.clone().sub(h).normalize();
    this.bat.position.copy(h);
    const face = v3(1, 0, 0.3 * m).sub(dir.clone().multiplyScalar(dir.x)).normalize();
    const yAxis = dir.clone().negate(), xAxis = new THREE.Vector3().crossVectors(yAxis, face).normalize();
    const zAxis = new THREE.Vector3().crossVectors(xAxis, yAxis).normalize();
    this.bat.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis));
    // hands: top hand (left for RHB) at the top of the handle, bottom hand just below
    const L2W = p => this.g.localToWorld(p.clone());
    const top = L2W(h.clone().add(dir.clone().multiplyScalar(0.05))), bot = L2W(h.clone().add(dir.clone().multiplyScalar(0.17)));
    ik2(this.arm[fl].upper, this.arm[fl].fore, UPPER, FORE + 0.02, top, W(v3(0.1, 1.0, -0.4)));
    ik2(this.arm[-fl].upper, this.arm[-fl].fore, UPPER, FORE + 0.02, bot, W(v3(-0.4, 0.6, 0.2)));
  }
}
