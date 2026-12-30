import * as THREE from 'three';

/**
 * Third-person camera with Pointer Lock (PC), Touch drag & pinch-zoom (Mobile),
 * independent PC/Touch axis inversion, terrain clearance, and subtle tool feedback shake.
 */
export class AdventureCamera {
  constructor(camera, domElement, terrain) {
    this.camera = camera;
    this.domElement = domElement;
    this.terrain = terrain;

    this.yaw = 0.25;
    this.pitch = 0.36;
    this.distance = 8.4;
    this.minDistance = 4.6;
    this.maxDistance = 18.0;
    this.sensitivity = 0.0023;
    this.touchSensitivity = 0.0056;

    this.isLocked = false;
    this.touchMode = false;
    this.modalOpen = false;
    this.shakeTrauma = 0;
    this.shakePhase = 0;

    this.mouseInvertX = false;
    this.mouseInvertY = false;
    this.touchInvertX = false;
    this.touchInvertY = false;

    this.activePointers = new Map();
    this.lastPinchDist = null;

    this.currentLookAt = new THREE.Vector3();
    this.currentPos = new THREE.Vector3();
    this.renderOrigin = new THREE.Vector3();
    this._desiredLookAt = new THREE.Vector3();
    this._desiredPos = new THREE.Vector3();
    this._fwdTmp = new THREE.Vector3();
    this._rightTmp = new THREE.Vector3();
    this.initialized = false;

    this.onLockChange = null;
    this._bindEvents();
  }

  _bindEvents() {
    this.domElement.addEventListener('click', () => {
      if (this.touchMode) return;
      if (!this.modalOpen && !this.isLocked) {
        this.requestLock();
      }
    });

    document.addEventListener('pointerlockchange', () => {
      this.isLocked = document.pointerLockElement === this.domElement;
      if (this.onLockChange) this.onLockChange(this.isLocked);
    });

    document.addEventListener('mousemove', (e) => {
      if (!this.isLocked || this.modalOpen) return;
      const sx = this.mouseInvertX ? 1 : -1;
      const sy = this.mouseInvertY ? -1 : 1;
      this.yaw += e.movementX * this.sensitivity * sx;
      this.pitch += e.movementY * this.sensitivity * sy;
      this.pitch = Math.max(-0.12, Math.min(1.22, this.pitch));
    });

    this.domElement.addEventListener('pointerdown', (e) => {
      if (this.modalOpen) return;
      if (e.pointerType === 'mouse' && !this.touchMode) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;

      this.activePointers.set(e.pointerId, {
        x: e.clientX,
        y: e.clientY,
        pointerType: e.pointerType || 'touch',
      });
      if (this.domElement.setPointerCapture) {
        try {
          this.domElement.setPointerCapture(e.pointerId);
        } catch {
          // Ignore synthetic pointer
        }
      }
      if (this.activePointers.size === 2) {
        this.lastPinchDist = this._getPinchDistance();
      } else {
        this.lastPinchDist = null;
      }
    });

    this.domElement.addEventListener('pointermove', (e) => {
      if (this.modalOpen || !this.activePointers.has(e.pointerId)) return;
      const prev = this.activePointers.get(e.pointerId);
      const dx = e.clientX - prev.x;
      const dy = e.clientY - prev.y;
      prev.x = e.clientX;
      prev.y = e.clientY;

      if (this.activePointers.size === 1) {
        const isMouse = prev.pointerType === 'mouse';
        const invX = isMouse ? this.mouseInvertX : this.touchInvertX;
        const invY = isMouse ? this.mouseInvertY : this.touchInvertY;
        const sx = invX ? 1 : -1;
        const sy = invY ? -1 : 1;
        this.yaw += dx * this.touchSensitivity * sx;
        this.pitch += dy * this.touchSensitivity * 0.85 * sy;
        this.pitch = Math.max(-0.12, Math.min(1.22, this.pitch));
      } else if (this.activePointers.size === 2) {
        const dist = this._getPinchDistance();
        if (this.lastPinchDist !== null) {
          const diff = this.lastPinchDist - dist;
          this.zoomBy(diff * 0.028);
        }
        this.lastPinchDist = dist;
      }
    });

    const releasePointer = (e) => {
      if (!this.activePointers.has(e.pointerId)) return;
      this.activePointers.delete(e.pointerId);
      if (this.activePointers.size < 2) this.lastPinchDist = null;
    };
    this.domElement.addEventListener('pointerup', releasePointer);
    this.domElement.addEventListener('pointercancel', releasePointer);

    window.addEventListener(
      'wheel',
      (e) => {
        if (this.modalOpen) return;
        this.zoomBy(Math.sign(e.deltaY) * 0.75);
      },
      { passive: true }
    );
  }

  _getPinchDistance() {
    const pts = [...this.activePointers.values()];
    if (pts.length < 2) return 0;
    return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
  }

  setTouchMode(enabled) {
    this.touchMode = Boolean(enabled);
    if (this.touchMode) this.unlockPointer();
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
    this.distance = Math.max(this.minDistance, Math.min(this.maxDistance, this.distance + delta));
    return this.distance;
  }

  requestLock() {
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
    if (open) this.unlockPointer();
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
