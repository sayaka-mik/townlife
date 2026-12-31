import { FIXED_TOOL_SLOTS, HOTBAR_TABS, ITEMS } from '../config/constants.js';
import { getIconSvg } from './icons.js';

/**
 * Clean Pastoral HUD & 2-Tab Hotbar Controller
 * (Left Tab Toggle + 3 Fixed Tools [1-3] + 5 Tab Slots [4-8]).
 */
export class HUD {
  constructor(onSelectSlot, onFishingTap = null, onToggleTab = null, tutorialCallbacks = {}) {
    this.onSelectSlot = onSelectSlot;
    this.onFishingTap = onFishingTap;
    this.onToggleTab = onToggleTab;
    this.tutorialCallbacks = tutorialCallbacks || {};
    this.hasEverLocked = false;
    this.activeTabIdx = 0;

    this.goldEl = document.getElementById('hud-gold');
    this.parcelEl = document.getElementById('hud-parcels');
    this.toolRangeEl = document.getElementById('hud-tool-range');
    this.pathBuffEl = document.getElementById('hud-path-buff');
    this.questTrackerEl = document.getElementById('hud-quest-tracker');
    this.questTrackerLabelEl = this.questTrackerEl?.querySelector('.qt-label') || null;
    this.questTrackerBodyEl = document.getElementById('hud-quest-body');
    this.questTrackerToggleEl = document.getElementById('hud-quest-toggle');
    this.questCollapsed = false;
    this._lastQuestRenderKey = '';

    if (this.questTrackerToggleEl) {
      this.questTrackerToggleEl.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.questCollapsed = !this.questCollapsed;
        this.questTrackerEl?.classList.toggle('collapsed', this.questCollapsed);
        this.questTrackerToggleEl.textContent = this.questCollapsed ? '▸' : '▾';
      });
    }

    // Compact 1-line Tutorial Card elements
    this.tutorialCardEl = document.getElementById('hud-tutorial-card');
    this.tutToggleEl = document.getElementById('tut-toggle');
    this.tutStepBadgeEl = document.getElementById('tut-step-badge');
    this.tutTextBtnEl = document.getElementById('tut-text-btn');
    this.tutTextEl = document.getElementById('tut-text');
    this.tutRewardEl = document.getElementById('tut-reward');
    this.tutSkipEl = document.getElementById('tut-skip');
    this._lastTutRenderKey = '';

    const bindStop = (el, fn) => {
      if (!el) return;
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        fn?.();
      });
      el.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
      });
    };
    bindStop(this.tutToggleEl, () => this.tutorialCallbacks.onToggleCollapse?.());
    bindStop(this.tutTextBtnEl, () => this.tutorialCallbacks.onOpenGuide?.());
    bindStop(this.tutSkipEl, () => this.tutorialCallbacks.onSkip?.());

    this.dayChipEl = document.getElementById('hud-day-chip');
    this.dayIconEl = document.getElementById('hud-day-icon');
    this.dayTextEl = document.getElementById('hud-day-text');
    this.dayClockEl = document.getElementById('hud-day-clock');
    this.eventPillEl = document.getElementById('hud-event-pill');
    this.featuredEl = document.getElementById('hud-featured-pill');
    this.shipPillEl = document.getElementById('hud-ship-pill');

    if (this.dayChipEl) {
      this.dayChipEl.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.tutorialCallbacks.onOpenCalendar?.();
      });
      this.dayChipEl.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
      });
    }

    this.interactPromptEl = document.getElementById('interact-prompt');
    this.interactPromptTextEl = document.getElementById('interact-prompt-text');
    this.fishingPanelEl = document.getElementById('fishing-panel');
    this.fishStatusEl = document.getElementById('fish-status');
    this.fishKeyHintEl = document.getElementById('fish-key-hint');
    this.fishWaitFillEl = document.getElementById('fish-wait-fill');
    this.fishSweetSpotEl = document.getElementById('fish-sweet-spot');
    this.fishPerfectSpotEl = document.getElementById('fish-perfect-spot');
    this.fishMarkerEl = document.getElementById('fish-marker');
    this.cursorHintEl = document.getElementById('cursor-hint-pill');
    this.toastStackEl = document.getElementById('toast-stack');
    this.pointerBannerEl = document.getElementById('pointer-lock-banner');
    this.hotbarEl = document.getElementById('hotbar');
    this.sleepOverlayEl = document.getElementById('sleep-overlay');
    this.sleepTitleEl = document.getElementById('sleep-title');
    this.sleepSubEl = document.getElementById('sleep-sub');

    if (this.fishingPanelEl) {
      this.fishingPanelEl.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.onFishingTap?.();
      });
    }

    this.slotEls = [];
    this.tabBtnEl = null;
    this.barehandBtnEl = null;
    this._activeToasts = [];
    this._cursorFlash = null;
    this._buildHotbar(0);
  }

  _getSlotsForTab(tabIdx = 0) {
    const tab = HOTBAR_TABS[tabIdx] || HOTBAR_TABS[0];
    return [...FIXED_TOOL_SLOTS, ...tab.slots];
  }

  setHotbarTab(tabIdx) {
    const nextIdx = ((tabIdx % HOTBAR_TABS.length) + HOTBAR_TABS.length) % HOTBAR_TABS.length;
    if (nextIdx === this.activeTabIdx && this.slotEls.length > 0) return;
    this.activeTabIdx = nextIdx;
    this._buildHotbar(nextIdx);
  }

  _buildHotbar(tabIdx = 0) {
    if (!this.hotbarEl) return;
    const tab = HOTBAR_TABS[tabIdx] || HOTBAR_TABS[0];
    const slots = this._getSlotsForTab(tabIdx);
    this.hotbarEl.innerHTML = '';
    this.hotbarEl.className = `hotbar hotbar-tab-${tab.id}`;

    // Left tab switcher button
    const tabBtn = document.createElement('button');
    tabBtn.type = 'button';
    tabBtn.className = `hotbar-tab-btn tab-${tab.id}`;
    tabBtn.id = 'hotbar-tab-btn';
    tabBtn.title = `핫바 탭 전환 (Tab) — 현재: ${tab.label}`;
    tabBtn.setAttribute('aria-label', `핫바 탭 전환: 현재 ${tab.label}`);
    tabBtn.innerHTML = `
      <span class="ht-badge">TAB</span>
      <span class="ht-icon">${getIconSvg(tab.id === 'infra' ? 'tab_infra' : tab.id === 'water' ? 'tab_water' : tab.id === 'decor' ? 'tab_decor' : 'tab_farm')}</span>
      <span class="ht-label">${tab.shortLabel} ⇄</span>
    `;
    tabBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.onToggleTab?.();
    });
    this.hotbarEl.appendChild(tabBtn);
    this.tabBtnEl = tabBtn;

    // Dedicated Barehand (unarmed / stroll) toggle button (key 0 or `)
    const handBtn = document.createElement('button');
    handBtn.type = 'button';
    handBtn.className = 'hotbar-barehand-btn';
    handBtn.id = 'hotbar-barehand-btn';
    handBtn.title = '맨손 모드 (0 / `) — 도구·커서 숨김';
    handBtn.setAttribute('aria-label', '맨손 모드 전환');
    handBtn.innerHTML = `
      <span class="hb-key">0</span>
      <span class="hb-icon">${getIconSvg('barehand')}</span>
      <span class="hb-label">맨손</span>
    `;
    handBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (this.onSelectSlot) this.onSelectSlot(-1);
    });
    this.hotbarEl.appendChild(handBtn);
    this.barehandBtnEl = handBtn;

    const addDivider = () => {
      const div = document.createElement('div');
      div.className = 'hotbar-divider';
      this.hotbarEl.appendChild(div);
    };

    addDivider();

    this.slotEls = slots.map((slot, idx) => {
      if (idx === FIXED_TOOL_SLOTS.length) {
        addDivider();
      }
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `hotbar-slot ${slot.kind === 'tool' ? 'slot-fixed' : 'slot-tabbed'}`;
      btn.dataset.slotIndex = String(idx);
      btn.dataset.slotId = slot.id;
      btn.innerHTML = `
        <span class="hb-key">${slot.key}</span>
        <span class="hb-count" id="hb-count-${idx}"></span>
        <span class="hb-icon">${getIconSvg(slot.id)}</span>
        <span class="hb-label">${slot.label}</span>
      `;
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (this.onSelectSlot) this.onSelectSlot(idx);
      });
      this.hotbarEl.appendChild(btn);
      return {
        btn,
        countEl: btn.querySelector(`#hb-count-${idx}`),
        slot,
      };
    });
  }

  syncState(economy, parcelSystem, activeSlotIdx, player, activeTabIdx = null) {
    if (activeTabIdx !== null && activeTabIdx !== this.activeTabIdx) {
      this.setHotbarTab(activeTabIdx);
    }
    if (this.goldEl) this.goldEl.textContent = `${economy.gold.toLocaleString()} G`;
    if (this.parcelEl) this.parcelEl.textContent = `영토 ${parcelSystem.getOwnedCount()}/25`;
    if (this.toolRangeEl) {
      const rng = economy.toolLevel === 3 ? '3×3' : economy.toolLevel === 2 ? '1×3' : '1×1';
      this.toolRangeEl.textContent = `도구 ${rng}`;
    }
    if (this.pathBuffEl) {
      this.pathBuffEl.classList.toggle('hidden', !player?.onStonePath);
    }
    this._updateQuestTracker(economy);

    if (this.featuredEl) {
      const feat = ITEMS[economy.featuredItemId];
      this.featuredEl.textContent = `1.5× ${feat?.short || '밀'}`;
    }
    if (this.shipPillEl) {
      const ship = economy.getShippingSummary();
      this.shipPillEl.textContent = ship.totalCount > 0 ? `출하 대기 ${ship.estGold}G` : '';
      this.shipPillEl.classList.toggle('hidden', ship.totalCount <= 0);
      this.shipPillEl.classList.toggle('has-ship', ship.totalCount > 0);
      const sep = this.shipPillEl.previousElementSibling;
      if (sep && sep.classList.contains('day-sep')) {
        sep.classList.toggle('hidden', ship.totalCount <= 0);
      }
    }

    if (this.barehandBtnEl) {
      this.barehandBtnEl.classList.toggle('active', activeSlotIdx === -1);
    }

    for (let i = 0; i < this.slotEls.length; i++) {
      const entry = this.slotEls[i];
      entry.btn.classList.toggle('active', i === activeSlotIdx);
      if (entry.slot.itemId) {
        const count = economy.inventory[entry.slot.itemId] || 0;
        entry.countEl.textContent = String(count);
        entry.btn.classList.toggle('empty', count <= 0);
      } else {
        entry.countEl.textContent = '';
        entry.btn.classList.remove('empty');
      }
    }
  }

  _updateQuestTracker(economy) {
    if (!this.questTrackerEl || !this.questTrackerBodyEl) return;
    const summary = economy.getDailyQuestSummary ? economy.getDailyQuestSummary() : { quests: [] };
    if (!summary.quests || summary.quests.length === 0) {
      this.questTrackerEl.classList.add('hidden');
      return;
    }
    this.questTrackerEl.classList.remove('hidden');
    const key = `${summary.allCompleted ? 1 : 0}:${summary.readyCount}:` + summary.quests
      .map((q) => `${q.id}:${q.completed ? 1 : 0}:${economy.inventory[q.itemId] || 0}/${q.qty}`)
      .join('|');
    if (key === this._lastQuestRenderKey) return;
    this._lastQuestRenderKey = key;

    if (this.questTrackerLabelEl) {
      this.questTrackerLabelEl.textContent = summary.allCompleted
        ? '의뢰'
        : summary.readyCount > 0
          ? '의뢰(납품 가능)'
          : '의뢰(보유)';
    }

    if (summary.allCompleted) {
      this.questTrackerBodyEl.innerHTML = `<span class="qt-item done">오늘 의뢰 완료 ✓</span>`;
    } else {
      const parts = summary.quests.map((q) => {
        const def = ITEMS[q.itemId];
        const have = economy.inventory[q.itemId] || 0;
        const ready = !q.completed && have >= q.qty;
        const cls = q.completed ? 'qt-item done' : ready ? 'qt-item ready' : 'qt-item';
        const statusText = q.completed
          ? '완료✓'
          : ready
            ? `${Math.min(have, q.qty)}/${q.qty}✔`
            : `${Math.min(have, q.qty)}/${q.qty}`;
        return `<span class="${cls}">${def?.short || q.itemId} ${statusText}</span>`;
      });
      const actionCue =
        summary.readyCount > 0 ? `<span class="qt-cta">→ 하나</span>` : '';
      this.questTrackerBodyEl.innerHTML = parts.join('<span class="qt-sep">·</span>') + actionCue;
    }
    this.questTrackerEl.classList.toggle('has-ready', summary.readyCount > 0);
    this.questTrackerEl.classList.toggle('all-done', summary.allCompleted);
  }

  updateDayNight(phaseInfo) {
    if (!phaseInfo) return;
    const cal = phaseInfo.calendar;
    if (cal) {
      if (this.dayIconEl) this.dayIconEl.textContent = cal.seasonIcon;
      if (this.dayTextEl) this.dayTextEl.textContent = cal.shortLabel;
      if (this.dayClockEl) this.dayClockEl.textContent = `${phaseInfo.label} ${phaseInfo.clockStr}`;
      if (this.eventPillEl) {
        if (cal.activeEvent) {
          this.eventPillEl.textContent = `${cal.activeEvent.shortName}!`;
          this.eventPillEl.className = 'event-pill is-active';
        } else if (cal.frostWarning && !cal.frostWarning.active) {
          this.eventPillEl.textContent = `혹한 D-${cal.frostWarning.weeksUntil}`;
          this.eventPillEl.className = `event-pill is-frost-${cal.frostWarning.level}`;
        } else if (cal.nextEventInfo) {
          this.eventPillEl.textContent = `${cal.nextEventInfo.event.shortName} D-${cal.nextEventInfo.weeksUntil}`;
          this.eventPillEl.className = 'event-pill';
        } else {
          this.eventPillEl.textContent = '';
          this.eventPillEl.className = 'event-pill hidden';
        }
      }
      if (this.dayChipEl) {
        const cls = [
          'day-time-chip',
          `phase-${phaseInfo.phase}`,
          `season-${cal.seasonId}`,
          cal.activeEvent ? 'has-active-event' : '',
          cal.frostWarning && !cal.frostWarning.active ? 'has-frost-warn' : '',
        ]
          .filter(Boolean)
          .join(' ');
        this.dayChipEl.className = cls;
      }
      return;
    }

    if (this.dayIconEl) this.dayIconEl.textContent = phaseInfo.icon;
    if (this.dayTextEl) {
      this.dayTextEl.textContent = `Day ${phaseInfo.day} · ${phaseInfo.label} ${phaseInfo.clockStr}`;
    }
    if (this.dayChipEl) {
      this.dayChipEl.className = `day-time-chip phase-${phaseInfo.phase}`;
    }
  }

  updateTutorial(tutState) {
    if (!this.tutorialCardEl) return;
    if (!tutState || !tutState.visible || !tutState.step) {
      if (this._lastTutRenderKey !== 'hidden') {
        this._lastTutRenderKey = 'hidden';
        this.tutorialCardEl.classList.add('hidden');
      }
      return;
    }
    const s = tutState.step;
    const key = `${s.id}|${s.progressText}|${tutState.collapsed ? 1 : 0}`;
    if (key === this._lastTutRenderKey) return;
    this._lastTutRenderKey = key;

    this.tutorialCardEl.classList.remove('hidden');
    this.tutorialCardEl.classList.toggle('collapsed', Boolean(tutState.collapsed));
    if (this.tutToggleEl) {
      this.tutToggleEl.textContent = tutState.collapsed ? '▸' : '▾';
    }
    if (this.tutStepBadgeEl) {
      this.tutStepBadgeEl.textContent = `${s.index + 1}/${s.total}`;
    }
    if (this.tutTextEl) {
      const prog = s.progressText ? ` (${s.progressText})` : '';
      this.tutTextEl.textContent = `${s.short}${prog}`;
    }
    if (this.tutRewardEl) {
      this.tutRewardEl.textContent = `+${s.rewardGold}G`;
    }
  }

  flashCursorHint(message, mode = 'invalid', durationMs = 1500) {
    if (!this.cursorHintEl) return;
    const text = String(message || '').trim();
    if (!text) return;
    this._cursorFlash = {
      text,
      mode: mode || 'invalid',
      until: performance.now() + Math.max(600, durationMs),
    };
    this.cursorHintEl.textContent = text;
    this.cursorHintEl.className = `cursor-hint-pill mode-${this._cursorFlash.mode} flash-bump`;
    void this.cursorHintEl.offsetWidth;
  }

  updateCursorHint(evalInfo, slot, contextTip = null) {
    if (!this.cursorHintEl) return;
    if (this._cursorFlash) {
      if (performance.now() < this._cursorFlash.until) {
        this.cursorHintEl.textContent = this._cursorFlash.text;
        this.cursorHintEl.className = `cursor-hint-pill mode-${this._cursorFlash.mode} flash-bump`;
        return;
      }
      this._cursorFlash = null;
    }
    if (contextTip && contextTip.text) {
      this.cursorHintEl.textContent = contextTip.text;
      this.cursorHintEl.className = `cursor-hint-pill mode-${contextTip.mode || 'tip'}`;
      return;
    }
    if (!slot) {
      this.cursorHintEl.textContent = '';
      this.cursorHintEl.className = 'cursor-hint-pill';
      return;
    }
    if (!evalInfo) {
      this.cursorHintEl.textContent =
        slot?.id === 'pickaxe'
          ? '곡괭이 — 광석/바위 앞에서 클릭(사용)'
          : slot?.id === 'axe'
            ? '도끼 — 소유 구획의 나무 앞에서 클릭(벌목)'
            : '';
      this.cursorHintEl.className = 'cursor-hint-pill';
      return;
    }
    const baseText = evalInfo.reason || '';
    let suffix = '';
    if (evalInfo.isDirect && baseText) suffix = ' · 직접 지정';
    else if (evalInfo.snapped && baseText) suffix = ' · 자동 스냅';
    this.cursorHintEl.textContent = `${baseText}${suffix}`;
    const flags = [
      `mode-${evalInfo.mode}`,
      evalInfo.isDirect ? 'is-direct' : '',
      evalInfo.snapped ? 'is-snapped' : '',
    ]
      .filter(Boolean)
      .join(' ');
    this.cursorHintEl.className = `cursor-hint-pill ${flags}`;
  }

  updateInteractPrompt(text) {
    if (!this.interactPromptEl || !this.interactPromptTextEl) return;
    if (!text) {
      this.interactPromptEl.classList.add('hidden');
      return;
    }
    this.interactPromptTextEl.textContent = text;
    this.interactPromptEl.classList.remove('hidden');
  }

  updateFishing(fishState) {
    if (!this.fishingPanelEl) return;
    if (!fishState) {
      this.fishingPanelEl.classList.add('hidden');
      this.fishingPanelEl.classList.remove('state-bite', 'state-cancel-arm');
      return;
    }
    this.fishingPanelEl.classList.remove('hidden');
    if (fishState.state === 'waiting') {
      this.fishingPanelEl.classList.remove('state-bite');
      this.fishingPanelEl.classList.toggle('state-cancel-arm', Boolean(fishState.cancelArmed));
      if (this.fishStatusEl) {
        this.fishStatusEl.textContent = fishState.cancelArmed
          ? '한 번 더 누르면 거두기'
          : `찌를 지켜보는 중... (${fishState.remainingCatches}/${fishState.maxCatches})`;
      }
      if (this.fishKeyHintEl) {
        this.fishKeyHintEl.textContent = fishState.cancelArmed ? '다시 F / 탭' : 'ESC 취소';
      }
      if (this.fishWaitFillEl) {
        this.fishWaitFillEl.classList.remove('hidden');
        this.fishWaitFillEl.style.width = `${Math.round(fishState.waitProgress * 100)}%`;
      }
      this.fishSweetSpotEl?.classList.add('hidden');
      this.fishPerfectSpotEl?.classList.add('hidden');
      this.fishMarkerEl?.classList.add('hidden');
    } else {
      this.fishingPanelEl.classList.add('state-bite');
      this.fishingPanelEl.classList.remove('state-cancel-arm');
      if (this.fishStatusEl) {
        this.fishStatusEl.textContent = `입질! 황금 구간 = 완벽! (${fishState.remaining.toFixed(1)}s)`;
      }
      if (this.fishKeyHintEl) this.fishKeyHintEl.textContent = 'F / 사용·배치!';
      this.fishWaitFillEl?.classList.add('hidden');
      if (this.fishSweetSpotEl) {
        this.fishSweetSpotEl.classList.remove('hidden');
        this.fishSweetSpotEl.style.left = `${(fishState.zoneStart * 100).toFixed(1)}%`;
        this.fishSweetSpotEl.style.width = `${((fishState.zoneEnd - fishState.zoneStart) * 100).toFixed(1)}%`;
      }
      if (this.fishPerfectSpotEl) {
        this.fishPerfectSpotEl.classList.remove('hidden');
        this.fishPerfectSpotEl.style.left = `${(fishState.perfectStart * 100).toFixed(1)}%`;
        this.fishPerfectSpotEl.style.width = `${((fishState.perfectEnd - fishState.perfectStart) * 100).toFixed(1)}%`;
      }
      if (this.fishMarkerEl) {
        this.fishMarkerEl.classList.remove('hidden');
        this.fishMarkerEl.style.left = `${(fishState.markerPos * 100).toFixed(1)}%`;
      }
    }
  }

  setPointerLocked(locked, _modalOpen, _touchMode) {
    if (locked) this.hasEverLocked = true;
    // Never show the intrusive pointer-lock banner; PC defaults to smooth unlocked right-drag + left-click!
    if (this.pointerBannerEl) {
      this.pointerBannerEl.classList.add('hidden');
    }
  }

  setSleepOverlay(visible, title = '', sub = '') {
    if (!this.sleepOverlayEl) return;
    if (title && this.sleepTitleEl) this.sleepTitleEl.textContent = title;
    if (sub && this.sleepSubEl) this.sleepSubEl.textContent = sub;
    this.sleepOverlayEl.classList.toggle('visible', visible);
  }

  _getMaxToasts() {
    const compact =
      document.body.classList.contains('touch-mode') ||
      window.innerWidth <= 960 ||
      window.innerHeight <= 500;
    return compact ? 2 : 3;
  }

  _normalizeToastKey(message) {
    return String(message || '')
      .replace(/\s+/g, ' ')
      .replace(/×\d+$/g, '')
      .replace(/\d+/g, '#')
      .trim()
      .toLowerCase();
  }

  _dismissToast(entry, immediate = false) {
    if (!entry) return;
    clearTimeout(entry.timerId);
    clearTimeout(entry.removeTimerId);
    const idx = this._activeToasts.indexOf(entry);
    if (idx !== -1) this._activeToasts.splice(idx, 1);
    if (immediate) {
      entry.el.remove();
      return;
    }
    entry.el.classList.add('fade-out');
    entry.removeTimerId = setTimeout(() => entry.el.remove(), 220);
  }

  _scheduleToastExpiry(entry, durationMs = 2200) {
    clearTimeout(entry.timerId);
    clearTimeout(entry.removeTimerId);
    entry.el.classList.remove('fade-out');
    entry.timerId = setTimeout(() => this._dismissToast(entry, false), durationMs);
  }

  getToastStats() {
    return {
      maxAllowed: this._getMaxToasts(),
      activeCount: this._activeToasts.length,
      domCount: this.toastStackEl ? this.toastStackEl.children.length : 0,
      items: this._activeToasts.map((t) => ({
        text: t.baseMsg,
        kind: t.kind,
        count: t.count,
      })),
    };
  }

  showToast(message, kind = '') {
    if (!this.toastStackEl) return;
    const cleanMsg = String(message || '').trim();
    if (!cleanMsg) return;

    const normKey = this._normalizeToastKey(cleanMsg);
    const existing = this._activeToasts.find(
      (t) => t.kind === kind && (t.baseMsg === cleanMsg || (normKey.length >= 6 && t.normKey === normKey))
    );

    if (existing) {
      existing.count += 1;
      existing.baseMsg = cleanMsg;
      existing.textEl.textContent = cleanMsg;
      existing.countEl.textContent = `×${existing.count}`;
      existing.countEl.classList.remove('hidden');
      existing.el.classList.remove('toast-bump');
      void existing.el.offsetWidth;
      existing.el.classList.add('toast-bump');
      // Keep newest merged toast at bottom
      this.toastStackEl.appendChild(existing.el);
      this._scheduleToastExpiry(existing, 2200);
      return;
    }

    const el = document.createElement('div');
    el.className = `toast-item ${kind ? `toast-${kind}` : ''}`;

    const textEl = document.createElement('span');
    textEl.className = 'toast-msg';
    textEl.textContent = cleanMsg;
    el.appendChild(textEl);

    const countEl = document.createElement('span');
    countEl.className = 'toast-count hidden';
    el.appendChild(countEl);

    const entry = {
      el,
      textEl,
      countEl,
      baseMsg: cleanMsg,
      normKey,
      kind,
      count: 1,
      timerId: null,
      removeTimerId: null,
    };

    this._activeToasts.push(entry);
    this.toastStackEl.appendChild(el);

    const maxToasts = this._getMaxToasts();
    while (this._activeToasts.length > maxToasts) {
      this._dismissToast(this._activeToasts[0], true);
    }
    while (this.toastStackEl.children.length > maxToasts) {
      this.toastStackEl.firstElementChild.remove();
    }

    this._scheduleToastExpiry(entry, 2200);
  }
}
