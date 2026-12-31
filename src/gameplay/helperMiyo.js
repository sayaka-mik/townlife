import * as THREE from 'three';
import {
  MINI_MIYO_TIERS,
  MIYO_MODES,
  MIYO_UPGRADES,
  createMiyoDef,
  getMiniMiyoTierDef,
  getMiniMiyoUpgradeCost,
  getMiyoCloneAccent,
  getMiyoTierDef,
  getMiyoUpgradeCost,
} from '../config/npcAssets.js';
import { getParcelBounds, parcelKey, worldToParcel } from '../world/parcelSystem.js';
import { findMiyoPath, hasClearLine } from './miyoPathfinder.js';

function flatMat(color, extra = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    flatShading: true,
    roughness: 0.78,
    metalness: 0.05,
    ...extra,
  });
}

function createMiyoNameplateTexture(displayName, modeLabel, level, accentColor = '#7eb2f5', parcelTag = '') {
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
    ctx.lineWidth = 2.8;
    ctx.strokeStyle = accentColor;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 22px "Pretendard", "Noto Sans KR", sans-serif';
    ctx.fillText(displayName, 128, 36);

    ctx.fillStyle = accentColor;
    ctx.font = '600 14px "Pretendard", "Noto Sans KR", sans-serif';
    const sub = parcelTag ? `Lv.${level} · ${modeLabel} · ${parcelTag}` : `조수 Lv.${level} · ${modeLabel}`;
    ctx.fillText(sub, 128, 58);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Companion Helper NPC '미요' (Miyo A..Z) modeled after ./assets/char/miyo.webp:
 * lavender long hair, tall bunny ears, red cardigan, accent ribbon, navy skirt & small ledger.
 *
 * Modes:
 * - 'assist': Follows player and harvests ripe crops & ready fish traps (Lv.2 replants, Lv.3 mines/chops & ships).
 * - 'zone':   Works around assigned parcel/anchor (radius 28u / 32u / 42u) + auto-ships to nearby bin.
 * - 'staff':  Reserved Outpost Hub staff mode (stays at anchor for D5 3-NPC unified hub shop).
 * - 'stroll': Walks beside the player without working.
 */
export class HelperMiyo {
  constructor(worldRoot, terrain, camera, tileGrid, oreManager, economy, callbacks = {}, miyoId = 'A') {
    this.worldRoot = worldRoot;
    this.terrain = terrain;
    this.camera = camera;
    this.tileGrid = tileGrid;
    this.oreManager = oreManager;
    this.economy = economy;
    this.callbacks = callbacks;

    this.def = createMiyoDef(miyoId);
    this.id = this.def.miyoId;
    this.displayName = this.def.name;
    this.accent = getMiyoCloneAccent(this.id);
    this.level = 1;
    this.mode = 'assist'; // 'assist' | 'zone' | 'staff' | 'stroll'
    this.joined = false; // Joins automatically after tutorial step 3 or manual opt-in (legacy saves default true)
    this.autoShip = true; // Only ships Miyo's own freshly harvested crops/fish (protects wood/ores/quests)
    this.miniMiyoTier = 1; // 1: 10 minis, 2: 20 minis, 3: 30 minis
    this.autoForestRebuild = false; // For `staff` managers: auto-starts Forest Rebuild when chopped trees accumulate
    this.assignedParcel = null; // "px,pz" for zone/staff assignment
    this.anchor = null; // { x, z } for zone/staff mode
    this.stats = {
      harvested: 0,
      trapped: 0,
      replanted: 0,
      mined: 0,
      chopped: 0,
      shipped: 0,
    };

    this.position = new THREE.Vector3(0, 0, 0);
    this.yaw = 0;
    this.isMoving = false;
    this.isFarCulled = false;
    this.walkCycle = 0;
    this.workTimer = 0; // wave animation timer
    this.actionCooldown = 0.8;
    this.scanCooldown = 0.25;
    this.offchunkCooldown = 6.0;
    this.pendingTarget = null; // { kind: 'crop'|'fish_trap'|'ore'|'tree', tx?, tz?, node?, tree?, x, z }
    this.offDuty = null; // { kind: 'bench'|'lamp'|'pier'|'plaza', key, x, z, lookYaw, timer, seated }
    this._offDutyCycle = 0;
    this.lastActionLabel = '';
    this._labelKey = '';
    this._upAxis = new THREE.Vector3(0, 1, 0);

    // Local Grid A* pathfinding state
    this._path = [];
    this._pathGoal = null;
    this._pathReplanTimer = 0;
    this._stuckTimer = 0;
    this._lastProgressPos = { x: 0, z: 0 };
    this._unreachableUntil = new Map(); // targetKey -> elapsedTime expiry

    this.group = new THREE.Group();
    this.group.name = `helper_miyo_${this.id}`;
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
    const ribbonMat = flatMat(this.accent.ribbon);
    const gemMat = flatMat(this.accent.gem, { emissive: this.accent.ribbon, emissiveIntensity: 0.35 });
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
    let labelMode = this.joined ? modeDef.short : '대기';
    if (this.offDuty && this.joined) {
      if (this.offDuty.kind === 'bench') labelMode = '휴식·벤치';
      else if (this.offDuty.kind === 'lamp') labelMode = '휴식·가로등';
      else if (this.offDuty.kind === 'pier') labelMode = '휴식·잔교';
      else labelMode = '퇴근 산책';
    }
    const parcelTag =
      (this.mode === 'zone' || this.mode === 'staff') && this.assignedParcel
        ? `(${this.assignedParcel})`
        : '';
    const key = `${this.id}:${labelMode}:${this.level}:${this.joined ? 1 : 0}:${parcelTag}`;
    if (key === this._labelKey) return;
    this._labelKey = key;
    if (this.labelMat.map) this.labelMat.map.dispose();
    this.labelMat.map = createMiyoNameplateTexture(
      this.displayName,
      labelMode,
      this.level,
      this.accent.badge,
      parcelTag
    );
    this.labelMat.needsUpdate = true;
  }

  _sampleGroundY(x, z) {
    // Use terrain.getHeight (includes ground + wooden bridge decks + wooden pier decks!)
    if (this.terrain?.getHeight) {
      return this.terrain.getHeight(x, z);
    }
    const gY = this.terrain.getGroundHeight(x, z);
    const pierY = this.tileGrid?.getPierDeckHeight?.(x, z);
    return pierY !== null && pierY !== undefined ? Math.max(gY, pierY) : gY;
  }

  _isWalkableForPath(x, z) {
    if (this._isBlockedWater(x, z)) return false;
    // Slightly tighter clearance (0.38u) lets Miyo glide cleanly past lamps, apple trees, bridge railings & piers
    if (this.callbacks.isPositionBlocked?.(x, z, 0.38)) return false;
    return true;
  }

  getTargetKey(t) {
    if (!t) return null;
    if (t.kind === 'ore' && t.node) return `ore:${t.node.id}`;
    if (t.kind === 'tree' && t.tree) return `tree:${t.tree.id}`;
    if (Number.isFinite(t.tx) && Number.isFinite(t.tz)) return `tile:${t.tx},${t.tz}`;
    return null;
  }

  _getStopDistForTarget(t) {
    if (!t) return 1.6;
    if (t.kind === 'fish_trap') return 3.25; // Collects floating traps cleanly from any adjacent pier sub-cell
    if (t.kind === 'ore' || t.kind === 'tree') return 2.85;
    if (t.obj === 'apple_tree') return 2.55; // Apple tree trunk has a 0.42u collider
    return 1.85;
  }

  _clearPath() {
    this._path = [];
    this._pathGoal = null;
    this._stuckTimer = 0;
  }

  _markTargetUnreachable(t, now, ttl = 8.0) {
    const k = this.getTargetKey(t);
    if (k) this._unreachableUntil.set(k, now + ttl);
  }

  _buildExcludeSet(now, extraClaimed = null) {
    const out = new Set();
    for (const [k, exp] of this._unreachableUntil.entries()) {
      if (exp > now) out.add(k);
      else this._unreachableUntil.delete(k);
    }
    if (extraClaimed) {
      for (const k of extraClaimed) out.add(k);
    }
    return out;
  }

  _isBlockedWater(x, z) {
    if (!this.terrain?.getWaterInfo) return false;
    if (this.terrain.getBridgeDeckHeight?.(x, z) > -100) return false;
    const pierY = this.tileGrid?.getPierDeckHeight?.(x, z);
    if (pierY !== null && pierY !== undefined && pierY > -100) return false;
    const wInfo = this.terrain.getWaterInfo(x, z);
    return Boolean(wInfo && wInfo.submerged);
  }

  _isSafeSpot(x, z, pad = 0.65) {
    if (this._isBlockedWater(x, z)) return false;
    if (this.callbacks.isPositionBlocked?.(x, z, pad)) return false;
    return true;
  }

  _findSafeSpotNear(x, z, bounds = null, pad = 0.75) {
    const clampX = (v) => (bounds ? Math.max(bounds.minX + 10, Math.min(bounds.maxX - 10, v)) : v);
    const clampZ = (v) => (bounds ? Math.max(bounds.minZ + 10, Math.min(bounds.maxZ - 10, v)) : v);
    const cx = clampX(x);
    const cz = clampZ(z);
    if (this._isSafeSpot(cx, cz, pad)) return { x: Number(cx.toFixed(1)), z: Number(cz.toFixed(1)) };
    for (let r = 2.5; r <= 48; r += 3.0) {
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        const tx = clampX(cx + Math.cos(a) * r);
        const tz = clampZ(cz + Math.sin(a) * r);
        if (this._isSafeSpot(tx, tz, pad)) {
          return { x: Number(tx.toFixed(1)), z: Number(tz.toFixed(1)) };
        }
      }
    }
    return { x: Number(cx.toFixed(1)), z: Number(cz.toFixed(1)) };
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
      this.autoShip = saved.autoShip !== undefined ? Boolean(saved.autoShip) : true;
      this.miniMiyoTier = Math.max(1, Math.min(3, Math.floor(Number(saved.miniMiyoTier) || 1)));
      this.autoForestRebuild = Boolean(saved.autoForestRebuild);
      if (saved.anchor && Number.isFinite(saved.anchor.x) && Number.isFinite(saved.anchor.z)) {
        const safeAnchor = this._findSafeSpotNear(Number(saved.anchor.x), Number(saved.anchor.z));
        this.anchor = safeAnchor;
      } else {
        this.anchor = null;
      }
      if (typeof saved.assignedParcel === 'string' && /^-?\d+,-?\d+$/.test(saved.assignedParcel)) {
        this.assignedParcel = saved.assignedParcel;
      } else if (this.anchor && (this.mode === 'zone' || this.mode === 'staff')) {
        const [px, pz] = worldToParcel(this.anchor.x, this.anchor.z);
        this.assignedParcel = parcelKey(px, pz);
      } else {
        this.assignedParcel = null;
      }
      if (saved.stats && typeof saved.stats === 'object') {
        for (const k of Object.keys(this.stats)) {
          if (Number.isFinite(saved.stats[k])) this.stats[k] = Math.max(0, Math.floor(saved.stats[k]));
        }
      }
      if (saved.pos && Number.isFinite(saved.pos.x) && Number.isFinite(saved.pos.z)) {
        const safePos = this._findSafeSpotNear(saved.pos.x, saved.pos.z);
        this.teleportTo(safePos.x, safePos.z);
      } else if (this.anchor && (this.mode === 'zone' || this.mode === 'staff')) {
        this.teleportTo(this.anchor.x, this.anchor.z);
      } else {
        const safeFb = this._findSafeSpotNear(fallbackPos.x, fallbackPos.z);
        this.teleportTo(safeFb.x, safeFb.z);
      }
    } else {
      this.level = 1;
      this.mode = 'assist';
      this.joined = false;
      this.autoShip = true;
      this.miniMiyoTier = 1;
      this.autoForestRebuild = false;
      this.assignedParcel = null;
      this.anchor = null;
      const safeFb = this._findSafeSpotNear(fallbackPos.x, fallbackPos.z);
      this.teleportTo(safeFb.x, safeFb.z);
    }
    this._refreshNameplate();
  }

  serialize() {
    return {
      id: this.id,
      level: this.level,
      mode: this.mode,
      joined: this.joined,
      autoShip: this.autoShip,
      miniMiyoTier: this.miniMiyoTier,
      autoForestRebuild: this.autoForestRebuild,
      assignedParcel: this.assignedParcel,
      anchor: this.anchor ? { x: Number(this.anchor.x.toFixed(1)), z: Number(this.anchor.z.toFixed(1)) } : null,
      pos: { x: Number(this.position.x.toFixed(2)), z: Number(this.position.z.toFixed(2)) },
      stats: { ...this.stats },
    };
  }

  dispose() {
    this.worldRoot.remove(this.group);
    if (this.labelMat?.map) this.labelMat.map.dispose();
    this.group.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else obj.material.dispose();
      }
    });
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

  getMiniMiyoCapacity() {
    return getMiniMiyoTierDef(this.miniMiyoTier).count;
  }

  getNextMiniMiyoUpgrade() {
    const nextTier = this.miniMiyoTier + 1;
    const def = MINI_MIYO_TIERS.find((t) => t.tier === nextTier);
    if (!def) return null;
    const cost = getMiniMiyoUpgradeCost(this.id, nextTier);
    return {
      ...def,
      costGold: cost.gold,
      costWood: cost.wood,
    };
  }

  upgradeMiniMiyoTier() {
    const next = this.getNextMiniMiyoUpgrade();
    if (!next) return { ok: false, reason: '이미 최대 분대(작은 미요 30마리)입니다.' };
    if ((this.economy.gold || 0) < next.costGold) {
      return { ok: false, reason: `골드가 부족합니다 (필요: ${next.costGold.toLocaleString()} G)` };
    }
    const haveWood = this.economy.inventory.wood || 0;
    if (haveWood < next.costWood) {
      return { ok: false, reason: `목재가 부족합니다 (필요: ${next.costWood}개, 보유: ${haveWood}개)` };
    }
    this.economy.gold -= next.costGold;
    this.economy.inventory.wood -= next.costWood;
    this.miniMiyoTier = next.tier;
    this.joined = true;
    return { ok: true, upgrade: next };
  }

  setAutoForestRebuild(enabled) {
    this.autoForestRebuild = Boolean(enabled);
    return this.autoForestRebuild;
  }

  getModeDef() {
    return MIYO_MODES.find((m) => m.id === this.mode) || MIYO_MODES[0];
  }

  getNextUpgrade() {
    const next = MIYO_UPGRADES.find((u) => u.level === this.level + 1);
    if (!next) return null;
    return {
      ...next,
      baseCost: next.cost,
      cost: getMiyoUpgradeCost(this.id, next.level),
    };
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
    if (this.mode === 'zone' || this.mode === 'staff') {
      if (!this.anchor) {
        const ref = currentPlayerPos || this.position;
        this.anchor = { x: ref.x, z: ref.z };
      }
      if (!this.assignedParcel) {
        const [px, pz] = worldToParcel(this.anchor.x, this.anchor.z);
        this.assignedParcel = parcelKey(px, pz);
      }
    }
    this._refreshNameplate();
    return { ok: true, mode: valid };
  }

  setAnchorHere(playerPos) {
    if (!playerPos) return;
    const safe = this._findSafeSpotNear(playerPos.x, playerPos.z);
    this.anchor = safe;
    const [px, pz] = worldToParcel(safe.x, safe.z);
    this.assignedParcel = parcelKey(px, pz);
    this.pendingTarget = null;
    this._refreshNameplate();
  }

  assignToParcel(px, pz, targetMode = 'zone', teleport = true) {
    const b = getParcelBounds(px, pz);
    const key = parcelKey(px, pz);
    // Hub (0,0) uses open sunny farm yard (-10, 12), NEVER inside home cottage (-18, -13)!
    const baseX = px === 0 && pz === 0 ? -10 : b.cx;
    const baseZ = px === 0 && pz === 0 ? 12 : b.cz;
    const safe = this._findSafeSpotNear(baseX, baseZ, b, 0.9);
    this.joined = true;
    this.mode = targetMode === 'staff' ? 'staff' : 'zone';
    this.assignedParcel = key;
    this.anchor = { x: safe.x, z: safe.z };
    this.pendingTarget = null;
    if (teleport) {
      this.teleportTo(safe.x, safe.z);
    }
    this._refreshNameplate();
    return { ok: true, key, anchor: { ...this.anchor } };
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
    const safe = this._findSafeSpotNear(sx, sz);
    this.teleportTo(safe.x, safe.z);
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

  _findNextWorkTarget(centerPos, now = 0, claimedKeys = null) {
    if (this.mode === 'staff' || this.mode === 'stroll') return null;
    const radius = this.getWorkRadius();
    const exclude = this._buildExcludeSet(now, claimedKeys);

    // Try up to 4 ripe crop/fish_trap candidates in case the closest trap is isolated in water!
    for (let tries = 0; tries < 4; tries++) {
      const ripe = this.tileGrid?.findNearestRipeTileForHelper?.(centerPos, radius, this.position, exclude);
      if (!ripe) break;
      const rKey = this.getTargetKey(ripe);
      const reach = this._getStopDistForTarget(ripe);
      const plan = findMiyoPath(
        this.position.x,
        this.position.z,
        ripe.x,
        ripe.z,
        (wx, wz) => this._isWalkableForPath(wx, wz),
        { standMaxReach: reach, allowPartial: false, maxRadiusCells: 22, maxExpansions: 520 }
      );
      if (plan && plan.ok) {
        this._path = plan.waypoints;
        this._pathGoal = { x: ripe.x, z: ripe.z };
        this._pathReplanTimer = 0.7;
        return ripe;
      }
      if (rKey) {
        exclude.add(rKey);
        this._unreachableUntil.set(rKey, now + 8.0);
      }
    }

    // 1b. Lv.2+ auto-replant remembered empty `lastCrop` plots once seeds arrive (respecting pause & reserve!)
    const isFrozen = Boolean(
      this.callbacks.isCropsFrozen?.() ?? this.economy?.getCalendarEffects?.().freezeCrops
    );
    const isReplantPaused = Boolean(this.callbacks.isAutoReplantPaused?.());
    const reserveQty = this.callbacks.getSeedReserveQty?.() ?? 0;
    if (this.level >= 2 && !isFrozen && !isReplantPaused && this.tileGrid?.findNearestEmptyReplantTileForHelper) {
      for (let tries = 0; tries < 4; tries++) {
        const emptyPlot = this.tileGrid.findNearestEmptyReplantTileForHelper(
          centerPos,
          radius,
          this.economy.inventory,
          reserveQty,
          this.position,
          exclude
        );
        if (!emptyPlot) break;
        const eKey = this.getTargetKey(emptyPlot);
        const plan = findMiyoPath(
          this.position.x,
          this.position.z,
          emptyPlot.x,
          emptyPlot.z,
          (wx, wz) => this._isWalkableForPath(wx, wz),
          { standMaxReach: 1.95, allowPartial: false, maxRadiusCells: 22, maxExpansions: 520 }
        );
        if (plan && plan.ok) {
          this._path = plan.waypoints;
          this._pathGoal = { x: emptyPlot.x, z: emptyPlot.z };
          this._pathReplanTimer = 0.7;
          return emptyPlot;
        }
        if (eKey) {
          exclude.add(eKey);
          this._unreachableUntil.set(eKey, now + 8.0);
        }
      }
    }

    if (this.level >= 3 && this.oreManager) {
      const ore = this.oreManager.findNearestOwnedMineable(centerPos, radius, this.position);
      if (ore && !exclude.has(`ore:${ore.id}`)) {
        const oreTgt = { kind: 'ore', node: ore, x: ore.x, z: ore.z };
        const plan = findMiyoPath(
          this.position.x,
          this.position.z,
          ore.x,
          ore.z,
          (wx, wz) => this._isWalkableForPath(wx, wz),
          { standMaxReach: 2.85, allowPartial: false, maxRadiusCells: 22, maxExpansions: 520 }
        );
        if (plan && plan.ok) {
          this._path = plan.waypoints;
          this._pathGoal = { x: ore.x, z: ore.z };
          this._pathReplanTimer = 0.7;
          return oreTgt;
        }
        this._unreachableUntil.set(`ore:${ore.id}`, now + 8.0);
      }
    }
    if (this.level >= 3 && this.callbacks.findChoppableTreeForHelper) {
      const tree = this.callbacks.findChoppableTreeForHelper(centerPos, radius, this.position);
      if (tree && !exclude.has(`tree:${tree.id}`)) {
        const treeTgt = { kind: 'tree', tree, x: tree.x, z: tree.z };
        const plan = findMiyoPath(
          this.position.x,
          this.position.z,
          tree.x,
          tree.z,
          (wx, wz) => this._isWalkableForPath(wx, wz),
          { standMaxReach: 2.85, allowPartial: false, maxRadiusCells: 22, maxExpansions: 520 }
        );
        if (plan && plan.ok) {
          this._path = plan.waypoints;
          this._pathGoal = { x: tree.x, z: tree.z };
          this._pathReplanTimer = 0.7;
          return treeTgt;
        }
        this._unreachableUntil.set(`tree:${tree.id}`, now + 8.0);
      }
    }
    return null;
  }

  /**
   * Executes one work action on `target`. Public so automated tests or scripts can trigger reliably.
   */
  getSpeedMultiplier() {
    const mult = this.callbacks.getParcelBonusesAtWorld?.(this.position.x, this.position.z)?.miyoSpeedMult || 1.0;
    return mult > 0 ? mult : 1.0;
  }

  performWorkAction(target, playerPos = null, opts = {}) {
    if (!target) return false;
    const quiet = Boolean(opts.quiet);
    const speedMult = this.getSpeedMultiplier();
    this.workTimer = quiet ? 0 : 0.55;
    this.actionCooldown = this.getTierDef().actionCooldown / speedMult;

    if (target.kind === 'tree' && target.tree && this.callbacks.chopTreeForHelper) {
      const res = this.callbacks.chopTreeForHelper(target.tree, this.level >= 3 ? 2 : 1);
      if (res && res.hit && res.felled) {
        this.economy.addItem('wood', res.woodCount);
        this.economy.stats.miyoChopped = (this.economy.stats.miyoChopped || 0) + 1;
        this.stats.chopped += 1;
        this.lastActionLabel = `벌목 (+${res.woodCount} 목재)`;
        if (!quiet) {
          this.callbacks.onHarvestDrop?.(
            target.tree.x,
            target.tree.y + 1.15,
            target.tree.z,
            'wood',
            res.woodCount,
            () => this.position
          );
          this.callbacks.onWorkDone?.('tree', res, this);
        }
        // Timber stays in bag for buildings & Miyo cloning (never auto-shipped!)
        return true;
      }
      return Boolean(res?.hit);
    }

    if (target.kind === 'ore' && target.node) {
      const res = this.oreManager.mineSpecificNode(target.node, this.level >= 3 ? 2 : 1);
      if (res.hit && res.broken) {
        this.economy.addItem(res.itemId, res.count);
        // Miyo-delegated actions count at 0.5x weight in trade tier score.
        this.economy.stats.miyoMined = (this.economy.stats.miyoMined || 0) + 1;
        this.stats.mined += 1;
        this.lastActionLabel = `광맥 채광 (+${res.count})`;
        if (!quiet) {
          this.callbacks.onHarvestDrop?.(
            res.node.x,
            res.node.y + 0.65,
            res.node.z,
            res.itemId,
            res.count,
            () => this.position
          );
          this.callbacks.onWorkDone?.('ore', res, this);
        }
        // Ores (stone/iron/crystal) stay in bag for construction/upgrades (never auto-shipped!)
        return true;
      }
      return res.hit;
    }

    const isFrozen = Boolean(
      this.callbacks.isCropsFrozen?.() ?? this.economy?.getCalendarEffects?.().freezeCrops
    );
    const isReplantPaused = Boolean(this.callbacks.isAutoReplantPaused?.());
    const reserveQty = this.callbacks.getSeedReserveQty?.() ?? 0;

    if (target.kind === 'replant') {
      if (this.level < 2 || isFrozen || isReplantPaused) return false;
      const rRes = this.tileGrid.replantRememberedTileForHelper(
        target.tx,
        target.tz,
        this.economy.inventory,
        reserveQty
      );
      if (!rRes.ok) return false;
      this.stats.replanted += 1;
      this.lastActionLabel = rRes.cropId === 'pumpkin' ? '호박 자동 파종' : '밀 자동 파종';
      if (!quiet) {
        this.callbacks.onWorkDone?.('replant', rRes, this);
      }
      return true;
    }

    const canReplant = this.level >= 2 && !isFrozen && !isReplantPaused;
    const res = this.tileGrid.harvestTileForHelper(
      target.tx,
      target.tz,
      this.economy.inventory,
      canReplant,
      reserveQty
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
      if (!quiet) {
        const dropY = Math.max(this._sampleGroundY(res.wx, res.wz), -0.45) + (ev.itemId === 'apple' ? 1.8 : 0.35);
        this.callbacks.onHarvestDrop?.(res.wx, dropY, res.wz, ev.itemId, ev.count, () => this.position);
      }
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

    if (!quiet) {
      this.callbacks.onWorkDone?.(res.kind, res, this);
    }
    this._maybeAutoDeposit(playerPos, quiet, res.events);
    return true;
  }

  setAutoShip(enabled) {
    this.autoShip = Boolean(enabled);
    return this.autoShip;
  }

  _maybeAutoDeposit(playerPos, quiet = false, gatheredEvents = []) {
    // Only ship Miyo's own freshly gathered crops/fish (never player's bag, wood/ores, or active quest reserves)
    if (!this.autoShip || !Array.isArray(gatheredEvents) || gatheredEvents.length === 0) return;
    const allowed = this.mode === 'zone' || (this.mode === 'assist' && this.level >= 3);
    if (!allowed) return;
    const center = this._getWorkCenter(playerPos || this.position);
    const bin = this.tileGrid?.findNearestShippingBin?.(center, this.getWorkRadius() + 6);
    if (!bin) return;
    const barnBonus = this.callbacks.getParcelBonusesAtWorld?.(bin.x, bin.z)?.shippingBonus || 0;
    const res = this.economy.depositMiyoGatheredToShippingBin(gatheredEvents, barnBonus);
    if (res.count > 0) {
      this.stats.shipped += res.count;
      this.lastActionLabel = `출하 투입 (${res.count}개)`;
      if (!quiet) this.callbacks.onAutoShip?.(res, bin, this);
    }
  }

  /**
   * Lightweight off-chunk simulation tick (zero mesh/particle overhead).
   */
  tickOffchunk(dt) {
    if (!this.joined || this.mode !== 'zone') return false;
    this.offchunkCooldown -= dt;
    if (this.offchunkCooldown > 0) return false;
    this.offchunkCooldown = this.level >= 3 ? 6.0 : this.level >= 2 ? 8.0 : 10.5;
    const center = this.anchor || this.position;
    const tgt = this._findNextWorkTarget(center);
    if (!tgt) return false;
    return this.performWorkAction(tgt, center, { quiet: true });
  }

  _pickOffDutySpot(center, claimedOffDutyKeys = null) {
    const spots = this.tileGrid?.getOffDutySpotsNear?.(center, 28) || [];
    const benches = spots.filter((s) => s.kind === 'bench' && !(claimedOffDutyKeys && claimedOffDutyKeys.has(s.key)));
    const lamps = spots.filter((s) => s.kind === 'lamp');
    const piers = spots.filter((s) => s.kind === 'pier' && !(claimedOffDutyKeys && claimedOffDutyKeys.has(s.key)));

    const idSeed = (this.id.charCodeAt(0) - 65) + this._offDutyCycle++;
    const orderedBuckets = [];
    if (benches.length > 0) orderedBuckets.push(benches);
    if (lamps.length > 0) orderedBuckets.push(lamps);
    if (piers.length > 0) orderedBuckets.push(piers);

    if (orderedBuckets.length > 0) {
      const bucket = orderedBuckets[idSeed % orderedBuckets.length];
      const pick = bucket[Math.floor(idSeed / orderedBuckets.length) % bucket.length];
      if (pick.kind === 'lamp') {
        // Stand slightly beside the glowing street lamp, facing inward to chat under the warm halo
        const ang = ((this.id.charCodeAt(0) * 1.9 + this._offDutyCycle * 1.1) % (Math.PI * 2));
        const sx = pick.x + Math.cos(ang) * 1.35;
        const sz = pick.z + Math.sin(ang) * 1.35;
        const safe = this._findSafeSpotNear(sx, sz, null, 0.45);
        return {
          kind: 'lamp',
          key: `${pick.key}:${this.id}`,
          x: safe.x,
          z: safe.z,
          lookYaw: Math.atan2(pick.x - safe.x, pick.z - safe.z),
          timer: 18 + (idSeed % 6),
          seated: false,
        };
      }
      if (pick.kind === 'bench') {
        return {
          kind: 'bench',
          key: pick.key,
          x: pick.x,
          z: pick.z,
          lookYaw: pick.lookYaw,
          timer: 20 + (idSeed % 8),
          seated: false,
        };
      }
      return {
        kind: 'pier',
        key: pick.key,
        x: pick.x,
        z: pick.z,
        lookYaw: pick.lookYaw,
        timer: 18 + (idSeed % 7),
        seated: false,
      };
    }

    // Fallback: cozy evening stroll point near village / anchor
    const ang = ((this.id.charCodeAt(0) * 1.3 + this._offDutyCycle * 2.1) % (Math.PI * 2));
    const r = 3.2 + (idSeed % 4) * 1.8;
    const safe = this._findSafeSpotNear(center.x + Math.cos(ang) * r, center.z + Math.sin(ang) * r, null, 0.65);
    return {
      kind: 'plaza',
      key: `plaza:${this.id}:${this._offDutyCycle}`,
      x: safe.x,
      z: safe.z,
      lookYaw: ang + Math.PI,
      timer: 12 + (idSeed % 6),
      seated: false,
    };
  }

  update(
    dt,
    elapsedTime,
    playerPos,
    playerYaw = 0,
    paused = false,
    followIndex = 0,
    claimedKeys = null,
    dayPhase = 'day',
    claimedOffDutyKeys = null
  ) {
    const distToPlayer = this.getDistanceTo(playerPos);
    const isStationaryMode = this.mode === 'zone' || this.mode === 'staff';
    this.isFarCulled = isStationaryMode && distToPlayer > 140;

    if (this.isFarCulled) {
      this.group.visible = false;
      if (!paused && dayPhase !== 'dusk' && dayPhase !== 'night') this.tickOffchunk(dt);
      return;
    }
    this.group.visible = true;

    // Distance-based nameplate auto-shrink / auto-hide for clean visuals with multiple clones
    if (this.label && this.camera) {
      if (distToPlayer > 42) {
        this.label.visible = false;
      } else {
        this.label.visible = true;
        // Compensate parent group Y-rotation so nameplate always faces camera upright & unmirrored!
        this.label.quaternion.setFromAxisAngle(this._upAxis, -this.yaw).multiply(this.camera.quaternion);
        const t = Math.max(0, Math.min(1, (distToPlayer - 18) / 24));
        const sc = 1.0 - t * 0.28;
        this.label.scale.set(sc, sc, 1);
        this.labelMat.opacity = 1.0 - t * 0.5;
      }
    }
    if (paused) return;

    const tier = this.getTierDef();
    if (this.workTimer > 0) this.workTimer = Math.max(0, this.workTimer - dt);
    if (this.actionCooldown > 0) this.actionCooldown = Math.max(0, this.actionCooldown - dt);
    if (this.scanCooldown > 0) this.scanCooldown = Math.max(0, this.scanCooldown - dt);
    if (this._pathReplanTimer > 0) this._pathReplanTimer = Math.max(0, this._pathReplanTimer - dt);

    // 1. Determine movement goal (in-game Dusk/Night Off-Duty vs Daytime Work)
    const isOffDutyPhase = (dayPhase === 'dusk' || dayPhase === 'night') && this.joined && isStationaryMode;
    let goalX = this.position.x;
    let goalZ = this.position.z;
    let stopDist = 0.2;

    if (isOffDutyPhase) {
      if (this.pendingTarget) {
        this.pendingTarget = null;
        this._clearPath();
      }
      const center = this.anchor || this.position;
      if (!this.offDuty || this.offDuty.timer <= 0) {
        this.offDuty = this._pickOffDutySpot(center, claimedOffDutyKeys);
        this._clearPath();
        this._refreshNameplate();
      } else {
        this.offDuty.timer -= dt;
      }
      goalX = this.offDuty.x;
      goalZ = this.offDuty.z;
      stopDist = this.offDuty.kind === 'bench' ? 0.35 : 0.75;
    } else {
      if (this.offDuty) {
        this.offDuty = null;
        this._clearPath();
        this._refreshNameplate();
      }
      if (this.mode === 'staff') {
        const anchor = this.anchor || this.position;
        goalX = anchor.x;
        goalZ = anchor.z;
        stopDist = 0.9;
      } else if (this.joined && this.mode !== 'stroll') {
      const workCenter = this._getWorkCenter(playerPos);
      if (!this.pendingTarget && this.scanCooldown <= 0) {
        this.scanCooldown = 0.35;
        this.pendingTarget = this._findNextWorkTarget(workCenter, elapsedTime, claimedKeys);
      }
      // Validate existing target still exists / is ripe / inside radius
      if (this.pendingTarget) {
        const pt = this.pendingTarget;
        const outOfRange = Math.hypot(pt.x - workCenter.x, pt.z - workCenter.z) > this.getWorkRadius() + 4;
        if (outOfRange) {
          this.pendingTarget = null;
          this._clearPath();
        } else if (pt.kind === 'ore') {
          if (!pt.node || pt.node.mined) {
            this.pendingTarget = null;
            this._clearPath();
          }
        } else if (pt.kind === 'tree') {
          if (!pt.tree || this.callbacks.isTreeChopped?.(pt.tree)) {
            this.pendingTarget = null;
            this._clearPath();
          }
        } else if (pt.kind === 'replant') {
          const tile = this.tileGrid.getTile(pt.tx, pt.tz);
          const isFrozen = Boolean(
            this.callbacks.isCropsFrozen?.() ?? this.economy?.getCalendarEffects?.().freezeCrops
          );
          const isPaused = Boolean(this.callbacks.isAutoReplantPaused?.());
          const reserveQty = this.callbacks.getSeedReserveQty?.() ?? 0;
          const seedId = pt.seedId || this.tileGrid.getSeedIdForCrop?.(tile?.meta?.lastCrop);
          if (
            !tile ||
            tile.floor !== 'tilled_soil' ||
            tile.obj ||
            !tile.meta?.lastCrop ||
            isFrozen ||
            isPaused ||
            !seedId ||
            (this.economy.inventory[seedId] || 0) <= reserveQty
          ) {
            this.pendingTarget = null;
            this._clearPath();
          }
        } else {
          const tile = this.tileGrid.getTile(pt.tx, pt.tz);
          if (!this.tileGrid._isRipeHarvestable(tile)) {
            this.pendingTarget = null;
            this._clearPath();
          }
        }
      }

      if (this.pendingTarget) {
        goalX = this.pendingTarget.x;
        goalZ = this.pendingTarget.z;
        stopDist = this._getStopDistForTarget(this.pendingTarget);
      } else if (this.mode === 'zone' && this.anchor) {
        goalX = this.anchor.x;
        goalZ = this.anchor.z;
        stopDist = 2.4;
      } else {
        // Neat fan formation behind player when multiple Miyos follow!
        // On narrow bridges/piers, stay close behind player center so we don't target water beside the pier!
        const row = Math.floor(followIndex / 4);
        const col = followIndex % 4;
        const side = (col === 0 ? 1 : col === 1 ? -1 : col === 2 ? 2 : -2) * 1.45;
        const back = 2.0 + row * 1.6;
        const fanX = playerPos.x - Math.sin(playerYaw) * back + Math.cos(playerYaw) * side;
        const fanZ = playerPos.z - Math.cos(playerYaw) * back - Math.sin(playerYaw) * side;
        if (this._isWalkableForPath(fanX, fanZ)) {
          goalX = fanX;
          goalZ = fanZ;
        } else {
          goalX = playerPos.x;
          goalZ = playerPos.z;
        }
        stopDist = 1.55;
      }
      } else {
        // Stroll mode: fan beside player (fallback to player pos on narrow piers/bridges)
        const side = (followIndex % 2 === 0 ? -1 : 1) * (1.5 + Math.floor(followIndex / 2) * 1.3);
        const back = 1.8 + Math.floor(followIndex / 3) * 1.4;
        const fanX = playerPos.x - Math.sin(playerYaw) * back + Math.cos(playerYaw) * side;
        const fanZ = playerPos.z - Math.cos(playerYaw) * back - Math.sin(playerYaw) * side;
        if (this._isWalkableForPath(fanX, fanZ)) {
          goalX = fanX;
          goalZ = fanZ;
        } else {
          goalX = playerPos.x;
          goalZ = playerPos.z;
        }
        stopDist = 1.45;
      }
    }

    // Soft catch-up teleport if player warped far away in follow/stroll mode
    if (!isStationaryMode && distToPlayer > 52) {
      this.summonToPlayer(playerPos, playerYaw);
      this._clearPath();
    }

    // 2. Smooth A* Path-Guided Locomotion
    const directDist = Math.hypot(goalX - this.position.x, goalZ - this.position.z);

    if (directDist > stopDist) {
      if (this.offDuty) this.offDuty.seated = false;
      const walkFn = (wx, wz) => this._isWalkableForPath(wx, wz);

      // Pop any waypoints we've already reached
      while (
        this._path.length > 0 &&
        Math.hypot(this._path[0].x - this.position.x, this._path[0].z - this.position.z) <= 0.52
      ) {
        this._path.shift();
      }

      const goalMoved =
        !this._pathGoal || Math.hypot(goalX - this._pathGoal.x, goalZ - this._pathGoal.z) > 1.75;

      // Fast bypass: if direct line to goal is completely clear & walkable, walk straight!
      const directWalkable =
        !this._isBlockedWater(goalX, goalZ) &&
        hasClearLine(this.position.x, this.position.z, goalX, goalZ, walkFn, 0.55);

      if (directWalkable) {
        this._path = [{ x: goalX, z: goalZ }];
        this._pathGoal = { x: goalX, z: goalZ };
      } else if (this._path.length === 0 || (goalMoved && this._pathReplanTimer <= 0)) {
        this._pathReplanTimer = 0.5;
        const plan = findMiyoPath(this.position.x, this.position.z, goalX, goalZ, walkFn, {
          standMaxReach: Math.max(stopDist, 3.25),
          allowPartial: !this.pendingTarget,
          maxRadiusCells: 28,
          maxExpansions: 1100,
        });
        if (plan && plan.ok && plan.waypoints.length > 0) {
          this._path = plan.waypoints;
          this._pathGoal = { x: goalX, z: goalZ };
        } else if (this.pendingTarget) {
          // Work target genuinely unreachable (e.g. isolated trap in water with no pier)
          this._markTargetUnreachable(this.pendingTarget, elapsedTime, 8.0);
          this.pendingTarget = null;
          this._clearPath();
        } else {
          this._path = [];
          this._pathGoal = { x: goalX, z: goalZ };
        }
      }

      const nextWp = this._path.length > 0 ? this._path[0] : null;
      let moved = false;

      if (nextWp) {
        const wdx = nextWp.x - this.position.x;
        const wdz = nextWp.z - this.position.z;
        const wdist = Math.hypot(wdx, wdz);
        if (wdist > 0.05) {
          const speedMult = this.getSpeedMultiplier();
          const baseSpeed = directDist > 10 ? tier.speed * 1.4 : tier.speed;
          const moveSpeed = baseSpeed * speedMult;
          const step = Math.min(wdist, moveSpeed * dt);
          const stepX = (wdx / wdist) * step;
          const stepZ = (wdz / wdist) * step;
          const candX = this.position.x + stepX;
          const candZ = this.position.z + stepZ;

          if (this._isWalkableForPath(candX, candZ)) {
            this.position.x = candX;
            this.position.z = candZ;
            moved = true;
          } else if (this._isWalkableForPath(candX, this.position.z)) {
            this.position.x = candX;
            moved = true;
          } else if (this._isWalkableForPath(this.position.x, candZ)) {
            this.position.z = candZ;
            moved = true;
          } else {
            // Try perpendicular sidestep around tight corner (e.g. lamp post or apple tree trunk)
            const px = -wdz / wdist;
            const pz = wdx / wdist;
            for (const side of [1, -1]) {
              const sx = this.position.x + px * step * side;
              const sz = this.position.z + pz * step * side;
              if (this._isWalkableForPath(sx, sz)) {
                this.position.x = sx;
                this.position.z = sz;
                moved = true;
                break;
              }
            }
          }

          if (moved) {
            const targetYaw = Math.atan2(wdx, wdz);
            let diff = targetYaw - this.yaw;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            this.yaw += diff * Math.min(1, dt * 10);
            this.walkCycle += dt * (moveSpeed * 2.1);
          }
        }
      }

      this.isMoving = moved;

      // Stuck detector: force replan if little progress made over 0.45s
      const progDist = Math.hypot(
        this.position.x - this._lastProgressPos.x,
        this.position.z - this._lastProgressPos.z
      );
      if (progDist > 0.22) {
        this._lastProgressPos.x = this.position.x;
        this._lastProgressPos.z = this.position.z;
        this._stuckTimer = 0;
      } else {
        this._stuckTimer += dt;
        if (this._stuckTimer > 0.45 && this._pathReplanTimer <= 0) {
          this._path = [];
          this._pathGoal = null;
          this._pathReplanTimer = 0.25;
        }
        if (this._stuckTimer > 1.8 && this.pendingTarget) {
          this._markTargetUnreachable(this.pendingTarget, elapsedTime, 8.0);
          this.pendingTarget = null;
          this._clearPath();
        } else if (this._stuckTimer > 2.2 && this.offDuty) {
          // Pick a different cozy evening spot if blocked
          this.offDuty.timer = 0;
          this._clearPath();
        }
      }
    } else {
      this.isMoving = false;
      this._clearPath();
      if (this.offDuty) {
        this.offDuty.seated = this.offDuty.kind === 'bench';
        let diff = (this.offDuty.lookYaw || 0) - this.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        this.yaw += diff * Math.min(1, dt * 8);
      }
      // Execute pending work action when in range!
      if (this.pendingTarget && this.actionCooldown <= 0) {
        const tgt = this.pendingTarget;
        this.yaw = Math.atan2(tgt.x - this.position.x, tgt.z - this.position.z);
        this.performWorkAction(tgt, playerPos);
        const done =
          (tgt.kind !== 'ore' && tgt.kind !== 'tree') ||
          (tgt.kind === 'ore' && tgt.node?.mined) ||
          (tgt.kind === 'tree' && this.callbacks.isTreeChopped?.(tgt.tree));
        if (done) {
          this.pendingTarget = null;
          this._clearPath();
        }
      }
    }

    const isSeated = Boolean(this.offDuty && this.offDuty.seated);
    const seatOffset = isSeated ? 0.16 : 0;
    const groundY = Math.max(this._sampleGroundY(this.position.x, this.position.z), -0.45) + seatOffset;
    this.position.y += (groundY - this.position.y) * Math.min(1, dt * 14);
    this.group.position.copy(this.position);
    this.group.rotation.y = this.yaw;

    // 3. Cute procedural animation (walking swing + seated bench pose + lamp chat + bunny ear bounce)
    if (this.isMoving) {
      const s = Math.sin(this.walkCycle);
      this.leftLegPivot.rotation.x = s * 0.55;
      this.rightLegPivot.rotation.x = -s * 0.55;
      this.leftArmPivot.rotation.x = -s * 0.42;
      this.rightArmPivot.rotation.x = this.workTimer > 0 ? -1.1 + Math.sin(elapsedTime * 18) * 0.45 : s * 0.28;
      this.bodyPivot.position.y = Math.abs(Math.cos(this.walkCycle)) * 0.05;
      this.leftEarPivot.rotation.x = Math.sin(this.walkCycle * 1.1) * 0.14 - 0.06;
      this.rightEarPivot.rotation.x = Math.sin(this.walkCycle * 1.1 + 0.4) * 0.14 - 0.06;
    } else if (isSeated) {
      // Relaxed seated pose on wood_bench facing outward along bench yaw
      this.leftLegPivot.rotation.x += (-1.28 - this.leftLegPivot.rotation.x) * Math.min(1, dt * 10);
      this.rightLegPivot.rotation.x += (-1.28 - this.rightLegPivot.rotation.x) * Math.min(1, dt * 10);
      this.leftArmPivot.rotation.x += (-0.32 - this.leftArmPivot.rotation.x) * Math.min(1, dt * 8);
      this.rightArmPivot.rotation.x += (-0.32 - this.rightArmPivot.rotation.x) * Math.min(1, dt * 8);
      this.bodyPivot.position.y = -0.14 + Math.sin(elapsedTime * 2.0) * 0.015;
      this.leftEarPivot.rotation.x = Math.sin(elapsedTime * 1.8) * 0.06;
      this.rightEarPivot.rotation.x = Math.sin(elapsedTime * 1.8 + 0.5) * 0.06;
    } else {
      this.leftLegPivot.rotation.x *= Math.pow(0.05, dt);
      this.rightLegPivot.rotation.x *= Math.pow(0.05, dt);
      this.bodyPivot.position.y = Math.sin(elapsedTime * 2.6) * 0.02;
      this.leftEarPivot.rotation.x = Math.sin(elapsedTime * 2.0) * 0.04;
      this.rightEarPivot.rotation.x = Math.sin(elapsedTime * 2.0 + 0.6) * 0.04;
      if (this.workTimer > 0) {
        this.leftArmPivot.rotation.x = -0.75 + Math.sin(elapsedTime * 18) * 0.5;
        this.rightArmPivot.rotation.x = -0.95 + Math.sin(elapsedTime * 18 + 0.9) * 0.42;
      } else if (this.offDuty && this.offDuty.kind === 'lamp') {
        // Gentle cheerful evening chat gesture beneath street lamp
        this.leftArmPivot.rotation.x = -0.25 + Math.sin(elapsedTime * 3.2) * 0.16;
        this.rightArmPivot.rotation.x = -0.3 + Math.cos(elapsedTime * 2.8) * 0.18;
      } else {
        this.leftArmPivot.rotation.x *= Math.pow(0.05, dt);
        this.rightArmPivot.rotation.x *= Math.pow(0.05, dt);
      }
    }
  }
}
