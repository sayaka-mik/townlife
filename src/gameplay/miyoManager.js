import {
  MIYO_IDS,
  MIYO_MAX_CLONES,
  getMiyoCloneAccent,
  getMiyoCloneCost,
} from '../config/npcAssets.js';
import { getParcelBounds, getParcelMeta, parcelKey } from '../world/parcelSystem.js';
import { tileToWorldCenter } from '../world/tileGrid.js';
import { HelperMiyo } from './helperMiyo.js';

/**
 * Multi-Clone Miyo Manager ('미요 A' ~ '미요 Z', up to 26 helpers).
 * Preserves 100% lossless backward compatibility with legacy single-Miyo saves (`saved.miyo`).
 */
export class MiyoManager {
  constructor(worldRoot, terrain, camera, tileGrid, oreManager, economy, parcelSystem, callbacks = {}) {
    this.worldRoot = worldRoot;
    this.terrain = terrain;
    this.camera = camera;
    this.tileGrid = tileGrid;
    this.oreManager = oreManager;
    this.economy = economy;
    this.parcelSystem = parcelSystem;
    this.callbacks = callbacks;

    this.clones = [];
    this.selectedId = 'A';
    // Global auto-replant controls (shared across all Miyos & Mini-Miyos)
    this.autoReplantPaused = false;
    this.seedReserveQty = 10;
    // Optional cheerful Mini-Miyo parade during `stroll` mode (non-working)
    this.strollMiniMiyosEnabled = false;
  }

  setStrollMiniMiyosEnabled(enabled) {
    this.strollMiniMiyosEnabled = Boolean(enabled);
    return this.strollMiniMiyosEnabled;
  }

  getStrollMiniMiyosEnabled() {
    return this.strollMiniMiyosEnabled;
  }

  setAutoReplantPaused(paused) {
    this.autoReplantPaused = Boolean(paused);
    return this.autoReplantPaused;
  }

  setSeedReserveQty(qty) {
    const n = Math.max(0, Math.min(999, Math.floor(Number(qty) || 0)));
    this.seedReserveQty = n;
    return this.seedReserveQty;
  }

  getReplantSettings() {
    return {
      autoReplantPaused: this.autoReplantPaused,
      seedReserveQty: this.seedReserveQty,
    };
  }

  _clearClones() {
    for (const c of this.clones) {
      c.dispose?.();
    }
    this.clones = [];
  }

  _spawnInstance(id) {
    const helperCallbacks = {
      ...this.callbacks,
      isAutoReplantPaused: () => this.autoReplantPaused,
      getSeedReserveQty: () => this.seedReserveQty,
    };
    const inst = new HelperMiyo(
      this.worldRoot,
      this.terrain,
      this.camera,
      this.tileGrid,
      this.oreManager,
      this.economy,
      helperCallbacks,
      id
    );
    this.clones.push(inst);
    return inst;
  }

  getPrimary() {
    return this.clones[0] || null;
  }

  getById(id) {
    const norm = String(id || 'A').toUpperCase();
    return this.clones.find((c) => c.id === norm) || null;
  }

  getSelected() {
    return this.getById(this.selectedId) || this.getPrimary();
  }

  setSelectedId(id) {
    const found = this.getById(id);
    if (!found) return false;
    this.selectedId = found.id;
    return true;
  }

  getCount() {
    return this.clones.length;
  }

  getNextCloneSpec() {
    const nextIdx = this.clones.length;
    if (nextIdx >= MIYO_MAX_CLONES) return null;
    const id = MIYO_IDS[nextIdx];
    return {
      id,
      index: nextIdx,
      name: `미요 ${id}`,
      cost: getMiyoCloneCost(nextIdx),
      accent: getMiyoCloneAccent(id),
    };
  }

  loadState(savedMiyos, legacyMiyo, fallbackPos = { x: 2.2, z: -1.6 }) {
    this._clearClones();

    // Restore global auto-replant, seed reserve & stroll Mini-Miyo parade policy
    if (savedMiyos && typeof savedMiyos === 'object') {
      this.autoReplantPaused = Boolean(savedMiyos.autoReplantPaused);
      this.seedReserveQty = Number.isFinite(Number(savedMiyos.seedReserveQty))
        ? Math.max(0, Math.min(999, Math.floor(Number(savedMiyos.seedReserveQty))))
        : 10;
      this.strollMiniMiyosEnabled = Boolean(savedMiyos.strollMiniMiyosEnabled);
    } else {
      this.autoReplantPaused = false;
      this.seedReserveQty = 10;
      this.strollMiniMiyosEnabled = false;
    }

    // New multi-clone format (`saved.miyos`)
    if (savedMiyos && Array.isArray(savedMiyos.list) && savedMiyos.list.length > 0) {
      const seen = new Set();
      for (const entry of savedMiyos.list) {
        if (this.clones.length >= MIYO_MAX_CLONES) break;
        const rawId = typeof entry?.id === 'string' ? entry.id.toUpperCase() : MIYO_IDS[this.clones.length];
        const id = MIYO_IDS.includes(rawId) && !seen.has(rawId) ? rawId : MIYO_IDS.find((k) => !seen.has(k));
        if (!id) break;
        seen.add(id);
        const inst = this._spawnInstance(id);
        inst.loadState(entry, {
          x: fallbackPos.x + (this.clones.length - 1) * 1.1,
          z: fallbackPos.z - (this.clones.length - 1) * 0.7,
        });
      }
      this.clones.sort((a, b) => MIYO_IDS.indexOf(a.id) - MIYO_IDS.indexOf(b.id));
      const sel = typeof savedMiyos.selectedId === 'string' ? savedMiyos.selectedId.toUpperCase() : 'A';
      this.selectedId = this.getById(sel) ? sel : this.clones[0]?.id || 'A';
      return;
    }

    // Legacy v0.13~v0.16 single Miyo migration -> lossless into '미요 A'
    const primary = this._spawnInstance('A');
    primary.loadState(legacyMiyo, fallbackPos);
    this.selectedId = 'A';
  }

  serialize() {
    return {
      version: 1,
      selectedId: this.selectedId,
      autoReplantPaused: this.autoReplantPaused,
      seedReserveQty: this.seedReserveQty,
      strollMiniMiyosEnabled: this.strollMiniMiyosEnabled,
      list: this.clones.map((c) => c.serialize()),
    };
  }

  recruitClone(playerPos = null, playerYaw = 0) {
    const spec = this.getNextCloneSpec();
    if (!spec) {
      return { ok: false, reason: `최대 ${MIYO_MAX_CLONES}명(미요 A~Z)까지 모두 영입했습니다!` };
    }
    const haveGold = this.economy.gold || 0;
    const haveWood = this.economy.inventory.wood || 0;
    if (haveGold < spec.cost.gold) {
      return { ok: false, reason: `골드가 부족합니다 (필요: ${spec.cost.gold.toLocaleString()} G)` };
    }
    if (haveWood < spec.cost.wood) {
      return { ok: false, reason: `목재가 부족합니다 (필요: ${spec.cost.wood}개, 보유: ${haveWood}개)` };
    }

    this.economy.gold -= spec.cost.gold;
    this.economy.inventory.wood -= spec.cost.wood;

    const inst = this._spawnInstance(spec.id);
    inst.joined = true;
    inst.mode = 'assist';
    if (playerPos) {
      const fanOffset = (this.clones.length - 1) * 1.1;
      const sx = playerPos.x - Math.sin(playerYaw) * 2.1 + Math.cos(playerYaw) * (1.2 + (fanOffset % 3.2));
      const sz = playerPos.z - Math.cos(playerYaw) * 2.1 - Math.sin(playerYaw) * (1.2 + (fanOffset % 3.2));
      inst.teleportTo(sx, sz);
    }
    inst._refreshNameplate();
    this.selectedId = inst.id;
    return { ok: true, clone: inst, spec };
  }

  getNearest(pos, maxDist = 3.8) {
    let best = null;
    let bestDist = maxDist;
    for (const c of this.clones) {
      if (c.isFarCulled) continue;
      const d = c.getDistanceTo(pos);
      if (d <= bestDist) {
        bestDist = d;
        best = c;
      }
    }
    return best;
  }

  summonFollowing(playerPos, playerYaw = 0) {
    let idx = 0;
    for (const c of this.clones) {
      if (c.mode === 'zone' || c.mode === 'staff') continue;
      const row = Math.floor(idx / 4);
      const col = idx % 4;
      const side = (col === 0 ? 1 : col === 1 ? -1 : col === 2 ? 2 : -2) * 1.4;
      const back = 1.9 + row * 1.5;
      const sx = playerPos.x - Math.sin(playerYaw) * back + Math.cos(playerYaw) * side;
      const sz = playerPos.z - Math.cos(playerYaw) * back - Math.sin(playerYaw) * side;
      c.teleportTo(sx, sz);
      c.pendingTarget = null;
      idx++;
    }
  }

  update(dt, elapsedTime, playerPos, playerYaw = 0, paused = false, dayPhase = 'day') {
    let followIdx = 0;
    const claimedKeys = new Set();
    const claimedOffDutyKeys = new Set();
    for (const c of this.clones) {
      const k = c.getTargetKey?.(c.pendingTarget);
      if (k) claimedKeys.add(k);
      if (c.offDuty?.key) claimedOffDutyKeys.add(c.offDuty.key);
    }
    for (const c of this.clones) {
      const isFollow = c.mode === 'assist' || c.mode === 'stroll';
      const ownKey = c.getTargetKey?.(c.pendingTarget);
      if (ownKey) claimedKeys.delete(ownKey);
      const ownOffKey = c.offDuty?.key;
      if (ownOffKey) claimedOffDutyKeys.delete(ownOffKey);
      c.update(
        dt,
        elapsedTime,
        playerPos,
        playerYaw,
        paused,
        isFollow ? followIdx++ : 0,
        claimedKeys,
        dayPhase,
        claimedOffDutyKeys
      );
      const newKey = c.getTargetKey?.(c.pendingTarget);
      if (newKey) claimedKeys.add(newKey);
      if (c.offDuty?.key) claimedOffDutyKeys.add(c.offDuty.key);
    }
  }

  /**
   * Sleep-tick settlement for all `zone`-assigned Miyos (`미요 A~Z`).
   * Executes a bounded autonomous work pass inside each assigned owned parcel so off-chunk parcels
   * stay productive without heavy background chunk streaming.
   */
  settleOffchunkOnSleep(day = 1, isCropsFrozen = false) {
    const reports = [];
    for (const c of this.clones) {
      if (!c.joined || (c.mode !== 'zone' && c.mode !== 'staff') || !c.assignedParcel) continue;
      const [px, pz] = c.assignedParcel.split(',').map(Number);
      if (!Number.isFinite(px) || !Number.isFinite(pz)) continue;
      if (!this.parcelSystem?.isParcelOwned?.(px, pz)) continue;

      const tier = c.getTierDef();
      const budget = c.mode === 'staff' ? Math.max(24, c.getMiniMiyoCapacity() * 2) : tier.sleepActionCap || 5;
      const bounds = getParcelBounds(px, pz);
      const meta = getParcelMeta(px, pz);

      const summary = {
        id: c.id,
        name: c.displayName,
        accentColor: c.accent.badge,
        parcelKey: parcelKey(px, pz),
        parcelName: meta.name,
        harvested: 0,
        trapped: 0,
        replanted: 0,
        mined: 0,
        chopped: 0,
        items: {},
      };
      const addItemSummary = (itemId, count) => {
        summary.items[itemId] = (summary.items[itemId] || 0) + count;
      };

      let actions = 0;

      // 1. Harvest ripe crops & ready fish traps inside this parcel
      const canReplant = (c.mode === 'staff' || c.level >= 2) && !isCropsFrozen && !this.autoReplantPaused;
      if (this.tileGrid?.tiles) {
        const candidates = [];
        for (const [k, t] of this.tileGrid.tiles.entries()) {
          if (!this.tileGrid._isRipeHarvestable(t)) continue;
          const [tx, tz] = k.split(',').map(Number);
          const [wx, wz] = tileToWorldCenter(tx, tz);
          if (wx < bounds.minX || wx >= bounds.maxX || wz < bounds.minZ || wz >= bounds.maxZ) continue;
          candidates.push({ tx, tz, wx, wz });
        }
        for (const cand of candidates) {
          if (actions >= budget) break;
          const res = this.tileGrid.harvestTileForHelper(
            cand.tx,
            cand.tz,
            this.economy.inventory,
            canReplant,
            this.seedReserveQty
          );
          if (!res.ok) continue;
          actions++;
          for (const ev of res.events) {
            this.economy.addItem(ev.itemId, ev.count);
            addItemSummary(ev.itemId, ev.count);
            if (ev.isFish) {
              this.economy.stats.miyoFished = (this.economy.stats.miyoFished || 0) + ev.count;
              c.stats.trapped += ev.count;
              summary.trapped += ev.count;
            } else {
              this.economy.stats.miyoHarvests = (this.economy.stats.miyoHarvests || 0) + ev.count;
              c.stats.harvested += ev.count;
              summary.harvested += ev.count;
            }
          }
          if (res.replanted) {
            c.stats.replanted += 1;
            summary.replanted += 1;
          }
        }

        // 1b. Replant remembered empty `lastCrop` plots inside this parcel once seeds arrive above reserve
        if (canReplant && actions < budget) {
          for (const [k, t] of this.tileGrid.tiles.entries()) {
            if (actions >= budget) break;
            if (t.floor !== 'tilled_soil' || t.obj || !t.meta?.lastCrop) continue;
            const [tx, tz] = k.split(',').map(Number);
            const [wx, wz] = tileToWorldCenter(tx, tz);
            if (wx < bounds.minX || wx >= bounds.maxX || wz < bounds.minZ || wz >= bounds.maxZ) continue;
            const rRes = this.tileGrid.replantRememberedTileForHelper(
              tx,
              tz,
              this.economy.inventory,
              this.seedReserveQty
            );
            if (!rRes.ok) continue;
            actions++;
            c.stats.replanted += 1;
            summary.replanted += 1;
          }
        }
      }

      // 2. Lv.3 or Staff Manager: Mine ore veins inside this parcel
      const oreCap = c.mode === 'staff' ? 8 : 2;
      if ((c.mode === 'staff' || c.level >= 3) && actions < budget && this.oreManager?.nodes) {
        let minedHere = 0;
        for (const node of this.oreManager.nodes) {
          if (actions >= budget || minedHere >= oreCap) break;
          if (node.mined) continue;
          if (node.x < bounds.minX || node.x >= bounds.maxX || node.z < bounds.minZ || node.z >= bounds.maxZ) continue;
          const mRes = this.oreManager.mineSpecificNode(node, 4); // guaranteed single-break on sleep pass
          if (mRes.hit && mRes.broken) {
            this.economy.addItem(mRes.itemId, mRes.count);
            addItemSummary(mRes.itemId, mRes.count);
            this.economy.stats.miyoMined = (this.economy.stats.miyoMined || 0) + 1;
            c.stats.mined += 1;
            summary.mined += 1;
            minedHere++;
            actions++;
          }
        }
      }

      // 3. Lv.3 or Staff Manager: Passive timber gathering in owned forested parcels
      const woodCap = c.mode === 'staff' ? 4 : 2;
      if ((c.mode === 'staff' || c.level >= 3) && actions < budget && this.callbacks.collectOffchunkWoodForHelper) {
        const wRes = this.callbacks.collectOffchunkWoodForHelper(px, pz, Math.min(woodCap, budget - actions));
        if (wRes && wRes.woodCount > 0) {
          this.economy.addItem('wood', wRes.woodCount);
          addItemSummary('wood', wRes.woodCount);
          this.economy.stats.miyoChopped = (this.economy.stats.miyoChopped || 0) + (wRes.trees || 1);
          c.stats.chopped += wRes.trees || 1;
          summary.chopped += wRes.trees || 1;
          actions += wRes.trees || 1;
        }
      }

      if (actions > 0) {
        c.lastActionLabel = `수면 정산 (${actions}건)`;
        reports.push(summary);
      }
    }
    return reports;
  }

  getMapMarkers() {
    return this.clones.map((c) => {
      const mDef = c.getModeDef();
      return {
        id: c.id,
        name: c.displayName,
        level: c.level,
        joined: c.joined,
        mode: c.mode,
        modeShort: mDef.short,
        x: c.position.x,
        z: c.position.z,
        assignedParcel: c.assignedParcel,
        color: c.accent.badge,
      };
    });
  }

  getRosterState() {
    const selected = this.getSelected();
    const nextSpec = this.getNextCloneSpec();
    return {
      count: this.clones.length,
      maxCount: MIYO_MAX_CLONES,
      selectedId: selected?.id || 'A',
      nextClone: nextSpec,
      list: this.clones.map((c) => {
        const tier = c.getTierDef();
        const mDef = c.getModeDef();
        let parcelName = '미지정';
        if (c.assignedParcel) {
          const [px, pz] = c.assignedParcel.split(',').map(Number);
          if (Number.isFinite(px) && Number.isFinite(pz)) {
            parcelName = getParcelMeta(px, pz).name;
          }
        }
        return {
          id: c.id,
          name: c.displayName,
          accentColor: c.accent.badge,
          level: c.level,
          tierName: tier.name,
          perk: tier.perk,
          mode: c.mode,
          modeLabel: mDef.label,
          modeShort: mDef.short,
          joined: c.joined,
          autoShip: Boolean(c.autoShip),
          miniMiyoTier: c.miniMiyoTier || 1,
          miniMiyoCapacity: c.getMiniMiyoCapacity ? c.getMiniMiyoCapacity() : 10,
          autoForestRebuild: Boolean(c.autoForestRebuild),
          assignedParcel: c.assignedParcel,
          assignedParcelName: parcelName,
          anchor: c.anchor ? { ...c.anchor } : null,
          radius: c.getWorkRadius(),
          isFarCulled: Boolean(c.isFarCulled),
          stats: { ...c.stats },
        };
      }),
    };
  }
}
