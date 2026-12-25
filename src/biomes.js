/**
 * 5-Biome definitions, soft blending weights, and quick-travel landmarks
 * for the 2800x2800m Quest-scale Ghibli Pixel Art Continent.
 * Pure JS (zero Three.js/DOM dependencies).
 */

export const BIOME_IDS = {
  MEADOW: 'meadow',
  AUTUMN: 'autumn',
  HIGHLAND: 'highland',
  COAST: 'coast',
  WETLAND: 'wetland',
};

export const BIOME_META = {
  meadow: {
    id: 'meadow',
    name: 'Thung lũng Thảo nguyên',
    shortName: 'Thảo nguyên',
    mapColor: '#66a847',
    swatch: '#72b84a',
  },
  autumn: {
    id: 'autumn',
    name: 'Rừng Thu Hổ Phách',
    shortName: 'Rừng thu',
    mapColor: '#d98a36',
    swatch: '#e08e34',
  },
  highland: {
    id: 'highland',
    name: 'Cao nguyên Thông & Núi Đá',
    shortName: 'Cao nguyên',
    mapColor: '#4c7359',
    swatch: '#5d8a6b',
  },
  coast: {
    id: 'coast',
    name: 'Bờ biển Cát Vàng',
    shortName: 'Bờ biển',
    mapColor: '#e2c588',
    swatch: '#e8ca85',
  },
  wetland: {
    id: 'wetland',
    name: 'Đầm Hồ & Suối Rừng',
    shortName: 'Đầm hồ',
    mapColor: '#377c69',
    swatch: '#3e8c76',
  },
};

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Compute smooth normalized weights for the 5 biomes at world position (x, z)
 * scaled for the expansive 2800x2800m continent.
 */
export function getBiomeWeights(x, z, height, slope, noiseOffset = 0, mask = 0.0) {
  const n = noiseOffset * 130.0;

  // 4) Coast beach & sandy islets: strong near sea level AND outer coastline
  const nearShore = 1.0 - smoothstep(0.45, 0.72, mask);
  const coastW = clamp01((1.0 - smoothstep(1.8, 7.6, height)) * Math.max(nearShore, height < 0.25 ? 0.35 : 0.0));

  // 3) Highland & Snow Mountains (North: z < -460 or very high alpine elevation > 48m)
  const northBias = smoothstep(-380.0, -640.0, z + n * 0.75);
  const elevBias = smoothstep(46.0, 62.0, height) * smoothstep(-160.0, -380.0, z);
  const highlandW = clamp01(Math.max(northBias * 0.94, elevBias));

  // 2) Autumn Amber Forest (East: x > 480)
  const eastW = smoothstep(390.0, 650.0, x + n * 0.9) * (1.0 - highlandW * 0.65);

  // 5) Wetland & Streams (West: x < -460)
  const westW = smoothstep(-370.0, -620.0, x + n * 0.9) * (1.0 - highlandW * 0.72);

  // 1) Central Meadow Valley (broad sunlit plain encircling expanded Cider Lake & Windrise)
  const centerFalloff = 1.0 - smoothstep(320.0, 680.0, Math.hypot(x, z - 80));
  const meadowW = clamp01(
    Math.max(centerFalloff * 0.85, 1.0 - Math.min(1, eastW + westW + highlandW * 0.92))
  );

  let m = meadowW * (1.0 - coastW * 0.88);
  let a = eastW * (1.0 - coastW * 0.85);
  let h = highlandW * (1.0 - coastW * 0.9);
  let w = westW * (1.0 - coastW * 0.55);
  let c = coastW * (height > -4.5 ? 1.0 : 0.75);

  if (slope > 0.28 && height > 44.0 && z < -380.0) {
    h += smoothstep(0.28, 0.48, slope) * 0.65;
  }

  const sum = m + a + h + w + c;
  if (sum <= 0.0001) {
    return { meadow: 1, autumn: 0, highland: 0, coast: 0, wetland: 0 };
  }

  return {
    meadow: m / sum,
    autumn: a / sum,
    highland: h / sum,
    coast: c / sum,
    wetland: w / sum,
  };
}

/**
 * Return the dominant biome ID given precomputed weights.
 */
export function getDominantBiomeId(weights) {
  let best = 'meadow';
  let maxW = weights.meadow;
  if (weights.autumn > maxW) { best = 'autumn'; maxW = weights.autumn; }
  if (weights.highland > maxW) { best = 'highland'; maxW = weights.highland; }
  if (weights.coast > maxW) { best = 'coast'; maxW = weights.coast; }
  if (weights.wetland > maxW) { best = 'wetland'; }
  return best;
}

/**
 * Clickable landmark warp presets shown on the minimap, world map, and quick bar.
 */
export const LANDMARK_PRESETS = [
  { id: 'tree', label: 'Cây Đại Thụ', biome: 'meadow', x: 365, z: 580 },
  { id: 'autumn', label: 'Rừng Thu', biome: 'autumn', x: 820, z: -80 },
  { id: 'snow', label: 'Đỉnh Tuyết', biome: 'highland', x: -36, z: -930 },
  { id: 'coast', label: 'Bờ Biển', biome: 'coast', x: 150, z: 995 },
  { id: 'wetland', label: 'Đầm Hồ', biome: 'wetland', x: -820, z: 60 },
];
