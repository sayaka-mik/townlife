import * as THREE from 'three';
import { WORLD_CONFIG } from '../config/constants.js';
import { chunkCoordKey, worldToChunkCoord } from './terrain.js';
import { BiomePCG } from '../world/biomePcg.js';

/**
 * 5x5 Chunk Time-Sliced Streaming Manager (100u chunks across 1,000x1,000u world).
 * Integrates TerrainEngine, BiomePCG (with TileGrid masking), Bridges, and Village Hub POIs.
 */
export class RegionManager {
  constructor(worldRoot, terrain, collision, propFactory, tileGrid = null, parcelSystem = null) {
    this.worldRoot = worldRoot;
    this.terrain = terrain;
    this.collision = collision;
    this.propFactory = propFactory;
    this.tileGrid = tileGrid;
    this.parcelSystem = parcelSystem;
    this.biomePcg = new BiomePCG();

    this.macro = null;
    this.activeChunks = new Map();
    this.buildQueue = [];
    this.queuedChunkKeys = new Set();
    this.poisByChunk = new Map();
    this.bridgesByChunk = new Map();

    this.debugAnchorsVisible = false;
    this.lastPlayerChunkKey = null;
    this._fallingTrees = [];
    this.onActiveChunksChanged = null;
  }

  isWorldPosInActiveChunks(wx, wz) {
    if (this.activeChunks.size === 0) return true;
    const [cx, cz] = worldToChunkCoord(wx, wz);
    return this.activeChunks.has(chunkCoordKey(cx, cz));
  }

  setTileGrid(tileGrid) {
    this.tileGrid = tileGrid;
  }

  setParcelSystem(parcelSystem) {
    this.parcelSystem = parcelSystem;
  }

  initMacroWorld(macro) {
    this.macro = macro;
    this.terrain.setWorldMacro(macro);
    this.collision.setWorldBounds(macro.bounds);

    this.poisByChunk.clear();
    this.bridgesByChunk.clear();

    for (const poi of macro.pois || []) {
      const [cx, cz] = worldToChunkCoord(poi.x, poi.z);
      const key = chunkCoordKey(cx, cz);
      if (!this.poisByChunk.has(key)) this.poisByChunk.set(key, []);
      this.poisByChunk.get(key).push(poi);
    }

    for (const bridge of macro.bridges || []) {
      const [cx, cz] = worldToChunkCoord(bridge.x, bridge.z);
      const key = chunkCoordKey(cx, cz);
      if (!this.bridgesByChunk.has(key)) this.bridgesByChunk.set(key, []);
      this.bridgesByChunk.get(key).push(bridge);
    }
  }

  _isChunkInsideMacro(cx, cz) {
    if (!this.macro) return false;
    const s = WORLD_CONFIG.CHUNK_SIZE;
    const centerX = cx * s;
    const centerZ = cz * s;
    const half = s * 0.5;
    const b = this.macro.bounds;
    return (
      centerX + half > b.minX &&
      centerX - half < b.maxX &&
      centerZ + half > b.minZ &&
      centerZ - half < b.maxZ
    );
  }

  updateStreaming(playerX, playerZ, forceImmediate = false) {
    const [pcx, pcz] = worldToChunkCoord(playerX, playerZ);
    const currentKey = chunkCoordKey(pcx, pcz);
    let chunksChanged = false;

    if (forceImmediate || currentKey !== this.lastPlayerChunkKey) {
      this.lastPlayerChunkKey = currentKey;

      const r = WORLD_CONFIG.ACTIVE_CHUNK_RADIUS;
      const needed = new Set();
      const missing = [];

      for (let dx = -r; dx <= r; dx++) {
        for (let dz = -r; dz <= r; dz++) {
          const cx = pcx + dx;
          const cz = pcz + dz;
          if (!this._isChunkInsideMacro(cx, cz)) continue;
          const key = chunkCoordKey(cx, cz);
          needed.add(key);
          if (!this.activeChunks.has(key) && !this.queuedChunkKeys.has(key)) {
            missing.push({ cx, cz, key, distSq: dx * dx + dz * dz });
          }
        }
      }

      for (const key of [...this.activeChunks.keys()]) {
        if (!needed.has(key)) {
          this._unloadChunk(key);
          chunksChanged = true;
        }
      }

      if (this.buildQueue.length > 0) {
        this.buildQueue = this.buildQueue.filter((item) => {
          const keep = needed.has(item.key);
          if (!keep) this.queuedChunkKeys.delete(item.key);
          return keep;
        });
      }

      missing.sort((a, b) => a.distSq - b.distSq);
      for (const item of missing) {
        if (forceImmediate) {
          this._loadChunk(item.cx, item.cz, item.key);
          chunksChanged = true;
        } else {
          this.buildQueue.push(item);
          this.queuedChunkKeys.add(item.key);
        }
      }
    }

    if (!forceImmediate && this.buildQueue.length > 0) {
      const next = this.buildQueue.shift();
      this.queuedChunkKeys.delete(next.key);
      if (!this.activeChunks.has(next.key)) {
        this._loadChunk(next.cx, next.cz, next.key);
        chunksChanged = true;
      }
    }

    if (chunksChanged) {
      this.onActiveChunksChanged?.();
    }
  }

  refreshChunkAtWorldPos(wx, wz) {
    const [cx, cz] = worldToChunkCoord(wx, wz);
    const key = chunkCoordKey(cx, cz);
    if (this.activeChunks.has(key)) {
      this._unloadChunk(key);
      this._loadChunk(cx, cz, key);
    }
  }

  _loadChunk(cx, cz, key) {
    const group = new THREE.Group();
    group.name = `chunk_${key}`;

    const terrainGroup = this.terrain.buildChunkTerrainGroup(cx, cz);
    group.add(terrainGroup);

    const colliders = [];
    const animatedObjects = [];

    const pcgResult = this.biomePcg.buildChunkNature(
      cx,
      cz,
      this.macro,
      this.terrain,
      this.tileGrid,
      this.parcelSystem
    );
    group.add(pcgResult.group);
    colliders.push(...pcgResult.colliders);

    for (const bridge of this.bridgesByChunk.get(key) || []) {
      const built = this.propFactory.buildBridge(bridge, this.macro.palette);
      group.add(built.mesh);
      colliders.push(...built.colliders);
    }

    const chunkPois = this.poisByChunk.get(key) || [];
    for (const poi of chunkPois) {
      for (const lm of poi.landmarks || []) {
        const y = this.terrain.getGroundHeight(lm.x, lm.z);
        const built = this.propFactory.buildLandmark(lm, y, this.macro.palette);
        if (built.mesh) group.add(built.mesh);
        if (built.colliders) {
          for (const c of built.colliders) {
            colliders.push({ ...c, category: 'building' });
          }
        }
        if (built.animate) animatedObjects.push(built.animate);
      }
      for (const prop of poi.props || []) {
        const y = this.terrain.getGroundHeight(prop.x, prop.z);
        const built = this.propFactory.buildProp(prop, y, this.macro.palette);
        if (built.mesh) group.add(built.mesh);
        if (built.colliders) colliders.push(...built.colliders);
        if (built.animate) animatedObjects.push(built.animate);
      }
    }

    const debugGroup = this._buildChunkDebugFrame(cx, cz);
    debugGroup.visible = this.debugAnchorsVisible;
    group.add(debugGroup);

    this.collision.setRegionColliders(key, colliders);
    this.worldRoot.add(group);
    this.activeChunks.set(key, {
      cx,
      cz,
      group,
      animatedObjects,
      debugGroup,
      pois: chunkPois,
      trees: pcgResult.trees || [],
    });
  }

  getActiveTreesNear(pos, maxDist = 7.5) {
    const out = [];
    const maxSq = maxDist * maxDist;
    for (const entry of this.activeChunks.values()) {
      for (const tree of entry.trees || []) {
        const dx = tree.x - pos.x;
        const dz = tree.z - pos.z;
        if (dx * dx + dz * dz <= maxSq) out.push(tree);
      }
    }
    return out;
  }

  findBestChoppableTree(pos, forwardXZ = null, maxDist = 4.6, preferWorldPos = null) {
    const candidates = this.getActiveTreesNear(pos, Math.max(maxDist, 6.8));
    if (candidates.length === 0) return null;

    if (preferWorldPos && Number.isFinite(preferWorldPos.x) && Number.isFinite(preferWorldPos.z)) {
      let directBest = null;
      let directDist = 2.8;
      for (const tree of candidates) {
        const playerDist = Math.hypot(pos.x - tree.x, pos.z - tree.z);
        if (playerDist > 6.6) continue;
        const clickDist = Math.hypot(preferWorldPos.x - tree.x, preferWorldPos.z - tree.z);
        if (clickDist <= directDist) {
          directDist = clickDist;
          directBest = tree;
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
    for (const tree of candidates) {
      const dx = tree.x - pos.x;
      const dz = tree.z - pos.z;
      const d = Math.hypot(dx, dz);
      if (d > maxDist) continue;
      let score = -d;
      if (hasFwd && d > 0.05) {
        const dot = (dx * fx + dz * fz) / d;
        if (dot >= 0.45) score += 4.5 + dot * 1.4;
        else if (dot >= 0.0) score += 1.2;
        else score -= 1.8;
      }
      if (score > bestScore) {
        bestScore = score;
        best = tree;
      }
    }
    return best;
  }

  spawnFallingTree(tree, awayFromPos = null) {
    const mats = this.biomePcg._sharedTreeMats;
    if (!tree || !mats) return;
    const pivot = new THREE.Group();
    pivot.position.set(tree.x, tree.y - 0.1, tree.z);

    let fallYaw = tree.yaw;
    if (awayFromPos) {
      fallYaw = Math.atan2(tree.x - awayFromPos.x, tree.z - awayFromPos.z);
    }
    pivot.rotation.y = fallYaw;

    const inner = new THREE.Group();
    const trunk = new THREE.Mesh(this.biomePcg.trunkGeom, mats.trunkMat);
    trunk.scale.setScalar(tree.scale);
    inner.add(trunk);

    if (tree.isBroadleaf) {
      const crown = new THREE.Mesh(this.biomePcg.broadleafGeom, mats.broadleafMat);
      crown.scale.setScalar(tree.scale);
      inner.add(crown);
    } else {
      const c1 = new THREE.Mesh(this.biomePcg.foliageLowerGeom, mats.leafDarkMat);
      const c2 = new THREE.Mesh(this.biomePcg.foliageUpperGeom, mats.leafMidMat);
      c1.scale.setScalar(tree.scale);
      c2.scale.setScalar(tree.scale);
      inner.add(c1, c2);
    }
    pivot.add(inner);
    this.worldRoot.add(pivot);
    this._fallingTrees.push({ pivot, inner, age: 0, duration: 0.56 });
  }

  updateFallingTrees(dt) {
    for (let i = this._fallingTrees.length - 1; i >= 0; i--) {
      const f = this._fallingTrees[i];
      f.age += dt;
      const t = Math.min(1, f.age / f.duration);
      const ease = t * t;
      f.inner.rotation.x = ease * (Math.PI * 0.49);
      if (t > 0.65) {
        const shrink = Math.max(0.01, 1 - (t - 0.65) / 0.35);
        f.pivot.scale.setScalar(shrink);
      }
      if (t >= 1) {
        this.worldRoot.remove(f.pivot);
        this._fallingTrees.splice(i, 1);
      }
    }
  }

  _unloadChunk(key) {
    const entry = this.activeChunks.get(key);
    if (!entry) return;

    this.worldRoot.remove(entry.group);
    entry.group.traverse((obj) => {
      if (obj.geometry && !obj.isInstancedMesh) obj.geometry.dispose();
      if (obj.material) {
        const disposeIfOwned = (m) => {
          if (m && !m.userData?.shared) m.dispose();
        };
        if (Array.isArray(obj.material)) obj.material.forEach(disposeIfOwned);
        else disposeIfOwned(obj.material);
      }
    });

    this.terrain.unloadChunk(key);
    this.collision.removeRegionColliders(key);
    this.activeChunks.delete(key);
  }

  _buildChunkDebugFrame(cx, cz) {
    const s = WORLD_CONFIG.CHUNK_SIZE;
    const x = cx * s;
    const z = cz * s;
    const y = this.terrain.getGroundHeight(x, z) + 6;
    const g = new THREE.Group();
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.35, 0.35, 12, 6),
      new THREE.MeshBasicMaterial({ color: 0x6ce5ff, wireframe: true })
    );
    pole.position.set(x, y, z);
    g.add(pole);
    return g;
  }

  reloadAllAround(x, z) {
    this.buildQueue = [];
    this.queuedChunkKeys.clear();
    for (const key of [...this.activeChunks.keys()]) {
      this._unloadChunk(key);
    }
    this.lastPlayerChunkKey = null;
    this.updateStreaming(x, z, true);
  }

  setDebugAnchorsVisible(visible) {
    this.debugAnchorsVisible = visible;
    for (const entry of this.activeChunks.values()) {
      entry.debugGroup.visible = visible;
    }
  }

  updateAnimatedProps(time, dt) {
    for (const entry of this.activeChunks.values()) {
      for (const anim of entry.animatedObjects) {
        anim(time, dt);
      }
    }
  }
}
