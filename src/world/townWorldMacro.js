import { WORLD_CONFIG } from '../config/constants.js';
import { hash2D } from '../engine/terrain.js';
import { getParcelBiomeId } from './parcelSystem.js';

/**
 * Constrained Random Seed World Generator (1,000 x 1,000 u, -500 ~ +500).
 *
 * Guarantees for ANY seed:
 *  1. Central starting parcel (0,0) [-100..+100] ALWAYS has a flat fertile plain around (-16, 18),
 *     a riverside Village Hub at (-18, -28), a gentle north-south river along x ~ 40..56 with
 *     gentle sandy shores (<14 deg) for wooden pier building, and a wooden arch bridge.
 *  2. Western edge of (0,0) has accessible surface rock/iron ore outcrops for immediate pickaxe mining.
 *  3. Surrounding 24 parcels (200x200u each) vary procedurally by seed (meadows, pine forests,
 *     shallow ponds, highland ore plateaus).
 */
export function buildConstrainedWorldMacro(seed = 202604) {
  const s = Math.abs(Math.floor(seed)) || 202604;
  const jitter = (k, amp) => (hash2D(k, s & 0xffff, s) - 0.5) * 2 * amp;

  // River meanders slightly per seed, while staying strictly inside eastern half of (0,0) [x: 38..58]
  const rx0 = 44 + jitter(1, 6);
  const rx1 = 48 + jitter(2, 6);
  const rx2 = 42 + jitter(3, 6);
  const rx3 = 50 + jitter(4, 6);

  const mainRiverPoints = [
    [rx0 + jitter(10, 45), -510],
    [rx0 + jitter(11, 28), -320],
    [rx0 + jitter(12, 14), -160],
    [rx0, -85],
    [rx1, -18],
    [rx2, 48],
    [rx3, 115],
    [rx3 + jitter(13, 24), 270],
    [rx3 + jitter(14, 45), 510],
  ];

  // Guaranteed scenic fishing ponds inside EVERY `pond_forest` (송어+) parcel!
  // Keeps water + gentle sandy shores (<12 deg) so piers, traps & direct fishing match the biome badge 100%.
  const ponds = [];
  for (let px = -2; px <= 2; px++) {
    for (let pz = -2; pz <= 2; pz++) {
      if (getParcelBiomeId(px, pz) !== 'pond_forest') continue;
      const cx = px * WORLD_CONFIG.PARCEL_SIZE;
      const cz = pz * WORLD_CONFIG.PARCEL_SIZE;
      const jx = (hash2D(px + 20, pz + 31, s + 911) - 0.5) * 38;
      const jz = (hash2D(px + 41, pz + 17, s + 947) - 0.5) * 38;
      const waterR = 23 + hash2D(px + 5, pz + 9, s + 971) * 5;
      ponds.push({
        id: `pond_${px}_${pz}`,
        name: `숲속 연못 (${px},${pz})`,
        x: cx + jx,
        z: cz + jz,
        waterRadius: waterR,
        flatRadius: waterR * 0.58,
        radius: waterR + 18,
        basinRadius: waterR + 50,
        waterLevel: -1.05,
        parcelX: px,
        parcelZ: pz,
      });
    }
  }

  const isInsidePondClearance = (wx, wz, extraPad = 14) => {
    for (const pond of ponds) {
      if (Math.hypot(wx - pond.x, wz - pond.z) < pond.radius + extraPad) return true;
    }
    return false;
  };

  const bridgeX = rx1;
  const bridgeZ = -18;

  const starterMeadow = {
    x: -10,
    z: 22,
    rx: 46,
    rz: 48,
    targetY: 2.2,
  };

  // Village Hub Buildings & Props inside central parcel (0,0)
  const hubPoi = {
    id: 'riverside_village_hub',
    name: '강변 개척 마을',
    x: -18,
    z: -28,
    targetY: 2.2,
    padRadius: 29,
    padBlend: 22,
    clearRadius: 34,
    landmarks: [
      { id: 'lm_home_cottage', type: 'home_cottage', x: -18, z: -13, yaw: 0, scale: 1.0 },
      { id: 'lm_nina_forge', type: 'blacksmith', x: -33, z: -26, yaw: Math.PI * 0.42, scale: 0.92 },
      { id: 'lm_hana_stall', type: 'market_stall', x: -3.5, z: -26, yaw: -Math.PI * 0.42, scale: 1.0 },
      { id: 'lm_sera_pavilion', type: 'broker_pavilion', x: -18, z: -45, yaw: 0, scale: 1.0 },
    ],
    props: [
      { type: 'streetlamp', x: -11, z: -18, yaw: 0, scale: 1 },
      { type: 'streetlamp', x: -25, z: -18, yaw: 0, scale: 1 },
      { type: 'streetlamp', x: -11, z: -36, yaw: 0, scale: 1 },
      { type: 'streetlamp', x: -25, z: -36, yaw: 0, scale: 1 },
      { type: 'streetlamp', x: 16, z: -14, yaw: 0, scale: 1 },
      { type: 'wooden_sign', x: 12, z: -22, yaw: -0.45, scale: 1 },
      { type: 'crate_stack', x: -2, z: -21.5, yaw: 0.3, scale: 1 },
      { type: 'barrel', x: -29, z: -20, yaw: 0, scale: 1 },
      { type: 'flower_bed', x: -12.5, z: -10.5, yaw: 0, scale: 1 },
      { type: 'flower_bed', x: -23.5, z: -10.5, yaw: 0, scale: 1 },
    ],
  };

  // Interactive home bed under the cottage porch
  const bedSpot = {
    id: 'bed_home',
    name: '개척민 침대',
    x: -18,
    z: -7.8,
    yaw: 0,
  };

  // Starter open-air quarry rock outcrops & ore veins inside (0,0) western knoll
  // Cliff walls sit immediately behind (west of) the mineable veins so it reads unmistakably as a quarry!
  const mineOutcrops = [];
  const oreNodes = [];

  const starterQuarrySites = [
    {
      id: 'outcrop_start_n',
      x: -80,
      z: 0,
      radius: 4.4,
      height: 5.2,
      gravelRadius: 9.5,
      clearRadius: 11.0,
      yaw: 0.4,
      kind: 'granite',
      veins: [{ idIdx: 7, ox: 5.0, oz: -1.5, kind: 'stone' }],
    },
    {
      id: 'outcrop_start_mid',
      x: -73,
      z: 19,
      radius: 5.4,
      height: 6.4,
      gravelRadius: 13.5,
      clearRadius: 14.5,
      yaw: -0.25,
      kind: 'basalt',
      veins: [
        { idIdx: 0, ox: 5.6, oz: -7.5, kind: 'stone' },
        { idIdx: 1, ox: 6.2, oz: 1.5, kind: 'iron' },
        { idIdx: 2, ox: 10.5, oz: 10.2, kind: 'stone' },
      ],
    },
    {
      id: 'outcrop_start_s',
      x: -74,
      z: 46,
      radius: 5.2,
      height: 6.0,
      gravelRadius: 13.5,
      clearRadius: 14.5,
      yaw: 0.35,
      kind: 'crystal_cliff',
      veins: [
        { idIdx: 3, ox: 5.2, oz: -7.2, kind: 'iron' },
        { idIdx: 4, ox: 12.2, oz: 0.5, kind: 'stone' },
        { idIdx: 5, ox: 6.2, oz: 6.8, kind: 'crystal' },
      ],
    },
    {
      id: 'outcrop_start_se',
      x: -54,
      z: 63,
      radius: 3.9,
      height: 4.5,
      gravelRadius: 8.8,
      clearRadius: 10.0,
      yaw: 1.15,
      kind: 'granite',
      veins: [{ idIdx: 6, ox: 3.4, oz: -4.8, kind: 'iron' }],
    },
  ];

  for (const site of starterQuarrySites) {
    const ox = site.x + jitter(210 + mineOutcrops.length, 1.4);
    const oz = site.z + jitter(260 + mineOutcrops.length, 1.4);
    mineOutcrops.push({
      id: site.id,
      x: ox,
      z: oz,
      radius: site.radius,
      height: site.height,
      colliderRadius: site.radius * 0.72,
      gravelRadius: site.gravelRadius,
      clearRadius: site.clearRadius,
      yaw: site.yaw,
      kind: site.kind,
    });
    for (const v of site.veins) {
      oreNodes.push({
        id: `ore_start_${v.idIdx}`,
        x: ox + v.ox + jitter(100 + v.idIdx, 0.85),
        z: oz + v.oz + jitter(150 + v.idIdx, 0.85),
        kind: v.kind,
        outcropId: site.id,
      });
    }
  }
  oreNodes.sort((a, b) => a.id.localeCompare(b.id));

  // Procedural outer-parcel quarry outcrops & clustered ore veins across the 1,000x1,000 world
  // Highland mine parcels spawn dramatic cliff clusters with denser iron & crystal veins!
  let outerIdx = 0;
  let outcropIdx = 0;
  for (let px = -2; px <= 2; px++) {
    for (let pz = -2; pz <= 2; pz++) {
      if (px === 0 && pz === 0) continue;
      const cx = px * WORLD_CONFIG.PARCEL_SIZE;
      const cz = pz * WORLD_CONFIG.PARCEL_SIZE;
      const biomeId = getParcelBiomeId(px, pz);
      const isMineBiome = biomeId === 'highland_mine';
      const isOuterPlateau = biomeId === 'outer_plateau';
      const totalVeins = isMineBiome
        ? 8 + Math.floor(hash2D(px + 10, pz + 10, s + 313) * 3)
        : 4 + Math.floor(hash2D(px + 10, pz + 10, s + 313) * 3);
      const clusterCount = isMineBiome ? 3 : totalVeins >= 5 ? 2 : 1;
      const distRing = Math.max(Math.abs(px), Math.abs(pz));

      const parcelOutcrops = [];
      for (let c = 0; c < clusterCount; c++) {
        let ocx = cx;
        let ocz = cz;
        for (let attempt = 0; attempt < 8; attempt++) {
          const angle =
            (c / clusterCount) * Math.PI * 2 +
            hash2D(px * 7 + c + attempt * 13, pz * 11, s + 701) * 1.6;
          const spread =
            biomeId === 'pond_forest'
              ? 64 + hash2D(c + attempt, px + pz * 3, s + 733) * 18
              : clusterCount === 1
                ? 24
                : 42 + hash2D(c, px + pz * 3, s + 733) * 28;
          const tx = cx + Math.cos(angle) * spread;
          const tz = cz + Math.sin(angle) * spread;
          // Clamp safely inside parcel bounds so outcrops never spill into neighbors
          const maxOff = WORLD_CONFIG.PARCEL_SIZE * 0.5 - 18;
          const clampedX = Math.max(cx - maxOff, Math.min(cx + maxOff, tx));
          const clampedZ = Math.max(cz - maxOff, Math.min(cz + maxOff, tz));
          if (!isInsidePondClearance(clampedX, clampedZ, 10)) {
            ocx = clampedX;
            ocz = clampedZ;
            break;
          }
          ocx = clampedX;
          ocz = clampedZ;
        }
        if (biomeId === 'pond_forest' && isInsidePondClearance(ocx, ocz, 4)) continue;
        const radius = isMineBiome
          ? 4.2 + hash2D(outcropIdx, 1, s + 809) * 2.1
          : 3.5 + hash2D(outcropIdx, 1, s + 809) * 1.4;
        const height = isMineBiome
          ? 4.6 + hash2D(outcropIdx, 2, s + 823) * 2.2
          : 3.6 + hash2D(outcropIdx, 2, s + 823) * 1.6;
        const outDef = {
          id: `outcrop_out_${outcropIdx++}`,
          x: ocx,
          z: ocz,
          radius,
          height,
          colliderRadius: radius * 0.72,
          gravelRadius: radius * 1.55 + 1.8,
          clearRadius: radius * 2.25 + 2.5,
          yaw: hash2D(outcropIdx, 3, s + 857) * Math.PI * 2,
          kind: isMineBiome ? (c === 0 ? 'crystal_cliff' : 'basalt') : 'granite',
        };
        mineOutcrops.push(outDef);
        parcelOutcrops.push(outDef);
      }

      if (parcelOutcrops.length === 0) continue;

      for (let k = 0; k < totalVeins; k++) {
        const parent = parcelOutcrops[k % parcelOutcrops.length];
        const slot = Math.floor(k / parcelOutcrops.length);
        const orbitAngle =
          parent.yaw + (slot / Math.max(1, Math.ceil(totalVeins / parcelOutcrops.length))) * Math.PI * 1.45 - 0.65;
        const distFromCliff = parent.radius * 0.85 + 2.2 + (hash2D(outerIdx, 1, s + 409) * 1.6);
        const ox = parent.x + Math.cos(orbitAngle) * distFromCliff;
        const oz = parent.z + Math.sin(orbitAngle) * distFromCliff;
        if (isInsidePondClearance(ox, oz, 2)) continue;
        const roll = hash2D(outerIdx, 3, s + 617);
        const kind = isMineBiome
          ? roll > 0.5
            ? 'crystal'
            : roll > 0.14
              ? 'iron'
              : 'stone'
          : (distRing >= 2 || isOuterPlateau) && roll > 0.52
            ? 'crystal'
            : roll > 0.35
              ? 'iron'
              : 'stone';
        oreNodes.push({ id: `ore_out_${outerIdx}`, x: ox, z: oz, kind, outcropId: parent.id });
        outerIdx++;
      }
    }
  }

  return {
    id: 'townlife_valley',
    name: '개척 계곡',
    seed: s,
    palette: 'pastoralValley',
    bounds: {
      minX: -WORLD_CONFIG.WORLD_HALF,
      maxX: WORLD_CONFIG.WORLD_HALF,
      minZ: -WORLD_CONFIG.WORLD_HALF,
      maxZ: WORLD_CONFIG.WORLD_HALF,
    },
    spawnPoint: { x: -16, z: -2.5 },
    bedSpot,
    starterMeadow,
    rivers: [
      {
        id: 'main_valley_river',
        name: '푸른 개척 강',
        width: 17,
        bankWidth: 20,
        depth: 2.1,
        waterLevel: -0.9,
        points: mainRiverPoints,
      },
    ],
    ponds,
    roads: [
      {
        id: 'hub_to_bridge',
        width: 5.5,
        corridorWidth: 14,
        points: [
          [-18, -36, 2.2],
          [-18, -18, 2.2],
          [8, -18, 2.2],
          [bridgeX - 14, bridgeZ, 1.8],
          [bridgeX + 14, bridgeZ, 1.8],
          [bridgeX + 46, bridgeZ + 8, 2.6],
        ],
      },
      {
        id: 'hub_to_farm',
        width: 4.5,
        corridorWidth: 12,
        points: [
          [-18, -14, 2.2],
          [-18, 4, 2.2],
          [-26, 26, 2.2],
        ],
      },
    ],
    bridges: [
      {
        id: 'bridge_village_east',
        x: bridgeX,
        z: bridgeZ,
        length: 26,
        width: 5.2,
        deckY: 2.2,
        yaw: Math.PI / 2,
      },
    ],
    pois: [hubPoi],
    oreNodes,
    mineOutcrops,
    biomePcg: {
      treeCellSize: 13,
      groveNoiseScale: 0.0062,
      groveThreshold: 0.59,
      treeDensityInGrove: 0.68,
      loneTreeDensity: 0.012,
      treeScaleMin: 0.72,
      treeScaleMax: 1.65,
      maxTreeSlopeDeg: 24,
      roadClearance: 9.0,
      riverClearance: 10.5,
      pondClearance: 9.0,
      boulderCellSize: 30,
      boulderSlopeChance: 0.36,
      boulderEdgeChance: 0.18,
    },
  };
}
