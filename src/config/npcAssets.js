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
      '어서 와요! 오늘 갓 수확한 작물이나 광물이 있나요? 일일 납품 의뢰 2건을 채우면 시세보다 훨씬 넉넉히 쳐 드려요.',
      '단골님, 반가워요! 늘 신선한 물건 덕분에 장터가 활기차요. 단골 혜택으로 의뢰 보상도 10% 더 얹어드리고 있답니다!',
      '우리 마을 최고의 VIP 개척자님! 당신 덕분에 강변 장터가 명소가 됐어요. 오늘 의뢰도 기쁜 마음으로 최고 우대해 드릴게요!',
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
      '반가워! 돌길·잔교·울타리 필요하면 말해줘. 거래 등급이 [단골]이 되면 특별히 워프 비석 제작도 열어줄게!',
      '단골 개척자님 왔구나! 약속대로 워프 비석 제작을 열어뒀고, 모든 자재 5% 단골 할인도 바로 적용돼!',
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
      'VIP 개척자님, 당신의 개척 성과는 이 지역 전설이 될 만합니다. 원하시는 영토라면 언제든 최우선으로 안내하겠습니다.',
    ],
    localPos: { x: -18, z: -41 },
    yaw: 0,
    colors: { tunic: 0x4b4452, cloak: 0x2e2a36, hair: 0xbcb3cc, skirt: 0x3c3645 },
  },
];

export function getNpcDefById(id) {
  return HUB_NPC_DEFS.find((n) => n.id === id) || null;
}
