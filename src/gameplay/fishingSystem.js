import * as THREE from 'three';

/**
 * Pier-End Direct Fishing Mini-Interaction (Zero Stamina Penalty).
 *
 * Flow:
 *  idle -> cast() -> waiting (1.0 ~ 3.0s) -> bite (1-tap timing bar, 4.2s generous window) -> idle
 *  - Per-pier daily fish stock (4 catches/day per pier tile, restored on sleep).
 *  - Sweet spot inside timing bar catches 'river_fish' (85%) or 'silver_trout' (15%).
 *  - Narrow 'perfect' core (~10% width) boosts 'silver_trout' chance (55%) with bonus flair.
 *  - Waiting state guards against accidental F-mashing (requires double-tap confirm or ESC).
 *  - Miss / timeout / early cancel: zero penalty, gentle feedback.
 *  - Moving away (>2.25u) cancels safely without penalty.
 */
export const MAX_DAILY_CATCHES_PER_PIER = 4;

export class FishingSystem {
  constructor(worldRoot, callbacks = {}) {
    this.worldRoot = worldRoot;
    this.callbacks = callbacks;

    this.state = 'idle'; // 'idle' | 'waiting' | 'bite'
    this.spot = null;
    this.timer = 0;
    this.waitDuration = 2.0;
    this.biteTimeout = 4.2;

    // Anti-mash cancel guard while waiting for a bite
    this.waitInputGuard = 0.45;
    this.cancelArmed = false;
    this.cancelArmTimer = 0;

    // Per-pier-tile daily catch count ("tx,tz" -> number)
    this.pierDailyCatches = new Map();
    this.seasonCatchMult = 1;
    this.seasonTroutAdd = 0;

    // Timing bar cursor oscillates smoothly in [0, 1]
    this.markerPos = 0.04;
    this.markerDir = 1;
    this.markerSpeed = 1.25;
    this.zoneStart = 0.36;
    this.zoneEnd = 0.72;
    this.perfectStart = 0.49;
    this.perfectEnd = 0.59;

    this.bobberPos = new THREE.Vector3();
    this._tipTmp = new THREE.Vector3();
    this._build3DVisuals();
  }

  get isActive() {
    return this.state !== 'idle';
  }

  _spotKey(tx, tz) {
    return `${tx},${tz}`;
  }

  setSeasonEffects(effects = null) {
    this.seasonCatchMult = Math.max(1, Number(effects?.pierCatchMult) || 1);
    this.seasonTroutAdd = Math.max(0, Number(effects?.troutChanceAdd) || 0);
  }

  getMaxDailyCatches() {
    return MAX_DAILY_CATCHES_PER_PIER * this.seasonCatchMult;
  }

  getRemainingCatches(tx, tz) {
    const used = this.pierDailyCatches.get(this._spotKey(tx, tz)) || 0;
    return Math.max(0, this.getMaxDailyCatches() - used);
  }

  isSpotExhausted(tx, tz) {
    return this.getRemainingCatches(tx, tz) <= 0;
  }

  resetDailySpots() {
    const recovered = this.pierDailyCatches.size;
    this.pierDailyCatches.clear();
    return recovered;
  }

  loadState(saved) {
    this.pierDailyCatches.clear();
    const map = saved?.pierDailyCatches;
    if (map && typeof map === 'object') {
      for (const [k, v] of Object.entries(map)) {
        const n = Math.floor(Number(v));
        if (Number.isFinite(n) && n > 0) {
          this.pierDailyCatches.set(k, Math.min(MAX_DAILY_CATCHES_PER_PIER * 2, n));
        }
      }
    }
  }

  serialize() {
    const out = {};
    for (const [k, v] of this.pierDailyCatches.entries()) {
      if (v > 0) out[k] = v;
    }
    return { pierDailyCatches: out };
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
    if (this.isSpotExhausted(spot.tx, spot.tz)) {
      this.callbacks.onExhausted?.(spot);
      return false;
    }
    this.spot = { ...spot };
    this.state = 'waiting';
    this.timer = 0;
    this.waitDuration = 1.0 + Math.random() * 2.0; // 1~3 seconds bite wait
    this.cancelArmed = false;
    this.cancelArmTimer = 0;
    this.markerPos = 0.04;
    this.markerDir = 1;
    this.markerSpeed = 1.22 + Math.random() * 0.28;
    // Place sweet spot (0.36 width) slightly right so players react instead of instant-hitting
    const start = 0.36 + Math.random() * 0.2;
    this.zoneStart = start;
    this.zoneEnd = start + 0.36;
    // Narrow 0.10-width golden 'perfect' band nestled inside the sweet spot
    const pOffset = 0.06 + Math.random() * 0.14;
    this.perfectStart = this.zoneStart + pOffset;
    this.perfectEnd = this.perfectStart + 0.1;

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
    this.cancelArmed = false;
    this.cancelArmTimer = 0;
    this.group.visible = false;
    this.callbacks.onCancel?.(reason);
  }

  /**
   * Single-tap timing input during active fishing.
   * Returns { handled, outcome: 'guard'|'arm_cancel'|'cancel'|'catch'|'miss', fishId?, isPerfect?, remainingCatches? }
   */
  handleInput() {
    if (this.state === 'idle') return { handled: false };

    if (this.state === 'waiting') {
      // Prevent accidental F-mashing from canceling immediately after cast
      if (this.timer < this.waitInputGuard) {
        return { handled: true, outcome: 'guard' };
      }
      if (!this.cancelArmed) {
        this.cancelArmed = true;
        this.cancelArmTimer = 1.6;
        this.callbacks.onCancelArmed?.(this.spot);
        return { handled: true, outcome: 'arm_cancel' };
      }
      const spot = this.spot;
      this.state = 'idle';
      this.spot = null;
      this.cancelArmed = false;
      this.cancelArmTimer = 0;
      this.group.visible = false;
      this.callbacks.onCancel?.('입질이 오기 전에 낚싯대를 거두었습니다.', spot);
      return { handled: true, outcome: 'cancel' };
    }

    // state === 'bite'
    const isPerfect =
      this.markerPos >= this.perfectStart && this.markerPos <= this.perfectEnd;
    const hit = this.markerPos >= this.zoneStart && this.markerPos <= this.zoneEnd;
    const spot = this.spot;
    this.state = 'idle';
    this.spot = null;
    this.cancelArmed = false;
    this.cancelArmTimer = 0;
    this.group.visible = false;

    if (hit) {
      const normalTroutChance = Math.min(
        0.85,
        (Number.isFinite(spot.troutFishChance) ? spot.troutFishChance : 0.15) + this.seasonTroutAdd
      );
      const perfectTroutChance = Math.min(
        0.95,
        (Number.isFinite(spot.troutPerfectChance) ? spot.troutPerfectChance : 0.55) + this.seasonTroutAdd
      );
      const troutChance = isPerfect ? perfectTroutChance : normalTroutChance;
      const fishId = Math.random() < troutChance ? 'silver_trout' : 'river_fish';
      const biomeBonusActive = fishId === 'silver_trout' && normalTroutChance > 0.16;
      const key = this._spotKey(spot.tx, spot.tz);
      const nextCount = (this.pierDailyCatches.get(key) || 0) + 1;
      this.pierDailyCatches.set(key, Math.min(this.getMaxDailyCatches(), nextCount));
      const remainingCatches = this.getRemainingCatches(spot.tx, spot.tz);
      this.callbacks.onCatch?.(fishId, spot, { isPerfect, remainingCatches, biomeBonusActive });
      return { handled: true, outcome: 'catch', fishId, isPerfect, remainingCatches, biomeBonusActive };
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
    this.cancelArmed = false;
    this.cancelArmTimer = 0;
    this.markerPos = 0.04;
    this.markerDir = 1;
    this.callbacks.onBite?.(this.spot);
    return true;
  }

  update(dt, elapsedTime, playerPos, playerYaw, rodTipPos = null) {
    if (this.state === 'idle' || !this.spot) return;

    // Auto-cancel harmlessly if the player walks away from the pier edge (>2.25u)
    const distFromAnchor = Math.hypot(playerPos.x - this.spot.anchorX, playerPos.z - this.spot.anchorZ);
    if (distFromAnchor > 2.25) {
      this.cancel('자리에서 벗어나 낚시를 거두었습니다.');
      return;
    }

    this.timer += dt;

    if (this.state === 'waiting') {
      if (this.cancelArmed) {
        this.cancelArmTimer -= dt;
        if (this.cancelArmTimer <= 0) {
          this.cancelArmed = false;
          this.cancelArmTimer = 0;
        }
      }
      const bob = Math.sin(elapsedTime * 3.4) * 0.05;
      this.bobber.position.set(this.spot.waterX, this.spot.waterY + 0.04 + bob, this.spot.waterZ);
      const rScale = 0.8 + ((elapsedTime * 0.7) % 1) * 1.45;
      this.ripple.scale.set(rScale, 1, rScale);
      this.rippleMat.opacity = 0.55 * (1 - ((elapsedTime * 0.7) % 1));

      if (this.timer >= this.waitDuration) {
        this.state = 'bite';
        this.timer = 0;
        this.cancelArmed = false;
        this.cancelArmTimer = 0;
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
    const remainingCatches = this.spot ? this.getRemainingCatches(this.spot.tx, this.spot.tz) : 0;
    return {
      state: this.state,
      waitProgress,
      cancelArmed: this.cancelArmed,
      markerPos: this.markerPos,
      zoneStart: this.zoneStart,
      zoneEnd: this.zoneEnd,
      perfectStart: this.perfectStart,
      perfectEnd: this.perfectEnd,
      remaining,
      remainingCatches,
      maxCatches: this.getMaxDailyCatches(),
    };
  }
}
