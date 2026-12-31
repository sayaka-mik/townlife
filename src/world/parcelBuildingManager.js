import * as THREE from 'three';
import {
  OUTPOST_HUB_DEF,
  OUTPOST_HUB_ESCALATION,
  PARCEL_BUILDINGS,
  PARCEL_BUILDING_ESCALATION,
  PARCEL_MONUMENT_GLOBAL_BONUS,
  PARCEL_MONUMENT_GLOBAL_CAP,
  calcEscalatedBuildCost,
} from '../config/constants.js';
import { getParcelBounds, getParcelMeta, parcelKey, worldToParcel } from './parcelSystem.js';

function flatMat(color, extra = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    flatShading: true,
    roughness: 0.84,
    metalness: 0.06,
    ...extra,
  });
}

function createSignTexture(title, sub = '보조 거점 · 직원 미요') {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 80;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 256, 80);
    ctx.fillStyle = 'rgba(28, 22, 18, 0.9)';
    ctx.beginPath();
    ctx.roundRect(8, 10, 240, 60, 10);
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#f2c86b';
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff5d6';
    ctx.font = '800 22px "Pretendard", "Noto Sans KR", sans-serif';
    ctx.fillText(title, 128, 36);

    ctx.fillStyle = '#f5ca6d';
    ctx.font = '600 13px "Pretendard", "Noto Sans KR", sans-serif';
    ctx.fillText(sub, 128, 57);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Per-Parcel Outpost Hub ('개척 지부') & Specialized Buildings Manager ('구획 수확 창고', '구획 제재·가공소', '구획 개척 기념비').
 * - Outpost Hub: 1 per non-hub owned parcel (provides map warp, bed sleep, and 1 staff Miyo slot for the 4-tab unified hub modal).
 * - Specialized Buildings: 1 of each per owned parcel (local parcel bonuses + monument global shipping bonus capped at +20%).
 */
export class ParcelBuildingManager {
  constructor(worldRoot, terrain, parcelSystem) {
    this.worldRoot = worldRoot;
    this.terrain = terrain;
    this.parcelSystem = parcelSystem;

    this.group = new THREE.Group();
    this.group.name = 'parcel_buildings';
    this.worldRoot.add(this.group);

    // "px,pz" -> { outpost: { x, z, bedX, bedZ, staffX, staffZ, warpX, warpZ, staffMiyoId } | null, buildings: string[] }
    this.entries = new Map();
    this._meshes = new Map(); // meshKey -> { group, colliders, kind, px, pz }
    this._nightMats = [];
    this._pointLights = [];
    this._spinWheels = [];
    this._monumentCrystals = [];
    this._nightFactor = 0;
    this._isChunkVisible = null;
  }

  updateChunkVisibility(isVisibleFn) {
    this._isChunkVisible = typeof isVisibleFn === 'function' ? isVisibleFn : null;
    for (const item of this._meshes.values()) {
      const vis = !this._isChunkVisible || this._isChunkVisible(item.x, item.z);
      item.group.visible = vis;
    }
    this.setNightGlow(this._nightFactor);
  }

  getBuildingFootprint(px, pz, kind) {
    const key = `${px},${pz}:${kind}`;
    const item = this._meshes.get(key);
    if (item) {
      return { x: item.x, z: item.z, radius: kind === 'outpost_hub' ? 5.6 : 4.2 };
    }
    const off = this._defaultOffsetForBuilding(px, pz, kind);
    const spot = this._findDrySpot(px, pz, off.x, off.z);
    return { x: spot.x, z: spot.z, radius: kind === 'outpost_hub' ? 5.6 : 4.2 };
  }

  _ensureEntry(px, pz) {
    const k = parcelKey(px, pz);
    if (!this.entries.has(k)) {
      this.entries.set(k, { outpost: null, buildings: [] });
    }
    return this.entries.get(k);
  }

  _findDrySpot(px, pz, offsetX, offsetZ, minMargin = 14) {
    const b = getParcelBounds(px, pz);
    const clampX = (v) => Math.max(b.minX + minMargin, Math.min(b.maxX - minMargin, v));
    const clampZ = (v) => Math.max(b.minZ + minMargin, Math.min(b.maxZ - minMargin, v));
    const isGood = (x, z) => {
      const checkPts = [
        [x, z],
        [x, z + 5.2], // staff & front yard clearance
        [x, z + 6.8], // warp landing clearance
        [x - 3.3, z + 3.0], // porch bed clearance
      ];
      for (const [px0, pz0] of checkPts) {
        const wInfo = this.terrain?.getWaterInfo?.(px0, pz0);
        if (wInfo && wInfo.submerged) return false;
        const gY = this.terrain?.getGroundHeight?.(px0, pz0) ?? 0;
        if (gY <= -0.2) return false;
      }
      return true;
    };

    const cx = clampX(b.cx + offsetX);
    const cz = clampZ(b.cz + offsetZ);
    if (isGood(cx, cz)) return { x: Number(cx.toFixed(1)), z: Number(cz.toFixed(1)) };

    // Spiral outward to locate a guaranteed dry buildable spot inside the parcel
    for (let r = 10; r <= 78; r += 10) {
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        const tx = clampX(b.cx + offsetX + Math.cos(a) * r);
        const tz = clampZ(b.cz + offsetZ + Math.sin(a) * r);
        if (isGood(tx, tz)) return { x: Number(tx.toFixed(1)), z: Number(tz.toFixed(1)) };
      }
    }
    return { x: Number(cx.toFixed(1)), z: Number(cz.toFixed(1)) };
  }

  _defaultOffsetForBuilding(px, pz, kind) {
    // Keep starter hub (0,0) clear of central village NPCs/cottage (-18, -28) & river
    if (px === 0 && pz === 0) {
      if (kind === 'parcel_barn') return { x: -42, z: 24 };
      if (kind === 'parcel_mill') return { x: -58, z: -18 };
      if (kind === 'parcel_monument') return { x: -42, z: -42 };
    }
    if (kind === 'outpost_hub') return { x: 0, z: 0 };
    if (kind === 'parcel_barn') return { x: -16, z: 12 };
    if (kind === 'parcel_mill') return { x: 16, z: 12 };
    if (kind === 'parcel_monument') return { x: 0, z: -18 };
    return { x: 0, z: 0 };
  }

  _makeOutpostRecord(px, pz, x, z, staffMiyoId = null) {
    return {
      x: Number(x.toFixed(1)),
      z: Number(z.toFixed(1)),
      bedX: Number((x - 3.3).toFixed(1)),
      bedZ: Number((z + 3.0).toFixed(1)),
      // Place staff Miyo clearly out in front of the porch (away from wall z+1.7 & signboard x+3.8, z+4.65)
      staffX: Number((x + 1.5).toFixed(1)),
      staffZ: Number((z + 5.1).toFixed(1)),
      warpX: Number((x - 0.6).toFixed(1)),
      warpZ: Number((z + 6.8).toFixed(1)),
      staffMiyoId: staffMiyoId ? String(staffMiyoId).toUpperCase() : null,
    };
  }

  loadState(saved) {
    this._clearAllMeshes();
    this.entries.clear();
    if (!saved || typeof saved !== 'object') return;
    const validIds = new Set(PARCEL_BUILDINGS.map((b) => b.id));
    for (const [k, raw] of Object.entries(saved)) {
      if (!/^-?\d+,-?\d+$/.test(k) || !raw || typeof raw !== 'object') continue;
      const [px, pz] = k.split(',').map(Number);
      if (!Number.isFinite(px) || !Number.isFinite(pz)) continue;
      const entry = this._ensureEntry(px, pz);
      if (raw.outpost && !(px === 0 && pz === 0)) {
        const off = this._defaultOffsetForBuilding(px, pz, 'outpost_hub');
        const spot =
          Number.isFinite(raw.outpost.x) && Number.isFinite(raw.outpost.z)
            ? { x: Number(raw.outpost.x), z: Number(raw.outpost.z) }
            : this._findDrySpot(px, pz, off.x, off.z);
        entry.outpost = this._makeOutpostRecord(px, pz, spot.x, spot.z, raw.outpost.staffMiyoId || null);
      }
      if (Array.isArray(raw.buildings)) {
        entry.buildings = [...new Set(raw.buildings.filter((id) => validIds.has(id)))];
      }
    }
    this.rebuildAllVisuals();
  }

  serialize() {
    const out = {};
    for (const [k, entry] of this.entries.entries()) {
      if (!entry.outpost && (!entry.buildings || entry.buildings.length === 0)) continue;
      out[k] = {
        outpost: entry.outpost
          ? {
              x: entry.outpost.x,
              z: entry.outpost.z,
              staffMiyoId: entry.outpost.staffMiyoId || null,
            }
          : null,
        buildings: [...(entry.buildings || [])],
      };
    }
    return out;
  }

  hasOutpost(px, pz) {
    return Boolean(this.entries.get(parcelKey(px, pz))?.outpost);
  }

  getOutpost(px, pz) {
    const e = this.entries.get(parcelKey(px, pz));
    if (!e?.outpost) return null;
    const meta = getParcelMeta(px, pz);
    return {
      key: parcelKey(px, pz),
      px,
      pz,
      name: `${meta.name} 지부`,
      parcelName: meta.name,
      ...e.outpost,
    };
  }

  getOutposts() {
    const out = [];
    for (const [k, e] of this.entries.entries()) {
      if (!e?.outpost) continue;
      const [px, pz] = k.split(',').map(Number);
      const meta = getParcelMeta(px, pz);
      out.push({
        key: k,
        px,
        pz,
        name: `${meta.name} 지부`,
        parcelName: meta.name,
        ...e.outpost,
      });
    }
    return out;
  }

  buildOutpost(px, pz) {
    if (px === 0 && pz === 0) {
      return { ok: false, reason: '중앙 강변 마을(0,0)은 이미 본 거점입니다.' };
    }
    if (!this.parcelSystem?.isParcelOwned?.(px, pz)) {
      return { ok: false, reason: '소유한 구획에만 개척 지부를 건설할 수 있습니다.' };
    }
    const entry = this._ensureEntry(px, pz);
    if (entry.outpost) {
      return { ok: false, reason: '이 구획에는 이미 개척 지부가 완공되어 있습니다.' };
    }
    const off = this._defaultOffsetForBuilding(px, pz, 'outpost_hub');
    const spot = this._findDrySpot(px, pz, off.x, off.z);
    entry.outpost = this._makeOutpostRecord(px, pz, spot.x, spot.z, null);
    this._mountOutpostMesh(px, pz, entry.outpost);
    this.setNightGlow(this._nightFactor);
    return { ok: true, outpost: this.getOutpost(px, pz), def: OUTPOST_HUB_DEF };
  }

  assignStaffMiyo(px, pz, miyoId) {
    const norm = miyoId ? String(miyoId).toUpperCase() : null;
    if (norm) {
      // A single Miyo can only staff one outpost at a time
      this.unassignStaffMiyo(norm);
    }
    const entry = this.entries.get(parcelKey(px, pz));
    if (!entry?.outpost) return { ok: false, reason: '먼저 이 구획에 개척 지부를 건설하세요.' };
    const prevStaffId = entry.outpost.staffMiyoId || null;
    entry.outpost.staffMiyoId = norm;
    return { ok: true, outpost: this.getOutpost(px, pz), prevStaffId };
  }

  unassignStaffMiyo(miyoId) {
    const norm = String(miyoId || '').toUpperCase();
    if (!norm) return;
    for (const e of this.entries.values()) {
      if (e.outpost?.staffMiyoId === norm) {
        e.outpost.staffMiyoId = null;
      }
    }
  }

  getStaffedOutpostByMiyoId(miyoId) {
    const norm = String(miyoId || '').toUpperCase();
    for (const [k, e] of this.entries.entries()) {
      if (e.outpost?.staffMiyoId === norm) {
        const [px, pz] = k.split(',').map(Number);
        return this.getOutpost(px, pz);
      }
    }
    return null;
  }

  getNearestOutpostBed(pos, maxDist = 3.6) {
    let best = null;
    let bestD = maxDist;
    for (const ob of this.getOutposts()) {
      const d = Math.hypot(pos.x - ob.bedX, pos.z - ob.bedZ);
      if (d <= bestD) {
        bestD = d;
        best = ob;
      }
    }
    return best;
  }

  getParcelBuildings(px, pz) {
    return [...(this.entries.get(parcelKey(px, pz))?.buildings || [])];
  }

  hasParcelBuilding(px, pz, buildingId) {
    return Boolean(this.entries.get(parcelKey(px, pz))?.buildings?.includes(buildingId));
  }

  buildParcelBuilding(px, pz, buildingId) {
    const def = PARCEL_BUILDINGS.find((b) => b.id === buildingId);
    if (!def) return { ok: false, reason: '존재하지 않는 구획 건물입니다.' };
    if (!this.parcelSystem?.isParcelOwned?.(px, pz)) {
      return { ok: false, reason: '소유한 구획에만 건설할 수 있습니다.' };
    }
    const entry = this._ensureEntry(px, pz);
    if (entry.buildings.includes(buildingId)) {
      return { ok: false, reason: `이미 [${def.name}]이(가) 건설되어 있습니다.` };
    }
    entry.buildings.push(buildingId);
    const off = this._defaultOffsetForBuilding(px, pz, buildingId);
    const spot = this._findDrySpot(px, pz, off.x, off.z);
    this._mountBuildingMesh(px, pz, buildingId, spot.x, spot.z);
    this.setNightGlow(this._nightFactor);
    return { ok: true, def, spot };
  }

  getOutpostCount() {
    let count = 0;
    for (const e of this.entries.values()) {
      if (e?.outpost) count++;
    }
    return count;
  }

  getBuildingCount(buildingId) {
    let count = 0;
    for (const e of this.entries.values()) {
      if (e?.buildings?.includes(buildingId)) count++;
    }
    return count;
  }

  getOutpostCost(existingCount = this.getOutpostCount()) {
    return calcEscalatedBuildCost(
      OUTPOST_HUB_DEF.cost,
      existingCount,
      OUTPOST_HUB_ESCALATION.goldRate,
      OUTPOST_HUB_ESCALATION.matRate
    );
  }

  getParcelBuildingCost(buildingId, existingCount = this.getBuildingCount(buildingId)) {
    const def = PARCEL_BUILDINGS.find((b) => b.id === buildingId);
    if (!def) return null;
    return {
      ...calcEscalatedBuildCost(
        def.cost,
        existingCount,
        PARCEL_BUILDING_ESCALATION.goldRate,
        PARCEL_BUILDING_ESCALATION.matRate
      ),
      def,
    };
  }

  getParcelBonuses(px, pz) {
    const entry = this.entries.get(parcelKey(px, pz));
    const list = entry?.buildings || [];
    const hasBarn = list.includes('parcel_barn');
    const hasMill = list.includes('parcel_mill');
    const hasMonument = list.includes('parcel_monument');
    const barnDef = PARCEL_BUILDINGS.find((b) => b.id === 'parcel_barn');
    const millDef = PARCEL_BUILDINGS.find((b) => b.id === 'parcel_mill');
    const monumentDef = PARCEL_BUILDINGS.find((b) => b.id === 'parcel_monument');
    return {
      cropYieldBonus: hasBarn ? (barnDef?.cropYieldBonus ?? 0.25) : 0,
      shippingBonus: hasBarn ? (barnDef?.shippingBonus ?? 0.1) : 0,
      woodBonus: hasMill ? (millDef?.woodBonus ?? 1) : 0,
      mineBonusChance: hasMill ? (millDef?.mineBonusChance ?? 0.25) : 0,
      miyoSpeedMult: hasMonument ? (monumentDef?.miyoSpeedMult ?? 1.3) : 1.0,
      hasOutpost: Boolean(entry?.outpost),
      hasBarn,
      hasMill,
      hasMonument,
      buildings: [...list],
    };
  }

  getParcelBonusesAtWorld(x, z) {
    const [px, pz] = worldToParcel(x, z);
    return this.getParcelBonuses(px, pz);
  }

  getGlobalMonumentBonus() {
    let count = 0;
    for (const e of this.entries.values()) {
      if (e.buildings?.includes('parcel_monument')) count++;
    }
    const pct = Math.min(PARCEL_MONUMENT_GLOBAL_CAP, count * PARCEL_MONUMENT_GLOBAL_BONUS);
    return {
      count,
      pct,
      cap: PARCEL_MONUMENT_GLOBAL_CAP,
      perMonument: PARCEL_MONUMENT_GLOBAL_BONUS,
    };
  }

  getTotalSlotCount(px, pz) {
    const entry = this.entries.get(parcelKey(px, pz));
    const maxSlots = px === 0 && pz === 0 ? 3 : 4;
    const used = (entry?.outpost ? 1 : 0) + (entry?.buildings?.length || 0);
    return { used, maxSlots };
  }

  _clearAllMeshes() {
    for (const item of this._meshes.values()) {
      this.group.remove(item.group);
      item.group.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) {
          if (obj.material.map) obj.material.map.dispose();
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        }
      });
    }
    this._meshes.clear();
    this._nightMats = [];
    this._pointLights = [];
    this._spinWheels = [];
    this._monumentCrystals = [];
  }

  rebuildAllVisuals() {
    this._clearAllMeshes();
    for (const [k, entry] of this.entries.entries()) {
      const [px, pz] = k.split(',').map(Number);
      if (entry.outpost) {
        this._mountOutpostMesh(px, pz, entry.outpost);
      }
      for (const bId of entry.buildings || []) {
        const off = this._defaultOffsetForBuilding(px, pz, bId);
        const spot = this._findDrySpot(px, pz, off.x, off.z);
        this._mountBuildingMesh(px, pz, bId, spot.x, spot.z);
      }
    }
    this.setNightGlow(this._nightFactor);
  }

  syncHeightsToTerrain() {
    this.rebuildAllVisuals();
  }

  _addNightGlow(mat, baseEmissive = 0.25, nightBoost = 1.6) {
    this._nightMats.push({ mat, baseEmissive, nightBoost });
    return mat;
  }

  _mountOutpostMesh(px, pz, outpost) {
    const key = `${px},${pz}:outpost_hub`;
    if (this._meshes.has(key)) return;

    const x = outpost.x;
    const z = outpost.z;
    const y = Math.max(-0.2, this.terrain.getGroundHeight(x, z));
    const g = new THREE.Group();
    g.name = `outpost_hub_${px}_${pz}`;
    g.position.set(x, y, z);

    const stone = flatMat(0x7c848c);
    const plaster = flatMat(0xf1e6cf);
    const wood = flatMat(0x8a5c36);
    const woodDark = flatMat(0x543822);
    const roofMat = flatMat(0xc45a40);
    const blanketMat = flatMat(0x4c79b5);
    const pillowMat = flatMat(0xf7f5ef);
    const winGlow = this._addNightGlow(
      flatMat(0xffe194, { emissive: 0xffb340, emissiveIntensity: 0.25, roughness: 0.28 }),
      0.25,
      1.75
    );

    // Wide stone foundation + timber deck (deep skirt to stay grounded on gentle slopes)
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(8.8, 1.4, 7.6), stone);
    plinth.position.set(0, -0.5, 0.8);
    plinth.receiveShadow = true;
    g.add(plinth);

    const deck = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.2, 3.0), wood);
    deck.position.set(0, 0.22, 3.1);
    deck.receiveShadow = true;
    g.add(deck);

    // Cozy Outpost Cabin body
    const walls = new THREE.Mesh(new THREE.BoxGeometry(6.4, 3.1, 4.2), plaster);
    walls.position.set(0, 1.75, -0.5);
    walls.castShadow = true;
    walls.receiveShadow = true;
    g.add(walls);

    // Timber corner beams
    for (const bx of [-3.18, 3.18]) {
      for (const bz of [-2.58, 1.58]) {
        const beam = new THREE.Mesh(new THREE.BoxGeometry(0.28, 3.2, 0.28), woodDark);
        beam.position.set(bx, 1.75, bz);
        g.add(beam);
      }
    }

    // Pitched warm terracotta roof
    const roof = new THREE.Mesh(new THREE.ConeGeometry(5.6, 2.35, 4), roofMat);
    roof.rotation.y = Math.PI / 4;
    roof.scale.set(1.06, 1.0, 0.82);
    roof.position.set(0, 4.35, -0.5);
    roof.castShadow = true;
    g.add(roof);

    // Door + warm glowing windows
    const door = new THREE.Mesh(new THREE.BoxGeometry(1.3, 2.05, 0.16), woodDark);
    door.position.set(0, 1.25, 1.62);
    g.add(door);

    for (const wx of [-1.95, 1.95]) {
      const win = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.95, 0.14), winGlow);
      win.position.set(wx, 1.95, 1.62);
      g.add(win);
    }

    // Porch roof & posts
    const porchRoof = new THREE.Mesh(new THREE.BoxGeometry(8.2, 0.2, 2.8), roofMat);
    porchRoof.position.set(0, 2.85, 3.0);
    porchRoof.rotation.x = 0.14;
    porchRoof.castShadow = true;
    g.add(porchRoof);
    for (const pxOff of [-3.8, 3.8]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.22, 2.6, 0.22), woodDark);
      p.position.set(pxOff, 1.48, 4.15);
      g.add(p);
    }

    // Small Outpost Bed on left porch (matches bedX = x - 3.3, bedZ = z + 3.0)
    const bedFrame = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.42, 2.1), woodDark);
    bedFrame.position.set(-3.3, 0.48, 3.0);
    bedFrame.castShadow = true;
    const mattress = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.26, 1.94), pillowMat);
    mattress.position.set(-3.3, 0.72, 3.0);
    const blanket = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.29, 1.3), blanketMat);
    blanket.position.set(-3.3, 0.76, 3.28);
    g.add(bedFrame, mattress, blanket);

    // Outpost Hanging Lantern
    const lantern = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 0), winGlow);
    lantern.position.set(1.5, 2.42, 4.0);
    g.add(lantern);

    const light = new THREE.PointLight(0xffcb72, 0, 26, 1.4);
    light.position.set(1.5, 2.5, 4.1);
    g.add(light);
    this._pointLights.push({ light, baseIntensity: 0.1, nightIntensity: 2.1 });

    // Wooden Signboard ("개척 지부")
    const signPole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 2.6, 6), woodDark);
    signPole.position.set(3.8, 1.3, 4.65);
    g.add(signPole);
    const meta = getParcelMeta(px, pz);
    const signTex = createSignTexture(`${meta.shortBadge} 개척 지부`, '수면 · 워프 · 직원 미요');
    const signBoard = new THREE.Mesh(
      new THREE.PlaneGeometry(2.7, 0.84),
      new THREE.MeshBasicMaterial({ map: signTex, side: THREE.DoubleSide })
    );
    signBoard.position.set(3.8, 2.65, 4.72);
    g.add(signBoard);

    this.group.add(g);
    g.visible = !this._isChunkVisible || this._isChunkVisible(x, z);
    this._meshes.set(key, {
      group: g,
      kind: 'outpost_hub',
      px,
      pz,
      x,
      z,
      colliders: [
        { type: 'box', x, z: z - 0.5, halfW: 3.3, halfD: 2.2, yaw: 0 },
        { type: 'box', x: outpost.bedX, z: outpost.bedZ, halfW: 0.78, halfD: 1.15, yaw: 0 },
      ],
    });
  }

  _mountBuildingMesh(px, pz, buildingId, x, z) {
    const key = `${px},${pz}:${buildingId}`;
    if (this._meshes.has(key)) return;
    const y = Math.max(-0.2, this.terrain.getGroundHeight(x, z));
    const g = new THREE.Group();
    g.name = `${buildingId}_${px}_${pz}`;
    g.position.set(x, y, z);

    let colliders = [];

    if (buildingId === 'parcel_barn') {
      const stone = flatMat(0x7c848c);
      const barnRed = flatMat(0xb8463a);
      const roofDark = flatMat(0x524844);
      const trimWhite = flatMat(0xf4eee0);
      const hay = flatMat(0xe5c158);

      const base = new THREE.Mesh(new THREE.BoxGeometry(6.2, 1.3, 5.2), stone);
      base.position.y = -0.5;
      base.receiveShadow = true;
      g.add(base);

      const body = new THREE.Mesh(new THREE.BoxGeometry(5.6, 3.0, 4.4), barnRed);
      body.position.y = 1.65;
      body.castShadow = true;
      body.receiveShadow = true;
      g.add(body);

      const roof = new THREE.Mesh(new THREE.ConeGeometry(4.6, 2.1, 4), roofDark);
      roof.rotation.y = Math.PI / 4;
      roof.scale.set(1.12, 1.0, 0.9);
      roof.position.y = 4.15;
      roof.castShadow = true;
      g.add(roof);

      const door = new THREE.Mesh(new THREE.BoxGeometry(2.1, 2.1, 0.14), trimWhite);
      door.position.set(0, 1.25, 2.22);
      g.add(door);

      const doorIn = new THREE.Mesh(new THREE.BoxGeometry(1.75, 1.75, 0.18), barnRed);
      doorIn.position.set(0, 1.25, 2.24);
      g.add(doorIn);

      for (const [hx, hy, hz] of [
        [3.3, 0.55, 1.4],
        [3.3, 0.55, 0.25],
        [3.3, 1.25, 0.85],
      ]) {
        const bale = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.7, 0.95), hay);
        bale.position.set(hx, hy, hz);
        bale.castShadow = true;
        g.add(bale);
      }
      colliders = [{ type: 'box', x, z, halfW: 3.1, halfD: 2.5, yaw: 0 }];
    } else if (buildingId === 'parcel_mill') {
      const stone = flatMat(0x707880);
      const wood = flatMat(0x8c623d);
      const woodDark = flatMat(0x523720);
      const roofGreen = flatMat(0x4c6e46);
      const iron = flatMat(0x8f9ca8, { metalness: 0.48, roughness: 0.4 });
      const logMat = flatMat(0x78502e);

      const base = new THREE.Mesh(new THREE.BoxGeometry(6.0, 1.3, 4.8), stone);
      base.position.y = -0.5;
      g.add(base);

      const body = new THREE.Mesh(new THREE.BoxGeometry(4.6, 2.7, 3.6), wood);
      body.position.set(-0.4, 1.5, 0);
      body.castShadow = true;
      g.add(body);

      const roof = new THREE.Mesh(new THREE.ConeGeometry(3.8, 1.8, 4), roofGreen);
      roof.rotation.y = Math.PI / 4;
      roof.scale.set(1.18, 1.0, 0.86);
      roof.position.set(-0.4, 3.7, 0);
      roof.castShadow = true;
      g.add(roof);

      const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.9, 2.8, 0.9), stone);
      chimney.position.set(-1.9, 3.6, -1.0);
      g.add(chimney);

      // Rotating sawmill wheel / blade
      const wheelPivot = new THREE.Group();
      wheelPivot.position.set(2.35, 1.65, 0.15);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.14, 6, 12), iron);
      rim.rotation.y = Math.PI / 2;
      wheelPivot.add(rim);
      for (let i = 0; i < 4; i++) {
        const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.2, 0.16), woodDark);
        spoke.rotation.x = (i * Math.PI) / 4;
        wheelPivot.add(spoke);
      }
      g.add(wheelPivot);
      this._spinWheels.push(wheelPivot);

      // Stacked timber logs
      for (const [lx, ly] of [
        [-2.2, 0.4],
        [-1.3, 0.4],
        [-1.75, 0.95],
      ]) {
        const log = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 1.8, 6), logMat);
        log.rotation.x = Math.PI / 2;
        log.position.set(lx + 0.5, ly, 2.45);
        log.castShadow = true;
        g.add(log);
      }
      colliders = [{ type: 'box', x: x - 0.3, z, halfW: 2.8, halfD: 2.2, yaw: 0 }];
    } else if (buildingId === 'parcel_monument') {
      const slate = flatMat(0x526173);
      const marble = flatMat(0xe5dfd0);
      const goldMat = flatMat(0xf2c85c, { metalness: 0.55, roughness: 0.3 });
      const crysMat = this._addNightGlow(
        flatMat(0xffe066, { emissive: 0xffa826, emissiveIntensity: 0.72, roughness: 0.2 }),
        0.72,
        1.5
      );

      const t1 = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 2.7, 0.9, 6), slate);
      t1.position.y = -0.15;
      t1.receiveShadow = true;
      g.add(t1);

      const t2 = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 1.8, 0.65, 6), marble);
      t2.position.y = 0.62;
      g.add(t2);

      const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.88, 3.2, 4), marble);
      spire.rotation.y = Math.PI / 4;
      spire.position.y = 2.55;
      spire.castShadow = true;
      g.add(spire);

      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.86, 0.09, 6, 14), goldMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 4.25;
      g.add(ring);

      const crys = new THREE.Mesh(new THREE.OctahedronGeometry(0.54, 0), crysMat);
      crys.scale.set(0.85, 1.4, 0.85);
      crys.position.y = 5.2;
      g.add(crys);
      this._monumentCrystals.push({ mesh: crys, baseY: 5.2 });

      const light = new THREE.PointLight(0xffd26e, 0, 20, 1.4);
      light.position.set(0, 5.2, 0);
      g.add(light);
      this._pointLights.push({ light, baseIntensity: 0.18, nightIntensity: 1.7 });

      colliders = [{ type: 'circle', x, z, radius: 1.95 }];
    }

    this.group.add(g);
    g.visible = !this._isChunkVisible || this._isChunkVisible(x, z);
    this._meshes.set(key, { group: g, kind: buildingId, px, pz, x, z, colliders });
  }

  getActiveColliders() {
    const out = [];
    for (const item of this._meshes.values()) {
      for (const c of item.colliders) out.push({ ...c, category: 'building' });
    }
    return out;
  }

  setNightGlow(nightFactor = 0) {
    this._nightFactor = Math.max(0, Math.min(1, nightFactor));
    for (const nm of this._nightMats) {
      nm.mat.emissiveIntensity = nm.baseEmissive + this._nightFactor * nm.nightBoost;
    }
    for (const pl of this._pointLights) {
      const parentVisible = pl.light.parent ? pl.light.parent.visible : true;
      const intensity = pl.baseIntensity + this._nightFactor * pl.nightIntensity;
      pl.light.visible = parentVisible && intensity > 0.05;
      pl.light.intensity = intensity;
    }
  }

  update(elapsedTime) {
    for (const w of this._spinWheels) {
      w.rotation.x = elapsedTime * 1.1;
    }
    for (let i = 0; i < this._monumentCrystals.length; i++) {
      const c = this._monumentCrystals[i];
      c.mesh.rotation.y = elapsedTime * 1.3 + i;
      c.mesh.position.y = c.baseY + Math.sin(elapsedTime * 2.1 + i) * 0.15;
    }
  }
}
