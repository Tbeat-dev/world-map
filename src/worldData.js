/**
 * Pure Quest / RPG Points of Interest (POI) registry for the 1920m x 1920m continent.
 * Exported cleanly with coordinates, type, biome, radius, and target foundation height
 * so Quest / NPC / Encounter systems can plug straight in.
 *
 * ZERO Three.js / DOM dependencies.
 */

export const POI_TYPES = {
  CAMP: 'camp',
  RUIN: 'ruin',
  DUNGEON: 'dungeon',
  HARBOR: 'harbor',
  TOWER: 'tower',
  ALTAR: 'altar',
};

export const POI_TYPE_META = {
  camp: { label: 'Trại địch', color: '#e3614d', icon: 'flame' },
  ruin: { label: 'Phế tích cổ', color: '#53d1b3', icon: 'sparkles' },
  dungeon: { label: 'Hầm ngục', color: '#9c7ce8', icon: 'skull' },
  harbor: { label: 'Cảng & Hải đăng', color: '#f2b852', icon: 'anchor' },
  tower: { label: 'Tháp bỏ hoang', color: '#d4c39c', icon: 'tower' },
  altar: { label: 'Tế đàn', color: '#78d8ff', icon: 'sun' },
};

/**
 * 10 handcrafted Quest POIs spread cleanly across all 5 biomes,
 * well clear of Cider Lake, the citadel, satellite villages, and rivers.
 */
export const WORLD_POIS = [
  // 3 Enemy / Bandit Camps along trade roads & ridges
  {
    id: 'bandit_camp_meadow',
    name: 'Trại Cướp Thảo Nguyên',
    shortName: 'Trại Thảo Nguyên',
    type: POI_TYPES.CAMP,
    biome: 'meadow',
    x: -165,
    z: 390,
    radius: 22,
    targetHeight: 6.5,
    color: '#e3614d',
    description: 'Trại gỗ nhọn nằm cạnh lối mòn dẫn về Trang Trại Nho.',
  },
  {
    id: 'bandit_camp_autumn',
    name: 'Trại Cướp Rừng Thu',
    shortName: 'Trại Rừng Thu',
    type: POI_TYPES.CAMP,
    biome: 'autumn',
    x: 545,
    z: 35,
    radius: 22,
    targetHeight: 24.0,
    color: '#e3614d',
    description: 'Chòi canh gỗ và lều vải ẩn mình giữa rừng lá vàng cam.',
  },
  {
    id: 'bandit_camp_highland',
    name: 'Trại Sơn Tặc Cao Nguyên',
    shortName: 'Trại Sơn Tặc',
    type: POI_TYPES.CAMP,
    biome: 'highland',
    x: -245,
    z: -415,
    radius: 23,
    targetHeight: 48.0,
    color: '#e3614d',
    description: 'Sào huyệt kiên cố trên sườn đá cao nguyên thông phía Bắc.',
  },

  // 2 Ancient Temple Ruins with glowing jade altars
  {
    id: 'ruin_meadow',
    name: 'Phế Tích Đền Cổ',
    shortName: 'Đền Cổ Nam',
    type: POI_TYPES.RUIN,
    biome: 'meadow',
    x: -275,
    z: 495,
    radius: 24,
    targetHeight: 8.2,
    color: '#53d1b3',
    description: 'Vòng cột đá vỡ nát bao quanh bệ thờ ánh ngọc trên đồi cỏ.',
  },
  {
    id: 'ruin_autumn',
    name: 'Đền Cổ Hổ Phách',
    shortName: 'Đền Hổ Phách',
    type: POI_TYPES.RUIN,
    biome: 'autumn',
    x: 530,
    z: -295,
    radius: 24,
    targetHeight: 18.0,
    color: '#53d1b3',
    description: 'Thánh tích đá rêu cổ kính lấp lánh giữa rừng thu sâu.',
  },

  // 2 Ancient Dungeon / Cave Entrances carved into cliffs
  {
    id: 'dungeon_north',
    name: 'Hầm Ngục Băng Sơn',
    shortName: 'Hầm Băng Sơn',
    type: POI_TYPES.DUNGEON,
    biome: 'highland',
    x: 150,
    z: -515,
    radius: 22,
    targetHeight: 72.0,
    color: '#9c7ce8',
    description: 'Cổng đá đồ sộ khắc ấn cổ ăn sâu vào vách núi tuyết phía Bắc.',
  },
  {
    id: 'dungeon_west',
    name: 'Hang Đá Rêu Tây',
    shortName: 'Hang Rêu Tây',
    type: POI_TYPES.DUNGEON,
    biome: 'wetland',
    x: -555,
    z: -75,
    radius: 22,
    targetHeight: 8.5,
    color: '#9c7ce8',
    description: 'Cửa hang cổ phủ rêu xanh cạnh đầm nước phía Tây.',
  },

  // 1 Coastal Fishing Harbor & Striped Lighthouse (South Coast)
  {
    id: 'harbor_lighthouse',
    name: 'Cảng Cá & Hải Đăng',
    shortName: 'Hải Đăng Nam',
    type: POI_TYPES.HARBOR,
    biome: 'coast',
    x: 92,
    z: 668,
    radius: 28,
    targetHeight: 2.8,
    color: '#f2b852',
    description: 'Cầu tàu gỗ, thuyền buồm nhỏ và ngọn hải đăng kẻ sọc đỏ–kem.',
  },

  // 1 Abandoned Stone Watchtower (Western Highland)
  {
    id: 'abandoned_watchtower',
    name: 'Tháp Canh Bỏ Hoang',
    shortName: 'Tháp Bỏ Hoang',
    type: POI_TYPES.TOWER,
    biome: 'highland',
    x: -440,
    z: -340,
    radius: 18,
    targetHeight: 36.0,
    color: '#d4c39c',
    description: 'Tháp đá cổ nghiêng rêu nhìn xuống toàn bộ thung lũng phía Tây.',
  },

  // 1 Sacred Snow Peak Altar (Highest Northern Peak)
  {
    id: 'snow_altar',
    name: 'Tế Đàn Đỉnh Tuyết',
    shortName: 'Tế Đàn Tuyết',
    type: POI_TYPES.ALTAR,
    biome: 'highland',
    x: -22,
    z: -600,
    radius: 20,
    targetHeight: 103.5,
    color: '#78d8ff',
    description: 'Vòng trụ băng đá linh thiêng ngự trên đỉnh núi cao nhất đại lục.',
  },
];

export function isNearPOI(x, z, pad = 0) {
  for (let i = 0; i < WORLD_POIS.length; i++) {
    const p = WORLD_POIS[i];
    if (Math.hypot(x - p.x, z - p.z) <= p.radius + pad) return true;
  }
  return false;
}

export function getPOIById(id) {
  return WORLD_POIS.find((p) => p.id === id) || null;
}
