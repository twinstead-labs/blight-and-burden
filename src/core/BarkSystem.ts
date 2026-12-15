import {
  BARKS_53,
  MILESTONE_FALLBACK_TRIGGERS,
  ONE_TIME_TRIGGERS,
  type BarkDefinition,
  type BarkTrigger,
} from '../data/barks53Data.ts';
import type { SpecialistId } from '../data/specialists.ts';

export const AMBIENT_COOLDOWN_MIN_MS = 22_000;
export const AMBIENT_COOLDOWN_MAX_MS = 30_000;
export const MIN_POST_BARK_GAP_MS = 3_000;
export const DEFAULT_BARK_DURATION_MS = 4_000;
export const BARK_AUDIO_TAIL_MS = 700;

export interface ActiveBarkState {
  bark: BarkDefinition;
  startedAtMs: number;
  expiresAtMs: number;
}

export class BarkSystem {
  private seenBarkIds: Set<string>;
  private readonly rng: () => number;

  private activeBark: ActiveBarkState | null = null;
  private suppressed = false;
  private lastBarkEndedAtMs = -Infinity;
  private nextAmbientAllowedAtMs = 0;
  private lastAmbientBarkId: string | null = null;

  constructor(seenBarkIds: Set<string> = new Set(), rng: () => number = Math.random) {
    this.seenBarkIds = seenBarkIds;
    this.rng = rng;
  }

  public bindSeenSet(seenBarkIds: Set<string>): void {
    this.seenBarkIds = seenBarkIds;
  }

  public getSeenBarkIds(): ReadonlySet<string> {
    return this.seenBarkIds;
  }

  public getActiveBark(): ActiveBarkState | null {
    return this.activeBark;
  }

  public isSuppressed(): boolean {
    return this.suppressed;
  }

  public getNextAmbientAllowedAtMs(): number {
    return this.nextAmbientAllowedAtMs;
  }

  public setSuppressed(suppressed: boolean, nowMs: number): boolean {
    this.suppressed = suppressed;
    if (suppressed && this.activeBark) {
      this.activeBark = null;
      this.lastBarkEndedAtMs = nowMs;
      return true;
    }
    return false;
  }

  public clearActive(nowMs: number): boolean {
    if (!this.activeBark) return false;
    this.activeBark = null;
    this.lastBarkEndedAtMs = nowMs;
    return true;
  }

  public tick(nowMs: number): boolean {
    if (!this.activeBark) return false;
    if (nowMs >= this.activeBark.expiresAtMs) {
      this.activeBark = null;
      this.lastBarkEndedAtMs = nowMs;
      return true;
    }
    return false;
  }

  public extendActiveDuration(audioDurationMs: number, nowMs: number): void {
    if (!this.activeBark || !Number.isFinite(audioDurationMs) || audioDurationMs <= 0) return;
    const totalMs = Math.min(8200, Math.max(3200, Math.round(audioDurationMs + BARK_AUDIO_TAIL_MS)));
    this.activeBark.expiresAtMs = Math.max(nowMs + 900, this.activeBark.startedAtMs + totalMs);
  }

  public tryTrigger(
    trigger: BarkTrigger,
    activeRoles: ReadonlySet<SpecialistId>,
    nowMs: number
  ): BarkDefinition | null {
    if (this.suppressed || this.activeBark !== null) {
      return null;
    }

    const isMilestone = ONE_TIME_TRIGGERS.has(trigger);

    if (isMilestone) {
      const milestoneKey = `milestone:${trigger}`;
      if (this.seenBarkIds.has(milestoneKey)) return null;
      if (nowMs - this.lastBarkEndedAtMs < MIN_POST_BARK_GAP_MS) {
        return null;
      }

      const chosen = this.pickMilestoneCandidate(trigger, activeRoles);
      if (!chosen) return null;

      this.seenBarkIds.add(milestoneKey);
      this.seenBarkIds.add(chosen.id);
      this.activeBark = {
        bark: chosen,
        startedAtMs: nowMs,
        expiresAtMs: nowMs + DEFAULT_BARK_DURATION_MS,
      };
      return chosen;
    }

    if (nowMs < this.nextAmbientAllowedAtMs) return null;
    if (nowMs - this.lastBarkEndedAtMs < MIN_POST_BARK_GAP_MS) return null;

    const candidates = BARKS_53.filter(
      (b) => !b.oneTime && b.trigger === trigger && activeRoles.has(b.role)
    );
    if (candidates.length === 0) return null;

    const nonRepeat =
      candidates.length > 1
        ? candidates.filter((c) => c.id !== this.lastAmbientBarkId)
        : candidates;
    const pool = nonRepeat.length > 0 ? nonRepeat : candidates;
    const picked = pool[Math.floor(Math.max(0, Math.min(0.999999, this.rng())) * pool.length)];

    this.lastAmbientBarkId = picked.id;
    const cooldownMs =
      AMBIENT_COOLDOWN_MIN_MS +
      Math.round(Math.max(0, Math.min(1, this.rng())) * (AMBIENT_COOLDOWN_MAX_MS - AMBIENT_COOLDOWN_MIN_MS));
    this.nextAmbientAllowedAtMs = nowMs + cooldownMs;
    this.activeBark = {
      bark: picked,
      startedAtMs: nowMs,
      expiresAtMs: nowMs + DEFAULT_BARK_DURATION_MS,
    };
    return picked;
  }

  private pickMilestoneCandidate(
    trigger: BarkTrigger,
    activeRoles: ReadonlySet<SpecialistId>
  ): BarkDefinition | null {
    const direct = BARKS_53.filter(
      (b) =>
        b.oneTime &&
        b.trigger === trigger &&
        activeRoles.has(b.role) &&
        !this.seenBarkIds.has(b.id)
    );
    if (direct.length > 0) {
      // Prefer recruited specialists (Pip / Tamsin) over core crew when present & eligible
      const recruitedSpecial = direct.find((d) => d.role === 'scout' || d.role === 'tinker');
      if (recruitedSpecial) return recruitedSpecial;
      return direct[Math.floor(Math.max(0, Math.min(0.999999, this.rng())) * direct.length)];
    }

    const fallbackTrigger = MILESTONE_FALLBACK_TRIGGERS[trigger];
    if (!fallbackTrigger) return null;

    const fallbacks = BARKS_53.filter(
      (b) =>
        b.trigger === fallbackTrigger &&
        activeRoles.has(b.role) &&
        !this.seenBarkIds.has(b.id)
    );
    if (fallbacks.length === 0) return null;
    return fallbacks[0];
  }

  public reset(): void {
    this.activeBark = null;
    this.seenBarkIds.clear();
    this.lastBarkEndedAtMs = -Infinity;
    this.nextAmbientAllowedAtMs = 0;
    this.lastAmbientBarkId = null;
  }
}
