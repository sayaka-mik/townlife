import { getIconSvg } from './icons.js';

/**
 * '?' Pioneering Guide Modal (H key / top '?' button).
 * Horizontal 2-column landscape layout locked to dvh.
 * Extensible tab registry so C4 (seasons/events) and C5 (helper Miyo) can register tabs cleanly.
 */
export class GuideModal {
  constructor(tutorialSystem, callbacks = {}) {
    this.tutorial = tutorialSystem;
    this.callbacks = callbacks;
    this.isOpen = false;
    this.activeTabId = 'controls';

    this.backdrop = document.getElementById('guide-modal');
    this.tabsEl = document.getElementById('guide-tabs');
    this.bodyEl = document.getElementById('guide-body');
    this.closeBtn = document.getElementById('guide-close-btn');

    this.tabs = this._buildDefaultTabs();

    if (this.closeBtn) {
      this.closeBtn.addEventListener('click', () => this.close());
    }
    if (this.backdrop) {
      this.backdrop.addEventListener('click', (e) => {
        if (e.target === this.backdrop) this.close();
      });
    }
  }

  /**
   * Public extension hook for future cycles (e.g., C4 seasons/calendar, C5 helper Miyo).
   */
  registerTab(tabDef) {
    if (!tabDef || !tabDef.id) return;
    const existingIdx = this.tabs.findIndex((t) => t.id === tabDef.id);
    if (existingIdx !== -1) this.tabs[existingIdx] = tabDef;
    else this.tabs.push(tabDef);
    if (this.isOpen) this.render();
  }

  _buildDefaultTabs() {
    return [
      {
        id: 'controls',
        label: '조작 · 단축키',
        icon: 'quest',
        render: () => `
          <div class="gd-section">
            <div class="gd-sec-title">PC 키보드 & 마우스</div>
            <div class="gd-grid-2">
              <div class="gd-card"><span class="keycap">WASD</span> / 방향키 <strong>이동</strong><div class="gd-sub">돌길 위에서는 이동속도 +35% 버프</div></div>
              <div class="gd-card"><span class="keycap">Space</span> <strong>점프</strong><div class="gd-sub">낮은 턱과 잔교 위를 가볍게 이동</div></div>
              <div class="gd-card"><span class="keycap">LMB / E</span> <strong>도구 사용 · 배치</strong><div class="gd-sub">지정한 타일/광맥에 즉시 실행</div></div>
              <div class="gd-card"><span class="keycap">F</span> <strong>상호작용</strong><div class="gd-sub">NPC 대화 · 침대 수면 · 출하함 · 낚시/통발</div></div>
              <div class="gd-card"><span class="keycap">1 ~ 8</span> <strong>핫바 선택</strong><div class="gd-sub">1~4 고정 도구(도끼 포함), 5~8 탭별 아이템 · 0/\` 맨손</div></div>
              <div class="gd-card"><span class="keycap">Tab</span> <strong>핫바 탭 전환</strong><div class="gd-sub">[농사] ⇄ [건축] ⇄ [수변] ⇄ [꾸미기] 4탭 순환 (10버튼 유지)</div></div>
              <div class="gd-card"><span class="keycap">M</span> <strong>영토 지도</strong><div class="gd-sub">구획 현황 확인 · 워프 비석 이동</div></div>
              <div class="gd-card"><span class="keycap">H</span> <strong>개척 안내서</strong><div class="gd-sub">언제든 이 안내서를 열고 닫기</div></div>
            </div>
          </div>
          <div class="gd-section">
            <div class="gd-sec-title">모바일 터치 & 스마트 타게팅</div>
            <div class="gd-list">
              <div class="gd-row"><strong>1손가락 드래그 / 2손가락 핀치</strong><span>빈 화면 드래그로 시점 회전, 두 손가락으로 부드럽게 확대·축소</span></div>
              <div class="gd-row"><strong>짧은 탭 / 직접 클릭</strong><span>근처 땅·작물·광맥을 톡 누르면 캐릭터가 돌아보며 즉시 사용·배치</span></div>
              <div class="gd-row"><strong>스마트 어시스트 스냅</strong><span>정면 120° 안의 가장 가까운 유효 타일·익은 작물·광맥에 커서가 자동 스냅</span></div>
              <div class="gd-row"><strong>우상단 + / − / 패드 / B</strong><span>줌 버튼, 터치 패드 전환, 음악(BGM) 음소거 토글</span></div>
            </div>
          </div>
        `,
      },
      {
        id: 'tools',
        label: '도구 · 업그레이드',
        icon: 'hoe',
        render: () => `
          <div class="gd-section">
            <div class="gd-sec-title">기본 고정 도구 (1~4번)</div>
            <div class="gd-list">
              <div class="gd-icon-row">
                <span class="gd-ic">${getIconSvg('hoe')}</span>
                <div><strong>[1] 괭이 — 땅 개간</strong><div class="gd-sub">소유 구획 안의 평평한 땅(경사 15° 이하)을 경작지로 갈아엎습니다.</div></div>
              </div>
              <div class="gd-icon-row">
                <span class="gd-ic">${getIconSvg('scythe')}</span>
                <div><strong>[2] 낫 — 수확 · 철거</strong><div class="gd-sub">익은 밀·호박·사과 수확 및 찬 통발 수거, 설비·타일 철거(1×1 보호)에 사용합니다.</div></div>
              </div>
              <div class="gd-icon-row">
                <span class="gd-ic">${getIconSvg('pickaxe')}</span>
                <div><strong>[3] 곡괭이 — 광맥 채광</strong><div class="gd-sub">노천 암석 지대의 돌·철광석·수정 광맥을 캘 수 있습니다.</div></div>
              </div>
              <div class="gd-icon-row">
                <span class="gd-ic">${getIconSvg('axe')}</span>
                <div><strong>[4] 도끼 — 자연 나무 벌목</strong><div class="gd-sub">소유 구획의 나무를 직접 베어 <strong>통나무 목재</strong>를 얻고, 대장간 제작비 할인에 활용하세요.</div></div>
              </div>
            </div>
          </div>
          <div class="gd-section">
            <div class="gd-sec-title">도구 범위 업그레이드 (대장장이 니나)</div>
            <div class="gd-grid-3">
              <div class="gd-card"><strong>기본 도구</strong><div class="gd-badge">1×1</div><div class="gd-sub">시작 장비 · 정밀 작업</div></div>
              <div class="gd-card"><strong>강화 도구</strong><div class="gd-badge gold">1×3 (650G)</div><div class="gd-sub">가로 3칸 일괄 개간·파종·수확</div></div>
              <div class="gd-card"><strong>장인 도구</strong><div class="gd-badge cyan">3×3 (2,800G)</div><div class="gd-sub">9칸 광역 작업 · 쾌속 개척</div></div>
            </div>
            <div class="gd-note">※ TownLife에는 행동력/스태미나 고갈 페널티가 없습니다. 원하는 만큼 여유롭게 개척하세요!</div>
          </div>
        `,
      },
      {
        id: 'production',
        label: '농사 · 수변 · 광산',
        icon: 'wheat',
        render: () => `
          <div class="gd-section">
            <div class="gd-sec-title">1. 농지 작물 ([농사] 탭 5~7번)</div>
            <div class="gd-list">
              <div class="gd-icon-row">
                <span class="gd-ic">${getIconSvg('wheat')}</span>
                <div><strong>황금 밀 ([5] 밀 씨앗)</strong><div class="gd-sub">경작지 1칸 · 빠른 회전율(1수면 완숙) · 초반 주력 수입원</div></div>
              </div>
              <div class="gd-icon-row">
                <span class="gd-ic">${getIconSvg('pumpkin')}</span>
                <div><strong>달콤 호박 ([6] 호박씨)</strong><div class="gd-sub">성숙한 덩굴 옆 <strong>빈 경작지 1칸</strong>에 열매 결실! 줄 간격을 비워 심으면 효율 UP</div></div>
              </div>
              <div class="gd-icon-row">
                <span class="gd-ic">${getIconSvg('apple')}</span>
                <div><strong>빨간 사과 ([7] 사과묘목)</strong><div class="gd-sub">다년생 과수 · 3×3 간격 권장 · 성장 후 매일 반복 수확 가능</div></div>
              </div>
            </div>
          </div>
          <div class="gd-section">
            <div class="gd-sec-title">2. 수변 어획 ([수변] 탭 5~6번) & 3. 광산 · 임업</div>
            <div class="gd-list">
              <div class="gd-icon-row">
                <span class="gd-ic">${getIconSvg('wooden_pier')}</span>
                <div><strong>[5] 나무 잔교 · 직접 낚시</strong><div class="gd-sub">강가·연못가(송어+ 구획 전원 연못 보장)에 붙여 끝에서 <strong>F</strong>키로 직접 낚시!</div></div>
              </div>
              <div class="gd-icon-row">
                <span class="gd-ic">${getIconSvg('fish_trap')}</span>
                <div><strong>[6] 수변 통발</strong><div class="gd-sub">잔교 옆/물가에 설치하면 다음 날 아침 자동 어획 · <strong>F</strong> 또는 낫으로 수거</div></div>
              </div>
              <div class="gd-icon-row">
                <span class="gd-ic">${getIconSvg('crystal')}</span>
                <div><strong>노천 암석 광맥 (서쪽 · 북쪽 고원)</strong><div class="gd-sub">단단한 돌 · 철광석 · 청빛 수정 채광. 모든 광맥은 수면 시 매일 재생성됩니다.</div></div>
              </div>
              <div class="gd-icon-row">
                <span class="gd-ic">${getIconSvg('forest_project')}</span>
                <div><strong>벌목 · 숲 재건 프로젝트 ([4] 도끼)</strong><div class="gd-sub">목재+ 구역은 나무가 밀집해 벌목 시 +1 보너스! 벌목 후 세라·지도에서 숲 재건을 진행하세요.</div></div>
              </div>
            </div>
          </div>
        `,
      },
      {
        id: 'infra',
        label: '건축 · 영토 · 꾸미기',
        icon: 'tab_infra',
        render: () => `
          <div class="gd-section">
            <div class="gd-sec-title">인프라 타일 (Tab → [건축] / [수변] 5~8번)</div>
            <div class="gd-list">
              <div class="gd-icon-row">
                <span class="gd-ic">${getIconSvg('stone_path')}</span>
                <div><strong>돌길</strong><div class="gd-sub">밟으면 이동속도 <strong>+35%</strong>! 거점과 밭·광산을 빠르게 연결하세요.</div></div>
              </div>
              <div class="gd-icon-row">
                <span class="gd-ic">${getIconSvg('shipping_bin')}</span>
                <div><strong>현장 출하함</strong><div class="gd-sub">작업지 옆에 배치해 수확물을 한 번에 투입 → 아침 07:55 일괄 정산 (목재 제작 가능)</div></div>
              </div>
              <div class="gd-icon-row">
                <span class="gd-ic">${getIconSvg('fence')}</span>
                <div><strong>통과형 목재 울타리 & 가로등</strong><div class="gd-sub">플레이어·미요는 <strong>울타리를 자유롭게 통과</strong>하고, 저녁~밤 들짐승(산토끼·너구리·여우) 서리만 100% 차단합니다! 가로등은 밤에 자동 점등됩니다.</div></div>
              </div>
              <div class="gd-icon-row">
                <span class="gd-ic">${getIconSvg('scarecrow')}</span>
                <div><strong>허수아비 & 조경·인테리어 5종 ([꾸미기] / [수변-8])</strong><div class="gd-sub">니나 대장간에서 목재·골드로 <strong>벤치·꽃 화단·석재 우물·정원 아치(통과 가능)·허수아비</strong> 제작! 허수아비는 반경 5타일 들짐승 서리를 완벽 차단합니다.</div></div>
              </div>
              <div class="gd-icon-row">
                <span class="gd-ic">${getIconSvg('warp_obelisk')}</span>
                <div><strong>워프 비석 (단골 Lv.2 해금)</strong><div class="gd-sub">원하는 위치에 세워 지도 [M]에서 클릭 한 번으로 즉시 이동!</div></div>
              </div>
            </div>
          </div>
          <div class="gd-section">
            <div class="gd-sec-title">25개 영토 구획 & 거점 꾸미기</div>
            <div class="gd-list">
              <div class="gd-row"><strong>200×200u 인접 구획 구매</strong><span>세라(F) 또는 지부 미요에게 해금. 비옥 초원(작물+), 고원 광산(채광+), 연못 숲(송어+ 연못 보장), 목재림(목재+1)!</span></div>
              <div class="gd-row"><strong>개척 지부 (외곽 보조 거점)</strong><span>외곽 소유 구획에 지부를 건설하면 지도 [M] 즉시 워프 · 지부 침대 수면 · 직원 미요 4탭 통합 상점(매입·대장간·토지·미요) 이용 가능!</span></div>
              <div class="gd-row"><strong>구획 특화 건물 3종</strong><span><strong>수확 창고</strong>(구획 수확+25%·출하+10%) · <strong>제재·가공소</strong>(구획 목재+1·채광+25%) · <strong>개척 기념비</strong>(구획 미요+30%·전역 출하+2%, 최대+20%).</span></div>
              <div class="gd-row"><strong>지형 평탄화 · 숲 재건 · 꾸미기 5종</strong><span>평탄화는 경사만 정리(광맥·강 보호), 숲 재건은 목재 보너스 숲을 복원하며, 거점 꾸미기 5종은 영구 패시브 보너스를 제공합니다.</span></div>
            </div>
          </div>
        `,
      },
      {
        id: 'npcs',
        label: 'NPC · 일일 루프',
        icon: 'parcel',
        render: () => `
          <div class="gd-section">
            <div class="gd-sec-title">강변 마을 NPC 3인</div>
            <div class="gd-grid-3">
              <div class="gd-card"><strong>하나</strong><div class="gd-badge gold">매입상</div><div class="gd-sub">수확물·어획물·광물 판매, 오늘 1.5× 시세 & 일일 납품 의뢰 2건</div></div>
              <div class="gd-card"><strong>니나</strong><div class="gd-badge cyan">대장장이</div><div class="gd-sub">도구 범위(1×3, 3×3) 업그레이드, 씨앗 & 인프라 타일 구매</div></div>
              <div class="gd-card"><strong>세라</strong><div class="gd-badge">토지 브로커</div><div class="gd-sub">인접 영토 해금, 평탄화 토글, 거점 마을 꾸미기 5종</div></div>
            </div>
          </div>
          <div class="gd-section">
            <div class="gd-sec-title">하루 루프 & 거래 등급</div>
            <div class="gd-list">
              <div class="gd-row"><strong>수면 정산 (집 앞 침대 F)</strong><span>다음 날 07:55 이동 → 작물 성장 · 통발 어획 · 광맥 재생성 · 출하함 정산 · 의뢰 갱신</span></div>
              <div class="gd-row"><strong>거래 등급 (Lv.1 → Lv.4 VIP)</strong><span>누적 거래·직접 행동(미요 0.5×)으로 상승 → 단골(2,800) · 숙련(9,000) · VIP(24,000)</span></div>
            </div>
          </div>
        `,
      },
      {
        id: 'tutorial',
        label: '개척 튜토리얼',
        icon: 'apple',
        render: () => {
          const list = this.tutorial?.getChecklist() || [];
          const doneCount = list.filter((s) => s.done).length;
          const isSkipped = Boolean(this.tutorial?.skipped);
          const rows = list
            .map(
              (s) => `
              <div class="gd-step-row ${s.done ? 'is-done' : s.isActive ? 'is-active' : ''}">
                <span class="gd-step-num">${s.done ? '✓' : s.index + 1}</span>
                <div class="gd-step-body">
                  <div class="gd-step-title">
                    <strong>${s.short}</strong>
                    ${s.progressText && !s.done ? `<span class="gd-step-prog">${s.progressText}</span>` : ''}
                    <span class="gd-step-reward">+${s.rewardGold}G</span>
                  </div>
                  <div class="gd-sub">${s.detail}</div>
                </div>
              </div>
            `
            )
            .join('');
          const actionBtn =
            doneCount < list.length
              ? `<button class="accent-btn compact-btn" id="guide-tut-toggle-btn" type="button">${
                  isSkipped ? 'HUD 튜토리얼 카드 다시 표시' : 'HUD 튜토리얼 카드 숨기기'
                }</button>`
              : `<span class="done-badge">모든 개척 안내 완료!</span>`;
          return `
            <div class="gd-section">
              <div class="gd-sec-head">
                <div class="gd-sec-title">7단계 개척 체크리스트 (${doneCount}/${list.length})</div>
                ${actionBtn}
              </div>
              <div class="gd-list">${rows}</div>
            </div>
          `;
        },
      },
    ];
  }

  open(tabId = null) {
    if (!this.backdrop) return;
    if (tabId && this.tabs.some((t) => t.id === tabId)) {
      this.activeTabId = tabId;
    }
    this.isOpen = true;
    this.render();
    this.backdrop.classList.remove('hidden');
    this.callbacks.onOpenChange?.(true);
  }

  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.backdrop?.classList.add('hidden');
    this.callbacks.onOpenChange?.(false);
  }

  toggle(tabId = null) {
    if (this.isOpen) this.close();
    else this.open(tabId);
  }

  render() {
    if (this.tabsEl) {
      this.tabsEl.innerHTML = '';
      for (const tab of this.tabs) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `gd-tab-btn ${tab.id === this.activeTabId ? 'active' : ''}`;
        btn.dataset.guideTab = tab.id;
        btn.innerHTML = `
          <span class="gd-tab-ic">${getIconSvg(tab.icon || 'quest')}</span>
          <span class="gd-tab-label">${tab.label}</span>
        `;
        btn.addEventListener('click', () => {
          this.activeTabId = tab.id;
          this.render();
        });
        this.tabsEl.appendChild(btn);
      }
    }

    if (this.bodyEl) {
      const current = this.tabs.find((t) => t.id === this.activeTabId) || this.tabs[0];
      this.bodyEl.innerHTML = current ? current.render() : '';
      const toggleBtn = this.bodyEl.querySelector('#guide-tut-toggle-btn');
      if (toggleBtn) {
        toggleBtn.addEventListener('click', () => {
          this.callbacks.onToggleTutorialSkipped?.();
          this.render();
        });
      }
    }
  }
}
