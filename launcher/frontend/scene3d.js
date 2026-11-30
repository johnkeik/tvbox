// 3D σκηνή του HUD (three.js): σωματίδια στο βάθος, ο πυρήνας AI με τους
// δακτυλίους, η ακτίνα προς το στοιχείο με εστίαση, και τα σύμβολα εφαρμογών.
//
// Συντεταγμένες: η κάμερα κοιτά το επίπεδο z=0 έτσι ώστε 1 μονάδα = 1vh. Έτσι
// ό,τι είναι στο DOM (σε px) μεταφέρεται εύκολα στη σκηνή (screenToWorld).
//
// Απόδοση (HD 4000): μόνο γραμμές, σημεία και διάφανες επιφάνειες με additive
// blending, χωρίς post-processing. Η ανάλυση και τα fps ρυθμίζονται (opts).
import * as THREE from './vendor/three.module.min.js';

// Χρώμα έμφασης και «λευκό» του θέματος. Αλλάζουν με setTheme() (τα shaders
// κρατούν αναφορά σε αυτά τα αντικείμενα, τα υλικά αντιγράφονται εκεί).
const CYAN = new THREE.Color('#5fe3ff');
const WHITE = new THREE.Color('#e8fbff');
const FOV = 30;
const DIST = 50 / Math.tan(FOV / 2 * Math.PI / 180);   // ύψος ορατού επιπέδου z=0 = 100
const CORE_Y_VH = 39;                                    // ίδιο με .core-readout (hud.css)

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ease = t => 1 - Math.pow(1 - clamp(t), 3);
const easeInOut = t => (t = clamp(t), t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));

function additive(extra = {}) {
  return { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, ...extra };
}

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(.2, 'rgba(255,255,255,.55)');
  r.addColorStop(.5, 'rgba(255,255,255,.12)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function circlePoints(r, n = 128, a0 = 0, a1 = Math.PI * 2) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + (a1 - a0) * i / n;
    pts.push(new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, 0));
  }
  return pts;
}

// Σύμβολα εφαρμογών: γεωμετρικά σχήματα (μέγεθος ~1), χωρίς αρχεία μοντέλων.
function symbolGeometries(id) {
  const ext = (shape, depth = .4) => {
    const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 24 });
    g.center();
    return g;
  };
  switch (id) {
    case 'youtube': {                 // πρίσμα «αναπαραγωγή»
      const s = new THREE.Shape();
      s.moveTo(-.7, -.85); s.lineTo(1, 0); s.lineTo(-.7, .85); s.closePath();
      return [ext(s, .55)];
    }
    case 'spotify': {                 // δίσκος με τρία «κύματα» ήχου
      const ring = new THREE.TorusGeometry(.92, .07, 6, 40);
      const arcs = [[.62, .12], [.47, -.18], [.34, -.44]].map(([r, y], i) => {
        const a = new THREE.TorusGeometry(r, .075 - i * .01, 6, 24, Math.PI * .7);
        a.rotateZ(Math.PI * .15);
        a.translate(0, y - r * .55, 0);
        return a;
      });
      return [ring, ...arcs];
    }
    case 'stremio':                   // διαμάντι
      return [new THREE.OctahedronGeometry(1.05, 0)];
    case 'browser': {                 // υδρόγειος
      const g = new THREE.SphereGeometry(.95, 12, 8);
      return [g];
    }
    case 'cameras': {                 // φακός
      const ring = new THREE.TorusGeometry(.85, .16, 6, 28);
      const lens = new THREE.CylinderGeometry(.5, .5, .25, 24, 1);
      lens.rotateX(Math.PI / 2);
      return [ring, lens];
    }
    case 'cosmote': case 'tv': {      // οθόνη
      const screen = new THREE.BoxGeometry(1.9, 1.15, .14);
      const stand = new THREE.BoxGeometry(.7, .08, .4);
      stand.translate(0, -.78, 0);
      return [screen, stand];
    }
    case 'settings': {                // γρανάζι
      const s = new THREE.Shape();
      const teeth = 8, r1 = .72, r2 = .98;
      for (let i = 0; i < teeth * 4; i++) {
        const a = i / (teeth * 4) * Math.PI * 2;
        const r = (i % 4 === 1 || i % 4 === 2) ? r2 : r1;
        const x = Math.cos(a) * r, y = Math.sin(a) * r;
        i ? s.lineTo(x, y) : s.moveTo(x, y);
      }
      s.closePath();
      const hole = new THREE.Path();
      hole.absarc(0, 0, .32, 0, Math.PI * 2, true);
      s.holes.push(hole);
      return [ext(s, .3)];
    }
    default:
      return [new THREE.IcosahedronGeometry(1, 0)];
  }
}

// Το χρώμα του apps.yaml είναι γήινο/σκούρο: το φωτίζουμε για να «λάμπει».
function holoColor(hex) {
  const c = new THREE.Color(hex || '#5fe3ff');
  const hsl = {};
  c.getHSL(hsl);
  return new THREE.Color().setHSL(hsl.h, Math.max(.9, hsl.s), .56);
}

export function createScene(canvas, opts = {}) {
  const quality = opts.scale ?? 1;
  let fpsCap = opts.fps ?? 60;

  if (opts.accent) CYAN.set(opts.accent);
  if (opts.spark) WHITE.set(opts.spark);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: opts.antialias ?? true, alpha: true,
                                             powerPreference: 'high-performance' });
  renderer.setClearColor(0x000000, 0);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 1, 2000);
  camera.position.set(0, 0, DIST);
  const glow = glowTexture();

  let W = 177.8;   // πλάτος οθόνης σε vh
  const screenToWorld = (px, py) =>
    new THREE.Vector3(px / innerHeight * 100 - W / 2, 50 - py / innerHeight * 100, 0);

  // ------------------------------------------------------------- σωματίδια
  const starU = { uTime: { value: 0 }, uPix: { value: 1 }, uOpacity: { value: 0 } };
  {
    const N = 1300;
    const pos = new Float32Array(N * 3), phase = new Float32Array(N), size = new Float32Array(N), tint = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      pos[i * 3] = (Math.random() - .5) * 520;
      pos[i * 3 + 1] = (Math.random() - .5) * 300;
      pos[i * 3 + 2] = -Math.random() * 660 + 60;
      phase[i] = Math.random();
      size[i] = Math.random() < .08 ? 2.6 + Math.random() * 2 : .8 + Math.random() * 1.4;
      tint[i] = Math.random();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
    g.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    g.setAttribute('aTint', new THREE.BufferAttribute(tint, 1));
    const m = new THREE.ShaderMaterial({
      uniforms: { ...starU, uC1: { value: CYAN }, uC2: { value: WHITE } },
      vertexShader: `
        attribute float aPhase; attribute float aSize; attribute float aTint;
        uniform float uTime; uniform float uPix;
        varying float vA; varying float vT;
        void main() {
          vec3 p = position;
          p.z = mod(p.z + 600.0 + uTime * 2.2, 660.0) - 600.0;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = aSize * uPix * (260.0 / -mv.z);
          float tw = 0.55 + 0.45 * sin(uTime * (0.6 + aPhase) + aPhase * 6.283);
          vA = tw * smoothstep(-600.0, -380.0, p.z) * (1.0 - smoothstep(10.0, 60.0, p.z));
          vT = aTint;
        }`,
      fragmentShader: `
        uniform vec3 uC1; uniform vec3 uC2; uniform float uOpacity;
        varying float vA; varying float vT;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          float a = smoothstep(0.5, 0.0, d);
          gl_FragColor = vec4(mix(uC1, uC2, vT), a * a * vA * uOpacity * 0.85);
        }`,
      ...additive(),
    });
    var stars = new THREE.Points(g, m);
    scene.add(stars);
  }

  // ------------------------------------------------------------- πυρήνας
  const core = new THREE.Group();          // θέση
  const gimbal = new THREE.Group();        // στρέφεται προς την εστίαση
  core.add(gimbal);
  scene.add(core);
  const coreMats = [];                     // για το fade στις μεταβάσεις
  const mat = (m, base) => { m.userData.base = base ?? m.opacity; coreMats.push(m); return m; };

  const halo = new THREE.Sprite(mat(new THREE.SpriteMaterial({ map: glow, color: CYAN, ...additive({ opacity: .2 }) })));
  halo.scale.setScalar(78);
  core.add(halo);

  const R = 16.5;
  const shell = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(R, 1)),
    mat(new THREE.LineBasicMaterial({ color: CYAN, ...additive({ opacity: .13 }) })));
  gimbal.add(shell);

  const rimU = { uColor: { value: CYAN }, uI: { value: .9 }, uTime: { value: 0 } };
  const rimMat = new THREE.ShaderMaterial({
    uniforms: rimU,
    vertexShader: `
      varying vec3 vN; varying vec3 vV; varying vec3 vP;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); vP = position;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform vec3 uColor; uniform float uI; uniform float uTime;
      varying vec3 vN; varying vec3 vV; varying vec3 vP;
      void main() {
        float f = pow(1.0 - abs(dot(vN, vV)), 2.6);
        float bands = 0.5 + 0.5 * sin(vP.y * 1.4 - uTime * 1.2);
        gl_FragColor = vec4(uColor, f * uI * (0.75 + 0.25 * bands));
      }`,
    ...additive(),
  });
  rimMat.userData.base = 1;
  const rim = new THREE.Mesh(new THREE.SphereGeometry(R - .4, 48, 32), rimMat);
  gimbal.add(rim);

  // γραμμή σάρωσης που ανεβοκατεβαίνει πάνω στη σφαίρα
  const scan = new THREE.LineLoop(
    new THREE.BufferGeometry().setFromPoints(circlePoints(1, 96).slice(0, -1)),
    mat(new THREE.LineBasicMaterial({ color: CYAN, ...additive({ opacity: .5 }) })));
  scan.rotation.x = Math.PI / 2;
  gimbal.add(scan);

  // δακτύλιος δευτερολέπτων: κοιτά την κάμερα (ρολόι)
  const dial = new THREE.Group();
  gimbal.add(dial);
  {
    const v = [];
    for (let i = 0; i < 60; i++) {
      const a = Math.PI / 2 - i / 60 * Math.PI * 2;
      const r0 = i % 5 ? 21.4 : 20.5, r1 = 22.2;
      v.push(Math.cos(a) * r0, Math.sin(a) * r0, 0, Math.cos(a) * r1, Math.sin(a) * r1, 0);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    dial.add(new THREE.LineSegments(g, mat(new THREE.LineBasicMaterial({ color: CYAN, ...additive({ opacity: .35 }) }))));
    dial.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(circlePoints(23, 160).slice(0, -1)),
      mat(new THREE.LineBasicMaterial({ color: CYAN, ...additive({ opacity: .12 }) }))));
  }
  // πρόοδος λεπτού: τόξο από τις 12 μέχρι το τρέχον δευτερόλεπτο
  const secArcGeo = new THREE.RingGeometry(22.55, 22.95, 240, 1, 0, Math.PI * 2);
  const secArc = new THREE.Mesh(secArcGeo, mat(new THREE.MeshBasicMaterial({ color: CYAN, ...additive({ opacity: .55, side: THREE.DoubleSide }) })));
  dial.add(secArc);
  const secDot = new THREE.Sprite(mat(new THREE.SpriteMaterial({ map: glow, color: WHITE, ...additive({ opacity: .95 }) })));
  secDot.scale.setScalar(3.2);
  dial.add(secDot);

  // κεκλιμένοι δακτύλιοι
  const ringDash = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(circlePoints(25.5, 200)),
    mat(new THREE.LineDashedMaterial({ color: CYAN, dashSize: 1.6, gapSize: 1.2, ...additive({ opacity: .45 }) })));
  ringDash.computeLineDistances();
  const tiltA = new THREE.Group();
  tiltA.rotation.set(1.25, .25, 0);
  tiltA.add(ringDash);
  gimbal.add(tiltA);

  const torus = new THREE.Mesh(new THREE.TorusGeometry(19.2, .09, 6, 160),
    mat(new THREE.MeshBasicMaterial({ color: CYAN, ...additive({ opacity: .55 }) })));
  const tiltB = new THREE.Group();
  tiltB.rotation.set(.35, 1.15, 0);
  tiltB.add(torus);
  // σφαιρίδιο σε τροχιά πάνω στον δακτύλιο
  const orb = new THREE.Sprite(mat(new THREE.SpriteMaterial({ map: glow, color: CYAN, ...additive({ opacity: .9 }) })));
  orb.scale.setScalar(2.6);
  tiltB.add(orb);
  gimbal.add(tiltB);

  // εξωτερικά τόξα (πραγματικό πάχος, όχι γραμμές 1px)
  const arcs = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    const a = new THREE.Mesh(new THREE.RingGeometry(27, 27.6, 48, 1, i * Math.PI * 2 / 3, Math.PI / 4.2),
      mat(new THREE.MeshBasicMaterial({ color: CYAN, ...additive({ opacity: .35, side: THREE.DoubleSide }) })));
    arcs.add(a);
  }
  gimbal.add(arcs);

  // σωματίδια σε τροχιά γύρω από τον πυρήνα
  const swarm = (() => {
    const N = 240, pos = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      const a = Math.random() * Math.PI * 2, r = 18 + Math.random() * 8;
      pos[i * 3] = Math.cos(a) * r; pos[i * 3 + 1] = Math.sin(a) * r; pos[i * 3 + 2] = (Math.random() - .5) * 2.5;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const p = new THREE.Points(g, mat(new THREE.PointsMaterial({ color: CYAN, size: .35, map: glow, ...additive({ opacity: .7 }) })));
    const t = new THREE.Group();
    t.rotation.set(1.05, -.4, 0);
    t.add(p);
    gimbal.add(t);
    return p;
  })();

  // ------------------------------------------------------------- ακτίνα εστίασης
  const BEAM_N = 72;
  const beamU = { uTime: { value: 0 }, uDraw: { value: 0 }, uColor: { value: CYAN }, uFade: { value: 1 } };
  const beamGeo = new THREE.BufferGeometry();
  beamGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(BEAM_N * 3), 3));
  beamGeo.setAttribute('aU', new THREE.BufferAttribute(new Float32Array(BEAM_N).map((_, i) => i / (BEAM_N - 1)), 1));
  const beam = new THREE.Line(beamGeo, new THREE.ShaderMaterial({
    uniforms: beamU,
    vertexShader: `attribute float aU; varying float vU;
      void main() { vU = aU; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform float uTime; uniform float uDraw; uniform vec3 uColor; uniform float uFade; varying float vU;
      void main() {
        if (vU > uDraw) discard;
        float pulse = exp(-pow((vU - fract(uTime * 0.45)) * 9.0, 2.0));
        float a = (0.35 + 0.3 * vU + pulse) * uFade;
        gl_FragColor = vec4(uColor, a);
      }`,
    ...additive(),
  }));
  beam.frustumCulled = false;
  scene.add(beam);
  const spark = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: WHITE, ...additive({ opacity: 0 }) }));
  spark.scale.setScalar(3);
  scene.add(spark);
  const beamEnd = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: CYAN, ...additive({ opacity: 0 }) }));
  beamEnd.scale.setScalar(4.5);
  scene.add(beamEnd);
  let beamCurve = null;

  // ------------------------------------------------------------- εφαρμογές
  let apps = [];          // { id, el, group, faces[], edges[], color, phase, bootDelay }
  const appRoot = new THREE.Group();
  scene.add(appRoot);

  function buildApp(a, i) {
    const group = new THREE.Group();
    const spin = new THREE.Group();
    group.add(spin);
    const faces = [], edges = [];
    for (const g of symbolGeometries(a.id)) {
      const fm = new THREE.MeshBasicMaterial({ color: CYAN, ...additive({ opacity: .06, side: THREE.DoubleSide }) });
      const em = new THREE.LineBasicMaterial({ color: CYAN, ...additive({ opacity: .6 }) });
      spin.add(new THREE.Mesh(g, fm));
      spin.add(new THREE.LineSegments(new THREE.EdgesGeometry(g, 14), em));
      faces.push(fm); edges.push(em);
    }
    // ολογραφική βάση
    const baseM = new THREE.MeshBasicMaterial({ color: CYAN, ...additive({ opacity: .3, side: THREE.DoubleSide }) });
    const base = new THREE.Mesh(new THREE.RingGeometry(.95, 1.03, 56), baseM);
    base.rotation.x = -1.2;
    base.position.y = -1.55;
    group.add(base);
    const baseGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: CYAN, ...additive({ opacity: .18 }) }));
    baseGlow.scale.set(3.2, 1.1, 1);
    baseGlow.position.y = -1.55;
    group.add(baseGlow);
    appRoot.add(group);
    return { ...a, group, spin, faces, edges, baseM, baseGlow, color: holoColor(a.color), phase: i * 1.7,
             focus: 0, launch: 0, appear: 0, bootDelay: 1.9 + i * .12 };
  }

  function layoutApps() {
    for (const a of apps) {
      const r = a.el.getBoundingClientRect();
      const p = screenToWorld(r.left + r.width / 2, r.top + r.height / 2);
      a.group.position.copy(p);
      a.home = p.clone();
    }
  }

  // ------------------------------------------------------------- κατάσταση
  const S = {
    t0: performance.now(), last: performance.now(), running: false, raf: 0, acc: 0,
    focusEl: null, beamDraw: 0, look: new THREE.Vector2(), lookT: new THREE.Vector2(),
    launching: null, launchT: 0, restoreT: 1, hud: 1, dim: 0, dimT: 0, fps: 0, frames: 0, fpsT: performance.now(),
  };
  const corePos = () => new THREE.Vector3(0, 50 - CORE_Y_VH, 0);

  function resize() {
    const w = innerWidth, h = innerHeight;
    W = w / h * 100;
    const pr = Math.min(devicePixelRatio || 1, 2) * quality;
    renderer.setPixelRatio(pr);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    starU.uPix.value = pr * h / 1080;
    core.position.copy(corePos());
    layoutApps();
    if (S.focusEl) aimBeam(S.focusEl, false);
  }

  function aimBeam(el, animate = true) {
    const c = corePos();
    if (!el) { beamCurve = null; return; }
    const r = el.getBoundingClientRect();
    const cx = W / 2 / 100 * innerHeight, cy = CORE_Y_VH / 100 * innerHeight;  // κέντρο πυρήνα σε px
    const tx = clamp(cx, r.left, r.right), ty = clamp(cy, r.top, r.bottom);
    const end = screenToWorld(tx, ty);
    const dir = end.clone().sub(c);
    const len = dir.length();
    if (len < 30) { beamCurve = null; return; }
    dir.normalize();
    const start = c.clone().add(dir.clone().multiplyScalar(R + 1.5));
    const mid = start.clone().lerp(end, .5);
    mid.z += 18;
    mid.add(new THREE.Vector3(-dir.y, dir.x, 0).multiplyScalar(len * .06));
    beamCurve = new THREE.QuadraticBezierCurve3(start, mid, end);
    const arr = beamGeo.attributes.position.array;
    for (let i = 0; i < BEAM_N; i++) {
      const p = beamCurve.getPoint(i / (BEAM_N - 1));
      arr[i * 3] = p.x; arr[i * 3 + 1] = p.y; arr[i * 3 + 2] = p.z;
    }
    beamGeo.attributes.position.needsUpdate = true;
    beamEnd.position.copy(end);
    if (animate) S.beamDraw = 0;
    // ο πυρήνας κοιτά προς τα εκεί
    S.lookT.set(clamp(-dir.y * .45, -.4, .4), clamp(dir.x * .55, -.5, .5));
  }

  // ------------------------------------------------------------- βρόχος
  function frame(now) {
    S.raf = requestAnimationFrame(frame);
    const minDt = 1000 / fpsCap - 1;
    if (now - S.last < minDt) return;
    const dt = Math.min(.1, (now - S.last) / 1000);
    S.last = now;
    const t = (now - S.t0) / 1000;
    S.frames++;
    if (now - S.fpsT > 1000) { S.fps = S.frames * 1000 / (now - S.fpsT); S.frames = 0; S.fpsT = now; }

    // εκκίνηση: σωματίδια → σφαίρα → δακτύλιοι → εφαρμογές
    const boot = t;
    starU.uTime.value = t;
    starU.uOpacity.value = ease(boot / 2.2);
    shell.scale.setScalar(.001 + ease((boot - .2) / 1.3));
    rim.scale.setScalar(.001 + ease((boot - .35) / 1.2));
    dial.scale.setScalar(.001 + ease((boot - .7) / 1.1));
    tiltA.scale.setScalar(.001 + ease((boot - .9) / 1.2));
    tiltB.scale.setScalar(.001 + ease((boot - 1.0) / 1.2));
    arcs.scale.setScalar(.001 + ease((boot - 1.2) / 1.0));
    swarm.parent.scale.setScalar(.001 + ease((boot - 1.1) / 1.4));
    const bootGlow = ease(boot / 1.6);

    // μεταβάσεις (άνοιγμα εφαρμογής / επιστροφή)
    if (S.launching) S.launchT = Math.min(1, S.launchT + dt / .6);
    else S.launchT = Math.max(0, S.launchT - dt / .7);
    const L = easeInOut(S.launchT);
    S.dim = damp(S.dim, S.dimT, 5, dt);
    const hud = (1 - L) * (1 - S.dim * .75);
    for (const m of coreMats) m.opacity = m.userData.base * hud * (m === halo.material ? bootGlow : 1);
    rimU.uI.value = .9 * hud;
    core.scale.setScalar(1 + L * .35);

    // πυρήνας: αργές περιστροφές
    rimU.uTime.value = t;
    shell.rotation.y = t * .06;
    shell.rotation.x = Math.sin(t * .05) * .2;
    const sy = Math.sin(t * .5) * (R - 1);
    scan.position.y = sy;
    scan.scale.setScalar(Math.sqrt(Math.max(.01, (R - .5) ** 2 - sy * sy)));
    ringDash.rotation.z = t * .08;
    tiltB.rotation.z = -t * .05;
    orb.position.set(Math.cos(t * .7) * 19.2, Math.sin(t * .7) * 19.2, 0);
    arcs.rotation.z = -t * .035;
    swarm.rotation.z = t * .04;
    halo.material.opacity *= .9 + .1 * Math.sin(t * 1.1);

    // δευτερόλεπτα (πραγματική ώρα)
    const d = new Date(Date.now() + (opts.timeOffset || 0));
    const sec = (d.getSeconds() + d.getMilliseconds() / 1000) / 60;
    secArcGeo.setDrawRange(0, Math.max(1, Math.round(sec * 240)) * 6);
    secArc.rotation.z = Math.PI / 2;
    secArc.scale.x = -1;   // δεξιόστροφα
    const sa = Math.PI / 2 - sec * Math.PI * 2;
    secDot.position.set(Math.cos(sa) * 22.75, Math.sin(sa) * 22.75, .1);

    // στροφή προς την εστίαση
    S.look.x = damp(S.look.x, S.lookT.x, 3, dt);
    S.look.y = damp(S.look.y, S.lookT.y, 3, dt);
    gimbal.rotation.x = S.look.x + Math.sin(t * .3) * .03;
    gimbal.rotation.y = S.look.y + Math.cos(t * .23) * .04;
    stars.position.x = damp(stars.position.x, -S.look.y * 14, 1.5, dt);
    stars.position.y = damp(stars.position.y, S.look.x * 10, 1.5, dt);

    // ακτίνα
    S.beamDraw = Math.min(1, S.beamDraw + dt / .45);
    const showBeam = beamCurve && boot > 3 ? 1 : 0;
    beamU.uTime.value = t;
    beamU.uDraw.value = ease(S.beamDraw);
    beamU.uFade.value = damp(beamU.uFade.value, showBeam * hud, 6, dt);
    beam.visible = beamU.uFade.value > .01;
    if (beamCurve) {
      const u = (t * .45) % 1;
      if (u <= ease(S.beamDraw)) spark.position.copy(beamCurve.getPoint(u));
      spark.material.opacity = beamU.uFade.value * (u <= ease(S.beamDraw) ? .9 : 0);
      beamEnd.material.opacity = beamU.uFade.value * ease((S.beamDraw - .7) / .3) * (.55 + .2 * Math.sin(t * 3));
    } else {
      spark.material.opacity = beamEnd.material.opacity = 0;
    }

    // εφαρμογές
    for (const a of apps) {
      const focused = a.el === S.focusEl;
      a.focus = damp(a.focus, focused ? 1 : 0, 8, dt);
      a.appear = ease((boot - a.bootDelay) / .8);
      const isL = S.launching === a.id;
      const l = isL ? L : 0;
      const k = a.focus;
      a.spin.rotation.y = a.phase + t * (.35 + k * .5) + l * 3;
      a.spin.rotation.x = Math.sin(t * .4 + a.phase) * .18;
      const s = (3.4 + k * 1.3 + l * 9) * (.001 + a.appear);
      a.group.scale.setScalar(s);
      if (a.home) {
        // στο άνοιγμα: προς το κέντρο της οθόνης και προς την κάμερα
        a.group.position.set(a.home.x * (1 - l), a.home.y * (1 - l) + k * 1.2 + Math.sin(t * .9 + a.phase) * .3, l * 70);
      }
      const fade = isL ? 1 - ease((S.launchT - .55) / .45) : hud;
      const col = CYAN.clone().lerp(a.color, k);
      for (const m of a.edges) { m.color.copy(col); m.opacity = (.45 + .55 * k) * fade * a.appear; }
      for (const m of a.faces) { m.color.copy(col); m.opacity = (.05 + .17 * k) * fade * a.appear; }
      a.baseM.color.copy(col);
      a.baseM.opacity = (.22 + .5 * k) * fade * a.appear;
      a.baseGlow.material.color.copy(col);
      a.baseGlow.material.opacity = (.12 + .35 * k) * fade * a.appear;
    }

    renderer.render(scene, camera);
  }

  // ------------------------------------------------------------- API
  const api = {
    get fps() { return S.fps; },
    // Όριο καρέ (π.χ. 30 όταν κανείς δεν πατά τίποτα, 60 στην αλληλεπίδραση).
    setFpsCap(n) { fpsCap = n; },
    setApps(list) {
      for (const a of apps) appRoot.remove(a.group);
      apps = list.map(buildApp);
      if (performance.now() - S.t0 > 4000) for (const a of apps) a.bootDelay = (performance.now() - S.t0) / 1000;
      layoutApps();
    },
    focus(el) {
      S.focusEl = el;
      aimBeam(el);
    },
    // Άνοιγμα εφαρμογής: το σύμβολο έρχεται μπροστά, ο πυρήνας σβήνει. Επιστρέφει σε ~0,6 s.
    launch(id) {
      S.launching = id;
      return new Promise(r => setTimeout(r, 650));
    },
    restore() { S.launching = null; },
    // Ρυθμίσεις ανοιχτές: ο πυρήνας και οι εφαρμογές αχνοί.
    dim(on) { S.dimT = on ? 1 : 0; },
    // Νέο θέμα: χρώμα έμφασης και «λευκό» (CSS χρώματα).
    setTheme(accent, spark) {
      const oldA = CYAN.getHex(), oldS = WHITE.getHex();
      CYAN.set(accent);
      WHITE.set(spark);
      scene.traverse(o => {
        const m = o.material;
        if (!m || !m.color) return;
        if (m.color.getHex() === oldA) m.color.copy(CYAN);
        else if (m.color.getHex() === oldS) m.color.copy(WHITE);
      });
    },
    setActive(on) {
      if (on && !S.running) {
        S.running = true;
        S.last = performance.now();
        S.raf = requestAnimationFrame(frame);
      } else if (!on && S.running) {
        S.running = false;
        cancelAnimationFrame(S.raf);
      }
    },
    relayout: resize,
  };
  addEventListener('resize', resize);
  resize();
  api.setActive(true);
  return api;
}
