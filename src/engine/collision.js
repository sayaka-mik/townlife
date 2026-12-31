import { WORLD_CONFIG } from '../config/constants.js';
import { chunkCoordKey, worldToChunkCoord } from './terrain.js';

/**
 * Spatial collision system for world boundaries & static building/rock/tree/tile colliders.
 * Strictly zero terrain slope movement blocking (free climbing with gentle >=35 deg slowdown in Player).
 */
export class CollisionSystem {
  constructor(terrain) {
    this.terrain = terrain;
    this.regionColliders = new Map();
    this.dynamicColliders = []; // Placed shipping bins & active ore nodes
    this.worldBounds = {
      minX: -WORLD_CONFIG.WORLD_HALF + 4,
      maxX: WORLD_CONFIG.WORLD_HALF - 4,
      minZ: -WORLD_CONFIG.WORLD_HALF + 4,
      maxZ: WORLD_CONFIG.WORLD_HALF - 4,
    };
  }

  setRegionColliders(regionKey, colliders) {
    this.regionColliders.set(regionKey, colliders);
  }

  removeRegionColliders(regionKey) {
    this.regionColliders.delete(regionKey);
  }

  setDynamicColliders(list) {
    this.dynamicColliders = list || [];
  }

  setWorldBounds(bounds) {
    if (!bounds) return;
    const margin = 4.0;
    this.worldBounds = {
      minX: bounds.minX + margin,
      maxX: bounds.maxX - margin,
      minZ: bounds.minZ + margin,
      maxZ: bounds.maxZ - margin,
    };
  }

  _resolveAgainstList(nx, nz, radius, list) {
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (c.type === 'circle') {
        const ox = nx - c.x;
        const oz = nz - c.z;
        const minDist = radius + c.radius;
        const distSq = ox * ox + oz * oz;
        if (distSq < minDist * minDist) {
          const dist = Math.sqrt(distSq) || 0.0001;
          const push = minDist - dist;
          nx += (ox / dist) * push;
          nz += (oz / dist) * push;
        }
      } else if (c.type === 'box') {
        const yaw = c.yaw || 0;
        const cos = Math.cos(yaw);
        const sin = Math.sin(yaw);
        const relX = nx - c.x;
        const relZ = nz - c.z;
        const lx = relX * cos - relZ * sin;
        const lz = relX * sin + relZ * cos;

        const clampedX = Math.max(-c.halfW, Math.min(c.halfW, lx));
        const clampedZ = Math.max(-c.halfD, Math.min(c.halfD, lz));
        const diffX = lx - clampedX;
        const diffZ = lz - clampedZ;
        const distSq = diffX * diffX + diffZ * diffZ;
        if (distSq < radius * radius) {
          let pushLX = 0;
          let pushLZ = 0;
          if (distSq > 1e-6) {
            const dist = Math.sqrt(distSq);
            const pen = radius - dist;
            pushLX = (diffX / dist) * pen;
            pushLZ = (diffZ / dist) * pen;
          } else {
            const penX = c.halfW - Math.abs(lx) + radius;
            const penZ = c.halfD - Math.abs(lz) + radius;
            if (penX < penZ) pushLX = lx >= 0 ? penX : -penX;
            else pushLZ = lz >= 0 ? penZ : -penZ;
          }
          nx += pushLX * cos + pushLZ * sin;
          nz += -pushLX * sin + pushLZ * cos;
        }
      }
    }
    return [nx, nz];
  }

  _hitsAnyCollider(nx, nz, radius, list, buildingsOnly = false) {
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (buildingsOnly && c.category !== 'building') continue;
      if (c.type === 'circle') {
        const ox = nx - c.x;
        const oz = nz - c.z;
        const minDist = radius + c.radius;
        if (ox * ox + oz * oz < minDist * minDist) return true;
      } else if (c.type === 'box') {
        const yaw = c.yaw || 0;
        const cos = Math.cos(yaw);
        const sin = Math.sin(yaw);
        const relX = nx - c.x;
        const relZ = nz - c.z;
        const lx = relX * cos - relZ * sin;
        const lz = relX * sin + relZ * cos;
        const clampedX = Math.max(-c.halfW, Math.min(c.halfW, lx));
        const clampedZ = Math.max(-c.halfD, Math.min(c.halfD, lz));
        const diffX = lx - clampedX;
        const diffZ = lz - clampedZ;
        if (diffX * diffX + diffZ * diffZ < radius * radius) return true;
      }
    }
    return false;
  }

  isPositionBlocked(x, z, radius = 0.6, options = null) {
    if (
      x < this.worldBounds.minX ||
      x > this.worldBounds.maxX ||
      z < this.worldBounds.minZ ||
      z > this.worldBounds.maxZ
    ) {
      return true;
    }
    const buildingsOnly = Boolean(options && options.buildingsOnly);
    const [acx, acz] = worldToChunkCoord(x, z);
    for (let oxChunk = -1; oxChunk <= 1; oxChunk++) {
      for (let ozChunk = -1; ozChunk <= 1; ozChunk++) {
        const colliders = this.regionColliders.get(chunkCoordKey(acx + oxChunk, acz + ozChunk));
        if (
          colliders &&
          colliders.length > 0 &&
          this._hitsAnyCollider(x, z, radius, colliders, buildingsOnly)
        ) {
          return true;
        }
      }
    }
    if (
      this.dynamicColliders.length > 0 &&
      this._hitsAnyCollider(x, z, radius, this.dynamicColliders, buildingsOnly)
    ) {
      return true;
    }
    return false;
  }

  resolveHorizontalMove(x, z, dx, dz, radius) {
    let nx = Math.max(this.worldBounds.minX, Math.min(this.worldBounds.maxX, x + dx));
    let nz = Math.max(this.worldBounds.minZ, Math.min(this.worldBounds.maxZ, z + dz));

    const [acx, acz] = worldToChunkCoord(nx, nz);
    for (let iter = 0; iter < 2; iter++) {
      for (let oxChunk = -1; oxChunk <= 1; oxChunk++) {
        for (let ozChunk = -1; ozChunk <= 1; ozChunk++) {
          const colliders = this.regionColliders.get(chunkCoordKey(acx + oxChunk, acz + ozChunk));
          if (colliders && colliders.length > 0) {
            [nx, nz] = this._resolveAgainstList(nx, nz, radius, colliders);
          }
        }
      }
      if (this.dynamicColliders.length > 0) {
        [nx, nz] = this._resolveAgainstList(nx, nz, radius, this.dynamicColliders);
      }
    }

    return {
      x: Math.max(this.worldBounds.minX, Math.min(this.worldBounds.maxX, nx)),
      z: Math.max(this.worldBounds.minZ, Math.min(this.worldBounds.maxZ, nz)),
    };
  }
}
