import * as THREE from 'three';
import {
  MIYO_MODES,
  MIYO_NPC_DEF,
  MIYO_UPGRADES,
  getMiyoTierDef,
} from '../config/npcAssets.js';

function flatMat(color, extra = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    flatShading: true,
    roughness: 0.78,
    metalness: 0.05,
    ...extra,
  });
}

function createMiyoNameplateTexture(modeLabel, level) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 80;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 256, 80);
    ctx.fillStyle = 'rgba(18, 22, 34, 0.86)';
    ctx.beginPath();
    ctx.roundRect(10, 10, 236, 60, 14);
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#7eb2f5';
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 22px "Pretendard", "Noto Sans KR", sans-serif';
    ctx.fillText('미요', 128, 36);

    ctx.fillStyle = '#9ecbff';
    ctx.font = '600 15px "Pretendard", "Noto Sans KR", sans-serif';
    ctx.fillText(`조수 Lv.${level} · ${modeLabel}`, 128, 58);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Companion Helper NPC '미요' (Miyo) modeled after ./assets/char/miyo.webp:
 * lavender long hair, tall bunny ears, red cardigan, teal ribbon, navy skirt & small ledger.
 *
 * Modes:
 * - 'assist': Follows player and harvests ripe crops & ready fish traps (Lv.2 replants, Lv.3 mines & ships).
 * - 'zone':   Works around a player-assigned anchor point (radius 24u / 30u at Lv.3) + auto-ships to nearby bin.
 * - 'stroll': Walks beside the player without working.
 */
export class HelperMiyo {
  constructor(worldRoot, terrain, camera, tileGrid, oreManager, economy, callbacks = {}) {
    this.worldRoot = worldRoot;
    this.terrain = terrain;
    this.camera = camera;
    this.tileGrid = tileGrid;
    this.oreManager = oreManager;
    this.economy = economy;
    this.callbacks = callbacks;

    this.def = MIYO_NPC_DEF;
    this.level = 1;
    this.mode = 'assist'; // 'assist' | 'zone' | 'stroll'
    this.joined = false; // Joins automatically after tutorial step 3 or manual opt-in (legacy saves default true)
    this.anchor = null; // { x, z } for zone mode
    this.stats = {
      harvested: 0,
      trapped: 0,
      replanted: 0,
      mined: 0,
      shipped: 0,
    };

    this.position = new THREE.Vector3(0, 0, 0);
    this.yaw = 0;
    this.isMoving = false;
    this.walkCycle = 0;
    this.workTimer = 0; // wave animation timer
    this.actionCooldown = 0.8;
    this.scanCooldown = 0.25;
    this.pendingTarget = null; // { kind: 'crop'|'fish_trap'|'ore', tx?, tz?, node?, x, z }
    this.lastActionLabel = '';
    this._labelKey = '';

    this.group = new THREE.Group();
    this.group.name = 'helper_miyo';
    this._buildModel();
    this.worldRoot.add(this.group);
    this._refreshNameplate();
  }

  _buildModel() {
    const skinMat = flatMat(0xf8dfd0);
    const hairMat = flatMat(0xb2bce6);
    const hairTipMat = flatMat(0x6e759c);
    const eyeMat = flatMat(0xe8a838, { emissive: 0x5c3605, emissiveIntensity: 0.25 });
    const blushMat = flatMat(0xf09fa5);
    const blouseMat = flatMat(0xf4f5fa);
    const ribbonMat = flatMat(0x2d948a);
    const gemMat = flatMat(0x4de08c, { emissive: 0x165e35, emissiveIntensity: 0.4 });
    const chokerMat = flatMat(0x232530);
    const cardiMat = flatMat(0xa61d34);
    const cardiTrimMat = flatMat(0x831428);
    const skirtMat = flatMat(0x28344c);
    const beltMat = flatMat(0x22242c);
    const tightsMat = flatMat(0xedeff5);
    const shoeMat = flatMat(0x24262e);
    const bookCoverMat = flatMat(0x5a5245);
    const bookPageMat = flatMat(0xdcd2be);

    // Legs (white tights + black loafers)
    this.leftLegPivot = new THREE.Group();
    this.leftLegPivot.position.set(-0.11, 0.56, 0);
    const lLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.056, 0.46, 7), tightsMat);
    lLeg.position.y = -0.23;
    lLeg.castShadow = true;
    const lShoe = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.09, 0.2), shoeMat);
    lShoe.position.set(0, -0.49, 0.04);
    this.leftLegPivot.add(lLeg, lShoe);
    this.group.add(this.leftLegPivot);

    this.rightLegPivot = new THREE.Group();
    this.rightLegPivot.position.set(0.11, 0.56, 0);
    const rLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.056, 0.46, 7), tightsMat);
    rLeg.position.y = -0.23;
    rLeg.castShadow = true;
    const rShoe = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.09, 0.2), shoeMat);
    rShoe.position.set(0, -0.49, 0.04);
    this.rightLegPivot.add(rLeg, rShoe);
    this.group.add(this.rightLegPivot);

    // Upper body pivot for bobbing
    this.bodyPivot = new THREE.Group();
    this.group.add(this.bodyPivot);

    // Navy pleated skirt + dark belt
    const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.36, 0.46, 10), skirtMat);
    skirt.position.y = 0.72;
    skirt.castShadow = true;
    this.bodyPivot.add(skirt);

    const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.178, 0.178, 0.055, 10), beltMat);
    belt.position.y = 0.94;
    this.bodyPivot.add(belt);

    // White blouse torso
    const blouse = new THREE.Mesh(new THREE.CylinderGeometry(0.175, 0.155, 0.38, 8), blouseMat);
    blouse.position.y = 1.12;
    blouse.castShadow = true;
    this.bodyPivot.add(blouse);

    // Crimson open cardigan panels (back + left/right drapes)
    const cardiBack = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.5, 0.16), cardiMat);
    cardiBack.position.set(0, 1.07, -0.1);
    cardiBack.castShadow = true;
    this.bodyPivot.add(cardiBack);

    const cardiLeft = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.5, 0.24), cardiMat);
    cardiLeft.position.set(-0.18, 1.07, 0.0);
    cardiLeft.rotation.z = 0.08;
    cardiLeft.castShadow = true;
    this.bodyPivot.add(cardiLeft);

    const cardiRight = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.5, 0.24), cardiMat);
    cardiRight.position.set(0.18, 1.07, 0.0);
    cardiRight.rotation.z = -0.08;
    cardiRight.castShadow = true;
    this.bodyPivot.add(cardiRight);

    const cardiHem = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.09, 0.18), cardiTrimMat);
    cardiHem.position.set(0, 0.84, -0.09);
    this.bodyPivot.add(cardiHem);

    // Big layered teal chest ribbon + emerald brooch
    const ribL = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.22, 5), ribbonMat);
    ribL.position.set(-0.07, 1.17, 0.18);
    ribL.rotation.z = 0.52;
    ribL.rotation.x = Math.PI;
    const ribR = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.22, 5), ribbonMat);
    ribR.position.set(0.07, 1.17, 0.18);
    ribR.rotation.z = -0.52;
    ribR.rotation.x = Math.PI;
    const ribMid = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.07), ribbonMat);
    ribMid.position.set(0, 1.24, 0.19);
    const brooch = new THREE.Mesh(new THREE.OctahedronGeometry(0.045, 0), gemMat);
    brooch.position.set(0, 1.25, 0.23);
    this.bodyPivot.add(ribL, ribR, ribMid, brooch);

    // Dark choker
    const choker = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.04, 8), chokerMat);
    choker.position.y = 1.33;
    this.bodyPivot.add(choker);

    // Left arm (crimson puffy sleeve)
    this.leftArmPivot = new THREE.Group();
    this.leftArmPivot.position.set(-0.27, 1.25, 0);
    const lSleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.105, 0.36, 7), cardiMat);
    lSleeve.position.y = -0.17;
    lSleeve.castShadow = true;
    const lHand = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 6), skinMat);
    lHand.position.y = -0.37;
    this.leftArmPivot.add(lSleeve, lHand);
    this.bodyPivot.add(this.leftArmPivot);

    // Right arm + small beige ledger book
    this.rightArmPivot = new THREE.Group();
    this.rightArmPivot.position.set(0.27, 1.25, 0);
    const rSleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.105, 0.36, 7), cardiMat);
    rSleeve.position.y = -0.17;
    rSleeve.castShadow = true;
    const rHand = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 6), skinMat);
    rHand.position.y = -0.37;
    const bookGroup = new THREE.Group();
    bookGroup.position.set(0.04, -0.44, 0.09);
    bookGroup.rotation.set(0.22, 0.2, 0.18);
    const bCover = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.26, 0.19), bookCoverMat);
    const bPages = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.23, 0.17), bookPageMat);
    bPages.position.x = 0.018;
    bookGroup.add(bCover, bPages);
    this.rightArmPivot.add(rSleeve, rHand, bookGroup);
    this.bodyPivot.add(this.rightArmPivot);

    // Head
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), skinMat);
    head.position.y = 1.56;
    head.castShadow = true;
    this.bodyPivot.add(head);

    // Golden amber eyes + blush cheeks (facing +Z)
    const lEye = new THREE.Mesh(new THREE.SphereGeometry(0.036, 6, 6), eyeMat);
    lEye.position.set(-0.085, 1.54, 0.218);
    lEye.scale.set(0.95, 1.15, 0.6);
    const rEye = new THREE.Mesh(new THREE.SphereGeometry(0.036, 6, 6), eyeMat);
    rEye.position.set(0.085, 1.54, 0.218);
    rEye.scale.set(0.95, 1.15, 0.6);
    const lBlush = new THREE.Mesh(new THREE.SphereGeometry(0.028, 5, 5), blushMat);
    lBlush.position.set(-0.145, 1.49, 0.192);
    lBlush.scale.set(1.2, 0.6, 0.4);
    const rBlush = new THREE.Mesh(new THREE.SphereGeometry(0.028, 5, 5), blushMat);
    rBlush.position.set(0.145, 1.49, 0.192);
    rBlush.scale.set(1.2, 0.6, 0.4);
    this.bodyPivot.add(lEye, rEye, lBlush, rBlush);

    // Lavender-blue hair cap (recessed back so bangs never z-fight) + clean front bangs + long back hair
    const hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.258, 12, 10), hairMat);
    hairCap.position.set(0, 1.605, -0.055);
    this.bodyPivot.add(hairCap);
    this._hairCap = hairCap;

    const bangs = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.125, 0.085), hairMat);
    bangs.position.set(0, 1.655, 0.218);
    bangs.rotation.x = 0.08;
    this.bodyPivot.add(bangs);
    this._bangs = bangs;
    this._head = head;

    const hairBackUpper = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.56, 0.14), hairMat);
    hairBackUpper.position.set(0, 1.32, -0.2);
    hairBackUpper.castShadow = true;
    const hairBackLower = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.48, 0.11), hairMat);
    hairBackLower.position.set(0, 0.92, -0.23);
    hairBackLower.rotation.x = 0.08;
    hairBackLower.castShadow = true;
    this.bodyPivot.add(hairBackUpper, hairBackLower);

    // Side hair locks framing face (clear of head sphere & bangs)
    const lockL = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.48, 0.1), hairMat);
    lockL.position.set(-0.235, 1.36, 0.088);
    const lockR = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.48, 0.1), hairMat);
    lockR.position.set(0.235, 1.36, 0.088);
    this.bodyPivot.add(lockL, lockR);

    // Tall upright bunny ears with indigo-lavender tips
    this.leftEarPivot = new THREE.Group();
    this.leftEarPivot.position.set(-0.12, 1.81, -0.02);
    this.leftEarPivot.rotation.z = 0.16;
    const lEarBase = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.36, 6), hairMat);
    lEarBase.position.y = 0.16;
    lEarBase.scale.set(0.85, 1.0, 0.55);
    const lEarTip = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.22, 6), hairTipMat);
    lEarTip.position.y = 0.36;
    lEarTip.scale.set(0.82, 1.0, 0.52);
    this.leftEarPivot.add(lEarBase, lEarTip);
    this.bodyPivot.add(this.leftEarPivot);

    this.rightEarPivot = new THREE.Group();
    this.rightEarPivot.position.set(0.12, 1.81, -0.02);
    this.rightEarPivot.rotation.z = -0.14;
    const rEarBase = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.38, 6), hairMat);
    rEarBase.position.y = 0.17;
    rEarBase.scale.set(0.85, 1.0, 0.55);
    const rEarTip = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.23, 6), hairTipMat);
    rEarTip.position.y = 0.38;
    rEarTip.scale.set(0.82, 1.0, 0.52);
    this.rightEarPivot.add(rEarBase, rEarTip);
    this.bodyPivot.add(this.rightEarPivot);

    // Floating nameplate billboard
    this.labelMat = new THREE.MeshBasicMaterial({
      map: null,
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.label = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 0.66), this.labelMat);
    this.label.position.y = 2.86;
    this.group.add(this.label);
  }

  _refreshNameplate() {
    const modeDef = MIYO_MODES.find((m) => m.id === this.mode) || MIYO_MODES[0];
    const labelMode = this.joined ? modeDef.short : '대기';
    const key = `${labelMode}:${this.level}:${this.joined ? 1 : 0}`;
    if (key === this._labelKey) return;
    this._labelKey = key;
    if (this.labelMat.map) this.labelMat.map.dispose();
    this.labelMat.map = createMiyoNameplateTexture(labelMode, this.level);
    this.labelMat.needsUpdate = true;
  }

  _sampleGroundY(x, z) {
    const gY = this.terrain.getGroundHeight(x, z);
    const pierY = this.tileGrid?.getPierDeckHeight?.(x, z);
    return pierY !== null && pierY !== undefined ? Math.max(gY, pierY) : gY;
  }

  teleportTo(x, z) {
    const y = Math.max(this._sampleGroundY(x, z), -0.45);
    this.position.set(x, y, z);
    this.group.position.copy(this.position);
  }

  loadState(saved, fallbackPos = { x: -11, z: -18 }) {
    if (saved && typeof saved === 'object') {
      this.level = Math.max(1, Math.min(3, Math.floor(Number(saved.level) || 1)));
      const validModes = new Set(MIYO_MODES.map((m) => m.id));
      this.mode = validModes.has(saved.mode) ? saved.mode : 'assist';
      // Backward compatibility: legacy saves with a miyo block already had her active.
      this.joined = saved.joined !== undefined ? Boolean(saved.joined) : true;
      if (saved.anchor && Number.isFinite(saved.anchor.x) && Number.isFinite(saved.anchor.z)) {
        this.anchor = { x: Number(saved.anchor.x), z: Number(saved.anchor.z) };
      } else {
        this.anchor = null;
      }
      if (saved.stats && typeof saved.stats === 'object') {
        for (const k of Object.keys(this.stats)) {
          if (Number.isFinite(saved.stats[k])) this.stats[k] = Math.max(0, Math.floor(saved.stats[k]));
        }
      }
      if (saved.pos && Number.isFinite(saved.pos.x) && Number.isFinite(saved.pos.z)) {
        this.teleportTo(saved.pos.x, saved.pos.z);
      } else {
        this.teleportTo(fallbackPos.x, fallbackPos.z);
      }
    } else {
      this.level = 1;
      this.mode = 'assist';
      this.joined = false;
      this.anchor = null;
      this.teleportTo(fallbackPos.x, fallbackPos.z);
    }
    this._refreshNameplate();
  }

  serialize() {
    return {
      level: this.level,
      mode: this.mode,
      joined: this.joined,
      anchor: this.anchor ? { x: Number(this.anchor.x.toFixed(1)), z: Number(this.anchor.z.toFixed(1)) } : null,
      pos: { x: Number(this.position.x.toFixed(2)), z: Number(this.position.z.toFixed(2)) },
      stats: { ...this.stats },
    };
  }

  join() {
    if (this.joined) return false;
    this.joined = true;
    this.workTimer = 0.6;
    this._refreshNameplate();
    return true;
  }

  getTierDef() {
    return getMiyoTierDef(this.level);
  }

  getModeDef() {
    return MIYO_MODES.find((m) => m.id === this.mode) || MIYO_MODES[0];
  }

  getNextUpgrade() {
    return MIYO_UPGRADES.find((u) => u.level === this.level + 1) || null;
  }

  getWorkRadius() {
    const tier = this.getTierDef();
    return this.mode === 'zone' ? tier.zoneRadius : tier.assistRadius;
  }

  setMode(modeId, currentPlayerPos = null) {
    const valid = MIYO_MODES.find((m) => m.id === modeId);
    if (!valid) return { ok: false };
    this.joined = true;
    this.mode = valid.id;
    this.pendingTarget = null;
    if (this.mode === 'zone') {
      if (currentPlayerPos) {
        this.anchor = { x: currentPlayerPos.x, z: currentPlayerPos.z };
      } else if (!this.anchor) {
        this.anchor = { x: this.position.x, z: this.position.z };
      }
    }
    this._refreshNameplate();
    return { ok: true, mode: valid };
  }

  setAnchorHere(playerPos) {
    if (!playerPos) return;
    this.anchor = { x: playerPos.x, z: playerPos.z };
    this.pendingTarget = null;
  }

  upgradeLevel() {
    const next = this.getNextUpgrade();
    if (!next) return { ok: false, reason: '이미 최고 등급 수석 조수(Lv.3)입니다.' };
    if (this.economy.gold < next.cost) {
      return { ok: false, reason: `골드가 부족합니다 (필요: ${next.cost.toLocaleString()} G)` };
    }
    this.economy.gold -= next.cost;
    this.level = next.level;
    this.joined = true;
    this._refreshNameplate();
    return { ok: true, upgrade: next };
  }

  summonToPlayer(playerPos, playerYaw = 0) {
    if (!playerPos) return;
    const sx = playerPos.x - Math.sin(playerYaw) * 1.9 + Math.cos(playerYaw) * 1.2;
    const sz = playerPos.z - Math.cos(playerYaw) * 1.9 - Math.sin(playerYaw) * 1.2;
    this.teleportTo(sx, sz);
    this.pendingTarget = null;
    this.workTimer = 0.45;
  }

  getDistanceTo(pos) {
    return Math.hypot(this.position.x - pos.x, this.position.z - pos.z);
  }

  _getWorkCenter(playerPos) {
    if (this.mode === 'zone') {
      return this.anchor || playerPos;
    }
    return playerPos;
  }

  _findNextWorkTarget(centerPos) {
    const radius = this.getWorkRadius();
    const ripe = this.tileGrid?.findNearestRipeTileForHelper?.(centerPos, radius, this.position);
    if (ripe) return ripe;

    if (this.level >= 3 && this.oreManager) {
      const ore = this.oreManager.findNearestOwnedMineable(centerPos, radius, this.position);
      if (ore) {
        return { kind: 'ore', node: ore, x: ore.x, z: ore.z };
      }
    }
    return null;
  }

  /**
   * Executes one work action on `target`. Public so automated tests or scripts can trigger reliably.
   */
  performWorkAction(target, playerPos = null) {
    if (!target) return false;
    this.workTimer = 0.55;
    this.actionCooldown = this.getTierDef().actionCooldown;

    if (target.kind === 'ore' && target.node) {
      const res = this.oreManager.mineSpecificNode(target.node, this.level >= 3 ? 2 : 1);
      if (res.hit && res.broken) {
        this.economy.addItem(res.itemId, res.count);
        // Miyo-delegated actions count at 0.5x weight in trade tier score.
        this.economy.stats.miyoMined = (this.economy.stats.miyoMined || 0) + 1;
        this.stats.mined += 1;
        this.lastActionLabel = `광맥 채광 (+${res.count})`;
        this.callbacks.onHarvestDrop?.(
          res.node.x,
          res.node.y + 0.65,
          res.node.z,
          res.itemId,
          res.count,
          () => this.position
        );
        this.callbacks.onWorkDone?.('ore', res);
        this._maybeAutoDeposit(playerPos);
        return true;
      }
      return res.hit;
    }

    const isFrozen = Boolean(
      this.callbacks.isCropsFrozen?.() ?? this.economy?.getCalendarEffects?.().freezeCrops
    );
    const canReplant = this.level >= 2 && !isFrozen;
    const res = this.tileGrid.harvestTileForHelper(
      target.tx,
      target.tz,
      this.economy.inventory,
      canReplant
    );
    if (!res.ok) return false;

    for (const ev of res.events) {
      this.economy.addItem(ev.itemId, ev.count);
      // Miyo-delegated actions count at 0.5x weight in trade tier score.
      if (ev.isFish) {
        this.economy.stats.miyoFished = (this.economy.stats.miyoFished || 0) + ev.count;
        this.stats.trapped += ev.count;
      } else {
        this.economy.stats.miyoHarvests = (this.economy.stats.miyoHarvests || 0) + ev.count;
        this.stats.harvested += ev.count;
      }
      const dropY = Math.max(this._sampleGroundY(res.wx, res.wz), -0.45) + (ev.itemId === 'apple' ? 1.8 : 0.35);
      this.callbacks.onHarvestDrop?.(res.wx, dropY, res.wz, ev.itemId, ev.count, () => this.position);
    }

    if (res.replanted) {
      this.stats.replanted += 1;
      this.lastActionLabel = '수확 · 재파종';
    } else if (this.level >= 2 && isFrozen && res.kind === 'crop') {
      this.lastActionLabel = '수확 (혹한기 파종 보류)';
    } else if (res.kind === 'fish_trap') {
      this.lastActionLabel = '통발 수거';
    } else {
      this.lastActionLabel = '작물 수확';
    }

    this.callbacks.onWorkDone?.(res.kind, res);
    this._maybeAutoDeposit(playerPos);
    return true;
  }

  _maybeAutoDeposit(playerPos) {
    // Zone mode always auto-deposits into a nearby shipping bin; Lv.3 also auto-deposits in assist mode!
    const allowed = this.mode === 'zone' || (this.mode === 'assist' && this.level >= 3);
    if (!allowed) return;
    const center = this._getWorkCenter(playerPos || this.position);
    const bin = this.tileGrid?.findNearestShippingBin?.(center, this.getWorkRadius() + 4);
    if (!bin) return;
    const res = this.economy.depositAllToShippingBin();
    if (res.count > 0) {
      this.stats.shipped += res.count;
      this.lastActionLabel = `출하 투입 (${res.count}개)`;
      this.callbacks.onAutoShip?.(res, bin);
    }
  }

  update(dt, elapsedTime, playerPos, playerYaw = 0, paused = false) {
    if (this.label && this.camera) {
      this.label.quaternion.copy(this.camera.quaternion);
    }
    if (paused) return;

    const tier = this.getTierDef();
    if (this.workTimer > 0) this.workTimer = Math.max(0, this.workTimer - dt);
    if (this.actionCooldown > 0) this.actionCooldown = Math.max(0, this.actionCooldown - dt);
    if (this.scanCooldown > 0) this.scanCooldown = Math.max(0, this.scanCooldown - dt);

    // 1. Determine movement goal
    let goalX = this.position.x;
    let goalZ = this.position.z;
    let stopDist = 0.2;

    if (this.joined && this.mode !== 'stroll') {
      const workCenter = this._getWorkCenter(playerPos);
      if (!this.pendingTarget && this.scanCooldown <= 0) {
        this.scanCooldown = 0.35;
        this.pendingTarget = this._findNextWorkTarget(workCenter);
      }
      // Validate existing target still exists / is ripe / inside radius
      if (this.pendingTarget) {
        const pt = this.pendingTarget;
        const outOfRange = Math.hypot(pt.x - workCenter.x, pt.z - workCenter.z) > this.getWorkRadius() + 4;
        if (outOfRange) {
          this.pendingTarget = null;
        } else if (pt.kind === 'ore') {
          if (!pt.node || pt.node.mined) this.pendingTarget = null;
        } else {
          const tile = this.tileGrid.getTile(pt.tx, pt.tz);
          if (!this.tileGrid._isRipeHarvestable(tile)) this.pendingTarget = null;
        }
      }

      if (this.pendingTarget) {
        goalX = this.pendingTarget.x;
        goalZ = this.pendingTarget.z;
        stopDist = this.pendingTarget.kind === 'ore' ? 2.2 : 1.7;
      } else if (this.mode === 'zone' && this.anchor) {
        goalX = this.anchor.x;
        goalZ = this.anchor.z;
        stopDist = 2.4;
      } else {
        // Follow warmly slightly behind-right of player
        goalX = playerPos.x - Math.sin(playerYaw) * 2.0 + Math.cos(playerYaw) * 1.45;
        goalZ = playerPos.z - Math.cos(playerYaw) * 2.0 - Math.sin(playerYaw) * 1.45;
        stopDist = 1.6;
      }
    } else {
      // Stroll mode: stay gently beside player
      goalX = playerPos.x - Math.sin(playerYaw) * 1.8 - Math.cos(playerYaw) * 1.5;
      goalZ = playerPos.z - Math.cos(playerYaw) * 1.8 + Math.sin(playerYaw) * 1.5;
      stopDist = 1.3;
    }

    // Soft catch-up teleport if player warped far away in follow/stroll mode
    if (this.mode !== 'zone' && this.getDistanceTo(playerPos) > 52) {
      this.summonToPlayer(playerPos, playerYaw);
    }

    // 2. Smooth locomotion
    const dx = goalX - this.position.x;
    const dz = goalZ - this.position.z;
    const dist = Math.hypot(dx, dz);

    if (dist > stopDist) {
      this.isMoving = true;
      const moveSpeed = dist > 10 ? tier.speed * 1.4 : tier.speed;
      const step = Math.min(dist - stopDist * 0.45, moveSpeed * dt);
      this.position.x += (dx / dist) * step;
      this.position.z += (dz / dist) * step;
      const targetYaw = Math.atan2(dx, dz);
      let diff = targetYaw - this.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.yaw += diff * Math.min(1, dt * 10);
      this.walkCycle += dt * (moveSpeed * 2.1);
    } else {
      this.isMoving = false;
      // Execute pending work action when in range!
      if (this.pendingTarget && this.actionCooldown <= 0) {
        const tgt = this.pendingTarget;
        this.yaw = Math.atan2(tgt.x - this.position.x, tgt.z - this.position.z);
        this.performWorkAction(tgt, playerPos);
        if (tgt.kind !== 'ore' || tgt.node?.mined) {
          this.pendingTarget = null;
        }
      }
    }

    const groundY = Math.max(this._sampleGroundY(this.position.x, this.position.z), -0.45);
    this.position.y += (groundY - this.position.y) * Math.min(1, dt * 14);
    this.group.position.copy(this.position);
    this.group.rotation.y = this.yaw;

    // 3. Cute procedural animation (walking swing + bunny ear bounce + work wave)
    if (this.isMoving) {
      const s = Math.sin(this.walkCycle);
      this.leftLegPivot.rotation.x = s * 0.55;
      this.rightLegPivot.rotation.x = -s * 0.55;
      this.leftArmPivot.rotation.x = -s * 0.42;
      this.rightArmPivot.rotation.x = this.workTimer > 0 ? -1.1 + Math.sin(elapsedTime * 18) * 0.45 : s * 0.28;
      this.bodyPivot.position.y = Math.abs(Math.cos(this.walkCycle)) * 0.05;
      this.leftEarPivot.rotation.x = Math.sin(this.walkCycle * 1.1) * 0.14 - 0.06;
      this.rightEarPivot.rotation.x = Math.sin(this.walkCycle * 1.1 + 0.4) * 0.14 - 0.06;
    } else {
      this.leftLegPivot.rotation.x *= Math.pow(0.05, dt);
      this.rightLegPivot.rotation.x *= Math.pow(0.05, dt);
      this.bodyPivot.position.y = Math.sin(elapsedTime * 2.6) * 0.02;
      this.leftEarPivot.rotation.x = Math.sin(elapsedTime * 2.0) * 0.04;
      this.rightEarPivot.rotation.x = Math.sin(elapsedTime * 2.0 + 0.6) * 0.04;
      if (this.workTimer > 0) {
        this.leftArmPivot.rotation.x = -0.75 + Math.sin(elapsedTime * 18) * 0.5;
        this.rightArmPivot.rotation.x = -0.95 + Math.sin(elapsedTime * 18 + 0.9) * 0.42;
      } else {
        this.leftArmPivot.rotation.x *= Math.pow(0.05, dt);
        this.rightArmPivot.rotation.x *= Math.pow(0.05, dt);
      }
    }
  }
}
