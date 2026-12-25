import * as THREE from 'three';

/**
 * Create a seeded deterministic pseudo-random generator (Mulberry32).
 */
function createRng(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makePixelCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  return { canvas, ctx };
}

function finalizeTexture(canvas, { color = true, repeat = false } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  } else {
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
  }
  tex.needsUpdate = true;
  return tex;
}

/**
 * Draw a single crisp integer pixel on canvas.
 */
function px(ctx, x, y, color, w = 1, h = 1) {
  ctx.fillStyle = color;
  ctx.fillRect(Math.floor(x), Math.floor(y), w, h);
}

/**
 * 1. Ground detail texture (64x64 seamless pixel-art grain overlay + 2x2 atlas).
 * The detail map is near-white with warm/cool subtle pixel brushstrokes so
 * vertex colors control the macro biome blending with zero obvious tile seams.
 */
function createGroundDetailTexture() {
  const size = 64;
  const { canvas, ctx } = makePixelCanvas(size, size);
  const rng = createRng(1042);

  // Neutral bright base so vertex colors shine accurately
  ctx.fillStyle = '#eceee4';
  ctx.fillRect(0, 0, size, size);

  // Subtle dithered ground texture clusters
  const shades = ['#f6f8ee', '#e3e8d7', '#d8e0cb', '#fafbf4', '#cfd9c1'];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const r = rng();
      if (r < 0.16) {
        px(ctx, x, y, shades[Math.floor(rng() * shades.length)]);
      }
    }
  }

  // Painted grass-tuft micro strokes (wrap horizontally & vertically)
  for (let i = 0; i < 95; i++) {
    const x = Math.floor(rng() * size);
    const y = Math.floor(rng() * size);
    const len = 2 + Math.floor(rng() * 3);
    const light = rng() > 0.45;
    const c = light ? '#f8faef' : '#cdd8bd';
    for (let k = 0; k < len; k++) {
      px(ctx, (x + (k === len - 1 && rng() > 0.5 ? 1 : 0)) % size, (y - k + size) % size, c);
    }
  }

  // Sparse tiny pebble dots for tactile Ghibli ground feel
  for (let i = 0; i < 22; i++) {
    const x = Math.floor(rng() * size);
    const y = Math.floor(rng() * size);
    px(ctx, x, y, '#dfe0d2', rng() > 0.5 ? 2 : 1, 1);
    px(ctx, x, (y + 1) % size, '#c7cab8', 1, 1);
  }

  const tex = finalizeTexture(canvas, { color: true, repeat: true });
  tex.repeat.set(16, 16);
  return tex;
}

/**
 * 1b. Ground atlas (64x64 with 4 distinct 32x32 tiles: grass, dirt path, mossy pebbles, clover).
 */
function createGroundAtlasTexture() {
  const { canvas, ctx } = makePixelCanvas(64, 64);
  const rng = createRng(2026);

  // Top-left (0,0): Warm sunlit grass tile
  ctx.fillStyle = '#6da746';
  ctx.fillRect(0, 0, 32, 32);
  const grassPalette = ['#5e973e', '#7bb54d', '#8ec455', '#528738'];
  for (let i = 0; i < 160; i++) {
    const x = Math.floor(rng() * 32);
    const y = Math.floor(rng() * 32);
    px(ctx, x, y, grassPalette[Math.floor(rng() * grassPalette.length)]);
    if (rng() > 0.65) {
      px(ctx, x, Math.max(0, y - 1), '#8ec455');
    }
  }

  // Top-right (32,0): Warm sandy dirt path tile
  ctx.fillStyle = '#c8a26a';
  ctx.fillRect(32, 0, 32, 32);
  const dirtPalette = ['#b48a55', '#d6b37d', '#9f7748', '#dfc18e'];
  for (let i = 0; i < 180; i++) {
    px(
      ctx,
      32 + Math.floor(rng() * 32),
      Math.floor(rng() * 32),
      dirtPalette[Math.floor(rng() * dirtPalette.length)],
      rng() > 0.7 ? 2 : 1,
      1
    );
  }

  // Bottom-left (0,32): Mossy pebble tile
  ctx.fillStyle = '#6e7c6a';
  ctx.fillRect(0, 32, 32, 32);
  const rockPalette = ['#5b685a', '#818d7b', '#98a38d', '#4f6d47', '#678c4f'];
  for (let i = 0; i < 140; i++) {
    px(
      ctx,
      Math.floor(rng() * 32),
      32 + Math.floor(rng() * 32),
      rockPalette[Math.floor(rng() * rockPalette.length)],
      rng() > 0.6 ? 2 : 1,
      rng() > 0.7 ? 2 : 1
    );
  }

  // Bottom-right (32,32): Deep cool meadow hollow tile
  ctx.fillStyle = '#407852';
  ctx.fillRect(32, 32, 32, 32);
  const mossPalette = ['#316244', '#4e8a59', '#619d5d', '#2b553b'];
  for (let i = 0; i < 150; i++) {
    px(
      ctx,
      32 + Math.floor(rng() * 32),
      32 + Math.floor(rng() * 32),
      mossPalette[Math.floor(rng() * mossPalette.length)]
    );
  }

  return finalizeTexture(canvas, { color: true, repeat: false });
}

/**
 * 1c. Rock & moss pixel texture (32x32 seamless).
 */
function createRockTexture() {
  const size = 32;
  const { canvas, ctx } = makePixelCanvas(size, size);
  const rng = createRng(4411);

  ctx.fillStyle = '#d4d5ce';
  ctx.fillRect(0, 0, size, size);

  const shades = ['#c2c4ba', '#b3b7ab', '#e2e2da', '#a6aa9e', '#d8dad2'];
  for (let i = 0; i < 220; i++) {
    const x = Math.floor(rng() * size);
    const y = Math.floor(rng() * size);
    px(ctx, x, y, shades[Math.floor(rng() * shades.length)], rng() > 0.6 ? 2 : 1, rng() > 0.75 ? 2 : 1);
  }
  // Faint diagonal pixel cracks
  for (let i = 0; i < 5; i++) {
    let x = Math.floor(rng() * size);
    let y = Math.floor(rng() * size);
    for (let s = 0; s < 7; s++) {
      px(ctx, (x + size) % size, (y + size) % size, '#8f9387');
      x += rng() > 0.4 ? 1 : 0;
      y += 1;
    }
  }

  return finalizeTexture(canvas, { color: true, repeat: true });
}

/**
 * 2. Tree bark pixel texture (16x32): warm brown furrows with mossy green foot.
 */
function createBarkTexture() {
  const w = 16;
  const h = 32;
  const { canvas, ctx } = makePixelCanvas(w, h);
  const rng = createRng(3309);

  // Base warm brown bark
  ctx.fillStyle = '#6f5039';
  ctx.fillRect(0, 0, w, h);

  // Vertical bark furrows and warm ridges (moss is blended smoothly at trunk root via vertex colors)
  const darkFurrow = '#432d1f';
  const midFurrow = '#583c2a';
  const warmRidge = '#7d593e';
  const highlight = '#946c4c';

  for (let x = 0; x < w; x++) {
    const isGroove = x % 3 === 0;
    const isRidge = x % 3 === 1;
    for (let y = 0; y < h; y++) {
      const n = rng();
      if (isGroove) {
        if (n < 0.82) px(ctx, x, y, n < 0.38 ? darkFurrow : midFurrow);
      } else if (isRidge) {
        if (n < 0.74) px(ctx, x, y, n < 0.25 ? highlight : warmRidge);
      } else if (n < 0.32) {
        px(ctx, x, y, n < 0.16 ? midFurrow : warmRidge);
      }
    }
  }

  // Horizontal bark plate breaks
  for (let i = 0; i < 10; i++) {
    const kx = Math.floor(rng() * (w - 2));
    const ky = 1 + Math.floor(rng() * (h - 2));
    px(ctx, kx, ky, darkFurrow, 2, 1);
    px(ctx, kx, (ky + 1) % h, warmRidge, 2, 1);
  }

  // Tiny subtle lichen flecks scattered vertically (no repeating horizontal band)
  for (let i = 0; i < 5; i++) {
    px(ctx, Math.floor(rng() * w), Math.floor(rng() * h), '#5b724b');
  }

  return finalizeTexture(canvas, { color: true, repeat: true });
}

/**
 * Draw a single curved pixel grass blade from bottom y0 up to height h.
 */
function drawBlade(ctx, baseX, baseY, height, curve, widthBase, shades) {
  for (let i = 0; i <= height; i++) {
    const t = i / height;
    const bx = Math.round(baseX + curve * t * t);
    const by = Math.round(baseY - i);
    if (bx < 0 || bx >= 32 || by < 0 || by >= 32) continue;

    // Taper width near tip
    const w = t < 0.35 ? widthBase : t < 0.72 ? Math.max(1, widthBase - 1) : 1;
    // Shade index 0 (dark root) -> 4 (bright sunlit tip)
    const sIdx = Math.min(shades.length - 1, Math.floor(t * shades.length));
    px(ctx, bx - Math.floor(w / 2), by, shades[sIdx], w, 1);
  }
}

/**
 * 3a. Grass clump alpha-cutout texture (32x32, variant A: graceful arched tuft).
 */
function createGrassTextureA() {
  const { canvas, ctx } = makePixelCanvas(32, 32);
  ctx.clearRect(0, 0, 32, 32);

  // Use neutral-lush bright foliage shades so the shader mixes smoothly with ground vertex colors
  const shadesDark = ['#5a6f51', '#77945e', '#99b86d', '#bcd67a', '#dbed8a'];
  const shadesBright = ['#677c58', '#88a768', '#aad076', '#cde683', '#ecf79e'];

  // Back blades
  drawBlade(ctx, 7, 31, 18, -5, 2, shadesDark);
  drawBlade(ctx, 11, 31, 23, -3, 2, shadesDark);
  drawBlade(ctx, 16, 31, 26, 2, 2, shadesBright);
  drawBlade(ctx, 21, 31, 22, 4, 2, shadesDark);
  drawBlade(ctx, 25, 31, 16, 5, 2, shadesDark);

  // Front crisp accent blades
  drawBlade(ctx, 9, 31, 15, -4, 2, shadesBright);
  drawBlade(ctx, 14, 31, 21, -1, 2, shadesBright);
  drawBlade(ctx, 19, 31, 24, 3, 2, shadesBright);
  drawBlade(ctx, 23, 31, 19, 5, 2, shadesBright);

  // Base grounding skirt so roots never leave alpha gaps
  for (let x = 6; x <= 26; x++) {
    px(ctx, x, 31, '#586d4f');
    if (x >= 8 && x <= 24 && (x % 2 === 0 || x === 15)) {
      px(ctx, x, 30, '#67805a');
    }
  }

  return finalizeTexture(canvas, { color: true, repeat: false });
}

/**
 * 3b. Grass clump alpha-cutout texture (32x32, variant B: breezy tall wild tuft).
 */
function createGrassTextureB() {
  const { canvas, ctx } = makePixelCanvas(32, 32);
  ctx.clearRect(0, 0, 32, 32);

  const shadesDark = ['#556a4d', '#738e5b', '#96b569', '#bad477', '#dced88'];
  const shadesBright = ['#627855', '#82a264', '#a6cc73', '#cae381', '#eef9a2'];

  drawBlade(ctx, 5, 31, 15, -4, 2, shadesDark);
  drawBlade(ctx, 9, 31, 22, -6, 2, shadesBright);
  drawBlade(ctx, 13, 31, 28, -2, 2, shadesDark);
  drawBlade(ctx, 17, 31, 25, 1, 2, shadesBright);
  drawBlade(ctx, 20, 31, 29, 4, 2, shadesBright);
  drawBlade(ctx, 24, 31, 21, 6, 2, shadesDark);
  drawBlade(ctx, 27, 31, 15, 4, 2, shadesDark);

  // Short dense mid-layer
  drawBlade(ctx, 11, 31, 13, -1, 2, shadesBright);
  drawBlade(ctx, 15, 31, 17, -3, 2, shadesBright);
  drawBlade(ctx, 22, 31, 16, 3, 2, shadesBright);

  for (let x = 5; x <= 27; x++) {
    px(ctx, x, 31, '#54684c');
    if (x >= 7 && x <= 25 && x % 3 !== 0) {
      px(ctx, x, 30, '#627c56');
    }
  }

  return finalizeTexture(canvas, { color: true, repeat: false });
}

/**
 * Draw a crisp pixel wildflower head.
 */
function drawPixelFlower(ctx, cx, cy, petalMain, petalShade, centerColor) {
  px(ctx, cx - 1, cy, petalMain, 3, 1);
  px(ctx, cx, cy - 1, petalMain, 1, 3);
  px(ctx, cx - 1, cy - 1, petalShade);
  px(ctx, cx + 1, cy - 1, petalShade);
  px(ctx, cx - 1, cy + 1, petalShade);
  px(ctx, cx + 1, cy + 1, petalShade);
  px(ctx, cx, cy, centerColor);
}

/**
 * 3c. Grass + wildflower alpha-cutout texture (32x32):
 * white daisy, buttercup yellow, and soft periwinkle sky blue blossoms.
 */
function createGrassFlowerTexture() {
  const { canvas, ctx } = makePixelCanvas(32, 32);
  ctx.clearRect(0, 0, 32, 32);

  const shadesDark = ['#576c4f', '#728e5b', '#93b368', '#b7d176', '#d9eb86'];
  const shadesBright = ['#627855', '#82a264', '#a6cc73', '#c8e180', '#ecf79e'];

  // Lush base grass blades
  drawBlade(ctx, 7, 31, 18, -3, 2, shadesDark);
  drawBlade(ctx, 11, 31, 21, -2, 2, shadesBright);
  drawBlade(ctx, 15, 31, 24, 1, 2, shadesBright);
  drawBlade(ctx, 19, 31, 20, 2, 2, shadesDark);
  drawBlade(ctx, 23, 31, 19, 4, 2, shadesBright);
  drawBlade(ctx, 26, 31, 14, 3, 2, shadesDark);

  // Flower stems rising slightly taller
  drawBlade(ctx, 10, 31, 24, -3, 1, shadesDark);
  drawBlade(ctx, 17, 31, 27, 1, 1, shadesDark);
  drawBlade(ctx, 23, 31, 23, 2, 1, shadesDark);

  // Crisp Ghibli meadow wildflowers (high chroma/brightness so shader keeps them colorful)
  drawPixelFlower(ctx, 7, 7, '#fffdf5', '#ebe6d6', '#f7be38'); // Daisy white
  drawPixelFlower(ctx, 18, 4, '#ffe975', '#f2c138', '#cf7b27'); // Buttercup yellow
  drawPixelFlower(ctx, 25, 8, '#cbe5ff', '#9ec7f7', '#fff29c'); // Pale sky blue

  // One tiny low accent blossom bud
  px(ctx, 13, 13, '#fff9e6', 2, 2);
  px(ctx, 13, 13, '#f7cf48', 1, 1);

  for (let x = 6; x <= 26; x++) {
    px(ctx, x, 31, '#54684c');
    if (x >= 8 && x <= 24 && x % 2 === 0) px(ctx, x, 30, '#627c56');
  }

  return finalizeTexture(canvas, { color: true, repeat: false });
}

/**
 * 4a. Broadleaf canopy cluster alpha-cutout texture (32x32):
 * Jagged scalloped leaf cluster with 5 painted steps from deep teal-green shadow
 * to bright sunlit yellow-green tips.
 */
function createBroadleafTexture() {
  const { canvas, ctx } = makePixelCanvas(32, 32);
  ctx.clearRect(0, 0, 32, 32);
  const rng = createRng(7712);

  // 5 Ghibli foliage value bands (rendered neutral-rich so shader tints oak vs landmark cleanly)
  const palette = [
    '#215249', // 0: deepest inner teal shadow
    '#2f7254', // 1: cool emerald shadow
    '#4d9852', // 2: lush mid-tone leaf
    '#7fc24f', // 3: sunlit warm green
    '#c6e266', // 4: bright yellow-green rim highlight
  ];

  // Layered overlapping rounded-jagged leaf puffs
  const lobes = [
    { cx: 16, cy: 17, rx: 10.5, ry: 9.0, bias: 0.0 },
    { cx: 10, cy: 18, rx: 7.2, ry: 6.5, bias: -0.15 },
    { cx: 22, cy: 17, rx: 7.2, ry: 6.6, bias: 0.08 },
    { cx: 13, cy: 11, rx: 6.8, ry: 6.2, bias: 0.25 },
    { cx: 20, cy: 11, rx: 6.5, ry: 6.0, bias: 0.35 },
    { cx: 16, cy: 7, rx: 5.0, ry: 4.5, bias: 0.45 },
    { cx: 7, cy: 13, rx: 4.2, ry: 4.0, bias: 0.1 },
    { cx: 25, cy: 12, rx: 4.0, ry: 3.8, bias: 0.2 },
    { cx: 15, cy: 23, rx: 6.2, ry: 4.4, bias: -0.35 },
  ];

  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      let bestDist = 99;
      let bestBias = 0;
      let hit = false;

      for (let i = 0; i < lobes.length; i++) {
        const l = lobes[i];
        const dx = (x - l.cx) / l.rx;
        const dy = (y - l.cy) / l.ry;
        const angle = Math.atan2(dy, dx);
        // Serrated organic leaf rim
        const jag = 0.12 * Math.sin(angle * 7.0 + i * 1.9) + 0.06 * Math.cos(angle * 13.0 - i);
        const d = Math.sqrt(dx * dx + dy * dy) + jag;
        if (d <= 1.0) {
          hit = true;
          if (d < bestDist) {
            bestDist = d;
            bestBias = l.bias;
          }
        }
      }

      if (!hit) continue;

      // Occasional tiny inner sky gap for lacy silhouette
      const edgeNoise = rng();
      if (bestDist > 0.86 && edgeNoise < 0.28) continue;

      // Compute painted cel shade: top + right + outer rim lighter, bottom + core teal-dark
      const heightLight = (1 - y / 31) * 0.62;
      const sideLight = (x / 31) * 0.16;
      const rimLift = (1 - bestDist) * 0.18;
      let val = heightLight + sideLight + rimLift + bestBias * 0.35 + (edgeNoise - 0.5) * 0.18;

      // Darken underside outer pixels for crisp hand-drawn silhouette definition
      if (y > 22 && bestDist > 0.65) val -= 0.25;

      const idx = Math.max(0, Math.min(4, Math.floor(val * 4.5)));
      px(ctx, x, y, palette[idx]);
    }
  }

  // Add crisp tiny individual pixel leaf tips poking out at perimeter
  const tips = [
    [5, 11, 3], [27, 10, 4], [12, 3, 4], [19, 3, 4], [8, 6, 3], [24, 6, 4],
    [3, 17, 2], [29, 16, 3], [11, 27, 0], [18, 27, 1], [6, 22, 1], [26, 21, 1],
  ];
  for (const [tx, ty, c] of tips) {
    px(ctx, tx, ty, palette[c], 1, 1);
  }

  return finalizeTexture(canvas, { color: true, repeat: false });
}

/**
 * 4b. Landmark spring-blossom canopy cluster (32x32):
 * Same lush serrated leaf cluster shape with bright golden-lime leaves
 * and delicate sunlit cream-peach blossom accents tucked among the tips.
 */
function createLandmarkLeafTexture() {
  const { canvas, ctx } = makePixelCanvas(32, 32);
  ctx.clearRect(0, 0, 32, 32);
  const rng = createRng(8844);

  const palette = [
    '#2a6144', // 0: cool emerald-teal shadow
    '#438a46', // 1: rich spring green
    '#74b542', // 2: vibrant meadow leaf
    '#b5d94b', // 3: luminous chartreuse
    '#e9f076', // 4: sun-drenched honey lime
  ];

  const lobes = [
    { cx: 16, cy: 17, rx: 10.6, ry: 9.0, bias: 0.05 },
    { cx: 9.5, cy: 18, rx: 7.4, ry: 6.4, bias: -0.1 },
    { cx: 22.5, cy: 17, rx: 7.4, ry: 6.6, bias: 0.1 },
    { cx: 13, cy: 10.5, rx: 7.0, ry: 6.2, bias: 0.25 },
    { cx: 20, cy: 10.5, rx: 6.6, ry: 6.0, bias: 0.35 },
    { cx: 16, cy: 7, rx: 5.2, ry: 4.5, bias: 0.45 },
    { cx: 6.5, cy: 13, rx: 4.2, ry: 4.0, bias: 0.1 },
    { cx: 25.5, cy: 12, rx: 4.2, ry: 3.8, bias: 0.25 },
    { cx: 16, cy: 23, rx: 6.4, ry: 4.6, bias: -0.3 },
  ];

  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      let bestDist = 99;
      let bestBias = 0;
      let hit = false;

      for (let i = 0; i < lobes.length; i++) {
        const l = lobes[i];
        const dx = (x - l.cx) / l.rx;
        const dy = (y - l.cy) / l.ry;
        const angle = Math.atan2(dy, dx);
        const jag = 0.11 * Math.sin(angle * 7.0 + i * 2.1) + 0.06 * Math.cos(angle * 12.0);
        const d = Math.sqrt(dx * dx + dy * dy) + jag;
        if (d <= 1.0) {
          hit = true;
          if (d < bestDist) {
            bestDist = d;
            bestBias = l.bias;
          }
        }
      }
      if (!hit) continue;
      const n = rng();
      if (bestDist > 0.87 && n < 0.25) continue;

      const heightLight = (1 - y / 31) * 0.62;
      const sideLight = (x / 31) * 0.16;
      const rimLift = (1 - bestDist) * 0.18;
      let val = heightLight + sideLight + rimLift + bestBias * 0.35 + (n - 0.5) * 0.16;
      if (y > 22 && bestDist > 0.64) val -= 0.25;

      const idx = Math.max(0, Math.min(4, Math.floor(val * 4.5)));
      px(ctx, x, y, palette[idx]);
    }
  }

  // Delicate warm sunlit blossom flecks (cream & pale peach-gold)
  const blossoms = [
    [13, 9], [19, 8], [16, 13], [22, 13], [10, 14], [15, 6], [23, 9],
  ];
  for (const [bx, by] of blossoms) {
    px(ctx, bx, by, '#fff4d9', 2, 1);
    px(ctx, bx, by - 1, '#ffd9c2', 1, 1);
  }

  return finalizeTexture(canvas, { color: true, repeat: false });
}

/**
 * 4c. Pine / cedar bough alpha-cutout texture (32x32):
 * Drooping serrated needle fans with rich forest teal shadows and warm sage-olive tips.
 */
function createPineBoughTexture() {
  const { canvas, ctx } = makePixelCanvas(32, 32);
  ctx.clearRect(0, 0, 32, 32);
  const rng = createRng(5198);

  const palette = [
    '#163d39', // 0: deep pine shadow
    '#1f5448', // 1: cool spruce green
    '#2f7351', // 2: rich evergreen
    '#4b9356', // 3: sunlit pine
    '#79b45b', // 4: warm needle tips
  ];

  // Draw drooping fan shaped downward-pointing jagged frond
  for (let y = 2; y < 31; y++) {
    const t = (y - 2) / 28; // 0 top stem -> 1 drooping scalloped edge
    const maxHalfWidth = 3 + t * 13.5;
    for (let x = 0; x < 32; x++) {
      const dx = Math.abs(x - 15.5);
      // Deep sawtooth needle fingers along width and bottom edge
      const tooth = Math.sin((x - 15.5) * 0.95) * 2.1 + Math.cos(x * 1.9) * 0.9;
      const edgeLimit = maxHalfWidth + tooth * (0.4 + 0.6 * t);
      const bottomEdge = 25 + Math.sin(dx * 0.85) * 3.8 + (rng() > 0.5 ? 1 : 0);

      if (dx <= edgeLimit && y <= bottomEdge) {
        // Small breathing gaps near lower teeth
        if (y > 20 && dx > 4 && Math.abs(Math.sin(x * 1.2)) < 0.2 && rng() < 0.55) continue;

        const centerBias = 1 - dx / (maxHalfWidth + 2);
        let val = (1 - t) * 0.48 + centerBias * 0.34 + (rng() - 0.5) * 0.22;
        if (y >= bottomEdge - 2) val += 0.16; // bright sunlit rim tips
        if (y < 7) val -= 0.12; // shaded inside under stem

        const idx = Math.max(0, Math.min(4, Math.floor(val * 4.5)));
        px(ctx, x, y, palette[idx]);
      }
    }
  }

  return finalizeTexture(canvas, { color: true, repeat: false });
}

/**
 * 5a. Blob shadow texture (32x32): crisp Bayer 4x4 ordered dithered circular shadow.
 */
function createBlobShadowTexture() {
  const size = 32;
  const { canvas, ctx } = makePixelCanvas(size, size);
  ctx.clearRect(0, 0, size, size);

  const bayer4 = [
    [0, 8, 2, 10],
    [12, 4, 14, 6],
    [3, 11, 1, 9],
    [15, 7, 13, 5],
  ];

  const cx = (size - 1) / 2;
  const cy = (size - 1) / 2;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x - cx) / (size / 2);
      const dy = (y - cy) / (size / 2);
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist > 0.96) continue;

      // Subtle fine-stepped radial dappled shadow (soft pixel falloff, zero coarse confetti dots)
      const falloff = Math.max(0, 1 - dist / 0.96);
      const bayerT = (bayer4[y & 3][x & 3] + 0.5) / 16;
      const alpha =
        falloff > 0.58
          ? 0.42
          : falloff > 0.34
            ? (bayerT < 0.72 ? 0.30 : 0.20)
            : falloff > 0.14
              ? (bayerT < 0.48 ? 0.18 : 0.08)
              : 0;

      if (alpha > 0.01) {
        ctx.fillStyle = `rgba(18, 44, 38, ${alpha})`;
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  return finalizeTexture(canvas, { color: true, repeat: false });
}

/**
 * 5b. Fluffy Ghibli pixel cumulus cloud texture (64x32).
 */
function createCloudTexture() {
  const w = 64;
  const h = 32;
  const { canvas, ctx } = makePixelCanvas(w, h);
  ctx.clearRect(0, 0, w, h);

  const puffs = [
    { cx: 14, cy: 20, rx: 10, ry: 7 },
    { cx: 24, cy: 15, rx: 12, ry: 10 },
    { cx: 36, cy: 12, rx: 13, ry: 11 },
    { cx: 47, cy: 17, rx: 11, ry: 9 },
    { cx: 54, cy: 21, rx: 8, ry: 6 },
    { cx: 32, cy: 21, rx: 22, ry: 7 },
  ];

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // Soft flat cumulus base
      if (y > 25) continue;

      let inside = false;
      let topShade = 0;
      for (const p of puffs) {
        const dx = (x - p.cx) / p.rx;
        const dy = (y - p.cy) / p.ry;
        const d = dx * dx + dy * dy;
        if (d <= 1.0) {
          inside = true;
          topShade = Math.max(topShade, 1 - (y - (p.cy - p.ry)) / (p.ry * 2));
        }
      }

      if (!inside) continue;

      // Painted Ghibli cloud lighting: bright cream top, soft cool blue-lavender underside
      let color = '#ffffff';
      if (y >= 22) {
        color = '#c7d6e8';
      } else if (y >= 19 || topShade < 0.34) {
        color = '#dfe9f4';
      } else if (topShade < 0.62) {
        color = '#f4f6fa';
      } else {
        color = '#fffdf7';
      }

      px(ctx, x, y, color);
    }
  }

  return finalizeTexture(canvas, { color: true, repeat: false });
}

/**
 * 5c. Crisp tiny pixel pollen/petal sprite (8x8).
 */
function createPollenTexture() {
  const { canvas, ctx } = makePixelCanvas(8, 8);
  ctx.clearRect(0, 0, 8, 8);
  px(ctx, 2, 2, '#fffbe6', 4, 4);
  px(ctx, 3, 1, '#fff6d1', 2, 6);
  px(ctx, 1, 3, '#fff6d1', 6, 2);
  px(ctx, 3, 3, '#ffffff', 2, 2);
  return finalizeTexture(canvas, { color: true, repeat: false });
}

/**
 * 4d. Autumn jagged leaf cluster helper (used for golden-amber and vermilion-red variants).
 */
function createAutumnLeafTexture(palette, seed) {
  const { canvas, ctx } = makePixelCanvas(32, 32);
  ctx.clearRect(0, 0, 32, 32);
  const rng = createRng(seed);

  const lobes = [
    { cx: 16, cy: 17, rx: 10.6, ry: 9.0, bias: 0.05 },
    { cx: 9.5, cy: 18, rx: 7.4, ry: 6.4, bias: -0.1 },
    { cx: 22.5, cy: 17, rx: 7.4, ry: 6.6, bias: 0.1 },
    { cx: 13, cy: 10.5, rx: 7.0, ry: 6.2, bias: 0.25 },
    { cx: 20, cy: 10.5, rx: 6.6, ry: 6.0, bias: 0.35 },
    { cx: 16, cy: 7, rx: 5.2, ry: 4.5, bias: 0.45 },
    { cx: 6.5, cy: 13, rx: 4.2, ry: 4.0, bias: 0.1 },
    { cx: 25.5, cy: 12, rx: 4.2, ry: 3.8, bias: 0.25 },
    { cx: 16, cy: 23, rx: 6.4, ry: 4.6, bias: -0.3 },
  ];

  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      let bestDist = 99;
      let bestBias = 0;
      let hit = false;
      for (let i = 0; i < lobes.length; i++) {
        const l = lobes[i];
        const dx = (x - l.cx) / l.rx;
        const dy = (y - l.cy) / l.ry;
        const angle = Math.atan2(dy, dx);
        const jag = 0.12 * Math.sin(angle * 7.0 + i * 2.1) + 0.06 * Math.cos(angle * 12.0);
        const d = Math.sqrt(dx * dx + dy * dy) + jag;
        if (d <= 1.0) {
          hit = true;
          if (d < bestDist) {
            bestDist = d;
            bestBias = l.bias;
          }
        }
      }
      if (!hit) continue;
      const n = rng();
      if (bestDist > 0.87 && n < 0.26) continue;

      const heightLight = (1 - y / 31) * 0.62;
      const sideLight = (x / 31) * 0.16;
      const rimLift = (1 - bestDist) * 0.18;
      let val = heightLight + sideLight + rimLift + bestBias * 0.34 + (n - 0.5) * 0.18;
      if (y > 22 && bestDist > 0.64) val -= 0.25;
      const idx = Math.max(0, Math.min(4, Math.floor(val * 4.5)));
      px(ctx, x, y, palette[idx]);
    }
  }

  return finalizeTexture(canvas, { color: true, repeat: false });
}

/**
 * 4e. Snow-dusted pine bough (32x32) for high-altitude alpine spruce trees.
 */
function createPineSnowBoughTexture() {
  const { canvas, ctx } = makePixelCanvas(32, 32);
  ctx.clearRect(0, 0, 32, 32);
  const rng = createRng(6204);

  const greenPal = ['#163b3e', '#20514b', '#306d57', '#488961', '#67a470'];
  const snowPal = ['#c7daee', '#ddeaf7', '#f1f7fd', '#ffffff'];

  for (let y = 2; y < 31; y++) {
    const t = (y - 2) / 28;
    const maxHalfWidth = 3 + t * 13.5;
    for (let x = 0; x < 32; x++) {
      const dx = Math.abs(x - 15.5);
      const tooth = Math.sin((x - 15.5) * 0.95) * 2.1 + Math.cos(x * 1.9) * 0.9;
      const edgeLimit = maxHalfWidth + tooth * (0.4 + 0.6 * t);
      const bottomEdge = 25 + Math.sin(dx * 0.85) * 3.8 + (rng() > 0.5 ? 1 : 0);

      if (dx <= edgeLimit && y <= bottomEdge) {
        if (y > 20 && dx > 4 && Math.abs(Math.sin(x * 1.2)) < 0.2 && rng() < 0.52) continue;

        // Crisp snow blanket draped across top/mid ridges of the pine bough
        const snowLine = 11 + Math.sin(x * 0.7) * 3.2 + (dx / (maxHalfWidth + 1)) * 4.0;
        if (y < snowLine && rng() > 0.14) {
          const si = y < snowLine - 5 ? 3 : y < snowLine - 2 ? 2 : rng() > 0.4 ? 1 : 0;
          px(ctx, x, y, snowPal[si]);
        } else {
          const centerBias = 1 - dx / (maxHalfWidth + 2);
          let val = (1 - t) * 0.45 + centerBias * 0.34 + (rng() - 0.5) * 0.22;
          const idx = Math.max(0, Math.min(4, Math.floor(val * 4.5)));
          px(ctx, x, y, greenPal[idx]);
        }
      }
    }
  }

  return finalizeTexture(canvas, { color: true, repeat: false });
}

/**
 * 4f. Coastal / riverside reed tuft (32x32) with tall arched blades & subtle cattail tips.
 */
function createReedTuftTexture() {
  const { canvas, ctx } = makePixelCanvas(32, 32);
  ctx.clearRect(0, 0, 32, 32);

  const shadesDark = ['#456348', '#5c7c52', '#7d9e5f', '#a7c072', '#c8d688'];
  const shadesWarm = ['#526f4c', '#6e8d58', '#90af66', '#b8cb78', '#d7dd8f'];

  drawBlade(ctx, 6, 31, 22, -4, 2, shadesDark);
  drawBlade(ctx, 10, 31, 28, -2, 2, shadesWarm);
  drawBlade(ctx, 15, 31, 30, 1, 2, shadesDark);
  drawBlade(ctx, 20, 31, 27, 3, 2, shadesWarm);
  drawBlade(ctx, 25, 31, 21, 5, 2, shadesDark);

  drawBlade(ctx, 12, 31, 18, -3, 2, shadesWarm);
  drawBlade(ctx, 18, 31, 22, 2, 2, shadesWarm);

  // Two cute pixel golden-brown cattail/seed heads
  px(ctx, 9, 4, '#8b5a2b', 2, 4);
  px(ctx, 9, 4, '#b57b3d', 1, 3);
  px(ctx, 21, 6, '#8b5a2b', 2, 4);
  px(ctx, 21, 6, '#b57b3d', 1, 3);

  for (let x = 6; x <= 25; x++) {
    px(ctx, x, 31, '#445e45');
  }

  return finalizeTexture(canvas, { color: true, repeat: false });
}

/**
 * 4g. Weathered timber plank texture (32x32) for wooden pixel bridges.
 */
function createBridgeWoodTexture() {
  const { canvas, ctx } = makePixelCanvas(32, 32);
  const rng = createRng(9331);

  ctx.fillStyle = '#8b6440';
  ctx.fillRect(0, 0, 32, 32);

  const plankCount = 4;
  const plankH = 8;
  const tones = ['#966d46', '#88613d', '#9e744c', '#7c5736'];

  for (let p = 0; p < plankCount; p++) {
    const y0 = p * plankH;
    ctx.fillStyle = tones[p];
    ctx.fillRect(0, y0, 32, plankH - 1);

    // Subtle wood grain lines
    for (let i = 0; i < 24; i++) {
      const gx = Math.floor(rng() * 32);
      const gy = y0 + Math.floor(rng() * (plankH - 1));
      px(ctx, gx, gy, rng() > 0.5 ? '#ae8359' : '#6c4b2f', 2 + Math.floor(rng() * 3), 1);
    }

    // Dark plank seam
    ctx.fillStyle = '#4a311d';
    ctx.fillRect(0, y0 + plankH - 1, 32, 1);

    // Iron pixel nails near ends
    px(ctx, 3, y0 + 2, '#3d3935');
    px(ctx, 3, y0 + 5, '#3d3935');
    px(ctx, 28, y0 + 2, '#3d3935');
    px(ctx, 28, y0 + 5, '#3d3935');
  }

  return finalizeTexture(canvas, { color: true, repeat: true });
}

/**
 * 6a. European Half-Timbered Tudor wall texture (32x32).
 * Variants: 'plain' | 'window' | 'lit'
 */
function createTudorWallTexture(variant = 'plain', seed = 10401) {
  const { canvas, ctx } = makePixelCanvas(32, 32);
  const rng = createRng(seed);

  // Warm cream plaster base with subtle stucco grain
  ctx.fillStyle = '#efe5cf';
  ctx.fillRect(0, 0, 32, 32);
  const plasterTones = ['#e5d9bf', '#f5ede0', '#dfd2b6', '#ebe0c9'];
  for (let i = 0; i < 160; i++) {
    px(
      ctx,
      Math.floor(rng() * 32),
      Math.floor(rng() * 32),
      plasterTones[Math.floor(rng() * plasterTones.length)],
      rng() > 0.7 ? 2 : 1,
      1
    );
  }

  const timberDark = '#4a301f';
  const timberMid = '#63412b';
  const timberHi = '#7a5237';

  // Horizontal & vertical outer beams + middle rail
  ctx.fillStyle = timberMid;
  ctx.fillRect(0, 0, 32, 3);
  ctx.fillRect(0, 15, 32, 2);
  ctx.fillRect(0, 29, 32, 3);
  ctx.fillRect(0, 0, 3, 32);
  ctx.fillRect(29, 0, 3, 32);
  ctx.fillRect(15, 0, 2, 15);

  // Dark bevel edges & wood highlights
  ctx.fillStyle = timberDark;
  ctx.fillRect(0, 2, 32, 1);
  ctx.fillRect(0, 29, 32, 1);
  ctx.fillRect(2, 0, 1, 32);
  ctx.fillRect(29, 0, 1, 32);
  for (let x = 3; x < 29; x += 4) {
    px(ctx, x, 1, timberHi);
    px(ctx, x, 30, timberHi);
  }

  // Diagonal bracing timbers on upper half
  if (variant === 'plain') {
    for (let i = 0; i < 11; i++) {
      px(ctx, 3 + i, 3 + i, timberMid, 2, 1);
      px(ctx, 27 - i, 3 + i, timberMid, 2, 1);
      px(ctx, 3 + i, 17 + i, timberMid, 2, 1);
      px(ctx, 27 - i, 17 + i, timberMid, 2, 1);
    }
    // Lower stone plinth accent
    ctx.fillStyle = '#b9b4a4';
    ctx.fillRect(0, 26, 32, 6);
    for (let x = 0; x < 32; x += 6) {
      px(ctx, x, 26, '#8e8a7c', 1, 6);
    }
  } else {
    // Classic European shuttered window centered at (11..20, 6..18)
    for (let i = 0; i < 6; i++) {
      px(ctx, 3 + i, 18 + i, timberMid, 2, 1);
      px(ctx, 27 - i, 18 + i, timberMid, 2, 1);
    }
    // Shutters (teal-blue classic Mondstadt shutters)
    ctx.fillStyle = '#3c717a';
    ctx.fillRect(7, 6, 4, 13);
    ctx.fillRect(21, 6, 4, 13);
    ctx.fillStyle = '#53919c';
    ctx.fillRect(8, 7, 2, 11);
    ctx.fillRect(22, 7, 2, 11);
    ctx.fillStyle = '#2b5259';
    for (let wy = 9; wy <= 16; wy += 3) {
      ctx.fillRect(7, wy, 4, 1);
      ctx.fillRect(21, wy, 4, 1);
    }

    // Window outer frame & wooden sill
    ctx.fillStyle = timberDark;
    ctx.fillRect(10, 5, 12, 15);
    if (variant === 'lit') {
      // Warm amber candle-lit panes
      ctx.fillStyle = '#ffcf6b';
      ctx.fillRect(11, 6, 10, 12);
      ctx.fillStyle = '#fff0b3';
      ctx.fillRect(12, 7, 3, 4);
      ctx.fillRect(17, 7, 3, 4);
      ctx.fillStyle = '#f2a43a';
      ctx.fillRect(12, 13, 8, 4);
    } else {
      // Reflective cool sky glass
      ctx.fillStyle = '#4e7994';
      ctx.fillRect(11, 6, 10, 12);
      ctx.fillStyle = '#89b9d1';
      ctx.fillRect(12, 7, 3, 4);
      ctx.fillRect(17, 7, 2, 3);
      ctx.fillStyle = '#36586e';
      ctx.fillRect(11, 14, 10, 4);
    }
    // Cross mullions
    ctx.fillStyle = timberDark;
    ctx.fillRect(15, 6, 2, 12);
    ctx.fillRect(11, 11, 10, 2);
    // Stone/wood flower box sill
    ctx.fillStyle = '#6f4c31';
    ctx.fillRect(9, 19, 14, 3);
    px(ctx, 11, 18, '#4f8a48', 2, 1);
    px(ctx, 15, 18, '#4f8a48', 3, 1);
    px(ctx, 19, 18, '#4f8a48', 2, 1);
    px(ctx, 12, 17, '#f28b79');
    px(ctx, 16, 17, '#ffdf6b');
    px(ctx, 20, 17, '#fff2e0');
  }

  return finalizeTexture(canvas, { color: true, repeat: true });
}

/**
 * 6a-ivy. Half-Timbered Tudor wall covered in climbing lush green ivy/moss vines (32x32).
 */
function createTudorIvyTexture(seed = 10911) {
  const { canvas, ctx } = makePixelCanvas(32, 32);
  const rng = createRng(seed);

  // Warm cream stucco base
  ctx.fillStyle = '#eee3cb';
  ctx.fillRect(0, 0, 32, 32);
  const plasterTones = ['#e2d5b9', '#f4ecde', '#dbd0b4', '#e8dcbe'];
  for (let i = 0; i < 120; i++) {
    px(ctx, Math.floor(rng() * 32), Math.floor(rng() * 32), plasterTones[Math.floor(rng() * plasterTones.length)]);
  }

  // Timber frame beams
  ctx.fillStyle = '#5e3e28';
  ctx.fillRect(0, 0, 32, 3);
  ctx.fillRect(0, 15, 32, 2);
  ctx.fillRect(0, 29, 32, 3);
  ctx.fillRect(0, 0, 3, 32);
  ctx.fillRect(29, 0, 3, 32);
  ctx.fillStyle = '#422a1b';
  ctx.fillRect(0, 2, 32, 1);
  ctx.fillRect(2, 0, 1, 32);

  // Teal shuttered window
  ctx.fillStyle = '#3b6d75';
  ctx.fillRect(7, 6, 4, 12);
  ctx.fillRect(21, 6, 4, 12);
  ctx.fillStyle = '#3d281a';
  ctx.fillRect(10, 5, 12, 14);
  ctx.fillStyle = '#4c7591';
  ctx.fillRect(11, 6, 10, 11);
  ctx.fillStyle = '#87b6d0';
  ctx.fillRect(12, 7, 3, 4);
  ctx.fillStyle = '#3d281a';
  ctx.fillRect(15, 6, 2, 11);
  ctx.fillRect(11, 11, 10, 2);

  // Lush creeping green ivy clusters climbing from bottom corners up to eaves!
  const ivyPal = ['#264f2c', '#356d38', '#4c8e43', '#6db04d', '#86c45a'];
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      // Climbing tendrils strongest on bottom, left & right edges, and top cornice
      const sideBias = Math.max(0, 1 - Math.min(x, 31 - x) / 9.5);
      const bottomBias = Math.max(0, (y - 16) / 16);
      const topBias = Math.max(0, (6 - y) / 6) * 0.65;
      const density = sideBias * 0.85 + bottomBias * 0.72 + topBias;
      if (density > 0.35 && rng() < density * 0.82) {
        const shade = Math.min(4, Math.floor((1 - y / 34) * 2.5 + rng() * 2.6));
        px(ctx, x, y, ivyPal[shade], rng() > 0.6 ? 2 : 1, rng() > 0.65 ? 2 : 1);
      }
    }
  }

  return finalizeTexture(canvas, { color: true, repeat: true });
}

/**
 * 6b. Cool slate-grey medieval ashlar castle stone masonry (64x64) matching Mondstadt reference.
 */
function createCastleStoneTexture() {
  const size = 64;
  const { canvas, ctx } = makePixelCanvas(size, size);
  const rng = createRng(11223);

  // Cool slate mortar background
  ctx.fillStyle = '#68737b';
  ctx.fillRect(0, 0, size, size);

  const stoneTones = [
    '#b8c2c9',
    '#acb6be',
    '#c4cdd4',
    '#9faab3',
    '#b2bcc4',
    '#96a1aa',
    '#bcc5cc',
  ];

  const rows = [
    { y: 0, h: 8, offset: 0 },
    { y: 8, h: 8, offset: 6 },
    { y: 16, h: 8, offset: 3 },
    { y: 24, h: 8, offset: 9 },
    { y: 32, h: 8, offset: 1 },
    { y: 40, h: 8, offset: 7 },
    { y: 48, h: 8, offset: 4 },
    { y: 56, h: 8, offset: 10 },
  ];

  for (const r of rows) {
    let x = -r.offset;
    while (x < size) {
      const w = 10 + Math.floor(rng() * 7);
      const isAccentDark = rng() < 0.16;
      const tone = isAccentDark ? '#8c97a0' : stoneTones[Math.floor(rng() * stoneTones.length)];
      const bx = x + 1;
      const bw = w - 1;

      ctx.fillStyle = tone;
      ctx.fillRect(bx, r.y + 1, bw, r.h - 1);
      // Cool top bevel catchlight
      ctx.fillStyle = isAccentDark ? '#a4aeb6' : '#d8e0e6';
      ctx.fillRect(bx, r.y + 1, bw, 1);
      // Deep bottom chisel shadow
      ctx.fillStyle = isAccentDark ? '#68727a' : '#7f8992';
      ctx.fillRect(bx, r.y + r.h - 1, bw, 1);
      // Left seam shading
      ctx.fillStyle = isAccentDark ? '#78828a' : '#959fa8';
      ctx.fillRect(bx, r.y + 2, 1, r.h - 3);

      x += w;
    }
  }

  for (let i = 0; i < 190; i++) {
    px(ctx, Math.floor(rng() * size), Math.floor(rng() * size), rng() > 0.48 ? '#cfd7de' : '#8a949d');
  }
  for (let i = 0; i < 28; i++) {
    px(ctx, Math.floor(rng() * size), 54 + Math.floor(rng() * 10), rng() > 0.45 ? '#5e6a6e' : '#4e6a50');
  }

  return finalizeTexture(canvas, { color: true, repeat: true });
}

/**
 * 6b-plinth. Dark mossy cool slate foundation masonry (64x64) for battered fortress plinths.
 */
function createCastlePlinthTexture() {
  const size = 64;
  const { canvas, ctx } = makePixelCanvas(size, size);
  const rng = createRng(44921);

  ctx.fillStyle = '#323a40';
  ctx.fillRect(0, 0, size, size);

  const tones = ['#5a646b', '#505960', '#657077', '#485158', '#566066', '#404950'];
  const rows = [
    { y: 0, h: 12, offset: 0 },
    { y: 12, h: 12, offset: 9 },
    { y: 24, h: 14, offset: 4 },
    { y: 38, h: 14, offset: 12 },
    { y: 52, h: 12, offset: 6 },
  ];

  for (const r of rows) {
    let x = -r.offset;
    while (x < size) {
      const w = 14 + Math.floor(rng() * 9);
      const tone = tones[Math.floor(rng() * tones.length)];
      ctx.fillStyle = tone;
      ctx.fillRect(x + 1, r.y + 1, w - 1, r.h - 1);
      ctx.fillStyle = '#758087';
      ctx.fillRect(x + 1, r.y + 1, w - 1, 1);
      ctx.fillStyle = '#353d42';
      ctx.fillRect(x + 1, r.y + r.h - 1, w - 1, 1);
      x += w;
    }
  }

  for (let i = 0; i < 130; i++) {
    const mx = Math.floor(rng() * size);
    const my = Math.floor(30 + rng() * 34);
    if (rng() < (my - 26) / 36) {
      px(ctx, mx, my, rng() > 0.45 ? '#3e6344' : '#2d4b33', rng() > 0.7 ? 2 : 1, 1);
    }
  }
  for (let i = 0; i < 140; i++) {
    px(ctx, Math.floor(rng() * size), Math.floor(rng() * size), rng() > 0.5 ? '#6e7880' : '#3a4248');
  }

  return finalizeTexture(canvas, { color: true, repeat: true });
}

/**
 * 6c. Layered scalloped roof tile texture (32x32).
 * Supports terracotta (red-orange), Mondstadt slate teal, and burgundy winery red.
 */
function createRoofTileTexture(palette, seed = 12345) {
  const { canvas, ctx } = makePixelCanvas(32, 32);
  const rng = createRng(seed);

  ctx.fillStyle = palette[1];
  ctx.fillRect(0, 0, 32, 32);

  const rowH = 8;
  const tileW = 8;
  for (let row = 0; row < 4; row++) {
    const y0 = row * rowH;
    const shift = (row % 2) * 4;
    for (let tx = -4; tx < 36; tx += tileW) {
      const shade = palette[1 + Math.floor(rng() * 3)];
      ctx.fillStyle = shade;
      ctx.fillRect(tx + shift, y0, tileW - 1, rowH - 1);
      // Highlight ridge
      ctx.fillStyle = palette[4];
      ctx.fillRect(tx + shift + 1, y0 + 1, tileW - 3, 2);
      // Deep shadow under scalloped lip
      ctx.fillStyle = palette[0];
      ctx.fillRect(tx + shift, y0 + rowH - 2, tileW, 2);
      ctx.fillRect(tx + shift + tileW - 1, y0, 1, rowH);
    }
  }

  return finalizeTexture(canvas, { color: true, repeat: true });
}

/**
 * 6d. Warm cream-gray cobblestone paving texture (32x32 seamless).
 */
function createCobblestoneTexture(mortar = '#8e9699', stones = ['#cbd0d1', '#bfc5c7', '#d8dcdd', '#b2b9bc', '#c8ced0'], seed = 13579) {
  const { canvas, ctx } = makePixelCanvas(32, 32);
  const rng = createRng(seed);

  ctx.fillStyle = mortar;
  ctx.fillRect(0, 0, 32, 32);

  for (let row = 0; row < 6; row++) {
    const y = row * 5 + 1;
    const shift = (row % 2) * 3;
    for (let col = 0; col < 6; col++) {
      const x = (col * 6 + shift) % 32;
      const colHex = stones[Math.floor(rng() * stones.length)];
      ctx.fillStyle = colHex;
      ctx.fillRect(x, y, 4, 4);
      px(ctx, x, y, stones[2], 3, 1);
      if (x + 4 > 32) {
        ctx.fillRect(0, y, x + 4 - 32, 4);
      }
    }
  }

  return finalizeTexture(canvas, { color: true, repeat: true });
}

/**
 * 6e. Windmill cloth sail lattice texture (32x64).
 */
function createWindmillSailTexture() {
  const w = 32;
  const h = 64;
  const { canvas, ctx } = makePixelCanvas(w, h);

  // Bright warm cream woven linen canvas stretched cleanly across the entire sail
  ctx.fillStyle = '#fdf7e7';
  ctx.fillRect(0, 0, w, h);

  // Subtle woven linen cloth horizontal & vertical shading
  for (let y = 0; y < h; y += 2) {
    ctx.fillStyle = y % 4 === 0 ? '#f5ebd1' : '#fffaf0';
    ctx.fillRect(0, y, w, 1);
  }
  for (let x = 0; x < w; x += 4) {
    ctx.fillStyle = 'rgba(218, 200, 162, 0.28)';
    ctx.fillRect(x, 0, 1, h);
  }

  // Cheerful Mondstadt teal decorative cloth trim stripes
  ctx.fillStyle = '#53a5b0';
  ctx.fillRect(2, 0, 2, h);
  ctx.fillRect(w - 4, 0, 2, h);

  // Crisp slim brown timber lattice frame & rungs (never heavy dark holes!)
  ctx.fillStyle = '#734b2e';
  ctx.fillRect(0, 0, 2, h);
  ctx.fillRect(w - 2, 0, 2, h);
  ctx.fillRect(15, 0, 2, h);
  for (let y = 0; y < h; y += 8) {
    ctx.fillRect(0, y, w, 1);
  }
  ctx.fillRect(0, h - 2, w, 2);

  // Bright stitched highlight along outer edges of each cloth pane
  ctx.fillStyle = '#ffffff';
  for (let y = 2; y < h - 2; y += 8) {
    ctx.fillRect(4, y, 10, 1);
    ctx.fillRect(18, y, 9, 1);
  }

  return finalizeTexture(canvas, { color: true, repeat: false });
}

/**
 * 6f. Striped market stall awning texture (32x32).
 */
function createMarketAwningTexture(stripeHex, creamHex = '#f7efe0') {
  const { canvas, ctx } = makePixelCanvas(32, 32);
  for (let x = 0; x < 32; x += 8) {
    ctx.fillStyle = stripeHex;
    ctx.fillRect(x, 0, 4, 32);
    ctx.fillStyle = creamHex;
    ctx.fillRect(x + 4, 0, 4, 32);
  }
  // Darker valance shadow at front edge
  ctx.fillStyle = 'rgba(30, 22, 18, 0.22)';
  ctx.fillRect(0, 26, 32, 6);
  for (let x = 0; x < 32; x += 4) {
    px(ctx, x, 31, stripeHex, 2, 1);
  }
  return finalizeTexture(canvas, { color: true, repeat: false });
}

/**
 * 6g. Ornate 64x64 Gothic Rose Window for Cathedral facade.
 */
function createRoseWindowTexture() {
  const size = 64;
  const { canvas, ctx } = makePixelCanvas(size, size);
  ctx.clearRect(0, 0, size, size);

  const cx = 31.5;
  const cy = 31.5;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const r = Math.hypot(dx, dy);
      if (r > 30.5) continue;

      const angle = Math.atan2(dy, dx);
      const petal = Math.abs(Math.sin(angle * 6.0));
      const innerPetal = Math.abs(Math.cos(angle * 4.0));

      if (r > 27.2) {
        // Carved stone frame
        px(ctx, x, y, r > 29 ? '#8f8a7c' : '#cfc9b8');
      } else if (r > 25.0 || (r > 13.5 && r < 15.2) || (r > 5.8 && r < 7.2) || petal < 0.14) {
        // Dark lead tracery
        px(ctx, x, y, '#263038');
      } else if (r < 5.8) {
        // Radiant golden wind-star heart
        px(ctx, x, y, r < 3.0 ? '#fff6c7' : '#f5c24c');
      } else if (r < 13.5) {
        // Inner ring: glowing emerald-teal & gold
        px(ctx, x, y, innerPetal > 0.55 ? '#59d4cc' : '#3a86b8');
      } else {
        // Outer rose petals: ruby, sky-blue, gold & teal alternating
        const slice = Math.floor(((angle + Math.PI) / (Math.PI * 2)) * 12) % 4;
        const c =
          slice === 0 ? '#50c4cc' : slice === 1 ? '#e8b94d' : slice === 2 ? '#e0676c' : '#5e96d9';
        px(ctx, x, y, c);
      }
    }
  }

  return finalizeTexture(canvas, { color: true, repeat: false });
}

/**
 * 6h. Narrow Gothic lancet stained-glass window (16x48).
 */
function createStainedGlassTexture() {
  const w = 16;
  const h = 48;
  const { canvas, ctx } = makePixelCanvas(w, h);
  ctx.clearRect(0, 0, w, h);

  for (let y = 0; y < h; y++) {
    const inArch = y < 12;
    const halfW = inArch ? Math.sqrt(Math.max(0, 1 - Math.pow((12 - y) / 12, 2))) * 6.5 : 6.5;
    for (let x = 0; x < w; x++) {
      const dx = Math.abs(x - 7.5);
      if (dx > halfW + 1.5) continue;
      if (dx > halfW) {
        px(ctx, x, y, '#4a4a48');
      } else if (x === 7 || x === 8 || y % 10 === 0) {
        px(ctx, x, y, '#263038');
      } else {
        const band = Math.floor(y / 6) % 3;
        px(ctx, x, y, band === 0 ? '#5fd4cc' : band === 1 ? '#649ee3' : '#f2c557');
      }
    }
  }
  return finalizeTexture(canvas, { color: true, repeat: false });
}

/**
 * 6i. Alpha-cutout vineyard grapevine trellis texture (32x32, alphaTest: 0.5).
 */
function createGrapevineTexture() {
  const { canvas, ctx } = makePixelCanvas(32, 32);
  ctx.clearRect(0, 0, 32, 32);
  const rng = createRng(15921);

  // Wooden trellis frame posts & crossbars
  ctx.fillStyle = '#5c3d24';
  ctx.fillRect(2, 4, 2, 28);
  ctx.fillRect(28, 4, 2, 28);
  ctx.fillRect(0, 6, 32, 2);
  ctx.fillRect(0, 16, 32, 2);
  ctx.fillRect(0, 24, 32, 2);

  // Lush serrated emerald grapevine foliage
  const greens = ['#265c36', '#387d3e', '#529e44', '#79bd4d'];
  for (let i = 0; i < 190; i++) {
    const x = 1 + Math.floor(rng() * 30);
    const y = 1 + Math.floor(rng() * 23);
    if (y > 19 && rng() > 0.55) continue;
    px(ctx, x, y, greens[Math.floor(rng() * greens.length)], rng() > 0.55 ? 2 : 1, rng() > 0.65 ? 2 : 1);
  }

  // Hanging clusters of deep-purple sunset grapes!
  const clusters = [
    [8, 18], [16, 15], [23, 19], [12, 12],
  ];
  for (const [cx, cy] of clusters) {
    px(ctx, cx, cy, '#522563', 3, 2);
    px(ctx, cx - 1, cy + 1, '#78348a', 2, 2);
    px(ctx, cx + 1, cy + 2, '#9a4bab', 1, 2);
    px(ctx, cx, cy + 3, '#5e2970', 2, 2);
    px(ctx, cx + 1, cy + 1, '#c46dd4');
  }

  return finalizeTexture(canvas, { color: true, repeat: false });
}

/**
 * 6j. Mondstadt-inspired teal & cream fluttering banner flag (16x32).
 */
function createBannerTealTexture() {
  const w = 16;
  const h = 32;
  const { canvas, ctx } = makePixelCanvas(w, h);
  ctx.clearRect(0, 0, w, h);

  // Swallowtail banner silhouette
  for (let y = 0; y < h; y++) {
    const notch = y > 24 ? (y - 24) * 0.9 : 0;
    for (let x = 1; x < w - 1; x++) {
      if (y > 24 && Math.abs(x - 7.5) < notch) continue;
      if (x === 1 || x === w - 2 || y === 0) {
        px(ctx, x, y, '#ebd28a'); // Gold trim border
      } else {
        px(ctx, x, y, y % 2 === 0 ? '#2f8c96' : '#287d87');
      }
    }
  }

  // Minimalist stylized wind-wing emblem in cream white
  const cream = '#f5f2e6';
  px(ctx, 7, 6, cream, 2, 14);
  px(ctx, 5, 8, cream, 2, 3);
  px(ctx, 9, 8, cream, 2, 3);
  px(ctx, 4, 11, cream, 2, 2);
  px(ctx, 10, 11, cream, 2, 2);
  px(ctx, 6, 14, cream, 4, 2);
  px(ctx, 7, 4, '#ffd978', 2, 2);

  return finalizeTexture(canvas, { color: true, repeat: false });
}

/**
 * 6k. Mondstadt royal crimson & gold swallowtail hanging banner (16x36) for Great Gate towers.
 */
function createBannerCrimsonTexture() {
  const w = 16;
  const h = 36;
  const { canvas, ctx } = makePixelCanvas(w, h);
  ctx.clearRect(0, 0, w, h);

  for (let y = 0; y < h; y++) {
    const notch = y > 28 ? (y - 28) * 0.85 : 0;
    for (let x = 1; x < w - 1; x++) {
      if (y > 28 && Math.abs(x - 7.5) < notch) continue;
      if (x === 1 || x === w - 2 || y === 0 || y === 1) {
        px(ctx, x, y, y === 0 ? '#f7dfa0' : '#dec06f');
      } else if (x === 2 || x === w - 3) {
        px(ctx, x, y, '#6e161b');
      } else {
        px(ctx, x, y, y % 2 === 0 ? '#9e2329' : '#8d1e24');
      }
    }
  }

  // Stylized gold-and-cream wind-crest emblem
  const gold = '#f0d484';
  const cream = '#faf4e1';
  px(ctx, 7, 5, gold, 2, 2);
  px(ctx, 7, 8, cream, 2, 16);
  px(ctx, 5, 10, gold, 2, 3);
  px(ctx, 9, 10, gold, 2, 3);
  px(ctx, 4, 13, cream, 2, 2);
  px(ctx, 10, 13, cream, 2, 2);
  px(ctx, 6, 17, gold, 4, 2);
  px(ctx, 5, 22, gold, 6, 1);

  return finalizeTexture(canvas, { color: true, repeat: false });
}

/**
 * 6a-emissive. Pure emissive mask matching createTudorWallTexture('lit'):
 * pitch black everywhere EXCEPT warm amber glowing window glass panes!
 */
function createTudorWindowEmissiveTexture() {
  const { canvas, ctx } = makePixelCanvas(32, 32);
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, 32, 32);

  // Exact pane interior matching createTudorWallTexture ('lit')
  ctx.fillStyle = '#ffbe4d';
  ctx.fillRect(11, 6, 10, 12);
  ctx.fillStyle = '#fff0b3';
  ctx.fillRect(12, 7, 3, 4);
  ctx.fillRect(17, 7, 3, 4);
  ctx.fillStyle = '#f29f33';
  ctx.fillRect(12, 13, 8, 4);

  // Mask out dark cross mullions
  ctx.fillStyle = '#000000';
  ctx.fillRect(15, 6, 2, 12);
  ctx.fillRect(11, 11, 10, 2);

  return finalizeTexture(canvas, { color: true, repeat: true });
}

/**
 * Generate and return all procedural pixel-art textures used across the valley,
 * continent, Mondstadt citadel, and satellite villages.
 */
export function createPixelTextures() {
  const textures = {
    groundDetail: createGroundDetailTexture(),
    groundAtlas: createGroundAtlasTexture(),
    rock: createRockTexture(),
    bark: createBarkTexture(),
    grassA: createGrassTextureA(),
    grassB: createGrassTextureB(),
    grassFlower: createGrassFlowerTexture(),
    reedTuft: createReedTuftTexture(),
    broadleaf: createBroadleafTexture(),
    landmarkLeaf: createLandmarkLeafTexture(),
    autumnLeafGold: createAutumnLeafTexture(
      ['#783b18', '#a85a1c', '#d88b26', '#f2be38', '#ffe36e'],
      7919
    ),
    autumnLeafRed: createAutumnLeafTexture(
      ['#5c1f1a', '#8f2d1e', '#c74824', '#e86f30', '#f79c4b'],
      8123
    ),
    pineBough: createPineBoughTexture(),
    pineSnowBough: createPineSnowBoughTexture(),
    bridgeWood: createBridgeWoodTexture(),
    blobShadow: createBlobShadowTexture(),
    cloud: createCloudTexture(),
    pollen: createPollenTexture(),
    // Architectural pixel-art textures
    tudorPlain: createTudorWallTexture('plain', 10401),
    tudorWindow: createTudorWallTexture('window', 10427),
    tudorWindowIvy: createTudorIvyTexture(10911),
    tudorWindowLit: createTudorWallTexture('lit', 10459),
    tudorWindowLitEmissive: createTudorWindowEmissiveTexture(),
    castleStone: createCastleStoneTexture(),
    castlePlinthStone: createCastlePlinthTexture(),
    roofTerracotta: createRoofTileTexture(
      ['#8a2f1d', '#bf482b', '#d95e37', '#e67141', '#f59862'],
      12301
    ),
    roofTeal: createRoofTileTexture(
      ['#244147', '#355f66', '#43737a', '#53868d', '#71a8ae'],
      12377
    ),
    roofCathedralSlate: createRoofTileTexture(
      ['#1a222b', '#27323f', '#32404f', '#3e5062', '#576d82'],
      12399
    ),
    roofBurgundy: createRoofTileTexture(
      ['#521b26', '#732735', '#913242', '#a83d4f', '#c95c6b'],
      12413
    ),
    cobblestone: createCobblestoneTexture(),
    cobblestoneOchre: createCobblestoneTexture(
      '#c7b58d',
      ['#e8d8b2', '#e0cfa6', '#eee1bf', '#d9c599', '#e5d4ac'],
      13881
    ),
    windmillSail: createWindmillSailTexture(),
    awningRed: createMarketAwningTexture('#cc473b'),
    awningBlue: createMarketAwningTexture('#3c7cb8'),
    awningGreen: createMarketAwningTexture('#479458'),
    roseWindow: createRoseWindowTexture(),
    stainedGlass: createStainedGlassTexture(),
    grapevine: createGrapevineTexture(),
    bannerTeal: createBannerTealTexture(),
    bannerCrimson: createBannerCrimsonTexture(),
  };

  textures.dispose = () => {
    for (const [key, val] of Object.entries(textures)) {
      if (key !== 'dispose' && val && typeof val.dispose === 'function') {
        val.dispose();
      }
    }
  };

  return textures;
}
