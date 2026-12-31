/**
 * Hub NPC Standing Illustration Mapping & Metadata.
 * Images live in ./assets/ (1662x2432 alpha WebP portraits) with clean fallback silhouettes if missing.
 */
export const HUB_NPC_DEFS = [
  {
    id: 'npc_hana',
    name: '하나',
    role: '마을 매입상',
    shopType: 'merchant',
    portrait: './assets/char/hana.webp',
    accentColor: '#e8b86d',
    greeting:
      '어서 와요! 오늘 갓 수확한 작물이나 광물이 있나요? 출하함에 넣어두면 다음 날 아침 자동으로 정산해 드려요.',
    friendlyGreeting:
      '어머, 늘 멋진 작물 덕분에 마을 장터가 활기차요! 오늘의 고가 매입 품목과 납품 의뢰도 꼭 확인해 보세요.',
    greetings: [
      '어서 와요! 오늘 갓 수확한 작물이나 광물이 있나요? 일일 납품 의뢰 2건을 채우면 시세보다 넉넉히 쳐 드려요.',
      '단골님, 반가워요! 늘 신선한 물건 덕분에 장터가 활기차요. 단골 혜택으로 의뢰 보상도 10% 더 얹어드리고 있답니다!',
      '숙련 개척자님, 이제 이 근방 최고의 농부시네요! 의뢰 보상은 +20% 우대, 상점도 8% 할인해 드려요.',
      '우리 마을 최고의 VIP 개척자님! 당신 덕분에 강변 장터가 명소가 됐어요. 의뢰 보상 +30% 최고 우대해 드릴게요!',
    ],
    localPos: { x: -7, z: -24 },
    yaw: 0.28,
    colors: { tunic: 0xe8ddc8, cloak: 0x594238, hair: 0xc29e74, skirt: 0x636348 },
  },
  {
    id: 'npc_nina',
    name: '니나',
    role: '대장장이 · 공구 장인',
    shopType: 'blacksmith',
    portrait: './assets/char/nina.webp',
    accentColor: '#66b8e8',
    greeting:
      '반가워! 돌길이나 나무 잔교, 현장 출하함이 필요하면 말해줘. 도구 범위 업그레이드도 준비돼 있어!',
    friendlyGreeting:
      '손에 익은 도구로 밭을 넓혀가는 거 진짜 멋지다! 더 넓은 범위를 한 번에 개간할 수 있게 벼려줄게!',
    greetings: [
      '반가워! 돌길·잔교·울타리 필요하면 말해줘. 거래 등급이 [단골(2,800점)]이 되면 워프 비석 제작도 열어줄게!',
      '단골 개척자님 왔구나! 약속대로 워프 비석 제작을 열어뒀고, 모든 자재 5% 단골 할인도 바로 적용돼!',
      '숙련 개척자님! 이제 웬만한 설비는 척척이네. 숙련 우대로 전 품목 8% 할인 적용 중이야!',
      'VIP 장인 파트너! 네가 닦은 마을 길 보면서 나도 더 힘이 나. 전 품목 12% 특급 할인으로 최고 대우 해줄게!',
    ],
    localPos: { x: -29, z: -24 },
    yaw: -0.35,
    colors: { tunic: 0xeee5d8, cloak: 0x2a7eb0, hair: 0xf2cf66, skirt: 0x3f4c63 },
  },
  {
    id: 'npc_sera',
    name: '세라',
    role: '토지 브로커',
    shopType: 'broker',
    portrait: './assets/char/sera.webp',
    accentColor: '#b59ce6',
    greeting:
      '환영합니다. 현재 중앙 200×200u 강변 구획을 소유 중이시군요. 자금이 모이면 인접 구획의 소유권을 바로 해금해 드립니다.',
    friendlyGreeting:
      '마을이 눈에 띄게 정돈되고 있네요. 다음 영토 구획을 확장하거나 새로운 시드 지형으로 개척을 시작하실 수도 있습니다.',
    greetings: [
      '환영합니다. 현재 중앙 200×200u 강변 구획을 소유 중이시군요. 자금이 모이면 인접 구획의 소유권을 바로 해금해 드립니다.',
      '단골 개척자님, 마을이 눈에 띄게 정돈되고 있네요. 워프 비석을 활용해 더 넓은 인접 구획으로 영토를 넓혀 보시겠어요?',
      '숙련 개척자님, 영토가 날로 번창하고 있습니다. 외곽 구획의 고원 광산과 비옥 초원도 곧 손에 넣으실 수 있겠어요.',
      'VIP 개척자님, 당신의 개척 성과는 이 지역 전설이 될 만합니다. 원하시는 영토라면 언제든 최우선으로 안내하겠습니다.',
    ],
    localPos: { x: -18, z: -41 },
    yaw: 0,
    colors: { tunic: 0x4b4452, cloak: 0x2e2a36, hair: 0xbcb3cc, skirt: 0x3c3645 },
  },
];

export function getNpcDefById(id) {
  return HUB_NPC_DEFS.find((n) => n.id === id) || (id === MIYO_NPC_DEF.id ? MIYO_NPC_DEF : null);
}

/**
 * Companion Helper NPC '미요' (Miyo) portrait & metadata.
 * Kept separate from HUB_NPC_DEFS so NpcManager only builds the 3 stationary hub NPCs.
 */
export const MIYO_NPC_DEF = {
  id: 'npc_miyo',
  name: '미요',
  role: '동행 개척 조수',
  shopType: 'helper',
  portrait: './assets/char/miyo.webp',
  accentColor: '#7eb2f5',
  greetings: [
    '개척자님, 오늘도 곁에서 부지런히 도울게요! 익은 작물과 통발은 제게 맡겨 주세요.',
    '장부가 점점 두꺼워지고 있어요! 이제 수확한 자리에 씨앗도 척척 다시 심을 수 있답니다.',
    '어떤 구획이든 믿고 맡겨 주세요! 광맥 채광부터 출하함 정리까지 완벽하게 보조할게요!',
  ],
};

export const MIYO_IDS = Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i));
export const MIYO_MAX_CLONES = MIYO_IDS.length;

/**
 * Subtle distinct ribbon & nameplate accent colors for Miyo clones A..Z.
 * 'A' preserves the original teal ribbon (#2d948a) and sky badge (#7eb2f5).
 */
export const MIYO_ACCENT_PALETTE = [
  { badge: '#7eb2f5', ribbon: 0x2d948a, gem: 0x4de08c }, // A
  { badge: '#f4a2b8', ribbon: 0xc94a72, gem: 0xffd1e0 }, // B
  { badge: '#f5cb6e', ribbon: 0xc78d24, gem: 0xfff0a6 }, // C
  { badge: '#8be0a4', ribbon: 0x2f8f54, gem: 0xbaffcc }, // D
  { badge: '#b89cff', ribbon: 0x6b4ab8, gem: 0xe3d6ff }, // E
  { badge: '#78e0dc', ribbon: 0x24828a, gem: 0xbefcf9 }, // F
  { badge: '#ffa573', ribbon: 0xc2592d, gem: 0xffd7bf }, // G
  { badge: '#b7db72', ribbon: 0x64872c, gem: 0xe3f7b8 }, // H
];

export function getMiyoCloneIndex(id = 'A') {
  const idx = MIYO_IDS.indexOf(String(id || 'A').toUpperCase());
  return idx >= 0 ? idx : 0;
}

export function getMiyoCloneAccent(id = 'A') {
  const idx = getMiyoCloneIndex(id);
  return MIYO_ACCENT_PALETTE[idx % MIYO_ACCENT_PALETTE.length];
}

/**
 * Escalating clone recruitment cost (gold + wood) for Miyo B..Z.
 * idx=1 (B): 900G + 15 wood, idx=2 (C): 1,500G + 25 wood, idx=3 (D): 2,200G + 35 wood...
 */
export function getMiyoCloneCost(nextIndex = 1) {
  const i = Math.max(1, Math.min(MIYO_MAX_CLONES - 1, Math.floor(Number(nextIndex) || 1)));
  const gold =
    i === 1
      ? 900
      : Math.round((900 + (i - 1) * 550 + (i - 1) * (i - 1) * 50) / 50) * 50;
  const wood = 15 + (i - 1) * 10;
  return { gold, wood };
}

export function createMiyoDef(id = 'A') {
  const safeId = MIYO_IDS.includes(String(id).toUpperCase()) ? String(id).toUpperCase() : 'A';
  const accent = getMiyoCloneAccent(safeId);
  return {
    ...MIYO_NPC_DEF,
    id: safeId === 'A' ? MIYO_NPC_DEF.id : `${MIYO_NPC_DEF.id}_${safeId}`,
    miyoId: safeId,
    name: `미요 ${safeId}`,
    role: safeId === 'A' ? '동행 개척 조수 (본체)' : `개척 조수 복제체 (${safeId})`,
    accentColor: accent.badge,
    ribbonColor: accent.ribbon,
    gemColor: accent.gem,
  };
}

export const MIYO_MODES = [
  {
    id: 'assist',
    label: '동행 보조',
    short: '보조',
    desc: '곁을 따라다니며 작은 미요(최대 30마리)와 주변 작물·통발을 수거합니다.',
    color: '#6ec6ff',
  },
  {
    id: 'zone',
    label: '구획 전담',
    short: '전담',
    desc: '지정 반경(28~42u)에 상주하며 직접 수확·통발·채광/벌목/출하를 수행합니다.',
    color: '#ffd166',
  },
  {
    id: 'staff',
    label: '지부 관리인',
    short: '지부',
    desc: '구획 전체(200×200u)를 작은 미요 10→30마리로 자동 관리 · 지부 4탭 상점 겸임.',
    color: '#f29ce6',
  },
  {
    id: 'stroll',
    label: '산책 동행',
    short: '산책',
    desc: '작업하지 않고 곁에서 조용히 마을 산책을 함께합니다.',
    color: '#c7a4ff',
  },
];

export const MINI_MIYO_TIERS = [
  { tier: 1, count: 10, costGold: 0, costWood: 0, name: '기본 분대 (10마리)' },
  { tier: 2, count: 20, costGold: 1200, costWood: 20, name: '중급 분대 (20마리)' },
  { tier: 3, count: 30, costGold: 3200, costWood: 45, name: '최대 분대 (30마리)' },
];

export function getMiniMiyoTierDef(tier = 1) {
  const safe = Math.max(1, Math.min(3, Math.floor(Number(tier) || 1)));
  return MINI_MIYO_TIERS[safe - 1] || MINI_MIYO_TIERS[0];
}

export function getMiniMiyoUpgradeCost(miyoId = 'A', nextTier = 2) {
  const def = MINI_MIYO_TIERS.find((t) => t.tier === Math.floor(Number(nextTier) || 0));
  if (!def || def.costGold <= 0) return { gold: 0, wood: 0 };
  const cloneIndex = getMiyoCloneIndex(miyoId);
  const mult = 1 + Math.min(cloneIndex, 10) * 0.15;
  return {
    gold: Math.round((def.costGold * mult) / 50) * 50,
    wood: Math.round(def.costWood * (1 + Math.min(cloneIndex, 10) * 0.1)),
  };
}

export const MIYO_UPGRADES = [
  {
    level: 1,
    name: 'Lv.1 견습 조수',
    cost: 0,
    assistRadius: 16,
    zoneRadius: 28,
    speed: 4.1,
    actionCooldown: 1.85,
    sleepActionCap: 5,
    perk: '익은 작물 수확 · 찬 통발 수거 (등급 점수 0.5× 반영)',
  },
  {
    level: 2,
    name: 'Lv.2 숙련 조수',
    cost: 850,
    assistRadius: 16,
    zoneRadius: 32,
    speed: 5.8,
    actionCooldown: 1.15,
    sleepActionCap: 8,
    perk: '보유 씨앗 자동 재파종(혹한기 제외) · 이동/작업 속도 UP',
  },
  {
    level: 3,
    name: 'Lv.3 수석 조수',
    cost: 2400,
    assistRadius: 22,
    zoneRadius: 42,
    speed: 7.2,
    actionCooldown: 0.72,
    sleepActionCap: 12,
    perk: '인접 광맥 채광 · 벌목(목재) 보조 · 출하함 자동 투입 · 반경 확대',
  },
];

export const MIYO_UPGRADE_CLONE_RATE = 0.3;

export function getMiyoTierDef(level = 1) {
  const safe = Math.max(1, Math.min(3, Math.floor(Number(level) || 1)));
  return MIYO_UPGRADES[safe - 1] || MIYO_UPGRADES[0];
}

/**
 * Per-clone Miyo upgrade cost:
 * - Miyo A (cloneIndex 0): keeps base costs unchanged (Lv.2 = 850G, Lv.3 = 2,400G)
 * - Miyo B~Z (cloneIndex >= 1): round50(baseCost * (1 + cloneIndex * 0.30))
 */
export function getMiyoUpgradeCost(miyoId = 'A', nextLevel = 2) {
  const tier = MIYO_UPGRADES.find((u) => u.level === Math.floor(Number(nextLevel) || 0));
  if (!tier || tier.cost <= 0) return 0;
  const cloneIndex = getMiyoCloneIndex(miyoId);
  if (cloneIndex <= 0) return tier.cost;
  return Math.round((tier.cost * (1 + cloneIndex * MIYO_UPGRADE_CLONE_RATE)) / 50) * 50;
}
