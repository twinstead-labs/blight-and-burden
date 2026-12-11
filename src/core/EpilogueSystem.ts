import { HOMEWARD_PURSUIT_SQUADS } from '../data/combatData.ts';
import type { EpilogueBannerSlotId } from '../data/combatArtSlots.ts';
import { loadFromStorage, type StorageLike } from './SaveManager.ts';
import type { VillageFacilityId } from './VillageEconomy.ts';
import type { WorldProofState } from './WorldProofState.ts';

export type EndingTierId = 'dawn' | 'bastion' | 'ashes';

export interface EpilogueCrewEntry {
  id: string;
  name: string;
  title: string;
  level: number;
  portraitPath: string;
}

export interface EpilogueLedger {
  daysElapsed: number;
  finalBlightCreep: number;
  lairsCleared: number;
  lairsTotal: number;
  specialistsRecruited: number;
  specialistsTotal: number;
  facilitiesRebuilt: number;
  facilitiesTotal: number;
  pursuitsBroken: number;
  pursuitsTotal: number;
  leadLinedShielded: boolean;
}

export interface EpilogueReport {
  tier: EndingTierId;
  bannerSlot: EpilogueBannerSlotId;
  eyebrow: string;
  title: string;
  subtitle: string;
  chronicle: [string, string, string];
  ledger: EpilogueLedger;
  crew: EpilogueCrewEntry[];
}

export interface FallenReport {
  bannerSlot: 'fallen';
  eyebrow: string;
  title: string;
  subtitle: string;
  summary: string;
  daysSurvived: number;
  zonesReached: number;
  lairsCleared: number;
  lairsTotal: number;
  crew: EpilogueCrewEntry[];
}

export interface SafeCheckpointStatus {
  canLoad: boolean;
  reason?: string;
  savedDay?: number;
  savedCreep?: number;
}

const FACILITY_KEYS: readonly VillageFacilityId[] = ['blacksmith', 'apothecary', 'stables', 'wall'];

export function evaluateEpilogue(state: WorldProofState): EpilogueReport {
  const facilitiesRebuilt = FACILITY_KEYS.filter((k) => state.villageLevels[k] >= 1).length;
  const specialistsRecruited = state.party.length;
  const finalBlightCreep = Number(state.blightCreep.toFixed(1));

  let tier: EndingTierId;
  let eyebrow: string;
  let title: string;
  let subtitle: string;

  if (
    finalBlightCreep < 40 &&
    state.leadLinedPartitionInstalled &&
    facilitiesRebuilt >= 2 &&
    specialistsRecruited >= 5
  ) {
    tier = 'dawn';
    eyebrow = 'Golden Ending';
    title = 'DAWN OVER ASHENFORD';
    subtitle = 'The Blight Core sleeps beneath triple-forged lead while sunrise clears the northern ridge.';
  } else if (finalBlightCreep < 75) {
    tier = 'bastion';
    eyebrow = 'Standard Victory';
    title = 'THE HARD-WON BASTION';
    subtitle = 'Ashenford holds the northern gate at heavy cost, turning the tide seven winters after the Endless March.';
  } else {
    tier = 'ashes';
    eyebrow = 'Pyrrhic Victory';
    title = 'ASHES AT THE GATE';
    subtitle = 'The Core was torn from the crater before nightfall, yet spores cling to the ramparts as bells toll victory.';
  }

  const containmentPara = state.leadLinedPartitionInstalled
    ? 'Sealed inside the Blacksmith’s Lead-Lined Partition before the southern descent, the 2×2 Blight Core entered Ashenford’s stone vault without shedding a single mote of amber-violet blight across the garrison courtyard.'
    : 'Borne home without lead shielding, the exposed Blight Core scorched wagon ribs and bled foul spores into the road behind you, forcing Ashenford’s wardens into a desperate lime-and-pitch quarantine at the gate.';

  const hasPip = state.isRecruited('pip') || state.party.some((m) => m.id === 'scout');
  const hasTamsin = state.isRecruited('tamsin') || state.party.some((m) => m.id === 'tinker');
  let legacyTail = '';
  if (hasPip && hasTamsin) {
    legacyTail =
      ' Pip’s scouts reopened the northern forest trails within a week, while Tamsin’s sappers raised timber trusses over every shattered siege bridge.';
  } else if (hasPip) {
    legacyTail =
      ' Pip’s frontier scouts mapped the safe ridgelines through Zone 1 and reopened supply runners toward Valenhold.';
  } else if (hasTamsin) {
    legacyTail =
      ' Tamsin’s sappers turned salvaged siege iron into permanent palisade braces and repaired the broken crossing timber.';
  } else {
    legacyTail =
      ' Though no new specialists swelled their column, the four original survivors forged a legend the frontier will not forget.';
  }

  const crewLegacyPara = `Commander Torin, Marksman Rowan, Field Cook Bramwell, and Herbalist Oona anchored every blood-soaked mile from the crater back to the lantern gate.${legacyTail}`;

  const lvB = state.villageLevels.blacksmith;
  const lvA = state.villageLevels.apothecary;
  const lvS = state.villageLevels.stables;
  const lvW = state.villageLevels.wall;
  const villagePara =
    facilitiesRebuilt === 0
      ? 'Within the walls, Ashenford remains half-ruined Timber and ash — Blacksmith (Lv.0), Apothecary (Lv.0), Stables (Lv.0), and Wall & Watch (Lv.0) await the long peace ahead.'
      : `Ashenford stands ${facilitiesRebuilt >= 3 ? 'proudly restored' : 'patched against the dark'}: Blacksmith (Lv.${lvB}), Apothecary (Lv.${lvA}), Stables (Lv.${lvS}), and Wall & Watch (Lv.${lvW}) anchor the frontier for the next generation.`;

  return {
    tier,
    bannerSlot: tier,
    eyebrow,
    title,
    subtitle,
    chronicle: [containmentPara, crewLegacyPara, villagePara],
    ledger: {
      daysElapsed: state.day,
      finalBlightCreep,
      lairsCleared: state.clearedLairIds.size,
      lairsTotal: state.map.blightLairs.length,
      specialistsRecruited,
      specialistsTotal: 6,
      facilitiesRebuilt,
      facilitiesTotal: 4,
      pursuitsBroken: state.pursuitClearedIds.size,
      pursuitsTotal: HOMEWARD_PURSUIT_SQUADS.length,
      leadLinedShielded: state.leadLinedPartitionInstalled,
    },
    crew: state.party.map((m) => ({
      id: m.id,
      name: m.name,
      title: m.title,
      level: m.level,
      portraitPath: m.portraitPath,
    })),
  };
}

export function evaluateFallenReport(state: WorldProofState): FallenReport {
  const zonesReached =
    state.finalBossDefeated || state.gatekeepersDefeated.z2 || state.partyZ < 360
      ? 3
      : state.gatekeepersDefeated.z1 || state.partyZ < 660
        ? 2
        : 1;

  return {
    bannerSlot: 'fallen',
    eyebrow: 'Blight Creep · 100%',
    title: 'ASHENFORD HAS FALLEN',
    subtitle: 'The timber palisade buckled beneath creeping mire-rot before the Core could be sealed.',
    summary:
      'Lanterns flickered out along the northern gatehouse as the garrison bell fell silent. Load an earlier checkpoint below 100% Creep or muster a fresh expedition.',
    daysSurvived: state.day,
    zonesReached,
    lairsCleared: state.clearedLairIds.size,
    lairsTotal: state.map.blightLairs.length,
    crew: state.party.map((m) => ({
      id: m.id,
      name: m.name,
      title: m.title,
      level: m.level,
      portraitPath: m.portraitPath,
    })),
  };
}

export function canLoadSafeCheckpoint(storage?: StorageLike | null): SafeCheckpointStatus {
  const saved = loadFromStorage(storage);
  if (!saved || saved.blightCreep >= 100) {
    return {
      canLoad: false,
      reason: 'No safe checkpoint below 100% Creep',
    };
  }
  return {
    canLoad: true,
    savedDay: saved.day,
    savedCreep: saved.blightCreep,
  };
}

export function isQaHotkeyAllowed(
  isDev: boolean,
  ev: { ctrlKey: boolean; shiftKey: boolean; altKey: boolean }
): boolean {
  return isDev || (ev.ctrlKey && ev.shiftKey && ev.altKey);
}
