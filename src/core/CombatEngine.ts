import type { GridInventory } from './GridInventory.ts';
import type { CampBuffState } from './CampSystem.ts';
import { DEFAULT_VILLAGE_LEVELS, getVillageStatBonuses, type VillageLevels } from './VillageEconomy.ts';
import type { MonsterArchetype, ZoneId } from './WorldMap.ts';
import type { SpecialistId } from '../data/specialists.ts';
import type { TransportTier } from '../data/terrain.ts';
import {
  applyCrewXpToState,
  getCrewCombatStats,
  MONSTER_PROFILES,
  SPECIALIST_COMBAT_KITS,
  ZONE_RECOMMENDED_LEVEL,
  type CombatSkillDef,
  type EncounterRiskTier,
  type EnemyAiArchetype,
} from '../data/combatData.ts';

export const COMBAT_COLS = 15;
export const COMBAT_ROWS = 11;
export const GRID_W = COMBAT_COLS;
export const GRID_H = COMBAT_ROWS;
export const COMBAT_TILE_SIZE_M = 2.0;

export interface CombatBiomeContext {
  zone: ZoneId;
  nearRiver: boolean;
  onRoad: boolean;
  nearRuins: boolean;
  timeOfDay: 'day' | 'dusk' | 'night';
}

export type ObstacleKind = 'none' | 'rock' | 'tree' | 'ruin';

export type StatusKind =
  | 'burn'
  | 'blighted'
  | 'bleed'
  | 'marked'
  | 'stunned'
  | 'slow'
  | 'def_shred'
  | 'taunt'
  | 'blight_immune'
  | 'rally_buff'
  | 'bulwark'
  | 'atk_debuff'
  | 'iron_rally'
  | 'free_disengage';

export interface StatusInstance {
  kind: StatusKind;
  rounds: number;
  stacks?: number;
  magnitude?: number;
  sourceId?: string;
}

export const MAX_DOT_STACKS_PER_KIND = 2;
export const MAX_CONCURRENT_ALLY_DOTS = 2;
const DOT_STATUS_KINDS = new Set<StatusKind>(['burn', 'blighted', 'bleed']);

export type StatusBadgeTone = 'buff' | 'debuff' | 'blight' | 'bleed' | 'burn';

export interface CombatStatusDescriptor {
  kind: StatusKind;
  label: string;
  shortCode: string;
  turns: number;
  stacks: number;
  badgeText: string;
  tone: StatusBadgeTone;
  tooltip: string;
}

export function computeDotTickDamage(
  unit: Pick<CombatUnit, 'team' | 'maxHp' | 'sporeVulnerable'>,
  st: Pick<StatusInstance, 'kind' | 'stacks'>
): number {
  const stacks = Math.max(1, Math.min(MAX_DOT_STACKS_PER_KIND, st.stacks ?? 1));
  if (unit.team === 'ally') {
    const pct = stacks >= 2 ? 0.08 : 0.05;
    const floor = stacks >= 2 ? 4 : 2;
    const ceil = stacks >= 2 ? 8 : 6;
    return Math.max(floor, Math.min(ceil, Math.round(unit.maxHp * pct)));
  }
  if (st.kind === 'burn') {
    if (stacks >= 2) return unit.sporeVulnerable ? 12 : 9;
    return unit.sporeVulnerable ? 9 : 6;
  }
  return stacks >= 2 ? 8 : 5;
}

export function describeCombatStatus(
  st: StatusInstance,
  unit?: Pick<CombatUnit, 'team' | 'maxHp' | 'sporeVulnerable'>
): CombatStatusDescriptor {
  const turns = Math.max(1, Math.round(st.rounds));
  const stacks = Math.max(1, Math.min(MAX_DOT_STACKS_PER_KIND, st.stacks ?? 1));
  const stackSuffix = DOT_STATUS_KINDS.has(st.kind) && stacks > 1 ? `×${stacks}` : '';
  const turnWord = turns === 1 ? 'turn' : 'turns';
  const estDmg = unit && DOT_STATUS_KINDS.has(st.kind) ? computeDotTickDamage(unit, st) : stacks >= 2 ? 7 : 4;

  switch (st.kind) {
    case 'blighted':
      return {
        kind: st.kind,
        label: 'Blighted',
        shortCode: 'BLIGHT',
        turns,
        stacks,
        badgeText: `BLIGHT${stackSuffix} ${turns}t`,
        tone: 'blight',
        tooltip: `Blighted (${turns} ${turnWord}${stacks > 1 ? `, ×${stacks} stacks` : ''}): Deals ${estDmg} Blight damage at start of round and reduces healing received by 40%.`,
      };
    case 'bleed':
      return {
        kind: st.kind,
        label: 'Bleeding',
        shortCode: 'BLEED',
        turns,
        stacks,
        badgeText: `BLEED${stackSuffix} ${turns}t`,
        tone: 'bleed',
        tooltip: `Bleeding (${turns} ${turnWord}${stacks > 1 ? `, ×${stacks} stacks` : ''}): Deals ${estDmg} Bleed damage at start of round.`,
      };
    case 'burn':
      return {
        kind: st.kind,
        label: 'Burning',
        shortCode: 'BURN',
        turns,
        stacks,
        badgeText: `BURN${stackSuffix} ${turns}t`,
        tone: 'burn',
        tooltip: `Burning (${turns} ${turnWord}${stacks > 1 ? `, ×${stacks} stacks` : ''}): Deals ${estDmg} Fire damage at start of round.`,
      };
    case 'bulwark':
      return {
        kind: st.kind,
        label: 'Bulwark',
        shortCode: 'BULWARK',
        turns,
        stacks,
        badgeText: `BULWARK ${turns}t`,
        tone: 'buff',
        tooltip: `Bulwark (${turns} ${turnWord}): Reduces incoming direct attack damage by 45%.`,
      };
    case 'marked':
      return {
        kind: st.kind,
        label: 'Marked Prey',
        shortCode: 'MARKED',
        turns,
        stacks,
        badgeText: `MARKED ${turns}t`,
        tone: 'debuff',
        tooltip: `Marked (${turns} ${turnWord}): Incoming attacks gain +15% Crit chance and ignore Thick Hide / Iron Wall reduction.`,
      };
    case 'def_shred': {
      const val = st.magnitude ?? 3;
      return {
        kind: st.kind,
        label: 'Armor Shredded',
        shortCode: 'SHRED',
        turns,
        stacks,
        badgeText: `SHRED ${turns}t`,
        tone: 'debuff',
        tooltip: `Armor Shredded (${turns} ${turnWord}): Reduces DEF by ${val}.`,
      };
    }
    case 'slow':
      return {
        kind: st.kind,
        label: 'Slowed',
        shortCode: 'SLOW',
        turns,
        stacks,
        badgeText: `SLOW ${turns}t`,
        tone: 'debuff',
        tooltip: `Slowed (${turns} ${turnWord}): Reduces Movement (MV) by 2 tiles (minimum 1).`,
      };
    case 'stunned':
      return {
        kind: st.kind,
        label: 'Stunned',
        shortCode: 'STUN',
        turns,
        stacks,
        badgeText: `STUN ${turns}t`,
        tone: 'debuff',
        tooltip: `Stunned (${turns} ${turnWord}): Skips next turn and cancels any queued Boss/enemy Tell.`,
      };
    case 'taunt':
      return {
        kind: st.kind,
        label: 'Taunting',
        shortCode: 'TAUNT',
        turns,
        stacks,
        badgeText: `TAUNT ${turns}t`,
        tone: 'buff',
        tooltip: `Taunting (${turns} ${turnWord}): Compels nearby enemies to prioritize attacking this specialist.`,
      };
    case 'blight_immune':
      return {
        kind: st.kind,
        label: 'Blight Ward',
        shortCode: 'WARD',
        turns,
        stacks,
        badgeText: `WARD ${turns}t`,
        tone: 'buff',
        tooltip: `Blight Ward (${turns} ${turnWord}): Grants complete immunity to new Blighted afflictions.`,
      };
    case 'rally_buff':
      return {
        kind: st.kind,
        label: 'Rallied',
        shortCode: 'RALLY',
        turns,
        stacks,
        badgeText: `RALLY ${turns}t`,
        tone: 'buff',
        tooltip: `Rallied (${turns} ${turnWord}): Grants +1 Movement (MV).`,
      };
    case 'atk_debuff':
      return {
        kind: st.kind,
        label: 'Weakened',
        shortCode: 'WEAK',
        turns,
        stacks,
        badgeText: `WEAK ${turns}t`,
        tone: 'debuff',
        tooltip: `Weakened (${turns} ${turnWord}): Reduces outgoing Attack (ATK) by 20%.`,
      };
    case 'iron_rally': {
      const defUp = st.magnitude ?? 3;
      return {
        kind: st.kind,
        label: 'Iron Rally',
        shortCode: 'IRON',
        turns,
        stacks,
        badgeText: `IRON +${defUp} ${turns}t`,
        tone: 'buff',
        tooltip: `Iron Rally (${turns} ${turnWord}): Increases DEF by +${defUp}.`,
      };
    }
    case 'free_disengage':
      return {
        kind: st.kind,
        label: 'Smoke Screen',
        shortCode: 'AGILE',
        turns,
        stacks,
        badgeText: `AGILE ${turns}t`,
        tone: 'buff',
        tooltip: `Smoke Screen (${turns} ${turnWord}): Disengages from melee enemies without triggering Free Strike!`,
      };
  }
}

export interface PendingEnemyTell {
  id: string;
  name: string;
  tiles: Array<{ col: number; row: number }>;
  dmgMult: number;
  statusEffect?: 'burn' | 'bleed' | 'blighted';
  statusRounds?: number;
  pushTiles?: number;
}

export interface CombatTrap {
  id: string;
  col: number;
  row: number;
  ownerId: string;
  dmgMult: number;
  rounds: number;
}

export interface CombatHazardTile {
  col: number;
  row: number;
  kind: 'mire_spittle';
  rounds: number;
}

export interface CombatUnit {
  id: string;
  team: 'ally' | 'enemy';
  name: string;
  specialistId?: SpecialistId;
  monsterKind?: MonsterArchetype;
  rigId: string;
  isBoss: boolean;
  isTransport: boolean;
  ai?: EnemyAiArchetype;
  level: number;
  xp: number;
  col: number;
  row: number;
  facingYaw: number;
  hp: number;
  maxHp: number;
  atk: number;
  def: number;
  baseMove: number;
  critBonus: number;
  allSkillDmgMult: number;
  bossDmgMult: number;
  exhausted: boolean;
  movedThisTurn: boolean;
  actedThisTurn: boolean;
  actedThisRound: boolean;
  hasReaction: boolean;
  isOverwatching: boolean;
  engagedWith: Set<string>;
  statuses: StatusInstance[];
  pendingTell: PendingEnemyTell | null;
  roundCounter: number;
  sporeVulnerable?: boolean;
  enraged?: boolean;
  phase2?: boolean;
  coreVulnerable?: boolean;
  baseXp: number;
}

export interface TurnSlot {
  team: 'ally' | 'enemy';
  enemyId?: string;
}

export type CombatArenaType = 'canyon_pass' | 'road_ambush' | 'forest_clearing' | 'mire_hollow' | 'ash_crater';
export type TacticalPositionKind = 'none' | 'backstab' | 'pincer' | 'surrounded';

export interface TargetPreviewEntry {
  enemyId: string;
  col: number;
  row: number;
  status: 'in_range' | 'flank' | 'blocked_los';
  positionKind?: TacticalPositionKind;
  positionLabel?: string;
}

export interface CombatLogEvent {
  type:
    | 'move'
    | 'skill'
    | 'damage'
    | 'heal'
    | 'status'
    | 'aoo'
    | 'tell_set'
    | 'tell_detonate'
    | 'tell_cancel'
    | 'trap_trigger'
    | 'death'
    | 'supply'
    | 'bait'
    | 'vp_hold'
    | 'enrage'
    | 'phase_shift'
    | 'victory'
    | 'defeat'
    | 'fled';
  unitId?: string;
  targetId?: string;
  skillId?: string;
  mitigated?: boolean;
  glancing?: boolean;
  movePath?: Array<{ col: number; row: number }>;
  col?: number;
  row?: number;
  amount?: number;
  crit?: boolean;
  flank?: boolean;
  positionKind?: TacticalPositionKind;
  positionLabel?: string;
  dotKind?: 'burn' | 'blighted' | 'bleed' | 'spore';
  text: string;
}

export interface CombatSetupOptions {
  zone: ZoneId;
  arenaType?: CombatArenaType;
  biomeContext?: CombatBiomeContext;
  riskTier: EncounterRiskTier;
  encounterTitle: string;
  patrolId?: string;
  lairId?: string;
  pursuitId?: string;
  gatekeeperId?: 'z1' | 'z2';
  isFinalBoss?: boolean;
  enemies: MonsterArchetype[];
  party: Array<{
    id: SpecialistId;
    name: string;
    level: number;
    xp: number;
    hp: number;
    maxHp: number;
    stamina: number;
    blighted: boolean;
  }>;
  valorPoints: number;
  transportTier: TransportTier;
  wheelIntegrity: number;
  muleCalmness: number;
  inventory?: GridInventory;
  villageLevels?: VillageLevels;
  campBuff?: CampBuffState | null;
  isNight?: boolean;
  surprised?: boolean;
  seed?: number;
  rng?: () => number;
}

export interface CombatResult {
  outcome: 'victory' | 'defeat' | 'fled';
  zone: ZoneId;
  riskTier: EncounterRiskTier;
  patrolId?: string;
  lairId?: string;
  pursuitId?: string;
  gatekeeperId?: 'z1' | 'z2';
  isFinalBoss?: boolean;
  roundsElapsed: number;
  vpRemaining: number;
  xpEarnedLiving: number;
  xpEarnedDowned: number;
  xpMultiplier: number;
  antiFarmApplied: boolean;
  silverReward: number;
  lootItems: Array<{ itemId: string; qty: number }>;
  creepDelta: number;
  wheelDelta: number;
  calmDelta: number;
  crewOutcomes: Array<{
    id: SpecialistId;
    hp: number;
    blighted: boolean;
    xpAdded: number;
    oldLevel: number;
    newLevel: number;
    unlockedMilestones: number[];
    revived?: boolean;
  }>;
  enemiesSlain: number;
}

function manhattan(c0: number, r0: number, c1: number, r1: number): number {
  return Math.abs(c0 - c1) + Math.abs(r0 - r1);
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function makeSeededRng(seed: number): () => number {
  let s = seed | 0 || 1234567;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) | 0;
    return ((s >>> 0) % 100000) / 100000;
  };
}

export class CombatEngine {
  public readonly zone: ZoneId;
  public readonly arenaType: CombatArenaType;
  public readonly biomeContext: CombatBiomeContext;
  public readonly riskTier: EncounterRiskTier;
  public readonly encounterTitle: string;
  public readonly patrolId?: string;
  public readonly lairId?: string;
  public readonly pursuitId?: string;
  public readonly gatekeeperId?: 'z1' | 'z2';
  public readonly isFinalBoss: boolean;
  public readonly isBossFight: boolean;
  public readonly bossRecommendedLevel: number;
  public readonly transportTier: TransportTier;
  public readonly inventory?: GridInventory;
  public readonly isNight: boolean;
  public readonly appliedWellFed: boolean;
  private readonly rng: () => number;

  public obstacles: ObstacleKind[][];
  public units: CombatUnit[] = [];
  public traps: CombatTrap[] = [];
  public hazards: CombatHazardTile[] = [];
  public logs: CombatLogEvent[] = [];

  public round = 1;
  public valorPoints: number;
  public readonly maxValorPoints = 6;
  public supplyUsedRound = -1;
  public bossBaitUsed = false;
  public wheelDelta = 0;
  public calmDelta = 0;
  public outcome: 'active' | 'victory' | 'defeat' | 'fled' = 'active';
  public lastResult: CombatResult | null = null;

  public turnSlots: TurnSlot[] = [];
  public turnCursor = 0;
  public activeAllyId: string | null = null;

  private uidSeq = 1;

  constructor(opts: CombatSetupOptions) {
    this.zone = opts.zone;
    this.arenaType =
      opts.arenaType ??
      (opts.gatekeeperId
        ? 'canyon_pass'
        : opts.zone === 1
          ? 'forest_clearing'
          : opts.zone === 2
            ? 'mire_hollow'
            : 'ash_crater');
    this.riskTier = opts.riskTier;
    this.biomeContext = opts.biomeContext ?? {
      zone: opts.zone,
      nearRiver: false,
      onRoad: this.arenaType === 'road_ambush',
      nearRuins: this.arenaType === 'canyon_pass' || Boolean(opts.isFinalBoss),
      timeOfDay: opts.isNight ? 'night' : 'day',
    };
    this.encounterTitle = opts.encounterTitle;
    this.patrolId = opts.patrolId;
    this.lairId = opts.lairId;
    this.pursuitId = opts.pursuitId;
    this.gatekeeperId = opts.gatekeeperId;
    this.isFinalBoss = Boolean(opts.isFinalBoss || opts.riskTier === 'final_boss');
    this.isBossFight = Boolean(opts.gatekeeperId) || this.isFinalBoss;
    this.transportTier = opts.transportTier;
    this.inventory = opts.inventory;
    this.isNight = Boolean(opts.isNight);
    this.appliedWellFed = Boolean(opts.campBuff?.wellFed);
    this.rng = opts.rng ?? makeSeededRng(opts.seed ?? 20261209);

    this.obstacles = this.generateObstacles(opts.seed ?? 20261209);

    const villageBonuses = getVillageStatBonuses(opts.villageLevels ?? DEFAULT_VILLAGE_LEVELS());
    const wellFedHpMult = this.appliedWellFed ? 1.1 : 1.0;
    const wellFedMoveBonus = this.appliedWellFed ? 1 : 0;

    let vpBonus = 0;
    const partySlice = opts.party.slice(0, 6);
    const preferredSlots: Array<[number, number]> =
      partySlice.length <= 4
        ? [
            [4, 9],
            [6, 9],
            [8, 9],
            [10, 9],
          ]
        : [
            [2, 9],
            [4, 9],
            [6, 9],
            [8, 9],
            [10, 9],
            [12, 9],
          ];
    const occupiedCrew = new Set<string>();
    const pickDeployTile = (idx: number): [number, number] => {
      const pref = preferredSlots[idx];
      if (pref) {
        const [pc, pr] = pref;
        const pk = `${pc},${pr}`;
        if (this.obstacles[pr]?.[pc] === 'none' && !occupiedCrew.has(pk)) {
          occupiedCrew.add(pk);
          return [pc, pr];
        }
      }
      for (const r of [9, 10]) {
        for (let c = 0; c < COMBAT_COLS; c++) {
          if (r === 10 && c === 7) continue; // reserve [7,10] for Pack Mule / Cart
          const k = `${c},${r}`;
          if (this.obstacles[r]?.[c] === 'none' && !occupiedCrew.has(k)) {
            occupiedCrew.add(k);
            return [c, r];
          }
        }
      }
      return pref ?? [Math.min(COMBAT_COLS - 1, 4 + idx), 9];
    };

    partySlice.forEach((m, idx) => {
      const stats = getCrewCombatStats(m.id, m.level);
      vpBonus += stats.r1StartVpBonus;
      const startExhausted = m.stamina <= 0 && !stats.r1ExhaustImmune;
      const statuses: StatusInstance[] = [];
      if (m.blighted) statuses.push({ kind: 'blighted', rounds: 3 });

      const villageMaxHp = Math.round(stats.maxHp * villageBonuses.maxHpMult);
      const effMaxHp = Math.round(villageMaxHp * wellFedHpMult);
      const scaledHp = this.appliedWellFed ? Math.round(m.hp * 1.1) : m.hp;
      const [deployCol, deployRow] = pickDeployTile(idx);

      this.units.push({
        id: `ally_${m.id}_${idx}`,
        team: 'ally',
        name: m.name,
        specialistId: m.id,
        rigId: SPECIALIST_COMBAT_KITS[m.id].rigId,
        isBoss: false,
        isTransport: false,
        level: m.level,
        xp: m.xp,
        col: deployCol,
        row: deployRow,
        facingYaw: Math.PI,
        hp: clamp(scaledHp, 1, effMaxHp),
        maxHp: effMaxHp,
        atk: stats.atk + villageBonuses.atkBonus,
        def: stats.def + villageBonuses.defBonus,
        baseMove: stats.move + stats.r1MoveBonus + wellFedMoveBonus,
        critBonus: stats.baseCritBonus,
        allSkillDmgMult: stats.allSkillDmgMult,
        bossDmgMult: stats.bossDmgMult,
        exhausted: startExhausted,
        movedThisTurn: false,
        actedThisTurn: false,
        actedThisRound: false,
        hasReaction: true,
        isOverwatching: false,
        engagedWith: new Set(),
        statuses,
        pendingTell: null,
        roundCounter: 1,
        baseXp: 0,
      });
    });

    if (opts.transportTier !== 'backpack') {
      const trHp = opts.transportTier === 'cart' ? 80 : 55;
      this.units.push({
        id: `ally_transport_${opts.transportTier}`,
        team: 'ally',
        name: opts.transportTier === 'cart' ? 'Expedition Cart' : 'Pack Mule',
        rigId: opts.transportTier === 'cart' ? 'cart' : 'donkey',
        isBoss: false,
        isTransport: true,
        level: 1,
        xp: 0,
        col: 7,
        row: 10,
        facingYaw: Math.PI,
        hp: trHp,
        maxHp: trHp,
        atk: 0,
        def: opts.transportTier === 'cart' ? 6 : 3,
        baseMove: 0,
        critBonus: 0,
        allSkillDmgMult: 1,
        bossDmgMult: 1,
        exhausted: false,
        movedThisTurn: true,
        actedThisTurn: true,
        actedThisRound: true,
        hasReaction: false,
        isOverwatching: false,
        engagedWith: new Set(),
        statuses: [],
        pendingTell: null,
        roundCounter: 1,
        baseXp: 0,
      });
    }

    this.valorPoints = clamp(opts.valorPoints + vpBonus, 0, this.maxValorPoints);

    const enemyMult = opts.riskTier === 'veteran' ? 1.15 : opts.riskTier === 'stalker' ? 1.2 : 1.0;
    const enemySlots: Array<[number, number]> = [
      [7, 1],
      [5, 1],
      [9, 1],
      [4, 2],
      [10, 2],
      [7, 2],
    ];
    opts.enemies.slice(0, 6).forEach((mk, idx) => {
      const prof = MONSTER_PROFILES[mk];
      const maxHp = Math.round(prof.maxHp * (prof.isBoss ? 1.0 : enemyMult));
      const atk = Math.round(prof.atk * (prof.isBoss ? 1.0 : enemyMult));
      const def = Math.round(prof.def * (prof.isBoss ? 1.0 : enemyMult));
      const [col, row] = prof.isBoss
        ? [7, 1]
        : enemySlots[idx] ?? [clamp(4 + idx * 2, 1, COMBAT_COLS - 2), 1 + (idx % 2)];

      this.units.push({
        id: `enemy_${mk}_${idx}`,
        team: 'enemy',
        name: prof.name,
        monsterKind: mk,
        rigId: prof.rigId,
        isBoss: prof.isBoss,
        isTransport: false,
        ai: prof.ai,
        level: prof.recommendedLevel ?? opts.zone * 2,
        xp: 0,
        col,
        row,
        facingYaw: 0,
        hp: maxHp,
        maxHp,
        atk,
        def,
        baseMove: prof.move,
        critBonus: 0,
        allSkillDmgMult: 1,
        bossDmgMult: 1,
        exhausted: false,
        movedThisTurn: false,
        actedThisTurn: false,
        actedThisRound: false,
        hasReaction: true,
        isOverwatching: false,
        engagedWith: new Set(),
        statuses: [],
        pendingTell: null,
        roundCounter: 1,
        sporeVulnerable: prof.sporeVulnerable,
        baseXp: prof.baseXp,
      });
    });

    this.buildTurnSlots(Boolean(opts.surprised));
    this.selectFirstReadyAlly();

    const bossUnit = this.units.find((u) => u.team === 'enemy' && u.isBoss);
    this.bossRecommendedLevel =
      this.isBossFight && bossUnit
        ? (bossUnit.monsterKind ? MONSTER_PROFILES[bossUnit.monsterKind]?.recommendedLevel : undefined) ?? bossUnit.level
        : 0;
  }

  private generateObstacles(seed: number): ObstacleKind[][] {
    const grid: ObstacleKind[][] = Array.from({ length: COMBAT_ROWS }, () =>
      Array.from({ length: COMBAT_COLS }, () => 'none' as ObstacleKind)
    );
    const r = makeSeededRng(seed + 7919);
    const kindPool: ObstacleKind[] =
      this.zone === 1 ? ['tree', 'rock', 'tree'] : this.zone === 2 ? ['tree', 'rock', 'ruin'] : ['rock', 'ruin', 'tree'];
    const targetCount = 7 + Math.floor(r() * 3); // 7-9 well-spaced obstacles inside Row 4-6 keeping spawn lanes open
    let placed = 0;

    for (let attempt = 0; attempt < 130 && placed < targetCount; attempt++) {
      const col = 1 + Math.floor(r() * (COMBAT_COLS - 2));
      const row = 4 + Math.floor(r() * 3); // rows 4..6 strictly between enemy Row 2-3 & ally Row 7-8
      if (grid[row][col] !== 'none') continue;
      if (this.isBossFight && col >= 6 && col <= 8 && row === 4) continue;

      let tooClose = false;
      for (let dr = -1; dr <= 1 && !tooClose; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (grid[row + dr]?.[col + dc] && grid[row + dr][col + dc] !== 'none') {
            tooClose = true;
            break;
          }
        }
      }
      if (tooClose) continue;

      grid[row][col] = kindPool[(placed + attempt) % kindPool.length];
      if (!this.checkArenaConnectivity(grid)) {
        grid[row][col] = 'none';
      } else {
        placed++;
      }
    }
    return grid;
  }

  private checkArenaConnectivity(grid: ObstacleKind[][]): boolean {
    const visited = new Uint8Array(COMBAT_COLS * COMBAT_ROWS);
    const q: Array<[number, number]> = [[0, 0]];
    visited[0] = 1;
    let reachable = 0;
    let openTotal = 0;

    for (let r = 0; r < COMBAT_ROWS; r++) {
      for (let c = 0; c < COMBAT_COLS; c++) {
        if (grid[r][c] === 'none') openTotal++;
      }
    }

    let head = 0;
    while (head < q.length) {
      const [cx, cy] = q[head++];
      reachable++;
      for (const [dc, dr] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const nc = cx + dc;
        const nr = cy + dr;
        if (nc < 0 || nc >= COMBAT_COLS || nr < 0 || nr >= COMBAT_ROWS) continue;
        if (grid[nr][nc] !== 'none') continue;
        const idx = nr * COMBAT_COLS + nc;
        if (visited[idx]) continue;
        visited[idx] = 1;
        q.push([nc, nr]);
      }
    }
    return reachable === openTotal;
  }

  private buildTurnSlots(surprised: boolean): void {
    const livingAllies = this.units.filter((u) => u.team === 'ally' && !u.isTransport && u.hp > 0);
    const livingEnemies = this.units.filter((u) => u.team === 'enemy' && u.hp > 0);

    const slots: TurnSlot[] = [];
    let ei = 0;
    let ai = 0;

    if (surprised && livingEnemies.length > 0) {
      slots.push({ team: 'enemy', enemyId: livingEnemies[ei++].id });
      if (ei < livingEnemies.length) {
        slots.push({ team: 'enemy', enemyId: livingEnemies[ei++].id });
      }
    }

    while (ai < livingAllies.length || ei < livingEnemies.length) {
      if (ai < livingAllies.length) {
        slots.push({ team: 'ally' });
        ai++;
      }
      if (ei < livingEnemies.length) {
        slots.push({ team: 'enemy', enemyId: livingEnemies[ei++].id });
      }
    }

    this.turnSlots = slots;
    this.turnCursor = 0;
  }

  private selectFirstReadyAlly(): void {
    const ready = this.units.find((u) => u.team === 'ally' && !u.isTransport && u.hp > 0 && !u.actedThisRound);
    this.activeAllyId = ready?.id ?? null;
  }

  public getCurrentTurnSlot(): TurnSlot | null {
    while (this.turnCursor < this.turnSlots.length) {
      const slot = this.turnSlots[this.turnCursor];
      if (slot.team === 'enemy') {
        const e = this.getUnit(slot.enemyId ?? '');
        if (!e || e.hp <= 0) {
          this.turnCursor++;
          continue;
        }
      } else {
        const hasReadyAlly = this.units.some(
          (u) => u.team === 'ally' && !u.isTransport && u.hp > 0 && !u.actedThisRound
        );
        if (!hasReadyAlly) {
          this.turnCursor++;
          continue;
        }
      }
      return slot;
    }
    return null;
  }

  public getUnit(id: string): CombatUnit | undefined {
    return this.units.find((u) => u.id === id);
  }

  public getUnitAt(col: number, row: number): CombatUnit | undefined {
    return this.units.find((u) => u.hp > 0 && u.col === col && u.row === row);
  }

  public hasStatus(unit: CombatUnit, kind: StatusKind): boolean {
    return unit.statuses.some((s) => s.kind === kind && s.rounds > 0);
  }

  public applyStatus(unit: CombatUnit, kind: StatusKind, rounds: number, magnitude = 0, sourceId?: string): void {
    if (unit.hp <= 0 || unit.isTransport) return;
    if (kind === 'blighted' && this.hasStatus(unit, 'blight_immune')) return;
    const cappedRounds = Math.max(1, Math.min(3, rounds));
    const isDot = DOT_STATUS_KINDS.has(kind);
    const existing = unit.statuses.find((s) => s.kind === kind);
    if (existing) {
      existing.rounds = Math.max(existing.rounds, cappedRounds);
      if (isDot) {
        existing.stacks = Math.min(MAX_DOT_STACKS_PER_KIND, (existing.stacks ?? 1) + 1);
      }
      if (magnitude !== 0) existing.magnitude = magnitude;
      if (sourceId) existing.sourceId = sourceId;
    } else {
      if (isDot && unit.team === 'ally') {
        const activeDots = unit.statuses.filter((s) => DOT_STATUS_KINDS.has(s.kind) && s.rounds > 0);
        if (activeDots.length >= MAX_CONCURRENT_ALLY_DOTS) {
          activeDots.sort((a, b) => a.rounds - b.rounds || (a.stacks ?? 1) - (b.stacks ?? 1));
          const drop = activeDots[0];
          unit.statuses = unit.statuses.filter((s) => s !== drop);
        }
      }
      unit.statuses.push({
        kind,
        rounds: cappedRounds,
        ...(isDot ? { stacks: 1 } : {}),
        magnitude,
        sourceId,
      });
    }
    this.logs.push({
      type: 'status',
      targetId: unit.id,
      text: `${unit.name} afflicted with ${kind} (${cappedRounds}r).`,
    });
  }

  public removeStatus(unit: CombatUnit, kind: StatusKind): void {
    unit.statuses = unit.statuses.filter((s) => s.kind !== kind);
  }

  public getEffectiveMove(unit: CombatUnit): number {
    if (unit.hp <= 0 || unit.isTransport) return 0;
    let m = unit.baseMove;
    if (this.round > 1 && unit.specialistId) {
      // Lv.6 +1 Move bonus only applies on Round 1
      m = SPECIALIST_COMBAT_KITS[unit.specialistId].baseStats.move;
    }
    if (unit.exhausted && !(this.round === 1 && unit.specialistId && this.getCrewLevel(unit) >= 7)) {
      m -= 1;
    }
    if (this.hasStatus(unit, 'slow')) m -= 2;
    if (this.hasStatus(unit, 'rally_buff')) m += 1;
    return Math.max(1, m);
  }

  private getCrewLevel(unit: CombatUnit): number {
    return unit.level;
  }

  public getEffectiveAtk(unit: CombatUnit): number {
    let atk = unit.atk;
    if (unit.exhausted) atk *= 0.75;
    if (this.hasStatus(unit, 'atk_debuff')) atk *= 0.8;
    if (unit.phase2) atk *= 1.2;
    else if (unit.enraged) atk *= 1.15;
    if (unit.team === 'enemy') {
      const commanderNearby = this.units.some(
        (other) =>
          other.team === 'enemy' &&
          other.hp > 0 &&
          other.ai === 'commander' &&
          manhattan(other.col, other.row, unit.col, unit.row) <= 2
      );
      if (commanderNearby) atk *= 1.2;
    }
    return atk;
  }

  public getEffectiveDef(unit: CombatUnit): number {
    let def = unit.def;
    const shred = unit.statuses.find((s) => s.kind === 'def_shred');
    if (shred) def = Math.max(0, def - (shred.magnitude ?? 3));
    const ironRally = unit.statuses.find((s) => s.kind === 'iron_rally');
    if (ironRally) def += ironRally.magnitude ?? 3;
    if (unit.team === 'enemy') {
      const commanderNearby = this.units.some(
        (other) =>
          other.team === 'enemy' &&
          other.hp > 0 &&
          other.ai === 'commander' &&
          manhattan(other.col, other.row, unit.col, unit.row) <= 2
      );
      if (commanderNearby) def += 2;
    }
    return Math.max(0, def);
  }

  public isTileBlockedForMovement(col: number, row: number, moverId?: string): boolean {
    if (col < 0 || col >= COMBAT_COLS || row < 0 || row >= COMBAT_ROWS) return true;
    if (this.obstacles[row][col] !== 'none') return true;
    const occ = this.getUnitAt(col, row);
    if (occ && occ.id !== moverId) return true;
    return false;
  }

  public isTilePassableForUnit(col: number, row: number, mover: CombatUnit): boolean {
    if (col < 0 || col >= COMBAT_COLS || row < 0 || row >= COMBAT_ROWS) return false;
    if (this.obstacles[row][col] !== 'none') return false;
    const occ = this.getUnitAt(col, row);
    if (!occ || occ.id === mover.id) return true;
    return occ.team === mover.team;
  }

  public isTileStoppableForUnit(col: number, row: number, mover: CombatUnit): boolean {
    return !this.isTileBlockedForMovement(col, row, mover.id);
  }

  /**
   * Computes true melee positional advantages (BACKSTAB / PINCER / SURROUNDED), capped at +40%.
   * Ranged attacks never receive melee flank/surrounded bonuses.
   */
  public evaluateMeleePositioning(
    attacker: CombatUnit,
    defender: CombatUnit,
    fromCol = attacker.col,
    fromRow = attacker.row,
    isRanged = false,
    forceBackstab = false
  ): { kind: TacticalPositionKind; bonusMult: number; label: string } {
    if (defender.isTransport) {
      return { kind: 'none', bonusMult: 1.0, label: '' };
    }
    if (isRanged || (!forceBackstab && manhattan(fromCol, fromRow, defender.col, defender.row) > 1)) {
      return { kind: 'none', bonusMult: 1.0, label: '' };
    }

    const fwdX = Math.sin(defender.facingYaw);
    const fwdZ = Math.cos(defender.facingYaw);
    const atX = fromCol - defender.col;
    const atZ = fromRow - defender.row;
    const isBackstab = forceBackstab || atX * fwdX + atZ * fwdZ < -0.5;

    const adjTeammates = this.units.filter(
      (u) =>
        u.hp > 0 &&
        !u.isTransport &&
        u.team === attacker.team &&
        u.id !== attacker.id &&
        manhattan(u.col, u.row, defender.col, defender.row) === 1
    );

    const isPincer = adjTeammates.some(
      (a) => a.col - defender.col === -atX && a.row - defender.row === -atZ
    );

    if (isBackstab && (isPincer || adjTeammates.length >= 1)) {
      return { kind: 'backstab', bonusMult: 1.4, label: 'BACKSTAB +40%' };
    }
    if (isBackstab) {
      return { kind: 'backstab', bonusMult: 1.25, label: 'BACKSTAB +25%' };
    }
    if (isPincer) {
      return { kind: 'pincer', bonusMult: 1.25, label: 'PINCER +25%' };
    }
    if (adjTeammates.length >= 2) {
      return { kind: 'surrounded', bonusMult: 1.3, label: 'SURROUNDED +30%' };
    }
    if (adjTeammates.length === 1) {
      return { kind: 'surrounded', bonusMult: 1.15, label: 'SURROUNDED +15%' };
    }
    return { kind: 'none', bonusMult: 1.0, label: '' };
  }

  public evaluateTargetPreviewFrom(
    unitId: string,
    fromCol: number,
    fromRow: number,
    skillIndex: 0 | 1 | 2 = 0
  ): TargetPreviewEntry[] {
    const unit = this.getUnit(unitId);
    if (!unit || !unit.specialistId || unit.hp <= 0) return [];
    const skill = SPECIALIST_COMBAT_KITS[unit.specialistId].skills[skillIndex];
    if (skill.targetKind !== 'enemy' && skill.targetKind !== 'tile') return [];

    const isRangedSkill = skill.maxRange > 1 && skill.id !== 'pip_shadow_flank';
    const forceBackstab = skill.id === 'pip_shadow_flank';
    const out: TargetPreviewEntry[] = [];
    for (const enemy of this.units) {
      if (enemy.team !== 'enemy' || enemy.hp <= 0) continue;
      const dist = manhattan(fromCol, fromRow, enemy.col, enemy.row);
      if (dist < skill.minRange || dist > skill.maxRange) continue;

      const losOk = !skill.requiresLos || this.hasLineOfSight(fromCol, fromRow, enemy.col, enemy.row);
      if (!losOk) {
        out.push({ enemyId: enemy.id, col: enemy.col, row: enemy.row, status: 'blocked_los' });
        continue;
      }

      const pos = this.evaluateMeleePositioning(unit, enemy, fromCol, fromRow, isRangedSkill, forceBackstab);
      out.push({
        enemyId: enemy.id,
        col: enemy.col,
        row: enemy.row,
        status: pos.kind !== 'none' ? 'flank' : 'in_range',
        positionKind: pos.kind,
        positionLabel: pos.label || undefined,
      });
    }
    return out;
  }

  public hasLineOfSight(c0: number, r0: number, c1: number, r1: number): boolean {
    let x = c0;
    let y = r0;
    const dx = Math.abs(c1 - c0);
    const dy = Math.abs(r1 - r0);
    const sx = c0 < c1 ? 1 : -1;
    const sy = r0 < r1 ? 1 : -1;
    let err = dx - dy;

    while (!(x === c1 && y === r1)) {
      if (!(x === c0 && y === r0) && this.obstacles[y][x] !== 'none') {
        return false;
      }
      const e2 = 2 * err;
      if (e2 > -dy) {
        err -= dy;
        x += sx;
      }
      if (e2 < dx) {
        err += dx;
        y += sy;
      }
    }
    return true;
  }

  public getAdjacentEnemies(unit: CombatUnit, col = unit.col, row = unit.row): CombatUnit[] {
    return this.units.filter(
      (other) =>
        other.hp > 0 &&
        !other.isTransport &&
        other.team !== unit.team &&
        !this.hasStatus(other, 'stunned') &&
        manhattan(col, row, other.col, other.row) === 1
    );
  }

  public canUnitFreeStrike(unit: CombatUnit): boolean {
    return (
      unit.hp > 0 &&
      !unit.isTransport &&
      !this.hasStatus(unit, 'stunned') &&
      (unit.hasReaction || unit.isOverwatching)
    );
  }

  public getAdjacentFreeStrikers(unit: CombatUnit, col = unit.col, row = unit.row): CombatUnit[] {
    return this.getAdjacentEnemies(unit, col, row).filter((other) => this.canUnitFreeStrike(other));
  }

  public isEngaged(unit: CombatUnit): boolean {
    return this.getAdjacentEnemies(unit).length > 0 || unit.engagedWith.size > 0;
  }

  public getReachableTiles(unitId: string): Array<{ col: number; row: number; cost: number; triggersAoO: boolean }> {
    const unit = this.getUnit(unitId);
    if (!unit || unit.hp <= 0 || unit.movedThisTurn || this.hasStatus(unit, 'stunned')) return [];
    const budget = this.getEffectiveMove(unit);

    const bestCost = new Map<number, number>();
    const queue: Array<{ col: number; row: number; cost: number; triggersAoO: boolean }> = [
      { col: unit.col, row: unit.row, cost: 0, triggersAoO: false },
    ];
    bestCost.set(unit.row * COMBAT_COLS + unit.col, 0);
    const out: Array<{ col: number; row: number; cost: number; triggersAoO: boolean }> = [];

    const hasFreeDisengage =
      this.hasStatus(unit, 'free_disengage') ||
      (unit.team === 'enemy' && (unit.monsterKind === 'maynard' || unit.monsterKind === 'wolf'));

    let head = 0;
    while (head < queue.length) {
      const cur = queue[head++];
      if (cur.cost > 0 && this.isTileStoppableForUnit(cur.col, cur.row, unit)) {
        out.push(cur);
      }
      if (cur.cost >= budget) continue;

      const adjFoes = this.getAdjacentFreeStrikers(unit, cur.col, cur.row);
      for (const [dc, dr] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const nc = cur.col + dc;
        const nr = cur.row + dr;
        if (!this.isTilePassableForUnit(nc, nr, unit)) continue;
        const hazardCost = this.hazards.some((h) => h.col === nc && h.row === nr) ? 1 : 0;
        const nextCost = cur.cost + 1 + hazardCost;
        if (nextCost > budget) continue;

        const leavesEngagedFoe =
          !hasFreeDisengage && adjFoes.some((f) => manhattan(f.col, f.row, nc, nr) > 1);
        const triggersAoO = cur.triggersAoO || leavesEngagedFoe;

        const key = nr * COMBAT_COLS + nc;
        const prev = bestCost.get(key);
        if (prev === undefined || nextCost < prev) {
          bestCost.set(key, nextCost);
          queue.push({ col: nc, row: nr, cost: nextCost, triggersAoO });
        }
      }
    }
    return out;
  }

  public getMovePath(
    unitId: string,
    targetCol: number,
    targetRow: number
  ): { path: Array<{ col: number; row: number }>; triggersAoO: boolean } | null {
    const unit = this.getUnit(unitId);
    if (!unit || unit.hp <= 0 || unit.movedThisTurn || this.hasStatus(unit, 'stunned')) return null;
    if (!this.isTileStoppableForUnit(targetCol, targetRow, unit)) return null;

    const budget = this.getEffectiveMove(unit);
    const startKey = unit.row * COMBAT_COLS + unit.col;
    const goalKey = targetRow * COMBAT_COLS + targetCol;
    if (startKey === goalKey) return null;

    const distMap = new Map<number, number>([[startKey, 0]]);
    const parent = new Map<number, number>();
    const open: number[] = [startKey];

    while (open.length > 0) {
      open.sort((a, b) => (distMap.get(a) ?? 999) - (distMap.get(b) ?? 999));
      const curKey = open.shift()!;
      if (curKey === goalKey) break;
      const curDist = distMap.get(curKey)!;
      const cc = curKey % COMBAT_COLS;
      const cr = Math.floor(curKey / COMBAT_COLS);

      for (const [dc, dr] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const nc = cc + dc;
        const nr = cr + dr;
        if (!this.isTilePassableForUnit(nc, nr, unit)) continue;
        const hazardExtra = this.hazards.some((h) => h.col === nc && h.row === nr) ? 1 : 0;
        const nextDist = curDist + 1 + hazardExtra;
        if (nextDist > budget) continue;
        const nk = nr * COMBAT_COLS + nc;
        const prev = distMap.get(nk);
        if (prev === undefined || nextDist < prev) {
          distMap.set(nk, nextDist);
          parent.set(nk, curKey);
          open.push(nk);
        }
      }
    }

    if (!parent.has(goalKey)) return null;
    const path: Array<{ col: number; row: number }> = [];
    let walk = goalKey;
    while (walk !== startKey) {
      path.push({ col: walk % COMBAT_COLS, row: Math.floor(walk / COMBAT_COLS) });
      walk = parent.get(walk)!;
    }
    path.reverse();

    const hasFreeDisengage =
      this.hasStatus(unit, 'free_disengage') ||
      (unit.team === 'enemy' && (unit.monsterKind === 'maynard' || unit.monsterKind === 'wolf'));
    let triggersAoO = false;
    let prevC = unit.col;
    let prevR = unit.row;
    for (const step of path) {
      if (!hasFreeDisengage) {
        const adj = this.getAdjacentFreeStrikers(unit, prevC, prevR);
        if (adj.some((f) => manhattan(f.col, f.row, step.col, step.row) > 1)) {
          triggersAoO = true;
          break;
        }
      }
      prevC = step.col;
      prevR = step.row;
    }

    return { path, triggersAoO };
  }

  public selectAlly(unitId: string): boolean {
    const slot = this.getCurrentTurnSlot();
    if (!slot || slot.team !== 'ally') return false;
    const u = this.getUnit(unitId);
    if (!u || u.team !== 'ally' || u.isTransport || u.hp <= 0 || u.actedThisRound) return false;
    const cur = this.activeAllyId ? this.getUnit(this.activeAllyId) : null;
    // Allow switching freely before the currently highlighted ally has moved or acted
    if (cur && cur.id !== unitId && !cur.actedThisRound && (cur.movedThisTurn || cur.actedThisTurn)) {
      return false;
    }
    this.activeAllyId = unitId;
    return true;
  }

  public moveUnit(unitId: string, targetCol: number, targetRow: number): { moved: boolean; aooTriggered: boolean; trapped: boolean } {
    if (this.outcome !== 'active') return { moved: false, aooTriggered: false, trapped: false };
    const unit = this.getUnit(unitId);
    if (!unit || unit.hp <= 0 || unit.movedThisTurn) return { moved: false, aooTriggered: false, trapped: false };

    const res = this.getMovePath(unitId, targetCol, targetRow);
    if (!res) return { moved: false, aooTriggered: false, trapped: false };

    if (unit.team === 'ally') {
      const slot = this.getCurrentTurnSlot();
      if (!slot || slot.team !== 'ally' || unit.actedThisRound) {
        return { moved: false, aooTriggered: false, trapped: false };
      }
      this.activeAllyId = unit.id;
    }

    const hasFreeDisengage =
      this.hasStatus(unit, 'free_disengage') ||
      (unit.team === 'enemy' && (unit.monsterKind === 'maynard' || unit.monsterKind === 'wolf'));

    let aooTriggered = false;
    let trapped = false;
    const aooFiredFrom = new Set<string>();
    const stepsTaken: Array<{ col: number; row: number }> = [];

    for (const step of res.path) {
      if (!hasFreeDisengage) {
        const adj = this.getAdjacentFreeStrikers(unit, unit.col, unit.row);
        for (const attacker of adj) {
          if (aooFiredFrom.has(attacker.id) || !this.canUnitFreeStrike(attacker)) continue;
          if (manhattan(attacker.col, attacker.row, step.col, step.row) > 1) {
            aooFiredFrom.add(attacker.id);
            aooTriggered = true;
            attacker.facingYaw = Math.atan2(unit.col - attacker.col, unit.row - attacker.row);
            attacker.hasReaction = false;
            attacker.isOverwatching = false;
            this.performStrike(attacker, unit, 1.0, { isAoO: true });
            if (unit.hp <= 0) {
              unit.movedThisTurn = true;
              if (stepsTaken.length > 0) {
                this.logs.push({
                  type: 'move',
                  unitId: unit.id,
                  col: unit.col,
                  row: unit.row,
                  movePath: stepsTaken,
                  text: `${unit.name} moved to (${unit.col}, ${unit.row}).`,
                });
              }
              this.refreshEngagements();
              this.checkVictoryOrDefeat();
              return { moved: true, aooTriggered, trapped };
            }
          }
        }
      }

      unit.facingYaw = Math.atan2(step.col - unit.col, step.row - unit.row);
      unit.col = step.col;
      unit.row = step.row;
      stepsTaken.push({ col: step.col, row: step.row });

      const haz = this.hazards.find((h) => h.col === step.col && h.row === step.row);
      if (haz && unit.team === 'ally') {
        this.applyStatus(unit, 'slow', 1);
        this.applyStatus(unit, 'blighted', 2);
      }

      const trapIdx = this.traps.findIndex(
        (t) => t.col === step.col && t.row === step.row && this.getUnit(t.ownerId)?.team !== unit.team
      );
      if (trapIdx >= 0) {
        const trap = this.traps[trapIdx];
        this.traps.splice(trapIdx, 1);
        trapped = true;
        const owner = this.getUnit(trap.ownerId);
        if (owner) {
          this.performStrike(owner, unit, trap.dmgMult, { ignoreEngagedPenalty: true });
        }
        this.applyStatus(unit, 'stunned', 1);
        this.cancelTellOn(unit, owner, 'Iron Snare');
        this.logs.push({
          type: 'trap_trigger',
          targetId: unit.id,
          col: step.col,
          row: step.row,
          text: `${unit.name} stepped into Iron Snare & was Stunned!`,
        });
        break;
      }
    }

    unit.movedThisTurn = true;
    this.logs.push({
      type: 'move',
      unitId: unit.id,
      col: unit.col,
      row: unit.row,
      movePath: stepsTaken,
      text: `${unit.name} moved to (${unit.col}, ${unit.row}).`,
    });
    this.refreshEngagements();
    this.checkVictoryOrDefeat();
    return { moved: true, aooTriggered, trapped };
  }

  public getSkillAoETiles(
    caster: CombatUnit,
    skill: CombatSkillDef,
    targetCol: number,
    targetRow: number
  ): Array<{ col: number; row: number }> {
    const tiles: Array<{ col: number; row: number }> = [];
    const pushIfValid = (c: number, r: number) => {
      if (c >= 0 && c < COMBAT_COLS && r >= 0 && r < COMBAT_ROWS) {
        tiles.push({ col: c, row: r });
      }
    };

    if (skill.areaShape === 'single') {
      pushIfValid(targetCol, targetRow);
    } else if (skill.areaShape === 'front_arc_3') {
      const dc = Math.sign(targetCol - caster.col);
      const dr = Math.sign(targetRow - caster.row);
      const isLv5Flare = skill.id === 'bram_pitch_oil_flare' && caster.level >= 5;
      if (dc === 0 && dr === 0) {
        pushIfValid(targetCol, targetRow);
      } else if (Math.abs(dc) >= Math.abs(dr)) {
        // Horizontal thrust: 3 vertical tiles ahead (6 tiles at Bramwell Lv.5)
        for (const o of [-1, 0, 1]) {
          pushIfValid(caster.col + dc, caster.row + o);
          if (isLv5Flare) pushIfValid(caster.col + dc * 2, caster.row + o);
        }
      } else {
        for (const o of [-1, 0, 1]) {
          pushIfValid(caster.col + o, caster.row + dr);
          if (isLv5Flare) pushIfValid(caster.col + o, caster.row + dr * 2);
        }
      }
    } else if (skill.areaShape === 'box_2x2') {
      for (const dc of [0, 1]) {
        for (const dr of [0, 1]) {
          pushIfValid(targetCol + dc, targetRow + dr);
        }
      }
    } else if (skill.areaShape === 'box_3x3') {
      for (let dc = -1; dc <= 1; dc++) {
        for (let dr = -1; dr <= 1; dr++) {
          pushIfValid(targetCol + dc, targetRow + dr);
        }
      }
    } else if (skill.areaShape === 'aura_r2') {
      for (let r = 0; r < COMBAT_ROWS; r++) {
        for (let c = 0; c < COMBAT_COLS; c++) {
          if (manhattan(caster.col, caster.row, c, r) <= 2) {
            tiles.push({ col: c, row: r });
          }
        }
      }
    }
    return tiles;
  }

  public canUseSkillOn(
    unitId: string,
    skillIndex: 0 | 1 | 2,
    targetCol: number,
    targetRow: number
  ): { ok: boolean; reason?: string; skill?: CombatSkillDef } {
    if (this.outcome !== 'active') return { ok: false, reason: 'Combat has ended' };
    const unit = this.getUnit(unitId);
    if (!unit || unit.hp <= 0 || !unit.specialistId) return { ok: false, reason: 'Invalid unit' };
    if (unit.actedThisTurn || unit.actedThisRound) return { ok: false, reason: 'Already acted' };
    if (this.hasStatus(unit, 'stunned')) return { ok: false, reason: 'Unit is Stunned' };

    const slot = this.getCurrentTurnSlot();
    if (!slot || slot.team !== 'ally') return { ok: false, reason: 'Not an Ally turn' };

    const skill = SPECIALIST_COMBAT_KITS[unit.specialistId].skills[skillIndex];
    if (this.valorPoints < skill.vpCost) return { ok: false, reason: `Needs ${skill.vpCost} VP` };

    if (targetCol < 0 || targetCol >= COMBAT_COLS || targetRow < 0 || targetRow >= COMBAT_ROWS) {
      return { ok: false, reason: 'Out of bounds' };
    }

    const dist = manhattan(unit.col, unit.row, targetCol, targetRow);
    if (dist < skill.minRange || dist > skill.maxRange) {
      return { ok: false, reason: `Out of range (${skill.minRange}–${skill.maxRange})` };
    }
    if (skill.requiresLos && !this.hasLineOfSight(unit.col, unit.row, targetCol, targetRow)) {
      return { ok: false, reason: 'Line of sight blocked' };
    }

    const occ = this.getUnitAt(targetCol, targetRow);
    if (skill.targetKind === 'enemy' && (!occ || occ.team !== 'enemy')) {
      return { ok: false, reason: 'Must target an enemy' };
    }
    if (skill.targetKind === 'ally' && (!occ || occ.team !== 'ally' || occ.isTransport)) {
      return { ok: false, reason: 'Must target a living ally' };
    }
    if (skill.targetKind === 'tile' && this.obstacles[targetRow][targetCol] !== 'none') {
      if (skill.id === 'tamsin_shrapnel_trap' && occ) {
        return { ok: false, reason: 'Tile occupied' };
      }
      if (skill.id === 'tamsin_shrapnel_trap') {
        return { ok: false, reason: 'Tile blocked' };
      }
    }
    if (skill.id === 'tamsin_shrapnel_trap' && occ) {
      return { ok: false, reason: 'Trap requires empty tile' };
    }

    return { ok: true, skill };
  }

  public executeSkill(
    unitId: string,
    skillIndex: 0 | 1 | 2,
    targetCol: number,
    targetRow: number
  ): { ok: boolean; reason?: string } {
    const check = this.canUseSkillOn(unitId, skillIndex, targetCol, targetRow);
    if (!check.ok || !check.skill) return { ok: false, reason: check.reason };

    const unit = this.getUnit(unitId)!;
    const skill = check.skill;
    this.activeAllyId = unit.id;
    this.valorPoints = clamp(this.valorPoints - skill.vpCost, 0, this.maxValorPoints);
    if (targetCol !== unit.col || targetRow !== unit.row) {
      unit.facingYaw = Math.atan2(targetCol - unit.col, targetRow - unit.row);
    }

    this.logs.push({
      type: 'skill',
      unitId: unit.id,
      skillId: skill.id,
      col: targetCol,
      row: targetRow,
      text: `${unit.name} uses ${skill.name}!`,
    });

    const aoeTiles = this.getSkillAoETiles(unit, skill, targetCol, targetRow);
    const enemyTargets = this.units.filter(
      (u) => u.team === 'enemy' && u.hp > 0 && aoeTiles.some((t) => t.col === u.col && t.row === u.row)
    );
    const allyTargets = this.units.filter(
      (u) => u.team === 'ally' && !u.isTransport && u.hp > 0 && aoeTiles.some((t) => t.col === u.col && t.row === u.row)
    );

    if (skill.id === 'torin_shield_strike') {
      const tgt = enemyTargets[0];
      if (tgt) {
        this.performStrike(unit, tgt, 1.0);
        tgt.engagedWith.add(unit.id);
        unit.engagedWith.add(tgt.id);
        if (unit.level >= 5) this.applyStatus(tgt, 'atk_debuff', 1);
      }
    } else if (skill.id === 'torin_bulwark') {
      const dr = unit.level >= 3 ? 0.55 : 0.45;
      this.applyStatus(unit, 'bulwark', 1, dr);
      for (const foe of enemyTargets) {
        this.applyStatus(foe, 'taunt', 1, 0, unit.id);
      }
    } else if (skill.id === 'torin_ramming_cleave') {
      const dc = Math.sign(targetCol - unit.col);
      const dr = Math.sign(targetRow - unit.row);
      for (const foe of enemyTargets) {
        this.performStrike(unit, foe, 1.2);
        this.cancelTellOn(foe, unit, 'Sundering Cleave');
        if (foe.hp > 0) {
          this.tryPushUnit(foe, dc, dr, 1);
        }
      }
    } else if (skill.id === 'rowan_longbow_shot') {
      const tgt = enemyTargets[0];
      if (tgt) {
        const penalty = this.isEngaged(unit) ? 0.75 : 1.0;
        const critAdd = unit.level >= 3 ? 0.15 : 0;
        this.performStrike(unit, tgt, 1.0 * penalty, { extraCrit: critAdd, isRanged: true });
      }
    } else if (skill.id === 'rowan_vital_snipe') {
      const tgt = enemyTargets[0];
      if (tgt) {
        const isPrep = this.hasStatus(tgt, 'marked') || this.isEngaged(tgt);
        const bonus = isPrep ? (unit.level >= 5 ? 1.65 : 1.4) : 1.0;
        const wasAlive = tgt.hp > 0;
        this.performStrike(unit, tgt, 1.4 * bonus, { isRanged: true });
        if (wasAlive && tgt.hp <= 0) {
          this.valorPoints = clamp(this.valorPoints + 1, 0, this.maxValorPoints);
        }
      }
    } else if (skill.id === 'rowan_pinning_volley') {
      for (const foe of enemyTargets) {
        this.performStrike(unit, foe, 0.9, { isRanged: true });
        if (foe.hp > 0) this.applyStatus(foe, 'slow', 1);
      }
    } else if (skill.id === 'pip_quick_dirks') {
      const tgt = enemyTargets[0];
      if (tgt) {
        const wasMarked = this.hasStatus(tgt, 'marked');
        this.performStrike(unit, tgt, 1.0);
        this.applyStatus(unit, 'free_disengage', 1);
        if (unit.level >= 5 && wasMarked && tgt.hp <= 0) {
          this.valorPoints = clamp(this.valorPoints + 1, 0, this.maxValorPoints);
        }
      }
    } else if (skill.id === 'pip_expose_weakness') {
      const tgt = enemyTargets[0];
      if (tgt) {
        this.performStrike(unit, tgt, 0.85, { isRanged: skill.maxRange > 1 });
        this.applyStatus(tgt, 'marked', 2);
        if (unit.level >= 3 && tgt.hp > 0) this.applyStatus(tgt, 'slow', 1);
        this.cancelTellOn(tgt, unit, 'Mark Prey');
      }
    } else if (skill.id === 'pip_shadow_flank') {
      const tgt = enemyTargets[0];
      if (tgt) {
        const behind = this.findAdjacentFreeTileOpposite(tgt, unit);
        if (behind) {
          unit.col = behind.col;
          unit.row = behind.row;
          unit.facingYaw = Math.atan2(tgt.col - unit.col, tgt.row - unit.row);
        }
        this.performStrike(unit, tgt, 1.45, { forceFlank: true });
        this.applyStatus(unit, 'free_disengage', 1);
      }
    } else if (skill.id === 'bram_cleaver_sweep') {
      const tgt = enemyTargets[0];
      if (tgt) {
        this.performStrike(unit, tgt, 1.0);
        tgt.engagedWith.add(unit.id);
        unit.engagedWith.add(tgt.id);
      }
    } else if (skill.id === 'bram_pitch_oil_flare') {
      const mult = unit.level >= 3 ? 1.1 : 0.9;
      const burnDur = unit.level >= 3 ? 3 : 2;
      for (const foe of enemyTargets) {
        this.performStrike(unit, foe, mult, { isRanged: true });
        if (foe.hp > 0) this.applyStatus(foe, 'burn', burnDur);
      }
    } else if (skill.id === 'bram_hearty_rally') {
      for (const ally of allyTargets) {
        ally.exhausted = false;
        this.applyStatus(ally, 'rally_buff', 2);
      }
    } else if (skill.id === 'tamsin_wrench_smash') {
      const tgt = enemyTargets[0];
      if (tgt) {
        this.performStrike(unit, tgt, 1.0);
        if (tgt.hp > 0) this.applyStatus(tgt, 'def_shred', 2, unit.level >= 5 ? 5 : 3);
      }
    } else if (skill.id === 'tamsin_shrapnel_trap') {
      const mult = unit.level >= 3 ? 1.4 * 1.4 : 1.4;
      this.traps.push({
        id: `trap_${this.uidSeq++}`,
        col: targetCol,
        row: targetRow,
        ownerId: unit.id,
        dmgMult: mult,
        rounds: 2,
      });
    } else if (skill.id === 'tamsin_breaching_charge') {
      const tgt = enemyTargets[0];
      if (tgt) {
        this.removeStatus(tgt, 'iron_rally');
        this.performStrike(unit, tgt, 1.35, { defIgnoreRatio: 0.5, isRanged: true });
      }
    } else if (skill.id === 'oona_blight_lancet') {
      const tgt = enemyTargets[0];
      if (tgt) {
        this.performStrike(unit, tgt, 0.9, { isRanged: true });
        if (tgt.hp > 0) {
          for (const st of tgt.statuses) {
            if (st.kind === 'burn' || st.kind === 'blighted') {
              st.rounds = Math.min(3, st.rounds + 1);
            }
          }
        }
      }
    } else if (skill.id === 'oona_field_triage') {
      const tgt = allyTargets[0] ?? unit;
      const healAmt = unit.level >= 3 ? 44 : 32;
      this.healUnit(tgt, healAmt);
      this.removeStatus(tgt, 'blighted');
      this.removeStatus(tgt, 'bleed');
      if (unit.level >= 5) {
        const adjAllies = this.units.filter(
          (a) =>
            a.team === 'ally' &&
            !a.isTransport &&
            a.hp > 0 &&
            a.id !== tgt.id &&
            manhattan(a.col, a.row, tgt.col, tgt.row) === 1
        );
        for (const adj of adjAllies) {
          this.healUnit(adj, 14);
        }
      }
    } else if (skill.id === 'oona_bitterleaf_mist') {
      for (const ally of allyTargets) {
        this.healUnit(ally, 18);
        this.removeStatus(ally, 'blighted');
        this.applyStatus(ally, 'blight_immune', 2);
      }
      for (const foe of enemyTargets) {
        this.applyStatus(foe, 'blighted', 2);
      }
    }

    unit.actedThisTurn = true;
    this.refreshEngagements();
    this.checkVictoryOrDefeat();
    return { ok: true };
  }

  public useQuartermasterSupply(
    itemId: 'field_bandage' | 'blight_antidote' | 'waterskin',
    targetAllyId?: string
  ): { ok: boolean; reason?: string } {
    if (this.outcome !== 'active') return { ok: false, reason: 'Combat ended' };
    if (this.supplyUsedRound === this.round) return { ok: false, reason: 'Supply already used this round (1r cooldown)' };
    const slot = this.getCurrentTurnSlot();
    if (!slot || slot.team !== 'ally') return { ok: false, reason: 'Wait for an Ally turn' };

    const target =
      (targetAllyId ? this.getUnit(targetAllyId) : null) ??
      (this.activeAllyId ? this.getUnit(this.activeAllyId) : null) ??
      this.units.find((u) => u.team === 'ally' && !u.isTransport && u.hp > 0);
    if (!target || target.team !== 'ally' || target.isTransport || target.hp <= 0) {
      return { ok: false, reason: 'No valid living ally target' };
    }

    if (this.inventory) {
      if (!this.inventory.consumeOneItem(itemId)) {
        return { ok: false, reason: `No ${itemId} in pack` };
      }
    }

    this.supplyUsedRound = this.round;
    if (itemId === 'field_bandage') {
      this.healUnit(target, 28);
      this.logs.push({ type: 'supply', targetId: target.id, text: `[Q] Field Bandage healed ${target.name} (+28 HP).` });
    } else if (itemId === 'blight_antidote') {
      this.removeStatus(target, 'blighted');
      this.healUnit(target, 8);
      this.logs.push({ type: 'supply', targetId: target.id, text: `[Q] Blight Antidote cured ${target.name} (+8 HP).` });
    } else {
      target.exhausted = false;
      target.baseMove += 1;
      this.logs.push({ type: 'supply', targetId: target.id, text: `[Q] Waterskin cleared Exhausted on ${target.name} (+1 Move).` });
    }
    return { ok: true };
  }

  public dropQuartermasterBait(): { ok: boolean; reason?: string; outcome?: 'fled' | 'boss_stunned' } {
    if (this.outcome !== 'active') return { ok: false, reason: 'Combat ended' };
    const slot = this.getCurrentTurnSlot();
    if (!slot || slot.team !== 'ally') return { ok: false, reason: 'Wait for an Ally turn' };

    if (this.isBossFight && this.bossBaitUsed) {
      return { ok: false, reason: 'Bait already distracted the Boss this battle!' };
    }
    if (this.inventory) {
      if (!this.inventory.consumeOneItem('provisions')) {
        return { ok: false, reason: 'No Provisions in pack to drop as bait!' };
      }
    }

    if (!this.isBossFight) {
      this.logs.push({ type: 'bait', text: '[B] Dropped Bait! Squad broke contact and fled cleanly.' });
      this.outcome = 'fled';
      this.lastResult = this.buildCombatResult('fled');
      return { ok: true, outcome: 'fled' };
    }

    this.bossBaitUsed = true;
    const boss = this.units.find((u) => u.team === 'enemy' && u.hp > 0 && u.isBoss);
    if (boss) {
      this.applyStatus(boss, 'stunned', 1);
      this.cancelTellOn(boss, undefined, 'Bait Distraction');
    }
    this.logs.push({ type: 'bait', targetId: boss?.id, text: `[B] Bait distracted ${boss?.name ?? 'Boss'} (Stunned 1r)!` });
    return { ok: true, outcome: 'boss_stunned' };
  }

  public endAllyTurn(): { roundAdvanced: boolean; vpGained: number } {
    if (this.outcome !== 'active') return { roundAdvanced: false, vpGained: 0 };
    const slot = this.getCurrentTurnSlot();
    if (!slot || slot.team !== 'ally') return { roundAdvanced: false, vpGained: 0 };

    const active = this.activeAllyId ? this.getUnit(this.activeAllyId) : null;
    const fallback = this.units.find((u) => u.team === 'ally' && !u.isTransport && u.hp > 0 && !u.actedThisRound);
    const finisher = active && !active.actedThisRound ? active : fallback;
    let vpGained = 0;
    if (finisher) {
      if (!finisher.movedThisTurn && !finisher.actedThisTurn && this.valorPoints < this.maxValorPoints) {
        this.valorPoints = clamp(this.valorPoints + 1, 0, this.maxValorPoints);
        vpGained = 1;
        this.logs.push({
          type: 'vp_hold',
          unitId: finisher.id,
          amount: 1,
          text: `${finisher.name} holds position (+1 VP).`,
        });
      }
      finisher.actedThisRound = true;
      finisher.movedThisTurn = true;
      finisher.actedThisTurn = true;
    }

    const adv = this.advanceTurnCursor();
    return { roundAdvanced: adv.roundAdvanced, vpGained };
  }

  private advanceTurnCursor(): { roundAdvanced: boolean } {
    this.turnCursor++;
    const next = this.getCurrentTurnSlot();
    if (next) {
      if (next.team === 'ally') {
        this.selectFirstReadyAlly();
      }
      return { roundAdvanced: false };
    }

    this.startNextRound();
    return { roundAdvanced: true };
  }

  private startNextRound(): void {
    this.round++;
    for (let i = this.traps.length - 1; i >= 0; i--) {
      this.traps[i].rounds--;
      if (this.traps[i].rounds <= 0) this.traps.splice(i, 1);
    }
    for (let i = this.hazards.length - 1; i >= 0; i--) {
      this.hazards[i].rounds--;
      if (this.hazards[i].rounds <= 0) this.hazards.splice(i, 1);
    }

    for (const u of this.units) {
      if (u.hp <= 0) continue;
      if (!u.isTransport) {
        u.movedThisTurn = false;
        u.actedThisTurn = false;
        u.actedThisRound = false;
        u.hasReaction = true;
        u.isOverwatching = false;
      }
      this.tickStatusesOnUnit(u);
    }

    this.refreshEngagements();
    this.checkVictoryOrDefeat();
    if (this.outcome !== 'active') return;

    this.buildTurnSlots(false);
    this.selectFirstReadyAlly();
  }

  private tickStatusesOnUnit(u: CombatUnit): void {
    for (const st of [...u.statuses]) {
      if (st.kind === 'burn') {
        const dmg = computeDotTickDamage(u, st);
        this.applyDirectDamage(u, dmg, 'Burn', 'burn');
      } else if (st.kind === 'blighted') {
        const dmg = computeDotTickDamage(u, st);
        this.applyDirectDamage(u, dmg, 'Blighted', 'blighted');
      } else if (st.kind === 'bleed') {
        const dmg = computeDotTickDamage(u, st);
        this.applyDirectDamage(u, dmg, 'Bleed', 'bleed');
      }
      st.rounds--;
    }
    u.statuses = u.statuses.filter((s) => s.rounds > 0);
  }

  public executeEnemyTurn(enemyId?: string): { acted: boolean; stepsTaken: number; logSummary: string } {
    if (this.outcome !== 'active') return { acted: false, stepsTaken: 0, logSummary: 'Combat ended' };
    const slot = this.getCurrentTurnSlot();
    if (!slot || slot.team !== 'enemy') return { acted: false, stepsTaken: 0, logSummary: 'Not enemy turn' };

    const enemy = this.getUnit(enemyId ?? slot.enemyId ?? '');
    if (!enemy || enemy.hp <= 0) {
      this.advanceTurnCursor();
      return { acted: false, stepsTaken: 0, logSummary: 'Enemy defeated' };
    }

    // Detonate pending 1-turn Tell at start of enemy's next turn (unless Stunned)
    if (enemy.pendingTell && !this.hasStatus(enemy, 'stunned')) {
      const tell = enemy.pendingTell;
      enemy.pendingTell = null;
      this.logs.push({
        type: 'tell_detonate',
        unitId: enemy.id,
        text: `${enemy.name}'s ${tell.name} detonates!`,
      });
      for (const t of tell.tiles) {
        const victim = this.getUnitAt(t.col, t.row);
        if (victim && victim.team === 'ally' && victim.hp > 0) {
          this.performStrike(enemy, victim, tell.dmgMult, { ignoreEngagedPenalty: true, isRanged: true });
          if (victim.hp > 0 && tell.statusEffect) {
            this.applyStatus(victim, tell.statusEffect, tell.statusRounds ?? 2);
          }
          if (victim.hp > 0 && tell.pushTiles) {
            const dc = Math.sign(victim.col - enemy.col);
            const dr = Math.sign(victim.row - enemy.row);
            this.tryPushUnit(victim, dc, dr, tell.pushTiles);
          }
        }
      }
      this.checkVictoryOrDefeat();
      if (this.outcome !== 'active') {
        return { acted: true, stepsTaken: 0, logSummary: `${tell.name} detonated` };
      }
    }

    if (this.hasStatus(enemy, 'stunned')) {
      enemy.pendingTell = null;
      enemy.actedThisRound = true;
      enemy.hasReaction = false;
      enemy.isOverwatching = false;
      this.logs.push({ type: 'status', unitId: enemy.id, text: `${enemy.name} is Stunned and skips turn.` });
      this.advanceTurnCursor();
      return { acted: true, stepsTaken: 0, logSummary: `${enemy.name} stunned` };
    }

    const logsBefore = this.logs.length;
    let steps = 0;
    const summary = this.runEnemyAiBehavior(enemy, (s) => {
      steps = s;
    });

    enemy.roundCounter++;
    enemy.actedThisRound = true;
    enemy.actedThisTurn = true;
    enemy.hasReaction = false;
    const tookOffensiveAction = this.logs
      .slice(logsBefore)
      .some((l) => l.type === 'damage' || l.type === 'tell_set' || l.type === 'tell_detonate');
    if (!tookOffensiveAction && enemy.hp > 0 && !this.hasStatus(enemy, 'stunned')) {
      enemy.isOverwatching = true;
      this.logs.push({
        type: 'status',
        unitId: enemy.id,
        text: `${enemy.name} holds OVERWATCH.`,
      });
    } else {
      enemy.isOverwatching = false;
    }
    this.refreshEngagements();
    this.checkVictoryOrDefeat();
    if (this.outcome === 'active') {
      this.advanceTurnCursor();
    }
    return { acted: true, stepsTaken: steps, logSummary: summary };
  }

  private runEnemyAiBehavior(enemy: CombatUnit, setSteps: (n: number) => void): string {
    const target = this.pickEnemyTarget(enemy);
    if (!target) return `${enemy.name} holds ground.`;

    // Boss 1: The Mire-Tusk Sovereign
    if (enemy.monsterKind === 'boss_maw') {
      const phase = ((enemy.roundCounter - 1) % 3) + 1;
      if (phase === 1) {
        const moved = this.moveAiToward(enemy, target.col, target.row, 1);
        setSteps(moved);
        if (enemy.hp > 0 && manhattan(enemy.col, enemy.row, target.col, target.row) <= 1) {
          this.performStrike(enemy, target, 1.0);
        }
        return `${enemy.name} charges and snaps at ${target.name}`;
      }
      if (phase === 2) {
        const moved = this.moveAiToward(enemy, target.col, target.row, 1);
        setSteps(moved);
        if (enemy.hp > 0 && !this.hasStatus(enemy, 'stunned')) {
          const tiles = this.buildBossCone3x2(enemy, target);
          enemy.pendingTell = {
            id: 'tell_maw_sweep',
            name: 'Rending Maw Sweep',
            tiles,
            dmgMult: 1.55,
            statusEffect: 'bleed',
            statusRounds: 2,
          };
          this.logs.push({
            type: 'tell_set',
            unitId: enemy.id,
            text: `${enemy.name} winds up Rending Maw Sweep (3×2 orange cone)!`,
          });
        }
        return `${enemy.name} telegraphs Rending Maw Sweep`;
      }
      // Phase 3: Mire Spittle on up to 2 targets
      const victims = this.units.filter((u) => u.team === 'ally' && !u.isTransport && u.hp > 0).slice(0, 2);
      for (const v of victims) {
        this.hazards.push({ col: v.col, row: v.row, kind: 'mire_spittle', rounds: 2 });
        this.applyStatus(v, 'slow', 1);
        this.applyStatus(v, 'blighted', 2);
      }
      return `${enemy.name} spits Mire Spittle`;
    }

    // Boss 2: The Cinder-Bound Warlord
    if (enemy.monsterKind === 'boss_warrok') {
      const phase = ((enemy.roundCounter - 1) % 3) + 1;
      if (phase === 1) {
        this.applyStatus(enemy, 'iron_rally', 2, 3);
        const moved = this.moveAiToward(enemy, target.col, target.row, 1);
        setSteps(moved);
        if (enemy.hp > 0 && manhattan(enemy.col, enemy.row, target.col, target.row) <= 1) {
          this.performStrike(enemy, target, 1.05);
        }
        return `${enemy.name} roars Iron Rally (+3 DEF) and strikes`;
      }
      if (phase === 2) {
        const moved = this.moveAiToward(enemy, target.col, target.row, 1);
        setSteps(moved);
        if (enemy.hp > 0 && !this.hasStatus(enemy, 'stunned')) {
          const tiles = this.buildBoxTiles(target.col, target.row, 1);
          enemy.pendingTell = {
            id: 'tell_warrok_slam',
            name: 'Cinder Slam',
            tiles,
            dmgMult: 1.5,
            statusEffect: 'burn',
            statusRounds: 2,
            pushTiles: 2,
          };
          this.logs.push({
            type: 'tell_set',
            unitId: enemy.id,
            text: `${enemy.name} raises warhammer for Cinder Slam (3×3 Tell)!`,
          });
        }
        return `${enemy.name} telegraphs Cinder Slam`;
      }
      // Phase 3: Drag nearest ranged ally forward & Engage
      const rangedAllies = this.units
        .filter((u) => u.team === 'ally' && !u.isTransport && u.hp > 0 && (u.specialistId === 'hunter' || u.specialistId === 'herbalist'))
        .sort((a, b) => manhattan(enemy.col, enemy.row, a.col, a.row) - manhattan(enemy.col, enemy.row, b.col, b.row));
      const prey = rangedAllies[0] ?? target;
      const dropSpot = this.findAdjacentFreeTile(enemy);
      if (dropSpot && manhattan(enemy.col, enemy.row, prey.col, prey.row) > 1) {
        prey.col = dropSpot.col;
        prey.row = dropSpot.row;
      }
      if (manhattan(enemy.col, enemy.row, prey.col, prey.row) <= 1) {
        this.performStrike(enemy, prey, 1.0);
        prey.engagedWith.add(enemy.id);
        enemy.engagedWith.add(prey.id);
      }
      return `${enemy.name} drags ${prey.name} forward`;
    }

    // Final Boss: The Hollowed Progenitor (boss_mutant — 2 phases)
    if (enemy.monsterKind === 'boss_mutant') {
      const cycle = ((enemy.roundCounter - 1) % 2) + 1;
      if (cycle === 2) {
        const moved = this.moveAiToward(enemy, target.col, target.row, 2);
        setSteps(moved);
        if (enemy.hp > 0 && !this.hasStatus(enemy, 'stunned')) {
          if (enemy.phase2) {
            const tiles = this.buildCrossTiles(target.col, target.row, 2);
            enemy.pendingTell = {
              id: 'tell_mutant_cataclysm',
              name: 'Cataclysmic Pulse',
              tiles,
              dmgMult: 1.75,
              statusEffect: 'blighted',
              statusRounds: 2,
              pushTiles: 1,
            };
            this.logs.push({
              type: 'tell_set',
              unitId: enemy.id,
              text: `${enemy.name} channels Cataclysmic Pulse (Cross AoE Tell)!`,
            });
            return `${enemy.name} channels Cataclysmic Pulse`;
          }
          const tiles = this.buildBoxTiles(target.col, target.row, 1);
          enemy.pendingTell = {
            id: 'tell_mutant_miasma',
            name: 'Miasma Rupture',
            tiles,
            dmgMult: 1.55,
            statusEffect: 'blighted',
            statusRounds: 2,
          };
          this.logs.push({
            type: 'tell_set',
            unitId: enemy.id,
            text: `${enemy.name} swells for Miasma Rupture (3×3 Tell)!`,
          });
          return `${enemy.name} telegraphs Miasma Rupture`;
        }
        return `${enemy.name} halts`;
      }

      const moved = this.moveAiToward(enemy, target.col, target.row, 1);
      setSteps(moved);
      if (enemy.hp > 0 && manhattan(enemy.col, enemy.row, target.col, target.row) <= 1) {
        this.performStrike(enemy, target, enemy.phase2 ? 1.25 : 1.15);
        for (const adj of this.units) {
          if (
            adj.team === 'ally' &&
            !adj.isTransport &&
            adj.hp > 0 &&
            adj.id !== target.id &&
            manhattan(enemy.col, enemy.row, adj.col, adj.row) <= 1
          ) {
            this.performStrike(enemy, adj, enemy.phase2 ? 0.85 : 0.75);
          }
        }
      }
      return `${enemy.name} slams into ${target.name}`;
    }

    // Hexer (Brady): keeps 2-4 range, sets 2x2 spore Tell
    if (enemy.ai === 'hexer') {
      const d = manhattan(enemy.col, enemy.row, target.col, target.row);
      if (d > 4) {
        const moved = this.moveAiToward(enemy, target.col, target.row, 3);
        setSteps(moved);
      }
      if (enemy.hp > 0 && !this.hasStatus(enemy, 'stunned')) {
        const tiles: Array<{ col: number; row: number }> = [];
        for (const dc of [0, 1]) {
          for (const dr of [0, 1]) {
            const c = clamp(target.col + dc, 0, COMBAT_COLS - 1);
            const r = clamp(target.row + dr, 0, COMBAT_ROWS - 1);
            if (!tiles.some((t) => t.col === c && t.row === r)) tiles.push({ col: c, row: r });
          }
        }
        enemy.pendingTell = {
          id: 'tell_hexer_spore',
          name: 'Spore Cloud',
          tiles,
          dmgMult: 1.0,
          statusEffect: 'blighted',
          statusRounds: 2,
        };
        this.logs.push({
          type: 'tell_set',
          unitId: enemy.id,
          skillId: 'hexer_spore_cloud',
          text: `${enemy.name} primes 2×2 Spore Cloud Tell!`,
        });
      }
      return `${enemy.name} casts Spore Cloud Tell`;
    }

    // Bruiser, Flanker, Commander
    const moved = this.moveAiToward(enemy, target.col, target.row, 1);
    setSteps(moved);
    if (enemy.hp <= 0 || this.hasStatus(enemy, 'stunned')) return `${enemy.name} halted`;

    // Drake locks 2-tile Tell every 2nd round
    if (enemy.monsterKind === 'drake' && enemy.roundCounter % 2 === 0) {
      const tiles = [
        { col: target.col, row: target.row },
        { col: clamp(target.col + 1, 0, COMBAT_COLS - 1), row: target.row },
      ];
      enemy.pendingTell = {
        id: 'tell_drake_lunge',
        name: 'Mire Lunge',
        tiles,
        dmgMult: 1.35,
        statusEffect: 'blighted',
        statusRounds: 2,
      };
      this.logs.push({ type: 'tell_set', unitId: enemy.id, text: `${enemy.name} winds up Mire Lunge (2-tile Tell)!` });
      return `${enemy.name} telegraphs Mire Lunge`;
    }

    if (manhattan(enemy.col, enemy.row, target.col, target.row) <= 1) {
      const pierce = enemy.monsterKind === 'skeletonzombie' ? 0.3 : 0;
      this.performStrike(enemy, target, 1.0, { defIgnoreRatio: pierce });
      if (target.hp > 0) {
        if (enemy.monsterKind === 'parasite') this.applyStatus(target, 'blighted', 2);
        if (enemy.monsterKind === 'maynard' || enemy.monsterKind === 'skeletonzombie') this.applyStatus(target, 'bleed', 2);
      }
    }
    return `${enemy.name} attacks ${target.name}`;
  }

  private pickEnemyTarget(enemy: CombatUnit): CombatUnit | undefined {
    const tauntSt = enemy.statuses.find((s) => s.kind === 'taunt' && s.sourceId);
    if (tauntSt?.sourceId) {
      const taunter = this.getUnit(tauntSt.sourceId);
      if (taunter && taunter.hp > 0) return taunter;
    }

    const livingAllies = this.units.filter((u) => u.team === 'ally' && u.hp > 0);
    if (livingAllies.length === 0) return undefined;

    if (enemy.ai === 'flanker') {
      return [...livingAllies].sort((a, b) => {
        const wolfPrefA = enemy.monsterKind === 'wolf' && a.isTransport ? -5 : 0;
        const wolfPrefB = enemy.monsterKind === 'wolf' && b.isTransport ? -5 : 0;
        const scoreA = a.def + wolfPrefA + manhattan(enemy.col, enemy.row, a.col, a.row) * 0.6;
        const scoreB = b.def + wolfPrefB + manhattan(enemy.col, enemy.row, b.col, b.row) * 0.6;
        return scoreA - scoreB;
      })[0];
    }

    const nonTransport = livingAllies.filter((u) => !u.isTransport);
    const pool = nonTransport.length > 0 ? nonTransport : livingAllies;
    return [...pool].sort(
      (a, b) => manhattan(enemy.col, enemy.row, a.col, a.row) - manhattan(enemy.col, enemy.row, b.col, b.row)
    )[0];
  }

  private computeGoalBfsDistances(enemy: CombatUnit, goals: Array<{ col: number; row: number }>): Int16Array {
    const distGrid = new Int16Array(COMBAT_COLS * COMBAT_ROWS).fill(9999);
    const q: number[] = [];
    for (const g of goals) {
      const idx = g.row * COMBAT_COLS + g.col;
      if (distGrid[idx] > 0) {
        distGrid[idx] = 0;
        q.push(idx);
      }
    }
    let head = 0;
    while (head < q.length) {
      const cur = q[head++];
      const cc = cur % COMBAT_COLS;
      const cr = Math.floor(cur / COMBAT_COLS);
      const nextD = distGrid[cur] + 1;
      for (const [dc, dr] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const nc = cc + dc;
        const nr = cr + dr;
        if (!this.isTilePassableForUnit(nc, nr, enemy)) continue;
        const nk = nr * COMBAT_COLS + nc;
        if (nextD < distGrid[nk]) {
          distGrid[nk] = nextD;
          q.push(nk);
        }
      }
    }
    return distGrid;
  }

  private moveAiToward(enemy: CombatUnit, goalCol: number, goalRow: number, stopRange: number): number {
    if (manhattan(enemy.col, enemy.row, goalCol, goalRow) <= stopRange) return 0;
    const reachable = this.getReachableTiles(enemy.id);
    if (reachable.length === 0) return 0;

    // Collect valid attack staging tiles around target first; fallback to adjacent tiles of any living ally
    const goalTiles: Array<{ col: number; row: number }> = [];
    for (let r = 0; r < COMBAT_ROWS; r++) {
      for (let c = 0; c < COMBAT_COLS; c++) {
        if (!this.isTileStoppableForUnit(c, r, enemy)) continue;
        const d = manhattan(c, r, goalCol, goalRow);
        if (stopRange === 1 ? d === 1 : d <= stopRange && d >= 2 && this.hasLineOfSight(c, r, goalCol, goalRow)) {
          goalTiles.push({ col: c, row: r });
        }
      }
    }
    if (goalTiles.length === 0) {
      for (const ally of this.units) {
        if (ally.team !== 'ally' || ally.hp <= 0) continue;
        for (const [dc, dr] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          const nc = ally.col + dc;
          const nr = ally.row + dr;
          if (this.isTileStoppableForUnit(nc, nr, enemy)) {
            goalTiles.push({ col: nc, row: nr });
          }
        }
      }
    }
    if (goalTiles.length === 0) return 0;

    const bfsDist = this.computeGoalBfsDistances(enemy, goalTiles);
    const curBfs = bfsDist[enemy.row * COMBAT_COLS + enemy.col];

    let best = reachable[0];
    let bestScore = Infinity;
    for (const tile of reachable) {
      const bDist = bfsDist[tile.row * COMBAT_COLS + tile.col];
      const aooPen = tile.triggersAoO ? 1.5 : 0;
      const manDist = manhattan(tile.col, tile.row, goalCol, goalRow);
      const score = bDist * 10 + manDist * 0.25 + aooPen + tile.cost * 0.05;
      if (score < bestScore) {
        bestScore = score;
        best = tile;
      }
    }

    const bestBfs = bfsDist[best.row * COMBAT_COLS + best.col];
    if (
      bestBfs >= curBfs &&
      manhattan(best.col, best.row, goalCol, goalRow) >= manhattan(enemy.col, enemy.row, goalCol, goalRow)
    ) {
      return 0;
    }
    const pathLen = this.getMovePath(enemy.id, best.col, best.row)?.path.length ?? 1;
    this.moveUnit(enemy.id, best.col, best.row);
    return pathLen;
  }

  private buildBossCone3x2(boss: CombatUnit, target: CombatUnit): Array<{ col: number; row: number }> {
    const dc = Math.sign(target.col - boss.col);
    const dr = Math.sign(target.row - boss.row);
    const tiles: Array<{ col: number; row: number }> = [];
    const add = (c: number, r: number) => {
      if (c >= 0 && c < COMBAT_COLS && r >= 0 && r < COMBAT_ROWS) tiles.push({ col: c, row: r });
    };
    if (Math.abs(dr) >= Math.abs(dc)) {
      const dirR = dr === 0 ? 1 : dr;
      for (const stepR of [1, 2]) {
        for (const o of [-1, 0, 1]) add(boss.col + o, boss.row + dirR * stepR);
      }
    } else {
      const dirC = dc === 0 ? 1 : dc;
      for (const stepC of [1, 2]) {
        for (const o of [-1, 0, 1]) add(boss.col + dirC * stepC, boss.row + o);
      }
    }
    return tiles;
  }

  private buildCrossTiles(cx: number, cz: number, radius: number): Array<{ col: number; row: number }> {
    const tiles: Array<{ col: number; row: number }> = [{ col: cx, row: cz }];
    for (let d = 1; d <= radius; d++) {
      for (const [c, r] of [
        [cx + d, cz],
        [cx - d, cz],
        [cx, cz + d],
        [cx, cz - d],
      ]) {
        if (c >= 0 && c < COMBAT_COLS && r >= 0 && r < COMBAT_ROWS) {
          tiles.push({ col: c, row: r });
        }
      }
    }
    return tiles;
  }

  private buildBoxTiles(cx: number, cz: number, radius: number): Array<{ col: number; row: number }> {
    const tiles: Array<{ col: number; row: number }> = [];
    for (let dc = -radius; dc <= radius; dc++) {
      for (let dr = -radius; dr <= radius; dr++) {
        const c = cx + dc;
        const r = cz + dr;
        if (c >= 0 && c < COMBAT_COLS && r >= 0 && r < COMBAT_ROWS) {
          tiles.push({ col: c, row: r });
        }
      }
    }
    return tiles;
  }

  private performStrike(
    attacker: CombatUnit,
    defender: CombatUnit,
    skillMult: number,
    opts: {
      isAoO?: boolean;
      forceFlank?: boolean;
      isRanged?: boolean;
      extraCrit?: number;
      defIgnoreRatio?: number;
      ignoreEngagedPenalty?: boolean;
    } = {}
  ): number {
    if (defender.hp <= 0) return 0;

    if (defender.isTransport) {
      if (defender.rigId === 'cart') {
        this.wheelDelta -= 12;
        this.logs.push({ type: 'damage', unitId: attacker.id, targetId: defender.id, amount: 12, text: `${attacker.name} battered Expedition Cart (-12 Wheel)!` });
      } else {
        this.calmDelta -= 25;
        this.logs.push({ type: 'damage', unitId: attacker.id, targetId: defender.id, amount: 25, text: `${attacker.name} startled Pack Mule (-25 Calm)!` });
      }
      return 0;
    }

    const pos = this.evaluateMeleePositioning(
      attacker,
      defender,
      attacker.col,
      attacker.row,
      Boolean(opts.isRanged),
      Boolean(opts.forceFlank)
    );
    const isFlank = pos.kind !== 'none';
    const flankMult = pos.bonusMult;

    let bonusMult = attacker.allSkillDmgMult;
    let bossPassiveMitigated = false;
    let isGlancing = false;
    if (attacker.team === 'ally' && defender.isBoss) {
      bonusMult *= attacker.bossDmgMult;
    }
    if (defender.monsterKind === 'boss_maw' && !isFlank && !this.hasStatus(defender, 'marked')) {
      bonusMult *= 0.8;
      bossPassiveMitigated = true;
    } else if (defender.monsterKind === 'boss_warrok' && !this.hasStatus(defender, 'marked')) {
      bonusMult *= 0.8;
      bossPassiveMitigated = true;
    }
    if (this.isBossFight && this.bossRecommendedLevel > 0) {
      if (attacker.team === 'ally' && !attacker.isTransport && this.bossRecommendedLevel - attacker.level >= 2) {
        bonusMult *= 0.65;
        isGlancing = true;
      } else if (attacker.team === 'enemy' && defender.team === 'ally' && !defender.isTransport && this.bossRecommendedLevel - defender.level >= 2) {
        bonusMult *= 1.3;
      }
    }
    if (this.hasStatus(defender, 'marked')) {
      bonusMult *= 1.35;
    }
    const bulwarkSt = defender.statuses.find((s) => s.kind === 'bulwark');
    if (bulwarkSt) {
      bonusMult *= 1 - (bulwarkSt.magnitude ?? 0.45);
      if (defender.team === 'ally' && this.isEngaged(defender)) {
        this.valorPoints = clamp(this.valorPoints + 1, 0, this.maxValorPoints);
      }
    }

    const rallyBonusCrit = this.hasStatus(attacker, 'rally_buff') ? 0.15 : 0;
    const coreVulnCrit = defender.coreVulnerable ? 0.15 : 0;
    const critChance = clamp(attacker.critBonus + rallyBonusCrit + coreVulnCrit + (opts.extraCrit ?? 0), 0, 0.75);
    const isCrit = this.rng() < critChance;
    const critMult = isCrit ? 1.5 : 1.0;

    const effAtk = this.getEffectiveAtk(attacker);
    const effDef = this.getEffectiveDef(defender) * (1 - (opts.defIgnoreRatio ?? 0));
    const dmg = Math.max(2, Math.round(effAtk * skillMult * flankMult * critMult * bonusMult - effDef * 0.6));

    defender.hp = Math.max(0, defender.hp - dmg);
    this.logs.push({
      type: opts.isAoO ? 'aoo' : 'damage',
      unitId: attacker.id,
      targetId: defender.id,
      amount: dmg,
      crit: isCrit,
      flank: isFlank,
      positionKind: pos.kind,
      positionLabel: pos.label || undefined,
      glancing: isGlancing,
      mitigated: Boolean(bulwarkSt) || bossPassiveMitigated || effDef >= 8,
      text: `${attacker.name} dealt ${dmg}${opts.isAoO ? ' FREE STRIKE!' : ''}${isGlancing ? ' GLANCING' : ''}${isCrit ? ' CRIT' : ''}${pos.label ? ` ${pos.label}` : ''} DMG to ${defender.name}.`,
    });

    if (defender.hp <= 0) {
      this.handleUnitDeath(defender);
    } else {
      this.checkBossEnrage(defender);
    }
    return dmg;
  }

  private checkBossEnrage(unit: CombatUnit): void {
    if (unit.hp <= 0) return;
    if (unit.monsterKind === 'boss_mutant' && !unit.phase2 && unit.hp < unit.maxHp * 0.5) {
      unit.phase2 = true;
      unit.coreVulnerable = true;
      this.logs.push({
        type: 'phase_shift',
        unitId: unit.id,
        targetId: unit.id,
        text: `PHASE II: CORE EXPOSED! (+20% ATK)`,
      });
      return;
    }
    if (
      (unit.monsterKind === 'boss_maw' || unit.monsterKind === 'boss_warrok') &&
      !unit.enraged &&
      unit.hp < unit.maxHp * 0.5
    ) {
      unit.enraged = true;
      this.logs.push({
        type: 'enrage',
        unitId: unit.id,
        targetId: unit.id,
        text: `${unit.name} ENRAGED! +15% ATK`,
      });
    }
  }

  private applyDirectDamage(
    target: CombatUnit,
    rawDmg: number,
    label: string,
    dotKind?: 'burn' | 'blighted' | 'bleed' | 'spore'
  ): void {
    if (target.hp <= 0) return;
    target.hp = Math.max(0, target.hp - rawDmg);
    this.logs.push({
      type: 'damage',
      targetId: target.id,
      amount: rawDmg,
      dotKind,
      text: `${target.name} took ${rawDmg} ${label} DMG.`,
    });
    if (target.hp <= 0) {
      this.handleUnitDeath(target);
    } else {
      this.checkBossEnrage(target);
    }
  }

  private healUnit(target: CombatUnit, rawHeal: number): number {
    if (target.hp <= 0 || target.isTransport) return 0;
    const mult = this.hasStatus(target, 'blighted') ? 0.6 : 1.0;
    const healed = Math.max(1, Math.round(rawHeal * mult));
    const prev = target.hp;
    target.hp = Math.min(target.maxHp, target.hp + healed);
    const actual = target.hp - prev;
    this.logs.push({
      type: 'heal',
      targetId: target.id,
      amount: actual,
      text: `${target.name} healed +${actual} HP.`,
    });
    return actual;
  }

  private handleUnitDeath(unit: CombatUnit): void {
    unit.pendingTell = null;
    unit.engagedWith.clear();
    for (const u of this.units) u.engagedWith.delete(unit.id);
    this.logs.push({
      type: 'death',
      unitId: unit.id,
      col: unit.col,
      row: unit.row,
      text: `${unit.name} fell in battle!`,
    });

    // Parasite death spore burst (r=1)
    if (unit.team === 'enemy' && unit.monsterKind === 'parasite') {
      for (const a of this.units) {
        if (a.team === 'ally' && !a.isTransport && a.hp > 0 && manhattan(a.col, a.row, unit.col, unit.row) <= 1) {
          this.applyDirectDamage(a, 8, 'Spore Burst', 'spore');
          if (a.hp > 0) this.applyStatus(a, 'blighted', 2);
        }
      }
    }
  }

  private cancelTellOn(target: CombatUnit, by: CombatUnit | undefined, skillName: string): void {
    if (!target.pendingTell) return;
    this.logs.push({
      type: 'tell_cancel',
      unitId: by?.id,
      targetId: target.id,
      text: `${by?.name ?? 'Party'}'s ${skillName} interrupted ${target.name}'s ${target.pendingTell.name}!`,
    });
    target.pendingTell = null;
    if (target.isBoss && target.hp > 0) {
      this.applyStatus(target, 'marked', 2);
    }
  }

  private tryPushUnit(unit: CombatUnit, dc: number, dr: number, steps: number): void {
    for (let i = 0; i < steps; i++) {
      const nc = unit.col + dc;
      const nr = unit.row + dr;
      if (this.isTileBlockedForMovement(nc, nr, unit.id)) break;
      unit.col = nc;
      unit.row = nr;
    }
  }

  private findAdjacentFreeTile(target: CombatUnit): { col: number; row: number } | null {
    for (const [dc, dr] of [
      [0, 1],
      [1, 0],
      [-1, 0],
      [0, -1],
    ]) {
      const nc = target.col + dc;
      const nr = target.row + dr;
      if (!this.isTileBlockedForMovement(nc, nr)) return { col: nc, row: nr };
    }
    return null;
  }

  private findAdjacentFreeTileOpposite(target: CombatUnit, from: CombatUnit): { col: number; row: number } | null {
    const prefC = target.col + Math.sign(target.col - from.col);
    const prefR = target.row + Math.sign(target.row - from.row);
    if (!this.isTileBlockedForMovement(prefC, prefR, from.id)) {
      return { col: prefC, row: prefR };
    }
    return this.findAdjacentFreeTile(target);
  }

  private refreshEngagements(): void {
    for (const u of this.units) u.engagedWith.clear();
    const allies = this.units.filter((u) => u.team === 'ally' && !u.isTransport && u.hp > 0);
    const enemies = this.units.filter((u) => u.team === 'enemy' && u.hp > 0);
    for (const a of allies) {
      for (const e of enemies) {
        if (manhattan(a.col, a.row, e.col, e.row) === 1) {
          a.engagedWith.add(e.id);
          e.engagedWith.add(a.id);
        }
      }
    }
  }

  public checkVictoryOrDefeat(): void {
    if (this.outcome !== 'active') return;
    const livingAllies = this.units.filter((u) => u.team === 'ally' && !u.isTransport && u.hp > 0);
    const livingEnemies = this.units.filter((u) => u.team === 'enemy' && u.hp > 0);

    if (livingEnemies.length === 0) {
      this.outcome = 'victory';
      this.lastResult = this.buildCombatResult('victory');
      this.logs.push({ type: 'victory', text: `Victory! Earned ${this.lastResult.xpEarnedLiving} XP.` });
    } else if (livingAllies.length === 0) {
      this.outcome = 'defeat';
      this.lastResult = this.buildCombatResult('defeat');
      this.logs.push({ type: 'defeat', text: 'The expedition squad collapsed!' });
    }
  }

  private buildCombatResult(outcome: 'victory' | 'defeat' | 'fled'): CombatResult {
    const allies = this.units.filter((u) => u.team === 'ally' && !u.isTransport);
    const enemies = this.units.filter((u) => u.team === 'enemy');
    const slain = enemies.filter((e) => e.hp <= 0).length;

    let xpMult = 1.0;
    let antiFarmApplied = false;
    let xpEarnedLiving = 0;
    let xpEarnedDowned = 0;
    let silverReward = 0;
    const lootItems: Array<{ itemId: string; qty: number }> = [];
    let creepDelta = 0;

    if (outcome === 'victory') {
      const baseSum = enemies.reduce((s, e) => s + e.baseXp, 0);
      xpMult =
        this.riskTier === 'lair'
          ? 1.4
          : this.riskTier === 'veteran' || this.riskTier === 'pursuit'
            ? 1.25
            : this.riskTier === 'stalker'
              ? 1.35
              : 1.0;

      const avgLv = allies.reduce((s, a) => s + a.level, 0) / Math.max(1, allies.length);
      if (avgLv >= ZONE_RECOMMENDED_LEVEL[this.zone] + 3) {
        xpMult *= 0.5;
        antiFarmApplied = true;
      }

      xpEarnedLiving = Math.round(baseSum * xpMult);
      xpEarnedDowned = Math.round(xpEarnedLiving * 0.5);

      if (this.gatekeeperId === 'z1') {
        silverReward = 45;
        creepDelta = -12;
        lootItems.push({ itemId: 'broken_relic', qty: 1 }, { itemId: 'war_salvage', qty: 2 });
      } else if (this.gatekeeperId === 'z2') {
        silverReward = 75;
        creepDelta = -12;
        lootItems.push({ itemId: 'broken_grand_relic', qty: 1 }, { itemId: 'raw_blight_crystal', qty: 1 });
      } else if (this.isFinalBoss) {
        silverReward = 120;
        creepDelta = -15;
        lootItems.push({ itemId: 'blight_core', qty: 1 }, { itemId: 'broken_grand_relic', qty: 1 });
      } else if (this.pursuitId || this.riskTier === 'pursuit') {
        silverReward = 25 + this.zone * 8;
        creepDelta = -5;
        lootItems.push({ itemId: 'war_salvage', qty: 2 });
      } else if (this.riskTier === 'lair') {
        silverReward = 20 + this.zone * 5;
        lootItems.push({ itemId: 'war_salvage', qty: 2 });
        if (this.zone >= 2) {
          lootItems.push({ itemId: 'broken_grand_relic', qty: 1 });
        }
      } else {
        const baseSilver = 8 + this.zone * 5;
        silverReward = this.riskTier === 'stalker' ? baseSilver * 2 : baseSilver;
        if (this.riskTier === 'veteran') {
          lootItems.push({ itemId: 'war_salvage', qty: 1 });
        }
        if (this.rng() < 0.45) {
          lootItems.push({ itemId: this.zone === 1 ? 'provisions' : 'wild_herbs', qty: 1 });
        }
      }
    }

    const crewOutcomes = allies.map((a) => {
      const earned = outcome === 'victory' ? (a.hp > 0 ? xpEarnedLiving : xpEarnedDowned) : 0;
      const tmp = { id: a.specialistId!, level: a.level, xp: a.xp, hp: a.hp, maxHp: a.maxHp };
      const xpRes = applyCrewXpToState(tmp, earned);
      let finalHp = tmp.hp;
      let revived = false;
      if (outcome === 'victory' && finalHp <= 0) {
        finalHp = Math.max(1, Math.round(tmp.maxHp * 0.15));
        revived = true;
      }
      return {
        id: a.specialistId!,
        hp: finalHp,
        blighted: this.hasStatus(a, 'blighted'),
        xpAdded: xpRes.xpAdded,
        oldLevel: xpRes.oldLevel,
        newLevel: xpRes.newLevel,
        unlockedMilestones: xpRes.unlockedMilestones,
        revived,
      };
    });

    return {
      outcome,
      zone: this.zone,
      riskTier: this.riskTier,
      patrolId: this.patrolId,
      lairId: this.lairId,
      pursuitId: this.pursuitId,
      gatekeeperId: this.gatekeeperId,
      isFinalBoss: this.isFinalBoss,
      roundsElapsed: this.round,
      vpRemaining: this.valorPoints,
      xpEarnedLiving,
      xpEarnedDowned,
      xpMultiplier: xpMult,
      antiFarmApplied,
      silverReward,
      lootItems,
      creepDelta,
      wheelDelta: this.wheelDelta,
      calmDelta: this.calmDelta,
      crewOutcomes,
      enemiesSlain: slain,
    };
  }
}
