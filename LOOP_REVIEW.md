# TownLife Reviewer Feedback (after v0.17_d4_miyo_clones_and_parcel_dispatch)

### 1. 판정: **PASS**
- **안정성·규약 준수**: 41개 모듈 구문 검사 및 `verify_game.py` 데스크톱/모바일 기능 검증 전 항목 통과(`ok: true`). `../openworldgame/` 미수정, 전투·스태미나·복셀 굴착·컨베이어 자동화 유입 없음, Zero-Build ES Modules 및 모바일 가로 레이아웃(`1280×720` / 모바일 비겹침·`overflowX: false`) 완벽 유지.
- **D4 핵심 달성**: [miyoManager.js](file:///home/monika/AGENT/townlife/src/gameplay/miyoManager.js) 신설 및 [helperMiyo.js](file:///home/monika/AGENT/townlife/src/gameplay/helperMiyo.js) 리팩터링으로 최대 26명(`미요 A`~`Z`) 복제·고유 악센트·구획 전담 배치·원거리 컬링/수면 정산(`sleepActionCap`)·단일 세이브 무손실 마이그레이션과 지도 `[M]` 마커까지 깔끔하게 마무리됨.

---

### 2. 타이쿤 재미 · 밸런스 · UX 피드백
- **체증형 복제 비용 + 목재 싱크 설계 우수**: [npcAssets.js](file:///home/monika/AGENT/townlife/src/config/npcAssets.js)의 `getMiyoCloneCost`가 `미요 B(900G+목재15) → C(1,500G+목재25) → D(2,200G+목재35)`로 완만히 가파른 곡선을 그리며, D3에서 도입한 도끼 벌목·숲 재건과 D4 미요 확장이 하나의 경제 루프로 잘 맞물림.
- **수동 플레이 보호 장치 적절**: `miyoChopped`까지 거래 등급 점수 `0.5×` 가중치를 일관 적용([economy.js](file:///home/monika/AGENT/townlife/src/gameplay/economy.js))하고, 오프청크 수면 정산에 레벨별 `sleepActionCap`(5/8/12)을 둔 점은 방치형 인플레를 막으면서도 구획 확장 동기를 살리는 좋은 밸런싱.
- **모바일 가로·데스크톱 HUD 완성도 높음**: [cycle_4_desktop.png](file:///home/monika/AGENT/townlife/loop_logs/screenshots/cycle_4_desktop.png)와 [cycle_4_mobile.png](file:///home/monika/AGENT/townlife/loop_logs/screenshots/cycle_4_mobile.png) 모두 10버튼 핫바, 조이스틱, 상호작용 버튼(`미요 A (Lv.1 · 보조)`), 튜토리얼·의뢰 트래커가 겹침 없이 깔끔하게 배치됨.
- **지도 `[M]` 가독성 소폭 개선 여지**: [cycle_4_map_modal.png](file:///home/monika/AGENT/townlife/loop_logs/screenshots/cycle_4_map_modal.png)에서 상단 `미요 1명` 표시와 캔버스 마커는 잘 보이나, 우측 범례에 **미요 마커 설명**이 없고 구획 선택 패널에서 **해당 구획에 배치된 미요 목록**을 바로 확인하기 어려움 → D5 지부/구획 건물 인스펙터와 함께 보강하면 경영 편의성이 크게 올라감.

---

### 3. 다음 사이클(5/5) 지시사항 — **D5 (`v0.18`): 외곽 보조 거점(개척 지부) · 직원 미요 4탭 통합 모달 · 구획 건물 3종 & 최종 검증**
[LOOP_STATE.md](file:///home/monika/AGENT/townlife/LOOP_STATE.md)의 마지막 미완료 항목인 **D5 (`v0.18`)**를 구현하고 2차 배치를 완결하세요.

- **핵심 구현 범위**:
  1. `src/world/parcelBuildingManager.js` 신설 및 세이브 연동: `(0,0)` 외 소유 구획에 **`보조 거점(outpost_hub)`**(오두막·침대 수면·지도 `[M]` 즉시 워프·`지부 관리인(staff)` 미요 1명 배치)과 **구획 특화 건물 3종**(`parcel_barn` 구획 수확+25%/출하+10%, `parcel_mill` 구획 목재+1/채광+25%, `parcel_monument` 구획 미요 속도+30% + 전역 출하+2%·최대 +20% 캡) 건설·효과 적용.
  2. **직원 미요 4탭 통합 모달 & UI 마감**: 지부에 배치된 `staff` 미요와 대화 시 `miyo.webp` 스탠딩 + `[매입상 | 대장간 | 토지·건축 | 미요 관리]` 4탭 통합 모달 제공, 지도 `[M]` 구획 패널에 배치 미요·지부/건물 현황 및 범례 추가, `?` 개척 안내서에 D3~D5 신규 기능(도끼·숲 재건·미요 복제·보조 거점·구획 건물) 반영.
- **완료 기준**:
  1. 외곽 소유 구획에 `outpost_hub` 건설 후 지도 워프·지부 침대 수면·`staff` 미요 배치 시 4탭 통합 모달이 데스크톱과 모바일 가로 화면에서 깨짐 없이 정상 동작할 것.
  2. 구획 건물 3종(`parcel_barn`/`parcel_mill`/`parcel_monument`)의 소속 구획 단위 보너스와 기념비 전역 출하 보너스(최대 +20% 캡)가 실제 수확·채광·벌목·정산 및 세이브/로드에 정확히 반영될 것.
  3. `verify_game.py`에 보조 거점·직원 미요 통합 모달(모바일 포함)·구획 건물 3종·세이브 복원 검증을 추가해 전 항목 `ok: true`를 통과할 것.
