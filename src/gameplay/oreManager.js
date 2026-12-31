import * as THREE from 'three';
import { getPalette } from '../config/palettes.js';

const ORE_CONFIG = {
  stone: { label: '단단한 바위', itemId: 'stone', dropCount: 2, hp: 2, color: 0x868c92, accent: 0xa4acb2 },
  iron: { label: '철광맥', itemId: 'iron_ore', dropCount: 2, hp: 3, color: 0x6e645e, accent: 0xc28a5e },
  crystal: { label: '수정 광맥', itemId: 'crystal', dropCount: 1, hp: 3, color: 0x5c6878, accent: 0x66e0ff },
};

function paintStrata(geom, lowHex, midHex, highHex, minY = 0, maxY = 1) {
  const nonIdx = geom.index ? geom.toNonIndexed() : geom;
  const pos = nonIdx.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const cLow = new THREE.Color(lowHex);
  const cMid = new THREE.Color(midHex);
  const cHigh = new THREE.Color(highHex);
  const cOut = new THREE.Color();
  const span = Math.max(0.001, maxY - minY);
  for (let i = 0; i < pos.count; i++) {
    const t = Math.max(0, Math.min(1, (pos.getY(i) - minY) / span));
    if (t < 0.52) cOut.copy(cLow).lerp(cMid, t / 0.52);
    else cOut.copy(cMid).lerp(cHigh, (t - 0.52) / 0.48);
    colors[i * 3] = cOut.r;
    colors[i * 3 + 1] = cOut.g;
    colors[i * 3 + 2] = cOut.b;
  }
  nonIdx.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  if (nonIdx !== geom) geom.dispose();
  return nonIdx;
}

function mergeGeoms(parts) {
  const positions = [];
  const normals = [];
  const colors = [];
  for (const g of parts) {
    const nonIdx = g.index ? g.toNonIndexed() : g;
    const pos = nonIdx.attributes.position;
    const norm = nonIdx.attributes.normal;
    const col = nonIdx.attributes.color;
    for (let i = 0; i < pos.count; i++) {
      positions.push(pos.getX(i), pos.getY(i), pos.getZ(i));
      normals.push(norm.getX(i), norm.getY(i), norm.getZ(i));
      if (col) colors.push(col.getX(i), col.getY(i), col.getZ(i));
      else colors.push(1, 1, 1);
    }
    if (nonIdx !== g) nonIdx.dispose();
    g.dispose();
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  merged.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return merged;
}

/**
 * Open-Air Quarry Rock Formations + Surface Ore & Rock Vein Manager (InstancedMesh-batched!).
 * Large granite/basalt cliff outcrops & gravel quarry floors frame mineable veins snugly
 * so mining zones read immediately from a distance.
 * Regenerates all mined veins automatically when sleeping to the next morning.
 */
export class OreNodeManager {
  constructor(worldRoot, terrain, parcelSystem, macro) {
    this.worldRoot = worldRoot;
    this.terrain = terrain;
    this.parcelSystem = parcelSystem;
    this.villageBonusProvider = null;
    this.seasonBonusProvider = null;
    this.parcelBuildingProvider = null;
    this.nodes = [];
    this.outcrops = [];
    this.ledges = [];
    this._dummy = new THREE.Object3D();
    this._isChunkVisible = null;

    this.group = new THREE.Group();
    this.group.name = 'ore_nodes';
    this.worldRoot.add(this.group);

    this._initOutcrops(macro);
    this._initNodes(macro);
    this._buildInstancedMeshes();
    this.syncVisuals();
  }

  _initOutcrops(macro) {
    for (const def of macro.mineOutcrops || []) {
      const wInfo = this.terrain.getWaterInfo(def.x, def.z);
      if (wInfo.submerged) continue;
      const y = this.terrain.getGroundHeight(def.x, def.z);
      const radius = def.radius || 4.5;
      const height = def.height || 5.2;
      const yaw = def.yaw || 0;
      this.outcrops.push({
        id: def.id,
        x: def.x,
        y,
        z: def.z,
        radius,
        height,
        colliderRadius: def.colliderRadius || radius * 0.72,
        gravelRadius: def.gravelRadius || radius * 2.1 + 2.0,
        yaw,
        kind: def.kind || 'granite',
      });

      // Deterministic flanking scree boulders & rock buttresses hugging the cliff perimeter
      const subCount = radius >= 4.8 ? 4 : 3;
      for (let i = 0; i < subCount; i++) {
        const ang = yaw + (i / subCount) * Math.PI * 1.65 + 1.4;
        const dist = radius * 0.85 + 0.55;
        const lx = def.x + Math.cos(ang) * dist;
        const lz = def.z + Math.sin(ang) * dist;
        const lw = this.terrain.getWaterInfo(lx, lz);
        if (lw.submerged) continue;
        this.ledges.push({
          x: lx,
          y: this.terrain.getGroundHeight(lx, lz),
          z: lz,
          scale: 1.05 + ((i * 37 + Math.abs(Math.round(def.x))) % 10) * 0.08,
          heightScale: 0.7 + ((i * 19 + Math.abs(Math.round(def.z))) % 8) * 0.12,
          yaw: ang + i * 0.9,
        });
      }
    }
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

  _buildCliffGeometry() {
    // Unit-scale (~1.0 radius, ~1.0 tall) multi-tier granite/basalt outcrop spire
    const parts = [];

    const core = new THREE.DodecahedronGeometry(0.95, 0);
    core.scale(1.06, 0.78, 0.92);
    core.translate(0, 0.42, 0);
    parts.push(paintStrata(core, 0x454b52, 0x677078, 0x8f979e, 0, 1.1));

    const backPeak = new THREE.DodecahedronGeometry(0.72, 0);
    backPeak.scale(0.95, 0.92, 0.85);
    backPeak.rotateZ(0.14);
    backPeak.translate(-0.22, 0.66, -0.14);
    parts.push(paintStrata(backPeak, 0x3e444c, 0x5c656e, 0x9aa0a6, 0.1, 1.25));

    const shoulder = new THREE.DodecahedronGeometry(0.62, 0);
    shoulder.scale(1.1, 0.62, 0.9);
    shoulder.rotateY(0.8);
    shoulder.translate(0.46, 0.3, 0.2);
    parts.push(paintStrata(shoulder, 0x4e5256, 0x737678, 0x959490, 0, 0.85));

    return mergeGeoms(parts);
  }

  _buildLedgeGeometry() {
    const parts = [];
    const main = new THREE.DodecahedronGeometry(1.1, 0);
    main.scale(1.18, 0.68, 0.95);
    main.translate(0, 0.35, 0);
    parts.push(paintStrata(main, 0x4f5458, 0x71777d, 0x929699, 0, 0.95));

    const side = new THREE.DodecahedronGeometry(0.62, 0);
    side.scale(1.05, 0.72, 0.88);
    side.translate(0.68, 0.22, 0.34);
    parts.push(paintStrata(side, 0x565a5c, 0x7a7f82, 0x9c9d98, 0, 0.7));
    return mergeGeoms(parts);
  }

  _buildIronVeinGeometry() {
    const parts = [];
    const clusters = [
      [0.38, 0.96, 0.62, 0.4, 0.4],
      [-0.44, 0.82, 0.52, 0.35, -0.5],
      [0.05, 1.38, 0.14, 0.42, 0.2],
      [0.54, 0.62, -0.24, 0.31, 0.75],
    ];
    for (const [x, y, z, r, rot] of clusters) {
      const n = new THREE.OctahedronGeometry(r, 0);
      n.scale(1.1, 0.9, 1.0);
      n.rotateZ(rot);
      n.rotateY(rot * 1.3);
      n.translate(x, y, z);
      parts.push(paintStrata(n, 0x9c6138, 0xc98a55, 0xe8b67b, y - r, y + r));
    }
    return mergeGeoms(parts);
  }

  _buildCrystalVeinGeometry() {
    const parts = [];
    const spires = [
      [0.0, 1.15, 0.0, 0.24, 1.65, 0.06, 0.0],
      [0.42, 0.85, 0.34, 0.19, 1.25, -0.35, 0.4],
      [-0.36, 0.78, 0.28, 0.18, 1.15, 0.38, -0.28],
      [0.14, 0.72, -0.44, 0.17, 1.05, 0.2, 0.48],
    ];
    for (const [x, y, z, r, h, rx, rz] of spires) {
      const s = new THREE.OctahedronGeometry(r, 0);
      s.scale(0.82, h / (r * 2) + 0.5, 0.82);
      s.rotateX(rx);
      s.rotateZ(rz);
      s.translate(x, y, z);
      parts.push(paintStrata(s, 0x1ea8cf, 0x5ce8ff, 0xc9fbff, y - 0.5, y + 0.8));
    }
    return mergeGeoms(parts);
  }

  _buildInstancedMeshes() {
    const pal = getPalette();

    // 1. Scenic Open-Air Quarry Cliff Outcrops (3.5~6.5u granite/basalt formations)
    const ocCount = Math.max(1, this.outcrops.length);
    const cliffGeom = this._buildCliffGeometry();
    const cliffMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      flatShading: true,
      roughness: 0.92,
    });
    this.cliffInst = new THREE.InstancedMesh(cliffGeom, cliffMat, ocCount);
    this.cliffInst.castShadow = true;
    this.cliffInst.receiveShadow = true;
    this.cliffInst.frustumCulled = false;

    // 2. Flanking Scree Boulders & Rock Buttresses
    const ldCount = Math.max(1, this.ledges.length);
    const ledgeGeom = this._buildLedgeGeometry();
    const ledgeMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      flatShading: true,
      roughness: 0.9,
    });
    this.ledgeInst = new THREE.InstancedMesh(ledgeGeom, ledgeMat, ldCount);
    this.ledgeInst.castShadow = true;
    this.ledgeInst.receiveShadow = true;
    this.ledgeInst.frustumCulled = false;

    // 3. Skirted Crushed-Gravel Quarry Ground Pads (deep tapered base prevents floating on hillsides!)
    const gravelGeom = new THREE.CylinderGeometry(1.0, 1.18, 3.6, 9);
    gravelGeom.translate(0, -1.72, 0);
    const gravelMat = new THREE.MeshStandardMaterial({
      color: 0x888177,
      flatShading: true,
      roughness: 0.96,
    });
    this.gravelInst = new THREE.InstancedMesh(gravelGeom, gravelMat, ocCount);
    this.gravelInst.receiveShadow = true;
    this.gravelInst.frustumCulled = false;

    // 4. Mineable Ore Veins
    const n = Math.max(1, this.nodes.length);

    const rockGeom = new THREE.DodecahedronGeometry(1.12, 0);
    rockGeom.scale(1.08, 0.86, 1.0);
    rockGeom.translate(0, 0.64, 0);
    const rockMat = new THREE.MeshStandardMaterial({
      color: pal.stoneMid,
      flatShading: true,
      roughness: 0.88,
    });
    this.rockInst = new THREE.InstancedMesh(rockGeom, rockMat, n);
    this.rockInst.castShadow = true;
    this.rockInst.receiveShadow = true;
    this.rockInst.frustumCulled = false;

    const ironGeom = this._buildIronVeinGeometry();
    const ironMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      flatShading: true,
      metalness: 0.5,
      roughness: 0.38,
    });
    this.ironInst = new THREE.InstancedMesh(ironGeom, ironMat, n);
    this.ironInst.castShadow = true;
    this.ironInst.frustumCulled = false;

    const crysGeom = this._buildCrystalVeinGeometry();
    const crysMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      emissive: 0x1e8bb0,
      emissiveIntensity: 0.6,
      flatShading: true,
      roughness: 0.22,
    });
    this.crystalInst = new THREE.InstancedMesh(crysGeom, crysMat, n);
    this.crystalInst.frustumCulled = false;

    // 5. Mined Ore Vein Regen Markers (subtle flat cracked-stone gravel base showing next-morning respawn spot)
    const minedMarkerParts = [];
    const baseDisc = new THREE.CylinderGeometry(0.95, 1.08, 0.12, 7);
    baseDisc.translate(0, 0.05, 0);
    minedMarkerParts.push(paintStrata(baseDisc, 0x565c64, 0x6f7780, 0x8d959e, 0, 0.14));
    for (const [rx, rz, rr] of [
      [-0.45, 0.3, 0.22],
      [0.42, -0.25, 0.19],
      [0.12, 0.48, 0.16],
    ]) {
      const pebble = new THREE.DodecahedronGeometry(rr, 0);
      pebble.scale(1.1, 0.55, 0.95);
      pebble.translate(rx, 0.12, rz);
      minedMarkerParts.push(paintStrata(pebble, 0x6b727a, 0x8b939b, 0xadb6be, 0, 0.25));
    }
    const minedMarkerGeom = mergeGeoms(minedMarkerParts);
    const minedMarkerMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      flatShading: true,
      roughness: 0.94,
    });
    this.minedMarkerInst = new THREE.InstancedMesh(minedMarkerGeom, minedMarkerMat, n);
    this.minedMarkerInst.receiveShadow = true;
    this.minedMarkerInst.frustumCulled = false;
    this.minedMarkerInst.count = 0;

    this.group.add(
      this.gravelInst,
      this.cliffInst,
      this.ledgeInst,
      this.rockInst,
      this.ironInst,
      this.crystalInst,
      this.minedMarkerInst
    );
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
    for (const oc of this.outcrops) {
      oc.y = this.terrain.getGroundHeight(oc.x, oc.z);
    }
    for (const ld of this.ledges) {
      ld.y = this.terrain.getGroundHeight(ld.x, ld.z);
    }
    for (const node of this.nodes) {
      node.y = this.terrain.getGroundHeight(node.x, node.z);
    }
    this.syncVisuals();
  }

  setChunkVisibilityFilter(fn) {
    this._isChunkVisible = typeof fn === 'function' ? fn : null;
    this.syncVisuals();
  }

  _isPosVisible(x, z) {
    return !this._isChunkVisible || this._isChunkVisible(x, z);
  }

  regenerateAll(onNodeRespawn = null) {
    let count = 0;
    for (const node of this.nodes) {
      if (node.mined) {
        node.mined = false;
        node.hp = node.maxHp;
        count++;
        if (typeof onNodeRespawn === 'function') onNodeRespawn(node);
      }
    }
    if (count > 0) this.syncVisuals();
    return count;
  }

  setVillageBonusProvider(fn) {
    this.villageBonusProvider = fn;
  }

  setSeasonBonusProvider(fn) {
    this.seasonBonusProvider = fn;
  }

  setParcelBuildingBonusProvider(fn) {
    this.parcelBuildingProvider = fn;
  }

  getActiveColliders() {
    const out = [];
    for (const oc of this.outcrops) {
      out.push({ type: 'circle', x: oc.x, z: oc.z, radius: oc.colliderRadius });
    }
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
   * 1. Direct tap/click world position override (within 2.8u of click and 6.4u of player)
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

  findNearestOwnedMineable(centerPos, maxDist = 20, sortFromPos = null) {
    const ref = sortFromPos || centerPos;
    let best = null;
    let bestDist = Infinity;
    for (const node of this.nodes) {
      if (node.mined) continue;
      if (!this.parcelSystem?.isWorldPosOwned?.(node.x, node.z)) continue;
      const dCenter = Math.hypot(node.x - centerPos.x, node.z - centerPos.z);
      if (dCenter > maxDist) continue;
      const dRef = Math.hypot(node.x - ref.x, node.z - ref.z);
      if (dRef < bestDist) {
        bestDist = dRef;
        best = node;
      }
    }
    return best;
  }

  mineSpecificNode(node, toolLevel = 2) {
    if (!node || node.mined) return { hit: false };
    if (!this.parcelSystem?.isWorldPosOwned?.(node.x, node.z)) return { hit: false };

    const dmg = Math.max(1, toolLevel >= 2 ? 2 : 1);
    node.hp = Math.max(0, node.hp - dmg);
    node.hitShake = 0.22;

    const cfg = ORE_CONFIG[node.kind] || ORE_CONFIG.stone;
    if (node.hp <= 0) {
      node.mined = true;
      this.syncVisuals();
      const biomeBonus = this.parcelSystem?.getBiomeBonusAt?.(node.x, node.z);
      const villageBonus = this.villageBonusProvider ? this.villageBonusProvider() : null;
      const seasonBonus = this.seasonBonusProvider ? this.seasonBonusProvider() : null;
      const pbBonus = this.parcelBuildingProvider ? this.parcelBuildingProvider(node.x, node.z) : null;
      const seasonExtra = Math.max(0, Math.floor(Number(seasonBonus?.extraOreDrop) || 0));
      const mineChance =
        (biomeBonus?.mineBonusChance || 0) +
        (villageBonus?.mineBonusChance || 0) +
        (pbBonus?.mineBonusChance || 0);
      const bonusDropped = mineChance > 0 && Math.random() < mineChance;
      const count = cfg.dropCount + seasonExtra + (bonusDropped ? 1 : 0);
      return {
        hit: true,
        broken: true,
        node,
        itemId: cfg.itemId,
        count,
        bonusDropped: bonusDropped || seasonExtra > 0,
        label: cfg.label,
      };
    }

    this.syncVisuals();
    return { hit: true, broken: false, node, hpLeft: node.hp, label: cfg.label };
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
      const seasonBonus = this.seasonBonusProvider ? this.seasonBonusProvider() : null;
      const pbBonus = this.parcelBuildingProvider ? this.parcelBuildingProvider(node.x, node.z) : null;
      const seasonExtra = Math.max(0, Math.floor(Number(seasonBonus?.extraOreDrop) || 0));
      const mineChance =
        (biomeBonus?.mineBonusChance || 0) +
        (villageBonus?.mineBonusChance || 0) +
        (pbBonus?.mineBonusChance || 0);
      const bonusDropped = mineChance > 0 && Math.random() < mineChance;
      const count = cfg.dropCount + seasonExtra + (bonusDropped ? 1 : 0);
      return {
        hit: true,
        broken: true,
        node,
        itemId: cfg.itemId,
        count,
        bonusDropped: bonusDropped || seasonExtra > 0,
        seasonBonusActive: seasonExtra > 0,
        biomeName: seasonExtra > 0
          ? '혹한기 채광'
          : bonusDropped
            ? (pbBonus?.mineBonusChance || 0) > 0
              ? '제재·가공소'
              : (biomeBonus?.mineBonusChance || 0) > 0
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
    if (dirty) this._syncOreNodesOnly();
  }

  _syncOreNodesOnly() {
    const d = this._dummy;
    let cRock = 0;
    let cIron = 0;
    let cCrys = 0;
    let cMined = 0;

    for (const node of this.nodes) {
      if (!this._isPosVisible(node.x, node.z)) continue;
      if (node.mined) {
        if (this.minedMarkerInst) {
          d.position.set(node.x, node.y + 0.02, node.z);
          d.rotation.set(0, node.yaw, 0);
          d.scale.set(1, 1, 1);
          d.updateMatrix();
          this.minedMarkerInst.setMatrixAt(cMined++, d.matrix);
        }
        continue;
      }
      const shake = node.hitShake > 0 ? Math.sin(node.hitShake * 65) * 0.1 : 0;
      const scaleHp = 0.72 + (node.hp / node.maxHp) * 0.28;

      d.position.set(node.x + shake, node.y - 0.14, node.z);
      d.rotation.set(0.1, node.yaw, shake * 0.5);
      d.scale.set(scaleHp * 1.12, scaleHp * 0.94, scaleHp * 1.05);
      d.updateMatrix();
      this.rockInst.setMatrixAt(cRock++, d.matrix);

      if (node.kind === 'iron') {
        d.position.set(node.x + shake, node.y - 0.08, node.z);
        d.rotation.set(0, node.yaw, shake * 0.4);
        d.scale.setScalar(scaleHp);
        d.updateMatrix();
        this.ironInst.setMatrixAt(cIron++, d.matrix);
      } else if (node.kind === 'crystal') {
        d.position.set(node.x + shake, node.y - 0.04, node.z);
        d.rotation.set(0, node.yaw, shake * 0.4);
        d.scale.setScalar(scaleHp * 1.06);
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
    if (this.minedMarkerInst) {
      this.minedMarkerInst.count = cMined;
      this.minedMarkerInst.instanceMatrix.needsUpdate = true;
    }
  }

  syncVisuals() {
    const d = this._dummy;

    // Scenic cliffs & gravel pads (culled to active 5x5 terrain chunks!)
    let cCliff = 0;
    let cGravel = 0;
    for (const oc of this.outcrops) {
      if (!this._isPosVisible(oc.x, oc.z)) continue;
      d.position.set(oc.x, oc.y - 0.55, oc.z);
      d.rotation.set(0, oc.yaw, 0);
      d.scale.set(oc.radius, oc.height * 1.06, oc.radius);
      d.updateMatrix();
      this.cliffInst.setMatrixAt(cCliff++, d.matrix);

      // Gently tilt gravel plinth to match hillside slope so edges stay grounded
      const gx = oc.x + Math.cos(oc.yaw) * 0.9;
      const gz = oc.z + Math.sin(oc.yaw) * 0.9;
      const gy = this.terrain.getGroundHeight(gx, gz);
      const hL = this.terrain.getGroundHeight(gx - 3, gz);
      const hR = this.terrain.getGroundHeight(gx + 3, gz);
      const hU = this.terrain.getGroundHeight(gx, gz - 3);
      const hD = this.terrain.getGroundHeight(gx, gz + 3);
      const tiltZ = Math.atan2(hR - hL, 6) * 0.72;
      const tiltX = -Math.atan2(hD - hU, 6) * 0.72;
      d.position.set(gx, gy - 0.04, gz);
      d.rotation.set(tiltX, oc.yaw * 0.7, tiltZ);
      d.scale.set(oc.gravelRadius, 1.0, oc.gravelRadius * 0.92);
      d.updateMatrix();
      this.gravelInst.setMatrixAt(cGravel++, d.matrix);
    }
    this.cliffInst.count = cCliff;
    this.gravelInst.count = cGravel;
    this.cliffInst.instanceMatrix.needsUpdate = true;
    this.gravelInst.instanceMatrix.needsUpdate = true;

    let cLedge = 0;
    for (const ld of this.ledges) {
      if (!this._isPosVisible(ld.x, ld.z)) continue;
      d.position.set(ld.x, ld.y - 0.2, ld.z);
      d.rotation.set(0.06, ld.yaw, 0);
      d.scale.set(ld.scale, ld.heightScale, ld.scale * 0.92);
      d.updateMatrix();
      this.ledgeInst.setMatrixAt(cLedge++, d.matrix);
    }
    this.ledgeInst.count = cLedge;
    this.ledgeInst.instanceMatrix.needsUpdate = true;

    this._syncOreNodesOnly();
  }
}
