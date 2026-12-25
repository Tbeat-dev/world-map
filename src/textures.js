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

// ============================================================================
// HEIGHT-BUFFER-FIRST PIXEL ART ARCHITECTURAL ENGINE
// Draws directly into Float32Array height + Int32Array ID buffers first, then
// bakes crisp 5-color albedo + matching grayscale bumpMap with seamless wrap!
// ZERO ctx.arc, ZERO ctx.shadowBlur, ZERO smooth gradients, ZERO #000000 ink!
// ============================================================================

const BAYER_2X2 = [
  [-0.375, 0.125],
  [0.375, -0.125],
];

function bayer2x2(x, y) {
  return BAYER_2X2[y & 1][x & 1];
}

function wrapCoord(v, size) {
  const m = v % size;
  return m < 0 ? m + size : m;
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function clampRange(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function hexToRgbBytes(hex) {
  const clean = hex.charAt(0) === '#' ? hex.slice(1) : hex;
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function hash2i(x, y, seed = 17) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) | 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function valueNoise2DPeriodic(x, y, periodX, periodY, seed) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const wx0 = wrapCoord(x0, periodX);
  const wx1 = wrapCoord(x0 + 1, periodX);
  const wy0 = wrapCoord(y0, periodY);
  const wy1 = wrapCoord(y0 + 1, periodY);
  const a = hash2i(wx0, wy0, seed);
  const b = hash2i(wx1, wy0, seed);
  const c = hash2i(wx0, wy1, seed);
  const d = hash2i(wx1, wy1, seed);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

function tileJitterValue(id, amp = 0.08, seed = 91) {
  return (hash2i(id | 0, (id * 3 + 7) | 0, seed) - 0.5) * 2 * amp;
}

/**
 * Signed distance to a rounded axis-aligned box (negative inside, positive outside).
 */
function roundedBoxSDF(pxVal, pyVal, halfW, halfH, radius) {
  const qx = Math.abs(pxVal) - (halfW - radius);
  const qy = Math.abs(pyVal) - (halfH - radius);
  const ox = Math.max(qx, 0);
  const oy = Math.max(qy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - radius;
}

/**
 * Core Height-Buffer-First Pixel Art Baker.
 * Outputs pixel-matched `albedoTex` (Nearest mag + NearestMipmapLinear min + Anisotropy)
 * and `bumpTex` (grayscale height, NoColorSpace, LinearFilter, seamless RepeatWrapping).
 */
export function bakeFromHeight(w, h, heightBuf, idBuf, palette5, cfg = {}) {
  const lightX = cfg.lightX ?? 2.2;
  const lightY = cfg.lightY ?? 2.6;
  const bayerStrength = cfg.bayerStrength ?? 0.14;
  const creviceTh = cfg.creviceTh ?? 0.10;
  const edgeTh = cfg.edgeTh ?? 0.24;
  const edgeHeightMax = cfg.edgeHeightMax ?? 0.42;
  const bevelStrength = cfg.bevelStrength ?? 0.42;
  const jitterAmp = cfg.jitterAmp ?? 0.06;
  const jitterSeed = cfg.jitterSeed ?? 313;
  const maxAniso = Math.max(1, Math.min(4, cfg.maxAnisotropy || 4));
  const pixelOverride = typeof cfg.pixelOverride === 'function' ? cfg.pixelOverride : null;

  const palRgb = palette5.map(hexToRgbBytes);

  const albedoCanvas = makePixelCanvas(w, h).canvas;
  const albedoCtx = albedoCanvas.getContext('2d');
  albedoCtx.imageSmoothingEnabled = false;
  const albedoImg = albedoCtx.createImageData(w, h);
  const aData = albedoImg.data;

  const bumpCanvas = makePixelCanvas(w, h).canvas;
  const bumpCtx = bumpCanvas.getContext('2d');
  bumpCtx.imageSmoothingEnabled = false;
  const bumpImg = bumpCtx.createImageData(w, h);
  const bData = bumpImg.data;

  const H = (x, y) => heightBuf[wrapCoord(y, h) * w + wrapCoord(x, w)];

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const hv = heightBuf[idx];
      const dx = H(x + 1, y) - H(x - 1, y);
      const dy = H(x, y + 1) - H(x, y - 1);
      const sun = clampRange(-dx * lightX - dy * lightY, -1.0, 1.0);
      const bayer = bayerStrength * bayer2x2(x, y);
      const gradSq = dx * dx + dy * dy;
      const isCrevice = hv < creviceTh || (gradSq > edgeTh && hv < edgeHeightMax);

      let rgb;
      if (isCrevice) {
        rgb = palRgb[0];
      } else {
        const id = idBuf ? idBuf[idx] : 0;
        const jit = tileJitterValue(id, jitterAmp, jitterSeed);
        const shade = clamp01(hv * 0.55 + 0.30 + sun * bevelStrength + jit + bayer);
        const stepIdx = shade < 0.28 ? 1 : shade < 0.54 ? 2 : shade < 0.78 ? 3 : 4;
        rgb = palRgb[stepIdx];
      }

      if (pixelOverride) {
        const ov = pixelOverride(x, y, idx, hv, isCrevice, idBuf ? idBuf[idx] : 0, rgb);
        if (ov) rgb = ov;
      }

      const p = idx * 4;
      aData[p] = rgb[0];
      aData[p + 1] = rgb[1];
      aData[p + 2] = rgb[2];
      aData[p + 3] = 255;

      const bByte = Math.round(clamp01(hv) * 255);
      bData[p] = bByte;
      bData[p + 1] = bByte;
      bData[p + 2] = bByte;
      bData[p + 3] = 255;
    }
  }

  albedoCtx.putImageData(albedoImg, 0, 0);
  bumpCtx.putImageData(bumpImg, 0, 0);

  const albedoTex = new THREE.CanvasTexture(albedoCanvas);
  albedoTex.colorSpace = THREE.SRGBColorSpace;
  albedoTex.magFilter = THREE.NearestFilter;
  albedoTex.minFilter = THREE.NearestMipmapLinearFilter;
  albedoTex.generateMipmaps = true;
  albedoTex.wrapS = THREE.RepeatWrapping;
  albedoTex.wrapT = THREE.RepeatWrapping;
  albedoTex.anisotropy = maxAniso;
  albedoTex.needsUpdate = true;

  const bumpTex = new THREE.CanvasTexture(bumpCanvas);
  bumpTex.colorSpace = THREE.NoColorSpace;
  bumpTex.magFilter = THREE.LinearFilter;
  bumpTex.minFilter = THREE.LinearFilter;
  bumpTex.generateMipmaps = false;
  bumpTex.wrapS = THREE.RepeatWrapping;
  bumpTex.wrapT = THREE.RepeatWrapping;
  bumpTex.needsUpdate = true;

  return { albedoTex, bumpTex, albedoCanvas, bumpCanvas };
}

/**
 * 1) ROOF TILE (128x128, 8 cols x 8 rows, 16x16px staggered scallop roof tiles).
 * Slight downward taper, rounded bottom corners (3-4px), 2px vertical shadow groove (0.04),
 * 2-3px overlap gap (0.0), concave parabola across X (0.62 -> 0.88 -> 0.62), raised thick
 * bottom nose lip (0.96), ±0.14 per-tile jitter, and 12% crisp 1px crack / ±1px Y wobble.
 */
const ROOF_PALETTE_AMBER = ['#241108', '#5c2c16', '#9e5726', '#d4893b', '#f3c972'];
const ROOF_PALETTE_RED = ['#260e0b', '#632419', '#a64128', '#d6683e', '#f2a46d'];
const ROOF_PALETTE_SLATE = ['#111924', '#26384d', '#3e5e7a', '#648ca6', '#9cc2d4'];
const ROOF_PALETTE_WOOD = ['#1c110a', '#3d2415', '#6b4024', '#9c6336', '#cfa06b'];

function createHeightRoofTileSet(palette5, seed = 42101, maxAnisotropy = 4) {
  const w = 128;
  const h = 128;
  const cols = 8;
  const rows = 8;
  const tileW = 16;
  const tileH = 16;
  const heightBuf = new Float32Array(w * h);
  const idBuf = new Int32Array(w * h);

  // Fill background deep overlap void
  heightBuf.fill(0.0);

  // Precompute per-tile Y wobble (±1px) and crack config (12% chance)
  const tileShiftY = new Int8Array(cols * rows);
  const tileHasCrack = new Uint8Array(cols * rows);
  const tileCrackX = new Float32Array(cols * rows);
  const tileCrackSlope = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const tid = r * cols + c;
      const rnd = hash2i(c, r, seed);
      tileHasCrack[tid] = rnd < 0.12 ? 1 : 0;
      tileShiftY[tid] = rnd > 0.88 ? (hash2i(c + 5, r, seed) > 0.5 ? 1 : -1) : 0;
      tileCrackX[tid] = 4 + hash2i(c, r + 9, seed) * 8;
      tileCrackSlope[tid] = (hash2i(c + 3, r + 4, seed) - 0.5) * 0.45;
    }
  }

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      let bestH = 0.0;
      let bestId = 0;

      // Test current row & previous row so overlapping rounded tips layer naturally
      const baseRow = Math.floor(y / tileH);
      for (let dr = -1; dr <= 1; dr++) {
        const rr = wrapCoord(baseRow + dr, rows);
        const shiftX = (rr & 1) === 1 ? 8 : 0;
        const localYBase = y - (baseRow + dr) * tileH;
        const sx = wrapCoord(x - shiftX, w);
        const cc = Math.floor(sx / tileW);
        const tid = rr * cols + cc;
        const ly = localYBase - tileShiftY[tid];
        if (ly < 0 || ly >= tileH) continue;

        const lx = sx - cc * tileW; // 0..15 inside tile cell
        const vNorm = ly / (tileH - 1); // 0 top .. 1 bottom nose

        // Deep overlap gap (2-3px at bottom of cell)
        const noseEnd = tileH - 2.3;
        if (ly > noseEnd) continue;

        // Taper tile gently narrower toward bottom nose + leave 2px vertical shadow groove
        const halfW = 7.0 - vNorm * 0.95; // 7.0 top -> 6.05 bottom
        const cx = 7.5;
        const pxDist = lx - cx;
        const absX = Math.abs(pxDist);

        // Side groove (height 0.04)
        if (absX > halfW) {
          if (0.04 > bestH) {
            bestH = 0.04;
            bestId = tid;
          }
          continue;
        }

        // Rounded bottom corners (radius 3.5px) via SDF
        const cornerR = 3.5;
        if (ly > noseEnd - cornerR) {
          const rx = Math.max(0, absX - (halfW - cornerR));
          const ry = Math.max(0, ly - (noseEnd - cornerR));
          const cd = Math.hypot(rx, ry);
          if (cd > cornerR) {
            continue;
          }
        }

        // Parabolic lateral profile: slightly arched/concave lip (0.62 -> 0.88 -> 0.62)
        const uNorm = pxDist / Math.max(1, halfW); // -1..1
        let th = 0.88 - 0.26 * (uNorm * uNorm);

        // Slight top-to-bottom shingle slope so lower lip stands proud above next row
        th += vNorm * 0.08 - 0.05;

        // Thick bright catching nose rim (1-2px right above bottom cut!)
        if (ly >= noseEnd - 2.0) {
          th = Math.max(th, 0.96 - uNorm * uNorm * 0.14);
        }

        // Subtle shadow bevel at lateral 1px edge next to groove
        if (absX > halfW - 1.1) {
          th = Math.min(th, 0.34);
        }

        // Micro surface clay grain (±0.03)
        th += (hash2i(x, y, seed + 51) - 0.5) * 0.06;

        // 12% weathered crisp 1px crack line
        if (tileHasCrack[tid] && ly >= 2 && ly <= noseEnd - 1) {
          const cxLine = tileCrackX[tid] + (ly - 7) * tileCrackSlope[tid];
          if (Math.abs(lx - cxLine) < 0.55) {
            th = 0.07;
          }
        }

        if (th > bestH) {
          bestH = clamp01(th);
          bestId = tid;
        }
      }

      heightBuf[idx] = bestH;
      idBuf[idx] = bestId;
    }
  }

  return bakeFromHeight(w, h, heightBuf, idBuf, palette5, {
    lightX: 2.0,
    lightY: 2.9,
    bayerStrength: 0.13,
    creviceTh: 0.11,
    edgeTh: 0.28,
    edgeHeightMax: 0.38,
    bevelStrength: 0.44,
    jitterAmp: 0.14,
    jitterSeed: seed + 19,
    maxAnisotropy,
  });
}

/**
 * 2) STONE WALL & CHIMNEY STONE (128x128, 8 horizontal rows x 16px height).
 * Strictly irregular block widths summing EXACTLY to 128px (rotated per row)!
 * Rounded-box SDF corners (2-3px), 2px mortar groove (height 0.05), bevel 3px, pitting noise ±0.08.
 */
const CHIMNEY_STONE_PALETTE = ['#1a2028', '#3c4756', '#6b7888', '#98a3b0', '#cbd2da'];
const STONE_ROW_PATTERNS = [
  [26, 18, 30, 22, 32],
  [20, 32, 18, 28, 30],
  [34, 20, 24, 26, 24],
  [22, 26, 30, 18, 32],
];

function createHeightStoneWallSet(palette5, seed = 11223, opts = {}, maxAnisotropy = 4) {
  const w = 128;
  const h = 128;
  const rowCount = 8;
  const rowH = 16;
  const warmRatio = opts.warmRatio ?? 0.0;
  const bottomMoss = Boolean(opts.bottomMoss);
  const heightBuf = new Float32Array(w * h);
  const idBuf = new Int32Array(w * h);
  const warmStoneFlag = new Uint8Array(256);

  heightBuf.fill(0.05);

  const rowBlocks = [];
  let nextId = 1;
  for (let r = 0; r < rowCount; r++) {
    const basePat = STONE_ROW_PATTERNS[r % STONE_ROW_PATTERNS.length];
    const shift = (r * 2) % basePat.length;
    const widths = [];
    for (let i = 0; i < basePat.length; i++) {
      widths.push(basePat[(i + shift) % basePat.length]);
    }
    const blocks = [];
    let cursor = (r * 13) % w;
    for (let i = 0; i < widths.length; i++) {
      const bw = widths[i];
      const id = nextId++;
      if (warmRatio > 0 && hash2i(id, r, seed + 77) < warmRatio) {
        warmStoneFlag[id & 255] = 1;
      }
      blocks.push({ x0: cursor, w: bw, id });
      cursor = (cursor + bw) % w;
    }
    rowBlocks.push(blocks);
  }

  for (let y = 0; y < h; y++) {
    const r = Math.floor(y / rowH);
    const ly = y - r * rowH; // 0..15
    const blocks = rowBlocks[r];

    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      let hitBlock = null;
      let lx = 0;
      for (let i = 0; i < blocks.length; i++) {
        const b = blocks[i];
        const dx = wrapCoord(x - b.x0, w);
        if (dx < b.w) {
          hitBlock = b;
          lx = dx;
          break;
        }
      }
      if (!hitBlock) continue;

      // Mortar thickness 2px (1px on each border inside the block cell)
      const pad = 1.0;
      const halfW = hitBlock.w * 0.5 - pad;
      const halfH = rowH * 0.5 - pad;
      const pxVal = lx - (hitBlock.w * 0.5 - 0.5);
      const pyVal = ly - (rowH * 0.5 - 0.5);
      const cornerR = 2.5;
      const d = roundedBoxSDF(pxVal, pyVal, halfW, halfH, cornerR);

      if (d > 0) {
        heightBuf[idx] = 0.05;
        idBuf[idx] = hitBlock.id;
        continue;
      }

      // 3px bevel ramp from edge into face plateau
      const bevel = clamp01(-d / 3.0);
      const pit = (valueNoise2DPeriodic(x * 0.25, y * 0.25, 32, 32, seed + 13) - 0.5) * 0.16;
      const grit = (hash2i(x, y, seed + 29) - 0.5) * 0.08;
      const faceH = clamp01(0.28 + bevel * 0.62 + pit + grit);

      heightBuf[idx] = faceH;
      idBuf[idx] = hitBlock.id;
    }
  }

  const warmRgb = hexToRgbBytes('#8f8b80');
  const mossRgb = hexToRgbBytes('#495e3a');
  const mossDarkRgb = hexToRgbBytes('#344528');

  return bakeFromHeight(w, h, heightBuf, idBuf, palette5, {
    lightX: 2.3,
    lightY: 2.6,
    bayerStrength: 0.14,
    creviceTh: 0.12,
    edgeTh: 0.28,
    edgeHeightMax: 0.40,
    bevelStrength: 0.42,
    jitterAmp: 0.10,
    jitterSeed: seed + 17,
    maxAnisotropy,
    pixelOverride: (warmRatio > 0 || bottomMoss)
      ? (x, y, _idx, hv, isCrevice, id, rgb) => {
          let out = rgb;
          if (!isCrevice && warmRatio > 0 && warmStoneFlag[id & 255]) {
            out = [
              Math.round(rgb[0] * 0.42 + warmRgb[0] * 0.58),
              Math.round(rgb[1] * 0.42 + warmRgb[1] * 0.58),
              Math.round(rgb[2] * 0.42 + warmRgb[2] * 0.58),
            ];
          }
          // Subtle bottom 15% moss band creeping along joints & lower stone faces
          if (bottomMoss && y >= h * 0.85) {
            const band = (y - h * 0.85) / (h * 0.15);
            const mn = hash2i(x, y, seed + 409) * 0.65 + (isCrevice ? 0.38 : 0.0);
            if (mn + band * 0.55 > 0.72) {
              out = hv < 0.42 ? mossDarkRgb : mossRgb;
            }
          }
          return out;
        }
      : null,
  });
}

/**
 * 3) TIMBER BEAM (64x64): dark warm oak/walnut Tudor framing beam with
 * irregular vertical grain, 2px edge grooves (0.06), chamfer catchlight (0.95),
 * and 2-3 oval wood knots (strictly height-buffer carved!).
 */
const TIMBER_BEAM_PALETTE = ['#26130b', '#4d2715', '#824926', '#b5733c', '#dda268'];

function createHeightTimberBeamSet(palette5 = TIMBER_BEAM_PALETTE, seed = 34119, maxAnisotropy = 4) {
  const w = 64;
  const h = 64;
  const heightBuf = new Float32Array(w * h);
  const idBuf = new Int32Array(w * h);

  const knots = [
    { cx: 18, cy: 14, rx: 3.5, ry: 5.5 },
    { cx: 45, cy: 36, rx: 3.2, ry: 5.0 },
    { cx: 24, cy: 52, rx: 2.8, ry: 4.5 },
  ];

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const borderX = Math.min(x, w - 1 - x);
      const borderY = Math.min(y, h - 1 - y);

      if (borderX < 2) {
        heightBuf[idx] = 0.06;
        idBuf[idx] = 1;
        continue;
      }

      const ny = valueNoise2DPeriodic(x * 0.125, y * 0.25, 8, 16, seed + 5) * 3.8;
      let grain = Math.sin(x * 0.9 + ny) * 0.14;
      let hv = 0.62 + grain + (hash2i(x, y, seed + 17) - 0.5) * 0.06;

      // Oval wood knots (non-aligned organic warp in grain height)
      for (let k = 0; k < knots.length; k++) {
        const kn = knots[k];
        const kx = (x - kn.cx) / kn.rx;
        const ky = (y - kn.cy) / kn.ry;
        const kd = Math.hypot(kx, ky);
        if (kd < 1.35) {
          if (kd < 0.52) {
            hv = 0.14 + kd * 0.28;
          } else {
            hv += Math.sin(kd * 8.0) * 0.14;
          }
        }
      }

      // Warm left/top chamfer catchlight (0.95)
      if (x === 2 || x === 3 || borderY === 0 || borderY === 1) {
        hv = Math.max(hv, borderX === 2 || borderY === 0 ? 0.95 : 0.86);
      }
      // Subtle right edge drop
      if (x === w - 3) {
        hv = Math.min(hv, 0.36);
      }

      heightBuf[idx] = clamp01(hv);
      idBuf[idx] = Math.floor(x / 16);
    }
  }

  return bakeFromHeight(w, h, heightBuf, idBuf, palette5, {
    lightX: 2.5,
    lightY: 1.8,
    bayerStrength: 0.13,
    creviceTh: 0.11,
    edgeTh: 0.32,
    edgeHeightMax: 0.35,
    bevelStrength: 0.45,
    jitterAmp: 0.04,
    jitterSeed: seed + 31,
    maxAnisotropy,
  });
}

/**
 * 4) PLASTER WALL (64x64): gentle 2-octave stucco (±0.06) + baked 4-edge panel AO (6px).
 */
const PLASTER_WALL_PALETTE = ['#75634e', '#a38f76', '#cbbba1', '#dfd3bc', '#ede4d2'];

function createHeightPlasterWallSet(palette5 = PLASTER_WALL_PALETTE, seed = 21911, maxAnisotropy = 4) {
  const w = 64;
  const h = 64;
  const heightBuf = new Float32Array(w * h);
  const idBuf = new Int32Array(w * h);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const n1 = valueNoise2DPeriodic(x * 0.125, y * 0.125, 8, 8, seed);
      const n2 = valueNoise2DPeriodic(x * 0.25, y * 0.25, 16, 16, seed + 19);
      const micro = ((n1 * 0.65 + n2 * 0.35) - 0.5) * 0.12; // ±0.06 calm plaster grain

      // Baked panel AO within 6px of all 4 edges for recessed Tudor stucco panels
      const edgeDist = Math.min(x, w - 1 - x, y, h - 1 - y);
      const aoFactor = edgeDist < 6 ? edgeDist / 6.0 : 1.0; // 0 rim -> 1 interior
      const hv = clamp01(0.08 + aoFactor * 0.72 + micro);

      heightBuf[idx] = hv;
      idBuf[idx] = 0;
    }
  }

  return bakeFromHeight(w, h, heightBuf, idBuf, palette5, {
    lightX: 1.4,
    lightY: 1.6,
    bayerStrength: 0.10,
    creviceTh: 0.11,
    edgeTh: 0.45,
    edgeHeightMax: 0.22,
    bevelStrength: 0.28,
    jitterAmp: 0.0,
    maxAnisotropy,
  });
}

/**
 * 5) WOOD DOOR (64x64): 4 vertical planks (16px each, 2px dark groove),
 * 2 black iron horizontal hinge straps (#1c1f26, lit edge #464e5c),
 * 2x2px iron rivets (#7d8796), and hanging iron ring pull.
 */
function createHeightWoodDoorSet(seed = 41501, maxAnisotropy = 4) {
  const w = 64;
  const h = 64;
  const heightBuf = new Float32Array(w * h);
  const idBuf = new Int32Array(w * h);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const plankIdx = Math.floor(x / 16);
      const lx = x % 16;

      if (lx === 0 || lx === 15) {
        heightBuf[idx] = 0.05;
        idBuf[idx] = plankIdx;
        continue;
      }

      const grain = Math.sin(x * 0.95 + valueNoise2DPeriodic(x * 0.25, y * 0.25, 16, 16, seed) * 3.0) * 0.10;
      let hv = 0.62 + grain + (hash2i(x, y, seed + 23) - 0.5) * 0.05;
      if (lx === 1) hv = 0.88; // warm plank chamfer
      if (lx === 14) hv = 0.34;
      heightBuf[idx] = clamp01(hv);
      idBuf[idx] = plankIdx;
    }
  }

  const ironDark = hexToRgbBytes('#1c1f26');
  const ironLit = hexToRgbBytes('#464e5c');
  const rivetCol = hexToRgbBytes('#7d8796');

  // Strap Y positions & rivets + hanging iron ring pull on right side
  const strapYs = [14, 46];
  const isStrap = (x, y) => {
    for (let s = 0; s < strapYs.length; s++) {
      const sy = strapYs[s];
      if (y >= sy && y < sy + 6 && x >= 1 && x < 58) return { hit: true, top: y === sy, ly: y - sy };
    }
    return { hit: false, top: false, ly: 0 };
  };
  const isRivet = (x, y) => {
    for (let s = 0; s < strapYs.length; s++) {
      const sy = strapYs[s] + 2;
      if (y >= sy && y < sy + 2) {
        for (const rx of [6, 22, 38, 52]) {
          if (x >= rx && x < rx + 2) return true;
        }
      }
    }
    return false;
  };
  // Pixel iron escutcheon + hanging square-rounded ring handle (ZERO ctx.arc!)
  const isRing = (x, y) => {
    // Mounting plate
    if (x >= 49 && x <= 54 && y >= 27 && y <= 32) return y === 27 ? 2 : 1;
    // Hanging ring outline (hollow)
    const inOuter = x >= 48 && x <= 55 && y >= 31 && y <= 39;
    const inInner = x >= 50 && x <= 53 && y >= 33 && y <= 37;
    if (inOuter && !inInner) {
      if ((x === 48 || x === 55) && (y === 31 || y === 39)) return 0; // chamfered pixel corners
      return y === 31 || x === 49 ? 2 : 1;
    }
    return 0;
  };

  return bakeFromHeight(w, h, heightBuf, idBuf, TIMBER_BEAM_PALETTE, {
    lightX: 2.3,
    lightY: 1.9,
    bayerStrength: 0.12,
    creviceTh: 0.11,
    edgeTh: 0.30,
    edgeHeightMax: 0.36,
    bevelStrength: 0.42,
    jitterAmp: 0.08,
    jitterSeed: seed + 11,
    maxAnisotropy,
    pixelOverride: (x, y, _idx, _hv, _isCrevice, _id, rgb) => {
      if (isRivet(x, y)) return rivetCol;
      const ringVal = isRing(x, y);
      if (ringVal === 2) return rivetCol;
      if (ringVal === 1) return ironDark;
      const st = isStrap(x, y);
      if (st.hit) {
        return st.top || st.ly === 1 ? ironLit : ironDark;
      }
      return rgb;
    },
  });
}

/**
 * 6) WINDOW GLASS (32x32):
 * Day: 2x2 panes divided by 3px wood frame (#3d2112, lit bevel #784928), deep teal-blue glass
 *      (#0c1d30 -> #144059 -> #27748f) + crisp 1px diagonal pixel glint (#69bfd1).
 * Emissive: #000000 wood frame, warm oil-lamp honey panes (#f29b2e -> #ffe391).
 */
function createHeightWindowGlassSet(panesY = 2, maxAnisotropy = 4) {
  const w = 32;
  const h = 32;
  const frameDark = hexToRgbBytes('#3d2112');
  const frameLit = hexToRgbBytes('#784928');
  const gTop = hexToRgbBytes('#0c1d30');
  const gMid = hexToRgbBytes('#144059');
  const gBot = hexToRgbBytes('#27748f');
  const gGlint = hexToRgbBytes('#69bfd1');

  const eWarm = hexToRgbBytes('#f29b2e');
  const eHot = hexToRgbBytes('#ffe391');
  const eEdge = hexToRgbBytes('#b86416');

  const { canvas: dayCanvas, ctx: dayCtx } = makePixelCanvas(w, h);
  const dayImg = dayCtx.createImageData(w, h);
  const { canvas: emCanvas, ctx: emCtx } = makePixelCanvas(w, h);
  const emImg = emCtx.createImageData(w, h);

  const frameW = 3;
  const paneCols = 2;
  const paneW = Math.floor((w - frameW * (paneCols + 1)) / paneCols);
  const paneH = Math.floor((h - frameW * (panesY + 1)) / panesY);

  const findPane = (x, y) => {
    for (let py = 0; py < panesY; py++) {
      const y0 = frameW + py * (paneH + frameW);
      if (y >= y0 && y < y0 + paneH) {
        for (let pxI = 0; pxI < paneCols; pxI++) {
          const x0 = frameW + pxI * (paneW + frameW);
          if (x >= x0 && x < x0 + paneW) {
            return { lx: x - x0, ly: y - y0, pw: paneW, ph: paneH };
          }
        }
      }
    }
    return null;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4;
      const pane = findPane(x, y);
      if (!pane) {
        // Wood frame (sharp top/left lit edge #784928, dark #3d2112 body)
        const isLitEdge =
          x === 0 || y === 0 ||
          (x === w - frameW) || (y === h - frameW) ||
          (x % (paneW + frameW) === 0 && x > 0) ||
          (y % (paneH + frameW) === 0 && y > 0);
        const fCol = isLitEdge ? frameLit : frameDark;
        dayImg.data[p] = fCol[0];
        dayImg.data[p + 1] = fCol[1];
        dayImg.data[p + 2] = fCol[2];
        dayImg.data[p + 3] = 255;

        // Emissive mask keeps wood frame strictly #000000
        emImg.data[p] = 0;
        emImg.data[p + 1] = 0;
        emImg.data[p + 2] = 0;
        emImg.data[p + 3] = 255;
        continue;
      }

      const tY = pane.ly / Math.max(1, pane.ph - 1);
      // Hard-stepped 3-band blue-teal glass + Bayer dither (zero smooth gradient!)
      const glassVal = tY + bayer2x2(x, y) * 0.14;
      let dCol = glassVal < 0.34 ? gTop : glassVal < 0.72 ? gMid : gBot;
      // Crisp 1px diagonal pixel specular glint in upper-left of each pane
      const sum = pane.lx + pane.ly;
      if ((sum === 3 || sum === 4) && pane.lx >= 1 && pane.ly >= 1 && pane.lx <= 4 && pane.ly <= 4) {
        dCol = gGlint;
      }
      dayImg.data[p] = dCol[0];
      dayImg.data[p + 1] = dCol[1];
      dayImg.data[p + 2] = dCol[2];
      dayImg.data[p + 3] = 255;

      // Emissive honey-amber oil lamp glow: dimmed near pane border, bright warm core
      const border = Math.min(pane.lx, pane.pw - 1 - pane.lx, pane.ly, pane.ph - 1 - pane.ly);
      const coreDist = Math.hypot((pane.lx - pane.pw * 0.45) / (pane.pw * 0.5), (pane.ly - pane.ph * 0.45) / (pane.ph * 0.5));
      const eCol = border === 0 ? eEdge : coreDist < 0.62 ? eHot : eWarm;
      emImg.data[p] = eCol[0];
      emImg.data[p + 1] = eCol[1];
      emImg.data[p + 2] = eCol[2];
      emImg.data[p + 3] = 255;
    }
  }

  dayCtx.putImageData(dayImg, 0, 0);
  emCtx.putImageData(emImg, 0, 0);

  const albedoTex = new THREE.CanvasTexture(dayCanvas);
  albedoTex.colorSpace = THREE.SRGBColorSpace;
  albedoTex.magFilter = THREE.NearestFilter;
  albedoTex.minFilter = THREE.NearestMipmapLinearFilter;
  albedoTex.generateMipmaps = true;
  albedoTex.wrapS = THREE.RepeatWrapping;
  albedoTex.wrapT = THREE.RepeatWrapping;
  albedoTex.anisotropy = Math.max(1, Math.min(4, maxAnisotropy || 4));
  albedoTex.needsUpdate = true;

  const emissiveTex = new THREE.CanvasTexture(emCanvas);
  emissiveTex.colorSpace = THREE.SRGBColorSpace;
  emissiveTex.magFilter = THREE.NearestFilter;
  emissiveTex.minFilter = THREE.NearestFilter;
  emissiveTex.generateMipmaps = false;
  emissiveTex.wrapS = THREE.RepeatWrapping;
  emissiveTex.wrapT = THREE.RepeatWrapping;
  emissiveTex.needsUpdate = true;

  return { albedoTex, emissiveTex, dayCanvas, emCanvas };
}

/**
 * 7) BRICK CHIMNEY (64x64) baked with the exact same Height-Buffer-First engine.
 */
function createHeightBrickChimneySet(seed = 35123, maxAnisotropy = 4) {
  const w = 64;
  const h = 64;
  const heightBuf = new Float32Array(w * h);
  const idBuf = new Int32Array(w * h);
  const rowH = 8;
  const brickW = 16;

  for (let y = 0; y < h; y++) {
    const r = Math.floor(y / rowH);
    const ly = y - r * rowH;
    const shift = (r & 1) * 8;
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const sx = wrapCoord(x - shift, w);
      const c = Math.floor(sx / brickW);
      const lx = sx - c * brickW;
      const d = roundedBoxSDF(lx - 7.5, ly - 3.5, 6.8, 2.8, 1.2);
      if (d > 0) {
        heightBuf[idx] = 0.05;
        idBuf[idx] = r * 8 + c;
      } else {
        const bevel = clamp01(-d / 2.0);
        const grit = (hash2i(x, y, seed + 13) - 0.5) * 0.08;
        heightBuf[idx] = clamp01(0.32 + bevel * 0.58 + grit);
        idBuf[idx] = r * 8 + c;
      }
    }
  }

  return bakeFromHeight(w, h, heightBuf, idBuf, ['#260f0c', '#66281c', '#a3442e', '#cc6b43', '#eb9f6a'], {
    lightX: 2.2,
    lightY: 2.5,
    bayerStrength: 0.13,
    creviceTh: 0.12,
    edgeTh: 0.28,
    edgeHeightMax: 0.42,
    bevelStrength: 0.40,
    jitterAmp: 0.12,
    jitterSeed: seed + 5,
    maxAnisotropy,
  });
}

/**
 * Helper to draw a crisp pixel-art half-timbered Tudor wall (32x32) strictly using
 * our new plasterWall, timberBeam & windowGlass palettes (NO #000000 outlines, NO arc!).
 */
function createTudorWallTexture(variant = 'plain', seed = 10401) {
  const { canvas, ctx } = makePixelCanvas(32, 32);
  const rng = createRng(seed);

  // Warm cream plaster base with calm 2-step grain & baked edge AO
  const plasterPal = ['#75634e', '#a38f76', '#cbbba1', '#dfd3bc', '#ede4d2'];
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const edge = Math.min(x, 31 - x, y, 31 - y);
      const n = valueNoise2DPeriodic(x * 0.25, y * 0.25, 8, 8, seed);
      const val = (edge < 4 ? 0.35 + edge * 0.12 : 0.72) + (n - 0.5) * 0.14 + bayer2x2(x, y) * 0.10;
      const idx = val < 0.38 ? 1 : val < 0.62 ? 2 : val < 0.82 ? 3 : 4;
      px(ctx, x, y, plasterPal[idx]);
    }
  }

  const timberDark = '#4d2715';
  const timberInk = '#26130b';
  const timberMid = '#824926';
  const timberHi = '#b5733c';

  // Horizontal & vertical Tudor oak beams with bevel highlight & groove
  ctx.fillStyle = timberMid;
  ctx.fillRect(0, 0, 32, 3);
  ctx.fillRect(0, 15, 32, 2);
  ctx.fillRect(0, 29, 32, 3);
  ctx.fillRect(0, 0, 3, 32);
  ctx.fillRect(29, 0, 3, 32);
  ctx.fillRect(15, 0, 2, 15);

  ctx.fillStyle = timberInk;
  ctx.fillRect(0, 2, 32, 1);
  ctx.fillRect(2, 0, 1, 32);
  ctx.fillRect(29, 0, 1, 32);
  ctx.fillStyle = timberHi;
  ctx.fillRect(0, 0, 32, 1);
  ctx.fillRect(0, 29, 32, 1);
  for (let x = 3; x < 29; x += 5) {
    px(ctx, x, 1, timberDark);
    px(ctx, x, 30, timberDark);
  }

  if (variant === 'plain') {
    for (let i = 0; i < 11; i++) {
      px(ctx, 3 + i, 3 + i, timberMid, 2, 1);
      px(ctx, 27 - i, 3 + i, timberMid, 2, 1);
      px(ctx, 3 + i, 17 + i, timberMid, 2, 1);
      px(ctx, 27 - i, 17 + i, timberMid, 2, 1);
    }
    // Cool slate plinth accent matching chimneyStone palette
    ctx.fillStyle = '#6b7888';
    ctx.fillRect(0, 26, 32, 6);
    for (let x = 0; x < 32; x += 7) {
      px(ctx, x, 26, '#3c4756', 1, 6);
      px(ctx, x + 1, 26, '#98a3b0', Math.max(1, 5 - (rng() > 0.6 ? 1 : 0)), 1);
    }
  } else {
    for (let i = 0; i < 6; i++) {
      px(ctx, 3 + i, 18 + i, timberMid, 2, 1);
      px(ctx, 27 - i, 18 + i, timberMid, 2, 1);
    }
    // Teal-blue European shutters
    ctx.fillStyle = '#26384d';
    ctx.fillRect(7, 6, 4, 13);
    ctx.fillRect(21, 6, 4, 13);
    ctx.fillStyle = '#3e5e7a';
    ctx.fillRect(8, 7, 2, 11);
    ctx.fillRect(22, 7, 2, 11);
    ctx.fillStyle = '#111924';
    for (let wy = 9; wy <= 16; wy += 3) {
      ctx.fillRect(7, wy, 4, 1);
      ctx.fillRect(21, wy, 4, 1);
    }

    // Window wood casing (#3d2112 with lit bevel #784928)
    ctx.fillStyle = '#3d2112';
    ctx.fillRect(10, 5, 12, 15);
    ctx.fillStyle = '#784928';
    ctx.fillRect(10, 5, 12, 1);
    ctx.fillRect(10, 5, 1, 14);
    if (variant === 'lit') {
      ctx.fillStyle = '#f29b2e';
      ctx.fillRect(11, 6, 10, 12);
      ctx.fillStyle = '#ffe391';
      ctx.fillRect(12, 7, 3, 4);
      ctx.fillRect(17, 7, 3, 4);
      ctx.fillRect(12, 13, 3, 3);
    } else {
      // Deep blue-teal glass + sharp 1px diagonal pixel glint #69bfd1
      ctx.fillStyle = '#144059';
      ctx.fillRect(11, 6, 10, 12);
      ctx.fillStyle = '#0c1d30';
      ctx.fillRect(11, 6, 10, 2);
      ctx.fillRect(11, 13, 10, 1);
      ctx.fillStyle = '#27748f';
      ctx.fillRect(11, 16, 10, 2);
      px(ctx, 12, 7, '#69bfd1');
      px(ctx, 13, 8, '#69bfd1');
      px(ctx, 17, 7, '#69bfd1');
      px(ctx, 18, 8, '#69bfd1');
      px(ctx, 12, 14, '#69bfd1');
      px(ctx, 17, 14, '#69bfd1');
    }
    ctx.fillStyle = '#3d2112';
    ctx.fillRect(15, 6, 2, 12);
    ctx.fillRect(11, 11, 10, 2);
    ctx.fillStyle = '#4d2715';
    ctx.fillRect(9, 19, 14, 3);
    ctx.fillStyle = '#824926';
    ctx.fillRect(9, 19, 14, 1);
    px(ctx, 11, 18, '#495e3a', 2, 1);
    px(ctx, 15, 18, '#495e3a', 3, 1);
    px(ctx, 19, 18, '#495e3a', 2, 1);
    px(ctx, 12, 17, '#d6683e');
    px(ctx, 16, 17, '#f3c972');
    px(ctx, 20, 17, '#ede4d2');
  }

  return finalizeTexture(canvas, { color: true, repeat: true });
}

function createTudorIvyTexture(seed = 10911) {
  const { canvas, ctx } = makePixelCanvas(32, 32);
  const rng = createRng(seed);

  const plasterPal = ['#75634e', '#a38f76', '#cbbba1', '#dfd3bc', '#ede4d2'];
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const edge = Math.min(x, 31 - x, y, 31 - y);
      const n = valueNoise2DPeriodic(x * 0.25, y * 0.25, 8, 8, seed);
      const val = (edge < 4 ? 0.35 + edge * 0.12 : 0.72) + (n - 0.5) * 0.14;
      px(ctx, x, y, plasterPal[val < 0.38 ? 1 : val < 0.62 ? 2 : val < 0.82 ? 3 : 4]);
    }
  }

  ctx.fillStyle = '#824926';
  ctx.fillRect(0, 0, 32, 3);
  ctx.fillRect(0, 15, 32, 2);
  ctx.fillRect(0, 29, 32, 3);
  ctx.fillRect(0, 0, 3, 32);
  ctx.fillRect(29, 0, 3, 32);
  ctx.fillStyle = '#26130b';
  ctx.fillRect(0, 2, 32, 1);
  ctx.fillRect(2, 0, 1, 32);

  ctx.fillStyle = '#26384d';
  ctx.fillRect(7, 6, 4, 12);
  ctx.fillRect(21, 6, 4, 12);
  ctx.fillStyle = '#3d2112';
  ctx.fillRect(10, 5, 12, 14);
  ctx.fillStyle = '#144059';
  ctx.fillRect(11, 6, 10, 11);
  ctx.fillStyle = '#0c1d30';
  ctx.fillRect(11, 6, 10, 2);
  ctx.fillStyle = '#27748f';
  ctx.fillRect(11, 15, 10, 2);
  px(ctx, 12, 7, '#69bfd1');
  px(ctx, 13, 8, '#69bfd1');
  ctx.fillStyle = '#3d2112';
  ctx.fillRect(15, 6, 2, 11);
  ctx.fillRect(11, 11, 10, 2);

  const ivyPal = ['#264f2c', '#356d38', '#495e3a', '#638248', '#83a858'];
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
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

  // Solid luminous cream-white woven linen canvas (opaque, zero dark grid holes from afar!)
  ctx.fillStyle = '#fff9ea';
  ctx.fillRect(0, 0, w, h);

  // Very soft horizontal woven linen texture so the cloth reads rich without flickering
  for (let y = 0; y < h; y += 3) {
    ctx.fillStyle = y % 6 === 0 ? '#f7eed7' : '#fffcf3';
    ctx.fillRect(0, y, w, 1);
  }
  // Subtle sunlit sheen down the center of the sail panel
  ctx.fillStyle = '#fffdf7';
  ctx.fillRect(6, 2, w - 12, h - 4);
  for (let y = 8; y < h - 4; y += 12) {
    ctx.fillStyle = 'rgba(210, 192, 155, 0.28)';
    ctx.fillRect(2, y, w - 4, 1);
  }

  // Slender warm-brown wooden frame ONLY around outer edges
  ctx.fillStyle = '#734b2e';
  ctx.fillRect(0, 0, 2, h);      // Left edge frame
  ctx.fillRect(w - 2, 0, 2, h);  // Right edge frame
  ctx.fillRect(0, 0, w, 2);      // Inner bottom edge
  ctx.fillRect(0, h - 2, w, 2);  // Outer tip edge

  // Subtle cream-gold inner highlight seam along frame
  ctx.fillStyle = '#d9c39b';
  ctx.fillRect(2, 2, 1, h - 4);
  ctx.fillRect(w - 3, 2, 1, h - 4);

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
        px(ctx, x, y, y === 0 ? '#ffeaa6' : '#f0ca62');
      } else if (x === 2 || x === w - 3) {
        px(ctx, x, y, '#540d12');
      } else {
        // High-contrast rich royal crimson with subtle fabric pleat striping
        const pleat = x === 6 || x === 9 ? '#d42c33' : y % 2 === 0 ? '#bf2229' : '#a81920';
        px(ctx, x, y, pleat);
      }
    }
  }

  // High-contrast gold-and-ivory wind-crest emblem
  const gold = '#ffe07d';
  const cream = '#fff9eb';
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

  ctx.fillStyle = '#f29b2e';
  ctx.fillRect(11, 6, 10, 12);
  ctx.fillStyle = '#ffe391';
  ctx.fillRect(12, 7, 3, 4);
  ctx.fillRect(17, 7, 3, 4);
  ctx.fillRect(12, 13, 3, 3);

  ctx.fillStyle = '#000000';
  ctx.fillRect(15, 6, 2, 12);
  ctx.fillRect(11, 11, 10, 2);

  return finalizeTexture(canvas, { color: true, repeat: true });
}

function createCrispTudorWallTexture(variant = 'plain', seed = 31001) {
  const { canvas, ctx } = makePixelCanvas(32, 32);
  const plasterPal = ['#75634e', '#a38f76', '#cbbba1', '#dfd3bc', '#ede4d2'];
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const edge = Math.min(x, 31 - x, y, 31 - y);
      const n = valueNoise2DPeriodic(x * 0.25, y * 0.25, 8, 8, seed);
      const val = (edge < 4 ? 0.36 + edge * 0.12 : 0.76) + (n - 0.5) * 0.12 + bayer2x2(x, y) * 0.08;
      px(ctx, x, y, plasterPal[val < 0.38 ? 1 : val < 0.62 ? 2 : val < 0.82 ? 3 : 4]);
    }
  }

  const timberInk = '#26130b';
  const timberMain = '#824926';
  const timberEdge = '#b5733c';

  ctx.fillStyle = timberMain;
  ctx.fillRect(0, 0, 32, 3);
  ctx.fillRect(0, 29, 32, 3);
  ctx.fillRect(0, 0, 3, 32);
  ctx.fillRect(29, 0, 3, 32);
  ctx.fillStyle = timberInk;
  ctx.fillRect(0, 2, 32, 1);
  ctx.fillRect(2, 0, 1, 32);
  ctx.fillStyle = timberEdge;
  ctx.fillRect(0, 0, 32, 1);
  ctx.fillRect(0, 29, 32, 1);

  if (variant === 'plain') {
    ctx.fillStyle = timberMain;
    ctx.fillRect(15, 0, 2, 32);
    ctx.fillRect(0, 15, 32, 2);
    for (let i = 0; i < 13; i++) {
      px(ctx, 3 + i, 15 - i, timberMain, 2, 1);
      px(ctx, 27 - i, 15 - i, timberMain, 2, 1);
      px(ctx, 3 + i, 17 + i, timberEdge, 2, 1);
      px(ctx, 27 - i, 17 + i, timberEdge, 2, 1);
    }
    ctx.fillStyle = timberInk;
    ctx.fillRect(0, 16, 32, 1);
  } else {
    ctx.fillStyle = timberMain;
    ctx.fillRect(0, 22, 32, 2);
    ctx.fillStyle = timberInk;
    ctx.fillRect(0, 23, 32, 1);
    for (let i = 0; i < 6; i++) {
      px(ctx, 3 + i, 24 + i, timberMain, 2, 1);
      px(ctx, 27 - i, 24 + i, timberMain, 2, 1);
    }

    const shMain = variant === 'lit' ? '#4d2715' : '#26384d';
    const shHi = variant === 'lit' ? '#824926' : '#3e5e7a';
    const shLo = variant === 'lit' ? '#26130b' : '#111924';
    ctx.fillStyle = shMain;
    ctx.fillRect(6, 5, 4, 15);
    ctx.fillRect(22, 5, 4, 15);
    ctx.fillStyle = shHi;
    ctx.fillRect(7, 6, 2, 13);
    ctx.fillRect(23, 6, 2, 13);
    ctx.fillStyle = shLo;
    for (let wy = 7; wy <= 18; wy += 3) {
      ctx.fillRect(6, wy, 4, 1);
      ctx.fillRect(22, wy, 4, 1);
    }

    ctx.fillStyle = '#3d2112';
    ctx.fillRect(10, 4, 12, 17);
    ctx.fillStyle = '#784928';
    ctx.fillRect(10, 4, 12, 1);
    ctx.fillRect(10, 4, 1, 16);
    if (variant === 'lit') {
      ctx.fillStyle = '#f29b2e';
      ctx.fillRect(11, 5, 10, 14);
      ctx.fillStyle = '#ffe391';
      ctx.fillRect(12, 6, 3, 5);
      ctx.fillRect(17, 6, 3, 5);
      ctx.fillStyle = '#f29b2e';
      ctx.fillRect(11, 14, 10, 5);
      ctx.fillStyle = '#ffe391';
      ctx.fillRect(12, 14, 2, 3);
    } else {
      ctx.fillStyle = '#144059';
      ctx.fillRect(11, 5, 10, 14);
      ctx.fillStyle = '#0c1d30';
      ctx.fillRect(11, 5, 10, 3);
      ctx.fillRect(11, 13, 10, 2);
      ctx.fillStyle = '#27748f';
      ctx.fillRect(11, 16, 10, 3);
      px(ctx, 12, 6, '#69bfd1');
      px(ctx, 13, 7, '#69bfd1');
      px(ctx, 17, 6, '#69bfd1');
      px(ctx, 18, 7, '#69bfd1');
      px(ctx, 12, 14, '#69bfd1');
      px(ctx, 17, 14, '#69bfd1');
    }
    ctx.fillStyle = '#3d2112';
    ctx.fillRect(15, 5, 2, 14);
    ctx.fillRect(11, 11, 10, 2);
    ctx.fillStyle = '#4d2715';
    ctx.fillRect(9, 20, 14, 2);
    ctx.fillStyle = '#824926';
    ctx.fillRect(9, 20, 14, 1);
  }

  return finalizeTexture(canvas, { color: true, repeat: true });
}

function createCrispTudorLitEmissiveTexture() {
  const { canvas, ctx } = makePixelCanvas(32, 32);
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, 32, 32);
  ctx.fillStyle = '#f29b2e';
  ctx.fillRect(11, 5, 10, 14);
  ctx.fillStyle = '#ffe391';
  ctx.fillRect(12, 6, 3, 5);
  ctx.fillRect(17, 6, 3, 5);
  ctx.fillRect(12, 14, 2, 3);
  ctx.fillStyle = '#000000';
  ctx.fillRect(15, 5, 2, 14);
  ctx.fillRect(11, 11, 10, 2);
  return finalizeTexture(canvas, { color: true, repeat: true });
}

/**
 * 6n. Asymmetric climbing ivy cluster decal on TRANSPARENT background (32x32, alphaTest: 0.5).
 * Designed to stick lightly on one corner/edge of a Tudor facade without turning walls solid green!
 */
function createIvyDecalTexture(seed = 33107) {
  const { canvas, ctx } = makePixelCanvas(32, 32);
  ctx.clearRect(0, 0, 32, 32);
  const rng = createRng(seed);

  const greens = ['#1f4d28', '#2e6e35', '#468f41', '#67b04c', '#88c95a'];
  // Woody stem vines curving upward from bottom-left corner
  ctx.fillStyle = '#4f3a25';
  for (let y = 31; y >= 5; y--) {
    const vx = 3 + Math.floor(Math.sin(y * 0.25) * 3.5 + (31 - y) * 0.22);
    px(ctx, vx, y, '#4f3a25', 1, 2);
    if (y > 12) {
      px(ctx, vx + 3 + Math.floor(Math.cos(y * 0.3) * 2), y, '#4a3521', 1, 1);
    }
  }
  // Organic clustered ivy leaf clumps hugging left-to-top-left corner + trailing tendrils
  const clusters = [
    { cx: 5, cy: 26, r: 5.5 },
    { cx: 7, cy: 19, r: 6.2 },
    { cx: 11, cy: 14, r: 5.2 },
    { cx: 6, cy: 10, r: 4.8 },
    { cx: 14, cy: 8, r: 4.6 },
    { cx: 19, cy: 6, r: 3.8 },
    { cx: 24, cy: 5, r: 3.2 },
    { cx: 13, cy: 24, r: 3.8 },
  ];
  for (const c of clusters) {
    for (let i = 0; i < Math.floor(c.r * c.r * 1.45); i++) {
      const a = rng() * Math.PI * 2;
      const d = Math.sqrt(rng()) * c.r;
      const x = Math.round(c.cx + Math.cos(a) * d);
      const y = Math.round(c.cy + Math.sin(a) * d);
      if (x < 0 || x > 31 || y < 0 || y > 31) continue;
      const shadeIdx = Math.min(4, Math.floor((1 - y / 34) * 2.2 + rng() * 2.8));
      px(ctx, x, y, greens[shadeIdx], rng() > 0.55 ? 2 : 1, rng() > 0.65 ? 2 : 1);
    }
  }
  // Tiny delicate white/pink blossoms sprinkled sparingly on the ivy
  for (const [bx, by] of [[8, 17], [13, 9], [6, 25], [18, 7]]) {
    px(ctx, bx, by, rng() > 0.5 ? '#fff2f4' : '#ffe680');
  }

  return finalizeTexture(canvas, { color: true, repeat: false });
}

/**
 * 6o. Deep timber/wood plank texture (32x32) for tavern siding, doors, docks, and forge beams.
 */
function createDarkWoodPlankTexture() {
  const { canvas, ctx } = makePixelCanvas(32, 32);
  const rng = createRng(34119);
  ctx.fillStyle = '#472c1a';
  ctx.fillRect(0, 0, 32, 32);
  const tones = ['#5e3c25', '#52331f', '#6b452b', '#4d301d'];
  for (let row = 0; row < 4; row++) {
    const y0 = row * 8;
    ctx.fillStyle = tones[row % tones.length];
    ctx.fillRect(0, y0 + 1, 32, 6);
    ctx.fillStyle = '#785033';
    ctx.fillRect(0, y0 + 1, 32, 1);
    ctx.fillStyle = '#331e11';
    ctx.fillRect(0, y0 + 7, 32, 1);
    const seamX = (row * 11 + 5) % 32;
    ctx.fillRect(seamX, y0, 1, 8);
  }
  for (let i = 0; i < 60; i++) {
    px(ctx, Math.floor(rng() * 32), Math.floor(rng() * 32), rng() > 0.5 ? '#754e32' : '#3a2315', 2, 1);
  }
  return finalizeTexture(canvas, { color: true, repeat: true });
}

/**
 * 6p. Warm terracotta-red brick masonry (32x32) for chimneys & Blacksmith Forge hearth!
 */
function createBrickChimneyTexture() {
  const { canvas, ctx } = makePixelCanvas(32, 32);
  const rng = createRng(35123);
  ctx.fillStyle = '#6f655c';
  ctx.fillRect(0, 0, 32, 32);
  const bricks = ['#9e4c38', '#8d4130', '#ad5842', '#7e3929', '#a6513c'];
  for (let row = 0; row < 8; row++) {
    const y = row * 4;
    const shift = (row % 2) * 4;
    for (let x = -4; x < 36; x += 8) {
      ctx.fillStyle = bricks[Math.floor(rng() * bricks.length)];
      ctx.fillRect(x + shift + 1, y + 1, 7, 3);
      px(ctx, x + shift + 1, y + 1, '#c46c54', 5, 1);
    }
  }
  return finalizeTexture(canvas, { color: true, repeat: true });
}

/**
 * 6q. Pixel-art hanging shop signs (32x32 transparent alphaTest: 0.5).
 */
function createHangingSignTexture(kind = 'blacksmith') {
  const { canvas, ctx } = makePixelCanvas(32, 32);
  ctx.clearRect(0, 0, 32, 32);

  // Ornamental wrought-iron rim & wooden hanging shield board
  ctx.fillStyle = '#2f2924';
  ctx.fillRect(4, 4, 24, 24);
  ctx.fillStyle = '#d9b562';
  ctx.fillRect(5, 5, 22, 22);
  const bg = kind === 'blacksmith' ? '#2c3136' : kind === 'tavern' ? '#4a2e1d' : '#2d5940';
  ctx.fillStyle = bg;
  ctx.fillRect(7, 7, 18, 18);

  if (kind === 'blacksmith') {
    // Crisp iron anvil & warm glowing hammer spark
    ctx.fillStyle = '#b4c0c9';
    ctx.fillRect(9, 14, 14, 3);
    ctx.fillRect(11, 17, 10, 2);
    ctx.fillRect(13, 19, 6, 3);
    ctx.fillRect(10, 22, 12, 2);
    ctx.fillStyle = '#e6eff5';
    ctx.fillRect(9, 14, 12, 1);
    // Diagonal hammer + sparks
    ctx.fillStyle = '#8f6239';
    px(ctx, 18, 12, '#8f6239', 6, 2);
    ctx.fillStyle = '#d0dce6';
    px(ctx, 16, 9, '#d0dce6', 4, 4);
    px(ctx, 12, 11, '#ffaa3b', 2, 2);
  } else if (kind === 'tavern') {
    // Foaming wooden beer mug / tankard
    ctx.fillStyle = '#c9883a';
    ctx.fillRect(11, 13, 9, 11);
    ctx.fillStyle = '#e3ab52';
    ctx.fillRect(12, 14, 3, 9);
    // Mug iron bands
    ctx.fillStyle = '#5c4b3c';
    ctx.fillRect(11, 15, 9, 1);
    ctx.fillRect(11, 21, 9, 1);
    // Handle
    ctx.fillStyle = '#8c5a2b';
    ctx.fillRect(20, 15, 3, 7);
    ctx.fillStyle = bg;
    ctx.fillRect(20, 16, 2, 5);
    // Frothy white foam crown
    ctx.fillStyle = '#fff9eb';
    ctx.fillRect(10, 10, 11, 4);
    px(ctx, 11, 9, '#fff9eb', 8, 1);
    px(ctx, 13, 14, '#fff2cc', 2, 2);
  } else if (kind === 'food') {
    // Crisp fork & knife emblem for Good Hunter cooking stall
    ctx.fillStyle = '#e6eef5';
    // Fork (left)
    ctx.fillRect(11, 9, 1, 6);
    ctx.fillRect(13, 9, 1, 6);
    ctx.fillRect(15, 9, 1, 6);
    ctx.fillRect(11, 14, 5, 2);
    ctx.fillRect(13, 16, 1, 7);
    // Knife (right)
    ctx.fillRect(19, 9, 3, 8);
    px(ctx, 21, 9, '#b4c0c9', 1, 7);
    ctx.fillRect(19, 17, 2, 6);
  } else {
    // Flower shop bouquet emblem
    ctx.fillStyle = '#56a64c';
    ctx.fillRect(15, 16, 2, 8);
    px(ctx, 12, 19, '#56a64c', 3, 2);
    px(ctx, 17, 19, '#56a64c', 3, 2);
    // Blossoms
    px(ctx, 14, 9, '#ff6b81', 4, 4);
    px(ctx, 15, 10, '#ffe66d', 2, 2);
    px(ctx, 9, 13, '#ffa94d', 4, 4);
    px(ctx, 19, 13, '#fff0f6', 4, 4);
  }

  return finalizeTexture(canvas, { color: true, repeat: false });
}

/**
 * 6r. Guild Quest Board parchment notices texture (32x32).
 */
function createQuestBoardTexture() {
  const { canvas, ctx } = makePixelCanvas(32, 32);
  const rng = createRng(37111);
  // Rich cork/oak backing
  ctx.fillStyle = '#6b492c';
  ctx.fillRect(0, 0, 32, 32);
  for (let i = 0; i < 80; i++) {
    px(ctx, Math.floor(rng() * 32), Math.floor(rng() * 32), rng() > 0.5 ? '#7c5636' : '#573a22');
  }
  // Pinned cream parchment sheets with tiny text lines & red wax seals
  const sheets = [
    [3, 3, 8, 10, '#faf1db'],
    [13, 4, 7, 9, '#f2e4c4'],
    [22, 3, 7, 11, '#fff8e8'],
    [4, 16, 9, 11, '#f5e9ce'],
    [15, 15, 8, 10, '#fff4db'],
    [24, 17, 6, 9, '#e8dab8'],
  ];
  for (const [sx, sy, sw, sh, col] of sheets) {
    ctx.fillStyle = col;
    ctx.fillRect(sx, sy, sw, sh);
    ctx.fillStyle = '#5c4b3a';
    for (let ly = sy + 3; ly < sy + sh - 2; ly += 2) {
      ctx.fillRect(sx + 1, ly, sw - 2, 1);
    }
    px(ctx, sx + Math.floor(sw / 2), sy + 1, '#c93434', 1, 1);
  }
  return finalizeTexture(canvas, { color: true, repeat: false });
}

/**
 * 6s. Royal-blue alchemist stall awning with tiny gold stars/crescent (32x32).
 */
function createAlchemistAwningTexture() {
  const { canvas, ctx } = makePixelCanvas(32, 32);
  for (let x = 0; x < 32; x += 8) {
    ctx.fillStyle = '#1f3668';
    ctx.fillRect(x, 0, 4, 32);
    ctx.fillStyle = '#2d4e8c';
    ctx.fillRect(x + 4, 0, 4, 32);
  }
  // Gold embroidered valance hem + celestial specks
  ctx.fillStyle = '#f2cf66';
  ctx.fillRect(0, 29, 32, 2);
  for (const [sx, sy] of [[5, 7], [19, 12], [11, 20], [26, 6], [25, 22]]) {
    px(ctx, sx, sy, '#ffeaa0', 2, 2);
  }
  return finalizeTexture(canvas, { color: true, repeat: false });
}

/**
 * Crisp pixel-art texture helper for walls, windows, flags, signs & props (Nearest/Nearest, no mipmaps).
 */
export function makeCrispPixelTexture(canvas, { color = true, repeat = false } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Anti-moiré ground tile texture helper: preserves crisp pixel close-ups via NearestFilter magFilter
 * while eliminating shimmering from oblique angles using LinearMipmapLinearFilter + anisotropy.
 */
export function makeGroundTileTexture(canvas, maxAnisotropy = 8) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = Math.max(1, Math.min(8, maxAnisotropy || 1));
  tex.needsUpdate = true;
  return tex;
}

/**
 * Apply world-meter box UVs across a BufferGeometry based on each vertex's face normal
 * so walls, beams, chimneys, and roofs share consistent texel density (~16-32 px/m).
 *
 * Dual-signature for backwards compatibility:
 *   1) applyWorldBoxUV(geom, metersPerRepeatU = 2.0, metersPerRepeatV = 2.8)
 *      (defaults match elongated European roof tiles!)
 *   2) applyWorldBoxUV(geom, width, height, depth, tileMeters = 6.0)
 *      (legacy caller convention used in cityGround.js / cityInterior.js)
 */
export function applyWorldBoxUV(geometry, arg1 = 2.0, arg2 = 2.8, arg3 = undefined, arg4 = undefined) {
  const pos = geometry.attributes.position;
  let norm = geometry.attributes.normal;
  if (!norm) {
    geometry.computeVertexNormals();
    norm = geometry.attributes.normal;
  }
  let uv = geometry.attributes.uv;
  if (!pos) return geometry;
  if (!uv) {
    uv = new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2);
    geometry.setAttribute('uv', uv);
  }

  const isLegacy = arg3 !== undefined || arg4 !== undefined;
  if (isLegacy) {
    const width = Number(arg1) || 1;
    const height = Number(arg2) || 1;
    const depth = Number(arg3) || 1;
    const tileMeters = Number(arg4) || 6.0;
    const inv = 1 / Math.max(0.1, tileMeters);
    for (let i = 0; i < pos.count; i++) {
      const ax = Math.abs(norm.getX(i));
      const ay = Math.abs(norm.getY(i));
      const az = Math.abs(norm.getZ(i));
      if (ax >= ay && ax >= az) {
        uv.setXY(i, (pos.getZ(i) + depth * 0.5) * inv, (pos.getY(i) + height * 0.5) * inv);
      } else if (ay >= ax && ay >= az) {
        uv.setXY(i, (pos.getX(i) + width * 0.5) * inv, (pos.getZ(i) + depth * 0.5) * inv);
      } else {
        uv.setXY(i, (pos.getX(i) + width * 0.5) * inv, (pos.getY(i) + height * 0.5) * inv);
      }
    }
  } else {
    const invU = 1 / Math.max(0.1, Number(arg1) || 2.0);
    const invV = 1 / Math.max(0.1, Number(arg2) || Number(arg1) || 2.8);
    for (let i = 0; i < pos.count; i++) {
      const ax = Math.abs(norm.getX(i));
      const ay = Math.abs(norm.getY(i));
      const az = Math.abs(norm.getZ(i));
      const pxVal = pos.getX(i);
      const pyVal = pos.getY(i);
      const pzVal = pos.getZ(i);
      if (ax >= ay && ax >= az) {
        uv.setXY(i, pzVal * invU, pyVal * invV);
      } else if (ay >= ax && ay >= az) {
        uv.setXY(i, pxVal * invU, pzVal * invV);
      } else {
        uv.setXY(i, pxVal * invU, pyVal * invV);
      }
    }
  }

  uv.needsUpdate = true;
  return geometry;
}

/**
 * Helper to draw muted Ghibli 64x64 seamless ashlar flagstone pavement with calm soft mortar.
 */
function createCalmStonePaverCanvas(mortarHex, tileHexes, seedVal, rows = 4, cols = 4) {
  const size = 64;
  const { canvas, ctx } = makePixelCanvas(size, size);
  const rng = createRng(seedVal);
  ctx.fillStyle = mortarHex;
  ctx.fillRect(0, 0, size, size);

  const rowH = Math.floor(size / rows);
  const colW = Math.floor(size / cols);
  for (let r = 0; r < rows; r++) {
    const y0 = r * rowH;
    const offset = r % 2 === 1 ? Math.floor(colW * 0.5) : 0;
    for (let c = -1; c <= cols; c++) {
      const x0 = c * colW + offset;
      const base = tileHexes[Math.floor(rng() * tileHexes.length)];
      ctx.fillStyle = base;
      ctx.fillRect(x0 + 1, y0 + 1, colW - 2, rowH - 2);
      // Soft top bevel highlight & calm subtle speckling (low contrast = zero moire!)
      const hi = tileHexes[tileHexes.length - 1];
      ctx.fillStyle = hi;
      ctx.fillRect(x0 + 1, y0 + 1, colW - 3, 1);
      for (let s = 0; s < 5; s++) {
        const sx = x0 + 2 + Math.floor(rng() * Math.max(1, colW - 4));
        const sy = y0 + 2 + Math.floor(rng() * Math.max(1, rowH - 4));
        px(ctx, sx, sy, tileHexes[Math.floor(rng() * tileHexes.length)], 1, 1);
      }
    }
  }
  return canvas;
}

function createCalmRoadMainTexture(maxAnisotropy) {
  return makeGroundTileTexture(
    createCalmStonePaverCanvas('#6d695f', ['#908b7e', '#969081', '#9c9584', '#a39a87'], 41001, 4, 4),
    maxAnisotropy
  );
}

function createCalmPlazaStoneTexture(maxAnisotropy) {
  return makeGroundTileTexture(
    createCalmStonePaverCanvas('#52565c', ['#6e7278', '#75797d', '#7d8182', '#888985'], 41021, 4, 4),
    maxAnisotropy
  );
}

function createCalmAlleyStoneTexture(maxAnisotropy) {
  return makeGroundTileTexture(
    createCalmStonePaverCanvas('#474c52', ['#5a5f66', '#62676d', '#696d72', '#707478'], 41051, 4, 4),
    maxAnisotropy
  );
}

function createCurbStoneTexture(maxAnisotropy) {
  const { canvas, ctx } = makePixelCanvas(64, 64);
  const rng = createRng(41101);
  ctx.fillStyle = '#8b9094';
  ctx.fillRect(0, 0, 64, 64);
  for (let x = 0; x < 64; x += 16) {
    ctx.fillStyle = rng() > 0.5 ? '#c6c9c8' : '#b8bdc0';
    ctx.fillRect(x + 1, 1, 14, 62);
    ctx.fillStyle = '#d9dcd8';
    ctx.fillRect(x + 1, 1, 14, 4);
    ctx.fillStyle = '#9aa0a4';
    ctx.fillRect(x + 1, 59, 14, 4);
  }
  return makeGroundTileTexture(canvas, maxAnisotropy);
}

function createParkGrassTexture(maxAnisotropy) {
  const { canvas, ctx } = makePixelCanvas(64, 64);
  const rng = createRng(41201);
  ctx.fillStyle = '#47683a';
  ctx.fillRect(0, 0, 64, 64);
  const greens = ['#3b5932', '#446538', '#4c6f3e', '#567844', '#406034'];
  // Soft organic mossy patches for natural variation instead of flat neon green
  for (let i = 0; i < 18; i++) {
    const px0 = Math.floor(rng() * 64);
    const py0 = Math.floor(rng() * 64);
    const r = 4 + Math.floor(rng() * 6);
    const col = i % 2 === 0 ? '#3c5a32' : '#537342';
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dy * dy <= r * r && rng() > 0.25) {
          px(ctx, (px0 + dx + 64) % 64, (py0 + dy + 64) % 64, col, 1, 1);
        }
      }
    }
  }
  for (let i = 0; i < 380; i++) {
    const x = Math.floor(rng() * 64);
    const y = Math.floor(rng() * 64);
    const col = greens[Math.floor(rng() * greens.length)];
    px(ctx, x, y, col, rng() > 0.7 ? 2 : 1, rng() > 0.6 ? 2 : 1);
  }
  // Subtle mossy grass tufts
  for (let i = 0; i < 55; i++) {
    const x = Math.floor(rng() * 64);
    const y = Math.floor(rng() * 64);
    px(ctx, x, y, '#60824b', 1, 2);
    px(ctx, (x + 1) % 64, (y + 1) % 64, '#36502d', 1, 1);
  }
  // Delicate muted cream & clover wildflowers
  const flowers = ['#ede6cf', '#dfd5b4', '#d8a6b0', '#9db89c'];
  for (let i = 0; i < 12; i++) {
    const x = Math.floor(rng() * 62) + 1;
    const y = Math.floor(rng() * 62) + 1;
    px(ctx, x, y, flowers[i % flowers.length], 1, 1);
  }
  return makeGroundTileTexture(canvas, maxAnisotropy);
}

function createCityWallStoneTexture() {
  const { canvas, ctx } = makePixelCanvas(64, 64);
  const rng = createRng(41301);
  ctx.fillStyle = '#5a6369';
  ctx.fillRect(0, 0, 64, 64);
  const blocks = ['#7a848c', '#858f97', '#8e989f', '#737d85', '#969fa6'];
  for (let r = 0; r < 8; r++) {
    const y0 = r * 8;
    const off = (r % 2) * 8;
    for (let c = -1; c <= 4; c++) {
      const x0 = c * 16 + off;
      const base = blocks[Math.floor(rng() * blocks.length)];
      ctx.fillStyle = base;
      ctx.fillRect(x0 + 1, y0 + 1, 14, 6);
      ctx.fillStyle = '#a0a9af';
      ctx.fillRect(x0 + 1, y0 + 1, 14, 1);
      // Soft mossy weathering near bottom course only
      if (r >= 6 && rng() > 0.35) {
        px(ctx, x0 + 2 + Math.floor(rng() * 10), y0 + 5, '#597a49', 3, 2);
      }
    }
  }
  return makeCrispPixelTexture(canvas, { color: true, repeat: true });
}

/**
 * Smooth painterly 64x64 pixel roof tiles (NO harsh dark horizontal stripes!).
 */
function createSmoothRoofTexture(palette, seedVal) {
  const { canvas, ctx } = makePixelCanvas(64, 64);
  const rng = createRng(seedVal);
  ctx.fillStyle = palette[1];
  ctx.fillRect(0, 0, 64, 64);
  for (let r = 0; r < 8; r++) {
    const y0 = r * 8;
    const off = (r % 2) * 4;
    for (let c = -1; c <= 8; c++) {
      const x0 = c * 8 + off;
      const tileCol = palette[1 + Math.floor(rng() * (palette.length - 1))];
      ctx.fillStyle = tileCol;
      ctx.fillRect(x0, y0, 8, 8);
      // Very gentle bottom overlap shade (not black!)
      ctx.fillStyle = palette[0];
      ctx.fillRect(x0, y0 + 7, 8, 1);
      // Subtle light catch near ridge
      if (rng() > 0.45) {
        ctx.fillStyle = palette[palette.length - 1];
        ctx.fillRect(x0 + 1, y0 + 1, 5, 1);
      }
    }
  }
  return makeCrispPixelTexture(canvas, { color: true, repeat: true });
}

function createOpaqueWindmillSailTexture() {
  const { canvas, ctx } = makePixelCanvas(64, 64);
  const rng = createRng(41401);
  ctx.fillStyle = '#f3ead3';
  ctx.fillRect(0, 0, 64, 64);
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) {
      if (rng() < 0.22) {
        px(ctx, x, y, rng() > 0.5 ? '#faf3e1' : '#e6dac0');
      }
    }
  }
  // Warm woven linen sail ribs
  ctx.fillStyle = '#c8b490';
  for (let y = 12; y < 64; y += 16) {
    ctx.fillRect(0, y, 64, 2);
  }
  ctx.fillStyle = '#b59d78';
  ctx.fillRect(0, 0, 4, 64);
  ctx.fillRect(61, 0, 3, 64);
  ctx.fillRect(0, 0, 64, 3);
  ctx.fillRect(0, 61, 64, 3);
  return makeCrispPixelTexture(canvas, { color: true, repeat: false });
}

function createGateWoodDoorTexture() {
  const { canvas, ctx } = makePixelCanvas(64, 64);
  const rng = createRng(41501);
  ctx.fillStyle = '#5a3b24';
  ctx.fillRect(0, 0, 64, 64);
  for (let x = 0; x < 64; x += 8) {
    ctx.fillStyle = rng() > 0.5 ? '#6d482c' : '#533520';
    ctx.fillRect(x, 0, 7, 64);
    ctx.fillStyle = '#3b2414';
    ctx.fillRect(x + 7, 0, 1, 64);
  }
  // Wrought iron hinge straps & rivets
  ctx.fillStyle = '#363c42';
  for (const hy of [10, 30, 50]) {
    ctx.fillRect(0, hy, 64, 4);
    for (let rx = 6; rx < 64; rx += 12) {
      px(ctx, rx, hy + 1, '#788088', 2, 2);
    }
  }
  return makeCrispPixelTexture(canvas, { color: true, repeat: false });
}

function createPortcullisIronTexture() {
  const { canvas, ctx } = makePixelCanvas(64, 64);
  ctx.clearRect(0, 0, 64, 64);
  ctx.fillStyle = '#2d3338';
  for (let x = 4; x < 64; x += 12) {
    ctx.fillRect(x, 0, 4, 64);
    // Spiked lower points
    ctx.fillRect(x + 1, 60, 2, 4);
  }
  for (const y of [6, 22, 38, 52]) {
    ctx.fillRect(0, y, 64, 4);
  }
  return makeCrispPixelTexture(canvas, { color: true, repeat: false });
}

function createContactAORectTexture() {
  const { canvas, ctx } = makePixelCanvas(64, 64);
  ctx.clearRect(0, 0, 64, 64);
  const img = ctx.createImageData(64, 64);
  const d = img.data;
  for (let y = 0; y < 64; y++) {
    const ny = Math.abs((y + 0.5) / 64 - 0.5) * 2; // 0 center .. 1 edge
    for (let x = 0; x < 64; x++) {
      const nx = Math.abs((x + 0.5) / 64 - 0.5) * 2;
      const edge = Math.max(nx, ny);
      const t = Math.max(0, Math.min(1, (1.0 - edge) / 0.34));
      const smooth = t * t * (3 - 2 * t);
      const alpha = Math.round(smooth * 0.38 * 255);
      const idx = (y * 64 + x) * 4;
      d[idx] = 13;
      d[idx + 1] = 20;
      d[idx + 2] = 25;
      d[idx + 3] = alpha;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

function createContactAODiscTexture() {
  const { canvas, ctx } = makePixelCanvas(64, 64);
  ctx.clearRect(0, 0, 64, 64);
  const grad = ctx.createRadialGradient(32, 32, 4, 32, 32, 31);
  grad.addColorStop(0.0, 'rgba(13, 20, 25, 0.38)');
  grad.addColorStop(0.58, 'rgba(13, 20, 25, 0.24)');
  grad.addColorStop(1.0, 'rgba(13, 20, 25, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

function createBannerRedGoldTexture() {
  const { canvas, ctx } = makePixelCanvas(32, 64);
  ctx.clearRect(0, 0, 32, 64);
  ctx.fillStyle = '#a62626';
  ctx.fillRect(2, 0, 28, 52);
  // Swallowtail notch
  for (let i = 0; i < 14; i++) {
    ctx.fillRect(2, 52, 14 - i, 1 + Math.floor(i * 0.7));
    ctx.fillRect(16 + i, 52, 14 - i, 1 + Math.floor(i * 0.7));
  }
  ctx.fillStyle = '#e8c45a';
  ctx.fillRect(4, 0, 2, 54);
  ctx.fillRect(26, 0, 2, 54);
  ctx.fillRect(2, 3, 28, 3);
  // Gold diamond crest
  ctx.fillRect(14, 18, 4, 14);
  ctx.fillRect(10, 22, 12, 6);
  ctx.fillStyle = '#fff0a8';
  ctx.fillRect(14, 23, 4, 4);
  return makeCrispPixelTexture(canvas, { color: true, repeat: false });
}

function createBannerFavoniusBlueTexture() {
  const { canvas, ctx } = makePixelCanvas(32, 64);
  ctx.clearRect(0, 0, 32, 64);
  ctx.fillStyle = '#2c6c9c';
  ctx.fillRect(2, 0, 28, 52);
  for (let i = 0; i < 14; i++) {
    ctx.fillRect(2, 52, 14 - i, 1 + Math.floor(i * 0.7));
    ctx.fillRect(16 + i, 52, 14 - i, 1 + Math.floor(i * 0.7));
  }
  ctx.fillStyle = '#f0ede0';
  ctx.fillRect(4, 0, 2, 54);
  ctx.fillRect(26, 0, 2, 54);
  ctx.fillStyle = '#ebd07f';
  ctx.fillRect(15, 16, 2, 20);
  ctx.fillRect(9, 22, 14, 3);
  ctx.fillRect(12, 19, 8, 2);
  return makeCrispPixelTexture(canvas, { color: true, repeat: false });
}

function createAwningStripeTexture(colA, colB) {
  const { canvas, ctx } = makePixelCanvas(32, 32);
  for (let x = 0; x < 32; x += 8) {
    ctx.fillStyle = colA;
    ctx.fillRect(x, 0, 4, 32);
    ctx.fillStyle = colB;
    ctx.fillRect(x + 4, 0, 4, 32);
  }
  ctx.fillStyle = 'rgba(0,0,0,0.16)';
  ctx.fillRect(0, 29, 32, 3);
  return makeCrispPixelTexture(canvas, { color: true, repeat: false });
}

/**
 * Generate and return all procedural pixel-art textures used across the valley,
 * continent, Mondstadt citadel, and satellite villages.
 */
export function createPixelTextures(maxAnisotropy = 8) {
  const aniso = Math.max(1, Math.min(4, maxAnisotropy || 4));
  const road_main = createCalmRoadMainTexture(maxAnisotropy);
  const plaza_stone = createCalmPlazaStoneTexture(maxAnisotropy);
  const alley_stone = createCalmAlleyStoneTexture(maxAnisotropy);
  const curb_stone = createCurbStoneTexture(maxAnisotropy);
  const park_grass = createParkGrassTexture(maxAnisotropy);

  // Height-Buffer-First Pixel Art architectural texture pairs (albedo + matched bumpMap)
  const roofAmberSet = createHeightRoofTileSet(ROOF_PALETTE_AMBER, 42101, aniso);
  const roofRedSet = createHeightRoofTileSet(ROOF_PALETTE_RED, 42211, aniso);
  const roofSlateSet = createHeightRoofTileSet(ROOF_PALETTE_SLATE, 12399, aniso);
  const roofWoodSet = createHeightRoofTileSet(ROOF_PALETTE_WOOD, 42301, aniso);
  const chimneyStoneSet = createHeightStoneWallSet(CHIMNEY_STONE_PALETTE, 11223, { warmRatio: 0.0, bottomMoss: false }, aniso);
  const stoneWallSet = createHeightStoneWallSet(CHIMNEY_STONE_PALETTE, 21041, { warmRatio: 0.20, bottomMoss: true }, aniso);
  const plinthStoneSet = createHeightStoneWallSet(['#171c22', '#2d3640', '#4d5763', '#707b87', '#9aa5b0'], 44921, { warmRatio: 0.12, bottomMoss: true }, aniso);
  const timberBeamSet = createHeightTimberBeamSet(TIMBER_BEAM_PALETTE, 34119, aniso);
  const plasterWallSet = createHeightPlasterWallSet(PLASTER_WALL_PALETTE, 21911, aniso);
  const woodDoorSet = createHeightWoodDoorSet(41501, aniso);
  const windowGlassSet = createHeightWindowGlassSet(2, aniso);
  const windowGlassTallSet = createHeightWindowGlassSet(3, aniso);
  const brickChimneySet = createHeightBrickChimneySet(35123, aniso);

  const city_wall_stone = stoneWallSet.albedoTex;
  const roof_terracotta = roofAmberSet.albedoTex;
  const roof_teal_slate = roofSlateSet.albedoTex;
  const roof_wood_brown = roofWoodSet.albedoTex;
  const windmill_sail = createOpaqueWindmillSailTexture();
  const gate_wood_door = woodDoorSet.albedoTex;
  const portcullis_iron = createPortcullisIronTexture();
  const contact_ao_rect = createContactAORectTexture();
  const contact_ao_disc = createContactAODiscTexture();
  const banner_red_gold = createBannerRedGoldTexture();
  const banner_favonius_blue = createBannerFavoniusBlueTexture();
  const awning_stripes = [
    createAwningStripeTexture('#be4f43', '#f4ebd4'),
    createAwningStripeTexture('#3c78a8', '#f4ebd4'),
    createAwningStripeTexture('#4c8f58', '#f4ebd4'),
    createAwningStripeTexture('#d49e39', '#f4ebd4'),
  ];

  const bumps = {
    roofTile: roofAmberSet.bumpTex,
    roofTileRed: roofRedSet.bumpTex,
    roofTileSlate: roofSlateSet.bumpTex,
    roofTileWood: roofWoodSet.bumpTex,
    chimneyStone: chimneyStoneSet.bumpTex,
    stoneWall: stoneWallSet.bumpTex,
    castlePlinthStone: plinthStoneSet.bumpTex,
    timberBeam: timberBeamSet.bumpTex,
    plasterWall: plasterWallSet.bumpTex,
    woodDoor: woodDoorSet.bumpTex,
    brickChimney: brickChimneySet.bumpTex,
  };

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
    // New Height-Buffer-First architectural textures + matched bump maps
    roofTile: roofAmberSet.albedoTex,
    roofTileRed: roofRedSet.albedoTex,
    roofTileSlate: roofSlateSet.albedoTex,
    roofTileBump: roofAmberSet.bumpTex,
    roofTileRedBump: roofRedSet.bumpTex,
    roofTileSlateBump: roofSlateSet.bumpTex,
    chimneyStone: chimneyStoneSet.albedoTex,
    chimneyStoneBump: chimneyStoneSet.bumpTex,
    stoneWall: stoneWallSet.albedoTex,
    stoneWallBump: stoneWallSet.bumpTex,
    timberBeam: timberBeamSet.albedoTex,
    timberBeamBump: timberBeamSet.bumpTex,
    plasterWall: plasterWallSet.albedoTex,
    plasterWallBump: plasterWallSet.bumpTex,
    woodDoor: woodDoorSet.albedoTex,
    woodDoorBump: woodDoorSet.bumpTex,
    windowGlass: windowGlassSet.albedoTex,
    windowGlassEmissive: windowGlassSet.emissiveTex,
    windowGlassTall: windowGlassTallSet.albedoTex,
    windowGlassTallEmissive: windowGlassTallSet.emissiveTex,
    brickChimneyBump: brickChimneySet.bumpTex,
    bumps,
    // Architectural pixel-art Tudor wall variants (unified palette, zero #000000 outline)
    tudorPlain: createTudorWallTexture('plain', 10401),
    tudorWindow: createTudorWallTexture('window', 10427),
    tudorWindowIvy: createTudorIvyTexture(10911),
    tudorWindowLit: createTudorWallTexture('lit', 10459),
    tudorWindowLitEmissive: createTudorWindowEmissiveTexture(),
    stoneBase: stoneWallSet.albedoTex,
    tudorWallPlain: createCrispTudorWallTexture('plain', 31001),
    tudorWallWindow: createCrispTudorWallTexture('window', 31051),
    tudorWallLit: createCrispTudorWallTexture('lit', 31099),
    tudorWallLitEmissive: createCrispTudorLitEmissiveTexture(),
    ivyDecal: createIvyDecalTexture(33107),
    darkWoodPlank: timberBeamSet.albedoTex,
    brickChimney: brickChimneySet.albedoTex,
    signBlacksmith: createHangingSignTexture('blacksmith'),
    signTavern: createHangingSignTexture('tavern'),
    signFlower: createHangingSignTexture('flower'),
    signFood: createHangingSignTexture('food'),
    questBoardPaper: createQuestBoardTexture(),
    // Master aliases keeping 100% compatibility across all city/world builders
    road_main,
    plaza_stone,
    alley_stone,
    curb_stone,
    park_grass,
    city_wall_stone,
    roof_terracotta,
    roof_teal_slate,
    roof_wood_brown,
    windmill_sail,
    gate_wood_door,
    portcullis_iron,
    contact_ao_rect,
    contact_ao_disc,
    banner_red_gold,
    banner_favonius_blue,
    awning_stripes,
    castleStone: chimneyStoneSet.albedoTex,
    castlePlinthStone: plinthStoneSet.albedoTex,
    roofTerracotta: roofAmberSet.albedoTex,
    roofWoodBrown: roofWoodSet.albedoTex,
    roofTeal: roofSlateSet.albedoTex,
    roofCathedralSlate: roofSlateSet.albedoTex,
    roofBurgundy: roofRedSet.albedoTex,
    cobblestone: plaza_stone,
    cobblestoneOchre: road_main,
    cobbleCream: road_main,
    sidewalkStone: plaza_stone,
    windmillSail: windmill_sail,
    awningRed: awning_stripes[0],
    awningBlue: awning_stripes[1],
    awningGreen: awning_stripes[2],
    awningYellow: awning_stripes[3],
    awningTeal: createAwningStripeTexture('#388f96', '#f4ebd4'),
    awningAlchemist: createAlchemistAwningTexture(),
    roseWindow: createRoseWindowTexture(),
    stainedGlass: createStainedGlassTexture(),
    grapevine: createGrapevineTexture(),
    bannerTeal: banner_favonius_blue,
    bannerCrimson: banner_red_gold,
  };

  // Ensure ALL tileable architectural textures wrap cleanly for world-meter UVs
  const crispTileableKeys = [
    'roofTile',
    'roofTileRed',
    'roofTileSlate',
    'roofTileBump',
    'roofTileRedBump',
    'roofTileSlateBump',
    'chimneyStone',
    'chimneyStoneBump',
    'stoneWall',
    'stoneWallBump',
    'timberBeam',
    'timberBeamBump',
    'plasterWall',
    'plasterWallBump',
    'woodDoor',
    'woodDoorBump',
    'windowGlass',
    'windowGlassEmissive',
    'castleStone',
    'castlePlinthStone',
    'city_wall_stone',
    'stoneBase',
    'brickChimney',
    'brickChimneyBump',
    'darkWoodPlank',
    'bridgeWood',
    'roofTerracotta',
    'roofWoodBrown',
    'roofTeal',
    'roof_terracotta',
    'roof_teal_slate',
    'roof_wood_brown',
    'roofCathedralSlate',
    'roofBurgundy',
    'tudorWallPlain',
    'tudorWallWindow',
    'tudorWallLit',
    'tudorWallLitEmissive',
    'tudorWindow',
    'tudorWindowIvy',
    'tudorWindowLit',
    'tudorWindowLitEmissive',
    'rock',
    'bark',
  ];
  for (const k of crispTileableKeys) {
    const t = textures[k];
    if (t) {
      t.wrapS = THREE.RepeatWrapping;
      t.wrapT = THREE.RepeatWrapping;
      t.needsUpdate = true;
    }
  }

  textures.dispose = () => {
    const seen = new Set();
    const disposeVal = (val) => {
      if (!val || seen.has(val)) return;
      if (Array.isArray(val)) {
        val.forEach(disposeVal);
      } else if (typeof val.dispose === 'function') {
        seen.add(val);
        val.dispose();
      }
    };
    for (const [key, val] of Object.entries(textures)) {
      if (key !== 'dispose') disposeVal(val);
    }
  };

  return textures;
}
