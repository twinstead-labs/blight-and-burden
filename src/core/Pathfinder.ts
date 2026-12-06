import type { SpecialistId } from '../data/specialists.ts';
import { computeStepCost, type TerrainType, type TransportTier } from '../data/terrain.ts';

export interface GridPoint {
  x: number;
  y: number;
}

export interface PathableTile {
  x: number;
  y: number;
  terrain: TerrainType;
  explored: boolean;
}

export interface FindPathOptions {
  allowUnexploredGoal?: boolean;
}

export interface PathResult {
  reachable: boolean;
  blockedReason?: string;
  path: GridPoint[];
  totalStam: number;
  totalSust: number;
  totalWheelDelta: number;
  totalCalmDelta: number;
  maxBlightChance: number;
}

interface SearchNode {
  x: number;
  y: number;
  g: number;
  f: number;
  steps: number;
  sust: number;
  wheelDelta: number;
  calmDelta: number;
  maxBlight: number;
  parentKey: string | null;
}

const DIRS: readonly GridPoint[] = [
  { x: 0, y: -1 },
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: -1, y: 0 },
];

export function findPath(
  grid: readonly (readonly PathableTile[])[],
  start: GridPoint,
  goal: GridPoint,
  transport: TransportTier,
  partyClasses: readonly SpecialistId[],
  options: FindPathOptions = {}
): PathResult {
  const rows = grid.length;
  const cols = rows > 0 ? grid[0].length : 0;
  const allowUnexploredGoal = options.allowUnexploredGoal ?? true;

  const emptyFail = (reason: string): PathResult => ({
    reachable: false,
    blockedReason: reason,
    path: [],
    totalStam: 0,
    totalSust: 0,
    totalWheelDelta: 0,
    totalCalmDelta: 0,
    maxBlightChance: 0,
  });

  if (
    start.x < 0 ||
    start.x >= cols ||
    start.y < 0 ||
    start.y >= rows ||
    goal.x < 0 ||
    goal.x >= cols ||
    goal.y < 0 ||
    goal.y >= rows
  ) {
    return emptyFail('Out of bounds');
  }

  if (start.x === goal.x && start.y === goal.y) {
    return {
      reachable: true,
      path: [],
      totalStam: 0,
      totalSust: 0,
      totalWheelDelta: 0,
      totalCalmDelta: 0,
      maxBlightChance: 0,
    };
  }

  const goalTile = grid[goal.y][goal.x];
  const goalCost = computeStepCost(goalTile.terrain, transport, partyClasses);
  if (!goalCost.allowed) {
    return emptyFail(goalCost.reason ?? 'Blocked');
  }

  // Admissible heuristic: shortest step is Worn Trail (4-5 Stam); use 4 * (manhattan - 1) so gate (0) at end still stays admissible
  const heuristic = (x: number, y: number): number => {
    const manhattan = Math.abs(x - goal.x) + Math.abs(y - goal.y);
    return manhattan <= 1 ? 0 : (manhattan - 1) * 4;
  };

  const keyOf = (x: number, y: number): string => `${x},${y}`;
  const open = new Map<string, SearchNode>();
  const closed = new Map<string, SearchNode>();

  const startKey = keyOf(start.x, start.y);
  open.set(startKey, {
    x: start.x,
    y: start.y,
    g: 0,
    f: heuristic(start.x, start.y),
    steps: 0,
    sust: 0,
    wheelDelta: 0,
    calmDelta: 0,
    maxBlight: 0,
    parentKey: null,
  });

  while (open.size > 0) {
    let bestKey = '';
    let bestNode: SearchNode | null = null;
    for (const [k, node] of open) {
      if (!bestNode || node.f < bestNode.f || (node.f === bestNode.f && node.steps < bestNode.steps)) {
        bestKey = k;
        bestNode = node;
      }
    }
    if (!bestNode) break;

    open.delete(bestKey);
    closed.set(bestKey, bestNode);

    if (bestNode.x === goal.x && bestNode.y === goal.y) {
      const path: GridPoint[] = [];
      let cursor: SearchNode | undefined = bestNode;
      while (cursor && cursor.parentKey !== null) {
        path.push({ x: cursor.x, y: cursor.y });
        cursor = closed.get(cursor.parentKey);
      }
      path.reverse();
      return {
        reachable: true,
        path,
        totalStam: bestNode.g,
        totalSust: bestNode.sust,
        totalWheelDelta: bestNode.wheelDelta,
        totalCalmDelta: bestNode.calmDelta,
        maxBlightChance: bestNode.maxBlight,
      };
    }

    for (const dir of DIRS) {
      const nx = bestNode.x + dir.x;
      const ny = bestNode.y + dir.y;
      if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) continue;

      const nKey = keyOf(nx, ny);
      if (closed.has(nKey)) continue;

      const nTile = grid[ny][nx];
      const isGoal = nx === goal.x && ny === goal.y;
      if (!nTile.explored && !(isGoal && allowUnexploredGoal)) continue;

      const step = computeStepCost(nTile.terrain, transport, partyClasses);
      if (!step.allowed) continue;

      const nextG = bestNode.g + step.stamCost;
      const nextSteps = bestNode.steps + 1;
      const existing = open.get(nKey);
      if (!existing || nextG < existing.g || (nextG === existing.g && nextSteps < existing.steps)) {
        open.set(nKey, {
          x: nx,
          y: ny,
          g: nextG,
          f: nextG + heuristic(nx, ny),
          steps: nextSteps,
          sust: bestNode.sust + step.sustCost,
          wheelDelta: bestNode.wheelDelta + step.wheelDelta,
          calmDelta: bestNode.calmDelta + step.calmDelta,
          maxBlight: Math.max(bestNode.maxBlight, step.blightChance),
          parentKey: bestKey,
        });
      }
    }
  }

  return emptyFail('No explored path');
}
