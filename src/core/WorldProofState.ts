import {
  SPECIALISTS,
  STARTER_PARTY_IDS,
  type PositionTag,
  type SpecialistId,
} from '../data/specialists.ts';
import {
  computeTerrainRates,
  COST_UNIT_PX,
  PIXELS_PER_METER,
  SPORE_ROLL_INTERVAL_PX,
  type TerrainType,
  type TransportTier,
} from '../data/terrain.ts';
import { EventBus, type ToastPayload } from './EventBus.ts';
import {
  GATE_POS,
  START_POS,
  VILLAGE_TOP_Y,
  WorldMap,
  zoneForWorldY,
  type ZoneId,
} from './WorldMap.ts';

export { GATE_POS, START_POS, VILLAGE_TOP_Y, WorldMap, zoneForWorldY, type ZoneId };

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

export interface MovementOutcome {
  moved: boolean;
  distancePx: number;
  terrain: TerrainType;
  toast?: ToastPayload;
  lootedSalvageId?: string;
}

function readPersistedMute(): boolean {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem('bb_muted') === '1';
    }
  } catch {
    // Ignore storage restriction
  }
  return false;
}

function writePersistedMute(muted: boolean): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem('bb_muted', muted ? '1' : '0');
    }
  } catch {
    // Ignore storage restriction
  }
}

export class WorldProofState {
  public readonly map: WorldMap;
  public partyX: number = START_POS.x;
  public partyY: number = START_POS.y;
  public day = 1;
  public silver = 15;
  public provisions = 4;
  public blightCreep = 0;
  public transport: TransportTier = 'backpack';
  public wheelIntegrity = 100;
  public muleCalmness = 100;
  public totalDistancePx = 0;
  public muted = readPersistedMute();
  public isModalOpen = false;
  public readonly party: CrewMember[];

  private stamDebt = 0;
  private sustDebt = 0;
  private wheelDebt = 0;
  private sporeDistanceAccum = 0;
  private visitedWaystations = new Set<string>();
  private lastHudBroadcastDist = 0;

  constructor(seed = 18042026) {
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

    this.map = new WorldMap(seed);
  }

  public isInsideAshenford(_x: number = this.partyX, y: number = this.partyY): boolean {
    return y > VILLAGE_TOP_Y;
  }

  public getCurrentZone(): ZoneId {
    return zoneForWorldY(this.partyY);
  }

  public getLocationPillText(): string {
    if (this.isInsideAshenford()) {
      return 'Ashenford Village';
    }
    const z = this.getCurrentZone();
    if (z === 1) return 'Zone 1 · Mossy Fringe';
    if (z === 2) return 'Zone 2 · Spore Mire';
    return 'Zone 3 · Ash Scar';
  }

  public getDistanceToGateMeters(): number {
    if (this.isInsideAshenford()) return 0;
    const px = Math.hypot(this.partyX - GATE_POS.x, this.partyY - GATE_POS.y);
    return Math.round(px / PIXELS_PER_METER);
  }

  public getPartyClasses(): SpecialistId[] {
    return this.party.map((c) => c.id);
  }

  public getSightRadiusPx(): number {
    return this.getPartyClasses().includes('scout') ? 320 : 240;
  }

  public advanceMovement(newX: number, newY: number): MovementOutcome {
    const dx = newX - this.partyX;
    const dy = newY - this.partyY;
    const dist = Math.hypot(dx, dy);
    if (dist <= 0.001) {
      return { moved: false, distancePx: 0, terrain: this.map.terrainAt(this.partyX, this.partyY) };
    }

    const wasInVillage = this.isInsideAshenford(this.partyX, this.partyY);
    this.partyX = newX;
    this.partyY = newY;
    this.totalDistancePx += dist;

    const terrain = this.map.terrainAt(newX, newY);
    let toast: ToastPayload | undefined;
    let lootedSalvageId: string | undefined;

    // Strict Ashenford Village safe zone: zero stamina/sustenance/wheel/spore drain
    if (!this.isInsideAshenford(newX, newY) && terrain !== 'gate' && terrain !== 'waystation') {
      const rate = computeTerrainRates(terrain, this.transport, this.getPartyClasses());
      this.stamDebt += (rate.stamPer640Px * dist) / COST_UNIT_PX;
      this.sustDebt += (rate.sustPer640Px * dist) / COST_UNIT_PX;
      if (rate.wheelPer640Px < 0) {
        this.wheelDebt += (Math.abs(rate.wheelPer640Px) * dist) / COST_UNIT_PX;
      }

      if (this.stamDebt >= 1) {
        const drop = Math.floor(this.stamDebt);
        this.stamDebt -= drop;
        for (const m of this.party) m.stamina = Math.max(0, m.stamina - drop);
      }
      if (this.sustDebt >= 1) {
        const drop = Math.floor(this.sustDebt);
        this.sustDebt -= drop;
        for (const m of this.party) m.sustenance = Math.max(0, m.sustenance - drop);
      }
      if (this.wheelDebt >= 1) {
        const drop = Math.floor(this.wheelDebt);
        this.wheelDebt -= drop;
        this.wheelIntegrity = Math.max(0, this.wheelIntegrity - drop);
      }

      if (terrain === 'spore') {
        this.sporeDistanceAccum += dist;
        if (this.sporeDistanceAccum >= SPORE_ROLL_INTERVAL_PX) {
          this.sporeDistanceAccum -= SPORE_ROLL_INTERVAL_PX;
          if (rate.calmPer320Px < 0) {
            this.muleCalmness = Math.max(0, this.muleCalmness + rate.calmPer320Px);
          }
        }
      }
    }

    if (wasInVillage !== this.isInsideAshenford(newX, newY)) {
      toast = {
        text: this.isInsideAshenford(newX, newY) ? 'Entered Ashenford Village (Safe Zone).' : 'Marched north past Ashenford Gate.',
        tone: 'info',
      };
    }

    // One-time War Salvage proximity pickup
    for (const cache of this.map.salvageCaches) {
      if (!cache.looted && Math.hypot(newX - cache.x, newY - cache.y) <= 34) {
        cache.looted = true;
        this.silver += 12;
        lootedSalvageId = cache.id;
        toast = { text: `${cache.label}: Recovered +12 Silver!`, tone: 'amber' };
        break;
      }
    }

    if (!toast && terrain === 'waystation') {
      const wsKey = newY > 1800 ? 'ws1' : 'ws2';
      if (!this.visitedWaystations.has(wsKey)) {
        this.visitedWaystations.add(wsKey);
        toast = { text: 'Reached Waystation sanctuary (0% Ambush).', tone: 'amber' };
      }
    }

    if (toast) EventBus.emit('toast:show', toast);

    // Avoid firing HUD state:changed on every 2px microstep unless metrics changed or every 16px
    if (toast || this.totalDistancePx - this.lastHudBroadcastDist >= 16 || wasInVillage !== this.isInsideAshenford(newX, newY)) {
      this.lastHudBroadcastDist = this.totalDistancePx;
      EventBus.emit('state:changed', undefined);
    }

    return { moved: true, distancePx: dist, terrain, toast, lootedSalvageId };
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
    writePersistedMute(this.muted);
    EventBus.emit('audio:mute-changed', this.muted);
    EventBus.emit('toast:show', { text: this.muted ? 'Sound: OFF [V]' : 'Sound: ON [V]', tone: 'info' });
    EventBus.emit('state:changed', undefined);
  }

  public setModalOpen(open: boolean): void {
    if (this.isModalOpen === open) return;
    this.isModalOpen = open;
    EventBus.emit('state:changed', undefined);
  }
}
