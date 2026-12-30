import * as THREE from 'three';

/**
 * Third-person camera with clean Pointer Lock (PC), Drag-rotate / Pinch-zoom / Short-tap separation (Mobile & Desktop),
 * independent PC/Touch axis inversion, smooth zoom interpolation, terrain clearance, and subtle tool shake.
 */
export class AdventureCamera {
  constructor(camera, domElement, terrain) {
    this.camera = camera;
    this.domElement = domElement;
    this.terrain = terrain;

    this.yaw = 0.25;
    this.pitch = 0.36;
    this.distance = 8.4;
    this.targetDistance = 8.4;
    this.minDistance = 4.6;
    this.maxDistance = 18.0;
    this.sensitivity = 0.0023;
    this.touchSensitivity = 0.0054;
    this.dragDeadzonePx = 10;
    this.tapMaxMs = 220;

    this.isLocked = false;
    this.touchMode = false;
    this.modalOpen = false;
    this.shakeTrauma = 0;
    this.shakePhase = 0;
    this._justLockedAt = 0;

    this.mouseInvertX = false;
    this.mouseInvertY = false;
    this.touchInvertX = false;
    this.touchInvertY = false;

    this.activePointers = new Map();
    this.lastPinchDist = null;
    this._wasPinching = false;
    this.hoverNDC = null; // { x, y } when desktop mouse moves over canvas while unlocked

    this.currentLookAt = new THREE.Vector3();
    this.currentPos = new THREE.Vector3();
    this.renderOrigin = new THREE.Vector3();
    this._desiredLookAt = new THREE.Vector3();
    this._desiredPos = new THREE.Vector3();
    this._fwdTmp = new THREE.Vector3();
    this._rightTmp = new THREE.Vector3();
    this.initialized = false;

    this.onLockChange = null;
    this.onCanvasTap = null; // (clientX, clientY, pointerType) — short mobile tap on canvas
    this.onDesktopClick = null; // (clientX, clientY) — short desktop unlocked click on canvas
    this._bindEvents();
  }

  _updateHoverNDC(clientX, clientY) {
    const rect = this.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = ((clientX - rect.left) / rect.width) * 2 - 1;
    const y = -(((clientY - rect.top) / rect.height) * 2 - 1);
    this.hoverNDC = { x, y };
  }

  resetPointers() {
    this.activePointers.clear();
    this.lastPinchDist = null;
    this._wasPinching = false;
  }

  _bindEvents() {
    this.domElement.addEventListener('contextmenu', (e) => {
      e.preventDefault();
    });

    document.addEventListener('pointerlockchange', () => {
      const nowLocked = document.pointerLockElement === this.domElement;
      if (nowLocked && !this.isLocked) {
        this._justLockedAt = performance.now();
        this.hoverNDC = null;
      }
      this.isLocked = nowLocked;
      this.resetPointers();
      if (this.onLockChange) this.onLockChange(this.isLocked);
    });

    document.addEventListener('mousemove', (e) => {
      if (this.modalOpen) return;
      if (this.isLocked) {
        const sx = this.mouseInvertX ? 1 : -1;
        const sy = this.mouseInvertY ? -1 : 1;
        this.yaw += e.movementX * this.sensitivity * sx;
        this.pitch += e.movementY * this.sensitivity * sy;
        this.pitch = Math.max(-0.12, Math.min(1.22, this.pitch));
      } else if (!this.touchMode && e.target === this.domElement) {
        this._updateHoverNDC(e.clientX, e.clientY);
      }
    });

    this.domElement.addEventListener('pointerleave', () => {
      if (!this.isLocked) this.hoverNDC = null;
    });

    this.domElement.addEventListener('pointerdown', (e) => {
      if (this.modalOpen || e.target !== this.domElement) return;
      // Ignore locked mouse button presses here (handled directly by main.js)
      if (this.isLocked) return;

      const isMouse = e.pointerType === 'mouse';
      // Optional middle-click toggles pointer lock on PC for FPS-style mouse look users
      if (isMouse && e.button === 1 && !this.touchMode) {
        e.preventDefault();
        this.requestLock();
        return;
      }
      if (isMouse && e.button !== 0 && e.button !== 2) return;
      if (isMouse && !this.touchMode) {
        this._updateHoverNDC(e.clientX, e.clientY);
      }

      const entry = {
        x: e.clientX,
        y: e.clientY,
        startX: e.clientX,
        startY: e.clientY,
        startTime: performance.now(),
        button: e.button,
        maxMoved: 0,
        dragging: false,
        pointerType: e.pointerType || 'touch',
      };
      this.activePointers.set(e.pointerId, entry);

      if (this.domElement.setPointerCapture) {
        try {
          this.domElement.setPointerCapture(e.pointerId);
        } catch {
          // Ignore synthetic pointer
        }
      }

      if (this.activePointers.size >= 2) {
        this._wasPinching = true;
        this.lastPinchDist = this._getPinchDistance();
      } else if (this.activePointers.size === 1) {
        this.lastPinchDist = null;
        this._wasPinching = false;
      }
    });

    this.domElement.addEventListener('pointermove', (e) => {
      if (this.modalOpen || this.isLocked || !this.activePointers.has(e.pointerId)) return;
      const p = this.activePointers.get(e.pointerId);
      const dx = e.clientX - p.x;
      const dy = e.clientY - p.y;
      p.x = e.clientX;
      p.y = e.clientY;
      const totalDist = Math.hypot(e.clientX - p.startX, e.clientY - p.startY);
      if (totalDist > p.maxMoved) p.maxMoved = totalDist;

      if (this.activePointers.size >= 2) {
        this._wasPinching = true;
        const dist = this._getPinchDistance();
        if (this.lastPinchDist !== null && dist > 0) {
          const diff = this.lastPinchDist - dist;
          this.zoomBy(diff * 0.032);
        }
        this.lastPinchDist = dist;
        return;
      }

      // Single pointer drag (prevent camera jerk right after lifting 1 finger from pinch!)
      if (this.activePointers.size === 1 && !this._wasPinching) {
        if (!p.dragging && p.maxMoved >= this.dragDeadzonePx) {
          p.dragging = true;
        }
        if (p.dragging) {
          const isMouse = p.pointerType === 'mouse';
          const sens = isMouse ? this.sensitivity * 1.45 : this.touchSensitivity;
          const invX = isMouse ? this.mouseInvertX : this.touchInvertX;
          const invY = isMouse ? this.mouseInvertY : this.touchInvertY;
          const sx = invX ? 1 : -1;
          const sy = invY ? -1 : 1;
          this.yaw += dx * sens * sx;
          this.pitch += dy * sens * 0.85 * sy;
          this.pitch = Math.max(-0.12, Math.min(1.22, this.pitch));
        }
      }
    });

    const releasePointer = (e) => {
      if (!this.activePointers.has(e.pointerId)) return;
      const p = this.activePointers.get(e.pointerId);
      const finalDist = Math.hypot(e.clientX - p.startX, e.clientY - p.startY);
      if (finalDist > p.maxMoved) p.maxMoved = finalDist;
      const duration = performance.now() - p.startTime;
      this.activePointers.delete(e.pointerId);

      if (this.activePointers.size >= 2) {
        this.lastPinchDist = this._getPinchDistance();
        return;
      }
      if (this.activePointers.size === 1) {
        this.lastPinchDist = null;
        return;
      }

      // All pointers released!
      const wasPinch = this._wasPinching;
      this._wasPinching = false;
      this.lastPinchDist = null;

      if (
        !wasPinch &&
        !this.modalOpen &&
        !this.isLocked &&
        !p.dragging &&
        p.maxMoved < this.dragDeadzonePx &&
        duration <= this.tapMaxMs
      ) {
        if (p.pointerType === 'mouse' && !this.touchMode) {
          if (p.button === 0) {
            this._updateHoverNDC(e.clientX, e.clientY);
            this.onDesktopClick?.(e.clientX, e.clientY);
          }
        } else {
          this.onCanvasTap?.(e.clientX, e.clientY, p.pointerType);
        }
      }
    };

    const cancelPointer = (e) => {
      if (!this.activePointers.has(e.pointerId)) return;
      this.activePointers.delete(e.pointerId);
      if (this.activePointers.size < 2) this.lastPinchDist = null;
      if (this.activePointers.size === 0) this._wasPinching = false;
    };

    this.domElement.addEventListener('auxclick', (e) => {
      if (e.button === 1) e.preventDefault();
    });

    this.domElement.addEventListener('pointerup', releasePointer);
    this.domElement.addEventListener('pointercancel', cancelPointer);
    window.addEventListener('blur', () => this.resetPointers());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.resetPointers();
    });

    window.addEventListener(
      'wheel',
      (e) => {
        if (this.modalOpen) return;
        const t = e.target;
        if (t && t instanceof Element && t.closest('.modal-backdrop, .camera-settings-popover, .map-obelisk-list, .npc-shop-scroll')) {
          return;
        }
        const delta = Math.abs(e.deltaY) > 0 ? Math.sign(e.deltaY) * Math.min(1.8, Math.max(0.55, Math.abs(e.deltaY) / 90)) : 0;
        if (delta !== 0) this.zoomBy(delta);
      },
      { passive: true }
    );
  }

  wasJustLocked(windowMs = 220) {
    return performance.now() - this._justLockedAt < windowMs;
  }

  _getPinchDistance() {
    const pts = [...this.activePointers.values()];
    if (pts.length < 2) return 0;
    return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
  }

  setTouchMode(enabled) {
    this.touchMode = Boolean(enabled);
    this.resetPointers();
    if (this.touchMode) {
      this.hoverNDC = null;
      this.unlockPointer();
    }
  }

  getInvertSettings() {
    return {
      mouseInvertX: this.mouseInvertX,
      mouseInvertY: this.mouseInvertY,
      touchInvertX: this.touchInvertX,
      touchInvertY: this.touchInvertY,
    };
  }

  applyInvertSettings(cfg) {
    if (!cfg) return;
    if (typeof cfg.mouseInvertX === 'boolean') this.mouseInvertX = cfg.mouseInvertX;
    if (typeof cfg.mouseInvertY === 'boolean') this.mouseInvertY = cfg.mouseInvertY;
    if (typeof cfg.touchInvertX === 'boolean') this.touchInvertX = cfg.touchInvertX;
    if (typeof cfg.touchInvertY === 'boolean') this.touchInvertY = cfg.touchInvertY;
  }

  zoomBy(delta) {
    this.targetDistance = Math.max(
      this.minDistance,
      Math.min(this.maxDistance, this.targetDistance + delta)
    );
    return this.targetDistance;
  }

  requestLock() {
    if (this.touchMode || this.modalOpen) return;
    if (this.domElement.requestPointerLock) {
      try {
        const res = this.domElement.requestPointerLock();
        if (res && typeof res.catch === 'function') res.catch(() => {});
      } catch {
        // Ignore browser rejection
      }
    }
  }

  unlockPointer() {
    if (document.pointerLockElement && document.exitPointerLock) {
      document.exitPointerLock();
    }
  }

  setModalOpen(open) {
    this.modalOpen = open;
    this.resetPointers();
    if (open) {
      this.hoverNDC = null;
      this.unlockPointer();
    }
  }

  addShake(amount) {
    this.shakeTrauma = Math.min(0.65, this.shakeTrauma + amount);
  }

  setRenderOrigin(ox, oz) {
    this.renderOrigin.set(ox, 0, oz);
  }

  getForwardXZ(out = this._fwdTmp) {
    return out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)).normalize();
  }

  getRightXZ(out = this._rightTmp) {
    return out.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw)).normalize();
  }

  update(dt, targetPos) {
    const zoomLerp = 1 - Math.exp(-16 * dt);
    this.distance += (this.targetDistance - this.distance) * zoomLerp;

    const focusY = targetPos.y + 1.45;
    const desiredLookAt = this._desiredLookAt.set(targetPos.x, focusY, targetPos.z);

    const horizDist = Math.cos(this.pitch) * this.distance;
    const vertOffset = Math.sin(this.pitch) * this.distance;

    const desiredPos = this._desiredPos.set(
      targetPos.x + Math.sin(this.yaw) * horizDist,
      focusY + vertOffset,
      targetPos.z + Math.cos(this.yaw) * horizDist
    );

    const groundY = this.terrain.getHeight(desiredPos.x, desiredPos.z);
    if (desiredPos.y < groundY + 0.9) {
      desiredPos.y = groundY + 0.9;
    }

    if (!this.initialized) {
      this.currentPos.copy(desiredPos);
      this.currentLookAt.copy(desiredLookAt);
      this.initialized = true;
    } else {
      const followLerp = 1 - Math.exp(-14 * dt);
      this.currentPos.lerp(desiredPos, followLerp);
      this.currentLookAt.lerp(desiredLookAt, 1 - Math.exp(-18 * dt));
    }

    this.camera.position.set(
      this.currentPos.x - this.renderOrigin.x,
      this.currentPos.y,
      this.currentPos.z - this.renderOrigin.z
    );

    if (this.shakeTrauma > 0.001) {
      this.shakePhase += dt * 52;
      const mag = this.shakeTrauma * this.shakeTrauma * 0.25;
      this.camera.position.x += Math.sin(this.shakePhase * 1.7) * mag;
      this.camera.position.y += Math.cos(this.shakePhase * 2.3) * mag * 0.7;
      this.shakeTrauma = Math.max(0, this.shakeTrauma - dt * 3.2);
    }

    this.camera.lookAt(
      this.currentLookAt.x - this.renderOrigin.x,
      this.currentLookAt.y,
      this.currentLookAt.z - this.renderOrigin.z
    );
  }
}
