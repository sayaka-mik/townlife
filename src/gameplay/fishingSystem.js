import * as THREE from 'three';

/**
 * Pier-End Direct Fishing Mini-Interaction (Zero Stamina Penalty).
 *
 * Flow:
 *  idle -> cast() -> waiting (1.0 ~ 3.0s) -> bite (1-tap timing bar, 4.2s generous window) -> idle
 *  - Success inside sweet spot: catches 'river_fish' (80%) or 'silver_trout' (20%).
 *  - Miss / timeout / early cancel: zero penalty, gentle feedback.
 *  - Moving away (>1.9u) cancels safely without penalty.
 */
export class FishingSystem {
  constructor(worldRoot, callbacks = {}) {
    this.worldRoot = worldRoot;
    this.callbacks = callbacks;

    this.state = 'idle'; // 'idle' | 'waiting' | 'bite'
    this.spot = null;
    this.timer = 0;
    this.waitDuration = 2.0;
    this.biteTimeout = 4.2;

    // Timing bar cursor oscillates smoothly in [0, 1]
    this.markerPos = 0.08;
    this.markerDir = 1;
    this.markerSpeed = 1.25;
    this.zoneStart = 0.34;
    this.zoneEnd = 0.74;

    this.bobberPos = new THREE.Vector3();
    this._tipTmp = new THREE.Vector3();
    this._build3DVisuals();
  }

  get isActive() {
    return this.state !== 'idle';
  }

  _build3DVisuals() {
    this.group = new THREE.Group();
    this.group.name = 'fishing_3d_visuals';
    this.group.visible = false;

    // Low-poly red & cream bobber
    this.bobber = new THREE.Group();
    const bottomBall = new THREE.Mesh(
      new THREE.SphereGeometry(0.14, 8, 6, 0, Math.PI * 2, Math.PI * 0.45, Math.PI * 0.55),
      new THREE.MeshStandardMaterial({ color: 0xf4f2eb, flatShading: true, roughness: 0.4 })
    );
    const topBall = new THREE.Mesh(
      new THREE.SphereGeometry(0.145, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.52),
      new THREE.MeshStandardMaterial({
        color: 0xe84c3d,
        emissive: 0x70150d,
        emissiveIntensity: 0.35,
        flatShading: true,
        roughness: 0.35,
      })
    );
    const antenna = new THREE.Mesh(
      new THREE.CylinderGeometry(0.018, 0.018, 0.24, 5),
      new THREE.MeshStandardMaterial({ color: 0xffe46b, emissive: 0x806614, emissiveIntensity: 0.5 })
    );
    antenna.position.y = 0.16;
    this.bobber.add(bottomBall, topBall, antenna);
    this.group.add(this.bobber);

    // Expanding water ripple ring around bobber
    const rippleGeom = new THREE.RingGeometry(0.22, 0.34, 16);
    rippleGeom.rotateX(-Math.PI / 2);
    this.rippleMat = new THREE.MeshBasicMaterial({
      color: 0xdff8ff,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.ripple = new THREE.Mesh(rippleGeom, this.rippleMat);
    this.group.add(this.ripple);

    // Fishing line connecting rod tip to bobber
    const linePts = [new THREE.Vector3(), new THREE.Vector3()];
    const lineGeom = new THREE.BufferGeometry().setFromPoints(linePts);
    this.line = new THREE.Line(
      lineGeom,
      new THREE.LineBasicMaterial({ color: 0xf5f8ff, transparent: true, opacity: 0.85 })
    );
    this.line.frustumCulled = false;
    this.group.add(this.line);

    this.worldRoot.add(this.group);
  }

  start(spot) {
    if (!spot) return false;
    this.spot = { ...spot };
    this.state = 'waiting';
    this.timer = 0;
    this.waitDuration = 1.0 + Math.random() * 2.0; // 1~3 seconds bite wait
    this.markerPos = 0.06;
    this.markerDir = 1;
    this.markerSpeed = 1.2 + Math.random() * 0.28;
    // Slight variety in sweet spot position while staying generous (0.40 width)
    const start = 0.24 + Math.random() * 0.18;
    this.zoneStart = start;
    this.zoneEnd = start + 0.4;

    this.bobberPos.set(spot.waterX, spot.waterY + 0.04, spot.waterZ);
    this.bobber.position.copy(this.bobberPos);
    this.ripple.position.set(spot.waterX, spot.waterY + 0.03, spot.waterZ);
    this.group.visible = true;

    this.callbacks.onCast?.(this.spot);
    return true;
  }

  cancel(reason = '낚시를 거두었습니다.') {
    if (this.state === 'idle') return;
    this.state = 'idle';
    this.spot = null;
    this.group.visible = false;
    this.callbacks.onCancel?.(reason);
  }

  /**
   * Single-tap timing input during active fishing.
   * Returns { handled, outcome: 'cancel'|'catch'|'miss', fishId? }
   */
  handleInput() {
    if (this.state === 'idle') return { handled: false };

    if (this.state === 'waiting') {
      const spot = this.spot;
      this.state = 'idle';
      this.spot = null;
      this.group.visible = false;
      this.callbacks.onCancel?.('입질이 오기 전에 낚싯대를 거두었습니다.', spot);
      return { handled: true, outcome: 'cancel' };
    }

    // state === 'bite'
    const hit = this.markerPos >= this.zoneStart && this.markerPos <= this.zoneEnd;
    const spot = this.spot;
    this.state = 'idle';
    this.spot = null;
    this.group.visible = false;

    if (hit) {
      const fishId = Math.random() < 0.2 ? 'silver_trout' : 'river_fish';
      this.callbacks.onCatch?.(fishId, spot);
      return { handled: true, outcome: 'catch', fishId };
    }

    this.callbacks.onMiss?.('타이밍이 살짝 빗나갔습니다! (페널티 없음)', spot);
    return { handled: true, outcome: 'miss' };
  }

  /**
   * Force transition from waiting to bite (useful for testing/inspection).
   */
  triggerBiteNow() {
    if (this.state !== 'waiting' || !this.spot) return false;
    this.state = 'bite';
    this.timer = 0;
    this.markerPos = 0.08;
    this.markerDir = 1;
    this.callbacks.onBite?.(this.spot);
    return true;
  }

  update(dt, elapsedTime, playerPos, playerYaw, rodTipPos = null) {
    if (this.state === 'idle' || !this.spot) return;

    // Auto-cancel harmlessly if the player walks away from the pier edge
    const distFromAnchor = Math.hypot(playerPos.x - this.spot.anchorX, playerPos.z - this.spot.anchorZ);
    if (distFromAnchor > 2.25) {
      this.cancel('자리에서 벗어나 낚시를 거두었습니다.');
      return;
    }

    this.timer += dt;

    if (this.state === 'waiting') {
      const bob = Math.sin(elapsedTime * 3.4) * 0.05;
      this.bobber.position.set(this.spot.waterX, this.spot.waterY + 0.04 + bob, this.spot.waterZ);
      const rScale = 0.8 + ((elapsedTime * 0.7) % 1) * 1.45;
      this.ripple.scale.set(rScale, 1, rScale);
      this.rippleMat.opacity = 0.55 * (1 - ((elapsedTime * 0.7) % 1));

      if (this.timer >= this.waitDuration) {
        this.state = 'bite';
        this.timer = 0;
        this.callbacks.onBite?.(this.spot);
      }
    } else if (this.state === 'bite') {
      // Plunge & jitter bobber excitedly!
      const dip = -0.1 + Math.sin(elapsedTime * 22) * 0.08;
      this.bobber.position.set(this.spot.waterX, this.spot.waterY + dip, this.spot.waterZ);
      const rScale = 1.0 + ((elapsedTime * 2.2) % 1) * 2.4;
      this.ripple.scale.set(rScale, 1, rScale);
      this.rippleMat.opacity = 0.85 * (1 - ((elapsedTime * 2.2) % 1));

      // Oscillate timing marker smoothly across [0, 1]
      this.markerPos += this.markerDir * this.markerSpeed * dt;
      if (this.markerPos >= 1) {
        this.markerPos = 1;
        this.markerDir = -1;
      } else if (this.markerPos <= 0) {
        this.markerPos = 0;
        this.markerDir = 1;
      }

      if (this.timer >= this.biteTimeout) {
        const spot = this.spot;
        this.state = 'idle';
        this.spot = null;
        this.group.visible = false;
        this.callbacks.onMiss?.('아쉽게도 물고기가 놓쳤습니다! (페널티 없음)', spot);
        return;
      }
    }

    // Update fishing line from exact player rod tip to bobber
    let tipX;
    let tipY;
    let tipZ;
    if (rodTipPos) {
      tipX = rodTipPos.x;
      tipY = rodTipPos.y;
      tipZ = rodTipPos.z;
    } else {
      const fx = Math.sin(playerYaw);
      const fz = Math.cos(playerYaw);
      const rx = Math.cos(playerYaw);
      const rz = -Math.sin(playerYaw);
      tipX = playerPos.x + fx * 1.45 + rx * 0.28;
      tipY = playerPos.y + 1.95;
      tipZ = playerPos.z + fz * 1.45 + rz * 0.28;
    }

    const attr = this.line.geometry.attributes.position;
    attr.setXYZ(0, tipX, tipY, tipZ);
    attr.setXYZ(1, this.bobber.position.x, this.bobber.position.y + 0.14, this.bobber.position.z);
    attr.needsUpdate = true;
  }

  getHudState() {
    if (this.state === 'idle') return null;
    const waitProgress =
      this.state === 'waiting' ? Math.min(1, this.timer / Math.max(0.01, this.waitDuration)) : 1;
    const remaining =
      this.state === 'bite' ? Math.max(0, this.biteTimeout - this.timer) : 0;
    return {
      state: this.state,
      waitProgress,
      markerPos: this.markerPos,
      zoneStart: this.zoneStart,
      zoneEnd: this.zoneEnd,
      remaining,
    };
  }
}
