import { WORLD_CONFIG } from '../config/constants.js';
import { hash2D, pointToRiverPolyline } from '../engine/terrain.js';
import { getParcelBiomeId } from './parcelSystem.js';

/**
 * Constrained Random Seed World Generator (1,000 x 1,000 u, -500 ~ +500).
 *
 * Guarantees for ANY seed:
 *  1. Central starting parcel (0,0) [-100..+100] ALWAYS has a flat fertile plain around (-10, 22),
 *     a riverside Village Hub at (-18, -28), a gentle north-south river along x ~ 40..56 with
 *     gentle sandy shores (<12 deg) for wooden pier building, and a wooden arch bridge.
 *  2. Branching natural tributary watershed (NO copy-paste circular ponds):
 *     - West branch: main river north border -> (-1,0) -> (-2,0)
 *     - SW forks: (-1,0) -> (-1,1) -> (-2,1) -> (-2,2), (-1,1) -> (-1,2), and (-1,1) -> (0,1) link
 *     - East branch: (0,1) main river -> (1,1) -> SE (1,0) -> (2,0)
 *     All 6 `pond_forest` (송어+) parcels get meandering rivers with gentle <12 deg sandy shores!
 *  3. Western edge of (0,0) has accessible surface rock/iron ore outcrops for immediate pickaxe mining.
 *  4. Surrounding 24 parcels (200x200u each) vary procedurally by seed (meadows, pine forests,
 *     highland ore plateaus).
 */
export function buildConstrainedWorldMacro(seed = 202604) {
  const s = Math.abs(Math.floor(seed)) || 202604;
  const jitter = (k, amp) => (hash2D(k, s & 0xffff, s) - 0.5) * 2 * amp;
  const lerpAtZ = (pA, pB, z) => {
    const t = (z - pA[1]) / (pB[1] - pA[1] || 1);
    return pA[0] + (pB[0] - pA[0]) * t;
  };

  // Main North-South river meanders slightly per seed, staying strictly inside eastern half of (0,0) [x: 38..58]
  const rx0 = 44 + jitter(1, 6);
  const rx1 = 48 + jitter(2, 6);
  const rx2 = 42 + jitter(3, 6);
  const rx3 = 50 + jitter(4, 6);
  const rNorth = rx0 + jitter(12, 14);
  const rSouth = rx3 + jitter(13, 24);

  const mainRiverPoints = [
    [rx0 + jitter(10, 45), -510, 17.5],
    [rx0 + jitter(11, 28), -320, 16.5],
    [rNorth, -160, 16.5],
    [rx0, -85, 17],
    [rx1, -18, 17],
    [rx2, 48, 17],
    [rx3, 115, 17],
    [rSouth, 270, 17.5],
    [rx3 + jitter(14, 45), 510, 18.5],
  ];

  // Exact seam coordinates on the main river for natural branching confluences
  const westJoinZ = -104;
  const westJoinX = lerpAtZ([rx0, -85], [rNorth, -160], westJoinZ);
  const eastJoinZ = 172;
  const eastJoinX = lerpAtZ([rx3, 115], [rSouth, 270], eastJoinZ);
  const swLinkJoinZ = 198;
  const swLinkJoinX = lerpAtZ([rx3, 115], [rSouth, 270], swLinkJoinZ);

  // Branch 1: West tributary skirts north border of (0,0) (avoiding hub & quarry!), then winds through (-1,0) -> (-2,0)
  const wConfluence = [-196 + jitter(39, 12), -8 + jitter(40, 12), 14.5];
  const westBranchPoints = [
    [westJoinX, westJoinZ, 12.0],
    [10 + jitter(31, 6), -110 + jitter(32, 4), 9.6],
    [-28 + jitter(33, 8), -106 + jitter(34, 4), 9.6],
    [-78 + jitter(35, 6), -96 + jitter(36, 5), 10.0],
    [-136 + jitter(37, 10), -58 + jitter(38, 10), 11.0],
    wConfluence,
    [-262 + jitter(41, 10), 28 + jitter(42, 10), 11.5],
    [-332 + jitter(43, 10), 14 + jitter(44, 12), 10.5],
    [-406 + jitter(45, 12), -24 + jitter(46, 12), 13.8],
    [-462 + jitter(47, 8), -6 + jitter(48, 10), 10.5],
    [-514, -2 + jitter(49, 14), 10.0],
  ];

  // Branch 2a: Southwest fork splits in (-1,0), flows through (-1,1) -> (-2,1) -> (-2,2)
  const swFork = [-228 + jitter(55, 10), 210 + jitter(56, 10), 14.2];
  const swBranchWestPoints = [
    wConfluence,
    [-186 + jitter(51, 10), 62 + jitter(52, 8), 10.0],
    [-192 + jitter(53, 12), 142 + jitter(54, 10), 10.6],
    swFork,
    [-296 + jitter(57, 10), 224 + jitter(58, 10), 10.5],
    [-374 + jitter(59, 12), 192 + jitter(60, 12), 13.2],
    [-428 + jitter(61, 10), 248 + jitter(62, 10), 10.5],
    [-422 + jitter(63, 12), 346 + jitter(64, 12), 11.0],
    [-376 + jitter(65, 12), 426 + jitter(66, 12), 13.6],
    [-398 + jitter(67, 14), 514, 10.0],
  ];

  // Branch 2b: South fork splits off swFork in (-1,1) and winds through (-1,2)
  const swBranchSouthPoints = [
    swFork,
    [-206 + jitter(71, 12), 282 + jitter(72, 10), 9.8],
    [-168 + jitter(73, 14), 356 + jitter(74, 12), 12.8],
    [-212 + jitter(75, 14), 432 + jitter(76, 12), 10.2],
    [-188 + jitter(77, 16), 514, 9.6],
  ];

  // Branch 2c: Cross-link connects (-1,1) gently eastward back into main river in (0,1)
  const swBridgeLinkPoints = [
    swFork,
    [-148 + jitter(81, 10), 218 + jitter(82, 10), 9.2],
    [-76 + jitter(83, 12), 204 + jitter(84, 12), 9.8],
    [-6 + jitter(85, 10), 188 + jitter(86, 10), 9.2],
    [swLinkJoinX, swLinkJoinZ, 11.2],
  ];

  // Branch 3: East tributary splits off main river in (0,1) -> (1,1) -> SE (1,0) -> (2,0)
  const eastBranchPoints = [
    [eastJoinX, eastJoinZ, 11.4],
    [124 + jitter(91, 10), 178 + jitter(92, 10), 9.6],
    [196 + jitter(93, 12), 146 + jitter(94, 12), 10.6],
    [246 + jitter(95, 10), 98 + jitter(96, 10), 9.6],
    [286 + jitter(97, 10), 42 + jitter(98, 10), 9.2],
    [358 + jitter(99, 12), 12 + jitter(100, 12), 10.2],
    [436 + jitter(101, 12), -24 + jitter(102, 12), 11.4],
    [514, -8 + jitter(103, 14), 9.6],
  ];

  const rivers = [
    {
      id: 'main_valley_river',
      name: '푸른 개척 강',
      width: 17,
      bankWidth: 20,
      valleyWidth: 34,
      depth: 2.1,
      waterLevel: -0.9,
      points: mainRiverPoints,
    },
    {
      id: 'west_branch_river',
      name: '서부 지류',
      width: 10.5,
      bankWidth: 26,
      valleyWidth: 50,
      depth: 1.85,
      waterLevel: -0.9,
      points: westBranchPoints,
    },
    {
      id: 'sw_branch_west',
      name: '남서 지류',
      width: 10.0,
      bankWidth: 26,
      valleyWidth: 50,
      depth: 1.85,
      waterLevel: -0.9,
      points: swBranchWestPoints,
    },
    {
      id: 'sw_branch_south',
      name: '남쪽 분기 지류',
      width: 9.6,
      bankWidth: 26,
      valleyWidth: 48,
      depth: 1.8,
      waterLevel: -0.9,
      points: swBranchSouthPoints,
    },
    {
      id: 'sw_bridge_link',
      name: '남부 연결 물길',
      width: 9.0,
      bankWidth: 25,
      valleyWidth: 46,
      depth: 1.75,
      waterLevel: -0.9,
      points: swBridgeLinkPoints,
    },
    {
      id: 'east_branch_river',
      name: '동부 지류',
      width: 9.6,
      bankWidth: 25,
      valleyWidth: 48,
      depth: 1.8,
      waterLevel: -0.9,
      points: eastBranchPoints,
    },
  ];

  // Copy-paste circular ponds removed in favor of the natural branching river watershed above.
  const ponds = [];

  const isInsideWaterClearance = (wx, wz, extraPad = 14) => {
    for (const pond of ponds) {
      if (Math.hypot(wx - pond.x, wz - pond.z) < pond.radius + extraPad) return true;
    }
    for (const river of rivers) {
      if (pointToRiverPolyline(wx, wz, river).edgeDist < extraPad) return true;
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
        for (let attempt = 0; attempt < 16; attempt++) {
          const angle =
            (c / clusterCount) * Math.PI * 2 +
            hash2D(px * 7 + c + attempt * 13, pz * 11, s + 701) * 2.1;
          const spread =
            biomeId === 'pond_forest'
              ? 52 + hash2D(c + attempt, px + pz * 3, s + 733) * 28
              : clusterCount === 1
                ? 24 + (attempt > 0 ? 34 : 0)
                : 42 + hash2D(c + attempt, px + pz * 3, s + 733) * 32;
          const tx = cx + Math.cos(angle) * spread;
          const tz = cz + Math.sin(angle) * spread;
          // Clamp safely inside parcel bounds so outcrops never spill into neighbors
          const maxOff = WORLD_CONFIG.PARCEL_SIZE * 0.5 - 18;
          const clampedX = Math.max(cx - maxOff, Math.min(cx + maxOff, tx));
          const clampedZ = Math.max(cz - maxOff, Math.min(cz + maxOff, tz));
          if (!isInsideWaterClearance(clampedX, clampedZ, 18)) {
            ocx = clampedX;
            ocz = clampedZ;
            break;
          }
          ocx = clampedX;
          ocz = clampedZ;
        }
        if (isInsideWaterClearance(ocx, ocz, 12)) continue;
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
        if (isInsideWaterClearance(ox, oz, 8)) continue;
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
    rivers,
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
