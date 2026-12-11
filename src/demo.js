// Deterministic 9-second showcase: types "TOUCH GRASS" from t = 0, then a quickening
// flourish over exactly the keys needed to grow the full approved composition by 7 s.
import { GROWTH, MOSS } from './growth.js';

const DONE_BY = 6.4; // seconds; growth completes before the butterfly enters at 6.5 s

function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function planDemo({ keys, clusters, mossSamples, yStretch, noise, keyCentres }) {
  const rnd = mulberry32(0x70c4);
  const byLabel = l => keys.findIndex(k => k.label === l);
  const word = ['T', 'O', 'U', 'C', 'H', 'Space', 'G', 'R', 'A', 'S', 'S'].map(byLabel);

  // coverage targets: every plant root (must start) and the moss field (must fully fill)
  const targets = [
    ...clusters.map(c => ({ x: c.root[0], y: c.root[1], dk: c.dk, n: c.n, plant: true })),
    ...mossSamples.map(([x, y]) => ({ x, y, dk: GROWTH.nearestKeyDist(x, y, keyCentres, yStretch), n: noise.low(x, y), plant: false })),
  ];
  const covers = (ki, tg) => {
    const s = { x: keys[ki].cx, y: keys[ki].cy };
    const de = GROWTH.effDist(tg.x, tg.y, s, tg.dk, tg.n, yStretch);
    return tg.plant ? isFinite(GROWTH.arrival(de, 0.5)) : de + MOSS.feather * 1.6 <= MOSS.Rmax;
  };
  const covered = new Array(targets.length).fill(false);
  const mark = ki => targets.forEach((tg, i) => { if (!covered[i] && covers(ki, tg)) covered[i] = true; });
  new Set(word).forEach(mark);

  const picks = [];
  for (;;) {
    let best = -1, gain = 0;
    keys.forEach((_, ki) => {
      if (word.includes(ki) || picks.includes(ki)) return;
      let g = 0;
      targets.forEach((tg, i) => { if (!covered[i] && covers(ki, tg)) g++; });
      if (g > gain) { gain = g; best = ki; }
    });
    if (best < 0) break;
    picks.push(best); mark(best);
  }

  // order the flourish as a nearest-neighbour path from the last typed key
  const tour = [];
  let cur = word[word.length - 1];
  const left = [...picks];
  while (left.length) {
    let bi = 0, bd = Infinity;
    left.forEach((ki, i) => {
      const d = Math.hypot(keys[ki].cx - keys[cur].cx, (keys[ki].cy - keys[cur].cy) * yStretch);
      if (d < bd) { bd = d; bi = i; }
    });
    cur = left.splice(bi, 1)[0];
    tour.push(cur);
  }

  // timing: a human typing rhythm, then a quickening roll
  const base = [];
  let t = 0;
  word.forEach((ki, i) => {
    base.push({ key: ki, t, hold: 0.11 + 0.04 * rnd() });
    t += 0.17 + 0.05 * rnd() + (keys[ki].label === 'H' || keys[ki].label === 'Space' ? 0.07 : 0);
  });
  t += 0.08;
  tour.forEach((ki, i) => {
    base.push({ key: ki, t, hold: 0.1 + 0.03 * rnd() });
    const q = i / Math.max(tour.length - 1, 1);
    t += (0.17 - 0.07 * q) * (0.85 + 0.3 * rnd());
  });

  const simulate = events => {
    const seeds = [], seen = new Set();
    for (const e of events) if (!seen.has(e.key)) { seen.add(e.key); seeds.push({ x: keys[e.key].cx, y: keys[e.key].cy, t: e.t }); }
    const starts = GROWTH.computeStarts(clusters, seeds, yStretch);
    let plantsDone = 0, unreached = 0;
    clusters.forEach((c, i) => { if (!isFinite(starts[i])) unreached++; else plantsDone = Math.max(plantsDone, starts[i] + c.dur); });
    const mossDone = Math.max(...seeds.map(s => s.t)) + MOSS.T;
    return { plantsDone, mossDone, unreached };
  };

  // compress the schedule (never t = 0) until everything has finished growing by DONE_BY
  let scale = 1, events = base, sim = simulate(base);
  while (Math.max(sim.plantsDone, sim.mossDone) > DONE_BY && scale > 0.5) {
    scale *= 0.98;
    events = base.map(e => ({ ...e, t: e.t * scale }));
    sim = simulate(events);
  }
  const r3 = x => Math.round(x * 1000) / 1000;
  return {
    events,
    report: {
      presses: events.length,
      sequence: events.map(e => `${keys[e.key].label}@${r3(e.t)}`).join(' '),
      firstPress: events[0].t,
      lastPress: r3(events[events.length - 1].t),
      plantsDoneAt: r3(sim.plantsDone),
      mossDoneAt: r3(sim.mossDone),
      unreachedClusters: sim.unreached,
      uncoveredTargets: covered.filter(x => !x).length,
      timeScale: r3(scale),
    },
  };
}
