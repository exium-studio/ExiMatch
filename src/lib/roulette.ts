import { buildSeededSlotOrder, getKnockoutRoundLabel, type KnockoutEntry } from './bracket';
import type { AuditLog, DrawMode, DrawSpinPayload, Team } from './types';

export interface PoolTurnSlot {
  pool: string;
  position: number;
  slotCode: string;
}

export interface KnockoutSlotInfo {
  rank: number;
  matchNumber: number;
  side: 'A' | 'B';
  slotCode: string;
  label: string;
  isBye: boolean;
  team: Team | null;
}

export interface KnockoutInitialMatchView {
  matchNumber: number;
  label: string;
  slotA: KnockoutSlotInfo;
  slotB: KnockoutSlotInfo;
  isByeMatch: boolean;
}

export interface KnockoutTurnInfo extends KnockoutSlotInfo {
  opponentLabel: string;
}

export interface KnockoutInitialPlan {
  expectedCount: number;
  bracketSize: number;
  roundLabel: string;
  matchCount: number;
  matches: KnockoutInitialMatchView[];
  nextTurn: KnockoutTurnInfo | null;
}

/**
 * Determine which Pool & Position slot is drawn next using round-robin pool order:
 * A1, B1, C1, then A2, B2, C2... (matches server-side roulette slot logic).
 */
export function getNextPoolSlot(
  poolLetters: string[],
  drawnTeams: Array<Pick<Team, 'pool'>>
): PoolTurnSlot | null {
  if (poolLetters.length === 0) return null;

  const counts = poolLetters.map((pool) => ({
    pool,
    count: drawnTeams.filter((t) => t.pool === pool).length,
  }));

  counts.sort((a, b) => a.count - b.count || a.pool.localeCompare(b.pool));
  const next = counts[0];
  const position = next.count + 1;
  return {
    pool: next.pool,
    position,
    slotCode: `${next.pool}${position}`,
  };
}

/**
 * Compute expected number of paired teams for a knockout bracket draw.
 * In individual draw mode, pairs 2 single players per slot.
 */
export function getExpectedKnockoutTeamCount(
  categoryTeams: Team[],
  drawMode: DrawMode
): number {
  const drawnCount = categoryTeams.filter((t) => t.pool !== null).length;
  const undrawn = categoryTeams.filter((t) => t.pool === null);

  if (
    drawMode === 'individual' &&
    undrawn.length >= 2 &&
    undrawn.every((t) => !t.player2 || t.player2 === '-')
  ) {
    return drawnCount + Math.ceil(undrawn.length / 2);
  }

  return categoryTeams.length;
}

/**
 * Build initial Round-1 knockout bracket slots & identify the next bracket slot to be drawn.
 * Uses buildSeededSlotOrder so BYEs always pair against top slots and never BYE vs BYE.
 */
export function buildKnockoutInitialPlan(
  categoryTeams: Team[],
  drawMode: DrawMode = 'pair'
): KnockoutInitialPlan {
  const expectedCount = getExpectedKnockoutTeamCount(categoryTeams, drawMode);
  if (expectedCount < 2) {
    return {
      expectedCount,
      bracketSize: 2,
      roundLabel: 'Final',
      matchCount: 0,
      matches: [],
      nextTurn: null,
    };
  }

  let bracketSize = 2;
  while (bracketSize < expectedCount) {
    bracketSize *= 2;
  }

  const slotOrder = buildSeededSlotOrder(bracketSize);
  const roundLabel = getKnockoutRoundLabel(bracketSize);
  const matchCount = bracketSize / 2;

  const drawnTeams = categoryTeams
    .filter((t) => t.pool !== null && t.poolPosition !== null)
    .sort((a, b) => (a.poolPosition ?? 999) - (b.poolPosition ?? 999));

  const teamByRank = new Map<number, Team>();
  drawnTeams.forEach((t, idx) => {
    const rank = t.pool === 'KO' && t.poolPosition ? t.poolPosition : idx + 1;
    teamByRank.set(rank, t);
  });

  const matches: KnockoutInitialMatchView[] = [];
  const slotByRank = new Map<number, { info: KnockoutSlotInfo; opponent: KnockoutSlotInfo }>();

  for (let i = 0; i < matchCount; i++) {
    const matchNumber = i + 1;
    const label = matchCount === 1 ? roundLabel : `${roundLabel} ${matchNumber}`;
    const rankA = slotOrder[i * 2];
    const rankB = slotOrder[i * 2 + 1];

    const slotA: KnockoutSlotInfo = {
      rank: rankA,
      matchNumber,
      side: 'A',
      slotCode: `#${rankA}`,
      label: `${label} · Sisi A`,
      isBye: rankA > expectedCount,
      team: rankA <= expectedCount ? teamByRank.get(rankA) ?? null : null,
    };

    const slotB: KnockoutSlotInfo = {
      rank: rankB,
      matchNumber,
      side: 'B',
      slotCode: `#${rankB}`,
      label: `${label} · Sisi B`,
      isBye: rankB > expectedCount,
      team: rankB <= expectedCount ? teamByRank.get(rankB) ?? null : null,
    };

    slotByRank.set(rankA, { info: slotA, opponent: slotB });
    slotByRank.set(rankB, { info: slotB, opponent: slotA });

    matches.push({
      matchNumber,
      label,
      slotA,
      slotB,
      isByeMatch: slotA.isBye || slotB.isBye,
    });
  }

  let nextTurn: KnockoutTurnInfo | null = null;
  const undrawnCount = categoryTeams.filter((t) => t.pool === null).length;
  if (undrawnCount > 0) {
    let nextRank: number | null = null;
    for (let r = 1; r <= expectedCount; r++) {
      if (!teamByRank.has(r)) {
        nextRank = r;
        break;
      }
    }
    if (nextRank !== null) {
      const found = slotByRank.get(nextRank);
      if (found) {
        const opp = found.opponent;
        const opponentLabel = opp.isBye
          ? 'BYE (Lolos Otomatis)'
          : opp.team
          ? opp.team.name
          : `Slot ${opp.slotCode}`;
        nextTurn = {
          ...found.info,
          opponentLabel,
        };
      }
    }
  }

  return {
    expectedCount,
    bracketSize,
    roundLabel,
    matchCount,
    matches,
    nextTurn,
  };
}

/**
 * Convert roulette-drawn knockout teams (plus remaining undrawn placeholders)
 * into ordered KnockoutEntry[] so Round 1..Final bracket stays synced with every spin.
 */
export function buildKnockoutEntriesFromDraw(
  categoryTeams: Team[],
  drawMode: DrawMode = 'pair'
): KnockoutEntry[] {
  const expectedCount = getExpectedKnockoutTeamCount(categoryTeams, drawMode);
  if (expectedCount < 2) return [];

  const drawn = categoryTeams
    .filter((t) => t.pool !== null)
    .sort((a, b) => (a.poolPosition ?? 999) - (b.poolPosition ?? 999));

  const byRank = new Map<number, Team>();
  drawn.forEach((t, idx) => {
    const rank = t.pool === 'KO' && t.poolPosition ? t.poolPosition : idx + 1;
    byRank.set(rank, t);
  });

  const entries: KnockoutEntry[] = [];
  for (let rank = 1; rank <= expectedCount; rank++) {
    const team = byRank.get(rank);
    if (team) {
      entries.push({ teamId: team.id, label: team.name, seed: rank });
    } else {
      entries.push({ teamId: null, label: 'Menunggu Undian', seed: rank });
    }
  }
  return entries;
}

/**
 * Suspenseful ease-out curve for roulette wheel rotation.
 * Spins fast initially, then lingers across final slices during the closing ~2 seconds.
 */
export function computeSuspenseProgress(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - clamped, 3.8);
}

/**
 * Prevent premature pool or bracket spoilers while the roulette wheel is still spinning.
 * Keeps newly assigned team unplaced until the wheel fully stops.
 */
export function maskActiveSpinTeams(
  teams: Team[],
  activeDraw: DrawSpinPayload | null,
  isRevealed: boolean
): Team[] {
  if (!activeDraw || isRevealed) return teams;
  if (activeDraw.drawMode !== 'pair') return teams;

  return teams.map((t) =>
    t.id === activeDraw.selectedTeamId
      ? { ...t, pool: null, poolPosition: null }
      : t
  );
}

/**
 * Hide the audit log entry for an in-flight draw until the roulette animation finishes.
 */
export function filterAuditLogsDuringSpin(
  logs: AuditLog[],
  activeDraw: DrawSpinPayload | null,
  isRevealed: boolean
): AuditLog[] {
  if (!activeDraw || isRevealed) return logs;
  const expectedPoolDetail = `${activeDraw.displayLabel} → Pool ${activeDraw.pool}${activeDraw.poolPosition}`;
  const expectedBracketDetail = activeDraw.bracketSlotLabel
    ? `${activeDraw.displayLabel} → ${activeDraw.bracketSlotLabel}`
    : null;
  return logs.filter(
    (log) =>
      !(
        log.action === 'ROULETTE_DRAW' &&
        log.categoryId === activeDraw.categoryId &&
        (log.details === expectedPoolDetail ||
          (expectedBracketDetail !== null && log.details === expectedBracketDetail))
      )
  );
}
