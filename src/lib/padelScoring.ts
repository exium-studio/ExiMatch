import type { Category, DeuceMode, LiveScoreState, Match, MatchSetFormat, PointEvent, ScoringRules, SetScore } from './types';

export const DEFAULT_SCORING_RULES: ScoringRules = {
  matchFormat: '1_set_6',
  targetGames: 6,
  tiebreakAt: 6,
  tiebreakTarget: 7,
  deuceMode: 'golden_point',
};

export function normalizeScoringRules(input?: Partial<ScoringRules>): ScoringRules {
  const format: MatchSetFormat = input?.matchFormat ?? '1_set_6';
  let targetGames = input?.targetGames ?? 6;
  let tiebreakAt = input?.tiebreakAt ?? targetGames;

  if (format === '1_set_4') {
    targetGames = 4;
    tiebreakAt = 4;
  } else if (format === '1_set_6') {
    targetGames = 6;
    tiebreakAt = 6;
  } else if (format === '1_set_9') {
    targetGames = 9;
    tiebreakAt = 8;
  } else if (format === 'best_of_3' || format === 'custom_1_set') {
    targetGames = Math.max(1, Math.min(21, Math.floor(input?.targetGames ?? 6)));
    tiebreakAt = Math.max(1, Math.min(targetGames, Math.floor(input?.tiebreakAt ?? targetGames)));
  }

  return {
    matchFormat: format,
    targetGames,
    tiebreakAt,
    tiebreakTarget: Math.max(5, input?.tiebreakTarget ?? 7),
    deuceMode: (input?.deuceMode ?? 'golden_point') as DeuceMode,
  };
}

export function getEffectiveMatchRules(
  category: Category | undefined,
  match?: Pick<Match, 'stage' | 'roundLabel' | 'scoringOverride'> | null
): ScoringRules {
  if (match?.scoringOverride) {
    return normalizeScoringRules(match.scoringOverride);
  }
  if (!category) {
    return normalizeScoringRules(DEFAULT_SCORING_RULES);
  }
  const overrides = category.roundScoringOverrides ?? {};
  if (match) {
    const key = (match.roundLabel ?? '').toLowerCase();
    if (key.includes('perebutan juara 3') && overrides.third_place) {
      return normalizeScoringRules(overrides.third_place);
    }
    if (
      key.includes('final') &&
      !key.includes('semi') &&
      !key.includes('perempat') &&
      overrides.final
    ) {
      return normalizeScoringRules(overrides.final);
    }
    if (key.includes('semifinal') && overrides.semifinal) {
      return normalizeScoringRules(overrides.semifinal);
    }
    if (key.includes('perempat') && overrides.quarterfinal) {
      return normalizeScoringRules(overrides.quarterfinal);
    }
    if (match.stage === 'knockout' && overrides.knockout) {
      return normalizeScoringRules(overrides.knockout);
    }
    if (match.stage === 'group' && overrides.group) {
      return normalizeScoringRules(overrides.group);
    }
  }
  return normalizeScoringRules(category.defaultScoring);
}

export function formatScoringSummary(rawRules?: ScoringRules | null): string {
  const r = normalizeScoringRules(rawRules ?? undefined);
  const deuce =
    r.deuceMode === 'golden_point'
      ? 'Golden Point'
      : r.deuceMode === 'star_point'
        ? 'Star Point'
        : 'Advantage';
  if (r.matchFormat === 'best_of_3') {
    return `Best of 3 (2 Set · ${r.targetGames} Game) · ${deuce}`;
  }
  if (r.matchFormat === '1_set_9') {
    return `1 Set ke 9 (Pro Set) · ${deuce}`;
  }
  return `1 Set ke ${r.targetGames} Game · ${deuce}`;
}

export function createInitialScoreState(firstServer: 'A' | 'B' = 'A'): LiveScoreState {
  return {
    sets: [],
    currentSet: 0,
    gameA: 0,
    gameB: 0,
    pointA: 0,
    pointB: 0,
    advantage: null,
    deuceCount: 0,
    isTiebreak: false,
    tiebreakA: 0,
    tiebreakB: 0,
    server: firstServer,
    firstServer,
    sideSwitchNeeded: false,
    sideSwitchMessage: null,
    winner: null,
    isFinished: false,
    isWalkover: false,
    pointLog: [],
  };
}

function getSetsNeededToWin(rules: ScoringRules): number {
  return rules.matchFormat === 'best_of_3' ? 2 : 1;
}

function computeTotalCompletedGames(sets: SetScore[], currentGameA: number, currentGameB: number): number {
  let total = currentGameA + currentGameB;
  for (const s of sets) {
    total += s.a + s.b;
  }
  return total;
}

function computeServer(state: LiveScoreState): 'A' | 'B' {
  const totalGamesCompleted = computeTotalCompletedGames(state.sets, state.gameA, state.gameB);
  const baseServer: 'A' | 'B' =
    totalGamesCompleted % 2 === 0 ? state.firstServer : state.firstServer === 'A' ? 'B' : 'A';

  if (!state.isTiebreak) {
    return baseServer;
  }
  const tbPoints = state.tiebreakA + state.tiebreakB;
  if (tbPoints === 0) return baseServer;
  const block = Math.floor((tbPoints + 1) / 2);
  return block % 2 === 0 ? baseServer : baseServer === 'A' ? 'B' : 'A';
}

function completeGame(
  next: LiveScoreState,
  gameWinner: 'A' | 'B',
  rules: ScoringRules,
  tiebreakScore?: { a: number; b: number }
): void {
  if (gameWinner === 'A') next.gameA += 1;
  else next.gameB += 1;

  next.pointA = 0;
  next.pointB = 0;
  next.advantage = null;
  next.deuceCount = 0;
  next.isTiebreak = false;
  next.tiebreakA = 0;
  next.tiebreakB = 0;

  const target = rules.targetGames;
  const tbAt = rules.tiebreakAt;
  const a = next.gameA;
  const b = next.gameB;

  const setWonByTiebreak = Boolean(tiebreakScore);
  const setWonNormally =
    (a >= target && a - b >= 2) ||
    (b >= target && b - a >= 2) ||
    (tbAt < target && ((a === target && b <= tbAt) || (b === target && a <= tbAt)));

  if (setWonByTiebreak || setWonNormally) {
    const completedSet: SetScore = tiebreakScore ? { a, b, tiebreak: tiebreakScore } : { a, b };
    next.sets = [...next.sets, completedSet];
    next.gameA = 0;
    next.gameB = 0;

    const setsWonA = next.sets.filter((s) => s.a > s.b).length;
    const setsWonB = next.sets.filter((s) => s.b > s.a).length;
    const needed = getSetsNeededToWin(rules);

    if (setsWonA >= needed) {
      next.winner = 'A';
      next.isFinished = true;
      next.sideSwitchNeeded = false;
      next.sideSwitchMessage = null;
      return;
    }
    if (setsWonB >= needed) {
      next.winner = 'B';
      next.isFinished = true;
      next.sideSwitchNeeded = false;
      next.sideSwitchMessage = null;
      return;
    }
    next.currentSet = next.sets.length;
  } else if (a === tbAt && b === tbAt) {
    next.isTiebreak = true;
  }

  const totalGames = computeTotalCompletedGames(next.sets, next.gameA, next.gameB);
  if (!next.isFinished && totalGames > 0 && totalGames % 2 === 1) {
    next.sideSwitchNeeded = true;
    next.sideSwitchMessage = `Pergantian sisi lapangan (total ${totalGames} game)`;
  } else {
    next.sideSwitchNeeded = false;
    next.sideSwitchMessage = null;
  }

  next.server = computeServer(next);
}

export function scorePoint(
  state: LiveScoreState,
  team: 'A' | 'B',
  rawRules: ScoringRules,
  eventId?: string
): LiveScoreState {
  if (state.isFinished || state.isWalkover) {
    return state;
  }
  const rules = normalizeScoringRules(rawRules);
  const evtId = eventId ?? `pt_${state.pointLog.length + 1}`;
  if (state.pointLog.some((p) => p.id === evtId)) {
    return state;
  }

  const next: LiveScoreState = {
    ...state,
    sets: state.sets.map((s) => ({ ...s, tiebreak: s.tiebreak ? { ...s.tiebreak } : undefined })),
    pointLog: [...state.pointLog, { id: evtId, team, timestamp: Date.now() }],
    sideSwitchNeeded: false,
    sideSwitchMessage: null,
  };

  if (next.isTiebreak) {
    if (team === 'A') next.tiebreakA += 1;
    else next.tiebreakB += 1;

    const tbTarget = rules.tiebreakTarget || 7;
    if (next.tiebreakA >= tbTarget && next.tiebreakA - next.tiebreakB >= 2) {
      completeGame(next, 'A', rules, { a: next.tiebreakA, b: next.tiebreakB });
      return next;
    }
    if (next.tiebreakB >= tbTarget && next.tiebreakB - next.tiebreakA >= 2) {
      completeGame(next, 'B', rules, { a: next.tiebreakA, b: next.tiebreakB });
      return next;
    }

    const tbPoints = next.tiebreakA + next.tiebreakB;
    if (tbPoints > 0 && tbPoints % 6 === 0) {
      next.sideSwitchNeeded = true;
      next.sideSwitchMessage = `Pergantian sisi tie-break (${next.tiebreakA}-${next.tiebreakB})`;
    }
    next.server = computeServer(next);
    return next;
  }

  // Standard game scoring (0 -> 15 -> 30 -> 40)
  if (next.pointA === 3 && next.pointB === 3) {
    // Currently at deuce (40-40)
    if (rules.deuceMode === 'golden_point') {
      completeGame(next, team, rules);
      return next;
    }
    if (rules.deuceMode === 'star_point') {
      if (next.deuceCount >= 3) {
        // 3rd deuce -> Star Point deciding point!
        completeGame(next, team, rules);
        return next;
      }
      if (next.advantage === null) {
        next.advantage = team;
        next.server = computeServer(next);
        return next;
      }
      if (next.advantage === team) {
        completeGame(next, team, rules);
        return next;
      }
      // Opponent breaks advantage -> return to deuce
      next.advantage = null;
      next.deuceCount += 1;
      next.server = computeServer(next);
      return next;
    }
    // Advantage mode
    if (next.advantage === null) {
      next.advantage = team;
      next.server = computeServer(next);
      return next;
    }
    if (next.advantage === team) {
      completeGame(next, team, rules);
      return next;
    }
    next.advantage = null;
    next.deuceCount += 1;
    next.server = computeServer(next);
    return next;
  }

  if (team === 'A') {
    if (next.pointA < 3) {
      next.pointA += 1;
      if (next.pointA === 3 && next.pointB === 3) {
        next.deuceCount = 1;
      }
    } else {
      completeGame(next, 'A', rules);
      return next;
    }
  } else {
    if (next.pointB < 3) {
      next.pointB += 1;
      if (next.pointA === 3 && next.pointB === 3) {
        next.deuceCount = 1;
      }
    } else {
      completeGame(next, 'B', rules);
      return next;
    }
  }

  next.server = computeServer(next);
  return next;
}

export function replayPointLog(
  pointLog: PointEvent[],
  rawRules: ScoringRules,
  firstServer: 'A' | 'B' = 'A'
): LiveScoreState {
  const rules = normalizeScoringRules(rawRules);
  let state = createInitialScoreState(firstServer);
  for (const evt of pointLog) {
    state = scorePoint(state, evt.team, rules, evt.id);
  }
  return state;
}

export function undoLastPoint(
  state: LiveScoreState,
  rawRules: ScoringRules
): LiveScoreState {
  if (state.isWalkover) {
    return createInitialScoreState(state.firstServer);
  }
  if (state.pointLog.length === 0) {
    return state;
  }
  const trimmed = state.pointLog.slice(0, -1);
  return replayPointLog(trimmed, rawRules, state.firstServer);
}

export function setFirstServer(
  state: LiveScoreState,
  firstServer: 'A' | 'B',
  rawRules: ScoringRules
): LiveScoreState {
  if (state.isFinished || state.isWalkover) {
    return state;
  }
  if (state.firstServer === firstServer && state.pointLog.length === 0 && state.server === firstServer) {
    return state;
  }
  if (state.pointLog.length === 0) {
    return createInitialScoreState(firstServer);
  }
  return replayPointLog(state.pointLog, rawRules, firstServer);
}

export function applyWalkover(
  winner: 'A' | 'B',
  rawRules: ScoringRules
): LiveScoreState {
  const rules = normalizeScoringRules(rawRules);
  const g = rules.targetGames;
  const setsCount = getSetsNeededToWin(rules);
  const sets: SetScore[] = Array.from({ length: setsCount }, () =>
    winner === 'A' ? { a: g, b: 0 } : { a: 0, b: g }
  );
  return {
    ...createInitialScoreState('A'),
    sets,
    currentSet: sets.length - 1,
    winner,
    isFinished: true,
    isWalkover: true,
  };
}

export function formatPointDisplay(
  state: LiveScoreState,
  rawRules?: ScoringRules
): { a: string; b: string; label: string } {
  const rules = normalizeScoringRules(rawRules);
  if (state.isWalkover) {
    return { a: state.winner === 'A' ? 'W.O.' : '0', b: state.winner === 'B' ? 'W.O.' : '0', label: 'Walkover' };
  }
  if (state.isFinished) {
    return { a: '-', b: '-', label: 'Selesai' };
  }
  if (state.isTiebreak) {
    return {
      a: String(state.tiebreakA),
      b: String(state.tiebreakB),
      label: `Tie-Break ke ${rules.tiebreakTarget}`,
    };
  }
  const map = ['0', '15', '30', '40'];
  if (state.pointA === 3 && state.pointB === 3) {
    if (state.advantage === 'A') return { a: 'AD', b: '40', label: 'Advantage Tim A' };
    if (state.advantage === 'B') return { a: '40', b: 'AD', label: 'Advantage Tim B' };
    if (rules.deuceMode === 'golden_point') {
      return { a: '40', b: '40', label: 'Golden Point' };
    }
    if (rules.deuceMode === 'star_point') {
      if (state.deuceCount >= 3) {
        return { a: '40', b: '40', label: 'Star Point' };
      }
      return { a: '40', b: '40', label: `Deuce (${state.deuceCount}/2 Adv)` };
    }
    return { a: '40', b: '40', label: 'Deuce' };
  }
  return {
    a: map[state.pointA] ?? '0',
    b: map[state.pointB] ?? '0',
    label: '',
  };
}

export function getCompletedSetSummary(state: LiveScoreState): string {
  if (state.isWalkover) {
    return state.sets.map((s) => `${s.a}-${s.b}`).join(', ') + ' (W.O.)';
  }
  const parts = state.sets.map((s) =>
    s.tiebreak ? `${s.a}-${s.b}(${Math.min(s.tiebreak.a, s.tiebreak.b)})` : `${s.a}-${s.b}`
  );
  if (
    (!state.isFinished && (state.gameA > 0 || state.gameB > 0 || state.sets.length === 0)) ||
    (parts.length === 0 && (state.gameA > 0 || state.gameB > 0))
  ) {
    parts.push(`${state.gameA}-${state.gameB}`);
  }
  return parts.join(', ');
}

export function getTeamGameTotals(
  state: LiveScoreState,
  rawRules?: ScoringRules
): { gamesA: number; gamesB: number } {
  const rules = normalizeScoringRules(rawRules);
  if (state.isWalkover) {
    const setsCount = getSetsNeededToWin(rules);
    const total = rules.targetGames * setsCount;
    return state.winner === 'A' ? { gamesA: total, gamesB: 0 } : { gamesA: 0, gamesB: total };
  }
  let gamesA = 0;
  let gamesB = 0;
  for (const s of state.sets) {
    gamesA += s.a;
    gamesB += s.b;
  }
  if (!state.isFinished) {
    gamesA += state.gameA;
    gamesB += state.gameB;
  }
  return { gamesA, gamesB };
}
