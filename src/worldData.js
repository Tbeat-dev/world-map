/**
 * Pure Quest / RPG Points of Interest (POI) registry for the 2800m x 2800m continent.
 * Spaced cleanly outside the expanded Cider Lake (2.4x Mondstadt citadel) and rivers.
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

export const WORLD_POIS = [
  // 3 Enemy / Bandit Camps along trade roads & ridges
  {
    id: 'bandit_camp_meadow',
    name: 'Trại Cướp Thảo Nguyên',
    shortName: 'Trại Thảo Nguyên',
    type: POI_TYPES.CAMP,
    biome: 'meadow',
    x: -260,
    z: 610,
    radius: 24,
    targetHeight: 8.2,
    color: '#e3614d',
    description: 'Trại gỗ nhọn nằm cạnh lối mòn dẫn về Trang Trại Nho.',
  },
  {
    id: 'bandit_camp_autumn',
    name: 'Trại Cướp Rừng Thu',
    shortName: 'Trại Rừng Thu',
    type: POI_TYPES.CAMP,
    biome: 'autumn',
    x: 840,
    z: 65,
    radius: 24,
    targetHeight: 39.4,
    color: '#e3614d',
    description: 'Chòi canh gỗ và lều vải ẩn mình giữa rừng lá vàng cam.',
  },
  {
    id: 'bandit_camp_highland',
    name: 'Trại Sơn Tặc Cao Nguyên',
    shortName: 'Trại Sơn Tặc',
    type: POI_TYPES.CAMP,
    biome: 'highland',
    x: -390,
    z: -710,
    radius: 25,
    targetHeight: 85.2,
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
    x: -375,
    z: 695,
    radius: 26,
    targetHeight: 3.7,
    color: '#53d1b3',
    description: 'Vòng cột đá vỡ nát bao quanh bệ thờ ánh ngọc trên đồi cỏ.',
  },
  {
    id: 'ruin_autumn',
    name: 'Đền Cổ Hổ Phách',
    shortName: 'Đền Hổ Phách',
    type: POI_TYPES.RUIN,
    biome: 'autumn',
    x: 830,
    z: -420,
    radius: 26,
    targetHeight: 34.1,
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
    x: 245,
    z: -805,
    radius: 24,
    targetHeight: 78.4,
    color: '#9c7ce8',
    description: 'Cổng đá đồ sộ khắc ấn cổ ăn sâu vào vách núi tuyết phía Bắc.',
  },
  {
    id: 'dungeon_west',
    name: 'Hang Đá Rêu Tây',
    shortName: 'Hang Rêu Tây',
    type: POI_TYPES.DUNGEON,
    biome: 'wetland',
    x: -875,
    z: -120,
    radius: 24,
    targetHeight: 24.6,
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
    x: 150,
    z: 995,
    radius: 30,
    targetHeight: 3.1,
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
    x: -690,
    z: -560,
    radius: 20,
    targetHeight: 49.8,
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
    x: -36,
    z: -930,
    radius: 22,
    targetHeight: 104.0,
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
