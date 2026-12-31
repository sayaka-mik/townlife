import * as THREE from 'three';
import { WORLD_CONFIG } from '../config/constants.js';
import { getPalette } from '../config/palettes.js';
import { hash2D, valueNoise2D } from '../engine/terrain.js';
import { getProceduralTextures } from '../engine/proceduralTextures.js';
import { getParcelBiomeId, getParcelBounds, worldToParcel } from './parcelSystem.js';

/**
 * Deterministic InstancedMesh Forest & Boulder PCG.
 * Supports:
 *  - Automatic masking around player-modified tiles (TileGrid)
 *  - Dense conifer/broadleaf groves in `forest_reserve` (목재+) parcels
 *  - Delta `choppedTrees` masking for direct axe felling → `wood`
 *  - `forestProjects` sapling/regrown timber visuals with yield boosts
 */
export class BiomePCG {
  constructor() {
    this.trunkGeom = new THREE.CylinderGeometry(0.22, 0.36, 2.3, 6);
    this.trunkGeom.translate(0, 1.15, 0);

    this.foliageLowerGeom = new THREE.ConeGeometry(2.05, 3.1, 7);
    this.foliageLowerGeom.translate(0, 3.15, 0);

    this.foliageUpperGeom = new THREE.ConeGeometry(1.42, 2.75, 6);
    this.foliageUpperGeom.translate(0, 4.95, 0);

    this.broadleafGeom = new THREE.DodecahedronGeometry(1.85, 0);
    this.broadleafGeom.scale(1.08, 0.9, 1.08);
    this.broadleafGeom.translate(0, 3.55, 0);

    // Cut tree stump geometry (marks chopped tree spots where Forest Rebuild will regrow!)
    this.stumpBarkGeom = new THREE.CylinderGeometry(0.32, 0.42, 0.42, 6);
    this.stumpBarkGeom.translate(0, 0.21, 0);
    this.stumpTopGeom = new THREE.CylinderGeometry(0.28, 0.3, 0.06, 6);
    this.stumpTopGeom.translate(0, 0.43, 0);

    this.boulderGeom = new THREE.DodecahedronGeometry(1.0, 0);

    // Persistent delta set of chopped tree cell keys ("gx,gz")
    this.choppedTrees = new Set();
    // Transient per-tree hit points ("gx,gz" -> remaining hp)
    this.treeHp = new Map();
  }

  loadChoppedTrees(list) {
    this.choppedTrees.clear();
    this.treeHp.clear();
    if (!Array.isArray(list)) return;
    for (const k of list) {
      if (typeof k === 'string') this.choppedTrees.add(k);
    }
  }

  serializeChoppedTrees() {
    return [...this.choppedTrees];
  }

  getTreeWorldPos(gx, gz, macro = null) {
    const tCell = macro?.biomePcg?.treeCellSize || 13;
    const seed = macro?.seed || 202604;
    const jx = (hash2D(gx, gz, seed + 11) - 0.5) * 0.78;
    const jz = (hash2D(gx, gz, seed + 23) - 0.5) * 0.78;
    return {
      x: (gx + 0.5 + jx) * tCell,
      z: (gz + 0.5 + jz) * tCell,
    };
  }

  getChoppedEntriesInParcel(px, pz, macro = null) {
    const b = getParcelBounds(px, pz);
    const out = [];
    for (const k of this.choppedTrees) {
      const [gx, gz] = k.split(',').map(Number);
      if (!Number.isFinite(gx) || !Number.isFinite(gz)) continue;
      const pos = this.getTreeWorldPos(gx, gz, macro);
      if (pos.x >= b.minX && pos.x < b.maxX && pos.z >= b.minZ && pos.z < b.maxZ) {
        out.push({ key: k, gx, gz, x: pos.x, z: pos.z });
      }
    }
    return out;
  }

  countChoppedInParcel(px, pz, macro = null) {
    return this.getChoppedEntriesInParcel(px, pz, macro).length;
  }

  clearChoppedInParcel(px, pz, macro = null) {
    const entries = this.getChoppedEntriesInParcel(px, pz, macro);
    for (const entry of entries) {
      this.choppedTrees.delete(entry.key);
      this.treeHp.delete(entry.key);
    }
    return entries.length;
  }

  getTreeHp(tree) {
    const maxHp = tree.scale >= 1.15 ? 3 : 2;
    const cur = this.treeHp.has(tree.key) ? this.treeHp.get(tree.key) : maxHp;
    return { hp: cur, maxHp };
  }

  chopTree(tree, toolLevel = 1, parcelSystem = null, extraWoodBonus = 0) {
    if (!tree || this.choppedTrees.has(tree.key)) {
      return { hit: false, reason: '이미 벌목된 나무입니다.' };
    }
    if (parcelSystem && !parcelSystem.isWorldPosOwned(tree.x, tree.z)) {
      return { hit: false, reason: '미소유 영토의 나무입니다 (세라에게 구획 해금)' };
    }
    if (tree.isSapling) {
      return { hit: false, reason: '자라는 중인 어린 묘목입니다 (수면 후 성장)' };
    }
    const maxHp = tree.scale >= 1.15 ? 3 : 2;
    const curHp = this.treeHp.has(tree.key) ? this.treeHp.get(tree.key) : maxHp;
    const dmg = toolLevel >= 2 ? 2 : 1;
    const nextHp = Math.max(0, curHp - dmg);

    if (nextHp > 0) {
      this.treeHp.set(tree.key, nextHp);
      return { hit: true, felled: false, tree, hpLeft: nextHp, maxHp };
    }

    // Tree felled!
    this.choppedTrees.add(tree.key);
    this.treeHp.delete(tree.key);

    const baseWood = tree.scale >= 1.25 ? 3 : 2;
    let woodCount = baseWood;
    const isReserve = tree.biomeId === 'forest_reserve';
    let bonusLabel = null;
    if (isReserve) {
      woodCount += 1;
      bonusLabel = '목재+1';
    }
    if (tree.regrownBoost) {
      const mult = isReserve ? 1.8 : 1.4;
      woodCount = Math.max(woodCount + 1, Math.round(baseWood * mult + (isReserve ? 1 : 0)));
      bonusLabel = isReserve ? '재건 목재×1.8!' : '재건 목재+!';
    }
    if (extraWoodBonus > 0) {
      woodCount += Math.floor(extraWoodBonus);
      bonusLabel = bonusLabel ? `${bonusLabel} · 가공+${Math.floor(extraWoodBonus)}` : `제재소 목재+${Math.floor(extraWoodBonus)}`;
    }
    return {
      hit: true,
      felled: true,
      tree,
      woodCount,
      bonusLabel,
      maxHp,
    };
  }

  buildChunkNature(cx, cz, macro, terrain, tileGrid = null, parcelSystem = null) {
    const size = WORLD_CONFIG.CHUNK_SIZE;
    const minX = cx * size - size * 0.5;
    const maxX = minX + size;
    const minZ = cz * size - size * 0.5;
    const maxZ = minZ + size;

    const pcg = macro.biomePcg;
    const seed = macro.seed || 202604;
    const palette = getPalette(macro.palette);

    const trees = [];
    const stumps = [];
    const boulders = [];
    const colliders = [];

    // 1. Clumping Pine & Broadleaf Timber Groves
    const tCell = pcg.treeCellSize || 13;
    const tx0 = Math.floor(minX / tCell);
    const tx1 = Math.floor(maxX / tCell);
    const tz0 = Math.floor(minZ / tCell);
    const tz1 = Math.floor(maxZ / tCell);
    const scaleMin = pcg.treeScaleMin ?? 0.72;
    const scaleMax = pcg.treeScaleMax ?? 1.65;

    for (let gx = tx0; gx <= tx1; gx++) {
      for (let gz = tz0; gz <= tz1; gz++) {
        const key = `${gx},${gz}`;
        const isChopped = this.choppedTrees.has(key);

        const jx = (hash2D(gx, gz, seed + 11) - 0.5) * 0.78;
        const jz = (hash2D(gx, gz, seed + 23) - 0.5) * 0.78;
        const wx = (gx + 0.5 + jx) * tCell;
        const wz = (gz + 0.5 + jz) * tCell;
        if (wx < minX || wx >= maxX || wz < minZ || wz >= maxZ) continue;
        if (
          wx < macro.bounds.minX + 8 ||
          wx > macro.bounds.maxX - 8 ||
          wz < macro.bounds.minZ + 8 ||
          wz > macro.bounds.maxZ - 8
        ) {
          continue;
        }

        const [px, pz] = worldToParcel(wx, wz);
        const biomeId = getParcelBiomeId(px, pz);
        const proj = parcelSystem?.getForestProject?.(px, pz) || null;
        const isRegrowingSpot = Boolean(
          proj &&
            proj.stage === 1 &&
            proj.weeksLeft > 0 &&
            Array.isArray(proj.regrowingKeys) &&
            proj.regrowingKeys.includes(key)
        );
        const isCleared = parcelSystem ? parcelSystem.isParcelCleared(px, pz) : false;
        // Skip cleared masking when a parcel has an active/completed reforestation project!
        if (isCleared && !proj) continue;

        // Player tiles mask untouched natural trees, while explicitly regrowing trees have priority!
        if (!isChopped && !isRegrowingSpot && tileGrid && tileGrid.isMaskedByPlayer(wx, wz)) continue;

        if (macro.mineOutcrops?.some((oc) => Math.hypot(wx - oc.x, wz - oc.z) < (oc.clearRadius || 10))) {
          continue;
        }

        const isReserve = biomeId === 'forest_reserve';
        const isStarter = px === 0 && pz === 0;
        const groveDensity = valueNoise2D(wx * pcg.groveNoiseScale, wz * pcg.groveNoiseScale, seed + 503);
        const inDenseGrove = isReserve ? groveDensity > 0.3 : groveDensity > pcg.groveThreshold;
        let prob = isReserve
          ? (inDenseGrove ? 0.78 : 0.42)
          : inDenseGrove
            ? pcg.treeDensityInGrove
            : pcg.loneTreeDensity;
        // Guarantee reliable starter timber fringe in (0,0) outside village plaza/meadow so player is never wood-starved
        if (isStarter) {
          const inStarterMeadow =
            macro.starterMeadow &&
            Math.hypot(wx - macro.starterMeadow.x, wz - macro.starterMeadow.z) < 38;
          if (!inStarterMeadow) {
            prob = Math.max(prob, 0.28);
          }
        }
        if (hash2D(gx, gz, seed + 37) > prob) continue;

        const excl = terrain.getExclusionInfo(wx, wz);
        if (
          excl.inPoiClear ||
          excl.distToRoad < pcg.roadClearance ||
          excl.distToRiver < pcg.riverClearance ||
          excl.distToPond < pcg.pondClearance
        ) {
          continue;
        }

        const y = terrain.getGroundHeight(wx, wz);
        if (y < 0.25 || y > 34) continue;
        if (terrain.getSlopeDeg(wx, wz) > (pcg.maxTreeSlopeDeg || 24)) continue;

        const coreBoost = inDenseGrove ? Math.min(0.32, Math.max(0, (groveDensity - 0.45) * 0.9)) : 0;
        const rawT = Math.min(1, hash2D(gx, gz, seed + 53) * 0.85 + coreBoost);
        let scale = scaleMin + rawT * (scaleMax - scaleMin);
        if (isReserve) scale *= 1.08;
        const yaw = hash2D(gx, gz, seed + 71) * Math.PI * 2;

        // Chopped trees leave a low-poly cut stump marking exact regrowth location (walkable, no collision)
        if (isChopped) {
          stumps.push({ key, x: wx, y, z: wz, scale: Math.max(0.75, Math.min(1.35, scale)), yaw });
          continue;
        }

        // Only chopped trees currently being regrown render as saplings; intact mature trees NEVER roll back!
        const hasSpecificRegrowList = Boolean(proj && Array.isArray(proj.regrowingKeys) && proj.regrowingKeys.length > 0);
        const isSapling = Boolean(
          proj &&
            proj.stage === 1 &&
            proj.weeksLeft > 0 &&
            (!hasSpecificRegrowList || isRegrowingSpot)
        );
        const regrownBoost = Boolean(proj && proj.regrownBoost);
        if (isSapling) {
          scale = 0.42 + (proj.totalWeeks > 1 && proj.weeksLeft < proj.totalWeeks ? 0.22 : 0.08);
        }

        const isBroadleaf = isReserve && hash2D(gx, gz, seed + 229) > 0.48;
        trees.push({
          key,
          gx,
          gz,
          x: wx,
          y,
          z: wz,
          scale,
          yaw,
          px,
          pz,
          biomeId,
          isBroadleaf,
          isSapling,
          regrownBoost,
        });
        if (!isSapling) {
          colliders.push({ type: 'circle', x: wx, z: wz, radius: 0.46 * scale });
        }
      }
    }

    // 2. Decorative Cliff/Border Boulders
    const bCell = pcg.boulderCellSize || 30;
    const bx0 = Math.floor(minX / bCell);
    const bx1 = Math.floor(maxX / bCell);
    const bz0 = Math.floor(minZ / bCell);
    const bz1 = Math.floor(maxZ / bCell);

    for (let gx = bx0; gx <= bx1; gx++) {
      for (let gz = bz0; gz <= bz1; gz++) {
        const jx = (hash2D(gx, gz, seed + 101) - 0.5) * 0.72;
        const jz = (hash2D(gx, gz, seed + 113) - 0.5) * 0.72;
        const wx = (gx + 0.5 + jx) * bCell;
        const wz = (gz + 0.5 + jz) * bCell;
        if (wx < minX || wx >= maxX || wz < minZ || wz >= maxZ) continue;
        if (tileGrid && tileGrid.isMaskedByPlayer(wx, wz)) continue;
        if (parcelSystem && parcelSystem.isWorldPosCleared(wx, wz)) continue;
        if (macro.mineOutcrops?.some((oc) => Math.hypot(wx - oc.x, wz - oc.z) < (oc.clearRadius || 10))) {
          continue;
        }

        const excl = terrain.getExclusionInfo(wx, wz);
        if (
          excl.inPoiClear ||
          excl.distToRoad < pcg.roadClearance ||
          excl.distToRiver < 8.0 ||
          excl.distToPond < 7.0
        ) {
          continue;
        }
        const y = terrain.getGroundHeight(wx, wz);
        if (y < 0.1) continue;

        const slope = terrain.getSlopeDeg(wx, wz);
        const groveDensity = valueNoise2D(wx * pcg.groveNoiseScale, wz * pcg.groveNoiseScale, seed + 503);
        const atSlopeBase = slope >= 11 && slope <= 32;
        const atMeadowBorder = groveDensity >= 0.53 && groveDensity <= 0.67 && slope < 14;
        if (!atSlopeBase && !atMeadowBorder) continue;

        const chance = atSlopeBase ? pcg.boulderSlopeChance : pcg.boulderEdgeChance;
        if (hash2D(gx, gz, seed + 131) > chance) continue;

        const hRoll = hash2D(gx, gz, seed + 149);
        const height = 2.6 + hRoll * 4.2;
        const radX = height * (0.48 + hash2D(gx, gz, seed + 157) * 0.25);
        const radZ = height * (0.45 + hash2D(gx, gz, seed + 167) * 0.25);
        const yaw = hash2D(gx, gz, seed + 163) * Math.PI * 2;
        boulders.push({ x: wx, y: y + height * 0.22, z: wz, sx: radX, sy: height * 0.54, sz: radZ, yaw });
        colliders.push({ type: 'circle', x: wx, z: wz, radius: Math.max(radX, radZ) * 0.78 });
      }
    }

    const group = new THREE.Group();
    const dummy = new THREE.Object3D();

    if (trees.length > 0) {
      if (!this._sharedTreeMats) {
        const tex = getProceduralTextures();
        const trunkMat = new THREE.MeshStandardMaterial({
          color: palette.woodDark,
          flatShading: true,
          map: tex.wood.map,
          bumpMap: tex.wood.bumpMap,
          bumpScale: 0.1,
          roughness: 0.9,
        });
        const leafDarkMat = new THREE.MeshStandardMaterial({
          color: palette.foliageDark,
          flatShading: true,
          map: tex.terrain.map,
          roughness: 0.86,
        });
        const leafMidMat = new THREE.MeshStandardMaterial({
          color: palette.foliageMid,
          flatShading: true,
          map: tex.terrain.map,
          roughness: 0.86,
        });
        const broadleafMat = new THREE.MeshStandardMaterial({
          color: 0x5ca848,
          flatShading: true,
          map: tex.terrain.map,
          roughness: 0.82,
        });
        trunkMat.userData = { shared: true };
        leafDarkMat.userData = { shared: true };
        leafMidMat.userData = { shared: true };
        broadleafMat.userData = { shared: true };
        this._sharedTreeMats = { trunkMat, leafDarkMat, leafMidMat, broadleafMat };
      }
      const { trunkMat, leafDarkMat, leafMidMat, broadleafMat } = this._sharedTreeMats;

      const conifers = trees.filter((t) => !t.isBroadleaf);
      const broadleaves = trees.filter((t) => t.isBroadleaf);

      const trunkInst = new THREE.InstancedMesh(this.trunkGeom, trunkMat, trees.length);
      for (let i = 0; i < trees.length; i++) {
        const t = trees[i];
        dummy.position.set(t.x, t.y - 0.15, t.z);
        dummy.rotation.set(0, t.yaw, 0);
        dummy.scale.setScalar(t.scale);
        dummy.updateMatrix();
        trunkInst.setMatrixAt(i, dummy.matrix);
      }
      trunkInst.instanceMatrix.needsUpdate = true;
      group.add(trunkInst);

      if (conifers.length > 0) {
        const leaf1Inst = new THREE.InstancedMesh(this.foliageLowerGeom, leafDarkMat, conifers.length);
        const leaf2Inst = new THREE.InstancedMesh(this.foliageUpperGeom, leafMidMat, conifers.length);
        leaf1Inst.receiveShadow = true;
        for (let i = 0; i < conifers.length; i++) {
          const t = conifers[i];
          dummy.position.set(t.x, t.y - 0.15, t.z);
          dummy.rotation.set(0, t.yaw, 0);
          dummy.scale.setScalar(t.scale);
          dummy.updateMatrix();
          leaf1Inst.setMatrixAt(i, dummy.matrix);
          leaf2Inst.setMatrixAt(i, dummy.matrix);
        }
        leaf1Inst.instanceMatrix.needsUpdate = true;
        leaf2Inst.instanceMatrix.needsUpdate = true;
        group.add(leaf1Inst, leaf2Inst);
      }

      if (broadleaves.length > 0) {
        const broadInst = new THREE.InstancedMesh(this.broadleafGeom, broadleafMat, broadleaves.length);
        broadInst.receiveShadow = true;
        for (let i = 0; i < broadleaves.length; i++) {
          const t = broadleaves[i];
          dummy.position.set(t.x, t.y - 0.15, t.z);
          dummy.rotation.set(0, t.yaw, 0);
          dummy.scale.setScalar(t.scale);
          dummy.updateMatrix();
          broadInst.setMatrixAt(i, dummy.matrix);
        }
        broadInst.instanceMatrix.needsUpdate = true;
        group.add(broadInst);
      }
    }

    // Cut tree stumps marking exact chopped/regrowth locations
    if (stumps.length > 0) {
      if (!this._sharedStumpMats) {
        const barkMat = new THREE.MeshStandardMaterial({
          color: palette.woodDark,
          flatShading: true,
          roughness: 0.92,
        });
        const topMat = new THREE.MeshStandardMaterial({
          color: 0xd9be8c,
          flatShading: true,
          roughness: 0.88,
        });
        barkMat.userData = { shared: true };
        topMat.userData = { shared: true };
        this._sharedStumpMats = { barkMat, topMat };
      }
      const barkInst = new THREE.InstancedMesh(this.stumpBarkGeom, this._sharedStumpMats.barkMat, stumps.length);
      const topInst = new THREE.InstancedMesh(this.stumpTopGeom, this._sharedStumpMats.topMat, stumps.length);
      barkInst.receiveShadow = true;
      topInst.receiveShadow = true;
      for (let i = 0; i < stumps.length; i++) {
        const st = stumps[i];
        dummy.position.set(st.x, st.y - 0.08, st.z);
        dummy.rotation.set(0, st.yaw, 0);
        dummy.scale.setScalar(st.scale);
        dummy.updateMatrix();
        barkInst.setMatrixAt(i, dummy.matrix);
        topInst.setMatrixAt(i, dummy.matrix);
      }
      barkInst.instanceMatrix.needsUpdate = true;
      topInst.instanceMatrix.needsUpdate = true;
      group.add(barkInst, topInst);
    }

    if (boulders.length > 0) {
      if (!this._sharedRockMat) {
        const tex = getProceduralTextures();
        this._sharedRockMat = new THREE.MeshStandardMaterial({
          color: palette.cliffBrown,
          flatShading: true,
          map: tex.stone.map,
          bumpMap: tex.stone.bumpMap,
          bumpScale: 0.16,
          roughness: 0.92,
        });
        this._sharedRockMat.userData = { shared: true };
      }
      const boulderInst = new THREE.InstancedMesh(this.boulderGeom, this._sharedRockMat, boulders.length);
      boulderInst.receiveShadow = true;
      for (let i = 0; i < boulders.length; i++) {
        const b = boulders[i];
        dummy.position.set(b.x, b.y, b.z);
        dummy.rotation.set(0.2, b.yaw, 0.14);
        dummy.scale.set(b.sx, b.sy, b.sz);
        dummy.updateMatrix();
        boulderInst.setMatrixAt(i, dummy.matrix);
      }
      boulderInst.instanceMatrix.needsUpdate = true;
      group.add(boulderInst);
    }

    return { group, colliders, trees, stumps };
  }
}
