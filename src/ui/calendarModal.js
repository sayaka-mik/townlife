import {
  SEASONS,
  SEASON_EVENT_LIST,
  WEEKS_PER_SEASON,
  getCalendarInfo,
} from '../gameplay/calendar.js';

/**
 * 4-Season x 4-Week Annual Calendar & Festival Schedule Modal.
 * Opened by clicking the top-center calendar HUD chip.
 */
export class CalendarModal {
  constructor(getCurrentDay, callbacks = {}) {
    this.getCurrentDay = getCurrentDay;
    this.callbacks = callbacks;
    this.isOpen = false;

    this.backdrop = document.getElementById('calendar-modal');
    this.titleEl = document.getElementById('cal-modal-title');
    this.eyebrowEl = document.getElementById('cal-modal-eyebrow');
    this.bodyEl = document.getElementById('cal-modal-body');
    this.closeBtn = document.getElementById('cal-close-btn');

    if (this.closeBtn) {
      this.closeBtn.addEventListener('click', () => this.close());
    }
    if (this.backdrop) {
      this.backdrop.addEventListener('click', (e) => {
        if (e.target === this.backdrop) this.close();
      });
    }
  }

  open() {
    if (!this.backdrop) return;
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

  toggle() {
    if (this.isOpen) this.close();
    else this.open();
  }

  render() {
    const day = typeof this.getCurrentDay === 'function' ? this.getCurrentDay() : 1;
    const info = getCalendarInfo(day);

    if (this.eyebrowEl) {
      this.eyebrowEl.textContent = `4계절 × 4주 · 연간 16주 일정표 (${info.year}년차)`;
    }
    if (this.titleEl) {
      this.titleEl.textContent = `${info.season.icon} ${info.fullLabel}`;
    }
    if (!this.bodyEl) return;

    const statusHtml = info.activeEvent
      ? `
        <div class="cal-status-banner is-active" style="border-color:${info.activeEvent.accent}">
          <div class="cal-sb-head">
            <span class="cal-sb-badge" style="background:${info.activeEvent.accent}22;color:${info.activeEvent.accent};border-color:${info.activeEvent.accent}88">
              ${info.activeEvent.icon} 행사 진행 중
            </span>
            <strong>${info.activeEvent.name}</strong>
          </div>
          <div class="cal-sb-desc">${info.activeEvent.summary}</div>
        </div>
      `
      : info.frostWarning
        ? `
          <div class="cal-status-banner is-frost">
            <div class="cal-sb-head">
              <span class="cal-sb-badge frost">❄ 혹한기 예고</span>
              <strong>겨울 W3~W4 대비 (D-${info.frostWarning.weeksUntil}주)</strong>
            </div>
            <div class="cal-sb-desc">${info.frostWarning.text}</div>
          </div>
        `
        : info.nextEventInfo
          ? `
            <div class="cal-status-banner">
              <div class="cal-sb-head">
                <span class="cal-sb-badge" style="border-color:${info.nextEventInfo.event.accent}88;color:${info.nextEventInfo.event.accent}">
                  다음 행사 ${info.nextEventInfo.dLabel}
                </span>
                <strong>${info.nextEventInfo.event.icon} ${info.nextEventInfo.event.name} (${info.nextEventInfo.event.seasonId === 'spring' ? '봄' : info.nextEventInfo.event.seasonId === 'summer' ? '여름' : info.nextEventInfo.event.seasonId === 'autumn' ? '가을' : '겨울'} W${info.nextEventInfo.event.weeks[0]})</strong>
              </div>
              <div class="cal-sb-desc">${info.nextEventInfo.event.summary}</div>
            </div>
          `
          : '';

    const seasonGridHtml = SEASONS.map((s) => {
      const weeksHtml = [];
      for (let w = 1; w <= WEEKS_PER_SEASON; w++) {
        const isCurrent = s.index === info.seasonIndex && w === info.weekOfSeason;
        const ev = SEASON_EVENT_LIST.find((e) => e.seasonIndex === s.index && e.weeks.includes(w));
        const isFrostPrep = s.index === 2 && w >= 3;
        const cls = [
          'cal-week-cell',
          isCurrent ? 'is-current' : '',
          ev ? 'has-event' : '',
          isFrostPrep ? 'is-frost-prep' : '',
        ]
          .filter(Boolean)
          .join(' ');
        weeksHtml.push(`
          <div class="${cls}" ${ev ? `style="--ev-accent:${ev.accent}"` : ''}>
            <div class="cw-top">
              <span class="cw-num">W${w}</span>
              ${isCurrent ? '<span class="cw-now">현재</span>' : ''}
            </div>
            ${
              ev
                ? `<div class="cw-ev" style="color:${ev.accent}">${ev.icon} ${ev.shortName}</div>`
                : isFrostPrep
                  ? `<div class="cw-prep">❄ 예고</div>`
                  : `<div class="cw-norm">평온</div>`
            }
          </div>
        `);
      }

      return `
        <div class="cal-season-col season-${s.id} ${s.index === info.seasonIndex ? 'is-current-season' : ''}">
          <div class="cal-season-head" style="color:${s.accent}">
            <span>${s.icon} ${s.name}</span>
            <span class="cal-season-sub">W1~W4</span>
          </div>
          <div class="cal-weeks-row">${weeksHtml.join('')}</div>
        </div>
      `;
    }).join('');

    const eventCardsHtml = SEASON_EVENT_LIST.map((ev) => {
      const s = SEASONS[ev.seasonIndex];
      const wLabel = ev.weeks.length > 1 ? `W${ev.weeks[0]}~W${ev.weeks[ev.weeks.length - 1]}` : `W${ev.weeks[0]}`;
      const isNow = info.activeEvent?.id === ev.id;
      return `
        <div class="cal-ev-card ${isNow ? 'is-now' : ''}" style="border-color:${isNow ? ev.accent : 'rgba(255,255,255,0.1)'}">
          <div class="cal-ev-top">
            <span class="cal-ev-title" style="color:${ev.accent}">${ev.icon} ${ev.name}</span>
            <span class="cal-ev-when">${s.name} ${wLabel} · ${ev.badgeLabel}</span>
          </div>
          <div class="cal-ev-desc">${ev.summary}</div>
          <div class="cal-ev-tip">※ ${ev.tip}</div>
        </div>
      `;
    }).join('');

    this.bodyEl.innerHTML = `
      ${statusHtml}
      <div class="cal-seasons-grid">${seasonGridHtml}</div>
      <div class="cal-sec-title">4대 정기 행사 안내</div>
      <div class="cal-events-grid">${eventCardsHtml}</div>
    `;
  }
}
