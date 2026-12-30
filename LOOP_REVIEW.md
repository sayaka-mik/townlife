# TownLife Reviewer Feedback (after v0.10_wheat_quarry_and_3d_harvest_drops)

### 1. 판정: **PASS**

- **자동 검증·안정성**: 34개 JS 구문 검사 통과, 데스크톱(`1280×720`)·모바일(`844×390`) 콘솔/페이지/HTTP 에러 0건, 고원 광맥 보호(`highlandOreMaxDelta: 0`) 및 거점 꾸미기·구획 세이브 영속성 정상 통과.
- **`AGENTS.md` 준수**: 금지 요소(전투·스태미나·자동화 공장·3D 복셀 굴착·레거시 폴더 수정) 위반 없음. §7 `v0.9+` 규약에 맞춰 밀 다줄기 이삭 메시(`InstancedMesh` 유지), 광산 암석 지대 리워크, 3D 수확물 자석 흡입(`src/engine/harvestDrops.js`, 추후 미요 연동용 `targetGetter` 포함)을 깔끔하게 구현함.
- **스크린샷 검수**: [cycle_2_desktop.png](file:///home/monika/AGENT/townlife/loop_logs/screenshots/cycle_2_desktop.png), [cycle_2_mobile.png](file:///home/monika/AGENT/townlife/loop_logs/screenshots/cycle_2_mobile.png), [cycle_2_map_modal.png](file:///home/monika/AGENT/townlife/loop_logs/screenshots/cycle_2_map_modal.png) 모두 가로 레이아웃 깨짐·오버플로·HUD 겹침 없음.

---

### 2. 타이쿤 재미 · 밸런스 · UX 피드백

- **수확 손맛 & 확장성 설계 우수**: [harvestDrops.js](file:///home/monika/AGENT/townlife/src/engine/harvestDrops.js)에서 품목별 로우폴리 3D 조각(밀 다발·호박·사과·광석·송어 등)을 포물선 팝업 후 자석 흡입시키고, [audio.js](file:///home/monika/AGENT/townlife/src/engine/audio.js)의 펜타토닉 상승 팝 SFX(`playPickup`)와 결합해 수동 수확의 리듬감이 크게 개선됨. `MAX_ACTIVE_DROPS = 64` 상한과 `targetGetter` 주입 구조도 C5(미요) 확장에 적합함.
- **시각 변화의 검증 가시성 보완 여지**: 기본 스폰 샷([cycle_2_desktop.png](file:///home/monika/AGENT/townlife/loop_logs/screenshots/cycle_2_desktop.png))은 거점 집 정면만 비추어 새 밀 이삭·광산 암석 지대·3D 드롭 연출이 스크린샷에 직접 드러나지 않음(기능 검증은 통과했으나, 향후 핵심 UI/비주얼 추가 시 전용 스냅샷 1장을 함께 남기면 검수 신뢰도가 더 높아짐).
- **초보자 온보딩 공백(다음 사이클 최우선 과제)**: 현재 첫 화면에서 8슬롯 핫바(`Tab` 2탭), 출하함, 침대 수면, 잔교 낚시, 서쪽/북쪽 광산 채광의 흐름을 안내하는 장치가 없어 신규 플레이어가 개간→수면→수확→납품 루프를 직관적으로 파악하기 어려움.
- **모바일 가로(`844×390`) 좌상단 공간 여유 주의**: [cycle_2_mobile.png](file:///home/monika/AGENT/townlife/loop_logs/screenshots/cycle_2_mobile.png) 기준으로 좌상단에 자원 바 + 버프 칩(`돌길 이속 +35%`) + 의뢰 트래커가 이미 3단으로 쌓여 있음. 다음 사이클에서 튜토리얼 1줄 카드를 추가할 때 좌측 조이스틱이나 중앙 시야를 침범하지 않도록 컴팩트 접기/배치 설계가 필수적임.

---

### 3. 다음 사이클(3/5) 지시사항 — `C3 (v0.11)`

[LOOP_STATE.md](file:///home/monika/AGENT/townlife/LOOP_STATE.md)의 다음 미완료 항목인 **C3 (`v0.11`): 초보자 단계별 개척 튜토리얼 · 컨텍스트 힌트 · `?` 개척 안내서 모달** 구현을 완료하세요.

- **완료 기준**:
  1. **비강제 7단계 개척 가이드 + 세이브 연동**: 개간 → 밀 파종/수면 → 낫 수확 → 출하/판매 → 잔교·낚시/통발 → 광맥 채광 → `Tab` 건축/세라 영토 확인의 7단계를 컴팩트 1줄 HUD 카드(접기/건너뛰기 가능, 단계 완료 시 `+30~60G` 지급, `townlife_save_v1` 저장)로 구현하고 모바일 `844×390`에서 조이스틱·의뢰 트래커·핫바와 비겹침을 유지할 것.
  2. **상황별 직관 힌트**: 타게팅 대상과 현재 장착 도구/슬롯이 어긋나거나 즉시 행동 가능할 때(`익은 작물 → [2] 낫`, `잔교 끝 → [F] 낚시`, `광맥 → [3] 곡괭이`, `빈 경작지 → [4~6] 씨앗` 등) 토스트를 도배하지 않는 전용 컨텍스트 힌트 1줄로 안내할 것.
  3. **`?` 개척 안내서 모달 (`H` 키 / 상단 `?` 버튼)**: 가로 2단 레이아웃(`dvh` 높이 잠금, 데스크톱·모바일 오버플로 없음, 향후 C4 계절·C5 미요 탭 추가 가능한 구조)으로 조작·도구·4계열 생산·NPC 역할을 정리하고, `verify_game.py`에 안내서 모달 오픈 및 튜토리얼 카드 표시/영속성 검증을 추가할 것.
