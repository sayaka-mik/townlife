/**
 * 4-Season x 4-Week (16 weeks/year) Calendar & Seasonal Festival System.
 * Canonical time unit stays `day` (1 sleep = 1 week) for seamless save migration.
 */

export const WEEKS_PER_SEASON = 4;
export const SEASONS_PER_YEAR = 4;
export const WEEKS_PER_YEAR = WEEKS_PER_SEASON * SEASONS_PER_YEAR; // 16

export const SEASONS = [
  {
    id: 'spring',
    index: 0,
    name: '봄',
    shortName: '봄',
    english: 'SPRING',
    icon: '✿',
    accent: '#8fe8a6',
    terrainTint: 0xffffff,
    waterTint: 0x4ca2b8,
    sunTint: 0xfff5e2,
    hemiSkyTint: 0xb8e0ff,
    hemiGroundTint: 0x5c7550,
    fogTint: 0xc2e2f7,
    skyHorizonTint: 0xbce0f7,
    weather: 'blossom',
    summary: '따사로운 개척의 계절 · W4 개척 박람회(전 품목 20% 할인)',
  },
  {
    id: 'summer',
    index: 1,
    name: '여름',
    shortName: '여름',
    english: 'SUMMER',
    icon: '☀',
    accent: '#ffd866',
    terrainTint: 0xdff2d2,
    waterTint: 0x3b8fb0,
    sunTint: 0xfff2cc,
    hemiSkyTint: 0x9cd3ff,
    hemiGroundTint: 0x48663f,
    fogTint: 0xb0d6f2,
    skyHorizonTint: 0xaad4f5,
    weather: 'none',
    summary: '짙은 녹음과 맑은 강물 · W4 강변 풍어제(어획 1.65× · 어장 2배)',
  },
  {
    id: 'autumn',
    index: 2,
    name: '가을',
    shortName: '가을',
    english: 'AUTUMN',
    icon: '✦',
    accent: '#ffad5e',
    terrainTint: 0xf7cfa0,
    waterTint: 0x4b7f96,
    sunTint: 0xffd29e,
    hemiSkyTint: 0xd1cfe8,
    hemiGroundTint: 0x6b543b,
    fogTint: 0xe3c2a6,
    skyHorizonTint: 0xf0c194,
    weather: 'leaves',
    summary: '황금빛 단풍과 풍요의 계절 · W4 대수확제(작물 1.65× · 특별 의뢰)',
  },
  {
    id: 'winter',
    index: 3,
    name: '겨울',
    shortName: '겨울',
    english: 'WINTER',
    icon: '❄',
    accent: '#9ee4ff',
    terrainTint: 0xdbe9f7,
    waterTint: 0x6ba6c4,
    sunTint: 0xe8f3ff,
    hemiSkyTint: 0xcfe8ff,
    hemiGroundTint: 0x708094,
    fogTint: 0xd2e3f2,
    skyHorizonTint: 0xc9dff2,
    weather: 'snow',
    summary: '눈 내리는 고요한 계절 · W3~W4 혹한기(작물 정지 · 광물 1.5×)',
  },
];

export const SEASON_EVENTS = {
  pioneer_fair: {
    id: 'pioneer_fair',
    name: '개척 박람회',
    shortName: '박람회',
    seasonId: 'spring',
    seasonIndex: 0,
    weeks: [4],
    icon: '⚑',
    accent: '#7bf0a5',
    badgeLabel: '할인 20%',
    summary: '토지 구획 · 인프라 타일 · 거점 꾸미기 · 씨앗 구매 20% 할인',
    tip: '인접 영토 해금과 대장간 도구/설비 장만을 노릴 최고의 주간입니다!',
    effects: {
      buyDiscount: 0.2,
      parcelDiscount: 0.2,
      decorDiscount: 0.2,
      cropPriceMult: 1.0,
      fishPriceMult: 1.0,
      orePriceMult: 1.0,
      pierCatchMult: 1,
      troutChanceAdd: 0,
      extraOreDrop: 0,
      freezeCrops: false,
      specialHarvestQuest: false,
    },
  },
  river_fish_fest: {
    id: 'river_fish_fest',
    name: '강변 풍어제',
    shortName: '풍어제',
    seasonId: 'summer',
    seasonIndex: 1,
    weeks: [4],
    icon: '🐟',
    accent: '#6ee0ff',
    badgeLabel: '어획 1.65×',
    summary: '어획물 매입·출하 1.65× · 잔교 어장 소진 2배(8마리) · 은빛 송어 확률 +20%',
    tip: '잔교를 미리 이어두고 통발을 많이 설치해 두면 여름에 큰돈을 법니다!',
    effects: {
      buyDiscount: 0,
      parcelDiscount: 0,
      decorDiscount: 0,
      cropPriceMult: 1.0,
      fishPriceMult: 1.65,
      orePriceMult: 1.0,
      pierCatchMult: 2,
      troutChanceAdd: 0.2,
      extraOreDrop: 0,
      freezeCrops: false,
      specialHarvestQuest: false,
    },
  },
  grand_harvest: {
    id: 'grand_harvest',
    name: '대수확제',
    shortName: '대수확제',
    seasonId: 'autumn',
    seasonIndex: 2,
    weeks: [4],
    icon: '◆',
    accent: '#ffba52',
    badgeLabel: '작물 1.65×',
    summary: '모든 작물(밀·호박·사과) 판매·출하 1.65× · 수확제 특별 납품 의뢰 등장',
    tip: '가을 W4가 끝나기 전에 수확물을 출하함에 넣어두면 다음 날 정산도 1.65×로 지급됩니다!',
    effects: {
      buyDiscount: 0,
      parcelDiscount: 0,
      decorDiscount: 0,
      cropPriceMult: 1.65,
      fishPriceMult: 1.0,
      orePriceMult: 1.0,
      pierCatchMult: 1,
      troutChanceAdd: 0,
      extraOreDrop: 0,
      freezeCrops: false,
      specialHarvestQuest: true,
    },
  },
  deep_freeze: {
    id: 'deep_freeze',
    name: '혹한기',
    shortName: '혹한기',
    seasonId: 'winter',
    seasonIndex: 3,
    weeks: [3, 4],
    icon: '❄',
    accent: '#8cdbff',
    badgeLabel: '광물 1.5×',
    summary: '노지 작물 신규 성장 정지 · 광맥 채광량 +1 · 광물 시세 1.5× · 겨울 낚시 보너스(1.15×/송어+12%)',
    tip: '겨울 W3 전에 작물을 수확하고, 혹한기 2주 동안은 고원 광산과 수변 낚시에 집중하세요!',
    effects: {
      buyDiscount: 0,
      parcelDiscount: 0,
      decorDiscount: 0,
      cropPriceMult: 1.0,
      fishPriceMult: 1.15,
      orePriceMult: 1.5,
      pierCatchMult: 1,
      troutChanceAdd: 0.12,
      extraOreDrop: 1,
      freezeCrops: true,
      specialHarvestQuest: false,
    },
  },
};

export const SEASON_EVENT_LIST = [
  SEASON_EVENTS.pioneer_fair,
  SEASON_EVENTS.river_fish_fest,
  SEASON_EVENTS.grand_harvest,
  SEASON_EVENTS.deep_freeze,
];

const NO_EFFECTS = {
  buyDiscount: 0,
  parcelDiscount: 0,
  decorDiscount: 0,
  cropPriceMult: 1.0,
  fishPriceMult: 1.0,
  orePriceMult: 1.0,
  pierCatchMult: 1,
  troutChanceAdd: 0,
  extraOreDrop: 0,
  freezeCrops: false,
  specialHarvestQuest: false,
};

export function getCalendarInfo(day = 1) {
  const safeDay = Math.max(1, Math.floor(Number(day) || 1));
  const zeroBased = safeDay - 1;
  const year = Math.floor(zeroBased / WEEKS_PER_YEAR) + 1;
  const weekInYear = zeroBased % WEEKS_PER_YEAR; // 0..15
  const seasonIndex = Math.floor(weekInYear / WEEKS_PER_SEASON); // 0..3
  const weekOfSeason = (weekInYear % WEEKS_PER_SEASON) + 1; // 1..4
  const season = SEASONS[seasonIndex] || SEASONS[0];

  const activeEvent =
    SEASON_EVENT_LIST.find(
      (ev) => ev.seasonIndex === seasonIndex && ev.weeks.includes(weekOfSeason)
    ) || null;

  const nextEventInfo = getNextEventInfo(safeDay);
  const frostWarning = getFrostWarningInfo(safeDay, seasonIndex, weekOfSeason);

  return {
    day: safeDay,
    year,
    weekInYear: weekInYear + 1, // 1..16
    seasonIndex,
    seasonId: season.id,
    seasonName: season.name,
    seasonIcon: season.icon,
    seasonAccent: season.accent,
    season,
    weekOfSeason,
    shortLabel: `Y${year} ${season.shortName} W${weekOfSeason}`,
    fullLabel: `${year}년차 ${season.name} ${weekOfSeason}주`,
    activeEvent,
    effects: activeEvent ? { ...NO_EFFECTS, ...activeEvent.effects } : { ...NO_EFFECTS },
    nextEventInfo,
    frostWarning,
  };
}

export function getActiveEvent(day = 1) {
  const info = getCalendarInfo(day);
  return info.activeEvent;
}

export function getEventEffects(day = 1) {
  return getCalendarInfo(day).effects;
}

export function getNextEventInfo(day = 1) {
  const safeDay = Math.max(1, Math.floor(Number(day) || 1));
  for (let delta = 1; delta <= WEEKS_PER_YEAR; delta++) {
    const checkDay = safeDay + delta;
    const z = checkDay - 1;
    const wInY = z % WEEKS_PER_YEAR;
    const sIdx = Math.floor(wInY / WEEKS_PER_SEASON);
    const wOfS = (wInY % WEEKS_PER_SEASON) + 1;
    const ev = SEASON_EVENT_LIST.find((e) => e.seasonIndex === sIdx && e.weeks[0] === wOfS);
    if (ev) {
      return {
        event: ev,
        weeksUntil: delta,
        day: checkDay,
        dLabel: `D-${delta}주`,
      };
    }
  }
  return null;
}

/**
 * Early warning specifically for Winter W3~W4 Deep Freeze starting from Autumn W3!
 */
export function getFrostWarningInfo(day = 1, seasonIndex = null, weekOfSeason = null) {
  const safeDay = Math.max(1, Math.floor(Number(day) || 1));
  const z = safeDay - 1;
  const wInY = z % WEEKS_PER_YEAR;
  const sIdx = seasonIndex !== null ? seasonIndex : Math.floor(wInY / WEEKS_PER_SEASON);
  const wOfS = weekOfSeason !== null ? weekOfSeason : (wInY % WEEKS_PER_SEASON) + 1;

  // Autumn W3..W4 (weekInYear 10,11) -> Winter W3 (weekInYear 14) => 4,3 weeks left
  // Winter W1..W2 (weekInYear 12,13) -> Winter W3 (weekInYear 14) => 2,1 weeks left
  if (sIdx === 3 && wOfS >= 3) {
    return {
      active: true,
      level: 'active',
      weeksUntil: 0,
      text: '혹한기 진행 중: 노지 작물 성장 정지 · 광물 시세 1.5× & 채광 +1!',
    };
  }
  if ((sIdx === 2 && wOfS >= 3) || (sIdx === 3 && wOfS <= 2)) {
    const weeksUntil = 14 - wInY; // 14 = Winter W3 zero-based
    return {
      active: false,
      level: weeksUntil <= 2 ? 'urgent' : 'warn',
      weeksUntil,
      text: `혹한기 예고 (D-${weeksUntil}주): 겨울 W3부터 노지 작물 성장이 멈춥니다. 미리 수확·정산하고 광산을 준비하세요!`,
    };
  }
  return null;
}

/**
 * Returns the price multiplier applied by a seasonal event for an item category.
 */
export function getEventSellMultiplier(category, day = 1) {
  const eff = getEventEffects(day);
  if (category === 'crop') return eff.cropPriceMult || 1.0;
  if (category === 'fish') return eff.fishPriceMult || 1.0;
  if (category === 'ore') return eff.orePriceMult || 1.0;
  return 1.0;
}

export function getSeasonEventTagForCategory(category, day = 1) {
  const info = getCalendarInfo(day);
  if (!info.activeEvent) return null;
  const mult = getEventSellMultiplier(category, day);
  if (mult > 1.01) {
    return {
      event: info.activeEvent,
      mult,
      label: `${info.activeEvent.shortName} ${mult}×`,
    };
  }
  return null;
}
