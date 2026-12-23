/**
 * Generative "terrain of your year": contour lines (marching squares) over a
 * height field whose hills are the person's monthly activity. Deterministic
 * per seed, so every chapter of every person gets its own map, and it never
 * changes between visits. Pure functions, no DOM.
 */

/** 32-bit FNV-1a hash of a string. */
export function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Small, fast seeded PRNG (mulberry32). Returns a function giving [0, 1). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fisher–Yates with a seeded PRNG. */
export function seededShuffle<T>(items: readonly T[], seed: number): T[] {
  const r = rng(seed);
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

export interface TopoMap {
  /** viewBox width/height (9:16 box: 100 × 177.78). */
  w: number;
  h: number;
  /** One SVG path `d` per level, lowest first. */
  levels: string[];
  /** Highest point of the map, in viewBox units. */
  summit: { x: number; y: number };
}

/**
 * @param seed      deterministic seed (hash of handle + chapter)
 * @param heights   relative hill heights (e.g. monthly events); empty = gentle noise only
 * @param nLevels   number of contour levels
 */
export function buildTopo(seed: number, heights: number[], nLevels = 11, cols = 30, rows = 54): TopoMap {
  const W = 100;
  const H = (100 * 16) / 9;
  const r = rng(seed);
  const maxH = Math.max(1, ...heights);
  const hills = (heights.length ? heights : [1, 0.6, 0.8]).map((v) => ({
    x: 8 + r() * 84,
    y: 10 + r() * (H - 20),
    a: 0.25 + 0.75 * (v / maxH),
    s: 14 + r() * 16,
  }));
  // Low-frequency value noise on a coarse lattice for a natural, uneven terrain.
  const NX = 6;
  const NY = 10;
  const lattice = Array.from({ length: (NX + 1) * (NY + 1) }, () => r());
  const smooth = (t: number) => t * t * (3 - 2 * t);
  const noise = (x: number, y: number) => {
    const fx = (x / W) * NX;
    const fy = (y / H) * NY;
    const ix = Math.min(NX - 1, Math.floor(fx));
    const iy = Math.min(NY - 1, Math.floor(fy));
    const tx = smooth(fx - ix);
    const ty = smooth(fy - iy);
    const g = (i: number, j: number) => lattice[j * (NX + 1) + i]!;
    const a = g(ix, iy) + (g(ix + 1, iy) - g(ix, iy)) * tx;
    const b = g(ix, iy + 1) + (g(ix + 1, iy + 1) - g(ix, iy + 1)) * tx;
    return a + (b - a) * ty;
  };

  const field: number[] = new Array((cols + 1) * (rows + 1));
  let lo = Infinity;
  let hi = -Infinity;
  let summit = { x: W / 2, y: H / 2 };
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= cols; i++) {
      const x = (i / cols) * W;
      const y = (j / rows) * H;
      let v = noise(x, y) * 0.55;
      for (const k of hills) {
        const d2 = (x - k.x) ** 2 + (y - k.y) ** 2;
        v += k.a * Math.exp(-d2 / (2 * k.s * k.s));
      }
      field[j * (cols + 1) + i] = v;
      if (v < lo) lo = v;
      if (v > hi) {
        hi = v;
        summit = { x, y };
      }
    }
  }

  const P = (i: number, j: number) => ({ x: (i / cols) * W, y: (j / rows) * H });
  const at = (i: number, j: number) => field[j * (cols + 1) + i]!;
  const levels: string[] = [];
  for (let L = 1; L <= nLevels; L++) {
    const t = lo + ((hi - lo) * L) / (nLevels + 1);
    // Edge crossing point, keyed by edge so neighbouring cells share it exactly.
    const pts = new Map<string, { x: number; y: number }>();
    const edge = (i0: number, j0: number, i1: number, j1: number) => {
      const key = `${i0},${j0},${i1},${j1}`;
      let p = pts.get(key);
      if (!p) {
        const a = at(i0, j0);
        const b = at(i1, j1);
        const f = (t - a) / (b - a || 1e-9);
        const A = P(i0, j0);
        const B = P(i1, j1);
        p = { x: +(A.x + (B.x - A.x) * f).toFixed(2), y: +(A.y + (B.y - A.y) * f).toFixed(2) };
        pts.set(key, p);
      }
      return key;
    };
    const segs: Array<[string, string]> = [];
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const c =
          (at(i, j) > t ? 8 : 0) | (at(i + 1, j) > t ? 4 : 0) | (at(i + 1, j + 1) > t ? 2 : 0) | (at(i, j + 1) > t ? 1 : 0);
        if (c === 0 || c === 15) continue;
        const top = () => edge(i, j, i + 1, j);
        const right = () => edge(i + 1, j, i + 1, j + 1);
        const bottom = () => edge(i, j + 1, i + 1, j + 1);
        const left = () => edge(i, j, i, j + 1);
        switch (c) {
          case 1: case 14: segs.push([left(), bottom()]); break;
          case 2: case 13: segs.push([bottom(), right()]); break;
          case 3: case 12: segs.push([left(), right()]); break;
          case 4: case 11: segs.push([top(), right()]); break;
          case 6: case 9: segs.push([top(), bottom()]); break;
          case 7: case 8: segs.push([left(), top()]); break;
          case 5: segs.push([left(), top()], [bottom(), right()]); break;
          case 10: segs.push([left(), bottom()], [top(), right()]); break;
        }
      }
    }
    // Chain segments into polylines so each line can be drawn as one stroke.
    const adj = new Map<string, number[]>();
    segs.forEach(([a, b], k) => {
      (adj.get(a) ?? adj.set(a, []).get(a)!).push(k);
      (adj.get(b) ?? adj.set(b, []).get(b)!).push(k);
    });
    const used = new Uint8Array(segs.length);
    let d = "";
    const walk = (start: number) => {
      used[start] = 1;
      const line = [segs[start]![0], segs[start]![1]];
      for (const forward of [true, false]) {
        for (;;) {
          const end = forward ? line[line.length - 1]! : line[0]!;
          const next = (adj.get(end) ?? []).find((k) => !used[k]);
          if (next === undefined) break;
          used[next] = 1;
          const [a, b] = segs[next]!;
          const other = a === end ? b : a;
          if (forward) line.push(other);
          else line.unshift(other);
        }
      }
      return line;
    };
    for (let k = 0; k < segs.length; k++) {
      if (used[k]) continue;
      const line = walk(k);
      if (line.length < 4) continue; // drop specks
      d += line.map((key, n) => `${n ? "L" : "M"}${pts.get(key)!.x} ${pts.get(key)!.y}`).join("");
      if (line[0] === line[line.length - 1]) d += "Z";
    }
    levels.push(d);
  }
  return { w: W, h: H, levels, summit };
}
