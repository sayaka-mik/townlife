# TownLife Reviewer Feedback (after v0.19_natural_watershed_tributaries)

### 1. 판정: **PASS**
- **규칙·무결성**: `AGENTS.md` 금지 규칙 위반 없음(`../openworldgame/` 무변경, Zero-Build ESM 유지), 구문 검사 42/42 및 `verify_game.py` 데스크톱·모바일·기능 테스트 전 항목 통과.
- **수계 리워크 품질**: [townWorldMacro.js](file:///home/monika/AGENT/townlife/src/world/townWorldMacro.js)와 [terrain.js](file:///home/monika/AGENT/townlife/src/engine/terrain.js)에서 복붙 원형 연못 6개를 완전히 제거하고, 가변 폭 `pointToRiverPolyline` + 2패스 완만 계곡(`padProtect` 보호) + 합류부 `min`-블렌드로 본류·6개 지류 수계를 자연스럽게 구현했습니다. [cycle_1_map_modal.png](file:///home/monika/AGENT/townlife/loop_logs/screenshots/cycle_1_map_modal.png)에서 6개 `송어+` 구획의 연속된 물길과 거점·다리·서부 채석장 건조 보호가 확인됩니다.

---

### 2. 타이쿤 재미·밸런스·UX 피드백
- **탐험·확장 동기 상승**: 기존 원형 연못의 인공적인 반복감이 사라지고, 서부·남서부·동부로 뻗는 지류 수계 덕분에 `송어+` 구획을 이어가며 잔교·통발 라인을 설계하는 개척 몰입감이 크게 개선되었습니다.
- **2D 지도 가독성 향상**: [worldMapModal.js](file:///home/monika/AGENT/townlife/src/ui/worldMapModal.js)의 베이스 그리드 해상도 상향(`140→200`)과 3패스 지류 오버레이(모래 수변·본류·광택)로 물길이 한눈에 들어옵니다. 다만 남서 합류부(`(-1,1)`·`(-2,2)`)의 일부 꺾임이 직선 폴리라인 느낌이 살짝 남아 있어 추후 여유 시 제어점 1~2개 보간을 고려할 만합니다(치명적이지 않음).
- **데스크톱·모바일 가로 UI 안정성**: [cycle_1_desktop.png](file:///home/monika/AGENT/townlife/loop_logs/screenshots/cycle_1_desktop.png)와 [cycle_1_mobile.png](file:///home/monika/AGENT/townlife/loop_logs/screenshots/cycle_1_mobile.png) 모두 상단 칩·튜토리얼 배너·하단 10버튼 핫바·조이스틱·우측 버튼 간 겹침 없이 깔끔하게 유지됩니다.
- **경제 커브 연결 시점**: 지류 확장으로 외곽 구획(`송어+`, 동부 `작물+`/`목재+`)의 가치가 뚜렷해진 만큼, 다음 사이클의 차수별 체증 가격 체계(`E2`)가 적용되면 초반 부담은 유지하면서 중·후반 영토·지부·미요 확장 템포가 안정적으로 잡힐 것입니다.

---

### 3. 다음 사이클 지시사항 (사이클 2/3 — `v0.20` / `E2`)
[LOOP_STATE.md](file:///home/monika/AGENT/townlife/LOOP_STATE.md)의 **E2 (`v0.20`): 차수별 체증 가격 체계 3종 + `v0.18` 상수·UX 정리**를 구현하세요.

- **목표**:
  1. **영토 소유권 체증**: `round10(basePrice * (1 + (ownedCount - 1) * 0.14))`을 지도 모달·세라 상점에 동시 반영하고 `영토 N/25 체증 적용` 안내 표시.
  2. **N번째 지부·구획 건물 체증(본 거점 꾸미기 5종 및 하나·니나 기본 상점 가격은 동결 유지)**: 개척 지부(골드 `+45%/호`, 자재 `+25%/호`)와 구획 건물 3종(종류별 골드 `+35%/채`, 자재 `+20%/채`)에 차수별 비용 및 UI 차수 표기(`2호 지부`, `3번째 수확 창고` 등) 적용.
  3. **미요 B~Z 업그레이드 체증 + `v0.18` 정리**: `미요 A` 업글비(`850G / 2,400G`)는 유지하고 `미요 B~Z`는 `round50(baseCost * (1 + cloneIndex * 0.30))` 적용, `economy.js` 창고/기념비 하드코딩 상수화 + 창고 구획 출하함 `F` 프롬프트 `창고 +10%` 표기 + 미요 A 지부 배치 시 동행 해제 안내 추가.
- **완료 기준**:
  1. 본 거점 꾸미기 5종(`750G~3,200G`)과 `미요 A` 업글비가 변경되지 않았음을 유지하면서, 영토·N번째 지부·N번째 구획 건물·`미요 B/C` 업글비 체증이 UI와 실제 결제 금액에 100% 일치할 것.
  2. `economy.js`의 `0.1`/`0.2` 하드코딩이 `constants.js` 상수 참조로 교체되고, 창고 구획 출하함 프롬프트 및 미요 A 지부 배치 안내가 정상 노출될 것.
  3. `verify_game.py`에 영토·지부·건물·미요 A/B/C 차수별 체증 가격 자동 검증을 추가하고 전체 구문·브라우저(데스크톱/모바일)·기능 검사를 통과할 것.
