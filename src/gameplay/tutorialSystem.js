/**
 * Non-intrusive 7-step pioneering tutorial manager.
 * Tracks progress flags across out-of-order play, awards small milestone gold,
 * and persists cleanly inside townlife_save_v1.
 */
export const TUTORIAL_STEPS = [
  {
    id: 'till_soil',
    short: '[1] 괭이로 땅 개간',
    detail: '강가 평지에서 [1] 괭이를 들고 E / 클릭 / 사용 버튼으로 경작지를 만드세요.',
    rewardGold: 15,
    check: (flags) => Boolean(flags.tilledSoil),
    progressLabel: () => '',
  },
  {
    id: 'plant_and_sleep',
    short: '[5] 밀 파종 → 침대 수면(F)',
    detail: '경작지에 [5] 밀 씨앗을 심은 뒤, 집 앞 침대에서 F키로 수면해 아침을 맞이하세요.',
    rewardGold: 15,
    check: (flags) => Boolean(flags.plantedWheat && flags.slept),
    progressLabel: (flags) => {
      const done = (flags.plantedWheat ? 1 : 0) + (flags.slept ? 1 : 0);
      return `${done}/2`;
    },
  },
  {
    id: 'harvest_wheat',
    short: '[2] 낫으로 익은 밀 수확',
    detail: '다음 날 노랗게 익은 밀 앞에서 [2] 낫으로 수확해 3D 수확물을 모아보세요.',
    rewardGold: 15,
    check: (flags) => Boolean(flags.harvestedWheat),
    progressLabel: () => '',
  },
  {
    id: 'sell_or_ship',
    short: '출하함·하나(F)에게 판매',
    detail: '집 앞 출하함(F)에 투입하거나 매입상 하나(F)에게 수확물을 판매해 골드를 벌어보세요.',
    rewardGold: 20,
    check: (flags) => Boolean(flags.soldOrShipped),
    progressLabel: () => '',
  },
  {
    id: 'water_pier',
    short: '[수변] 잔교 설치 → 낚시·통발',
    detail: 'Tab으로 [수변] 탭을 열어 [5] 잔교를 놓고 끝에서 F로 낚시하거나 [6] 통발을 설치해 보세요.',
    rewardGold: 20,
    check: (flags) => Boolean(flags.placedPier && flags.waterActivity),
    progressLabel: (flags) => {
      const done = (flags.placedPier ? 1 : 0) + (flags.waterActivity ? 1 : 0);
      return `${done}/2`;
    },
  },
  {
    id: 'mine_ore',
    short: '광산 암석에서 [3] 곡괭이 채광',
    detail: '서쪽·북쪽 노천 암석 지대에서 [3] 곡괭이로 돌·철·수정 광맥을 캐보세요.',
    rewardGold: 20,
    check: (flags) => Boolean(flags.minedOre),
    progressLabel: () => '',
  },
  {
    id: 'infra_and_broker',
    short: 'Tab 건축 탭 · 세라(F) 확인',
    detail: 'Tab으로 [건축] 탭 설비를 살펴보고, 토지 브로커 세라(F)에게 영토·꾸미기를 확인하세요.',
    rewardGold: 25,
    check: (flags) => Boolean(flags.openedInfra && flags.visitedBroker),
    progressLabel: (flags) => {
      const done = (flags.openedInfra ? 1 : 0) + (flags.visitedBroker ? 1 : 0);
      return `${done}/2`;
    },
  },
];

export class TutorialSystem {
  constructor() {
    this.flags = {};
    this.completedIds = new Set();
    this.collapsed = false;
    this.skipped = false;
    this.allCompleted = false;
  }

  loadState(raw) {
    if (!raw || typeof raw !== 'object') return;
    this.flags = raw.flags && typeof raw.flags === 'object' ? { ...raw.flags } : {};
    this.completedIds = new Set(Array.isArray(raw.completedIds) ? raw.completedIds : []);
    this.collapsed = Boolean(raw.collapsed);
    this.skipped = Boolean(raw.skipped);
    this._syncAllCompletedFlag();
  }

  serialize() {
    return {
      flags: { ...this.flags },
      completedIds: [...this.completedIds],
      collapsed: this.collapsed,
      skipped: this.skipped,
      allCompleted: this.allCompleted,
    };
  }

  _syncAllCompletedFlag() {
    this.allCompleted = TUTORIAL_STEPS.every((s) => this.completedIds.has(s.id));
  }

  getActiveStepIndex() {
    for (let i = 0; i < TUTORIAL_STEPS.length; i++) {
      if (!this.completedIds.has(TUTORIAL_STEPS[i].id)) return i;
    }
    return TUTORIAL_STEPS.length - 1;
  }

  getActiveStep() {
    if (this.allCompleted) return null;
    const idx = this.getActiveStepIndex();
    const def = TUTORIAL_STEPS[idx];
    return {
      ...def,
      index: idx,
      total: TUTORIAL_STEPS.length,
      progressText: def.progressLabel(this.flags),
    };
  }

  getHudState() {
    if (this.skipped || this.allCompleted) {
      return {
        visible: false,
        allCompleted: this.allCompleted,
        skipped: this.skipped,
        collapsed: this.collapsed,
        completedCount: this.completedIds.size,
        total: TUTORIAL_STEPS.length,
      };
    }
    const active = this.getActiveStep();
    return {
      visible: true,
      allCompleted: false,
      skipped: false,
      collapsed: this.collapsed,
      completedCount: this.completedIds.size,
      total: TUTORIAL_STEPS.length,
      step: active,
    };
  }

  getChecklist() {
    const activeIdx = this.allCompleted ? -1 : this.getActiveStepIndex();
    return TUTORIAL_STEPS.map((s, idx) => ({
      ...s,
      index: idx,
      done: this.completedIds.has(s.id),
      isActive: idx === activeIdx,
      progressText: s.progressLabel(this.flags),
    }));
  }

  toggleCollapsed() {
    this.collapsed = !this.collapsed;
    return this.collapsed;
  }

  skip() {
    this.skipped = true;
  }

  restore() {
    this.skipped = false;
    this.collapsed = false;
  }

  /**
   * Records a gameplay event flag and returns any newly completed tutorial step rewards.
   * Only completes the current active step (and chains any subsequent steps whose flags
   * are already met) so progress flows smoothly without losing out-of-order actions.
   */
  recordFlag(flagName, value = true) {
    if (!flagName) return [];
    const prev = Boolean(this.flags[flagName]);
    if (value) this.flags[flagName] = true;
    else if (!prev) return [];

    if (this.allCompleted) return [];

    const newlyCompleted = [];
    // Allow chaining when current step finishes and subsequent step flags are already done
    for (let guard = 0; guard < TUTORIAL_STEPS.length; guard++) {
      const idx = this.getActiveStepIndex();
      const step = TUTORIAL_STEPS[idx];
      if (!step || this.completedIds.has(step.id)) break;
      if (step.check(this.flags)) {
        this.completedIds.add(step.id);
        this._syncAllCompletedFlag();
        newlyCompleted.push({
          ...step,
          index: idx,
          total: TUTORIAL_STEPS.length,
          allDoneAfter: this.allCompleted,
        });
        if (this.allCompleted) break;
      } else {
        break;
      }
    }
    return newlyCompleted;
  }
}
