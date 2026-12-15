import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CombatEngine,
  computeDotTickDamage,
  describeCombatStatus,
  MAX_CONCURRENT_ALLY_DOTS,
  MAX_DOT_STACKS_PER_KIND,
} from '../CombatEngine.ts';
import { getAttackImpactTiming } from '../../scenes/CombatScene.ts';

describe('Gate 5.4B — Combat Impact Sync, DoT Stack Rebalance, Status Tooltips & Relative Stump Asset', () => {
  it('caps DoT stacks at 2, caps concurrent ally DoTs at 2, avoids runaway damage, and emits dotKind once per round', () => {
    const engine = new CombatEngine({
      zone: 2,
      riskTier: 'road',
      arenaType: 'mire_hollow',
      encounterTitle: 'DoT Balance Audit',
      enemies: ['parasite'],
      party: [
        { id: 'vanguard', name: 'Torin', level: 3, xp: 0, hp: 84, maxHp: 84, stamina: 100, blighted: false },
        { id: 'hunter', name: 'Rowan', level: 3, xp: 0, hp: 64, maxHp: 64, stamina: 100, blighted: false },
        { id: 'cook', name: 'Bramwell', level: 3, xp: 0, hp: 78, maxHp: 78, stamina: 100, blighted: false },
        { id: 'herbalist', name: 'Oona', level: 3, xp: 0, hp: 62, maxHp: 62, stamina: 100, blighted: false },
      ],
      valorPoints: 4,
      transportTier: 'backpack',
      wheelIntegrity: 100,
      muleCalmness: 100,
    });

    const ally = engine.units.find((u) => u.team === 'ally' && !u.isTransport)!;
    const startHp = ally.hp;

    // Repeated applications of same DoT cap at MAX_DOT_STACKS_PER_KIND = 2
    engine.applyStatus(ally, 'blighted', 2);
    engine.applyStatus(ally, 'blighted', 2);
    engine.applyStatus(ally, 'blighted', 3);
    const blightedInst = ally.statuses.find((s) => s.kind === 'blighted')!;
    expect(blightedInst).toBeDefined();
    expect(blightedInst.stacks).toBe(MAX_DOT_STACKS_PER_KIND);
    expect(ally.statuses.filter((s) => s.kind === 'blighted')).toHaveLength(1);

    // Concurrent ally DoTs cap cleanly at MAX_CONCURRENT_ALLY_DOTS = 2
    engine.applyStatus(ally, 'bleed', 2);
    engine.applyStatus(ally, 'burn', 2);
    const activeDots = ally.statuses.filter((s) => s.kind === 'blighted' || s.kind === 'bleed' || s.kind === 'burn');
    expect(activeDots.length).toBeLessThanOrEqual(MAX_CONCURRENT_ALLY_DOTS);

    const expectedTickTotal = activeDots.reduce((sum, st) => sum + computeDotTickDamage(ally, st), 0);
    expect(expectedTickTotal).toBeLessThanOrEqual(16); // Non-lethal, non-runaway per-round total

    // Advance one full round cleanly -> Round 2
    ally.hp = startHp;
    const enemy = engine.units.find((u) => u.team === 'enemy' && u.hp > 0)!;
    engine.applyStatus(enemy, 'stunned', 1);
    const logBeforeRound = engine.logs.length;
    for (let step = 0; step < 8 && engine.round === 1 && engine.outcome === 'active'; step++) {
      const slot = engine.getCurrentTurnSlot();
      if (slot?.team === 'ally') engine.endAllyTurn();
      else engine.executeEnemyTurn();
    }

    expect(engine.round).toBe(2);
    const dotLogs = engine.logs.slice(logBeforeRound).filter((l) => l.targetId === ally.id && l.dotKind);
    expect(dotLogs.length).toBe(activeDots.length);
    const totalApplied = dotLogs.reduce((s, l) => s + (l.amount ?? 0), 0);
    expect(totalApplied).toBe(expectedTickTotal);
    expect(startHp - ally.hp).toBe(expectedTickTotal);
  });

  it('generates readable status badges and tooltips without mutating CombatEngine synchronicity', () => {
    const blightDesc = describeCombatStatus({ kind: 'blighted', rounds: 2, stacks: 2 }, { team: 'ally', maxHp: 80 });
    expect(blightDesc.badgeText).toBe('BLIGHT×2 2t');
    expect(blightDesc.tone).toBe('blight');
    expect(blightDesc.tooltip).toContain('Blighted');
    expect(blightDesc.tooltip).toContain('Blight damage');

    const bulwarkDesc = describeCombatStatus({ kind: 'bulwark', rounds: 1 });
    expect(bulwarkDesc.badgeText).toBe('BULWARK 1t');
    expect(bulwarkDesc.tone).toBe('buff');
    expect(bulwarkDesc.tooltip).toContain('45%');

    const markedDesc = describeCombatStatus({ kind: 'marked', rounds: 2 });
    expect(markedDesc.badgeText).toBe('MARKED 2t');
    expect(markedDesc.tone).toBe('debuff');
    expect(markedDesc.tooltip).toContain('Crit');

    const engineSrc = fs.readFileSync(path.resolve(process.cwd(), 'src', 'core', 'CombatEngine.ts'), 'utf8');
    expect(engineSrc).not.toMatch(/\basync\s+/);
    expect(engineSrc).not.toContain('setTimeout(');
  });

  it('computes calibrated attack impactRatio timings and uses strict relative asset paths', () => {
    const melee = getAttackImpactTiming({
      skillId: 'torin_shield_bash',
      specialistId: 'vanguard',
      isEnemy: false,
      clipDurationS: 0.72,
    });
    expect(melee.isRanged).toBe(false);
    expect(melee.impactRatio).toBeGreaterThanOrEqual(0.42);
    expect(melee.impactRatio).toBeLessThanOrEqual(0.5);
    expect(melee.impactDelayMs).toBeGreaterThanOrEqual(200);

    const rangedNear = getAttackImpactTiming({
      skillId: 'rowan_pinning_shot',
      specialistId: 'hunter',
      isEnemy: false,
      distanceM: 2,
    });
    const rangedFar = getAttackImpactTiming({
      skillId: 'rowan_pinning_shot',
      specialistId: 'hunter',
      isEnemy: false,
      distanceM: 10,
    });
    expect(rangedNear.isRanged).toBe(true);
    expect(rangedFar.impactDelayMs).toBeGreaterThan(rangedNear.impactDelayMs);

    const stumpPath = path.resolve(process.cwd(), 'public', 'assets', 'world', 'biome', 'debris_splintered_stump.glb');
    expect(fs.existsSync(stumpPath)).toBe(true);

    const combatSrc = fs.readFileSync(path.resolve(process.cwd(), 'src', 'scenes', 'CombatScene.ts'), 'utf8');
    expect(combatSrc).toContain('assets/world/biome/debris_splintered_stump.glb');
    expect(combatSrc).not.toMatch(/['"]\/assets\//);
    expect(combatSrc).not.toMatch(/['"]public\/assets\//);

    const instSrc = fs.readFileSync(path.resolve(process.cwd(), 'src', 'scenes', 'InstancedHelper.ts'), 'utf8');
    expect(instSrc).toContain('smoothstep(0.15, 1.5, position.y)');

    const dioramaSrc = fs.readFileSync(path.resolve(process.cwd(), 'src', 'scenes', 'DioramaScene.ts'), 'utf8');
    expect(dioramaSrc).toContain('mod(position + drift - boxOrigin, span)');
  });
});
