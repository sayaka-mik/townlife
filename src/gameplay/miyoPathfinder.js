/**
 * Lightweight Bounded Local 2D Grid A* Pathfinder for Helper Miyo.
 *
 * Uses a 1.25u sub-tile grid (exact 2x2 sub-cells per 2.5u tile):
 *  - Wooden piers (2.5u tiles) & wooden bridges are seamlessly walkable.
 *  - Deep water, buildings, street lamps, apple trees, rocks & cliffs are cleanly avoided.
 *  - Strict no-corner-cutting on diagonals prevents snagging on L-shaped pier corners or lamps.
 *  - Automatically selects the best walkable stand-cell adjacent to unwalkable targets
 *    (such as floating fish traps in water next to a pier, apple tree trunks, or ore rocks).
 *  - Includes fast line-of-sight bypass & string-pulling smoothing for natural movement.
 */

const CELL_SIZE = 1.25;
const SQRT2 = Math.SQRT2;

const DIRS = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, SQRT2],
  [1, -1, SQRT2],
  [-1, 1, SQRT2],
  [-1, -1, SQRT2],
];

function worldToCell(x, z) {
  return [Math.floor(x / CELL_SIZE), Math.floor(z / CELL_SIZE)];
}

function cellToWorld(gx, gz) {
  return [(gx + 0.5) * CELL_SIZE, (gz + 0.5) * CELL_SIZE];
}

function cellKey(gx, gz) {
  return `${gx},${gz}`;
}

class MinHeap {
  constructor() {
    this.items = [];
  }
  get size() {
    return this.items.length;
  }
  push(node) {
    const a = this.items;
    a.push(node);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p].f <= a[i].f) break;
      const tmp = a[p];
      a[p] = a[i];
      a[i] = tmp;
      i = p;
    }
  }
  pop() {
    const a = this.items;
    if (a.length === 0) return null;
    const top = a[0];
    const last = a.pop();
    if (a.length > 0) {
      a[0] = last;
      let i = 0;
      const n = a.length;
      while (true) {
        const l = (i << 1) + 1;
        const r = l + 1;
        let smallest = i;
        if (l < n && a[l].f < a[smallest].f) smallest = l;
        if (r < n && a[r].f < a[smallest].f) smallest = r;
        if (smallest === i) break;
        const tmp = a[i];
        a[i] = a[smallest];
        a[smallest] = tmp;
        i = smallest;
      }
    }
    return top;
  }
}

export function hasClearLine(x1, z1, x2, z2, isWalkableFn, stepSize = 0.55) {
  const dist = Math.hypot(x2 - x1, z2 - z1);
  if (dist <= 0.05) return true;
  const steps = Math.max(2, Math.ceil(dist / stepSize));
  for (let i = 1; i <= steps; i++) {
    const u = i / steps;
    const wx = x1 + (x2 - x1) * u;
    const wz = z1 + (z2 - z1) * u;
    if (!isWalkableFn(wx, wz)) return false;
  }
  return true;
}

function findNearestWalkableCell(gx0, gz0, isCellOk, maxRing = 4, preferX = null, preferZ = null) {
  if (isCellOk(gx0, gz0)) return [gx0, gz0];
  let best = null;
  let bestScore = Infinity;
  for (let r = 1; r <= maxRing; r++) {
    for (let dx = -r; dx <= r; dx++) {
      for (let dz = -r; dz <= r; dz++) {
        if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
        const gx = gx0 + dx;
        const gz = gz0 + dz;
        if (!isCellOk(gx, gz)) continue;
        const [wx, wz] = cellToWorld(gx, gz);
        const [tx, tz] = cellToWorld(gx0, gz0);
        let score = Math.hypot(wx - tx, wz - tz);
        if (preferX !== null && preferZ !== null) {
          score += Math.hypot(wx - preferX, wz - preferZ) * 0.25;
        }
        if (score < bestScore) {
          bestScore = score;
          best = [gx, gz];
        }
      }
    }
    if (best) return best;
  }
  return null;
}

function smoothWaypoints(startX, startZ, points, isWalkableFn) {
  if (!points || points.length <= 1) return points || [];
  const out = [];
  let curX = startX;
  let curZ = startZ;
  let idx = 0;

  while (idx < points.length) {
    let furthest = idx;
    const maxLookahead = Math.min(points.length - 1, idx + 10);
    for (let j = maxLookahead; j > idx; j--) {
      if (hasClearLine(curX, curZ, points[j].x, points[j].z, isWalkableFn, 0.5)) {
        furthest = j;
        break;
      }
    }
    out.push(points[furthest]);
    curX = points[furthest].x;
    curZ = points[furthest].z;
    idx = furthest + 1;
  }
  return out;
}

/**
 * Computes a smooth walkable waypoint path from `(startX, startZ)` to `(goalX, goalZ)`.
 *
 * Options:
 *  - `maxRadiusCells`: bounding box half-extent around midpoint/start (default 24 -> 30u)
 *  - `maxExpansions`: A* search budget cap (default 650)
 *  - `standMaxReach`: if goal itself is unwalkable (e.g. fish_trap in water), max distance
 *                     from goal to acceptable stand cell (default 3.2u)
 *  - `allowPartial`: if exact goal cannot be reached within budget, return path to closest explored node
 *
 * Returns `{ ok, partial, waypoints: [{x,z}, ...], standPos: {x,z} }` or `null` if unreachable.
 */
export function findMiyoPath(startX, startZ, goalX, goalZ, isWalkableFn, opts = {}) {
  const maxRadiusCells = opts.maxRadiusCells ?? 24;
  const maxExpansions = opts.maxExpansions ?? 650;
  const standMaxReach = opts.standMaxReach ?? 3.2;
  const allowPartial = Boolean(opts.allowPartial);

  const walkCache = new Map();
  const isCellOk = (gx, gz) => {
    const k = cellKey(gx, gz);
    if (walkCache.has(k)) return walkCache.get(k);
    const [wx, wz] = cellToWorld(gx, gz);
    const ok = Boolean(isWalkableFn(wx, wz));
    walkCache.set(k, ok);
    return ok;
  };

  const [sx0, sz0] = worldToCell(startX, startZ);
  const [gx0, gz0] = worldToCell(goalX, goalZ);

  const startCell = findNearestWalkableCell(sx0, sz0, isCellOk, 3);
  if (!startCell) return null;

  // Resolve walkable stand cell near goal (handles floating fish traps, trees, lamps, rocks!)
  const goalDirectOk = isWalkableFn(goalX, goalZ);
  let goalCell = goalDirectOk ? [gx0, gz0] : null;
  if (!goalCell || !isCellOk(goalCell[0], goalCell[1])) {
    const maxRing = Math.max(2, Math.ceil(standMaxReach / CELL_SIZE));
    goalCell = findNearestWalkableCell(gx0, gz0, isCellOk, maxRing, startX, startZ);
    if (!goalCell) return null;
    const [gwX, gwZ] = cellToWorld(goalCell[0], goalCell[1]);
    if (!allowPartial && Math.hypot(gwX - goalX, gwZ - goalZ) > standMaxReach + 0.65) {
      return null;
    }
  }

  const [endWX, endWZ] = goalDirectOk ? [goalX, goalZ] : cellToWorld(goalCell[0], goalCell[1]);

  // Fast path: straight line is completely obstacle-free & water-free!
  if (hasClearLine(startX, startZ, endWX, endWZ, isWalkableFn, 0.5)) {
    return {
      ok: true,
      partial: false,
      waypoints: [{ x: endWX, z: endWZ }],
      standPos: { x: endWX, z: endWZ },
    };
  }

  // Already on goal stand cell
  if (startCell[0] === goalCell[0] && startCell[1] === goalCell[1]) {
    return {
      ok: true,
      partial: false,
      waypoints: [{ x: endWX, z: endWZ }],
      standPos: { x: endWX, z: endWZ },
    };
  }

  const minGX = Math.min(startCell[0], goalCell[0]) - maxRadiusCells;
  const maxGX = Math.max(startCell[0], goalCell[0]) + maxRadiusCells;
  const minGZ = Math.min(startCell[1], goalCell[1]) - maxRadiusCells;
  const maxGZ = Math.max(startCell[1], goalCell[1]) + maxRadiusCells;

  const heuristic = (gx, gz) => {
    const dx = Math.abs(gx - goalCell[0]);
    const dz = Math.abs(gz - goalCell[1]);
    return Math.max(dx, dz) + (SQRT2 - 1) * Math.min(dx, dz);
  };

  const open = new MinHeap();
  const gScore = new Map();
  const cameFrom = new Map();
  const closed = new Set();

  const startKey = cellKey(startCell[0], startCell[1]);
  const goalKey = cellKey(goalCell[0], goalCell[1]);
  gScore.set(startKey, 0);
  const startH = heuristic(startCell[0], startCell[1]);
  open.push({ gx: startCell[0], gz: startCell[1], key: startKey, g: 0, f: startH });

  let bestPartialNode = { gx: startCell[0], gz: startCell[1], key: startKey, h: startH };
  let expansions = 0;
  let foundKey = null;

  while (open.size > 0 && expansions < maxExpansions) {
    const cur = open.pop();
    if (!cur || closed.has(cur.key)) continue;
    closed.add(cur.key);
    expansions++;

    if (cur.key === goalKey) {
      foundKey = cur.key;
      break;
    }

    const curH = heuristic(cur.gx, cur.gz);
    if (curH < bestPartialNode.h) {
      bestPartialNode = { gx: cur.gx, gz: cur.gz, key: cur.key, h: curH };
    }

    for (let i = 0; i < DIRS.length; i++) {
      const [dx, dz, stepCost] = DIRS[i];
      const nx = cur.gx + dx;
      const nz = cur.gz + dz;
      if (nx < minGX || nx > maxGX || nz < minGZ || nz > maxGZ) continue;
      const nk = cellKey(nx, nz);
      if (closed.has(nk)) continue;
      if (!isCellOk(nx, nz)) continue;

      // Strict no-corner-cutting on diagonals: BOTH orthogonal neighbors must be walkable!
      if (dx !== 0 && dz !== 0) {
        if (!isCellOk(cur.gx + dx, cur.gz) || !isCellOk(cur.gx, cur.gz + dz)) {
          continue;
        }
      }

      const tentativeG = cur.g + stepCost;
      const prevG = gScore.get(nk);
      if (prevG === undefined || tentativeG < prevG) {
        gScore.set(nk, tentativeG);
        cameFrom.set(nk, { gx: cur.gx, gz: cur.gz, key: cur.key });
        open.push({ gx: nx, gz: nz, key: nk, g: tentativeG, f: tentativeG + heuristic(nx, nz) });
      }
    }
  }

  let endKey = foundKey;
  let isPartial = false;
  if (!endKey) {
    if (!allowPartial || bestPartialNode.key === startKey) return null;
    endKey = bestPartialNode.key;
    isPartial = true;
  }

  // Reconstruct cell path
  const rawCells = [];
  let traceKey = endKey;
  let guard = 0;
  while (traceKey && traceKey !== startKey && guard++ < 500) {
    const [cx, cz] = traceKey.split(',').map(Number);
    rawCells.push([cx, cz]);
    const prev = cameFrom.get(traceKey);
    traceKey = prev ? prev.key : null;
  }
  rawCells.reverse();
  if (rawCells.length === 0) return null;

  const rawPoints = rawCells.map(([cx, cz]) => {
    const [wx, wz] = cellToWorld(cx, cz);
    return { x: wx, z: wz };
  });
  if (!isPartial) {
    rawPoints[rawPoints.length - 1] = { x: endWX, z: endWZ };
  }

  const smoothed = smoothWaypoints(startX, startZ, rawPoints, isWalkableFn);
  const lastPt = smoothed[smoothed.length - 1] || { x: endWX, z: endWZ };
  return {
    ok: true,
    partial: isPartial,
    waypoints: smoothed,
    standPos: lastPt,
  };
}
