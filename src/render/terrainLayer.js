import { MAT } from '../config/constants.js';
import { COLORS as C } from './palette.js';

function hash(x, y) {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = (h ^ (h >>> 13)) * 1274126177;
  return (h ^ (h >>> 16)) & 255;
}

const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

const DEPTH_MAX = 24;
const SHADE_REACH = 16;
/** Soil colour by distance below the surface: warm at the top, cooler and darker deep down. */
const SOIL = Array.from({ length: DEPTH_MAX + 1 }, (_, d) => {
  const t = d / DEPTH_MAX;
  return t < 0.22 ? mix(C.dirtWarm, C.dirt, t / 0.22) : mix(C.dirt, C.dirtDeep, (t - 0.22) / 0.78);
});

// Soil shade follows distance to open air, so a change repaints this far in every direction.
const MARGIN = DEPTH_MAX + 1;
const INF = 30000;

/** Offscreen bitmap of the terrain. Only changed rectangles are repainted. */
export class TerrainLayer {
  constructor(terrain) {
    this.T = terrain;
    this.canvas = document.createElement('canvas');
    this.canvas.width = terrain.w;
    this.canvas.height = terrain.h;
    this.ctx = this.canvas.getContext('2d');
    this.img = this.ctx.createImageData(terrain.w, terrain.h);
    this.paint(0, 0, terrain.w, terrain.h);
  }

  put(i, rgb, f = 1) {
    const d = this.img.data;
    d[i] = Math.min(255, rgb[0] * f); d[i + 1] = Math.min(255, rgb[1] * f); d[i + 2] = Math.min(255, rgb[2] * f); d[i + 3] = 255;
  }

  clearPx(i) {
    this.img.data[i + 3] = 0;
  }

  /** Soft shadow in empty space under ceilings and ledges. */
  shadePx(i, a) {
    const d = this.img.data;
    d[i] = 14; d[i + 1] = 10; d[i + 2] = 12; d[i + 3] = a;
  }

  /** Chamfer distance (x3) from open air over a window; solid pixels past the window edge count as far away. */
  distanceField(wx0, wy0, ww, wh) {
    const T = this.T, W = T.w, data = T.data;
    if (!this.dt || this.dt.length < ww * wh) this.dt = new Int16Array(ww * wh);
    const dt = this.dt;
    for (let y = 0; y < wh; y++) {
      const row = (wy0 + y) * W + wx0;
      for (let x = 0; x < ww; x++) dt[y * ww + x] = data[row + x] === 0 ? 0 : INF;
    }
    for (let y = 0; y < wh; y++) {
      for (let x = 0; x < ww; x++) {
        const i = y * ww + x;
        let v = dt[i];
        if (v === 0) continue;
        if (x > 0) { v = Math.min(v, dt[i - 1] + 3); if (y > 0) v = Math.min(v, dt[i - ww - 1] + 4); }
        if (y > 0) { v = Math.min(v, dt[i - ww] + 3); if (x < ww - 1) v = Math.min(v, dt[i - ww + 1] + 4); }
        dt[i] = v;
      }
    }
    for (let y = wh - 1; y >= 0; y--) {
      for (let x = ww - 1; x >= 0; x--) {
        const i = y * ww + x;
        let v = dt[i];
        if (v === 0) continue;
        if (x < ww - 1) { v = Math.min(v, dt[i + 1] + 3); if (y < wh - 1) v = Math.min(v, dt[i + ww + 1] + 4); }
        if (y < wh - 1) { v = Math.min(v, dt[i + ww] + 3); if (x > 0) v = Math.min(v, dt[i + ww - 1] + 4); }
        dt[i] = v;
      }
    }
  }

  paint(x0, y0, w, h) {
    const T = this.T;
    const W = T.w, H = T.h, data = T.data;
    const solid = (x, y) => (x < 0 || x >= W ? true : y < 0 || y >= H ? false : data[y * W + x] !== 0);
    const xa = Math.max(0, Math.floor(x0) - MARGIN), ya = Math.max(0, Math.floor(y0) - MARGIN);
    const xb = Math.min(W, Math.ceil(x0 + w) + MARGIN), yb = Math.min(H, Math.ceil(y0 + h) + MARGIN);
    const wx0 = Math.max(0, xa - MARGIN), wy0 = Math.max(0, ya - MARGIN);
    const wx1 = Math.min(W, xb + MARGIN), wy1 = Math.min(H, yb + MARGIN);
    const ww = wx1 - wx0;
    this.distanceField(wx0, wy0, ww, wy1 - wy0);
    this.win = { x: wx0, y: wy0, w: ww };
    for (let y = ya; y < yb; y++) {
      for (let x = xa; x < xb; x++) {
        const i = (y * W + x) * 4;
        const m = data[y * W + x];
        if (m === MAT.AIR) { this.paintAir(i, x, y, solid); continue; }
        if (m === MAT.STEEL) { this.paintSteel(i, x, y, solid); continue; }
        this.paintSoil(i, x, y, m, solid);
      }
    }
    this.ctx.putImageData(this.img, 0, 0, xa, ya, xb - xa, yb - ya);
  }

  paintAir(i, x, y, solid) {
    // Grass blades poking up from the surface, fixed per pixel so they never flicker.
    if (solid(x, y + 1)) {
      const mm = this.T.data[(y + 1) * this.T.w + x];
      if (mm !== MAT.STEEL) {
        const n = hash(x + 91, y);
        if (n < 52) { this.put(i, C.grass); return; }
        if (n < 70) { this.put(i, C.grassLight); return; }
      }
    } else if (solid(x, y + 2) && this.T.data[(y + 2) * this.T.w + x] !== MAT.STEEL && hash(x + 91, y + 1) < 26) {
      this.put(i, C.grassLight);
      return;
    }
    // Ambient shadow beneath anything overhead.
    for (let k = 1; k <= SHADE_REACH; k++) {
      if (solid(x, y - k)) {
        const t = 1 - (k - 1) / SHADE_REACH;
        this.shadePx(i, Math.round(t * t * 150));
        return;
      }
    }
    this.clearPx(i);
  }

  paintSteel(i, x, y, solid) {
    const lx = x & 7, ly = y & 7;
    let col = ((x >> 3) + (y >> 3)) & 1 ? C.steelA : C.steelB;
    if (ly === 0 || lx === 0) col = C.steelLight;
    else if (ly === 7 || lx === 7) col = C.steelDark;
    else if (lx === 3 && ly === 3) col = C.steelLight;
    else if (lx === 4 && ly === 4) col = C.steelDark;
    if (!solid(x, y - 1)) col = C.steelLight;
    else if (!solid(x, y + 1) || !solid(x + 1, y)) col = C.steelDark;
    this.put(i, col);
  }

  paintSoil(i, x, y, m, solid) {
    const n = hash(x, y);
    // Distance to the nearest open air in any direction (the field is x3).
    const wn = this.win;
    const d = Math.min(DEPTH_MAX, Math.floor(this.dt[(y - wn.y) * wn.w + (x - wn.x)] / 3));
    let col = SOIL[d];
    let f = n < 40 ? 0.86 : n > 225 ? 1.1 : 1;

    // Embedded pebbles in 2x2 clumps.
    if (d > 3 && hash((x >> 1) + 500, (y >> 1) + 700) > 250) {
      const a = x & 1, b = y & 1;
      col = a === 0 && b === 0 ? C.rockLight : a && b ? C.rockDark : C.rock;
      f = 1;
    } else if ((y + ((x >> 4) % 3)) % 10 === 0 && n < 170) {
      f *= 0.9; // faint strata
    }

    if (m === MAT.OWR || m === MAT.OWL) {
      const r = Math.abs((y & 7) - 3);
      const v = m === MAT.OWR ? x + r : x - r;
      if ((((v % 8) + 8) % 8) === 0) { col = C.arrow; f = 1; }
    }

    const up = solid(x, y - 1);
    if (!up) {
      col = n < 70 ? C.grassLight : C.grass; f = 1;
    } else if (!solid(x, y - 2)) {
      col = C.grassDark; f = 1;
    } else if (!solid(x, y - 3) && n < 90) {
      col = C.grassDeep; f = 1;
    } else if (!solid(x, y + 1)) {
      col = C.edge; f = 1;            // underside
    } else if (!solid(x + 1, y)) {
      col = C.edge; f = 1;            // shaded right face
    } else if (!solid(x - 1, y)) {
      col = n > 80 ? C.edgeLight : SOIL[Math.min(d, 6)]; f = n > 80 ? 1 : 1.12; // lit left face
    } else if (!solid(x, y + 2) || !solid(x + 2, y)) {
      f *= 0.78;                      // inner shadow
    }
    this.put(i, col, f);
  }

  flush() {
    const list = this.T.dirty;
    if (!list || list.length === 0) return;
    for (const r of list) this.paint(r.x, r.y, r.w, r.h);
    list.length = 0;
  }
}
