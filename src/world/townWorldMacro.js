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

  // Secondary western tributary / pond outside starter hub
  const pondX = -155 + jitter(20, 35);
  const pondZ = 145 + jitter(21, 35);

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

  // Starter pre-placed ore node cluster inside (0,0) western knoll + richer veins in outer parcels
  const oreNodes = [];
  const starterOres = [
    { x: -64, z: 10, kind: 'stone' },
    { x: -68, z: 22, kind: 'iron' },
    { x: -60, z: 32, kind: 'stone' },
    { x: -72, z: 38, kind: 'iron' },
    { x: -58, z: 46, kind: 'stone' },
    { x: -68, z: 54, kind: 'crystal' },
    { x: -50, z: 58, kind: 'iron' },
    { x: -75, z: -2, kind: 'stone' },
  ];
  starterOres.forEach((o, i) => {
    oreNodes.push({
      id: `ore_start_${i}`,
      x: o.x + jitter(100 + i, 3.2),
      z: o.z + jitter(150 + i, 3.2),
      kind: o.kind,
    });
  });

  // Procedural outer-parcel ore veins across the 1,000x1,000 world
  // Highland mine parcels spawn denser iron & crystal veins!
  let outerIdx = 0;
  for (let px = -2; px <= 2; px++) {
    for (let pz = -2; pz <= 2; pz++) {
      if (px === 0 && pz === 0) continue;
      const cx = px * WORLD_CONFIG.PARCEL_SIZE;
      const cz = pz * WORLD_CONFIG.PARCEL_SIZE;
      const biomeId = getParcelBiomeId(px, pz);
      const isMineBiome = biomeId === 'highland_mine';
      const isOuterPlateau = biomeId === 'outer_plateau';
      const count = isMineBiome
        ? 8 + Math.floor(hash2D(px + 10, pz + 10, s + 313) * 3)
        : 4 + Math.floor(hash2D(px + 10, pz + 10, s + 313) * 3);
      const distRing = Math.max(Math.abs(px), Math.abs(pz));
      for (let k = 0; k < count; k++) {
        const ox = cx + (hash2D(outerIdx, 1, s + 409) - 0.5) * 155;
        const oz = cz + (hash2D(outerIdx, 2, s + 521) - 0.5) * 155;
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
        oreNodes.push({ id: `ore_out_${outerIdx}`, x: ox, z: oz, kind });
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
    ponds: [
      {
        id: 'west_lotus_pond',
        name: '서부 연못',
        x: pondX,
        z: pondZ,
        radius: 34,
        flatRadius: 14,
        waterRadius: 24,
        waterLevel: -1.05,
      },
    ],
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
