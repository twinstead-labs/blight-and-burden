import {
  SPECIALISTS,
  STARTER_PARTY_IDS,
  type PositionTag,
  type SpecialistId,
} from '../data/specialists.ts';
import {
  computeStepCost,
  type StepCostResult,
  type TransportTier,
} from '../data/terrain.ts';
import { EventBus, type ToastPayload } from './EventBus.ts';
import {
  GATE_X,
  GATE_Y,
  generateWorldMap,
  MAP_COLS,
  MAP_ROWS,
  START_X,
  START_Y,
  zoneForRow,
  type MapTile,
  type ZoneId,
} from './MapGen.ts';

export { MAP_COLS, MAP_ROWS, GATE_X, GATE_Y, START_X, START_Y, type MapTile, type ZoneId };

export interface CrewMember {
  id: SpecialistId;
  name: string;
  title: string;
  tag: PositionTag;
  portraitPath: string;
  spriteKey: string;
  level: number;
  hp: number;
  maxHp: number;
  sustenance: number;
  maxSustenance: number;
  stamina: number;
  maxStamina: number;
}

export interface AtomicStepOutcome {
  moved: boolean;
  blockedReason?: string;
  convertedToTrail: boolean;
  interrupted: boolean;
  interruptReason?: string;
  toast?: ToastPayload;
}

export class WorldProofState {
  public readonly grid: MapTile[][];
  public partyX = START_X;
  public partyY = START_Y;
  public day = 1;
  public silver = 15;
  public provisions = 4;
  public blightCreep = 0;
  public transport: TransportTier = 'backpack';
  public wheelIntegrity = 100;
  public muleCalmness = 100;
  public stepsTaken = 0;
  public muted = false;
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
        level: 1,
        hp: bp.baseStats.hp,
        maxHp: bp.baseStats.hp,
        sustenance: 100,
        maxSustenance: 100,
        stamina: 100,
        maxStamina: 100,
      };
    });

    this.grid = generateWorldMap();
    this.recomputeVisibility();
  }

  public getCurrentZone(): ZoneId {
    return zoneForRow(this.partyY);
  }

  public getZoneShortTitle(zone: ZoneId = this.getCurrentZone()): string {
    if (zone === 1) return 'Zone 1 · Mossy Fringe';
    if (zone === 2) return 'Zone 2 · Spore Mire';
    return 'Zone 3 · Ash Scar';
  }

  public getDistanceToGate(): number {
    return Math.abs(this.partyX - GATE_X) + Math.abs(this.partyY - GATE_Y);
  }

  public getPartyClasses(): SpecialistId[] {
    return this.party.map((c) => c.id);
  }

  public getSightRadius(): number {
    return this.getPartyClasses().includes('scout') ? 3 : 2;
  }

  public recomputeVisibility(): MapTile[] {
    const newlyRevealed: MapTile[] = [];
    const r = this.getSightRadius();
    for (let y = 0; y < MAP_ROWS; y++) {
      for (let x = 0; x < MAP_COLS; x++) {
        const dist = Math.abs(x - this.partyX) + Math.abs(y - this.partyY);
        const vis = dist <= r;
        const tile = this.grid[y][x];
        tile.visible = vis;
        if (vis && !tile.explored) {
          tile.explored = true;
          newlyRevealed.push(tile);
        }
      }
    }
    return newlyRevealed;
  }

  public getStepCostAt(x: number, y: number): StepCostResult | null {
    if (x < 0 || x >= MAP_COLS || y < 0 || y >= MAP_ROWS) return null;
    const tile = this.grid[y][x];
    return computeStepCost(tile.terrain, this.transport, this.getPartyClasses());
  }

  public isAdjacent(x: number, y: number): boolean {
    return Math.abs(x - this.partyX) + Math.abs(y - this.partyY) === 1;
  }

  public canEnter(x: number, y: number): StepCostResult {
    if (!this.isAdjacent(x, y)) {
      return {
        allowed: false,
        reason: 'Not adjacent',
        stamCost: 0,
        sustCost: 0,
        wheelDelta: 0,
        calmDelta: 0,
        blightChance: 0,
        badgeText: 'Not adjacent',
        isDanger: false,
      };
    }
    return computeStepCost(this.grid[y][x].terrain, this.transport, this.getPartyClasses());
  }

  public applyAtomicStep(x: number, y: number): AtomicStepOutcome {
    if (this.isModalOpen || !this.isAdjacent(x, y)) {
      return { moved: false, blockedReason: 'Not adjacent', convertedToTrail: false, interrupted: true };
    }
    const tile = this.grid[y][x];
    const cost = computeStepCost(tile.terrain, this.transport, this.getPartyClasses());

    if (!cost.allowed) {
      const reason = cost.reason ?? 'Blocked';
      const toast: ToastPayload = { text: `${reason} — reroute or switch Transport [T]`, tone: 'blight' };
      EventBus.emit('toast:show', toast);
      EventBus.emit('state:changed', undefined);
      return { moved: false, blockedReason: reason, convertedToTrail: false, interrupted: true, interruptReason: reason, toast };
    }

    this.partyX = x;
    this.partyY = y;
    this.stepsTaken += 1;

    let anyExhaustedOrStarving = false;
    for (const member of this.party) {
      member.stamina = Math.max(0, member.stamina - cost.stamCost);
      member.sustenance = Math.max(0, member.sustenance - cost.sustCost);
      if (member.stamina === 0 || member.sustenance === 0) {
        anyExhaustedOrStarving = true;
      }
    }

    if (cost.wheelDelta < 0) {
      this.wheelIntegrity = Math.max(0, this.wheelIntegrity + cost.wheelDelta);
    }
    if (cost.calmDelta < 0) {
      this.muleCalmness = Math.max(0, this.muleCalmness + cost.calmDelta);
    }

    let convertedToTrail = false;
    if (tile.terrain === 'forest') {
      tile.passes += 1;
      if (tile.passes >= 2) {
        tile.terrain = 'trail';
        tile.prop = undefined;
        convertedToTrail = true;
      }
    }

    let interrupted = false;
    let interruptReason: string | undefined;
    let toast: ToastPayload | undefined;

    if (tile.terrain === 'salvage') {
      this.silver += 12;
      tile.terrain = 'trail';
      tile.prop = undefined;
      convertedToTrail = true;
      interrupted = true;
      interruptReason = 'War Salvage discovered (+12 Silver)!';
      toast = { text: interruptReason, tone: 'amber' };
    } else if (tile.terrain === 'waystation') {
      interrupted = true;
      interruptReason = 'Reached Waystation sanctuary (0% Ambush).';
      toast = { text: interruptReason, tone: 'amber' };
    } else if (tile.terrain === 'gate') {
      interrupted = true;
      interruptReason = 'Arrived at Ashenford Gate.';
      toast = { text: interruptReason, tone: 'info' };
    } else if (convertedToTrail) {
      toast = { text: 'Forest path trodden into permanent Worn Trail.', tone: 'info' };
    }

    const revealed = this.recomputeVisibility();
    const discoveredLandmark = revealed.find(
      (t) => t.terrain === 'salvage' || t.terrain === 'waystation' || t.terrain === 'crater'
    );
    if (!interrupted && discoveredLandmark) {
      interrupted = true;
      interruptReason =
        discoveredLandmark.terrain === 'salvage'
          ? 'Scouted nearby War Salvage cache!'
          : discoveredLandmark.terrain === 'waystation'
            ? 'Waystation spotted ahead!'
            : 'The Ash Scar Crater looms ahead!';
      toast = { text: interruptReason, tone: 'amber' };
    }

    if (anyExhaustedOrStarving) {
      interrupted = true;
      interruptReason = 'Crew stamina or sustenance depleted!';
      toast = { text: interruptReason, tone: 'blight' };
    }

    if (toast) EventBus.emit('toast:show', toast);
    EventBus.emit('state:changed', undefined);

    return { moved: true, convertedToTrail, interrupted, interruptReason, toast };
  }

  public moveTo(x: number, y: number): boolean {
    return this.applyAtomicStep(x, y).moved;
  }

  public moveBy(dx: number, dy: number): boolean {
    return this.applyAtomicStep(this.partyX + dx, this.partyY + dy).moved;
  }

  public cycleTransport(): void {
    const order: TransportTier[] = ['backpack', 'mule', 'cart'];
    const next = order[(order.indexOf(this.transport) + 1) % order.length];
    this.transport = next;
    const label = next === 'backpack' ? 'Backpack (4x2)' : next === 'mule' ? 'Pack Mule (5x3)' : 'Expedition Cart (6x4)';
    EventBus.emit('toast:show', { text: `Transport switched to ${label}`, tone: 'amber' });
    EventBus.emit('state:changed', undefined);
  }

  public toggleMute(): void {
    this.muted = !this.muted;
    EventBus.emit('audio:mute-changed', this.muted);
    EventBus.emit('toast:show', { text: this.muted ? 'Audio muted [V]' : 'Audio unmuted [V]', tone: 'info' });
    EventBus.emit('state:changed', undefined);
  }

  public setModalOpen(open: boolean): void {
    if (this.isModalOpen === open) return;
    this.isModalOpen = open;
    EventBus.emit('state:changed', undefined);
  }
}
