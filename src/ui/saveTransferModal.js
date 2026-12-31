import { summarizeSavePayload } from '../engine/saveSystem.js';

/**
 * Cross-Device Save Export / Import Modal (JSON file download/upload + TL1 save code copy/paste).
 */
export class SaveTransferModal {
  constructor(saveSystem, callbacks = {}) {
    this.saveSystem = saveSystem;
    this.callbacks = callbacks;
    this.isOpen = false;
    this._pendingImport = null;

    this.backdrop = document.getElementById('save-transfer-modal');
    this.closeBtn = document.getElementById('save-transfer-close-btn');
    this.currentSummaryEl = document.getElementById('st-current-summary');
    this.downloadJsonBtn = document.getElementById('st-download-json-btn');
    this.copyCodeBtn = document.getElementById('st-copy-code-btn');
    this.exportCodeBox = document.getElementById('st-export-code');

    this.uploadJsonBtn = document.getElementById('st-upload-json-btn');
    this.fileInput = document.getElementById('st-file-input');
    this.parseCodeBtn = document.getElementById('st-parse-code-btn');
    this.importInput = document.getElementById('st-import-input');
    this.previewBox = document.getElementById('st-import-preview');
    this.errorBox = document.getElementById('st-import-error');
    this.applyBtn = document.getElementById('st-apply-import-btn');

    this._bindEvents();
  }

  _bindEvents() {
    this.closeBtn?.addEventListener('click', () => this.close());
    this.backdrop?.addEventListener('click', (e) => {
      if (e.target === this.backdrop) this.close();
    });

    this.downloadJsonBtn?.addEventListener('click', () => this._handleDownloadJson());
    this.copyCodeBtn?.addEventListener('click', () => this._handleCopyCode());

    this.uploadJsonBtn?.addEventListener('click', () => {
      if (this.fileInput) {
        this.fileInput.value = '';
        this.fileInput.click();
      }
    });

    this.fileInput?.addEventListener('change', (e) => {
      const file = e.target?.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const text = String(reader.result || '');
        if (this.importInput) this.importInput.value = text.slice(0, 120000);
        this._validateAndPreview(text, `파일: ${file.name}`);
      };
      reader.onerror = () => {
        this._showError('선택한 파일을 읽지 못했습니다.');
      };
      reader.readAsText(file, 'utf-8');
    });

    this.parseCodeBtn?.addEventListener('click', () => {
      this._validateAndPreview(this.importInput?.value || '', '입력 텍스트');
    });

    this.importInput?.addEventListener('input', () => {
      // Reset previously verified payload when user edits the input
      if (this._pendingImport) {
        this._pendingImport = null;
        this._syncApplyButton();
      }
      this.errorBox?.classList.add('hidden');
    });

    this.applyBtn?.addEventListener('click', () => {
      if (!this._pendingImport) return;
      const ok = this.saveSystem.importPayload(this._pendingImport.data);
      if (!ok) {
        this._showError('브라우저 저장소(localStorage)에 세이브를 기록하지 못했습니다.');
        return;
      }
      this.callbacks.onImported?.(this._pendingImport.summary);
      window.location.reload();
    });
  }

  open() {
    this.callbacks.onBeforeExport?.();
    this._pendingImport = null;
    if (this.importInput) this.importInput.value = '';
    this.previewBox?.classList.add('hidden');
    this.errorBox?.classList.add('hidden');
    this._syncApplyButton();

    const payload = this.saveSystem.load();
    const summary = summarizeSavePayload(payload);
    if (this.currentSummaryEl) {
      this.currentSummaryEl.innerHTML = `
        <div class="st-sum-main">${summary.calendarLabel} · <strong>${summary.gold.toLocaleString()} G</strong></div>
        <div class="st-sum-sub">시드 #${summary.seed} · 영토 ${summary.ownedParcels}/25 · 개척 타일 ${summary.tileCount}칸 · 미요 ${summary.miyoCount}명${summary.outpostCount > 0 ? ` · 지부 ${summary.outpostCount}개` : ''}</div>
      `;
    }
    if (this.exportCodeBox) {
      this.exportCodeBox.value = this.saveSystem.encodeSaveCode(payload);
    }

    this.isOpen = true;
    this.backdrop?.classList.remove('hidden');
    this.callbacks.onOpenChange?.(true);
  }

  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    this._pendingImport = null;
    this.backdrop?.classList.add('hidden');
    this.callbacks.onOpenChange?.(false);
  }

  _handleDownloadJson() {
    this.callbacks.onBeforeExport?.();
    const payload = this.saveSystem.load();
    const jsonText = this.saveSystem.exportJsonText(payload);
    if (!jsonText) {
      this.callbacks.onToast?.('내보낼 세이브 데이터가 없습니다.', 'warn');
      return;
    }
    const s = summarizeSavePayload(payload);
    const filename = `townlife_save_Y${s.year}_${s.seasonId}W${s.weekOfSeason}_seed${s.seed}.json`;
    const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    this.callbacks.onToast?.(`세이브 JSON 다운로드 완료! (${filename})`, 'gold');
  }

  async _handleCopyCode() {
    this.callbacks.onBeforeExport?.();
    const payload = this.saveSystem.load();
    const code = this.saveSystem.encodeSaveCode(payload);
    if (!code) {
      this.callbacks.onToast?.('복사할 세이브 데이터가 없습니다.', 'warn');
      return;
    }
    if (this.exportCodeBox) {
      this.exportCodeBox.value = code;
    }
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(code);
        copied = true;
      }
    } catch {}
    if (!copied && this.exportCodeBox) {
      try {
        this.exportCodeBox.focus();
        this.exportCodeBox.select();
        copied = document.execCommand('copy');
      } catch {}
    }
    if (copied) {
      this.callbacks.onToast?.('세이브 코드가 클립보드에 복사되었습니다!', 'gain');
    } else {
      this.callbacks.onToast?.('아래 상자에서 세이브 코드를 직접 복사해 주세요.', 'warn');
    }
  }

  _validateAndPreview(rawText, sourceLabel = '') {
    const res = this.saveSystem.parseAndValidateImport(rawText);
    if (!res.ok) {
      this._pendingImport = null;
      this._showError(res.reason);
      this._syncApplyButton();
      return res;
    }
    this._pendingImport = res;
    this.errorBox?.classList.add('hidden');
    if (this.previewBox) {
      const s = res.summary;
      this.previewBox.innerHTML = `
        <div class="st-prev-title">✓ 검증 완료 (${sourceLabel})</div>
        <div class="st-prev-body">${s.line}</div>
      `;
      this.previewBox.classList.remove('hidden');
    }
    this._syncApplyButton();
    return res;
  }

  _showError(msg) {
    this.previewBox?.classList.add('hidden');
    if (this.errorBox) {
      this.errorBox.textContent = msg;
      this.errorBox.classList.remove('hidden');
    }
  }

  _syncApplyButton() {
    if (!this.applyBtn) return;
    const ready = Boolean(this._pendingImport);
    this.applyBtn.disabled = !ready;
    this.applyBtn.textContent = ready
      ? '확인: 이 세이브 적용 후 게임 재시작'
      : '검증 후 이 세이브 적용 · 재시작';
  }
}
