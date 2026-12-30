import * as THREE from 'three';
import { WORLD_CONFIG } from '../config/constants.js';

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

export function getParcelMeta(px, pz) {
  if (px === 0 && pz === 0) {
    return { name: '중앙 강변 구획 (거점)', biome: '강변 평지', price: 0 };
  }
  const dist = Math.abs(px) + Math.abs(pz);
  const ring = Math.max(Math.abs(px), Math.abs(pz));
  let dir = '';
  if (pz < 0) dir += '북';
  else if (pz > 0) dir += '남';
  if (px < 0) dir += '서';
  else if (px > 0) dir += '동';

  const biome =
    pz <= -2
      ? '북부 고원 광산지대'
      : px >= 1 && pz === 0
        ? '강 건너 비옥한 초원'
        : px <= -1 && pz >= 1
          ? '연못가 숲 지대'
          : ring >= 2
            ? '외곽 암반 고원'
            : '완만한 개척 평원';

  const price = dist === 1 ? 450 : dist === 2 && ring === 1 ? 750 : ring === 2 ? 1200 : 1600;
  return {
    name: `${dir}쪽 구획 (${px},${pz})`,
    biome,
    price,
  };
}

/**
 * 5x5 Territory Parcel Ownership System (200x200u per parcel).
 * Renders crisp low-poly perimeter boundary stakes & subtle glowing border lines along owned edges.
 */
export class ParcelSystem {
  constructor(worldRoot, terrain) {
    this.worldRoot = worldRoot;
    this.terrain = terrain;
    this.owned = new Set(['0,0']);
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

  serialize() {
    return [...this.owned];
  }

  isParcelOwned(px, pz) {
    return this.owned.has(parcelKey(px, pz));
  }

  isWorldPosOwned(x, z) {
    const [px, pz] = worldToParcel(x, z);
    return this.owned.has(parcelKey(px, pz));
  }

  getOwnedCount() {
    return this.owned.size;
  }

  getAdjacentPurchasableParcels() {
    const candidates = new Map();
    const dirs = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    for (const k of this.owned) {
      const [px, pz] = k.split(',').map(Number);
      for (const [dx, dz] of dirs) {
        const nx = px + dx;
        const nz = pz + dz;
        if (nx < -2 || nx > 2 || nz < -2 || nz > 2) continue;
        const nk = parcelKey(nx, nz);
        if (this.owned.has(nk) || candidates.has(nk)) continue;
        candidates.set(nk, {
          key: nk,
          px: nx,
          pz: nz,
          ...getParcelMeta(nx, nz),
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
