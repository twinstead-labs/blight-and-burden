import {
  SPECIALISTS,
  STARTER_PARTY_IDS,
  type PositionTag,
  type SpecialistId,
} from '../data/specialists.ts';
import {
  computeTerrainRates,
  COST_UNIT_M,
  SPORE_ROLL_INTERVAL_M,
  SPRINT_STAM_MULT,
  type TerrainType,
  type TransportTier,
} from '../data/terrain.ts';
import { EventBus, type ToastPayload } from './EventBus.ts';
import { TimeSystem } from './TimeSystem.ts';
import {
  ASHENFORD_BOUNDS,
  GATE_POS,
  START_POS,
  WorldMap,
  zoneForWorldZ,
  type GatekeeperFlags,
  type ZoneId,
} from './WorldMap.ts';

export { ASHENFORD_BOUNDS, GATE_POS, START_POS, WorldMap, zoneForWorldZ, type GatekeeperFlags, type ZoneId };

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
  distanceM: number;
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

function readPersistedGfxQuality(): 'high' | 'low' {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem('bb_gfx_quality') === 'low' ? 'low' : 'high';
    }
  } catch {
    // Ignore storage restriction
  }
  return 'high';
}

function writePersistedGfxQuality(q: 'high' | 'low'): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem('bb_gfx_quality', q);
    }
  } catch {
    // Ignore storage restriction
  }
}

export class WorldProofState {
  public readonly map: WorldMap;
  public readonly time = new TimeSystem();
  public partyX: number = START_POS.x;
  public partyZ: number = START_POS.z;
  public day = 1;
  public silver = 15;
  public provisions = 4;
  public valorPoints = 6;
  public readonly maxValorPoints = 6;
  public blightCreep = 0;
  public transport: TransportTier = 'backpack';
  public wheelIntegrity = 100;
  public muleCalmness = 100;
  public totalDistanceM = 0;
  public gatekeepersDefeated: GatekeeperFlags = { z1: false, z2: false };
  public muted = readPersistedMute();
  public gfxQuality: 'high' | 'low' = readPersistedGfxQuality();
  public isModalOpen = false;
  public readonly party: CrewMember[];

  private stamDebt = 0;
  private sustDebt = 0;
  private wheelDebt = 0;
  private sporeDistAccum = 0;
  private visitedWaystations = new Set<string>();
  private lastHudBroadcastDist = 0;

  constructor(seed = 20261206) {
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

  public isInsideAshenford(x: number = this.partyX, z: number = this.partyZ): boolean {
    return (
      x >= ASHENFORD_BOUNDS.minX &&
      x <= ASHENFORD_BOUNDS.maxX &&
      z >= ASHENFORD_BOUNDS.minZ &&
      z <= ASHENFORD_BOUNDS.maxZ
    );
  }

  public getCurrentZone(): ZoneId {
    return zoneForWorldZ(this.partyZ);
  }

  public getLocationPillText(): string {
    if (this.isInsideAshenford()) {
      return 'Ashenford Garrison-Town';
    }
    const z = this.getCurrentZone();
    if (z === 1) return 'Zone 1 · Mossy Fringe';
    if (z === 2) return 'Zone 2 · Spore Mire';
    return 'Zone 3 · Ash Scar';
  }

  public getDistanceToGateMeters(): number {
    if (this.isInsideAshenford()) return 0;
    return Math.round(Math.hypot(this.partyX - GATE_POS.x, this.partyZ - GATE_POS.z));
  }

  public getPartyClasses(): SpecialistId[] {
    return this.party.map((c) => c.id);
  }

  public getSightRadiusM(): number {
    const base = this.getPartyClasses().includes('scout') ? 52 : 42;
    return Math.round(base * this.time.getVisionMultiplier());
  }

  public canSprint(): boolean {
    return this.party.some((m) => m.stamina > 0);
  }

  public updateTime(dt: number, partyIsMoving = false): void {
    const paused = !partyIsMoving || this.isModalOpen || this.isInsideAshenford();
    const res = this.time.update(dt, paused);
    this.day = this.time.day;
    if (res.dayChanged || res.phaseChanged || res.minuteChanged) {
      EventBus.emit('state:changed', undefined);
    }
  }

  public cycleTimeDebug(): void {
    this.time.cycleDebugPhase();
    this.day = this.time.day;
    const label = `${this.time.getFormattedTime()} · ${this.time.getPhaseLabel()}`;
    EventBus.emit('toast:show', {
      text: `[Dev] Time jumped to Day ${this.day} · ${label}`,
      tone: this.time.isNight() ? 'blight' : 'amber',
    });
    EventBus.emit('state:changed', undefined);
  }

  public advanceMovement(newX: number, newZ: number, isSprinting = false): MovementOutcome {
    const dx = newX - this.partyX;
    const dz = newZ - this.partyZ;
    const dist = Math.hypot(dx, dz);
    if (dist <= 0.0005) {
      return { moved: false, distanceM: 0, terrain: this.map.terrainAt(this.partyX, this.partyZ) };
    }

    const wasInFort = this.isInsideAshenford(this.partyX, this.partyZ);
    this.partyX = newX;
    this.partyZ = newZ;
    this.totalDistanceM += dist;

    const terrain = this.map.terrainAt(newX, newZ);
    let toast: ToastPayload | undefined;
    let lootedSalvageId: string | undefined;

    if (!this.isInsideAshenford(newX, newZ) && terrain !== 'gate' && terrain !== 'waystation') {
      const rate = computeTerrainRates(terrain, this.transport, this.getPartyClasses());
      const stamSprintFactor = isSprinting ? SPRINT_STAM_MULT : 1.0;
      this.stamDebt += ((rate.stamPer20M * stamSprintFactor) * dist) / COST_UNIT_M;
      this.sustDebt += (rate.sustPer20M * dist) / COST_UNIT_M;
      if (rate.wheelPer20M < 0) {
        this.wheelDebt += (Math.abs(rate.wheelPer20M) * dist) / COST_UNIT_M;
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
        this.sporeDistAccum += dist;
        if (this.sporeDistAccum >= SPORE_ROLL_INTERVAL_M) {
          this.sporeDistAccum -= SPORE_ROLL_INTERVAL_M;
          if (rate.calmPer15M < 0) {
            this.muleCalmness = Math.max(0, this.muleCalmness + rate.calmPer15M);
          }
        }
      }
    }

    if (wasInFort !== this.isInsideAshenford(newX, newZ)) {
      toast = {
        text: this.isInsideAshenford(newX, newZ) ? 'Entered Ashenford Fortress (Safe Zone).' : 'Marched north past Ashenford Gate.',
        tone: 'info',
      };
    }

    for (const cache of this.map.salvageCaches) {
      if (!cache.looted && Math.hypot(newX - cache.x, newZ - cache.z) <= 2.6) {
        cache.looted = true;
        this.silver += 12;
        lootedSalvageId = cache.id;
        toast = { text: `${cache.label}: Recovered +12 Silver!`, tone: 'amber' };
        break;
      }
    }

    if (!toast) {
      for (const poi of this.map.pois) {
        if (!poi.discovered && Math.hypot(newX - poi.x, newZ - poi.z) <= 4.6) {
          poi.discovered = true;
          toast = { text: `${poi.name} — ${poi.loreText}`, tone: 'amber' };
          break;
        }
      }
    }

    if (!toast && terrain === 'waystation') {
      const wsKey = newZ > 450 ? 'ws1' : 'ws2';
      if (!this.visitedWaystations.has(wsKey)) {
        this.visitedWaystations.add(wsKey);
        toast = { text: 'Reached Waystation sanctuary (0% Ambush).', tone: 'amber' };
      }
    }

    if (toast) EventBus.emit('toast:show', toast);

    if (toast || this.totalDistanceM - this.lastHudBroadcastDist >= 0.8 || wasInFort !== this.isInsideAshenford(newX, newZ)) {
      this.lastHudBroadcastDist = this.totalDistanceM;
      EventBus.emit('state:changed', undefined);
    }

    return { moved: true, distanceM: dist, terrain, toast, lootedSalvageId };
  }

  public toggleGatekeepersDebug(): void {
    const next = !(this.gatekeepersDefeated.z1 && this.gatekeepersDefeated.z2);
    this.gatekeepersDefeated = { z1: next, z2: next };
    EventBus.emit('toast:show', {
      text: next ? '[Dev] Gatekeeper barricades OPENED across Z1/Z2/Z3' : '[Dev] Gatekeeper barricades LOCKED',
      tone: 'amber',
    });
    EventBus.emit('state:changed', undefined);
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

  public toggleGfxQuality(): void {
    this.gfxQuality = this.gfxQuality === 'high' ? 'low' : 'high';
    writePersistedGfxQuality(this.gfxQuality);
    EventBus.emit('gfx:changed', this.gfxQuality);
    EventBus.emit('toast:show', {
      text: this.gfxQuality === 'high' ? 'Graphics: High (2048px Shadows · Full Detail)' : 'Graphics: Low (512px Shadows · Laptop Saver)',
      tone: 'info',
    });
    EventBus.emit('state:changed', undefined);
  }

  public setModalOpen(open: boolean): void {
    if (this.isModalOpen === open) return;
    this.isModalOpen = open;
    EventBus.emit('state:changed', undefined);
  }
}
