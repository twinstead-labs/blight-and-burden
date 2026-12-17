export const DAY_LENGTH_SECONDS = 480; // 8 real minutes of march = 24 in-game hours
export const START_TIME_HOURS = 8.5; // Day 1 starts at 08:30 (Morning)

export type DayPhase = 'morning' | 'day' | 'dusk' | 'night';

const DEBUG_PHASE_CYCLE: readonly number[] = [8.5, 13.0, 18.75, 22.5];

export interface TimeLightingParams {
  phase: DayPhase;
  sunHex: number;
  sunInt: number;
  sunAzimX: number;
  sunElevY: number;
  sunAzimZ: number;
  skyHex: number;
  gndHex: number;
  hemiInt: number;
  fogHex: number;
  fogDensityMult: number;
  environmentIntensity: number;
  nightFactor: number;
  torchOn: boolean;
}

function lerpHex(hexA: number, hexB: number, t: number): number {
  const k = Math.max(0, Math.min(1, t));
  const ar = (hexA >> 16) & 0xff;
  const ag = (hexA >> 8) & 0xff;
  const ab = hexA & 0xff;
  const br = (hexB >> 16) & 0xff;
  const bg = (hexB >> 8) & 0xff;
  const bb = hexB & 0xff;
  const r = Math.round(ar + (br - ar) * k);
  const g = Math.round(ag + (bg - ag) * k);
  const b = Math.round(ab + (bb - ab) * k);
  return (r << 16) | (g << 8) | b;
}

export function computeTimeLightingParams(timeHours: number): TimeLightingParams {
  const h = ((timeHours % 24) + 24) % 24;
  if (h >= 6 && h < 12) {
    const t = (h - 6) / 6;
    return {
      phase: 'morning',
      sunHex: lerpHex(0xffcb8e, 0xffe2bc, t),
      sunInt: 2.18 + t * 0.18,
      sunAzimX: 56 - t * 6,
      sunElevY: 15.8 + t * 5.2,
      sunAzimZ: -20 + t * 8,
      skyHex: 0x9ab0c8,
      gndHex: 0x453e34,
      hemiInt: 0.86,
      fogHex: 0x90a4b4,
      fogDensityMult: 0.92,
      environmentIntensity: 0.31,
      nightFactor: 0,
      torchOn: false,
    };
  }
  if (h >= 12 && h < 17) {
    const t = (h - 12) / 5;
    return {
      phase: 'day',
      sunHex: 0xffe5c2,
      sunInt: 2.38,
      sunAzimX: 48 - t * 10,
      sunElevY: 35.6 - t * 3.8,
      sunAzimZ: -12 + t * 20,
      skyHex: 0x8094a6,
      gndHex: 0x3e382f,
      hemiInt: 0.90,
      fogHex: 0x869aa9,
      fogDensityMult: 0.88,
      environmentIntensity: 0.28,
      nightFactor: 0,
      torchOn: false,
    };
  }
  if (h >= 17 && h < 20) {
    const t = (h - 17) / 3;
    return {
      phase: 'dusk',
      sunHex: lerpHex(0xe88a45, 0xb85236, t),
      sunInt: 1.75 - t * 0.55,
      sunAzimX: -48 - t * 10,
      sunElevY: 14.5 - t * 5.0,
      sunAzimZ: 18,
      skyHex: lerpHex(0x8a6d6e, 0x3c344f, t),
      gndHex: lerpHex(0x45352e, 0x201e2e, t),
      hemiInt: 0.68 - t * 0.20,
      fogHex: lerpHex(0x74595e, 0x25283d, t),
      fogDensityMult: 1.06 + t * 0.12,
      environmentIntensity: 0.27 - t * 0.03,
      nightFactor: 0.25 + t * 0.5,
      torchOn: true,
    };
  }
  return {
    phase: 'night',
    sunHex: 0x5b7394,
    sunInt: 1.30,
    sunAzimX: -32,
    sunElevY: 34,
    sunAzimZ: -24,
    skyHex: 0x4a6896,
    gndHex: 0x222e42,
    hemiInt: 0.58,
    fogHex: 0x192536,
    fogDensityMult: 1.14,
    environmentIntensity: 0.29,
    nightFactor: 1,
    torchOn: true,
  };
}

export interface TimeStepResult {
  phaseChanged: boolean;
  dayChanged: boolean;
  minuteChanged: boolean;
  crossedDawn: boolean;
  crossedNight: boolean;
}

export interface ProjectedClock {
  day: number;
  timeHours: number;
  daysCrossed: number;
  dawnsCrossed: number;
  crossedNight: boolean;
  formattedTime: string;
}

export function formatClockHours(timeHours: number): string {
  const totalMinutes = Math.floor((((timeHours % 24) + 24) % 24) * 60);
  const hh = Math.floor(totalMinutes / 60) % 24;
  const mm = totalMinutes % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function computeHoursUntilDawn(timeHours: number): number {
  const h = ((timeHours % 24) + 24) % 24;
  if (h < 5.95) return Math.max(0.5, 6.0 - h);
  return 24.0 - h + 6.0;
}

export function projectTimeAfterHours(
  startDay: number,
  startTimeHours: number,
  hoursToAdd: number
): ProjectedClock {
  const safeHours = Math.max(0, hoursToAdd);
  const hNorm = ((startTimeHours % 24) + 24) % 24;
  const tStart = (Math.max(1, startDay) - 1) * 24 + hNorm;
  const tEnd = tStart + safeHours;
  const endDay = Math.floor(tEnd / 24) + 1;
  const endHour = ((tEnd % 24) + 24) % 24;

  const dawnsCrossed = Math.max(0, Math.floor((tEnd - 6) / 24) - Math.floor((tStart - 6) / 24));
  const crossedNight = Math.floor((tEnd - 20) / 24) > Math.floor((tStart - 20) / 24);

  return {
    day: endDay,
    timeHours: endHour,
    daysCrossed: Math.max(0, endDay - Math.max(1, startDay)),
    dawnsCrossed,
    crossedNight,
    formattedTime: formatClockHours(endHour),
  };
}

export class TimeSystem {
  public day = 1;
  public timeHours: number = START_TIME_HOURS;

  public getPhase(): DayPhase {
    const h = this.timeHours;
    if (h >= 6 && h < 12) return 'morning';
    if (h >= 12 && h < 18) return 'day';
    if (h >= 18 && h < 20) return 'dusk';
    return 'night';
  }

  public getPhaseLabel(): string {
    const phase = this.getPhase();
    if (phase === 'morning') return 'Morning';
    if (phase === 'day') return 'Day';
    if (phase === 'dusk') return 'Dusk';
    return 'Night';
  }

  public isNight(): boolean {
    return this.timeHours >= 20 || this.timeHours < 6;
  }

  public getFormattedTime(): string {
    return formatClockHours(this.timeHours);
  }

  public getVisionMultiplier(): number {
    const h = this.timeHours;
    if (h >= 6.5 && h < 18.0) return 1.0;
    if (h >= 18.0 && h < 20.0) {
      const t = (h - 18.0) / 2.0;
      return 1.0 - t * 0.38;
    }
    if (h >= 5.0 && h < 6.5) {
      const t = (h - 5.0) / 1.5;
      return 0.62 + t * 0.38;
    }
    return 0.62;
  }

  /**
   * 1.0 in Morning/Day (bright readable FoW), ~0.45 in Dusk, 0.0 at Night (moody contrast).
   */
  public getDayFactor(): number {
    const h = this.timeHours;
    if (h >= 6.0 && h < 18.0) return 1.0;
    if (h >= 18.0 && h < 19.0) return 1.0 - (h - 18.0) * 0.55;
    if (h >= 19.0 && h < 20.0) return 0.45 * (1.0 - (h - 19.0));
    if (h >= 5.0 && h < 6.0) return h - 5.0;
    return 0.0;
  }

  public update(dt: number, paused: boolean): TimeStepResult {
    if (paused || dt <= 0) {
      return { phaseChanged: false, dayChanged: false, minuteChanged: false, crossedDawn: false, crossedNight: false };
    }

    const prevPhase = this.getPhase();
    const prevHour = this.timeHours;
    const prevMinute = Math.floor(this.timeHours * 60);
    const prevDay = this.day;

    this.timeHours += (dt / DAY_LENGTH_SECONDS) * 24;
    const rawHour = this.timeHours;
    while (this.timeHours >= 24) {
      this.timeHours -= 24;
      this.day += 1;
    }

    const crossedDawn = (prevHour < 6 && rawHour >= 6) || (rawHour >= 24 && this.timeHours >= 6);
    const crossedNight = prevHour < 20 && rawHour >= 20;

    const nextPhase = this.getPhase();
    const nextMinute = Math.floor(this.timeHours * 60);
    return {
      phaseChanged: nextPhase !== prevPhase,
      dayChanged: this.day !== prevDay,
      minuteChanged: nextMinute !== prevMinute,
      crossedDawn,
      crossedNight,
    };
  }

  public advanceHours(hours: number): { daysCrossed: number; dawnsCrossed: number; crossedNight: boolean } {
    const projected = projectTimeAfterHours(this.day, this.timeHours, hours);
    this.day = projected.day;
    this.timeHours = projected.timeHours;
    return {
      daysCrossed: projected.daysCrossed,
      dawnsCrossed: projected.dawnsCrossed,
      crossedNight: projected.crossedNight,
    };
  }

  public cycleDebugPhase(): DayPhase {
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < DEBUG_PHASE_CYCLE.length; i++) {
      const d = Math.abs(this.timeHours - DEBUG_PHASE_CYCLE[i]);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    const nextIdx = (bestIdx + 1) % DEBUG_PHASE_CYCLE.length;
    this.timeHours = DEBUG_PHASE_CYCLE[nextIdx];
    return this.getPhase();
  }
}
