import type { AuditLog, DrawSpinPayload, Team } from './types';

export interface PoolTurnSlot {
  pool: string;
  position: number;
  slotCode: string;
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
 * Suspenseful ease-out curve for roulette wheel rotation.
 * Spins fast initially, then lingers across final slices during the closing ~2 seconds.
 */
export function computeSuspenseProgress(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - clamped, 3.8);
}

/**
 * Prevent premature pool spoilers while the roulette wheel is still spinning.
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
  const expectedDetail = `${activeDraw.displayLabel} → Pool ${activeDraw.pool}${activeDraw.poolPosition}`;
  return logs.filter(
    (log) =>
      !(
        log.action === 'ROULETTE_DRAW' &&
        log.categoryId === activeDraw.categoryId &&
        log.details === expectedDetail
      )
  );
}
