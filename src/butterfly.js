// Butterfly flight: a pure function of time. Positions are in image pixels:
// x = screen x, yg = screen y of the ground point under the bug, z = height above
// the keyboard (px). The camera looks down at ~39°: ground depth is foreshortened by
// SIN_E (= 1 / yStretch) and height rises on screen by COS_E.
export const SIN_E = 1 / 1.6;
export const COS_E = Math.sqrt(1 - SIN_E * SIN_E);

export const PERCH_LIFT = 6; // the thorax stands this far above the flower head on its legs
const DIP = 3.2;             // px the flower head settles under the weight (a very slight bend)

// Three butterflies, each with its own size, path, perch and entrance (demo seconds).
// keys: [time after entrance, screen x, screen y, height]; the last key is the perch,
// filled in from the flower head. perch: the flower head nearest `at`, and the heading
// (world yaw, 0 = right, +pi/2 = away from the camera) the bug settles into.
// Wingbeats never exceed 5 Hz, so a 30 fps re-encode cannot strobe them. Each bug's
// rhythm differs only in timing and amplitude: travel beat f/amp, glides, hover beat fh.
export const BUTTERFLIES = [
  {
    name: 'blue', enter: 5.6, span: 225,
    perch: { at: [1004, 324], yaw: -0.9 },         // the large white daisy above the F2-F3 gap; faces the camera, a touch right
    beat: { f: 3.3, amp: 0.95, mean: 0.45, glides: [], fh: 4.4, pulses: [0.85, 1.7] },
    keys: [[0, -40, 430, 230], [0.5, 380, 250, 260], [0.95, 800, 150, 200], [1.2, 955, 272, 72], [1.4]],
  },
  {
    name: 'orange', enter: 6.5, span: 215,
    perch: { at: [937, 970], yaw: 1.72 },          // the daisy at the left end of the spacebar; faces away
    beat: { f: 4.0, amp: 0.86, mean: 0.5, glides: [], fh: 4.7, pulses: [0.55] },
    keys: [[0, 1760, -150, 330], [0.32, 1620, 240, 290], [0.64, 1400, 600, 230], [0.9, 1250, 905, 150], [1.06, 1090, 1072, 74], [1.22, 958, 1012, 42], [1.38]],
  },
  {
    name: 'pink', enter: 6.05, span: 210,
    perch: { at: [1767, 738], yaw: -2.0 },         // the forget-me-nots beside P (between P, - and [); faces the camera, a touch left
    beat: { f: 4.5, amp: 0.8, mean: 0.5, glides: [[0.45, 0.62]], fh: 5.0, pulses: [0.6, 1.3] },
    keys: [[0, 2780, 980, 200], [0.5, 2400, 760, 240], [0.95, 1950, 560, 250], [1.2, 1790, 702, 128], [1.4]],
  },
];

const smooth = (a, b, x) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

const HOVER = 0.5;   // s of soft hover flaps before touchdown
const DECEL = 0.35;  // s of gliding deceleration before the hover

export function makeFlight(cfg, P) {
  const pts = cfg.keys.map(([t, x, y, z]) => ({ t, x, yg: y + z * COS_E, z }));
  const n = pts.length;
  Object.assign(pts[n - 1], { x: P.x, yg: P.y + (P.z + PERCH_LIFT) * COS_E, z: P.z + PERCH_LIFT });
  const LAND = pts[n - 1].t;
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(i - 1, 0)], b = pts[Math.min(i + 1, n - 1)];
    const dt = b.t - a.t;
    pts[i].v = [(b.x - a.x) / dt, (b.yg - a.yg) / dt, (b.z - a.z) / dt];
  }
  pts[n - 1].v = [0, 0, 0];                       // comes to rest on the flower
  pts[n - 2].v = pts[n - 2].v.map(v => v * 0.55); // already braking on the final arc

  // C1 Hermite spline through the keys: smooth position and velocity everywhere
  function path(tau) {
    if (tau <= 0) return [pts[0].x + pts[0].v[0] * tau, pts[0].yg + pts[0].v[1] * tau, pts[0].z + pts[0].v[2] * tau];
    if (tau >= LAND) return [pts[n - 1].x, pts[n - 1].yg, pts[n - 1].z];
    let i = 0;
    while (pts[i + 1].t < tau) i++;
    const A = pts[i], B = pts[i + 1], h = B.t - A.t, s = (tau - A.t) / h;
    const h00 = 2 * s ** 3 - 3 * s * s + 1, h10 = s ** 3 - 2 * s * s + s, h01 = -2 * s ** 3 + 3 * s * s, h11 = s ** 3 - s * s;
    return ['x', 'yg', 'z'].map((key, j) => h00 * A[key] + h10 * h * A.v[j] + h01 * B[key] + h11 * h * B.v[j]);
  }

  // flight intent over time: travel (deep flaps) -> glides -> decelerating glide -> hover flaps -> rest
  const B = cfg.beat;
  const win = (a, b, x, r = 0.1) => smooth(a, a + r, x) * (1 - smooth(b - r, b, x));
  const glide = tau => Math.max(win(LAND - HOVER - DECEL, LAND - HOVER + 0.02, tau), ...B.glides.map(([a, b]) => win(a, b, tau)), 0);
  const hover = tau => smooth(LAND - HOVER - 0.04, LAND - HOVER + 0.08, tau);
  const landedAt = tau => smooth(LAND - 0.03, LAND + 0.15, tau);
  const restU = tau => Math.max(tau - LAND, 0);
  const freq = tau => {
    const fly = lerp(B.f, B.fh, hover(tau));
    return Math.min(fly, 5);
  };
  const DT = 1 / 1000, NT = Math.ceil(6 / DT);
  const phase = new Float32Array(NT + 1);
  for (let i = 1; i <= NT; i++) phase[i] = phase[i - 1] + 2 * Math.PI * freq((i - 0.5) * DT) * DT;
  const phaseAt = tau => { const f = Math.min(Math.max(tau / DT, 0), NT - 1), i = Math.floor(f); return lerp(phase[i], phase[i + 1], f - i); };

  // at rest the wings lie almost flat and stay still, apart from an occasional slow close-and-open
  const restTheta = u => {
    let th = 0.3 + 0.15 * Math.exp(-u / 0.3);            // settles into a shallow V that shows the body and legs
    for (const p0 of B.pulses || []) { const x = (u - p0) / 0.75; if (x > 0 && x < 1) th += 0.32 * Math.sin(Math.PI * x) ** 2; }
    return th;
  };
  function theta(tau) {
    const ph = phaseAt(tau), g = glide(tau), hv = hover(tau), ld = landedAt(tau);
    // travelling: deep strokes; gliding: held in a shallow V; hover: soft, shallow strokes
    const amp = lerp(B.amp * (1 - 0.9 * g), 0.42, hv);
    const mean = lerp(lerp(B.mean, 0.22, g), 0.45, hv);
    const fly = mean + amp * (Math.sin(ph) + 0.12 * Math.sin(2 * ph + 0.6));
    return lerp(fly, restTheta(restU(tau)), ld);
  }
  function wings(tau) {
    const th = theta(tau), e = 0.004;
    return { th, dth: (theta(tau + e) - theta(tau - e)) / (2 * e), ld: landedAt(tau), hv: hover(tau) };
  }

  // heading follows the path's direction, read over a wide window so it turns smoothly;
  // it stops tracking just before touchdown (where the speed vanishes) and eases onto the perch heading
  const HEND = LAND - 0.12;
  const rawDir = t => { const e = 0.03, a = path(t - e), b = path(t + e); return [b[0] - a[0], -(b[1] - a[1]) / SIN_E]; }; // world Y points away from the camera
  // low-pass: a triangle-weighted average of the flight direction over +-0.25 s, so tight curves
  // in the path become a smooth turn of the body rather than a snap
  const heading = tau => {
    const t = Math.min(tau, HEND);
    let sx = 0, sy = 0;
    for (let i = -6; i <= 6; i++) {
      const [dx, dy] = rawDir(Math.min(t + i * 0.042, HEND)), l = Math.hypot(dx, dy) || 1, w = 7 - Math.abs(i);
      sx += w * dx / l; sy += w * dy / l;
    }
    return Math.atan2(sy, sx);
  };

  return function pose(tau, perchNow) {
    if (tau < -0.05 || !isFinite(tau)) return null;
    const W = wings(tau);
    let [x, yg, z] = path(tau);
    // the flower head sways; the bug blends onto its motion over the final approach so nothing snaps at touchdown
    if (perchNow) { const s = smooth(LAND - 0.3, LAND, tau); x += perchNow.dx * s; yg += perchNow.dy * s; }
    let yaw = heading(tau);
    yaw += wrap(P.yaw - yaw) * smooth(LAND - 0.45, LAND, tau);
    const yr = wrap(heading(tau + 0.12) - heading(tau - 0.12)) / 0.24;
    const roll = Math.max(-0.3, Math.min(0.3, -0.06 * yr)) * (1 - smooth(LAND - 0.5, LAND - 0.1, tau));
    // nose-up in forward flight, more upright while hovering, level once perched
    const pitch = lerp(lerp(0.38, 0.55, W.hv), 0.06, smooth(LAND - 0.1, LAND + 0.3, tau));
    return {
      x, yg, z, yaw, pitch, roll,
      thL: W.th, thR: W.th,
      lag: Math.max(-0.35, Math.min(0.35, 0.0065 * W.dth)),
      landed: W.ld,
      legs: Math.max(W.hv, W.ld),   // legs reach down during the hover and plant on the flower
      surface: P.z,                 // height of the flower head the feet stand on
    };
  };
}

export const landTime = cfg => cfg.keys[cfg.keys.length - 1][0];

// the flower's reaction: a damped dip under the weight that settles a few px lower
export function perchDip(u) {
  if (u <= 0) return [0, 0];
  const k = 1 - Math.exp(-u * 8) * (Math.cos(u * 15) + 0.53 * Math.sin(u * 15));
  return [-0.25 * DIP * Math.exp(-u * 3) * Math.sin(u * 9), DIP * k];
}

// local -> world rotation: yaw about Z, then pitch about the body's right axis, then roll
export function rotation(yaw, pitch, roll) {
  const f = [Math.cos(yaw), Math.sin(yaw), 0];
  const r = [Math.sin(yaw), -Math.cos(yaw), 0];
  const u = [0, 0, 1];
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const f2 = f.map((v, i) => v * cp + u[i] * sp), u2 = u.map((v, i) => v * cp - f[i] * sp);
  const cr = Math.cos(roll), sr = Math.sin(roll);
  const r3 = r.map((v, i) => v * cr + u2[i] * sr), u3 = u2.map((v, i) => v * cr - r[i] * sr);
  // column-major mat3 with columns = images of local X (right), Y (forward), Z (up)
  return new Float32Array([...r3, ...f2, ...u3]);
}
