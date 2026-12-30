# TownLife Reviewer Feedback (after v0.14_d1_tool_safety_barehand_pc_cam_miyo_)

### 1. 판정: **PASS**

- **핵심 검증**: 문법 검사(40개 파일) 및 `verify_game.py` D1 엣지 테스트(`binPlacedNoStonePath`, `binRemovedClean`, `hoeOnPathBlocked`, `scytheCollapsesTo1x1`, `barehandOk`, `pointerBannerHidden`, `miyoBangsClear`, `bedBeatsMiyo` 등) 전부 통과.
- **시각·UI 검수**: [cycle_1_desktop.png](file:///home/monika/AGENT/townlife/loop_logs/screenshots/cycle_1_desktop.png), [cycle_1_mobile.png](file:///home/monika/AGENT/townlife/loop_logs/screenshots/cycle_1_mobile.png), [cycle_1_map_modal.png](file:///home/monika/AGENT/townlife/loop_logs/screenshots/cycle_1_map_modal.png) 모두 레이아웃 깨짐·겹침·오버플로우 없음. 미요 앞머리 z-fighting 해소, 출하함 하단 돌길 미생성, PC 포인터락 배너 비노출 확인.
- **규칙 준수**: `AGENTS.md` 금지 규칙 및 §8(`v0.14+`) 도구 안전성·맨손 모드 규약 위반 없음.

---

### 2. 타이쿤 재미 · 밸런스 · UX 피드백

- **장인 도구 스트레스 해소**: `1×3`/`3×3` 광역 도구가 비수확 타일에서 1×1로 축소되고 돌길·잔교 위 괭이 파괴가 차단되면서, 중반 업그레이드 이후 인프라가 통째로 날아가는 치명적 손실 공포가 사라졌습니다. 맨손 모드(`0`/`` ` ``/전용 버튼/재클릭)도 풍경 감상과 상호작용 분리에 적합합니다.
- **PC 조작감 개선**: 기본 시점을 `우클릭 드래그 회전 + 좌클릭 직접 사용`으로 전환하고 포인터락을 선택 기능(중클릭/시점 설정)으로 내린 판단이 매우 좋습니다. 모달 개폐가 잦은 개척 타이쿤 특성에 잘 맞습니다.
- **상호작용 우선순위 정리**: 거점 NPC > 침대 > 출하함 > 통발 > 미요 순으로 정리되어 미요가 곁에 붙어 있어도 수면이나 상점 대화를 가로채지 않습니다.
- **모바일 가로 핫바 여유 공간 주의**: [cycle_1_mobile.png](file:///home/monika/AGENT/townlife/loop_logs/screenshots/cycle_1_mobile.png)에서 10버튼(`농사 ⇄` + `맨손` + `1~8`)이 조이스틱·액션 버튼과 겹치지 않고 깔끔하지만 좌우 여백이 타이트합니다. D3에서 `도끼`를 추가할 때는 총 버튼 수가 11개로 늘어나지 않도록 탭 슬롯 재배치나 버튼 폭 보정이 필요합니다.
- **경제 템포 조정 시급**: [cycle_1_map_modal.png](file:///home/monika/AGENT/townlife/loop_logs/screenshots/cycle_1_map_modal.png)의 인접 구획이 여전히 `380G` 균일가이고 시작 자금 `180G` 기준 과속 인플레가 남아 있습니다. 조작 안정화가 끝난 지금 D2에서 중·장기 경제 곡선을 바로 잡는 것이 다음 우선순위입니다.

---

### 3. 다음 사이클(2/5) 지시사항

**목표**: [LOOP_STATE.md](file:///home/monika/AGENT/townlife/LOOP_STATE.md)의 **D2 (`v0.15`) — 화폐 경제 스케일 & VIP 진행 곡선 전면 재설계 + 미요 밸런스 보정** 완결

- **완료 기준**:
  1. 시작 자금 `150G`, 작물·어획물·광물 매입가 및 의뢰(`1.30×`)/행사(`1.65×`) 배수·튜토리얼 보상을 재조정해 Y1 봄 4주 누적 수입이 과속 폭주하지 않고 `900~1,600G` 구간에 안착할 것.
  2. 거래 등급을 4단계(`신입 Lv.1` → `단골 Lv.2 2,800점` → `숙련 Lv.3 9,000점` → `VIP Lv.4 24,000점`, 미요 대행 행동 `0.5×`)로 상향하고, 도구 업그레이드(`650G`/`2,800G`)·영토 구획(링/바이옴 체증 `550G~4,200G`)·거점 꾸미기(`750G~3,200G`, 출하함 한정 등 효과 명시) 가격 곡선을 정비할 것.
  3. 겨울 혹한기(`freezeCropsPaused`) 미요 Lv.2 자동 재파종 차단 및 초기 합류/쿨다운 밸런스를 보정하고, `verify_game.py`에 4수면 경제 상한 및 VIP 점수 계산 단위 검증을 추가해 통과시킬 것.
