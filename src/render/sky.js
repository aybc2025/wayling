import { COLORS as C } from './palette.js';

// Everything here is drawn in screen space behind the terrain. Ridges are pre-rendered at
// logical-pixel resolution and scaled up without smoothing so they match the pixel art.

const TILE_W = 320;
const TILE_H = 72;

const LAYERS = [
  { color: '#2b3e53', light: '#3a5068', base: 0.70, amp: 24, k: [2, 5, 9], ph: [0.4, 1.9, 4.1], px: 0.06, py: 0.10 },
  { color: '#223244', light: '#2f4358', base: 0.80, amp: 28, k: [3, 7, 13], ph: [2.2, 0.7, 3.3], px: 0.14, py: 0.20 },
  { color: '#1a2735', light: '#243548', base: 0.90, amp: 26, k: [4, 6, 11], ph: [5.0, 2.6, 1.1], px: 0.28, py: 0.35 }
];

let tiles = null;
let moon = null;

function makeTile(L) {
  const c = document.createElement('canvas');
  c.width = TILE_W; c.height = TILE_H;
  const g = c.getContext('2d');
  for (let x = 0; x < TILE_W; x++) {
    const a = (x / TILE_W) * Math.PI * 2;
    const v = Math.sin(a * L.k[0] + L.ph[0]) * 0.55 + Math.sin(a * L.k[1] + L.ph[1]) * 0.3 + Math.sin(a * L.k[2] + L.ph[2]) * 0.15;
    const top = Math.round(TILE_H - 8 - (v * 0.5 + 0.5) * Math.min(L.amp, TILE_H - 10));
    g.fillStyle = L.color;
    g.fillRect(x, top, 1, TILE_H - top);
    g.fillStyle = L.light;
    g.fillRect(x, top, 1, 1);
  }
  return c;
}

function makeMoon() {
  const R = 9;
  const c = document.createElement('canvas');
  c.width = c.height = R * 2 + 1;
  const g = c.getContext('2d');
  for (let y = -R; y <= R; y++) {
    for (let x = -R; x <= R; x++) {
      if (x * x + y * y > R * R) continue;
      // Crescent: carve a second disc out of the lit one.
      const dx = x - 4, dy = y + 1;
      if (dx * dx + dy * dy < (R - 1) * (R - 1)) { g.fillStyle = 'rgba(0,0,0,0)'; continue; }
      g.fillStyle = (x + y) & 1 ? '#efe6cf' : '#f6eed9';
      g.fillRect(x + R, y + R, 1, 1);
    }
  }
  return c;
}

// Fixed star field (x, y in 0..1, size, phase).
const STARS = Array.from({ length: 70 }, (_, i) => {
  const r = (n) => { const s = Math.sin(i * 12.9898 + n * 78.233) * 43758.5453; return s - Math.floor(s); };
  return { x: r(1), y: r(2) * 0.62, big: r(3) > 0.82, ph: r(4) * 6.28, sp: 0.6 + r(5) * 1.4 };
});

const MOTES = Array.from({ length: 26 }, (_, i) => {
  const r = (n) => { const s = Math.sin(i * 39.346 + n * 11.135) * 24634.6345; return s - Math.floor(s); };
  return { x: r(1), y: r(2), sp: 0.4 + r(3), ph: r(4) * 6.28, warm: r(5) > 0.5 };
});

export function drawBackdrop(ctx, W, H, cam, s, now, reduced) {
  // Base gradient with a faint warm horizon.
  const key = `${W}x${H}`;
  if (!drawBackdrop.grad || drawBackdrop.key !== key) {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, C.skyTop);
    g.addColorStop(0.5, C.skyMid);
    g.addColorStop(0.88, C.skyBottom);
    g.addColorStop(1, '#5b4c43');
    drawBackdrop.grad = g;
    drawBackdrop.key = key;
  }
  ctx.fillStyle = drawBackdrop.grad;
  ctx.fillRect(0, 0, W, H);

  const px = Math.max(1, Math.round(s));
  const t = reduced ? 0 : now / 1000;

  // Stars, drifting a hair with the camera.
  const sx = -cam.x * s * 0.02;
  for (const st of STARS) {
    const a = reduced ? 0.7 : 0.35 + 0.55 * (0.5 + 0.5 * Math.sin(t * st.sp + st.ph));
    ctx.globalAlpha = a;
    ctx.fillStyle = C.chalk;
    const x = Math.round((((st.x * W + sx) % W) + W) % W / px) * px;
    const y = Math.round(st.y * H / px) * px;
    ctx.fillRect(x, y, st.big ? px * 2 : px, px);
    if (st.big) ctx.fillRect(x + px / 2 | 0, y - px, px, px * 3);
  }
  ctx.globalAlpha = 1;

  // Moon with a soft halo.
  if (!moon) moon = makeMoon();
  const mx = Math.round(W * 0.8 - cam.x * s * 0.03), my = Math.round(H * 0.16);
  const halo = ctx.createRadialGradient(mx, my, 0, mx, my, s * 26);
  halo.addColorStop(0, 'rgba(240,232,205,0.16)');
  halo.addColorStop(1, 'rgba(240,232,205,0)');
  ctx.fillStyle = halo;
  ctx.fillRect(mx - s * 26, my - s * 26, s * 52, s * 52);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(moon, mx - moon.width * s / 2, my - moon.height * s / 2, moon.width * s, moon.height * s);

  // Ridges, far to near.
  if (!tiles) tiles = LAYERS.map(makeTile);
  const tw = TILE_W * s;
  LAYERS.forEach((L, i) => {
    const ox = -((cam.x * L.px * s) % tw);
    const yb = Math.round((cam.offsetY + L.base * cam.lh - cam.y * L.py) * s);
    const top = yb - TILE_H * s;
    for (let x = ox - tw; x < W; x += tw) ctx.drawImage(tiles[i], Math.round(x), Math.round(top), Math.ceil(tw) + 1, Math.round(TILE_H * s));
    ctx.fillStyle = L.color;
    ctx.fillRect(0, yb, W, H - yb);
  });

  // Drifting motes, behind the terrain so the ground hides them.
  for (const m of MOTES) {
    const wob = reduced ? 0 : Math.sin(t * m.sp + m.ph);
    const tw2 = reduced ? 0.6 : 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * m.sp * 2 + m.ph));
    const x = Math.round((((m.x * W + wob * 18 * s * 0.5 + t * 3 * m.sp * s * 0.3) % W) + W) % W / px) * px;
    const y = Math.round((((m.y * H - t * 2 * m.sp * s * 0.25) % H) + H) % H / px) * px;
    ctx.globalAlpha = tw2 * 0.7;
    ctx.fillStyle = m.warm ? C.marigold : C.tarnLight;
    ctx.fillRect(x, y, px, px);
  }
  ctx.globalAlpha = 1;
}
