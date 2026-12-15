import type { SpecialistId } from '../data/specialists.ts';
import { computeTerrainRates, COST_UNIT_M, type TransportTier } from '../data/terrain.ts';
import {
  BROKEN_BRIDGE_POS,
  CHOKEPOINT_1_POS,
  CHOKEPOINT_2_POS,
  NAV_CELL_SIZE,
  NAV_COLS,
  NAV_ROWS,
  WEST_BRIDGE_POS,
  WORLD_DEPTH,
  WORLD_WIDTH,
  WorldMap,
  Z2_BRIDGE_POS,
  type GatekeeperFlags,
} from './WorldMap.ts';

export interface WorldPoint {
  x: number;
  z: number;
}

export interface WorldPathResult {
  reachable: boolean;
  blockedReason?: string;
  redirectedByGatekeeper?: 'z1' | 'z2';
  waypoints: WorldPoint[];
  totalDistanceM: number;
  estimatedStam: number;
  estimatedSust: number;
  estimatedWheelDelta: number;
}

interface SearchNode {
  cx: number;
  cz: number;
  g: number;
  f: number;
  dist: number;
  stam: number;
  sust: number;
  wheel: number;
  parentIdx: number;
}

export const MAX_ASTAR_ITERATIONS = 5000;

const DIRS: ReadonlyArray<{ dx: number; dz: number; dist: number }> = [
  { dx: 0, dz: -1, dist: NAV_CELL_SIZE },
  { dx: 1, dz: 0, dist: NAV_CELL_SIZE },
  { dx: 0, dz: 1, dist: NAV_CELL_SIZE },
  { dx: -1, dz: 0, dist: NAV_CELL_SIZE },
  { dx: 1, dz: -1, dist: NAV_CELL_SIZE * Math.SQRT2 },
  { dx: 1, dz: 1, dist: NAV_CELL_SIZE * Math.SQRT2 },
  { dx: -1, dz: 1, dist: NAV_CELL_SIZE * Math.SQRT2 },
  { dx: -1, dz: -1, dist: NAV_CELL_SIZE * Math.SQRT2 },
];

export function findNearestNavigablePoint(
  map: WorldMap,
  worldX: number,
  worldZ: number,
  transport: TransportTier,
  gatekeepers: GatekeeperFlags = { z1: false, z2: false },
  maxRadiusCells = 3
): WorldPoint | null {
  const clampedX = Math.max(8, Math.min(WORLD_WIDTH - 8, worldX));
  const clampedZ = Math.max(8, Math.min(WORLD_DEPTH - 8, worldZ));
  const baseCx = Math.max(0, Math.min(NAV_COLS - 1, Math.floor(clampedX / NAV_CELL_SIZE)));
  const baseCz = Math.max(0, Math.min(NAV_ROWS - 1, Math.floor(clampedZ / NAV_CELL_SIZE)));

  if (
    map.isNavigableCell(baseCx, baseCz, transport, gatekeepers) &&
    !map.isSolidAt(clampedX, clampedZ, 0.25, gatekeepers)
  ) {
    return { x: clampedX, z: clampedZ };
  }

  let best: WorldPoint | null = null;
  let bestDistSq = Infinity;
  for (let dz = -maxRadiusCells; dz <= maxRadiusCells; dz++) {
    for (let dx = -maxRadiusCells; dx <= maxRadiusCells; dx++) {
      const cx = baseCx + dx;
      const cz = baseCz + dz;
      if (!map.isNavigableCell(cx, cz, transport, gatekeepers)) continue;
      const px = cx * NAV_CELL_SIZE + NAV_CELL_SIZE * 0.5;
      const pz = cz * NAV_CELL_SIZE + NAV_CELL_SIZE * 0.5;
      if (map.isSolidAt(px, pz, 0.25, gatekeepers)) continue;
      const dSq = (px - clampedX) * (px - clampedX) + (pz - clampedZ) * (pz - clampedZ);
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        best = { x: px, z: pz };
      }
    }
  }
  return best;
}

function findSegmentPath(
  map: WorldMap,
  start: WorldPoint,
  effectiveGoal: WorldPoint,
  transport: TransportTier,
  partyClasses: readonly SpecialistId[],
  gatekeepers: GatekeeperFlags,
  redirectedByGatekeeper?: 'z1' | 'z2'
): WorldPathResult {
  const fail = (reason: string): WorldPathResult => ({
    reachable: false,
    blockedReason: reason,
    waypoints: [],
    totalDistanceM: 0,
    estimatedStam: 0,
    estimatedSust: 0,
    estimatedWheelDelta: 0,
  });

  const goalTerrain = map.terrainAt(effectiveGoal.x, effectiveGoal.z);
  const goalRate = computeTerrainRates(goalTerrain, transport, partyClasses);
  if (!goalRate.allowed || map.isSolidAt(effectiveGoal.x, effectiveGoal.z, 0.25, gatekeepers)) {
    return fail(goalRate.reason ?? 'Blocked');
  }

  // Straight LOS fast-path
  if (map.hasLineOfSight(start.x, start.z, effectiveGoal.x, effectiveGoal.z, transport, 0.65, gatekeepers)) {
    const dist = Math.hypot(effectiveGoal.x - start.x, effectiveGoal.z - start.z);
    const midRate = computeTerrainRates(
      map.terrainAt((start.x + effectiveGoal.x) * 0.5, (start.z + effectiveGoal.z) * 0.5),
      transport,
      partyClasses
    );
    return {
      reachable: true,
      redirectedByGatekeeper,
      waypoints: [{ x: effectiveGoal.x, z: effectiveGoal.z }],
      totalDistanceM: dist,
      estimatedStam: (((midRate.stamPer20M + goalRate.stamPer20M) * 0.5) * dist) / COST_UNIT_M,
      estimatedSust: (((midRate.sustPer20M + goalRate.sustPer20M) * 0.5) * dist) / COST_UNIT_M,
      estimatedWheelDelta: (((midRate.wheelPer20M + goalRate.wheelPer20M) * 0.5) * dist) / COST_UNIT_M,
    };
  }

  const startCx = Math.max(0, Math.min(NAV_COLS - 1, Math.floor(start.x / NAV_CELL_SIZE)));
  const startCz = Math.max(0, Math.min(NAV_ROWS - 1, Math.floor(start.z / NAV_CELL_SIZE)));
  let goalCx = Math.max(0, Math.min(NAV_COLS - 1, Math.floor(effectiveGoal.x / NAV_CELL_SIZE)));
  let goalCz = Math.max(0, Math.min(NAV_ROWS - 1, Math.floor(effectiveGoal.z / NAV_CELL_SIZE)));

  if (!map.isNavigableCell(goalCx, goalCz, transport, gatekeepers)) {
    const snapped = findNearestNavigablePoint(map, effectiveGoal.x, effectiveGoal.z, transport, gatekeepers, 2);
    if (!snapped) {
      return fail(goalRate.reason ?? 'Blocked');
    }
    goalCx = Math.max(0, Math.min(NAV_COLS - 1, Math.floor(snapped.x / NAV_CELL_SIZE)));
    goalCz = Math.max(0, Math.min(NAV_ROWS - 1, Math.floor(snapped.z / NAV_CELL_SIZE)));
  }

  const totalCells = NAV_COLS * NAV_ROWS;
  const gScore = new Float32Array(totalCells).fill(Infinity);
  const closed = new Uint8Array(totalCells);
  const nodes = new Array<SearchNode | undefined>(totalCells);
  const openHeap: number[] = [];

  const heapPush = (idx: number) => {
    openHeap.push(idx);
    let pos = openHeap.length - 1;
    const fVal = nodes[idx]!.f;
    while (pos > 0) {
      const parent = (pos - 1) >> 1;
      const pIdx = openHeap[parent];
      if (nodes[pIdx]!.f <= fVal) break;
      openHeap[pos] = pIdx;
      pos = parent;
    }
    openHeap[pos] = idx;
  };

  const heapPop = (): number => {
    const top = openHeap[0];
    const last = openHeap.pop()!;
    if (openHeap.length > 0) {
      let pos = 0;
      const len = openHeap.length;
      const fVal = nodes[last]!.f;
      while (true) {
        let best = pos;
        const left = pos * 2 + 1;
        const right = left + 1;
        if (left < len && nodes[openHeap[left]]!.f < (best === pos ? fVal : nodes[openHeap[best]]!.f)) {
          best = left;
        }
        if (right < len && nodes[openHeap[right]]!.f < (best === pos ? fVal : nodes[openHeap[best]]!.f)) {
          best = right;
        }
        if (best === pos) break;
        openHeap[pos] = openHeap[best];
        pos = best;
      }
      openHeap[pos] = last;
    }
    return top;
  };

  const heuristic = (cx: number, cz: number): number =>
    Math.hypot(cx - goalCx, cz - goalCz) * NAV_CELL_SIZE * 1.1;

  const startIdx = startCz * NAV_COLS + startCx;
  gScore[startIdx] = 0;
  nodes[startIdx] = {
    cx: startCx,
    cz: startCz,
    g: 0,
    f: heuristic(startCx, startCz),
    dist: 0,
    stam: 0,
    sust: 0,
    wheel: 0,
    parentIdx: -1,
  };
  heapPush(startIdx);

  const goalIdx = goalCz * NAV_COLS + goalCx;
  let reachedIdx = -1;
  let iterations = 0;

  while (openHeap.length > 0 && iterations < MAX_ASTAR_ITERATIONS) {
    iterations++;
    const curIdx = heapPop();

    if (closed[curIdx]) continue;
    closed[curIdx] = 1;

    if (curIdx === goalIdx) {
      reachedIdx = curIdx;
      break;
    }

    const cur = nodes[curIdx]!;
    for (const dir of DIRS) {
      const ncx = cur.cx + dir.dx;
      const ncz = cur.cz + dir.dz;
      if (!map.isNavigableCell(ncx, ncz, transport, gatekeepers)) continue;

      if (dir.dx !== 0 && dir.dz !== 0) {
        if (!map.isNavigableCell(cur.cx + dir.dx, cur.cz, transport, gatekeepers)) continue;
        if (!map.isNavigableCell(cur.cx, cur.cz + dir.dz, transport, gatekeepers)) continue;
      }

      const nIdx = ncz * NAV_COLS + ncx;
      if (closed[nIdx]) continue;

      const t = map.terrainGrid[nIdx];
      const rate = computeTerrainRates(t, transport, partyClasses);
      const stepStam = (rate.stamPer20M * dir.dist) / COST_UNIT_M;
      const stepSust = (rate.sustPer20M * dir.dist) / COST_UNIT_M;
      const stepWheel = (rate.wheelPer20M * dir.dist) / COST_UNIT_M;
      const moveWeight = dir.dist * (t === 'road' || t === 'poi' ? 0.88 : t === 'mud' ? 1.6 : t === 'spore' ? 1.25 : 1.05);
      const tentG = cur.g + moveWeight;

      if (tentG < gScore[nIdx]) {
        gScore[nIdx] = tentG;
        nodes[nIdx] = {
          cx: ncx,
          cz: ncz,
          g: tentG,
          f: tentG + heuristic(ncx, ncz),
          dist: cur.dist + dir.dist,
          stam: cur.stam + stepStam,
          sust: cur.sust + stepSust,
          wheel: cur.wheel + stepWheel,
          parentIdx: curIdx,
        };
        heapPush(nIdx);
      }
    }
  }

  if (reachedIdx === -1) {
    return fail(iterations >= MAX_ASTAR_ITERATIONS ? 'Route too far or blocked' : 'No clear route');
  }

  const endNode = nodes[reachedIdx]!;
  const rawPoints: WorldPoint[] = [];
  let cursor: SearchNode | undefined = endNode;
  while (cursor && cursor.parentIdx !== -1) {
    rawPoints.push({
      x: cursor.cx * NAV_CELL_SIZE + NAV_CELL_SIZE * 0.5,
      z: cursor.cz * NAV_CELL_SIZE + NAV_CELL_SIZE * 0.5,
    });
    cursor = nodes[cursor.parentIdx];
  }
  rawPoints.reverse();
  if (rawPoints.length > 0) rawPoints[rawPoints.length - 1] = { x: effectiveGoal.x, z: effectiveGoal.z };
  else rawPoints.push({ x: effectiveGoal.x, z: effectiveGoal.z });

  const smoothed: WorldPoint[] = [];
  let anchor: WorldPoint = { x: start.x, z: start.z };
  let i = 0;
  while (i < rawPoints.length) {
    let farthest = i;
    for (let j = rawPoints.length - 1; j > i; j--) {
      if (map.hasLineOfSight(anchor.x, anchor.z, rawPoints[j].x, rawPoints[j].z, transport, 0.65, gatekeepers)) {
        farthest = j;
        break;
      }
    }
    smoothed.push(rawPoints[farthest]);
    anchor = rawPoints[farthest];
    i = farthest + 1;
  }

  return {
    reachable: true,
    redirectedByGatekeeper,
    waypoints: smoothed,
    totalDistanceM: endNode.dist,
    estimatedStam: endNode.stam,
    estimatedSust: endNode.sust,
    estimatedWheelDelta: endNode.wheel,
  };
}

const REGION_PORTALS: readonly WorldPoint[] = [
  WEST_BRIDGE_POS,
  CHOKEPOINT_1_POS,
  Z2_BRIDGE_POS,
  CHOKEPOINT_2_POS,
];

/** Classifies a world point into corridor regions 0..4 separated by River 1, Ridge 1, River 2, and Ridge 2. */
function classifyRegion(map: WorldMap, x: number, z: number): number {
  if (z >= map.river1CenterZ(x)) return 0;
  if (z >= map.ridge1CenterZ(x)) return 1;
  if (z >= map.river2CenterZ(x)) return 2;
  if (z >= map.ridge2CenterZ(x)) return 3;
  return 4;
}

export function findWorldPath(
  map: WorldMap,
  start: WorldPoint,
  goal: WorldPoint,
  transport: TransportTier,
  partyClasses: readonly SpecialistId[],
  gatekeepers: GatekeeperFlags = { z1: false, z2: false }
): WorldPathResult {
  // Locked-Zone Early-Out: redirect clicks north of a locked Chokepoint to its open southern canyon approach
  let effectiveGoal: WorldPoint = {
    x: Math.max(2, Math.min(WORLD_WIDTH - 2, goal.x)),
    z: Math.max(2, Math.min(WORLD_DEPTH - 2, goal.z)),
  };
  let redirectedByGatekeeper: 'z1' | 'z2' | undefined;

  const rStartRaw = classifyRegion(map, start.x, start.z);
  const rGoalRaw = classifyRegion(map, effectiveGoal.x, effectiveGoal.z);

  if (!gatekeepers.z1 && rStartRaw < 2 && rGoalRaw >= 2) {
    effectiveGoal = { x: CHOKEPOINT_1_POS.x - 5, z: CHOKEPOINT_1_POS.z + 18 };
    redirectedByGatekeeper = 'z1';
  } else if (!gatekeepers.z1 && rStartRaw >= 2 && rGoalRaw < 2) {
    return {
      reachable: false,
      blockedReason: 'Route blocked by undefeated Gatekeeper (Bridge of Thorns)',
      waypoints: [],
      totalDistanceM: 0,
      estimatedStam: 0,
      estimatedSust: 0,
      estimatedWheelDelta: 0,
    };
  } else if (!gatekeepers.z2 && rStartRaw < 4 && rGoalRaw >= 4) {
    effectiveGoal = { x: CHOKEPOINT_2_POS.x + 5, z: CHOKEPOINT_2_POS.z + 18 };
    redirectedByGatekeeper = 'z2';
  } else if (!gatekeepers.z2 && rStartRaw >= 4 && rGoalRaw < 4) {
    return {
      reachable: false,
      blockedReason: 'Route blocked by undefeated Gatekeeper (Ash-Gate Crossing)',
      waypoints: [],
      totalDistanceM: 0,
      estimatedStam: 0,
      estimatedSust: 0,
      estimatedWheelDelta: 0,
    };
  }

  const rStart = classifyRegion(map, start.x, start.z);
  const rGoal = classifyRegion(map, effectiveGoal.x, effectiveGoal.z);

  if (rStart === rGoal) {
    return findSegmentPath(map, start, effectiveGoal, transport, partyClasses, gatekeepers, redirectedByGatekeeper);
  }

  // Local crossing optimization across River 1 (prevents 781m detour when crossing Broken Bridge or West Bridge locally)
  const localCrossDist = Math.hypot(effectiveGoal.x - start.x, effectiveGoal.z - start.z);
  const nearBrokenOrWest =
    Math.hypot(start.x - BROKEN_BRIDGE_POS.x, start.z - BROKEN_BRIDGE_POS.z) <= 55 ||
    Math.hypot(effectiveGoal.x - BROKEN_BRIDGE_POS.x, effectiveGoal.z - BROKEN_BRIDGE_POS.z) <= 55 ||
    Math.hypot(start.x - WEST_BRIDGE_POS.x, start.z - WEST_BRIDGE_POS.z) <= 55 ||
    Math.hypot(effectiveGoal.x - WEST_BRIDGE_POS.x, effectiveGoal.z - WEST_BRIDGE_POS.z) <= 55;
  if (localCrossDist <= 90 && nearBrokenOrWest && Math.min(rStart, rGoal) === 0 && Math.max(rStart, rGoal) === 1) {
    const directRes = findSegmentPath(
      map,
      start,
      effectiveGoal,
      transport,
      partyClasses,
      gatekeepers,
      redirectedByGatekeeper
    );
    if (directRes.reachable) return directRes;
  }

  // Stitch region transitions across nearest bridge / chokepoint portals so every leg finishes well within MAX_ASTAR_ITERATIONS
  const targets: WorldPoint[] = [];
  if (rStart < rGoal) {
    for (let r = rStart; r < rGoal; r++) {
      if (r === 0) {
        const nextAnchor = r + 1 < rGoal ? REGION_PORTALS[r + 1] : effectiveGoal;
        const westCost =
          Math.hypot(start.x - WEST_BRIDGE_POS.x, start.z - WEST_BRIDGE_POS.z) +
          Math.hypot(WEST_BRIDGE_POS.x - nextAnchor.x, WEST_BRIDGE_POS.z - nextAnchor.z);
        const brokenCost =
          Math.hypot(start.x - BROKEN_BRIDGE_POS.x, start.z - BROKEN_BRIDGE_POS.z) +
          Math.hypot(BROKEN_BRIDGE_POS.x - nextAnchor.x, BROKEN_BRIDGE_POS.z - nextAnchor.z);
        targets.push(brokenCost < westCost ? BROKEN_BRIDGE_POS : WEST_BRIDGE_POS);
      } else {
        targets.push(REGION_PORTALS[r]);
      }
    }
  } else {
    for (let r = rStart - 1; r >= rGoal; r--) {
      if (r === 0) {
        const prevRef = targets.length > 0 ? targets[targets.length - 1] : start;
        const westCost =
          Math.hypot(prevRef.x - WEST_BRIDGE_POS.x, prevRef.z - WEST_BRIDGE_POS.z) +
          Math.hypot(WEST_BRIDGE_POS.x - effectiveGoal.x, WEST_BRIDGE_POS.z - effectiveGoal.z);
        const brokenCost =
          Math.hypot(prevRef.x - BROKEN_BRIDGE_POS.x, prevRef.z - BROKEN_BRIDGE_POS.z) +
          Math.hypot(BROKEN_BRIDGE_POS.x - effectiveGoal.x, BROKEN_BRIDGE_POS.z - effectiveGoal.z);
        targets.push(brokenCost < westCost ? BROKEN_BRIDGE_POS : WEST_BRIDGE_POS);
      } else {
        targets.push(REGION_PORTALS[r]);
      }
    }
  }
  targets.push(effectiveGoal);

  let curStart = start;
  const stitched: WorldPoint[] = [];
  let totalDistanceM = 0;
  let estimatedStam = 0;
  let estimatedSust = 0;
  let estimatedWheelDelta = 0;

  for (let i = 0; i < targets.length; i++) {
    const segGoal = targets[i];
    if (i < targets.length - 1 && Math.hypot(segGoal.x - curStart.x, segGoal.z - curStart.z) < 4) {
      continue;
    }
    const seg = findSegmentPath(map, curStart, segGoal, transport, partyClasses, gatekeepers, redirectedByGatekeeper);
    if (!seg.reachable) {
      return seg;
    }
    for (let w = 0; w < seg.waypoints.length; w++) {
      stitched.push(seg.waypoints[w]);
    }
    totalDistanceM += seg.totalDistanceM;
    estimatedStam += seg.estimatedStam;
    estimatedSust += seg.estimatedSust;
    estimatedWheelDelta += seg.estimatedWheelDelta;
    curStart = segGoal;
  }

  return {
    reachable: true,
    redirectedByGatekeeper,
    waypoints: stitched,
    totalDistanceM,
    estimatedStam,
    estimatedSust,
    estimatedWheelDelta,
  };
}
