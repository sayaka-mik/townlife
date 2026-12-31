import {
  INTERIOR_ITEM_IDS,
  INTERIOR_RECIPES,
  ITEMS,
  OUTPOST_HUB_DEF,
  PARCEL_BUILDINGS,
  SELLABLE_ITEM_IDS,
  TRADE_TIERS,
  VILLAGE_DECOR_UPGRADES,
} from '../config/constants.js';
import { MIYO_MODES, MIYO_UPGRADES, getMiyoCloneIndex, getMiyoUpgradeCost } from '../config/npcAssets.js';
import { getCalendarInfo } from '../gameplay/calendar.js';
import { getIconSvg } from './icons.js';

/**
 * Horizontal 2-Column NPC Shop & Territory Broker Modal with 2D Full-Body Standing Illustrations.
 * Left: Crisp uncropped portrait from ./assets/*.webp (+ clean silhouette fallback).
 * Right: Role-specific actions (Merchant sell/buy, Blacksmith tiles/tool upgrades, Land Broker parcels/seed).
 */
export class NpcShopModal {
  constructor(economy, parcelSystem, callbacks) {
    this.economy = economy;
    this.parcelSystem = parcelSystem;
    this.callbacks = callbacks || {};

    this.isOpen = false;
    this.currentNpc = null;
    this.isOutpostHub = false;
    this.outpostContext = null;
    this.activeHubTab = 'merchant'; // 'merchant' | 'blacksmith' | 'broker' | 'helper'
    this.showBagView = false;
    this._sellQtyMap = {};
    this._armedSellKey = null;
    this._armedSellTimer = null;

    this.backdrop = document.getElementById('npc-modal');
    this.closeBtn = document.getElementById('npc-close-btn');
    this.bagBtn = document.getElementById('npc-bag-toggle-btn');
    this.portraitImg = document.getElementById('npc-portrait-img');
    this.portraitFallback = document.getElementById('npc-portrait-fallback');
    this.nameEl = document.getElementById('npc-name');
    this.roleEl = document.getElementById('npc-role');
    this.tierEl = document.getElementById('npc-tier');
    this.speechEl = document.getElementById('npc-speech');
    this.goldEl = document.getElementById('npc-modal-gold');
    this.hubTabsEl = document.getElementById('npc-hub-tabs');
    this.contentEl = document.getElementById('npc-shop-content');

    if (this.closeBtn) {
      this.closeBtn.addEventListener('click', () => this.close());
    }
    if (this.bagBtn) {
      this.bagBtn.addEventListener('click', () => {
        this._clearArmedSell();
        this.showBagView = !this.showBagView;
        this.render();
      });
    }
    if (this.backdrop) {
      this.backdrop.addEventListener('click', (e) => {
        if (e.target === this.backdrop) this.close();
      });
    }
    if (this.portraitImg) {
      this.portraitImg.addEventListener('error', () => {
        this.portraitImg.classList.add('hidden');
        if (this.portraitFallback) this.portraitFallback.classList.remove('hidden');
      });
      this.portraitImg.addEventListener('load', () => {
        this.portraitImg.classList.remove('hidden');
        if (this.portraitFallback) this.portraitFallback.classList.add('hidden');
      });
    }
  }

  _clearArmedSell() {
    this._armedSellKey = null;
    if (this._armedSellTimer) {
      clearTimeout(this._armedSellTimer);
      this._armedSellTimer = null;
    }
  }

  _armSellKey(key) {
    this._clearArmedSell();
    this._armedSellKey = key;
    this._armedSellTimer = setTimeout(() => {
      this._armedSellKey = null;
      this._armedSellTimer = null;
      if (this.isOpen) this.render();
    }, 5000);
  }

  _getSellablePreview() {
    let totalCount = 0;
    let totalGold = 0;
    for (const id of SELLABLE_ITEM_IDS) {
      const qty = this.economy.inventory[id] || 0;
      if (qty <= 0) continue;
      totalCount += qty;
      totalGold += qty * this.economy.getSellUnitPrice(id);
    }
    return { totalCount, totalGold };
  }

  open(npcDef) {
    this._clearArmedSell();
    if (npcDef?.shopType === 'helper' && npcDef.miyoId) {
      this.callbacks.onHelperSelect?.(npcDef.miyoId);
    }
    this.currentNpc = npcDef;
    this.isOutpostHub = false;
    this.outpostContext = null;
    this.activeHubTab = npcDef?.shopType || 'merchant';
    this.isOpen = true;
    this.backdrop.classList.remove('hidden');

    if (this.portraitImg) {
      this.portraitImg.classList.remove('hidden');
      if (this.portraitFallback) this.portraitFallback.classList.add('hidden');
      this.portraitImg.src = npcDef.portrait;
      this.portraitImg.alt = `${npcDef.name} 스탠딩 일러스트`;
    }

    this.render();
    if (this.callbacks.onOpenChange) this.callbacks.onOpenChange(true);
  }

  openOutpostHub(miyoDef, outpost, initialTab = 'merchant') {
    this._clearArmedSell();
    if (miyoDef?.miyoId) {
      this.callbacks.onHelperSelect?.(miyoDef.miyoId);
    }
    this.currentNpc = miyoDef;
    this.isOutpostHub = true;
    this.outpostContext = outpost || null;
    this.activeHubTab = ['merchant', 'blacksmith', 'broker', 'helper'].includes(initialTab)
      ? initialTab
      : 'merchant';
    this.isOpen = true;
    this.backdrop.classList.remove('hidden');

    if (this.portraitImg) {
      this.portraitImg.classList.remove('hidden');
      if (this.portraitFallback) this.portraitFallback.classList.add('hidden');
      this.portraitImg.src = miyoDef?.portrait || './assets/char/miyo.webp';
      this.portraitImg.alt = `${miyoDef?.name || '미요'} 개척 지부 관리인`;
    }

    this.render();
    if (this.callbacks.onOpenChange) this.callbacks.onOpenChange(true);
  }

  close() {
    if (!this.isOpen) return;
    this._clearArmedSell();
    this.isOpen = false;
    this.isOutpostHub = false;
    this.outpostContext = null;
    this.showBagView = false;
    this.hubTabsEl?.classList.add('hidden');
    this.backdrop.classList.add('hidden');
    if (this.callbacks.onOpenChange) this.callbacks.onOpenChange(false);
  }

  _renderHubTabs() {
    if (!this.hubTabsEl) return;
    if (!this.isOutpostHub) {
      this.hubTabsEl.classList.add('hidden');
      this.hubTabsEl.innerHTML = '';
      return;
    }
    const tabs = [
      { id: 'merchant', label: '매입상' },
      { id: 'blacksmith', label: '대장간' },
      { id: 'broker', label: '토지·건축' },
      { id: 'helper', label: '미요 관리' },
    ];
    this.hubTabsEl.classList.remove('hidden');
    this.hubTabsEl.innerHTML = '';
    for (const t of tabs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.role = 'tab';
      btn.className = `npc-hub-tab-btn ${this.activeHubTab === t.id ? 'active' : ''}`;
      btn.dataset.hubTab = t.id;
      btn.textContent = t.label;
      btn.addEventListener('click', () => {
        this._clearArmedSell();
        this.activeHubTab = t.id;
        this.showBagView = false;
        this.render();
      });
      this.hubTabsEl.appendChild(btn);
    }
  }

  render() {
    if (!this.currentNpc) return;
    const npc = this.currentNpc;
    const tier = this.economy.getTradeTier();
    const effectiveType = this.isOutpostHub ? this.activeHubTab : npc.shopType;

    this._renderHubTabs();

    if (this.nameEl) {
      this.nameEl.textContent = this.isOutpostHub
        ? `${npc.name} (${this.outpostContext?.parcelName || '지부'})`
        : npc.name;
    }
    if (this.roleEl) {
      this.roleEl.textContent = this.isOutpostHub ? '지부 통합 관리인' : npc.role;
      this.roleEl.style.borderColor = npc.accentColor;
      this.roleEl.style.color = npc.accentColor;
      this.roleEl.style.whiteSpace = 'nowrap';
      this.roleEl.style.flexShrink = '0';
    }
    if (this.tierEl) {
      if (effectiveType === 'helper' && this.callbacks.getHelperState) {
        const hs = this.callbacks.getHelperState();
        this.tierEl.innerHTML = `
          <div class="tier-row">
            <span>${hs.name || '미요'} · <strong>${hs.tierName}</strong></span>
            <span class="tier-score">반경 ${hs.radius}u · ${hs.roster?.count || 1}/${hs.roster?.maxCount || 26}명</span>
          </div>
          <div class="tier-progress-track"><div class="tier-progress-fill rank-${hs.level}" style="width:${Math.round((hs.level / 3) * 100)}%"></div></div>
          <div class="tier-perk-line">${hs.perk}</div>
        `;
      } else {
        const pct = Math.round((tier.progress || 0) * 100);
        const nextText = tier.nextThreshold
          ? `${tier.score.toLocaleString()} / ${tier.nextThreshold.toLocaleString()}`
          : `MAX (${tier.score.toLocaleString()})`;
        this.tierEl.innerHTML = `
          <div class="tier-row">
            <span>거래 등급 Lv.${tier.rank} · <strong>${tier.label}</strong></span>
            <span class="tier-score">${nextText}</span>
          </div>
          <div class="tier-progress-track"><div class="tier-progress-fill rank-${Math.min(4, tier.rank)}" style="width:${pct}%"></div></div>
          <div class="tier-perk-line">${tier.perkText}</div>
        `;
      }
    }
    if (this.speechEl) {
      if (this.isOutpostHub) {
        const tabSpeech = {
          merchant: '지부 매입 창구를 열었어요! 수확물 판매, 일일 납품 의뢰, 씨앗 구매 모두 여기서 바로 처리해 드릴게요.',
          blacksmith: '니나 씨 대장간 주문서도 제 장부에 연결돼 있어요! 도구 강화와 인프라 제작을 바로 진행하세요.',
          broker: '세라 씨 영토·건축 도면도 준비됐어요! 인접 구획 구매, 숲 재건, 구획 건물 건설까지 한 번에!',
          helper: '복제된 미요 동료들의 배치·레벨·지부 관리인 발령까지 한눈에 관리하실 수 있어요!',
        };
        this.speechEl.textContent = tabSpeech[this.activeHubTab] || tabSpeech.merchant;
      } else {
        const list = Array.isArray(npc.greetings) ? npc.greetings : null;
        if (npc.shopType === 'helper' && list && this.callbacks.getHelperState) {
          const hs = this.callbacks.getHelperState();
          this.speechEl.textContent = list[Math.min(list.length - 1, Math.max(0, hs.level - 1))];
        } else if (list && list.length > 0) {
          this.speechEl.textContent = list[Math.min(list.length - 1, Math.max(0, tier.rank - 1))];
        } else {
          this.speechEl.textContent = tier.rank >= 2 ? npc.friendlyGreeting : npc.greeting;
        }
      }
    }
    if (this.goldEl) this.goldEl.textContent = `${this.economy.gold.toLocaleString()} G`;
    if (this.bagBtn) {
      this.bagBtn.classList.toggle('active', this.showBagView);
      this.bagBtn.innerHTML = this.showBagView
        ? '← 메뉴로'
        : `<span class="bag-btn-ic">${getIconSvg('shipping_bin')}</span><span>가방</span>`;
    }

    this.contentEl.innerHTML = '';

    if (this.showBagView) {
      this._renderBagView();
      return;
    }

    if (effectiveType === 'merchant') {
      this._renderMerchant();
    } else if (effectiveType === 'blacksmith') {
      this._renderBlacksmith();
    } else if (effectiveType === 'broker') {
      this._renderBroker();
    } else if (effectiveType === 'helper') {
      this._renderHelper();
    }
  }

  _renderMerchant() {
    const feat = ITEMS[this.economy.featuredItemId];
    const ship = this.economy.getShippingSummary();
    const cal = getCalendarInfo(this.economy.currentDay || 1);
    const evBannerHtml = cal.activeEvent
      ? `<div class="shop-event-banner" style="border-color:${cal.activeEvent.accent}"><strong>${cal.activeEvent.icon} ${cal.activeEvent.name} 진행 중</strong><span>${cal.activeEvent.summary}</span></div>`
      : '';

    if (evBannerHtml) {
      const evEl = document.createElement('div');
      evEl.innerHTML = evBannerHtml;
      this.contentEl.appendChild(evEl.firstElementChild);
    }

    const sellPreview = this._getSellablePreview();
    const isSellAllArmed = this._armedSellKey === 'all' && sellPreview.totalCount > 0;
    const banner = document.createElement('div');
    banner.className = 'shop-highlight-bar';
    banner.innerHTML = `
      <span>★ 오늘의 고가 매입 (<strong>1.5×</strong>): <span class="inline-svg">${getIconSvg(feat.id)}</span> <strong>${feat.name}</strong> (${this.economy.getSellUnitPrice(feat.id)}G)</span>
      <button class="${isSellAllArmed ? 'accent-btn compact-btn btn-sell-armed' : 'accent-btn compact-btn'}" id="btn-sell-all" type="button" ${sellPreview.totalCount <= 0 ? 'disabled' : ''}>
        ${isSellAllArmed ? `다시 눌러 확인 (+${sellPreview.totalGold.toLocaleString()}G)` : `수확물 일괄 판매${sellPreview.totalCount > 0 ? ` (${sellPreview.totalCount})` : ''}`}
      </button>
    `;
    this.contentEl.appendChild(banner);
    banner.querySelector('#btn-sell-all').addEventListener('click', () => {
      const preview = this._getSellablePreview();
      if (preview.totalCount <= 0) {
        this._clearArmedSell();
        this.callbacks.onTransaction?.('판매할 작물이나 광물이 없습니다.', 'warn');
        this.render();
        return;
      }
      if (this._armedSellKey !== 'all') {
        this._armSellKey('all');
        this.render();
        return;
      }
      this._clearArmedSell();
      const res = this.economy.sellAllProduce();
      if (res.totalCount > 0) {
        this.callbacks.onSale?.();
        this.callbacks.onTransaction?.(`수확물 ${res.totalCount}개 판매 완료! +${res.totalGold.toLocaleString()} G`, 'gold');
      } else {
        this.callbacks.onTransaction?.('판매할 작물이나 광물이 없습니다.', 'warn');
      }
      this.render();
    });

    // Daily Delivery Quests (2 different categories per day)
    const qSummary = this.economy.getDailyQuestSummary();
    if (qSummary.quests.length > 0) {
      const questSec = document.createElement('div');
      questSec.className = 'shop-section quest-board-section';
      const streakBadge =
        qSummary.streak > 0
          ? `<span class="quest-streak-pill">연속 달성 ${qSummary.streak}일</span>`
          : `<span class="quest-bonus-note">2건 모두 완료 시 +${Math.min(Math.max(1, qSummary.streak + 1), 5) * 20}G 보너스</span>`;
      questSec.innerHTML = `
        <div class="shop-sec-title quest-sec-head">
          <span><span class="inline-svg">${getIconSvg('quest')}</span> 오늘의 납품 의뢰 (${qSummary.completedCount}/${qSummary.totalCount})</span>
          ${streakBadge}
        </div>
        <div class="quest-grid"></div>
      `;
      const qGrid = questSec.querySelector('.quest-grid');
      for (const q of qSummary.quests) {
        const def = ITEMS[q.itemId];
        const have = this.economy.inventory[q.itemId] || 0;
        const canDeliver = !q.completed && have >= q.qty;
        const reward = this.economy.getQuestRewardGold(q);
        const card = document.createElement('div');
        card.className = `quest-card ${q.completed ? 'completed' : canDeliver ? 'ready' : ''} ${q.isSpecialFestival ? 'is-festival' : ''}`;
        card.innerHTML = `
          <div class="qc-top">
            <span class="qc-cat cat-${q.isSpecialFestival ? 'festival' : q.category}">${q.categoryLabel}</span>
            <span class="qc-reward">+${reward}G · 등급+${q.bonusScore}</span>
          </div>
          <div class="qc-main">
            <span class="qc-icon">${getIconSvg(q.itemId)}</span>
            <div class="qc-text">
              <div class="qc-name">${def?.name || q.itemId}</div>
              <div class="qc-prog ${canDeliver ? 'is-ready' : ''}">보유 ${have} / 필요 ${q.qty}</div>
            </div>
            ${
              q.completed
                ? `<span class="done-badge">완료 ✓</span>`
                : `<button class="accent-btn compact-btn" type="button" ${canDeliver ? '' : 'disabled'}>납품하기</button>`
            }
          </div>
        `;
        if (!q.completed) {
          card.querySelector('button')?.addEventListener('click', () => {
            const res = this.economy.completeDailyQuest(q.id, this.economy.questDay);
            if (res.ok) {
              this.callbacks.onSale?.();
              const msg = res.allCompleted
                ? `의뢰 2건 모두 완료! +${res.payout}G + 연속보너스 +${res.streakBonus}G (${res.newStreak}일차)`
                : `납품 완료! ${res.item?.name || q.itemId} ×${q.qty} → +${res.payout} G (등급 +${res.earnedScore})`;
              this.callbacks.onTransaction?.(msg, 'gold');
            } else {
              this.callbacks.onTransaction?.(res.reason, 'warn');
            }
            this.render();
          });
        }
        qGrid.appendChild(card);
      }
      this.contentEl.appendChild(questSec);
    }

    // Sell section (Partial Quantity Slider/Presets + 2-Tap Confirmation)
    const sellSec = document.createElement('div');
    sellSec.className = 'shop-section';
    sellSec.innerHTML = `<div class="shop-sec-title">수확물 · 광물 매입 <span class="shop-sec-tip">오조작 방지: 판매 버튼 2회 터치 확인</span></div>`;
    const sellGrid = document.createElement('div');
    sellGrid.className = 'shop-list';

    for (const id of SELLABLE_ITEM_IDS) {
      const def = ITEMS[id];
      const have = this.economy.inventory[id] || 0;
      const unit = this.economy.getSellUnitPrice(id);
      const multInfo = this.economy.getSellMultiplierInfo(id);
      const isFeat = id === this.economy.featuredItemId;

      if (have <= 0) {
        delete this._sellQtyMap[id];
      } else {
        const prev = Number(this._sellQtyMap[id]);
        this._sellQtyMap[id] = Number.isFinite(prev) && prev >= 1 ? Math.min(have, Math.floor(prev)) : have;
      }
      const selectedQty = have > 0 ? this._sellQtyMap[id] : 0;
      const armKey = `item:${id}`;
      const isArmed = have > 0 && this._armedSellKey === armKey;

      const row = document.createElement('div');
      row.className = `shop-row sell-item-row ${have > 1 ? 'has-partial-ctrl' : ''} ${isFeat || multInfo.isEventBoost ? 'featured-row' : ''}`;
      const badgeHtml = multInfo.isEventBoost
        ? `<span class="feat-tag ev-tag">${multInfo.source}</span>`
        : isFeat
          ? '<span class="feat-tag">1.5×</span>'
          : '';
      const sellBtnLabel =
        have <= 0
          ? '보유 없음'
          : isArmed
            ? `다시 눌러 확인 (×${selectedQty} · +${(selectedQty * unit).toLocaleString()}G)`
            : `×${selectedQty} 팔기 (+${(selectedQty * unit).toLocaleString()}G)`;

      row.innerHTML = `
        <div class="sell-row-top">
          <div class="sr-info">
            <span class="sr-icon">${getIconSvg(id)}</span>
            <div>
              <div class="sr-name">${def.name} ${badgeHtml}</div>
              <div class="sr-sub">보유 ${have}개 · 개당 ${unit}G</div>
            </div>
          </div>
          <button class="${isArmed ? 'accent-btn compact-btn btn-sell-armed' : 'secondary-btn compact-btn'} sell-confirm-btn" data-sell-id="${id}" type="button" ${have <= 0 ? 'disabled' : ''}>${sellBtnLabel}</button>
        </div>
        ${
          have > 1
            ? `
          <div class="sell-partial-bar">
            <input class="sell-range" type="range" min="1" max="${have}" step="1" value="${selectedQty}" aria-label="${def.name} 판매 수량" />
            <div class="sell-preset-btns">
              <button class="sell-qbtn" data-preset="1" type="button">×1</button>
              <button class="sell-qbtn" data-preset="${Math.max(1, Math.floor(have / 2))}" type="button">절반</button>
              <button class="sell-qbtn accent" data-preset="${have}" type="button">전량</button>
            </div>
          </div>
        `
            : ''
        }
      `;

      const sellBtn = row.querySelector('.sell-confirm-btn');
      const rangeInput = row.querySelector('.sell-range');

      const updateLocalQty = (nextQty) => {
        const clamped = Math.max(1, Math.min(have, Math.floor(Number(nextQty) || 1)));
        this._sellQtyMap[id] = clamped;
        if (this._armedSellKey === armKey) {
          this._clearArmedSell();
        }
        if (rangeInput) rangeInput.value = String(clamped);
        if (sellBtn) {
          sellBtn.className = 'secondary-btn compact-btn sell-confirm-btn';
          sellBtn.textContent = `×${clamped} 팔기 (+${(clamped * unit).toLocaleString()}G)`;
        }
      };

      if (rangeInput) {
        rangeInput.addEventListener('input', () => {
          updateLocalQty(rangeInput.value);
        });
      }
      row.querySelectorAll('.sell-qbtn').forEach((qbtn) => {
        qbtn.addEventListener('click', () => {
          updateLocalQty(qbtn.dataset.preset);
        });
      });

      sellBtn?.addEventListener('click', () => {
        if (have <= 0) return;
        const qty = Math.max(1, Math.min(have, this._sellQtyMap[id] || have));
        if (this._armedSellKey !== armKey) {
          this._armSellKey(armKey);
          this.render();
          return;
        }
        this._clearArmedSell();
        const res = this.economy.sellItem(id, qty);
        if (res.ok) {
          this.callbacks.onSale?.();
          this.callbacks.onTransaction?.(`${def.name} ×${res.qty} 판매! +${res.earned.toLocaleString()} G`, 'gold');
          this.render();
        }
      });
      sellGrid.appendChild(row);
    }
    sellSec.appendChild(sellGrid);
    this.contentEl.appendChild(sellSec);

    // Seed & sapling buy section
    const buySec = document.createElement('div');
    buySec.className = 'shop-section';
    const vShipPct = Math.round((this.economy.getVillageBonuses?.().shippingBonusPct || 0) * 100);
    const monPct = Math.round((ship.monumentShipPct || 0) * 100);
    const shipNotes = [];
    if (vShipPct > 0) shipNotes.push(`꾸미기 +${vShipPct}%`);
    if (monPct > 0) shipNotes.push(`기념비 +${monPct}%`);
    if ((ship.barnBonusGold || 0) > 0) shipNotes.push(`구획창고 +${ship.barnBonusGold}G`);
    const shipNote = shipNotes.length > 0 ? ` · ${shipNotes.join(' · ')}` : ' · 출하함 전용 보너스는 꾸미기·기념비로 해금';
    buySec.innerHTML = `<div class="shop-sec-title">씨앗 · 묘목 구매 · 출하 대기 (${ship.totalCount}개 / 예정 ${ship.estGold}G${shipNote})</div>`;
    const buyList = document.createElement('div');
    buyList.className = 'shop-list';

    const seedCatalog = [
      { id: 'wheat_seed', desc: '1일 성장 황금 밀', bulk: 5, mega: 100 },
      { id: 'pumpkin_seed', desc: '1일 성숙 → 다음 날부터 인접 빈 경작지에 열매 결실', bulk: 5, mega: 100 },
      { id: 'apple_sapling', desc: '다년생 과수 · 3×3 간격 시 매일 3개 (좁으면 1개)', bulk: 5, mega: 100 },
    ];
    const discInfo = this.economy.getBuyDiscountInfo ? this.economy.getBuyDiscountInfo() : { totalDisc: 0, isFairActive: false };
    for (const sc of seedCatalog) {
      const def = ITEMS[sc.id];
      const have = this.economy.inventory[sc.id] || 0;
      const unitPrice = this.economy.getBuyUnitPrice(sc.id);
      const discTag =
        unitPrice < def.buyPrice
          ? ` <span class="disc-tag">-${Math.round(discInfo.totalDisc * 100)}%${discInfo.isFairActive ? ' 박람회' : ''}</span>`
          : '';
      const row = document.createElement('div');
      row.className = 'shop-row';
      row.innerHTML = `
        <div class="sr-info">
          <span class="sr-icon">${getIconSvg(sc.id)}</span>
          <div>
            <div class="sr-name">${def.name} <span class="sr-have">보유 ${have}</span>${discTag}</div>
            <div class="sr-sub">${sc.desc} · 개당 ${unitPrice}G</div>
          </div>
        </div>
        <div class="sr-actions">
          <button class="secondary-btn compact-btn" data-qty="1" type="button">×1 (${unitPrice}G)</button>
          <button class="secondary-btn compact-btn" data-qty="${sc.bulk}" type="button">×${sc.bulk} (${(unitPrice * sc.bulk).toLocaleString()}G)</button>
          <button class="accent-btn compact-btn" data-qty="${sc.mega}" type="button">×${sc.mega} (${(unitPrice * sc.mega).toLocaleString()}G)</button>
        </div>
      `;
      row.querySelectorAll('button').forEach((btn) => {
        btn.addEventListener('click', () => {
          this._clearArmedSell();
          const qty = Number(btn.dataset.qty);
          const res = this.economy.buyItem(sc.id, qty);
          if (res.ok) {
            this.callbacks.onTransaction?.(`${def.name} ×${qty} 구매 완료!`, 'gain');
          } else {
            this.callbacks.onTransaction?.(res.reason, 'warn');
          }
          this.render();
        });
      });
      buyList.appendChild(row);
    }
    buySec.appendChild(buyList);
    this.contentEl.appendChild(buySec);
  }

  _renderBlacksmith() {
    // 1. Tool Range Upgrade Box
    const nextUp = this.economy.getNextToolUpgrade();
    const curRng = this.economy.toolLevel === 3 ? '3×3' : this.economy.toolLevel === 2 ? '1×3' : '1×1';
    const upSec = document.createElement('div');
    upSec.className = 'shop-section';
    upSec.innerHTML = `
      <div class="shop-sec-title">도구 범위 업그레이드 (현재: ${curRng})</div>
      <div class="shop-row featured-row">
        <div class="sr-info">
          <span class="sr-icon">${getIconSvg('pickaxe')}</span>
          <div>
            <div class="sr-name">${nextUp ? nextUp.name : '최고 등급 장인 도구 (3×3)'}</div>
            <div class="sr-sub">${nextUp ? '괭이 · 낫 · 파종 범위 확장 + 채광 효율 증가' : '모든 광역 도구 업그레이드 완료!'}</div>
          </div>
        </div>
        ${
          nextUp
            ? `<button class="accent-btn compact-btn" id="btn-up-tool" type="button">업그레이드 (${nextUp.cost}G)</button>`
            : `<span class="done-badge">MAX</span>`
        }
      </div>
    `;
    if (nextUp) {
      upSec.querySelector('#btn-up-tool').addEventListener('click', () => {
        const res = this.economy.upgradeTool();
        if (res.ok) {
          this.callbacks.onTransaction?.(`도구 업그레이드 완료! [${res.upgrade.name}]`, 'gold');
        } else {
          this.callbacks.onTransaction?.(res.reason, 'warn');
        }
        this.render();
      });
    }
    this.contentEl.appendChild(upSec);

    // 2. Infrastructure Tiles Shop (Gold buy + Wood-discounted crafting!)
    const discInfo = this.economy.getBuyDiscountInfo ? this.economy.getBuyDiscountInfo() : { totalDisc: 0, isFairActive: false };
    const totalDiscPct = Math.round(discInfo.totalDisc * 100);
    const haveWood = this.economy.inventory.wood || 0;
    const tileSec = document.createElement('div');
    tileSec.className = 'shop-section';
    const perkNote =
      totalDiscPct > 0
        ? ` <span class="disc-tag">합산 -${totalDiscPct}%${discInfo.isFairActive ? ' (박람회 포함)' : ''}</span>`
        : '';
    tileSec.innerHTML = `<div class="shop-sec-title">인프라 타일 제작 · 구매${perkNote} · <span class="inline-svg">${getIconSvg('wood')}</span> 보유 목재 <strong>${haveWood}</strong></div>`;
    const list = document.createElement('div');
    list.className = 'shop-list';

    const catalog = [
      { id: 'stone_path', desc: '밟으면 이동속도 +35% · 정돈된 마을 도로', batch: 5, mega: 100 },
      { id: 'wooden_pier', desc: '강가/연못 위에 이어 붙이는 수변 잔교', batch: 5, mega: 100 },
      { id: 'fish_trap', desc: '잔교 위/옆에 설치 · 수면 후 강물고기·은빛 송어 어획', batch: 1, mega: 10 },
      { id: 'shipping_bin', desc: '밭/광맥 옆에 두는 현장 출하함 (수면 시 정산)', batch: 1, mega: 10 },
      { id: 'fence', desc: '인접 울타리와 자동 연결되는 목재 울타리', batch: 8, mega: 100 },
      { id: 'street_lamp', desc: '석양·밤 시간대에 자동으로 따뜻하게 점등', batch: 1, mega: 10 },
      { id: 'warp_obelisk', desc: '지도 [M]에서 클릭해 즉시 워프할 수 있는 비석', batch: 1, mega: 5 },
    ];
    for (const c of catalog) {
      const def = ITEMS[c.id];
      const have = this.economy.inventory[c.id] || 0;
      const unlocked = this.economy.isItemUnlocked(c.id);
      const reqRank = this.economy.getItemUnlockRank(c.id);
      const reqTier = TRADE_TIERS.find((t) => t.rank === reqRank);
      const unitPrice = this.economy.getBuyUnitPrice(c.id);
      const totalCost = unitPrice * c.batch;
      const megaCost = unitPrice * c.mega;
      const recipe = this.economy.getWoodRecipe ? this.economy.getWoodRecipe(c.id) : null;
      const lockBadge = !unlocked
        ? `<span class="lock-tag">🔒 ${reqTier?.label || `Lv.${reqRank}`} 해금 (${reqTier?.minScore || 0}점)</span>`
        : '';
      const row = document.createElement('div');
      row.className = `shop-row ${!unlocked ? 'locked-row' : ''}`;
      const craftBtnHtml =
        unlocked && recipe
          ? `<button class="secondary-btn compact-btn craft-wood-btn" data-action="craft" type="button" ${haveWood >= recipe.wood && this.economy.gold >= recipe.gold ? '' : 'title="목재 또는 골드 부족"'}>목재${recipe.wood}+${recipe.gold}G</button>`
          : '';
      const megaBtnHtml =
        unlocked && c.mega
          ? `<button class="accent-btn compact-btn" data-action="buy-mega" type="button">×${c.mega} (${megaCost.toLocaleString()}G)</button>`
          : '';
      row.innerHTML = `
        <div class="sr-info">
          <span class="sr-icon">${getIconSvg(c.id)}</span>
          <div>
            <div class="sr-name">${def.name} <span class="sr-have">보유 ${have}</span> ${lockBadge}</div>
            <div class="sr-sub">${c.desc}</div>
          </div>
        </div>
        <div class="sr-actions">
          ${craftBtnHtml}
          <button class="${unlocked ? 'secondary-btn' : 'accent-btn'} compact-btn" data-action="buy" type="button" ${unlocked ? '' : 'disabled'}>
            ${unlocked ? `×${c.batch} (${totalCost.toLocaleString()}G)` : `${reqTier?.label || '잠금'} 필요`}
          </button>
          ${megaBtnHtml}
        </div>
      `;
      if (unlocked) {
        row.querySelector('[data-action="buy"]')?.addEventListener('click', () => {
          const res = this.economy.buyItem(c.id, c.batch);
          if (res.ok) {
            this.callbacks.onTransaction?.(`${def.name} ×${c.batch} 구매 완료!`, 'gain');
          } else {
            this.callbacks.onTransaction?.(res.reason, 'warn');
          }
          this.render();
        });
        row.querySelector('[data-action="buy-mega"]')?.addEventListener('click', () => {
          const res = this.economy.buyItem(c.id, c.mega);
          if (res.ok) {
            this.callbacks.onTransaction?.(`${def.name} ×${c.mega} 대량 구매 완료!`, 'gain');
          } else {
            this.callbacks.onTransaction?.(res.reason, 'warn');
          }
          this.render();
        });
        row.querySelector('[data-action="craft"]')?.addEventListener('click', () => {
          const res = this.economy.craftItemWithWood(c.id);
          if (res.ok) {
            this.callbacks.onTransaction?.(`목재 제작 완료! ${def.name} ×${res.batch} (목재 -${res.recipe.wood}, -${res.recipe.gold}G)`, 'gold');
          } else {
            this.callbacks.onTransaction?.(res.reason, 'warn');
          }
          this.render();
        });
      }
      list.appendChild(row);
    }
    tileSec.appendChild(list);
    this.contentEl.appendChild(tileSec);

    // 3. Wood + Gold Landscape & Interior Decor Crafting (5 items)
    const decorSec = document.createElement('div');
    decorSec.className = 'shop-section interior-decor-section';
    decorSec.innerHTML = `<div class="shop-sec-title">조경 · 인테리어 제작 (목재 + 골드) · <span class="inline-svg">${getIconSvg('wood')}</span> 목재 <strong>${haveWood}</strong> · <span class="inline-svg">${getIconSvg('stone')}</span> 돌 <strong>${this.economy.inventory.stone || 0}</strong> · <span class="inline-svg">${getIconSvg('wheat')}</span> 밀 <strong>${this.economy.inventory.wheat || 0}</strong></div>`;
    const decorList = document.createElement('div');
    decorList.className = 'shop-list';

    for (const itemId of INTERIOR_ITEM_IDS) {
      const def = ITEMS[itemId];
      const recipe = INTERIOR_RECIPES[itemId];
      if (!def || !recipe) continue;
      const have = this.economy.inventory[itemId] || 0;
      const costText = this.economy.formatCost(recipe.cost);
      const canAfford = this.economy.canAffordCost(recipe.cost).ok;
      const row = document.createElement('div');
      row.className = `shop-row ${itemId === 'scarecrow' ? 'featured-row' : ''}`;
      row.innerHTML = `
        <div class="sr-info">
          <span class="sr-icon">${getIconSvg(itemId)}</span>
          <div>
            <div class="sr-name">${def.name} <span class="sr-have">보유 ${have}</span> <span class="decor-effect-pill">${recipe.hotbarHint}</span></div>
            <div class="sr-sub">${recipe.desc}</div>
          </div>
        </div>
        <div class="sr-actions">
          <button class="accent-btn compact-btn" data-craft-interior="${itemId}" type="button" ${canAfford ? '' : 'title="재료 또는 골드 부족"'}>제작 (${costText})</button>
        </div>
      `;
      row.querySelector('[data-craft-interior]')?.addEventListener('click', () => {
        const res = this.economy.craftInteriorItem(itemId);
        if (res.ok) {
          this.callbacks.onTransaction?.(`조경 제작 완료! ${def.name} ×${res.batch} (${costText})`, 'gold');
        } else {
          this.callbacks.onTransaction?.(res.reason, 'warn');
        }
        this.render();
      });
      decorList.appendChild(row);
    }
    decorSec.appendChild(decorList);
    this.contentEl.appendChild(decorSec);
  }

  _renderBroker() {
    const ownedCount = this.parcelSystem.getOwnedCount();
    const adjacent = this.parcelSystem.getAdjacentPurchasableParcels();
    const ownedParcels = this.parcelSystem.getOwnedParcels ? this.parcelSystem.getOwnedParcels() : [];

    // 1. Village Hub Fixed-Slot Decor Upgrades (visual evolution + passive bonuses)
    const vBonus = this.economy.getVillageBonuses
      ? this.economy.getVillageBonuses()
      : { ownedCount: 0, totalCount: VILLAGE_DECOR_UPGRADES.length };
    const decorSec = document.createElement('div');
    decorSec.className = 'shop-section village-decor-section';
    decorSec.innerHTML = `
      <div class="shop-sec-title">거점 마을 꾸미기 업그레이드 (완공 ${vBonus.ownedCount} / ${vBonus.totalCount})</div>
    `;
    const decorList = document.createElement('div');
    decorList.className = 'shop-list';
    const fairActive = Boolean(this.economy.getCalendarEffects?.().decorDiscount > 0);
    for (const u of VILLAGE_DECOR_UPGRADES) {
      const owned = this.economy.hasVillageUpgrade ? this.economy.hasVillageUpgrade(u.id) : false;
      const finalCost = this.economy.getDecorDiscountedCost ? this.economy.getDecorDiscountedCost(u.cost) : u.cost;
      const costBadge = finalCost < u.cost ? `<span class="disc-tag">-20% 박람회</span>` : '';
      const row = document.createElement('div');
      row.className = `shop-row ${owned ? 'featured-row decor-owned-row' : ''}`;
      row.innerHTML = `
        <div class="sr-info">
          <span class="sr-icon">${getIconSvg(u.iconId)}</span>
          <div>
            <div class="sr-name">${u.name} <span class="decor-effect-pill">${u.effectTag}</span> ${costBadge}</div>
            <div class="sr-sub">${u.desc}</div>
          </div>
        </div>
        ${
          owned
            ? `<span class="done-badge">완공 ✓</span>`
            : `<button class="accent-btn compact-btn" type="button">건설 (${finalCost.toLocaleString()}G${fairActive ? '·특가' : ''})</button>`
        }
      `;
      if (!owned) {
        row.querySelector('button').addEventListener('click', () => {
          const res = this.economy.buyVillageUpgrade(u.id);
          if (!res.ok) {
            this.callbacks.onTransaction?.(res.reason, 'warn');
            return;
          }
          this.callbacks.onVillageUpgradeBought?.(res.upgrade);
          this.render();
        });
      }
      decorList.appendChild(row);
    }
    decorSec.appendChild(decorList);
    this.contentEl.appendChild(decorSec);

    // 1.5. Outpost Hub ('개척 지부') & Per-Parcel Specialized Buildings 3종
    if (this.callbacks.getParcelBuildingState) {
      const monGlobal = this.economy.getGlobalMonumentBonus?.() || { count: 0, pct: 0, cap: 0.2 };
      const pbSec = document.createElement('div');
      pbSec.className = 'shop-section parcel-building-section';
      const haveMats = `보유: 목재 ${this.economy.inventory.wood || 0} · 돌 ${this.economy.inventory.stone || 0} · 철 ${this.economy.inventory.iron_ore || 0} · 수정 ${this.economy.inventory.crystal || 0}`;
      pbSec.innerHTML = `
        <div class="shop-sec-title miyo-sec-head">
          <span>개척 지부(보조 거점) · 구획 특화 건물 <span class="decor-effect-pill">기념비 전역 +${Math.round(monGlobal.pct * 100)}% / +20%</span></span>
          <span class="miyo-anchor-note">${haveMats}</span>
        </div>
        <div class="pb-parcel-cards" id="pb-parcel-cards"></div>
      `;
      const cardsWrap = pbSec.querySelector('#pb-parcel-cards');
      for (const p of ownedParcels) {
        const st = this.callbacks.getParcelBuildingState(p.px, p.pz);
        const card = document.createElement('div');
        card.className = 'pb-parcel-card';
        const outpostSpec = st.outpostCostSpec || {
          cost: OUTPOST_HUB_DEF.cost,
          order: 1,
          goldMult: 1,
          matMult: 1,
        };
        const outpostCostText = this.economy.formatCost(outpostSpec.cost);
        const canAffordOutpost = this.economy.canAffordCost(outpostSpec.cost).ok;
        const outpostEscTag =
          outpostSpec.order >= 2 ? ` <span class="decor-effect-pill">×${outpostSpec.goldMult.toFixed(2)}</span>` : '';
        const staffName = st.outpost?.staffMiyoId ? `미요 ${st.outpost.staffMiyoId}` : '미배치';
        const outpostRowHtml = p.isHub
          ? `<div class="pb-row pb-hub-note"><span>중앙 본 거점</span><span class="done-badge">본 거점</span></div>`
          : st.outpost
            ? `<div class="pb-row pb-done"><span>${getIconSvg('outpost_hub')} <strong>개척 지부</strong> · 직원: ${staffName}</span><span class="done-badge">완공 ✓</span></div>`
            : `<div class="pb-row"><span>${getIconSvg('outpost_hub')} <strong>${outpostSpec.order}호 개척 지부</strong>${outpostEscTag} <span class="sr-sub">(${outpostCostText})</span></span><button class="accent-btn compact-btn" data-build-outpost="${p.px},${p.pz}" type="button" ${canAffordOutpost ? '' : 'title="재료 부족"'}>${outpostSpec.order}호 건설</button></div>`;
        const bRowsHtml = PARCEL_BUILDINGS.map((bDef) => {
          const built = st.buildings?.includes(bDef.id);
          const bSpec = st.buildingCostSpecs?.[bDef.id] || {
            cost: bDef.cost,
            order: 1,
            goldMult: 1,
            matMult: 1,
          };
          const cText = this.economy.formatCost(bSpec.cost);
          const canAff = this.economy.canAffordCost(bSpec.cost).ok;
          const escTag =
            bSpec.order >= 2 ? ` <span class="decor-effect-pill">×${bSpec.goldMult.toFixed(2)}</span>` : '';
          return built
            ? `<div class="pb-row pb-done"><span>${getIconSvg(bDef.id)} <strong>${bDef.short}</strong> <span class="decor-effect-pill">${bDef.effectTag}</span></span><span class="done-badge">완공 ✓</span></div>`
            : `<div class="pb-row"><span>${getIconSvg(bDef.id)} <strong>${bSpec.order}번째 ${bDef.short}</strong>${escTag} <span class="decor-effect-pill">${bDef.effectTag}</span> <span class="sr-sub">(${cText})</span></span><button class="secondary-btn compact-btn" data-build-kind="${bDef.id}" data-build-parcel="${p.px},${p.pz}" type="button" ${canAff ? '' : 'title="재료 부족"'}>건설</button></div>`;
        }).join('');
        card.innerHTML = `
          <div class="pb-card-head">
            <span><strong>${p.name}</strong> <span class="biome-pill" style="border-color:${p.bonusColor};color:${p.bonusColor}">${p.shortBadge}</span></span>
            <span class="sr-have">슬롯 ${st.slotUsed}/${st.slotMax}</span>
          </div>
          ${outpostRowHtml}
          ${bRowsHtml}
        `;
        card.querySelector('[data-build-outpost]')?.addEventListener('click', () => {
          this.callbacks.onBuildOutpost?.(p.px, p.pz, p);
          this.render();
        });
        card.querySelectorAll('[data-build-kind]').forEach((btn) => {
          btn.addEventListener('click', () => {
            this.callbacks.onBuildParcelBuilding?.(p.px, p.pz, btn.dataset.buildKind, p);
            this.render();
          });
        });
        cardsWrap.appendChild(card);
      }
      this.contentEl.appendChild(pbSec);
    }

    // 2. Owned Parcel Forest Rebuild Project Management (terrain flattening removed; intact forests protected)
    const manageSec = document.createElement('div');
    manageSec.className = 'shop-section';
    manageSec.innerHTML = `
      <div class="shop-sec-title">소유 구획 숲 재건 프로젝트 <span class="sr-have">[4] 도끼로 벌목한 자리만 묘목 복원</span></div>
    `;
    const manageList = document.createElement('div');
    manageList.className = 'shop-list';
    for (const p of ownedParcels) {
      const isMineBiome = p.biomeId === 'highland_mine' || p.biomeId === 'outer_plateau';
      const choppedCnt = this.callbacks.getChoppedCount ? this.callbacks.getChoppedCount(p.px, p.pz) : 0;
      const spec = this.parcelSystem.getForestRebuildSpec
        ? this.parcelSystem.getForestRebuildSpec(p.px, p.pz)
        : { isReserve: false, cost: 180, weeks: 2 };
      const fProj = p.forestProject;
      const forestNote = fProj
        ? fProj.stage === 1 && fProj.weeksLeft > 0
          ? ` · 재건 중(${fProj.weeksLeft}주)`
          : choppedCnt > 0
            ? ` · 재건 목재 보너스 · 벌목 ${choppedCnt}그루`
            : ` · 재건 목재 보너스 활성`
        : choppedCnt > 0
          ? ` · 벌목 ${choppedCnt}그루 (그루터기 복원 가능)`
          : ` · 숲 온전`;
      const subText = p.isHub
        ? `${p.bonusLabel}${forestNote}`
        : isMineBiome
          ? `${p.bonusLabel} · 고원 광맥 지대${forestNote}`
          : `${p.bonusLabel}${forestNote}`;
      const rebuildActive = Boolean(fProj && fProj.stage === 1 && fProj.weeksLeft > 0);
      const canRebuild = !rebuildActive && choppedCnt > 0;
      const rebuildLabel = rebuildActive
        ? `재건 중(${fProj.weeksLeft}주)`
        : choppedCnt <= 0
          ? '숲 온전 (0그루)'
          : `숲 재건 (${choppedCnt}그루 · ${spec.cost}G)`;
      const row = document.createElement('div');
      row.className = `shop-row ${rebuildActive ? 'featured-row' : ''}`;
      row.innerHTML = `
        <div class="sr-info">
          <span class="sr-icon">${getIconSvg(fProj || p.biomeId === 'forest_reserve' ? 'forest_project' : 'parcel')}</span>
          <div>
            <div class="sr-name">${p.name} <span class="biome-pill" style="border-color:${p.bonusColor};color:${p.bonusColor}">${p.shortBadge}</span></div>
            <div class="sr-sub">${subText}</div>
          </div>
        </div>
        <div class="sr-actions">
          <button class="${canRebuild ? 'accent-btn' : 'secondary-btn'} compact-btn" data-action="forest" type="button" title="${canRebuild ? `${spec.weeks}주 소요 · 벌목한 그루터기 자리만 복원` : '벌목된 나무가 없습니다'}" ${canRebuild ? '' : 'disabled'}>${rebuildLabel}</button>
        </div>
      `;
      row.querySelector('[data-action="forest"]')?.addEventListener('click', () => {
        this.callbacks.onStartForestProject?.(p.px, p.pz, p);
        this.render();
      });
      manageList.appendChild(row);
    }
    manageSec.appendChild(manageList);
    this.contentEl.appendChild(manageSec);

    // 3. Adjacent Purchasable Parcels with Biome Bonus & Owned-Count Escalation Display
    const escMult = this.parcelSystem.getParcelEscalationMultiplier
      ? this.parcelSystem.getParcelEscalationMultiplier(ownedCount)
      : 1;
    const escLabel = `영토 ${ownedCount}/25 체증 적용${ownedCount > 1 ? ` (×${escMult.toFixed(2)})` : ''}`;
    const headSec = document.createElement('div');
    headSec.className = 'shop-section';
    headSec.innerHTML = `
      <div class="shop-sec-title miyo-sec-head">
        <span>인접 영토 구획 소유권 (보유 ${ownedCount} / 25 구획 · 각 200×200u)</span>
        <span class="miyo-anchor-note" title="보유 구획 수에 따라 14%/구획씩 소유권 가격이 체증됩니다.">${escLabel}</span>
      </div>
    `;
    const list = document.createElement('div');
    list.className = 'shop-list';

    for (const p of adjacent.slice(0, 6)) {
      const finalPrice = this.economy.getParcelDiscountedPrice
        ? this.economy.getParcelDiscountedPrice(p.price, this.economy.currentDay, 1)
        : p.price;
      const discTag = finalPrice < p.price ? ' <span class="disc-tag">-20% 박람회</span>' : '';
      const row = document.createElement('div');
      row.className = 'shop-row';
      row.innerHTML = `
        <div class="sr-info">
          <span class="sr-icon">${getIconSvg('parcel')}</span>
          <div>
            <div class="sr-name">${p.name} <span class="biome-pill" style="border-color:${p.bonusColor};color:${p.bonusColor}">${p.bonusLabel}</span>${discTag}</div>
            <div class="sr-sub">${p.biome} · ${p.bonusDesc}</div>
          </div>
        </div>
        <button class="accent-btn compact-btn" type="button" title="${escLabel}">해금 (${finalPrice}G)</button>
      `;
      row.querySelector('button').addEventListener('click', () => {
        if (this.economy.gold < finalPrice) {
          this.callbacks.onTransaction?.(`골드가 부족합니다 (필요: ${finalPrice} G)`, 'warn');
          return;
        }
        this.economy.gold -= finalPrice;
        this.parcelSystem.unlockParcel(p.px, p.pz);
        this.callbacks.onParcelUnlocked?.(p);
        this.render();
      });
      list.appendChild(row);
    }
    if (adjacent.length === 0) {
      list.innerHTML = `<div class="shop-empty">모든 25개 구획을 소유했습니다!</div>`;
    }
    headSec.appendChild(list);
    this.contentEl.appendChild(headSec);

    // Seed regeneration utility
    const seedSec = document.createElement('div');
    seedSec.className = 'shop-section';
    seedSec.innerHTML = `
      <div class="shop-sec-title">월드 시드 관리</div>
      <div class="shop-row">
        <div class="sr-info">
          <span class="sr-icon">${getIconSvg('seed_dice')}</span>
          <div>
            <div class="sr-name">새 제약 랜덤 시드로 시작</div>
            <div class="sr-sub">중앙 강변 평지 규약을 유지하며 새 지형을 생성합니다</div>
          </div>
        </div>
        <button class="secondary-btn compact-btn" id="btn-new-seed" type="button">새 시드 월드</button>
      </div>
    `;
    const seedBtn = seedSec.querySelector('#btn-new-seed');
    let seedArmed = false;
    let seedTimer = null;
    seedBtn.addEventListener('click', () => {
      if (!seedArmed) {
        seedArmed = true;
        seedBtn.textContent = '다시 클릭해 확인';
        seedBtn.classList.add('confirm-armed');
        if (seedTimer) clearTimeout(seedTimer);
        seedTimer = setTimeout(() => {
          seedArmed = false;
          seedBtn.textContent = '새 시드 월드';
          seedBtn.classList.remove('confirm-armed');
        }, 4000);
        return;
      }
      if (seedTimer) clearTimeout(seedTimer);
      this.close();
      this.callbacks.onNewSeedWorld?.();
    });
    this.contentEl.appendChild(seedSec);
  }

  _renderHelper() {
    const hs = this.callbacks.getHelperState?.();
    if (!hs) return;
    const roster = hs.roster || { count: 1, maxCount: 26, selectedId: hs.id || 'A', nextClone: null, list: [] };
    const ownedParcels = Array.isArray(hs.ownedParcels) ? hs.ownedParcels : [];

    // 0. Roster Switcher Strip + Clone Recruitment Bar (미요 A ~ 미요 Z)
    const recruitSec = document.createElement('div');
    recruitSec.className = 'shop-section miyo-recruit-section';
    const nextClone = roster.nextClone;
    const canRecruit = Boolean(
      nextClone && this.economy.gold >= nextClone.cost.gold && (hs.woodHave || 0) >= nextClone.cost.wood
    );
    const recruitBtnHtml = nextClone
      ? `<button class="accent-btn compact-btn" id="btn-miyo-recruit" type="button" ${canRecruit ? '' : 'title="골드 또는 목재 부족"'}>${nextClone.name} 복제 (${nextClone.cost.gold.toLocaleString()}G · 목재${nextClone.cost.wood})</button>`
      : `<span class="done-badge">26명 전원 영입 ✓</span>`;
    recruitSec.innerHTML = `
      <div class="shop-sec-title miyo-sec-head">
        <span>미요 복제 영입 · 로스터 (${roster.count} / ${roster.maxCount}명)</span>
        <span class="miyo-anchor-note">보유 목재 <strong>${hs.woodHave || 0}</strong></span>
      </div>
      <div class="miyo-recruit-bar">
        <div class="miyo-roster-pills" id="miyo-roster-pills"></div>
        ${recruitBtnHtml}
      </div>
    `;
    const pillsWrap = recruitSec.querySelector('#miyo-roster-pills');
    for (const c of roster.list || []) {
      const pill = document.createElement('button');
      pill.type = 'button';
      pill.className = `miyo-roster-pill ${c.id === hs.id ? 'active' : ''}`;
      pill.dataset.miyoSelect = c.id;
      pill.style.setProperty('--miyo-accent', c.accentColor);
      pill.innerHTML = `<span class="mrp-dot"></span><strong>${c.id}</strong><span class="mrp-mode">${c.joined ? c.modeShort : '대기'}</span>`;
      pill.title = `${c.name} · Lv.${c.level} · ${c.modeLabel}${c.assignedParcelName && c.assignedParcel ? ` (${c.assignedParcelName})` : ''}`;
      pill.addEventListener('click', () => {
        this.callbacks.onHelperSelect?.(c.id);
        this.render();
      });
      pillsWrap.appendChild(pill);
    }
    recruitSec.querySelector('#btn-miyo-recruit')?.addEventListener('click', () => {
      this.callbacks.onHelperRecruit?.();
      this.render();
    });
    this.contentEl.appendChild(recruitSec);

    // 1. Live stats & summon bar (or join prompt if still on standby)
    if (hs.joined === false) {
      const joinBanner = document.createElement('div');
      joinBanner.className = 'shop-highlight-bar';
      joinBanner.innerHTML = `
        <span>${hs.name || '미요'}는 대기 중입니다 (가이드 3단계 완료 시 자동 합류)</span>
        <button class="accent-btn compact-btn" id="btn-miyo-join" type="button" style="white-space:nowrap;flex-shrink:0">합류 (무료)</button>
      `;
      joinBanner.querySelector('#btn-miyo-join')?.addEventListener('click', () => {
        this.callbacks.onHelperJoin?.(hs.id);
        this.render();
      });
      this.contentEl.appendChild(joinBanner);
    }

    const statsSec = document.createElement('div');
    statsSec.className = 'shop-highlight-bar miyo-status-bar';
    const autoShipOn = hs.autoShip !== false;
    statsSec.innerHTML = `
      <span class="miyo-stat-summary">
        <strong style="color:${hs.accentColor || '#7eb2f5'}">${hs.name || '미요'}</strong> ·
        수확 <strong>${hs.stats.harvested}</strong> · 통발 <strong>${hs.stats.trapped}</strong> · 재파종 <strong>${hs.stats.replanted}</strong> · 채광 <strong>${hs.stats.mined}</strong> · 벌목 <strong>${hs.stats.chopped || 0}</strong> · 출하 <strong>${hs.stats.shipped}</strong>
      </span>
      <div class="miyo-status-btns">
        <button class="secondary-btn compact-btn ${autoShipOn ? 'toggle-on' : ''}" id="btn-miyo-autoship" type="button" title="본인이 수확한 작물·어획물 중 일퀘 외 초과분만 출하함에 투입 (목재·광물 보호)">${autoShipOn ? '자동출하 ON' : '자동출하 OFF'}</button>
        <button class="secondary-btn compact-btn" id="btn-miyo-summon" type="button">곁으로 부르기</button>
      </div>
    `;
    statsSec.querySelector('#btn-miyo-autoship')?.addEventListener('click', () => {
      this.callbacks.onHelperAutoShipToggle?.(!autoShipOn, hs.id);
      this.render();
    });
    statsSec.querySelector('#btn-miyo-summon')?.addEventListener('click', () => {
      this.callbacks.onHelperSummon?.(hs.id);
      this.render();
    });
    this.contentEl.appendChild(statsSec);

    // 1b. Global Auto-Replant Pause & Seed Reserve Protection Bar (shared across all Miyos)
    const rp = hs.replantSettings || { autoReplantPaused: false, seedReserveQty: 10 };
    const rpBar = document.createElement('div');
    rpBar.className = `miyo-replant-bar ${rp.autoReplantPaused ? 'is-paused' : ''}`;
    rpBar.innerHTML = `
      <div class="mrb-left">
        <button class="secondary-btn compact-btn ${rp.autoReplantPaused ? 'btn-sell-armed' : 'toggle-on'}" id="btn-miyo-replant-pause" type="button">
          ${rp.autoReplantPaused ? '자동 재파종 일시정지 중' : '자동 재파종 활성'}
        </button>
        <span class="mrb-hint">빈 밭(마지막 작물 기억) 씨앗 입고 시 자동 파종 · 가방 예비분 보호</span>
      </div>
      <div class="mrb-reserve-pills" role="group" aria-label="씨앗 예비분 보호">
        ${[0, 10, 20]
          .map(
            (n) =>
              `<button class="sell-qbtn ${rp.seedReserveQty === n ? 'accent active-reserve' : ''}" data-seed-reserve="${n}" type="button">예비 ${n}개</button>`
          )
          .join('')}
      </div>
    `;
    rpBar.querySelector('#btn-miyo-replant-pause')?.addEventListener('click', () => {
      this.callbacks.onHelperReplantPauseToggle?.(!rp.autoReplantPaused);
      this.render();
    });
    rpBar.querySelectorAll('[data-seed-reserve]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.callbacks.onHelperSeedReserveChange?.(Number(btn.dataset.seedReserve));
        this.render();
      });
    });
    this.contentEl.appendChild(rpBar);

    // 2. 4 Behavior Modes + Owned Parcel Assignment
    const modeSec = document.createElement('div');
    modeSec.className = 'shop-section';
    const anchorInfo = hs.anchor
      ? `담당 좌표: (${Math.round(hs.anchor.x)}, ${Math.round(hs.anchor.z)})${hs.assignedParcel ? ` · 구획(${hs.assignedParcel})` : ''}`
      : '지정 위치 없음 (전환 시 현재 위치로 지정)';
    modeSec.innerHTML = `
      <div class="shop-sec-title miyo-sec-head">
        <span>${hs.name || '미요'} 행동 모드 선택</span>
        <span class="miyo-anchor-note">${anchorInfo}</span>
      </div>
      <div class="miyo-mode-grid"></div>
    `;
    const modeGrid = modeSec.querySelector('.miyo-mode-grid');
    for (const m of MIYO_MODES) {
      const active = hs.mode === m.id;
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `miyo-mode-card ${active ? 'active' : ''}`;
      card.dataset.miyoMode = m.id;
      card.style.setProperty('--miyo-accent', m.color);
      card.innerHTML = `
        <div class="mmc-top">
          <strong>${m.label}</strong>
          ${active ? '<span class="mmc-badge">활성</span>' : ''}
        </div>
        <div class="mmc-desc">${m.desc}</div>
      `;
      card.addEventListener('click', () => {
        this.callbacks.onHelperModeChange?.(m.id, hs.id);
        this.render();
      });
      modeGrid.appendChild(card);
    }

    // Owned Parcel Assignment Controls (available immediately for quick dispatch)
    const assignRow = document.createElement('div');
    assignRow.className = 'miyo-pin-row miyo-assign-row';
    const parcelOpts = ownedParcels
      .map(
        (p) =>
          `<option value="${p.px},${p.pz}" ${hs.assignedParcel === p.key ? 'selected' : ''}>${p.name} [${p.shortBadge}]</option>`
      )
      .join('');
    assignRow.innerHTML = `
      <span>구획 전담 배치 (수면 시 자동 정산):</span>
      <div class="miyo-assign-controls">
        <select class="miyo-parcel-select" id="miyo-parcel-select">${parcelOpts}</select>
        <button class="accent-btn compact-btn" id="btn-miyo-assign-parcel" type="button">구획 배치</button>
        ${
          hs.mode === 'zone'
            ? `<button class="secondary-btn compact-btn" id="btn-miyo-set-anchor" type="button">현 위치 지정</button>`
            : ''
        }
      </div>
    `;
    assignRow.querySelector('#btn-miyo-assign-parcel')?.addEventListener('click', () => {
      const sel = assignRow.querySelector('#miyo-parcel-select');
      const val = sel?.value || '0,0';
      const [px, pz] = val.split(',').map(Number);
      this.callbacks.onHelperAssignParcel?.(hs.id, px, pz);
      this.render();
    });
    assignRow.querySelector('#btn-miyo-set-anchor')?.addEventListener('click', () => {
      this.callbacks.onHelperSetAnchor?.(hs.id);
      this.render();
    });
    modeSec.appendChild(assignRow);

    // Staff Manager Assignment Row (works on ALL owned parcels including (0,0)! Deploys 10->30 Mini-Miyos)
    const outposts = Array.isArray(hs.outposts) ? hs.outposts : [];
    const outpostByKey = new Map(outposts.map((o) => [o.key, o]));
    if (ownedParcels.length > 0 && this.callbacks.onHelperAssignStaff) {
      const staffRow = document.createElement('div');
      staffRow.className = 'miyo-pin-row miyo-staff-row';
      const staffOpts = ownedParcels
        .map((p) => {
          const op = outpostByKey.get(p.key);
          const opTag = op
            ? ` · 지부4탭${op.staffMiyoId ? `(현:${op.staffMiyoId})` : ''}`
            : p.isHub
              ? ' · 본 거점'
              : '';
          return `<option value="${p.px},${p.pz}" ${hs.mode === 'staff' && hs.assignedParcel === p.key ? 'selected' : ''}>${p.name} [${p.shortBadge}]${opTag}</option>`;
        })
        .join('');
      const primaryFollowWarn =
        hs.id === 'A' && (hs.mode === 'assist' || hs.mode === 'stroll')
          ? `<div class="miyo-staff-warn" style="color:#ffd27a;font-size:11px;margin-top:4px;">※ 미요 A를 지부 관리인으로 배치하면 동행 보조에서 해제됩니다.</div>`
          : '';
      const autoForestOn = Boolean(hs.autoForestRebuild);
      staffRow.innerHTML = `
        <div>
          <span>지부 관리인 배치 (구획 전체 200×200u · 작은 미요 ${hs.miniMiyoCapacity || 10}마리 통솔):</span>
          ${primaryFollowWarn}
        </div>
        <div class="miyo-assign-controls">
          <select class="miyo-parcel-select" id="miyo-staff-select">${staffOpts}</select>
          <button class="accent-btn compact-btn" id="btn-miyo-assign-staff" type="button">관리인 배치</button>
          <button class="secondary-btn compact-btn ${autoForestOn ? 'toggle-on' : ''}" id="btn-miyo-autoforest" type="button" title="벌목 나무가 쌓이고 골드가 충분하면 자동으로 숲 재건 시작">${autoForestOn ? '자동 숲재건 ON' : '자동 숲재건 OFF'}</button>
        </div>
      `;
      staffRow.querySelector('#btn-miyo-assign-staff')?.addEventListener('click', () => {
        const val = staffRow.querySelector('#miyo-staff-select')?.value || '';
        const [px, pz] = val.split(',').map(Number);
        if (Number.isFinite(px) && Number.isFinite(pz)) {
          this.callbacks.onHelperAssignStaff?.(hs.id, px, pz);
          this.render();
        }
      });
      staffRow.querySelector('#btn-miyo-autoforest')?.addEventListener('click', () => {
        this.callbacks.onHelperAutoForestToggle?.(!autoForestOn, hs.id);
        this.render();
      });
      modeSec.appendChild(staffRow);
    }

    // Mini-Miyo Squad Capacity Upgrade Strip (10 -> 20 -> 30 Mini-Miyos!) + Stroll Parade Toggle
    const miniCap = hs.miniMiyoCapacity || 10;
    const nextMini = hs.nextMiniUpgrade || null;
    const qStat = hs.miniQueueStatus || { pending: 0, activeBots: 0 };
    const strollMinisOn = Boolean(hs.strollMiniMiyosEnabled);
    const squadBar = document.createElement('div');
    squadBar.className = 'miyo-pin-row miyo-squad-bar';
    const canUpMini = Boolean(
      nextMini && this.economy.gold >= nextMini.costGold && (hs.woodHave || 0) >= nextMini.costWood
    );
    const miniBtnHtml = nextMini
      ? `<button class="accent-btn compact-btn" id="btn-miyo-mini-upgrade" type="button" ${canUpMini ? '' : 'title="골드 또는 목재 부족"'}>${nextMini.count}마리 증원 (${nextMini.costGold.toLocaleString()}G · 목재${nextMini.costWood})</button>`
      : `<span class="done-badge">최대 분대 30마리 ✓</span>`;
    squadBar.innerHTML = `
      <div class="msb-info">
        <strong>작은 미요 분대: ${miniCap} / 30마리</strong>
        <span class="mrb-hint">출동 ${qStat.activeBots} · 대기 작업 ${qStat.pending} · 저녁~밤에는 큰 미요가 벤치·가로등·잔교에서 휴식</span>
      </div>
      <div class="miyo-assign-controls">
        <button class="secondary-btn compact-btn ${strollMinisOn ? 'toggle-on' : ''}" id="btn-miyo-stroll-minis" type="button" title="산책 동행 모드일 때 작은 미요도 작업 없이 함께 따라다닙니다">${strollMinisOn ? '산책 작은미요 ON' : '산책 작은미요 OFF'}</button>
        ${miniBtnHtml}
      </div>
    `;
    squadBar.querySelector('#btn-miyo-stroll-minis')?.addEventListener('click', () => {
      this.callbacks.onHelperStrollMinisToggle?.(!strollMinisOn);
      this.render();
    });
    squadBar.querySelector('#btn-miyo-mini-upgrade')?.addEventListener('click', () => {
      this.callbacks.onHelperUpgradeMiniMiyo?.(hs.id);
      this.render();
    });
    modeSec.appendChild(squadBar);
    this.contentEl.appendChild(modeSec);

    // 3. 3-Tier Helper Level Upgrades (per Miyo; A keeps base price, B~Z escalate +30% per clone index)
    const cloneIdx = getMiyoCloneIndex(hs.id);
    const cloneNote = cloneIdx > 0 ? ` · 복제체 체증 +${cloneIdx * 30}%` : '';
    const upSec = document.createElement('div');
    upSec.className = 'shop-section';
    upSec.innerHTML = `<div class="shop-sec-title">${hs.name || '미요'} 레벨 업그레이드 (현재 Lv.${hs.level} / 3${cloneNote})</div>`;
    const upList = document.createElement('div');
    upList.className = 'shop-list';

    for (const u of MIYO_UPGRADES) {
      const unlocked = hs.level >= u.level;
      const isNext = hs.level + 1 === u.level;
      const upCost = getMiyoUpgradeCost(hs.id, u.level);
      const cloneTag =
        cloneIdx > 0 && u.level > 1 ? ` <span class="decor-effect-pill">복제체 +${cloneIdx * 30}%</span>` : '';
      const row = document.createElement('div');
      row.className = `shop-row ${unlocked ? 'featured-row decor-owned-row' : isNext ? '' : 'locked-row'}`;
      row.innerHTML = `
        <div class="sr-info">
          <span class="sr-icon">${getIconSvg(u.level === 3 ? 'pickaxe' : u.level === 2 ? 'wheat_seed' : 'wheat')}</span>
          <div>
            <div class="sr-name">${u.name} <span class="decor-effect-pill">보조 ${u.assistRadius}u / 전담 ${u.zoneRadius}u</span>${cloneTag}</div>
            <div class="sr-sub">${u.perk}</div>
          </div>
        </div>
        ${
          unlocked
            ? `<span class="done-badge">해금 ✓</span>`
            : isNext
              ? `<button class="accent-btn compact-btn" type="button" data-upgrade-lv="${u.level}">강화 (${upCost.toLocaleString()}G)</button>`
              : `<span class="lock-tag">Lv.${u.level - 1} 필요</span>`
        }
      `;
      if (isNext) {
        row.querySelector('button')?.addEventListener('click', () => {
          this.callbacks.onHelperUpgrade?.(hs.id);
          this.render();
        });
      }
      upList.appendChild(row);
    }
    upSec.appendChild(upList);
    this.contentEl.appendChild(upSec);

    // 4. Full Roster Overview List (compact summary when 2+ clones exist, or always visible)
    const rosterSec = document.createElement('div');
    rosterSec.className = 'shop-section';
    rosterSec.innerHTML = `<div class="shop-sec-title">전체 미요 배치 현황 (${roster.count}명)</div>`;
    const rosterList = document.createElement('div');
    rosterList.className = 'miyo-roster-table';
    for (const c of roster.list || []) {
      const rRow = document.createElement('div');
      rRow.className = `miyo-roster-row ${c.id === hs.id ? 'active' : ''}`;
      rRow.style.setProperty('--miyo-accent', c.accentColor);
      const locText =
        c.mode === 'zone' || c.mode === 'staff'
          ? `${c.assignedParcelName}${c.isFarCulled ? ' · 원격' : ''}`
          : '플레이어 동행';
      rRow.innerHTML = `
        <span class="mr-name"><span class="mrp-dot"></span><strong>${c.name}</strong> <span class="sr-have">Lv.${c.level}</span></span>
        <span class="mr-mode-tag">${c.joined ? c.modeLabel : '대기'}</span>
        <span class="mr-loc">${locText}</span>
        <span class="mr-acts">
          <button class="secondary-btn compact-btn" type="button" data-act="sel">선택</button>
          <button class="secondary-btn compact-btn" type="button" data-act="call">부르기</button>
        </span>
      `;
      rRow.querySelector('[data-act="sel"]')?.addEventListener('click', () => {
        this.callbacks.onHelperSelect?.(c.id);
        this.render();
      });
      rRow.querySelector('[data-act="call"]')?.addEventListener('click', () => {
        this.callbacks.onHelperSummon?.(c.id);
        this.render();
      });
      rosterList.appendChild(rRow);
    }
    rosterSec.appendChild(rosterList);
    this.contentEl.appendChild(rosterSec);
  }

  _renderBagView() {
    const inv = this.economy.inventory || {};
    const queue = this.economy.shippingQueue || {};
    const reserve = this.economy.getActiveQuestReserveMap ? this.economy.getActiveQuestReserveMap() : {};
    const ship = this.economy.getShippingSummary();

    const banner = document.createElement('div');
    banner.className = 'shop-highlight-bar bag-summary-bar';
    banner.innerHTML = `
      <span><strong>보유 가방 · 수확물 & 자재 잔량</strong> · 출하 대기 <strong>${ship.totalCount}개</strong> (${ship.estGold.toLocaleString()}G 예정)</span>
      <button class="secondary-btn compact-btn" id="btn-bag-back" type="button">← 돌아가기</button>
    `;
    banner.querySelector('#btn-bag-back')?.addEventListener('click', () => {
      this.showBagView = false;
      this.render();
    });
    this.contentEl.appendChild(banner);

    const groups = [
      {
        title: '작물 · 어획물 (수확물)',
        ids: ['wheat', 'pumpkin', 'apple', 'river_fish', 'silver_trout'],
      },
      {
        title: '목재 · 광물 (건축·복제 자재)',
        ids: ['wood', 'stone', 'iron_ore', 'crystal'],
      },
      {
        title: '씨앗 · 묘목 · 설비 · 인테리어',
        ids: [
          'wheat_seed',
          'pumpkin_seed',
          'apple_sapling',
          'stone_path',
          'wooden_pier',
          'fish_trap',
          'shipping_bin',
          'fence',
          'street_lamp',
          'warp_obelisk',
          ...INTERIOR_ITEM_IDS,
        ],
      },
    ];

    for (const grp of groups) {
      const sec = document.createElement('div');
      sec.className = 'shop-section bag-section';
      sec.innerHTML = `<div class="shop-sec-title">${grp.title}</div><div class="bag-grid"></div>`;
      const grid = sec.querySelector('.bag-grid');
      for (const id of grp.ids) {
        const def = ITEMS[id];
        if (!def) continue;
        const have = inv[id] || 0;
        const inBin = queue[id] || 0;
        const qNeed = reserve[id] || 0;
        const card = document.createElement('div');
        card.className = `bag-chip ${have === 0 && inBin === 0 ? 'empty' : ''}`;
        const subParts = [];
        if (inBin > 0) subParts.push(`출하 ${inBin}`);
        if (qNeed > 0) subParts.push(`의뢰 ${qNeed}`);
        card.innerHTML = `
          <span class="bag-icon">${getIconSvg(id)}</span>
          <div class="bag-meta">
            <div class="bag-name">${def.short || def.name}</div>
            ${subParts.length > 0 ? `<div class="bag-sub">${subParts.join(' · ')}</div>` : ''}
          </div>
          <strong class="bag-qty">${have}</strong>
        `;
        grid.appendChild(card);
      }
      this.contentEl.appendChild(sec);
    }
  }
}
