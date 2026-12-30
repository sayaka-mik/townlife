# TownLife Reviewer Feedback (after v0.20_escalating_cost_tiers_and_v18_cleanu)

### 1. 판정: **PASS**
- **규칙·품질 점검**: `AGENTS.md`(§9 체증 가격 정책 포함) 위반 없음. 42개 JS 구문 검사 및 `verify_game.py` 데스크톱·모바일·기능·영속성 검증 전 항목 통과.
- **시각·레이아웃 검증**: [cycle_2_desktop.png](file:///home/monika/AGENT/townlife/loop_logs/screenshots/cycle_2_desktop.png), [cycle_2_mobile.png](file:///home/monika/AGENT/townlife/loop_logs/screenshots/cycle_2_mobile.png), [cycle_2_map_modal.png](file:///home/monika/AGENT/townlife/loop_logs/screenshots/cycle_2_map_modal.png) 모두 UI 깨짐·겹침 없음. 본 거점 꾸미기·기본 상점·미요 A 비용 동결 조건도 정상 유지됨.

---

### 2. 타이쿤 재미 · 밸런스 · UX 피드백
- **초반 쾌적성 유지 + 중후반 골드 싱크 설계 우수**: 1구획 보유 시점 인접 영토가 `550G~750G(1.0×)`로 진입 장벽이 낮고, `미요 A` 업그레이드(`850G / 2,400G`)와 본 거점 꾸미기 비용이 동결되어 초반 리듬을 해치지 않으면서 다구획·다지부·다중 미요 체제에서 자연스러운 골드/자재 소비처가 형성됨.
- **차수별 체증 구조의 명확성**: [constants.js](file:///home/monika/AGENT/townlife/src/config/constants.js)의 `calcEscalatedParcelPrice`·`calcEscalatedBuildCost`와 [npcAssets.js](file:///home/monika/AGENT/townlife/src/config/npcAssets.js)의 `getMiyoUpgradeCost`로 계산식이 중앙 집중화되어 지도·상점·실결제 불일치 위험이 크게 줄어듦.
- **v0.18 잔여 UX 정리 반영 완료**: [economy.js](file:///home/monika/AGENT/townlife/src/gameplay/economy.js)의 창고(`0.1`)·기념비 캡(`0.2`) 하드코딩이 상수 참조로 정리되었고, [main.js](file:///home/monika/AGENT/townlife/src/main.js)의 출하함 `F` 프롬프트에 `창고 +10%`가 직접 노출되어 구획 건물 효용 체감이 개선됨.
- **모바일 가로 레이아웃 안정성**: [cycle_2_mobile.png](file:///home/monika/AGENT/townlife/loop_logs/screenshots/cycle_2_mobile.png)에서 10버튼 핫바·조이스틱·`사용·배치`/`점프`·상호작용 버튼 간 여백이 여유로움. 다음 사이클에서 `[꾸미기]` 4번째 탭을 추가할 때도 버튼 수(10개)와 폭을 늘리지 말고 `TAB` 순환 구조를 반드시 유지할 것.

---

### 3. 다음 사이클(3/3) 지시사항
[LOOP_STATE.md](file:///home/monika/AGENT/townlife/LOOP_STATE.md)의 마지막 미완료 항목인 **E3 (`v0.21`): 저녁~밤 들짐승 서리(비전투) + 통과형 울타리/허수아비 방어 & 목재+골드 인테리어 5종**을 완결하세요.

**완료 기준 (3줄):**
1. `fence` 및 `wooden_arch`는 플레이어·미요가 자유롭게 통과하되(물리 콜라이더 제외, 1×1 낫 회수는 유지), `src/gameplay/wildlifeManager.js`의 저녁~밤 비전투 들짐승(산토끼·너구리·여우)은 울타리 방어선 및 `scarecrow`(반경 5타일)로 100% 차단되고 미보호 작물만 소량(1~2칸) 서리 후 아침 정산 영수증에 결과를 표시할 것.
2. 목재+골드 인테리어 5종(`wood_bench`, `flower_planter`, `stone_well`, `wooden_arch`, `scarecrow`)을 `InstancedMesh` + 델타 저장·복원 + 니나 대장간 판매 + 핫바 4번째 `[꾸미기]` 탭(10버튼 폭 유지) 및 `?` 안내서에 연동할 것.
3. `verify_game.py`에 울타리 통과·들짐승 울타리/허수아비 방어·인테리어 5종 배치/회수/세이브·모바일 10버튼 비겹침 검증을 추가해 전 항목 통과할 것.
