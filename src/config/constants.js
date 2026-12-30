export const WORLD_CONFIG = {
  WORLD_SIZE: 1000,
  WORLD_HALF: 500,
  PARCEL_SIZE: 200, // 5x5 parcels across 1,000x1,000u
  CHUNK_SIZE: 100, // 10x10 chunks; 1 parcel = exact 2x2 chunks
  TERRAIN_SEGMENTS: 20, // Exact 5.0u terrain grid (1 cell = 2x2 logical tiles)
  HEIGHTMAP_STEP: 2, // 2.0u baked Float32Array (501x501)
  TILE_SIZE: 2.5, // 2.5u logical tile (80x80 tiles per 200u parcel)
  ACTIVE_CHUNK_RADIUS: 2, // 5x5 chunk streaming window (500x500u live)
  FLOATING_ORIGIN_THRESHOLD: 240,
  MAX_TILE_SLOPE_DEG: 15,
  GRAVITY: 28,
};

export const PLAYER_CONFIG = {
  RADIUS: 0.55,
  HEIGHT: 1.75,
  EYE_HEIGHT: 1.52,
  MOVE_SPEED: 7.8,
  PATH_SPEED_MULT: 1.35, // +35% speed on stone_path tiles
  JUMP_VELOCITY: 11.0,
  INTERACT_RANGE: 3.6,
  TOOL_SWING_DURATION: 0.34,
  TILE_REACH: 3.1,
};

export const ITEMS = {
  wheat_seed: {
    id: 'wheat_seed',
    name: '밀 씨앗',
    short: '밀씨',
    category: 'seed',
    buyPrice: 15,
    sellPrice: 7,
    icon: '🌱',
  },
  wheat: {
    id: 'wheat',
    name: '황금 밀',
    short: '밀',
    category: 'crop',
    buyPrice: 0,
    sellPrice: 45,
    icon: '🌾',
  },
  pumpkin_seed: {
    id: 'pumpkin_seed',
    name: '호박 씨앗',
    short: '호박씨',
    category: 'seed',
    buyPrice: 45,
    sellPrice: 22,
    icon: '🌱',
  },
  pumpkin: {
    id: 'pumpkin',
    name: '달콤 호박',
    short: '호박',
    category: 'crop',
    buyPrice: 0,
    sellPrice: 110,
    icon: '🎃',
  },
  apple_sapling: {
    id: 'apple_sapling',
    name: '사과 묘목',
    short: '묘목',
    category: 'seed',
    buyPrice: 220,
    sellPrice: 110,
    icon: '🌳',
  },
  apple: {
    id: 'apple',
    name: '빨간 사과',
    short: '사과',
    category: 'crop',
    buyPrice: 0,
    sellPrice: 65,
    icon: '🍎',
  },
  stone: {
    id: 'stone',
    name: '단단한 돌',
    short: '돌',
    category: 'ore',
    buyPrice: 12,
    sellPrice: 18,
    icon: '🪨',
  },
  iron_ore: {
    id: 'iron_ore',
    name: '철광석',
    short: '철광',
    category: 'ore',
    buyPrice: 0,
    sellPrice: 52,
    icon: '⛏',
  },
  crystal: {
    id: 'crystal',
    name: '청빛 수정',
    short: '수정',
    category: 'ore',
    buyPrice: 0,
    sellPrice: 95,
    icon: '💎',
  },
  stone_path: {
    id: 'stone_path',
    name: '돌길 타일',
    short: '돌길',
    category: 'tile',
    buyPrice: 10,
    sellPrice: 5,
    icon: '🧱',
  },
  wooden_pier: {
    id: 'wooden_pier',
    name: '나무 잔교',
    short: '잔교',
    category: 'tile',
    buyPrice: 18,
    sellPrice: 9,
    icon: '🪵',
  },
  shipping_bin: {
    id: 'shipping_bin',
    name: '현장 출하함',
    short: '출하함',
    category: 'tile',
    buyPrice: 120,
    sellPrice: 60,
    icon: '📦',
  },
  fish_trap: {
    id: 'fish_trap',
    name: '수변 통발',
    short: '통발',
    category: 'tile',
    buyPrice: 85,
    sellPrice: 42,
    icon: '🪤',
  },
  river_fish: {
    id: 'river_fish',
    name: '강물고기',
    short: '물고기',
    category: 'fish',
    buyPrice: 0,
    sellPrice: 55,
    icon: '🐟',
  },
  silver_trout: {
    id: 'silver_trout',
    name: '은빛 송어',
    short: '송어',
    category: 'fish',
    buyPrice: 0,
    sellPrice: 95,
    icon: '🐠',
  },
  fence: {
    id: 'fence',
    name: '목재 울타리',
    short: '울타리',
    category: 'tile',
    buyPrice: 10,
    sellPrice: 5,
    icon: '🚧',
  },
  street_lamp: {
    id: 'street_lamp',
    name: '마을 가로등',
    short: '가로등',
    category: 'tile',
    buyPrice: 65,
    sellPrice: 32,
    icon: '🏮',
  },
  warp_obelisk: {
    id: 'warp_obelisk',
    name: '워프 비석',
    short: '비석',
    category: 'tile',
    buyPrice: 240,
    sellPrice: 120,
    icon: '🗿',
  },
};

export const FIXED_TOOL_SLOTS = [
  { key: '1', id: 'hoe', kind: 'tool', label: '괭이', sub: '개간', icon: '⛏️', glyph: '⟋' },
  { key: '2', id: 'scythe', kind: 'tool', label: '낫', sub: '수확/철거', icon: '🌾', glyph: '⤾' },
  { key: '3', id: 'pickaxe', kind: 'tool', label: '곡괭이', sub: '채광', icon: '⚒', glyph: '⚒' },
];

export const HOTBAR_TABS = [
  {
    id: 'farm',
    shortLabel: '농사',
    label: '농사·수변',
    slots: [
      { key: '4', id: 'wheat_seed', kind: 'place', label: '밀 씨앗', sub: '파종', icon: '🌱', itemId: 'wheat_seed' },
      { key: '5', id: 'pumpkin_seed', kind: 'place', label: '호박씨', sub: '인접결실', icon: '🎃', itemId: 'pumpkin_seed' },
      { key: '6', id: 'apple_sapling', kind: 'place', label: '사과묘목', sub: '3×3권장', icon: '🌳', itemId: 'apple_sapling' },
      { key: '7', id: 'wooden_pier', kind: 'place', label: '잔교', sub: '수변', icon: '🪵', itemId: 'wooden_pier' },
      { key: '8', id: 'fish_trap', kind: 'place', label: '통발', sub: '수변어획', icon: '🪤', itemId: 'fish_trap' },
    ],
  },
  {
    id: 'infra',
    shortLabel: '건축',
    label: '건축·인프라',
    slots: [
      { key: '4', id: 'stone_path', kind: 'place', label: '돌길', sub: '이속+35%', icon: '🧱', itemId: 'stone_path' },
      { key: '5', id: 'shipping_bin', kind: 'place', label: '출하함', sub: '납품함', icon: '📦', itemId: 'shipping_bin' },
      { key: '6', id: 'fence', kind: 'place', label: '울타리', sub: '자동연결', icon: '🚧', itemId: 'fence' },
      { key: '7', id: 'street_lamp', kind: 'place', label: '가로등', sub: '야간점등', icon: '🏮', itemId: 'street_lamp' },
      { key: '8', id: 'warp_obelisk', kind: 'place', label: '비석', sub: '즉시워프', icon: '🗿', itemId: 'warp_obelisk' },
    ],
  },
];

// Default visible 8 slots (tab 0) for convenience
export const HOTBAR_SLOTS = [...FIXED_TOOL_SLOTS, ...HOTBAR_TABS[0].slots];

export const SELLABLE_ITEM_IDS = [
  'wheat',
  'pumpkin',
  'apple',
  'river_fish',
  'silver_trout',
  'stone',
  'iron_ore',
  'crystal',
];

export const TOOL_UPGRADES = [
  { level: 1, name: '기본 도구 (1×1)', range: '1×1', cost: 0 },
  { level: 2, name: '강화 도구 (1×3)', range: '1×3', cost: 320 },
  { level: 3, name: '장인 도구 (3×3)', range: '3×3', cost: 980 },
];

export const TRADE_TIERS = [
  {
    rank: 1,
    label: '신입 개척자',
    minScore: 0,
    buyDiscount: 0,
    questBonusMult: 1.0,
    perkText: '기본 상점 이용 · 3~4일차 의뢰 완료로 단골 해금',
  },
  {
    rank: 2,
    label: '단골 개척자',
    minScore: 1450,
    buyDiscount: 0.05,
    questBonusMult: 1.1,
    perkText: '워프 비석 구매 해금 · 상점 5% 할인 · 의뢰 보상 +10%',
  },
  {
    rank: 3,
    label: 'VIP 개척자',
    minScore: 3800,
    buyDiscount: 0.12,
    questBonusMult: 1.25,
    perkText: '워프 비석 구매 해금 · 상점 12% 할인 · 의뢰 보상 +25%',
  },
];

export const ITEM_UNLOCK_RANKS = {
  warp_obelisk: 2,
};

export const PARCEL_BIOME_BONUSES = {
  hub_river: {
    id: 'hub_river',
    name: '강변 평지',
    shortBadge: '거점',
    bonusLabel: '거점 · 강 · 도로 자동 보호',
    bonusDesc: '시작 마을 구획 (평탄화 시 건물·강·연못·도로 보호)',
    color: '#f4df8c',
    cropBonusChance: 0,
    mineBonusChance: 0,
    troutTrapChance: 0.15,
    troutFishChance: 0.15,
    troutPerfectChance: 0.55,
  },
  fertile_meadow: {
    id: 'fertile_meadow',
    name: '강 건너 비옥한 초원',
    shortBadge: '작물+',
    bonusLabel: '작물 풍작 +30%',
    bonusDesc: '밀·호박·사과 수확 시 30% 확률로 추가 +1개 수확',
    color: '#8cf09a',
    cropBonusChance: 0.3,
    mineBonusChance: 0,
    troutTrapChance: 0.15,
    troutFishChance: 0.15,
    troutPerfectChance: 0.55,
  },
  highland_mine: {
    id: 'highland_mine',
    name: '북부 고원 광산지대',
    shortBadge: '광맥+',
    bonusLabel: '광맥 밀집 · 채광 +35%',
    bonusDesc: '철광석·수정 광맥 밀집 + 채광 시 35% 확률로 추가 +1개',
    color: '#9ce6ff',
    cropBonusChance: 0,
    mineBonusChance: 0.35,
    troutTrapChance: 0.15,
    troutFishChance: 0.15,
    troutPerfectChance: 0.55,
  },
  pond_forest: {
    id: 'pond_forest',
    name: '연못가 숲 지대',
    shortBadge: '송어+',
    bonusLabel: '은빛 송어 확률 UP',
    bonusDesc: '통발 송어 38% · 직접 낚시 일반 35% / 완벽 75%',
    color: '#7cd8ff',
    cropBonusChance: 0,
    mineBonusChance: 0,
    troutTrapChance: 0.38,
    troutFishChance: 0.35,
    troutPerfectChance: 0.75,
  },
  outer_plateau: {
    id: 'outer_plateau',
    name: '외곽 암반 고원',
    shortBadge: '수정+',
    bonusLabel: '수정 광맥 · 채광 +20%',
    bonusDesc: '외곽 고지대 수정 광맥 비율 증가 + 채광 +20% 추가',
    color: '#c9d7e8',
    cropBonusChance: 0,
    mineBonusChance: 0.2,
    troutTrapChance: 0.15,
    troutFishChance: 0.15,
    troutPerfectChance: 0.55,
  },
  open_plains: {
    id: 'open_plains',
    name: '완만한 개척 평원',
    shortBadge: '평지',
    bonusLabel: '대규모 평지 개간',
    bonusDesc: '경사가 완만해 넓은 밭과 도로·마을 구획 정리에 유리',
    color: '#cde39e',
    cropBonusChance: 0.1,
    mineBonusChance: 0,
    troutTrapChance: 0.15,
    troutFishChance: 0.15,
    troutPerfectChance: 0.55,
  },
};

export const QUEST_POOL = {
  crop: [
    { itemId: 'wheat', minQty: 4, maxQty: 6, label: '농사' },
    { itemId: 'pumpkin', minQty: 1, maxQty: 3, label: '농사' },
    { itemId: 'apple', minQty: 2, maxQty: 4, label: '농사' },
  ],
  fish: [
    { itemId: 'river_fish', minQty: 1, maxQty: 3, label: '수변' },
    { itemId: 'silver_trout', minQty: 1, maxQty: 2, label: '수변' },
  ],
  ore: [
    { itemId: 'stone', minQty: 4, maxQty: 8, label: '광질' },
    { itemId: 'iron_ore', minQty: 2, maxQty: 4, label: '광질' },
    { itemId: 'crystal', minQty: 1, maxQty: 2, label: '광질' },
  ],
};
