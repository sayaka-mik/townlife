import { FIXED_TOOL_SLOTS, HOTBAR_TABS, ITEMS } from '../config/constants.js';
import { getIconSvg } from './icons.js';

/**
 * Clean Pastoral HUD & 2-Tab Hotbar Controller
 * (Left Tab Toggle + 3 Fixed Tools [1-3] + 5 Tab Slots [4-8]).
 */
export class HUD {
  constructor(onSelectSlot, onFishingTap = null, onToggleTab = null) {
    this.onSelectSlot = onSelectSlot;
    this.onFishingTap = onFishingTap;
    this.onToggleTab = onToggleTab;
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

    this.dayChipEl = document.getElementById('hud-day-chip');
    this.dayIconEl = document.getElementById('hud-day-icon');
    this.dayTextEl = document.getElementById('hud-day-text');
    this.featuredEl = document.getElementById('hud-featured-pill');
    this.shipPillEl = document.getElementById('hud-ship-pill');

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
      <span class="ht-icon">${getIconSvg(tabIdx === 0 ? 'tab_farm' : 'tab_infra')}</span>
      <span class="ht-label">${tab.shortLabel} ⇄</span>
    `;
    tabBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.onToggleTab?.();
    });
    this.hotbarEl.appendChild(tabBtn);
    this.tabBtnEl = tabBtn;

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
      this.featuredEl.textContent = `오늘 시세 1.5×: ${feat?.short || '밀'}`;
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
    if (this.dayIconEl) this.dayIconEl.textContent = phaseInfo.icon;
    if (this.dayTextEl) {
      this.dayTextEl.textContent = `Day ${phaseInfo.day} · ${phaseInfo.label} ${phaseInfo.clockStr}`;
    }
    if (this.dayChipEl) {
      this.dayChipEl.className = `day-time-chip phase-${phaseInfo.phase}`;
    }
  }

  updateCursorHint(evalInfo, slot) {
    if (!this.cursorHintEl) return;
    if (!evalInfo) {
      this.cursorHintEl.textContent =
        slot?.id === 'pickaxe' ? '곡괭이 — 광석/바위 앞에서 클릭(사용)' : '';
      this.cursorHintEl.className = 'cursor-hint-pill';
      return;
    }
    this.cursorHintEl.textContent = evalInfo.reason || '';
    this.cursorHintEl.className = `cursor-hint-pill mode-${evalInfo.mode}`;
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

  setPointerLocked(locked, modalOpen, touchMode) {
    if (locked) this.hasEverLocked = true;
    if (!this.pointerBannerEl) return;
    const show = !locked && !modalOpen && !touchMode && !this.hasEverLocked;
    this.pointerBannerEl.classList.toggle('hidden', !show);
  }

  setSleepOverlay(visible, title = '', sub = '') {
    if (!this.sleepOverlayEl) return;
    if (title && this.sleepTitleEl) this.sleepTitleEl.textContent = title;
    if (sub && this.sleepSubEl) this.sleepSubEl.textContent = sub;
    this.sleepOverlayEl.classList.toggle('visible', visible);
  }

  showToast(message, kind = '') {
    if (!this.toastStackEl) return;
    const el = document.createElement('div');
    el.className = `toast-item ${kind ? `toast-${kind}` : ''}`;
    el.textContent = message;
    this.toastStackEl.appendChild(el);
    while (this.toastStackEl.children.length > 4) {
      this.toastStackEl.firstElementChild.remove();
    }
    setTimeout(() => {
      el.classList.add('fade-out');
      setTimeout(() => el.remove(), 260);
    }, 3200);
  }
}
