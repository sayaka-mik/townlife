import * as THREE from 'three';
import {
  FOREST_REBUILD_CONFIG,
  PARCEL_BIOME_BONUSES,
  PARCEL_ESCALATION_RATE,
  WORLD_CONFIG,
  calcEscalatedParcelPrice,
} from '../config/constants.js';

export function parcelKey(px, pz) {
  return `${px},${pz}`;
}

export function worldToParcel(x, z) {
  const s = WORLD_CONFIG.PARCEL_SIZE;
  const px = Math.max(-2, Math.min(2, Math.floor((x + s * 0.5) / s)));
  const pz = Math.max(-2, Math.min(2, Math.floor((z + s * 0.5) / s)));
  return [px, pz];
}

export function getParcelBounds(px, pz) {
  const s = WORLD_CONFIG.PARCEL_SIZE;
  const half = s * 0.5;
  return {
    minX: px * s - half,
    maxX: px * s + half,
    minZ: pz * s - half,
    maxZ: pz * s + half,
    cx: px * s,
    cz: pz * s,
  };
}

export function getParcelBiomeId(px, pz) {
  if (px === 0 && pz === 0) return 'hub_river';
  // Contiguous northern mountain mining range (4 parcels, preserves 0,-1 & 0,-2)
  if (pz === -2 && Math.abs(px) <= 1) return 'highland_mine';
  if (px === 0 && pz === -1) return 'highland_mine';
  // Dedicated lush timber reserve forests (4 parcels, accessible near starter hub)
  if ((px === -1 && pz === -1) || (px === -2 && pz === -1) || (px === 2 && pz === -1) || (px === 1 && pz === 1)) {
    return 'forest_reserve';
  }
  // Fertile eastern meadows (2 parcels)
  if (px >= 1 && pz === 0) return 'fertile_meadow';
  // Western pond-forest fishing parcels (6 parcels — ALL guaranteed fishable ponds!)
  if (px <= -1 && pz >= 0) return 'pond_forest';
  const ring = Math.max(Math.abs(px), Math.abs(pz));
  if (ring >= 2) return 'outer_plateau';
  return 'open_plains';
}

export function getParcelBiomeBonus(px, pz) {
  const biomeId = getParcelBiomeId(px, pz);
  return PARCEL_BIOME_BONUSES[biomeId] || PARCEL_BIOME_BONUSES.open_plains;
}

export function getParcelBiomeBonusAtWorld(x, z) {
  const [px, pz] = worldToParcel(x, z);
  return getParcelBiomeBonus(px, pz);
}

export function getParcelMeta(px, pz) {
  const bonus = getParcelBiomeBonus(px, pz);
  if (px === 0 && pz === 0) {
    return {
      name: '강변 평지',
      biome: bonus.name,
      biomeId: bonus.id,
      shortBadge: bonus.shortBadge,
      bonusLabel: bonus.bonusLabel,
      bonusDesc: bonus.bonusDesc,
      bonusColor: bonus.color,
      price: 0,
    };
  }
  const dist = Math.abs(px) + Math.abs(pz);
  const ring = Math.max(Math.abs(px), Math.abs(pz));
  let dir = '';
  if (pz < 0) dir += '북';
  else if (pz > 0) dir += '남';
  if (px < 0) dir += '서';
  else if (px > 0) dir += '동';

  // Progressive ring & biome pricing (Y1~Y2 pacing):
  // Ring 1 cardinal: 550~750G | Ring 1 diagonal: 1,100G | Ring 2: 1,800~3,200G | Outer corners: 4,200G
  let price;
  if (ring === 1 && dist === 1) {
    const r1Map = {
      open_plains: 550,
      forest_reserve: 600,
      pond_forest: 620,
      fertile_meadow: 680,
      highland_mine: 750,
      outer_plateau: 720,
    };
    price = r1Map[bonus.id] || 600;
  } else if (ring === 1 && dist === 2) {
    price = 1100;
  } else if (Math.abs(px) === 2 && Math.abs(pz) === 2) {
    price = 4200;
  } else if (dist === 2 && ring === 2) {
    const r2CardMap = {
      open_plains: 1800,
      forest_reserve: 1950,
      pond_forest: 2000,
      outer_plateau: 2100,
      fertile_meadow: 2200,
      highland_mine: 2400,
    };
    price = r2CardMap[bonus.id] || 2000;
  } else {
    const r2MidMap = {
      open_plains: 2600,
      forest_reserve: 2700,
      pond_forest: 2800,
      fertile_meadow: 3000,
      outer_plateau: 3100,
      highland_mine: 3200,
    };
    price = r2MidMap[bonus.id] || 2800;
  }
  return {
    name: `${dir}쪽 구획 (${px},${pz})`,
    biome: bonus.name,
    biomeId: bonus.id,
    shortBadge: bonus.shortBadge,
    bonusLabel: bonus.bonusLabel,
    bonusDesc: bonus.bonusDesc,
    bonusColor: bonus.color,
    price,
  };
}

/**
 * 5x5 Territory Parcel Ownership & Delta Terrain-Clear System (200x200u per parcel).
 * Renders crisp low-poly perimeter boundary stakes & subtle glowing border lines along owned edges.
 */
export class ParcelSystem {
  constructor(worldRoot, terrain) {
    this.worldRoot = worldRoot;
    this.terrain = terrain;
    this.owned = new Set(['0,0']);
    this.cleared = new Set(); // Delta set of parcels with cleared scrub/trees & gentle flattening
    this.forestProjects = new Map(); // "px,pz" -> { stage: 1|2, weeksLeft, totalWeeks, isReserve, regrownBoost }
    this.borderGroup = new THREE.Group();
    this.borderGroup.name = 'parcel_borders';
    this.worldRoot.add(this.borderGroup);
  }

  loadOwned(list) {
    this.owned.clear();
    this.owned.add('0,0');
    if (Array.isArray(list)) {
      for (const k of list) {
        if (typeof k === 'string') this.owned.add(k);
      }
    }
    this.rebuildBorderVisuals();
  }

  loadCleared(list) {
    this.cleared.clear();
    if (Array.isArray(list)) {
      for (const k of list) {
        if (typeof k === 'string' && this.owned.has(k)) {
          this.cleared.add(k);
        }
      }
    }
  }

  loadForestProjects(obj) {
    this.forestProjects.clear();
    if (!obj || typeof obj !== 'object') return;
    for (const [k, proj] of Object.entries(obj)) {
      if (!proj || typeof proj !== 'object') continue;
      if (!this.owned.has(k)) continue;
      const stage = proj.stage === 2 ? 2 : 1;
      const totalWeeks = Math.max(1, Math.floor(Number(proj.totalWeeks) || 1));
      const weeksLeft = Math.max(0, Math.floor(Number(proj.weeksLeft) || 0));
      const regrowingKeys = Array.isArray(proj.regrowingKeys)
        ? proj.regrowingKeys.filter((rk) => typeof rk === 'string')
        : [];
      this.forestProjects.set(k, {
        stage,
        weeksLeft: stage === 2 ? 0 : weeksLeft,
        totalWeeks,
        isReserve: Boolean(proj.isReserve),
        regrownBoost: Boolean(proj.regrownBoost || stage === 2),
        regrowingKeys: stage === 2 ? [] : regrowingKeys,
      });
    }
  }

  serialize() {
    return [...this.owned];
  }

  serializeCleared() {
    return [...this.cleared];
  }

  serializeForestProjects() {
    const out = {};
    for (const [k, proj] of this.forestProjects.entries()) {
      out[k] = { ...proj };
    }
    return out;
  }

  getForestProject(px, pz) {
    return this.forestProjects.get(parcelKey(px, pz)) || null;
  }

  getForestProjectAtWorld(x, z) {
    const [px, pz] = worldToParcel(x, z);
    return this.forestProjects.get(parcelKey(px, pz)) || null;
  }

  getForestRebuildSpec(px, pz) {
    const biomeId = getParcelBiomeId(px, pz);
    const isReserve = biomeId === 'forest_reserve';
    return {
      isReserve,
      cost: isReserve ? FOREST_REBUILD_CONFIG.reserveCost : FOREST_REBUILD_CONFIG.normalCost,
      weeks: isReserve ? FOREST_REBUILD_CONFIG.reserveWeeks : FOREST_REBUILD_CONFIG.normalWeeks,
      yieldMult: isReserve ? FOREST_REBUILD_CONFIG.reserveYieldMult : FOREST_REBUILD_CONFIG.normalYieldMult,
    };
  }

  startForestProject(px, pz, regrowingKeys = []) {
    const k = parcelKey(px, pz);
    if (!this.owned.has(k)) return { ok: false, reason: '소유한 구획에서만 실행할 수 있습니다.' };
    const existing = this.forestProjects.get(k);
    if (existing && existing.stage === 1 && existing.weeksLeft > 0) {
      return { ok: false, reason: `이미 숲 재건이 진행 중입니다 (${existing.weeksLeft}주 남음).` };
    }
    const spec = this.getForestRebuildSpec(px, pz);
    const cleanKeys = Array.isArray(regrowingKeys)
      ? [...new Set(regrowingKeys.filter((rk) => typeof rk === 'string'))]
      : [];
    const proj = {
      stage: 1,
      weeksLeft: spec.weeks,
      totalWeeks: spec.weeks,
      isReserve: spec.isReserve,
      regrownBoost: false,
      regrowingKeys: cleanKeys,
    };
    this.forestProjects.set(k, proj);
    return { ok: true, project: proj, spec };
  }

  advanceForestProjects() {
    const grown = [];
    const completed = [];
    for (const [k, proj] of this.forestProjects.entries()) {
      if (proj.stage !== 1 || proj.weeksLeft <= 0) continue;
      proj.weeksLeft = Math.max(0, proj.weeksLeft - 1);
      const [px, pz] = k.split(',').map(Number);
      if (proj.weeksLeft === 0) {
        const finishedKeys = Array.isArray(proj.regrowingKeys) ? [...proj.regrowingKeys] : [];
        proj.stage = 2;
        proj.regrownBoost = true;
        proj.regrowingKeys = [];
        completed.push({ key: k, px, pz, isReserve: proj.isReserve, regrowingKeys: finishedKeys });
      } else {
        grown.push({ key: k, px, pz, weeksLeft: proj.weeksLeft, isReserve: proj.isReserve });
      }
    }
    return { grown, completed, anyChanged: grown.length > 0 || completed.length > 0 };
  }

  isParcelOwned(px, pz) {
    return this.owned.has(parcelKey(px, pz));
  }

  isParcelCleared(px, pz) {
    return this.cleared.has(parcelKey(px, pz));
  }

  isWorldPosOwned(x, z) {
    const [px, pz] = worldToParcel(x, z);
    return this.owned.has(parcelKey(px, pz));
  }

  isWorldPosCleared(x, z) {
    const [px, pz] = worldToParcel(x, z);
    return this.cleared.has(parcelKey(px, pz));
  }

  getBiomeBonusAt(x, z) {
    return getParcelBiomeBonusAtWorld(x, z);
  }

  setParcelCleared(px, pz, cleared = true) {
    const k = parcelKey(px, pz);
    if (!this.owned.has(k)) return false;
    if (cleared) {
      if (this.cleared.has(k)) return false;
      this.cleared.add(k);
      return true;
    }
    return this.cleared.delete(k);
  }

  getOwnedParcels() {
    const list = [];
    for (const k of this.owned) {
      const [px, pz] = k.split(',').map(Number);
      list.push({
        key: k,
        px,
        pz,
        cleared: this.cleared.has(k),
        isHub: px === 0 && pz === 0,
        forestProject: this.forestProjects.get(k) || null,
        ...getParcelMeta(px, pz),
      });
    }
    list.sort((a, b) => {
      if (a.isHub !== b.isHub) return a.isHub ? -1 : 1;
      return Math.abs(a.px) + Math.abs(a.pz) - (Math.abs(b.px) + Math.abs(b.pz)) || a.pz - b.pz || a.px - b.px;
    });
    return list;
  }

  getOwnedCount() {
    return this.owned.size;
  }

  getParcelEscalationMultiplier(ownedCount = this.owned.size) {
    const extra = Math.max(0, Math.floor(Number(ownedCount) || 1) - 1);
    return Number((1 + extra * PARCEL_ESCALATION_RATE).toFixed(2));
  }

  getEscalatedParcelPrice(basePrice, ownedCount = this.owned.size) {
    return calcEscalatedParcelPrice(basePrice, ownedCount);
  }

  getAdjacentPurchasableParcels() {
    const candidates = new Map();
    const dirs = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    const ownedCount = this.owned.size;
    const escalationMult = this.getParcelEscalationMultiplier(ownedCount);
    for (const k of this.owned) {
      const [px, pz] = k.split(',').map(Number);
      for (const [dx, dz] of dirs) {
        const nx = px + dx;
        const nz = pz + dz;
        if (nx < -2 || nx > 2 || nz < -2 || nz > 2) continue;
        const nk = parcelKey(nx, nz);
        if (this.owned.has(nk) || candidates.has(nk)) continue;
        const meta = getParcelMeta(nx, nz);
        candidates.set(nk, {
          key: nk,
          px: nx,
          pz: nz,
          ...meta,
          basePrice: meta.price,
          price: calcEscalatedParcelPrice(meta.price, ownedCount),
          escalationMult,
        });
      }
    }
    return [...candidates.values()].sort((a, b) => a.price - b.price);
  }

  unlockParcel(px, pz) {
    const k = parcelKey(px, pz);
    if (this.owned.has(k)) return false;
    this.owned.add(k);
    this.rebuildBorderVisuals();
    return true;
  }

  /**
   * Builds a single merged boundary line + instanced corner/edge posts along outer perimeter of owned territory.
   * Only 2 draw calls total regardless of how many parcels are owned!
   */
  rebuildBorderVisuals() {
    while (this.borderGroup.children.length > 0) {
      const c = this.borderGroup.children.pop();
      if (c.geometry) c.geometry.dispose();
      if (c.material) c.material.dispose();
    }

    const linePositions = [];
    const postPositions = [];
    const step = 10;

    const addEdge = (x0, z0, x1, z1) => {
      const dist = Math.hypot(x1 - x0, z1 - z0);
      const segs = Math.max(1, Math.round(dist / step));
      for (let i = 0; i < segs; i++) {
        const tA = i / segs;
        const tB = (i + 1) / segs;
        const ax = x0 + (x1 - x0) * tA;
        const az = z0 + (z1 - z0) * tA;
        const bx = x0 + (x1 - x0) * tB;
        const bz = z0 + (z1 - z0) * tB;
        const ay = Math.max(-0.55, this.terrain.getGroundHeight(ax, az) + 0.32);
        const by = Math.max(-0.55, this.terrain.getGroundHeight(bx, bz) + 0.32);
        linePositions.push(ax, ay, az, bx, by, bz);

        if (i % 2 === 0) {
          postPositions.push([ax, Math.max(-0.8, this.terrain.getGroundHeight(ax, az)), az]);
        }
      }
      postPositions.push([x1, Math.max(-0.8, this.terrain.getGroundHeight(x1, z1)), z1]);
    };

    for (const k of this.owned) {
      const [px, pz] = k.split(',').map(Number);
      const b = getParcelBounds(px, pz);
      if (!this.isParcelOwned(px, pz - 1)) addEdge(b.minX, b.minZ, b.maxX, b.minZ);
      if (!this.isParcelOwned(px, pz + 1)) addEdge(b.minX, b.maxZ, b.maxX, b.maxZ);
      if (!this.isParcelOwned(px - 1, pz)) addEdge(b.minX, b.minZ, b.minX, b.maxZ);
      if (!this.isParcelOwned(px + 1, pz)) addEdge(b.maxX, b.minZ, b.maxX, b.maxZ);
    }

    if (linePositions.length > 0) {
      const lineGeom = new THREE.BufferGeometry();
      lineGeom.setAttribute('position', new THREE.Float32BufferAttribute(linePositions, 3));
      const lineMat = new THREE.LineBasicMaterial({
        color: 0xf4df8c,
        transparent: true,
        opacity: 0.62,
      });
      this.borderGroup.add(new THREE.LineSegments(lineGeom, lineMat));
    }

    if (postPositions.length > 0) {
      const postGeom = new THREE.CylinderGeometry(0.11, 0.14, 1.45, 5);
      postGeom.translate(0, 0.72, 0);
      const postMat = new THREE.MeshStandardMaterial({
        color: 0x8f6b47,
        flatShading: true,
        roughness: 0.88,
      });
      const inst = new THREE.InstancedMesh(postGeom, postMat, postPositions.length);
      const dummy = new THREE.Object3D();
      for (let i = 0; i < postPositions.length; i++) {
        const [x, y, z] = postPositions[i];
        dummy.position.set(x, y, z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
      }
      inst.instanceMatrix.needsUpdate = true;
      this.borderGroup.add(inst);
    }
  }
}
