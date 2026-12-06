import type { SpecialistId } from '../data/specialists.ts';
import { computeTerrainRates, COST_UNIT_PX, type TransportTier } from '../data/terrain.ts';
import { CELL_SIZE, NAV_COLS, NAV_ROWS, WorldMap } from './WorldMap.ts';

export interface WorldPoint {
  x: number;
  y: number;
}

export interface WorldPathResult {
  reachable: boolean;
  blockedReason?: string;
  waypoints: WorldPoint[];
  totalDistancePx: number;
  estimatedStam: number;
  estimatedSust: number;
  estimatedWheelDelta: number;
}

interface SearchNode {
  cx: number;
  cy: number;
  g: number;
  f: number;
  dist: number;
  stam: number;
  sust: number;
  wheel: number;
  parentIdx: number;
}

const DIRS: ReadonlyArray<{ dx: number; dy: number; dist: number }> = [
  { dx: 0, dy: -1, dist: CELL_SIZE },
  { dx: 1, dy: 0, dist: CELL_SIZE },
  { dx: 0, dy: 1, dist: CELL_SIZE },
  { dx: -1, dy: 0, dist: CELL_SIZE },
  { dx: 1, dy: -1, dist: CELL_SIZE * Math.SQRT2 },
  { dx: 1, dy: 1, dist: CELL_SIZE * Math.SQRT2 },
  { dx: -1, dy: 1, dist: CELL_SIZE * Math.SQRT2 },
  { dx: -1, dy: -1, dist: CELL_SIZE * Math.SQRT2 },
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
    totalDistancePx: 0,
    estimatedStam: 0,
    estimatedSust: 0,
    estimatedWheelDelta: 0,
  });

  const goalTerrain = map.terrainAt(goal.x, goal.y);
  const goalRate = computeTerrainRates(goalTerrain, transport, partyClasses);
  if (!goalRate.allowed || map.isSolidAt(goal.x, goal.y, 4)) {
    return fail(goalRate.reason ?? 'Blocked');
  }

  // Fast-path straight line of sight
  if (map.hasLineOfSight(start.x, start.y, goal.x, goal.y, transport, 10)) {
    const dist = Math.hypot(goal.x - start.x, goal.y - start.y);
    const midRate = computeTerrainRates(
      map.terrainAt((start.x + goal.x) * 0.5, (start.y + goal.y) * 0.5),
      transport,
      partyClasses
    );
    const avgStam = ((midRate.stamPer640Px + goalRate.stamPer640Px) * 0.5 * dist) / COST_UNIT_PX;
    const avgSust = ((midRate.sustPer640Px + goalRate.sustPer640Px) * 0.5 * dist) / COST_UNIT_PX;
    return {
      reachable: true,
      waypoints: [{ x: goal.x, y: goal.y }],
      totalDistancePx: dist,
      estimatedStam: avgStam,
      estimatedSust: avgSust,
      estimatedWheelDelta: ((midRate.wheelPer640Px + goalRate.wheelPer640Px) * 0.5 * dist) / COST_UNIT_PX,
    };
  }

  const startCx = Math.max(0, Math.min(NAV_COLS - 1, Math.floor(start.x / CELL_SIZE)));
  const startCy = Math.max(0, Math.min(NAV_ROWS - 1, Math.floor(start.y / CELL_SIZE)));
  const goalCx = Math.max(0, Math.min(NAV_COLS - 1, Math.floor(goal.x / CELL_SIZE)));
  const goalCy = Math.max(0, Math.min(NAV_ROWS - 1, Math.floor(goal.y / CELL_SIZE)));

  if (!map.isNavigableCell(goalCx, goalCy, transport)) {
    return fail(goalRate.reason ?? 'Blocked');
  }

  const totalCells = NAV_COLS * NAV_ROWS;
  const gScore = new Float32Array(totalCells).fill(Infinity);
  const closed = new Uint8Array(totalCells);
  const nodes = new Array<SearchNode | undefined>(totalCells);
  const openSet: number[] = [];

  const heuristic = (cx: number, cy: number): number => {
    const dx = Math.abs(cx - goalCx) * CELL_SIZE;
    const dy = Math.abs(cy - goalCy) * CELL_SIZE;
    return Math.hypot(dx, dy) * 0.7;
  };

  const startIdx = startCy * NAV_COLS + startCx;
  gScore[startIdx] = 0;
  nodes[startIdx] = {
    cx: startCx,
    cy: startCy,
    g: 0,
    f: heuristic(startCx, startCy),
    dist: 0,
    stam: 0,
    sust: 0,
    wheel: 0,
    parentIdx: -1,
  };
  openSet.push(startIdx);

  const goalIdx = goalCy * NAV_COLS + goalCx;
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
      const ncy = cur.cy + dir.dy;
      if (!map.isNavigableCell(ncx, ncy, transport)) continue;

      // Prevent diagonal corner clipping through solid cells
      if (dir.dx !== 0 && dir.dy !== 0) {
        if (!map.isNavigableCell(cur.cx + dir.dx, cur.cy, transport)) continue;
        if (!map.isNavigableCell(cur.cx, cur.cy + dir.dy, transport)) continue;
      }

      const nIdx = ncy * NAV_COLS + ncx;
      if (closed[nIdx]) continue;

      const t = map.terrainGrid[nIdx];
      const rate = computeTerrainRates(t, transport, partyClasses);
      const stepStam = (rate.stamPer640Px * dir.dist) / COST_UNIT_PX;
      const stepSust = (rate.sustPer640Px * dir.dist) / COST_UNIT_PX;
      const stepWheel = (rate.wheelPer640Px * dir.dist) / COST_UNIT_PX;

      // Slight weight penalty on mud/roots so road & bridge paths feel intuitive
      const moveWeight = dir.dist * (t === 'road' ? 0.9 : t === 'mud' ? 1.55 : t === 'spore' ? 1.25 : 1.05);
      const tentG = cur.g + moveWeight;

      if (tentG < gScore[nIdx]) {
        gScore[nIdx] = tentG;
        nodes[nIdx] = {
          cx: ncx,
          cy: ncy,
          g: tentG,
          f: tentG + heuristic(ncx, ncy),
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

  if (reachedIdx === -1) {
    return fail('No clear route');
  }

  const endNode = nodes[reachedIdx]!;
  const rawPoints: WorldPoint[] = [];
  let cursor: SearchNode | undefined = endNode;
  while (cursor && cursor.parentIdx !== -1) {
    rawPoints.push({
      x: cursor.cx * CELL_SIZE + CELL_SIZE * 0.5,
      y: cursor.cy * CELL_SIZE + CELL_SIZE * 0.5,
    });
    cursor = nodes[cursor.parentIdx];
  }
  rawPoints.reverse();
  if (rawPoints.length > 0) {
    rawPoints[rawPoints.length - 1] = { x: goal.x, y: goal.y };
  } else {
    rawPoints.push({ x: goal.x, y: goal.y });
  }

  // Greedy string-pull LOS smoothing so open sections walk cleanly in straight lines
  const smoothed: WorldPoint[] = [];
  let anchor: WorldPoint = { x: start.x, y: start.y };
  let i = 0;
  while (i < rawPoints.length) {
    let farthest = i;
    for (let j = rawPoints.length - 1; j > i; j--) {
      if (map.hasLineOfSight(anchor.x, anchor.y, rawPoints[j].x, rawPoints[j].y, transport, 10)) {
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
    totalDistancePx: endNode.dist,
    estimatedStam: endNode.stam,
    estimatedSust: endNode.sust,
    estimatedWheelDelta: endNode.wheel,
  };
}
