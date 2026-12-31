import * as THREE from 'three';
import { FIXED_TOOL_SLOTS, HOTBAR_TABS, ITEMS, OUTPOST_HUB_DEF, PARCEL_BUILDINGS, PLAYER_CONFIG, WORLD_CONFIG } from './config/constants.js';
import { getPalette } from './config/palettes.js';
import { TerrainEngine } from './engine/terrain.js';
import { CollisionSystem } from './engine/collision.js';
import { AdventureCamera } from './engine/camera.js';
import { AudioManager } from './engine/audio.js';
import { DayNightCycle } from './engine/dayNight.js';
import { SeasonWeatherSystem } from './engine/seasonWeather.js';
import { RegionManager } from './engine/regionManager.js';
import { SaveSystem } from './engine/saveSystem.js';
import { VFXManager } from './engine/vfx.js';
import { HarvestDropManager } from './engine/harvestDrops.js';
import { getProceduralTextures } from './engine/proceduralTextures.js';
import { buildConstrainedWorldMacro } from './world/townWorldMacro.js';
import { ParcelSystem } from './world/parcelSystem.js';
import { TileGridSystem, tileToWorldCenter, worldToTile } from './world/tileGrid.js';
import { PropFactory } from './world/propFactory.js';
import { VillageDecorManager } from './world/villageDecorManager.js';
import { ParcelBuildingManager } from './world/parcelBuildingManager.js';
import { buildSkylineMountainRing } from './world/skylineRing.js';
import { Player } from './gameplay/player.js';
import { OreNodeManager } from './gameplay/oreManager.js';
import { NpcManager } from './gameplay/npcManager.js';
import { MiyoManager } from './gameplay/miyoManager.js';
import { MiniMiyoSwarm } from './gameplay/miniMiyoSwarm.js';
import { EconomySystem } from './gameplay/economy.js';
import { FishingSystem, MAX_DAILY_CATCHES_PER_PIER } from './gameplay/fishingSystem.js';
import { TutorialSystem } from './gameplay/tutorialSystem.js';
import { WildlifeManager } from './gameplay/wildlifeManager.js';
import { SEASONS, SEASON_EVENT_LIST, getCalendarInfo } from './gameplay/calendar.js';
import { HUD } from './ui/hud.js';
import { FloatingTextManager } from './ui/floatingNumbers.js';
import { NpcShopModal } from './ui/npcShopModal.js';
import { WorldMapModal } from './ui/worldMapModal.js';
import { MorningReportModal } from './ui/morningReportModal.js';
import { GuideModal } from './ui/guideModal.js';
import { CalendarModal } from './ui/calendarModal.js';
import { ShippingBinModal } from './ui/shippingBinModal.js';
import { SaveTransferModal } from './ui/saveTransferModal.js';
import { MobileControls } from './ui/mobileControls.js';
import { DebugOverlay } from './ui/debugOverlay.js';

class TownLifeApp {
  constructor() {
    this.canvas = document.getElementById('game-canvas');
    this.bgmStatusEl = document.getElementById('hud-bgm-status');
    this.saveSystem = new SaveSystem();
    const saved = this.saveSystem.load();

    this.seed = Number.isFinite(saved?.seed) ? saved.seed : 202604;
    this.macro = buildConstrainedWorldMacro(this.seed);
    const palette = getPalette(this.macro.palette);

    // 1. Renderer, Scene, Sky Dome & Floating Origin Root
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    if ('outputColorSpace' in this.renderer && THREE.SRGBColorSpace) {
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    }
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;

    this.textures = getProceduralTextures();

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(palette.sky);
    this.scene.fog = new THREE.FogExp2(palette.fogColor, palette.fogDensity);
    this.skyDome = this._createSkyDome(palette);
    this.scene.add(this.skyDome);

    this.worldRoot = new THREE.Group();
    this.scene.add(this.worldRoot);
    this.renderOrigin = { x: 0, z: 0 };

    this.camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.25, 650);
    this._setupLights(palette);

    this.skylineRing = buildSkylineMountainRing(this.macro);
    this.scene.add(this.skylineRing);
    this.seasonWeather = new SeasonWeatherSystem(this.scene);

    // 2. Core World, Terrain, Parcels, 2-Layer TileGrid & Streaming
    this.terrain = new TerrainEngine();
    this.collision = new CollisionSystem(this.terrain);
    this.propFactory = new PropFactory();
    this.vfx = new VFXManager(this.worldRoot);
    this.audio = new AudioManager();
    this.harvestDrops = new HarvestDropManager(this.worldRoot, this.terrain, this.audio);
    this.floatingText = new FloatingTextManager();
    this.economy = new EconomySystem();
    this.economy.loadState(saved?.economy);
    this.tutorial = new TutorialSystem();
    this.tutorial.loadState(saved?.tutorial);

    this.regionManager = new RegionManager(this.worldRoot, this.terrain, this.collision, this.propFactory);
    this.regionManager.initMacroWorld(this.macro);

    this.parcelSystem = new ParcelSystem(this.worldRoot, this.terrain);
    this.parcelSystem.loadOwned(saved?.ownedParcels);
    this.parcelSystem.loadCleared(saved?.clearedParcels);
    this.parcelSystem.loadForestProjects(saved?.forestProjects);
    this.terrain.applyClearedParcels(this.parcelSystem.cleared);
    this.parcelSystem.rebuildBorderVisuals();

    this.regionManager.biomePcg.loadChoppedTrees(saved?.choppedTrees);

    this.tileGrid = new TileGridSystem(this.worldRoot, this.terrain, this.parcelSystem, this.macro);
    this.tileGrid.loadState(saved?.modifiedTiles);
    this.tileGrid.setVillageBonusProvider(() => this.economy.getVillageBonuses());
    this.regionManager.setTileGrid(this.tileGrid);
    this.regionManager.setParcelSystem(this.parcelSystem);
    this.terrain.setPierHeightProvider((x, z) => this.tileGrid.getPierDeckHeight(x, z));

    // Fixed-Slot Village Hub Decor Upgrades (revealed immediately on purchase & persisted)
    this.villageDecor = new VillageDecorManager(this.worldRoot, this.terrain);
    this.villageDecor.syncOwned(this.economy.villageUpgrades);

    // Per-Parcel Outpost Hubs ('개척 지부') & Specialized Buildings (Barn, Mill, Monument)
    this.parcelBuildings = new ParcelBuildingManager(this.worldRoot, this.terrain, this.parcelSystem);
    this.parcelBuildings.loadState(saved?.parcelBuildings);
    this.economy.setParcelBuildingBonusProvider(() => this.parcelBuildings.getGlobalMonumentBonus());
    this.tileGrid.setParcelBuildingBonusProvider((x, z) =>
      this.parcelBuildings.getParcelBonusesAtWorld(x, z)
    );

    // Cozy Home Bed under cottage porch
    const bed = this.macro.bedSpot;
    this.bedMesh = this.propFactory.buildCozyBed(bed, this.terrain.getGroundHeight(bed.x, bed.z));
    this.worldRoot.add(this.bedMesh);

    // Open-air Ore Nodes & 3 Hub NPCs
    this.oreManager = new OreNodeManager(this.worldRoot, this.terrain, this.parcelSystem, this.macro);
    this.oreManager.setVillageBonusProvider(() => this.economy.getVillageBonuses());
    this.oreManager.setSeasonBonusProvider(() => getCalendarInfo(this.dayNight?.day || 1).effects);
    this.oreManager.setParcelBuildingBonusProvider((x, z) =>
      this.parcelBuildings.getParcelBonusesAtWorld(x, z)
    );
    this.oreManager.loadMinedIds(saved?.minedOres);

    this.npcManager = new NpcManager(this.worldRoot, this.terrain, this.camera);
    this.fishing = new FishingSystem(this.worldRoot, {
      onCast: (spot) => {
        this.audio.playCast();
        this.player.yaw = Math.atan2(spot.dirX, spot.dirZ);
        this.player.setFishingPose(true, false);
        this.vfx.spawnBurst(spot.waterX, spot.waterY + 0.1, spot.waterZ, 0xcff6ff, 8, 3.0);
      },
      onBite: (spot) => {
        this.audio.playBite();
        this.cameraController?.addShake(0.22);
        try {
          navigator.vibrate?.([35, 45, 35]);
        } catch {}
        this.player.setFishingPose(true, true);
        this.vfx.spawnBurst(spot.waterX, spot.waterY + 0.15, spot.waterZ, 0x9ef0ff, 12, 4.2);
        this.floatingText.spawn(spot.waterX, spot.waterY + 1.4, spot.waterZ, '입질!', 'gold');
      },
      onExhausted: () => {
        this.audio.playError();
        this.hud.showToast('오늘 어장 소진 · 다른 잔교 끝에서 낚시하거나 수면 후 회복', 'warn');
      },
      onCancelArmed: () => {
        this.audio.playUiClick();
      },
      onCatch: (fishId, spot, meta = {}) => {
        const isPerfect = Boolean(meta.isPerfect);
        const biomeBonusActive = Boolean(meta.biomeBonusActive);
        const remainingCatches = Number.isFinite(meta.remainingCatches) ? meta.remainingCatches : null;
        this.player.setFishingPose(false, false);
        this.economy.addItem(fishId, 1);
        this.economy.stats.totalFished = (this.economy.stats.totalFished || 0) + 1;
        if (isPerfect) {
          this.audio.playPerfectCatch();
          this.cameraController?.addShake(0.18);
          try {
            navigator.vibrate?.([25, 25, 45]);
          } catch {}
        } else {
          this.audio.playHarvest();
          try {
            navigator.vibrate?.(25);
          } catch {}
        }
        const fishName = ITEMS[fishId]?.name || fishId;
        this.vfx.spawnBurst(
          spot.waterX,
          spot.waterY + 0.2,
          spot.waterZ,
          isPerfect || fishId === 'silver_trout' ? 0xffe46b : 0x7ef2ff,
          isPerfect ? 20 : 14,
          isPerfect ? 5.2 : 4.4
        );
        this.harvestDrops.spawnDrop(
          spot.waterX,
          spot.waterY + 0.15,
          spot.waterZ,
          fishId,
          1,
          { spread: 1.8, initialVy: 6.5 }
        );
        if (isPerfect) {
          this.floatingText.spawn(spot.waterX, spot.waterY + 1.6, spot.waterZ, '완벽!', 'gold');
        } else if (biomeBonusActive) {
          this.floatingText.spawn(spot.waterX, spot.waterY + 1.6, spot.waterZ, '송어+!', 'gold');
        }
        const maxC = this.fishing.getMaxDailyCatches();
        const leftNote =
          remainingCatches === 0
            ? ' (이 잔교 어장 소진)'
            : remainingCatches !== null
              ? ` (남음 ${remainingCatches}/${maxC})`
              : '';
        const bonusNote = biomeBonusActive ? ' [숲지대 송어+]' : '';
        this.hud.showToast(
          isPerfect
            ? `완벽한 손맛! ${fishName}을(를) 낚았습니다!${bonusNote}${leftNote}`
            : `낚시 성공! ${fishName}을(를) 낚았습니다!${bonusNote}${leftNote}`,
          isPerfect || fishId === 'silver_trout' ? 'gold' : 'gain'
        );
        this._recordTutorialFlag('waterActivity');
        this._persistState();
      },
      onMiss: (reason, spot) => {
        this.player.setFishingPose(false, false);
        this.audio.playError();
        if (spot) this.vfx.spawnBurst(spot.waterX, spot.waterY + 0.1, spot.waterZ, 0xbde8f5, 6, 2.8);
        this.hud.showToast(reason, 'warn');
      },
      onCancel: (reason) => {
        this.player.setFishingPose(false, false);
        this.audio.playUiClick();
        if (reason) this.hud.showToast(reason);
      },
    });
    this.fishing.loadState(saved?.fishing);
    this._syncDynamicColliders();

    // 3. Camera & Low-Poly Female Player
    this.cameraController = new AdventureCamera(this.camera, this.canvas, this.terrain);
    this.cameraController.applyInvertSettings(saved?.cameraSettings);

    this.player = new Player(
      this.worldRoot,
      this.terrain,
      this.collision,
      this.cameraController,
      this.tileGrid,
      this.audio
    );
    this.harvestDrops.setDefaultTargetGetter(() => this.player.position);

    const startPos =
      saved?.playerPos && Number.isFinite(saved.playerPos.x) && Number.isFinite(saved.playerPos.z)
        ? saved.playerPos
        : this.macro.spawnPoint;
    this._snapFloatingOrigin(startPos.x, startPos.z);
    this.regionManager.onActiveChunksChanged = () => this._syncChunkVisibility();
    this.regionManager.updateStreaming(startPos.x, startPos.z, true);
    this._syncChunkVisibility();
    this.player.teleportTo(startPos.x, startPos.z);

    // Multi-Clone Companion Helper Manager '미요 A' ~ '미요 Z' modeled after ./assets/char/miyo.webp
    this._miyoPersistAt = 0;
    this.miyoManager = new MiyoManager(
      this.worldRoot,
      this.terrain,
      this.camera,
      this.tileGrid,
      this.oreManager,
      this.economy,
      this.parcelSystem,
      {
        isCropsFrozen: () => Boolean(getCalendarInfo(this.dayNight?.day || 1).effects?.freezeCrops),
        isPositionBlocked: (x, z, pad = 0.55) =>
          Boolean(this.collision?.isPositionBlocked?.(x, z, pad, { buildingsOnly: true })),
        getParcelBonusesAtWorld: (x, z) => this.parcelBuildings?.getParcelBonusesAtWorld?.(x, z),
        findChoppableTreeForHelper: (centerPos, maxRadius, sortFromPos) => {
          const trees = this.regionManager.getActiveTreesNear(centerPos, maxRadius);
          let best = null;
          let bestDist = Infinity;
          const ref = sortFromPos || centerPos;
          for (const tree of trees) {
            if (tree.isSapling) continue;
            if (this.regionManager.biomePcg.choppedTrees.has(tree.key)) continue;
            if (!this.parcelSystem.isWorldPosOwned(tree.x, tree.z)) continue;
            const d = Math.hypot(tree.x - ref.x, tree.z - ref.z);
            if (d < bestDist) {
              bestDist = d;
              best = tree;
            }
          }
          return best;
        },
        isTreeChopped: (tree) => Boolean(!tree || this.regionManager.biomePcg.choppedTrees.has(tree.key)),
        chopTreeForHelper: (tree, toolLevel) => {
          const extraWood = this.parcelBuildings?.getParcelBonusesAtWorld?.(tree.x, tree.z)?.woodBonus || 0;
          const res = this.regionManager.biomePcg.chopTree(tree, toolLevel, this.parcelSystem, extraWood);
          if (res.felled) {
            this.regionManager.spawnFallingTree(tree, this.player.position);
            this.regionManager.refreshChunkAtWorldPos(tree.x, tree.z);
          }
          return res;
        },
        collectOffchunkWoodForHelper: (px, pz, maxTrees = 1) => {
          const trees = Math.max(0, Math.floor(maxTrees));
          if (trees <= 0) return { trees: 0, woodCount: 0 };
          const meta = this.parcelSystem.getForestProject(px, pz);
          const isReserve = this.parcelSystem.getForestRebuildSpec(px, pz).isReserve;
          if (!isReserve && !meta?.regrownBoost) return { trees: 0, woodCount: 0 };
          const millBonus = this.parcelBuildings?.getParcelBonuses?.(px, pz)?.woodBonus || 0;
          const perTree = (isReserve ? (meta?.regrownBoost ? 4 : 3) : 2) + millBonus;
          return { trees, woodCount: trees * perTree };
        },
        onHarvestDrop: (wx, wy, wz, itemId, count, targetGetter) => {
          this.harvestDrops.spawnDrop(wx, wy, wz, itemId, count, {
            spread: 2.2,
            initialVy: itemId === 'apple' ? 4.2 : 5.2,
            targetGetter,
          });
        },
        onWorkDone: (kind, res, clone) => {
          if (kind === 'ore' && res?.node) {
            this.vfx.spawnBurst(res.node.x, res.node.y + 0.7, res.node.z, 0xd6b88e, 7);
            this._syncDynamicColliders();
            this._recordTutorialFlag('minedOre');
          } else if (kind === 'tree' && res?.tree) {
            this.vfx.spawnBurst(res.tree.x, res.tree.y + 1.1, res.tree.z, 0x73bf5e, 9);
          } else if (kind === 'replant') {
            const col = res?.cropId === 'pumpkin' ? 0xffb35c : 0x7fd668;
            this.vfx.spawnBurst(res.wx, this.terrain.getHeight(res.wx, res.wz) + 0.3, res.wz, col, 6, 3.0);
            if (this.audio?.playPlant && (!clone || !clone.isFarCulled)) this.audio.playPlant();
            const now = performance.now();
            if (now - this._miyoPersistAt > 2500) {
              this._miyoPersistAt = now;
              this._persistState();
            }
            return;
          } else if (kind === 'fish_trap') {
            this.vfx.spawnBurst(res.wx, Math.max(this.terrain.getHeight(res.wx, res.wz), -0.45) + 0.4, res.wz, 0x7ef2ff, 8);
            this._recordTutorialFlag('waterActivity');
          } else {
            this.vfx.spawnBurst(res.wx, this.terrain.getHeight(res.wx, res.wz) + 0.4, res.wz, 0xf5d45e, 7);
            if (res?.events?.some((e) => e.itemId === 'wheat')) {
              this._recordTutorialFlag('harvestedWheat');
            }
          }
          if (this.audio?.playHarvest && (!clone || !clone.isFarCulled)) this.audio.playHarvest();
          const now = performance.now();
          if (now - this._miyoPersistAt > 2500) {
            this._miyoPersistAt = now;
            this._persistState();
          }
        },
        onAutoShip: (res, bin, clone) => {
          if (res?.count > 0 && bin) {
            const by = this.terrain.getHeight(bin.x, bin.z);
            const who = clone?.displayName || '미요';
            this.floatingText.spawn(bin.x, by + 1.8, bin.z, `${who} 출하 +${res.estGold}G 예정`, 'gold');
            this.hud?.showToast?.(`${who}가 수확물 ${res.count}개를 출하함에 넣었습니다!`, 'gain');
            this._recordTutorialFlag('soldOrShipped');
            this._persistState();
          }
        },
      }
    );
    this.miyoManager.loadState(saved?.miyos, saved?.miyo, { x: startPos.x + 2.2, z: startPos.z - 1.6 });
    this.miyo = this.miyoManager.getPrimary();

    // High-performance 1-draw-call InstancedMesh Mini-Miyo Swarm (10->20->30 per parcel, follow cap 30, render cap 60)
    this.miniMiyoSwarm = new MiniMiyoSwarm(
      this.worldRoot,
      this.terrain,
      this.tileGrid,
      this.oreManager,
      this.economy,
      this.parcelSystem,
      this.miyoManager,
      {
        isCropsFrozen: () => Boolean(getCalendarInfo(this.dayNight?.day || 1).effects?.freezeCrops),
        getParcelBonusesAtWorld: (x, z) => this.parcelBuildings?.getParcelBonusesAtWorld?.(x, z),
        getChoppedCount: (px, pz) =>
          this.regionManager.biomePcg.countChoppedInParcel(px, pz, this.macro),
        getTreesInParcel: (px, pz) => {
          const out = [];
          for (const entry of this.regionManager.activeChunks.values()) {
            for (const t of entry.trees || []) {
              if (t.px === px && t.pz === pz && !t.isSapling && !this.regionManager.biomePcg.choppedTrees.has(t.key)) {
                out.push(t);
              }
            }
          }
          return out;
        },
        getActiveTreesNear: (pos, rad) =>
          (this.regionManager.getActiveTreesNear(pos, rad) || []).filter(
            (t) => !t.isSapling && !this.regionManager.biomePcg.choppedTrees.has(t.key)
          ),
        chopTreeForMini: (tree) => {
          if (!tree || this.regionManager.biomePcg.choppedTrees.has(tree.key)) return { hit: false };
          const extraWood = this.parcelBuildings?.getParcelBonusesAtWorld?.(tree.x, tree.z)?.woodBonus || 0;
          // Mini-Miyo fells cleanly in a single cooperative pass (toolLevel 3 -> 3 dmg)
          const res = this.regionManager.biomePcg.chopTree(tree, 3, this.parcelSystem, extraWood);
          if (res.hit && !res.felled) {
            const res2 = this.regionManager.biomePcg.chopTree(tree, 3, this.parcelSystem, extraWood);
            if (res2.felled) {
              this.regionManager.refreshChunkAtWorldPos(tree.x, tree.z);
              return res2;
            }
          }
          if (res.felled) {
            this.regionManager.refreshChunkAtWorldPos(tree.x, tree.z);
          }
          return res;
        },
        onStructureChanged: () => this._syncDynamicColliders(),
        onAutoForestRebuild: (px, pz, mgr) => {
          const meta = this.parcelSystem.getOwnedParcels().find((p) => p.px === px && p.pz === pz);
          const res = this._startForestRebuildProject(px, pz, meta);
          if (res?.ok && mgr) {
            this.hud.showToast(`${mgr.displayName}가 [${meta?.name || `(${px},${pz})`}] 자동 숲 재건을 시작했습니다!`, 'gold');
          }
        },
        onSummaryFlush: (summaryText, playSound) => {
          this.hud?.showToast?.(summaryText, 'gain');
          if (playSound && this.audio?.playHarvest) this.audio.playHarvest();
          const now = performance.now();
          if (now - this._miyoPersistAt > 2500) {
            this._miyoPersistAt = now;
            this._persistState();
          }
        },
      }
    );
    this.miniMiyoSwarm.onNewMorning(this.player.position);

    // Non-combat dusk/night wildlife critters (rabbit, raccoon, fox) blocked by fence/scarecrow
    this.wildlifeManager = new WildlifeManager(
      this.worldRoot,
      this.terrain,
      this.tileGrid,
      this.parcelSystem,
      {
        onBlocked: (critter, label, wy) => {
          this.floatingText?.spawn(critter.x, wy + 1.25, critter.z, `${label} 방어!`, 'gain');
          this.hud?.showToast?.(`${label}가 들짐승(${critter.name})을 막아냈습니다!`, 'gain');
        },
        onPlayerScare: (critter, wy) => {
          this.floatingText?.spawn(critter.x, wy + 1.2, critter.z, '앗! 도망!', 'gain');
        },
        onRaid: (critter, raid, wy) => {
          this.floatingText?.spawn(critter.x, wy + 1.35, critter.z, `${critter.name} 서리...`, 'warn');
          this.hud?.showToast?.(
            `밤사이 들짐승(${critter.name})이 미보호 ${raid.label}을(를) 살짝 건드렸습니다 (울타리/허수아비로 방어)`,
            'warn'
          );
          this._persistState();
        },
      }
    );

    // 4. Day/Night Cycle + Village Night PointLight
    this.townPointLight = new THREE.PointLight(0xffc26e, 0, 68, 1.35);
    this.townPointLight.position.set(-18, this.terrain.getGroundHeight(-18, -26) + 11, -26);
    this.townPointLight.visible = false;
    this.worldRoot.add(this.townPointLight);

    this.dayNight = new DayNightCycle({
      scene: this.scene,
      skyDome: this.skyDome,
      sunLight: this.sunLight,
      hemiLight: this.hemiLight,
      ambientLight: this.ambientLight,
      townPointLight: this.townPointLight,
      onNightFactorChange: (nf) => {
        this.propFactory.setNightGlow(nf);
        this.tileGrid?.setNightGlow(nf);
        this.villageDecor?.setNightGlow(nf);
        this.parcelBuildings?.setNightGlow(nf);
      },
      onSeasonChange: (seasonDef, calInfo) => {
        this._applySeasonEnvironment(seasonDef, calInfo);
      },
      onMiddayTick: () => this._onMiddayTick(),
      onNewDay: (day, reason) => this._onNewDay(day, reason),
    });
    this.dayNight.loadState(saved?.dayNight);
    this.economy.setCalendarDay(this.dayNight.day);
    this.fishing.setSeasonEffects(getCalendarInfo(this.dayNight.day).effects);
    const initCal = getCalendarInfo(this.dayNight.day);
    this._applySeasonEnvironment(initCal.season, initCal);
    if (!saved?.economy?.featuredItemId) {
      this.economy.refreshDailyFeatured(this.dayNight.day, this.seed);
    }
    this.economy.ensureDailyQuests(this.dayNight.day, this.seed);
    this.lastTradeRank = this.economy.getTradeTier().rank;

    // 5. UI Systems (HUD, 2-Tab Hotbar, NPC Standing Shop Modal, 2D Map, Mobile Controls, F3 Debug)
    this.activeTabIdx = 0;
    this.activeSlotIdx = 0;
    this._lastActiveSlotIdx = 0;
    this.isSleeping = false;
    this.input = { forward: false, backward: false, left: false, right: false, analogX: 0, analogY: 0 };

    this.hud = new HUD(
      (idx) => this._selectSlot(idx),
      () => this._handleFishingInput(),
      () => this._toggleHotbarTab(),
      {
        onToggleCollapse: () => {
          this.tutorial.toggleCollapsed();
          this.audio.playUiClick();
          this._persistState();
        },
        onSkip: () => {
          this.tutorial.skip();
          this.audio.playUiClick();
          this.hud.showToast('개척 가이드를 숨겼습니다 (H / ? 안내서에서 다시 켜기)');
          this._persistState();
        },
        onOpenGuide: () => {
          this.audio.playUiClick();
          this._toggleGuideModal('tutorial');
        },
        onOpenCalendar: () => {
          this.audio.playUiClick();
          this._toggleCalendarModal();
        },
      }
    );
    this.npcModal = new NpcShopModal(this.economy, this.parcelSystem, {
      onOpenChange: () => this._syncModalState(),
      onSale: () => {
        this._recordTutorialFlag('soldOrShipped');
      },
      onTransaction: (msg, kind) => {
        if (kind === 'gold') this.audio.playCoin();
        else if (kind === 'warn') this.audio.playError();
        else this.audio.playUiClick();
        this.hud.showToast(msg, kind);
        this._persistState();
      },
      onParcelUnlocked: (parcel) => {
        this.audio.playCoin();
        this.hud.showToast(`영토 해금 완료! [${parcel.name}] · ${parcel.bonusLabel}`, 'gold');
        this.worldMapModal.invalidateBase();
        this._persistState();
      },
      onToggleParcelClear: (px, pz, cleared, parcel) => {
        this._applyParcelClearToggle(px, pz, cleared, parcel);
      },
      getChoppedCount: (px, pz) =>
        this.regionManager.biomePcg.countChoppedInParcel(px, pz, this.macro),
      onStartForestProject: (px, pz, parcel) => {
        this._startForestRebuildProject(px, pz, parcel);
      },
      getParcelBuildingState: (px, pz) => {
        const slot = this.parcelBuildings.getTotalSlotCount(px, pz);
        const outpostCostSpec = this.parcelBuildings.getOutpostCost();
        const buildingCostSpecs = {};
        for (const bDef of PARCEL_BUILDINGS) {
          buildingCostSpecs[bDef.id] = this.parcelBuildings.getParcelBuildingCost(bDef.id);
        }
        return {
          outpost: this.parcelBuildings.getOutpost(px, pz),
          buildings: this.parcelBuildings.getParcelBuildings(px, pz),
          slotUsed: slot.used,
          slotMax: slot.maxSlots,
          outpostCostSpec,
          buildingCostSpecs,
        };
      },
      onBuildOutpost: (px, pz, parcel) => {
        this._buildOutpostAtParcel(px, pz, parcel);
      },
      onBuildParcelBuilding: (px, pz, buildingId, parcel) => {
        this._buildParcelBuildingAtParcel(px, pz, buildingId, parcel);
      },
      onVillageUpgradeBought: (upgrade) => {
        const fp = this.villageDecor.getSlotFootprint?.(upgrade.id);
        let refundNote = '';
        if (fp) {
          const clr = this._clearOverlappingTilesForSite(fp.x, fp.z, fp.radius, upgrade.short || upgrade.name);
          if (clr.clearedCount > 0) refundNote = ` (겹친 타일 ${clr.clearedCount}칸 자동 회수)`;
        }
        this.villageDecor.syncOwned(this.economy.villageUpgrades);
        this._syncDynamicColliders();
        this.audio.playPerfectCatch();
        this.vfx.spawnBurst(this.player.position.x, this.player.position.y + 1.5, this.player.position.z, 0xffe066, 22, 5.2);
        this.floatingText.spawn(
          this.player.position.x,
          this.player.position.y + 2.3,
          this.player.position.z,
          `${upgrade.short} 완공! (${upgrade.effectTag})`,
          'gold'
        );
        this.hud.showToast(`거점 업그레이드 완공! [${upgrade.name}] · 효과: ${upgrade.effectTag}${refundNote}`, 'gold');
        this._persistState();
      },
      onNewSeedWorld: () => this._regenerateWithNewSeed(),
      getHelperState: (miyoId = null) => {
        const target = (miyoId ? this.miyoManager.getById(miyoId) : null) || this.miyoManager.getSelected();
        if (!target) return null;
        const tier = target.getTierDef();
        return {
          id: target.id,
          name: target.displayName,
          accentColor: target.accent.badge,
          level: target.level,
          mode: target.mode,
          joined: target.joined,
          autoShip: Boolean(target.autoShip),
          assignedParcel: target.assignedParcel,
          anchor: target.anchor,
          tierName: tier.name,
          perk: tier.perk,
          radius: target.getWorkRadius(),
          stats: { ...target.stats },
          woodHave: this.economy.inventory.wood || 0,
          ownedParcels: this.parcelSystem.getOwnedParcels(),
          outposts: this.parcelBuildings?.getOutposts?.() || [],
          roster: this.miyoManager.getRosterState(),
          replantSettings: this.miyoManager.getReplantSettings(),
          strollMiniMiyosEnabled: this.miyoManager.getStrollMiniMiyosEnabled(),
          miniMiyoTier: target.miniMiyoTier || 1,
          miniMiyoCapacity: target.getMiniMiyoCapacity ? target.getMiniMiyoCapacity() : 10,
          nextMiniUpgrade: target.getNextMiniMiyoUpgrade ? target.getNextMiniMiyoUpgrade() : null,
          autoForestRebuild: Boolean(target.autoForestRebuild),
          miniQueueStatus:
            target.mode === 'staff' && target.assignedParcel
              ? this.miniMiyoSwarm?.getQueueStatus?.(target.assignedParcel)
              : this.miniMiyoSwarm?.getQueueStatus?.('follow'),
        };
      },
      onHelperSelect: (miyoId) => {
        if (this.miyoManager.setSelectedId(miyoId)) {
          const sel = this.miyoManager.getSelected();
          if (sel && this.npcModal.currentNpc?.shopType === 'helper') {
            this.npcModal.currentNpc = sel.def;
          }
        }
      },
      onHelperRecruit: () => {
        const res = this.miyoManager.recruitClone(this.player.position, this.player.yaw);
        if (!res.ok) {
          this.audio.playError();
          this.hud.showToast(res.reason, 'warn');
          return res;
        }
        this.audio.playPerfectCatch();
        this.vfx.spawnBurst(res.clone.position.x, res.clone.position.y + 1.4, res.clone.position.z, res.clone.accent.ribbon, 18, 4.8);
        this.floatingText.spawn(
          res.clone.position.x,
          res.clone.position.y + 2.3,
          res.clone.position.z,
          `${res.clone.displayName} 영입!`,
          'gold'
        );
        this.hud.showToast(
          `${res.clone.displayName} 복제 영입 완료! (-${res.spec.cost.gold.toLocaleString()}G, 목재 -${res.spec.cost.wood})`,
          'gold'
        );
        if (this.npcModal.currentNpc?.shopType === 'helper') {
          this.npcModal.currentNpc = res.clone.def;
        }
        this._persistState();
        return res;
      },
      onHelperJoin: (miyoId = null) => {
        const target = (miyoId ? this.miyoManager.getById(miyoId) : null) || this.miyoManager.getSelected();
        if (target?.join()) {
          this.audio.playPerfectCatch();
          this.vfx.spawnBurst(target.position.x, target.position.y + 1.4, target.position.z, 0x9ed4ff, 14, 4.2);
          this.hud.showToast(`${target.displayName}가 개척 조수로 합류했습니다!`, 'gold');
          this._persistState();
        }
      },
      onHelperModeChange: (modeId, miyoId = null) => {
        const target = (miyoId ? this.miyoManager.getById(miyoId) : null) || this.miyoManager.getSelected();
        if (!target) return;
        if (modeId === 'staff') {
          let px = 0;
          let pz = 0;
          if (target.assignedParcel) {
            const parts = target.assignedParcel.split(',').map(Number);
            if (Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
              px = parts[0];
              pz = parts[1];
            }
          } else {
            const [cpx, cpz] = [
              Math.round(this.player.position.x / WORLD_CONFIG.PARCEL_SIZE),
              Math.round(this.player.position.z / WORLD_CONFIG.PARCEL_SIZE),
            ];
            if (this.parcelSystem.isParcelOwned(cpx, cpz)) {
              px = cpx;
              pz = cpz;
            }
          }
          this._assignMiyoAsOutpostStaff(target.id, px, pz);
          return;
        }
        this.parcelBuildings?.unassignStaffMiyo?.(target.id);
        const res = target.setMode(modeId, this.player.position);
        if (res.ok) {
          this.audio.playUiClick();
          const msg =
            modeId === 'zone'
              ? `${target.displayName}: [구획 전담] 지정 완료 (반경 ${target.getWorkRadius()}u)`
              : `${target.displayName} 모드 변경: [${res.mode.label}]`;
          this.hud.showToast(msg, 'gain');
          this._persistState();
        }
      },
      onHelperAssignStaff: (miyoId, px, pz) => {
        this._assignMiyoAsOutpostStaff(miyoId, px, pz);
      },
      onHelperUpgradeMiniMiyo: (miyoId = null) => {
        const target = (miyoId ? this.miyoManager.getById(miyoId) : null) || this.miyoManager.getSelected();
        if (!target) return;
        const res = target.upgradeMiniMiyoTier();
        if (!res.ok) {
          this.audio.playError();
          this.hud.showToast(res.reason, 'warn');
          return;
        }
        this.audio.playPerfectCatch();
        this.vfx.spawnBurst(target.position.x, target.position.y + 1.5, target.position.z, 0xf29ce6, 18, 4.8);
        this.hud.showToast(
          `${target.displayName} 작은 미요 증원 완료! [${res.upgrade.name}]`,
          'gold'
        );
        this._persistState();
      },
      onHelperAutoForestToggle: (enabled, miyoId = null) => {
        const target = (miyoId ? this.miyoManager.getById(miyoId) : null) || this.miyoManager.getSelected();
        if (!target) return;
        target.setAutoForestRebuild(enabled);
        this.audio.playUiClick();
        this.hud.showToast(
          enabled
            ? `${target.displayName} 자동 숲 재건 ON (벌목 누적 시 자동 실행)`
            : `${target.displayName} 자동 숲 재건 OFF`,
          'gain'
        );
        this._persistState();
      },
      onHelperStrollMinisToggle: (enabled) => {
        const next = this.miyoManager.setStrollMiniMiyosEnabled(enabled);
        this.audio.playUiClick();
        this.hud.showToast(
          next
            ? '산책 동행 작은 미요 ON — 산책 모드에서 작은 미요도 함께 따라다닙니다!'
            : '산책 동행 작은 미요 OFF — 산책 시 큰 미요만 조용히 동행합니다',
          'gain'
        );
        this._persistState();
      },
      onHelperAssignParcel: (miyoId, px, pz) => {
        const target = this.miyoManager.getById(miyoId) || this.miyoManager.getSelected();
        if (!target) return;
        if (!this.parcelSystem.isParcelOwned(px, pz)) {
          this.audio.playError();
          this.hud.showToast('소유한 구획에만 배치할 수 있습니다.', 'warn');
          return;
        }
        this.parcelBuildings?.unassignStaffMiyo?.(target.id);
        const res = target.assignToParcel(px, pz, 'zone', true);
        if (res.ok) {
          const pName = this.parcelSystem.getOwnedParcels().find((p) => p.px === px && p.pz === pz)?.name || `(${px},${pz})`;
          this.audio.playBuild();
          this.hud.showToast(`${target.displayName} → [${pName}] 구획 전담 배치 완료!`, 'gain');
          this._persistState();
        }
      },
      onHelperSetAnchor: (miyoId = null) => {
        const target = (miyoId ? this.miyoManager.getById(miyoId) : null) || this.miyoManager.getSelected();
        if (!target) return;
        target.setAnchorHere(this.player.position);
        this.audio.playUiClick();
        this.hud.showToast(`${target.displayName} 구획 전담 위치를 현재 자리로 지정했습니다.`, 'gain');
        this._persistState();
      },
      onHelperAutoShipToggle: (enabled, miyoId = null) => {
        const target = (miyoId ? this.miyoManager.getById(miyoId) : null) || this.miyoManager.getSelected();
        if (!target) return;
        target.setAutoShip(enabled);
        this.audio.playUiClick();
        this.hud.showToast(
          enabled
            ? `${target.displayName} 자동출하 ON (본인 수확 작물·어획 초과분만 투입)`
            : `${target.displayName} 자동출하 OFF (모든 수확물 가방 보관)`,
          'gain'
        );
        this._persistState();
      },
      onHelperReplantPauseToggle: (paused) => {
        const next = this.miyoManager.setAutoReplantPaused(paused);
        this.audio.playUiClick();
        this.hud.showToast(
          next
            ? '자동 재파종 일시정지 — 미요가 씨앗을 사용하지 않습니다'
            : '자동 재파종 재개 — 빈 밭(기억 작물)에 씨앗 입고 시 자동 파종',
          next ? 'warn' : 'gain'
        );
        this._persistState();
      },
      onHelperSeedReserveChange: (qty) => {
        const next = this.miyoManager.setSeedReserveQty(qty);
        this.audio.playUiClick();
        this.hud.showToast(
          next > 0
            ? `씨앗 가방 예비분 ${next}개 보호 설정 (초과분만 미요 자동 파종)`
            : '씨앗 예비분 해제 — 보유 씨앗 전량 미요 자동 파종 허용',
          'gain'
        );
        this._persistState();
      },
      onHelperSummon: (miyoId = null) => {
        const target = (miyoId ? this.miyoManager.getById(miyoId) : null) || this.miyoManager.getSelected();
        if (!target) return;
        target.summonToPlayer(this.player.position, this.player.yaw);
        this.audio.playUiClick();
        this.hud.showToast(`${target.displayName}를 곁으로 불렀습니다!`, 'gain');
        this._persistState();
      },
      onHelperUpgrade: (miyoId = null) => {
        const target = (miyoId ? this.miyoManager.getById(miyoId) : null) || this.miyoManager.getSelected();
        if (!target) return;
        const res = target.upgradeLevel();
        if (!res.ok) {
          this.audio.playError();
          this.hud.showToast(res.reason, 'warn');
          return;
        }
        this.audio.playPerfectCatch();
        this.vfx.spawnBurst(target.position.x, target.position.y + 1.4, target.position.z, 0x9ed4ff, 18, 4.8);
        this.floatingText.spawn(
          target.position.x,
          target.position.y + 2.3,
          target.position.z,
          `${target.displayName} ${res.upgrade.name}!`,
          'gold'
        );
        this.hud.showToast(`${target.displayName} 업그레이드 완료! [${res.upgrade.name}] (${res.upgrade.perk})`, 'gold');
        this._persistState();
      },
    });

    this.worldMapModal = new WorldMapModal(
      this.macro,
      this.terrain,
      this.parcelSystem,
      this.tileGrid,
      this.collision,
      {
        onOpenChange: () => this._syncModalState(),
        getParcelPrice: (basePrice, ownedCount = this.parcelSystem.getOwnedCount()) =>
          this.economy.getParcelDiscountedPrice(basePrice, this.economy.currentDay, ownedCount),
        getParcelBuildings: (px, pz) => this.parcelBuildings?.getParcelBuildings?.(px, pz) || [],
        getChoppedCount: (px, pz) =>
          this.regionManager.biomePcg.countChoppedInParcel(px, pz, this.macro),
        onToggleParcelClear: (px, pz, cleared, parcel) => {
          this._applyParcelClearToggle(px, pz, cleared, parcel);
        },
        onStartForestProject: (px, pz, parcel) => {
          this._startForestRebuildProject(px, pz, parcel);
        },
        onWarpToOutpost: (op) => {
          if (!op) return;
          this.audio.playCoin();
          const wx = op.warpX ?? op.x;
          const wz = op.warpZ ?? op.z + 6.4;
          this._snapFloatingOrigin(wx, wz);
          this.regionManager.updateStreaming(wx, wz, true);
          this.player.teleportTo(wx, wz);
          this.miyoManager?.summonFollowing(this.player.position, this.player.yaw);
          const wy = this.terrain.getHeight(wx, wz);
          this.vfx.spawnBurst(wx, wy + 1.0, wz, 0xffd27a, 16, 4.6);
          this.floatingText.spawn(wx, wy + 1.9, wz, `${op.name} 도착`, 'gold');
          this.hud.showToast(`[${op.name}] 앞으로 워프했습니다!`, 'gain');
          this._persistState();
        },
        onUnlockParcel: (parcel) => {
          const basePrice = parcel.basePrice ?? parcel.price;
          const ownedBefore = this.parcelSystem.getOwnedCount();
          const finalPrice = this.economy.getParcelDiscountedPrice(
            basePrice,
            this.economy.currentDay,
            ownedBefore
          );
          if (this.economy.gold < finalPrice) {
            this.audio.playError();
            this.hud.showToast(`골드가 부족합니다 (필요: ${finalPrice} G)`, 'warn');
            return;
          }
          this.economy.gold -= finalPrice;
          this.parcelSystem.unlockParcel(parcel.px, parcel.pz);
          this.audio.playCoin();
          this.hud.showToast(`영토 해금 완료! [${parcel.name}] · ${parcel.bonusLabel}`, 'gold');
          this.worldMapModal.invalidateBase();
          this._persistState();
        },
        onWarpHome: () => {
          this.audio.playUiClick();
          const sp = this.macro.spawnPoint;
          this._snapFloatingOrigin(sp.x, sp.z);
          this.regionManager.updateStreaming(sp.x, sp.z, true);
          this.player.teleportTo(sp.x, sp.z);
          this.miyoManager?.summonFollowing(this.player.position, this.player.yaw);
          this.hud.showToast('강변 개척 마을 거점으로 이동했습니다.', 'gain');
        },
        onWarpToObelisk: (ob) => {
          if (!ob) return;
          this.audio.playCoin();
          this.regionManager.updateStreaming(ob.wx, ob.wz, true);
          const safe =
            Number.isFinite(ob.tx) && Number.isFinite(ob.tz)
              ? this.tileGrid.findSafeWarpPosition(ob.tx, ob.tz, this.collision)
              : { warpX: ob.warpX ?? ob.wx, warpZ: ob.warpZ ?? ob.wz + 2.5 };
          const wx = safe.warpX;
          const wz = safe.warpZ;
          this._snapFloatingOrigin(wx, wz);
          this.regionManager.updateStreaming(wx, wz, true);
          this.player.teleportTo(wx, wz);
          this.miyoManager?.summonFollowing(this.player.position, this.player.yaw);
          const wy = this.terrain.getHeight(wx, wz);
          this.vfx.spawnBurst(wx, wy + 1.0, wz, 0x6cf0ff, 16, 4.6);
          this.floatingText.spawn(wx, wy + 1.9, wz, `${ob.name} 도착`, 'ore');
          this.hud.showToast(`[${ob.name}] 앞으로 워프했습니다!`, 'gain');
          this._persistState();
        },
        onOpenSaveTransfer: () => this._openSaveTransferModal(),
        onNewSeedWorld: () => this._regenerateWithNewSeed(),
      }
    );

    this.saveTransferModal = new SaveTransferModal(this.saveSystem, {
      onOpenChange: () => this._syncModalState(),
      onBeforeExport: () => this._persistState(),
      onToast: (msg, kind) => this.hud.showToast(msg, kind),
    });

    this.morningReportModal = new MorningReportModal({
      onOpenChange: () => this._syncModalState(),
    });

    this.calendarModal = new CalendarModal(() => this.dayNight.day, {
      onOpenChange: () => this._syncModalState(),
    });

    this.shippingBinModal = new ShippingBinModal(this.economy, {
      onOpenChange: () => this._syncModalState(),
      onChanged: (msg, kind) => {
        if (this.economy.getShippingSummary().totalCount > 0) {
          this._recordTutorialFlag('soldOrShipped');
        }
        if (msg) {
          this.audio.playUiClick();
          this.hud.showToast(msg, kind || 'gain');
        }
        this._persistState();
      },
    });

    this.guideModal = new GuideModal(this.tutorial, {
      onOpenChange: () => this._syncModalState(),
      onToggleTutorialSkipped: () => {
        if (this.tutorial.skipped) {
          this.tutorial.restore();
          this.hud.showToast('HUD 튜토리얼 카드를 다시 표시합니다.', 'gain');
        } else {
          this.tutorial.skip();
          this.hud.showToast('HUD 튜토리얼 카드를 숨겼습니다.');
        }
        this._persistState();
      },
    });
    this._registerSeasonGuideTab();
    this._registerMiyoGuideTab();

    this.mobileControls = new MobileControls(this.input, {
      onUserGesture: () => this.audio.unlockAndStart(),
      onUseTool: () => this._useActiveHotbarSlot(),
      onJump: () => this.player.tryJump(),
      onInteract: () => this._handleInteract(),
      onOpenMap: () => this._toggleWorldMap(),
      onOpenGuide: () => this._toggleGuideModal(),
      onOpenSaveTransfer: () => this._openSaveTransferModal(),
      onZoom: (delta) => this.cameraController.zoomBy(delta),
      onToggleBgm: () => {
        const muted = this.audio.toggleMute();
        this.mobileControls.syncBgmMuted(muted);
        this.hud.showToast(muted ? '오디오 음소거' : '오디오 재생');
      },
      onTouchModeChange: (enabled) => {
        this.cameraController.setTouchMode(enabled);
        this.hud.setPointerLocked(this.cameraController.isLocked, this._isAnyModalOpen(), enabled);
      },
      onCameraInvertChange: (key, val) => {
        this.cameraController[key] = val;
        this._persistState();
      },
      onCameraPopoverToggle: (opened) => {
        if (opened) this.cameraController.unlockPointer();
      },
      onTogglePointerLock: () => {
        if (this.cameraController.isLocked) {
          this.cameraController.unlockPointer();
          this.hud.showToast('포인터 잠금 해제 (우클릭 드래그로 회전)');
        } else {
          this.cameraController.requestLock();
        }
      },
    });
    this.mobileControls.syncCameraInvertSettings(this.cameraController.getInvertSettings());
    this.cameraController.setTouchMode(this.mobileControls.touchMode);
    this._hasEverLocked = false;
    this._directTargetFlash = null;
    this._raycaster = new THREE.Raycaster();
    this._rayNdcTmp = new THREE.Vector2();
    this._fwdAimTmp = new THREE.Vector3();

    this.cameraController.onLockChange = (locked) => {
      if (locked) {
        this._hasEverLocked = true;
        this.audio.unlockAndStart();
        this.mobileControls.closeCameraPopover();
      }
      this.hud.setPointerLocked(locked, this._isAnyModalOpen(), this.mobileControls.touchMode);
    };
    this.cameraController.onCanvasTap = (clientX, clientY) => {
      this._handleCanvasDirectTap(clientX, clientY);
    };
    this.cameraController.onDesktopClick = (clientX, clientY) => {
      this._handleDesktopCanvasClick(clientX, clientY);
    };
    this.hud.setPointerLocked(false, false, this.mobileControls.touchMode);

    this.debugOverlay = new DebugOverlay((visible) =>
      this.regionManager.setDebugAnchorsVisible(visible)
    );

    this.clock = new THREE.Clock();
    this.elapsedTime = 0;
    this.lastBgmText = '';

    this._bindInputs();
    this._selectSlot(0, false);

    window.__GAME__ = this;
    this._animate();
  }

  _createSkyDome(palette) {
    const geom = new THREE.SphereGeometry(600, 24, 16);
    const sunDir = new THREE.Vector3(60, 95, 48).normalize();
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      fog: false,
      depthWrite: false,
      uniforms: {
        uZenith: { value: new THREE.Color(palette.skyZenith) },
        uMid: { value: new THREE.Color(palette.skyMid) },
        uHorizon: { value: new THREE.Color(palette.fogColor) },
        uSunGlow: { value: new THREE.Color(palette.sunGlowColor) },
        uSunDir: { value: sunDir },
        uNightFactor: { value: 0.0 },
      },
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uZenith;
        uniform vec3 uMid;
        uniform vec3 uHorizon;
        uniform vec3 uSunGlow;
        uniform vec3 uSunDir;
        uniform float uNightFactor;
        varying vec3 vDir;

        float starHash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }

        void main() {
          vec3 d = normalize(vDir);
          float h = clamp(d.y, 0.0, 1.0);
          vec3 sky = mix(uHorizon, uMid, smoothstep(0.0, 0.22, h));
          sky = mix(sky, uZenith, smoothstep(0.18, 0.72, h));
          float sunDot = max(dot(d, uSunDir), 0.0);
          float halo = pow(sunDot, 7.0) * 0.26 + pow(sunDot, 96.0) * 0.55;
          float horizonBand = (1.0 - smoothstep(0.0, 0.28, h)) * pow(sunDot, 2.5) * 0.22;
          sky += uSunGlow * (halo + horizonBand) * (1.0 - uNightFactor * 0.65);

          if (uNightFactor > 0.15 && h > 0.08) {
            vec2 starUv = vec2(atan(d.x, d.z) * 28.0, asin(clamp(d.y, -1.0, 1.0)) * 56.0);
            vec2 cell = floor(starUv);
            vec2 frac = fract(starUv) - 0.5;
            if (starHash(cell) > 0.965) {
              float star = smoothstep(0.18, 0.02, length(frac)) * smoothstep(0.08, 0.35, h);
              sky += vec3(0.88, 0.93, 1.0) * star * uNightFactor * 0.95;
            }
          }
          gl_FragColor = vec4(sky, 1.0);
        }
      `,
    });
    const dome = new THREE.Mesh(geom, mat);
    dome.renderOrder = -20;
    return dome;
  }

  _setupLights(palette) {
    this.ambientLight = new THREE.AmbientLight(palette.ambientLight, palette.ambientIntensity);
    this.scene.add(this.ambientLight);

    this.hemiLight = new THREE.HemisphereLight(
      palette.hemiSky,
      palette.hemiGround,
      palette.hemiIntensity
    );
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(palette.sunColor, palette.sunIntensity);
    this.sunLight.position.set(60, 95, 48);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 260;
    const d = 68;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);
  }

  _syncChunkVisibility() {
    const isVisible = (wx, wz) => this.regionManager.isWorldPosInActiveChunks(wx, wz);
    this.oreManager?.setChunkVisibilityFilter?.(isVisible);
    this.tileGrid?.setChunkVisibilityFilter?.(isVisible);
    this.parcelBuildings?.updateChunkVisibility?.(isVisible);
    this.villageDecor?.updateChunkVisibility?.(isVisible);
  }

  _clearOverlappingTilesForSite(wx, wz, radius, _siteLabel = '') {
    if (!this.tileGrid?.clearTilesInArea) return { clearedCount: 0, refunded: {} };
    return this.tileGrid.clearTilesInArea(wx, wz, radius, this.economy.inventory);
  }

  _syncDynamicColliders() {
    const list = [
      ...this.tileGrid.getShippingBinColliders(),
      ...this.tileGrid.getTreeColliders(),
      ...this.tileGrid.getInfraColliders(),
      ...(this.villageDecor ? this.villageDecor.getActiveColliders() : []),
      ...(this.parcelBuildings ? this.parcelBuildings.getActiveColliders() : []),
      ...this.oreManager.getActiveColliders(),
      ...this.npcManager.getColliders(),
      { type: 'box', x: this.macro.bedSpot.x, z: this.macro.bedSpot.z, halfW: 0.85, halfD: 1.25, yaw: 0 },
    ];
    this.collision.setDynamicColliders(list);
  }

  _snapFloatingOrigin(wx, wz) {
    this.renderOrigin.x = Math.round(wx);
    this.renderOrigin.z = Math.round(wz);
    this.worldRoot.position.set(-this.renderOrigin.x, 0, -this.renderOrigin.z);
    this.cameraController.setRenderOrigin(this.renderOrigin.x, this.renderOrigin.z);
  }

  _updateFloatingOrigin() {
    const dx = this.player.position.x - this.renderOrigin.x;
    const dz = this.player.position.z - this.renderOrigin.z;
    if (Math.hypot(dx, dz) > WORLD_CONFIG.FLOATING_ORIGIN_THRESHOLD) {
      this._snapFloatingOrigin(this.player.position.x, this.player.position.z);
    }
  }

  _applySeasonEnvironment(seasonDef, calInfo = null) {
    if (!seasonDef) return;
    this.terrain?.setSeasonTint(seasonDef.terrainTint, seasonDef.waterTint);
    this.seasonWeather?.setMode(seasonDef.weather || 'none');
    if (calInfo && this.fishing) {
      this.fishing.setSeasonEffects(calInfo.effects);
    }
  }

  _registerSeasonGuideTab() {
    this.guideModal?.registerTab({
      id: 'seasons',
      label: '계절 · 행사',
      icon: 'quest',
      render: () => {
        const cur = getCalendarInfo(this.dayNight?.day || 1);
        const evRows = SEASON_EVENT_LIST.map((ev) => {
          const s = SEASONS[ev.seasonIndex];
          const wLbl = ev.weeks.length > 1 ? `W${ev.weeks[0]}~W${ev.weeks[ev.weeks.length - 1]}` : `W${ev.weeks[0]}`;
          return `
            <div class="gd-row">
              <strong style="color:${ev.accent}">${ev.icon} ${s.name} ${wLbl} · ${ev.name}</strong>
              <span>${ev.summary}</span>
            </div>
          `;
        }).join('');
        return `
          <div class="gd-section">
            <div class="gd-sec-title">4계절 × 4주 캘린더 (현재: ${cur.fullLabel})</div>
            <div class="gd-note">침대에서 수면 1회 = 1주가 경과합니다. 1년은 봄·여름·가을·겨울 각 4주(총 16주)로 순환하며, 계절마다 하늘·지형 톤과 날씨가 변합니다.</div>
          </div>
          <div class="gd-section">
            <div class="gd-sec-title">4대 정기 행사 & 혹한기 안내</div>
            <div class="gd-list">${evRows}</div>
          </div>
          <div class="gd-section">
            <div class="gd-sec-title">시세 & 예고 팁</div>
            <div class="gd-list">
              <div class="gd-row"><strong>상단 캘린더 칩 클릭</strong><span>언제든 16주 연간 일정표와 다음 행사 D-N주를 확인할 수 있습니다.</span></div>
              <div class="gd-row"><strong>출하함 행사 정산 보장</strong><span>행사 주간 밤에 출하함에 투입한 품목은 다음 날 아침에도 행사 배율이 적용됩니다.</span></div>
              <div class="gd-row"><strong>혹한기 사전 예고</strong><span>가을 W3~겨울 W2부터 미리 예고됩니다. 겨울 W3~W4에는 노지 작물 대신 광산(채광+1, 시세 1.5×)과 낚시를 즐기세요!</span></div>
            </div>
          </div>
        `;
      },
    });
  }

  _registerMiyoGuideTab() {
    this.guideModal?.registerTab({
      id: 'miyo',
      label: '미요 · 지부',
      icon: 'wheat_seed',
      render: () => {
        const tier = this.miyo?.getTierDef?.() || { name: 'Lv.1 견습 조수', perk: '' };
        const mode = this.miyo?.getModeDef?.() || { label: '동행 보조' };
        const count = this.miyoManager?.getCount?.() || 1;
        return `
          <div class="gd-section">
            <div class="gd-sec-title">동행·복제 조수 '미요 A~Z' (현재 ${count}/26명 · ${tier.name} · ${mode.label})</div>
            <div class="gd-note">골드와 목재를 투자해 최대 26명(<strong>미요 A~Z</strong>)까지 복제 영입할 수 있습니다! 가까이 가서 <strong>F</strong>(또는 탭/클릭)로 모드 전환·구획 배치·강화·복제를 관리하세요.</div>
          </div>
          <div class="gd-section">
            <div class="gd-sec-title">4가지 행동 모드</div>
            <div class="gd-grid-2">
              <div class="gd-card"><strong>동행 보조</strong><div class="gd-badge cyan">기본</div><div class="gd-sub">반경 16u(Lv.3: 22u) 내 익은 작물·찬 통발을 자동 수거합니다.</div></div>
              <div class="gd-card"><strong>구획 전담</strong><div class="gd-badge gold">자동 정산</div><div class="gd-sub">지정 구획 반경 28~42u에 상주하며 원격 수면 정산 + 출하 투입!</div></div>
              <div class="gd-card"><strong>지부 관리인</strong><div class="gd-badge">4탭 통합</div><div class="gd-sub">외곽 개척 지부에 배치하면 매입·대장간·토지·미요 4탭 통합 상점을 대행!</div></div>
              <div class="gd-card"><strong>산책 동행</strong><div class="gd-badge">휴식</div><div class="gd-sub">작업하지 않고 곁에서 조용히 마을 풍경을 함께 감상합니다.</div></div>
            </div>
          </div>
          <div class="gd-section">
            <div class="gd-sec-title">조수 레벨 & 외곽 개척 지부 연동</div>
            <div class="gd-list">
              <div class="gd-row"><strong>Lv.1 견습 조수 (기본)</strong><span>가이드 3단계 완료 또는 수동 합류! 작물 수확 · 통발 수거 (거래 점수 0.5×)</span></div>
              <div class="gd-row"><strong>Lv.2 숙련 조수 (850G)</strong><span>수확 자리 자동 재파종(혹한기 제외) · 이동/작업 속도 UP</span></div>
              <div class="gd-row"><strong>Lv.3 수석 조수 (2,400G)</strong><span>광맥 채광 · 벌목(목재) 보조 · 출하함 자동 투입 · 반경 확대</span></div>
              <div class="gd-row"><strong>개척 기념비 시너지</strong><span>구획에 <strong>개척 기념비</strong>를 세우면 소속 구획 미요 작업속도 +30% & 전역 출하 +2% (최대 +20%)!</span></div>
            </div>
          </div>
        `;
      },
    });
  }

  _isAnyModalOpen() {
    return (
      this.npcModal.isOpen ||
      this.worldMapModal.isOpen ||
      Boolean(this.morningReportModal?.isOpen) ||
      Boolean(this.guideModal?.isOpen) ||
      Boolean(this.calendarModal?.isOpen) ||
      Boolean(this.shippingBinModal?.isOpen) ||
      Boolean(this.saveTransferModal?.isOpen)
    );
  }

  _closeAllModalsExcept(keep = null) {
    if (keep !== 'npc' && this.npcModal.isOpen) this.npcModal.close();
    if (keep !== 'map' && this.worldMapModal.isOpen) this.worldMapModal.close();
    if (keep !== 'morning' && this.morningReportModal?.isOpen) this.morningReportModal.close();
    if (keep !== 'guide' && this.guideModal?.isOpen) this.guideModal.close();
    if (keep !== 'calendar' && this.calendarModal?.isOpen) this.calendarModal.close();
    if (keep !== 'shipping' && this.shippingBinModal?.isOpen) this.shippingBinModal.close();
    if (keep !== 'saveTransfer' && this.saveTransferModal?.isOpen) this.saveTransferModal.close();
  }

  _openSaveTransferModal() {
    this._closeAllModalsExcept('saveTransfer');
    this.saveTransferModal?.open();
  }

  _syncModalState() {
    const open = this._isAnyModalOpen();
    document.body.classList.toggle('modal-open', open);
    if (open) {
      if (this.fishing.isActive) this.fishing.cancel('');
      this.mobileControls.resetJoystick();
      this.mobileControls.closeCameraPopover();
    }
    this.cameraController.setModalOpen(open);
    this.hud.setPointerLocked(this.cameraController.isLocked, open, this.mobileControls.touchMode);
  }

  _toggleWorldMap() {
    this._closeAllModalsExcept('map');
    this.worldMapModal.toggle({
      playerPos: this.player.position,
      playerYaw: this.player.yaw,
      miyos: this.miyoManager?.getMapMarkers?.() || [],
      outposts: this.parcelBuildings?.getOutposts?.() || [],
    });
  }

  _toggleGuideModal(tabId = null) {
    this._closeAllModalsExcept('guide');
    if (this.guideModal?.isOpen && !tabId) {
      this.guideModal.close();
      return;
    }
    this.guideModal?.open(tabId);
  }

  _toggleCalendarModal() {
    this._closeAllModalsExcept('calendar');
    this.calendarModal?.toggle();
  }

  _recordTutorialFlag(flagName) {
    if (!this.tutorial) return;
    const completed = this.tutorial.recordFlag(flagName);
    if (flagName === 'harvestedWheat' && this.miyo && !this.miyo.joined) {
      if (this.miyo.join()) {
        this.vfx.spawnBurst(this.miyo.position.x, this.miyo.position.y + 1.4, this.miyo.position.z, 0x9ed4ff, 14, 4.2);
        this.hud.showToast('미요가 개척 조수로 합류했습니다! (F로 지시·모드 변경)', 'gain');
      }
    }
    if (!completed || completed.length === 0) return;

    let totalReward = 0;
    for (const step of completed) {
      totalReward += step.rewardGold || 0;
    }
    if (totalReward > 0) {
      this.economy.gold += totalReward;
      this.economy.stats.totalEarned = (this.economy.stats.totalEarned || 0) + totalReward;
    }
    const last = completed[completed.length - 1];
    this.audio.playCoin();
    if (this.player) {
      this.floatingText.spawn(
        this.player.position.x,
        this.player.position.y + 2.2,
        this.player.position.z,
        `가이드 +${totalReward}G`,
        'gold'
      );
    }
    if (last.allDoneAfter) {
      this.hud.showToast(`개척 가이드 7단계 완주! 축하 보상 +${totalReward} G`, 'gold');
    } else if (completed.length === 1) {
      this.hud.showToast(`가이드 완료: ${last.short} (+${totalReward}G)`, 'gold');
    } else {
      this.hud.showToast(`가이드 ${completed.length}단계 연속 완료! (+${totalReward}G)`, 'gold');
    }
    if (this.guideModal?.isOpen) this.guideModal.render();
  }

  _computeContextHint(activeSlot, cursorEval, inter, liveAim) {
    if (this.fishing.isActive || !activeSlot) return null;
    const slotId = activeSlot.id;

    // 1. Check targeted tile for mismatched tool tips (ripe crop / ready trap / empty tilled soil)
    if (cursorEval && Number.isFinite(cursorEval.tx) && Number.isFinite(cursorEval.tz)) {
      const tile = this.tileGrid.getTile(cursorEval.tx, cursorEval.tz);
      if (tile) {
        const isRipeCrop =
          (tile.obj === 'wheat' && tile.stage >= 2) ||
          tile.obj === 'pumpkin_fruit' ||
          (tile.obj === 'apple_tree' && tile.stage >= 3);
        if (isRipeCrop && slotId !== 'scythe') {
          return { text: '익은 작물! [2] 낫으로 수확', mode: 'tip' };
        }
        if (tile.obj === 'fish_trap' && tile.stage >= 1 && slotId !== 'scythe') {
          return { text: '통발 가득! [F] 또는 [2] 낫으로 수거', mode: 'tip' };
        }
        if (tile.floor === 'tilled_soil' && !tile.obj) {
          if (slotId === 'hoe') {
            return { text: '빈 경작지 · [4~6] 씨앗을 심어보세요', mode: 'tip' };
          }
          if (slotId === 'scythe') {
            return { text: '빈 경작지 · [4~6] 씨앗 심기 / 사용: 철거', mode: 'tip' };
          }
        }
      }
    }

    // 2. If standing at a pier fishing spot and tool has no valid tile action
    if (inter?.kind === 'fishing' && (!cursorEval || !cursorEval.valid)) {
      const rem = this.fishing.getRemainingCatches(inter.target.tx, inter.target.tz);
      if (rem > 0) return { text: '[F] 낚시 시작', mode: 'interact' };
      return { text: '이번 주 어장 소진 · 수면 후 회복', mode: 'warn' };
    }

    // 3. If standing near an unmined ore vein with wrong tool (only when no valid placement/harvest hint)
    if (slotId !== 'pickaxe' && (!cursorEval || !cursorEval.valid || slotId === 'hoe')) {
      const fwdXZ = this._fwdAimTmp.set(Math.sin(this.player.yaw), 0, Math.cos(this.player.yaw));
      const preferPos = liveAim ? { x: liveAim.wx, z: liveAim.wz } : null;
      const nearbyOre = this.oreManager.findBestMineable(this.player.position, fwdXZ, 4.0, preferPos);
      if (nearbyOre && this.parcelSystem.isWorldPosOwned(nearbyOre.x, nearbyOre.z)) {
        return { text: '광맥 발견! [3] 곡괭이로 채광', mode: 'tip' };
      }
    }

    return null;
  }

  _getVisibleSlots() {
    const tab = HOTBAR_TABS[this.activeTabIdx] || HOTBAR_TABS[0];
    return [...FIXED_TOOL_SLOTS, ...tab.slots];
  }

  _getActiveSlot() {
    if (this.activeSlotIdx < 0) return null;
    return this._getVisibleSlots()[this.activeSlotIdx] || null;
  }

  _toggleHotbarTab(playSound = true) {
    const nextIdx = (this.activeTabIdx + 1) % HOTBAR_TABS.length;
    this._setHotbarTab(nextIdx, playSound);
  }

  _setHotbarTab(tabIdx, playSound = true) {
    this.activeTabIdx = ((tabIdx % HOTBAR_TABS.length) + HOTBAR_TABS.length) % HOTBAR_TABS.length;
    const slots = this._getVisibleSlots();
    if (this.activeSlotIdx >= slots.length) this.activeSlotIdx = slots.length - 1;
    this.hud.setHotbarTab(this.activeTabIdx);
    const slot = this._getActiveSlot();
    this.player.setEquippedTool(slot ? slot.id : 'barehand');
    if (playSound) {
      this.audio.playUiClick();
      const tab = HOTBAR_TABS[this.activeTabIdx];
      this.hud.flashCursorHint(`핫바 전환: [${tab.label}]`, 'tip', 1200);
    }
    if (this.activeTabIdx === 1) {
      this._recordTutorialFlag('openedInfra');
      this._persistState();
    }
  }

  _selectSlot(idx, playSound = true) {
    const slots = this._getVisibleSlots();
    if (idx === -1) {
      // Barehand button / key 0/` toggles between barehand and previous tool
      if (this.activeSlotIdx === -1) {
        const restoreIdx = Math.max(0, Math.min(slots.length - 1, this._lastActiveSlotIdx || 0));
        this.activeSlotIdx = restoreIdx;
        this.player.setEquippedTool(slots[restoreIdx].id);
        if (playSound) this.audio.playUiClick();
      } else {
        this._lastActiveSlotIdx = this.activeSlotIdx;
        this.activeSlotIdx = -1;
        this.player.setEquippedTool('barehand');
        if (playSound) {
          this.audio.playUiClick();
          this.hud.flashCursorHint('맨손 모드 — 산책 · 풍경 감상 (F 상호작용)', 'tip', 1400);
        }
      }
      return;
    }
    if (idx < 0 || idx >= slots.length) return;
    // Clicking/pressing the already-active slot cleanly puts the tool away (barehand)
    if (playSound && idx === this.activeSlotIdx) {
      this._lastActiveSlotIdx = idx;
      this.activeSlotIdx = -1;
      this.player.setEquippedTool('barehand');
      this.audio.playUiClick();
      this.hud.flashCursorHint('맨손 모드 — 산책 · 풍경 감상 (F 상호작용)', 'tip', 1400);
      return;
    }
    this.activeSlotIdx = idx;
    this._lastActiveSlotIdx = idx;
    const slot = slots[idx];
    this.player.setEquippedTool(slot.id);
    if (playSound) this.audio.playUiClick();
  }

  _handleFishingInput() {
    if (this._isAnyModalOpen() || this.isSleeping) return false;
    if (!this.fishing.isActive) return false;
    const res = this.fishing.handleInput();
    return Boolean(res.handled);
  }

  /**
   * Fast terrain/pier/ore raycast from NDC coords (returns world-space hit point & tile coords).
   */
  _raycastNDC(ndcX, ndcY, slotId = null) {
    this._rayNdcTmp.set(ndcX, ndcY);
    this._raycaster.setFromCamera(this._rayNdcTmp, this.camera);
    const ray = this._raycaster.ray;
    const ox = this.renderOrigin.x;
    const oz = this.renderOrigin.z;

    // 1. Check unmined ore bounding spheres first when holding pickaxe
    if (slotId === 'pickaxe' && this.oreManager?.nodes?.length) {
      let bestOre = null;
      let bestDist = Infinity;
      const pPos = this.player.position;
      for (const node of this.oreManager.nodes) {
        if (node.mined) continue;
        if (Math.hypot(node.x - pPos.x, node.z - pPos.z) > 7.2) continue;
        const cx = node.x - ox;
        const cy = node.y + 0.85;
        const cz = node.z - oz;
        const vx = cx - ray.origin.x;
        const vy = cy - ray.origin.y;
        const vz = cz - ray.origin.z;
        const proj = vx * ray.direction.x + vy * ray.direction.y + vz * ray.direction.z;
        if (proj < 0.5 || proj > 46) continue;
        const dSq = vx * vx + vy * vy + vz * vz - proj * proj;
        if (dSq <= 1.55 * 1.55 && proj < bestDist) {
          bestDist = proj;
          bestOre = node;
        }
      }
      if (bestOre) {
        const [tx, tz] = worldToTile(bestOre.x, bestOre.z);
        return {
          kind: 'ore',
          ore: bestOre,
          wx: bestOre.x,
          wz: bestOre.z,
          tx,
          tz,
          playerDist: Math.hypot(bestOre.x - pPos.x, bestOre.z - pPos.z),
        };
      }
    }

    // 1b. Check nearby trees when holding axe
    if (slotId === 'axe' && this.regionManager?.getActiveTreesNear) {
      const trees = this.regionManager.getActiveTreesNear(this.player.position, 7.6);
      let bestTree = null;
      let bestDist = Infinity;
      const pPos = this.player.position;
      for (const tree of trees) {
        const cx = tree.x - ox;
        const cy = tree.y + 1.8 * tree.scale;
        const cz = tree.z - oz;
        const vx = cx - ray.origin.x;
        const vy = cy - ray.origin.y;
        const vz = cz - ray.origin.z;
        const proj = vx * ray.direction.x + vy * ray.direction.y + vz * ray.direction.z;
        if (proj < 0.5 || proj > 46) continue;
        const dSq = vx * vx + vy * vy + vz * vz - proj * proj;
        const hitR = 1.4 + tree.scale * 0.65;
        if (dSq <= hitR * hitR && proj < bestDist) {
          bestDist = proj;
          bestTree = tree;
        }
      }
      if (bestTree) {
        const [tx, tz] = worldToTile(bestTree.x, bestTree.z);
        return {
          kind: 'tree',
          tree: bestTree,
          wx: bestTree.x,
          wz: bestTree.z,
          tx,
          tz,
          playerDist: Math.hypot(bestTree.x - pPos.x, bestTree.z - pPos.z),
        };
      }
    }

    // 2. Ray-march against terrain height + water/pier deck surface
    const step = 0.7;
    const maxT = 46;
    const useWaterFloor = slotId === 'wooden_pier' || slotId === 'fish_trap';
    const sampleSurfaceY = (wx, wz) => {
      const gY = this.terrain.getGroundHeight(wx, wz);
      const pierY = this.tileGrid.getPierDeckHeight(wx, wz);
      const base = pierY !== null ? Math.max(gY, pierY) : gY;
      return useWaterFloor ? Math.max(base, -0.45) : Math.max(base, -0.9);
    };

    let prevT = 1.2;
    let prevX = ray.origin.x + ray.direction.x * prevT + ox;
    let prevY = ray.origin.y + ray.direction.y * prevT;
    let prevZ = ray.origin.z + ray.direction.z * prevT + oz;
    let prevDiff = prevY - sampleSurfaceY(prevX, prevZ);

    for (let t = 1.9; t <= maxT; t += step) {
      const wx = ray.origin.x + ray.direction.x * t + ox;
      const wy = ray.origin.y + ray.direction.y * t;
      const wz = ray.origin.z + ray.direction.z * t + oz;
      const diff = wy - sampleSurfaceY(wx, wz);
      if (diff <= 0 && prevDiff > 0) {
        // Binary refine
        let lo = prevT;
        let hi = t;
        for (let i = 0; i < 5; i++) {
          const mid = (lo + hi) * 0.5;
          const mx = ray.origin.x + ray.direction.x * mid + ox;
          const my = ray.origin.y + ray.direction.y * mid;
          const mz = ray.origin.z + ray.direction.z * mid + oz;
          if (my - sampleSurfaceY(mx, mz) > 0) lo = mid;
          else hi = mid;
        }
        const hitT = (lo + hi) * 0.5;
        const hx = ray.origin.x + ray.direction.x * hitT + ox;
        const hz = ray.origin.z + ray.direction.z * hitT + oz;
        const [tx, tz] = worldToTile(hx, hz);
        const [cx, cz] = tileToWorldCenter(tx, tz);
        const pPos = this.player.position;
        return {
          kind: 'tile',
          wx: hx,
          wz: hz,
          tx,
          tz,
          tileCenterX: cx,
          tileCenterZ: cz,
          playerDist: Math.hypot(cx - pPos.x, cz - pPos.z),
        };
      }
      prevT = t;
      prevDiff = diff;
    }
    return null;
  }

  _raycastScreenPoint(clientX, clientY, slotId = null) {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -(((clientY - rect.top) / rect.height) * 2 - 1);
    return this._raycastNDC(ndcX, ndcY, slotId);
  }

  _getLiveAimOverride(slotId) {
    const now = performance.now();
    if (this._directTargetFlash && now < this._directTargetFlash.expiresAt) {
      const f = this._directTargetFlash;
      if (Math.hypot(f.wx - this.player.position.x, f.wz - this.player.position.z) <= 8.0) {
        return { tx: f.tx, tz: f.tz, wx: f.wx, wz: f.wz, isDirect: true };
      }
      this._directTargetFlash = null;
    }
    if (this._isAnyModalOpen() || this.isSleeping || this.fishing.isActive) return null;

    let hit = null;
    if (this.cameraController.isLocked) {
      hit = this._raycastNDC(0, 0, slotId);
    } else if (!this.mobileControls.touchMode && this.cameraController.hoverNDC) {
      hit = this._raycastNDC(
        this.cameraController.hoverNDC.x,
        this.cameraController.hoverNDC.y,
        slotId
      );
    }
    if (!hit || hit.playerDist > 7.5) return null;
    return { tx: hit.tx, tz: hit.tz, wx: hit.wx, wz: hit.wz, isDirect: true };
  }

  _tryInteractAtWorldPoint(wx, wz) {
    const pPos = this.player.position;
    // Strict priority: Hub NPC > Bed > Shipping Bin > Ready Fish Trap > Companion Miyo
    const npc = this.npcManager.getNearestNpc(pPos, PLAYER_CONFIG.INTERACT_RANGE + 0.5);
    if (npc && Math.hypot(npc.position.x - wx, npc.position.z - wz) <= 2.4) {
      this.audio.playUiClick();
      this.npcModal.open(npc.def);
      if (npc.def.shopType === 'broker') {
        this._recordTutorialFlag('visitedBroker');
        this._persistState();
      }
      return true;
    }
    const bed = this.macro.bedSpot;
    if (
      Math.hypot(pPos.x - bed.x, pPos.z - bed.z) <= 3.6 &&
      Math.hypot(bed.x - wx, bed.z - wz) <= 2.4
    ) {
      this._sleepToNextMorning();
      return true;
    }
    const opBed = this.parcelBuildings?.getNearestOutpostBed?.(pPos, 3.8);
    if (opBed && Math.hypot(opBed.bedX - wx, opBed.bedZ - wz) <= 2.4) {
      this._sleepToNextMorning();
      return true;
    }
    const bin = this.tileGrid.findNearestShippingBin(pPos, 3.6);
    if (bin && Math.hypot(bin.x - wx, bin.z - wz) <= 2.2) {
      this._handleInteract();
      return true;
    }
    const trap = this.tileGrid.findNearestReadyFishTrap(pPos, 4.2);
    if (trap && Math.hypot(trap.x - wx, trap.z - wz) <= 2.2) {
      this._handleInteract();
      return true;
    }
    const nearMiyo = this.miyoManager?.getNearest(pPos, PLAYER_CONFIG.INTERACT_RANGE + 1.0);
    if (nearMiyo && Math.hypot(nearMiyo.position.x - wx, nearMiyo.position.z - wz) <= 2.2) {
      this.audio.playUiClick();
      this.miyoManager.setSelectedId(nearMiyo.id);
      const staffedOutpost = this.parcelBuildings?.getStaffedOutpostByMiyoId?.(nearMiyo.id);
      if (nearMiyo.mode === 'staff' && staffedOutpost) {
        this.npcModal.openOutpostHub(nearMiyo.def, staffedOutpost);
      } else {
        this.npcModal.open(nearMiyo.def);
      }
      return true;
    }
    return false;
  }

  _handleCanvasDirectTap(clientX, clientY) {
    if (this._isAnyModalOpen() || this.isSleeping) return;
    this.audio.unlockAndStart();
    if (this.fishing.isActive) {
      this.fishing.handleInput();
      return;
    }
    const slot = this._getActiveSlot();
    const hit = this._raycastScreenPoint(clientX, clientY, slot?.id || null);
    if (!hit) return;

    if (this._tryInteractAtWorldPoint(hit.wx, hit.wz)) return;

    // In barehand mode, tapping empty ground simply lets the player stroll without swinging/placing
    if (!slot) return;
    if (hit.playerDist > 7.5) return;

    const dx = hit.wx - this.player.position.x;
    const dz = hit.wz - this.player.position.z;
    if (Math.hypot(dx, dz) > 0.35) {
      this.player.yaw = Math.atan2(dx, dz);
    }

    const override = { tx: hit.tx, tz: hit.tz, wx: hit.wx, wz: hit.wz, isDirect: true };
    this._directTargetFlash = {
      ...override,
      expiresAt: performance.now() + 650,
    };
    this._useActiveHotbarSlot(override);
  }

  _handleDesktopCanvasClick(clientX, clientY) {
    if (this._isAnyModalOpen() || this.isSleeping) return;
    this.audio.unlockAndStart();
    if (this.fishing.isActive) {
      this.fishing.handleInput();
      return;
    }
    // PC default: NEVER force pointer lock on canvas click!
    // Right-drag rotates camera, left-click directly interacts or acts on the clicked tile.
    const slot = this._getActiveSlot();
    const hit = this._raycastScreenPoint(clientX, clientY, slot?.id || null);
    if (!hit || hit.playerDist > 7.5) return;
    if (this._tryInteractAtWorldPoint(hit.wx, hit.wz)) return;
    if (!slot) return;
    const dx = hit.wx - this.player.position.x;
    const dz = hit.wz - this.player.position.z;
    if (Math.hypot(dx, dz) > 0.35) {
      this.player.yaw = Math.atan2(dx, dz);
    }
    const override = { tx: hit.tx, tz: hit.tz, wx: hit.wx, wz: hit.wz, isDirect: true };
    this._directTargetFlash = {
      ...override,
      expiresAt: performance.now() + 450,
    };
    this._useActiveHotbarSlot(override);
  }

  _useActiveHotbarSlot(directOverride = null) {
    if (this._isAnyModalOpen() || this.isSleeping) return;
    if (this.fishing.isActive) {
      this.fishing.handleInput();
      return;
    }
    const slot = this._getActiveSlot();
    if (!slot) {
      // Barehand mode: never swing a tool or alter tiles
      return;
    }
    const aimOverride = directOverride || this._getLiveAimOverride(slot.id);
    this.player.triggerToolSwing(slot.id);

    // Pickaxe mines nearby open-air ore/rock veins (direct target or 120° forward cone)
    if (slot.id === 'pickaxe') {
      const fwdXZ = this._fwdAimTmp.set(Math.sin(this.player.yaw), 0, Math.cos(this.player.yaw));
      const preferPos = aimOverride ? { x: aimOverride.wx, z: aimOverride.wz } : null;
      const res = this.oreManager.mineNearest(
        this.player.position,
        this.economy.toolLevel,
        fwdXZ,
        preferPos
      );
      if (!res.hit) {
        const pierSpot = this.tileGrid.findPierFishingSpot(this.player.position, this.player.yaw);
        if (pierSpot) {
          this.fishing.start(pierSpot);
          return;
        }
        this.audio.playError();
        this.hud.flashCursorHint(res.reason, 'invalid', 1500);
        return;
      }
      this.cameraController.addShake(res.broken ? 0.25 : 0.14);
      this.audio.playMine(res.broken);
      this.vfx.spawnBurst(res.node.x, res.node.y + 0.8, res.node.z, res.node.kind === 'crystal' ? 0x6be8ff : 0xd6b88e, res.broken ? 12 : 6);
      if (res.broken) {
        this.economy.addItem(res.itemId, res.count);
        this.economy.stats.totalMined += 1;
        const item = ITEMS[res.itemId];
        this.harvestDrops.spawnDrop(
          res.node.x,
          res.node.y + 0.65,
          res.node.z,
          res.itemId,
          res.count,
          { spread: 3.1, initialVy: 5.9 }
        );
        if (res.bonusDropped) {
          this.floatingText.spawn(
            res.node.x,
            res.node.y + 1.9,
            res.node.z,
            '광맥+1!',
            'gold'
          );
          this.hud.showToast(`${res.biomeName || '고원 광산'} 보너스! ${item?.name || res.itemId} +1 추가 획득`, 'gold');
        }
        this._syncDynamicColliders();
        this._recordTutorialFlag('minedOre');
        this._persistState();
      }
      return;
    }

    // Axe chops natural trees inside owned parcels -> wood logs + falling tree animation + delta masking!
    if (slot.id === 'axe') {
      const fwdXZ = this._fwdAimTmp.set(Math.sin(this.player.yaw), 0, Math.cos(this.player.yaw));
      const preferPos = aimOverride ? { x: aimOverride.wx, z: aimOverride.wz } : null;
      const targetTree = this.regionManager.findBestChoppableTree(
        this.player.position,
        fwdXZ,
        5.0,
        preferPos
      );
      if (!targetTree) {
        this.audio.playError();
        this.hud.flashCursorHint('근처에 벌목할 나무가 없습니다 (소유 구획 숲 확인)', 'invalid', 1500);
        return;
      }
      const extraWood = this.parcelBuildings?.getParcelBonusesAtWorld?.(targetTree.x, targetTree.z)?.woodBonus || 0;
      const res = this.regionManager.biomePcg.chopTree(
        targetTree,
        this.economy.toolLevel,
        this.parcelSystem,
        extraWood
      );
      if (!res.hit) {
        this.audio.playError();
        this.hud.flashCursorHint(res.reason, 'invalid', 1500);
        return;
      }
      this.cameraController.addShake(res.felled ? 0.24 : 0.12);
      this.audio.playChop(res.felled);
      this.vfx.spawnBurst(
        targetTree.x,
        targetTree.y + 1.2,
        targetTree.z,
        res.felled ? 0x73bf5e : 0xb58652,
        res.felled ? 14 : 6,
        res.felled ? 4.4 : 3.2
      );
      if (res.felled) {
        this.regionManager.spawnFallingTree(targetTree, this.player.position);
        this.regionManager.refreshChunkAtWorldPos(targetTree.x, targetTree.z);
        this.economy.addItem('wood', res.woodCount);
        this.economy.stats.totalChopped = (this.economy.stats.totalChopped || 0) + 1;
        this.harvestDrops.spawnDrop(
          targetTree.x,
          targetTree.y + 1.25,
          targetTree.z,
          'wood',
          res.woodCount,
          { spread: 3.0, initialVy: 6.0 }
        );
        if (res.bonusLabel) {
          this.floatingText.spawn(targetTree.x, targetTree.y + 2.3, targetTree.z, res.bonusLabel, 'gold');
        } else {
          this.floatingText.spawn(targetTree.x, targetTree.y + 2.1, targetTree.z, `+${res.woodCount} 목재`, 'gain');
        }
        this._persistState();
      }
      return;
    }

    // Tile Grid Actions (Hoe, Scythe, Seeds, Stone Path, Wooden Pier, Shipping Bin)
    const targets = this.tileGrid.getTargetTiles(
      this.player.position,
      this.player.yaw,
      slot.id,
      this.economy.toolLevel,
      this.economy.inventory,
      aimOverride
    );
    const res = this.tileGrid.applyAction(targets, slot.id, this.economy.inventory, this.player.yaw);

    if (res.actedCount === 0) {
      // Friendly mobile UX: tapping 사용·배치 at a pier edge with a non-applicable tool starts direct fishing
      const pierSpot = this.tileGrid.findPierFishingSpot(this.player.position, this.player.yaw);
      if (pierSpot && (slot.id === 'hoe' || slot.id === 'pickaxe')) {
        this.fishing.start(pierSpot);
        return;
      }
      this.audio.playError();
      if (res.lastReason) this.hud.flashCursorHint(res.lastReason, 'invalid', 1500);
      return;
    }

    // Feedback SFX + VFX + Floating Text + PCG masking refresh
    const harvestedMap = res.harvested || { wheat: res.harvestedWheat || 0, pumpkin: 0, apple: 0 };
    const harvestedFish = res.harvestedFish || { river_fish: 0, silver_trout: 0 };
    const totalHarvested =
      (harvestedMap.wheat || 0) + (harvestedMap.pumpkin || 0) + (harvestedMap.apple || 0);
    const totalFish =
      (harvestedFish.river_fish || 0) + (harvestedFish.silver_trout || 0);

    for (const [wx, wz] of res.changedCenters) {
      const y = this.terrain.getHeight(wx, wz);
      if (slot.id === 'hoe') {
        this.vfx.spawnBurst(wx, y, wz, 0x7a5436, 7, 3.6);
      } else if (slot.id === 'wheat_seed' || slot.id === 'pumpkin_seed' || slot.id === 'apple_sapling') {
        this.vfx.spawnBurst(wx, y, wz, slot.id === 'pumpkin_seed' ? 0xffb35c : 0x7fd668, 7, 3.2);
      } else if (slot.id === 'fish_trap') {
        this.vfx.spawnBurst(wx, Math.max(y, -0.7), wz, 0x6bd4f0, 9, 3.4);
      } else if (slot.id === 'scythe') {
        const burstColor =
          totalFish > 0
            ? 0x7ef2ff
            : harvestedMap.pumpkin > 0
              ? 0xff9234
              : harvestedMap.apple > 0
                ? 0xff5252
                : harvestedMap.wheat > 0
                  ? 0xf5d45e
                  : 0xb5aba0;
        this.vfx.spawnBurst(wx, y, wz, burstColor, totalHarvested + totalFish > 0 ? 10 : 7, 4.0);
      } else if (slot.id === 'warp_obelisk') {
        this.vfx.spawnBurst(wx, y + 1.0, wz, 0x6cf0ff, 14, 4.4);
      } else {
        this.vfx.spawnBurst(wx, y, wz, 0xd9ccb4, 7, 3.5);
      }
      this.regionManager.refreshChunkAtWorldPos(wx, wz);
    }

    const [cx, cz] = res.changedCenters[0];
    const cy = this.terrain.getHeight(cx, cz);

    if (slot.id === 'hoe') {
      this.audio.playTill();
      this.cameraController.addShake(0.12);
      this.floatingText.spawn(cx, cy + 1.2, cz, `경작지 ×${res.actedCount}`, 'gain');
      this._recordTutorialFlag('tilledSoil');
    } else if (slot.id === 'wheat_seed') {
      this.audio.playPlant();
      this.floatingText.spawn(cx, cy + 1.2, cz, `밀 파종 ×${res.actedCount}`, 'gain');
      this._recordTutorialFlag('plantedWheat');
    } else if (slot.id === 'pumpkin_seed') {
      this.audio.playPlant();
      this.floatingText.spawn(cx, cy + 1.2, cz, '호박 파종!', 'gain');
    } else if (slot.id === 'apple_sapling') {
      this.audio.playPlant();
      this.floatingText.spawn(cx, cy + 1.4, cz, '사과 묘목 식재', 'gain');
    } else if (slot.id === 'wooden_pier') {
      this.audio.playBuild();
      this.floatingText.spawn(cx, Math.max(cy, -0.4) + 1.2, cz, '나무 잔교 설치', 'gain');
      this._recordTutorialFlag('placedPier');
    } else if (slot.id === 'fish_trap') {
      this.audio.playBuild();
      this.floatingText.spawn(cx, Math.max(cy, -0.4) + 1.2, cz, '통발 설치!', 'ore');
      this._recordTutorialFlag('waterActivity');
    } else if (slot.id === 'scythe') {
      if (totalHarvested > 0 || totalFish > 0) {
        if ((harvestedMap.wheat || 0) > 0) this._recordTutorialFlag('harvestedWheat');
        if (totalFish > 0) this._recordTutorialFlag('waterActivity');
        for (const cropId of ['wheat', 'pumpkin', 'apple']) {
          const qty = harvestedMap[cropId] || 0;
          if (qty > 0) this.economy.addItem(cropId, qty);
        }
        for (const fishId of ['river_fish', 'silver_trout']) {
          const qty = harvestedFish[fishId] || 0;
          if (qty > 0) this.economy.addItem(fishId, qty);
        }
        if (Array.isArray(res.harvestEvents)) {
          for (const ev of res.harvestEvents) {
            const ey = Math.max(this.terrain.getHeight(ev.wx, ev.wz), -0.45);
            const dropY = ev.itemId === 'apple' ? ey + 2.0 : ey + 0.35;
            this.harvestDrops.spawnDrop(ev.wx, dropY, ev.wz, ev.itemId, ev.count, {
              spread: ev.isFish ? 2.1 : 2.9,
              initialVy: ev.itemId === 'apple' ? 4.4 : 5.6,
            });
          }
        }
        if (totalHarvested > 0) this.economy.stats.totalHarvests += totalHarvested;
        if (totalFish > 0) this.economy.stats.totalFished = (this.economy.stats.totalFished || 0) + totalFish;
        this.audio.playHarvest();
        if ((res.cropBonusCount || 0) > 0) {
          this.floatingText.spawn(cx, Math.max(cy, -0.4) + 2.1, cz, `풍작! +${res.cropBonusCount}`, 'gold');
          this.hud.showToast(`${res.cropBonusBiome || '초원'} 풍작 보너스! 작물 +${res.cropBonusCount}개 추가 수확`, 'gold');
        }
      } else {
        this.audio.playDemolish();
        this.floatingText.spawn(
          cx,
          cy + 1.2,
          cz,
          res.refundedItem ? `${res.refundedItem} 회수` : '철거 완료',
          'gain'
        );
      }
    } else if (slot.id === 'warp_obelisk') {
      this.audio.playCoin();
      this.floatingText.spawn(cx, cy + 2.2, cz, '워프 비석 설치!', 'ore');
      this.hud.showToast('워프 비석이 배치되었습니다. 지도 [M]에서 클릭해 즉시 이동할 수 있습니다!', 'gain');
    } else if (slot.id === 'street_lamp') {
      this.audio.playBuild();
      this.floatingText.spawn(cx, cy + 1.6, cz, '가로등 설치', 'gain');
    } else {
      this.audio.playBuild();
      this.floatingText.spawn(cx, cy + 1.2, cz, `${slot.label} 설치`, 'gain');
    }

    if (
      slot.id === 'shipping_bin' ||
      slot.id === 'apple_sapling' ||
      slot.id === 'fence' ||
      slot.id === 'street_lamp' ||
      slot.id === 'warp_obelisk' ||
      slot.id === 'stone_well' ||
      slot.id === 'scarecrow' ||
      slot.id === 'wooden_arch' ||
      slot.id === 'wood_bench' ||
      slot.id === 'flower_planter' ||
      slot.id === 'scythe'
    ) {
      this._syncDynamicColliders();
    }
    this._persistState();
  }

  _getNearestInteractable() {
    const pos = this.player.position;
    const npc = this.npcManager.getNearestNpc(pos, PLAYER_CONFIG.INTERACT_RANGE);
    if (npc) {
      return {
        kind: 'npc',
        target: npc,
        prompt: `${npc.def.name} (${npc.def.role}) — 대화 · 거래`,
      };
    }

    const bed = this.macro.bedSpot;
    if (Math.hypot(pos.x - bed.x, pos.z - bed.z) <= 3.3) {
      return {
        kind: 'bed',
        target: bed,
        prompt: '개척민 침대 — 수면 (다음 날 07:55 · 작물 성장 · 출하 정산)',
      };
    }

    const opBed = this.parcelBuildings?.getNearestOutpostBed?.(pos, 3.6);
    if (opBed) {
      return {
        kind: 'bed',
        target: { x: opBed.bedX, z: opBed.bedZ, outpost: opBed },
        prompt: `${opBed.name} 침대 — 수면 (다음 날 07:55 · 작물 성장 · 출하 정산)`,
      };
    }

    const bin = this.tileGrid.findNearestShippingBin(pos, 3.3);
    if (bin) {
      const barnBonus =
        this.parcelBuildings?.getParcelBonusesAtWorld?.(bin.x, bin.z)?.shippingBonus || 0;
      const barnTag = barnBonus > 0 ? ` (창고 +${Math.round(barnBonus * 100)}%)` : '';
      return {
        kind: 'shipping_bin',
        target: bin,
        barnBonus,
        prompt: `현장 출하함${barnTag} — 수확물 입출고 (취침 전 자유 이동)`,
      };
    }

    const trap = this.tileGrid.findNearestReadyFishTrap(pos, 3.8);
    if (trap) {
      return {
        kind: 'fish_trap',
        target: trap,
        prompt: '수변 통발 — 어획물 수거',
      };
    }

    const pierSpot = this.tileGrid.findPierFishingSpot(pos, this.player.yaw);
    if (pierSpot) {
      const rem = this.fishing.getRemainingCatches(pierSpot.tx, pierSpot.tz);
      return {
        kind: 'fishing',
        target: pierSpot,
        prompt:
          rem > 0
            ? `잔교 끝 — 직접 낚시 (남음 ${rem}/${this.fishing.getMaxDailyCatches()})`
            : '잔교 끝 — 이번 주 어장 소진 (수면 후 회복)',
      };
    }

    const nearMiyo = this.miyoManager?.getNearest(pos, PLAYER_CONFIG.INTERACT_RANGE + 0.2);
    if (nearMiyo) {
      const mDef = nearMiyo.getModeDef();
      const staffedOutpost =
        nearMiyo.mode === 'staff'
          ? this.parcelBuildings?.getStaffedOutpostByMiyoId?.(nearMiyo.id)
          : null;
      return {
        kind: 'miyo',
        target: nearMiyo,
        outpost: staffedOutpost,
        prompt: staffedOutpost
          ? `${nearMiyo.displayName} (${staffedOutpost.parcelName} 지부) — 통합 상점 (매입·대장간·토지·미요)`
          : `${nearMiyo.displayName} (Lv.${nearMiyo.level} · ${mDef.short}) — 지시 · 복제 · 관리`,
      };
    }

    return null;
  }

  _handleInteract() {
    if (this._isAnyModalOpen() || this.isSleeping) return;
    if (this.fishing.isActive) {
      this.fishing.handleInput();
      return;
    }
    const inter = this._getNearestInteractable();
    if (!inter) return;

    if (inter.kind === 'npc') {
      this.audio.playUiClick();
      this.npcModal.open(inter.target.def);
      if (inter.target.def.shopType === 'broker') {
        this._recordTutorialFlag('visitedBroker');
        this._persistState();
      }
    } else if (inter.kind === 'bed') {
      this._sleepToNextMorning();
    } else if (inter.kind === 'shipping_bin') {
      const barnBonus =
        this.parcelBuildings?.getParcelBonusesAtWorld?.(inter.target.x, inter.target.z)?.shippingBonus || 0;
      this.audio.playUiClick();
      this.shippingBinModal.open(barnBonus);
    } else if (inter.kind === 'fish_trap') {
      const collected = this.tileGrid.collectFishTrap(inter.target.tx, inter.target.tz);
      if (collected.ok) {
        const labels = [];
        let caughtTotal = 0;
        const wy = Math.max(this.terrain.getHeight(collected.wx, collected.wz), -0.45);
        for (const [fishId, qty] of Object.entries(collected.catchItems)) {
          if (qty <= 0) continue;
          this.economy.addItem(fishId, qty);
          caughtTotal += qty;
          labels.push(`${ITEMS[fishId]?.name || fishId} ×${qty}`);
          this.harvestDrops.spawnDrop(collected.wx, wy + 0.4, collected.wz, fishId, qty, {
            spread: 2.2,
            initialVy: 6.1,
          });
        }
        this.economy.stats.totalFished = (this.economy.stats.totalFished || 0) + caughtTotal;
        this.audio.playHarvest();
        this.vfx.spawnBurst(collected.wx, wy + 0.5, collected.wz, 0x7ef2ff, 12, 3.8);
        this.hud.showToast(`통발 어획물 수거: ${labels.join(' · ')}`, 'gain');
        this._recordTutorialFlag('waterActivity');
        this._persistState();
      }
    } else if (inter.kind === 'fishing') {
      this.fishing.start(inter.target);
    } else if (inter.kind === 'miyo') {
      this.audio.playUiClick();
      if (inter.target?.id) this.miyoManager.setSelectedId(inter.target.id);
      if (inter.outpost) {
        this.npcModal.openOutpostHub(inter.target.def, inter.outpost);
      } else {
        this.npcModal.open(inter.target.def);
      }
    }
  }

  _sleepToNextMorning() {
    if (this.isSleeping) return;
    if (this.fishing.isActive) this.fishing.cancel('');
    this.isSleeping = true;
    this.audio.playSleep();
    this.cameraController.unlockPointer();

    const nextDay = this.dayNight.day + 1;
    const nextCal = getCalendarInfo(nextDay);
    this.hud.setSleepOverlay(
      true,
      `${nextCal.season.icon} ${nextCal.fullLabel} 아침을 맞이하는 중...`,
      nextCal.activeEvent
        ? `[${nextCal.activeEvent.name}] 주간 시작 · 작물·통발·광맥·출하 정산 처리 중`
        : '작물 성장 · 통발 어획 · 광맥 재생성 · 출하함 정산 처리 중'
    );

    setTimeout(() => {
      this.dayNight.sleepToNextMorning();
      this.hud.setSleepOverlay(false);
      this.isSleeping = false;
    }, 950);
  }

  _onMiddayTick() {
    const res = this.tileGrid.advanceMidday(this.dayNight.day);
    const total = typeof res === 'number' ? res : res?.total || 0;
    if (total > 0) {
      const notes = [];
      if (res?.wheatSprouts > 0) notes.push(`밀 ${res.wheatSprouts}칸`);
      if (res?.pumpkinSprouts > 0) notes.push(`호박 덩굴 ${res.pumpkinSprouts}칸`);
      if (res?.appleSprouts > 0) notes.push(`사과 묘목 ${res.appleSprouts}그루`);
      const detail = notes.length > 0 ? notes.join(' · ') : `작물 ${total}칸`;
      this.hud.showToast(`오후 햇살에 ${detail}이(가) 자라났습니다!`, 'gain');
      this._persistState();
    }
  }

  _onNewDay(day, reason) {
    if (reason === 'sleep') {
      this._recordTutorialFlag('slept');
    }
    const prevDay = Math.max(1, day - 1);
    const newCal = getCalendarInfo(day);
    const cropGrowth = this.tileGrid.advanceDay(day);
    const wildlifeReport = this.wildlifeManager
      ? this.wildlifeManager.resolveOvernightRaid(day)
      : null;
    const forestProgress = this.parcelSystem.advanceForestProjects();
    let regenClearedTiles = 0;
    if (forestProgress.anyChanged) {
      for (const comp of forestProgress.completed || []) {
        for (const rk of comp.regrowingKeys || []) {
          const [gx, gz] = rk.split(',').map(Number);
          if (!Number.isFinite(gx) || !Number.isFinite(gz)) continue;
          const pos = this.regionManager.biomePcg.getTreeWorldPos(gx, gz, this.macro);
          const clr = this._clearOverlappingTilesForSite(pos.x, pos.z, 1.85, '숲 재건');
          regenClearedTiles += clr.clearedCount;
        }
      }
      this.regionManager.reloadAllAround(this.player.position.x, this.player.position.z);
    }
    const regenOres = this.oreManager.regenerateAll((node) => {
      const clr = this._clearOverlappingTilesForSite(node.x, node.z, 1.95, '광맥 리젠');
      regenClearedTiles += clr.clearedCount;
    });
    if (regenClearedTiles > 0) {
      this.hud.showToast(`리젠 예정지와 겹친 타일 ${regenClearedTiles}칸을 자동 정리·회수했습니다.`, 'gain');
    }
    const recoveredFishingSpots = this.fishing.resetDailySpots();
    const miyoReports = this.miyoManager
      ? this.miyoManager.settleOffchunkOnSleep(day, Boolean(newCal.effects?.freezeCrops))
      : [];
    // Refresh Mini-Miyo Swarm queues for the new morning so active squads deploy right at 07:55!
    this.miniMiyoSwarm?.onNewMorning?.(this.player.position);
    // Settle shipping bin using the PREVIOUS week's event/featured multipliers so festival-night deposits pay full value!
    const settled = this.economy.settleShippingBinOnSleep(prevDay);
    this.economy.setCalendarDay(day);
    this.fishing.setSeasonEffects(newCal.effects);
    this._applySeasonEnvironment(newCal.season, newCal);
    const featId = this.economy.refreshDailyFeatured(day, this.seed);
    const featName = ITEMS[featId]?.name || '황금 밀';
    const refreshedQuests = this.economy.refreshDailyQuests(day, this.seed);

    if (regenOres > 0 || (cropGrowth?.maturedApples || 0) > 0) this._syncDynamicColliders();

    if (settled.totalGold > 0) {
      this.audio.playCoin();
      this.floatingText.spawn(
        this.player.position.x,
        this.player.position.y + 2.3,
        this.player.position.z,
        `출하 정산 +${settled.totalGold} G`,
        'gold'
      );
    }

    if (reason === 'sleep' && this.morningReportModal) {
      this.morningReportModal.open({
        day,
        settled,
        cropGrowth,
        forestProgress,
        miyoReports,
        wildlifeReport,
        regenOres,
        recoveredFishingSpots,
        questRefreshed: refreshedQuests.length,
        nextFeaturedItemId: featId,
        newGold: this.economy.gold,
      });
    } else {
      const parts = [`Day ${day} 아침 (07:55)`];
      if ((cropGrowth?.ripenedWheat || 0) > 0) parts.push(`황금 밀 ${cropGrowth.ripenedWheat}칸 수확`);
      if ((cropGrowth?.maturedPumpkins || 0) > 0) parts.push(`호박 덩굴 ${cropGrowth.maturedPumpkins}칸 성숙`);
      if ((cropGrowth?.spawnedPumpkins || 0) > 0) parts.push(`호박 열매 ${cropGrowth.spawnedPumpkins}개 결실`);
      if ((cropGrowth?.fruitingApples || 0) > 0) parts.push(`사과나무 ${cropGrowth.fruitingApples}그루 열매`);
      if ((cropGrowth?.filledTraps || 0) > 0) parts.push(`통발 ${cropGrowth.filledTraps}개 어획 완료`);
      if (wildlifeReport?.summaryText) parts.push(wildlifeReport.summaryText);
      if (settled.totalGold > 0) parts.push(`출하 정산 +${settled.totalGold} G`);
      if (regenOres > 0) parts.push(`광맥 ${regenOres}곳 재생성`);
      if (recoveredFishingSpots > 0) parts.push(`어장 ${recoveredFishingSpots}곳 회복`);
      if (refreshedQuests.length > 0) parts.push(`의뢰 ${refreshedQuests.length}건 갱신`);
      parts.push(`오늘 1.5× 시세: ${featName}`);
      this.hud.showToast(parts.join(' · '), settled.totalGold > 0 ? 'gold' : 'gain');
    }

    this._persistState();
  }

  _checkTradeTierUp() {
    const tier = this.economy.getTradeTier();
    if (!Number.isFinite(this.lastTradeRank)) {
      this.lastTradeRank = tier.rank;
      return;
    }
    if (tier.rank > this.lastTradeRank) {
      this.lastTradeRank = tier.rank;
      this.audio.playPerfectCatch();
      this.vfx.spawnBurst(this.player.position.x, this.player.position.y + 1.4, this.player.position.z, 0xffe066, 22, 5.4);
      this.floatingText.spawn(
        this.player.position.x,
        this.player.position.y + 2.4,
        this.player.position.z,
        `등급 상승! ${tier.label}`,
        'gold'
      );
      this.hud.showToast(`축하합니다! 거래 등급 상승 → [${tier.label}] (${tier.perkText})`, 'gold');
    }
  }

  _applyParcelClearToggle(px, pz, cleared, parcelMeta = null) {
    const changed = this.parcelSystem.setParcelCleared(px, pz, cleared);
    if (!changed) return false;

    this.terrain.applyClearedParcels(this.parcelSystem.cleared);
    this.regionManager.reloadAllAround(this.player.position.x, this.player.position.z);
    this.oreManager.syncHeightsToTerrain();
    this.tileGrid.rebuildVisuals();
    this.parcelBuildings?.syncHeightsToTerrain?.();
    this.parcelSystem.rebuildBorderVisuals();
    this.worldMapModal.invalidateBase();

    // Gently re-seat player on the updated terrain height so they never float or clip
    const newGroundY = this.terrain.getHeight(this.player.position.x, this.player.position.z);
    this.player.position.y = newGroundY;
    this.player.velocityY = 0;

    this._syncDynamicColliders();
    this.audio.playBuild();
    const label = parcelMeta?.name || `구획 (${px},${pz})`;
    if (cleared) {
      this.hud.showToast(
        px === 0 && pz === 0
          ? `[${label}] 외곽 잡목 정리·평탄화 완료 (거점·강·도로 보호됨)`
          : `[${label}] 잡목 정리 및 완만 평탄화 완료!`,
        'gain'
      );
    } else {
      this.hud.showToast(`[${label}] 자연 원형 지형으로 복구했습니다.`);
    }
    this._persistState();
    return true;
  }

  _startForestRebuildProject(px, pz, parcelMeta = null) {
    if (!this.parcelSystem.isParcelOwned(px, pz)) {
      this.audio.playError();
      this.hud.showToast('소유한 구획에서만 숲 재건을 시작할 수 있습니다.', 'warn');
      return { ok: false, reason: '미소유 구획' };
    }
    const existing = this.parcelSystem.getForestProject(px, pz);
    if (existing && existing.stage === 1 && existing.weeksLeft > 0) {
      this.audio.playError();
      this.hud.showToast(`이미 숲 재건이 진행 중입니다 (${existing.weeksLeft}주 남음).`, 'warn');
      return { ok: false, reason: '진행 중' };
    }
    const choppedEntries = this.regionManager.biomePcg.getChoppedEntriesInParcel(px, pz, this.macro);
    if (choppedEntries.length === 0) {
      this.audio.playError();
      this.hud.showToast('벌목된 나무가 없어 숲이 이미 온전합니다!', 'warn');
      return { ok: false, reason: '벌목된 나무 없음' };
    }
    const spec = this.parcelSystem.getForestRebuildSpec(px, pz);
    if (this.economy.gold < spec.cost) {
      this.audio.playError();
      this.hud.showToast(`골드가 부족합니다 (필요: ${spec.cost} G)`, 'warn');
      return { ok: false, reason: '골드 부족' };
    }

    const choppedKeys = choppedEntries.map((e) => e.key);
    const res = this.parcelSystem.startForestProject(px, pz, choppedKeys);
    if (!res.ok) {
      this.audio.playError();
      this.hud.showToast(res.reason, 'warn');
      return res;
    }

    this.economy.gold -= spec.cost;
    let clearedOverlap = 0;
    for (const entry of choppedEntries) {
      const clr = this._clearOverlappingTilesForSite(entry.x, entry.z, 1.85, '숲 재건');
      clearedOverlap += clr.clearedCount;
    }
    const restoredCount = this.regionManager.biomePcg.clearChoppedInParcel(px, pz, this.macro);
    this.regionManager.reloadAllAround(this.player.position.x, this.player.position.z);
    this.audio.playPlant();
    const label = parcelMeta?.name || `구획 (${px},${pz})`;
    const bonusNote = spec.isReserve ? '목재+ 구역: 1주 완성 · 수확 1.8×' : '2주 후 울창한 목재림 완성';
    const overlapNote = clearedOverlap > 0 ? ` · 겹친 타일 ${clearedOverlap}칸 회수` : '';
    this.hud.showToast(
      `[${label}] 숲 재건 프로젝트 시작! (벌목 자리 ${restoredCount}그루 복원 · ${bonusNote}${overlapNote})`,
      'gold'
    );
    this._persistState();
    return { ok: true, restoredCount, clearedOverlap, spec, project: res.project };
  }

  _buildOutpostAtParcel(px, pz, parcelMeta = null) {
    if (px === 0 && pz === 0) {
      this.audio.playError();
      this.hud.showToast('중앙 강변 마을(0,0)은 이미 본 거점입니다.', 'warn');
      return { ok: false, reason: '본 거점' };
    }
    if (!this.parcelSystem.isParcelOwned(px, pz)) {
      this.audio.playError();
      this.hud.showToast('소유한 구획에만 개척 지부를 건설할 수 있습니다.', 'warn');
      return { ok: false, reason: '미소유 구획' };
    }
    if (this.parcelBuildings.hasOutpost(px, pz)) {
      this.audio.playError();
      this.hud.showToast('이미 개척 지부가 완공되어 있습니다.', 'warn');
      return { ok: false, reason: '이미 완공' };
    }
    const costSpec = this.parcelBuildings.getOutpostCost();
    const costCheck = this.economy.canAffordCost(costSpec.cost);
    if (!costCheck.ok) {
      this.audio.playError();
      this.hud.showToast(`재료 부족 (${costCheck.missing.join(', ')})`, 'warn');
      return { ok: false, reason: '재료 부족', costSpec };
    }
    this.economy.payCost(costSpec.cost);
    const res = this.parcelBuildings.buildOutpost(px, pz);
    if (!res.ok) {
      this.audio.playError();
      this.hud.showToast(res.reason, 'warn');
      return res;
    }
    const fp = this.parcelBuildings.getBuildingFootprint?.(px, pz, 'outpost_hub');
    const clr = fp ? this._clearOverlappingTilesForSite(fp.x, fp.z, fp.radius, '개척 지부') : { clearedCount: 0 };
    const refundNote = clr.clearedCount > 0 ? ` (겹친 타일 ${clr.clearedCount}칸 회수)` : '';
    this._syncDynamicColliders();
    this.audio.playPerfectCatch();
    this.hud.showToast(
      `[${parcelMeta?.name || `구획 (${px},${pz})`}] ${costSpec.order}호 개척 지부 완공! 지도 워프·침대 수면·직원 미요 배치 가능${refundNote}`,
      'gold'
    );
    this._persistState();
    return { ...res, costSpec };
  }

  _buildParcelBuildingAtParcel(px, pz, buildingId, parcelMeta = null) {
    const def = PARCEL_BUILDINGS.find((b) => b.id === buildingId);
    if (!def) return { ok: false, reason: '알 수 없는 건물' };
    if (!this.parcelSystem.isParcelOwned(px, pz)) {
      this.audio.playError();
      this.hud.showToast('소유한 구획에만 건설할 수 있습니다.', 'warn');
      return { ok: false, reason: '미소유 구획' };
    }
    if (this.parcelBuildings.hasParcelBuilding(px, pz, buildingId)) {
      this.audio.playError();
      this.hud.showToast(`이미 [${def.name}]이(가) 완공되어 있습니다.`, 'warn');
      return { ok: false, reason: '이미 완공' };
    }
    const costSpec = this.parcelBuildings.getParcelBuildingCost(buildingId);
    const costCheck = this.economy.canAffordCost(costSpec.cost);
    if (!costCheck.ok) {
      this.audio.playError();
      this.hud.showToast(`재료 부족 (${costCheck.missing.join(', ')})`, 'warn');
      return { ok: false, reason: '재료 부족', costSpec };
    }
    this.economy.payCost(costSpec.cost);
    const res = this.parcelBuildings.buildParcelBuilding(px, pz, buildingId);
    if (!res.ok) {
      this.audio.playError();
      this.hud.showToast(res.reason, 'warn');
      return res;
    }
    const fp = this.parcelBuildings.getBuildingFootprint?.(px, pz, buildingId);
    const clr = fp ? this._clearOverlappingTilesForSite(fp.x, fp.z, fp.radius, def.name) : { clearedCount: 0 };
    const refundNote = clr.clearedCount > 0 ? ` (겹친 타일 ${clr.clearedCount}칸 회수)` : '';
    this._syncDynamicColliders();
    this.audio.playPerfectCatch();
    const monSuffix =
      buildingId === 'parcel_monument'
        ? ` (전역 출하 +${Math.round(this.parcelBuildings.getGlobalMonumentBonus().pct * 100)}%)`
        : '';
    this.hud.showToast(
      `[${parcelMeta?.name || `구획 (${px},${pz})`}] ${costSpec.order}번째 ${def.name} 완공! · ${def.effectTag}${monSuffix}${refundNote}`,
      'gold'
    );
    this._persistState();
    return { ...res, costSpec };
  }

  _assignMiyoAsOutpostStaff(miyoId, px, pz) {
    const target = this.miyoManager.getById(miyoId) || this.miyoManager.getSelected();
    if (!target) return { ok: false, reason: '미요 없음' };
    if (!this.parcelSystem.isParcelOwned(px, pz)) {
      this.audio.playError();
      this.hud.showToast('소유한 구획에만 지부 관리인을 배치할 수 있습니다.', 'warn');
      return { ok: false, reason: '미소유 구획' };
    }
    const pKey = `${px},${pz}`;
    const wasFollowing = target.id === 'A' && (target.mode === 'assist' || target.mode === 'stroll');

    // Unassign any previous staff Miyo on this exact parcel so 1 parcel = 1 senior manager
    for (const other of this.miyoManager.clones) {
      if (other.id !== target.id && other.mode === 'staff' && other.assignedParcel === pKey) {
        other.setMode('assist', this.player.position);
      }
    }
    this.parcelBuildings?.unassignStaffMiyo?.(target.id);

    const outpost = this.parcelBuildings.getOutpost(px, pz);
    let assignedOutpost = null;
    if (outpost) {
      const assignRes = this.parcelBuildings.assignStaffMiyo(px, pz, target.id);
      if (assignRes.ok) {
        assignedOutpost = assignRes.outpost;
        if (assignRes.prevStaffId && assignRes.prevStaffId !== target.id) {
          const prev = this.miyoManager.getById(assignRes.prevStaffId);
          if (prev && prev.mode === 'staff') {
            prev.setMode('assist', this.player.position);
          }
        }
      }
      const safeStaff = target._findSafeSpotNear(outpost.staffX, outpost.staffZ, null, 0.75);
      target.joined = true;
      target.mode = 'staff';
      target.assignedParcel = outpost.key;
      target.anchor = { x: safeStaff.x, z: safeStaff.z };
      target.pendingTarget = null;
      target.teleportTo(safeStaff.x, safeStaff.z);
      target._refreshNameplate();
    } else {
      // Works seamlessly on (0,0) hub and any owned parcel even before building an outpost hub!
      target.assignToParcel(px, pz, 'staff', true);
    }

    this.miniMiyoSwarm?.refreshParcelQueue?.(px, pz);
    this.audio.playBuild();
    const pMeta = this.parcelSystem.getOwnedParcels().find((p) => p.px === px && p.pz === pz);
    const label = assignedOutpost ? assignedOutpost.name : pMeta?.name || `구획 (${px},${pz})`;
    const cap = target.getMiniMiyoCapacity ? target.getMiniMiyoCapacity() : 10;
    const extraNote = assignedOutpost ? '4탭 상점 + ' : '';
    const followReleaseNote = wasFollowing ? ' · 동행 보조에서 해제됨' : '';
    this.hud.showToast(
      `${target.displayName} → [${label}] 지부 관리인 배치! (${extraNote}작은 미요 ${cap}마리 구획 전체 관리${followReleaseNote})`,
      'gold'
    );
    this._persistState();
    return { ok: true, outpost: assignedOutpost, clone: target, releasedFollow: wasFollowing };
  }

  _regenerateWithNewSeed() {
    const nextSeed = ((this.seed * 1664525 + 1013904223) >>> 0) % 899999 + 100000;
    this.saveSystem.clear();
    this.saveSystem.save({ seed: nextSeed });
    window.location.reload();
  }

  _persistState() {
    this._checkTradeTierUp();
    this.saveSystem.save({
      seed: this.seed,
      economy: this.economy.serialize(),
      ownedParcels: this.parcelSystem.serialize(),
      clearedParcels: this.parcelSystem.serializeCleared(),
      forestProjects: this.parcelSystem.serializeForestProjects(),
      parcelBuildings: this.parcelBuildings ? this.parcelBuildings.serialize() : {},
      choppedTrees: this.regionManager.biomePcg.serializeChoppedTrees(),
      modifiedTiles: this.tileGrid.serialize(),
      minedOres: this.oreManager.serializeMinedIds(),
      fishing: this.fishing.serialize(),
      dayNight: this.dayNight.serialize(),
      tutorial: this.tutorial.serialize(),
      miyos: this.miyoManager ? this.miyoManager.serialize() : null,
      miyo: this.miyo ? this.miyo.serialize() : null,
      playerPos: {
        x: Number(this.player.position.x.toFixed(2)),
        z: Number(this.player.position.z.toFixed(2)),
      },
      cameraSettings: this.cameraController.getInvertSettings(),
    });
  }

  _bindInputs() {
    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });

    window.addEventListener('keydown', (e) => {
      if (e.code === 'F3') {
        e.preventDefault();
        this.debugOverlay.toggle();
        return;
      }
      if (e.code === 'Escape') {
        if (this.saveTransferModal?.isOpen) this.saveTransferModal.close();
        else if (this.shippingBinModal?.isOpen) this.shippingBinModal.close();
        else if (this.calendarModal?.isOpen) this.calendarModal.close();
        else if (this.guideModal?.isOpen) this.guideModal.close();
        else if (this.morningReportModal?.isOpen) this.morningReportModal.close();
        else if (this.npcModal.isOpen) this.npcModal.close();
        else if (this.worldMapModal.isOpen) this.worldMapModal.close();
        else if (this.fishing.isActive) this.fishing.cancel('낚시를 거두었습니다.');
        return;
      }
      if (e.code === 'KeyH') {
        this.audio.unlockAndStart();
        this._toggleGuideModal();
        return;
      }
      if (this.morningReportModal?.isOpen && (e.code === 'Enter' || e.code === 'Space')) {
        e.preventDefault();
        this.morningReportModal.close();
        return;
      }
      if (e.code === 'KeyM') {
        this.audio.unlockAndStart();
        this._toggleWorldMap();
        return;
      }
      if (e.code === 'KeyB') {
        const muted = this.audio.toggleMute();
        this.mobileControls.syncBgmMuted(muted);
        this.hud.showToast(muted ? '오디오 음소거' : '오디오 재생');
        return;
      }
      if (this._isAnyModalOpen() || this.isSleeping) return;

      if (e.code === 'KeyW' || e.code === 'ArrowUp') this.input.forward = true;
      if (e.code === 'KeyS' || e.code === 'ArrowDown') this.input.backward = true;
      if (e.code === 'KeyA' || e.code === 'ArrowLeft') this.input.left = true;
      if (e.code === 'KeyD' || e.code === 'ArrowRight') this.input.right = true;
      if (e.code === 'Space') {
        e.preventDefault();
        this.player.tryJump();
      }
      if (e.code === 'KeyF') {
        this.audio.unlockAndStart();
        this._handleInteract();
      }
      if (e.code === 'KeyE') {
        this.audio.unlockAndStart();
        this._useActiveHotbarSlot();
      }
      if (e.code === 'Tab') {
        e.preventDefault();
        this._toggleHotbarTab();
        return;
      }
      if (e.code === 'Backquote' || e.code === 'Digit0') {
        this._selectSlot(-1);
        return;
      }
      if (e.code.startsWith('Digit')) {
        const digit = Number(e.code.slice(5));
        const n = digit - 1;
        const maxSlots = this._getVisibleSlots().length;
        if (n >= 0 && n < maxSlots) this._selectSlot(n);
      }
    });

    window.addEventListener('keyup', (e) => {
      if (e.code === 'KeyW' || e.code === 'ArrowUp') this.input.forward = false;
      if (e.code === 'KeyS' || e.code === 'ArrowDown') this.input.backward = false;
      if (e.code === 'KeyA' || e.code === 'ArrowLeft') this.input.left = false;
      if (e.code === 'KeyD' || e.code === 'ArrowRight') this.input.right = false;
    });

    this.canvas.addEventListener('mousedown', (e) => {
      if (this._isAnyModalOpen() || this.isSleeping) return;
      this.audio.unlockAndStart();
      if (
        e.button === 0 &&
        this.cameraController.isLocked &&
        !this.cameraController.wasJustLocked(220)
      ) {
        this._useActiveHotbarSlot();
      }
    });
  }

  _animate() {
    requestAnimationFrame(() => this._animate());

    const rawDt = this.clock.getDelta();
    const dt = Math.min(0.05, rawDt);
    this.elapsedTime += dt;

    if (!this._isAnyModalOpen() && !this.isSleeping) {
      this.player.update(dt, this.input);
      if (this.fishing.isActive) {
        this._rodTipTmp = this._rodTipTmp || new THREE.Vector3();
        this.player.getFishingRodTipLocal(this._rodTipTmp);
        this.fishing.update(dt, this.elapsedTime, this.player.position, this.player.yaw, this._rodTipTmp);
      }
      this.dayNight.update(dt);
    }

    this._updateFloatingOrigin();
    this.regionManager.updateStreaming(this.player.position.x, this.player.position.z);
    this.regionManager.updateAnimatedProps(this.elapsedTime, dt);
    this.regionManager.updateFallingTrees(dt);
    this.tileGrid.updateAnimations(this.elapsedTime);
    this.tileGrid.updateLights(this.player.position);
    this.villageDecor?.update(this.elapsedTime);
    this.parcelBuildings?.update(this.elapsedTime);
    this.oreManager.update(dt);
    this.npcManager.update(this.elapsedTime);
    const curDayPhase = this.dayNight.getPhaseInfo()?.phase || 'day';
    const isPausedSim = this._isAnyModalOpen() || this.isSleeping;
    this.miyoManager?.update(
      dt,
      this.elapsedTime,
      this.player.position,
      this.player.yaw,
      isPausedSim,
      curDayPhase
    );
    this.miniMiyoSwarm?.update(
      dt,
      this.elapsedTime,
      this.player.position,
      this.player.yaw,
      isPausedSim,
      curDayPhase
    );
    this.wildlifeManager?.update(
      dt,
      this.elapsedTime,
      this.dayNight.getPhaseInfo(),
      this.player.position,
      this._isAnyModalOpen() || this.isSleeping
    );
    this.vfx.update(dt);
    this.harvestDrops.update(dt, this.player.position);
    this.textures.updateWaterScroll(dt);
    this.audio.update(dt);

    // Shadow frustum follows player in quantized 2u steps
    const rx = Math.round((this.player.position.x - this.renderOrigin.x) * 0.5) * 2;
    const ry = Math.round(this.player.position.y * 0.5) * 2;
    const rz = Math.round((this.player.position.z - this.renderOrigin.z) * 0.5) * 2;
    this.sunLight.position.set(
      rx + this.dayNight.sunOffset.x,
      ry + this.dayNight.sunOffset.y,
      rz + this.dayNight.sunOffset.z
    );
    this.sunLight.target.position.set(rx, ry, rz);

    this.cameraController.update(dt, this.player.position);
    this.skyDome.position.copy(this.camera.position);
    this.skylineRing.position.set(
      this.camera.position.x,
      -10 + this.camera.position.y * 0.22,
      this.camera.position.z
    );
    this.seasonWeather?.update(dt, this.elapsedTime, this.camera.position);

    // 2.5u Tile Cursor update (hidden completely in barehand mode; ore ring for pickaxe)
    const activeSlot = this._getActiveSlot();
    const fishHudState = this.fishing.getHudState();
    const cursorVisible =
      Boolean(activeSlot) && !this._isAnyModalOpen() && !this.isSleeping && !this.fishing.isActive;
    const liveAim = cursorVisible ? this._getLiveAimOverride(activeSlot.id) : null;
    let cursorEval = null;
    if (!cursorVisible) {
      this.tileGrid.updateCursor(
        this.player.position,
        this.player.yaw,
        'hoe',
        this.economy.toolLevel,
        this.economy.inventory,
        false,
        null
      );
    } else if (activeSlot.id === 'pickaxe') {
      const fwdXZ = this._fwdAimTmp.set(Math.sin(this.player.yaw), 0, Math.cos(this.player.yaw));
      const preferPos = liveAim ? { x: liveAim.wx, z: liveAim.wz } : null;
      const bestOre = this.oreManager.findBestMineable(
        this.player.position,
        fwdXZ,
        4.6,
        preferPos
      );
      if (bestOre) {
        const owned = this.parcelSystem.isWorldPosOwned(bestOre.x, bestOre.z);
        const isDirectOre = Boolean(
          liveAim && Math.hypot(liveAim.wx - bestOre.x, liveAim.wz - bestOre.z) <= 2.6
        );
        cursorEval = this.tileGrid.updateOreCursor(bestOre, owned, isDirectOre);
      } else {
        this.tileGrid.updateOreCursor(null);
      }
    } else if (activeSlot.id === 'axe') {
      const fwdXZ = this._fwdAimTmp.set(Math.sin(this.player.yaw), 0, Math.cos(this.player.yaw));
      const preferPos = liveAim ? { x: liveAim.wx, z: liveAim.wz } : null;
      const bestTree = this.regionManager.findBestChoppableTree(
        this.player.position,
        fwdXZ,
        5.0,
        preferPos
      );
      if (bestTree) {
        const owned = this.parcelSystem.isWorldPosOwned(bestTree.x, bestTree.z);
        const hpInfo = this.regionManager.biomePcg.getTreeHp(bestTree);
        const isDirectTree = Boolean(
          liveAim && Math.hypot(liveAim.wx - bestTree.x, liveAim.wz - bestTree.z) <= 2.6
        );
        cursorEval = this.tileGrid.updateTreeCursor(bestTree, hpInfo, owned, isDirectTree);
      } else {
        this.tileGrid.updateTreeCursor(null);
      }
    } else {
      cursorEval = this.tileGrid.updateCursor(
        this.player.position,
        this.player.yaw,
        activeSlot.id,
        this.economy.toolLevel,
        this.economy.inventory,
        cursorVisible,
        liveAim
      );
    }

    // HUD & Interact prompts
    let prompt = null;
    let nearestInter = null;
    if (!this._isAnyModalOpen() && !this.isSleeping) {
      if (fishHudState) {
        prompt = fishHudState.state === 'bite' ? '입질! — 당기기!' : '낚시 중 — 거두기';
      } else {
        nearestInter = this._getNearestInteractable();
        prompt = nearestInter ? nearestInter.prompt : null;
      }
    }
    const contextTip =
      !this._isAnyModalOpen() && !this.isSleeping && !this.fishing.isActive
        ? this._computeContextHint(activeSlot, cursorEval, nearestInter, liveAim)
        : null;

    this.hud.syncState(this.economy, this.parcelSystem, this.activeSlotIdx, this.player, this.activeTabIdx);
    this.hud.updateDayNight(this.dayNight.getPhaseInfo());
    this.hud.updateTutorial(this.tutorial.getHudState());
    this.hud.updateCursorHint(this.fishing.isActive ? null : cursorEval, activeSlot, contextTip);
    this.hud.updateFishing(fishHudState);
    this.mobileControls.syncFishingMode(fishHudState);

    this.hud.updateInteractPrompt(fishHudState ? null : prompt);
    this.mobileControls.syncInteractPrompt(prompt);
    this.floatingText.update(dt, this.camera, this.renderOrigin);

    const bgmText = `♪ ${this.audio.getCurrentTrackLabel()}`;
    if (this.bgmStatusEl && bgmText !== this.lastBgmText) {
      this.lastBgmText = bgmText;
      this.bgmStatusEl.textContent = bgmText;
    }

    this.debugOverlay.update(rawDt || 0.016, {
      playerPos: this.player.position,
      terrain: this.terrain,
      renderOrigin: this.renderOrigin,
      activeChunkCount: this.regionManager.activeChunks.size,
      renderer: this.renderer,
      dayNight: this.dayNight,
      tileGrid: this.tileGrid,
      parcelSystem: this.parcelSystem,
      seed: this.seed,
      bgmLabel: this.audio.getCurrentTrackLabel(),
    });

    this.renderer.render(this.scene, this.camera);
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new TownLifeApp();
});
