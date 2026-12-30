import { ITEMS } from '../config/constants.js';
import { getCalendarInfo } from '../gameplay/calendar.js';
import { getIconSvg } from './icons.js';

/**
 * Morning Sleep Settlement Receipt Modal.
 * Shows itemized shipping bin earnings (base + 1.5x featured bonus) and daily world growth summary.
 */
export class MorningReportModal {
  constructor(callbacks = {}) {
    this.callbacks = callbacks;
    this.isOpen = false;

    this.backdrop = document.getElementById('morning-report-modal');
    this.dayTitleEl = document.getElementById('mr-day-title');
    this.featuredEl = document.getElementById('mr-featured-badge');
    this.bodyEl = document.getElementById('mr-body');
    this.confirmBtn = document.getElementById('mr-confirm-btn');

    if (this.confirmBtn) {
      this.confirmBtn.addEventListener('click', () => this.close());
    }
    if (this.backdrop) {
      this.backdrop.addEventListener('click', (e) => {
        if (e.target === this.backdrop) this.close();
      });
    }
  }

  open(report) {
    if (!this.backdrop || !report) return;
    this.isOpen = true;
    this.render(report);
    this.backdrop.classList.remove('hidden');
    this.callbacks.onOpenChange?.(true);
  }

  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.backdrop?.classList.add('hidden');
    this.callbacks.onOpenChange?.(false);
  }

  render(report) {
    const {
      day = 1,
      settled = {},
      cropGrowth = {},
      forestProgress = null,
      miyoReports = [],
      wildlifeReport = null,
      regenOres = 0,
      recoveredFishingSpots = 0,
      questRefreshed = 0,
      nextFeaturedItemId = 'wheat',
      newGold = 0,
    } = report;

    const cal = getCalendarInfo(day);

    if (this.dayTitleEl) {
      this.dayTitleEl.textContent = `${cal.season.icon} ${cal.fullLabel} 아침 정산`;
    }

    const nextFeat = ITEMS[nextFeaturedItemId];
    if (this.featuredEl) {
      this.featuredEl.innerHTML = `오늘 1.5× 시세: <span class="inline-svg">${getIconSvg(nextFeaturedItemId)}</span> <strong>${nextFeat?.name || '황금 밀'}</strong>`;
    }

    if (!this.bodyEl) return;

    let seasonBannerHtml = '';
    if (cal.activeEvent) {
      seasonBannerHtml = `
        <div class="mr-season-banner is-active" style="border-color:${cal.activeEvent.accent}">
          <strong>${cal.activeEvent.icon} [${cal.activeEvent.name}] 진행 중!</strong>
          <span>${cal.activeEvent.summary}</span>
        </div>
      `;
    } else if (cal.frostWarning) {
      seasonBannerHtml = `
        <div class="mr-season-banner is-frost">
          <strong>❄ 혹한기 사전 예고 (D-${cal.frostWarning.weeksUntil}주)</strong>
          <span>${cal.frostWarning.text}</span>
        </div>
      `;
    } else if (cal.nextEventInfo && cal.nextEventInfo.weeksUntil <= 2) {
      seasonBannerHtml = `
        <div class="mr-season-banner is-upcoming" style="border-color:${cal.nextEventInfo.event.accent}">
          <strong>${cal.nextEventInfo.event.icon} 예고: ${cal.nextEventInfo.event.name} (${cal.nextEventInfo.dLabel})</strong>
          <span>${cal.nextEventInfo.event.summary}</span>
        </div>
      `;
    }

    const items = settled.items || [];

    let shippingHtml = '';
    if (items.length > 0) {
      const rowsHtml = items
        .map(
          (item) => `
          <div class="mr-row ${item.isFeatured || item.isEventBoost ? 'is-featured' : ''}">
            <div class="mr-item-name">
              <span class="mr-icon">${getIconSvg(item.id)}</span>
              <span>${item.name}</span>
              ${
                item.isEventBoost
                  ? `<span class="feat-tag ev-tag">${item.multSource || '행사'}</span>`
                  : item.isFeatured
                    ? '<span class="feat-tag">1.5×</span>'
                    : ''
              }
            </div>
            <div class="mr-qty">×${item.qty}</div>
            <div class="mr-base">${item.baseTotal.toLocaleString()} G</div>
            <div class="mr-bonus ${item.bonusTotal > 0 ? 'has-bonus' : ''}">
              ${item.bonusTotal > 0 ? `+${item.bonusTotal.toLocaleString()} G` : '—'}
            </div>
            <div class="mr-row-total">${item.total.toLocaleString()} G</div>
          </div>
        `
        )
        .join('');

      shippingHtml = `
        <div class="mr-section">
          <div class="mr-sec-title">출하함 정산 내역 (${settled.totalItems || 0}개)${
            settled.settledEvent ? ` · ${settled.settledEvent.shortName} 적용` : ''
          }</div>
          <div class="mr-table">
            <div class="mr-row mr-head">
              <div>품목</div>
              <div>수량</div>
              <div>기본 수익</div>
              <div>시세 보너스</div>
              <div>정산액</div>
            </div>
            ${rowsHtml}
          </div>
          <div class="mr-total-bar">
            <div class="mr-total-meta">
              <span>기본 합계 <strong>${(settled.totalBaseGold || 0).toLocaleString()} G</strong></span>
              ${
                (settled.totalBonusGold || 0) > 0
                  ? `<span class="mr-bonus-pill">시세·행사 보너스 +${settled.totalBonusGold.toLocaleString()} G</span>`
                  : ''
              }
              ${
                (settled.barnBonusGold || 0) > 0
                  ? `<span class="mr-bonus-pill mr-village-pill">구획 창고 +10% (+${settled.barnBonusGold.toLocaleString()} G)</span>`
                  : ''
              }
              ${
                (settled.villageBonusGold || 0) > 0
                  ? `<span class="mr-bonus-pill mr-village-pill">출하함 한정 꾸미기 +${Math.round((settled.villageShipPct || 0) * 100)}% (+${settled.villageBonusGold.toLocaleString()} G)</span>`
                  : ''
              }
              ${
                (settled.monumentBonusGold || 0) > 0
                  ? `<span class="mr-bonus-pill mr-village-pill">개척 기념비(${settled.monumentCount || 1}) +${Math.round((settled.monumentShipPct || 0) * 100)}% (+${settled.monumentBonusGold.toLocaleString()} G)</span>`
                  : ''
              }
            </div>
            <div class="mr-grand-total">+${(settled.totalGold || 0).toLocaleString()} G</div>
          </div>
        </div>
      `;
    } else {
      shippingHtml = `
        <div class="mr-empty-ship">
          <div class="mr-empty-title">전날 출하함에 담긴 품목이 없습니다</div>
          <div class="mr-empty-sub">밭·광맥 근처 출하함에 수확물을 넣으면 아침에 시세/행사 보너스와 함께 자동 정산됩니다.</div>
        </div>
      `;
    }

    const growthChips = [];
    if (cropGrowth.frozenByWinter) {
      growthChips.push(`<span class="mr-chip chip-frost">❄ 혹한기: 노지 작물 신규 성장 정지 (광산 +1 · 광물 1.5×)</span>`);
    }
    if (wildlifeReport && wildlifeReport.summaryText) {
      const wlCls =
        wildlifeReport.status === 'raided'
          ? 'chip-wildlife-raid'
          : wildlifeReport.status === 'defended'
            ? 'chip-wildlife-safe'
            : '';
      const wlIcon =
        wildlifeReport.status === 'raided' ? '🦊 ' : wildlifeReport.status === 'defended' ? '🛡 ' : '🌙 ';
      growthChips.push(`<span class="mr-chip ${wlCls}">${wlIcon}${wildlifeReport.summaryText}</span>`);
    }
    if ((cropGrowth.ripenedWheat || 0) > 0) {
      growthChips.push(`<span class="mr-chip chip-crop">황금 밀 수확 가능 ${cropGrowth.ripenedWheat}칸</span>`);
    }
    if ((cropGrowth.spawnedPumpkins || 0) > 0) {
      growthChips.push(`<span class="mr-chip chip-pumpkin">호박 열매 결실 ${cropGrowth.spawnedPumpkins}개</span>`);
    }
    if ((cropGrowth.maturedPumpkins || 0) > 0) {
      growthChips.push(`<span class="mr-chip chip-crop">호박 덩굴 성숙 ${cropGrowth.maturedPumpkins}칸</span>`);
    }
    if ((cropGrowth.fruitingApples || 0) > 0) {
      growthChips.push(`<span class="mr-chip chip-apple">사과나무 열매 ${cropGrowth.fruitingApples}그루</span>`);
    }
    if ((cropGrowth.maturedApples || 0) > 0) {
      growthChips.push(`<span class="mr-chip chip-crop">사과나무 성장 ${cropGrowth.maturedApples}그루</span>`);
    }
    if ((cropGrowth.filledTraps || 0) > 0) {
      growthChips.push(`<span class="mr-chip chip-water">통발 어획 완료 ${cropGrowth.filledTraps}개</span>`);
    }
    if (forestProgress?.completed?.length > 0) {
      growthChips.push(`<span class="mr-chip chip-crop">숲 재건 완료 ${forestProgress.completed.length}곳 (목재 보너스!)</span>`);
    }
    if (forestProgress?.grown?.length > 0) {
      growthChips.push(`<span class="mr-chip chip-crop">숲 묘목 성장 ${forestProgress.grown.length}곳</span>`);
    }
    if (Array.isArray(miyoReports) && miyoReports.length > 0) {
      for (const mr of miyoReports.slice(0, 6)) {
        const parts = [];
        if (mr.harvested > 0) parts.push(`수확 ${mr.harvested}`);
        if (mr.trapped > 0) parts.push(`통발 ${mr.trapped}`);
        if (mr.replanted > 0) parts.push(`재파종 ${mr.replanted}`);
        if (mr.mined > 0) parts.push(`채광 ${mr.mined}`);
        if (mr.chopped > 0) parts.push(`벌목 ${mr.chopped}`);
        if (parts.length > 0) {
          growthChips.push(
            `<span class="mr-chip chip-crop" style="border-color:${mr.accentColor || '#7eb2f5'}">${mr.name} (${mr.parcelName}): ${parts.join(' · ')}</span>`
          );
        }
      }
    }
    if (regenOres > 0) {
      growthChips.push(`<span class="mr-chip chip-ore">고원 광맥 재생성 ${regenOres}곳</span>`);
    }
    if (recoveredFishingSpots > 0) {
      growthChips.push(`<span class="mr-chip chip-water">잔교 어장 회복 ${recoveredFishingSpots}곳</span>`);
    }
    if (questRefreshed > 0) {
      growthChips.push(`<span class="mr-chip chip-crop">새 일일 납품 의뢰 ${questRefreshed}건 갱신</span>`);
    }
    if (growthChips.length === 0) {
      growthChips.push(`<span class="mr-chip">새로운 아침이 시작되었습니다 · 오늘의 시세를 확인하세요!</span>`);
    }

    this.bodyEl.innerHTML = `
      ${seasonBannerHtml}
      ${shippingHtml}
      <div class="mr-section">
        <div class="mr-sec-title">간밤에 일어난 변화</div>
        <div class="mr-chip-grid">${growthChips.join('')}</div>
      </div>
      <div class="mr-balance-line">
        현재 보유 자금 <strong>${newGold.toLocaleString()} G</strong>
      </div>
    `;
  }
}
