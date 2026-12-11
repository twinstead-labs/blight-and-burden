export const DAY_LENGTH_SECONDS = 480; // 8 real minutes of march = 24 in-game hours
export const START_TIME_HOURS = 8.5; // Day 1 starts at 08:30 (Morning)

export type DayPhase = 'morning' | 'day' | 'dusk' | 'night';

const DEBUG_PHASE_CYCLE: readonly number[] = [8.5, 13.5, 18.75, 22.5];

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
