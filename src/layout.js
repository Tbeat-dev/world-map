import {
  PATH_HALF_WIDTH,
  getPathCenterX,
  getPathDistance,
  getTerrainHeight,
  getTerrainSlope,
  fbm2D,
} from './terrain.js';

/**
 * Deterministic PRNG (Mulberry32).
 */
export function createSeededRng(seed) {
  let a = (Number(seed) | 0) >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Pure procedural world layout generator (trees, landmark tree, boulders, shade discs).
 * Zero Three.js/DOM dependencies so it is fast and unit-testable in Node.
 */
export function generateWorldLayout(seed = 4207) {
  const rng = createSeededRng(seed + 17);

  // 1. Place Hero Landmark Great Tree slightly off-center beside the winding path
  const pathAtLandmarkZ = getPathCenterX(-6.0, seed);
  const landmarkX = pathAtLandmarkZ - 8.2;
  const landmarkZ = -6.0;
  const landmarkY = getTerrainHeight(landmarkX, landmarkZ, seed);

  const trees = [
    {
      type: 'landmark',
      x: landmarkX,
      y: landmarkY,
      z: landmarkZ,
      scale: 1.0,
      rotation: rng() * Math.PI * 2,
      canopyRadius: 6.4,
      trunkRadius: 0.95,
      seed: Math.floor(rng() * 100000),
    },
  ];

  // Keep camera foreground sightline corridor clear so the Landmark tree is framed cleanly
  const isInSightline = (x, z) => {
    // Camera sits around (11, h, 27) looking toward (-3, h, -4)
    const ax = 10.5;
    const az = 28.0;
    const bx = landmarkX + 0.5;
    const bz = landmarkZ;
    const abx = bx - ax;
    const abz = bz - az;
    const len2 = abx * abx + abz * abz;
    const t = Math.max(0, Math.min(1, ((x - ax) * abx + (z - az) * abz) / len2));
    const px = ax + abx * t;
    const pz = az + abz * t;
    return Math.hypot(x - px, z - pz) < 6.2;
  };

  // Helper to validate minimum distance between trunks and clear path
  const canPlaceTree = (x, z, minClear, pathClearance) => {
    if (Math.abs(x) > 42.5 || Math.abs(z) > 42.5) return false;
    if (getPathDistance(x, z, seed) < pathClearance) return false;
    if (getTerrainSlope(x, z, seed) > 0.36) return false;
    if (isInSightline(x, z)) return false;

    for (let i = 0; i < trees.length; i++) {
      const other = trees[i];
      const req = other.type === 'landmark' ? Math.max(minClear, 9.2) : minClear;
      if (Math.hypot(x - other.x, z - other.z) < req) return false;
    }
    return true;
  };

  // 2. Hand-composed mid-ground accent groves framing the clearing
  const targetTreeCount = 41;
  const maxAttempts = 1200;

  // Favor a natural ring of oak & pine groves around the clearing and ridges
  let attempts = 0;
  while (trees.length < targetTreeCount && attempts < maxAttempts) {
    attempts++;
    const angle = rng() * Math.PI * 2;
    // Stratified radial distribution: mid-frame grove (13-26m) + lush valley rim (24-42m)
    const layer = attempts < 360 ? 'mid' : 'outer';
    const radius =
      layer === 'mid' ? 12.5 + rng() * 14.5 : 22.0 + rng() * 20.5;

    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;

    // Grove clumping via FBM noise so trees group organically with breathing gaps
    const groveNoise = fbm2D(x * 0.055 + 2.1, z * 0.055 - 1.3, seed + 503);
    if (groveNoise < 0.34 && attempts < 850) continue;

    // Mix broadleaf oaks (~56%) and taller pines (~44%), pines favoring slightly higher ground/rim
    const y = getTerrainHeight(x, z, seed);
    const pineChance = y > 2.2 || radius > 26 ? 0.56 : 0.34;
    const type = rng() < pineChance ? 'pine' : 'oak';

    const minSpacing = type === 'pine' ? 4.9 : 5.7;
    const pathMargin = PATH_HALF_WIDTH + (type === 'pine' ? 2.8 : 3.6);

    if (!canPlaceTree(x, z, minSpacing, pathMargin)) continue;

    const scale =
      type === 'pine' ? 0.88 + rng() * 0.44 : 0.84 + rng() * 0.4;

    trees.push({
      type,
      x,
      y,
      z,
      scale,
      rotation: rng() * Math.PI * 2,
      canopyRadius: (type === 'pine' ? 2.35 : 3.45) * scale,
      trunkRadius: (type === 'pine' ? 0.34 : 0.46) * scale,
      seed: Math.floor(rng() * 100000),
    });
  }

  // 3. Soft baked ground shade discs under every tree canopy
  const shadeDiscs = trees.map((t) => ({
    x: t.x,
    z: t.z,
    r: t.canopyRadius * (t.type === 'landmark' ? 1.08 : 1.05),
  }));

  // 4. Low-poly moss-capped boulders tucked beside the path, near tree roots, and on hillsides
  const rocks = [];
  const targetRocks = 30;
  let rockAttempts = 0;

  while (rocks.length < targetRocks && rockAttempts < 700) {
    rockAttempts++;
    let x;
    let z;

    if (rocks.length < 10 && rng() < 0.75) {
      // Cluster charming trailside stones right along the edge of the winding path
      z = -28 + rng() * 58;
      const side = rng() > 0.5 ? 1 : -1;
      const offset = PATH_HALF_WIDTH + 0.65 + rng() * 2.4;
      x = getPathCenterX(z, seed) + side * offset;
    } else if (rocks.length < 18 && trees.length > 1) {
      // Nest a few boulders organically near tree roots
      const host = trees[Math.floor(rng() * Math.min(trees.length, 14))];
      const a = rng() * Math.PI * 2;
      const d = host.trunkRadius + 1.15 + rng() * 2.1;
      x = host.x + Math.cos(a) * d;
      z = host.z + Math.sin(a) * d;
    } else {
      x = (rng() - 0.5) * 76;
      z = (rng() - 0.5) * 76;
    }

    if (Math.abs(x) > 41 || Math.abs(z) > 41) continue;
    if (getPathDistance(x, z, seed) < PATH_HALF_WIDTH + 0.35) continue;

    // Avoid overlapping tree trunks
    let blocked = false;
    for (let i = 0; i < trees.length; i++) {
      if (Math.hypot(x - trees[i].x, z - trees[i].z) < trees[i].trunkRadius + 0.95) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;

    for (let i = 0; i < rocks.length; i++) {
      if (Math.hypot(x - rocks[i].x, z - rocks[i].z) < rocks[i].radius * 1.45 + 0.5) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;

    const y = getTerrainHeight(x, z, seed);
    const radius = 0.45 + rng() * 0.72;
    const isTall = rng() > 0.6;
    rocks.push({
      x,
      y,
      z,
      radius,
      scaleX: radius * (0.95 + rng() * 0.45),
      scaleY: radius * (isTall ? 0.8 + rng() * 0.35 : 0.48 + rng() * 0.3),
      scaleZ: radius * (0.85 + rng() * 0.45),
      rotY: rng() * Math.PI * 2,
      tiltX: (rng() - 0.5) * 0.25,
      tiltZ: (rng() - 0.5) * 0.25,
      shade: 0.88 + rng() * 0.22,
    });
  }

  return {
    seed,
    landmark: trees[0],
    trees,
    rocks,
    shadeDiscs,
  };
}
