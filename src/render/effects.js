import { COLORS as C } from './palette.js';

const N = 360;
const SMOKE = ['rgb(74,62,56)', 'rgb(96,82,72)', 'rgb(58,48,44)'];
const DIRT = ['rgb(154,98,56)', 'rgb(127,79,44)', 'rgb(172,114,68)'];

/** Recycled particle pool plus camera shake, shockwave rings and a reduced-motion flash. */
export class Effects {
  constructor() {
    this.x = new Float32Array(N); this.y = new Float32Array(N);
    this.vx = new Float32Array(N); this.vy = new Float32Array(N);
    this.g = new Float32Array(N); this.size = new Uint8Array(N);
    this.life = new Int16Array(N); this.max = new Int16Array(N);
    this.col = new Array(N).fill(C.chalk);
    this.next = 0;
    this.shake = 0;
    this.flash = 0;
    this.rings = [];
    this.reduced = false;
    this.seed = 12345;
  }

  rnd() {
    this.seed = (this.seed * 1664525 + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  spawn(x, y, vx, vy, life, color, size = 1, grav = 0.08) {
    const i = this.next;
    this.next = (this.next + 1) % N;
    this.x[i] = x; this.y[i] = y; this.vx[i] = vx; this.vy[i] = vy;
    this.life[i] = life; this.max[i] = life; this.col[i] = color;
    this.size[i] = size; this.g[i] = grav;
  }

  burst(x, y, n, colors, speed = 1.6, life = 24, up = 0, size = 1) {
    if (this.reduced) n = Math.ceil(n / 6);
    for (let k = 0; k < n; k++) {
      const a = this.rnd() * Math.PI * 2, s = (0.3 + this.rnd()) * speed;
      const big = size > 1 && this.rnd() > 0.6 ? size : 1;
      this.spawn(x, y, Math.cos(a) * s, Math.sin(a) * s - up, life - (this.rnd() * 8) | 0, colors[k % colors.length], big);
    }
  }

  /** Slow rising puffs that fade out. */
  smoke(x, y, n, life = 40) {
    if (this.reduced) return;
    for (let k = 0; k < n; k++) {
      const a = this.rnd() * Math.PI * 2, s = this.rnd() * 0.5;
      this.spawn(x + Math.cos(a) * 3, y + Math.sin(a) * 3, Math.cos(a) * s, -0.25 - this.rnd() * 0.35, life - (this.rnd() * 12) | 0, SMOKE[k % 3], 2, -0.004);
    }
  }

  /** Map one sim event to visuals. Never touches the sim. */
  onEvent(e) {
    const dirt = [...DIRT, C.chalk];
    switch (e.kind) {
      case 'explode':
        this.burst(e.x, e.y, 44, [C.ember, C.marigold, C.marigold, ...dirt], 2.6, 32, 0.2, 2);
        this.burst(e.x, e.y, 12, [C.chalk, C.boneLight], 3.2, 10);
        this.smoke(e.x, e.y, 10, 46);
        if (!this.reduced) this.rings.push({ x: e.x, y: e.y, t: 0 });
        this.shake = this.reduced ? 0 : 6;
        this.flash = this.reduced ? 6 : 0;
        break;
      case 'splat': this.burst(e.x, e.y - 2, 9, [C.bone, C.chalk, C.boneShade], 1.2, 16, 0.4); break;
      case 'drown': this.burst(e.x, e.y - 2, 14, [C.tarn, C.tarnLight, C.chalk], 1.3, 24, 1.5); break;
      case 'burn': this.burst(e.x, e.y - 4, 12, [C.ember, C.marigold], 1.2, 22, 1.2); this.smoke(e.x, e.y - 6, 3, 30); break;
      case 'clink': this.burst(e.x, e.y, 6, [C.chalk, C.marigold, C.steelLight], 1.7, 10); break;
      case 'bash': this.burst(e.x, e.y, 3, dirt, 0.9, 14, 0, 2); break;
      case 'exit': this.burst(e.x, e.y - 8, 9, [C.marigold, C.chalk, '#ffd877'], 1, 26, 0.9); break;
      case 'hatch': this.burst(e.x, e.y - 8, 10, dirt, 0.8, 14); break;
      case 'trap': this.shake = this.reduced ? 0 : 3; this.burst(e.x, e.y, 6, [C.steelLight, C.chalk], 1.4, 10); break;
      default: break;
    }
  }

  update() {
    for (let i = 0; i < N; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i]--;
      this.x[i] += this.vx[i]; this.y[i] += this.vy[i];
      this.vy[i] += this.g[i];
    }
    for (const ring of this.rings) ring.t++;
    this.rings = this.rings.filter((ring) => ring.t < 14);
    this.shake *= 0.82;
    if (this.shake < 0.2) this.shake = 0;
    if (this.flash > 0) this.flash--;
  }

  draw(ctx) {
    for (const ring of this.rings) {
      const k = ring.t / 14;
      ctx.globalAlpha = 0.7 * (1 - k);
      ctx.strokeStyle = C.chalk;
      ctx.lineWidth = 1.5 * (1 - k) + 0.5;
      ctx.beginPath();
      ctx.arc(ring.x, ring.y, 3 + k * 26, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (let i = 0; i < N; i++) {
      if (this.life[i] <= 0) continue;
      ctx.globalAlpha = Math.min(1, this.life[i] / (this.max[i] * 0.5));
      ctx.fillStyle = this.col[i];
      const s = this.size[i];
      ctx.fillRect(Math.round(this.x[i]), Math.round(this.y[i]), s, s);
    }
    ctx.globalAlpha = 1;
  }
}
