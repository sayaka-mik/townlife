import * as THREE from 'three';

function flatMat(color, extra = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    flatShading: true,
    roughness: 0.82,
    metalness: 0.06,
    ...extra,
  });
}

/**
 * Fixed-Slot Village Hub Decor & Landmark Upgrades (sold by Sera).
 * Each purchased slot reveals a detailed low-poly 3D addition in the starter hub village,
 * provides subtle night-time illumination, and unlocks a passive town-wide bonus.
 */
export class VillageDecorManager {
  constructor(worldRoot, terrain) {
    this.worldRoot = worldRoot;
    this.terrain = terrain;
    this.group = new THREE.Group();
    this.group.name = 'village_decor_upgrades';
    this.worldRoot.add(this.group);

    this.slots = new Map(); // id -> { group, plannedGroup, x, z, radius, colliders }
    this.owned = new Set();
    this.nightMats = [];
    this.pointLights = [];
    this._nightFactor = 0;
    this._isChunkVisible = null;

    this._beaconPivot = null;
    this._monumentCrystal = null;
    this._monumentBaseY = 4.6;

    this._buildAllSlots();
    this.syncOwned([]);
  }

  _groundAt(x, z) {
    return this.terrain.getGroundHeight(x, z);
  }

  _addNightGlowMat(mat, baseEmissive = 0.25, nightBoost = 1.6) {
    this.nightMats.push({ mat, baseEmissive, nightBoost });
    return mat;
  }

  _buildPlannedFootprint(x, z, halfW, halfD, yaw = 0) {
    const y = this._groundAt(x, z);
    const pg = new THREE.Group();
    pg.position.set(x, y, z);
    pg.rotation.y = yaw;

    const stakeMat = flatMat(0x9a7148);
    const ribbonMat = flatMat(0xf4d06f);
    const padMat = new THREE.MeshBasicMaterial({
      color: 0xf6de8a,
      transparent: true,
      opacity: 0.14,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    const pad = new THREE.Mesh(new THREE.PlaneGeometry(halfW * 2, halfD * 2), padMat);
    pad.rotation.x = -Math.PI / 2;
    pad.position.y = 0.06;
    pg.add(pad);

    const borderPts = [
      new THREE.Vector3(-halfW, 0.1, -halfD),
      new THREE.Vector3(halfW, 0.1, -halfD),
      new THREE.Vector3(halfW, 0.1, halfD),
      new THREE.Vector3(-halfW, 0.1, halfD),
      new THREE.Vector3(-halfW, 0.1, -halfD),
    ];
    const borderGeom = new THREE.BufferGeometry().setFromPoints(borderPts);
    const borderLine = new THREE.Line(
      borderGeom,
      new THREE.LineBasicMaterial({ color: 0xffe494, transparent: true, opacity: 0.72 })
    );
    pg.add(borderLine);

    for (const sx of [-halfW, halfW]) {
      for (const sz of [-halfD, halfD]) {
        const stake = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.68, 5), stakeMat);
        stake.position.set(sx, 0.34, sz);
        pg.add(stake);
        const cap = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.16), ribbonMat);
        cap.position.set(sx, 0.66, sz);
        pg.add(cap);
      }
    }

    this.group.add(pg);
    return pg;
  }

  _registerSlot(id, group, x, z, halfW, halfD, yaw, colliders) {
    const plannedGroup = this._buildPlannedFootprint(x, z, halfW, halfD, yaw);
    this.slots.set(id, {
      group,
      plannedGroup,
      x,
      z,
      radius: Math.hypot(halfW, halfD) + 0.6,
      colliders,
    });
  }

  getSlotFootprint(id) {
    const s = this.slots.get(id);
    if (!s) return null;
    return { x: s.x, z: s.z, radius: s.radius };
  }

  _buildAllSlots() {
    this._buildMarketAwning();
    this._buildHarvestGazebo();
    this._buildRiverLighthouse();
    this._buildForgeFurnace();
    this._buildPioneerMonument();
  }

  _buildMarketAwning() {
    const x = -2.2;
    const z = -31.8;
    const y = this._groundAt(x, z);
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = -0.35;

    const wood = flatMat(0x7d5838);
    const woodDark = flatMat(0x563c27);
    const awningA = flatMat(0xe08448);
    const awningB = flatMat(0xf7ead0);
    const glowMat = this._addNightGlowMat(
      flatMat(0xffe096, { emissive: 0xffaa33, emissiveIntensity: 0.28, roughness: 0.3 }),
      0.28,
      1.8
    );

    // Side display counter + 2nd awning canopy
    const base = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.95, 2.1), wood);
    base.position.y = 0.48;
    base.castShadow = true;
    base.receiveShadow = true;
    g.add(base);

    for (const px of [-2.0, 2.0]) {
      for (const pz of [-0.9, 0.9]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.9, 0.18), woodDark);
        post.position.set(px, 1.45, pz);
        post.castShadow = true;
        g.add(post);
      }
    }

    const roof = new THREE.Mesh(new THREE.BoxGeometry(5.0, 0.2, 2.9), awningA);
    roof.position.set(0, 2.95, 0.1);
    roof.rotation.x = 0.16;
    roof.castShadow = true;
    g.add(roof);

    for (const sx of [-1.2, 1.2]) {
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.22, 2.94), awningB);
      stripe.position.set(sx, 2.96, 0.1);
      stripe.rotation.x = 0.16;
      g.add(stripe);
    }

    // Overflow produce crates (wheat, pumpkin, apple, fish)
    const crateColors = [0xf2c84b, 0xf27d1c, 0xe64545, 0x62c4e8];
    crateColors.forEach((col, i) => {
      const cx = -1.45 + i * 0.96;
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.4, 0.76), woodDark);
      box.position.set(cx, 1.15, 0.12);
      g.add(box);
      const goods = new THREE.Mesh(new THREE.DodecahedronGeometry(0.32, 0), flatMat(col));
      goods.position.set(cx, 1.42, 0.12);
      g.add(goods);
    });

    // Hanging warm market bunting lanterns
    for (const lx of [-1.9, 0, 1.9]) {
      const lantern = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), glowMat);
      lantern.position.set(lx, 2.45, 1.38);
      g.add(lantern);
    }

    // Tall market banner flag
    const flagPole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 4.4, 6), woodDark);
    flagPole.position.set(2.55, 2.2, 0.4);
    g.add(flagPole);
    const flag = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.65, 0.08), awningA);
    flag.position.set(3.12, 3.85, 0.4);
    g.add(flag);

    this.group.add(g);
    this._registerSlot('market_awning', g, x, z, 2.6, 1.5, -0.35, [
      { type: 'box', x, z, halfW: 2.3, halfD: 1.25, yaw: -0.35 },
    ]);
  }

  _buildHarvestGazebo() {
    const x = -28.2;
    const z = -11.5;
    const y = this._groundAt(x, z);
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = 0.25;

    const stone = flatMat(0x8c949c);
    const wood = flatMat(0x966b43);
    const woodDark = flatMat(0x5e4128);
    const roofMat = flatMat(0x588a4a);
    const hayMat = flatMat(0xe5c158);
    const flowerCols = [0xf47a96, 0xffd766, 0x86d9f7, 0xffa062];

    const floor = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.35, 3.8), stone);
    floor.position.y = 0.175;
    floor.receiveShadow = true;
    g.add(floor);

    const wallBack = new THREE.Mesh(new THREE.BoxGeometry(4.4, 2.5, 0.26), wood);
    wallBack.position.set(0, 1.55, -1.65);
    wallBack.castShadow = true;
    g.add(wallBack);

    for (const px of [-2.1, 2.1]) {
      for (const pz of [-1.6, 1.6]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.24, 2.8, 0.24), woodDark);
        post.position.set(px, 1.6, pz);
        post.castShadow = true;
        g.add(post);
      }
    }

    const roof = new THREE.Mesh(new THREE.ConeGeometry(3.8, 1.65, 4), roofMat);
    roof.rotation.y = Math.PI / 4;
    roof.position.set(0, 3.65, 0);
    roof.castShadow = true;
    g.add(roof);

    // Stacked golden hay bales inside
    for (const [bx, by, bz] of [
      [-1.1, 0.72, -0.55],
      [0.05, 0.72, -0.6],
      [-0.52, 1.4, -0.55],
    ]) {
      const bale = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.7, 0.85), hayMat);
      bale.position.set(bx, by, bz);
      bale.castShadow = true;
      g.add(bale);
    }

    // Lush flanking seasonal flower beds
    for (const sx of [-1.95, 1.95]) {
      const planter = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.42, 0.72), woodDark);
      planter.position.set(sx, 0.21, 2.1);
      g.add(planter);
      for (let i = 0; i < 3; i++) {
        const blossom = new THREE.Mesh(
          new THREE.DodecahedronGeometry(0.24, 0),
          flatMat(flowerCols[(i + (sx > 0 ? 2 : 0)) % flowerCols.length])
        );
        blossom.position.set(sx - 0.4 + i * 0.4, 0.56, 2.1);
        g.add(blossom);
      }
    }

    this.group.add(g);
    this._registerSlot('harvest_gazebo', g, x, z, 2.6, 2.2, 0.25, [
      { type: 'box', x, z, halfW: 2.4, halfD: 1.9, yaw: 0.25 },
    ]);
  }

  _buildRiverLighthouse() {
    const x = 28;
    const z = -6;
    const y = this._groundAt(x, z);
    const g = new THREE.Group();
    g.position.set(x, y, z);

    const stone = flatMat(0x7c8691);
    const plaster = flatMat(0xf4eee0);
    const stripeRed = flatMat(0xc95244);
    const roofBlue = flatMat(0x375573);
    const beaconMat = this._addNightGlowMat(
      flatMat(0xffe99c, { emissive: 0xffc84d, emissiveIntensity: 0.55, roughness: 0.2 }),
      0.55,
      2.2
    );

    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 2.8, 1.1, 8), stone);
    plinth.position.y = 0.55;
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    g.add(plinth);

    const tower1 = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 1.85, 2.6, 8), plaster);
    tower1.position.y = 2.4;
    tower1.castShadow = true;
    g.add(tower1);

    const band = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.46, 1.5, 8), stripeRed);
    band.position.y = 4.45;
    band.castShadow = true;
    g.add(band);

    const tower2 = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.25, 2.1, 8), plaster);
    tower2.position.y = 6.25;
    tower2.castShadow = true;
    g.add(tower2);

    const balcony = new THREE.Mesh(new THREE.CylinderGeometry(1.42, 1.32, 0.26, 8), stone);
    balcony.position.y = 7.42;
    g.add(balcony);

    // Rotating beacon core
    const beaconPivot = new THREE.Group();
    beaconPivot.position.y = 8.15;
    const lanternCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.68, 0), beaconMat);
    lanternCore.scale.set(1, 1.25, 1);
    beaconPivot.add(lanternCore);
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0xffe49e,
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    this._lighthouseBeamMat = beamMat;
    const beam = new THREE.Mesh(new THREE.ConeGeometry(1.8, 7.5, 8, 1, true), beamMat);
    beam.rotation.z = -Math.PI / 2;
    beam.position.x = 3.9;
    beaconPivot.add(beam);
    g.add(beaconPivot);
    this._beaconPivot = beaconPivot;

    const cap = new THREE.Mesh(new THREE.ConeGeometry(1.38, 1.5, 8), roofBlue);
    cap.position.y = 9.5;
    cap.castShadow = true;
    g.add(cap);

    const light = new THREE.PointLight(0xffcf70, 0, 32, 1.4);
    light.position.set(0, 8.2, 0);
    g.add(light);
    this.pointLights.push({ light, baseIntensity: 0.15, nightIntensity: 2.2 });

    this.group.add(g);
    this._registerSlot('river_lighthouse', g, x, z, 2.5, 2.5, 0, [
      { type: 'circle', x, z, radius: 2.45 },
    ]);
  }

  _buildForgeFurnace() {
    const x = -35.2;
    const z = -20.2;
    const y = this._groundAt(x, z);
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = 0.6;

    const stoneDark = flatMat(0x525861);
    const stoneMid = flatMat(0x747c85);
    const goldMat = flatMat(0xf0c259, { metalness: 0.55, roughness: 0.35 });
    const wood = flatMat(0x6b4b32);
    const emberMat = this._addNightGlowMat(
      flatMat(0xff6b2c, { emissive: 0xff4c1a, emissiveIntensity: 0.95, roughness: 0.3 }),
      0.95,
      1.6
    );

    const base = new THREE.Mesh(new THREE.BoxGeometry(3.4, 2.2, 2.6), stoneDark);
    base.position.y = 1.1;
    base.castShadow = true;
    base.receiveShadow = true;
    g.add(base);

    const hearth = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.95, 0.45), emberMat);
    hearth.position.set(0, 1.0, 1.25);
    g.add(hearth);

    // Twin upgraded forge chimneys
    for (const cx of [-0.9, 0.9]) {
      const stack = new THREE.Mesh(new THREE.BoxGeometry(1.05, 3.6, 1.05), stoneMid);
      stack.position.set(cx, 3.6, -0.3);
      stack.castShadow = true;
      g.add(stack);
      const rim = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.25, 1.3), stoneDark);
      rim.position.set(cx, 5.4, -0.3);
      g.add(rim);
    }

    // Golden Master Anvil + wooden rack
    const stump = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.5, 0.72, 6), wood);
    stump.position.set(1.9, 0.36, 1.2);
    g.add(stump);
    const anvil = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.46, 0.52), goldMat);
    anvil.position.set(1.9, 0.92, 1.2);
    anvil.castShadow = true;
    g.add(anvil);

    const rack = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.65, 0.22), wood);
    rack.position.set(-1.95, 0.85, 0.9);
    g.add(rack);
    for (const tx of [-0.4, 0, 0.4]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.2, 0.14), goldMat);
      bar.position.set(-1.95 + tx, 1.1, 1.05);
      g.add(bar);
    }

    const light = new THREE.PointLight(0xff8a3d, 0, 18, 1.5);
    light.position.set(0, 1.5, 1.9);
    g.add(light);
    this.pointLights.push({ light, baseIntensity: 0.4, nightIntensity: 1.9 });

    this.group.add(g);
    this._registerSlot('forge_furnace', g, x, z, 2.3, 1.8, 0.6, [
      { type: 'box', x, z, halfW: 2.0, halfD: 1.55, yaw: 0.6 },
    ]);
  }

  _buildPioneerMonument() {
    const x = -18;
    const z = -29;
    const y = this._groundAt(x, z);
    const g = new THREE.Group();
    g.position.set(x, y, z);

    const marble = flatMat(0xe8e2d4);
    const slate = flatMat(0x526173);
    const goldMat = flatMat(0xf2c85c, { metalness: 0.55, roughness: 0.3 });
    const crystalMat = this._addNightGlowMat(
      flatMat(0x6cf0ff, { emissive: 0x26b8de, emissiveIntensity: 0.85, roughness: 0.18 }),
      0.85,
      1.6
    );

    const tier1 = new THREE.Mesh(new THREE.CylinderGeometry(2.55, 2.95, 0.46, 8), slate);
    tier1.position.y = 0.23;
    tier1.receiveShadow = true;
    tier1.castShadow = true;
    g.add(tier1);

    const tier2 = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 2.05, 0.52, 8), marble);
    tier2.position.y = 0.72;
    tier2.receiveShadow = true;
    tier2.castShadow = true;
    g.add(tier2);

    const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.96, 2.65, 4), marble);
    spire.rotation.y = Math.PI / 4;
    spire.position.y = 2.25;
    spire.castShadow = true;
    g.add(spire);

    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.1, 6, 16), goldMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 3.65;
    g.add(ring);

    const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.62, 0), crystalMat);
    crystal.scale.set(0.85, 1.38, 0.85);
    crystal.position.y = 4.65;
    g.add(crystal);
    this._monumentCrystal = crystal;

    // 4 Corner gold urn braziers
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      const urn = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.22, 0.78, 6), goldMat);
      urn.position.set(Math.cos(a) * 2.15, 0.85, Math.sin(a) * 2.15);
      g.add(urn);
      const flame = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), crystalMat);
      flame.position.set(Math.cos(a) * 2.15, 1.42, Math.sin(a) * 2.15);
      g.add(flame);
    }

    const light = new THREE.PointLight(0x88f0ff, 0, 22, 1.4);
    light.position.set(0, 4.7, 0);
    g.add(light);
    this.pointLights.push({ light, baseIntensity: 0.2, nightIntensity: 1.8 });

    this.group.add(g);
    this._registerSlot('pioneer_monument', g, x, z, 2.4, 2.4, 0, [
      { type: 'circle', x, z, radius: 1.85 },
    ]);
  }

  updateChunkVisibility(isVisibleFn) {
    this._isChunkVisible = typeof isVisibleFn === 'function' ? isVisibleFn : null;
    this._applySlotVisibility();
  }

  _applySlotVisibility() {
    for (const [id, slot] of this.slots.entries()) {
      const inChunk = !this._isChunkVisible || this._isChunkVisible(slot.x, slot.z);
      const isOwned = this.owned.has(id);
      slot.group.visible = inChunk && isOwned;
      if (slot.plannedGroup) {
        slot.plannedGroup.visible = inChunk && !isOwned;
      }
    }
    this.setNightGlow(this._nightFactor);
  }

  syncOwned(ownedIds = []) {
    this.owned = new Set(Array.isArray(ownedIds) ? ownedIds : []);
    this._applySlotVisibility();
  }

  getActiveColliders() {
    const out = [];
    for (const [id, slot] of this.slots.entries()) {
      if (!this.owned.has(id)) continue;
      for (const c of slot.colliders) out.push({ ...c, category: 'building' });
    }
    return out;
  }

  setNightGlow(nightFactor = 0) {
    this._nightFactor = Math.max(0, Math.min(1, nightFactor));
    for (const nm of this.nightMats) {
      nm.mat.emissiveIntensity = nm.baseEmissive + this._nightFactor * nm.nightBoost;
    }
    if (this._lighthouseBeamMat) {
      this._lighthouseBeamMat.opacity = 0.05 + this._nightFactor * 0.26;
    }
    for (const pl of this.pointLights) {
      const parentVisible = pl.light.parent ? pl.light.parent.visible : true;
      const intensity = pl.baseIntensity + this._nightFactor * pl.nightIntensity;
      pl.light.visible = parentVisible && intensity > 0.05;
      pl.light.intensity = intensity;
    }
  }

  update(elapsedTime) {
    if (this._beaconPivot && this.owned.has('river_lighthouse')) {
      this._beaconPivot.rotation.y = elapsedTime * 1.15;
    }
    if (this._monumentCrystal && this.owned.has('pioneer_monument')) {
      this._monumentCrystal.rotation.y = elapsedTime * 1.4;
      this._monumentCrystal.position.y = this._monumentBaseY + Math.sin(elapsedTime * 2.2) * 0.16;
    }
  }
}
