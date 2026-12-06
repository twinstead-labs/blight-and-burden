import type { SpecialistId } from '../data/specialists.ts';
import { computeTerrainRates, COST_UNIT_M, type TransportTier } from '../data/terrain.ts';
import { WORLD_DEPTH, WORLD_WIDTH, WorldMap } from './WorldMap.ts';

export interface WorldPoint {
  x: number;
  z: number;
}

export interface WorldPathResult {
  reachable: boolean;
  blockedReason?: string;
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

const DIRS: ReadonlyArray<{ dx: number; dz: number; dist: number }> = [
  { dx: 0, dz: -1, dist: 1 },
  { dx: 1, dz: 0, dist: 1 },
  { dx: 0, dz: 1, dist: 1 },
  { dx: -1, dz: 0, dist: 1 },
  { dx: 1, dz: -1, dist: Math.SQRT2 },
  { dx: 1, dz: 1, dist: Math.SQRT2 },
  { dx: -1, dz: 1, dist: Math.SQRT2 },
  { dx: -1, dz: -1, dist: Math.SQRT2 },
];

export function findWorldPath(
  map: WorldMap,
  start: WorldPoint,
  goal: WorldPoint,
  transport: TransportTier,
  partyClasses: readonly SpecialistId[]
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

  const goalTerrain = map.terrainAt(goal.x, goal.z);
  const goalRate = computeTerrainRates(goalTerrain, transport, partyClasses);
  if (!goalRate.allowed || map.isSolidAt(goal.x, goal.z, 0.25)) {
    return fail(goalRate.reason ?? 'Blocked');
  }

  // Straight LOS fast-path
  if (map.hasLineOfSight(start.x, start.z, goal.x, goal.z, transport, 0.65)) {
    const dist = Math.hypot(goal.x - start.x, goal.z - start.z);
    const midRate = computeTerrainRates(
      map.terrainAt((start.x + goal.x) * 0.5, (start.z + goal.z) * 0.5),
      transport,
      partyClasses
    );
    return {
      reachable: true,
      waypoints: [{ x: goal.x, z: goal.z }],
      totalDistanceM: dist,
      estimatedStam: (((midRate.stamPer20M + goalRate.stamPer20M) * 0.5) * dist) / COST_UNIT_M,
      estimatedSust: (((midRate.sustPer20M + goalRate.sustPer20M) * 0.5) * dist) / COST_UNIT_M,
      estimatedWheelDelta: (((midRate.wheelPer20M + goalRate.wheelPer20M) * 0.5) * dist) / COST_UNIT_M,
    };
  }

  const startCx = Math.max(0, Math.min(WORLD_WIDTH - 1, Math.floor(start.x)));
  const startCz = Math.max(0, Math.min(WORLD_DEPTH - 1, Math.floor(start.z)));
  const goalCx = Math.max(0, Math.min(WORLD_WIDTH - 1, Math.floor(goal.x)));
  const goalCz = Math.max(0, Math.min(WORLD_DEPTH - 1, Math.floor(goal.z)));

  if (!map.isNavigableCell(goalCx, goalCz, transport)) {
    return fail(goalRate.reason ?? 'Blocked');
  }

  const totalCells = WORLD_WIDTH * WORLD_DEPTH;
  const gScore = new Float32Array(totalCells).fill(Infinity);
  const closed = new Uint8Array(totalCells);
  const nodes = new Array<SearchNode | undefined>(totalCells);
  const openSet: number[] = [];

  const heuristic = (cx: number, cz: number): number => Math.hypot(cx - goalCx, cz - goalCz) * 0.8;

  const startIdx = startCz * WORLD_WIDTH + startCx;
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
  openSet.push(startIdx);

  const goalIdx = goalCz * WORLD_WIDTH + goalCx;
  let reachedIdx = -1;

  while (openSet.length > 0) {
    let bestPos = 0;
    let bestF = nodes[openSet[0]]!.f;
    for (let i = 1; i < openSet.length; i++) {
      const f = nodes[openSet[i]]!.f;
      if (f < bestF) {
        bestF = f;
        bestPos = i;
      }
    }

    const curIdx = openSet[bestPos];
    openSet[bestPos] = openSet[openSet.length - 1];
    openSet.pop();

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
      if (!map.isNavigableCell(ncx, ncz, transport)) continue;

      if (dir.dx !== 0 && dir.dz !== 0) {
        if (!map.isNavigableCell(cur.cx + dir.dx, cur.cz, transport)) continue;
        if (!map.isNavigableCell(cur.cx, cur.cz + dir.dz, transport)) continue;
      }

      const nIdx = ncz * WORLD_WIDTH + ncx;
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
        openSet.push(nIdx);
      }
    }
  }

  if (reachedIdx === -1) return fail('No clear route');

  const endNode = nodes[reachedIdx]!;
  const rawPoints: WorldPoint[] = [];
  let cursor: SearchNode | undefined = endNode;
  while (cursor && cursor.parentIdx !== -1) {
    rawPoints.push({ x: cursor.cx + 0.5, z: cursor.cz + 0.5 });
    cursor = nodes[cursor.parentIdx];
  }
  rawPoints.reverse();
  if (rawPoints.length > 0) rawPoints[rawPoints.length - 1] = { x: goal.x, z: goal.z };
  else rawPoints.push({ x: goal.x, z: goal.z });

  const smoothed: WorldPoint[] = [];
  let anchor: WorldPoint = { x: start.x, z: start.z };
  let i = 0;
  while (i < rawPoints.length) {
    let farthest = i;
    for (let j = rawPoints.length - 1; j > i; j--) {
      if (map.hasLineOfSight(anchor.x, anchor.z, rawPoints[j].x, rawPoints[j].z, transport, 0.65)) {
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
    waypoints: smoothed,
    totalDistanceM: endNode.dist,
    estimatedStam: endNode.stam,
    estimatedSust: endNode.sust,
    estimatedWheelDelta: endNode.wheel,
  };
}
