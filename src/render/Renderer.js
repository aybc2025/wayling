import { HATCH_OPEN_TICKS } from '../config/constants.js';
import { COLORS as C } from './palette.js';
import { TerrainLayer } from './terrainLayer.js';
import { Effects } from './effects.js';
import { drawCreature, drawFuse } from './sprites.js';
import { drawBackdrop } from './sky.js';

const rect = (ctx, x, y, w, h) => ctx.fillRect(x, y, w, h);

/** Canvas 2D view of a Sim. Reads state only; never changes the simulation. */
export class Renderer {
  constructor(canvas, sim, camera) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.camera = camera;
    this.effects = new Effects();
    this.dpr = 1;
    this.hover = null;
    this.hoverLabel = '';
    this.vignette = null;
    this.setSim(sim);
  }

  setSim(sim) {
    this.sim = sim;
    sim.terrain.dirty = [];
    this.layer = new TerrainLayer(sim.terrain);
    this.lastEvent = sim.eventSeq;
  }

  resize(cssW, cssH, dpr) {
    this.dpr = dpr;
    this.canvas.width = Math.round(cssW * dpr);
    this.canvas.height = Math.round(cssH * dpr);
    this.vignette = null;
  }

  /** Feed new sim events to the effects layer and return them for audio and haptics. */
  drainEvents() {
    const out = [];
    for (const e of this.sim.events) {
      if (e.n > this.lastEvent) { out.push(e); this.effects.onEvent(e); }
    }
    if (out.length) this.lastEvent = out[out.length - 1].n;
    return out;
  }

  drawVignette(ctx, W, H) {
    if (!this.vignette) {
      const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.hypot(W, H) * 0.62);
      g.addColorStop(0, 'rgba(10,8,7,0)');
      g.addColorStop(1, 'rgba(10,8,7,0.42)');
      this.vignette = g;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = this.vignette;
    ctx.fillRect(0, 0, W, H);
  }

  draw(now) {
    const { ctx, camera: cam, sim, dpr } = this;
    const W = this.canvas.width, H = this.canvas.height;
    const reduced = this.effects.reduced;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const s = cam.scale * dpr;
    drawBackdrop(ctx, W, H, cam, s, now, reduced);
    this.layer.flush();
    this.effects.update();
    const shx = this.effects.shake ? ((sim.t * 7) % 5 - 2) * this.effects.shake * 0.4 : 0;
    const shy = this.effects.shake ? ((sim.t * 11) % 5 - 2) * this.effects.shake * 0.4 : 0;
    const e = Math.round(-cam.x * s + shx * dpr);
    const f = Math.round(cam.offsetY * cam.scale * dpr - cam.y * s + shy * dpr);
    ctx.setTransform(s, 0, 0, s, e, f);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.layer.canvas, 0, 0);
    this.drawHatch(ctx, now);
    this.drawDoor(ctx, now);
    this.drawHazards(ctx, now);
    for (const c of sim.creatures) if (!c.gone) drawCreature(ctx, c, sim.t);
    for (const c of sim.creatures) if (!c.gone) drawFuse(ctx, c);
    this.drawHover(ctx);
    this.effects.draw(ctx);
    this.drawVignette(ctx, W, H);
    if (this.effects.flash > 0) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = `rgba(236,233,225,${this.effects.flash / 12})`;
      ctx.fillRect(0, 0, W, H);
    }
  }

  drawHazards(ctx, now) {
    const reduced = this.effects.reduced;
    for (const h of this.sim.hazards) {
      if (h.kind === 'water') this.drawWater(ctx, h, now, reduced);
      else if (h.kind === 'lava') this.drawLava(ctx, h, now, reduced);
      else if (h.kind === 'trap') this.drawTrap(ctx, h);
    }
  }

  drawWater(ctx, h, now, reduced) {
    const g = ctx.createLinearGradient(0, h.y, 0, h.y + h.h);
    g.addColorStop(0, C.tarn);
    g.addColorStop(1, C.tarnDeep);
    ctx.globalAlpha = 0.86;
    ctx.fillStyle = g;
    rect(ctx, h.x, h.y, h.w, h.h);
    ctx.globalAlpha = 1;
    const ph = reduced ? 0 : now / 260;
    // Wavy lit surface, then a foam fleck now and then.
    for (let x = 0; x < h.w; x++) {
      const wave = Math.round(Math.sin(ph + x * 0.45) * 0.6 + 0.5);
      ctx.fillStyle = C.tarnLight;
      rect(ctx, h.x + x, h.y + wave - 1, 1, 1);
      if (((x * 7 + (reduced ? 0 : Math.floor(ph * 0.7))) & 7) === 0) {
        ctx.fillStyle = C.chalk;
        rect(ctx, h.x + x, h.y + wave - 1, 1, 1);
      }
    }
    // Slow sparkles under the surface.
    ctx.fillStyle = C.tarnLight;
    ctx.globalAlpha = 0.45;
    for (let k = 0; k < Math.floor(h.w / 9); k++) {
      const x = (k * 37 + (reduced ? 0 : Math.floor(now / 380) * 11)) % Math.max(1, h.w);
      const y = 3 + ((k * 13 + (reduced ? 0 : Math.floor(now / 520))) % Math.max(1, h.h - 4));
      if (y < h.h) rect(ctx, h.x + x, h.y + y, 1, 1);
    }
    ctx.globalAlpha = 1;
  }

  drawLava(ctx, h, now, reduced) {
    // Glow over whatever sits just above the surface.
    ctx.globalCompositeOperation = 'lighter';
    const glow = ctx.createLinearGradient(0, h.y - 16, 0, h.y);
    glow.addColorStop(0, 'rgba(255,90,60,0)');
    glow.addColorStop(1, 'rgba(255,110,50,0.32)');
    ctx.fillStyle = glow;
    rect(ctx, h.x - 4, h.y - 16, h.w + 8, 16);
    ctx.globalCompositeOperation = 'source-over';

    const g = ctx.createLinearGradient(0, h.y, 0, h.y + h.h);
    g.addColorStop(0, C.marigold);
    g.addColorStop(0.25, C.ember);
    g.addColorStop(1, C.emberDeep);
    ctx.globalAlpha = 0.97;
    ctx.fillStyle = g;
    rect(ctx, h.x, h.y, h.w, h.h);
    ctx.globalAlpha = 1;

    const ph = reduced ? 0 : now / 420;
    for (let x = 0; x < h.w; x++) {
      const wave = Math.round(Math.sin(ph + x * 0.5) * 0.6 + 0.5);
      ctx.fillStyle = C.marigold;
      rect(ctx, h.x + x, h.y + wave, 1, 1);
    }
    // Dark crust drifting on top and the odd bubble.
    const drift = reduced ? 0 : Math.floor(now / 700);
    ctx.fillStyle = C.emberDeep;
    for (let k = 0; k < Math.floor(h.w / 7); k++) {
      const x = (k * 23 + drift * (1 + (k & 1))) % Math.max(1, h.w - 3);
      rect(ctx, h.x + x, h.y + 2 + (k % 3), 3, 1);
    }
    ctx.fillStyle = C.marigold;
    for (let k = 0; k < Math.floor(h.w / 12); k++) {
      const cycle = reduced ? 0 : Math.floor(now / 260 + k * 5) % 6;
      if (cycle < 2) rect(ctx, h.x + ((k * 31 + 5) % Math.max(1, h.w)), h.y + 1 + cycle, 1, 1);
    }
  }

  drawTrap(ctx, h) {
    const crush = h.cool > 40 ? 1 : h.cool > 0 ? 0.3 : 0;
    // Housing above the pit.
    ctx.fillStyle = C.strata;
    rect(ctx, h.x, h.y - 6, h.w, 4);
    ctx.fillStyle = C.ridge;
    rect(ctx, h.x, h.y - 6, h.w, 1);
    rect(ctx, h.x, h.y - 3, h.w, 1);
    ctx.fillStyle = C.steelLight;
    rect(ctx, h.x + 1, h.y - 5, 1, 1);
    rect(ctx, h.x + h.w - 2, h.y - 5, 1, 1);
    // Plate with hazard stripes and teeth.
    const py = h.y - 3 + Math.round(crush * (h.h + 2));
    ctx.fillStyle = C.steelA;
    rect(ctx, h.x + 1, py, h.w - 2, 5);
    ctx.fillStyle = C.steelLight;
    rect(ctx, h.x + 1, py, h.w - 2, 1);
    for (let x = 1; x < h.w - 1; x++) {
      ctx.fillStyle = ((x + 1) >> 1) & 1 ? C.marigold : C.peat;
      rect(ctx, h.x + x, py + 2, 1, 2);
    }
    ctx.fillStyle = C.steelDark;
    rect(ctx, h.x + 1, py + 4, h.w - 2, 1);
    for (let x = 1; x < h.w - 1; x += 2) rect(ctx, h.x + x, py + 5, 1, 1);
    // Warning glow strip at the floor of the pit.
    ctx.fillStyle = C.ember;
    rect(ctx, h.x, h.y + h.h - 1, h.w, 1);
  }

  drawHatch(ctx, now) {
    const { x, y } = this.sim.def.hatch;
    const open = this.sim.t >= HATCH_OPEN_TICKS ? 1 : Math.min(1, this.sim.t / HATCH_OPEN_TICKS);
    const gap = Math.round(open * 12);
    // Light spilling from the open hatch.
    if (gap > 0) {
      ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createLinearGradient(0, y - 7, 0, y + 12);
      g.addColorStop(0, 'rgba(255,200,110,0.28)');
      g.addColorStop(1, 'rgba(255,200,110,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(x - gap / 2, y - 7); ctx.lineTo(x + gap / 2, y - 7);
      ctx.lineTo(x + gap / 2 + 5, y + 12); ctx.lineTo(x - gap / 2 - 5, y + 12);
      ctx.closePath();
      ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
    }
    // Frame.
    ctx.fillStyle = C.strata;
    rect(ctx, x - 11, y - 14, 22, 8);
    ctx.fillStyle = C.ridge;
    rect(ctx, x - 11, y - 14, 22, 1);
    rect(ctx, x - 11, y - 7, 22, 1);
    ctx.fillStyle = C.bone;
    rect(ctx, x - 11, y - 14, 22, 1);
    ctx.fillStyle = C.peat;
    rect(ctx, x - 11, y - 6, 22, 1);
    // Opening and its sliding doors.
    ctx.fillStyle = C.peat;
    rect(ctx, x - gap / 2, y - 13, gap, 6);
    ctx.fillStyle = C.steelB;
    rect(ctx, x - 6, y - 13, 6 - gap / 2, 6);
    rect(ctx, x + gap / 2, y - 13, 6 - gap / 2, 6);
    ctx.fillStyle = C.steelLight;
    rect(ctx, x - 6, y - 13, 6 - gap / 2, 1);
    rect(ctx, x + gap / 2, y - 13, 6 - gap / 2, 1);
    // Rivets and a little lamp.
    ctx.fillStyle = C.chalk;
    rect(ctx, x - 10, y - 12, 1, 1); rect(ctx, x + 9, y - 12, 1, 1);
    rect(ctx, x - 10, y - 8, 1, 1); rect(ctx, x + 9, y - 8, 1, 1);
    const lamp = this.effects.reduced || ((now / 420) | 0) % 2 === 0;
    ctx.fillStyle = open >= 1 ? C.marigold : lamp ? C.ember : C.strata;
    rect(ctx, x - 1, y - 15, 2, 1);
  }

  drawDoor(ctx, now) {
    const { x, y } = this.sim.def.door;
    const t = this.effects.reduced ? 0 : now / 1000;
    // Warm glow around the exit, pulsing gently.
    ctx.globalCompositeOperation = 'lighter';
    const pulse = 0.2 + 0.06 * Math.sin(t * 2.2);
    const glow = ctx.createRadialGradient(x, y - 9, 2, x, y - 9, 30);
    glow.addColorStop(0, `rgba(255,180,50,${pulse})`);
    glow.addColorStop(1, 'rgba(255,180,50,0)');
    ctx.fillStyle = glow;
    rect(ctx, x - 32, y - 41, 64, 64);
    ctx.globalCompositeOperation = 'source-over';
    // Stone surround.
    ctx.fillStyle = C.strata;
    rect(ctx, x - 9, y - 18, 18, 19);
    ctx.fillStyle = C.marigold;
    rect(ctx, x - 8, y - 17, 16, 18);
    rect(ctx, x - 6, y - 19, 12, 2);
    // Trim highlights and shade.
    ctx.fillStyle = '#ffd877';
    rect(ctx, x - 6, y - 19, 12, 1);
    rect(ctx, x - 8, y - 17, 1, 17);
    ctx.fillStyle = '#c4820c';
    rect(ctx, x + 7, y - 17, 1, 18);
    rect(ctx, x - 8, y, 16, 1);
    // Glowing doorway.
    const gd = ctx.createLinearGradient(0, y - 15, 0, y + 1);
    gd.addColorStop(0, C.peat);
    gd.addColorStop(1, '#8a4f10');
    ctx.fillStyle = gd;
    rect(ctx, x - 6, y - 15, 12, 16);
    rect(ctx, x - 4, y - 17, 8, 2);
    ctx.fillStyle = C.marigold;
    rect(ctx, x - 1, y - 12, 2, 2);
    // Inner light shaft.
    ctx.globalAlpha = 0.3 + 0.1 * Math.sin(t * 3);
    ctx.fillStyle = '#ffd877';
    rect(ctx, x - 3, y - 4, 6, 5);
    ctx.globalAlpha = 1;
    // Torches either side.
    for (const side of [-1, 1]) {
      const tx = x + side * 13;
      ctx.fillStyle = C.ridge;
      rect(ctx, tx, y - 8, 1, 5);
      const fl = this.effects.reduced ? 0 : Math.floor(now / 110 + side * 3) % 3;
      ctx.fillStyle = C.ember;
      rect(ctx, tx - 1, y - 11 - (fl === 1 ? 1 : 0), 3, 3);
      ctx.fillStyle = C.marigold;
      rect(ctx, tx, y - 11 - (fl === 2 ? 1 : 0), 1, 2);
    }
  }

  drawHover(ctx) {
    const c = this.hover;
    if (!c || c.gone) return;
    // Corner brackets rather than a full box, so the creature stays readable.
    ctx.fillStyle = C.chalk;
    const x0 = Math.round(c.x - 6), y0 = Math.round(c.y - 13), x1 = x0 + 11, y1 = y0 + 14;
    for (const [bx, by, dx, dy] of [[x0, y0, 1, 1], [x1, y0, -1, 1], [x0, y1, 1, -1], [x1, y1, -1, -1]]) {
      rect(ctx, dx > 0 ? bx : bx - 2, by, 3, 1);
      rect(ctx, bx, dy > 0 ? by : by - 2, 1, 3);
    }
    if (this.hoverLabel) {
      ctx.font = '7px Assistant, sans-serif';
      ctx.textAlign = 'center';
      const w = ctx.measureText(this.hoverLabel).width + 6;
      ctx.fillStyle = C.peat;
      rect(ctx, Math.round(c.x - w / 2) - 1, c.y - 25, Math.round(w) + 2, 11);
      ctx.fillStyle = C.chalk;
      rect(ctx, Math.round(c.x - w / 2), c.y - 24, Math.round(w), 9);
      ctx.fillStyle = C.peat;
      ctx.fillText(this.hoverLabel, c.x, c.y - 17);
    }
  }
}
