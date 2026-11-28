import { CelebrateVariant, PlayerSpec, SkinToneId, TeamSpec } from '../types';

const SKIN_TONES: Record<SkinToneId, { base: string; shade: string; highlight: string }> = {
  fair:  { base: '#f5caa4', shade: '#ce8f64', highlight: '#ffebd6' },
  olive: { base: '#e2b289', shade: '#b37a51', highlight: '#fae0c2' },
  tan:   { base: '#c48653', shade: '#8d512c', highlight: '#e2a673' },
  brown: { base: '#8d552c', shade: '#5e3117', highlight: '#b07144' },
  dark:  { base: '#5b341c', shade: '#371b0e', highlight: '#7a4b2d' }
};

export interface SpriteOpts {
  dirX: number;
  frame: number;
  action: 'idle' | 'run' | 'kick' | 'tackle' | 'dive' | 'celebrate' | 'volley';
  diveDir?: number;
  shadow?: boolean;
  isReferee?: boolean;
  animTime?: number;
  celebrateVariant?: CelebrateVariant;
}

interface ColorRamp {
  highlight: string;
  base: string;
  shadow: string;
  deep: string;
}

const rampCache = new Map<string, ColorRamp>();

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16)
    ];
  }
  const num = parseInt(clean.slice(0, 6), 16);
  if (Number.isNaN(num)) return [180, 180, 180];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
  );
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      default:
        h = (rn - gn) / d + 4;
        break;
    }
    h /= 6;
  }
  return [h * 360, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hn = (((h % 360) + 360) % 360) / 360;
  if (s === 0) {
    const v = Math.round(l * 255);
    return [v, v, v];
  }
  const hue2rgb = (p: number, q: number, t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [
    Math.round(hue2rgb(p, q, hn + 1 / 3) * 255),
    Math.round(hue2rgb(p, q, hn) * 255),
    Math.round(hue2rgb(p, q, hn - 1 / 3) * 255)
  ];
}

// True-color Pixel Art 3-Tone Ramp Generator (preserves pure black, white, and red without purple/indigo tinting)
export function buildColorRamp(hex: string): ColorRamp {
  const cached = rampCache.get(hex);
  if (cached) return cached;

  const [r, g, b] = hexToRgb(hex);
  const [h, s, l] = rgbToHsl(r, g, b);

  // Neutral / grayscale / pure black / pure white stay true neutral without blue/purple hue shifts
  if (s < 0.12) {
    const baseL = l < 0.08 ? 0.08 : l;
    const baseRgb = l < 0.08 ? hslToRgb(0, 0, baseL) : [r, g, b];
    const hiRgb = hslToRgb(0, 0, Math.min(0.96, baseL + 0.12));
    const shRgb = hslToRgb(0, 0, Math.max(0.03, baseL - 0.12));
    const dpRgb = hslToRgb(0, 0, Math.max(0.02, baseL - 0.2));
    const ramp: ColorRamp = {
      highlight: rgbToHex(hiRgb[0], hiRgb[1], hiRgb[2]),
      base: rgbToHex(baseRgb[0], baseRgb[1], baseRgb[2]),
      shadow: rgbToHex(shRgb[0], shRgb[1], shRgb[2]),
      deep: rgbToHex(dpRgb[0], dpRgb[1], dpRgb[2])
    };
    rampCache.set(hex, ramp);
    return ramp;
  }

  // Keep reds deep crimson/scarlet in shadows instead of shifting toward purple/magenta
  const isRedBand = h >= 330 || h <= 25;
  const hiHue = isRedBand ? (h > 330 ? 356 : h) : h;
  const shHue = isRedBand ? (h >= 335 || h <= 15 ? 354 : h) : h;

  const hiRgb = hslToRgb(hiHue, Math.min(1, s * 0.96), Math.min(0.92, l + 0.12));
  const shRgb = hslToRgb(shHue, Math.min(1, s * 1.02), Math.max(0.1, l - 0.14));
  const dpRgb = hslToRgb(shHue, Math.min(1, s * 1.05), Math.max(0.06, l - 0.24));

  const ramp: ColorRamp = {
    highlight: rgbToHex(hiRgb[0], hiRgb[1], hiRgb[2]),
    base: rgbToHex(r, g, b),
    shadow: rgbToHex(shRgb[0], shRgb[1], shRgb[2]),
    deep: rgbToHex(dpRgb[0], dpRgb[1], dpRgb[2])
  };
  rampCache.set(hex, ramp);
  return ramp;
}

class PixelGrid {
  readonly w: number;
  readonly h: number;
  readonly cells: (string | null)[];

  constructor(w: number, h: number) {
    this.w = w;
    this.h = h;
    this.cells = new Array(w * h).fill(null);
  }

  set(x: number, y: number, color: string) {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || iy < 0 || ix >= this.w || iy >= this.h) return;
    this.cells[iy * this.w + ix] = color;
  }

  get(x: number, y: number): string | null {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return null;
    return this.cells[y * this.w + x];
  }

  rect(x: number, y: number, w: number, h: number, color: string) {
    const x0 = Math.round(x);
    const y0 = Math.round(y);
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        this.set(x0 + dx, y0 + dy, color);
      }
    }
  }

  line(x0: number, y0: number, x1: number, y1: number, color: string, thickness = 1) {
    let ix0 = Math.round(x0);
    let iy0 = Math.round(y0);
    const ix1 = Math.round(x1);
    const iy1 = Math.round(y1);
    const dx = Math.abs(ix1 - ix0);
    const dy = Math.abs(iy1 - iy0);
    const sx = ix0 < ix1 ? 1 : -1;
    const sy = iy0 < iy1 ? 1 : -1;
    let err = dx - dy;

    while (true) {
      if (thickness <= 1) {
        this.set(ix0, iy0, color);
      } else {
        this.rect(ix0, iy0, thickness, thickness, color);
      }
      if (ix0 === ix1 && iy0 === iy1) break;
      const e2 = 2 * err;
      if (e2 > -dy) {
        err -= dy;
        ix0 += sx;
      }
      if (e2 < dx) {
        err += dx;
        iy0 += sy;
      }
    }
  }

  addOutline(outlineColor = '#0e1522') {
    const toOutline: number[] = [];
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        if (this.cells[y * this.w + x] !== null) continue;
        if (
          this.get(x - 1, y) !== null ||
          this.get(x + 1, y) !== null ||
          this.get(x, y - 1) !== null ||
          this.get(x, y + 1) !== null
        ) {
          toOutline.push(y * this.w + x);
        }
      }
    }
    for (const idx of toOutline) {
      this.cells[idx] = outlineColor;
    }
  }

  renderToCanvas(target: HTMLCanvasElement) {
    target.width = this.w;
    target.height = this.h;
    const tctx = target.getContext('2d');
    if (!tctx) return;
    tctx.clearRect(0, 0, this.w, this.h);
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        const col = this.cells[y * this.w + x];
        if (col) {
          tctx.fillStyle = col;
          tctx.fillRect(x, y, 1, 1);
        }
      }
    }
  }
}

let sharedSpriteBuf: HTMLCanvasElement | null = null;
function getSpriteBuf(): HTMLCanvasElement {
  if (!sharedSpriteBuf) {
    sharedSpriteBuf = document.createElement('canvas');
  }
  return sharedSpriteBuf;
}

const playerFrameCache = new Map<string, HTMLCanvasElement>();
const MAX_FRAME_CACHE = 1800;

export function drawKitSwatch(canvas: HTMLCanvasElement, team: TeamSpec, useAway: boolean) {
  drawMiniJerseyIcon(canvas, team, useAway);
}

// Crisp 16-Bit Pixel-Art Club Crest & National Flag Renderer
export function drawClubCrest(canvas: HTMLCanvasElement, team: TeamSpec) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  ctx.imageSmoothingEnabled = false;

  const g = new PixelGrid(24, 24);
  const k = team.kit;
  const c1 = team.crest?.primary || k.c1;
  const c2 = team.crest?.secondary || k.c2;
  const c3 = team.crest?.accent || k.c3 || '#f8fafc';

  if (team.leagueId === 'selecoes') {
    for (let y = 2; y < 22; y++) {
      for (let x = 2; x < 22; x++) {
        const dx = x - 11.5;
        const dy = y - 11.5;
        if (dx * dx + dy * dy > 88) continue;
        let col = c1;
        if (team.id === 'sel_brasil') {
          col = '#15803d';
          if (Math.abs(dx) * 0.75 + Math.abs(dy) < 7.2) col = '#facc15';
          if (dx * dx + dy * dy < 15) col = '#1e3a8a';
          if (Math.abs(dy - dx * 0.15) < 0.8 && dx * dx + dy * dy < 13) col = '#f8fafc';
        } else if (team.id === 'sel_argentina') {
          col = y >= 9 && y <= 14 ? '#f8fafc' : '#38bdf8';
          if (dx * dx + dy * dy < 5) col = '#eab308';
        } else if (team.id === 'sel_franca') {
          col = x < 9 ? '#1d4ed8' : x < 15 ? '#f8fafc' : '#dc2626';
        } else if (team.id === 'sel_espanha') {
          col = y >= 8 && y <= 15 ? '#facc15' : '#dc2626';
          if (x >= 7 && x <= 9 && y >= 10 && y <= 13) col = '#991b1b';
        } else if (team.id === 'sel_inglaterra') {
          col = Math.abs(dx) < 1.8 || Math.abs(dy) < 1.8 ? '#dc2626' : '#f8fafc';
        } else if (team.id === 'sel_alemanha') {
          col = y < 9 ? '#111827' : y < 15 ? '#dc2626' : '#facc15';
        } else if (team.id === 'sel_portugal') {
          col = x < 10 ? '#15803d' : '#b91c1c';
          if ((x - 10) * (x - 10) + dy * dy < 7) col = '#facc15';
        } else {
          col = y < 12 ? c1 : y < 17 ? c2 : c3;
        }
        // Subtle pixel top-left highlight & bottom-right bevel
        const ramp = buildColorRamp(col);
        if (dx + dy < -5) col = ramp.highlight;
        else if (dx + dy > 6) col = ramp.shadow;
        g.set(x, y, col);
      }
    }
    g.addOutline('#e2e8f0');
    const buf = getSpriteBuf();
    g.renderToCanvas(buf);
    ctx.drawImage(buf, 0, 0, w, h);
    return;
  }

  // Pixel Shield Shape with 16-bit bevel shading
  for (let y = 3; y < 21; y++) {
    const halfW = y < 13 ? 8 : Math.max(1, Math.round(8 - (y - 13) * 0.95));
    for (let x = 12 - halfW; x < 12 + halfW; x++) {
      let col = c1;
      if (team.id === 'flamengo') {
        col = y % 4 < 2 ? '#d91e2a' : '#141414';
        if (x < 12 && y < 11) col = '#141414';
        if (x >= 7 && x <= 10 && y >= 5 && y <= 8 && (x + y) % 2 === 0) col = '#f8fafc';
      } else if (team.id === 'palmeiras') {
        col = '#0e6b38';
        if (x === 12 - halfW || x === 12 + halfW - 1 || y === 3) col = '#f8fafc';
        if ((x - 11.5) * (x - 11.5) + (y - 11) * (y - 11) < 11) col = '#f8fafc';
        if (x >= 10 && x <= 12 && y >= 9 && y <= 13 && (x === 10 || y === 9 || y === 11)) col = '#0e6b38';
      } else if (team.id === 'botafogo') {
        col = x % 4 < 2 ? '#141414' : '#f8fafc';
        if ((x - 11.5) * (x - 11.5) + (y - 9.5) * (y - 9.5) < 9) col = '#111827';
        if (x === 11 && y >= 8 && y <= 11) col = '#ffffff';
        if (y === 9 && x >= 10 && x <= 13) col = '#ffffff';
      } else if (team.id === 'saopaulo') {
        col = '#f8fafc';
        if (y >= 4 && y <= 8) col = '#141414';
        if (y >= 10 && x < 11) col = '#dc2626';
        if (y >= 10 && x > 12) col = '#141414';
      } else if (team.id === 'fluminense') {
        col = y < 10 ? '#7c1d34' : y > 12 ? '#006847' : '#f8fafc';
      } else if (team.id === 'cruzeiro') {
        col = '#f8fafc';
        if ((x - 11.5) * (x - 11.5) + (y - 11) * (y - 11) < 22) col = '#1d4ed8';
        if ((x === 11 && y === 8) || (x === 9 && y === 11) || (x === 14 && y === 11) || (x === 11 && y === 14)) {
          col = '#ffffff';
        }
      } else if (team.id === 'atleticomg') {
        col = y < 8 ? '#111111' : x % 3 === 0 ? '#f8fafc' : '#111111';
      } else if (k.pattern === 'hoops' || team.crest?.pattern === 'shield_hoops') {
        col = y % 4 < 2 ? c1 : c2;
      } else if (k.pattern === 'stripes_v' || team.crest?.pattern === 'shield_stripes') {
        col = x % 4 < 2 ? c1 : c2;
      } else if (k.pattern === 'sash') {
        col = Math.abs((x - 11.5) - (y - 11)) <= 1.6 ? c2 : c1;
      } else if (k.pattern === 'chest_band') {
        col = y >= 9 && y <= 12 ? c2 : y === 13 ? c3 : c1;
      } else {
        if ((x - 11.5) * (x - 11.5) + (y - 11) * (y - 11) < 12) col = c2;
      }

      const ramp = buildColorRamp(col);
      if (y === 3 || x === 12 - halfW) col = ramp.highlight;
      else if (x === 12 + halfW - 1 || y >= 18) col = ramp.shadow;
      g.set(x, y, col);
    }
  }
  // Top championship star
  g.set(11, 1, '#fef08a');
  g.set(12, 1, '#facc15');
  g.addOutline('#0e1522');

  const buf = getSpriteBuf();
  g.renderToCanvas(buf);
  ctx.drawImage(buf, 0, 0, w, h);
}

// Crisp 16-Bit Pixel-Art Mini Jersey & Shorts Icon with 3-Tone Shading
export function drawMiniJerseyIcon(canvas: HTMLCanvasElement, team: TeamSpec, useAway: boolean) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  ctx.imageSmoothingEnabled = false;

  const g = new PixelGrid(18, 18);
  const k = team.kit;
  const c1 = useAway ? k.awayC1 : k.c1;
  const c2 = useAway ? k.awayC2 : k.c2;
  const c3 = k.c3 || c2;
  const sh = useAway ? k.awayShorts : k.shorts;
  const shRamp = buildColorRamp(sh);

  // Sleeves with top-left highlight & bottom-right shadow
  const c1Ramp = buildColorRamp(c1);
  g.rect(2, 4, 3, 1, c1Ramp.highlight);
  g.rect(2, 5, 3, 2, c1Ramp.base);
  g.rect(2, 7, 3, 1, c1Ramp.shadow);

  g.rect(13, 4, 3, 1, c1Ramp.base);
  g.rect(13, 5, 3, 3, c1Ramp.shadow);

  for (let y = 3; y <= 11; y++) {
    for (let x = 5; x <= 12; x++) {
      let col = c1;
      if (!useAway) {
        if (k.pattern === 'hoops') {
          if (y === 5 || y === 6 || y === 9 || y === 10) col = c2;
        } else if (k.pattern === 'stripes_v') {
          if (x === 6 || x === 7 || x === 10 || x === 11) col = c2;
        } else if (k.pattern === 'tricolor_v') {
          if (x === 6 || x === 11) col = c3;
          if (x === 8 || x === 9) col = c2;
        } else if (k.pattern === 'chest_band') {
          if (y === 6 || y === 7) col = c2;
          if (y === 8) col = c3;
        } else if (k.pattern === 'sash') {
          if (Math.abs((x - 5) - (y - 3)) <= 1) col = c2;
        } else if (y === 3) {
          col = c2;
        }
      } else if (y === 6 || y === 7) {
        col = c2;
      }
      const r = buildColorRamp(col);
      if (x <= 6 && y <= 5) col = r.highlight;
      else if (x >= 11 || y === 11) col = r.shadow;
      else col = r.base;
      g.set(x, y, col);
    }
  }
  // Collar V
  g.rect(8, 3, 2, 1, c2);
  g.set(8, 4, buildColorRamp(c2).shadow);

  // Shaded Shorts
  g.rect(5, 12, 3, 3, shRamp.base);
  g.rect(5, 12, 2, 1, shRamp.highlight);
  g.rect(5, 15, 3, 1, shRamp.shadow);
  g.rect(10, 12, 3, 4, shRamp.shadow);
  g.rect(10, 12, 2, 2, shRamp.base);
  g.rect(8, 12, 2, 2, shRamp.shadow);

  g.addOutline('#0e1522');
  const buf = getSpriteBuf();
  g.renderToCanvas(buf);
  ctx.drawImage(buf, 0, 0, w, h);
}

// Crisp 14x14 16-Bit Telstar Pixel Soccer Ball with Spherical Specular & Rotating Pentagons
export function drawSoccerBallHD(
  ctx: CanvasRenderingContext2D,
  bx: number,
  by: number,
  radius: number,
  spin: number
) {
  const size = Math.max(10, Math.round(radius * 2.2));
  const g = new PixelGrid(14, 14);
  const cx = 6.5;
  const cy = 6.5;

  for (let y = 1; y < 13; y++) {
    for (let x = 1; x < 13; x++) {
      const dx = x - cx;
      const dy = y - cy;
      if (dx * dx + dy * dy <= 28) {
        const distSpec = Math.hypot(dx + 1.8, dy + 1.8);
        const lit = distSpec < 2.6;
        const mid = dx + dy < 2.2;
        const rim = dx + dy > 4.2;
        g.set(x, y, lit ? '#ffffff' : mid ? '#e2e8f0' : rim ? '#64748b' : '#94a3b8');
      }
    }
  }

  // Rotating dark pentagon pixel patches
  const p1x = Math.round(cx + Math.cos(spin) * 1.6);
  const p1y = Math.round(cy + Math.sin(spin) * 1.6);
  const p2x = Math.round(cx + Math.cos(spin + 2.15) * 3.6);
  const p2y = Math.round(cy + Math.sin(spin + 2.15) * 3.6);
  const p3x = Math.round(cx + Math.cos(spin + 4.3) * 3.6);
  const p3y = Math.round(cy + Math.sin(spin + 4.3) * 3.6);

  [
    [p1x, p1y],
    [p2x, p2y],
    [p3x, p3y]
  ].forEach(([px, py], idx) => {
    for (let oy = 0; oy <= 1; oy++) {
      for (let ox = 0; ox <= 1; ox++) {
        const tx = px + ox;
        const ty = py + oy;
        if (g.get(tx, ty) !== null) {
          g.set(tx, ty, idx === 0 && ox === 0 && oy === 0 ? '#334155' : '#0f172a');
        }
      }
    }
  });

  g.addOutline('#0e1522');
  const buf = getSpriteBuf();
  g.renderToCanvas(buf);
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(buf, Math.round(bx - size / 2), Math.round(by - size / 2), size, size);
  ctx.restore();
}

function paintPixelHair(
  g: PixelGrid,
  hx: number,
  hy: number,
  player: PlayerSpec,
  dir: number
) {
  const hairRamp = buildColorRamp(player.hairColor);
  const hc = hairRamp.base;
  const hh = hairRamp.highlight;
  const hs = hairRamp.shadow;

  switch (player.hair) {
    case 'platinum_fade':
    case 'silver_fade': {
      g.rect(hx - 4, hy - 5, 8, 2, hc);
      g.rect(hx - 3, hy - 6, 5, 1, '#ffffff');
      g.rect(hx + 2, hy - 6, 1, 1, hh);
      g.set(hx - 4, hy - 3, hs);
      g.set(hx + 3, hy - 3, hs);
      break;
    }
    case 'platinum_curly':
    case 'curly_afro':
    case 'curly_tips': {
      g.rect(hx - 5, hy - 5, 10, 3, hc);
      g.rect(hx - 4, hy - 7, 7, 2, player.hair === 'curly_tips' ? '#fde047' : hh);
      g.rect(hx + 2, hy - 6, 2, 2, hs);
      g.set(hx - 5, hy - 2, hc);
      g.set(hx + 4, hy - 2, hs);
      break;
    }
    case 'dreads': {
      g.rect(hx - 5, hy - 5, 10, 2, hc);
      g.rect(hx - 3, hy - 6, 5, 1, hh);
      g.rect(hx - 5, hy - 3, 2, 5, hc);
      g.rect(hx + 3, hy - 3, 2, 5, hs);
      break;
    }
    case 'mohawk': {
      g.rect(hx - 1, hy - 8, 2, 4, hc);
      g.set(hx - 1, hy - 8, hh);
      g.rect(hx - 2, hy - 5, 4, 1, hs);
      break;
    }
    case 'shaggy': {
      g.rect(hx - 5, hy - 5, 10, 3, hc);
      g.rect(hx - 3, hy - 6, 5, 1, hh);
      g.rect(hx - (dir > 0 ? 5 : 4), hy - 2, 2, 4, hc);
      g.rect(hx + (dir < 0 ? 3 : 2), hy - 2, 2, 4, hs);
      break;
    }
    case 'bald': {
      g.rect(hx - 2, hy - 4, 2, 1, '#fff7ed');
      break;
    }
    case 'silver_short':
    case 'short_parted':
    case 'short_fade':
    default: {
      g.rect(hx - 4, hy - 5, 8, 2, hc);
      g.rect(hx - 3, hy - 6, 5, 1, hh);
      if (dir > 0) g.rect(hx - 5, hy - 3, 2, 2, hs);
      else g.rect(hx + 3, hy - 3, 2, 2, hs);
      break;
    }
  }
}

function paintPixelHead(
  g: PixelGrid,
  hx: number,
  hy: number,
  player: PlayerSpec,
  skin: { base: string; shade: string; highlight: string },
  dir: number,
  action: SpriteOpts['action']
) {
  // 10x8 rounded 16-bit pixel head with directional top-left lighting
  g.rect(hx - 4, hy - 3, 8, 7, skin.base);
  g.rect(hx - 5, hy - 2, 10, 5, skin.base);
  // Forehead & left cheek highlight
  g.rect(hx - 3, hy - 3, 4, 1, skin.highlight);
  g.set(hx - 4, hy - 2, skin.highlight);
  // Chin & back-side jaw shadow
  g.rect(hx - 3, hy + 3, 6, 1, skin.shade);
  g.rect(hx + (dir > 0 ? -5 : 4), hy - 1, 1, 3, skin.shade);

  // Beard
  if (player.beard) {
    g.rect(hx - 3, hy + 2, 6, 2, '#1f1612');
    g.set(hx - 4, hy + 1, '#1f1612');
    g.set(hx + 3, hy + 1, '#1f1612');
  }

  // Expressive 16-bit eyes with subtle white sclera + dark pupil
  const ex = dir > 0 ? 1 : -1;
  g.set(hx + ex - 2, hy - 1, '#f8fafc');
  g.set(hx + ex - 2, hy, '#0f172a');
  g.set(hx + ex - 1, hy - 1, '#0f172a');
  g.set(hx + ex + 1, hy - 1, '#0f172a');
  g.set(hx + ex + 1, hy, '#0f172a');

  // Dynamic expression on celebrate/kick
  if (action === 'celebrate') {
    g.rect(hx + ex - 1, hy + 2, 2, 1, '#7f1d1d');
  } else if (action === 'kick' || action === 'volley') {
    g.set(hx + ex - 2, hy - 2, '#1e293b');
    g.set(hx + ex + 1, hy - 2, '#1e293b');
  }

  // Hair
  paintPixelHair(g, hx, hy, player, dir);

  // Optional headband
  if (player.headband) {
    g.rect(hx - 4, hy - 3, 8, 1, player.headband);
  }
}

function paintPixelTorso(
  g: PixelGrid,
  tx: number,
  ty: number,
  w: number,
  h: number,
  shirtC1: string,
  shirtC2: string,
  shirtC3: string,
  team: TeamSpec,
  useAway: boolean,
  isGK: boolean,
  isRef: boolean
) {
  const k = team.kit;
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      let col = shirtC1;
      if (!isGK && !isRef && !useAway) {
        if (k.pattern === 'hoops') {
          if (dy === 2 || dy === 3 || dy === 6 || dy === 7) col = shirtC2;
        } else if (k.pattern === 'stripes_v') {
          if (dx === 2 || dx === 3 || dx === 6 || dx === 7) col = shirtC2;
        } else if (k.pattern === 'tricolor_v') {
          if (dx === 2 || dx === 7) col = shirtC3;
          if (dx === 4 || dx === 5) col = shirtC2;
        } else if (k.pattern === 'chest_band') {
          if (dy === 2 || dy === 3) col = shirtC2;
          if (dy === 4) col = '#ffffff';
          if (dy === 5) col = shirtC3;
        } else if (k.pattern === 'sash') {
          if (Math.abs(dx - dy) <= 1) col = shirtC2;
        } else if (dy === 0) {
          col = shirtC2;
        }
      } else if (!isGK && !isRef && useAway) {
        if (dy === 3 || dy === 4) col = shirtC2;
      } else {
        if (dy === 0 || dy === 1) col = shirtC2;
      }

      // Flat, clean authentic club colors without artificial directional highlight/shadow bands
      g.set(tx + dx, ty + dy, col);
    }
  }
  // Collar V + subtle chest badge pixel
  g.rect(tx + Math.floor(w / 2) - 1, ty, 2, 1, shirtC2);
  g.set(tx + Math.floor(w / 2), ty + 1, shirtC2);
  if (!isRef) {
    g.set(tx + w - 3, ty + 2, shirtC2);
  }
}

// High-Craft 16-Bit Hue-Shifted & Cached Pixel Athlete Sprite Renderer
export function drawHDPlayerSprite(
  ctx: CanvasRenderingContext2D,
  px: number,
  py: number,
  scale: number,
  player: PlayerSpec,
  team: TeamSpec,
  useAway: boolean,
  opts: SpriteOpts
) {
  const s = scale || 1;
  const isRef = Boolean(opts.isReferee);
  const isGK = player.role === 'GOL' && !isRef;
  const dir = opts.dirX < 0 ? -1 : 1;
  const action = opts.action || 'idle';
  const diveDir = opts.diveDir || 1;
  const phase = opts.animTime !== undefined ? opts.animTime : opts.frame * (Math.PI * 0.5);

  // Quantize animation into crisp 4-frame retro steps so pixel poses snap cleanly
  const animSlot =
    action === 'run' || action === 'celebrate'
      ? ((Math.floor((phase / (Math.PI * 2)) * 4) % 4) + 4) % 4
      : 0;

  ctx.save();
  ctx.imageSmoothingEnabled = false;

  // Crisp Pixel Ground Shadow
  if (opts.shadow) {
    ctx.fillStyle = 'rgba(6, 22, 14, 0.44)';
    const sw = Math.round(18 * s);
    const sh = Math.round(4 * s);
    ctx.fillRect(Math.round(px - sw / 2 + 2 * s), Math.round(py - 1 * s), sw, sh);
    ctx.fillRect(Math.round(px - sw / 3 + 2 * s), Math.round(py - 2 * s), Math.round((sw * 2) / 3), sh + 2);
  }

  const celebrateVariant = opts.celebrateVariant || 'siuuu';
  const cacheKey = `${team.id}|${useAway ? 1 : 0}|${player.num}|${player.skin}|${player.hair}|${player.hairColor}|${player.beard ? 1 : 0}|${player.headband || ''}|${player.boots}|${isGK ? 1 : 0}|${isRef ? 1 : 0}|${action}|${animSlot}|${dir}|${action === 'dive' ? diveDir : 0}|${action === 'celebrate' ? celebrateVariant : ''}`;
  let cached = playerFrameCache.get(cacheKey);

  const gridW = 34;
  const gridH = 36;

  if (!cached) {
    const skin = SKIN_TONES[player.skin] || SKIN_TONES.olive;
    const kit = team.kit;
    const shirtC1 = isRef ? '#ec4899' : isGK ? kit.gk : useAway ? kit.awayC1 : kit.c1;
    const shirtC2 = isRef ? '#111827' : isGK ? kit.gk2 : useAway ? kit.awayC2 : kit.c2;
    const shirtC3 = kit.c3 || shirtC2;
    const shortsC = isRef ? '#111827' : isGK ? '#111827' : useAway ? kit.awayShorts : kit.shorts;
    const socksC = isRef ? '#111827' : isGK ? kit.gk : useAway ? kit.awaySocks : kit.socks;
    const bootsC = isRef ? '#f8fafc' : player.boots;

    const shirtRamp = buildColorRamp(shirtC1);
    const shortsRamp = buildColorRamp(shortsC);
    const socksRamp = buildColorRamp(socksC);
    const bootsRamp = buildColorRamp(bootsC);

    const g = new PixelGrid(gridW, gridH);

    const drawLegPix = (hipX: number, hipY: number, footX: number, footY: number, isBack: boolean) => {
      const midX = Math.round((hipX + footX) / 2 + dir * 1);
      const midY = Math.round((hipY + footY) / 2);
      g.line(hipX, hipY, midX, midY, isBack ? skin.shade : skin.base, 2);
      g.line(midX, midY, footX, footY - 1, isBack ? socksRamp.shadow : socksRamp.base, 2);
      // Contrast sock top band
      g.rect(midX, midY, 2, 1, isBack ? socksRamp.base : shirtC2);
      // Two-tone pixel cleat with highlight stud toe
      const bx = footX + (dir > 0 ? 0 : -2);
      g.rect(bx, footY, 4, 2, isBack ? bootsRamp.shadow : bootsRamp.base);
      g.set(bx + (dir > 0 ? 3 : 0), footY, bootsRamp.highlight);
      g.rect(bx, footY + 1, 4, 1, bootsRamp.shadow);
    };

    const drawArmPix = (sx: number, sy: number, hx: number, hy: number, isBack: boolean) => {
      const mx = Math.round(sx + (hx - sx) * 0.45);
      const my = Math.round(sy + (hy - sy) * 0.45);
      g.line(sx, sy, mx, my, isBack ? shirtRamp.shadow : shirtRamp.base, 2);
      g.line(mx, my, hx, hy, isBack ? skin.shade : skin.base, 2);
      if (isGK) {
        g.rect(hx - 1, hy - 1, 3, 3, '#f8fafc');
        g.set(hx, hy, '#38bdf8');
      }
    };

    const paintShorts = (sx: number, sy: number, sw: number, sh: number) => {
      g.rect(sx, sy, sw, sh, shortsRamp.base);
      g.rect(sx + Math.floor(sw * 0.5), sy + sh - 1, Math.ceil(sw * 0.5), 1, shortsRamp.shadow);
    };

    if (action === 'dive') {
      const d = diveDir;
      const bodyX = d > 0 ? 12 : 14;
      const bodyY = 17;
      if (d > 0) {
        drawLegPix(bodyX - 2, bodyY + 2, bodyX - 9, bodyY + 4, true);
        drawLegPix(bodyX - 2, bodyY + 4, bodyX - 8, bodyY + 6, false);
        paintShorts(bodyX - 3, bodyY + 1, 5, 6);
        paintPixelTorso(g, bodyX + 2, bodyY, 8, 7, shirtC1, shirtC2, shirtC3, team, useAway, isGK, isRef);
        drawArmPix(bodyX + 9, bodyY + 1, bodyX + 17, bodyY - 2, true);
        drawArmPix(bodyX + 9, bodyY + 5, bodyX + 17, bodyY + 4, false);
        paintPixelHead(g, bodyX + 11, bodyY - 2, player, skin, 1, action);
      } else {
        drawLegPix(bodyX + 8, bodyY + 2, bodyX + 16, bodyY + 4, true);
        drawLegPix(bodyX + 8, bodyY + 4, bodyX + 15, bodyY + 6, false);
        paintShorts(bodyX + 5, bodyY + 1, 5, 6);
        paintPixelTorso(g, bodyX - 3, bodyY, 8, 7, shirtC1, shirtC2, shirtC3, team, useAway, isGK, isRef);
        drawArmPix(bodyX - 4, bodyY + 1, bodyX - 11, bodyY - 2, true);
        drawArmPix(bodyX - 4, bodyY + 5, bodyX - 11, bodyY + 4, false);
        paintPixelHead(g, bodyX - 4, bodyY - 2, player, skin, -1, action);
      }
    } else if (action === 'tackle') {
      const baseY = 25;
      const leadDir = dir;
      drawLegPix(16, baseY + 1, 16 - leadDir * 5, baseY + 5, true);
      drawLegPix(16 + leadDir * 2, baseY + 1, 16 + leadDir * 11, baseY + 4, false);
      paintShorts(12, baseY, 8, 4);
      paintPixelTorso(g, 13 - leadDir * 3, baseY - 6, 8, 7, shirtC1, shirtC2, shirtC3, team, useAway, isGK, isRef);
      drawArmPix(15 - leadDir * 3, baseY - 4, 15 - leadDir * 8, baseY, false);
      paintPixelHead(g, 16 - leadDir * 4, baseY - 10, player, skin, leadDir, action);
    } else if (action === 'volley') {
      const cx = 17;
      const cy = 17;
      drawLegPix(cx, cy + 2, cx - dir * 5, cy + 9, true);
      drawLegPix(cx + dir * 2, cy, cx + dir * 10, cy - 8, false);
      paintShorts(cx - 4, cy, 8, 4);
      paintPixelTorso(g, cx - 5 - dir * 2, cy - 6, 9, 7, shirtC1, shirtC2, shirtC3, team, useAway, isGK, isRef);
      drawArmPix(cx - 4 - dir * 2, cy - 3, cx - 9 - dir * 2, cy + 2, true);
      drawArmPix(cx + 3 - dir * 2, cy - 3, cx + 6 - dir * 2, cy - 7, false);
      paintPixelHead(g, cx - dir * 6, cy - 9, player, skin, dir, action);
    } else if (action === 'celebrate' && celebrateVariant === 'slide') {
      // Knee slide celebration low on turf with one fist raised
      const cx = 16;
      const hipY = 27;
      const torsoY = 19;
      drawLegPix(cx - 2, hipY, cx - dir * 7, 32, true);
      drawLegPix(cx + 1, hipY, cx + dir * 4, 32, false);
      paintShorts(cx - 5, hipY - 1, 10, 4);
      paintPixelTorso(g, cx - 5, torsoY, 10, 8, shirtC1, shirtC2, shirtC3, team, useAway, isGK, isRef);
      drawArmPix(cx - dir * 4, torsoY + 2, cx - dir * 8, torsoY + 6, true);
      drawArmPix(cx + dir * 4, torsoY + 1, cx + dir * 6, torsoY - 7, false);
      paintPixelHead(g, cx, torsoY - 6, player, skin, dir, action);
    } else {
      // Crisp 4-frame stepped cycle for run / celebrate, crisp stance for idle / kick
      const runStrides = [4, 0, -4, 0];
      const runBobs = [0, -1, 0, -1];
      const celBobs =
        celebrateVariant === 'siuuu'
          ? [-1, -5, -6, -2]
          : celebrateVariant === 'dance'
          ? [0, -2, 0, -2]
          : [0, -2, -3, -1];
      const celStrides =
        celebrateVariant === 'siuuu'
          ? [4, 5, 4, 2]
          : celebrateVariant === 'airplane'
          ? [3, -1, 3, -1]
          : [2, 0, -2, 0];

      const stride =
        action === 'run'
          ? runStrides[animSlot]
          : action === 'celebrate'
          ? celStrides[animSlot]
          : 0;
      const bob =
        action === 'run'
          ? runBobs[animSlot]
          : action === 'celebrate'
          ? celBobs[animSlot]
          : 0;
      const kickFwd = action === 'kick' ? dir * 6 : 0;
      const kickUp = action === 'kick' ? -3 : 0;

      const cx = 16;
      const footY = 31 + (action === 'celebrate' && celebrateVariant === 'siuuu' && animSlot >= 1 && animSlot <= 2 ? -3 : 0);
      const hipY = 24 + bob;
      const torsoY = 16 + bob;
      const headY = 10 + bob + (action === 'celebrate' && celebrateVariant === 'bow' && animSlot % 2 === 1 ? 2 : 0);

      // Variant-specific celebratory arm coordinates
      let backArmX = cx - dir * 5 - Math.round(stride * 0.8);
      let backArmY = torsoY + 6;
      let frontArmX = cx + dir * 5 + Math.round(stride * 0.8);
      let frontArmY = torsoY + 6;

      if (action === 'celebrate') {
        if (celebrateVariant === 'siuuu') {
          backArmX = cx - 9;
          backArmY = animSlot === 1 ? torsoY - 5 : torsoY + 5;
          frontArmX = cx + 9;
          frontArmY = animSlot === 1 ? torsoY - 5 : torsoY + 5;
        } else if (celebrateVariant === 'airplane') {
          backArmX = cx - 10;
          backArmY = torsoY + (animSlot % 2 === 0 ? 0 : 2);
          frontArmX = cx + 10;
          frontArmY = torsoY + (animSlot % 2 === 0 ? 2 : 0);
        } else if (celebrateVariant === 'dance') {
          backArmX = cx - 7;
          backArmY = animSlot % 2 === 0 ? torsoY - 4 : torsoY + 4;
          frontArmX = cx + 7;
          frontArmY = animSlot % 2 === 0 ? torsoY + 4 : torsoY - 4;
        } else if (celebrateVariant === 'heart') {
          backArmX = cx - 2;
          backArmY = torsoY - 6;
          frontArmX = cx + 2;
          frontArmY = torsoY - 6;
        } else if (celebrateVariant === 'flex') {
          backArmX = cx - 6;
          backArmY = torsoY - 3;
          frontArmX = cx + 6;
          frontArmY = torsoY - 3;
        } else if (celebrateVariant === 'salute') {
          backArmX = cx - dir * 5;
          backArmY = torsoY + 5;
          frontArmX = cx + dir * 2;
          frontArmY = headY + 1;
        } else if (celebrateVariant === 'bow') {
          backArmX = cx - 7;
          backArmY = torsoY + 5;
          frontArmX = cx + 7;
          frontArmY = torsoY + 5;
        } else {
          backArmY = torsoY - 5;
          frontArmY = torsoY - 6;
        }
      }

      // Back arm
      drawArmPix(cx - dir * 4, torsoY + 1, backArmX, backArmY, true);

      // Legs
      drawLegPix(cx - 2, hipY + 1, cx - 2 - stride, footY, true);
      drawLegPix(cx + 1, hipY + 1, cx + 1 + stride + kickFwd, footY + kickUp, false);

      // Shorts
      paintShorts(cx - 5, hipY - 1, 10, 4);

      // Jersey Torso
      paintPixelTorso(g, cx - 5, torsoY, 10, 8, shirtC1, shirtC2, shirtC3, team, useAway, isGK, isRef);

      // Head
      paintPixelHead(g, cx, headY, player, skin, dir, action);

      // Front arm
      drawArmPix(cx + dir * 4, torsoY + 1, frontArmX, frontArmY, false);
    }

    g.addOutline('#0e1522');
    cached = document.createElement('canvas');
    g.renderToCanvas(cached);

    if (playerFrameCache.size >= MAX_FRAME_CACHE) {
      const oldestKey = playerFrameCache.keys().next().value;
      if (oldestKey) playerFrameCache.delete(oldestKey);
    }
    playerFrameCache.set(cacheKey, cached);
  }

  const drawW = Math.round(gridW * s);
  const drawH = Math.round(gridH * s);
  ctx.drawImage(cached, Math.round(px - drawW * 0.5), Math.round(py - drawH * 0.9), drawW, drawH);
  ctx.restore();
}
