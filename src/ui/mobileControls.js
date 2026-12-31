/**
 * Mobile Landscape Touch Pad + Top-Right Quick Action Toolbar (cleanly adapted for TownLife).
 */
export class MobileControls {
  constructor(input, callbacks) {
    this.input = input;
    this.callbacks = callbacks || {};

    this.touchMode = false;
    this.topHudCollapsed = false;
    this.joystickPointerId = null;
    this.joystickOriginX = 0;
    this.joystickOriginY = 0;
    this.joystickMaxRadius = 48;

    this.joystickZone = document.getElementById('mobile-joystick-zone');
    this.joystickBase = document.getElementById('joystick-base');
    this.joystickKnob = document.getElementById('joystick-knob');

    this.useBtn = document.getElementById('btn-mobile-use');
    this.jumpBtn = document.getElementById('btn-mobile-jump');
    this.interactFloatBtn = document.getElementById('btn-interact-float');
    this.interactFloatLabel = document.getElementById('btn-interact-float-label');
    this.desktopInteractPrompt = document.getElementById('interact-prompt');

    this.mapBtn = document.getElementById('btn-map');
    this.guideBtn = document.getElementById('btn-guide');
    this.zoomInBtn = document.getElementById('btn-zoom-in');
    this.zoomOutBtn = document.getElementById('btn-zoom-out');
    this.fullscreenBtn = document.getElementById('btn-fullscreen');
    this.bgmBtn = document.getElementById('btn-bgm');
    this.camSettingsBtn = document.getElementById('btn-camera-settings');
    this.camPopover = document.getElementById('camera-settings-popover');
    this.camPopCloseBtn = document.getElementById('cam-pop-close');
    this.optMouseInvX = document.getElementById('opt-mouse-inv-x');
    this.optMouseInvY = document.getElementById('opt-mouse-inv-y');
    this.optTouchInvX = document.getElementById('opt-touch-inv-x');
    this.optTouchInvY = document.getElementById('opt-touch-inv-y');
    this.pointerLockToggleBtn = document.getElementById('btn-toggle-pointer-lock');
    this.openSaveTransferBtn = document.getElementById('btn-open-save-transfer');
    this.touchToggleBtn = document.getElementById('btn-touch-toggle');
    this.hudCollapseBtn = document.getElementById('btn-hud-collapse');
    this.hudExpandBtn = document.getElementById('btn-hud-expand');
    this.miniMapBtn = document.getElementById('btn-mini-map');

    this._bindJoystick();
    this._bindActionButtons();
    this._bindToolbarButtons();
    this._bindFullscreenSync();

    const prefersTouch = this._detectTouchEnvironment();
    this.setTouchMode(prefersTouch, false);
  }

  _detectTouchEnvironment() {
    const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    const hasTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    const compact = window.innerWidth <= 940;
    return Boolean(coarse || (hasTouch && compact) || compact);
  }

  setTouchMode(enabled, notify = true) {
    this.touchMode = Boolean(enabled);
    document.body.classList.toggle('touch-mode', this.touchMode);
    if (this.touchToggleBtn) {
      this.touchToggleBtn.classList.toggle('active', this.touchMode);
    }
    if (!this.touchMode) this.resetJoystick();
    if (notify) this.callbacks.onTouchModeChange?.(this.touchMode);
  }

  setTopHudCollapsed(collapsed) {
    this.topHudCollapsed = Boolean(collapsed);
    document.body.classList.toggle('top-hud-collapsed', this.topHudCollapsed);
    if (this.topHudCollapsed) this.closeCameraPopover();
  }

  resetJoystick() {
    this.joystickPointerId = null;
    this.input.analogX = 0;
    this.input.analogY = 0;
    if (this.joystickBase) {
      this.joystickBase.classList.remove('active');
      this.joystickBase.style.left = '';
      this.joystickBase.style.top = '';
    }
    if (this.joystickKnob) {
      this.joystickKnob.style.transform = 'translate(-50%, -50%)';
    }
  }

  _bindJoystick() {
    if (!this.joystickZone || !this.joystickBase || !this.joystickKnob) return;

    const updateFromClient = (clientX, clientY) => {
      const dx = clientX - this.joystickOriginX;
      const dy = clientY - this.joystickOriginY;
      const dist = Math.hypot(dx, dy);
      const maxR = this.joystickMaxRadius;
      const clamped = Math.min(dist, maxR);
      const angle = Math.atan2(dy, dx);
      const kx = Math.cos(angle) * clamped;
      const ky = Math.sin(angle) * clamped;
      this.joystickKnob.style.transform = `translate(calc(-50% + ${kx.toFixed(1)}px), calc(-50% + ${ky.toFixed(1)}px))`;

      const normMag = clamped / maxR;
      if (normMag < 0.12) {
        this.input.analogX = 0;
        this.input.analogY = 0;
      } else {
        const scaled = (normMag - 0.12) / 0.88;
        this.input.analogX = Math.cos(angle) * scaled;
        this.input.analogY = -Math.sin(angle) * scaled;
      }
    };

    this.joystickZone.addEventListener('pointerdown', (e) => {
      if (this.joystickPointerId !== null) return;
      e.preventDefault();
      e.stopPropagation();
      this.callbacks.onUserGesture?.();

      this.joystickPointerId = e.pointerId;
      const rect = this.joystickZone.getBoundingClientRect();
      const pad = 50;
      const relX = Math.max(pad, Math.min(rect.width - pad, e.clientX - rect.left));
      const relY = Math.max(pad, Math.min(rect.height - pad, e.clientY - rect.top));
      this.joystickOriginX = rect.left + relX;
      this.joystickOriginY = rect.top + relY;
      this.joystickBase.style.left = `${relX}px`;
      this.joystickBase.style.top = `${relY}px`;
      this.joystickBase.classList.add('active');
      try {
        this.joystickZone.setPointerCapture?.(e.pointerId);
      } catch {}
      updateFromClient(e.clientX, e.clientY);
    });

    this.joystickZone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.joystickPointerId) return;
      e.preventDefault();
      updateFromClient(e.clientX, e.clientY);
    });

    const endStick = (e) => {
      if (e.pointerId !== this.joystickPointerId) return;
      this.resetJoystick();
    };
    this.joystickZone.addEventListener('pointerup', endStick);
    this.joystickZone.addEventListener('pointercancel', endStick);
    window.addEventListener('blur', () => this.resetJoystick());
  }

  _bindActionButtons() {
    const bindPress = (el, fn) => {
      if (!el) return;
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.callbacks.onUserGesture?.();
        el.classList.add('pressed');
        fn?.();
      });
      const clear = (e) => {
        e?.stopPropagation?.();
        el.classList.remove('pressed');
      };
      el.addEventListener('pointerup', clear);
      el.addEventListener('pointercancel', clear);
      el.addEventListener('pointerleave', () => el.classList.remove('pressed'));
    };

    bindPress(this.useBtn, () => this.callbacks.onUseTool?.());
    bindPress(this.jumpBtn, () => this.callbacks.onJump?.());
    bindPress(this.interactFloatBtn, () => this.callbacks.onInteract?.());
    bindPress(this.desktopInteractPrompt, () => this.callbacks.onInteract?.());
  }

  _bindToolbarButtons() {
    const bindClick = (el, fn) => {
      if (!el) return;
      const stop = (e) => e.stopPropagation();
      el.addEventListener('pointerdown', stop);
      el.addEventListener('pointerup', stop);
      el.addEventListener('pointercancel', stop);
      el.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.callbacks.onUserGesture?.();
        fn?.();
      });
    };

    bindClick(this.mapBtn, () => this.callbacks.onOpenMap?.());
    bindClick(this.miniMapBtn, () => this.callbacks.onOpenMap?.());
    bindClick(this.guideBtn, () => this.callbacks.onOpenGuide?.());
    bindClick(this.zoomInBtn, () => this.callbacks.onZoom?.(-1.5));
    bindClick(this.zoomOutBtn, () => this.callbacks.onZoom?.(1.5));
    bindClick(this.fullscreenBtn, () => this.toggleFullscreen());
    bindClick(this.bgmBtn, () => this.callbacks.onToggleBgm?.());
    bindClick(this.camSettingsBtn, () => this.toggleCameraPopover());
    bindClick(this.camPopCloseBtn, () => this.closeCameraPopover());
    bindClick(this.touchToggleBtn, () => this.setTouchMode(!this.touchMode, true));
    bindClick(this.hudCollapseBtn, () => this.setTopHudCollapsed(true));
    bindClick(this.hudExpandBtn, () => this.setTopHudCollapsed(false));

    if (this.camPopover) {
      this.camPopover.addEventListener('pointerdown', (e) => e.stopPropagation());
    }

    const bindInvert = (checkbox, key) => {
      if (!checkbox) return;
      checkbox.addEventListener('change', () => {
        this.callbacks.onCameraInvertChange?.(key, checkbox.checked);
      });
    };
    bindInvert(this.optMouseInvX, 'mouseInvertX');
    bindInvert(this.optMouseInvY, 'mouseInvertY');
    bindInvert(this.optTouchInvX, 'touchInvertX');
    bindInvert(this.optTouchInvY, 'touchInvertY');
    bindClick(this.pointerLockToggleBtn, () => {
      this.closeCameraPopover();
      this.callbacks.onTogglePointerLock?.();
    });
    bindClick(this.openSaveTransferBtn, () => {
      this.closeCameraPopover();
      this.callbacks.onOpenSaveTransfer?.();
    });
  }

  syncCameraInvertSettings(cfg) {
    if (!cfg) return;
    if (this.optMouseInvX) this.optMouseInvX.checked = Boolean(cfg.mouseInvertX);
    if (this.optMouseInvY) this.optMouseInvY.checked = Boolean(cfg.mouseInvertY);
    if (this.optTouchInvX) this.optTouchInvX.checked = Boolean(cfg.touchInvertX);
    if (this.optTouchInvY) this.optTouchInvY.checked = Boolean(cfg.touchInvertY);
  }

  toggleCameraPopover() {
    if (!this.camPopover) return;
    const willOpen = this.camPopover.classList.contains('hidden');
    this.camPopover.classList.toggle('hidden', !willOpen);
    this.camSettingsBtn?.classList.toggle('active', willOpen);
    if (willOpen) this.callbacks.onCameraPopoverToggle?.(true);
  }

  closeCameraPopover() {
    this.camPopover?.classList.add('hidden');
    this.camSettingsBtn?.classList.remove('active');
  }

  _bindFullscreenSync() {
    const sync = () => {
      const active = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
      this.fullscreenBtn?.classList.toggle('active', active);
    };
    document.addEventListener('fullscreenchange', sync);
    document.addEventListener('webkitfullscreenchange', sync);
  }

  async toggleFullscreen() {
    try {
      const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
      if (!fsEl) {
        const req = document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen;
        if (req) await req.call(document.documentElement);
        // Auto-lock landscape orientation on mobile fullscreen!
        if (screen.orientation && typeof screen.orientation.lock === 'function') {
          try {
            await screen.orientation.lock('landscape');
          } catch {
            // Desktop or unsupported browser — safely ignore
          }
        }
      } else {
        const exit = document.exitFullscreen || document.webkitExitFullscreen;
        if (exit) await exit.call(document);
        if (screen.orientation && typeof screen.orientation.unlock === 'function') {
          try {
            screen.orientation.unlock();
          } catch {}
        }
      }
    } catch {}
  }

  syncBgmMuted(muted) {
    if (!this.bgmBtn) return;
    this.bgmBtn.classList.toggle('muted', muted);
    const icon = this.bgmBtn.querySelector('.util-icon');
    if (icon) icon.textContent = muted ? '✕' : '♪';
  }

  syncInteractPrompt(promptText) {
    if (!this.interactFloatBtn) return;
    if (!promptText) {
      this.interactFloatBtn.classList.add('hidden');
      return;
    }
    this.interactFloatBtn.classList.remove('hidden');
    if (this.interactFloatLabel) {
      this.interactFloatLabel.textContent = promptText.split('—')[0].trim();
    }
  }

  syncFishingMode(fishState) {
    if (!this.useBtn) return;
    const isBite = fishState?.state === 'bite';
    this.useBtn.classList.toggle('fishing-bite', isBite);
    const lbl = this.useBtn.querySelector('.m-btn-label');
    if (lbl) {
      lbl.textContent = isBite
        ? '당기기!'
        : fishState?.state === 'waiting'
          ? fishState.cancelArmed
            ? '다시 눌러 취소'
            : '대기 중'
          : '사용·배치';
    }
  }
}
