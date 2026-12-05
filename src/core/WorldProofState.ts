import {
  SPECIALISTS,
  STARTER_PARTY_IDS,
  type PositionTag,
  type SpecialistId,
} from '../data/specialists.ts';
import {
  computeStepCost,
  type StepCostResult,
  type TerrainType,
  type TransportTier,
} from '../data/terrain.ts';
import { EventBus } from './EventBus.ts';

export const MAP_COLS = 15;
export const MAP_ROWS = 20;

export type ZoneId = 1 | 2 | 3;

export interface CrewMember {
  id: SpecialistId;
  name: string;
  title: string;
  tag: PositionTag;
  portraitPath: string;
  spriteKey: string;
  hp: number;
  maxHp: number;
  sustenance: number;
  maxSustenance: number;
  stamina: number;
  maxStamina: number;
}

export interface MapTile {
  x: number;
  y: number;
  zone: ZoneId;
  terrain: TerrainType;
  passes: number;
  explored: boolean;
  visible: boolean;
  prop?: 'tree_mossy' | 'tree_autumn' | 'tree_dead' | 'bush' | 'rock' | 'mushroom' | 'crystal' | 'bonfire' | 'lantern' | 'crate';
}

export class WorldProofState {
  public readonly grid: MapTile[][];
  public partyX = 7;
  public partyY = 18;
  public day = 1;
  public silver = 15;
  public provisions = 4;
  public blightCreep = 0;
  public transport: TransportTier = 'backpack';
  public wheelIntegrity = 100;
  public muleCalmness = 100;
  public stepsTaken = 0;
  public statusMessage = 'March north into The Mossy Fringe. Click the glowing tile or press WASD.';
  public isModalOpen = false;
  public readonly party: CrewMember[];

  constructor() {
    this.party = STARTER_PARTY_IDS.map((id) => {
      const bp = SPECIALISTS[id];
      return {
        id,
        name: bp.primaryName,
        title: bp.title,
        tag: bp.tag,
        portraitPath: bp.portraitPath,
        spriteKey: bp.spriteKey,
        hp: bp.baseStats.hp,
        maxHp: bp.baseStats.hp,
        sustenance: 100,
        maxSustenance: 100,
        stamina: 100,
        maxStamina: 100,
      };
    });

    this.grid = this.buildMap();
    this.recomputeVisibility();
  }

  private zoneForRow(y: number): ZoneId {
    if (y >= 13) return 1;
    if (y >= 6) return 2;
    return 3;
  }

  private buildMap(): MapTile[][] {
    const rows: MapTile[][] = [];
    for (let y = 0; y < MAP_ROWS; y++) {
      const row: MapTile[] = [];
      const zone = this.zoneForRow(y);
      for (let x = 0; x < MAP_COLS; x++) {
        let terrain: TerrainType = 'forest';
        let prop: MapTile['prop'] = undefined;

        const hash = (x * 73 + y * 139 + x * y * 17) % 100;

        if (y === 19) {
          if (x === 7) {
            terrain = 'gate';
          } else {
            terrain = 'wall';
            if (x === 6 || x === 8) prop = 'lantern';
          }
        } else if (y === 1 && x === 7) {
          terrain = 'crater';
          prop = 'crystal';
        } else if ((y === 13 && x === 7) || (y === 6 && x === 7)) {
          terrain = 'waystation';
          prop = 'bonfire';
        } else if (y === 17 && x === 7) {
          // Guaranteed clean north first step & salvage cache right beside path
          terrain = 'forest';
        } else if (y === 16 && x === 7) {
          terrain = 'salvage';
          prop = 'crate';
        } else if (y === 18 && x === 7) {
          terrain = 'trail';
        } else if (y === 15 && (x === 5 || x === 6 || x === 7 || x === 8 || x === 9)) {
          terrain = x === 7 ? 'trail' : 'river';
        } else if (y === 10 && x >= 3 && x <= 11) {
          terrain = x === 7 ? 'mud' : 'river';
        } else {
          if (zone === 1) {
            if (hash < 12) terrain = 'mud';
            else if (hash < 22) terrain = 'roots';
            else if (hash < 30 && x !== 7) {
              terrain = 'salvage';
              prop = 'crate';
            } else {
              terrain = 'forest';
              if (hash > 80 && !(x === 7 && y >= 16)) prop = 'tree_mossy';
              else if (hash > 66 && !(x === 7 && y >= 16)) prop = 'bush';
            }
          } else if (zone === 2) {
            if (hash < 28) terrain = 'mud';
            else if (hash < 52) {
              terrain = 'spore';
              if (hash % 3 === 0) prop = 'mushroom';
            } else if (hash < 62) terrain = 'roots';
            else {
              terrain = 'forest';
              if (hash > 82) prop = 'tree_autumn';
              else if (hash > 72) prop = 'rock';
            }
          } else {
            if (hash < 45) {
              terrain = 'spore';
              if (hash % 2 === 0) prop = 'crystal';
            } else if (hash < 65) terrain = 'mud';
            else {
              terrain = 'forest';
              if (hash > 80) prop = 'tree_dead';
              else if (hash > 68) prop = 'rock';
            }
          }
        }

        row.push({
          x,
          y,
          zone,
          terrain,
          passes: terrain === 'trail' ? 2 : 0,
          explored: y >= 18 && Math.abs(x - 7) <= 2,
          visible: false,
          prop,
        });
      }
      rows.push(row);
    }
    return rows;
  }

  public getCurrentZone(): ZoneId {
    return this.zoneForRow(this.partyY);
  }

  public getZoneTitle(zone: ZoneId = this.getCurrentZone()): string {
    if (zone === 1) return 'Zone 1: The Mossy Fringe';
    if (zone === 2) return 'Zone 2: The Spore Mire';
    return 'Zone 3: The Ash Scar';
  }

  public getPartyClasses(): SpecialistId[] {
    return this.party.map((c) => c.id);
  }

  public getSightRadius(): number {
    return this.getPartyClasses().includes('scout') ? 3 : 2;
  }

  public recomputeVisibility(): void {
    const r = this.getSightRadius();
    for (let y = 0; y < MAP_ROWS; y++) {
      for (let x = 0; x < MAP_COLS; x++) {
        const dist = Math.abs(x - this.partyX) + Math.abs(y - this.partyY);
        const vis = dist <= r;
        this.grid[y][x].visible = vis;
        if (vis) this.grid[y][x].explored = true;
      }
    }
  }

  public getStepCostAt(x: number, y: number): StepCostResult | null {
    if (x < 0 || x >= MAP_COLS || y < 0 || y >= MAP_ROWS) return null;
    const tile = this.grid[y][x];
    return computeStepCost(tile.terrain, this.transport, this.getPartyClasses());
  }

  public isAdjacent(x: number, y: number): boolean {
    return Math.abs(x - this.partyX) + Math.abs(y - this.partyY) === 1;
  }

  public moveTo(x: number, y: number): boolean {
    if (this.isModalOpen || !this.isAdjacent(x, y)) return false;
    const tile = this.grid[y][x];
    const cost = computeStepCost(tile.terrain, this.transport, this.getPartyClasses());

    if (!cost.allowed) {
      this.statusMessage = `${cost.reason ?? 'Blocked'} — switch Transport [T] or choose another route.`;
      EventBus.emit('state:changed', undefined);
      return false;
    }

    this.partyX = x;
    this.partyY = y;
    this.stepsTaken += 1;

    for (const member of this.party) {
      member.stamina = Math.max(0, member.stamina - cost.stamCost);
      member.sustenance = Math.max(0, member.sustenance - cost.sustCost);
    }

    if (cost.wheelDelta < 0) {
      this.wheelIntegrity = Math.max(0, this.wheelIntegrity + cost.wheelDelta);
    }
    if (cost.calmDelta < 0) {
      this.muleCalmness = Math.max(0, this.muleCalmness + cost.calmDelta);
    }

    if (tile.terrain === 'forest') {
      tile.passes += 1;
      if (tile.passes >= 2) {
        tile.terrain = 'trail';
        tile.prop = undefined;
      }
    }

    if (tile.terrain === 'salvage') {
      this.silver += 12;
      tile.terrain = 'trail';
      tile.prop = undefined;
      this.statusMessage = 'Salvaged old battlefield cache (+12 Silver)!';
    } else if (tile.terrain === 'gate') {
      this.statusMessage = 'Ashenford Gate — safe perimeter outside the village.';
    } else {
      this.statusMessage = `Marched to (${x}, ${y}) — ${cost.badgeText}`;
    }

    this.recomputeVisibility();
    EventBus.emit('state:changed', undefined);
    return true;
  }

  public moveBy(dx: number, dy: number): boolean {
    return this.moveTo(this.partyX + dx, this.partyY + dy);
  }

  public cycleTransport(): void {
    const order: TransportTier[] = ['backpack', 'mule', 'cart'];
    const next = order[(order.indexOf(this.transport) + 1) % order.length];
    this.transport = next;
    const label = next === 'backpack' ? 'Backpack (4x2)' : next === 'mule' ? 'Pack Mule (5x3)' : 'Expedition Cart (6x4)';
    this.statusMessage = `Visual Proof Transport switched to ${label}.`;
    EventBus.emit('state:changed', undefined);
  }

  public setModalOpen(open: boolean): void {
    if (this.isModalOpen === open) return;
    this.isModalOpen = open;
    EventBus.emit('state:changed', undefined);
  }
}
