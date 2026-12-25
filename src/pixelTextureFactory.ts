import * as THREE from 'three';

/**
 * Hand-crafted Pixel Art Texture Factory (16x16 & 32x32 CanvasTextures).
 * - imageSmoothingEnabled = false
 * - magFilter = NearestFilter, minFilter = NearestFilter
 * - generateMipmaps = false, colorSpace = SRGBColorSpace
 * - Limited high-contrast palettes, 2x2 Bayer checkerboard dithering, 1px dark outlines.
 */

export interface PixelTextureSet {
  wood: THREE.CanvasTexture;
  stone: THREE.CanvasTexture;
  tentFabric: THREE.CanvasTexture;
  lanternGlass: THREE.CanvasTexture;
  flameSheet: THREE.CanvasTexture;
  ember: THREE.CanvasTexture;
  halo: THREE.CanvasTexture;
  groundGlow: THREE.CanvasTexture;
  duckweed: THREE.CanvasTexture;
  mossTuft: THREE.CanvasTexture;
  mushroomCap: THREE.CanvasTexture;
  mushroomStem: THREE.CanvasTexture;
  fish: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  dispose: () => void;
}

const BAYER_2X2 = [
  [0, 2],
  [3, 1],
];

function hash2D(x: number, y: number, seed: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function makeCanvas(width: number, height: number): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  return { canvas, ctx };
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  repeat = false,
  wrapClamp = false
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  if (repeat && !wrapClamp) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  } else {
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
  }
  tex.needsUpdate = true;
  return tex;
}

function px(ctx: CanvasRenderingContext2D, x: number, y: number, color: string): void {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, 1, 1);
}

function ditherPick(palette: string[], t: number, x: number, y: number): string {
  const n = palette.length - 1;
  const scaled = Math.max(0, Math.min(n, t * n));
  const lo = Math.floor(scaled);
  const hi = Math.min(n, lo + 1);
  const frac = scaled - lo;
  const threshold = (BAYER_2X2[y & 1][x & 1] + 0.5) / 4;
  return frac > threshold ? palette[hi] : palette[lo];
}

function buildWoodTexture(): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(32, 32);
  const palette = ['#2d1d14', '#4a3122', '#68452e', '#865b3c', '#a4734d'];

  for (let y = 0; y < 32; y++) {
    const plankIdx = Math.floor(y / 8);
    const localY = y % 8;
    const isSeam = localY === 0 || localY === 7;
    for (let x = 0; x < 32; x++) {
      if (isSeam) {
        px(ctx, x, y, localY === 0 ? palette[0] : palette[1]);
        continue;
      }
      const grain = Math.sin((x + plankIdx * 7) * 0.42 + localY * 0.9) * 0.18;
      const noise = (hash2D(x >> 1, y, 101 + plankIdx) - 0.5) * 0.24;
      const base = 0.52 + (localY <= 2 ? 0.14 : localY >= 5 ? -0.14 : 0) + grain + noise;
      px(ctx, x, y, ditherPick(palette, base, x, y));
    }
    // Iron nail heads with 1px dark rim
    const nailX = (plankIdx % 2 === 0 ? 5 : 23);
    if (localY === 3 || localY === 4) {
      px(ctx, nailX, y, '#262328');
      px(ctx, nailX + 1, y, localY === 3 ? '#6d6970' : '#403c42');
    }
  }
  return finalizeTexture(canvas, true);
}

function buildStoneTexture(): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(32, 32);
  const palette = ['#262c30', '#444d54', '#636e76', '#87939a', '#aeb8be'];
  ctx.fillStyle = palette[0];
  ctx.fillRect(0, 0, 32, 32);

  // Staggered beveled pixel cobble blocks with 1px dark mortar outline
  const rows = [
    { y0: 0, h: 10, splits: [0, 14, 26, 32] },
    { y0: 10, h: 11, splits: [0, 9, 22, 32] },
    { y0: 21, h: 11, splits: [0, 16, 27, 32] },
  ];

  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    for (let s = 0; s < row.splits.length - 1; s++) {
      const x0 = row.splits[s];
      const x1 = row.splits[s + 1];
      const blockTone = 0.48 + (hash2D(s, r, 313) - 0.5) * 0.25;
      for (let y = row.y0 + 1; y < row.y0 + row.h - 1; y++) {
        for (let x = x0 + 1; x < x1 - 1; x++) {
          let t = blockTone;
          if (y === row.y0 + 1) t += 0.28; // top bevel highlight
          else if (x === x0 + 1) t += 0.14; // left bevel
          else if (y === row.y0 + row.h - 2) t -= 0.24; // bottom shade
          else if (x === x1 - 2) t -= 0.15; // right shade
          t += (hash2D(x, y, 709) - 0.5) * 0.16;
          px(ctx, x, y, ditherPick(palette, t, x, y));
        }
      }
    }
  }
  return finalizeTexture(canvas, true);
}

function buildTentFabricTexture(): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(32, 32);
  // Neutral grayscale/cream palette so instanceColor tints cleanly into crimson, indigo, moss, or amber!
  const creamPal = ['#5c5548', '#8d826e', '#bdb29c', '#dcd3bf', '#f2ece0'];
  const stripePal = ['#3b3630', '#5a5248', '#7a7062', '#9c9180', '#b8ad9b'];

  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const border = x === 0 || x === 31 || y === 0 || y === 31;
      if (border) {
        px(ctx, x, y, '#26201a');
        continue;
      }
      const isBand = (y >= 24 && y <= 28) || (x % 8 === 0 || x % 8 === 1);
      const weave = ((x + y) & 1) === 0 ? 0.06 : -0.06;
      const fold = Math.sin((x / 32) * Math.PI * 4) * 0.11;
      const verticalShade = 0.68 - (y / 32) * 0.26;
      const pal = isBand ? stripePal : creamPal;
      px(ctx, x, y, ditherPick(pal, verticalShade + weave + fold, x, y));
    }
  }
  // Decorative diamond stitch along lower trim
  for (let x = 3; x < 29; x += 6) {
    px(ctx, x, 26, '#e8e0cf');
    px(ctx, x + 1, 25, '#e8e0cf');
    px(ctx, x + 2, 26, '#e8e0cf');
    px(ctx, x + 1, 27, '#26201a');
  }
  return finalizeTexture(canvas, true);
}

function buildLanternGlassTexture(): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(16, 16);
  const glassPal = ['#b85e18', '#e6942a', '#ffc857', '#fff0a8', '#fffce0'];
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      if (x === 0 || x === 15 || y === 0 || y === 15 || x === 7 || x === 8 || y === 8) {
        px(ctx, x, y, '#1d1b20');
        continue;
      }
      const dx = (x - 7.5) / 6.5;
      const dy = (y - 8.5) / 6.5;
      const glow = 1.0 - Math.sqrt(dx * dx + dy * dy) * 0.72;
      px(ctx, x, y, ditherPick(glassPal, glow, x, y));
    }
  }
  return finalizeTexture(canvas, false, true);
}

function buildFlameSheetTexture(): THREE.CanvasTexture {
  // 4 frames x 16x16 side-by-side = 64x16 sprite sheet for GPU UV-stepped campfire flames!
  const { canvas, ctx } = makeCanvas(64, 16);
  ctx.clearRect(0, 0, 64, 16);
  const outline = '#3d150c';
  const red = '#cf3b1c';
  const orange = '#f27f1d';
  const yellow = '#ffd242';
  const core = '#fff8c4';

  const swayOffsets = [0, 1, 0, -1];
  const tipHeights = [14, 12, 15, 13];

  for (let frame = 0; frame < 4; frame++) {
    const ox = frame * 16;
    const sway = swayOffsets[frame];
    const h = tipHeights[frame];

    for (let y = 0; y < 16; y++) {
      const py = 15 - y; // y=0 at bottom
      const t = y / h;
      if (t > 1.0) continue;
      const halfW = (1.0 - t * t) * 5.2 + Math.sin(y * 1.1 + frame * 1.7) * 0.7;
      const center = 7.5 + sway * t * 1.6 + Math.sin(frame * 1.9 + y * 0.7) * 0.45;
      for (let x = 0; x < 16; x++) {
        const d = Math.abs(x - center);
        if (d <= halfW) {
          if (d >= halfW - 1.0 || y === 0 || t > 0.90) {
            px(ctx, ox + x, py, outline);
          } else if (d < halfW * 0.34 && t < 0.42) {
            px(ctx, ox + x, py, core);
          } else if (d < halfW * 0.62 && t < 0.66) {
            px(ctx, ox + x, py, (BAYER_2X2[y & 1][x & 1] > 1 && t > 0.45) ? orange : yellow);
          } else if (d < halfW * 0.85 && t < 0.82) {
            px(ctx, ox + x, py, orange);
          } else {
            px(ctx, ox + x, py, red);
          }
        }
      }
    }
    // Detached ember pixel flickering above tip
    const ex = Math.max(2, Math.min(13, Math.round(7.5 + sway * 2)));
    const ey = Math.max(0, 15 - h - 1);
    px(ctx, ox + ex, ey, frame % 2 === 0 ? yellow : orange);
  }
  return finalizeTexture(canvas, false, true);
}

function buildEmberTexture(): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(16, 16);
  ctx.clearRect(0, 0, 16, 16);
  for (let y = 4; y <= 11; y++) {
    for (let x = 4; x <= 11; x++) {
      const d = Math.hypot(x - 7.5, y - 7.5);
      if (d <= 3.6) {
        if (d >= 2.6) px(ctx, x, y, '#4a170c');
        else if (d >= 1.5) px(ctx, x, y, '#ff8e24');
        else px(ctx, x, y, '#fff7be');
      }
    }
  }
  return finalizeTexture(canvas, false, true);
}

function buildHaloTexture(): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(32, 32);
  ctx.clearRect(0, 0, 32, 32);
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const d = Math.hypot(x - 15.5, y - 15.5) / 15.5;
      if (d >= 1.0) continue;
      const a = Math.pow(1.0 - d, 2.2);
      const q = Math.round(a * 8) / 8;
      if (q <= 0) continue;
      const r = 255;
      const g = Math.round(188 + (1.0 - d) * 60);
      const b = Math.round(92 + (1.0 - d) * 110);
      ctx.fillStyle = `rgba(${r},${g},${b},${q.toFixed(3)})`;
      ctx.fillRect(x, y, 1, 1);
    }
  }
  return finalizeTexture(canvas, false, true);
}

function buildGroundGlowTexture(): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(32, 32);
  ctx.clearRect(0, 0, 32, 32);
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const d = Math.hypot(x - 15.5, y - 15.5) / 15.5;
      if (d >= 1.0) continue;
      const bayer = (BAYER_2X2[y & 1][x & 1] + 0.5) / 4;
      const falloff = Math.pow(1.0 - d, 1.85);
      const a = Math.max(0, Math.min(1, falloff * 0.72 + (bayer - 0.5) * 0.08));
      ctx.fillStyle = `rgba(255,196,96,${a.toFixed(3)})`;
      ctx.fillRect(x, y, 1, 1);
    }
  }
  return finalizeTexture(canvas, false, true);
}

function buildDuckweedTexture(): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(16, 16);
  ctx.clearRect(0, 0, 16, 16);
  const rim = '#18361c';
  const pal = ['#2d6328', '#488d35', '#76ba42', '#a8d95b'];

  // Organic cluster of 5 tiny lily/duckweed pads with 1px dark rim & crisp cutout
  const pads = [
    { cx: 5.5, cy: 5.5, r: 3.6 },
    { cx: 10.5, cy: 6.0, r: 3.2 },
    { cx: 7.5, cy: 10.5, r: 3.8 },
    { cx: 11.8, cy: 11.2, r: 2.3 },
    { cx: 3.0, cy: 10.8, r: 2.1 },
  ];

  const solid: boolean[][] = Array.from({ length: 16 }, () => Array(16).fill(false));
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      for (const p of pads) {
        if (Math.hypot(x - p.cx, y - p.cy) <= p.r) {
          // Tiny notch on largest pad like a lily leaf
          if (p.r > 3.5 && x === Math.round(p.cx) && y > Math.round(p.cy)) continue;
          solid[y][x] = true;
          break;
        }
      }
    }
  }

  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      if (!solid[y][x]) continue;
      const isEdge =
        x === 0 || x === 15 || y === 0 || y === 15 ||
        !solid[y - 1][x] || !solid[y + 1][x] || !solid[y][x - 1] || !solid[y][x + 1];
      if (isEdge) {
        px(ctx, x, y, rim);
      } else {
        const sun = 0.72 - (y / 16) * 0.34 + (hash2D(x, y, 505) - 0.5) * 0.24;
        px(ctx, x, y, ditherPick(pal, sun, x, y));
      }
    }
  }
  return finalizeTexture(canvas, false, true);
}

function buildMossTuftTexture(): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(16, 16);
  ctx.clearRect(0, 0, 16, 16);
  const rim = '#152d1c';
  const pal = ['#28562b', '#418033', '#6ca83d', '#9bcf52'];

  const mask: boolean[][] = Array.from({ length: 16 }, () => Array(16).fill(false));
  const blades = [
    { x: 3, h: 8 },
    { x: 5, h: 11 },
    { x: 7, h: 13 },
    { x: 9, h: 10 },
    { x: 11, h: 12 },
    { x: 13, h: 7 },
  ];
  for (let y = 0; y < 16; y++) {
    const fromBottom = 15 - y;
    for (let x = 1; x < 15; x++) {
      if (fromBottom < 3) {
        mask[y][x] = true;
        continue;
      }
      for (const b of blades) {
        const dist = Math.abs(x - b.x);
        const w = Math.max(0.4, (1.0 - fromBottom / b.h) * 2.1);
        if (fromBottom <= b.h && dist <= w) {
          mask[y][x] = true;
          break;
        }
      }
    }
  }

  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      if (!mask[y][x]) continue;
      const isEdge =
        x === 0 || x === 15 || y === 0 || y === 15 ||
        !mask[y - 1][x] || !mask[y + 1][x] || !mask[y][x - 1] || !mask[y][x + 1];
      if (isEdge) {
        px(ctx, x, y, rim);
      } else {
        const t = ((15 - y) / 14) * 0.92 + (hash2D(x, y, 811) - 0.5) * 0.14;
        px(ctx, x, y, ditherPick(pal, t, x, y));
      }
    }
  }
  return finalizeTexture(canvas, false, true);
}

function buildMushroomCapTexture(): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(32, 32);
  // Neutral grayscale base with bright spots so instanceColor tints cleanly into red/brown/jade!
  const pal = ['#3a3a3a', '#686868', '#999999', '#c8c8c8', '#efefef'];
  const spots = [
    { x: 7, y: 8, r: 3.1 },
    { x: 18, y: 6, r: 2.6 },
    { x: 25, y: 12, r: 2.9 },
    { x: 13, y: 17, r: 3.5 },
    { x: 5, y: 22, r: 2.4 },
    { x: 23, y: 23, r: 2.8 },
    { x: 14, y: 28, r: 2.1 },
  ];

  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const grad = 0.25 + (1.0 - y / 32) * 0.58 + (hash2D(x, y, 919) - 0.5) * 0.12;
      if (y === 0 || y === 31) {
        px(ctx, x, y, '#242424');
        continue;
      }
      let onSpot = false;
      let onSpotRim = false;
      for (const sp of spots) {
        const d = Math.hypot(x - sp.x, y - sp.y);
        if (d <= sp.r - 0.7) {
          onSpot = true;
          break;
        }
        if (d <= sp.r + 0.35) {
          onSpotRim = true;
        }
      }
      if (onSpot) {
        px(ctx, x, y, '#ffffff');
      } else if (onSpotRim) {
        px(ctx, x, y, '#303030');
      } else {
        px(ctx, x, y, ditherPick(pal, grad, x, y));
      }
    }
  }
  return finalizeTexture(canvas, true);
}

function buildMushroomStemTexture(): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(16, 16);
  const pal = ['#5c4c3c', '#8a7660', '#baa892', '#dfd2bf', '#f5ecdd'];
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      if (y === 0 || y === 15) {
        px(ctx, x, y, '#382c22');
        continue;
      }
      const rib = (x % 4 === 0) ? -0.18 : (x % 4 === 2 ? 0.10 : 0);
      const vShade = 0.42 + (1.0 - y / 16) * 0.32 + rib;
      px(ctx, x, y, ditherPick(pal, vShade, x, y));
    }
  }
  return finalizeTexture(canvas, true);
}

function buildFishTexture(): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(32, 16);
  ctx.clearRect(0, 0, 32, 16);
  const rim = '#14222c';
  const bodyPal = ['#426f82', '#6fa6b8', '#a5d2db', '#e2f4f5'];
  const finColor = '#e3a64b';

  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 32; x++) {
      // Fish body (x: 8..29) + forked tail (x: 1..8)
      const isTail = x >= 1 && x <= 8 && Math.abs(y - 7.5) <= ((9 - x) * 0.65);
      const dx = (x - 18.5) / 10.5;
      const dy = (y - 7.5) / 4.8;
      const isBody = dx * dx + dy * dy <= 1.0;
      const isDorsal = x >= 14 && x <= 21 && y >= 1 && y <= 3;

      if (!isTail && !isBody && !isDorsal) continue;

      const isRim =
        y === 0 || y === 15 || x === 0 || x === 31 ||
        (isBody && dx * dx + dy * dy > 0.78) ||
        (isTail && (x === 1 || Math.abs(y - 7.5) > (9 - x) * 0.65 - 1.0));
      if (isRim) {
        px(ctx, x, y, rim);
      } else if (isDorsal || isTail) {
        px(ctx, x, y, ((x + y) & 1) === 0 ? finColor : '#f2c86b');
      } else {
        // Scale checkerboard + countershading (bright belly, darker dorsal)
        const scaleDot = (x % 3 === 0 && (y + (x & 1)) % 2 === 0) ? -0.14 : 0.08;
        const counter = 0.25 + (y / 14) * 0.72 + scaleDot;
        px(ctx, x, y, ditherPick(bodyPal, counter, x, y));
      }
    }
  }
  // Gill slit & crisp eye pixel
  px(ctx, 22, 6, rim);
  px(ctx, 22, 7, rim);
  px(ctx, 22, 8, rim);
  px(ctx, 25, 6, '#10161c');
  px(ctx, 25, 5, '#ffffff');
  return finalizeTexture(canvas, false, true);
}

function buildContactShadowTexture(): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(16, 16);
  ctx.clearRect(0, 0, 16, 16);
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const d = Math.hypot(x - 7.5, y - 7.5) / 7.5;
      if (d > 1.0) continue;
      const bayer = (BAYER_2X2[y & 1][x & 1] + 0.5) / 4;
      const a = Math.max(0, (1.0 - d) * 0.62);
      if (a > bayer * 0.45) {
        ctx.fillStyle = `rgba(12,24,28,${a.toFixed(3)})`;
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }
  return finalizeTexture(canvas, false, true);
}

export function createPixelTextureSet(): PixelTextureSet {
  const set: PixelTextureSet = {
    wood: buildWoodTexture(),
    stone: buildStoneTexture(),
    tentFabric: buildTentFabricTexture(),
    lanternGlass: buildLanternGlassTexture(),
    flameSheet: buildFlameSheetTexture(),
    ember: buildEmberTexture(),
    halo: buildHaloTexture(),
    groundGlow: buildGroundGlowTexture(),
    duckweed: buildDuckweedTexture(),
    mossTuft: buildMossTuftTexture(),
    mushroomCap: buildMushroomCapTexture(),
    mushroomStem: buildMushroomStemTexture(),
    fish: buildFishTexture(),
    contactShadow: buildContactShadowTexture(),
    dispose() {
      set.wood.dispose();
      set.stone.dispose();
      set.tentFabric.dispose();
      set.lanternGlass.dispose();
      set.flameSheet.dispose();
      set.ember.dispose();
      set.halo.dispose();
      set.groundGlow.dispose();
      set.duckweed.dispose();
      set.mossTuft.dispose();
      set.mushroomCap.dispose();
      set.mushroomStem.dispose();
      set.fish.dispose();
      set.contactShadow.dispose();
    },
  };
  return set;
}
