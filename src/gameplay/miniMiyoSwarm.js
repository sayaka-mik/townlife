import * as THREE from 'three';
import { ITEMS } from '../config/constants.js';
import { getParcelBounds, getParcelMeta, parcelKey } from '../world/parcelSystem.js';
import { tileToWorldCenter } from '../world/tileGrid.js';

export const MINI_MIYO_GLOBAL_RENDER_CAP = 60;
export const MINI_MIYO_VISIBLE_RANGE = 80;
export const MINI_MIYO_FOLLOW_POOL_CAP = 30;
const MINI_BOT_SPEED = 11.8;

function paintSolid(geom, hex) {
  const nonIdx = geom.index ? geom.toNonIndexed() : geom;
  const pos = nonIdx.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color(hex);
  for (let i = 0; i < pos.count; i++) {
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  nonIdx.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  if (nonIdx !== geom) geom.dispose();
  return nonIdx;
}

function mergeVertexColored(parts) {
  const positions = [];
  const normals = [];
  const colors = [];
  for (const g of parts) {
    const pos = g.attributes.position;
    const norm = g.attributes.normal;
    const col = g.attributes.color;
    for (let i = 0; i < pos.count; i++) {
      positions.push(pos.getX(i), pos.getY(i), pos.getZ(i));
      normals.push(norm.getX(i), norm.getY(i), norm.getZ(i));
      colors.push(col.getX(i), col.getY(i), col.getZ(i));
    }
    g.dispose();
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  merged.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return merged;
}

/**
 * Single merged vertex-colored chibi Mini-Miyo (~0.92u tall, ~0.52x scale of big Miyo).
 * Renders all 60 simultaneous Mini-Miyos in 1 SINGLE draw call with 0 shadows & 0 nameplates!
 */
function buildChibiMiniMiyoGeometry() {
  const parts = [];
  const add = (geom, hex, tx = 0, ty = 0, tz = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
    if (sx !== 1 || sy !== 1 || sz !== 1) geom.scale(sx, sy, sz);
    if (rx) geom.rotateX(rx);
    if (ry) geom.rotateY(ry);
    if (rz) geom.rotateZ(rz);
    if (tx || ty || tz) geom.translate(tx, ty, tz);
    parts.push(paintSolid(geom, hex));
  };

  // Little shoes + tights legs
  add(new THREE.BoxGeometry(0.08, 0.16, 0.1), 0x262934, -0.065, 0.09, 0.01);
  add(new THREE.BoxGeometry(0.08, 0.16, 0.1), 0x262934, 0.065, 0.09, 0.01);
  // Navy pleated chibi skirt
  add(new THREE.CylinderGeometry(0.11, 0.22, 0.24, 7), 0x28344c, 0, 0.28, 0);
  // Crimson cardigan torso + puffy sleeves
  add(new THREE.BoxGeometry(0.26, 0.24, 0.18), 0xa81f36, 0, 0.49, -0.01);
  add(new THREE.BoxGeometry(0.11, 0.18, 0.12), 0xf4f5fa, 0, 0.5, 0.04);
  // Teal chest ribbon
  add(new THREE.OctahedronGeometry(0.065, 0), 0x2d948a, 0, 0.54, 0.11, 0, 0, 0, 1.3, 0.85, 0.55);
  // Chibi head (slightly big & cute!)
  add(new THREE.SphereGeometry(0.175, 8, 7), 0xf8dfd0, 0, 0.74, 0);
  // Amber eyes
  add(new THREE.BoxGeometry(0.045, 0.05, 0.025), 0xe8a838, -0.06, 0.73, 0.16);
  add(new THREE.BoxGeometry(0.045, 0.05, 0.025), 0xe8a838, 0.06, 0.73, 0.16);
  // Lavender hair cap + bangs + back hair
  add(new THREE.SphereGeometry(0.19, 8, 7), 0xb2bce6, 0, 0.78, -0.035);
  add(new THREE.BoxGeometry(0.24, 0.085, 0.065), 0xb2bce6, 0, 0.815, 0.148);
  add(new THREE.BoxGeometry(0.32, 0.34, 0.11), 0xb2bce6, 0, 0.56, -0.14);
  // Tall upright lavender + indigo-tip bunny ears!
  add(new THREE.ConeGeometry(0.055, 0.25, 5), 0xb2bce6, -0.085, 1.03, -0.01, 0, 0, 0.16, 0.85, 1.0, 0.55);
  add(new THREE.ConeGeometry(0.04, 0.14, 5), 0x6e759c, -0.105, 1.15, -0.01, 0, 0, 0.16, 0.82, 1.0, 0.52);
  add(new THREE.ConeGeometry(0.055, 0.26, 5), 0xb2bce6, 0.085, 1.03, -0.01, 0, 0, -0.15, 0.85, 1.0, 0.55);
  add(new THREE.ConeGeometry(0.04, 0.14, 5), 0x6e759c, 0.105, 1.15, -0.01, 0, 0, -0.15, 0.82, 1.0, 0.52);

  return mergeVertexColored(parts);
}

/**
 * High-Performance Single-Draw-Call InstancedMesh Mini-Miyo Swarm Engine.
 *
 * Key guarantees:
 * 1. Single `pendingTasks` queue per managed parcel (and 1 follow-assist pool capped at 30).
 * 2. Off-screen parcels consume tasks mathematically from the SAME queue; warping in mid-work
 *    seamlessly spawns 3D Mini-Miyos on remaining tasks (zero double-harvest bugs!).
 * 3. Immediate task reservation lock + seed pre-deduction on dispatch (refunded on cancel/recall)
 *    so seed counts can NEVER go negative or steal below `seedReserveQty`.
 * 4. Mini-Miyos ignore ALL terrain/water/building/tree collisions, hopping directly to tasks.
 * 5. Global render cap = 60 simultaneous Mini-Miyos within 80u of player; 0 shadows, 0 nameplates.
 * 6. Aggregated summary notifications every ~2s or on full recall (zero per-tile SFX/DOM spam).
 */
export class MiniMiyoSwarm {
  constructor(worldRoot, terrain, tileGrid, oreManager, economy, parcelSystem, miyoManager, callbacks = {}) {
    this.worldRoot = worldRoot;
    this.terrain = terrain;
    this.tileGrid = tileGrid;
    this.oreManager = oreManager;
    this.economy = economy;
    this.parcelSystem = parcelSystem;
    this.miyoManager = miyoManager;
    this.callbacks = callbacks;

    this._dummy = new THREE.Object3D();
    this._nextTaskId = 1;
    this._scanTimer = 0.6;
    this._autoForestTimer = 3.5;

    // parcelKey ("px,pz") or "follow" -> { key, label, tasks: [], taskKeys: Set, mathAccum: 0, statsBuf, flushTimer }
    this.queues = new Map();
    // Active 3D bouncing Mini-Miyo agents
    this.agents = [];

    const geom = buildChibiMiniMiyoGeometry();
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      flatShading: true,
      roughness: 0.78,
      metalness: 0.04,
    });
    this.instMesh = new THREE.InstancedMesh(geom, mat, MINI_MIYO_GLOBAL_RENDER_CAP);
    this.instMesh.name = 'mini_miyo_swarm';
    this.instMesh.castShadow = false;
    this.instMesh.receiveShadow = false;
    this.instMesh.frustumCulled = false;
    this.instMesh.count = 0;
    this.worldRoot.add(this.instMesh);
  }

  _emptyStatsBuf() {
    return {
      items: {},
      replanted: 0,
      shipped: 0,
      total: 0,
    };
  }

  _ensureQueue(qKey, label = '') {
    if (!this.queues.has(qKey)) {
      this.queues.set(qKey, {
        key: qKey,
        label,
        tasks: [],
        taskKeys: new Set(),
        mathAccum: 0,
        statsBuf: this._emptyStatsBuf(),
        flushTimer: 0,
      });
    }
    const q = this.queues.get(qKey);
    if (label) q.label = label;
    return q;
  }

  _pushTask(queue, task) {
    if (queue.taskKeys.has(task.key)) return false;
    task.id = this._nextTaskId++;
    task.reserved = false;
    task.seedPreDeducted = false;
    task.done = false;
    queue.tasks.push(task);
    queue.taskKeys.add(task.key);
    return true;
  }

  _releaseTask(task) {
    if (!task) return;
    if (task.seedPreDeducted && task.seedId) {
      this.economy.inventory[task.seedId] = (this.economy.inventory[task.seedId] || 0) + 1;
      task.seedPreDeducted = false;
    }
    task.reserved = false;
  }

  _pruneQueue(queue) {
    if (!queue || queue.tasks.length === 0) return;
    const kept = [];
    queue.taskKeys.clear();
    for (const t of queue.tasks) {
      if (t.done) continue;
      kept.push(t);
      queue.taskKeys.add(t.key);
    }
    queue.tasks = kept;
  }

  /**
   * Refreshes pendingTasks for a single `200×200u` parcel managed by a `staff` Miyo.
   * Never tills new soil or places traps; handles ripe crops, remembered `lastCrop` replanting,
   * ready fish traps, owned ore veins, and active natural trees inside the parcel!
   */
  refreshParcelQueue(px, pz) {
    const pKey = parcelKey(px, pz);
    if (!this.parcelSystem?.isParcelOwned?.(px, pz)) return null;
    const meta = getParcelMeta(px, pz);
    const queue = this._ensureQueue(pKey, meta.name);
    this._pruneQueue(queue);

    const bounds = getParcelBounds(px, pz);
    const isFrozen = Boolean(this.callbacks.isCropsFrozen?.());
    const rp = this.miyoManager?.getReplantSettings?.() || { autoReplantPaused: false, seedReserveQty: 10 };

    // 1. Ripe crops, ready fish traps, and remembered empty `lastCrop` plots
    if (this.tileGrid?.tiles) {
      for (const [k, t] of this.tileGrid.tiles.entries()) {
        const [tx, tz] = k.split(',').map(Number);
        const [wx, wz] = tileToWorldCenter(tx, tz);
        if (wx < bounds.minX || wx >= bounds.maxX || wz < bounds.minZ || wz >= bounds.maxZ) continue;

        if (this.tileGrid._isRipeHarvestable(t)) {
          this._pushTask(queue, {
            key: `tile:${k}`,
            kind: t.obj === 'fish_trap' ? 'fish_trap' : 'crop',
            tx,
            tz,
            x: wx,
            z: wz,
          });
        } else if (
          !isFrozen &&
          !rp.autoReplantPaused &&
          t.floor === 'tilled_soil' &&
          !t.obj &&
          t.meta?.lastCrop
        ) {
          const seedId = this.tileGrid.getSeedIdForCrop?.(t.meta.lastCrop);
          if (seedId && (this.economy.inventory[seedId] || 0) > rp.seedReserveQty) {
            this._pushTask(queue, {
              key: `replant:${k}`,
              kind: 'replant',
              tx,
              tz,
              x: wx,
              z: wz,
              cropId: t.meta.lastCrop,
              seedId,
            });
          }
        }
      }
    }

    // 2. Owned unmined ore veins inside the parcel
    if (this.oreManager?.nodes) {
      for (const node of this.oreManager.nodes) {
        if (node.mined) continue;
        if (node.x < bounds.minX || node.x >= bounds.maxX || node.z < bounds.minZ || node.z >= bounds.maxZ) continue;
        this._pushTask(queue, {
          key: `ore:${node.id}`,
          kind: 'ore',
          node,
          x: node.x,
          z: node.z,
        });
      }
    }

    // 3. Mature choppable trees in loaded chunks inside this parcel
    const trees = this.callbacks.getTreesInParcel?.(px, pz) || [];
    for (const tree of trees) {
      if (!tree || tree.isSapling) continue;
      this._pushTask(queue, {
        key: `tree:${tree.key}`,
        kind: 'tree',
        tree,
        x: tree.x,
        z: tree.z,
      });
    }

    return queue;
  }

  /**
   * Refreshes the shared follow-assist queue around the player (capped at 30 Mini-Miyos total).
   */
  refreshFollowQueue(playerPos, assistMiyos) {
    if (!playerPos || !assistMiyos || assistMiyos.length === 0) return null;
    const queue = this._ensureQueue('follow', '동행 보조');
    this._pruneQueue(queue);

    // Drop stale follow tasks that drifted far from player
    for (const t of queue.tasks) {
      if (!t.reserved && Math.hypot(t.x - playerPos.x, t.z - playerPos.z) > 36) {
        t.done = true;
      }
    }
    this._pruneQueue(queue);

    const maxLevel = assistMiyos.reduce((m, c) => Math.max(m, c.level || 1), 1);
    const radius = maxLevel >= 3 ? 24 : 18;
    const isFrozen = Boolean(this.callbacks.isCropsFrozen?.());
    const rp = this.miyoManager?.getReplantSettings?.() || { autoReplantPaused: false, seedReserveQty: 10 };

    if (this.tileGrid?.tiles) {
      for (const [k, t] of this.tileGrid.tiles.entries()) {
        const [tx, tz] = k.split(',').map(Number);
        const [wx, wz] = tileToWorldCenter(tx, tz);
        if (Math.hypot(wx - playerPos.x, wz - playerPos.z) > radius) continue;
        if (!this.parcelSystem?.isWorldPosOwned?.(wx, wz)) continue;

        if (this.tileGrid._isRipeHarvestable(t)) {
          this._pushTask(queue, {
            key: `tile:${k}`,
            kind: t.obj === 'fish_trap' ? 'fish_trap' : 'crop',
            tx,
            tz,
            x: wx,
            z: wz,
          });
        } else if (
          maxLevel >= 2 &&
          !isFrozen &&
          !rp.autoReplantPaused &&
          t.floor === 'tilled_soil' &&
          !t.obj &&
          t.meta?.lastCrop
        ) {
          const seedId = this.tileGrid.getSeedIdForCrop?.(t.meta.lastCrop);
          if (seedId && (this.economy.inventory[seedId] || 0) > rp.seedReserveQty) {
            this._pushTask(queue, {
              key: `replant:${k}`,
              kind: 'replant',
              tx,
              tz,
              x: wx,
              z: wz,
              cropId: t.meta.lastCrop,
              seedId,
            });
          }
        }
      }
    }

    if (maxLevel >= 3 && this.oreManager?.nodes) {
      for (const node of this.oreManager.nodes) {
        if (node.mined) continue;
        if (Math.hypot(node.x - playerPos.x, node.z - playerPos.z) > radius) continue;
        if (!this.parcelSystem?.isWorldPosOwned?.(node.x, node.z)) continue;
        this._pushTask(queue, {
          key: `ore:${node.id}`,
          kind: 'ore',
          node,
          x: node.x,
          z: node.z,
        });
      }
    }

    if (maxLevel >= 3 && this.callbacks.getActiveTreesNear) {
      const trees = this.callbacks.getActiveTreesNear(playerPos, radius) || [];
      for (const tree of trees) {
        if (!tree || tree.isSapling) continue;
        if (!this.parcelSystem?.isWorldPosOwned?.(tree.x, tree.z)) continue;
        this._pushTask(queue, {
          key: `tree:${tree.key}`,
          kind: 'tree',
          tree,
          x: tree.x,
          z: tree.z,
        });
      }
    }

    return queue;
  }

  /**
   * Refreshes all active managed parcel queues on a new morning so Mini-Miyos burst out immediately!
   */
  onNewMorning(playerPos = null) {
    // Release & clear any stale agents from previous day (refunding pre-deducted seeds safely)
    for (const a of this.agents) {
      if (a.task) this._releaseTask(a.task);
    }
    this.agents = [];
    this.instMesh.count = 0;

    for (const q of this.queues.values()) {
      q.tasks = [];
      q.taskKeys.clear();
      q.mathAccum = 0;
    }

    for (const c of this._getStaffManagers()) {
      const [px, pz] = c.assignedParcel.split(',').map(Number);
      if (Number.isFinite(px) && Number.isFinite(pz)) {
        this.refreshParcelQueue(px, pz);
      }
    }
    if (playerPos) {
      this.refreshFollowQueue(playerPos, this._getAssistMiyos());
    }
    this._scanTimer = 1.2;
  }

  _getStaffManagers() {
    const out = [];
    const seenParcels = new Set();
    for (const c of this.miyoManager?.clones || []) {
      if (!c.joined || c.mode !== 'staff' || !c.assignedParcel) continue;
      if (seenParcels.has(c.assignedParcel)) continue;
      seenParcels.add(c.assignedParcel);
      out.push(c);
    }
    return out;
  }

  _getAssistMiyos() {
    return (this.miyoManager?.clones || []).filter((c) => c.joined && c.mode === 'assist');
  }

  _getStrollMiyos() {
    return (this.miyoManager?.clones || []).filter((c) => c.joined && c.mode === 'stroll');
  }

  /**
   * Claims the closest unreserved task in `queue`, locking `task.reserved = true`
   * and pre-deducting 1 seed on dispatch for `replant` tasks!
   */
  _claimNextTask(queue, fromX, fromZ, preDeductSeed = true) {
    if (!queue || queue.tasks.length === 0) return null;
    const isFrozen = Boolean(this.callbacks.isCropsFrozen?.());
    const rp = this.miyoManager?.getReplantSettings?.() || { autoReplantPaused: false, seedReserveQty: 10 };

    let best = null;
    let bestDistSq = Infinity;
    for (const t of queue.tasks) {
      if (t.done || t.reserved) continue;
      if (t.kind === 'replant') {
        if (isFrozen || rp.autoReplantPaused) continue;
        if (!t.seedId || (this.economy.inventory[t.seedId] || 0) <= rp.seedReserveQty) continue;
      }
      const dx = t.x - fromX;
      const dz = t.z - fromZ;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        best = t;
      }
    }
    if (!best) return null;

    best.reserved = true;
    if (best.kind === 'replant' && preDeductSeed && best.seedId) {
      this.economy.inventory[best.seedId] -= 1;
      best.seedPreDeducted = true;
    }
    return best;
  }

  _recordWorkToSummary(queue, itemId, count) {
    if (!queue || !itemId || count <= 0) return;
    queue.statsBuf.items[itemId] = (queue.statsBuf.items[itemId] || 0) + count;
    queue.statsBuf.total += count;
  }

  _executeTask(task, manager, queue) {
    if (!task || task.done) return false;
    task.done = true;

    const isFrozen = Boolean(this.callbacks.isCropsFrozen?.());
    const rp = this.miyoManager?.getReplantSettings?.() || { autoReplantPaused: false, seedReserveQty: 10 };

    if (task.kind === 'replant') {
      const tile = this.tileGrid?.getTile?.(task.tx, task.tz);
      const validEmpty = Boolean(tile && tile.floor === 'tilled_soil' && !tile.obj && tile.meta?.lastCrop);
      if (!validEmpty || isFrozen || rp.autoReplantPaused) {
        // Refund pre-deducted seed if plot was altered/paused while in transit!
        if (task.seedPreDeducted && task.seedId) {
          this.economy.inventory[task.seedId] = (this.economy.inventory[task.seedId] || 0) + 1;
          task.seedPreDeducted = false;
        }
        return false;
      }
      if (task.seedPreDeducted) {
        // Seed already safely deducted on dispatch!
        task.seedPreDeducted = false;
        tile.obj = task.cropId;
        tile.stage = 0;
        tile.meta = { lastCrop: task.cropId };
        this.tileGrid.rebuildVisuals();
      } else {
        const res = this.tileGrid.replantRememberedTileForHelper(
          task.tx,
          task.tz,
          this.economy.inventory,
          rp.seedReserveQty
        );
        if (!res.ok) return false;
      }
      if (manager) manager.stats.replanted += 1;
      queue.statsBuf.replanted += 1;
      queue.statsBuf.total += 1;
      return true;
    }

    if (task.kind === 'crop' || task.kind === 'fish_trap') {
      const canReplant = !isFrozen && !rp.autoReplantPaused && (!manager || manager.mode === 'staff' || manager.level >= 2);
      const res = this.tileGrid.harvestTileForHelper(
        task.tx,
        task.tz,
        this.economy.inventory,
        canReplant,
        rp.seedReserveQty
      );
      if (!res.ok) return false;
      for (const ev of res.events) {
        this.economy.addItem(ev.itemId, ev.count);
        this._recordWorkToSummary(queue, ev.itemId, ev.count);
        if (ev.isFish) {
          this.economy.stats.miyoFished = (this.economy.stats.miyoFished || 0) + ev.count;
          if (manager) manager.stats.trapped += ev.count;
        } else {
          this.economy.stats.miyoHarvests = (this.economy.stats.miyoHarvests || 0) + ev.count;
          if (manager) manager.stats.harvested += ev.count;
        }
      }
      if (res.replanted) {
        if (manager) manager.stats.replanted += 1;
        queue.statsBuf.replanted += 1;
      }
      // Respect manager autoShip toggle (only freshly gathered crops/fish above daily quest reserve!)
      if (manager?.autoShip && res.events.length > 0) {
        const bin = this.tileGrid?.findNearestShippingBin?.({ x: task.x, z: task.z }, 140);
        if (bin) {
          const barnBonus = this.callbacks.getParcelBonusesAtWorld?.(bin.x, bin.z)?.shippingBonus || 0;
          const shipRes = this.economy.depositMiyoGatheredToShippingBin(res.events, barnBonus);
          if (shipRes.count > 0) {
            manager.stats.shipped += shipRes.count;
            queue.statsBuf.shipped += shipRes.count;
          }
        }
      }
      return true;
    }

    if (task.kind === 'ore' && task.node) {
      if (task.node.mined) return false;
      const res = this.oreManager.mineSpecificNode(task.node, 4);
      if (!res.hit || !res.broken) return false;
      this.economy.addItem(res.itemId, res.count);
      this.economy.stats.miyoMined = (this.economy.stats.miyoMined || 0) + 1;
      if (manager) manager.stats.mined += 1;
      this._recordWorkToSummary(queue, res.itemId, res.count);
      this.callbacks.onStructureChanged?.();
      return true;
    }

    if (task.kind === 'tree' && task.tree) {
      const res = this.callbacks.chopTreeForMini?.(task.tree);
      if (!res || !res.hit || !res.felled) return false;
      this.economy.addItem('wood', res.woodCount);
      this.economy.stats.miyoChopped = (this.economy.stats.miyoChopped || 0) + 1;
      if (manager) manager.stats.chopped += 1;
      this._recordWorkToSummary(queue, 'wood', res.woodCount);
      return true;
    }

    return false;
  }

  _flushSummary(queue, playSound = false) {
    if (!queue || queue.statsBuf.total <= 0) return;
    const parts = [];
    for (const [itemId, qty] of Object.entries(queue.statsBuf.items)) {
      if (qty > 0) parts.push(`${ITEMS[itemId]?.short || itemId} +${qty}`);
    }
    if (queue.statsBuf.replanted > 0) parts.push(`재파종 ${queue.statsBuf.replanted}`);
    if (queue.statsBuf.shipped > 0) parts.push(`출하 ${queue.statsBuf.shipped}`);
    queue.statsBuf = this._emptyStatsBuf();
    queue.flushTimer = 0;

    if (parts.length > 0) {
      this.callbacks.onSummaryFlush?.(
        `[${queue.label || '작은 미요'}] ${parts.slice(0, 4).join(' · ')}`,
        playSound
      );
    }
  }

  _recallAgentsForQueue(qKey) {
    for (let i = this.agents.length - 1; i >= 0; i--) {
      const a = this.agents[i];
      if (a.queueKey !== qKey) continue;
      if (a.task) this._releaseTask(a.task);
      this.agents.splice(i, 1);
    }
  }

  _getPendingUnreservedCount(queue) {
    if (!queue) return 0;
    const isFrozen = Boolean(this.callbacks.isCropsFrozen?.());
    const rp = this.miyoManager?.getReplantSettings?.() || { autoReplantPaused: false, seedReserveQty: 10 };
    let cnt = 0;
    for (const t of queue.tasks) {
      if (t.done || t.reserved) continue;
      if (t.kind === 'replant') {
        if (isFrozen || rp.autoReplantPaused) continue;
        if (!t.seedId || (this.economy.inventory[t.seedId] || 0) <= rp.seedReserveQty) continue;
      }
      cnt++;
    }
    return cnt;
  }

  _getSourceAnchor(qKey, manager, playerPos) {
    if (qKey === 'follow') {
      return manager ? { x: manager.position.x, z: manager.position.z } : playerPos;
    }
    if (manager?.anchor) return manager.anchor;
    if (manager) return { x: manager.position.x, z: manager.position.z };
    return playerPos;
  }

  _tryAutoForestRebuild(staffManagers) {
    if (!this.callbacks.onAutoForestRebuild) return;
    for (const m of staffManagers) {
      if (!m.autoForestRebuild || !m.assignedParcel) continue;
      const [px, pz] = m.assignedParcel.split(',').map(Number);
      if (!Number.isFinite(px) || !Number.isFinite(pz)) continue;
      const proj = this.parcelSystem?.getForestProject?.(px, pz);
      if (proj && proj.stage === 1 && proj.weeksLeft > 0) continue;
      const chopped = this.callbacks.getChoppedCount?.(px, pz) || 0;
      const spec = this.parcelSystem?.getForestRebuildSpec?.(px, pz);
      if (!spec) continue;
      const minThreshold = spec.isReserve ? 3 : 6;
      if (chopped < minThreshold) continue;
      if ((this.economy.gold || 0) < spec.cost) continue;
      this.callbacks.onAutoForestRebuild(px, pz, m);
    }
  }

  getQueueStatus(parcelKeyStr) {
    const q = this.queues.get(parcelKeyStr);
    const activeBots = this.agents.filter((a) => a.queueKey === parcelKeyStr).length;
    const pending = q ? this._getPendingUnreservedCount(q) : 0;
    return { pending, activeBots };
  }

  getDebugStats() {
    let totalPending = 0;
    for (const q of this.queues.values()) {
      totalPending += this._getPendingUnreservedCount(q);
    }
    return {
      activeAgents: this.agents.length,
      renderedCount: this.instMesh.count,
      renderCap: MINI_MIYO_GLOBAL_RENDER_CAP,
      followCap: MINI_MIYO_FOLLOW_POOL_CAP,
      totalPending,
      queueCount: this.queues.size,
    };
  }

  update(dt, elapsedTime, playerPos, playerYaw = 0, paused = false, dayPhase = 'day') {
    if (paused || !playerPos) return;

    const isNightOffDuty = dayPhase === 'night';
    const staffManagers = this._getStaffManagers();
    const assistMiyos = this._getAssistMiyos();
    const strollMiyos = this._getStrollMiyos();
    const strollParadeOn = Boolean(this.miyoManager?.strollMiniMiyosEnabled) && strollMiyos.length > 0;

    // 1. Periodic lightweight scan (~2.2s) during daytime to pick up newly arrived seeds / ripe tiles / trees
    this._scanTimer -= dt;
    if (this._scanTimer <= 0) {
      this._scanTimer = 2.2;
      if (!isNightOffDuty) {
        for (const m of staffManagers) {
          const [px, pz] = m.assignedParcel.split(',').map(Number);
          if (Number.isFinite(px) && Number.isFinite(pz)) {
            this.refreshParcelQueue(px, pz);
          }
        }
        if (assistMiyos.length > 0) {
          this.refreshFollowQueue(playerPos, assistMiyos);
        } else {
          this._recallAgentsForQueue('follow');
        }
      }
    }

    // 2. Periodic auto forest-rebuild check for staff managers with autoForestRebuild enabled
    this._autoForestTimer -= dt;
    if (this._autoForestTimer <= 0) {
      this._autoForestTimer = 4.0;
      if (!isNightOffDuty) {
        this._tryAutoForestRebuild(staffManagers);
      }
    }

    // Build active source descriptors (all managed parcels + optional follow-assist pool)
    const activeSources = [];
    const activeSourceKeys = new Set();

    for (const m of staffManagers) {
      const qKey = m.assignedParcel;
      const anchor = this._getSourceAnchor(qKey, m, playerPos);
      const dist = Math.hypot(anchor.x - playerPos.x, anchor.z - playerPos.z);
      activeSources.push({
        qKey,
        manager: m,
        anchor,
        dist,
        onScreen: dist <= MINI_MIYO_VISIBLE_RANGE,
        capacity: m.getMiniMiyoCapacity ? m.getMiniMiyoCapacity() : 10,
      });
      activeSourceKeys.add(qKey);
    }

    if (assistMiyos.length > 0) {
      const lead = assistMiyos[0];
      const totalFollowCap = Math.min(
        MINI_MIYO_FOLLOW_POOL_CAP,
        assistMiyos.reduce((sum, c) => sum + (c.getMiniMiyoCapacity ? c.getMiniMiyoCapacity() : 10), 0)
      );
      activeSources.push({
        qKey: 'follow',
        manager: lead,
        anchor: { x: lead.position.x, z: lead.position.z },
        dist: 0,
        onScreen: true,
        capacity: totalFollowCap,
      });
      activeSourceKeys.add('follow');
    }

    // Clean up working agents whose source manager was reassigned or removed (keep stroll parade agents managed below)
    for (let i = this.agents.length - 1; i >= 0; i--) {
      const a = this.agents[i];
      if (a.queueKey === 'stroll') continue;
      if (!activeSourceKeys.has(a.queueKey)) {
        if (a.task) this._releaseTask(a.task);
        this.agents.splice(i, 1);
      }
    }

    // Prioritize closest on-screen sources first when enforcing GLOBAL_RENDER_CAP = 60
    activeSources.sort((a, b) => a.dist - b.dist);

    // 3. Process each working source: at deep night recall working bots; daytime = math (off-screen) or 3D bots (on-screen)
    for (const src of activeSources) {
      const queue = this.queues.get(src.qKey);
      if (!queue) continue;
      this._pruneQueue(queue);

      if (isNightOffDuty) {
        // Deep night: gracefully recall active working Mini-Miyos & release uncompleted reserved tasks
        for (const a of this.agents) {
          if (a.queueKey !== src.qKey) continue;
          if (a.task) {
            this._releaseTask(a.task);
            a.task = null;
          }
          a.state = 'returning';
        }
      } else if (!src.onScreen) {
        // Off-screen parcel: recall 3D bots & consume pendingTasks mathematically!
        this._recallAgentsForQueue(src.qKey);
        const unreserved = this._getPendingUnreservedCount(queue);
        if (unreserved > 0) {
          queue.mathAccum += dt * (src.capacity * 0.35);
          let steps = Math.min(unreserved, Math.floor(queue.mathAccum));
          if (steps > 0) {
            queue.mathAccum -= steps;
            for (let s = 0; s < steps; s++) {
              const t = this._claimNextTask(queue, src.anchor.x, src.anchor.z, false);
              if (!t) break;
              this._executeTask(t, src.manager, queue);
            }
            this._pruneQueue(queue);
          }
        } else {
          queue.mathAccum = 0;
        }
      } else {
        // On-screen parcel/follow pool: spawn 3D Mini-Miyos up to parcel cap & global render cap!
        const currentForSrc = this.agents.filter((a) => a.queueKey === src.qKey).length;
        const unreserved = this._getPendingUnreservedCount(queue);
        const globalAvail = Math.max(0, MINI_MIYO_GLOBAL_RENDER_CAP - this.agents.length);
        const need = Math.min(src.capacity - currentForSrc, unreserved, globalAvail);

        for (let k = 0; k < need; k++) {
          const task = this._claimNextTask(queue, src.anchor.x, src.anchor.z, true);
          if (!task) break;
          const ang = (k / Math.max(1, need)) * Math.PI * 2 + elapsedTime;
          this.agents.push({
            queueKey: src.qKey,
            manager: src.manager,
            x: src.anchor.x + Math.cos(ang) * 0.7,
            z: src.anchor.z + Math.sin(ang) * 0.7,
            yaw: ang,
            hopPhase: Math.random() * Math.PI * 2,
            state: 'to_task', // 'to_task' | 'returning'
            task,
          });
        }
      }

      // Aggregated summary flush every ~2.0s (or immediately when all tasks & bots finish!)
      if (queue.statsBuf.total > 0) {
        queue.flushTimer += dt;
        const activeBotsNow = this.agents.filter((a) => a.queueKey === src.qKey).length;
        const idleDone = activeBotsNow === 0 && (isNightOffDuty || this._getPendingUnreservedCount(queue) === 0);
        if (queue.flushTimer >= 2.0 || idleDone) {
          this._flushSummary(queue, src.onScreen);
        }
      }
    }

    // 3b. Optional Stroll Mini-Miyo Parade (non-working cheerful followers when strollMiniMiyosEnabled === true!)
    const targetStrollCount = strollParadeOn
      ? Math.min(
          MINI_MIYO_FOLLOW_POOL_CAP,
          strollMiyos.reduce((sum, c) => sum + (c.getMiniMiyoCapacity ? c.getMiniMiyoCapacity() : 10), 0)
        )
      : 0;
    const strollAgents = this.agents.filter((a) => a.queueKey === 'stroll');
    if (strollAgents.length < targetStrollCount) {
      const lead = strollMiyos[0];
      const spawnAvail = Math.min(
        targetStrollCount - strollAgents.length,
        Math.max(0, MINI_MIYO_GLOBAL_RENDER_CAP - this.agents.length)
      );
      for (let k = 0; k < spawnAvail; k++) {
        const slotIdx = strollAgents.length + k;
        const ang = (slotIdx / Math.max(1, targetStrollCount)) * Math.PI * 2;
        this.agents.push({
          queueKey: 'stroll',
          manager: lead,
          x: (lead?.position.x ?? playerPos.x) + Math.cos(ang) * 1.1,
          z: (lead?.position.z ?? playerPos.z) + Math.sin(ang) * 1.1,
          yaw: playerYaw,
          hopPhase: slotIdx * 0.65,
          state: 'stroll_follow',
          strollSlot: slotIdx,
          task: null,
        });
      }
    } else if (strollAgents.length > targetStrollCount) {
      let excess = strollAgents.length - targetStrollCount;
      for (let i = this.agents.length - 1; i >= 0 && excess > 0; i--) {
        if (this.agents[i].queueKey === 'stroll') {
          this.agents.splice(i, 1);
          excess--;
        }
      }
    }

    // 4. Advance all active 3D Mini-Miyo agents (straight bounce, zero terrain/obstacle collision!)
    const sourceByKey = new Map(activeSources.map((s) => [s.qKey, s]));
    let strollIdxCounter = 0;
    for (let i = this.agents.length - 1; i >= 0; i--) {
      const a = this.agents[i];

      // Non-working Stroll Parade Mini-Miyo
      if (a.queueKey === 'stroll') {
        const idx = strollIdxCounter++;
        const row = Math.floor(idx / 5);
        const col = (idx % 5) - 2;
        const back = 2.6 + row * 1.35;
        const side = col * 1.15 + Math.sin(elapsedTime * 1.6 + idx) * 0.18;
        const gx = playerPos.x - Math.sin(playerYaw) * back + Math.cos(playerYaw) * side;
        const gz = playerPos.z - Math.cos(playerYaw) * back - Math.sin(playerYaw) * side;
        const dx = gx - a.x;
        const dz = gz - a.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 38) {
          a.x = gx;
          a.z = gz;
        } else if (dist > 0.35) {
          const spd = dist > 8 ? MINI_BOT_SPEED * 1.3 : Math.min(MINI_BOT_SPEED, dist * 3.8 + 1.8);
          const step = Math.min(dist, spd * dt);
          a.x += (dx / dist) * step;
          a.z += (dz / dist) * step;
          a.yaw = Math.atan2(dx, dz);
          a.hopPhase += dt * 12.5;
        } else {
          a.yaw = playerYaw;
          a.hopPhase += dt * 3.2;
        }
        continue;
      }

      const src = sourceByKey.get(a.queueKey);
      const queue = this.queues.get(a.queueKey);
      if (!src || !queue) {
        if (a.task) this._releaseTask(a.task);
        this.agents.splice(i, 1);
        continue;
      }

      let gx = src.anchor.x;
      let gz = src.anchor.z;
      if (a.state === 'to_task' && a.task) {
        gx = a.task.x;
        gz = a.task.z;
      }

      const dx = gx - a.x;
      const dz = gz - a.z;
      const dist = Math.hypot(dx, dz);
      a.hopPhase += dt * 13.5;

      if (dist > 0.65) {
        const step = Math.min(dist, MINI_BOT_SPEED * dt);
        a.x += (dx / dist) * step;
        a.z += (dz / dist) * step;
        a.yaw = Math.atan2(dx, dz);
      } else if (a.state === 'to_task') {
        // Arrived at target -> execute task!
        if (a.task) {
          this._executeTask(a.task, src.manager, queue);
          a.task = null;
        }
        // Immediately claim next unreserved task if any remain, else hop back & recall!
        const nextTask = isNightOffDuty ? null : this._claimNextTask(queue, a.x, a.z, true);
        if (nextTask) {
          a.task = nextTask;
        } else {
          a.state = 'returning';
        }
      } else {
        // Returned to manager -> cleanly recall & despawn!
        this.agents.splice(i, 1);
      }
    }

    // 5. Update single InstancedMesh matrices (strictly <= 60 within 80u!)
    const d = this._dummy;
    let rendered = 0;
    for (let i = 0; i < this.agents.length && rendered < MINI_MIYO_GLOBAL_RENDER_CAP; i++) {
      const a = this.agents[i];
      if (Math.hypot(a.x - playerPos.x, a.z - playerPos.z) > MINI_MIYO_VISIBLE_RANGE + 8) continue;
      const groundY = Math.max(this.terrain?.getHeight?.(a.x, a.z) ?? 0, -0.75);
      const hopAmp = a.queueKey === 'stroll' ? 0.32 : 0.48;
      const hopY = Math.abs(Math.sin(a.hopPhase)) * hopAmp;
      d.position.set(a.x, groundY + hopY, a.z);
      d.rotation.set(0, a.yaw, Math.sin(a.hopPhase) * 0.08);
      d.scale.setScalar(1.0);
      d.updateMatrix();
      this.instMesh.setMatrixAt(rendered++, d.matrix);
    }
    this.instMesh.count = rendered;
    this.instMesh.instanceMatrix.needsUpdate = true;
  }
}
