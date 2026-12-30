import * as THREE from 'three';
import { WORLD_CONFIG } from '../config/constants.js';
import { getPalette } from '../config/palettes.js';
import { getProceduralTextures } from '../engine/proceduralTextures.js';

const TILE_SIZE = WORLD_CONFIG.TILE_SIZE; // 2.5u
const PIER_DECK_Y = -0.32; // Smoothly above river waterLevel (-0.9u)
const MAX_INSTANCES = 1024;

export function tileKey(tx, tz) {
  return `${tx},${tz}`;
}

export function worldToTile(x, z) {
  return [Math.floor(x / TILE_SIZE), Math.floor(z / TILE_SIZE)];
}

export function tileToWorldCenter(tx, tz) {
  return [(tx + 0.5) * TILE_SIZE, (tz + 0.5) * TILE_SIZE];
}

/**
 * 2-Layer Delta Tile Grid (2.5 x 2.5 u) with InstancedMesh Batching.
 *
 * Layer 1 (floor): 'tilled_soil' | 'stone_path' | 'wooden_pier'
 * Layer 2 (obj):   'wheat' (stage 0=seed, 1=sprout, 2=ripe) | 'shipping_bin'
 *
 * Every tile type renders via ONE shared InstancedMesh -> ultra-low WebGL draw calls!
 */
export class TileGridSystem {
  constructor(worldRoot, terrain, parcelSystem, macro) {
    this.worldRoot = worldRoot;
    this.terrain = terrain;
    this.parcelSystem = parcelSystem;
    this.macro = macro;

    // Delta map: "tx,tz" -> { floor, obj, stage, watered, meta }
    this.tiles = new Map();
    this._dummy = new THREE.Object3D();

    this.group = new THREE.Group();
    this.group.name = 'delta_tile_grid';
    this.worldRoot.add(this.group);

    this._buildInstancedPools();
    this._buildHighlightCursor();
  }

  _buildInstancedPools() {
    const tex = getProceduralTextures();
    const pal = getPalette(this.macro?.palette || 'pastoralValley');

    // 1. Tilled Soil slab (2.42 x 0.16 x 2.42)
    const soilGeom = new THREE.BoxGeometry(2.42, 0.18, 2.42);
    const soilMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: tex.soil.map,
      bumpMap: tex.soil.bumpMap,
      bumpScale: 0.16,
      roughness: 0.94,
    });
    this.soilInst = new THREE.InstancedMesh(soilGeom, soilMat, MAX_INSTANCES);
    this.soilInst.receiveShadow = true;
    this.soilInst.frustumCulled = false;
    this.soilInst.count = 0;

    // 2. Stone Path slab (+35% move speed!)
    const pathGeom = new THREE.BoxGeometry(2.46, 0.14, 2.46);
    const pathMat = new THREE.MeshStandardMaterial({
      color: 0xf0eee8,
      map: tex.cobble.map,
      bumpMap: tex.cobble.bumpMap,
      bumpScale: 0.14,
      roughness: 0.88,
    });
    this.pathInst = new THREE.InstancedMesh(pathGeom, pathMat, MAX_INSTANCES);
    this.pathInst.receiveShadow = true;
    this.pathInst.frustumCulled = false;
    this.pathInst.count = 0;

    // 3. Wooden Pier Deck + Support Pilings (2 InstancedMeshes)
    const pierDeckGeom = new THREE.BoxGeometry(2.48, 0.2, 2.48);
    const pierMat = new THREE.MeshStandardMaterial({
      color: pal.woodWarm,
      map: tex.wood.map,
      bumpMap: tex.wood.bumpMap,
      bumpScale: 0.12,
      flatShading: true,
      roughness: 0.85,
    });
    this.pierDeckInst = new THREE.InstancedMesh(pierDeckGeom, pierMat, MAX_INSTANCES);
    this.pierDeckInst.receiveShadow = true;
    this.pierDeckInst.castShadow = true;
    this.pierDeckInst.frustumCulled = false;
    this.pierDeckInst.count = 0;

    const postGeom = new THREE.CylinderGeometry(0.12, 0.14, 2.4, 5);
    const postMat = new THREE.MeshStandardMaterial({
      color: pal.woodDark,
      flatShading: true,
      roughness: 0.9,
    });
    this.pierPostInst = new THREE.InstancedMesh(postGeom, postMat, MAX_INSTANCES);
    this.pierPostInst.frustumCulled = false;
    this.pierPostInst.count = 0;

    // 4. Wheat Crop Stages 0 (seed), 1 (sprout), 2 (golden ripe!)
    const seedGeom = new THREE.ConeGeometry(0.26, 0.24, 5);
    seedGeom.translate(0, 0.12, 0);
    const seedMat = new THREE.MeshStandardMaterial({
      color: 0x99b854,
      flatShading: true,
      roughness: 0.85,
    });
    this.wheatSeedInst = new THREE.InstancedMesh(seedGeom, seedMat, MAX_INSTANCES);
    this.wheatSeedInst.frustumCulled = false;
    this.wheatSeedInst.count = 0;

    const sproutGeom = new THREE.ConeGeometry(0.45, 0.72, 6);
    sproutGeom.translate(0, 0.36, 0);
    const sproutMat = new THREE.MeshStandardMaterial({
      color: pal.wheatGreen,
      flatShading: true,
      roughness: 0.82,
    });
    this.wheatSproutInst = new THREE.InstancedMesh(sproutGeom, sproutMat, MAX_INSTANCES);
    this.wheatSproutInst.frustumCulled = false;
    this.wheatSproutInst.count = 0;

    // Ripe Wheat: lush golden cluster (merged 4 stalks in 1 geometry -> 1 draw call!)
    const ripeGeom = this._buildWheatClusterGeometry();
    const ripeMat = new THREE.MeshStandardMaterial({
      color: pal.wheatGold,
      emissive: 0x5c4208,
      emissiveIntensity: 0.24,
      flatShading: true,
      roughness: 0.72,
    });
    this.wheatRipeInst = new THREE.InstancedMesh(ripeGeom, ripeMat, MAX_INSTANCES);
    this.wheatRipeInst.castShadow = true;
    this.wheatRipeInst.frustumCulled = false;
    this.wheatRipeInst.count = 0;

    // 5. Shipping Bin (sturdy wooden crate + gold rim)
    const binGeom = new THREE.BoxGeometry(1.75, 1.12, 1.38);
    binGeom.translate(0, 0.56, 0);
    const binMat = new THREE.MeshStandardMaterial({
      color: 0x8f623c,
      map: tex.wood.map,
      bumpMap: tex.wood.bumpMap,
      bumpScale: 0.12,
      flatShading: true,
      roughness: 0.82,
    });
    this.binInst = new THREE.InstancedMesh(binGeom, binMat, 128);
    this.binInst.castShadow = true;
    this.binInst.receiveShadow = true;
    this.binInst.frustumCulled = false;
    this.binInst.count = 0;

    const binLidGeom = new THREE.BoxGeometry(1.88, 0.16, 1.5);
    binLidGeom.translate(0, 1.16, 0);
    const binLidMat = new THREE.MeshStandardMaterial({
      color: 0xdcb45c,
      flatShading: true,
      roughness: 0.55,
      metalness: 0.2,
    });
    this.binLidInst = new THREE.InstancedMesh(binLidGeom, binLidMat, 128);
    this.binLidInst.frustumCulled = false;
    this.binLidInst.count = 0;

    this.group.add(
      this.soilInst,
      this.pathInst,
      this.pierDeckInst,
      this.pierPostInst,
      this.wheatSeedInst,
      this.wheatSproutInst,
      this.wheatRipeInst,
      this.binInst,
      this.binLidInst
    );
  }

  _buildWheatClusterGeometry() {
    const offsets = [
      [-0.55, -0.55],
      [0.55, -0.55],
      [-0.55, 0.55],
      [0.55, 0.55],
      [0, 0],
    ];
    const positions = [];
    const normals = [];
    const tmp = new THREE.Vector3();
    for (const [ox, oz] of offsets) {
      const stalk = new THREE.ConeGeometry(0.38, 1.28, 5);
      const nonIdx = stalk.toNonIndexed();
      const pos = nonIdx.attributes.position;
      const norm = nonIdx.attributes.normal;
      for (let i = 0; i < pos.count; i++) {
        tmp.fromBufferAttribute(pos, i);
        positions.push(tmp.x + ox, tmp.y + 0.64, tmp.z + oz);
        normals.push(norm.getX(i), norm.getY(i), norm.getZ(i));
      }
      nonIdx.dispose();
      stalk.dispose();
    }
    const merged = new THREE.BufferGeometry();
    merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    merged.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    return merged;
  }

  _buildHighlightCursor() {
    // Supports up to 9 preview cells (3x3 upgraded tool)
    this.cursorGroup = new THREE.Group();
    this.cursorCells = [];
    const planeGeom = new THREE.PlaneGeometry(TILE_SIZE - 0.08, TILE_SIZE - 0.08);
    planeGeom.rotateX(-Math.PI / 2);

    const edgesGeom = new THREE.EdgesGeometry(new THREE.BoxGeometry(TILE_SIZE - 0.06, 0.16, TILE_SIZE - 0.06));

    for (let i = 0; i < 9; i++) {
      const cell = new THREE.Group();
      const fillMat = new THREE.MeshBasicMaterial({
        color: 0x5df2a8,
        transparent: true,
        opacity: 0.24,
        depthWrite: false,
      });
      const fill = new THREE.Mesh(planeGeom, fillMat);
      fill.position.y = 0.08;
      cell.add(fill);

      const lineMat = new THREE.LineBasicMaterial({
        color: 0x8cffc4,
        transparent: true,
        opacity: 0.95,
      });
      const wire = new THREE.LineSegments(edgesGeom, lineMat);
      wire.position.y = 0.14;
      cell.add(wire);

      cell.visible = false;
      this.cursorGroup.add(cell);
      this.cursorCells.push({ group: cell, fillMat, lineMat });
    }
    this.worldRoot.add(this.cursorGroup);
  }

  seedStarterTiles() {
    // Place 1 starter Shipping Bin beside the farm clearing + a small neat stone walkway from cottage!
    const binTile = worldToTile(-11, -3);
    this.tiles.set(tileKey(binTile[0], binTile[1]), {
      floor: 'stone_path',
      obj: 'shipping_bin',
      stage: 0,
      watered: false,
    });
    // Small welcoming stone path strip in front of home cottage
    for (let tz = -4; tz <= -1; tz++) {
      const k = tileKey(-7, tz);
      if (!this.tiles.has(k)) {
        this.tiles.set(k, { floor: 'stone_path', obj: null, stage: 0, watered: false });
      }
    }
    // 4 pre-tilled demo farmland tiles (2 with ripe wheat ready to harvest, 2 empty to plant!)
    const demoFarm = [
      [-6, 3, 'wheat', 2],
      [-5, 3, 'wheat', 2],
      [-6, 4, null, 0],
      [-5, 4, null, 0],
    ];
    for (const [tx, tz, obj, stage] of demoFarm) {
      this.tiles.set(tileKey(tx, tz), {
        floor: 'tilled_soil',
        obj,
        stage,
        watered: false,
      });
    }
    this.rebuildVisuals();
  }

  loadState(savedTiles) {
    this.tiles.clear();
    if (savedTiles && typeof savedTiles === 'object') {
      for (const [k, v] of Object.entries(savedTiles)) {
        if (v && (v.floor || v.obj)) {
          this.tiles.set(k, {
            floor: v.floor || null,
            obj: v.obj || null,
            stage: Number(v.stage || 0),
            watered: Boolean(v.watered),
          });
        }
      }
    } else {
      this.seedStarterTiles();
      return;
    }
    this.rebuildVisuals();
  }

  serialize() {
    const out = {};
    for (const [k, v] of this.tiles.entries()) {
      if (v.floor || v.obj) {
        out[k] = { floor: v.floor, obj: v.obj, stage: v.stage || 0 };
      }
    }
    return out;
  }

  getTile(tx, tz) {
    return this.tiles.get(tileKey(tx, tz)) || null;
  }

  getTileAtWorld(x, z) {
    const [tx, tz] = worldToTile(x, z);
    return this.getTile(tx, tz);
  }

  isOnStonePath(x, z) {
    const t = this.getTileAtWorld(x, z);
    return Boolean(t && t.floor === 'stone_path');
  }

  /**
   * Used by TerrainEngine.getHeight(x, z) so the player walks smoothly across placed wooden piers!
   */
  getPierDeckHeight(x, z) {
    const [tx, tz] = worldToTile(x, z);
    const t = this.getTile(tx, tz);
    if (t && t.floor === 'wooden_pier') {
      return PIER_DECK_Y + 0.1;
    }
    return -Infinity;
  }

  isMaskedByPlayer(wx, wz) {
    const [tx, tz] = worldToTile(wx, wz);
    for (let ox = -1; ox <= 1; ox++) {
      for (let oz = -1; oz <= 1; oz++) {
        if (this.tiles.has(tileKey(tx + ox, tz + oz))) return true;
      }
    }
    return false;
  }

  getShippingBinColliders() {
    const list = [];
    for (const [k, t] of this.tiles.entries()) {
      if (t.obj !== 'shipping_bin') continue;
      const [tx, tz] = k.split(',').map(Number);
      const [wx, wz] = tileToWorldCenter(tx, tz);
      list.push({ type: 'box', x: wx, z: wz, halfW: 0.92, halfD: 0.74, yaw: 0 });
    }
    return list;
  }

  findNearestShippingBin(pos, maxDist = 3.6) {
    let best = null;
    let bestDist = maxDist;
    for (const [k, t] of this.tiles.entries()) {
      if (t.obj !== 'shipping_bin') continue;
      const [tx, tz] = k.split(',').map(Number);
      const [wx, wz] = tileToWorldCenter(tx, tz);
      const d = Math.hypot(pos.x - wx, pos.z - wz);
      if (d <= bestDist) {
        bestDist = d;
        best = { tx, tz, x: wx, z: wz, dist: d };
      }
    }
    return best;
  }

  _isBlockingHubStructure(wx, wz) {
    const hub = this.macro?.pois?.[0];
    if (!hub) return false;
    for (const lm of hub.landmarks || []) {
      if (Math.hypot(wx - lm.x, wz - lm.z) < 5.6) return true;
    }
    if (this.macro.bedSpot && Math.hypot(wx - this.macro.bedSpot.x, wz - this.macro.bedSpot.z) < 2.6) {
      return true;
    }
    return false;
  }

  _hasAdjacentPier(tx, tz) {
    const dirs = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    for (const [dx, dz] of dirs) {
      const n = this.getTile(tx + dx, tz + dz);
      if (n && n.floor === 'wooden_pier') return true;
    }
    return false;
  }

  _isWaterOrShoreForPier(tx, tz) {
    const [wx, wz] = tileToWorldCenter(tx, tz);
    const wInfo = this.terrain.getWaterInfo(wx, wz);
    if (wInfo.hasWater || wInfo.groundY <= 0.85) return true;
    if (this._hasAdjacentPier(tx, tz) && wInfo.groundY <= 1.55) return true;
    // Check 4 neighbors for water edge so shore anchor tile can always connect!
    for (const [dx, dz] of [
      [TILE_SIZE, 0],
      [-TILE_SIZE, 0],
      [0, TILE_SIZE],
      [0, -TILE_SIZE],
    ]) {
      const nw = this.terrain.getWaterInfo(wx + dx, wz + dz);
      if (nw.hasWater && wInfo.groundY <= 1.4) return true;
    }
    return false;
  }

  /**
   * Evaluates whether `slotId` can act on tile `(tx, tz)`.
   * Returns { valid, mode: 'valid'|'interact'|'invalid', reason }
   */
  evaluateTileAction(tx, tz, slotId, inventory) {
    const [wx, wz] = tileToWorldCenter(tx, tz);
    if (!this.parcelSystem.isWorldPosOwned(wx, wz)) {
      return { valid: false, mode: 'invalid', reason: '미소유 영토 구획입니다 (세라에게 소유권 구매)' };
    }

    const existing = this.getTile(tx, tz);
    const wInfo = this.terrain.getWaterInfo(wx, wz);
    const slope = this.terrain.getSlopeDeg(wx, wz);
    const blockedHub = this._isBlockingHubStructure(wx, wz);

    if (slotId === 'hoe') {
      if (blockedHub) return { valid: false, mode: 'invalid', reason: '건물 주변은 개간할 수 없습니다' };
      if (wInfo.submerged || wInfo.groundY < -0.25) {
        return { valid: false, mode: 'invalid', reason: '물 위는 괭이로 개간할 수 없습니다' };
      }
      if (slope > WORLD_CONFIG.MAX_TILE_SLOPE_DEG) {
        return { valid: false, mode: 'invalid', reason: `경사 ${slope.toFixed(0)}° (15° 이하 평지만 개간 가능)` };
      }
      if (existing && (existing.floor === 'tilled_soil' || existing.floor === 'wooden_pier' || existing.obj)) {
        return { valid: false, mode: 'invalid', reason: '이미 개간되었거나 설치물이 있습니다' };
      }
      return { valid: true, mode: 'valid', reason: '경작지 개간' };
    }

    if (slotId === 'scythe') {
      if (!existing) return { valid: false, mode: 'invalid', reason: '수확하거나 철거할 타일이 없습니다' };
      if (existing.obj === 'wheat' && existing.stage >= 2) {
        return { valid: true, mode: 'interact', reason: '황금 밀 수확!' };
      }
      return { valid: true, mode: 'interact', reason: '타일/작물 철거' };
    }

    if (slotId === 'pickaxe') {
      return { valid: true, mode: 'interact', reason: '근처 광석/바위 채광' };
    }

    if (slotId === 'wheat_seed') {
      if ((inventory?.wheat_seed || 0) <= 0) {
        return { valid: false, mode: 'invalid', reason: '밀 씨앗이 부족합니다 (하나 상점 구매)' };
      }
      if (!existing || existing.floor !== 'tilled_soil') {
        return { valid: false, mode: 'invalid', reason: '먼저 괭이[1]로 경작지를 개간하세요' };
      }
      if (existing.obj) {
        return { valid: false, mode: 'invalid', reason: '이미 작물이 심어져 있습니다' };
      }
      return { valid: true, mode: 'valid', reason: '밀 씨앗 파종' };
    }

    if (slotId === 'stone_path') {
      if ((inventory?.stone_path || 0) <= 0) {
        return { valid: false, mode: 'invalid', reason: '돌길 타일이 부족합니다 (니나 상점 구매)' };
      }
      if (blockedHub) return { valid: false, mode: 'invalid', reason: '건물 위에는 설치할 수 없습니다' };
      if (wInfo.submerged || wInfo.groundY < -0.25) {
        return { valid: false, mode: 'invalid', reason: '물 위에는 돌길을 깔 수 없습니다' };
      }
      if (slope > WORLD_CONFIG.MAX_TILE_SLOPE_DEG) {
        return { valid: false, mode: 'invalid', reason: '경사 15° 이하 평지에만 설치 가능합니다' };
      }
      if (existing && (existing.floor === 'stone_path' || existing.obj)) {
        return { valid: false, mode: 'invalid', reason: '이미 설치되어 있습니다' };
      }
      return { valid: true, mode: 'valid', reason: '돌길 배치 (이동속도 +35%)' };
    }

    if (slotId === 'wooden_pier') {
      if ((inventory?.wooden_pier || 0) <= 0) {
        return { valid: false, mode: 'invalid', reason: '나무 잔교가 부족합니다 (니나 상점 구매)' };
      }
      if (existing && (existing.floor === 'wooden_pier' || existing.obj)) {
        return { valid: false, mode: 'invalid', reason: '이미 잔교나 설치물이 있습니다' };
      }
      if (!this._isWaterOrShoreForPier(tx, tz)) {
        return { valid: false, mode: 'invalid', reason: '강가나 수면, 또는 기존 잔교 옆에만 설치 가능합니다' };
      }
      return { valid: true, mode: 'valid', reason: '물가 나무 잔교 설치' };
    }

    if (slotId === 'shipping_bin') {
      if ((inventory?.shipping_bin || 0) <= 0) {
        return { valid: false, mode: 'invalid', reason: '출하함이 부족합니다 (니나 상점 구매)' };
      }
      if (blockedHub) return { valid: false, mode: 'invalid', reason: '건물 옆 여유 공간에 설치하세요' };
      if (wInfo.submerged || slope > WORLD_CONFIG.MAX_TILE_SLOPE_DEG) {
        return { valid: false, mode: 'invalid', reason: '평탄한 육지 위에만 설치 가능합니다' };
      }
      if (existing && existing.obj) {
        return { valid: false, mode: 'invalid', reason: '이미 설치물이 있는 타일입니다' };
      }
      return { valid: true, mode: 'valid', reason: '현장 출하함 배치' };
    }

    return { valid: false, mode: 'invalid', reason: '' };
  }

  /**
   * Computes target tiles for tool level (Lv.1: 1x1, Lv.2: 1x3 line, Lv.3: 3x3 square).
   */
  getTargetTiles(playerPos, playerYaw, slotId, toolLevel = 1) {
    const reach = WORLD_CONFIG.TILE_SIZE * 1.15;
    const fx = Math.sin(playerYaw);
    const fz = Math.cos(playerYaw);
    const [cx, cz] = worldToTile(playerPos.x + fx * reach, playerPos.z + fz * reach);

    const isAreaTool = slotId === 'hoe' || slotId === 'scythe' || slotId === 'wheat_seed';
    if (!isAreaTool || toolLevel <= 1) {
      return [[cx, cz]];
    }
    if (toolLevel === 2) {
      // 1x3 perpendicular to facing direction
      if (Math.abs(fx) > Math.abs(fz)) {
        return [
          [cx, cz - 1],
          [cx, cz],
          [cx, cz + 1],
        ];
      }
      return [
        [cx - 1, cz],
        [cx, cz],
        [cx + 1, cz],
      ];
    }
    // 3x3 square
    const res = [];
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        res.push([cx + dx, cz + dz]);
      }
    }
    return res;
  }

  updateCursor(playerPos, playerYaw, slotId, toolLevel, inventory, visible = true) {
    if (!visible || slotId === 'pickaxe') {
      for (const c of this.cursorCells) c.group.visible = false;
      return null;
    }

    const targets = this.getTargetTiles(playerPos, playerYaw, slotId, toolLevel);
    let primaryEval = null;

    for (let i = 0; i < this.cursorCells.length; i++) {
      const cell = this.cursorCells[i];
      if (i >= targets.length) {
        cell.group.visible = false;
        continue;
      }
      const [tx, tz] = targets[i];
      const [wx, wz] = tileToWorldCenter(tx, tz);
      const ev = this.evaluateTileAction(tx, tz, slotId, inventory);
      if (i === 0 || (targets.length === 3 && i === 1) || (targets.length === 9 && i === 4)) {
        primaryEval = { tx, tz, wx, wz, ...ev };
      }

      const groundY = this.terrain.getGroundHeight(wx, wz);
      const existing = this.getTile(tx, tz);
      const y =
        slotId === 'wooden_pier' || existing?.floor === 'wooden_pier'
          ? Math.max(groundY, PIER_DECK_Y + 0.1)
          : Math.max(groundY, -0.82);

      cell.group.position.set(wx, y, wz);
      cell.group.visible = true;

      if (ev.mode === 'valid') {
        cell.fillMat.color.setHex(0x4ef09c);
        cell.lineMat.color.setHex(0xa8ffd2);
      } else if (ev.mode === 'interact') {
        cell.fillMat.color.setHex(0xffc94d);
        cell.lineMat.color.setHex(0xffe699);
      } else {
        cell.fillMat.color.setHex(0xe85a5a);
        cell.lineMat.color.setHex(0xff9494);
      }
    }
    return primaryEval;
  }

  /**
   * Executes tile action on one or more tiles. Returns summary object for SFX/VFX/Inventory.
   */
  applyAction(targets, slotId, inventory) {
    let actedCount = 0;
    let harvestedWheat = 0;
    let refundedItem = null;
    let lastReason = '';
    const changedCenters = [];

    for (const [tx, tz] of targets) {
      const ev = this.evaluateTileAction(tx, tz, slotId, inventory);
      if (!ev.valid) {
        lastReason = ev.reason;
        continue;
      }

      const key = tileKey(tx, tz);
      const existing = this.tiles.get(key);
      const [wx, wz] = tileToWorldCenter(tx, tz);

      if (slotId === 'hoe') {
        this.tiles.set(key, { floor: 'tilled_soil', obj: null, stage: 0, watered: false });
        actedCount++;
        changedCenters.push([wx, wz]);
      } else if (slotId === 'wheat_seed') {
        if ((inventory.wheat_seed || 0) <= 0) break;
        inventory.wheat_seed -= 1;
        existing.obj = 'wheat';
        existing.stage = 0;
        actedCount++;
        changedCenters.push([wx, wz]);
      } else if (slotId === 'stone_path') {
        if ((inventory.stone_path || 0) <= 0) break;
        inventory.stone_path -= 1;
        this.tiles.set(key, { floor: 'stone_path', obj: null, stage: 0, watered: false });
        actedCount++;
        changedCenters.push([wx, wz]);
      } else if (slotId === 'wooden_pier') {
        if ((inventory.wooden_pier || 0) <= 0) break;
        inventory.wooden_pier -= 1;
        this.tiles.set(key, { floor: 'wooden_pier', obj: null, stage: 0, watered: false });
        actedCount++;
        changedCenters.push([wx, wz]);
      } else if (slotId === 'shipping_bin') {
        if ((inventory.shipping_bin || 0) <= 0) break;
        inventory.shipping_bin -= 1;
        this.tiles.set(key, {
          floor: existing?.floor || 'stone_path',
          obj: 'shipping_bin',
          stage: 0,
          watered: false,
        });
        actedCount++;
        changedCenters.push([wx, wz]);
      } else if (slotId === 'scythe') {
        if (existing.obj === 'wheat' && existing.stage >= 2) {
          existing.obj = null;
          existing.stage = 0;
          harvestedWheat += 2;
          actedCount++;
          changedCenters.push([wx, wz]);
        } else if (existing.obj === 'shipping_bin') {
          existing.obj = null;
          inventory.shipping_bin = (inventory.shipping_bin || 0) + 1;
          refundedItem = '출하함';
          actedCount++;
          changedCenters.push([wx, wz]);
        } else if (existing.obj) {
          existing.obj = null;
          existing.stage = 0;
          actedCount++;
          changedCenters.push([wx, wz]);
        } else {
          if (existing.floor === 'stone_path') {
            inventory.stone_path = (inventory.stone_path || 0) + 1;
            refundedItem = '돌길';
          } else if (existing.floor === 'wooden_pier') {
            inventory.wooden_pier = (inventory.wooden_pier || 0) + 1;
            refundedItem = '나무 잔교';
          }
          this.tiles.delete(key);
          actedCount++;
          changedCenters.push([wx, wz]);
        }
      }
    }

    if (actedCount > 0) {
      this.rebuildVisuals();
    }

    return { actedCount, harvestedWheat, refundedItem, lastReason, changedCenters };
  }

  /**
   * Called at midday (~13:12): freshly planted wheat visibly sprouts (stage 0 -> 1).
   */
  advanceMidday() {
    let changed = 0;
    for (const t of this.tiles.values()) {
      if (t.floor === 'tilled_soil' && t.obj === 'wheat' && t.stage === 0) {
        t.stage = 1;
        changed++;
      }
    }
    if (changed > 0) this.rebuildVisuals();
    return changed;
  }

  /**
   * Called on Sleep / New Day: wheat reaches ripe harvestable stage (1-day fast turnaround per AGENTS.md!).
   */
  advanceDay() {
    let ripened = 0;
    for (const t of this.tiles.values()) {
      if (t.floor === 'tilled_soil' && t.obj === 'wheat' && t.stage < 2) {
        t.stage = 2;
        ripened++;
      }
    }
    if (ripened > 0) this.rebuildVisuals();
    return ripened;
  }

  rebuildVisuals() {
    const d = this._dummy;
    let cSoil = 0;
    let cPath = 0;
    let cPier = 0;
    let cPost = 0;
    let cSeed = 0;
    let cSprout = 0;
    let cRipe = 0;
    let cBin = 0;

    for (const [k, t] of this.tiles.entries()) {
      const [tx, tz] = k.split(',').map(Number);
      const [wx, wz] = tileToWorldCenter(tx, tz);
      const groundY = this.terrain.getGroundHeight(wx, wz);

      if (t.floor === 'tilled_soil' && cSoil < MAX_INSTANCES) {
        d.position.set(wx, groundY + 0.04, wz);
        d.rotation.set(0, 0, 0);
        d.scale.set(1, 1, 1);
        d.updateMatrix();
        this.soilInst.setMatrixAt(cSoil++, d.matrix);
      } else if (t.floor === 'stone_path' && cPath < MAX_INSTANCES) {
        d.position.set(wx, groundY + 0.04, wz);
        d.rotation.set(0, 0, 0);
        d.scale.set(1, 1, 1);
        d.updateMatrix();
        this.pathInst.setMatrixAt(cPath++, d.matrix);
      } else if (t.floor === 'wooden_pier' && cPier < MAX_INSTANCES) {
        const deckY = PIER_DECK_Y;
        d.position.set(wx, deckY, wz);
        d.rotation.set(0, 0, 0);
        d.scale.set(1, 1, 1);
        d.updateMatrix();
        this.pierDeckInst.setMatrixAt(cPier++, d.matrix);

        if (cPost < MAX_INSTANCES) {
          d.position.set(wx, deckY - 1.25, wz);
          d.updateMatrix();
          this.pierPostInst.setMatrixAt(cPost++, d.matrix);
        }
      }

      if (t.obj === 'wheat') {
        const cropY = groundY + 0.11;
        d.position.set(wx, cropY, wz);
        d.rotation.set(0, ((tx * 17 + tz * 31) % 6) * 0.5, 0);
        d.scale.set(1, 1, 1);
        d.updateMatrix();
        if (t.stage <= 0 && cSeed < MAX_INSTANCES) {
          this.wheatSeedInst.setMatrixAt(cSeed++, d.matrix);
        } else if (t.stage === 1 && cSprout < MAX_INSTANCES) {
          this.wheatSproutInst.setMatrixAt(cSprout++, d.matrix);
        } else if (t.stage >= 2 && cRipe < MAX_INSTANCES) {
          this.wheatRipeInst.setMatrixAt(cRipe++, d.matrix);
        }
      } else if (t.obj === 'shipping_bin' && cBin < 128) {
        d.position.set(wx, groundY + 0.1, wz);
        d.rotation.set(0, 0, 0);
        d.scale.set(1, 1, 1);
        d.updateMatrix();
        this.binInst.setMatrixAt(cBin, d.matrix);
        this.binLidInst.setMatrixAt(cBin, d.matrix);
        cBin++;
      }
    }

    this.soilInst.count = cSoil;
    this.pathInst.count = cPath;
    this.pierDeckInst.count = cPier;
    this.pierPostInst.count = cPost;
    this.wheatSeedInst.count = cSeed;
    this.wheatSproutInst.count = cSprout;
    this.wheatRipeInst.count = cRipe;
    this.binInst.count = cBin;
    this.binLidInst.count = cBin;

    this.soilInst.instanceMatrix.needsUpdate = true;
    this.pathInst.instanceMatrix.needsUpdate = true;
    this.pierDeckInst.instanceMatrix.needsUpdate = true;
    this.pierPostInst.instanceMatrix.needsUpdate = true;
    this.wheatSeedInst.instanceMatrix.needsUpdate = true;
    this.wheatSproutInst.instanceMatrix.needsUpdate = true;
    this.wheatRipeInst.instanceMatrix.needsUpdate = true;
    this.binInst.instanceMatrix.needsUpdate = true;
    this.binLidInst.instanceMatrix.needsUpdate = true;
  }
}
