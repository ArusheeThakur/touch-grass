// Touch Grass.exe — Phase 2: interactive keyboard + organic botanical growth.
// Every visual is a pure function of time and the list of key presses, so the
// demo (?demo) is deterministic frame-for-frame. ?t=4.2 freezes the demo at 4.2 s.
import { GROWTH, makeNoise } from './growth.js';
import { planDemo } from './demo.js';
import * as GL from './gl.js';
import { BUTTERFLIES, SIN_E, COS_E, makeFlight, landTime, perchDip, rotation } from './butterfly.js';

const IMG = { w: 2720, h: 1530 };
// fixed camera: the composition is magnified 10% about the vegetation's centre
// (vegetation spans x 259-2486, y 82-1289; the visible window is 2473 x 1391)
const CAM = { cx: 1372, cy: 695.5, zoom: 1.1 };
const params = new URLSearchParams(location.search);
const DEMO = params.has('demo') || params.has('t');
const FREEZE = params.has('t') ? parseFloat(params.get('t')) : null;

const canvas = document.getElementById('scene');
const gl = canvas.getContext('webgl2', { antialias: false, premultipliedAlpha: true, alpha: false, preserveDrawingBuffer: false });

const scene = await (await fetch('assets/web/growth/scene.json')).json();
const noise = makeNoise();
const keys = scene.keys;
const codeToKey = new Map();
keys.forEach((k, i) => k.codes.forEach(c => codeToKey.set(c, i)));

// ---------- textures ----------
const tex = await GL.loadTextures(gl, {
  base: ['assets/web/keyboard-clean.webp', 'color'],
  shadow: ['assets/web/contact-shadow.webp', 'color'],
  moss: ['assets/web/moss.webp', 'color'],
  grass: ['assets/web/grass.webp', 'color'],
  leaves: ['assets/web/leaves.webp', 'color'],
  flowers: ['assets/web/flowers.webp', 'color'],
  keyid: ['assets/web/growth/keyid.png', 'data'],
  'grass-meta': ['assets/web/growth/grass-meta.png', 'data'],
  'leaves-meta': ['assets/web/growth/leaves-meta.png', 'data'],
  'flowers-meta': ['assets/web/growth/flowers-meta.png', 'data'],
  ...Object.fromEntries(BUTTERFLIES.flatMap(b => [
    ['bf-' + b.name, [`assets/web/butterflies/${b.name}/butterfly.webp`, 'color']],
    ['bf-' + b.name + '-parts', [`assets/web/butterflies/${b.name}/parts.png`, 'color']],
  ])),
});
const rigs = await Promise.all(BUTTERFLIES.map(async b => {
  const rig = await (await fetch(`assets/web/butterflies/${b.name}/rig.json`)).json();
  rig.scale = b.span / rig.wingspan;
  return rig;
}));
const keyidCPU = await GL.readImageData('assets/web/growth/keyid.png');

// ---------- clusters ----------
const KIND = { grass: 0, leaf: 1, flower: 2 };
const LAYERS = ['grass', 'leaves', 'flowers'];
const clusters = [];
for (const layer of LAYERS) {
  const L = scene.layers[layer];
  for (const c of L.clusters) {
    const kind = L.kind;
    clusters.push({
      layer, kind, k: KIND[kind], id: c.id, root: c.root, h: c.h, seed: c.seed, seed2: c.seed2,
      bbox: [c.bbox[0] - 28, c.bbox[1] - 28, c.bbox[2] + 28, c.bbox[3] + 14],
      start: Infinity,
      dur: GROWTH.duration[kind] * (0.85 + 0.3 * c.seed2),
      bend: (c.seed - 0.5) * 0.55,
      ang: (c.seed2 < 0.5 ? -1 : 1) * (0.45 + 0.55 * c.seed),
      dk: 0, n: 0,
      heads: c.heads || [], headBuf: new Float32Array((c.heads || []).flat()),
      // independent sway: own frequencies and phase per cluster; only taller plants move visibly
      sw: { f1: 0.7 + 0.7 * c.seed, f2: 1.9 + 1.4 * c.seed2, ph: c.seed2 * 6.283, amp: Math.min(Math.max((c.h - 45) / 240, 0), 1) },
    });
  }
}
const keyCentres = keys.map(k => [k.cx, k.cy]);
for (const c of clusters) {
  c.dk = GROWTH.nearestKeyDist(c.root[0], c.root[1], keyCentres, scene.yStretch);
  c.n = noise.low(c.root[0], c.root[1]);
}

// ---------- butterfly perches: each bug lands on its own flower head ----------
const flowerClusters = clusters.filter(c => c.layer === 'flowers' && c.heads.length);
function findPerch(cfg) {
  const [ax, ay] = cfg.perch.at;
  let best = null;
  for (const c of flowerClusters) for (const h of c.heads) {
    const d = Math.hypot(h[0] - ax, h[1] - ay);
    if (!best || d < best.d) best = { d, c, h };
  }
  const { c, h } = best;
  return {
    c, x: h[0], y: h[1] - 2, r: h[2],
    z: Math.max((c.root[1] - h[1]) / COS_E, 20),   // head height above the keys
    yaw: cfg.perch.yaw,
  };
}
const flies = BUTTERFLIES.map((cfg, i) => {
  const perch = findPerch(cfg);
  return { cfg, rig: rigs[i], perch, flight: makeFlight(cfg, perch), tex: [tex['bf-' + cfg.name], tex['bf-' + cfg.name + '-parts']] };
});

// ---------- interaction state (pure data; visuals derive from it) ----------
const state = { presses: [], seeds: [], seeded: new Set() };

function press(ki, t, tUp = Infinity) {
  const p = { key: ki, t, tUp };
  state.presses.push(p);
  if (!state.seeded.has(ki)) {
    state.seeded.add(ki);
    state.seeds.push({ x: keys[ki].cx, y: keys[ki].cy, t });
    const starts = GROWTH.computeStarts(clusters, state.seeds, scene.yStretch);
    clusters.forEach((c, i) => { if (starts[i] < c.start) c.start = starts[i]; });
  }
  return p;
}

// ---------- demo ----------
let demoPlan = null;
if (DEMO) {
  demoPlan = planDemo({ keys, clusters, mossSamples: scene.mossSamples, yStretch: scene.yStretch, noise, keyCentres });
  for (const ev of demoPlan.events) press(ev.key, ev.t, ev.t + ev.hold);
  window.TG_DEMO = demoPlan.report;
  console.info('[Touch Grass] demo plan', demoPlan.report);
}

// ---------- clock ----------
let t0 = null;
// before the demo starts the clock sits just before t = 0, so the keyboard is bare
const clock = () => (FREEZE != null ? FREEZE : t0 == null ? (DEMO ? -0.001 : 0) : (performance.now() - t0) / 1000);

// ---------- input ----------
const held = new Map(); // code/pointerId -> press record
function nowT() { if (t0 == null) t0 = performance.now(); return clock(); }

addEventListener('keydown', e => {
  if (FREEZE != null) return;
  const ki = codeToKey.get(e.code);
  if (ki == null) return;
  e.preventDefault();
  if (e.repeat || held.has(e.code)) return;
  held.set(e.code, press(ki, nowT()));
});
addEventListener('keyup', e => {
  const p = held.get(e.code);
  if (p) { p.tUp = Math.max(nowT(), p.t + 0.05); held.delete(e.code); }
});
addEventListener('blur', () => { for (const p of held.values()) p.tUp = nowT(); held.clear(); });

function keyAt(ev) {
  const r = canvas.getBoundingClientRect();
  const x = Math.floor(CAM.cx + ((ev.clientX - r.left) / r.width - 0.5) * IMG.w / CAM.zoom);
  const y = Math.floor(CAM.cy + ((ev.clientY - r.top) / r.height - 0.5) * IMG.h / CAM.zoom);
  if (x < 0 || y < 0 || x >= keyidCPU.width || y >= keyidCPU.height) return -1;
  return keyidCPU.data[(y * keyidCPU.width + x) * 4] - 1;
}
canvas.addEventListener('pointerdown', e => {
  if (FREEZE != null) return;
  const ki = keyAt(e);
  if (ki < 0) return;
  try { canvas.setPointerCapture(e.pointerId); } catch { /* pointer already gone: still count the press */ }
  held.set('ptr' + e.pointerId, press(ki, nowT()));
});
const release = e => { const p = held.get('ptr' + e.pointerId); if (p) { p.tUp = Math.max(nowT(), p.t + 0.06); held.delete('ptr' + e.pointerId); } };
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);
canvas.addEventListener('pointermove', e => canvas.parentElement.classList.toggle('pointer', keyAt(e) >= 0));

// ---------- per-frame derived values ----------
const depth = new Float32Array(96);
function keyDepths(t) {
  depth.fill(0);
  for (const p of state.presses) {
    if (p.t > t) continue;
    const d = GROWTH.keyDepth(t, p.t, p.tUp);
    const id = p.key + 1;
    if (d > depth[id]) depth[id] = d;
  }
  return depth;
}

function clusterPose(c, t) {
  const p = Math.min(Math.max((t - c.start) / c.dur, 0), 1);
  const grown = p * p;
  // slow, unsynchronised breeze (cluster level) + nudges away from nearby key presses
  let sway = c.sw.amp * c.h * 0.0045 * grown * (Math.sin(t * c.sw.f1 + c.sw.ph + c.root[0] * 0.002) + 0.4 * Math.sin(t * c.sw.f2 + c.sw.ph * 1.3));
  for (let i = state.presses.length - 1; i >= 0; i--) {
    const pr = state.presses[i];
    const dt = t - pr.t;
    if (dt < 0) continue;
    if (dt > 1.6) break;
    const k = keys[pr.key];
    const dx = c.root[0] - k.cx, dy = (c.root[1] - k.cy) * scene.yStretch;
    const dist = Math.hypot(dx, dy);
    if (dist > 420) continue;
    const fall = (1 - dist / 420) ** 2;
    sway += Math.sign(dx || 1) * fall * c.h * 0.05 * (0.25 + 0.75 * p) * Math.exp(-3.4 * dt) * Math.sin(dt * (11 + 3 * c.seed) + c.seed * 2);
  }
  const pose = { p, sway, breeze: c.sw.amp * 0.012 * c.h * grown, fresh: 1 - p, perch: null };
  for (const f of flies) {
    if (f.perch.c !== c) continue;
    const u = t - butterflyStart(f.cfg) - landTime(f.cfg);
    if (u > 0) { const [dx, dy] = perchDip(u); pose.perch = { x: f.perch.x, y: f.perch.y, r: f.perch.r * 1.5, dx, dy }; }
  }
  return pose;
}

// where the flower head under the butterfly is displaced to (the same maths as PLANT_VS)
function headOffset(P, t) {
  const c = P.c, pose = clusterPose(c, t);
  const hf = Math.min(Math.max(-(P.y - c.root[1]) / c.h, 0), 1.4);
  const ph = P.x * 0.021 + P.y * 0.013 + c.seed * 6.283;
  const flutter = pose.breeze * hf * hf * (Math.sin(t * (1.6 + 0.9 * c.seed) + ph) + 0.45 * Math.sin(t * (3.3 + c.seed) + ph * 1.7));
  let dx = pose.sway * hf ** 1.6 + flutter, dy = 0;
  if (pose.perch) { dx += pose.perch.dx; dy += pose.perch.dy; }
  return { dx, dy };
}

// staggered entrances from 5.6 s in the showcase, while the last flowers are still opening; when
// played by hand, on the same offsets relative to the moment the meadow completes (orange enters 0.35 s after)
function butterflyStart(cfg) {
  if (DEMO) return cfg.enter;
  let done = 0;
  for (const c of clusters) { if (!isFinite(c.start)) return Infinity; done = Math.max(done, c.start + c.dur); }
  return done + 0.35 + cfg.enter - BUTTERFLIES.find(b => b.name === 'orange').enter;
}

function flyPose(f, t) {
  const tau = t - butterflyStart(f.cfg);
  return f.flight(tau, tau >= landTime(f.cfg) - 0.3 ? headOffset(f.perch, t) : null);
}

// project a point on the bug (local right/forward/up in image px, about the thorax) the same way
// BF_VS does; absZ pins the point's world height instead (a foot standing on the flower)
function bugPoint(b, R, X, Y, Z, absZ = null) {
  const ox = R[0] * X + R[3] * Y + R[6] * Z, oy = R[1] * X + R[4] * Y + R[7] * Z;
  const oz = absZ == null ? R[2] * X + R[5] * Y + R[8] * Z : absZ - b.z;
  const k = 2600 / (2600 - (-oy * COS_E + oz * SIN_E));
  return [b.x + ox * k, b.yg - b.z * COS_E - (oy * SIN_E + oz * COS_E) * k];
}
// four walking legs (the front pair of these butterflies is reduced and held against the body).
// Hips sit under the thorax; each leg bends at a raised knee and plants its foot on the flower head.
const LEGS = [[2.5, 4, 13, 31], [-2.5, 4, -13, 31], [3, -1, 16, -6], [-3, -1, -16, -6]]; // hip x,y -> foot x,y (px at 215 span); mid legs reach forward past the head
function legQuads(b, R, s) {
  const out = [], ext = b.legs;
  if (ext <= 0.01) return null;
  const quad = (p0, p1, w) => {
    const dx = p1[0] - p0[0], dy = p1[1] - p0[1], l = Math.hypot(dx, dy) || 1, nx = -dy / l * w / 2, ny = dx / l * w / 2;
    const a = [p0[0] + nx, p0[1] + ny, 1], bb = [p0[0] - nx, p0[1] - ny, -1], c = [p1[0] + nx, p1[1] + ny, 1], d = [p1[0] - nx, p1[1] - ny, -1];
    out.push(...a, ...bb, ...c, ...bb, ...d, ...c);
  };
  for (const [hx, hy, fx, fy] of LEGS) {
    const k = s * (0.35 + 0.65 * ext);                          // tucked in flight, spread when standing
    const hip = bugPoint(b, R, hx * s, hy * s, -1.5);
    // feet hang below the body in the hover and stand on the flower head once landed
    const footZ = Math.max(b.z - 3 - 9 * ext, b.surface);
    const foot = bugPoint(b, R, fx * k, fy * k, 0, footZ);
    const knee = bugPoint(b, R, fx * k * 0.62, fy * k * 0.62, 0, Math.max(b.z + 2.5, footZ + 4));
    quad(hip, knee, 2.6 * s); quad(knee, foot, 2.2 * s);
  }
  return new Float32Array(out);
}

function drawButterflies(t) {
  // painter's order: the bug furthest from the camera first
  const list = flies.map(f => ({ f, b: flyPose(f, t) })).filter(x => x.b).sort((a, b) => a.b.yg - b.b.yg);
  for (const { f, b } of list) {
    // the shadow falls on the keys in flight and on its flower's petals once the bug is close
    const P = f.perch;
    const near = 1 - Math.min(Math.max((Math.hypot(b.x - P.x, (b.yg - (P.y + P.z * COS_E)) / SIN_E) - 50) / 160, 0), 1);
    const zs = P.z * near * near;
    const Rm = rotation(b.yaw, b.pitch, b.roll);
    R.butterfly(b, f.rig, Rm, { zs, alpha: 0.3 }, SIN_E, COS_E, f.tex, legQuads(b, Rm, f.cfg.span / 215));
  }
}

// ---------- renderer ----------
const R = GL.createRenderer(gl, IMG, tex, CAM);

function resize() {
  const r = canvas.getBoundingClientRect();
  const dpr = Math.min(devicePixelRatio || 1, 2);
  const w = Math.min(Math.round(r.width * dpr), IMG.w);
  const h = Math.round(w * IMG.h / IMG.w);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
}
addEventListener('resize', resize);
resize();

function render(t) {
  R.coverage(state.seeds, t, keyCentres, scene.yStretch);
  R.main(keyDepths(t), scene.skirt);
  for (const layer of LAYERS) {
    R.beginLayer(layer);
    for (const c of clusters) {
      if (c.layer !== layer || t < c.start) continue;
      R.cluster(c, clusterPose(c, t), t);
    }
  }
  drawButterflies(t);
}

// ?demo starts on the first displayed frame; ?demo=click holds the bare keyboard until a click or key
const WAIT_FOR_START = params.get('demo') === 'click';
if (WAIT_FOR_START) {
  const go = e => { if (t0 == null) { e.preventDefault(); e.stopImmediatePropagation(); t0 = performance.now(); } };
  addEventListener('pointerdown', go, { capture: true, once: true });
  addEventListener('keydown', go, { capture: true, once: true });
}

let exporting = false;
function frame() {
  if (t0 == null && DEMO && !WAIT_FOR_START) t0 = performance.now();
  if (exporting) { requestAnimationFrame(frame); return; }
  render(clock());
  if (FREEZE == null) requestAnimationFrame(frame);
  else document.documentElement.dataset.ready = '1';
}
requestAnimationFrame(frame);

// verification hook (no UI): render demo time t at width w and return a PNG data URL
window.TG = {
  state, clusters, clock,
  // butterfly pose at demo time t, plus its position on a canvas of width w
  bf(t, name = 'orange', w = IMG.w) {
    const b = flyPose(flies.find(f => f.cfg.name === name), t);
    if (!b) return null;
    const k = w / IMG.w;
    return { ...b, cx: ((b.x - CAM.cx) * CAM.zoom + IMG.w / 2) * k, cy: ((b.yg - b.z * COS_E - CAM.cy) * CAM.zoom + IMG.h / 2) * k };
  },
  capture(t, w = IMG.w) {
    canvas.width = w; canvas.height = Math.round(w * IMG.h / IMG.w);
    render(t);
    const url = canvas.toDataURL('image/png');
    resize();
    return url;
  },
  // offline export of the showcase (served by tools/export_server.py): every frame is rendered
  // at demo time i / fps from t = 0, so the file is exactly dur seconds with no pre-roll
  // resume: true continues an interrupted export from the frame the server last received
  async export({ w = IMG.w, fps = 60, dur = 9, out = 'touch-grass-showcase.mp4', resume = false } = {}) {
    exporting = true;
    const h = Math.round(w * IMG.h / IMG.w);
    canvas.width = w; canvas.height = h;
    const q = `w=${w}&h=${h}&fps=${fps}&out=${encodeURIComponent(out)}`;
    let i0 = 0;
    if (resume) i0 = (await (await fetch('/export/status', { method: 'POST' })).json()).frames;
    else await fetch('/export/start?' + q, { method: 'POST' });
    const buf = new Uint8Array(w * h * 4), n = Math.round(fps * dur);
    for (let i = i0; i < n; i++) {
      render(i / fps);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
      await fetch('/export/frame?i=' + i, { method: 'POST', body: buf });
      if (i % 20 === 19) await new Promise(r => setTimeout(r, 120)); // let the page collect garbage
    }
    const res = await (await fetch('/export/end', { method: 'POST' })).json();
    exporting = false; resize();
    return res;
  },
  // GPU+CPU cost per frame at a given canvas width (gl.finish forces completion)
  bench(n = 60, w = 1920, t = 5.5) {
    canvas.width = w; canvas.height = Math.round(w * IMG.h / IMG.w);
    render(t); gl.finish();
    const a = performance.now();
    for (let i = 0; i < n; i++) { render(t + i / 60); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); }
    const ms = (performance.now() - a) / n;
    resize();
    return { width: w, msPerFrame: +ms.toFixed(2) };
  },
};
