import * as THREE from 'three';
import { SCARECROW_PROTECT_RADIUS, WILDLIFE_FENCE_NEAR_RADIUS, WORLD_CONFIG } from '../config/constants.js';
import { getPalette } from '../config/palettes.js';
import { getProceduralTextures } from '../engine/proceduralTextures.js';
import { getEventEffects } from '../gameplay/calendar.js';

const TILE_SIZE = WORLD_CONFIG.TILE_SIZE; // 2.5u
const PIER_DECK_Y = -0.32; // Smoothly above river waterLevel (-0.9u)
const MAX_INSTANCES = 1024;

export function tileKey(tx, tz) {
  return `${tx},${tz}`;
}

export function worldToTile(x, z) {
  return [Math.floor(x / TILE_SIZE), Math.floor(z / TILE_SIZE)];
}

export function tileToWorldCenter(tx, tz) {
  return [(tx + 0.5) * TILE_SIZE, (tz + 0.5) * TILE_SIZE];
}

/**
 * 2-Layer Delta Tile Grid (2.5 x 2.5 u) with InstancedMesh Batching.
 *
 * Layer 1 (floor): 'tilled_soil' | 'stone_path' | 'wooden_pier'
 * Layer 2 (obj):   'wheat' (0=seed, 1=sprout, 2=ripe)
 *                | 'pumpkin' (0=seed, 1=sprout, 2=mature vine -> spawns 'pumpkin_fruit' on adj tilled_soil)
 *                | 'pumpkin_fruit' (2=ripe plump pumpkin)
 *                | 'apple_tree' (0=sapling, 1=young, 2=mature, 3=fruiting perennial)
 *                | 'shipping_bin'
 *                | 'fish_trap' (0=set/empty, 1=catch ready in meta.catchItems)
 *
 * Every tile type renders via ONE shared InstancedMesh -> ultra-low WebGL draw calls!
 */
export class TileGridSystem {
  constructor(worldRoot, terrain, parcelSystem, macro) {
    this.worldRoot = worldRoot;
    this.terrain = terrain;
    this.parcelSystem = parcelSystem;
    this.macro = macro;

    // Delta map: "tx,tz" -> { floor, obj, stage, watered, meta }
    this.tiles = new Map();
    this.villageBonusProvider = null;
    this.parcelBuildingProvider = null;
    this._dummy = new THREE.Object3D();
    this._normalTmp = new THREE.Vector3(0, 1, 0);
    this._upVec = new THREE.Vector3(0, 1, 0);

    this.group = new THREE.Group();
    this.group.name = 'delta_tile_grid';
    this.worldRoot.add(this.group);

    this._buildInstancedPools();
    this._buildHighlightCursor();
  }

  setVillageBonusProvider(fn) {
    this.villageBonusProvider = fn;
  }

  setParcelBuildingBonusProvider(fn) {
    this.parcelBuildingProvider = fn;
  }

  _rollCropBonus(wx, wz) {
    const b = this.parcelSystem?.getBiomeBonusAt?.(wx, wz);
    const vb = this.villageBonusProvider ? this.villageBonusProvider() : null;
    const pb = this.parcelBuildingProvider ? this.parcelBuildingProvider(wx, wz) : null;
    const cropChance =
      (b?.cropBonusChance || 0) + (vb?.cropBonusChance || 0) + (pb?.cropYieldBonus || 0);
    const extra = Math.floor(cropChance) + (cropChance % 1 > 0 && Math.random() < cropChance % 1 ? 1 : 0);
    const label = (pb?.cropYieldBonus || 0) > 0
      ? '구획 창고'
      : (b?.cropBonusChance || 0) > 0
        ? b.name
        : '수확 창고';
    return { extra, label };
  }

  _buildInstancedPools() {
    const tex = getProceduralTextures();
    const pal = getPalette(this.macro?.palette || 'pastoralValley');

    // 1. Tilled Soil slab (2.42 x 0.16 x 2.42)
    const soilGeom = new THREE.BoxGeometry(2.42, 0.18, 2.42);
    const soilMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: tex.soil.map,
      bumpMap: tex.soil.bumpMap,
      bumpScale: 0.16,
      roughness: 0.94,
    });
    this.soilInst = new THREE.InstancedMesh(soilGeom, soilMat, MAX_INSTANCES);
    this.soilInst.receiveShadow = true;
    this.soilInst.frustumCulled = false;
    this.soilInst.count = 0;

    // 2. Stone Path slab (+35% move speed!)
    const pathGeom = new THREE.BoxGeometry(2.46, 0.14, 2.46);
    const pathMat = new THREE.MeshStandardMaterial({
      color: 0xf0eee8,
      map: tex.cobble.map,
      bumpMap: tex.cobble.bumpMap,
      bumpScale: 0.14,
      roughness: 0.88,
    });
    this.pathInst = new THREE.InstancedMesh(pathGeom, pathMat, MAX_INSTANCES);
    this.pathInst.receiveShadow = true;
    this.pathInst.frustumCulled = false;
    this.pathInst.count = 0;

    // 3. Wooden Pier Deck + Support Pilings (2 InstancedMeshes)
    const pierDeckGeom = new THREE.BoxGeometry(2.48, 0.2, 2.48);
    const pierMat = new THREE.MeshStandardMaterial({
      color: pal.woodWarm,
      map: tex.wood.map,
      bumpMap: tex.wood.bumpMap,
      bumpScale: 0.12,
      flatShading: true,
      roughness: 0.85,
    });
    this.pierDeckInst = new THREE.InstancedMesh(pierDeckGeom, pierMat, MAX_INSTANCES);
    this.pierDeckInst.receiveShadow = true;
    this.pierDeckInst.castShadow = true;
    this.pierDeckInst.frustumCulled = false;
    this.pierDeckInst.count = 0;

    const postGeom = new THREE.CylinderGeometry(0.12, 0.14, 2.4, 5);
    const postMat = new THREE.MeshStandardMaterial({
      color: pal.woodDark,
      flatShading: true,
      roughness: 0.9,
    });
    this.pierPostInst = new THREE.InstancedMesh(postGeom, postMat, MAX_INSTANCES);
    this.pierPostInst.frustumCulled = false;
    this.pierPostInst.count = 0;

    // 4. Wheat Crop Stages 0 (sprout blades), 1 (green multi-stalk bundle), 2 (golden drooping wheat sheaves!)
    const seedGeom = this._buildWheatSeedGeometry();
    const seedMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      flatShading: true,
      roughness: 0.8,
    });
    this.wheatSeedInst = new THREE.InstancedMesh(seedGeom, seedMat, MAX_INSTANCES);
    this.wheatSeedInst.frustumCulled = false;
    this.wheatSeedInst.count = 0;

    const sproutGeom = this._buildWheatSproutGeometry();
    const sproutMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      flatShading: true,
      roughness: 0.78,
    });
    this.wheatSproutInst = new THREE.InstancedMesh(sproutGeom, sproutMat, MAX_INSTANCES);
    this.wheatSproutInst.castShadow = true;
    this.wheatSproutInst.frustumCulled = false;
    this.wheatSproutInst.count = 0;

    // Ripe Wheat: lush fanned multi-stalk golden wheat bouquets with drooping grain ears (1 draw call!)
    const ripeGeom = this._buildWheatRipeGeometry();
    const ripeMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      emissive: 0x4d3406,
      emissiveIntensity: 0.2,
      flatShading: true,
      roughness: 0.68,
    });
    this.wheatRipeInst = new THREE.InstancedMesh(ripeGeom, ripeMat, MAX_INSTANCES);
    this.wheatRipeInst.castShadow = true;
    this.wheatRipeInst.receiveShadow = true;
    this.wheatRipeInst.frustumCulled = false;
    this.wheatRipeInst.count = 0;
    this._wheatSproutAnchors = [];
    this._wheatRipeAnchors = [];

    // 5. Pumpkin Vine & Ripe Pumpkin Fruit (adjacent empty tilled_soil spawning!)
    const pkSeedGeom = new THREE.DodecahedronGeometry(0.24, 0);
    pkSeedGeom.scale(1.2, 0.7, 1.2);
    pkSeedGeom.translate(0, 0.14, 0);
    const pkSeedMat = new THREE.MeshStandardMaterial({
      color: 0x7cb342,
      flatShading: true,
      roughness: 0.85,
    });
    this.pumpkinSeedInst = new THREE.InstancedMesh(pkSeedGeom, pkSeedMat, 512);
    this.pumpkinSeedInst.frustumCulled = false;
    this.pumpkinSeedInst.count = 0;

    const pkSproutGeom = this._buildPumpkinSproutGeometry();
    const pkSproutMat = new THREE.MeshStandardMaterial({
      color: 0x4f963d,
      flatShading: true,
      roughness: 0.8,
    });
    this.pumpkinSproutInst = new THREE.InstancedMesh(pkSproutGeom, pkSproutMat, 512);
    this.pumpkinSproutInst.castShadow = true;
    this.pumpkinSproutInst.frustumCulled = false;
    this.pumpkinSproutInst.count = 0;

    const pkVineGeom = this._buildPumpkinVineGeometry();
    const pkVineMat = new THREE.MeshStandardMaterial({
      color: 0x3b7d31,
      flatShading: true,
      roughness: 0.78,
    });
    this.pumpkinVineInst = new THREE.InstancedMesh(pkVineGeom, pkVineMat, 512);
    this.pumpkinVineInst.castShadow = true;
    this.pumpkinVineInst.receiveShadow = true;
    this.pumpkinVineInst.frustumCulled = false;
    this.pumpkinVineInst.count = 0;

    const pkFruitGeom = this._buildPumpkinFruitGeometry();
    const pkFruitMat = new THREE.MeshStandardMaterial({
      color: 0xf27d1c,
      emissive: 0x4a1d04,
      emissiveIntensity: 0.16,
      flatShading: true,
      roughness: 0.62,
    });
    this.pumpkinFruitInst = new THREE.InstancedMesh(pkFruitGeom, pkFruitMat, 512);
    this.pumpkinFruitInst.castShadow = true;
    this.pumpkinFruitInst.frustumCulled = false;
    this.pumpkinFruitInst.count = 0;

    const pkStemGeom = new THREE.CylinderGeometry(0.06, 0.1, 0.34, 5);
    pkStemGeom.rotateZ(0.2);
    pkStemGeom.translate(0.02, 0.92, 0);
    const pkStemMat = new THREE.MeshStandardMaterial({
      color: 0x4f6b2c,
      flatShading: true,
      roughness: 0.9,
    });
    this.pumpkinStemInst = new THREE.InstancedMesh(pkStemGeom, pkStemMat, 512);
    this.pumpkinStemInst.frustumCulled = false;
    this.pumpkinStemInst.count = 0;

    // 6. Apple Tree (Perennial orchard tree with red apples!)
    const appleTrunkGeom = new THREE.CylinderGeometry(0.16, 0.25, 2.05, 6);
    appleTrunkGeom.translate(0, 1.02, 0);
    const appleTrunkMat = new THREE.MeshStandardMaterial({
      color: pal.woodMid,
      map: tex.wood.map,
      bumpMap: tex.wood.bumpMap,
      bumpScale: 0.08,
      flatShading: true,
      roughness: 0.9,
    });
    this.appleTrunkInst = new THREE.InstancedMesh(appleTrunkGeom, appleTrunkMat, 256);
    this.appleTrunkInst.castShadow = true;
    this.appleTrunkInst.receiveShadow = true;
    this.appleTrunkInst.frustumCulled = false;
    this.appleTrunkInst.count = 0;

    const appleCanopyGeom = this._buildAppleCanopyGeometry();
    const appleCanopyMat = new THREE.MeshStandardMaterial({
      color: 0x4d9946,
      flatShading: true,
      roughness: 0.78,
    });
    this.appleCanopyInst = new THREE.InstancedMesh(appleCanopyGeom, appleCanopyMat, 256);
    this.appleCanopyInst.castShadow = true;
    this.appleCanopyInst.receiveShadow = true;
    this.appleCanopyInst.frustumCulled = false;
    this.appleCanopyInst.count = 0;

    const appleFruitGeom = this._buildAppleClusterGeometry();
    const appleFruitMat = new THREE.MeshStandardMaterial({
      color: 0xe63b3b,
      emissive: 0x4a0808,
      emissiveIntensity: 0.2,
      flatShading: true,
      roughness: 0.42,
    });
    this.appleFruitInst = new THREE.InstancedMesh(appleFruitGeom, appleFruitMat, 256);
    this.appleFruitInst.frustumCulled = false;
    this.appleFruitInst.count = 0;

    // 7. Shipping Bin (sturdy wooden crate + stone/timber base plinth + gold rim)
    const binParts = [];
    const binBase = new THREE.BoxGeometry(2.12, 0.14, 1.72);
    binBase.translate(0, 0.07, 0);
    binParts.push(binBase);
    const binBox = new THREE.BoxGeometry(1.75, 1.12, 1.38);
    binBox.translate(0, 0.68, 0);
    binParts.push(binBox);
    const binGeom = this._mergeGeometries(binParts);
    const binMat = new THREE.MeshStandardMaterial({
      color: 0x8f623c,
      map: tex.wood.map,
      bumpMap: tex.wood.bumpMap,
      bumpScale: 0.12,
      flatShading: true,
      roughness: 0.82,
    });
    this.binInst = new THREE.InstancedMesh(binGeom, binMat, 128);
    this.binInst.castShadow = true;
    this.binInst.receiveShadow = true;
    this.binInst.frustumCulled = false;
    this.binInst.count = 0;

    const binLidGeom = new THREE.BoxGeometry(1.88, 0.16, 1.5);
    binLidGeom.translate(0, 1.28, 0);
    const binLidMat = new THREE.MeshStandardMaterial({
      color: 0xdcb45c,
      flatShading: true,
      roughness: 0.55,
      metalness: 0.2,
    });
    this.binLidInst = new THREE.InstancedMesh(binLidGeom, binLidMat, 128);
    this.binLidInst.frustumCulled = false;
    this.binLidInst.count = 0;

    // 8. Fish Trap (woven bamboo basket + red/white bobber + ready-to-collect shimmer ring)
    const trapBodyGeom = new THREE.CylinderGeometry(0.46, 0.34, 1.24, 7);
    trapBodyGeom.rotateZ(Math.PI / 2);
    trapBodyGeom.translate(0, 0.34, 0);
    const trapBodyMat = new THREE.MeshStandardMaterial({
      color: 0xc29256,
      map: tex.wood.map,
      bumpMap: tex.wood.bumpMap,
      bumpScale: 0.1,
      flatShading: true,
      roughness: 0.86,
    });
    this.trapBodyInst = new THREE.InstancedMesh(trapBodyGeom, trapBodyMat, 128);
    this.trapBodyInst.castShadow = true;
    this.trapBodyInst.receiveShadow = true;
    this.trapBodyInst.frustumCulled = false;
    this.trapBodyInst.count = 0;

    const trapFloatGeom = new THREE.SphereGeometry(0.18, 7, 6);
    trapFloatGeom.translate(0, 0.92, 0);
    const trapFloatMat = new THREE.MeshStandardMaterial({
      color: 0xe84c3d,
      flatShading: true,
      roughness: 0.45,
    });
    this.trapFloatInst = new THREE.InstancedMesh(trapFloatGeom, trapFloatMat, 128);
    this.trapFloatInst.frustumCulled = false;
    this.trapFloatInst.count = 0;

    const trapReadyGeom = new THREE.TorusGeometry(0.62, 0.08, 5, 14);
    trapReadyGeom.rotateX(Math.PI / 2);
    const trapReadyMat = new THREE.MeshStandardMaterial({
      color: 0x7ef2ff,
      emissive: 0x24b8d8,
      emissiveIntensity: 0.75,
      flatShading: true,
      roughness: 0.3,
    });
    this.trapReadyInst = new THREE.InstancedMesh(trapReadyGeom, trapReadyMat, 128);
    this.trapReadyInst.frustumCulled = false;
    this.trapReadyInst.count = 0;

    // Bright floating golden buoy/diamond marker above ready fish traps (clear 3D signal)
    const trapMarkerGeom = new THREE.OctahedronGeometry(0.28, 0);
    trapMarkerGeom.scale(0.88, 1.32, 0.88);
    const trapMarkerMat = new THREE.MeshStandardMaterial({
      color: 0xffe45e,
      emissive: 0xd99b18,
      emissiveIntensity: 0.9,
      flatShading: true,
      roughness: 0.25,
    });
    this.trapMarkerInst = new THREE.InstancedMesh(trapMarkerGeom, trapMarkerMat, 128);
    this.trapMarkerInst.frustumCulled = false;
    this.trapMarkerInst.count = 0;
    this._readyTrapAnchors = [];

    // 9. Wooden Fence (auto-connecting center post + X/Z double rails)
    const fencePostGeom = this._buildFencePostGeometry();
    const fenceMat = new THREE.MeshStandardMaterial({
      color: pal.woodWarm,
      map: tex.wood.map,
      bumpMap: tex.wood.bumpMap,
      bumpScale: 0.1,
      flatShading: true,
      roughness: 0.88,
    });
    this.fencePostInst = new THREE.InstancedMesh(fencePostGeom, fenceMat, 512);
    this.fencePostInst.castShadow = true;
    this.fencePostInst.receiveShadow = true;
    this.fencePostInst.frustumCulled = false;
    this.fencePostInst.count = 0;

    const fenceRailGeom = this._buildFenceRailGeometry();
    this.fenceRailInst = new THREE.InstancedMesh(fenceRailGeom, fenceMat, 1024);
    this.fenceRailInst.castShadow = true;
    this.fenceRailInst.receiveShadow = true;
    this.fenceRailInst.frustumCulled = false;
    this.fenceRailInst.count = 0;

    // 10. Street Lamp (dark iron post + warm lantern glass auto-lit at dusk/night)
    const lampPostGeom = this._buildStreetLampPostGeometry();
    const lampPostMat = new THREE.MeshStandardMaterial({
      color: 0x3b4652,
      flatShading: true,
      roughness: 0.62,
      metalness: 0.35,
    });
    this.lampPostInst = new THREE.InstancedMesh(lampPostGeom, lampPostMat, 128);
    this.lampPostInst.castShadow = true;
    this.lampPostInst.receiveShadow = true;
    this.lampPostInst.frustumCulled = false;
    this.lampPostInst.count = 0;

    const lampGlassGeom = new THREE.BoxGeometry(0.46, 0.56, 0.46);
    lampGlassGeom.translate(0, 3.05, 0);
    this.lampGlassMat = new THREE.MeshStandardMaterial({
      color: 0xffe6a6,
      emissive: 0xffb347,
      emissiveIntensity: 0.15,
      flatShading: true,
      roughness: 0.25,
    });
    this.lampGlassInst = new THREE.InstancedMesh(lampGlassGeom, this.lampGlassMat, 128);
    this.lampGlassInst.frustumCulled = false;
    this.lampGlassInst.count = 0;

    const lampHaloGeom = new THREE.SphereGeometry(0.66, 12, 10);
    lampHaloGeom.translate(0, 3.05, 0);
    this.lampHaloMat = new THREE.MeshBasicMaterial({
      color: 0xffd27a,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.lampHaloInst = new THREE.InstancedMesh(lampHaloGeom, this.lampHaloMat, 128);
    this.lampHaloInst.frustumCulled = false;
    this.lampHaloInst.count = 0;
    this.lampHaloInst.visible = false;

    // Performance-friendly pool of 4 warm PointLights assigned to nearest street lamps at dusk/night
    this._lampPositions = [];
    this._nightFactor = 0;
    this._lampPointLights = [];
    for (let i = 0; i < 4; i++) {
      const pl = new THREE.PointLight(0xffcb72, 0, 18, 1.5);
      pl.visible = false;
      this.group.add(pl);
      this._lampPointLights.push(pl);
    }

    // 11. Warp Obelisk (carved pedestal + tapered rune spire + floating cyan crystal)
    const obBaseGeom = new THREE.CylinderGeometry(0.72, 0.92, 0.42, 6);
    obBaseGeom.translate(0, 0.21, 0);
    const obBaseMat = new THREE.MeshStandardMaterial({
      color: 0x6f7c8a,
      flatShading: true,
      roughness: 0.85,
      metalness: 0.12,
    });
    this.obeliskBaseInst = new THREE.InstancedMesh(obBaseGeom, obBaseMat, 64);
    this.obeliskBaseInst.castShadow = true;
    this.obeliskBaseInst.receiveShadow = true;
    this.obeliskBaseInst.frustumCulled = false;
    this.obeliskBaseInst.count = 0;

    const obSpireGeom = this._buildObeliskSpireGeometry();
    const obSpireMat = new THREE.MeshStandardMaterial({
      color: 0x4b5c6e,
      emissive: 0x123e54,
      emissiveIntensity: 0.35,
      flatShading: true,
      roughness: 0.55,
      metalness: 0.25,
    });
    this.obeliskSpireInst = new THREE.InstancedMesh(obSpireGeom, obSpireMat, 64);
    this.obeliskSpireInst.castShadow = true;
    this.obeliskSpireInst.receiveShadow = true;
    this.obeliskSpireInst.frustumCulled = false;
    this.obeliskSpireInst.count = 0;

    const obCrystalGeom = new THREE.OctahedronGeometry(0.36, 0);
    obCrystalGeom.scale(0.85, 1.38, 0.85);
    const obCrystalMat = new THREE.MeshStandardMaterial({
      color: 0x6cf0ff,
      emissive: 0x26b8de,
      emissiveIntensity: 0.95,
      flatShading: true,
      roughness: 0.18,
      metalness: 0.1,
    });
    this.obeliskCrystalInst = new THREE.InstancedMesh(obCrystalGeom, obCrystalMat, 64);
    this.obeliskCrystalInst.frustumCulled = false;
    this.obeliskCrystalInst.count = 0;
    this._obeliskAnchors = [];

    // 12. Wood Bench (low-poly slatted timber bench — passable!)
    const benchGeom = this._buildWoodBenchGeometry();
    const benchMat = new THREE.MeshStandardMaterial({
      color: 0xc99660,
      map: tex.wood.map,
      bumpMap: tex.wood.bumpMap,
      bumpScale: 0.08,
      flatShading: true,
      roughness: 0.84,
    });
    this.benchInst = new THREE.InstancedMesh(benchGeom, benchMat, 128);
    this.benchInst.castShadow = true;
    this.benchInst.receiveShadow = true;
    this.benchInst.frustumCulled = false;
    this.benchInst.count = 0;

    // 13. Flower Planter Box (wooden trough + vertex-colored blossom cluster)
    const planterBoxGeom = this._buildPlanterBoxGeometry();
    const planterBoxMat = new THREE.MeshStandardMaterial({
      color: 0xa67446,
      map: tex.wood.map,
      bumpMap: tex.wood.bumpMap,
      bumpScale: 0.08,
      flatShading: true,
      roughness: 0.88,
    });
    this.planterBoxInst = new THREE.InstancedMesh(planterBoxGeom, planterBoxMat, 256);
    this.planterBoxInst.castShadow = true;
    this.planterBoxInst.receiveShadow = true;
    this.planterBoxInst.frustumCulled = false;
    this.planterBoxInst.count = 0;

    const planterFlowerGeom = this._buildPlanterFlowerGeometry();
    const planterFlowerMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      flatShading: true,
      roughness: 0.72,
    });
    this.planterFlowerInst = new THREE.InstancedMesh(planterFlowerGeom, planterFlowerMat, 256);
    this.planterFlowerInst.castShadow = true;
    this.planterFlowerInst.frustumCulled = false;
    this.planterFlowerInst.count = 0;

    // 14. Stone Well (cobble base + water disc + timber frame & gable roof)
    const wellStoneGeom = this._buildStoneWellBaseGeometry();
    const wellStoneMat = new THREE.MeshStandardMaterial({
      color: 0xb0b8bf,
      map: tex.cobble.map,
      bumpMap: tex.cobble.bumpMap,
      bumpScale: 0.14,
      flatShading: true,
      roughness: 0.9,
    });
    this.wellStoneInst = new THREE.InstancedMesh(wellStoneGeom, wellStoneMat, 64);
    this.wellStoneInst.castShadow = true;
    this.wellStoneInst.receiveShadow = true;
    this.wellStoneInst.frustumCulled = false;
    this.wellStoneInst.count = 0;

    const wellRoofGeom = this._buildStoneWellRoofGeometry();
    const wellRoofMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      flatShading: true,
      roughness: 0.78,
    });
    this.wellRoofInst = new THREE.InstancedMesh(wellRoofGeom, wellRoofMat, 64);
    this.wellRoofInst.castShadow = true;
    this.wellRoofInst.frustumCulled = false;
    this.wellRoofInst.count = 0;

    // 15. Wooden Garden Arch (tall passable trellis arch over stone paths + flowering vines!)
    const archWoodGeom = this._buildWoodenArchGeometry();
    const archWoodMat = new THREE.MeshStandardMaterial({
      color: 0xb98552,
      map: tex.wood.map,
      bumpMap: tex.wood.bumpMap,
      bumpScale: 0.08,
      flatShading: true,
      roughness: 0.85,
    });
    this.archWoodInst = new THREE.InstancedMesh(archWoodGeom, archWoodMat, 64);
    this.archWoodInst.castShadow = true;
    this.archWoodInst.receiveShadow = true;
    this.archWoodInst.frustumCulled = false;
    this.archWoodInst.count = 0;

    const archVineGeom = this._buildWoodenArchVineGeometry();
    const archVineMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      flatShading: true,
      roughness: 0.75,
    });
    this.archVineInst = new THREE.InstancedMesh(archVineGeom, archVineMat, 64);
    this.archVineInst.castShadow = true;
    this.archVineInst.frustumCulled = false;
    this.archVineInst.count = 0;

    // 16. Scarecrow (radius-5 wildlife defense + charming straw figure)
    const scarecrowGeom = this._buildScarecrowGeometry();
    const scarecrowMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      flatShading: true,
      roughness: 0.82,
    });
    this.scarecrowInst = new THREE.InstancedMesh(scarecrowGeom, scarecrowMat, 64);
    this.scarecrowInst.castShadow = true;
    this.scarecrowInst.receiveShadow = true;
    this.scarecrowInst.frustumCulled = false;
    this.scarecrowInst.count = 0;

    this.group.add(
      this.soilInst,
      this.pathInst,
      this.pierDeckInst,
      this.pierPostInst,
      this.wheatSeedInst,
      this.wheatSproutInst,
      this.wheatRipeInst,
      this.pumpkinSeedInst,
      this.pumpkinSproutInst,
      this.pumpkinVineInst,
      this.pumpkinFruitInst,
      this.pumpkinStemInst,
      this.appleTrunkInst,
      this.appleCanopyInst,
      this.appleFruitInst,
      this.binInst,
      this.binLidInst,
      this.trapBodyInst,
      this.trapFloatInst,
      this.trapReadyInst,
      this.trapMarkerInst,
      this.fencePostInst,
      this.fenceRailInst,
      this.lampPostInst,
      this.lampGlassInst,
      this.lampHaloInst,
      this.obeliskBaseInst,
      this.obeliskSpireInst,
      this.obeliskCrystalInst,
      this.benchInst,
      this.planterBoxInst,
      this.planterFlowerInst,
      this.wellStoneInst,
      this.wellRoofInst,
      this.archWoodInst,
      this.archVineInst,
      this.scarecrowInst
    );
  }

  _mergeGeometries(geoms) {
    const positions = [];
    const normals = [];
    const tmp = new THREE.Vector3();
    for (const g of geoms) {
      const nonIdx = g.index ? g.toNonIndexed() : g;
      const pos = nonIdx.attributes.position;
      const norm = nonIdx.attributes.normal;
      for (let i = 0; i < pos.count; i++) {
        tmp.fromBufferAttribute(pos, i);
        positions.push(tmp.x, tmp.y, tmp.z);
        normals.push(norm.getX(i), norm.getY(i), norm.getZ(i));
      }
      if (nonIdx !== g) nonIdx.dispose();
      g.dispose();
    }
    const merged = new THREE.BufferGeometry();
    merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    merged.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    return merged;
  }

  _buildPumpkinSproutGeometry() {
    const parts = [];
    const center = new THREE.DodecahedronGeometry(0.32, 0);
    center.scale(1.15, 0.55, 1.15);
    center.translate(0, 0.2, 0);
    parts.push(center);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const leaf = new THREE.ConeGeometry(0.28, 0.42, 5);
      leaf.rotateX(Math.PI * 0.44);
      leaf.rotateY(a);
      leaf.translate(Math.sin(a) * 0.34, 0.2, Math.cos(a) * 0.34);
      parts.push(leaf);
    }
    return this._mergeGeometries(parts);
  }

  _buildPumpkinVineGeometry() {
    const parts = [];
    const crown = new THREE.DodecahedronGeometry(0.5, 0);
    crown.scale(1.2, 0.52, 1.2);
    crown.translate(0, 0.24, 0);
    parts.push(crown);
    const leafSpots = [
      [0.62, 0.22, 0.35],
      [-0.64, 0.2, 0.28],
      [0.18, 0.24, -0.64],
      [-0.4, 0.18, -0.52],
      [0.48, 0.17, -0.35],
      [0, 0.22, 0.68],
    ];
    for (const [lx, ly, lz] of leafSpots) {
      const leaf = new THREE.DodecahedronGeometry(0.34, 0);
      leaf.scale(1.1, 0.45, 0.95);
      leaf.translate(lx, ly, lz);
      parts.push(leaf);
    }
    return this._mergeGeometries(parts);
  }

  _buildPumpkinFruitGeometry() {
    const parts = [];
    const core = new THREE.DodecahedronGeometry(0.58, 0);
    core.scale(1.22, 0.86, 1.18);
    core.translate(0, 0.48, 0);
    parts.push(core);
    const ribA = new THREE.DodecahedronGeometry(0.52, 0);
    ribA.scale(1.3, 0.8, 0.92);
    ribA.rotateY(Math.PI / 4);
    ribA.translate(0, 0.46, 0);
    parts.push(ribA);
    return this._mergeGeometries(parts);
  }

  _buildAppleCanopyGeometry() {
    const parts = [];
    const main = new THREE.DodecahedronGeometry(1.12, 0);
    main.scale(1.08, 0.92, 1.08);
    main.translate(0, 2.55, 0);
    parts.push(main);
    const puffSpots = [
      [0.58, 2.38, 0.42, 0.72],
      [-0.62, 2.42, 0.34, 0.7],
      [0.05, 2.44, -0.62, 0.74],
      [0, 3.12, 0, 0.68],
    ];
    for (const [x, y, z, r] of puffSpots) {
      const puff = new THREE.DodecahedronGeometry(r, 0);
      puff.translate(x, y, z);
      parts.push(puff);
    }
    return this._mergeGeometries(parts);
  }

  _buildAppleClusterGeometry() {
    const parts = [];
    const spots = [
      [0.72, 2.28, 0.78],
      [-0.78, 2.38, 0.68],
      [0.64, 2.66, -0.78],
      [-0.6, 2.18, -0.72],
      [0.12, 3.05, 0.76],
    ];
    for (const [x, y, z] of spots) {
      const apple = new THREE.IcosahedronGeometry(0.2, 0);
      apple.translate(x, y, z);
      parts.push(apple);
    }
    return this._mergeGeometries(parts);
  }

  _buildFencePostGeometry() {
    const parts = [];
    const post = new THREE.BoxGeometry(0.28, 1.25, 0.28);
    post.translate(0, 0.625, 0);
    parts.push(post);
    const cap = new THREE.ConeGeometry(0.22, 0.22, 4);
    cap.rotateY(Math.PI / 4);
    cap.translate(0, 1.36, 0);
    parts.push(cap);
    return this._mergeGeometries(parts);
  }

  _buildFenceRailGeometry() {
    // Unit-length (1.0 along X) double horizontal rails centered at origin; scaled per segment!
    const parts = [];
    const top = new THREE.BoxGeometry(1.0, 0.14, 0.11);
    top.translate(0, 0.96, 0);
    parts.push(top);
    const bot = new THREE.BoxGeometry(1.0, 0.14, 0.11);
    bot.translate(0, 0.48, 0);
    parts.push(bot);
    return this._mergeGeometries(parts);
  }

  _buildStreetLampPostGeometry() {
    const parts = [];
    const foot = new THREE.CylinderGeometry(0.24, 0.34, 0.32, 6);
    foot.translate(0, 0.16, 0);
    parts.push(foot);
    const pole = new THREE.CylinderGeometry(0.085, 0.115, 2.55, 6);
    pole.translate(0, 1.52, 0);
    parts.push(pole);
    const collar = new THREE.BoxGeometry(0.56, 0.12, 0.56);
    collar.translate(0, 2.74, 0);
    parts.push(collar);
    const roof = new THREE.ConeGeometry(0.52, 0.38, 4);
    roof.rotateY(Math.PI / 4);
    roof.translate(0, 3.52, 0);
    parts.push(roof);
    const finial = new THREE.OctahedronGeometry(0.11, 0);
    finial.translate(0, 3.74, 0);
    parts.push(finial);
    return this._mergeGeometries(parts);
  }

  _buildObeliskSpireGeometry() {
    const parts = [];
    const body = new THREE.CylinderGeometry(0.24, 0.5, 2.15, 4);
    body.rotateY(Math.PI / 4);
    body.translate(0, 1.48, 0);
    parts.push(body);
    const crown = new THREE.CylinderGeometry(0.32, 0.22, 0.18, 4);
    crown.rotateY(Math.PI / 4);
    crown.translate(0, 2.6, 0);
    parts.push(crown);
    return this._mergeGeometries(parts);
  }

  _buildWoodBenchGeometry() {
    const parts = [];
    const seat = new THREE.BoxGeometry(1.78, 0.14, 0.62);
    seat.translate(0, 0.48, 0);
    parts.push(seat);
    const back1 = new THREE.BoxGeometry(1.78, 0.16, 0.1);
    back1.translate(0, 0.88, -0.26);
    parts.push(back1);
    const back2 = new THREE.BoxGeometry(1.78, 0.14, 0.1);
    back2.translate(0, 0.69, -0.26);
    parts.push(back2);
    for (const lx of [-0.72, 0.72]) {
      const fLeg = new THREE.BoxGeometry(0.14, 0.48, 0.14);
      fLeg.translate(lx, 0.24, 0.2);
      parts.push(fLeg);
      const bLeg = new THREE.BoxGeometry(0.14, 0.98, 0.14);
      bLeg.translate(lx, 0.49, -0.22);
      parts.push(bLeg);
      const arm = new THREE.BoxGeometry(0.12, 0.1, 0.52);
      arm.translate(lx, 0.64, -0.02);
      parts.push(arm);
    }
    return this._mergeGeometries(parts);
  }

  _buildPlanterBoxGeometry() {
    const parts = [];
    const box = new THREE.BoxGeometry(1.88, 0.46, 1.06);
    box.translate(0, 0.23, 0);
    parts.push(box);
    const rim = new THREE.BoxGeometry(2.0, 0.12, 1.18);
    rim.translate(0, 0.48, 0);
    parts.push(rim);
    return this._mergeGeometries(parts);
  }

  _buildPlanterFlowerGeometry() {
    const parts = [];
    const soil = this._paintPartColor(new THREE.BoxGeometry(1.74, 0.08, 0.9), 0x5c3d28, 0x6e4a30, -0.04, 0.04);
    soil.translate(0, 0.52, 0);
    parts.push(soil);
    const colors = [0xff82a9, 0xffd65c, 0x7cd8ff, 0xfff2f7, 0xffa652];
    const spots = [
      [-0.64, -0.18], [-0.36, 0.2], [-0.08, -0.16], [0.24, 0.18], [0.56, -0.14],
      [-0.5, 0.08], [0.05, 0.22], [0.42, 0.16], [-0.24, -0.02], [0.68, 0.14],
    ];
    for (let i = 0; i < spots.length; i++) {
      const [fx, fz] = spots[i];
      const stem = this._paintPartColor(new THREE.BoxGeometry(0.06, 0.28, 0.06), 0x3b7d31, 0x63bd56, -0.14, 0.14);
      stem.translate(fx, 0.66, fz);
      parts.push(stem);
      const leaf = this._paintPartColor(new THREE.DodecahedronGeometry(0.14, 0), 0x4ca144, 0x77cc66, -0.14, 0.14);
      leaf.scale(1.15, 0.55, 1.0);
      leaf.translate(fx + (i % 2 === 0 ? 0.09 : -0.09), 0.62, fz);
      parts.push(leaf);
      const petal = this._paintPartColor(new THREE.DodecahedronGeometry(0.15, 0), colors[i % colors.length], 0xffffff, -0.15, 0.26);
      petal.translate(fx, 0.84 + (i % 3) * 0.05, fz);
      parts.push(petal);
    }
    return this._mergeColoredGeometries(parts);
  }

  _buildStoneWellBaseGeometry() {
    const parts = [];
    const wall = new THREE.CylinderGeometry(0.86, 0.94, 0.92, 8);
    wall.translate(0, 0.46, 0);
    parts.push(wall);
    const lip = new THREE.TorusGeometry(0.84, 0.12, 5, 10);
    lip.rotateX(Math.PI / 2);
    lip.translate(0, 0.92, 0);
    parts.push(lip);
    return this._mergeGeometries(parts);
  }

  _buildStoneWellRoofGeometry() {
    const parts = [];
    const water = this._paintPartColor(new THREE.CylinderGeometry(0.7, 0.7, 0.08, 8), 0x2d8bb8, 0x78daf5, -0.04, 0.04);
    water.translate(0, 0.82, 0);
    parts.push(water);
    for (const px of [-0.74, 0.74]) {
      const post = this._paintPartColor(new THREE.BoxGeometry(0.14, 1.38, 0.14), 0x6e4729, 0x91613b, -0.69, 0.69);
      post.translate(px, 1.56, 0);
      parts.push(post);
    }
    const crank = this._paintPartColor(new THREE.CylinderGeometry(0.06, 0.06, 1.55, 6), 0x5c3a21, 0x855836, -0.77, 0.77);
    crank.rotateZ(Math.PI / 2);
    crank.translate(0, 1.88, 0);
    parts.push(crank);
    const bucket = this._paintPartColor(new THREE.CylinderGeometry(0.16, 0.12, 0.24, 6), 0xa87644, 0xd4a46a, -0.12, 0.12);
    bucket.translate(0, 1.44, 0);
    parts.push(bucket);
    const roof = this._paintPartColor(new THREE.ConeGeometry(1.36, 0.76, 4), 0x824634, 0xc26e4e, -0.38, 0.38);
    roof.rotateY(Math.PI / 4);
    roof.scale(1.05, 1.0, 0.88);
    roof.translate(0, 2.52, 0);
    parts.push(roof);
    return this._mergeColoredGeometries(parts);
  }

  _buildWoodenArchGeometry() {
    // Wide passable clearance (~2.15u inner width, ~2.65u height) so players walk freely underneath!
    const parts = [];
    for (const side of [-1.1, 1.1]) {
      const fPost = new THREE.BoxGeometry(0.16, 2.38, 0.16);
      fPost.translate(side, 1.19, 0.32);
      parts.push(fPost);
      const bPost = new THREE.BoxGeometry(0.16, 2.38, 0.16);
      bPost.translate(side, 1.19, -0.32);
      parts.push(bPost);
      for (const ry of [0.65, 1.25, 1.85]) {
        const rung = new THREE.BoxGeometry(0.1, 0.08, 0.66);
        rung.translate(side, ry, 0);
        parts.push(rung);
      }
      // Angled brace up to arch crown
      const shoulder = new THREE.BoxGeometry(0.75, 0.16, 0.82);
      shoulder.rotateZ(side < 0 ? 0.56 : -0.56);
      shoulder.translate(side * 0.74, 2.54, 0);
      parts.push(shoulder);
    }
    const crown = new THREE.BoxGeometry(1.08, 0.18, 0.9);
    crown.translate(0, 2.78, 0);
    parts.push(crown);
    return this._mergeGeometries(parts);
  }

  _buildWoodenArchVineGeometry() {
    const parts = [];
    const foliageSpots = [
      [-1.08, 2.1, 0.25, 0.28], [-1.06, 1.55, -0.22, 0.24],
      [1.08, 2.1, -0.22, 0.28], [1.06, 1.52, 0.24, 0.24],
      [-0.64, 2.66, 0.26, 0.28], [0.64, 2.66, -0.24, 0.28],
      [0.0, 2.92, 0.0, 0.32],
    ];
    for (const [x, y, z, r] of foliageSpots) {
      const leaf = this._paintPartColor(new THREE.DodecahedronGeometry(r, 0), 0x3b8a39, 0x79d166, -r, r);
      leaf.scale(1.15, 0.78, 1.05);
      leaf.translate(x, y, z);
      parts.push(leaf);
    }
    const flowerSpots = [
      [-0.86, 2.48, 0.38, 0xff8fab],
      [-0.3, 2.94, 0.36, 0xffd966],
      [0.28, 2.96, -0.34, 0xff8fab],
      [0.84, 2.48, 0.36, 0xfff0c2],
      [0.0, 3.04, 0.22, 0x8be2ff],
    ];
    for (const [x, y, z, col] of flowerSpots) {
      const fl = this._paintPartColor(new THREE.IcosahedronGeometry(0.14, 0), col, 0xffffff, -0.14, 0.14);
      fl.translate(x, y, z);
      parts.push(fl);
    }
    return this._mergeColoredGeometries(parts);
  }

  _buildScarecrowGeometry() {
    const parts = [];
    // Vertical stake & crossbar arms
    const stake = this._paintPartColor(new THREE.CylinderGeometry(0.08, 0.1, 2.1, 6), 0x5c3c22, 0x8f6239, -1.05, 1.05);
    stake.translate(0, 1.05, 0);
    parts.push(stake);
    const arms = this._paintPartColor(new THREE.BoxGeometry(1.72, 0.13, 0.13), 0x70492b, 0x9e6c42, -0.07, 0.07);
    arms.translate(0, 1.48, 0);
    parts.push(arms);
    // Straw hand cuffs
    for (const hx of [-0.88, 0.88]) {
      const cuff = this._paintPartColor(new THREE.CylinderGeometry(0.12, 0.19, 0.26, 6), 0xc99c3c, 0xf2d16b, -0.13, 0.13);
      cuff.rotateZ(hx < 0 ? Math.PI / 2 : -Math.PI / 2);
      cuff.translate(hx, 1.48, 0);
      parts.push(cuff);
    }
    // Warm patched tunic torso
    const torso = this._paintPartColor(new THREE.CylinderGeometry(0.28, 0.44, 0.92, 6), 0xa85232, 0xe08f45, -0.46, 0.46);
    torso.translate(0, 1.18, 0);
    parts.push(torso);
    // Sleeves
    const sleeves = this._paintPartColor(new THREE.BoxGeometry(1.36, 0.24, 0.24), 0xb86639, 0xe08f45, -0.12, 0.12);
    sleeves.translate(0, 1.48, 0);
    parts.push(sleeves);
    // Burlap head
    const head = this._paintPartColor(new THREE.DodecahedronGeometry(0.32, 0), 0xd4b282, 0xf2d8ae, -0.32, 0.32);
    head.translate(0, 1.92, 0);
    parts.push(head);
    // Wide conical straw hat + red ribbon band
    const brim = this._paintPartColor(new THREE.CylinderGeometry(0.68, 0.72, 0.08, 8), 0xc49535, 0xebcb63, -0.04, 0.04);
    brim.translate(0, 2.16, 0);
    parts.push(brim);
    const band = this._paintPartColor(new THREE.CylinderGeometry(0.33, 0.35, 0.11, 8), 0xa83232, 0xe05248, -0.05, 0.05);
    band.translate(0, 2.24, 0);
    parts.push(band);
    const cone = this._paintPartColor(new THREE.ConeGeometry(0.38, 0.56, 7), 0xd9aa3e, 0xf7da72, -0.28, 0.28);
    cone.translate(0, 2.52, 0);
    parts.push(cone);
    return this._mergeColoredGeometries(parts);
  }

  _paintPartColor(geom, bottomHex, topHex = bottomHex, minY = 0, maxY = 1) {
    const nonIdx = geom.index ? geom.toNonIndexed() : geom;
    const pos = nonIdx.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const cA = new THREE.Color(bottomHex);
    const cB = new THREE.Color(topHex);
    const cMix = new THREE.Color();
    const span = Math.max(0.001, maxY - minY);
    for (let i = 0; i < pos.count; i++) {
      const t = Math.max(0, Math.min(1, (pos.getY(i) - minY) / span));
      cMix.copy(cA).lerp(cB, t);
      colors[i * 3] = cMix.r;
      colors[i * 3 + 1] = cMix.g;
      colors[i * 3 + 2] = cMix.b;
    }
    nonIdx.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    if (nonIdx !== geom) geom.dispose();
    return nonIdx;
  }

  _mergeColoredGeometries(geoms) {
    const positions = [];
    const normals = [];
    const colors = [];
    for (const g of geoms) {
      const nonIdx = g.index ? g.toNonIndexed() : g;
      const pos = nonIdx.attributes.position;
      const norm = nonIdx.attributes.normal;
      const col = nonIdx.attributes.color;
      for (let i = 0; i < pos.count; i++) {
        positions.push(pos.getX(i), pos.getY(i), pos.getZ(i));
        normals.push(norm.getX(i), norm.getY(i), norm.getZ(i));
        if (col) {
          colors.push(col.getX(i), col.getY(i), col.getZ(i));
        } else {
          colors.push(1, 1, 1);
        }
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
   * Stage 0 Wheat: delicate fanned tufts of 3-4 emerging green sprout blades (NO cones!).
   */
  _buildWheatSeedGeometry() {
    const parts = [];
    const tufts = [
      [-0.58, -0.48, 0.2],
      [0.54, -0.52, 1.4],
      [-0.5, 0.56, 2.5],
      [0.58, 0.5, 3.8],
      [0.02, -0.02, 0.9],
    ];
    for (const [tx, tz, rot0] of tufts) {
      const blades = 3;
      for (let b = 0; b < blades; b++) {
        const yaw = rot0 + (b / blades) * Math.PI * 2 + (tx + tz) * 0.4;
        const h = 0.26 + (b % 2) * 0.08;
        const tilt = 0.3 + (b % 3) * 0.12;
        const rawBlade = new THREE.BoxGeometry(0.085, h, 0.032);
        rawBlade.translate(0, h * 0.5, 0);
        const blade = this._paintPartColor(rawBlade, 0x5c9630, 0xaae056, 0, h);
        blade.rotateX(tilt);
        blade.rotateY(yaw);
        blade.translate(tx, 0, tz);
        parts.push(blade);
      }
    }
    return this._mergeColoredGeometries(parts);
  }

  /**
   * Stage 1 Wheat: lush green multi-stalk bundles fanning gently outward (NO cones!).
   */
  _buildWheatSproutGeometry() {
    const parts = [];
    const tufts = [
      [-0.6, -0.54, 0.3],
      [0.58, -0.52, 1.7],
      [-0.54, 0.56, 2.9],
      [0.56, 0.54, 4.1],
      [0.0, 0.0, 0.8],
    ];
    for (let tIdx = 0; tIdx < tufts.length; tIdx++) {
      const [tx, tz, rot0] = tufts[tIdx];
      const stalkCount = 4;
      for (let b = 0; b < stalkCount; b++) {
        const yaw = rot0 + (b / stalkCount) * Math.PI * 2 + tIdx * 0.35;
        const h1 = 0.46 + (b % 2) * 0.1;
        const h2 = 0.32 + ((b + tIdx) % 2) * 0.08;
        const tilt1 = 0.15 + (b % 3) * 0.07;

        const rawLower = new THREE.BoxGeometry(0.068, h1, 0.05);
        rawLower.translate(0, h1 * 0.5, 0);
        const lower = this._paintPartColor(rawLower, 0x3b762a, 0x62ab40, 0, h1);
        lower.rotateX(tilt1);
        lower.rotateY(yaw);
        lower.translate(tx, 0, tz);
        parts.push(lower);

        const topX = Math.sin(yaw) * Math.sin(tilt1) * h1;
        const topY = Math.cos(tilt1) * h1;
        const topZ = Math.cos(yaw) * Math.sin(tilt1) * h1;

        const rawUpper = new THREE.BoxGeometry(0.06, h2, 0.036);
        rawUpper.translate(0, h2 * 0.5, 0);
        const upper = this._paintPartColor(rawUpper, 0x62ab40, 0x98d95b, 0, h2);
        upper.rotateX(tilt1 + 0.28);
        upper.rotateY(yaw);
        upper.translate(tx + topX, topY - 0.02, tz + topZ);
        parts.push(upper);
      }
    }
    return this._mergeColoredGeometries(parts);
  }

  /**
   * Stage 2 Ripe Wheat: fan-shaped multi-stalk golden bouquets with slightly drooping plump grain ears!
   * Vertex-colored straw stems + sunlit golden ears in a single draw call.
   */
  _buildWheatRipeGeometry() {
    const parts = [];
    const tufts = [
      [-0.64, -0.56, 0.25],
      [0.62, -0.56, 1.55],
      [-0.58, 0.58, 2.75],
      [0.62, 0.56, 3.95],
      [0.0, 0.0, 0.9],
    ];
    for (let tIdx = 0; tIdx < tufts.length; tIdx++) {
      const [tx, tz, rot0] = tufts[tIdx];
      const stalkCount = 4;
      for (let b = 0; b < stalkCount; b++) {
        const yaw = rot0 + (b / stalkCount) * Math.PI * 2 + tIdx * 0.28;
        const h1 = 0.68 + ((b + tIdx) % 3) * 0.09;
        const tilt1 = 0.16 + (b % 2) * 0.11;

        // 1. Slender outward-fanning golden-straw stalk
        const rawStalk = new THREE.BoxGeometry(0.056, h1, 0.056);
        rawStalk.translate(0, h1 * 0.5, 0);
        const stalk = this._paintPartColor(rawStalk, 0x9c7b26, 0xd8b23f, 0, h1);
        stalk.rotateX(tilt1);
        stalk.rotateY(yaw);
        stalk.translate(tx, 0, tz);
        parts.push(stalk);

        // Compute top joint of stalk
        const jx = Math.sin(yaw) * Math.sin(tilt1) * h1;
        const jy = Math.cos(tilt1) * h1;
        const jz = Math.cos(yaw) * Math.sin(tilt1) * h1;

        // 2. Gracefully drooping neck segment
        const neckLen = 0.22;
        const neckTilt = tilt1 + 0.34;
        const rawNeck = new THREE.BoxGeometry(0.048, neckLen, 0.048);
        rawNeck.translate(0, neckLen * 0.5, 0);
        const neck = this._paintPartColor(rawNeck, 0xd6ad38, 0xf0c94e, 0, neckLen);
        neck.rotateX(neckTilt);
        neck.rotateY(yaw);
        neck.translate(tx + jx, jy - 0.02, tz + jz);
        parts.push(neck);

        const ex = jx + Math.sin(yaw) * Math.sin(neckTilt) * neckLen;
        const ey = jy + Math.cos(neckTilt) * neckLen - 0.02;
        const ez = jz + Math.cos(yaw) * Math.sin(neckTilt) * neckLen;

        // 3. Plump segmented drooping golden wheat ear (head)
        const earTilt = neckTilt + 0.28 + (b % 2) * 0.14;
        const earLen = 0.4;
        const rawEar = new THREE.DodecahedronGeometry(0.11, 0);
        rawEar.scale(0.88, 2.25, 0.84);
        rawEar.translate(0, earLen * 0.42, 0);
        const ear = this._paintPartColor(rawEar, 0xdda224, 0xffe46b, 0, earLen);
        ear.rotateX(earTilt);
        ear.rotateY(yaw);
        ear.translate(tx + ex, ey - 0.02, tz + ez);
        parts.push(ear);

        // 4. Crisp short blade accent flanking the base of the tuft for fullness
        if (b % 2 === 0) {
          const leafH = 0.4;
          const rawLeaf = new THREE.BoxGeometry(0.068, leafH, 0.024);
          rawLeaf.translate(0, leafH * 0.5, 0);
          const leaf = this._paintPartColor(rawLeaf, 0x7e9432, 0xcab040, 0, leafH);
          leaf.rotateX(0.58);
          leaf.rotateY(yaw + 0.55);
          leaf.translate(tx, 0.02, tz);
          parts.push(leaf);
        }
      }
    }
    return this._mergeColoredGeometries(parts);
  }

  _buildHighlightCursor() {
    // Supports up to 9 preview cells (3x3 upgraded tool)
    this.cursorGroup = new THREE.Group();
    this.cursorCells = [];
    const planeGeom = new THREE.PlaneGeometry(TILE_SIZE - 0.08, TILE_SIZE - 0.08);
    planeGeom.rotateX(-Math.PI / 2);

    const edgesGeom = new THREE.EdgesGeometry(new THREE.BoxGeometry(TILE_SIZE - 0.06, 0.16, TILE_SIZE - 0.06));

    for (let i = 0; i < 9; i++) {
      const cell = new THREE.Group();
      const fillMat = new THREE.MeshBasicMaterial({
        color: 0x5df2a8,
        transparent: true,
        opacity: 0.24,
        depthWrite: false,
      });
      const fill = new THREE.Mesh(planeGeom, fillMat);
      fill.position.y = 0.08;
      cell.add(fill);

      const lineMat = new THREE.LineBasicMaterial({
        color: 0x8cffc4,
        transparent: true,
        opacity: 0.95,
      });
      const wire = new THREE.LineSegments(edgesGeom, lineMat);
      wire.position.y = 0.14;
      cell.add(wire);

      cell.visible = false;
      this.cursorGroup.add(cell);
      this.cursorCells.push({ group: cell, fillMat, lineMat });
    }

    // Radius-5 protection zone preview (translucent fill disc + bright border ring) when placing/hovering scarecrows
    const ringR = SCARECROW_PROTECT_RADIUS * TILE_SIZE;
    this.scarecrowPreviewGroup = new THREE.Group();
    const scRingGeom = new THREE.RingGeometry(ringR - 0.28, ringR, 48);
    scRingGeom.rotateX(-Math.PI / 2);
    this.scarecrowPreviewRing = new THREE.Mesh(
      scRingGeom,
      new THREE.MeshBasicMaterial({
        color: 0xffdf6b,
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    const scDiscGeom = new THREE.CircleGeometry(ringR - 0.28, 48);
    scDiscGeom.rotateX(-Math.PI / 2);
    this.scarecrowPreviewDisc = new THREE.Mesh(
      scDiscGeom,
      new THREE.MeshBasicMaterial({
        color: 0xffdf6b,
        transparent: true,
        opacity: 0.11,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.scarecrowPreviewGroup.add(this.scarecrowPreviewDisc, this.scarecrowPreviewRing);
    this.scarecrowPreviewGroup.visible = false;
    this.cursorGroup.add(this.scarecrowPreviewGroup);

    // Pool of existing-scarecrow coverage rings shown ONLY while holding the scarecrow item
    this.existingScarecrowRings = [];
    const exRingGeom = new THREE.RingGeometry(ringR - 0.2, ringR, 40);
    exRingGeom.rotateX(-Math.PI / 2);
    const exRingMat = new THREE.MeshBasicMaterial({
      color: 0x8cf0ff,
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    for (let i = 0; i < 16; i++) {
      const m = new THREE.Mesh(exRingGeom, exRingMat);
      m.visible = false;
      this.cursorGroup.add(m);
      this.existingScarecrowRings.push(m);
    }

    this._isChunkVisible = null;
    this.worldRoot.add(this.cursorGroup);
  }

  setChunkVisibilityFilter(fn) {
    this._isChunkVisible = typeof fn === 'function' ? fn : null;
    this.rebuildVisuals();
  }

  /**
   * Regen / Building priority cleanup: removes any player tiles overlapping (wx, wz, radius)
   * and refunds recoverable items back to the player's inventory.
   */
  clearTilesInArea(wx, wz, radius, inventory = null) {
    const rSq = radius * radius;
    let clearedCount = 0;
    const refunded = {};
    const addRefund = (itemId, qty = 1) => {
      if (!itemId || !inventory) return;
      inventory[itemId] = (inventory[itemId] || 0) + qty;
      refunded[itemId] = (refunded[itemId] || 0) + qty;
    };

    const directRefundObjs = new Set([
      'shipping_bin',
      'fish_trap',
      'fence',
      'street_lamp',
      'warp_obelisk',
      'wood_bench',
      'flower_planter',
      'stone_well',
      'wooden_arch',
      'scarecrow',
    ]);

    for (const [k, t] of [...this.tiles.entries()]) {
      const [tx, tz] = k.split(',').map(Number);
      const [cx, cz] = tileToWorldCenter(tx, tz);
      const dx = cx - wx;
      const dz = cz - wz;
      if (dx * dx + dz * dz > rSq) continue;

      if (t.floor === 'stone_path') addRefund('stone_path', 1);
      else if (t.floor === 'wooden_pier') addRefund('wooden_pier', 1);

      if (t.obj) {
        if (directRefundObjs.has(t.obj)) addRefund(t.obj, 1);
        else if (t.obj === 'wheat') addRefund(t.stage >= 2 ? 'wheat' : 'wheat_seed', 1);
        else if (t.obj === 'pumpkin') addRefund('pumpkin_seed', 1);
        else if (t.obj === 'pumpkin_fruit') addRefund('pumpkin', 1);
        else if (t.obj === 'apple_tree') addRefund('apple_sapling', 1);
      }

      this.tiles.delete(k);
      clearedCount++;
    }

    if (clearedCount > 0) {
      this.rebuildVisuals();
    }
    return { clearedCount, refunded };
  }

  seedStarterTiles() {
    // Place 1 starter Shipping Bin beside the farm clearing (no forced stone_path floor!)
    const binTile = worldToTile(-11, -3);
    this.tiles.set(tileKey(binTile[0], binTile[1]), {
      floor: null,
      obj: 'shipping_bin',
      stage: 0,
      watered: false,
      meta: { hadStonePath: false },
    });
    // Small welcoming stone path strip in front of home cottage
    for (let tz = -4; tz <= -1; tz++) {
      const k = tileKey(-7, tz);
      if (!this.tiles.has(k)) {
        this.tiles.set(k, { floor: 'stone_path', obj: null, stage: 0, watered: false });
      }
    }
    // 4 pre-tilled demo farmland tiles (2 with ripe wheat ready to harvest, 2 empty to plant!)
    const demoFarm = [
      [-6, 3, 'wheat', 2],
      [-5, 3, 'wheat', 2],
      [-6, 4, null, 0],
      [-5, 4, null, 0],
    ];
    for (const [tx, tz, obj, stage] of demoFarm) {
      this.tiles.set(tileKey(tx, tz), {
        floor: 'tilled_soil',
        obj,
        stage,
        watered: false,
        meta: obj === 'wheat' ? { lastCrop: 'wheat' } : null,
      });
    }
    // Demo Pumpkin Patch (vine on [-3,3] + ripe adjacent pumpkin fruit on [-2,3] + empty tilled [-3,4])
    this.tiles.set(tileKey(-3, 3), {
      floor: 'tilled_soil',
      obj: 'pumpkin',
      stage: 2,
      watered: false,
      meta: { fruitKey: tileKey(-2, 3), lastCrop: 'pumpkin' },
    });
    this.tiles.set(tileKey(-2, 3), {
      floor: 'tilled_soil',
      obj: 'pumpkin_fruit',
      stage: 2,
      watered: false,
      meta: { parentKey: tileKey(-3, 3) },
    });
    this.tiles.set(tileKey(-3, 4), {
      floor: 'tilled_soil',
      obj: null,
      stage: 0,
      watered: false,
    });
    // Demo Fruiting Apple Tree with clear 3x3 orchard spacing
    this.tiles.set(tileKey(0, 3), {
      floor: null,
      obj: 'apple_tree',
      stage: 3,
      watered: false,
    });
    this.rebuildVisuals();
  }

  loadState(savedTiles) {
    this.tiles.clear();
    if (savedTiles && typeof savedTiles === 'object') {
      for (const [k, v] of Object.entries(savedTiles)) {
        if (v && (v.floor || v.obj)) {
          const baseMeta =
            v.meta && typeof v.meta === 'object'
              ? {
                  ...v.meta,
                  ...(v.meta.catchItems && typeof v.meta.catchItems === 'object'
                    ? { catchItems: { ...v.meta.catchItems } }
                    : {}),
                }
              : null;
          // Auto-migrate existing wheat/pumpkin tiles to remember lastCrop for seamless auto-replanting
          let migratedMeta = baseMeta;
          if ((v.obj === 'wheat' || v.obj === 'pumpkin') && !migratedMeta?.lastCrop) {
            migratedMeta = { ...(migratedMeta || {}), lastCrop: v.obj };
          }
          this.tiles.set(k, {
            floor: v.floor || null,
            obj: v.obj || null,
            stage: Number(v.stage || 0),
            watered: Boolean(v.watered),
            meta: migratedMeta,
          });
        }
      }
    } else {
      this.seedStarterTiles();
      return;
    }
    this.rebuildVisuals();
  }

  serialize() {
    const out = {};
    for (const [k, v] of this.tiles.entries()) {
      if (v.floor || v.obj) {
        const entry = { floor: v.floor, obj: v.obj, stage: v.stage || 0 };
        if (v.meta && Object.keys(v.meta).length > 0) entry.meta = v.meta;
        out[k] = entry;
      }
    }
    return out;
  }

  getTile(tx, tz) {
    return this.tiles.get(tileKey(tx, tz)) || null;
  }

  getTileAtWorld(x, z) {
    const [tx, tz] = worldToTile(x, z);
    return this.getTile(tx, tz);
  }

  isOnStonePath(x, z) {
    const t = this.getTileAtWorld(x, z);
    return Boolean(t && t.floor === 'stone_path');
  }

  /**
   * Used by TerrainEngine.getHeight(x, z) so the player walks smoothly across placed wooden piers!
   */
  getPierDeckHeight(x, z) {
    const [tx, tz] = worldToTile(x, z);
    const t = this.getTile(tx, tz);
    if (t && t.floor === 'wooden_pier') {
      return PIER_DECK_Y + 0.1;
    }
    return -Infinity;
  }

  isMaskedByPlayer(wx, wz) {
    const [tx, tz] = worldToTile(wx, wz);
    for (let ox = -1; ox <= 1; ox++) {
      for (let oz = -1; oz <= 1; oz++) {
        if (this.tiles.has(tileKey(tx + ox, tz + oz))) return true;
      }
    }
    return false;
  }

  getShippingBinColliders() {
    const list = [];
    for (const [k, t] of this.tiles.entries()) {
      if (t.obj !== 'shipping_bin') continue;
      const [tx, tz] = k.split(',').map(Number);
      const [wx, wz] = tileToWorldCenter(tx, tz);
      list.push({ type: 'box', x: wx, z: wz, halfW: 0.92, halfD: 0.74, yaw: 0 });
    }
    return list;
  }

  getTreeColliders() {
    const list = [];
    for (const [k, t] of this.tiles.entries()) {
      if (t.obj !== 'apple_tree' || t.stage < 2) continue;
      const [tx, tz] = k.split(',').map(Number);
      const [wx, wz] = tileToWorldCenter(tx, tz);
      list.push({ type: 'circle', x: wx, z: wz, radius: 0.42 });
    }
    return list;
  }

  getInfraColliders() {
    const list = [];
    for (const [k, t] of this.tiles.entries()) {
      const [tx, tz] = k.split(',').map(Number);
      const [wx, wz] = tileToWorldCenter(tx, tz);
      if (t.obj === 'warp_obelisk') {
        list.push({ type: 'circle', x: wx, z: wz, radius: 0.68 });
      } else if (t.obj === 'street_lamp') {
        list.push({ type: 'circle', x: wx, z: wz, radius: 0.28 });
      } else if (t.obj === 'stone_well') {
        list.push({ type: 'circle', x: wx, z: wz, radius: 0.76 });
      }
      // NOTE: 'fence' and 'wooden_arch' (plus wood_bench / flower_planter / scarecrow)
      // intentionally omit physical colliders so players & Miyo glide through freely.
      // Wildlife treats 'fence' tiles and 'scarecrow' radius as hard barriers!
    }
    return list;
  }

  /**
   * Returns true if tile (tx, tz) has a wooden fence.
   */
  isFenceTile(tx, tz) {
    return this.getTile(tx, tz)?.obj === 'fence';
  }

  isFenceAtWorld(wx, wz) {
    const [tx, tz] = worldToTile(wx, wz);
    return this.isFenceTile(tx, tz);
  }

  /**
   * Checks whether a segment between two world points crosses a fence tile (wildlife barrier).
   */
  findFenceOnSegment(x1, z1, x2, z2) {
    const dist = Math.hypot(x2 - x1, z2 - z1);
    const steps = Math.max(2, Math.ceil(dist / 0.8));
    for (let i = 1; i <= steps; i++) {
      const u = i / steps;
      const wx = x1 + (x2 - x1) * u;
      const wz = z1 + (z2 - z1) * u;
      const [tx, tz] = worldToTile(wx, wz);
      if (this.isFenceTile(tx, tz)) {
        const [cx, cz] = tileToWorldCenter(tx, tz);
        return { tx, tz, wx: cx, wz: cz };
      }
    }
    return null;
  }

  /**
   * Returns nearest scarecrow within `SCARECROW_PROTECT_RADIUS` tiles (default 5 tiles = 12.5u).
   */
  findProtectingScarecrow(tx, tz, maxRadiusTiles = SCARECROW_PROTECT_RADIUS) {
    let best = null;
    let bestDist = Infinity;
    for (const [k, t] of this.tiles.entries()) {
      if (t.obj !== 'scarecrow') continue;
      const [sx, sz] = k.split(',').map(Number);
      const d = Math.hypot(sx - tx, sz - tz);
      if (d <= maxRadiusTiles && d < bestDist) {
        bestDist = d;
        const [wx, wz] = tileToWorldCenter(sx, sz);
        best = { tx: sx, tz: sz, wx, wz, distTiles: d };
      }
    }
    return best;
  }

  _isInsideClosedFenceEnclosure(tx, tz, maxSpan = 16, maxVisited = 420) {
    if (this.isFenceTile(tx, tz)) return true;
    const minX = tx - maxSpan;
    const maxX = tx + maxSpan;
    const minZ = tz - maxSpan;
    const maxZ = tz + maxSpan;
    const visited = new Set([tileKey(tx, tz)]);
    const queue = [[tx, tz]];
    let head = 0;
    while (head < queue.length) {
      if (visited.size > maxVisited) return false;
      const [cx, cz] = queue[head++];
      if (cx <= minX || cx >= maxX || cz <= minZ || cz >= maxZ) return false;
      for (const [dx, dz] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const nx = cx + dx;
        const nz = cz + dz;
        const nk = tileKey(nx, nz);
        if (visited.has(nk)) continue;
        if (this.isFenceTile(nx, nz)) continue;
        visited.add(nk);
        queue.push([nx, nz]);
      }
    }
    return true;
  }

  /**
   * Determines if a crop tile `(tx, tz)` is protected from dusk/night wildlife raids:
   *  1) Within `SCARECROW_PROTECT_RADIUS` (5) tiles of a `scarecrow`, OR
   *  2) Inside a truly closed `fence` enclosure (BFS cannot escape without crossing fences).
   */
  isCropProtectedFromWildlife(tx, tz) {
    const sc = this.findProtectingScarecrow(tx, tz, SCARECROW_PROTECT_RADIUS);
    if (sc) {
      return { protected: true, reason: 'scarecrow', label: '허수아비', defender: sc };
    }
    if (this._isInsideClosedFenceEnclosure(tx, tz)) {
      return { protected: true, reason: 'fence_enclosure', label: '울타리', defender: null };
    }
    return { protected: false, reason: 'unprotected', label: null, defender: null };
  }

  /**
   * Lists raidable crop tiles (wheat, pumpkin_fruit, pumpkin vines) inside owned parcels.
   * Perennial apple trees are intentionally excluded so wildlife only nibble low field crops.
   */
  getWildlifeCandidateCrops(includeUnripe = true) {
    const out = [];
    for (const [k, t] of this.tiles.entries()) {
      const isWheat = t.obj === 'wheat' && (includeUnripe ? t.stage >= 1 : t.stage >= 2);
      const isPumpkinFruit = t.obj === 'pumpkin_fruit';
      const isPumpkinVine = includeUnripe && t.obj === 'pumpkin' && t.stage >= 1;
      if (!isWheat && !isPumpkinFruit && !isPumpkinVine) continue;
      const [tx, tz] = k.split(',').map(Number);
      const [wx, wz] = tileToWorldCenter(tx, tz);
      if (this.parcelSystem && !this.parcelSystem.isWorldPosOwned(wx, wz)) continue;
      out.push({
        key: k,
        tx,
        tz,
        wx,
        wz,
        obj: t.obj,
        stage: t.stage || 0,
        ripe: (t.obj === 'wheat' && t.stage >= 2) || t.obj === 'pumpkin_fruit',
        protection: this.isCropProtectedFromWildlife(tx, tz),
      });
    }
    return out;
  }

  /**
   * Applies a gentle non-destructive wildlife nibble to an UNPROTECTED crop tile.
   * Never damages protected tiles; downgrades wheat stage -1 or removes 1 pumpkin_fruit.
   */
  applyWildlifeRaidToTile(tx, tz) {
    const t = this.getTile(tx, tz);
    if (!t) return { ok: false, reason: 'empty' };
    const prot = this.isCropProtectedFromWildlife(tx, tz);
    if (prot.protected) return { ok: false, reason: 'protected', protection: prot };

    if (t.obj === 'pumpkin_fruit') {
      t.obj = null;
      t.stage = 0;
      t.meta = null;
      this.rebuildVisuals();
      return { ok: true, itemId: 'pumpkin_fruit', action: 'stolen', label: '호박 열매' };
    }
    if (t.obj === 'wheat' && t.stage >= 1) {
      t.stage = Math.max(0, t.stage - 1);
      this.rebuildVisuals();
      return { ok: true, itemId: 'wheat', action: 'downgraded', label: '밀' };
    }
    if (t.obj === 'pumpkin' && t.stage >= 1) {
      t.stage = Math.max(0, t.stage - 1);
      this.rebuildVisuals();
      return { ok: true, itemId: 'pumpkin', action: 'downgraded', label: '호박 덩굴' };
    }
    return { ok: false, reason: 'not_raidable' };
  }

  _isObeliskArrivalTileSafe(ntx, ntz, collision = null, maxSlope = 22) {
    const [wx, wz] = tileToWorldCenter(ntx, ntz);
    const tile = this.getTile(ntx, ntz);
    if (
      tile &&
      (tile.obj === 'fence' ||
        tile.obj === 'shipping_bin' ||
        tile.obj === 'warp_obelisk' ||
        tile.obj === 'street_lamp' ||
        (tile.obj === 'apple_tree' && tile.stage >= 2))
    ) {
      return false;
    }
    const isPier = Boolean(tile && tile.floor === 'wooden_pier');
    if (!isPier) {
      const wInfo = this.terrain.getWaterInfo(wx, wz);
      if (wInfo.submerged || wInfo.groundY < -0.22) return false;
      const slope = this.terrain.getSlopeDeg(wx, wz);
      if (slope > maxSlope) return false;
    }
    if (collision && collision.isPositionBlocked(wx, wz, 0.65)) return false;
    return true;
  }

  findSafeWarpPosition(tx, tz, collision = null) {
    // Ordered candidates: immediate south, cardinals, diagonals, then ring 2.
    const ring1 = [
      [0, 1],
      [1, 0],
      [-1, 0],
      [0, -1],
      [1, 1],
      [-1, 1],
      [1, -1],
      [-1, -1],
    ];
    const ring2 = [];
    for (let dx = -2; dx <= 2; dx++) {
      for (let dz = -2; dz <= 2; dz++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) === 2) ring2.push([dx, dz]);
      }
    }
    // Pass 1: strict gentle slope (<=20°)
    for (const [dx, dz] of [...ring1, ...ring2]) {
      if (this._isObeliskArrivalTileSafe(tx + dx, tz + dz, collision, 20)) {
        const [wx, wz] = tileToWorldCenter(tx + dx, tz + dz);
        return { warpX: wx, warpZ: wz, safe: true };
      }
    }
    // Pass 2: allow steeper walkable hillside (<=34°)
    for (const [dx, dz] of [...ring1, ...ring2]) {
      if (this._isObeliskArrivalTileSafe(tx + dx, tz + dz, collision, 34)) {
        const [wx, wz] = tileToWorldCenter(tx + dx, tz + dz);
        return { warpX: wx, warpZ: wz, safe: true };
      }
    }
    // Fallback: closest non-obelisk cardinal tile
    const [fx, fz] = tileToWorldCenter(tx, tz + 1);
    return { warpX: fx, warpZ: fz, safe: false };
  }

  getWarpObelisks(collision = null) {
    const list = [];
    for (const [k, t] of this.tiles.entries()) {
      if (t.obj !== 'warp_obelisk') continue;
      const [tx, tz] = k.split(',').map(Number);
      const [wx, wz] = tileToWorldCenter(tx, tz);
      const y = this.terrain.getGroundHeight(wx, wz);
      const label =
        t.meta && typeof t.meta.name === 'string' && t.meta.name.trim()
          ? t.meta.name.trim()
          : `워프 비석 (${Math.round(wx)}, ${Math.round(wz)})`;
      const arrival = this.findSafeWarpPosition(tx, tz, collision);
      list.push({
        key: k,
        tx,
        tz,
        wx,
        wz,
        y,
        warpX: arrival.warpX,
        warpZ: arrival.warpZ,
        warpSafe: arrival.safe,
        name: label,
      });
    }
    list.sort((a, b) => a.name.localeCompare(b.name, 'ko'));
    return list;
  }

  _nextObeliskName() {
    let maxNum = 0;
    for (const t of this.tiles.values()) {
      if (t.obj !== 'warp_obelisk') continue;
      const m = /#(\d+)/.exec(t.meta?.name || '');
      if (m) maxNum = Math.max(maxNum, Number(m[1]));
    }
    const existingCount = this.getWarpObelisks().length;
    return `워프 비석 #${Math.max(maxNum, existingCount) + 1}`;
  }

  setNightGlow(nightFactor) {
    const nf = Math.max(0, Math.min(1, Number(nightFactor) || 0));
    this._nightFactor = nf;
    const glow = Math.max(0, (nf - 0.14) / 0.86);
    if (this.lampGlassMat) {
      this.lampGlassMat.emissiveIntensity = 0.12 + glow * 1.65;
    }
    if (this.lampHaloMat) {
      this.lampHaloMat.opacity = glow * 0.09;
    }
    if (this.lampHaloInst) {
      this.lampHaloInst.visible = glow > 0.02 && this.lampHaloInst.count > 0;
    }
  }

  updateLights(playerPos) {
    if (!this._lampPointLights || this._lampPointLights.length === 0) return;
    const glow = Math.max(0, (this._nightFactor - 0.14) / 0.86);
    if (glow <= 0.02 || this._lampPositions.length === 0) {
      for (const pl of this._lampPointLights) {
        pl.visible = false;
        pl.intensity = 0;
      }
      return;
    }
    const sorted = this._lampPositions
      .map((p) => ({
        p,
        distSq: (p.wx - playerPos.x) * (p.wx - playerPos.x) + (p.wz - playerPos.z) * (p.wz - playerPos.z),
      }))
      .sort((a, b) => a.distSq - b.distSq);

    for (let i = 0; i < this._lampPointLights.length; i++) {
      const pl = this._lampPointLights[i];
      const item = sorted[i];
      if (!item || item.distSq > 75 * 75) {
        pl.visible = false;
        pl.intensity = 0;
      } else {
        pl.position.set(item.p.wx, item.p.y + 3.05, item.p.wz);
        pl.intensity = glow * 4.2;
        pl.visible = true;
      }
    }
  }

  _countNearbyAppleTrees(tx, tz) {
    let count = 0;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        if (dx === 0 && dz === 0) continue;
        const n = this.getTile(tx + dx, tz + dz);
        if (n && n.obj === 'apple_tree') count++;
      }
    }
    return count;
  }

  _getEmptyCardinalTilledNeighbors(tx, tz) {
    const out = [];
    for (const [dx, dz] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const n = this.getTile(tx + dx, tz + dz);
      if (n && n.floor === 'tilled_soil' && !n.obj) out.push([tx + dx, tz + dz]);
    }
    return out;
  }

  findNearestShippingBin(pos, maxDist = 3.6) {
    let best = null;
    let bestDist = maxDist;
    for (const [k, t] of this.tiles.entries()) {
      if (t.obj !== 'shipping_bin') continue;
      const [tx, tz] = k.split(',').map(Number);
      const [wx, wz] = tileToWorldCenter(tx, tz);
      const d = Math.hypot(pos.x - wx, pos.z - wz);
      if (d <= bestDist) {
        bestDist = d;
        best = { tx, tz, x: wx, z: wz, dist: d };
      }
    }
    return best;
  }

  findNearestReadyFishTrap(pos, maxDist = 3.8) {
    let best = null;
    let bestDist = maxDist;
    for (const [k, t] of this.tiles.entries()) {
      if (t.obj !== 'fish_trap' || t.stage < 1) continue;
      const [tx, tz] = k.split(',').map(Number);
      const [wx, wz] = tileToWorldCenter(tx, tz);
      const d = Math.hypot(pos.x - wx, pos.z - wz);
      if (d <= bestDist) {
        bestDist = d;
        best = { tx, tz, x: wx, z: wz, dist: d };
      }
    }
    return best;
  }

  collectFishTrap(tx, tz) {
    const t = this.getTile(tx, tz);
    if (!t || t.obj !== 'fish_trap' || t.stage < 1) {
      return { ok: false, catchItems: {} };
    }
    const rawCatch = t.meta?.catchItems;
    const catchItems =
      rawCatch && typeof rawCatch === 'object' && Object.keys(rawCatch).length > 0
        ? { ...rawCatch }
        : { river_fish: 1 };
    t.stage = 0;
    t.meta = null;
    this.rebuildVisuals();
    const [wx, wz] = tileToWorldCenter(tx, tz);
    return { ok: true, catchItems, wx, wz };
  }

  /**
   * Finds the nearest ripe crop or ready fish trap inside `maxRadius` of `centerPos`
   * (used by companion helper NPC Miyo).
   */
  findNearestRipeTileForHelper(centerPos, maxRadius = 16, sortFromPos = null, excludeKeys = null) {
    let best = null;
    let bestDist = Infinity;
    const ref = sortFromPos || centerPos;
    for (const [k, t] of this.tiles.entries()) {
      if (!this._isRipeHarvestable(t)) continue;
      if (excludeKeys && excludeKeys.has(`tile:${k}`)) continue;
      const [tx, tz] = k.split(',').map(Number);
      const [wx, wz] = tileToWorldCenter(tx, tz);
      const dCenter = Math.hypot(wx - centerPos.x, wz - centerPos.z);
      if (dCenter > maxRadius) continue;
      if (!this.parcelSystem?.isWorldPosOwned?.(wx, wz)) continue;
      const dRef = Math.hypot(wx - ref.x, wz - ref.z);
      if (dRef < bestDist) {
        bestDist = dRef;
        best = { tx, tz, x: wx, z: wz, kind: t.obj === 'fish_trap' ? 'fish_trap' : 'crop', obj: t.obj };
      }
    }
    return best;
  }

  /**
   * Maps remembered tile crop IDs (`meta.lastCrop`) to their corresponding seed item IDs.
   */
  getSeedIdForCrop(cropId) {
    if (cropId === 'wheat') return 'wheat_seed';
    if (cropId === 'pumpkin') return 'pumpkin_seed';
    return null;
  }

  /**
   * Finds the nearest empty tilled_soil tile with remembered `meta.lastCrop` whose seed is
   * currently available ABOVE the player's protected `seedReserveQty`.
   */
  findNearestEmptyReplantTileForHelper(
    centerPos,
    maxRadius = 16,
    inventory = null,
    seedReserveQty = 0,
    sortFromPos = null,
    excludeKeys = null
  ) {
    if (!inventory) return null;
    const reserve = Math.max(0, Math.floor(Number(seedReserveQty) || 0));
    let best = null;
    let bestDist = Infinity;
    const ref = sortFromPos || centerPos;
    for (const [k, t] of this.tiles.entries()) {
      if (t.floor !== 'tilled_soil' || t.obj) continue;
      const lastCrop = t.meta?.lastCrop;
      const seedId = this.getSeedIdForCrop(lastCrop);
      if (!seedId) continue;
      if ((inventory[seedId] || 0) <= reserve) continue;
      if (excludeKeys && excludeKeys.has(`tile:${k}`)) continue;
      const [tx, tz] = k.split(',').map(Number);
      const [wx, wz] = tileToWorldCenter(tx, tz);
      const dCenter = Math.hypot(wx - centerPos.x, wz - centerPos.z);
      if (dCenter > maxRadius) continue;
      if (!this.parcelSystem?.isWorldPosOwned?.(wx, wz)) continue;
      const dRef = Math.hypot(wx - ref.x, wz - ref.z);
      if (dRef < bestDist) {
        bestDist = dRef;
        best = { tx, tz, x: wx, z: wz, kind: 'replant', cropId: lastCrop, seedId };
      }
    }
    return best;
  }

  /**
   * Plants a remembered `meta.lastCrop` on an empty tilled_soil tile if seeds > `seedReserveQty`.
   */
  replantRememberedTileForHelper(tx, tz, inventory, seedReserveQty = 0) {
    const t = this.getTile(tx, tz);
    if (!t || t.floor !== 'tilled_soil' || t.obj) return { ok: false };
    const cropId = t.meta?.lastCrop;
    const seedId = this.getSeedIdForCrop(cropId);
    if (!seedId || !inventory) return { ok: false };
    const reserve = Math.max(0, Math.floor(Number(seedReserveQty) || 0));
    if ((inventory[seedId] || 0) <= reserve) return { ok: false, reason: 'reserve' };

    inventory[seedId] -= 1;
    t.obj = cropId;
    t.stage = 0;
    t.meta = { lastCrop: cropId };
    this.rebuildVisuals();
    const [wx, wz] = tileToWorldCenter(tx, tz);
    return { ok: true, kind: 'replant', cropId, seedId, wx, wz };
  }

  /**
   * Harvests a single ripe crop or collects a ready fish trap for helper Miyo.
   * Always remembers `meta.lastCrop = 'wheat'` on wheat plots so Miyo auto-replants once seeds arrive!
   * Respects `seedReserveQty` so the player's manual seed reserve is never stolen.
   */
  harvestTileForHelper(tx, tz, inventory, canReplant = false, seedReserveQty = 0) {
    const t = this.getTile(tx, tz);
    if (!t || !this._isRipeHarvestable(t)) return { ok: false };
    const [wx, wz] = tileToWorldCenter(tx, tz);
    const reserve = Math.max(0, Math.floor(Number(seedReserveQty) || 0));

    if (t.obj === 'fish_trap' && t.stage >= 1) {
      const rawCatch = t.meta?.catchItems;
      const catchItems =
        rawCatch && typeof rawCatch === 'object' && Object.keys(rawCatch).length > 0
          ? { ...rawCatch }
          : { river_fish: 1 };
      t.stage = 0;
      t.meta = null;
      this.rebuildVisuals();
      const events = [];
      for (const [fishId, qty] of Object.entries(catchItems)) {
        if (qty > 0) events.push({ itemId: fishId, count: qty, isFish: true });
      }
      return { ok: true, kind: 'fish_trap', wx, wz, events, replanted: false };
    }

    const { extra } = this._rollCropBonus(wx, wz);

    if (t.obj === 'wheat' && t.stage >= 2) {
      const qty = 2 + extra;
      let replanted = false;
      if (canReplant && inventory && (inventory.wheat_seed || 0) > reserve) {
        inventory.wheat_seed -= 1;
        t.obj = 'wheat';
        t.stage = 0;
        t.meta = { lastCrop: 'wheat' };
        replanted = true;
      } else {
        t.obj = null;
        t.stage = 0;
        t.meta = { lastCrop: 'wheat' };
      }
      this.rebuildVisuals();
      return {
        ok: true,
        kind: 'crop',
        wx,
        wz,
        events: [{ itemId: 'wheat', count: qty, bonus: extra > 0 }],
        bonusCount: extra,
        replanted,
        replantedSeed: replanted ? 'wheat_seed' : null,
      };
    }

    if (t.obj === 'pumpkin_fruit') {
      const qty = 1 + extra;
      const keepCrop = t.meta?.lastCrop || null;
      t.obj = null;
      t.stage = 0;
      t.meta = keepCrop ? { lastCrop: keepCrop } : null;
      this.rebuildVisuals();
      return {
        ok: true,
        kind: 'crop',
        wx,
        wz,
        events: [{ itemId: 'pumpkin', count: qty, bonus: extra > 0 }],
        bonusCount: extra,
        replanted: false,
      };
    }

    if (t.obj === 'apple_tree' && t.stage >= 3) {
      const spaced = this._countNearbyAppleTrees(tx, tz) === 0;
      const qty = (spaced ? 3 : 1) + extra;
      t.stage = 2;
      this.rebuildVisuals();
      return {
        ok: true,
        kind: 'crop',
        wx,
        wz,
        events: [{ itemId: 'apple', count: qty, bonus: extra > 0 }],
        bonusCount: extra,
        replanted: false,
      };
    }

    return { ok: false };
  }

  _rollFishTrapCatch(tx, tz, day = 1) {
    const [wx, wz] = tileToWorldCenter(tx, tz);
    const bonus = this.parcelSystem?.getBiomeBonusAt?.(wx, wz);
    const vBonus = this.villageBonusProvider ? this.villageBonusProvider() : null;
    const evEffects = getEventEffects(day);
    const troutThreshold = Math.min(
      85,
      Math.round(
        ((bonus?.troutTrapChance ?? 0.15) +
          (vBonus?.troutBonusChance || 0) +
          (evEffects?.troutChanceAdd || 0)) *
          100
      )
    );
    const h = Math.abs(tx * 17 + tz * 31 + day * 13) % 100;
    if (h < troutThreshold) return { silver_trout: 1 };
    if (h < Math.max(45, troutThreshold + 25)) return { river_fish: 2 };
    return { river_fish: 1 };
  }

  /**
   * Returns a direct fishing spot if the player stands on a wooden_pier tile bordering water.
   */
  findPierFishingSpot(playerPos, playerYaw = 0) {
    const [ptx, ptz] = worldToTile(playerPos.x, playerPos.z);
    // Prefer exact standing tile, fallback to slight edge tolerance
    let pierTile = null;
    const exact = this.getTile(ptx, ptz);
    if (exact && exact.floor === 'wooden_pier') {
      pierTile = [ptx, ptz];
    } else {
      let bestDist = 1.65;
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          const n = this.getTile(ptx + dx, ptz + dz);
          if (!n || n.floor !== 'wooden_pier') continue;
          const [wx, wz] = tileToWorldCenter(ptx + dx, ptz + dz);
          const d = Math.hypot(playerPos.x - wx, playerPos.z - wz);
          if (d <= bestDist) {
            bestDist = d;
            pierTile = [ptx + dx, ptz + dz];
          }
        }
      }
    }
    if (!pierTile) return null;

    const [tx, tz] = pierTile;
    const [wx, wz] = tileToWorldCenter(tx, tz);
    const fx = Math.sin(playerYaw);
    const fz = Math.cos(playerYaw);

    let bestSpot = null;
    let bestScore = -Infinity;
    for (const [dx, dz] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const ntx = tx + dx;
      const ntz = tz + dz;
      const n = this.getTile(ntx, ntz);
      if (n && n.floor === 'wooden_pier') continue;
      const [nwx, nwz] = tileToWorldCenter(ntx, ntz);
      const wInfo = this.terrain.getWaterInfo(nwx, nwz);
      if (!wInfo.hasWater || wInfo.groundY > wInfo.waterLevel + 0.16) continue;

      // Cast slightly further into the water tile for clear visual feedback
      const waterX = wx + dx * (TILE_SIZE * 1.35);
      const waterZ = wz + dz * (TILE_SIZE * 1.35);
      const castInfo = this.terrain.getWaterInfo(waterX, waterZ);
      const finalX = castInfo.hasWater ? waterX : nwx;
      const finalZ = castInfo.hasWater ? waterZ : nwz;
      const finalY = castInfo.hasWater ? castInfo.waterLevel : wInfo.waterLevel;

      const dot = dx * fx + dz * fz;
      if (dot > bestScore) {
        bestScore = dot;
        const biomeBonus = this.parcelSystem?.getBiomeBonusAt?.(finalX, finalZ);
        bestSpot = {
          tx,
          tz,
          wx,
          wz,
          anchorX: playerPos.x,
          anchorZ: playerPos.z,
          waterX: finalX,
          waterZ: finalZ,
          waterY: finalY,
          dirX: dx,
          dirZ: dz,
          biomeId: biomeBonus?.id || 'hub_river',
          biomeName: biomeBonus?.name || '강변 평지',
          troutFishChance:
            (biomeBonus?.troutFishChance ?? 0.15) +
            ((this.villageBonusProvider ? this.villageBonusProvider()?.troutBonusChance : 0) || 0),
          troutPerfectChance: Math.min(
            0.95,
            (biomeBonus?.troutPerfectChance ?? 0.55) +
              ((this.villageBonusProvider ? this.villageBonusProvider()?.troutBonusChance : 0) || 0)
          ),
        };
      }
    }

    return bestSpot;
  }

  _isBlockingHubStructure(wx, wz) {
    const hub = this.macro?.pois?.[0];
    if (!hub) return false;
    for (const lm of hub.landmarks || []) {
      if (Math.hypot(wx - lm.x, wz - lm.z) < 5.6) return true;
    }
    if (this.macro.bedSpot && Math.hypot(wx - this.macro.bedSpot.x, wz - this.macro.bedSpot.z) < 2.6) {
      return true;
    }
    return false;
  }

  _hasAdjacentPier(tx, tz) {
    const dirs = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    for (const [dx, dz] of dirs) {
      const n = this.getTile(tx + dx, tz + dz);
      if (n && n.floor === 'wooden_pier') return true;
    }
    return false;
  }

  _isWaterOrShoreForPier(tx, tz) {
    const [wx, wz] = tileToWorldCenter(tx, tz);
    const wInfo = this.terrain.getWaterInfo(wx, wz);
    if (wInfo.hasWater || wInfo.groundY <= 0.85) return true;
    if (this._hasAdjacentPier(tx, tz) && wInfo.groundY <= 1.55) return true;
    // Check 4 neighbors for water edge so shore anchor tile can always connect!
    for (const [dx, dz] of [
      [TILE_SIZE, 0],
      [-TILE_SIZE, 0],
      [0, TILE_SIZE],
      [0, -TILE_SIZE],
    ]) {
      const nw = this.terrain.getWaterInfo(wx + dx, wz + dz);
      if (nw.hasWater && wInfo.groundY <= 1.4) return true;
    }
    return false;
  }

  /**
   * Evaluates whether `slotId` can act on tile `(tx, tz)`.
   * Returns { valid, mode: 'valid'|'interact'|'invalid', reason }
   */
  evaluateTileAction(tx, tz, slotId, inventory) {
    const [wx, wz] = tileToWorldCenter(tx, tz);
    if (!this.parcelSystem.isWorldPosOwned(wx, wz)) {
      return { valid: false, mode: 'invalid', reason: '미소유 영토 구획입니다 (세라에게 소유권 구매)' };
    }

    const existing = this.getTile(tx, tz);
    const wInfo = this.terrain.getWaterInfo(wx, wz);
    const slope = this.terrain.getSlopeDeg(wx, wz);
    const blockedHub = this._isBlockingHubStructure(wx, wz);

    if (slotId === 'hoe') {
      if (blockedHub) return { valid: false, mode: 'invalid', reason: '건물 주변은 개간할 수 없습니다' };
      if (wInfo.submerged || wInfo.groundY < -0.25) {
        return { valid: false, mode: 'invalid', reason: '물 위는 괭이로 개간할 수 없습니다' };
      }
      if (slope > WORLD_CONFIG.MAX_TILE_SLOPE_DEG) {
        return { valid: false, mode: 'invalid', reason: `경사 ${slope.toFixed(0)}° (15° 이하 평지만 개간 가능)` };
      }
      if (existing && (existing.floor === 'stone_path' || existing.floor === 'wooden_pier')) {
        return {
          valid: false,
          mode: 'invalid',
          reason: '포장된 타일 위는 개간 불가 — 먼저 1×1 낫으로 회수하세요',
        };
      }
      if (existing && (existing.floor === 'tilled_soil' || existing.obj)) {
        return { valid: false, mode: 'invalid', reason: '이미 개간되었거나 설치물이 있습니다' };
      }
      return { valid: true, mode: 'valid', reason: '경작지 개간' };
    }

    if (slotId === 'scythe') {
      if (!existing) return { valid: false, mode: 'invalid', reason: '수확하거나 철거할 타일이 없습니다' };
      if (existing.obj === 'wheat' && existing.stage >= 2) {
        return { valid: true, mode: 'interact', reason: '황금 밀 수확!' };
      }
      if (existing.obj === 'pumpkin_fruit') {
        return { valid: true, mode: 'interact', reason: '달콤 호박 수확!' };
      }
      if (existing.obj === 'apple_tree' && existing.stage >= 3) {
        const spaced = this._countNearbyAppleTrees(tx, tz) === 0;
        return {
          valid: true,
          mode: 'interact',
          reason: spaced ? '빨간 사과 수확! (3×3 간격 확보 · 3개)' : '빨간 사과 수확! (간격 좁음 · 1개)',
        };
      }
      if (existing.obj === 'pumpkin') {
        return { valid: true, mode: 'interact', reason: '호박 덩굴 제거 (씨앗 회수)' };
      }
      if (existing.obj === 'apple_tree') {
        return { valid: true, mode: 'interact', reason: '사과나무 정리 (묘목 회수)' };
      }
      if (existing.obj === 'fish_trap') {
        return existing.stage >= 1
          ? { valid: true, mode: 'interact', reason: '통발 어획물 수거!' }
          : { valid: true, mode: 'interact', reason: '통발 회수 (인벤토리 반환)' };
      }
      if (existing.obj === 'fence') {
        return { valid: true, mode: 'interact', reason: '울타리 철거 (인벤토리 반환)' };
      }
      if (existing.obj === 'street_lamp') {
        return { valid: true, mode: 'interact', reason: '가로등 철거 (인벤토리 반환)' };
      }
      if (existing.obj === 'warp_obelisk') {
        return { valid: true, mode: 'interact', reason: '워프 비석 회수 (인벤토리 반환)' };
      }
      if (existing.obj === 'wood_bench') {
        return { valid: true, mode: 'interact', reason: '목재 벤치 회수 (인벤토리 반환)' };
      }
      if (existing.obj === 'flower_planter') {
        return { valid: true, mode: 'interact', reason: '꽃 화단 박스 회수 (인벤토리 반환)' };
      }
      if (existing.obj === 'stone_well') {
        return { valid: true, mode: 'interact', reason: '마을 석재 우물 회수 (인벤토리 반환)' };
      }
      if (existing.obj === 'wooden_arch') {
        return { valid: true, mode: 'interact', reason: '정원 목재 아치 회수 (인벤토리 반환)' };
      }
      if (existing.obj === 'scarecrow') {
        return { valid: true, mode: 'interact', reason: '허수아비 회수 (인벤토리 반환)' };
      }
      return { valid: true, mode: 'interact', reason: '타일/작물 철거' };
    }

    if (slotId === 'pickaxe') {
      return { valid: true, mode: 'interact', reason: '근처 광석/바위 채광' };
    }

    if (slotId === 'wheat_seed') {
      if ((inventory?.wheat_seed || 0) <= 0) {
        return { valid: false, mode: 'invalid', reason: '밀 씨앗이 부족합니다 (하나 상점 구매)' };
      }
      if (!existing || existing.floor !== 'tilled_soil') {
        return { valid: false, mode: 'invalid', reason: '먼저 괭이[1]로 경작지를 개간하세요' };
      }
      if (existing.obj) {
        return { valid: false, mode: 'invalid', reason: '이미 작물이 심어져 있습니다' };
      }
      return { valid: true, mode: 'valid', reason: '밀 씨앗 파종' };
    }

    if (slotId === 'pumpkin_seed') {
      if ((inventory?.pumpkin_seed || 0) <= 0) {
        return { valid: false, mode: 'invalid', reason: '호박 씨앗이 부족합니다 (하나 상점 구매)' };
      }
      if (!existing || existing.floor !== 'tilled_soil') {
        return { valid: false, mode: 'invalid', reason: '먼저 괭이[1]로 경작지를 개간하세요' };
      }
      if (existing.obj) {
        return { valid: false, mode: 'invalid', reason: '이미 작물이 심어져 있습니다' };
      }
      const emptyAdj = this._getEmptyCardinalTilledNeighbors(tx, tz).length;
      return {
        valid: true,
        mode: emptyAdj > 0 ? 'valid' : 'warn',
        reason:
          emptyAdj > 0
            ? `호박 파종 (인접 빈 경작지 ${emptyAdj}칸 준비됨)`
            : '호박 파종 (팁: 옆 칸도 괭이로 비워야 열매 생성)',
      };
    }

    if (slotId === 'apple_sapling') {
      if ((inventory?.apple_sapling || 0) <= 0) {
        return { valid: false, mode: 'invalid', reason: '사과 묘목이 부족합니다 (하나 상점 구매)' };
      }
      if (blockedHub) return { valid: false, mode: 'invalid', reason: '건물 주변에는 심을 수 없습니다' };
      if (wInfo.submerged || wInfo.groundY < -0.25) {
        return { valid: false, mode: 'invalid', reason: '물 위에는 나무를 심을 수 없습니다' };
      }
      if (slope > WORLD_CONFIG.MAX_TILE_SLOPE_DEG) {
        return { valid: false, mode: 'invalid', reason: `경사 ${slope.toFixed(0)}° (15° 이하 평지 권장)` };
      }
      if (existing && (existing.obj || existing.floor === 'wooden_pier' || existing.floor === 'stone_path')) {
        return { valid: false, mode: 'invalid', reason: '이미 설치물이나 포장 타일이 있습니다' };
      }
      const nearby = this._countNearbyAppleTrees(tx, tz);
      return {
        valid: true,
        mode: nearby === 0 ? 'valid' : 'warn',
        reason:
          nearby === 0
            ? '사과 묘목 식재 (3×3 간격 확보 · 매일 3개 수확)'
            : `사과 묘목 식재 (주의: 주변 과수 ${nearby}그루 · 1개 수확)`,
      };
    }

    if (slotId === 'stone_path') {
      if ((inventory?.stone_path || 0) <= 0) {
        return { valid: false, mode: 'invalid', reason: '돌길 타일이 부족합니다 (니나 상점 구매)' };
      }
      if (blockedHub) return { valid: false, mode: 'invalid', reason: '건물 위에는 설치할 수 없습니다' };
      if (wInfo.submerged || wInfo.groundY < -0.25) {
        return { valid: false, mode: 'invalid', reason: '물 위에는 돌길을 깔 수 없습니다' };
      }
      if (slope > WORLD_CONFIG.MAX_TILE_SLOPE_DEG) {
        return { valid: false, mode: 'invalid', reason: '경사 15° 이하 평지에만 설치 가능합니다' };
      }
      if (existing?.floor === 'stone_path') {
        return { valid: false, mode: 'invalid', reason: '이미 돌길이 깔려 있습니다' };
      }
      if (existing?.floor === 'wooden_pier') {
        return { valid: false, mode: 'invalid', reason: '잔교 위에는 돌길을 깔 수 없습니다' };
      }
      // Allow placing stone_path UNDERNEATH existing structures (fence, street_lamp, obelisk, bin, interiors)!
      // Only block under crops/trees/fish_trap.
      const pathCompatibleObjs = new Set([
        'fence',
        'street_lamp',
        'warp_obelisk',
        'shipping_bin',
        'wood_bench',
        'flower_planter',
        'stone_well',
        'wooden_arch',
        'scarecrow',
      ]);
      if (existing?.obj && !pathCompatibleObjs.has(existing.obj)) {
        return { valid: false, mode: 'invalid', reason: '작물·통발 위에는 돌길을 깔 수 없습니다' };
      }
      return {
        valid: true,
        mode: 'valid',
        reason: existing?.obj ? '구조물 아래 돌길 깔기 (이속 +35%)' : '돌길 배치 (이동속도 +35%)',
      };
    }

    if (slotId === 'wooden_pier') {
      if ((inventory?.wooden_pier || 0) <= 0) {
        return { valid: false, mode: 'invalid', reason: '나무 잔교가 부족합니다 (니나 상점 구매)' };
      }
      if (existing && (existing.floor === 'wooden_pier' || existing.obj)) {
        return { valid: false, mode: 'invalid', reason: '이미 잔교나 설치물이 있습니다' };
      }
      if (!this._isWaterOrShoreForPier(tx, tz)) {
        return { valid: false, mode: 'invalid', reason: '강가나 수면, 또는 기존 잔교 옆에만 설치 가능합니다' };
      }
      return { valid: true, mode: 'valid', reason: '물가 나무 잔교 설치' };
    }

    if (slotId === 'shipping_bin') {
      if ((inventory?.shipping_bin || 0) <= 0) {
        return { valid: false, mode: 'invalid', reason: '출하함이 부족합니다 (니나 상점 구매)' };
      }
      if (blockedHub) return { valid: false, mode: 'invalid', reason: '건물 옆 여유 공간에 설치하세요' };
      if (wInfo.submerged || slope > WORLD_CONFIG.MAX_TILE_SLOPE_DEG) {
        return { valid: false, mode: 'invalid', reason: '평탄한 육지 위에만 설치 가능합니다' };
      }
      if (existing && existing.obj) {
        return { valid: false, mode: 'invalid', reason: '이미 설치물이 있는 타일입니다' };
      }
      return { valid: true, mode: 'valid', reason: '현장 출하함 배치' };
    }

    if (slotId === 'fish_trap') {
      if ((inventory?.fish_trap || 0) <= 0) {
        return { valid: false, mode: 'invalid', reason: '통발이 부족합니다 (니나 상점 구매)' };
      }
      if (existing && existing.obj) {
        return { valid: false, mode: 'invalid', reason: '이미 설치물이 있는 타일입니다' };
      }
      const onPier = Boolean(existing && existing.floor === 'wooden_pier');
      const nearPier = this._hasAdjacentPier(tx, tz);
      if (!onPier && !nearPier) {
        return { valid: false, mode: 'invalid', reason: '나무 잔교 위나 바로 옆 칸에만 설치 가능합니다' };
      }
      return {
        valid: true,
        mode: 'valid',
        reason: onPier
          ? '잔교 위 통발 설치 (수면 후 어획물 수거)'
          : '잔교 옆 수변 통발 설치 (수면 후 어획물 수거)',
      };
    }

    if (slotId === 'fence') {
      if ((inventory?.fence || 0) <= 0) {
        return { valid: false, mode: 'invalid', reason: '울타리가 부족합니다 (니나 상점 구매)' };
      }
      if (blockedHub) return { valid: false, mode: 'invalid', reason: '건물 주변에는 설치할 수 없습니다' };
      if (wInfo.submerged || slope > WORLD_CONFIG.MAX_TILE_SLOPE_DEG) {
        return { valid: false, mode: 'invalid', reason: '평탄한 육지 위에만 설치 가능합니다' };
      }
      if (existing && existing.obj) {
        return { valid: false, mode: 'invalid', reason: '이미 설치물이 있는 타일입니다' };
      }
      return { valid: true, mode: 'valid', reason: '목재 울타리 설치 (인접 자동 연결)' };
    }

    if (slotId === 'street_lamp') {
      if ((inventory?.street_lamp || 0) <= 0) {
        return { valid: false, mode: 'invalid', reason: '가로등이 부족합니다 (니나 상점 구매)' };
      }
      if (blockedHub) return { valid: false, mode: 'invalid', reason: '건물 주변에는 설치할 수 없습니다' };
      if (wInfo.submerged || slope > WORLD_CONFIG.MAX_TILE_SLOPE_DEG) {
        return { valid: false, mode: 'invalid', reason: '평탄한 육지 위에만 설치 가능합니다' };
      }
      if (existing && existing.obj) {
        return { valid: false, mode: 'invalid', reason: '이미 설치물이 있는 타일입니다' };
      }
      return { valid: true, mode: 'valid', reason: '가로등 설치 (석양·밤 자동 점등)' };
    }

    if (slotId === 'warp_obelisk') {
      if ((inventory?.warp_obelisk || 0) <= 0) {
        return { valid: false, mode: 'invalid', reason: '워프 비석이 부족합니다 (니나 상점 구매)' };
      }
      if (blockedHub) return { valid: false, mode: 'invalid', reason: '건물 옆 여유 공간에 설치하세요' };
      if (wInfo.submerged || slope > WORLD_CONFIG.MAX_TILE_SLOPE_DEG) {
        return { valid: false, mode: 'invalid', reason: '평탄한 육지 위에만 설치 가능합니다' };
      }
      if (existing && existing.obj) {
        return { valid: false, mode: 'invalid', reason: '이미 설치물이 있는 타일입니다' };
      }
      return { valid: true, mode: 'valid', reason: '워프 비석 배치 (지도 [M]에서 즉시 워프)' };
    }

    if (
      slotId === 'wood_bench' ||
      slotId === 'flower_planter' ||
      slotId === 'stone_well' ||
      slotId === 'wooden_arch' ||
      slotId === 'scarecrow'
    ) {
      const infoMap = {
        wood_bench: ['목재 벤치', '목재 벤치 설치 (통과 가능)'],
        flower_planter: ['꽃 화단 박스', '꽃 화단 박스 배치'],
        stone_well: ['마을 석재 우물', '마을 석재 우물 배치'],
        wooden_arch: ['정원 목재 아치', '정원 목재 아치 설치 (돌길 위 통과 가능)'],
        scarecrow: ['허수아비', `허수아비 설치 (반경 ${SCARECROW_PROTECT_RADIUS}타일 들짐승 방어!)`],
      };
      const [itemName, okReason] = infoMap[slotId];
      if ((inventory?.[slotId] || 0) <= 0) {
        return { valid: false, mode: 'invalid', reason: `${itemName}이(가) 부족합니다 (니나 대장간 제작)` };
      }
      if (blockedHub) return { valid: false, mode: 'invalid', reason: '건물 주변에는 설치할 수 없습니다' };
      if (wInfo.submerged || slope > WORLD_CONFIG.MAX_TILE_SLOPE_DEG) {
        return { valid: false, mode: 'invalid', reason: '평탄한 육지 위에만 설치 가능합니다' };
      }
      if (existing && existing.obj) {
        return { valid: false, mode: 'invalid', reason: '이미 설치물이 있는 타일입니다' };
      }
      return { valid: true, mode: 'valid', reason: okReason };
    }

    return { valid: false, mode: 'invalid', reason: '' };
  }

  /**
   * Resolves the center target tile using:
   *  1) Explicit direct click/tap override tile (`overrideTile`)
   *  2) Smart Assist Snap within 120° forward cone for valid tiles / ripe crops / ready fish traps
   *  3) Default front tile (reach = TILE_SIZE * 1.15)
   */
  getSmartTargetCenter(playerPos, playerYaw, slotId, inventory = null, overrideTile = null) {
    if (overrideTile) {
      const otx = Array.isArray(overrideTile) ? overrideTile[0] : overrideTile.tx;
      const otz = Array.isArray(overrideTile) ? overrideTile[1] : overrideTile.tz;
      if (Number.isFinite(otx) && Number.isFinite(otz)) {
        return { tx: otx, tz: otz, snapped: false, isDirect: true };
      }
    }

    const reach = WORLD_CONFIG.TILE_SIZE * 1.15;
    const fx = Math.sin(playerYaw);
    const fz = Math.cos(playerYaw);
    const [frontTx, frontTz] = worldToTile(playerPos.x + fx * reach, playerPos.z + fz * reach);

    if (!inventory || slotId === 'pickaxe') {
      return { tx: frontTx, tz: frontTz, snapped: false, isDirect: false };
    }

    const frontTile = this.getTile(frontTx, frontTz);
    const frontEv = this.evaluateTileAction(frontTx, frontTz, slotId, inventory);

    // Keep exact front tile when already ideal so straight-line farming/building feels crisp & predictable.
    if (slotId === 'scythe') {
      if (this._isRipeHarvestable(frontTile)) {
        return { tx: frontTx, tz: frontTz, snapped: false, isDirect: false };
      }
    } else if (frontEv.valid) {
      return { tx: frontTx, tz: frontTz, snapped: false, isDirect: false };
    }

    const [ptx, ptz] = worldToTile(playerPos.x, playerPos.z);
    const maxDist =
      slotId === 'scythe' ||
      slotId === 'wheat_seed' ||
      slotId === 'pumpkin_seed' ||
      slotId === 'wooden_pier' ||
      slotId === 'fish_trap'
        ? 5.5
        : 4.8;

    let best = null;
    let bestScore = -Infinity;

    for (let dx = -2; dx <= 2; dx++) {
      for (let dz = -2; dz <= 2; dz++) {
        const tx = ptx + dx;
        const tz = ptz + dz;
        const [wx, wz] = tileToWorldCenter(tx, tz);
        const vx = wx - playerPos.x;
        const vz = wz - playerPos.z;
        const dist = Math.hypot(vx, vz);
        if (dist > maxDist) continue;

        let dot = 1;
        if (dist > 0.25) {
          dot = (vx * fx + vz * fz) / dist;
          // 120° forward cone (cos 60° = 0.5); allow very adjacent tiles slightly wider (cos ~75°)
          const minDot = dist <= 2.15 ? 0.25 : 0.5;
          if (dot < minDot) continue;
        }

        const tile = this.getTile(tx, tz);
        let priority = 0;

        if (slotId === 'scythe') {
          // Only smart-snap to ripe harvestables / ready fish traps so we never accidentally demolish structures!
          if (tile?.obj === 'fish_trap' && tile.stage >= 1) priority = 100;
          else if (this._isRipeHarvestable(tile)) priority = 95;
          else continue;
        } else {
          const ev = this.evaluateTileAction(tx, tz, slotId, inventory);
          if (!ev.valid) continue;
          if (slotId === 'wheat_seed' || slotId === 'pumpkin_seed') priority = ev.mode === 'valid' ? 92 : 84;
          else if (slotId === 'fish_trap') priority = 88;
          else if (slotId === 'wooden_pier') priority = 84;
          else if (slotId === 'hoe') priority = 72;
          else priority = ev.mode === 'valid' ? 68 : 56;
        }

        const score = priority * 10 - dist - (1 - dot) * 1.85;
        if (score > bestScore) {
          bestScore = score;
          best = { tx, tz };
        }
      }
    }

    if (best && (best.tx !== frontTx || best.tz !== frontTz)) {
      return { tx: best.tx, tz: best.tz, snapped: true, isDirect: false };
    }
    return { tx: frontTx, tz: frontTz, snapped: false, isDirect: false };
  }

  /**
   * Computes target tiles for tool level (Lv.1: 1x1, Lv.2: 1x3 line, Lv.3: 3x3 square).
   */
  getTargetTiles(playerPos, playerYaw, slotId, toolLevel = 1, inventory = null, overrideTile = null) {
    const fx = Math.sin(playerYaw);
    const fz = Math.cos(playerYaw);
    const resolved = this.getSmartTargetCenter(playerPos, playerYaw, slotId, inventory, overrideTile);
    const cx = resolved.tx;
    const cz = resolved.tz;

    const isAreaTool = slotId === 'hoe' || slotId === 'scythe' || slotId === 'wheat_seed';
    if (!isAreaTool || toolLevel <= 1) {
      return [[cx, cz]];
    }
    let area;
    if (toolLevel === 2) {
      // 1x3 perpendicular to facing direction
      if (Math.abs(fx) > Math.abs(fz)) {
        area = [
          [cx, cz - 1],
          [cx, cz],
          [cx, cz + 1],
        ];
      } else {
        area = [
          [cx - 1, cz],
          [cx, cz],
          [cx + 1, cz],
        ];
      }
    } else {
      // 3x3 square
      area = [];
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          area.push([cx + dx, cz + dz]);
        }
      }
    }

    // Safety rule: upgraded scythe NEVER previews/executes multi-tile demolition!
    // When no ripe harvestable crop/trap is in the area, collapse strictly to 1x1 center tile.
    if (slotId === 'scythe') {
      const hasRipeInArea = area.some(([tx, tz]) => this._isRipeHarvestable(this.getTile(tx, tz)));
      if (!hasRipeInArea) {
        return [[cx, cz]];
      }
    }
    return area;
  }

  /**
   * Highlights a target ore node when pickaxe is equipped so the player sees exactly what will be mined.
   */
  updateOreCursor(oreNode, owned = true, isDirect = false) {
    for (const c of this.cursorCells) c.group.visible = false;
    if (!oreNode) return null;
    const cell = this.cursorCells[0];
    const y = Math.max(this.terrain.getGroundHeight(oreNode.x, oreNode.z), -0.82);
    cell.group.position.set(oreNode.x, y, oreNode.z);
    cell.group.visible = true;
    cell.fillMat.opacity = 0.22;
    cell.lineMat.opacity = 0.95;
    if (!owned) {
      cell.fillMat.color.setHex(0xe85a5a);
      cell.lineMat.color.setHex(0xff9494);
    } else if (isDirect) {
      cell.fillMat.color.setHex(0x6cf0ff);
      cell.lineMat.color.setHex(0xc4f8ff);
    } else {
      cell.fillMat.color.setHex(0xffc94d);
      cell.lineMat.color.setHex(0xffe699);
    }
    const kindLabel =
      oreNode.kind === 'crystal' ? '수정 광맥' : oreNode.kind === 'iron' ? '철광맥' : '단단한 바위';
    return {
      mode: owned ? 'interact' : 'invalid',
      valid: owned,
      isDirect,
      snapped: !isDirect,
      reason: owned
        ? `${kindLabel} 채광 (${oreNode.hp}/${oreNode.maxHp})`
        : '미소유 영토의 광맥입니다 (세라에게 구획 해금)',
    };
  }

  /**
   * Highlights a target natural tree when axe is equipped so the player sees exactly what will be felled.
   */
  updateTreeCursor(tree, hpInfo = null, owned = true, isDirect = false) {
    for (const c of this.cursorCells) c.group.visible = false;
    if (!tree) return null;
    const cell = this.cursorCells[0];
    const y = Math.max(this.terrain.getGroundHeight(tree.x, tree.z), -0.82);
    cell.group.position.set(tree.x, y, tree.z);
    cell.group.visible = true;
    cell.fillMat.opacity = 0.22;
    cell.lineMat.opacity = 0.95;
    if (!owned || tree.isSapling) {
      cell.fillMat.color.setHex(tree.isSapling ? 0x7ce080 : 0xe85a5a);
      cell.lineMat.color.setHex(tree.isSapling ? 0xbfffbe : 0xff9494);
    } else if (isDirect) {
      cell.fillMat.color.setHex(0x6cf0ff);
      cell.lineMat.color.setHex(0xc4f8ff);
    } else {
      cell.fillMat.color.setHex(0x9be36b);
      cell.lineMat.color.setHex(0xd4ffab);
    }
    const hpText = hpInfo ? ` (${hpInfo.hp}/${hpInfo.maxHp})` : '';
    const tag = tree.regrownBoost
      ? '재건 목재림 '
      : tree.biomeId === 'forest_reserve'
        ? '목재+ 숲 '
        : '';
    return {
      mode: !owned ? 'invalid' : tree.isSapling ? 'warn' : 'interact',
      valid: owned && !tree.isSapling,
      isDirect,
      snapped: !isDirect,
      reason: !owned
        ? '미소유 영토의 나무입니다 (세라에게 구획 해금)'
        : tree.isSapling
          ? '자라는 중인 묘목 (수면 후 성장)'
          : `${tag}나무 벌목${hpText}`,
    };
  }

  updateCursor(playerPos, playerYaw, slotId, toolLevel, inventory, visible = true, overrideTile = null) {
    if (this.scarecrowPreviewGroup) this.scarecrowPreviewGroup.visible = false;
    if (this.existingScarecrowRings) {
      for (const rm of this.existingScarecrowRings) rm.visible = false;
    }
    if (!visible || slotId === 'pickaxe' || slotId === 'axe') {
      for (const c of this.cursorCells) c.group.visible = false;
      return null;
    }

    // While placing a scarecrow, also softly highlight nearby existing scarecrows' 5-tile coverage
    if (slotId === 'scarecrow' && this.existingScarecrowRings) {
      let exIdx = 0;
      for (const [k, t] of this.tiles.entries()) {
        if (t.obj !== 'scarecrow' || exIdx >= this.existingScarecrowRings.length) continue;
        const [stx, stz] = k.split(',').map(Number);
        const [swx, swz] = tileToWorldCenter(stx, stz);
        if (Math.hypot(swx - playerPos.x, swz - playerPos.z) > 65) continue;
        const sy = Math.max(this.terrain.getGroundHeight(swx, swz), -0.82);
        const rm = this.existingScarecrowRings[exIdx++];
        rm.position.set(swx, sy + 0.1, swz);
        rm.visible = true;
      }
    }

    const smart = this.getSmartTargetCenter(playerPos, playerYaw, slotId, inventory, overrideTile);
    const targets = this.getTargetTiles(playerPos, playerYaw, slotId, toolLevel, inventory, smart);
    const [ctx, ctz] = targets.length === 3 ? targets[1] : targets.length === 9 ? targets[4] : targets[0];

    // Special 3x3 spacing guide ring when planting apple saplings
    if (slotId === 'apple_sapling') {
      const primaryEv = this.evaluateTileAction(ctx, ctz, slotId, inventory);
      const [pwx, pwz] = tileToWorldCenter(ctx, ctz);
      let cellIdx = 0;
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          const cell = this.cursorCells[cellIdx++];
          const tx = ctx + dx;
          const tz = ctz + dz;
          const [wx, wz] = tileToWorldCenter(tx, tz);
          const groundY = Math.max(this.terrain.getGroundHeight(wx, wz), -0.82);
          cell.group.position.set(wx, groundY, wz);
          cell.group.visible = true;
          if (dx === 0 && dz === 0) {
            if (!primaryEv.valid) {
              cell.fillMat.color.setHex(0xe85a5a);
              cell.lineMat.color.setHex(0xff9494);
            } else if (primaryEv.mode === 'warn') {
              cell.fillMat.color.setHex(0xffb74d);
              cell.lineMat.color.setHex(0xffe082);
            } else {
              cell.fillMat.color.setHex(0x4ef09c);
              cell.lineMat.color.setHex(smart.isDirect ? 0x99f4ff : 0xa8ffd2);
            }
            cell.fillMat.opacity = 0.28;
            cell.lineMat.opacity = 0.95;
          } else {
            const n = this.getTile(tx, tz);
            const hasTree = Boolean(n && n.obj === 'apple_tree');
            cell.fillMat.color.setHex(hasTree ? 0xff9800 : 0x6cd8ff);
            cell.lineMat.color.setHex(hasTree ? 0xffcc80 : 0x99e8ff);
            cell.fillMat.opacity = hasTree ? 0.3 : 0.11;
            cell.lineMat.opacity = hasTree ? 0.85 : 0.45;
          }
        }
      }
      return {
        tx: ctx,
        tz: ctz,
        wx: pwx,
        wz: pwz,
        snapped: smart.snapped,
        isDirect: smart.isDirect,
        ...primaryEv,
      };
    }

    // Special adjacent empty-tilled-soil fruit preview when planting pumpkin seeds
    if (slotId === 'pumpkin_seed') {
      const primaryEv = this.evaluateTileAction(ctx, ctz, slotId, inventory);
      const [pwx, pwz] = tileToWorldCenter(ctx, ctz);
      for (const c of this.cursorCells) c.group.visible = false;

      const centerCell = this.cursorCells[0];
      centerCell.group.position.set(pwx, Math.max(this.terrain.getGroundHeight(pwx, pwz), -0.82), pwz);
      centerCell.group.visible = true;
      if (!primaryEv.valid) {
        centerCell.fillMat.color.setHex(0xe85a5a);
        centerCell.lineMat.color.setHex(0xff9494);
      } else if (primaryEv.mode === 'warn') {
        centerCell.fillMat.color.setHex(0xffb74d);
        centerCell.lineMat.color.setHex(0xffe082);
      } else {
        centerCell.fillMat.color.setHex(0x4ef09c);
        centerCell.lineMat.color.setHex(smart.isDirect ? 0x99f4ff : 0xa8ffd2);
      }
      centerCell.fillMat.opacity = 0.28;
      centerCell.lineMat.opacity = 0.95;

      const adj = this._getEmptyCardinalTilledNeighbors(ctx, ctz);
      adj.slice(0, 4).forEach(([ax, az], idx) => {
        const acell = this.cursorCells[idx + 1];
        const [awx, awz] = tileToWorldCenter(ax, az);
        acell.group.position.set(awx, Math.max(this.terrain.getGroundHeight(awx, awz), -0.82), awz);
        acell.group.visible = true;
        acell.fillMat.color.setHex(0xffab40);
        acell.lineMat.color.setHex(0xffd180);
        acell.fillMat.opacity = 0.16;
        acell.lineMat.opacity = 0.65;
      });
      return {
        tx: ctx,
        tz: ctz,
        wx: pwx,
        wz: pwz,
        snapped: smart.snapped,
        isDirect: smart.isDirect,
        ...primaryEv,
      };
    }

    let primaryEval = null;

    for (let i = 0; i < this.cursorCells.length; i++) {
      const cell = this.cursorCells[i];
      if (i >= targets.length) {
        cell.group.visible = false;
        continue;
      }
      const [tx, tz] = targets[i];
      const [wx, wz] = tileToWorldCenter(tx, tz);
      const ev = this.evaluateTileAction(tx, tz, slotId, inventory);
      if (i === 0 || (targets.length === 3 && i === 1) || (targets.length === 9 && i === 4)) {
        primaryEval = {
          tx,
          tz,
          wx,
          wz,
          snapped: smart.snapped,
          isDirect: smart.isDirect,
          ...ev,
        };
      }

      const groundY = this.terrain.getGroundHeight(wx, wz);
      const existing = this.getTile(tx, tz);
      const y =
        slotId === 'wooden_pier' ||
        slotId === 'fish_trap' ||
        existing?.floor === 'wooden_pier'
          ? Math.max(groundY, PIER_DECK_Y + 0.1)
          : Math.max(groundY, -0.82);

      cell.group.position.set(wx, y, wz);
      cell.group.visible = true;
      cell.fillMat.opacity = 0.24;
      cell.lineMat.opacity = 0.95;

      if (ev.mode === 'valid') {
        cell.fillMat.color.setHex(0x4ef09c);
        cell.lineMat.color.setHex(smart.isDirect ? 0x8cf4ff : 0xa8ffd2);
      } else if (ev.mode === 'interact') {
        cell.fillMat.color.setHex(0xffc94d);
        cell.lineMat.color.setHex(smart.isDirect ? 0x8cf4ff : 0xffe699);
      } else {
        cell.fillMat.color.setHex(0xe85a5a);
        cell.lineMat.color.setHex(0xff9494);
      }

      if (i === 0 && (slotId === 'scarecrow' || existing?.obj === 'scarecrow') && this.scarecrowPreviewGroup) {
        const isExistingHover = slotId !== 'scarecrow' && existing?.obj === 'scarecrow';
        const col = isExistingHover ? 0x8cf0ff : ev.valid ? 0xffdf6b : 0xff7b7b;
        this.scarecrowPreviewGroup.position.set(wx, y + 0.12, wz);
        this.scarecrowPreviewRing.material.color.setHex(col);
        this.scarecrowPreviewDisc.material.color.setHex(col);
        this.scarecrowPreviewGroup.visible = true;
      }
    }
    return primaryEval;
  }

  _isRipeHarvestable(tile) {
    if (!tile) return false;
    return (
      (tile.obj === 'wheat' && tile.stage >= 2) ||
      tile.obj === 'pumpkin_fruit' ||
      (tile.obj === 'apple_tree' && tile.stage >= 3) ||
      (tile.obj === 'fish_trap' && tile.stage >= 1)
    );
  }

  /**
   * Finds nearby cozy evening/night off-duty spots (wood benches, street lamps, wooden piers)
   * for big Miyos during in-game dusk/night routines.
   */
  getOffDutySpotsNear(centerPos, maxRadius = 28) {
    const out = [];
    if (!centerPos) return out;
    for (const [k, t] of this.tiles.entries()) {
      const isBench = t.obj === 'wood_bench';
      const isLamp = t.obj === 'street_lamp';
      const isPier = t.floor === 'wooden_pier' && !t.obj;
      if (!isBench && !isLamp && !isPier) continue;
      const [tx, tz] = k.split(',').map(Number);
      const [wx, wz] = tileToWorldCenter(tx, tz);
      const dist = Math.hypot(wx - centerPos.x, wz - centerPos.z);
      if (dist > maxRadius) continue;

      if (isBench) {
        const yaw = Number.isFinite(t.meta?.yaw)
          ? t.meta.yaw
          : ((Math.abs(tx + tz) % 2) * Math.PI) / 2;
        out.push({ kind: 'bench', key: `bench:${k}`, x: wx, z: wz, lookYaw: yaw, dist });
      } else if (isLamp) {
        out.push({ kind: 'lamp', key: `lamp:${k}`, x: wx, z: wz, lookYaw: 0, dist });
      } else if (isPier) {
        // Compute outward river-facing angle if adjacent water exists
        let waterDx = 0;
        let waterDz = 0;
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const wInfo = this.terrain?.getWaterInfo?.(wx + dx * TILE_SIZE, wz + dz * TILE_SIZE);
          if (wInfo && wInfo.submerged && this.getTile(tx + dx, tz + dz)?.floor !== 'wooden_pier') {
            waterDx += dx;
            waterDz += dz;
          }
        }
        const lookYaw = waterDx !== 0 || waterDz !== 0 ? Math.atan2(waterDx, waterDz) : 0;
        out.push({ kind: 'pier', key: `pier:${k}`, x: wx, z: wz, lookYaw, dist });
      }
    }
    return out;
  }

  /**
   * Executes tile action on one or more tiles. Returns summary object for SFX/VFX/Inventory.
   */
  applyAction(targets, slotId, inventory, playerYaw = null) {
    const facingYaw = Number.isFinite(playerYaw)
      ? ((((Math.round((playerYaw + Math.PI) / (Math.PI / 2)) % 4) + 4) % 4) * (Math.PI / 2))
      : null;
    let actedCount = 0;
    let harvestedWheat = 0;
    const harvested = { wheat: 0, pumpkin: 0, apple: 0 };
    const harvestedFish = { river_fish: 0, silver_trout: 0 };
    const harvestEvents = [];
    let cropBonusCount = 0;
    let cropBonusBiome = null;
    let refundedItem = null;
    let lastReason = '';
    const changedCenters = [];

    // Ironclad safety rule: area scythe (targets.length > 1) ONLY harvests ripe crops & ready fish traps.
    // Demolition/removal of floors, structures, immature crops, or empty traps is strictly 1x1 only!
    const isAreaScythe = slotId === 'scythe' && targets.length > 1;

    for (const [tx, tz] of targets) {
      const ev = this.evaluateTileAction(tx, tz, slotId, inventory);
      if (!ev.valid) {
        lastReason = ev.reason;
        continue;
      }

      const key = tileKey(tx, tz);
      const existing = this.tiles.get(key);
      const [wx, wz] = tileToWorldCenter(tx, tz);

      if (isAreaScythe && !this._isRipeHarvestable(existing)) {
        if (!lastReason) {
          lastReason = '광역 낫은 익은 작물·찬 통발만 수확합니다 (철거는 1×1 단칸 전용)';
        }
        continue;
      }

      if (slotId === 'hoe') {
        if (existing && (existing.floor === 'stone_path' || existing.floor === 'wooden_pier' || existing.obj)) {
          lastReason = '포장된 타일 위는 개간 불가 — 먼저 1×1 낫으로 회수하세요';
          continue;
        }
        this.tiles.set(key, { floor: 'tilled_soil', obj: null, stage: 0, watered: false, meta: null });
        actedCount++;
        changedCenters.push([wx, wz]);
      } else if (slotId === 'wheat_seed') {
        if ((inventory.wheat_seed || 0) <= 0) break;
        inventory.wheat_seed -= 1;
        existing.obj = 'wheat';
        existing.stage = 0;
        existing.meta = { lastCrop: 'wheat' };
        actedCount++;
        changedCenters.push([wx, wz]);
      } else if (slotId === 'pumpkin_seed') {
        if ((inventory.pumpkin_seed || 0) <= 0) break;
        inventory.pumpkin_seed -= 1;
        existing.obj = 'pumpkin';
        existing.stage = 0;
        existing.meta = { lastCrop: 'pumpkin' };
        actedCount++;
        changedCenters.push([wx, wz]);
      } else if (slotId === 'apple_sapling') {
        if ((inventory.apple_sapling || 0) <= 0) break;
        inventory.apple_sapling -= 1;
        this.tiles.set(key, {
          floor: existing?.floor === 'tilled_soil' ? 'tilled_soil' : null,
          obj: 'apple_tree',
          stage: 0,
          watered: false,
          meta: null,
        });
        actedCount++;
        changedCenters.push([wx, wz]);
      } else if (slotId === 'stone_path') {
        if ((inventory.stone_path || 0) <= 0) break;
        inventory.stone_path -= 1;
        if (existing && existing.obj) {
          existing.floor = 'stone_path';
          if (existing.obj === 'shipping_bin') {
            existing.meta = { ...(existing.meta || {}), hadStonePath: true };
          }
        } else {
          this.tiles.set(key, { floor: 'stone_path', obj: null, stage: 0, watered: false, meta: null });
        }
        actedCount++;
        changedCenters.push([wx, wz]);
      } else if (slotId === 'wooden_pier') {
        if ((inventory.wooden_pier || 0) <= 0) break;
        inventory.wooden_pier -= 1;
        this.tiles.set(key, { floor: 'wooden_pier', obj: null, stage: 0, watered: false, meta: null });
        actedCount++;
        changedCenters.push([wx, wz]);
      } else if (slotId === 'shipping_bin') {
        if ((inventory.shipping_bin || 0) <= 0) break;
        inventory.shipping_bin -= 1;
        const hadStonePath = existing?.floor === 'stone_path';
        this.tiles.set(key, {
          floor: existing?.floor || null,
          obj: 'shipping_bin',
          stage: 0,
          watered: false,
          meta: facingYaw !== null ? { hadStonePath, yaw: facingYaw } : { hadStonePath },
        });
        actedCount++;
        changedCenters.push([wx, wz]);
      } else if (slotId === 'fish_trap') {
        if ((inventory.fish_trap || 0) <= 0) break;
        inventory.fish_trap -= 1;
        this.tiles.set(key, {
          floor: existing?.floor || null,
          obj: 'fish_trap',
          stage: 0,
          watered: false,
          meta: null,
        });
        actedCount++;
        changedCenters.push([wx, wz]);
      } else if (slotId === 'fence') {
        if ((inventory.fence || 0) <= 0) break;
        inventory.fence -= 1;
        this.tiles.set(key, {
          floor: existing?.floor || null,
          obj: 'fence',
          stage: 0,
          watered: false,
          meta: null,
        });
        actedCount++;
        changedCenters.push([wx, wz]);
      } else if (slotId === 'street_lamp') {
        if ((inventory.street_lamp || 0) <= 0) break;
        inventory.street_lamp -= 1;
        this.tiles.set(key, {
          floor: existing?.floor || null,
          obj: 'street_lamp',
          stage: 0,
          watered: false,
          meta: null,
        });
        actedCount++;
        changedCenters.push([wx, wz]);
      } else if (slotId === 'warp_obelisk') {
        if ((inventory.warp_obelisk || 0) <= 0) break;
        inventory.warp_obelisk -= 1;
        this.tiles.set(key, {
          floor: existing?.floor || null,
          obj: 'warp_obelisk',
          stage: 0,
          watered: false,
          meta: { name: this._nextObeliskName() },
        });
        actedCount++;
        changedCenters.push([wx, wz]);
      } else if (
        slotId === 'wood_bench' ||
        slotId === 'flower_planter' ||
        slotId === 'stone_well' ||
        slotId === 'wooden_arch' ||
        slotId === 'scarecrow'
      ) {
        if ((inventory[slotId] || 0) <= 0) break;
        inventory[slotId] -= 1;
        const useFacing = slotId !== 'stone_well' && facingYaw !== null;
        this.tiles.set(key, {
          floor: existing?.floor || null,
          obj: slotId,
          stage: 0,
          watered: false,
          meta: useFacing ? { yaw: facingYaw } : null,
        });
        actedCount++;
        changedCenters.push([wx, wz]);
      } else if (slotId === 'scythe') {
        if (existing.obj === 'wheat' && existing.stage >= 2) {
          existing.obj = null;
          existing.stage = 0;
          existing.meta = { lastCrop: 'wheat' };
          const { extra, label } = this._rollCropBonus(wx, wz);
          if (extra > 0) {
            cropBonusCount += extra;
            cropBonusBiome = label;
          }
          harvestedWheat += 2 + extra;
          harvested.wheat += 2 + extra;
          harvestEvents.push({ wx, wz, itemId: 'wheat', count: 2 + extra, bonus: extra > 0 });
          actedCount++;
          changedCenters.push([wx, wz]);
        } else if (existing.obj === 'pumpkin_fruit') {
          const keepCrop = existing.meta?.lastCrop || null;
          existing.obj = null;
          existing.stage = 0;
          existing.meta = keepCrop ? { lastCrop: keepCrop } : null;
          const { extra, label } = this._rollCropBonus(wx, wz);
          if (extra > 0) {
            cropBonusCount += extra;
            cropBonusBiome = label;
          }
          harvested.pumpkin += 1 + extra;
          harvestEvents.push({ wx, wz, itemId: 'pumpkin', count: 1 + extra, bonus: extra > 0 });
          actedCount++;
          changedCenters.push([wx, wz]);
        } else if (existing.obj === 'pumpkin') {
          // Safe removal: refund pumpkin_seed just like apple_tree refunds apple_sapling.
          // Any remaining adjacent pumpkin_fruit stays safely harvestable even with a dangling parentKey.
          existing.obj = null;
          existing.stage = 0;
          existing.meta = null;
          inventory.pumpkin_seed = (inventory.pumpkin_seed || 0) + 1;
          refundedItem = '호박 씨앗';
          actedCount++;
          changedCenters.push([wx, wz]);
        } else if (existing.obj === 'apple_tree' && existing.stage >= 3) {
          const spaced = this._countNearbyAppleTrees(tx, tz) === 0;
          const { extra, label } = this._rollCropBonus(wx, wz);
          if (extra > 0) {
            cropBonusCount += extra;
            cropBonusBiome = label;
          }
          const qty = (spaced ? 3 : 1) + extra;
          existing.stage = 2; // Perennial stays mature and fruits again tomorrow!
          harvested.apple += qty;
          harvestEvents.push({ wx, wz, itemId: 'apple', count: qty, bonus: extra > 0 });
          actedCount++;
          changedCenters.push([wx, wz]);
        } else if (existing.obj === 'apple_tree') {
          if (existing.floor) {
            existing.obj = null;
            existing.stage = 0;
            existing.meta = null;
          } else {
            this.tiles.delete(key);
          }
          inventory.apple_sapling = (inventory.apple_sapling || 0) + 1;
          refundedItem = '사과 묘목';
          actedCount++;
          changedCenters.push([wx, wz]);
        } else if (existing.obj === 'fish_trap' && existing.stage >= 1) {
          const rawCatch = existing.meta?.catchItems;
          const catchItems =
            rawCatch && typeof rawCatch === 'object' && Object.keys(rawCatch).length > 0
              ? rawCatch
              : { river_fish: 1 };
          for (const [fishId, qty] of Object.entries(catchItems)) {
            if (qty > 0) {
              harvestedFish[fishId] = (harvestedFish[fishId] || 0) + qty;
              harvestEvents.push({ wx, wz, itemId: fishId, count: qty, isFish: true });
            }
          }
          existing.stage = 0;
          existing.meta = null;
          actedCount++;
          changedCenters.push([wx, wz]);
        } else if (existing.obj === 'fish_trap') {
          if (existing.floor) {
            existing.obj = null;
            existing.stage = 0;
            existing.meta = null;
          } else {
            this.tiles.delete(key);
          }
          inventory.fish_trap = (inventory.fish_trap || 0) + 1;
          refundedItem = '통발';
          actedCount++;
          changedCenters.push([wx, wz]);
        } else if (existing.obj === 'shipping_bin') {
          const hadStonePath = existing.meta?.hadStonePath;
          if (existing.floor && (hadStonePath !== false || existing.floor !== 'stone_path')) {
            existing.obj = null;
            existing.stage = 0;
            existing.meta = null;
          } else {
            this.tiles.delete(key);
          }
          inventory.shipping_bin = (inventory.shipping_bin || 0) + 1;
          refundedItem = '출하함';
          actedCount++;
          changedCenters.push([wx, wz]);
        } else if (
          existing.obj === 'fence' ||
          existing.obj === 'street_lamp' ||
          existing.obj === 'warp_obelisk' ||
          existing.obj === 'wood_bench' ||
          existing.obj === 'flower_planter' ||
          existing.obj === 'stone_well' ||
          existing.obj === 'wooden_arch' ||
          existing.obj === 'scarecrow'
        ) {
          const itemId = existing.obj;
          const labelMap = {
            fence: '울타리',
            street_lamp: '가로등',
            warp_obelisk: '워프 비석',
            wood_bench: '목재 벤치',
            flower_planter: '꽃 화단 박스',
            stone_well: '마을 석재 우물',
            wooden_arch: '정원 목재 아치',
            scarecrow: '허수아비',
          };
          if (existing.floor) {
            existing.obj = null;
            existing.stage = 0;
            existing.meta = null;
          } else {
            this.tiles.delete(key);
          }
          inventory[itemId] = (inventory[itemId] || 0) + 1;
          refundedItem = labelMap[itemId];
          actedCount++;
          changedCenters.push([wx, wz]);
        } else if (existing.obj) {
          existing.obj = null;
          existing.stage = 0;
          existing.meta = null;
          actedCount++;
          changedCenters.push([wx, wz]);
        } else {
          if (existing.floor === 'stone_path') {
            inventory.stone_path = (inventory.stone_path || 0) + 1;
            refundedItem = '돌길';
          } else if (existing.floor === 'wooden_pier') {
            inventory.wooden_pier = (inventory.wooden_pier || 0) + 1;
            refundedItem = '나무 잔교';
          }
          this.tiles.delete(key);
          actedCount++;
          changedCenters.push([wx, wz]);
        }
      }
    }

    if (actedCount > 0) {
      this.rebuildVisuals();
    }

    return {
      actedCount,
      harvestedWheat,
      harvested,
      harvestedFish,
      harvestEvents,
      cropBonusCount,
      cropBonusBiome,
      refundedItem,
      lastReason,
      changedCenters,
    };
  }

  /**
   * Called at midday (~13:12): freshly planted wheat, pumpkin vines & apple saplings visibly sprout.
   * Skipped during Winter W3~W4 Deep Freeze.
   */
  advanceMidday(day = 1) {
    const evEffects = getEventEffects(day);
    if (evEffects.freezeCrops) {
      return { wheatSprouts: 0, pumpkinSprouts: 0, appleSprouts: 0, total: 0, frozenByWinter: true };
    }
    let wheatSprouts = 0;
    let pumpkinSprouts = 0;
    let appleSprouts = 0;
    for (const t of this.tiles.values()) {
      if (t.floor === 'tilled_soil' && t.obj === 'wheat' && t.stage === 0) {
        t.stage = 1;
        wheatSprouts++;
      } else if (t.floor === 'tilled_soil' && t.obj === 'pumpkin' && t.stage === 0) {
        t.stage = 1;
        pumpkinSprouts++;
      } else if (t.obj === 'apple_tree' && t.stage === 0) {
        t.stage = 1;
        appleSprouts++;
      }
    }
    const total = wheatSprouts + pumpkinSprouts + appleSprouts;
    if (total > 0) this.rebuildVisuals();
    return { wheatSprouts, pumpkinSprouts, appleSprouts, total, frozenByWinter: false };
  }

  /**
   * Called on Sleep / New Day:
   *  - Wheat ripens in 1 day.
   *  - Pumpkin vines mature on Day 1 (0/1 -> 2), then ALREADY-mature vines spawn 1 'pumpkin_fruit' from the next day onward!
   *  - Apple trees mature (0/1 -> 2) and mature perennial trees bear red apples every day (2 -> 3)!
   *  - During Winter W3~W4 Deep Freeze (`freezeCrops`), outdoor crop growth/fruiting pauses while fish traps keep filling.
   */
  advanceDay(day = 1) {
    const evEffects = getEventEffects(day);
    const frozenByWinter = Boolean(evEffects.freezeCrops);
    let ripenedWheat = 0;
    let maturedPumpkins = 0;
    let spawnedPumpkins = 0;
    let fruitingApples = 0;
    let maturedApples = 0;
    let filledTraps = 0;

    // 1. Advance wheat & apple tree stages, mature pumpkin vines, fill empty fish traps
    const maturePumpkins = [];
    for (const [k, t] of this.tiles.entries()) {
      if (!frozenByWinter && t.floor === 'tilled_soil' && t.obj === 'wheat' && t.stage < 2) {
        t.stage = 2;
        ripenedWheat++;
      } else if (!frozenByWinter && t.floor === 'tilled_soil' && t.obj === 'pumpkin') {
        if (t.stage >= 2) {
          // Only vines that were ALREADY mature before this morning spawn a pumpkin fruit
          maturePumpkins.push([k, t]);
        } else {
          t.stage = 2;
          maturedPumpkins++;
        }
      } else if (!frozenByWinter && t.obj === 'apple_tree') {
        if (t.stage < 2) {
          t.stage = 2;
          maturedApples++;
        } else if (t.stage === 2) {
          t.stage = 3;
          fruitingApples++;
        }
      } else if (t.obj === 'fish_trap' && t.stage < 1) {
        const [tx, tz] = k.split(',').map(Number);
        t.stage = 1;
        t.meta = { catchItems: this._rollFishTrapCatch(tx, tz, day) };
        filledTraps++;
      }
    }

    // 2. Mature pumpkin vines spawn 1 fruit on an empty adjacent tilled tile (if not already linked to one)
    if (!frozenByWinter) {
      for (const [k, vine] of maturePumpkins) {
        const prevFruitKey = vine.meta?.fruitKey;
        const prevFruit = prevFruitKey ? this.tiles.get(prevFruitKey) : null;
        if (prevFruit && prevFruit.obj === 'pumpkin_fruit') {
          continue; // Already has an unharvested pumpkin fruit
        }
        const [tx, tz] = k.split(',').map(Number);
        const adj = this._getEmptyCardinalTilledNeighbors(tx, tz);
        if (adj.length === 0) continue;
        const pickIdx = Math.abs(tx * 3 + tz * 5 + day) % adj.length;
        const [ntx, ntz] = adj[pickIdx];
        const targetKey = tileKey(ntx, ntz);
        this.tiles.set(targetKey, {
          floor: 'tilled_soil',
          obj: 'pumpkin_fruit',
          stage: 2,
          watered: false,
          meta: { parentKey: k },
        });
        vine.meta = { ...(vine.meta || {}), fruitKey: targetKey };
        spawnedPumpkins++;
      }
    }

    const total =
      ripenedWheat + maturedPumpkins + spawnedPumpkins + fruitingApples + maturedApples + filledTraps;
    if (total > 0) this.rebuildVisuals();
    return {
      ripenedWheat,
      maturedPumpkins,
      spawnedPumpkins,
      fruitingApples,
      maturedApples,
      filledTraps,
      frozenByWinter,
      total,
    };
  }

  updateAnimations(elapsedTime) {
    const d = this._dummy;
    if (this._readyTrapAnchors && this._readyTrapAnchors.length > 0) {
      for (let i = 0; i < this._readyTrapAnchors.length; i++) {
        const a = this._readyTrapAnchors[i];
        const bob = Math.sin(elapsedTime * 3.8 + a.phase) * 0.1;
        const sc = 0.92 + Math.sin(elapsedTime * 2.8 + a.phase) * 0.16;
        d.position.set(a.wx, a.y + bob, a.wz);
        d.rotation.set(0, elapsedTime * 0.7 + a.phase, 0);
        d.scale.set(sc, 1, sc);
        d.updateMatrix();
        this.trapReadyInst.setMatrixAt(i, d.matrix);

        // Floating golden buoy/sparkle diamond well above the trap so it stands out clearly
        const mBob = Math.sin(elapsedTime * 4.4 + a.phase) * 0.18;
        const mPulse = 0.95 + Math.sin(elapsedTime * 5.2 + a.phase) * 0.18;
        d.position.set(a.wx, a.y + 1.05 + mBob, a.wz);
        d.rotation.set(0, elapsedTime * 2.1 + a.phase, 0);
        d.scale.set(mPulse, mPulse, mPulse);
        d.updateMatrix();
        this.trapMarkerInst.setMatrixAt(i, d.matrix);
      }
      this.trapReadyInst.instanceMatrix.needsUpdate = true;
      this.trapMarkerInst.instanceMatrix.needsUpdate = true;
    }

    if (this._wheatSproutAnchors && this._wheatSproutAnchors.length > 0) {
      for (let i = 0; i < this._wheatSproutAnchors.length; i++) {
        const a = this._wheatSproutAnchors[i];
        const swayZ = Math.sin(elapsedTime * 1.9 + a.phase) * 0.045;
        const swayX = Math.cos(elapsedTime * 1.4 + a.phase * 1.2) * 0.028;
        d.position.set(a.wx, a.y, a.wz);
        d.rotation.set(swayX, a.yaw, swayZ);
        d.scale.set(1, 1, 1);
        d.updateMatrix();
        this.wheatSproutInst.setMatrixAt(i, d.matrix);
      }
      this.wheatSproutInst.instanceMatrix.needsUpdate = true;
    }

    if (this._wheatRipeAnchors && this._wheatRipeAnchors.length > 0) {
      for (let i = 0; i < this._wheatRipeAnchors.length; i++) {
        const a = this._wheatRipeAnchors[i];
        const swayZ = Math.sin(elapsedTime * 2.1 + a.phase) * 0.068;
        const swayX = Math.cos(elapsedTime * 1.55 + a.phase * 0.9) * 0.042;
        d.position.set(a.wx, a.y, a.wz);
        d.rotation.set(swayX, a.yaw, swayZ);
        d.scale.set(1, 1, 1);
        d.updateMatrix();
        this.wheatRipeInst.setMatrixAt(i, d.matrix);
      }
      this.wheatRipeInst.instanceMatrix.needsUpdate = true;
    }

    if (this._obeliskAnchors && this._obeliskAnchors.length > 0) {
      for (let i = 0; i < this._obeliskAnchors.length; i++) {
        const a = this._obeliskAnchors[i];
        const bob = Math.sin(elapsedTime * 2.4 + a.phase) * 0.16;
        const pulse = 0.94 + Math.sin(elapsedTime * 3.6 + a.phase) * 0.1;
        d.position.set(a.wx, a.y + 3.22 + bob, a.wz);
        d.rotation.set(0, elapsedTime * 1.1 + a.phase, 0);
        d.scale.set(pulse, pulse, pulse);
        d.updateMatrix();
        this.obeliskCrystalInst.setMatrixAt(i, d.matrix);
      }
      this.obeliskCrystalInst.instanceMatrix.needsUpdate = true;
    }
  }

  rebuildVisuals() {
    const d = this._dummy;
    let cSoil = 0;
    let cPath = 0;
    let cPier = 0;
    let cPost = 0;
    let cSeed = 0;
    let cSprout = 0;
    let cRipe = 0;
    let cPkSeed = 0;
    let cPkSprout = 0;
    let cPkVine = 0;
    let cPkFruit = 0;
    let cApple = 0;
    let cAppleFruit = 0;
    let cBin = 0;
    let cTrap = 0;
    let cTrapReady = 0;
    let cFencePost = 0;
    let cFenceRail = 0;
    let cLamp = 0;
    let cObelisk = 0;
    let cBench = 0;
    let cPlanter = 0;
    let cWell = 0;
    let cArch = 0;
    let cScarecrow = 0;
    this._readyTrapAnchors = [];
    this._lampPositions = [];
    this._obeliskAnchors = [];
    this._wheatSproutAnchors = [];
    this._wheatRipeAnchors = [];

    for (const [k, t] of this.tiles.entries()) {
      const [tx, tz] = k.split(',').map(Number);
      const [wx, wz] = tileToWorldCenter(tx, tz);
      if (this._isChunkVisible && !this._isChunkVisible(wx, wz)) continue;
      const groundY = this.terrain.getGroundHeight(wx, wz);

      if (t.floor === 'tilled_soil' && cSoil < MAX_INSTANCES) {
        d.position.set(wx, groundY + 0.04, wz);
        d.rotation.set(0, 0, 0);
        d.scale.set(1, 1, 1);
        d.updateMatrix();
        this.soilInst.setMatrixAt(cSoil++, d.matrix);
      } else if (t.floor === 'stone_path' && cPath < MAX_INSTANCES) {
        d.position.set(wx, groundY + 0.04, wz);
        const normal = this.terrain.getNormal(wx, wz, this._normalTmp);
        d.quaternion.setFromUnitVectors(this._upVec, normal);
        d.scale.set(1, 1, 1);
        d.updateMatrix();
        this.pathInst.setMatrixAt(cPath++, d.matrix);
        d.quaternion.identity();
      } else if (t.floor === 'wooden_pier' && cPier < MAX_INSTANCES) {
        const deckY = PIER_DECK_Y;
        d.position.set(wx, deckY, wz);
        d.rotation.set(0, 0, 0);
        d.scale.set(1, 1, 1);
        d.updateMatrix();
        this.pierDeckInst.setMatrixAt(cPier++, d.matrix);

        if (cPost < MAX_INSTANCES) {
          d.position.set(wx, deckY - 1.25, wz);
          d.updateMatrix();
          this.pierPostInst.setMatrixAt(cPost++, d.matrix);
        }
      }

      if (t.obj === 'wheat') {
        const cropY = groundY + 0.11;
        const yaw = ((tx * 17 + tz * 31) % 6) * 0.52;
        const phase = wx * 0.24 + wz * 0.17;
        d.position.set(wx, cropY, wz);
        d.rotation.set(0, yaw, 0);
        d.scale.set(1, 1, 1);
        d.updateMatrix();
        if (t.stage <= 0 && cSeed < MAX_INSTANCES) {
          this.wheatSeedInst.setMatrixAt(cSeed++, d.matrix);
        } else if (t.stage === 1 && cSprout < MAX_INSTANCES) {
          this.wheatSproutInst.setMatrixAt(cSprout++, d.matrix);
          this._wheatSproutAnchors.push({ wx, y: cropY, wz, yaw, phase });
        } else if (t.stage >= 2 && cRipe < MAX_INSTANCES) {
          this.wheatRipeInst.setMatrixAt(cRipe++, d.matrix);
          this._wheatRipeAnchors.push({ wx, y: cropY, wz, yaw, phase });
        }
      } else if (t.obj === 'pumpkin') {
        const cropY = groundY + 0.11;
        d.position.set(wx, cropY, wz);
        d.rotation.set(0, Math.abs(tx * 13 + tz * 29) % 6, 0);
        d.scale.set(1, 1, 1);
        d.updateMatrix();
        if (t.stage <= 0 && cPkSeed < 512) {
          this.pumpkinSeedInst.setMatrixAt(cPkSeed++, d.matrix);
        } else if (t.stage === 1 && cPkSprout < 512) {
          this.pumpkinSproutInst.setMatrixAt(cPkSprout++, d.matrix);
        } else if (t.stage >= 2 && cPkVine < 512) {
          this.pumpkinVineInst.setMatrixAt(cPkVine++, d.matrix);
        }
      } else if (t.obj === 'pumpkin_fruit' && cPkFruit < 512) {
        const cropY = groundY + 0.12;
        d.position.set(wx, cropY, wz);
        d.rotation.set(0, Math.abs(tx * 7 + tz * 19) % 6, 0);
        d.scale.set(1, 1, 1);
        d.updateMatrix();
        this.pumpkinFruitInst.setMatrixAt(cPkFruit, d.matrix);
        this.pumpkinStemInst.setMatrixAt(cPkFruit, d.matrix);
        cPkFruit++;
      } else if (t.obj === 'apple_tree' && cApple < 256) {
        const baseY = t.floor === 'tilled_soil' ? groundY + 0.11 : groundY;
        const sc = t.stage <= 0 ? 0.36 : t.stage === 1 ? 0.66 : 1.0;
        d.position.set(wx, baseY, wz);
        d.rotation.set(0, Math.abs(tx * 11 + tz * 23) % 6, 0);
        d.scale.set(sc, sc, sc);
        d.updateMatrix();
        this.appleTrunkInst.setMatrixAt(cApple, d.matrix);
        this.appleCanopyInst.setMatrixAt(cApple, d.matrix);
        if (t.stage >= 3 && cAppleFruit < 256) {
          this.appleFruitInst.setMatrixAt(cAppleFruit++, d.matrix);
        }
        cApple++;
      } else if (t.obj === 'shipping_bin' && cBin < 128) {
        const baseY = t.floor === 'stone_path' || t.floor === 'tilled_soil' ? groundY + 0.1 : groundY + 0.02;
        d.position.set(wx, baseY, wz);
        d.rotation.set(0, Number.isFinite(t.meta?.yaw) ? t.meta.yaw : 0, 0);
        d.scale.set(1, 1, 1);
        d.updateMatrix();
        this.binInst.setMatrixAt(cBin, d.matrix);
        this.binLidInst.setMatrixAt(cBin, d.matrix);
        cBin++;
      } else if (t.obj === 'fish_trap' && cTrap < 128) {
        const trapY = t.floor === 'wooden_pier' ? PIER_DECK_Y + 0.1 : Math.max(groundY, -0.92);
        const yaw = Math.abs(tx * 11 + tz * 7) % 2 === 0 ? 0.25 : -0.25;
        d.position.set(wx, trapY, wz);
        d.rotation.set(0, yaw, 0);
        d.scale.set(1, 1, 1);
        d.updateMatrix();
        this.trapBodyInst.setMatrixAt(cTrap, d.matrix);
        this.trapFloatInst.setMatrixAt(cTrap, d.matrix);
        cTrap++;
        if (t.stage >= 1 && cTrapReady < 128) {
          const ringY = trapY + 0.92;
          d.position.set(wx, ringY, wz);
          d.rotation.set(0, 0, 0);
          d.scale.set(1, 1, 1);
          d.updateMatrix();
          this.trapReadyInst.setMatrixAt(cTrapReady, d.matrix);
          d.position.set(wx, ringY + 1.05, wz);
          d.updateMatrix();
          this.trapMarkerInst.setMatrixAt(cTrapReady, d.matrix);
          cTrapReady++;
          this._readyTrapAnchors.push({ wx, y: ringY, wz, phase: tx * 0.9 + tz * 1.3 });
        }
      } else if (t.obj === 'fence' && cFencePost < 512) {
        const baseY = t.floor === 'stone_path' || t.floor === 'tilled_soil' ? groundY + 0.1 : groundY;
        d.position.set(wx, baseY, wz);
        d.rotation.set(0, 0, 0);
        d.scale.set(1, 1, 1);
        d.updateMatrix();
        this.fencePostInst.setMatrixAt(cFencePost++, d.matrix);

        const hasE = this.getTile(tx + 1, tz)?.obj === 'fence';
        const hasS = this.getTile(tx, tz + 1)?.obj === 'fence';
        const hasW = this.getTile(tx - 1, tz)?.obj === 'fence';
        const hasN = this.getTile(tx, tz - 1)?.obj === 'fence';

        if (hasE && cFenceRail < 1024) {
          const nGround = this.terrain.getGroundHeight(wx + TILE_SIZE, wz);
          d.position.set(wx + TILE_SIZE * 0.5, (baseY + nGround) * 0.5, wz);
          d.rotation.set(0, 0, 0);
          d.scale.set(TILE_SIZE, 1, 1);
          d.updateMatrix();
          this.fenceRailInst.setMatrixAt(cFenceRail++, d.matrix);
        }
        if (hasS && cFenceRail < 1024) {
          const nGround = this.terrain.getGroundHeight(wx, wz + TILE_SIZE);
          d.position.set(wx, (baseY + nGround) * 0.5, wz + TILE_SIZE * 0.5);
          d.rotation.set(0, Math.PI / 2, 0);
          d.scale.set(TILE_SIZE, 1, 1);
          d.updateMatrix();
          this.fenceRailInst.setMatrixAt(cFenceRail++, d.matrix);
        }
        if (!hasE && !hasS && !hasW && !hasN && cFenceRail < 1024) {
          // Single isolated fence still gets a neat horizontal cross-rail
          d.position.set(wx, baseY, wz);
          d.rotation.set(0, 0, 0);
          d.scale.set(1.7, 1, 1);
          d.updateMatrix();
          this.fenceRailInst.setMatrixAt(cFenceRail++, d.matrix);
        }
      } else if (t.obj === 'street_lamp' && cLamp < 128) {
        const baseY = t.floor === 'stone_path' || t.floor === 'tilled_soil' ? groundY + 0.1 : groundY;
        d.position.set(wx, baseY, wz);
        d.rotation.set(0, 0, 0);
        d.scale.set(1, 1, 1);
        d.updateMatrix();
        this.lampPostInst.setMatrixAt(cLamp, d.matrix);
        this.lampGlassInst.setMatrixAt(cLamp, d.matrix);
        this.lampHaloInst.setMatrixAt(cLamp, d.matrix);
        cLamp++;
        this._lampPositions.push({ wx, y: baseY, wz });
      } else if (t.obj === 'warp_obelisk' && cObelisk < 64) {
        const baseY = t.floor === 'stone_path' || t.floor === 'tilled_soil' ? groundY + 0.1 : groundY;
        d.position.set(wx, baseY, wz);
        d.rotation.set(0, 0, 0);
        d.scale.set(1, 1, 1);
        d.updateMatrix();
        this.obeliskBaseInst.setMatrixAt(cObelisk, d.matrix);
        this.obeliskSpireInst.setMatrixAt(cObelisk, d.matrix);
        d.position.set(wx, baseY + 3.22, wz);
        d.updateMatrix();
        this.obeliskCrystalInst.setMatrixAt(cObelisk, d.matrix);
        cObelisk++;
        this._obeliskAnchors.push({ wx, y: baseY, wz, phase: tx * 0.7 + tz * 1.1 });
      } else if (t.obj === 'wood_bench' && cBench < 128) {
        const baseY = t.floor === 'stone_path' || t.floor === 'tilled_soil' ? groundY + 0.1 : groundY;
        const benchYaw = Number.isFinite(t.meta?.yaw) ? t.meta.yaw : ((Math.abs(tx + tz) % 2) * Math.PI) / 2;
        d.position.set(wx, baseY, wz);
        d.rotation.set(0, benchYaw, 0);
        d.scale.set(1, 1, 1);
        d.updateMatrix();
        this.benchInst.setMatrixAt(cBench++, d.matrix);
      } else if (t.obj === 'flower_planter' && cPlanter < 256) {
        const baseY = t.floor === 'stone_path' || t.floor === 'tilled_soil' ? groundY + 0.1 : groundY;
        const planterYaw = Number.isFinite(t.meta?.yaw)
          ? t.meta.yaw
          : ((Math.abs(tx * 3 + tz) % 2) * Math.PI) / 2;
        d.position.set(wx, baseY, wz);
        d.rotation.set(0, planterYaw, 0);
        d.scale.set(1, 1, 1);
        d.updateMatrix();
        this.planterBoxInst.setMatrixAt(cPlanter, d.matrix);
        this.planterFlowerInst.setMatrixAt(cPlanter, d.matrix);
        cPlanter++;
      } else if (t.obj === 'stone_well' && cWell < 64) {
        const baseY = t.floor === 'stone_path' || t.floor === 'tilled_soil' ? groundY + 0.1 : groundY;
        d.position.set(wx, baseY, wz);
        d.rotation.set(0, 0, 0);
        d.scale.set(1, 1, 1);
        d.updateMatrix();
        this.wellStoneInst.setMatrixAt(cWell, d.matrix);
        this.wellRoofInst.setMatrixAt(cWell, d.matrix);
        cWell++;
      } else if (t.obj === 'wooden_arch' && cArch < 64) {
        const baseY = t.floor === 'stone_path' || t.floor === 'tilled_soil' ? groundY + 0.1 : groundY;
        const hasNS = this.getTile(tx, tz - 1)?.floor === 'stone_path' || this.getTile(tx, tz + 1)?.floor === 'stone_path';
        const hasEW = this.getTile(tx - 1, tz)?.floor === 'stone_path' || this.getTile(tx + 1, tz)?.floor === 'stone_path';
        const yaw = Number.isFinite(t.meta?.yaw) ? t.meta.yaw : !hasNS && hasEW ? Math.PI / 2 : 0;
        d.position.set(wx, baseY, wz);
        d.rotation.set(0, yaw, 0);
        d.scale.set(1, 1, 1);
        d.updateMatrix();
        this.archWoodInst.setMatrixAt(cArch, d.matrix);
        this.archVineInst.setMatrixAt(cArch, d.matrix);
        cArch++;
      } else if (t.obj === 'scarecrow' && cScarecrow < 64) {
        const baseY = t.floor === 'stone_path' || t.floor === 'tilled_soil' ? groundY + 0.1 : groundY;
        const scYaw = Number.isFinite(t.meta?.yaw)
          ? t.meta.yaw
          : ((Math.abs(tx * 7 + tz * 13) % 4) * Math.PI) / 2;
        d.position.set(wx, baseY, wz);
        d.rotation.set(0, scYaw, 0);
        d.scale.set(1, 1, 1);
        d.updateMatrix();
        this.scarecrowInst.setMatrixAt(cScarecrow++, d.matrix);
      }
    }

    this.soilInst.count = cSoil;
    this.pathInst.count = cPath;
    this.pierDeckInst.count = cPier;
    this.pierPostInst.count = cPost;
    this.wheatSeedInst.count = cSeed;
    this.wheatSproutInst.count = cSprout;
    this.wheatRipeInst.count = cRipe;
    this.pumpkinSeedInst.count = cPkSeed;
    this.pumpkinSproutInst.count = cPkSprout;
    this.pumpkinVineInst.count = cPkVine;
    this.pumpkinFruitInst.count = cPkFruit;
    this.pumpkinStemInst.count = cPkFruit;
    this.appleTrunkInst.count = cApple;
    this.appleCanopyInst.count = cApple;
    this.appleFruitInst.count = cAppleFruit;
    this.binInst.count = cBin;
    this.binLidInst.count = cBin;
    this.trapBodyInst.count = cTrap;
    this.trapFloatInst.count = cTrap;
    this.trapReadyInst.count = cTrapReady;
    this.trapMarkerInst.count = cTrapReady;
    this.fencePostInst.count = cFencePost;
    this.fenceRailInst.count = cFenceRail;
    this.lampPostInst.count = cLamp;
    this.lampGlassInst.count = cLamp;
    this.lampHaloInst.count = cLamp;
    this.lampHaloInst.visible = this._nightFactor > 0.16 && cLamp > 0;
    this.obeliskBaseInst.count = cObelisk;
    this.obeliskSpireInst.count = cObelisk;
    this.obeliskCrystalInst.count = cObelisk;
    this.benchInst.count = cBench;
    this.planterBoxInst.count = cPlanter;
    this.planterFlowerInst.count = cPlanter;
    this.wellStoneInst.count = cWell;
    this.wellRoofInst.count = cWell;
    this.archWoodInst.count = cArch;
    this.archVineInst.count = cArch;
    this.scarecrowInst.count = cScarecrow;

    this.soilInst.instanceMatrix.needsUpdate = true;
    this.pathInst.instanceMatrix.needsUpdate = true;
    this.pierDeckInst.instanceMatrix.needsUpdate = true;
    this.pierPostInst.instanceMatrix.needsUpdate = true;
    this.wheatSeedInst.instanceMatrix.needsUpdate = true;
    this.wheatSproutInst.instanceMatrix.needsUpdate = true;
    this.wheatRipeInst.instanceMatrix.needsUpdate = true;
    this.pumpkinSeedInst.instanceMatrix.needsUpdate = true;
    this.pumpkinSproutInst.instanceMatrix.needsUpdate = true;
    this.pumpkinVineInst.instanceMatrix.needsUpdate = true;
    this.pumpkinFruitInst.instanceMatrix.needsUpdate = true;
    this.pumpkinStemInst.instanceMatrix.needsUpdate = true;
    this.appleTrunkInst.instanceMatrix.needsUpdate = true;
    this.appleCanopyInst.instanceMatrix.needsUpdate = true;
    this.appleFruitInst.instanceMatrix.needsUpdate = true;
    this.binInst.instanceMatrix.needsUpdate = true;
    this.binLidInst.instanceMatrix.needsUpdate = true;
    this.trapBodyInst.instanceMatrix.needsUpdate = true;
    this.trapFloatInst.instanceMatrix.needsUpdate = true;
    this.trapReadyInst.instanceMatrix.needsUpdate = true;
    this.trapMarkerInst.instanceMatrix.needsUpdate = true;
    this.fencePostInst.instanceMatrix.needsUpdate = true;
    this.fenceRailInst.instanceMatrix.needsUpdate = true;
    this.lampPostInst.instanceMatrix.needsUpdate = true;
    this.lampGlassInst.instanceMatrix.needsUpdate = true;
    this.lampHaloInst.instanceMatrix.needsUpdate = true;
    this.obeliskBaseInst.instanceMatrix.needsUpdate = true;
    this.obeliskSpireInst.instanceMatrix.needsUpdate = true;
    this.obeliskCrystalInst.instanceMatrix.needsUpdate = true;
    this.benchInst.instanceMatrix.needsUpdate = true;
    this.planterBoxInst.instanceMatrix.needsUpdate = true;
    this.planterFlowerInst.instanceMatrix.needsUpdate = true;
    this.wellStoneInst.instanceMatrix.needsUpdate = true;
    this.wellRoofInst.instanceMatrix.needsUpdate = true;
    this.archWoodInst.instanceMatrix.needsUpdate = true;
    this.archVineInst.instanceMatrix.needsUpdate = true;
    this.scarecrowInst.instanceMatrix.needsUpdate = true;
  }
}
