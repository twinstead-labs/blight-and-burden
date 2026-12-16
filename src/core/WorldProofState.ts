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
import { applyCrewXpToState, getCrewCombatStats } from '../data/combatData.ts';
import type { CampBuffState, PendingCampRecovery } from './CampSystem.ts';
import type { CombatResult } from './CombatEngine.ts';
import { evaluateEpilogue, type EndingTierId, type EpilogueReport } from './EpilogueSystem.ts';
import { EventBus, type ToastPayload } from './EventBus.ts';
import { GridInventory } from './GridInventory.ts';
import { MonsterSpawner } from './MonsterSpawner.ts';
import { SPECIALIST_TO_RECRUIT_KEY, type RecruitId } from './RecruitmentSystem.ts';
import type { CampaignTelemetry, SavePayloadV1 } from './SaveManager.ts';
import { START_TIME_HOURS, TimeSystem } from './TimeSystem.ts';
import {
  DEFAULT_VILLAGE_LEVELS,
  getUnlockedTransportFromStables,
  getVillageStatBonuses,
  normalizeVillageLevels,
  type VillageLevels,
} from './VillageEconomy.ts';
import {
  ASHENFORD_BOUNDS,
  GATE_POS,
  START_POS,
  WAYSTATION_1_POS,
  WAYSTATION_2_POS,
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
  xp: number;
  hp: number;
  maxHp: number;
  sustenance: number;
  maxSustenance: number;
  stamina: number;
  maxStamina: number;
  blighted: boolean;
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

function readPersistedMasterVolume(): number {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem('blight_master_vol_v1');
      if (raw !== null) {
        const parsed = Number(raw);
        if (Number.isFinite(parsed)) return Math.max(0, Math.min(1, parsed));
      }
    }
  } catch {
    // Ignore storage restriction
  }
  return 1.0;
}

function writePersistedMasterVolume(vol: number): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem('blight_master_vol_v1', String(Math.max(0, Math.min(1, vol))));
    }
  } catch {
    // Ignore storage restriction
  }
}

export class WorldProofState {
  public readonly map: WorldMap;
  public readonly spawner: MonsterSpawner;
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
  public masterVolume = readPersistedMasterVolume();
  public gfxQuality: 'high' | 'low' = readPersistedGfxQuality();
  public isModalOpen = false;
  public isCutsceneActive = false;
  public isInventoryOpen = false;
  public isAudioSuspended = false;
  private cutsceneEscapeConsumedUntilMs = 0;
  public cameraYaw = 0;
  public villageLevels: VillageLevels = DEFAULT_VILLAGE_LEVELS();
  public unlockedTransportTier: TransportTier = 'backpack';
  public campBuff: CampBuffState | null = null;
  public pendingCampRecovery: PendingCampRecovery | null = null;
  public leadLinedPartitionInstalled = false;
  public leadLiningSchematicFound = false;
  public waterskinBuffDistRemainingM = 0;
  public finalBossDefeated = false;
  public carryingBlightCore = false;
  public campaignCompleted = false;
  public endingTier: EndingTierId | null = null;
  public campaignFailed = false;
  public isDefeatRecovery = false;
  public readonly party: CrewMember[];
  public readonly inventory: GridInventory;
  public readonly visitedWaystations = new Set<string>();
  public readonly discoveredHavens = new Set<string>(['ashenford']);
  public readonly lootedPois = new Set<string>();
  public readonly discoveredPois = new Set<string>();
  public readonly lootedSalvageIds = new Set<string>();
  public readonly clearedLairIds = new Set<string>();
  public readonly pursuitClearedIds = new Set<string>();
  public readonly recruitedIds = new Set<string>(['torin', 'rowan', 'bramwell', 'oona']);
  public readonly seenBarkIds = new Set<string>();
  public telemetry: CampaignTelemetry = {
    monstersSlain: 0,
    expeditionsFound: 0,
    fallenCrew: 0,
    dilemmasResolved: 0,
  };

  private stamDebtPerMember: number[] = [0, 0, 0, 0];
  private sustDebt = 0;
  private wheelDebt = 0;
  private sporeDistAccum = 0;
  private coreRadHourAccum = 0;
  private lastHudBroadcastDist = 0;

  constructor(seed = 20261206) {
    this.party = STARTER_PARTY_IDS.map((id) => {
      const bp = SPECIALISTS[id];
      const baseCombatHp = getCrewCombatStats(id, 1).maxHp;
      return {
        id,
        name: bp.primaryName,
        title: bp.title,
        tag: bp.tag,
        portraitPath: bp.portraitPath,
        spriteKey: bp.spriteKey,
        level: 1,
        xp: 0,
        hp: baseCombatHp,
        maxHp: baseCombatHp,
        sustenance: 100,
        maxSustenance: 100,
        stamina: 100,
        maxStamina: 100,
        blighted: false,
      };
    });

    this.inventory = new GridInventory(STARTER_PARTY_IDS, this.transport);
    this.inventory.populateStarterLoadout();
    this.provisions = this.inventory.getProvisionCount();
    this.map = new WorldMap(seed);
    this.spawner = new MonsterSpawner(this.map, seed + 17);
    this.spawner.spawnInitialPatrols(this.partyX, this.partyZ);
  }

  public isOverencumbered(): boolean {
    return this.inventory.getWeightSummary().isOverencumbered;
  }

  public syncInventoryChanges(): void {
    this.provisions = this.inventory.countItem('provisions');
    if (this.leadLinedPartitionInstalled && !this.inventory.leadPartitionRect) {
      this.inventory.leadPartitionRect = { x: 0, y: 0, w: 2, h: 2 };
    }
    EventBus.emit('inventory:changed', undefined);
    EventBus.emit('state:changed', undefined);
  }

  public activateWaterskinBuff(meters = 140): void {
    this.waterskinBuffDistRemainingM = Math.max(this.waterskinBuffDistRemainingM, meters);
  }

  public refillValorPointsIfLow(): boolean {
    if (this.valorPoints < this.maxValorPoints) {
      this.valorPoints = this.maxValorPoints;
      return true;
    }
    return false;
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

  public isRecruited(id: string): boolean {
    return this.recruitedIds.has(id);
  }

  public addRecruitedMember(recruitId: RecruitId, member: CrewMember): void {
    if (!this.party.some((m) => m.id === member.id)) {
      this.party.push(member);
      this.stamDebtPerMember.push(0);
    }
    this.recruitedIds.add(recruitId);
    this.recruitedIds.add(member.id);
    this.inventory.syncCrewContainers(this.party.map((m) => m.id));
    this.syncInventoryChanges();
    EventBus.emit('party:recruited', {
      recruitId,
      specialistId: member.id,
      name: member.name,
    });
    EventBus.emit('state:changed', undefined);
  }

  public getEffectiveCrewMaxHp(member: CrewMember): number {
    const baseMax = getCrewCombatStats(member.id, member.level).maxHp;
    const bonusMult = getVillageStatBonuses(this.villageLevels).maxHpMult;
    return Math.round(baseMax * bonusMult);
  }

  public getDailyBlightCreepRate(): number {
    if (this.campaignCompleted) return 0;
    return getVillageStatBonuses(this.villageLevels).dailyBlightCreep;
  }

  public getSightRadiusM(): number {
    const base = this.getPartyClasses().includes('scout') ? 52 : 42;
    const visionBonus =
      !this.time.isNight() && this.getCurrentZone() === 1
        ? getVillageStatBonuses(this.villageLevels).z1DayVisionBonusM
        : 0;
    return Math.round(base * this.time.getVisionMultiplier()) + visionBonus;
  }

  public canSprint(): boolean {
    return this.party.some((m) => m.stamina > 0);
  }

  public hasBlightCoreInInventory(): boolean {
    return this.inventory.countItem('blight_core') > 0;
  }

  public canTriggerCoreDelivery(): boolean {
    return (
      !this.isDefeatRecovery &&
      this.carryingBlightCore &&
      this.finalBossDefeated &&
      !this.campaignCompleted &&
      this.hasBlightCoreInInventory()
    );
  }

  public checkCampaignCreepLoss(): boolean {
    if (this.campaignCompleted || this.campaignFailed || this.blightCreep < 100) {
      return false;
    }
    this.campaignFailed = true;
    EventBus.emit('campaign:failed', undefined);
    return true;
  }

  public completeBlightCoreDelivery(): EpilogueReport {
    this.campaignCompleted = true;
    this.carryingBlightCore = false;
    this.campaignFailed = false;
    this.coreRadHourAccum = 0;
    this.inventory.removeAllByItemId('blight_core');
    const report = evaluateEpilogue(this);
    this.endingTier = report.tier;
    this.syncInventoryChanges();
    return report;
  }

  public advanceToDawn(): { day: number; creepDelta: number; blightCreep: number } {
    this.time.day += 1;
    this.day = this.time.day;
    this.time.timeHours = 6.0;
    const creepDelta = this.getDailyBlightCreepRate();
    this.blightCreep = Math.max(0, Math.min(100, Number((this.blightCreep + creepDelta).toFixed(1))));
    this.spawner.refillAtDawn(this.partyX, this.partyZ);
    EventBus.emit('state:changed', undefined);
    this.checkCampaignCreepLoss();
    return { day: this.day, creepDelta, blightCreep: this.blightCreep };
  }

  public applyBlightCoreRadiationHours(hours: number): { creepDelta: number; hpLossPerMember: number } {
    if (
      hours <= 0 ||
      !this.carryingBlightCore ||
      this.leadLinedPartitionInstalled ||
      this.isInsideAshenford()
    ) {
      return { creepDelta: 0, hpLossPerMember: 0 };
    }

    this.coreRadHourAccum += hours;
    if (this.coreRadHourAccum < 1) {
      return { creepDelta: 0, hpLossPerMember: 0 };
    }

    const wholeHours = Math.floor(this.coreRadHourAccum);
    this.coreRadHourAccum -= wholeHours;
    const creepDelta = wholeHours * 2;
    const hpLoss = wholeHours * 2;
    this.blightCreep = Math.max(0, Math.min(100, Number((this.blightCreep + creepDelta).toFixed(1))));
    for (const m of this.party) {
      if (m.hp > 0) {
        m.hp = Math.max(1, m.hp - hpLoss);
      }
    }
    return { creepDelta, hpLossPerMember: hpLoss };
  }

  public advanceByHours(hours: number): {
    daysCrossed: number;
    dawnsCrossed: number;
    creepDelta: number;
    newDay: number;
  } {
    const res = this.time.advanceHours(hours);
    this.day = this.time.day;

    let creepDelta = 0;
    if (res.dawnsCrossed > 0) {
      const rate = this.getDailyBlightCreepRate();
      creepDelta = Number((rate * res.dawnsCrossed).toFixed(1));
      this.blightCreep = Math.max(0, Math.min(100, Number((this.blightCreep + creepDelta).toFixed(1))));
      this.spawner.refillAtDawn(this.partyX, this.partyZ);
    }

    const rad = this.applyBlightCoreRadiationHours(hours);
    creepDelta = Number((creepDelta + rad.creepDelta).toFixed(1));

    if (this.time.isNight() && res.crossedNight) {
      this.spawner.spawnNightStalkers(this.partyX, this.partyZ);
    } else if (!this.time.isNight()) {
      this.spawner.clearNightStalkers();
    }

    EventBus.emit('state:changed', undefined);
    this.checkCampaignCreepLoss();
    return {
      daysCrossed: res.daysCrossed,
      dawnsCrossed: res.dawnsCrossed,
      creepDelta,
      newDay: this.day,
    };
  }

  public updateTime(dt: number, partyIsMoving = false): void {
    const paused = !partyIsMoving || this.isModalOpen || this.isInsideAshenford();
    const prevDay = this.time.day;
    const prevHour = this.time.timeHours;
    const res = this.time.update(dt, paused);
    this.day = this.time.day;
    const elapsedHours = (this.time.day - prevDay) * 24 + (this.time.timeHours - prevHour);
    const rad = this.applyBlightCoreRadiationHours(elapsedHours);
    if (res.dayChanged) {
      const creepRate = this.getDailyBlightCreepRate();
      if (creepRate > 0) {
        this.blightCreep = Math.max(0, Math.min(100, Number((this.blightCreep + creepRate).toFixed(1))));
        EventBus.emit('toast:show', {
          text: `Dawn of Day ${this.day} — Blight Creep rises (+${creepRate}% → ${this.blightCreep}%).`,
          tone: 'blight',
        });
      } else {
        EventBus.emit('toast:show', {
          text: `Dawn of Day ${this.day} — Ashenford stands secure.`,
          tone: 'amber',
        });
      }
    } else if (rad.creepDelta > 0) {
      EventBus.emit('toast:show', {
        text: `Unshielded Blight Core radiates: +${rad.creepDelta}% Creep · -${rad.hpLossPerMember} Crew HP`,
        tone: 'blight',
      });
    }
    if (res.crossedDawn) {
      this.spawner.refillAtDawn(this.partyX, this.partyZ);
    }
    if (res.crossedNight) {
      this.spawner.spawnNightStalkers(this.partyX, this.partyZ);
    }
    if (res.dayChanged || res.phaseChanged || res.minuteChanged || rad.creepDelta > 0) {
      EventBus.emit('state:changed', undefined);
    }
    this.checkCampaignCreepLoss();
  }

  public cycleTimeDebug(): void {
    const phase = this.time.cycleDebugPhase();
    this.day = this.time.day;
    if (this.time.isNight()) {
      this.spawner.spawnNightStalkers(this.partyX, this.partyZ);
    } else if (phase === 'morning') {
      this.spawner.refillAtDawn(this.partyX, this.partyZ);
    }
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
    if (
      this.isDefeatRecovery &&
      !this.isInsideAshenford(newX, newZ) &&
      Math.hypot(newX - GATE_POS.x, newZ - GATE_POS.z) > 22
    ) {
      this.isDefeatRecovery = false;
    }
    let toast: ToastPayload | undefined;
    let lootedSalvageId: string | undefined;

    if (!this.isInsideAshenford(newX, newZ) && terrain !== 'gate' && terrain !== 'waystation') {
      const rate = computeTerrainRates(terrain, this.transport, this.getPartyClasses());
      const stamSprintFactor = (isSprinting ? SPRINT_STAM_MULT : 1.0) * (this.isOverencumbered() ? 1.25 : 1.0);
      const baseStamDelta = ((rate.stamPer20M * stamSprintFactor) * dist) / COST_UNIT_M;
      const inAshScar = zoneForWorldZ(newZ) === 3;
      const ashHeatMult =
        inAshScar && this.villageLevels.apothecary < 2 && this.waterskinBuffDistRemainingM <= 0 ? 1.15 : 1.0;
      this.sustDebt += ((rate.sustPer20M * ashHeatMult) * dist) / COST_UNIT_M;
      if (this.waterskinBuffDistRemainingM > 0) {
        this.waterskinBuffDistRemainingM = Math.max(0, this.waterskinBuffDistRemainingM - dist);
      }
      if (rate.wheelPer20M < 0) {
        this.wheelDebt += (Math.abs(rate.wheelPer20M) * dist) / COST_UNIT_M;
      }

      for (let idx = 0; idx < this.party.length; idx++) {
        const m = this.party[idx];
        const personalMult = getCrewCombatStats(m.id, m.level).personalStamMult;
        this.stamDebtPerMember[idx] = (this.stamDebtPerMember[idx] ?? 0) + baseStamDelta * personalMult;
        if (this.stamDebtPerMember[idx] >= 1) {
          const drop = Math.floor(this.stamDebtPerMember[idx]);
          this.stamDebtPerMember[idx] -= drop;
          m.stamina = Math.max(0, m.stamina - drop);
        }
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

    let autoSaveReason: string | null = null;
    if (wasInFort !== this.isInsideAshenford(newX, newZ)) {
      const entered = this.isInsideAshenford(newX, newZ);
      const vpRestored = entered && this.refillValorPointsIfLow();
      toast = {
        text: entered
          ? vpRestored
            ? 'Entered Ashenford Fortress · Valor Points restored (6/6).'
            : 'Entered Ashenford Fortress (Safe Zone).'
          : 'Marched north past Ashenford Gate.',
        tone: vpRestored ? 'amber' : 'info',
      };
      autoSaveReason = entered ? 'Entered Ashenford' : 'Departed North Gate';
    }

    for (const cache of this.map.salvageCaches) {
      if (!cache.looted && Math.hypot(newX - cache.x, newZ - cache.z) <= 2.6) {
        cache.looted = true;
        this.lootedSalvageIds.add(cache.id);
        this.silver += 12;
        this.inventory.addItem('war_salvage', 1);
        this.inventory.addItem('field_bandage', 1);
        this.syncInventoryChanges();
        lootedSalvageId = cache.id;
        toast = { text: `${cache.label}: +12 Silver, War Salvage & Field Bandage!`, tone: 'amber' };
        autoSaveReason = 'Looted Salvage';
        break;
      }
    }

    if (!toast) {
      for (const poi of this.map.pois) {
        if (!poi.discovered && Math.hypot(newX - poi.x, newZ - poi.z) <= 4.6) {
          poi.discovered = true;
          this.discoveredPois.add(poi.id);
          this.telemetry.expeditionsFound += 1;
          toast = { text: `${poi.name} — ${poi.loreText} (Press [Space] to scavenge)`, tone: 'amber' };
          autoSaveReason = 'POI Discovered';
          break;
        }
      }
    }

    if (Math.hypot(newX - WAYSTATION_1_POS.x, newZ - WAYSTATION_1_POS.z) <= 30 && !this.discoveredHavens.has('waystation_1')) {
      this.discoveredHavens.add('waystation_1');
      if (!toast) {
        toast = {
          text: 'Discovered Haven: Waystation 1 (Mossy Fringe) — Fast-Travel unlocked on [M] Map!',
          tone: 'amber',
        };
      }
      autoSaveReason = 'Haven Discovered';
    } else if (Math.hypot(newX - WAYSTATION_2_POS.x, newZ - WAYSTATION_2_POS.z) <= 30 && !this.discoveredHavens.has('waystation_2')) {
      this.discoveredHavens.add('waystation_2');
      if (!toast) {
        toast = {
          text: 'Discovered Haven: Waystation 2 (Spore Mire) — Fast-Travel unlocked on [M] Map!',
          tone: 'amber',
        };
      }
      autoSaveReason = 'Haven Discovered';
    }

    if (terrain === 'waystation') {
      const wsKey = newZ > 450 ? 'ws1' : 'ws2';
      this.discoveredHavens.add(newZ > 450 ? 'waystation_1' : 'waystation_2');
      const firstVisit = !this.visitedWaystations.has(wsKey);
      const vpRestored = this.refillValorPointsIfLow();
      if (firstVisit) {
        this.visitedWaystations.add(wsKey);
        for (const m of this.party) {
          m.stamina = Math.min(m.maxStamina, m.stamina + 25);
        }
        toast = {
          text: vpRestored
            ? 'Reached Waystation sanctuary (0% Ambush · +25 Stam · Valor Points restored 6/6).'
            : 'Reached Waystation sanctuary (0% Ambush · +25 Stam).',
          tone: 'amber',
        };
        autoSaveReason = 'Waystation Sanctuary';
      } else if (vpRestored && !toast) {
        toast = { text: 'Valor Points restored (6/6)', tone: 'amber' };
      }
    }

    if (toast) EventBus.emit('toast:show', toast);

    if (toast || this.totalDistanceM - this.lastHudBroadcastDist >= 0.8 || wasInFort !== this.isInsideAshenford(newX, newZ)) {
      this.lastHudBroadcastDist = this.totalDistanceM;
      EventBus.emit('state:changed', undefined);
    }
    if (autoSaveReason) {
      EventBus.emit('save:request', autoSaveReason);
    }

    return { moved: true, distanceM: dist, terrain, toast, lootedSalvageId };
  }

  public lootNearbyPoiOrSalvage(x = this.partyX, z = this.partyZ): boolean {
    for (const cache of this.map.salvageCaches) {
      if (!cache.looted && Math.hypot(x - cache.x, z - cache.z) <= 5.5) {
        cache.looted = true;
        this.lootedSalvageIds.add(cache.id);
        this.silver += 12;
        const r1 = this.inventory.addItem('war_salvage', 1);
        const r2 = this.inventory.addItem('field_bandage', 1);
        const ovSuffix = r1.overflowed + r2.overflowed > 0 ? ' (Placed in Overflow)' : '';
        this.syncInventoryChanges();
        EventBus.emit('toast:show', { text: `${cache.label}: +12s, War Salvage & Bandage${ovSuffix}`, tone: 'amber' });
        EventBus.emit('save:request', 'Looted Cache');
        return true;
      }
    }

    for (const poi of this.map.pois) {
      if (Math.hypot(x - poi.x, z - poi.z) <= 8.5) {
        poi.discovered = true;
        this.discoveredPois.add(poi.id);
        if (poi.looted || this.lootedPois.has(poi.id)) {
          EventBus.emit('toast:show', { text: `${poi.name} already scavenged clean.`, tone: 'info' });
          return false;
        }
        poi.looted = true;
        this.lootedPois.add(poi.id);

        let lootDesc = '';
        let totalOverflow = 0;
        if (poi.id === 'poi_watchtower') {
          this.silver += 14;
          totalOverflow += this.inventory.addItem('provisions', 2).overflowed;
          totalOverflow += this.inventory.addItem('war_salvage', 1).overflowed;
          lootDesc = '+14s, 2× Provisions, War Salvage';
        } else if (poi.id === 'poi_convoy') {
          this.silver += 18;
          totalOverflow += this.inventory.addItem('provisions', 2).overflowed;
          totalOverflow += this.inventory.addItem('broken_relic', 1).overflowed;
          lootDesc = '+18s, 2× Provisions, Ashen Censer';
        } else if (poi.id === 'poi_outpost') {
          this.silver += 16;
          totalOverflow += this.inventory.addItem('wild_herbs', 2).overflowed;
          totalOverflow += this.inventory.addItem('blight_antidote', 1).overflowed;
          totalOverflow += this.inventory.addItem('field_bandage', 1).overflowed;
          const gotSchematic = !this.leadLiningSchematicFound;
          this.leadLiningSchematicFound = true;
          lootDesc = gotSchematic
            ? '+16s, 2× Bitterleaf, Antidote, Bandage, Lead-Lining Schematic (Halves Partition Cost!)'
            : '+16s, 2× Bitterleaf, Antidote, Bandage';
        } else {
          this.silver += 20;
          totalOverflow += this.inventory.addItem('war_salvage', 2).overflowed;
          totalOverflow += this.inventory.addItem('repair_kit', 1).overflowed;
          lootDesc = '+20s, 2× War Salvage, Cartwright Kit';
        }

        const poiXp = poi.zone === 3 ? 40 : poi.zone === 2 ? 32 : 25;
        for (const m of this.party) {
          applyCrewXpToState(m, m.hp > 0 ? poiXp : Math.round(poiXp * 0.5));
        }

        const ovNote = totalOverflow > 0 ? ' (Overflow!)' : '';
        this.syncInventoryChanges();
        EventBus.emit('toast:show', { text: `Scavenged ${poi.name}: ${lootDesc}, +${poiXp} XP${ovNote}`, tone: 'amber' });
        EventBus.emit('save:request', `Looted ${poi.name}`);
        return true;
      }
    }

    const nearWs =
      Math.hypot(x - WAYSTATION_1_POS.x, z - WAYSTATION_1_POS.z) <= 9.5 ||
      Math.hypot(x - WAYSTATION_2_POS.x, z - WAYSTATION_2_POS.z) <= 9.5;
    if (nearWs) {
      for (const m of this.party) {
        m.stamina = Math.min(m.maxStamina, m.stamina + 35);
      }
      const vpRestored = this.refillValorPointsIfLow();
      EventBus.emit('toast:show', {
        text: vpRestored
          ? 'Caught breath by Waystation brazier (+35 Stamina · Valor Points restored 6/6).'
          : 'Caught breath by the Waystation brazier (+35 Stamina).',
        tone: 'amber',
      });
      EventBus.emit('state:changed', undefined);
      EventBus.emit('save:request', 'Waystation Rest');
      return true;
    }

    if (this.isInsideAshenford(x, z)) {
      EventBus.emit('toast:show', { text: 'Town facilities & Upgrade Forge unlock in Gate 3.3 — press [I] for Grid Pack', tone: 'info' });
      return false;
    }

    EventBus.emit('toast:show', { text: 'Nothing nearby to scavenge — approach a POI or Salvage Cache', tone: 'info' });
    return false;
  }

  public toggleGatekeepersDebug(): void {
    const next = !(this.gatekeepersDefeated.z1 && this.gatekeepersDefeated.z2);
    this.gatekeepersDefeated = { z1: next, z2: next };
    EventBus.emit('toast:show', {
      text: next ? '[Dev] Gatekeeper barricades OPENED across Z1/Z2/Z3' : '[Dev] Gatekeeper barricades LOCKED',
      tone: 'amber',
    });
    EventBus.emit('state:changed', undefined);
    EventBus.emit('save:request', 'Gatekeeper Toggle');
  }

  public cycleTransport(devOverride = false): void {
    const fullOrder: TransportTier[] = ['backpack', 'mule', 'cart'];
    const unlockedOrder: TransportTier[] =
      this.unlockedTransportTier === 'cart'
        ? fullOrder
        : this.unlockedTransportTier === 'mule'
          ? ['backpack', 'mule']
          : ['backpack'];
    const pool = devOverride ? fullOrder : unlockedOrder;

    if (!devOverride && pool.length <= 1) {
      EventBus.emit('toast:show', {
        text: 'Rebuild Stables in Ashenford to unlock Pack Mule & Expedition Cart ([Shift+T] QA preview).',
        tone: 'info',
      });
      return;
    }

    const curIdx = pool.indexOf(this.transport);
    const next = pool[(curIdx >= 0 ? curIdx + 1 : 0) % pool.length];
    this.transport = next;
    const { movedToOverflow } = this.inventory.setTransportTier(next);
    const label = next === 'backpack' ? 'Backpack (4x2)' : next === 'mule' ? 'Pack Mule (5x3)' : 'Expedition Cart (6x4)';
    const ovText = movedToOverflow > 0 ? ` · ${movedToOverflow} item(s) moved to Overflow` : '';
    const prefix = devOverride ? '[Dev] ' : '';
    EventBus.emit('toast:show', { text: `${prefix}Transport switched to ${label}${ovText}`, tone: 'amber' });
    this.syncInventoryChanges();
  }

  public buildSavePayload(fogRevealed: string): SavePayloadV1 {
    const spawnerData = this.spawner.serialize();
    return {
      version: 1,
      savedAt: new Date().toISOString(),
      partyX: this.partyX,
      partyZ: this.partyZ,
      cameraYaw: this.cameraYaw,
      inAshenford: this.isInsideAshenford(),
      fogRevealed,
      day: this.day,
      timeOfDayMinutes: Math.round(this.time.timeHours * 60),
      blightCreep: this.blightCreep,
      silver: this.silver,
      valorPoints: this.valorPoints,
      transportTier: this.transport,
      wheelIntegrity: this.wheelIntegrity,
      muleCalmness: this.muleCalmness,
      party: this.party.map((m) => ({
        id: m.id,
        name: m.name,
        level: m.level,
        xp: m.xp,
        hp: m.hp,
        maxHp: m.maxHp,
        stamina: m.stamina,
        maxStamina: m.maxStamina,
        sustenance: m.sustenance,
        maxSustenance: m.maxSustenance,
        blighted: m.blighted,
      })),
      inventory: this.inventory.serialize(),
      lootedPois: [...this.lootedPois],
      discoveredPois: [...this.discoveredPois],
      lootedSalvageIds: [...this.lootedSalvageIds],
      visitedWaystations: [...this.visitedWaystations],
      discoveredHavens: [...this.discoveredHavens],
      gatekeepersDefeated: { ...this.gatekeepersDefeated },
      telemetry: { ...this.telemetry },
      activePatrols: spawnerData.activePatrols,
      defeatedPatrolIds: spawnerData.defeatedSlotKeys,
      clearedLairIds: [...this.clearedLairIds],
      recruitedIds: [...this.recruitedIds],
      villageLevels: { ...this.villageLevels },
      unlockedTransportTier: this.unlockedTransportTier,
      campBuff: this.campBuff ? { ...this.campBuff } : null,
      leadLinedPartitionInstalled: this.leadLinedPartitionInstalled,
      leadLiningSchematicFound: this.leadLiningSchematicFound,
      waterskinBuffDistRemainingM: this.waterskinBuffDistRemainingM,
      finalBossDefeated: this.finalBossDefeated,
      carryingBlightCore: this.carryingBlightCore,
      pursuitClearedIds: [...this.pursuitClearedIds],
      campaignCompleted: this.campaignCompleted,
      endingTier: this.endingTier,
      seenBarkIds: [...this.seenBarkIds],
    };
  }

  public applySavedState(save: SavePayloadV1): void {
    this.partyX = save.partyX;
    this.partyZ = save.partyZ;
    this.cameraYaw = Number.isFinite(save.cameraYaw) ? save.cameraYaw : 0;
    this.day = save.day;
    this.time.day = save.day;
    this.time.timeHours = Math.max(0, Math.min(23.99, save.timeOfDayMinutes / 60));
    this.blightCreep = Math.max(0, Math.min(100, save.blightCreep));
    this.silver = save.silver;
    this.valorPoints = save.valorPoints;
    this.villageLevels = normalizeVillageLevels(save.villageLevels);
    this.unlockedTransportTier =
      save.unlockedTransportTier ?? getUnlockedTransportFromStables(this.villageLevels.stables);
    this.campBuff = save.campBuff?.wellFed ? { wellFed: true } : null;
    this.pendingCampRecovery = null;
    this.leadLinedPartitionInstalled = Boolean(save.leadLinedPartitionInstalled);
    this.leadLiningSchematicFound = Boolean(save.leadLiningSchematicFound);
    this.waterskinBuffDistRemainingM = Math.max(0, Number(save.waterskinBuffDistRemainingM ?? 0) || 0);
    this.finalBossDefeated = Boolean(save.finalBossDefeated);
    this.carryingBlightCore = Boolean(save.carryingBlightCore);
    this.campaignCompleted = Boolean(save.campaignCompleted);
    this.endingTier = save.endingTier ?? null;
    this.campaignFailed = false;
    this.isDefeatRecovery = false;
    this.pursuitClearedIds.clear();
    (save.pursuitClearedIds ?? []).forEach((id) => this.pursuitClearedIds.add(id));
    this.transport = save.transportTier ?? 'backpack';
    this.wheelIntegrity = save.wheelIntegrity ?? 100;
    this.muleCalmness = save.muleCalmness ?? 100;
    this.gatekeepersDefeated = { ...save.gatekeepersDefeated };
    this.telemetry = { ...save.telemetry };

    const rebuiltParty: CrewMember[] = [];
    for (const src of save.party) {
      const bp = SPECIALISTS[src.id as SpecialistId];
      if (!bp) continue;
      const lvl = Math.max(1, src.level ?? 1);
      const baseMaxHp = getCrewCombatStats(bp.id, lvl).maxHp;
      const member: CrewMember = {
        id: bp.id,
        name: bp.primaryName,
        title: bp.title,
        tag: bp.tag,
        portraitPath: bp.portraitPath,
        spriteKey: bp.spriteKey,
        level: lvl,
        xp: Math.max(0, src.xp ?? 0),
        hp: baseMaxHp,
        maxHp: baseMaxHp,
        sustenance: src.sustenance,
        maxSustenance: src.maxSustenance ?? 100,
        stamina: src.stamina,
        maxStamina: src.maxStamina ?? 100,
        blighted: Boolean(src.blighted),
      };
      const effectiveMaxHp = this.getEffectiveCrewMaxHp(member);
      member.hp = Math.min(effectiveMaxHp, Math.max(0, src.hp));
      rebuiltParty.push(member);
    }
    if (rebuiltParty.length > 0) {
      this.party.splice(0, this.party.length, ...rebuiltParty);
    }

    this.recruitedIds.clear();
    ['torin', 'rowan', 'bramwell', 'oona'].forEach((id) => this.recruitedIds.add(id));
    (save.recruitedIds ?? []).forEach((id) => this.recruitedIds.add(id));
    for (const m of this.party) {
      this.recruitedIds.add(m.id);
      const rk = SPECIALIST_TO_RECRUIT_KEY[m.id];
      if (rk) this.recruitedIds.add(rk);
    }

    this.inventory.deserialize(save.inventory);
    this.inventory.leadPartitionRect = this.leadLinedPartitionInstalled ? { x: 0, y: 0, w: 2, h: 2 } : null;
    this.inventory.syncCrewContainers(this.party.map((m) => m.id));
    this.provisions = this.inventory.getProvisionCount();

    this.lootedPois.clear();
    (save.lootedPois ?? []).forEach((id) => this.lootedPois.add(id));
    this.discoveredPois.clear();
    (save.discoveredPois ?? []).forEach((id) => this.discoveredPois.add(id));
    this.lootedSalvageIds.clear();
    (save.lootedSalvageIds ?? []).forEach((id) => this.lootedSalvageIds.add(id));
    this.visitedWaystations.clear();
    (save.visitedWaystations ?? []).forEach((id) => this.visitedWaystations.add(id));
    this.discoveredHavens.clear();
    this.discoveredHavens.add('ashenford');
    if (Array.isArray(save.discoveredHavens) && save.discoveredHavens.length > 0) {
      save.discoveredHavens.forEach((id) => this.discoveredHavens.add(id));
    }
    this.clearedLairIds.clear();
    (save.clearedLairIds ?? []).forEach((id) => this.clearedLairIds.add(id));
    this.seenBarkIds.clear();
    (save.seenBarkIds ?? []).forEach((id) => this.seenBarkIds.add(id));

    for (const poi of this.map.pois) {
      poi.discovered = this.discoveredPois.has(poi.id);
      poi.looted = this.lootedPois.has(poi.id);
    }
    for (const cache of this.map.salvageCaches) {
      cache.looted = this.lootedSalvageIds.has(cache.id);
    }

    this.spawner.restoreFromSave(save.activePatrols, save.defeatedPatrolIds, this.partyX, this.partyZ);

    this.stamDebtPerMember = this.party.map(() => 0);
    this.sustDebt = 0;
    this.wheelDebt = 0;
    this.coreRadHourAccum = 0;
    this.lastHudBroadcastDist = this.totalDistanceM;
    this.syncInventoryChanges();
  }

  public applyCombatResult(result: CombatResult): void {
    this.valorPoints = Math.max(0, Math.min(this.maxValorPoints, result.vpRemaining));
    this.wheelIntegrity = Math.max(0, Math.min(100, this.wheelIntegrity + result.wheelDelta));
    this.muleCalmness = Math.max(0, Math.min(100, this.muleCalmness + result.calmDelta));

    // Single-battle lifecycle: Well-Fed expires immediately at conclusion of 1 battle
    this.campBuff = null;

    for (const co of result.crewOutcomes) {
      const m = this.party.find((p) => p.id === co.id);
      if (!m) continue;
      if (co.xpAdded > 0) {
        applyCrewXpToState(m, co.xpAdded);
      }
      const effMaxHp = this.getEffectiveCrewMaxHp(m);
      if (result.outcome === 'victory' && co.hp <= 0) {
        m.hp = Math.max(1, Math.round(effMaxHp * 0.15));
      } else {
        m.hp = Math.max(0, Math.min(effMaxHp, co.hp));
      }
      m.blighted = co.blighted;
    }

    if (result.outcome === 'victory') {
      this.silver += result.silverReward;
      this.telemetry.monstersSlain += result.enemiesSlain;
      for (const loot of result.lootItems) {
        if (loot.itemId === 'blight_core') {
          for (let q = 0; q < loot.qty; q++) {
            this.inventory.addBlightCoreWithPriority(this.leadLinedPartitionInstalled);
          }
        } else {
          this.inventory.addItem(loot.itemId, loot.qty);
        }
      }
      if (result.gatekeeperId === 'z1') {
        this.gatekeepersDefeated.z1 = true;
      } else if (result.gatekeeperId === 'z2') {
        this.gatekeepersDefeated.z2 = true;
      } else if (result.isFinalBoss) {
        this.finalBossDefeated = true;
        this.carryingBlightCore = true;
      }
      if (result.creepDelta !== 0) {
        this.blightCreep = Math.max(0, Math.min(100, Number((this.blightCreep + result.creepDelta).toFixed(1))));
      }
      if (result.patrolId) {
        this.spawner.markDefeated(result.patrolId);
      }
      if (result.lairId) {
        this.clearedLairIds.add(result.lairId);
      }
      if (result.pursuitId) {
        this.pursuitClearedIds.add(result.pursuitId);
      }
    } else {
      // Defeat or Retreat clears any unapplied wilderness ambush camp recovery
      this.pendingCampRecovery = null;
    }

    this.syncInventoryChanges();
    this.checkCampaignCreepLoss();
  }

  public recoverPartyAtAshenfordGate(): void {
    this.isDefeatRecovery = true;
    this.partyX = START_POS.x;
    this.partyZ = START_POS.z;
    for (const m of this.party) {
      const effMaxHp = this.getEffectiveCrewMaxHp(m);
      m.hp = Math.max(1, Math.round(effMaxHp * 0.35));
      m.stamina = m.maxStamina;
      m.blighted = false;
    }
    this.silver = Math.max(0, Math.floor(this.silver * 0.90));
    if (!this.campaignCompleted) {
      this.blightCreep = Math.max(0, Math.min(100, Number((this.blightCreep + 4).toFixed(1))));
    }
    this.pendingCampRecovery = null;
    this.campBuff = null;
    this.stamDebtPerMember = this.party.map(() => 0);
    this.sustDebt = 0;
    this.wheelDebt = 0;
    this.valorPoints = this.maxValorPoints;
    this.syncInventoryChanges();
    this.checkCampaignCreepLoss();
  }

  public resetToNewExpedition(): void {
    this.isDefeatRecovery = false;
    this.carryingBlightCore = false;
    this.finalBossDefeated = false;
    this.campaignCompleted = false;
    this.campaignFailed = false;
    this.endingTier = null;
    this.blightCreep = 0;
    this.coreRadHourAccum = 0;
    this.pursuitClearedIds.clear();
    this.clearedLairIds.clear();
    this.lootedPois.clear();
    this.discoveredPois.clear();
    this.lootedSalvageIds.clear();
    this.visitedWaystations.clear();
    this.discoveredHavens.clear();
    this.discoveredHavens.add('ashenford');
    this.seenBarkIds.clear();
    this.isInventoryOpen = false;
    this.inventory.removeAllByItemId('blight_core');

    const fresh = new WorldProofState();
    this.applySavedState(fresh.buildSavePayload(''));

    this.isDefeatRecovery = false;
    this.carryingBlightCore = false;
    this.finalBossDefeated = false;
    this.campaignCompleted = false;
    this.campaignFailed = false;
    this.endingTier = null;
    this.blightCreep = 0;
    this.coreRadHourAccum = 0;
    this.pursuitClearedIds.clear();
    this.inventory.removeAllByItemId('blight_core');
    this.time.day = 1;
    this.time.timeHours = START_TIME_HOURS;
    this.day = 1;
    this.totalDistanceM = 0;
    this.lastHudBroadcastDist = 0;
    this.syncInventoryChanges();
  }

  public toggleMute(): void {
    this.muted = !this.muted;
    writePersistedMute(this.muted);
    EventBus.emit('audio:mute-changed', this.muted);
    EventBus.emit('toast:show', { text: this.muted ? 'Sound: OFF [V]' : 'Sound: ON [V]', tone: 'info' });
    EventBus.emit('state:changed', undefined);
  }

  public setMasterVolume(vol: number): void {
    const clamped = Math.max(0, Math.min(1, vol));
    if (Math.abs(this.masterVolume - clamped) < 0.001) return;
    this.masterVolume = clamped;
    writePersistedMasterVolume(clamped);
    EventBus.emit('audio:volume-changed', clamped);
    EventBus.emit('state:changed', undefined);
  }

  public toggleGfxQuality(): void {
    this.gfxQuality = this.gfxQuality === 'high' ? 'low' : 'high';
    writePersistedGfxQuality(this.gfxQuality);
    EventBus.emit('gfx:changed', this.gfxQuality);
    EventBus.emit('toast:show', {
      text: this.gfxQuality === 'high' ? 'Graphics: High (2048px Shadows · Full Detail)' : 'Graphics: Low (1024px Shadows · Laptop Saver)',
      tone: 'info',
    });
    EventBus.emit('state:changed', undefined);
  }

  public setModalOpen(open: boolean, suspendAudio = true): void {
    const targetAudioSuspended = open && suspendAudio;
    const modalChanged = this.isModalOpen !== open;
    const audioChanged = this.isAudioSuspended !== targetAudioSuspended;
    if (!modalChanged && !audioChanged) return;

    this.isModalOpen = open;
    this.isAudioSuspended = targetAudioSuspended;
    if (modalChanged) EventBus.emit('game:paused', open);
    if (audioChanged) EventBus.emit('audio:suspended', targetAudioSuspended);
    EventBus.emit('state:changed', undefined);
  }

  public setCutsceneActive(active: boolean): void {
    if (this.isCutsceneActive !== active) {
      this.isCutsceneActive = active;
      EventBus.emit('story:cutscene-state', active);
    }
    this.setModalOpen(active, false);
  }

  public markCutsceneEscapeConsumed(windowMs = 220): void {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.cutsceneEscapeConsumedUntilMs = now + windowMs;
  }

  public wasCutsceneEscapeJustConsumed(): boolean {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    return now <= this.cutsceneEscapeConsumedUntilMs;
  }
}
