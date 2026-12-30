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
    buyPrice: 10,
    sellPrice: 5,
    icon: '🌱',
  },
  wheat: {
    id: 'wheat',
    name: '황금 밀',
    short: '밀',
    category: 'crop',
    buyPrice: 0,
    sellPrice: 12,
    icon: '🌾',
  },
  pumpkin_seed: {
    id: 'pumpkin_seed',
    name: '호박 씨앗',
    short: '호박씨',
    category: 'seed',
    buyPrice: 28,
    sellPrice: 14,
    icon: '🌱',
  },
  pumpkin: {
    id: 'pumpkin',
    name: '달콤 호박',
    short: '호박',
    category: 'crop',
    buyPrice: 0,
    sellPrice: 32,
    icon: '🎃',
  },
  apple_sapling: {
    id: 'apple_sapling',
    name: '사과 묘목',
    short: '묘목',
    category: 'seed',
    buyPrice: 120,
    sellPrice: 60,
    icon: '🌳',
  },
  apple: {
    id: 'apple',
    name: '빨간 사과',
    short: '사과',
    category: 'crop',
    buyPrice: 0,
    sellPrice: 18,
    icon: '🍎',
  },
  stone: {
    id: 'stone',
    name: '단단한 돌',
    short: '돌',
    category: 'ore',
    buyPrice: 8,
    sellPrice: 5,
    icon: '🪨',
  },
  iron_ore: {
    id: 'iron_ore',
    name: '철광석',
    short: '철광',
    category: 'ore',
    buyPrice: 0,
    sellPrice: 16,
    icon: '⛏',
  },
  crystal: {
    id: 'crystal',
    name: '청빛 수정',
    short: '수정',
    category: 'ore',
    buyPrice: 0,
    sellPrice: 34,
    icon: '💎',
  },
  wood: {
    id: 'wood',
    name: '통나무 목재',
    short: '목재',
    category: 'wood',
    buyPrice: 12,
    sellPrice: 6,
    icon: '🪵',
  },
  stone_path: {
    id: 'stone_path',
    name: '돌길 타일',
    short: '돌길',
    category: 'tile',
    buyPrice: 8,
    sellPrice: 4,
    icon: '🧱',
  },
  wooden_pier: {
    id: 'wooden_pier',
    name: '나무 잔교',
    short: '잔교',
    category: 'tile',
    buyPrice: 15,
    sellPrice: 7,
    icon: '🪵',
  },
  shipping_bin: {
    id: 'shipping_bin',
    name: '현장 출하함',
    short: '출하함',
    category: 'tile',
    buyPrice: 110,
    sellPrice: 55,
    icon: '📦',
  },
  fish_trap: {
    id: 'fish_trap',
    name: '수변 통발',
    short: '통발',
    category: 'tile',
    buyPrice: 75,
    sellPrice: 37,
    icon: '🪤',
  },
  river_fish: {
    id: 'river_fish',
    name: '강물고기',
    short: '물고기',
    category: 'fish',
    buyPrice: 0,
    sellPrice: 16,
    icon: '🐟',
  },
  silver_trout: {
    id: 'silver_trout',
    name: '은빛 송어',
    short: '송어',
    category: 'fish',
    buyPrice: 0,
    sellPrice: 30,
    icon: '🐠',
  },
  fence: {
    id: 'fence',
    name: '목재 울타리',
    short: '울타리',
    category: 'tile',
    buyPrice: 8,
    sellPrice: 4,
    icon: '🚧',
  },
  street_lamp: {
    id: 'street_lamp',
    name: '마을 가로등',
    short: '가로등',
    category: 'tile',
    buyPrice: 60,
    sellPrice: 30,
    icon: '🏮',
  },
  warp_obelisk: {
    id: 'warp_obelisk',
    name: '워프 비석',
    short: '비석',
    category: 'tile',
    buyPrice: 280,
    sellPrice: 140,
    icon: '🗿',
  },
  wood_bench: {
    id: 'wood_bench',
    name: '목재 벤치',
    short: '벤치',
    category: 'decor',
    buyPrice: 0,
    sellPrice: 22,
    icon: '🪑',
  },
  flower_planter: {
    id: 'flower_planter',
    name: '꽃 화단 박스',
    short: '화단',
    category: 'decor',
    buyPrice: 0,
    sellPrice: 17,
    icon: '🌷',
  },
  stone_well: {
    id: 'stone_well',
    name: '마을 석재 우물',
    short: '우물',
    category: 'decor',
    buyPrice: 0,
    sellPrice: 70,
    icon: '🪣',
  },
  wooden_arch: {
    id: 'wooden_arch',
    name: '정원 목재 아치',
    short: '아치',
    category: 'decor',
    buyPrice: 0,
    sellPrice: 55,
    icon: '⛩',
  },
  scarecrow: {
    id: 'scarecrow',
    name: '허수아비',
    short: '허수아비',
    category: 'decor',
    buyPrice: 0,
    sellPrice: 40,
    icon: '🌾',
  },
};

export const FIXED_TOOL_SLOTS = [
  { key: '1', id: 'hoe', kind: 'tool', label: '괭이', sub: '개간', icon: '⛏️', glyph: '⟋' },
  { key: '2', id: 'scythe', kind: 'tool', label: '낫', sub: '수확/철거', icon: '🌾', glyph: '⤾' },
  { key: '3', id: 'pickaxe', kind: 'tool', label: '곡괭이', sub: '채광', icon: '⚒', glyph: '⚒' },
  { key: '4', id: 'axe', kind: 'tool', label: '도끼', sub: '벌목', icon: '🪓', glyph: '🪓' },
];

export const HOTBAR_TABS = [
  {
    id: 'farm',
    shortLabel: '농사',
    label: '농사·과수',
    slots: [
      { key: '5', id: 'wheat_seed', kind: 'place', label: '밀 씨앗', sub: '파종', icon: '🌱', itemId: 'wheat_seed' },
      { key: '6', id: 'pumpkin_seed', kind: 'place', label: '호박씨', sub: '인접결실', icon: '🎃', itemId: 'pumpkin_seed' },
      { key: '7', id: 'apple_sapling', kind: 'place', label: '사과묘목', sub: '3×3권장', icon: '🌳', itemId: 'apple_sapling' },
      { key: '8', id: 'shipping_bin', kind: 'place', label: '출하함', sub: '납품함', icon: '📦', itemId: 'shipping_bin' },
    ],
  },
  {
    id: 'infra',
    shortLabel: '건축',
    label: '건축·인프라',
    slots: [
      { key: '5', id: 'stone_path', kind: 'place', label: '돌길', sub: '이속+35%', icon: '🧱', itemId: 'stone_path' },
      { key: '6', id: 'fence', kind: 'place', label: '울타리', sub: '자동연결', icon: '🚧', itemId: 'fence' },
      { key: '7', id: 'street_lamp', kind: 'place', label: '가로등', sub: '야간점등', icon: '🏮', itemId: 'street_lamp' },
      { key: '8', id: 'warp_obelisk', kind: 'place', label: '비석', sub: '즉시워프', icon: '🗿', itemId: 'warp_obelisk' },
    ],
  },
  {
    id: 'water',
    shortLabel: '수변',
    label: '수변·설비',
    slots: [
      { key: '5', id: 'wooden_pier', kind: 'place', label: '잔교', sub: '수변', icon: '🪵', itemId: 'wooden_pier' },
      { key: '6', id: 'fish_trap', kind: 'place', label: '통발', sub: '수변어획', icon: '🪤', itemId: 'fish_trap' },
      { key: '7', id: 'stone_path', kind: 'place', label: '돌길', sub: '이속+35%', icon: '🧱', itemId: 'stone_path' },
      { key: '8', id: 'stone_well', kind: 'place', label: '우물', sub: '조경', icon: '🪣', itemId: 'stone_well' },
    ],
  },
  {
    id: 'decor',
    shortLabel: '꾸미기',
    label: '조경·인테리어',
    slots: [
      { key: '5', id: 'wood_bench', kind: 'place', label: '벤치', sub: '조경', icon: '🪑', itemId: 'wood_bench' },
      { key: '6', id: 'flower_planter', kind: 'place', label: '화단', sub: '조경', icon: '🌷', itemId: 'flower_planter' },
      { key: '7', id: 'wooden_arch', kind: 'place', label: '아치', sub: '통과조경', icon: '⛩', itemId: 'wooden_arch' },
      { key: '8', id: 'scarecrow', kind: 'place', label: '허수아비', sub: '서리방어', icon: '🌾', itemId: 'scarecrow' },
    ],
  },
];

// Default visible 8 slots (tab 0) for convenience
export const HOTBAR_SLOTS = [...FIXED_TOOL_SLOTS, ...HOTBAR_TABS[0].slots];

export const ITEM_WOOD_RECIPES = {
  wooden_pier: { batch: 5, wood: 4, gold: 15 },
  fence: { batch: 8, wood: 4, gold: 10 },
  shipping_bin: { batch: 1, wood: 8, gold: 30 },
  fish_trap: { batch: 1, wood: 5, gold: 25 },
  street_lamp: { batch: 1, wood: 3, gold: 25 },
};

export const SCARECROW_PROTECT_RADIUS = 5; // tiles (Euclidean <= 5.0 = 12.5u)
export const WILDLIFE_FENCE_NEAR_RADIUS = 2; // tiles (Chebyshev <= 2 with >= 2 fence tiles)

export const INTERIOR_ITEM_IDS = [
  'wood_bench',
  'flower_planter',
  'stone_well',
  'wooden_arch',
  'scarecrow',
];

export const INTERIOR_RECIPES = {
  wood_bench: {
    batch: 1,
    cost: { gold: 45, wood: 4 },
    hotbarHint: '꾸미기-5',
    desc: '아담한 휴식용 목재 벤치 (통과 가능)',
  },
  flower_planter: {
    batch: 1,
    cost: { gold: 35, wood: 3 },
    hotbarHint: '꾸미기-6',
    desc: '형형색색 꽃이 가득한 목재 화단 상자',
  },
  stone_well: {
    batch: 1,
    cost: { gold: 140, wood: 6, stone: 8 },
    hotbarHint: '수변-8',
    desc: '마을 분위기를 살리는 지붕 있는 석재 우물',
  },
  wooden_arch: {
    batch: 1,
    cost: { gold: 110, wood: 8 },
    hotbarHint: '꾸미기-7',
    desc: '돌길 위·옆에 세우는 통과형 정원 목재 아치',
  },
  scarecrow: {
    batch: 1,
    cost: { gold: 80, wood: 5, wheat: 2 },
    hotbarHint: '꾸미기-8',
    desc: `반경 ${SCARECROW_PROTECT_RADIUS}타일 이내 들짐승 서리 100% 차단!`,
  },
};

export const FOREST_REBUILD_CONFIG = {
  normalCost: 180,
  normalWeeks: 2,
  reserveCost: 120,
  reserveWeeks: 1,
  normalYieldMult: 1.4,
  reserveYieldMult: 1.8,
};

export const PARCEL_ESCALATION_RATE = 0.14;

export const OUTPOST_HUB_ESCALATION = {
  goldRate: 0.45,
  matRate: 0.25,
};

export const OUTPOST_HUB_DEF = {
  id: 'outpost_hub',
  name: '개척 지부 (보조 거점)',
  short: '개척 지부',
  cost: { gold: 1200, wood: 24, stone: 16, iron_ore: 6 },
  desc: '지도 즉시 워프 · 지부 침대 수면 · 직원 미요 배치 시 4탭 통합 상점(매입/대장간/토지/미요) 대행',
};

export const PARCEL_BUILDING_ESCALATION = {
  goldRate: 0.35,
  matRate: 0.2,
};

export const PARCEL_MONUMENT_GLOBAL_BONUS = 0.02;
export const PARCEL_MONUMENT_GLOBAL_CAP = 0.2;

export function calcEscalatedParcelPrice(basePrice, ownedCount = 1) {
  const base = Math.max(0, Math.floor(Number(basePrice) || 0));
  if (base <= 0) return 0;
  const extraOwned = Math.max(0, Math.floor(Number(ownedCount) || 1) - 1);
  return Math.round((base * (1 + extraOwned * PARCEL_ESCALATION_RATE)) / 10) * 10;
}

export function calcEscalatedBuildCost(baseCost = {}, existingCount = 0, goldRate = 0, matRate = 0) {
  const idx = Math.max(0, Math.floor(Number(existingCount) || 0));
  const goldMult = 1 + idx * goldRate;
  const matMult = 1 + idx * matRate;
  const cost = {};
  for (const [k, raw] of Object.entries(baseCost || {})) {
    const base = Math.max(0, Math.floor(Number(raw) || 0));
    if (base <= 0) continue;
    cost[k] = k === 'gold' ? Math.round((base * goldMult) / 10) * 10 : Math.ceil(base * matMult);
  }
  return {
    cost,
    order: idx + 1,
    existingCount: idx,
    goldMult: Number(goldMult.toFixed(2)),
    matMult: Number(matMult.toFixed(2)),
  };
}

export const PARCEL_BUILDINGS = [
  {
    id: 'parcel_barn',
    name: '구획 수확 창고',
    short: '수확 창고',
    badge: '창고',
    cost: { gold: 650, wood: 14, stone: 10 },
    effectTag: '구획 수확+25% · 출하+10%',
    desc: '소속 구획의 작물·과수 수확 시 +25% 추가 수확 & 이 구획 출하함 정산액 +10%',
    cropYieldBonus: 0.25,
    shippingBonus: 0.1,
    woodBonus: 0,
    mineBonusChance: 0,
    miyoSpeedMult: 1.0,
    globalShippingBonus: 0,
  },
  {
    id: 'parcel_mill',
    name: '구획 제재·가공소',
    short: '제재·가공소',
    badge: '가공',
    cost: { gold: 780, wood: 18, stone: 12, iron_ore: 4 },
    effectTag: '구획 목재+1 · 채광+25%',
    desc: '소속 구획의 도끼 벌목 목재 +1개 & 광맥 채광 추가 획득 확률 +25%',
    cropYieldBonus: 0,
    shippingBonus: 0,
    woodBonus: 1,
    mineBonusChance: 0.25,
    miyoSpeedMult: 1.0,
    globalShippingBonus: 0,
  },
  {
    id: 'parcel_monument',
    name: '구획 개척 기념비',
    short: '개척 기념비',
    badge: '기념',
    cost: { gold: 1100, wood: 12, stone: 16, iron_ore: 6, crystal: 3 },
    effectTag: '구획 미요+30% · 전역 출하+2%',
    desc: '소속 구획 미요 작업·이동속도 +30% & 전역 출하 보너스 +2% (최대 +20% 중첩)',
    cropYieldBonus: 0,
    shippingBonus: 0,
    woodBonus: 0,
    mineBonusChance: 0,
    miyoSpeedMult: 1.3,
    globalShippingBonus: PARCEL_MONUMENT_GLOBAL_BONUS,
  },
];

export const SELLABLE_ITEM_IDS = [
  'wheat',
  'pumpkin',
  'apple',
  'river_fish',
  'silver_trout',
  'stone',
  'iron_ore',
  'crystal',
  'wood',
];

// Materials protected from automatic shipping (kept in bag for buildings, tools & Miyo cloning)
export const AUTO_SHIP_PROTECTED_IDS = ['wood', 'stone', 'iron_ore', 'crystal'];
export const AUTO_SHIP_PRODUCE_IDS = ['wheat', 'pumpkin', 'apple', 'river_fish', 'silver_trout'];

export const TOOL_UPGRADES = [
  { level: 1, name: '기본 도구 (1×1)', range: '1×1', cost: 0 },
  { level: 2, name: '강화 도구 (1×3)', range: '1×3', cost: 650 },
  { level: 3, name: '장인 도구 (3×3)', range: '3×3', cost: 2800 },
];

export const TRADE_TIERS = [
  {
    rank: 1,
    label: '신입 개척자',
    minScore: 0,
    buyDiscount: 0,
    questBonusMult: 1.0,
    perkText: '기본 상점 이용 · 단골(2,800점) 달성 시 워프 비석 해금',
  },
  {
    rank: 2,
    label: '단골 개척자',
    minScore: 2800,
    buyDiscount: 0.05,
    questBonusMult: 1.1,
    perkText: '워프 비석 구매 해금 · 상점 5% 할인 · 의뢰 보상 +10%',
  },
  {
    rank: 3,
    label: '숙련 개척자',
    minScore: 27000,
    buyDiscount: 0.08,
    questBonusMult: 1.2,
    perkText: '상점 8% 할인 · 의뢰 보상 +20% · 중반 영토 경영 우대',
  },
  {
    rank: 4,
    label: 'VIP 개척자',
    minScore: 120000,
    buyDiscount: 0.12,
    questBonusMult: 1.3,
    perkText: '상점 12% 특급 할인 · 의뢰 보상 +30% · 최고 등급 개척자',
  },
];

export const ITEM_UNLOCK_RANKS = {
  warp_obelisk: 2,
};

export const VILLAGE_DECOR_UPGRADES = [
  {
    id: 'market_awning',
    name: '매입상 천막·진열대 확장',
    short: '시장 천막',
    cost: 750,
    iconId: 'market_awning',
    effectTag: '출하함 한정 +10%',
    desc: '하나의 상점에 천막·진열대를 확장합니다. (출하함 정산 시에만 +10% 보너스)',
    shippingBonusPct: 0.1,
    cropBonusChance: 0,
    troutBonusChance: 0,
    mineBonusChance: 0,
    buyDiscount: 0,
    questBonusMultAdd: 0,
  },
  {
    id: 'harvest_gazebo',
    name: '수확물 창고 & 꽃화단',
    short: '수확 창고',
    cost: 1050,
    iconId: 'harvest_gazebo',
    effectTag: '작물 풍작 +18%',
    desc: '거점 농가 옆에 창고와 꽃화단을 꾸밉니다. (작물·과수 수확 시 18% 확률 +1)',
    shippingBonusPct: 0,
    cropBonusChance: 0.18,
    troutBonusChance: 0,
    mineBonusChance: 0,
    buyDiscount: 0,
    questBonusMultAdd: 0,
  },
  {
    id: 'river_lighthouse',
    name: '강변 등대 랜턴 타워',
    short: '강변 등대',
    cost: 1450,
    iconId: 'river_lighthouse',
    effectTag: '송어 확률 +15%',
    desc: '강가 전망에 회전하는 등대 탑을 세워 밤길을 밝히고 송어 확률을 +15% 높입니다.',
    shippingBonusPct: 0,
    cropBonusChance: 0,
    troutBonusChance: 0.15,
    mineBonusChance: 0,
    buyDiscount: 0,
    questBonusMultAdd: 0,
  },
  {
    id: 'forge_furnace',
    name: '대장간 화로·모루 강화',
    short: '대장간 화로',
    cost: 2100,
    iconId: 'forge_furnace',
    effectTag: '채광 +18% · 할인 +4%',
    desc: '니나의 대장간 용광로·모루를 증축합니다. (채광 추가 +18% · 상점 추가 4% 할인)',
    shippingBonusPct: 0,
    cropBonusChance: 0,
    troutBonusChance: 0,
    mineBonusChance: 0.18,
    buyDiscount: 0.04,
    questBonusMultAdd: 0,
  },
  {
    id: 'pioneer_monument',
    name: '개척자 기념비',
    short: '개척 기념비',
    cost: 3200,
    iconId: 'pioneer_monument',
    effectTag: '출하함 한정 +10% · 의뢰 +15%',
    desc: '광장 중앙에 별빛 수정 기념비를 세웁니다. (출하함 정산 한정 +10% · 의뢰 +15%)',
    shippingBonusPct: 0.1,
    cropBonusChance: 0,
    troutBonusChance: 0,
    mineBonusChance: 0,
    buyDiscount: 0,
    questBonusMultAdd: 0.15,
  },
];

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
    name: '물가 숲 지대',
    shortBadge: '송어+',
    bonusLabel: '지류 강줄기 · 은빛 송어 확률 UP',
    bonusDesc: '모든 구획에 완만한 지류 수변 포함 · 통발 송어 38% / 낚시 완벽 75%',
    color: '#7cd8ff',
    cropBonusChance: 0,
    mineBonusChance: 0,
    woodBonus: 0,
    troutTrapChance: 0.38,
    troutFishChance: 0.35,
    troutPerfectChance: 0.75,
  },
  forest_reserve: {
    id: 'forest_reserve',
    name: '울창한 목재림',
    shortBadge: '목재+',
    bonusLabel: '나무 밀집 · 벌목 목재 +1',
    bonusDesc: '침엽·활엽수 군락 밀집 · 숲 재건 1주 단축 & 목재 1.8× 수확',
    color: '#7ed96c',
    cropBonusChance: 0,
    mineBonusChance: 0,
    woodBonus: 1,
    troutTrapChance: 0.15,
    troutFishChance: 0.15,
    troutPerfectChance: 0.55,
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
