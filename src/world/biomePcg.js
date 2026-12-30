import * as THREE from 'three';
import { WORLD_CONFIG } from '../config/constants.js';
import { getPalette } from '../config/palettes.js';
import { hash2D, valueNoise2D } from '../engine/terrain.js';
import { getProceduralTextures } from '../engine/proceduralTextures.js';

/**
 * Deterministic InstancedMesh Forest & Boulder PCG.
 * Automatically masks out natural trees & boulders around player-modified tiles (TileGrid)!
 */
export class BiomePCG {
  constructor() {
    this.trunkGeom = new THREE.CylinderGeometry(0.22, 0.36, 2.3, 6);
    this.trunkGeom.translate(0, 1.15, 0);

    this.foliageLowerGeom = new THREE.ConeGeometry(2.05, 3.1, 7);
    this.foliageLowerGeom.translate(0, 3.15, 0);

    this.foliageUpperGeom = new THREE.ConeGeometry(1.42, 2.75, 6);
    this.foliageUpperGeom.translate(0, 4.95, 0);

    this.boulderGeom = new THREE.DodecahedronGeometry(1.0, 0);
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
    const boulders = [];
    const colliders = [];

    // 1. Clumping Pine Groves
    const tCell = pcg.treeCellSize || 13;
    const tx0 = Math.floor(minX / tCell);
    const tx1 = Math.floor(maxX / tCell);
    const tz0 = Math.floor(minZ / tCell);
    const tz1 = Math.floor(maxZ / tCell);
    const scaleMin = pcg.treeScaleMin ?? 0.72;
    const scaleMax = pcg.treeScaleMax ?? 1.65;

    for (let gx = tx0; gx <= tx1; gx++) {
      for (let gz = tz0; gz <= tz1; gz++) {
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
        if (tileGrid && tileGrid.isMaskedByPlayer(wx, wz)) continue;
        if (parcelSystem && parcelSystem.isWorldPosCleared(wx, wz)) continue;
        if (macro.mineOutcrops?.some((oc) => Math.hypot(wx - oc.x, wz - oc.z) < (oc.clearRadius || 10))) {
          continue;
        }

        const groveDensity = valueNoise2D(wx * pcg.groveNoiseScale, wz * pcg.groveNoiseScale, seed + 503);
        const inDenseGrove = groveDensity > pcg.groveThreshold;
        const prob = inDenseGrove ? pcg.treeDensityInGrove : pcg.loneTreeDensity;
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

        const coreBoost = inDenseGrove ? Math.min(0.32, (groveDensity - pcg.groveThreshold) * 1.1) : 0;
        const rawT = Math.min(1, hash2D(gx, gz, seed + 53) * 0.85 + coreBoost);
        const scale = scaleMin + rawT * (scaleMax - scaleMin);
        const yaw = hash2D(gx, gz, seed + 71) * Math.PI * 2;
        trees.push({ x: wx, y, z: wz, scale, yaw });
        colliders.push({ type: 'circle', x: wx, z: wz, radius: 0.46 * scale });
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
        trunkMat.userData = { shared: true };
        leafDarkMat.userData = { shared: true };
        leafMidMat.userData = { shared: true };
        this._sharedTreeMats = { trunkMat, leafDarkMat, leafMidMat };
      }
      const { trunkMat, leafDarkMat, leafMidMat } = this._sharedTreeMats;

      const trunkInst = new THREE.InstancedMesh(this.trunkGeom, trunkMat, trees.length);
      const leaf1Inst = new THREE.InstancedMesh(this.foliageLowerGeom, leafDarkMat, trees.length);
      const leaf2Inst = new THREE.InstancedMesh(this.foliageUpperGeom, leafMidMat, trees.length);
      leaf1Inst.receiveShadow = true;

      for (let i = 0; i < trees.length; i++) {
        const t = trees[i];
        dummy.position.set(t.x, t.y - 0.15, t.z);
        dummy.rotation.set(0, t.yaw, 0);
        dummy.scale.setScalar(t.scale);
        dummy.updateMatrix();
        trunkInst.setMatrixAt(i, dummy.matrix);
        leaf1Inst.setMatrixAt(i, dummy.matrix);
        leaf2Inst.setMatrixAt(i, dummy.matrix);
      }
      trunkInst.instanceMatrix.needsUpdate = true;
      leaf1Inst.instanceMatrix.needsUpdate = true;
      leaf2Inst.instanceMatrix.needsUpdate = true;
      group.add(trunkInst, leaf1Inst, leaf2Inst);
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

    return { group, colliders };
  }
}
