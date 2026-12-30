import {
  AUTO_SHIP_PRODUCE_IDS,
  AUTO_SHIP_PROTECTED_IDS,
  ITEMS,
  SELLABLE_ITEM_IDS,
} from '../config/constants.js';
import { getIconSvg } from './icons.js';

/**
 * Keyboard-free Shipping Bin Transfer Modal (Bag <-> Shipping Bin before sleep).
 * Players slide a gauge bar (input[type="range"]) or tap 0 / ½ / 최대 buttons to
 * freely deposit OR withdraw items before sleeping.
 * Includes a 1-tap safe button that deposits only crops/fish while protecting build materials
 * (wood/stone/iron/crystal) and active daily quest reserves!
 */
export class ShippingBinModal {
  constructor(economy, callbacks = {}) {
    this.economy = economy;
    this.callbacks = callbacks || {};
    this.isOpen = false;
    this.parcelShipBonusPct = 0;

    this.backdrop = document.getElementById('shipping-bin-modal');
    this.closeBtn = document.getElementById('ship-close-btn');
    this.barnBadgeEl = document.getElementById('ship-barn-badge');
    this.estGoldEl = document.getElementById('ship-est-gold');
    this.safeBtn = document.getElementById('ship-safe-deposit-btn');
    this.withdrawAllBtn = document.getElementById('ship-withdraw-all-btn');
    this.listEl = document.getElementById('ship-item-list');

    if (this.closeBtn) {
      this.closeBtn.addEventListener('click', () => this.close());
    }
    if (this.backdrop) {
      this.backdrop.addEventListener('click', (e) => {
        if (e.target === this.backdrop) this.close();
      });
    }
    if (this.safeBtn) {
      this.safeBtn.addEventListener('click', () => {
        const res = this.economy.depositSafeProduceToShippingBin(this.parcelShipBonusPct);
        if (res.count > 0) {
          this.callbacks.onChanged?.(
            `작물·어획 ${res.count}개 안전 투입 (목재·광물·의뢰분 보호)`,
            'gold'
          );
        } else {
          this.callbacks.onChanged?.(
            '안전 투입할 여유 작물·어획물이 없습니다 (의뢰분·자재는 자동 보호됨)',
            'warn'
          );
        }
        this.render();
      });
    }
    if (this.withdrawAllBtn) {
      this.withdrawAllBtn.addEventListener('click', () => {
        let moved = 0;
        for (const id of SELLABLE_ITEM_IDS) {
          const inBin = this.economy.shippingQueue[id] || 0;
          if (inBin > 0) {
            const r = this.economy.withdrawItemFromShippingBin(id, inBin);
            moved += r.moved || 0;
          }
        }
        if (moved > 0) {
          this.callbacks.onChanged?.(`출하함에서 ${moved}개를 가방으로 회수했습니다.`, 'gain');
        } else {
          this.callbacks.onChanged?.('출하함이 이미 비어 있습니다.', 'warn');
        }
        this.render();
      });
    }
  }

  open(parcelShipBonusPct = 0) {
    this.parcelShipBonusPct = Number(parcelShipBonusPct) || 0;
    this.isOpen = true;
    this.backdrop?.classList.remove('hidden');
    this.render();
    this.callbacks.onOpenChange?.(true);
  }

  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.backdrop?.classList.add('hidden');
    this.callbacks.onOpenChange?.(false);
  }

  render() {
    if (!this.listEl) return;
    const summary = this.economy.getShippingSummary();
    const reserve = this.economy.getActiveQuestReserveMap();
    const protectedSet = new Set(AUTO_SHIP_PROTECTED_IDS);

    if (this.barnBadgeEl) {
      if (this.parcelShipBonusPct > 0) {
        this.barnBadgeEl.textContent = `구획 창고 보너스 +${Math.round(this.parcelShipBonusPct * 100)}%`;
        this.barnBadgeEl.classList.remove('hidden');
      } else {
        this.barnBadgeEl.classList.add('hidden');
      }
    }
    if (this.estGoldEl) {
      this.estGoldEl.textContent = `출하 대기 ${summary.totalCount}개 · 예상 ${summary.estGold.toLocaleString()} G`;
    }

    this.listEl.innerHTML = '';

    const groups = [
      {
        title: '작물 · 어획물 (자동 출하 대상)',
        ids: AUTO_SHIP_PRODUCE_IDS,
      },
      {
        title: '목재 · 광물 (건축·복제 자재 — 수동 이동 전용)',
        ids: AUTO_SHIP_PROTECTED_IDS,
      },
    ];

    let renderedAny = false;
    for (const grp of groups) {
      const activeIds = grp.ids.filter(
        (id) => (this.economy.inventory[id] || 0) + (this.economy.shippingQueue[id] || 0) > 0
      );
      if (activeIds.length === 0) continue;
      renderedAny = true;

      const sec = document.createElement('div');
      sec.className = 'ship-group';
      sec.innerHTML = `<div class="ship-group-title">${grp.title}</div>`;

      for (const id of activeIds) {
        const def = ITEMS[id];
        if (!def) continue;
        const inBag = this.economy.inventory[id] || 0;
        const inBin = this.economy.shippingQueue[id] || 0;
        const total = inBag + inBin;
        const unit = this.economy.getSellUnitPrice(id);
        const isFeat = id === this.economy.featuredItemId;
        const questNeed = reserve[id] || 0;
        const isMat = protectedSet.has(id);

        const row = document.createElement('div');
        row.className = `ship-item-row ${inBin > 0 ? 'has-in-bin' : ''}`;
        row.dataset.itemId = id;

        const tags = [];
        if (isFeat) tags.push('<span class="feat-badge">1.5× 시세</span>');
        if (questNeed > 0) tags.push(`<span class="ship-quest-badge">일퀘 ${questNeed} 필요</span>`);
        if (isMat) tags.push('<span class="ship-mat-badge">자재</span>');

        row.innerHTML = `
          <div class="ship-row-top">
            <div class="ship-item-id">
              <span class="sr-icon">${getIconSvg(id)}</span>
              <div>
                <div class="sr-name">${def.name} ${tags.join(' ')}</div>
                <div class="sr-sub">개당 ${unit}G · 예상 출하액 <strong class="ship-row-est">${(inBin * unit).toLocaleString()}G</strong></div>
              </div>
            </div>
            <div class="ship-counts">
              <span class="ship-bag-pill">가방 <strong class="val-bag">${inBag}</strong></span>
              <span class="ship-arrow">⇄</span>
              <span class="ship-bin-pill">출하 <strong class="val-bin">${inBin}</strong></span>
            </div>
          </div>
          <div class="ship-slider-bar">
            <button class="ship-qbtn" data-act="zero" type="button">0</button>
            <input class="ship-range" type="range" min="0" max="${total}" value="${inBin}" step="1" aria-label="${def.name} 출하 수량 조절" />
            <button class="ship-qbtn" data-act="half" type="button">½</button>
            <button class="ship-qbtn accent" data-act="safe" type="button">${questNeed > 0 && !isMat ? '의뢰외' : '최대'}</button>
          </div>
        `;

        const rangeEl = row.querySelector('.ship-range');
        const bagValEl = row.querySelector('.val-bag');
        const binValEl = row.querySelector('.val-bin');
        const estValEl = row.querySelector('.ship-row-est');

        const applyQty = (nextBinQty, silent = false) => {
          const res = this.economy.setShippingQuantity(id, nextBinQty, this.parcelShipBonusPct);
          if (bagValEl) bagValEl.textContent = String(res.inBag);
          if (binValEl) binValEl.textContent = String(res.inBin);
          if (rangeEl) rangeEl.value = String(res.inBin);
          if (estValEl) estValEl.textContent = `${(res.inBin * unit).toLocaleString()}G`;
          row.classList.toggle('has-in-bin', res.inBin > 0);
          const s = this.economy.getShippingSummary();
          if (this.estGoldEl) {
            this.estGoldEl.textContent = `출하 대기 ${s.totalCount}개 · 예상 ${s.estGold.toLocaleString()} G`;
          }
          if (!silent) {
            this.callbacks.onChanged?.(null, '');
          }
        };

        rangeEl.addEventListener('input', () => {
          applyQty(Number(rangeEl.value), true);
        });
        rangeEl.addEventListener('change', () => {
          applyQty(Number(rangeEl.value), false);
        });

        row.querySelector('[data-act="zero"]').addEventListener('click', () => applyQty(0));
        row.querySelector('[data-act="half"]').addEventListener('click', () => applyQty(Math.ceil(total / 2)));
        row.querySelector('[data-act="safe"]').addEventListener('click', () => {
          if (questNeed > 0 && !isMat) {
            applyQty(Math.max(0, total - questNeed));
          } else {
            applyQty(total);
          }
        });

        sec.appendChild(row);
      }

      this.listEl.appendChild(sec);
    }

    if (!renderedAny) {
      this.listEl.innerHTML =
        '<div class="shop-empty">가방과 출하함에 수확물·자재가 없습니다. 작물을 수확하거나 통발·광맥을 거둔 뒤 이용해 보세요!</div>';
    }
  }
}
