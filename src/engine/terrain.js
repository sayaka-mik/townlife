import * as THREE from 'three';
import { WORLD_CONFIG } from '../config/constants.js';
import { getPalette } from '../config/palettes.js';
import { getProceduralTextures } from './proceduralTextures.js';

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function smoothstep(t) {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

// Deterministic 2D hash in [0, 1) — zero Math.random()
export function hash2D(ix, iz, seed = 1337) {
  let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  n = (n ^ (n >>> 16)) >>> 0;
  return n / 4294967296;
}

export function valueNoise2D(x, z, seed = 1337) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = smoothstep(x - ix);
  const fz = smoothstep(z - iz);

  const a = hash2D(ix, iz, seed);
  const b = hash2D(ix + 1, iz, seed);
  const c = hash2D(ix, iz + 1, seed);
  const d = hash2D(ix + 1, iz + 1, seed);

  return lerp(lerp(a, b, fx), lerp(c, d, fx), fz);
}

export function fbm2D(x, z, seed = 1337) {
  let sum = 0;
  let amp = 0.58;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < 3; i++) {
    sum += (valueNoise2D(x * freq, z * freq, seed + i * 97) * 2 - 1) * amp;
    norm += amp;
    amp *= 0.45;
    freq *= 2.08;
  }
  return sum / norm;
}

export function ridgeNoise2D(x, z, seed = 2111) {
  const n1 = 1 - Math.abs(fbm2D(x, z, seed));
  const n2 = 1 - Math.abs(valueNoise2D(x * 2.1, z * 2.1, seed + 173) * 2 - 1);
  return Math.pow(clamp(n1 * 0.72 + n2 * 0.28, 0, 1), 2.15);
}

function pointToSegment(px, pz, ax, az, bx, bz) {
  const vx = bx - ax;
  const vz = bz - az;
  const lenSq = vx * vx + vz * vz;
  let u = 0;
  if (lenSq > 1e-6) {
    u = clamp(((px - ax) * vx + (pz - az) * vz) / lenSq, 0, 1);
  }
  const cx = ax + vx * u;
  const cz = az + vz * u;
  return { dist: Math.hypot(px - cx, pz - cz), u, cx, cz };
}

export function pointToPolyline(px, pz, points) {
  let minDist = Infinity;
  for (let i = 0; i < points.length - 1; i++) {
    const [ax, az] = points[i];
    const [bx, bz] = points[i + 1];
    const { dist } = pointToSegment(px, pz, ax, az, bx, bz);
    if (dist < minDist) minDist = dist;
  }
  return minDist;
}

/**
 * Evaluates shortest distance from (px, pz) to a variable-width river polyline.
 * Points may be [x, z] or [x, z, width]. Falls back to river.width when omitted.
 */
export function pointToRiverPolyline(px, pz, river) {
  const points = river.points || [];
  const baseW = river.width || 10;
  let minDist = Infinity;
  let bestWidth = baseW;
  let bestEdge = Infinity;
  for (let i = 0; i < points.length - 1; i++) {
    const pA = points[i];
    const pB = points[i + 1];
    const { dist, u } = pointToSegment(px, pz, pA[0], pA[1], pB[0], pB[1]);
    const wA = typeof pA[2] === 'number' ? pA[2] : baseW;
    const wB = typeof pB[2] === 'number' ? pB[2] : baseW;
    const segW = lerp(wA, wB, smoothstep(u));
    const edge = dist - segW * 0.5;
    if (edge < bestEdge) {
      bestEdge = edge;
      minDist = dist;
      bestWidth = segW;
    }
  }
  return { dist: minDist, width: bestWidth, halfW: bestWidth * 0.5, edgeDist: bestEdge };
}

function pointToElevationPolyline(px, pz, points) {
  let minDist = Infinity;
  let interpY = null;
  for (let i = 0; i < points.length - 1; i++) {
    const pA = points[i];
    const pB = points[i + 1];
    const { dist, u } = pointToSegment(px, pz, pA[0], pA[1], pB[0], pB[1]);
    if (dist < minDist) {
      minDist = dist;
      if (typeof pA[2] === 'number' && typeof pB[2] === 'number') {
        interpY = lerp(pA[2], pB[2], smoothstep(u));
      }
    }
  }
  return { dist: minDist, y: interpY };
}

function computePolylineBounds(points, pad) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < points.length; i++) {
    const [x, z] = points[i];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  return { minX: minX - pad, maxX: maxX + pad, minZ: minZ - pad, maxZ: maxZ + pad };
}

export function chunkCoordKey(cx, cz) {
  return `${cx},${cz}`;
}

export function worldToChunkCoord(x, z) {
  const s = WORLD_CONFIG.CHUNK_SIZE;
  return [Math.floor((x + s * 0.5) / s), Math.floor((z + s * 0.5) / s)];
}

/**
 * Constrained Seed Terrain Synthesizer with O(1) 2.0u Baked Heightmap + Exact 5.0u Mesh Grid.
 * Guarantees 0.000u vertical mismatch between rendered triangles and character/tile grounding!
 */
export class TerrainEngine {
  constructor() {
    this.macro = null;
    this.chunks = new Map();
    this._normalTmp = new THREE.Vector3();
    this.pierHeightProvider = null;

    this.bakedHeights = null;
    this._baseBakedHeights = null;
    this.bakedRoad = null;
    this.bakedShore = null;
    this.bakedWater = null;
    this.bakeMinX = -WORLD_CONFIG.WORLD_HALF;
    this.bakeMinZ = -WORLD_CONFIG.WORLD_HALF;
    this.bakeStep = WORLD_CONFIG.HEIGHTMAP_STEP;
    this.bakeCols = 0;
    this.bakeRows = 0;

    this.meshHeights = null;
    this._baseMeshHeights = null;
    this.meshStep = WORLD_CONFIG.CHUNK_SIZE / WORLD_CONFIG.TERRAIN_SEGMENTS;
    this.meshCols = 0;
    this.meshRows = 0;
    this.bakeTimeMs = 0;
    this._parcelFlattenTargets = new Map();
  }

  setPierHeightProvider(fn) {
    this.pierHeightProvider = fn;
  }

  /**
   * Instant O(1) seasonal color tint across all streamed terrain & water chunks.
   */
  setSeasonTint(terrainHex = 0xffffff, waterHex = 0x4892ab) {
    if (this._sharedTerrainMat) {
      this._sharedTerrainMat.color.setHex(terrainHex);
    }
    if (this._sharedWaterMat) {
      this._sharedWaterMat.color.setHex(waterHex);
    }
  }

  setWorldMacro(macro) {
    this.macro = macro;
    this.seed = macro.seed || 202604;
    this._riverBounds = (macro.rivers || []).map((r) => {
      let maxW = r.width || 10;
      for (const p of r.points || []) {
        if (typeof p[2] === 'number' && p[2] > maxW) maxW = p[2];
      }
      const pad = maxW * 0.5 + Math.max(r.bankWidth || 22, (r.bankWidth || 22) + (r.valleyWidth || 0)) + 26;
      return computePolylineBounds(r.points, pad);
    });
    this._roadBounds = (macro.roads || []).map((r) =>
      computePolylineBounds(r.points, (r.corridorWidth || 18) + r.width * 0.5 + 14)
    );
    this._bakeHeightmap();
  }

  _bakeHeightmap() {
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    const b = this.macro.bounds;
    const step = WORLD_CONFIG.HEIGHTMAP_STEP;
    const cols = Math.floor((b.maxX - b.minX) / step) + 1;
    const rows = Math.floor((b.maxZ - b.minZ) / step) + 1;
    const total = cols * rows;

    const heights = new Float32Array(total);
    const road = new Uint8Array(total);
    const shore = new Uint8Array(total);
    const water = new Uint8Array(total);

    for (let iz = 0; iz < rows; iz++) {
      const wz = b.minZ + iz * step;
      const rowOff = iz * cols;
      for (let ix = 0; ix < cols; ix++) {
        const wx = b.minX + ix * step;
        const s = this.sampleAnalytic(wx, wz);
        const idx = rowOff + ix;
        heights[idx] = s.height;
        road[idx] = Math.round(clamp(s.roadWeight, 0, 1) * 255);
        shore[idx] = Math.round(clamp(s.shoreWeight, 0, 1) * 255);
        if (s.hasWater) {
          water[idx] = s.waterLevel < -1.0 ? 2 : 1;
        }
      }
    }

    this.bakeMinX = b.minX;
    this.bakeMinZ = b.minZ;
    this.bakeStep = step;
    this.bakeCols = cols;
    this.bakeRows = rows;
    this.bakedHeights = heights;
    this._baseBakedHeights = new Float32Array(heights);
    this.bakedRoad = road;
    this.bakedShore = shore;
    this.bakedWater = water;

    // Exact 5.0u PlaneGeometry vertex buffer so rendered triangles & physics match 1:1
    const mStep = WORLD_CONFIG.CHUNK_SIZE / WORLD_CONFIG.TERRAIN_SEGMENTS;
    const mCols = Math.floor((b.maxX - b.minX) / mStep) + 1;
    const mRows = Math.floor((b.maxZ - b.minZ) / mStep) + 1;
    const mHeights = new Float32Array(mCols * mRows);
    for (let iz = 0; iz < mRows; iz++) {
      const wz = b.minZ + iz * mStep;
      const rowOff = iz * mCols;
      for (let ix = 0; ix < mCols; ix++) {
        const wx = b.minX + ix * mStep;
        mHeights[rowOff + ix] = this.sampleBakedFast(wx, wz).height;
      }
    }
    this.meshStep = mStep;
    this.meshCols = mCols;
    this.meshRows = mRows;
    this.meshHeights = mHeights;
    this._baseMeshHeights = new Float32Array(mHeights);
    this._parcelFlattenTargets.clear();
    this.bakeTimeMs = typeof performance !== 'undefined' ? +(performance.now() - t0).toFixed(1) : 0;
  }

  /**
   * Computes a smooth protection factor in [0, 1] where 1 means NEVER flatten
   * (Village Hub, starter meadow, rivers, ponds, sandy banks, roads, bridges).
   */
  _getFlattenProtectFactor(wx, wz, bakedIdx) {
    const wFlag = this.bakedWater[bakedIdx];
    if (wFlag > 0) return 1.0;

    const shore = this.bakedShore[bakedIdx] / 255;
    if (shore > 0.08) return clamp((shore - 0.08) / 0.22, 0, 1);

    const road = this.bakedRoad[bakedIdx] / 255;
    if (road > 0.05) return clamp((road - 0.05) / 0.25, 0, 1);

    const macro = this.macro;
    if (!macro) return 0;

    let protect = 0;
    for (const poi of macro.pois || []) {
      const inner = (poi.padRadius || 29) + 12;
      const outer = inner + 16;
      const d = Math.hypot(wx - poi.x, wz - poi.z);
      if (d < outer) {
        protect = Math.max(protect, d <= inner ? 1 : smoothstep(1 - (d - inner) / (outer - inner)));
      }
    }
    if (macro.bedSpot) {
      const d = Math.hypot(wx - macro.bedSpot.x, wz - macro.bedSpot.z);
      if (d < 14) protect = Math.max(protect, d <= 8 ? 1 : smoothstep(1 - (d - 8) / 6));
    }
    if (macro.starterMeadow) {
      const sm = macro.starterMeadow;
      const dx = (wx - sm.x) / (sm.rx + 8);
      const dz = (wz - sm.z) / (sm.rz + 8);
      const d = Math.hypot(dx, dz);
      if (d < 1.12) protect = Math.max(protect, d <= 0.88 ? 1 : smoothstep(1 - (d - 0.88) / 0.24));
    }
    for (const br of macro.bridges || []) {
      const d = Math.hypot(wx - br.x, wz - br.z);
      const inner = br.length * 0.72;
      const outer = inner + 14;
      if (d < outer) {
        protect = Math.max(protect, d <= inner ? 1 : smoothstep(1 - (d - inner) / (outer - inner)));
      }
    }
    for (const r of macro.rivers || []) {
      const { edgeDist } = pointToRiverPolyline(wx, wz, r);
      const inner = 10;
      const outer = inner + 16;
      if (edgeDist < outer) {
        protect = Math.max(protect, edgeDist <= inner ? 1 : smoothstep(1 - (edgeDist - inner) / (outer - inner)));
      }
    }
    for (const pond of macro.ponds || []) {
      const d = Math.hypot(wx - pond.x, wz - pond.z);
      const inner = (pond.waterRadius || 24) + 10;
      const outer = inner + 16;
      if (d < outer) {
        protect = Math.max(protect, d <= inner ? 1 : smoothstep(1 - (d - inner) / (outer - inner)));
      }
    }
    // Protect rocky ore vein outcrops (especially on highland_mine / outer_plateau)
    // so flattening clears scrub/slopes without burying or erasing mineral plateaus!
    for (const ore of macro.oreNodes || []) {
      const dx = wx - ore.x;
      const dz = wz - ore.z;
      if (Math.abs(dx) > 22 || Math.abs(dz) > 22) continue;
      const d = Math.hypot(dx, dz);
      const inner = 11;
      const outer = 21;
      if (d < outer) {
        protect = Math.max(protect, d <= inner ? 1 : smoothstep(1 - (d - inner) / (outer - inner)));
      }
    }
    return protect;
  }

  getParcelFlattenTarget(px, pz) {
    const key = `${px},${pz}`;
    if (this._parcelFlattenTargets.has(key)) return this._parcelFlattenTargets.get(key);
    if (px === 0 && pz === 0) {
      this._parcelFlattenTargets.set(key, 2.2);
      return 2.2;
    }
    const pSize = WORLD_CONFIG.PARCEL_SIZE;
    const half = pSize * 0.5;
    const minX = px * pSize - half + 20;
    const maxX = px * pSize + half - 20;
    const minZ = pz * pSize - half + 20;
    const maxZ = pz * pSize + half - 20;
    const samples = [];
    for (let x = minX; x <= maxX; x += 16) {
      for (let z = minZ; z <= maxZ; z += 16) {
        const ix = clamp(Math.round((x - this.bakeMinX) / this.bakeStep), 0, this.bakeCols - 1);
        const iz = clamp(Math.round((z - this.bakeMinZ) / this.bakeStep), 0, this.bakeRows - 1);
        const idx = iz * this.bakeCols + ix;
        if (this.bakedWater[idx] > 0 || this.bakedShore[idx] > 60) continue;
        samples.push(this._baseBakedHeights[idx]);
      }
    }
    if (samples.length === 0) {
      this._parcelFlattenTargets.set(key, 2.4);
      return 2.4;
    }
    samples.sort((a, b) => a - b);
    // Use lower-median (~45th percentile) keeping highlands genuinely elevated above lowland basins
    const raw = samples[Math.floor(samples.length * 0.45)];
    const target = clamp(Math.round(raw * 2) / 2, 2.2, 28.0);
    this._parcelFlattenTargets.set(key, target);
    return target;
  }

  /**
   * Non-destructively applies gentle terrain flattening for the given delta Set of cleared parcels.
   * Restores from immutable base snapshot so toggling between "원형 유지" and "평탄화" is exact.
   */
  applyClearedParcels(clearedSet) {
    if (!this._baseBakedHeights || !this._baseMeshHeights) return;
    this.bakedHeights.set(this._baseBakedHeights);
    this.meshHeights.set(this._baseMeshHeights);

    if (!clearedSet || clearedSet.size === 0) return;

    const pSize = WORLD_CONFIG.PARCEL_SIZE;
    const half = pSize * 0.5;
    const edgeBlend = 18;
    const cols = this.bakeCols;
    const rows = this.bakeRows;

    for (const k of clearedSet) {
      const [px, pz] = String(k).split(',').map(Number);
      if (!Number.isFinite(px) || !Number.isFinite(pz)) continue;
      const minX = px * pSize - half;
      const maxX = px * pSize + half;
      const minZ = pz * pSize - half;
      const maxZ = pz * pSize + half;
      const targetY = this.getParcelFlattenTarget(px, pz);

      const ix0 = clamp(Math.floor((minX - this.bakeMinX) / this.bakeStep), 0, cols - 1);
      const ix1 = clamp(Math.ceil((maxX - this.bakeMinX) / this.bakeStep), 0, cols - 1);
      const iz0 = clamp(Math.floor((minZ - this.bakeMinZ) / this.bakeStep), 0, rows - 1);
      const iz1 = clamp(Math.ceil((maxZ - this.bakeMinZ) / this.bakeStep), 0, rows - 1);

      for (let iz = iz0; iz <= iz1; iz++) {
        const wz = this.bakeMinZ + iz * this.bakeStep;
        if (wz < minZ || wz > maxZ) continue;
        const dZ = Math.min(wz - minZ, maxZ - wz);
        const rowOff = iz * cols;
        for (let ix = ix0; ix <= ix1; ix++) {
          const wx = this.bakeMinX + ix * this.bakeStep;
          if (wx < minX || wx > maxX) continue;
          const dX = Math.min(wx - minX, maxX - wx);
          const edgeT = smoothstep(Math.min(dX, dZ) / edgeBlend);
          if (edgeT <= 0.001) continue;

          const idx = rowOff + ix;
          const protect = this._getFlattenProtectFactor(wx, wz, idx);
          if (protect >= 0.999) continue;

          const blend = edgeT * (1 - protect) * 0.92;
          const baseH = this._baseBakedHeights[idx];
          this.bakedHeights[idx] = lerp(baseH, targetY, blend);
        }
      }
    }

    // Resample exact 5.0u mesh height buffer from updated bakedHeights
    const mCols = this.meshCols;
    const mRows = this.meshRows;
    for (let iz = 0; iz < mRows; iz++) {
      const wz = this.bakeMinZ + iz * this.meshStep;
      const rowOff = iz * mCols;
      for (let ix = 0; ix < mCols; ix++) {
        const wx = this.bakeMinX + ix * this.meshStep;
        this.meshHeights[rowOff + ix] = this.sampleBakedFast(wx, wz).height;
      }
    }
  }

  isProtectedFromFlatten(wx, wz) {
    if (!this.bakedWater) return false;
    const ix = clamp(Math.round((wx - this.bakeMinX) / this.bakeStep), 0, this.bakeCols - 1);
    const iz = clamp(Math.round((wz - this.bakeMinZ) / this.bakeStep), 0, this.bakeRows - 1);
    return this._getFlattenProtectFactor(wx, wz, iz * this.bakeCols + ix) >= 0.5;
  }

  sampleAnalytic(x, z) {
    const macro = this.macro;
    const seed = this.seed || 202604;

    const macroWave = fbm2D(x * 0.0036, z * 0.0036, seed) * 0.5 + 0.5;
    const detailRoll = valueNoise2D(x * 0.013, z * 0.013, seed + 401);
    const ridge = ridgeNoise2D(x * 0.0042, z * 0.0042, seed + 733);

    // Distance from central starting parcel (0,0) -> keeps central parcel gentle & outer parcels terraced/highland!
    const radialDist = Math.hypot(x, z);
    const centerBasinMask = smoothstep(1 - (radialDist - 75) / 145); // 1 inside starter parcel, 0 far outside
    const outerHighlandBoost = smoothstep((radialDist - 180) / 310) * 0.52;
    const northRidgeBoost = smoothstep((-z - 160) / 280) * 0.24;

    const e = clamp(
      (macroWave * 0.55 + ridge * 0.34 + outerHighlandBoost + northRidgeBoost) *
        (1 - centerBasinMask * 0.72),
      0,
      1
    );

    const tier1 = smoothstep((e - 0.36) / 0.16);
    const tier2 = smoothstep((e - 0.72) / 0.13);

    const basinBase = 1.85 + detailRoll * 1.4 + macroWave * 0.7;
    const midPlateauLift = tier1 * (13.5 + detailRoll * 2.8 + macroWave * 2.0);
    const highCliffLift = tier2 * (18.0 + ridge * 13.5 + detailRoll * 2.0);

    let h = basinBase + midPlateauLift + highCliffLift;
    let roadWeight = 0;
    let shoreWeight = 0;
    let hasWater = false;
    let waterLevel = -Infinity;

    if (!macro) {
      return { height: h, roadWeight, shoreWeight, hasWater, waterLevel };
    }

    // Starter flat farmable meadow pad inside central parcel (0,0)
    if (macro.starterMeadow) {
      const sm = macro.starterMeadow;
      const dx = (x - sm.x) / sm.rx;
      const dz = (z - sm.z) / sm.rz;
      const d = Math.hypot(dx, dz);
      if (d < 1.35) {
        const flatT = d <= 0.85 ? 1 : smoothstep(1 - (d - 0.85) / 0.5);
        h = lerp(h, sm.targetY, flatT);
      }
    }

    // Road Corridors
    const roads = macro.roads || [];
    for (let ri = 0; ri < roads.length; ri++) {
      const rb = this._roadBounds[ri];
      if (x < rb.minX || x > rb.maxX || z < rb.minZ || z > rb.maxZ) continue;
      const road = roads[ri];
      const { dist, y: roadY } = pointToElevationPolyline(x, z, road.points);
      const halfW = road.width * 0.5;
      const corridor = road.corridorWidth || 16;

      if (roadY !== null && dist < halfW + corridor) {
        const passT =
          dist <= halfW + 2.0
            ? 1
            : smoothstep(1 - (dist - (halfW + 2.0)) / Math.max(1, corridor - 2.0));
        h = lerp(h, roadY, passT);
      }
      if (dist < halfW + 2.2) {
        const paintT = dist <= halfW ? 1 : smoothstep(1 - (dist - halfW) / 2.2);
        roadWeight = Math.max(roadWeight, paintT);
      }
    }

    // POI Pads (Village Hub, Quarries, etc.)
    const pois = macro.pois || [];
    for (let i = 0; i < pois.length; i++) {
      const poi = pois[i];
      if (!poi.padRadius || typeof poi.targetY !== 'number') continue;
      const d = Math.hypot(x - poi.x, z - poi.z);
      const outer = poi.padRadius + (poi.padBlend || 24);
      if (d >= outer) continue;
      const t =
        d <= poi.padRadius
          ? 1
          : smoothstep(1 - (d - poi.padRadius) / Math.max(1, outer - poi.padRadius));
      h = lerp(h, poi.targetY, t);
    }

    // Shallow Ponds — first gently flatten surrounding basin so outer-ring ponds keep <12° sandy banks!
    const ponds = macro.ponds || [];
    for (let i = 0; i < ponds.length; i++) {
      const pond = ponds[i];
      const d = Math.hypot(x - pond.x, z - pond.z);
      const basinR = pond.basinRadius || pond.radius + 42;
      if (d < basinR) {
        const innerBasin = pond.radius + 4;
        const bt = d <= innerBasin ? 1 : smoothstep(1 - (d - innerBasin) / Math.max(1, basinR - innerBasin));
        const basinFloor = 2.0 + detailRoll * 0.4;
        h = lerp(h, Math.min(h, basinFloor), bt);
      }
      if (d >= pond.radius) continue;
      const flat = pond.flatRadius || 12;
      const t = d <= flat ? 1 : smoothstep(1 - (d - flat) / Math.max(1, pond.radius - flat));
      const floorY = (pond.waterLevel ?? -1.05) - 0.65;
      h = lerp(h, floorY, t);
      shoreWeight = Math.max(shoreWeight, t);
      if (d <= (pond.waterRadius || pond.radius * 0.68)) {
        hasWater = true;
        waterLevel = Math.max(waterLevel, pond.waterLevel ?? -1.05);
      }
    }

    // Rivers — Branching watershed network with gentle valley lowering & min-blended forks (<12° banks!)
    const rivers = macro.rivers || [];
    if (rivers.length > 0) {
      let padProtect = 0;
      if (macro.starterMeadow) {
        const sm = macro.starterMeadow;
        const d = Math.hypot((x - sm.x) / (sm.rx * 1.15), (z - sm.z) / (sm.rz * 1.15));
        if (d < 1.0) {
          padProtect = Math.max(padProtect, d <= 0.78 ? 1 : smoothstep(1 - (d - 0.78) / 0.22));
        }
      }
      for (let i = 0; i < pois.length; i++) {
        const poi = pois[i];
        if (!poi.padRadius) continue;
        const d = Math.hypot(x - poi.x, z - poi.z);
        const outer = poi.padRadius + 16;
        if (d < outer) {
          padProtect = Math.max(
            padProtect,
            d <= poi.padRadius ? 1 : smoothstep(1 - (d - poi.padRadius) / 16)
          );
        }
      }

      // Pass 1: Gently carve highland river valleys down so outer tributaries never become steep canyons
      let bestValleyT = 0;
      for (let ri = 0; ri < rivers.length; ri++) {
        const rb = this._riverBounds[ri];
        if (x < rb.minX || x > rb.maxX || z < rb.minZ || z > rb.maxZ) continue;
        const river = rivers[ri];
        const valleyW = river.valleyWidth || 0;
        if (valleyW <= 0) continue;
        const { edgeDist } = pointToRiverPolyline(x, z, river);
        const innerV = Math.max(20, river.bankWidth || 24);
        if (edgeDist >= innerV + valleyW) continue;
        const vt = edgeDist <= innerV ? 1 : smoothstep(1 - (edgeDist - innerV) / Math.max(1, valleyW));
        if (vt > bestValleyT) bestValleyT = vt;
      }
      if (bestValleyT > 0.001) {
        const valleyFloor = 1.45 + detailRoll * 0.35;
        const effVT = bestValleyT * (1 - padProtect);
        if (h > valleyFloor) {
          h = lerp(h, valleyFloor, effVT);
        }
      }

      // Pass 2: Smooth sandy shore & riverbed carving (min-blend at confluences/forks)
      let carvedH = h;
      for (let ri = 0; ri < rivers.length; ri++) {
        const rb = this._riverBounds[ri];
        if (x < rb.minX || x > rb.maxX || z < rb.minZ || z > rb.maxZ) continue;
        const river = rivers[ri];
        const { dist, halfW, edgeDist } = pointToRiverPolyline(x, z, river);
        const bankW = Math.max(20, river.bankWidth || 22);
        const outer = halfW + bankW;
        if (dist >= outer) continue;

        const waterY = river.waterLevel ?? -0.9;
        const bedY = waterY - Math.min(1.25, (river.depth ?? 2.1) * 0.55);
        const innerFlat = halfW * 0.45;

        const channelT =
          dist <= innerFlat ? 1 : smoothstep(1 - (dist - innerFlat) / Math.max(1, outer - innerFlat));
        const bankLimit = waterY + 2.45;
        const baseForRiver = Math.min(h, lerp(h, bankLimit, channelT * 0.85));
        const candH = lerp(baseForRiver, bedY, channelT);
        if (candH < carvedH) carvedH = candH;

        shoreWeight = Math.max(shoreWeight, clamp(channelT * 1.15, 0, 1));
        if (edgeDist <= 2.4) {
          roadWeight = 0;
          hasWater = true;
          waterLevel = Math.max(waterLevel, waterY);
        }
      }
      h = carvedH;
    }

    // Bridge approach embankments
    const bridges = macro.bridges || [];
    for (let i = 0; i < bridges.length; i++) {
      const b = bridges[i];
      const yaw = b.yaw || 0;
      const cos = Math.cos(yaw);
      const sin = Math.sin(yaw);
      const relX = x - b.x;
      const relZ = z - b.z;
      const lx = relX * cos - relZ * sin;
      const lz = relX * sin + relZ * cos;

      const halfL = b.length * 0.5;
      const halfW = b.width * 0.5;
      const absZ = Math.abs(lz);
      const absX = Math.abs(lx);
      if (absZ >= halfL - 3 && absZ <= halfL + 14 && absX <= halfW + 9) {
        const endY = (b.deckY ?? 2.2) - 1.1;
        const zT =
          absZ <= halfL + 2
            ? smoothstep((absZ - (halfL - 3)) / 5)
            : smoothstep(1 - (absZ - (halfL + 2)) / 12);
        const xT = absX <= halfW + 1 ? 1 : smoothstep(1 - (absX - (halfW + 1)) / 8);
        h = lerp(h, endY, zT * xT);
      }
    }

    return { height: h, roadWeight, shoreWeight, hasWater, waterLevel };
  }

  sampleBakedFast(x, z) {
    const cols = this.bakeCols;
    const rows = this.bakeRows;
    const gx = clamp((x - this.bakeMinX) / this.bakeStep, 0, cols - 1.0001);
    const gz = clamp((z - this.bakeMinZ) / this.bakeStep, 0, rows - 1.0001);
    const ix = gx | 0;
    const iz = gz | 0;
    const fx = gx - ix;
    const fz = gz - iz;
    const i00 = iz * cols + ix;
    const i10 = i00 + 1;
    const i01 = i00 + cols;
    const i11 = i01 + 1;

    const bh = this.bakedHeights;
    const h0 = bh[i00] + (bh[i10] - bh[i00]) * fx;
    const h1 = bh[i01] + (bh[i11] - bh[i01]) * fx;
    const height = h0 + (h1 - h0) * fz;

    const nearIdx = Math.round(gz) * cols + Math.round(gx);
    const wFlag = this.bakedWater[nearIdx];
    return {
      height,
      roadWeight: this.bakedRoad[nearIdx] / 255,
      shoreWeight: this.bakedShore[nearIdx] / 255,
      hasWater: wFlag > 0,
      waterLevel: wFlag === 2 ? -1.05 : wFlag === 1 ? -0.9 : -Infinity,
    };
  }

  getBridgeDeckHeight(x, z) {
    const bridges = this.macro?.bridges;
    if (!bridges) return -Infinity;
    let best = -Infinity;
    for (let i = 0; i < bridges.length; i++) {
      const b = bridges[i];
      if (Math.abs(x - b.x) > 24 || Math.abs(z - b.z) > 24) continue;
      const yaw = b.yaw || 0;
      const cos = Math.cos(yaw);
      const sin = Math.sin(yaw);
      const relX = x - b.x;
      const relZ = z - b.z;
      const lx = relX * cos - relZ * sin;
      const lz = relX * sin + relZ * cos;

      const halfL = b.length * 0.5;
      const halfW = b.width * 0.5;
      if (Math.abs(lx) <= halfW + 0.35 && Math.abs(lz) <= halfL) {
        const u = clamp(Math.abs(lz) / halfL, 0, 1);
        const arch = Math.cos(u * Math.PI * 0.5) * 1.25;
        const deckY = (b.deckY ?? 2.2) - 1.05 + arch;
        if (deckY > best) best = deckY;
      }
    }
    return best;
  }

  /**
   * Exact 5.0u PlaneGeometry barycentric triangle interpolation.
   */
  getGroundHeight(x, z) {
    if (!this.meshHeights) {
      return this.sampleAnalytic(x, z).height;
    }
    const cols = this.meshCols;
    const rows = this.meshRows;
    const gx = clamp((x - this.bakeMinX) / this.meshStep, 0, cols - 1.00001);
    const gz = clamp((z - this.bakeMinZ) / this.meshStep, 0, rows - 1.00001);
    const ix = gx | 0;
    const iz = gz | 0;
    const fx = gx - ix;
    const fz = gz - iz;

    const i00 = iz * cols + ix;
    const i10 = i00 + 1;
    const i01 = i00 + cols;
    const i11 = i01 + 1;
    const mh = this.meshHeights;

    const h00 = mh[i00];
    const h10 = mh[i10];
    const h01 = mh[i01];
    const h11 = mh[i11];

    if (fx + fz <= 1.0) {
      return h00 + (h10 - h00) * fx + (h01 - h00) * fz;
    }
    return h11 + (h01 - h11) * (1.0 - fx) + (h10 - h11) * (1.0 - fz);
  }

  getMeshVertexHeight(wx, wz) {
    if (!this.meshHeights) return this.sampleAnalytic(wx, wz).height;
    const ix = clamp(Math.round((wx - this.bakeMinX) / this.meshStep), 0, this.meshCols - 1);
    const iz = clamp(Math.round((wz - this.bakeMinZ) / this.meshStep), 0, this.meshRows - 1);
    return this.meshHeights[iz * this.meshCols + ix];
  }

  getHeight(x, z) {
    let best = this.getGroundHeight(x, z);
    const bridge = this.getBridgeDeckHeight(x, z);
    if (bridge > best) best = bridge;
    if (this.pierHeightProvider) {
      const pier = this.pierHeightProvider(x, z);
      if (pier > best) best = pier;
    }
    return best;
  }

  getNormal(x, z, target = this._normalTmp) {
    const eps = 1.0;
    const hL = this.getGroundHeight(x - eps, z);
    const hR = this.getGroundHeight(x + eps, z);
    const hD = this.getGroundHeight(x, z - eps);
    const hU = this.getGroundHeight(x, z + eps);
    target.set(hL - hR, 2 * eps, hD - hU).normalize();
    return target;
  }

  getSlopeDeg(x, z) {
    const n = this.getNormal(x, z, this._normalTmp);
    return Math.acos(clamp(n.y, -1, 1)) * 57.29578;
  }

  getWaterInfo(x, z) {
    const s = this.sampleBakedFast(x, z);
    const groundY = this.getGroundHeight(x, z);
    const waterY = s.hasWater ? s.waterLevel : -0.9;
    const submerged = s.hasWater && groundY <= waterY + 0.12;
    return { hasWater: s.hasWater, submerged, waterLevel: waterY, groundY, shoreWeight: s.shoreWeight };
  }

  getExclusionInfo(x, z) {
    const macro = this.macro;
    let distToRoad = Infinity;
    let distToRiver = Infinity;
    let distToPond = Infinity;
    let inPoiClear = false;

    if (!macro) return { distToRoad, distToRiver, distToPond, inPoiClear };

    for (const road of macro.roads || []) {
      const d = pointToPolyline(x, z, road.points) - road.width * 0.5;
      if (d < distToRoad) distToRoad = d;
    }
    for (const river of macro.rivers || []) {
      const d = pointToRiverPolyline(x, z, river).edgeDist;
      if (d < distToRiver) distToRiver = d;
    }
    for (const pond of macro.ponds || []) {
      const d = Math.hypot(x - pond.x, z - pond.z) - (pond.waterRadius || 24);
      if (d < distToPond) distToPond = d;
    }
    for (const poi of macro.pois || []) {
      const clearR = poi.clearRadius ?? 28;
      if (Math.hypot(x - poi.x, z - poi.z) < clearR) {
        inPoiClear = true;
        break;
      }
    }
    if (!inPoiClear && macro.starterMeadow) {
      const sm = macro.starterMeadow;
      const dx = (x - sm.x) / (sm.rx * 0.85);
      const dz = (z - sm.z) / (sm.rz * 0.85);
      if (dx * dx + dz * dz < 1.0) inPoiClear = true;
    }
    for (const b of macro.bridges || []) {
      if (Math.hypot(x - b.x, z - b.z) < b.length * 0.72) {
        inPoiClear = true;
        break;
      }
    }

    return { distToRoad, distToRiver, distToPond, inPoiClear };
  }

  buildChunkTerrainGroup(cx, cz) {
    const size = WORLD_CONFIG.CHUNK_SIZE;
    const segments = WORLD_CONFIG.TERRAIN_SEGMENTS;
    const centerX = cx * size;
    const centerZ = cz * size;
    const key = chunkCoordKey(cx, cz);
    const palette = getPalette(this.macro?.palette || 'pastoralValley');

    const geom = new THREE.PlaneGeometry(size, size, segments, segments);
    geom.rotateX(-Math.PI / 2);

    const pos = geom.attributes.position;
    const count = pos.count;
    const heights = new Float32Array(count);
    const roadW = new Float32Array(count);
    const shoreW = new Float32Array(count);
    let chunkHasWater = false;
    let chunkWaterY = -0.9;

    for (let i = 0; i < count; i++) {
      const wx = centerX + pos.getX(i);
      const wz = centerZ + pos.getZ(i);
      const s = this.sampleBakedFast(wx, wz);
      const vh = this.getMeshVertexHeight(wx, wz);
      pos.setY(i, vh);
      heights[i] = vh;
      roadW[i] = s.roadWeight;
      shoreW[i] = s.shoreWeight;
      if (s.hasWater) {
        chunkHasWater = true;
        chunkWaterY = Math.max(chunkWaterY, s.waterLevel);
      }
    }

    this.chunks.set(key, {
      minX: centerX - size * 0.5,
      minZ: centerZ - size * 0.5,
      size,
    });

    // World-continuous vertex normals across 100u chunk seams
    const normArray = new Float32Array(count * 3);
    const nTmp = this._normalTmp;
    for (let i = 0; i < count; i++) {
      const wx = centerX + pos.getX(i);
      const wz = centerZ + pos.getZ(i);
      this.getNormal(wx, wz, nTmp);
      normArray[i * 3] = nTmp.x;
      normArray[i * 3 + 1] = nTmp.y;
      normArray[i * 3 + 2] = nTmp.z;
    }
    geom.setAttribute('normal', new THREE.BufferAttribute(normArray, 3));
    const normals = geom.attributes.normal;

    const colors = new Float32Array(count * 3);
    const cGrassLow = new THREE.Color(palette.grassLow);
    const cGrassMid = new THREE.Color(palette.grassMid);
    const cGrassHigh = new THREE.Color(palette.grassHigh);
    const cCliffBrown = new THREE.Color(palette.cliffBrown);
    const cCliffRock = new THREE.Color(palette.cliffRock);
    const cCliffDark = new THREE.Color(palette.cliffDark);
    const cRoad = new THREE.Color(palette.roadDirt);
    const cShore = new THREE.Color(palette.shoreSand);
    const tmp = new THREE.Color();
    const rockTmp = new THREE.Color();

    for (let i = 0; i < count; i++) {
      const y = heights[i];
      const ny = clamp(normals.getY(i), 0, 1);
      const slopeDeg = Math.acos(ny) * 57.29578;

      if (y < 7.5) {
        tmp.copy(cGrassLow).lerp(cGrassMid, smoothstep((y + 1.0) / 8.5));
      } else {
        tmp.copy(cGrassMid).lerp(cGrassHigh, smoothstep((y - 7.5) / 18.0));
      }

      if (shoreW[i] > 0.05) {
        tmp.lerp(cShore, clamp(shoreW[i] * 0.72, 0, 0.72));
      }
      if (roadW[i] > 0.02) {
        tmp.lerp(cRoad, clamp(roadW[i] * 0.85, 0, 0.85));
      }

      const slopeBlend = smoothstep((slopeDeg - 18.0) / 8.5);
      const highCragBlend = smoothstep((y - 30.0) / 12.0) * 0.82;
      const totalRock = clamp(Math.max(slopeBlend, highCragBlend), 0, 1);

      if (totalRock > 0.02) {
        rockTmp.copy(cCliffBrown).lerp(cCliffRock, smoothstep((y - 9) / 22));
        rockTmp.lerp(cCliffDark, smoothstep((slopeDeg - 34) / 18));
        tmp.lerp(rockTmp, totalRock);
      }

      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;
    }

    geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    if (!this._sharedTerrainMat) {
      const tex = getProceduralTextures();
      this._sharedTerrainMat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        flatShading: false,
        map: tex.terrain.map,
        bumpMap: tex.terrain.bumpMap,
        bumpScale: 0.14,
        roughness: 0.92,
        metalness: 0.02,
      });
      this._sharedTerrainMat.userData = { shared: true };

      this._sharedWaterMat = new THREE.MeshStandardMaterial({
        color: palette.water,
        flatShading: true,
        map: tex.water.map,
        bumpMap: tex.water.bumpMap,
        bumpScale: 0.12,
        roughness: 0.22,
        metalness: 0.16,
        transparent: true,
        opacity: 0.84,
      });
      this._sharedWaterMat.userData = { shared: true };
    }

    const terrainMesh = new THREE.Mesh(geom, this._sharedTerrainMat);
    terrainMesh.position.set(centerX, 0, centerZ);
    terrainMesh.receiveShadow = true;

    const group = new THREE.Group();
    group.add(terrainMesh);

    if (chunkHasWater) {
      const waterGeom = new THREE.PlaneGeometry(size, size, 1, 1);
      waterGeom.rotateX(-Math.PI / 2);
      const waterMesh = new THREE.Mesh(waterGeom, this._sharedWaterMat);
      waterMesh.position.set(centerX, chunkWaterY, centerZ);
      waterMesh.receiveShadow = true;
      group.add(waterMesh);
    }

    return group;
  }

  unloadChunk(key) {
    this.chunks.delete(key);
  }
}
