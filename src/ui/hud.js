import { HOTBAR_SLOTS, ITEMS } from '../config/constants.js';
import { getIconSvg } from './icons.js';

/**
 * Clean Pastoral HUD & 7-Slot Tool/Tile Hotbar Controller.
 */
export class HUD {
  constructor(onSelectSlot, onFishingTap = null) {
    this.onSelectSlot = onSelectSlot;
    this.onFishingTap = onFishingTap;
    this.hasEverLocked = false;

    this.goldEl = document.getElementById('hud-gold');
    this.parcelEl = document.getElementById('hud-parcels');
    this.toolRangeEl = document.getElementById('hud-tool-range');
    this.pathBuffEl = document.getElementById('hud-path-buff');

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
    this._buildHotbar();
  }

  _buildHotbar() {
    if (!this.hotbarEl) return;
    this.hotbarEl.innerHTML = '';
    this.slotEls = HOTBAR_SLOTS.map((slot, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hotbar-slot';
      btn.dataset.slotIndex = String(idx);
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

  syncState(economy, parcelSystem, activeSlotIdx, player) {
    if (this.goldEl) this.goldEl.textContent = `${economy.gold.toLocaleString()} G`;
    if (this.parcelEl) this.parcelEl.textContent = `영토 ${parcelSystem.getOwnedCount()}/25`;
    if (this.toolRangeEl) {
      const rng = economy.toolLevel === 3 ? '3×3' : economy.toolLevel === 2 ? '1×3' : '1×1';
      this.toolRangeEl.textContent = `도구 ${rng}`;
    }
    if (this.pathBuffEl) {
      this.pathBuffEl.classList.toggle('hidden', !player?.onStonePath);
    }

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
