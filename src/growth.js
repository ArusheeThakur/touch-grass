// Shared growth model. The GLSL in gl.js mirrors MOSS + noise so CPU-side timing
// (plant starts, demo planning) agrees with what the shader draws.

export const MOSS = {
  R0: 100,       // px reached instantly: just past the keycap edge, so moss shows on frame 1
  Rmax: 262,     // px (foreshortening-corrected) a single press can colonise
  T: 1.3,        // s for a front to reach Rmax (ease-out cubic)
  feather: 30,   // px soft band of the front before the fine speckle threshold
  border: 120,   // beyond this distance from every key, reach is extended toward the frame
  borderGain: 0.85,
  noiseAmp: 0.5, // irregularity of the front (relative)
  branch: 62,    // px tendrils run ahead of the front along branching ridge lines
};

export const GROWTH = {
  duration: { grass: 1.3, leaf: 1.4, flower: 1.75 },
  delay: { grass: 0.0, leaf: 0.1, flower: 0.2 },
  chain: { reach: 260, after: 0.3, speed: 520 },  // grown plants set off their neighbours
  jitter: 0.12,

  nearestKeyDist(x, y, centres, ys) {
    let m = Infinity;
    for (const [cx, cy] of centres) m = Math.min(m, Math.hypot(x - cx, (y - cy) * ys));
    return m;
  },

  // effective distance used by the moss front (identical formula in the shader)
  effDist(x, y, s, dk, n, ys) {
    const d = Math.hypot(x - s.x, (y - s.y) * ys);
    const dEff = Math.max(d - MOSS.borderGain * Math.max(dk - MOSS.border, 0), 0);
    return dEff * (1 + MOSS.noiseAmp * n);
  },

  // seconds after a seed until the front fully covers a point at effective distance de
  arrival(de, margin = 0.5) {
    const target = de + MOSS.feather * margin;
    if (target <= MOSS.R0) return 0;
    const x = (target - MOSS.R0) / (MOSS.Rmax - MOSS.R0);
    if (x > 1) return Infinity;
    return MOSS.T * (1 - Math.cbrt(1 - x));
  },

  plantStart(c, s, ys) {
    const de = this.effDist(c.root[0], c.root[1], s, c.dk, c.n, ys);
    const a = this.arrival(de, 0.5);
    if (!isFinite(a)) return Infinity;
    return s.t + a + this.delay[c.kind] + this.jitter * c.seed;
  },

  // Start times for every cluster: reached by a moss front (direct), or set off by a
  // neighbour that is already growing (chain reaction). The chain can only bring a start
  // earlier; it never reaches plants no pressed key would eventually reach.
  computeStarts(clusters, seeds, ys) {
    const direct = clusters.map(c => {
      let st = Infinity;
      for (const s of seeds) st = Math.min(st, this.plantStart(c, s, ys));
      return st;
    });
    const start = direct.slice();
    const { reach, after, speed } = this.chain;
    const done = new Array(clusters.length).fill(false);
    for (;;) {  // Dijkstra over cluster roots
      let i = -1;
      for (let j = 0; j < clusters.length; j++) if (!done[j] && isFinite(start[j]) && (i < 0 || start[j] < start[i])) i = j;
      if (i < 0) break;
      done[i] = true;
      const a = clusters[i];
      for (let j = 0; j < clusters.length; j++) {
        if (done[j] || !isFinite(direct[j])) continue;
        const b = clusters[j];
        const d = Math.hypot(a.root[0] - b.root[0], (a.root[1] - b.root[1]) * ys);
        if (d > reach) continue;
        const t = start[i] + after * a.dur + d / speed + 0.08 * b.seed;
        if (t < start[j]) start[j] = t;
      }
    }
    return start;
  },

  // mechanical key travel: fast bottom-out, critically damped return with a faint rebound
  keyDepth(t, tDown, tUp) {
    const down = d => 1 - Math.pow(1 - Math.min(d / 0.03, 1), 3);
    if (t < tUp) return down(t - tDown);
    const d0 = down(tUp - tDown);
    const dt = t - tUp;
    if (dt > 0.5) return 0;
    const w = 34;
    const v = d0 * Math.exp(-w * dt) * (1 + w * dt) + 0.07 * d0 * Math.exp(-14 * dt) * Math.sin(dt * 48);
    return Math.min(Math.max(v, 0), 1);
  },

};

// Value noise identical in structure to the GLSL version.
export function makeNoise() {
  const fract = x => x - Math.floor(x);
  const hash = (x, y) => fract(Math.sin(x * 127.1 + y * 311.7) * 43758.5453);
  const vn = (x, y) => {
    const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
    const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
    const a = hash(ix, iy), b = hash(ix + 1, iy), c = hash(ix, iy + 1), d = hash(ix + 1, iy + 1);
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  };
  const fbm = (x, y) => 0.5 * vn(x, y) + 0.3 * vn(x * 2.03 + 17, y * 2.03 + 17) + 0.2 * vn(x * 4.01 + 31, y * 4.01 + 31);
  return { low: (x, y) => fbm(x * 0.006, y * 0.006) };
}
