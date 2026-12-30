import * as THREE from 'three';
import { getPalette } from '../config/palettes.js';

const ORE_CONFIG = {
  stone: { label: '단단한 바위', itemId: 'stone', dropCount: 2, hp: 2, color: 0x868c92, accent: 0xa4acb2 },
  iron: { label: '철광맥', itemId: 'iron_ore', dropCount: 2, hp: 3, color: 0x6e645e, accent: 0xc28a5e },
  crystal: { label: '수정 광맥', itemId: 'crystal', dropCount: 1, hp: 3, color: 0x5c6878, accent: 0x66e0ff },
};

/**
 * Open-Air Surface Ore & Rock Vein Manager (InstancedMesh-batched for minimal draw calls!).
 * Regenerates all mined veins automatically when sleeping to the next morning.
 */
export class OreNodeManager {
  constructor(worldRoot, terrain, parcelSystem, macro) {
    this.worldRoot = worldRoot;
    this.terrain = terrain;
    this.parcelSystem = parcelSystem;
    this.villageBonusProvider = null;
    this.nodes = [];
    this._dummy = new THREE.Object3D();

    this.group = new THREE.Group();
    this.group.name = 'ore_nodes';
    this.worldRoot.add(this.group);

    this._initNodes(macro);
    this._buildInstancedMeshes();
    this.syncVisuals();
  }

  _initNodes(macro) {
    for (const def of macro.oreNodes || []) {
      const wInfo = this.terrain.getWaterInfo(def.x, def.z);
      if (wInfo.submerged) continue;
      const y = this.terrain.getGroundHeight(def.x, def.z);
      const cfg = ORE_CONFIG[def.kind] || ORE_CONFIG.stone;
      this.nodes.push({
        id: def.id,
        kind: def.kind,
        x: def.x,
        y,
        z: def.z,
        hp: cfg.hp,
        maxHp: cfg.hp,
        mined: false,
        hitShake: 0,
        yaw: ((def.x * 13 + def.z * 29) % 628) / 100,
      });
    }
  }

  _buildInstancedMeshes() {
    const pal = getPalette();
    const n = Math.max(1, this.nodes.length);

    const rockGeom = new THREE.DodecahedronGeometry(1.15, 0);
    rockGeom.translate(0, 0.72, 0);
    const rockMat = new THREE.MeshStandardMaterial({
      color: pal.stoneMid,
      flatShading: true,
      roughness: 0.9,
    });
    this.rockInst = new THREE.InstancedMesh(rockGeom, rockMat, n);
    this.rockInst.castShadow = true;
    this.rockInst.receiveShadow = true;
    this.rockInst.frustumCulled = false;

    const shardGeom = new THREE.OctahedronGeometry(0.42, 0);
    shardGeom.translate(0, 1.35, 0);
    const ironMat = new THREE.MeshStandardMaterial({
      color: 0xd19462,
      flatShading: true,
      metalness: 0.45,
      roughness: 0.42,
    });
    this.ironInst = new THREE.InstancedMesh(shardGeom, ironMat, n);
    this.ironInst.frustumCulled = false;

    const crysMat = new THREE.MeshStandardMaterial({
      color: 0x6be8ff,
      emissive: 0x2a8fb0,
      emissiveIntensity: 0.55,
      flatShading: true,
      roughness: 0.25,
    });
    this.crystalInst = new THREE.InstancedMesh(shardGeom, crysMat, n);
    this.crystalInst.frustumCulled = false;

    this.group.add(this.rockInst, this.ironInst, this.crystalInst);
  }

  loadMinedIds(minedIds) {
    const set = new Set(Array.isArray(minedIds) ? minedIds : []);
    for (const node of this.nodes) {
      node.mined = set.has(node.id);
      node.hp = node.mined ? 0 : node.maxHp;
    }
    this.syncVisuals();
  }

  serializeMinedIds() {
    return this.nodes.filter((n) => n.mined).map((n) => n.id);
  }

  syncHeightsToTerrain() {
    for (const node of this.nodes) {
      node.y = this.terrain.getGroundHeight(node.x, node.z);
    }
    this.syncVisuals();
  }

  regenerateAll() {
    let count = 0;
    for (const node of this.nodes) {
      if (node.mined) {
        node.mined = false;
        node.hp = node.maxHp;
        count++;
      }
    }
    if (count > 0) this.syncVisuals();
    return count;
  }

  setVillageBonusProvider(fn) {
    this.villageBonusProvider = fn;
  }

  getActiveColliders() {
    const out = [];
    for (const node of this.nodes) {
      if (node.mined) continue;
      out.push({ type: 'circle', x: node.x, z: node.z, radius: 1.05 });
    }
    return out;
  }

  findNearestMineable(pos, maxDist = 4.6) {
    return this.findBestMineable(pos, null, maxDist, null);
  }

  /**
   * Finds the best unmined ore node:
   * 1. Direct tap/click world position override (within 2.6u of click and 6.2u of player)
   * 2. Smart forward 120° cone preference over nodes behind the player
   */
  findBestMineable(pos, forwardXZ = null, maxDist = 4.6, preferWorldPos = null) {
    if (preferWorldPos && Number.isFinite(preferWorldPos.x) && Number.isFinite(preferWorldPos.z)) {
      let directBest = null;
      let directDist = 2.8;
      for (const node of this.nodes) {
        if (node.mined) continue;
        const playerDist = Math.hypot(pos.x - node.x, pos.z - node.z);
        if (playerDist > 6.4) continue;
        const clickDist = Math.hypot(preferWorldPos.x - node.x, preferWorldPos.z - node.z);
        if (clickDist <= directDist) {
          directDist = clickDist;
          directBest = node;
        }
      }
      if (directBest) return directBest;
    }

    const hasFwd =
      forwardXZ &&
      Number.isFinite(forwardXZ.x) &&
      Number.isFinite(forwardXZ.z) &&
      Math.hypot(forwardXZ.x, forwardXZ.z) > 0.01;
    let fx = 0;
    let fz = 1;
    if (hasFwd) {
      const len = Math.hypot(forwardXZ.x, forwardXZ.z);
      fx = forwardXZ.x / len;
      fz = forwardXZ.z / len;
    }

    let best = null;
    let bestScore = -Infinity;
    for (const node of this.nodes) {
      if (node.mined) continue;
      const dx = node.x - pos.x;
      const dz = node.z - pos.z;
      const d = Math.hypot(dx, dz);
      if (d > maxDist) continue;
      let score = -d;
      if (hasFwd && d > 0.05) {
        const dot = (dx * fx + dz * fz) / d;
        // Strongly prioritize ores inside 120° forward cone (dot >= 0.5)
        if (dot >= 0.5) score += 4.5 + dot * 1.4;
        else if (dot >= 0.0) score += 1.2;
        else score -= 1.8;
      }
      if (score > bestScore) {
        bestScore = score;
        best = node;
      }
    }
    return best;
  }

  mineNearest(pos, toolLevel = 1, forwardXZ = null, preferWorldPos = null) {
    const node = this.findBestMineable(pos, forwardXZ, 4.6, preferWorldPos);
    if (!node) return { hit: false, reason: '근처에 채광할 광석/바위가 없습니다 (서쪽 언덕 확인)' };
    if (!this.parcelSystem.isWorldPosOwned(node.x, node.z)) {
      return { hit: false, reason: '미소유 영토의 광맥입니다 (세라에게 구획 해금)' };
    }

    const dmg = toolLevel >= 2 ? 2 : 1;
    node.hp = Math.max(0, node.hp - dmg);
    node.hitShake = 0.22;

    const cfg = ORE_CONFIG[node.kind] || ORE_CONFIG.stone;
    if (node.hp <= 0) {
      node.mined = true;
      this.syncVisuals();
      const biomeBonus = this.parcelSystem?.getBiomeBonusAt?.(node.x, node.z);
      const villageBonus = this.villageBonusProvider ? this.villageBonusProvider() : null;
      const mineChance = (biomeBonus?.mineBonusChance || 0) + (villageBonus?.mineBonusChance || 0);
      const bonusDropped = mineChance > 0 && Math.random() < mineChance;
      const count = cfg.dropCount + (bonusDropped ? 1 : 0);
      return {
        hit: true,
        broken: true,
        node,
        itemId: cfg.itemId,
        count,
        bonusDropped,
        biomeName: bonusDropped
          ? (biomeBonus?.mineBonusChance || 0) > 0
            ? biomeBonus.name
            : '대장간 화로'
          : null,
        label: cfg.label,
      };
    }

    this.syncVisuals();
    return {
      hit: true,
      broken: false,
      node,
      hpLeft: node.hp,
      label: cfg.label,
    };
  }

  update(dt) {
    let dirty = false;
    for (const node of this.nodes) {
      if (node.hitShake > 0) {
        node.hitShake = Math.max(0, node.hitShake - dt);
        dirty = true;
      }
    }
    if (dirty) this.syncVisuals();
  }

  syncVisuals() {
    const d = this._dummy;
    let cRock = 0;
    let cIron = 0;
    let cCrys = 0;

    for (const node of this.nodes) {
      if (node.mined) continue;
      const shake = node.hitShake > 0 ? Math.sin(node.hitShake * 65) * 0.1 : 0;
      const scaleHp = 0.72 + (node.hp / node.maxHp) * 0.28;

      d.position.set(node.x + shake, node.y - 0.12, node.z);
      d.rotation.set(0.12, node.yaw, shake * 0.5);
      d.scale.set(scaleHp * 1.1, scaleHp * 0.92, scaleHp);
      d.updateMatrix();
      this.rockInst.setMatrixAt(cRock++, d.matrix);

      if (node.kind === 'iron') {
        d.position.set(node.x + shake, node.y - 0.05, node.z);
        d.scale.set(scaleHp * 1.2, scaleHp * 1.2, scaleHp * 1.2);
        d.updateMatrix();
        this.ironInst.setMatrixAt(cIron++, d.matrix);
      } else if (node.kind === 'crystal') {
        d.position.set(node.x + shake, node.y, node.z);
        d.scale.set(scaleHp * 1.1, scaleHp * 1.55, scaleHp * 1.1);
        d.updateMatrix();
        this.crystalInst.setMatrixAt(cCrys++, d.matrix);
      }
    }

    this.rockInst.count = cRock;
    this.ironInst.count = cIron;
    this.crystalInst.count = cCrys;
    this.rockInst.instanceMatrix.needsUpdate = true;
    this.ironInst.instanceMatrix.needsUpdate = true;
    this.crystalInst.instanceMatrix.needsUpdate = true;
  }
}
