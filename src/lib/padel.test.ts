import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyWalkover,
  createInitialScoreState,
  formatPointDisplay,
  formatScoringSummary,
  getEffectiveMatchRules,
  getTeamGameTotals,
  normalizeScoringRules,
  scorePoint,
  setFirstServer,
  undoLastPoint,
} from './padelScoring';
import { compareCrossPoolStandings, computePoolStandings } from './standings';
import {
  applyMatchReset,
  buildCrossPoolQualifiers,
  clearKnockoutDependents,
  computeGroupKnockoutQualifiers,
  generateKnockoutBracket,
  generateRoundRobinMatches,
  groupKnockoutMatches,
} from './bracket';
import type { Category, Match, ScoringRules, Team } from './types';

function playPoints(
  initial: ReturnType<typeof createInitialScoreState>,
  sequence: Array<'A' | 'B'>,
  rules: ScoringRules
) {
  let state = initial;
  for (let i = 0; i < sequence.length; i++) {
    state = scorePoint(state, sequence[i], rules, `e_${i}_${Math.random()}`);
  }
  return state;
}

function winGame(
  state: ReturnType<typeof createInitialScoreState>,
  winner: 'A' | 'B',
  rules: ScoringRules
) {
  let s = state;
  for (let i = 0; i < 4; i++) {
    s = scorePoint(s, winner, rules, `wg_${s.pointLog.length}_${i}`);
  }
  return s;
}

test('Scoring: Golden Point decides game on first 40-40', () => {
  const rules = normalizeScoringRules({ matchFormat: '1_set_6', deuceMode: 'golden_point' });
  let s = createInitialScoreState('A');
  s = playPoints(s, ['A', 'A', 'A', 'B', 'B', 'B'], rules); // 40-40
  assert.equal(formatPointDisplay(s, rules).label, 'Golden Point');
  s = scorePoint(s, 'B', rules, 'gp_win');
  assert.equal(s.gameA, 0);
  assert.equal(s.gameB, 1);
  assert.equal(s.pointA, 0);
  assert.equal(s.pointB, 0);
});

test('Scoring: Advantage mode allows unlimited deuces until 2-point lead', () => {
  const rules = normalizeScoringRules({ matchFormat: '1_set_6', deuceMode: 'advantage' });
  let s = createInitialScoreState('A');
  s = playPoints(s, ['A', 'A', 'A', 'B', 'B', 'B'], rules); // 40-40
  s = scorePoint(s, 'A', rules, 'ad1');
  assert.equal(formatPointDisplay(s, rules).a, 'AD');
  s = scorePoint(s, 'B', rules, 'back_deuce');
  assert.equal(formatPointDisplay(s, rules).a, '40');
  assert.equal(formatPointDisplay(s, rules).b, '40');
  s = scorePoint(s, 'B', rules, 'ad2');
  assert.equal(formatPointDisplay(s, rules).b, 'AD');
  s = scorePoint(s, 'B', rules, 'win_b');
  assert.equal(s.gameB, 1);
});

test('Scoring: Star Point (FIP 2026) allows max 2 advantages, 3rd deuce is deciding point', () => {
  const rules = normalizeScoringRules({ matchFormat: '1_set_6', deuceMode: 'star_point' });
  let s = createInitialScoreState('A');
  // Reach 1st deuce (40-40)
  s = playPoints(s, ['A', 'A', 'A', 'B', 'B', 'B'], rules);
  assert.equal(s.deuceCount, 1);
  // 1st advantage -> broken back to 2nd deuce
  s = scorePoint(s, 'A', rules, 'adv1');
  assert.equal(s.advantage, 'A');
  s = scorePoint(s, 'B', rules, 'deuce2');
  assert.equal(s.advantage, null);
  assert.equal(s.deuceCount, 2);
  // 2nd advantage -> broken back to 3rd deuce (Star Point!)
  s = scorePoint(s, 'B', rules, 'adv2');
  assert.equal(s.advantage, 'B');
  s = scorePoint(s, 'A', rules, 'deuce3');
  assert.equal(s.advantage, null);
  assert.equal(s.deuceCount, 3);
  assert.equal(formatPointDisplay(s, rules).label, 'Star Point');
  // Next single point wins game immediately!
  s = scorePoint(s, 'A', rules, 'star_win');
  assert.equal(s.gameA, 1);
  assert.equal(s.gameB, 0);
});

test('Scoring: Tie-break at 6-6 to 7 win by 2 and Undo across game/tie-break boundaries', () => {
  const rules = normalizeScoringRules({ matchFormat: '1_set_6', deuceMode: 'golden_point' });
  let s = createInitialScoreState('A');
  for (let i = 0; i < 6; i++) {
    s = winGame(s, 'A', rules);
    s = winGame(s, 'B', rules);
  }
  assert.equal(s.gameA, 6);
  assert.equal(s.gameB, 6);
  assert.equal(s.isTiebreak, true);

  // Reach 6-6 in tie-break (must win by 2)
  for (let i = 0; i < 6; i++) {
    s = scorePoint(s, 'A', rules, `tb_a_${i}`);
    s = scorePoint(s, 'B', rules, `tb_b_${i}`);
  }
  assert.equal(s.isFinished, false);
  assert.equal(s.tiebreakA, 6);
  assert.equal(s.tiebreakB, 6);

  s = scorePoint(s, 'A', rules, 'tb_a_7');
  assert.equal(s.isFinished, false);
  s = scorePoint(s, 'A', rules, 'tb_a_8');
  assert.equal(s.isFinished, true);
  assert.equal(s.winner, 'A');
  assert.deepEqual(s.sets, [{ a: 7, b: 6, tiebreak: { a: 8, b: 6 } }]);

  // Undo last point -> back into live tie-break 7-6
  s = undoLastPoint(s, rules);
  assert.equal(s.isFinished, false);
  assert.equal(s.isTiebreak, true);
  assert.equal(s.tiebreakA, 7);
  assert.equal(s.tiebreakB, 6);

  // Verify game totals for 7-6 set = 7 and 6
  s = scorePoint(s, 'A', rules, 'tb_a_8_again');
  assert.deepEqual(getTeamGameTotals(s, rules), { gamesA: 7, gamesB: 6 });
});

test('Scoring: Set to 4 tiebreak at 4-4, Set to 9 pro-set tiebreak at 8-8, Best of 3, and W.O.', () => {
  const r4 = normalizeScoringRules({ matchFormat: '1_set_4' });
  let s4 = createInitialScoreState('A');
  for (let i = 0; i < 4; i++) {
    s4 = winGame(s4, 'A', r4);
    s4 = winGame(s4, 'B', r4);
  }
  assert.equal(s4.isTiebreak, true);

  const r9 = normalizeScoringRules({ matchFormat: '1_set_9' });
  let s9 = createInitialScoreState('A');
  for (let i = 0; i < 8; i++) {
    s9 = winGame(s9, 'A', r9);
    s9 = winGame(s9, 'B', r9);
  }
  assert.equal(s9.isTiebreak, true);

  const rBo3 = normalizeScoringRules({ matchFormat: 'best_of_3', deuceMode: 'golden_point' });
  let s3 = createInitialScoreState('A');
  for (let i = 0; i < 6; i++) s3 = winGame(s3, 'A', rBo3);
  assert.equal(s3.isFinished, false);
  for (let i = 0; i < 6; i++) s3 = winGame(s3, 'B', rBo3);
  assert.equal(s3.isFinished, false);
  for (let i = 0; i < 6; i++) s3 = winGame(s3, 'A', rBo3);
  assert.equal(s3.isFinished, true);
  assert.equal(s3.winner, 'A');
  assert.deepEqual(getTeamGameTotals(s3, rBo3), { gamesA: 12, gamesB: 6 });

  const wo = applyWalkover('B', normalizeScoringRules({ matchFormat: '1_set_6' }));
  assert.equal(wo.isFinished, true);
  assert.equal(wo.winner, 'B');
  assert.deepEqual(getTeamGameTotals(wo, r4), { gamesA: 0, gamesB: 4 });
});

test('Scoring: Undo across game boundary restores exact previous point state', () => {
  const rules = normalizeScoringRules({ matchFormat: '1_set_6', deuceMode: 'golden_point' });
  let s = createInitialScoreState('A');
  s = winGame(s, 'A', rules);
  assert.equal(s.gameA, 1);
  assert.equal(s.pointA, 0);
  s = undoLastPoint(s, rules);
  assert.equal(s.gameA, 0);
  assert.equal(s.pointA, 3); // 40-0
});

test('Scoring: setFirstServer updates initial server and preserves alternating rotation', () => {
  const rules = normalizeScoringRules({ matchFormat: '1_set_6', deuceMode: 'golden_point' });
  let s = createInitialScoreState('A');
  assert.equal(s.firstServer, 'A');
  assert.equal(s.server, 'A');

  // Switch first server to Team B before match starts
  s = setFirstServer(s, 'B', rules);
  assert.equal(s.firstServer, 'B');
  assert.equal(s.server, 'B');

  // Team B serves Game 1 -> after Game 1 finishes, Team A serves Game 2
  s = winGame(s, 'A', rules);
  assert.equal(s.gameA, 1);
  assert.equal(s.gameB, 0);
  assert.equal(s.server, 'A');

  // Mid-match correction of first server replays pointLog cleanly without losing points
  s = setFirstServer(s, 'A', rules);
  assert.equal(s.firstServer, 'A');
  assert.equal(s.gameA, 1);
  assert.equal(s.server, 'B');
});

function makeTeam(id: string, name: string, pool = 'A'): Team {
  return { id, categoryId: 'c1', name, player1: `${name}1`, player2: `${name}2`, seed: null, pool, poolPosition: null };
}

function makeFinishedMatch(
  id: string,
  teamAId: string,
  teamBId: string,
  sets: Array<{ a: number; b: number; tiebreak?: { a: number; b: number } }>,
  isWalkover = false
): Match {
  const sumA = sets.reduce((acc, s) => acc + s.a, 0);
  const sumB = sets.reduce((acc, s) => acc + s.b, 0);
  const setsA = sets.filter((s) => s.a > s.b).length;
  const setsB = sets.filter((s) => s.b > s.a).length;
  const winnerSide = setsA >= setsB ? 'A' : 'B';
  return {
    id,
    categoryId: 'c1',
    stage: 'group',
    roundNumber: 1,
    roundLabel: 'Pool A',
    bracketPosition: 1,
    pool: 'A',
    teamAId,
    teamBId,
    nextMatchId: null,
    nextMatchSlot: null,
    loserNextMatchId: null,
    loserNextMatchSlot: null,
    courtNumber: 1,
    scheduledTime: null,
    status: 'finished',
    scoreState: {
      ...createInitialScoreState('A'),
      sets,
      winner: winnerSide,
      isFinished: true,
      isWalkover,
      gameA: sumA,
      gameB: sumB,
    },
    winnerId: winnerSide === 'A' ? teamAId : teamBId,
    lockedByUserId: null,
    lockedByName: null,
    lockedAt: null,
    assignedRefereeId: null,
    isBye: false,
  };
}

test('Standings: 2-team tie and 3-team tie with mini-klasemen and game diff', () => {
  const rules = normalizeScoringRules({ matchFormat: '1_set_6' });
  const t1 = makeTeam('t1', 'Alpha');
  const t2 = makeTeam('t2', 'Bravo');
  const t3 = makeTeam('t3', 'Charlie');
  const t4 = makeTeam('t4', 'Delta');

  // Circular 3-team tie (1-1-1 among t1, t2, t3, each beats t4)
  // t1 beats t2 6-1, t2 beats t3 6-4, t3 beats t1 6-5 (7-5)
  // Plus all beat t4: t1 beats t4 6-0, t2 beats t4 6-3, t3 beats t4 6-4
  const matches: Match[] = [
    makeFinishedMatch('m1', 't1', 't2', [{ a: 6, b: 1 }]),
    makeFinishedMatch('m2', 't2', 't3', [{ a: 6, b: 4 }]),
    makeFinishedMatch('m3', 't3', 't1', [{ a: 7, b: 5 }]),
    makeFinishedMatch('m4', 't1', 't4', [{ a: 6, b: 0 }]),
    makeFinishedMatch('m5', 't2', 't4', [{ a: 6, b: 3 }]),
    makeFinishedMatch('m6', 't3', 't4', [{ a: 6, b: 4 }]),
  ];

  // Overall points: t1=2, t2=2, t3=2, t4=0
  // Game diff:
  // t1: GF = 6+5+6 = 17, GA = 1+7+0 = 8 -> SG = +9
  // t2: GF = 1+6+6 = 13, GA = 6+4+3 = 13 -> SG = 0
  // t3: GF = 4+7+6 = 17, GA = 6+5+4 = 15 -> SG = +2
  const standings = computePoolStandings([t1, t2, t3, t4], matches, rules);
  assert.deepEqual(
    standings.map((r) => r.teamId),
    ['t1', 't3', 't2', 't4']
  );
  assert.equal(standings[0].gameDiff, 9);
  assert.equal(standings[1].gameDiff, 2);
  assert.equal(standings[2].gameDiff, 0);
  assert.match(standings[0].rankReason, /selisih game/i);

  // Now test 3-team tie where Head-to-Head comes BEFORE game_diff
  const h2hFirstOrder = ['points', 'head_to_head', 'game_diff', 'games_for', 'admin_draw'] as const;
  // In mini-klasemen among t1, t2, t3:
  // t1: 6+5=11 vs 1+7=8 (+3)
  // t2: 1+6=7 vs 6+4=10 (-3)
  // t3: 4+7=11 vs 6+5=11 (0)
  const h2hStandings = computePoolStandings([t1, t2, t3, t4], matches, rules, [...h2hFirstOrder]);
  assert.deepEqual(
    h2hStandings.map((r) => r.teamId),
    ['t1', 't3', 't2', 't4']
  );

  // 2-team tie on points AND gameDiff broken by gamesFor or head-to-head
  const a = makeTeam('a', 'Pair A');
  const b = makeTeam('b', 'Pair B');
  const c = makeTeam('c', 'Pair C');
  const matches2: Match[] = [
    makeFinishedMatch('x1', 'a', 'b', [{ a: 7, b: 6, tiebreak: { a: 7, b: 5 } }]), // A beats B 7-6
    makeFinishedMatch('x2', 'a', 'c', [{ a: 4, b: 6 }]), // C beats A 6-4
    makeFinishedMatch('x3', 'b', 'c', [{ a: 6, b: 3 }]), // B beats C 6-3
  ];
  // Points: A=1, B=1, C=1.
  // SG: A=(7+4)-(6+6)=-1, B=(6+6)-(7+3)=+2, C=(6+3)-(4+6)=-1.
  // B is #1 (+2 SG). A & C tie at 1 pt, -1 SG -> broken by gamesFor (A=11, C=9) or H2H!
  const s2 = computePoolStandings([a, b, c], matches2, rules);
  assert.deepEqual(s2.map((r) => r.teamId), ['b', 'a', 'c']);
  assert.equal(s2[1].gamesFor, 11);
  assert.equal(s2[2].gamesFor, 9);
});

test('Standings: Cross-pool comparison uses per-match averages', () => {
  const rules = normalizeScoringRules({ matchFormat: '1_set_6' });
  // Pool A has 3 teams (2 matches played each), Pool B has 4 teams (3 matches played each)
  const a3 = makeTeam('a3', 'Third A', 'A');
  const b3 = makeTeam('b3', 'Third B', 'B');
  const opp1 = makeTeam('o1', 'Opp1', 'A');
  const opp2 = makeTeam('o2', 'Opp2', 'B');

  const sa = computePoolStandings([a3, opp1], [makeFinishedMatch('ma', 'a3', 'o1', [{ a: 6, b: 2 }])], rules);
  const sb = computePoolStandings(
    [b3, opp2],
    [
      makeFinishedMatch('mb1', 'b3', 'o2', [{ a: 6, b: 2 }]),
      makeFinishedMatch('mb2', 'o2', 'b3', [{ a: 6, b: 3 }]),
    ],
    rules
  );
  const rowA = sa.find((r) => r.teamId === 'a3')!;
  const rowB = sb.find((r) => r.teamId === 'b3')!;
  const sorted = compareCrossPoolStandings([rowB, rowA]);
  assert.equal(sorted[0].teamId, 'a3'); // avgPoints 1.0 vs 0.5
});

test('Round-robin and Knockout brackets for 5, 7, 8, 11, 16 teams produce valid pairings & BYEs', () => {
  for (const count of [5, 7, 8, 11, 16]) {
    const entries = Array.from({ length: count }, (_, i) => ({
      teamId: `t_${i + 1}`,
      label: `Pasangan ${i + 1}`,
      seed: i < 4 ? i + 1 : null,
    }));
    const bracket = generateKnockoutBracket({
      categoryId: 'cat1',
      entries,
      hasThirdPlaceMatch: true,
      courtCount: 3,
    });
    const r1 = bracket.filter((m) => m.roundNumber === 1);
    const expectedBracketSize = count <= 8 ? 8 : 16;
    assert.equal(r1.length, expectedBracketSize / 2);

    const byes = r1.filter((m) => m.isBye);
    assert.equal(byes.length, expectedBracketSize - count);

    // Ensure no match has BYE vs BYE
    for (const m of r1) {
      assert.ok(m.teamAId !== null || m.teamBId !== null, 'No BYE vs BYE allowed');
    }

    // Ensure 3rd place match exists
    const third = bracket.find((m) => m.roundLabel === 'Perebutan Juara 3');
    assert.ok(third, `3rd place match should exist for ${count} teams`);

    // Ensure every BYE winner was auto-advanced to Round 2
    const r2 = bracket.filter((m) => m.roundNumber === 2);
    for (const b of byes) {
      const target = r2.find((m) => m.id === b.nextMatchId);
      assert.ok(target);
      const advancedId = b.nextMatchSlot === 'A' ? target.teamAId : target.teamBId;
      assert.equal(advancedId, b.winnerId);
    }
  }

  // Round robin for 5 teams -> 5*(5-1)/2 = 10 matches
  const rrTeams = Array.from({ length: 5 }, (_, i) => makeTeam(`rr_${i + 1}`, `Tim ${i + 1}`, 'A'));
  const rrMatches = generateRoundRobinMatches('c1', 'A', rrTeams, 2);
  assert.equal(rrMatches.length, 10);

  // Cross-pool A1 vs B2, B1 vs A2
  const qualifiers = buildCrossPoolQualifiers(
    {
      A: [
        { teamId: 'A1', teamName: 'Pool A #1' },
        { teamId: 'A2', teamName: 'Pool A #2' },
      ],
      B: [
        { teamId: 'B1', teamName: 'Pool B #1' },
        { teamId: 'B2', teamName: 'Pool B #2' },
      ],
    },
    2
  );
  const sfBracket = generateKnockoutBracket({ categoryId: 'c1', entries: qualifiers, hasThirdPlaceMatch: true });
  const sfs = sfBracket.filter((m) => m.roundNumber === 1);
  assert.equal(sfs.length, 2);
  assert.deepEqual(
    [sfs[0].teamAId, sfs[0].teamBId],
    ['A1', 'B2']
  );
  assert.deepEqual(
    [sfs[1].teamAId, sfs[1].teamBId],
    ['B1', 'A2']
  );
});

test('Scoring rules resolution: stage overrides, final best-of-3 to 6, and per-match scoringOverride precedence', () => {
  const category: Category = {
    id: 'c_gk',
    tournamentId: 't1',
    name: 'Gold Open',
    tier: 'gold',
    format: 'group_knockout',
    poolCount: 2,
    advancePerPool: 2,
    bestThirdCount: 0,
    hasThirdPlaceMatch: true,
    drawMode: 'pair',
    defaultScoring: normalizeScoringRules({ matchFormat: '1_set_6', deuceMode: 'golden_point' }),
    roundScoringOverrides: {
      group: normalizeScoringRules({ matchFormat: '1_set_4', deuceMode: 'golden_point' }),
      knockout: normalizeScoringRules({ matchFormat: '1_set_6', deuceMode: 'star_point' }),
      final: normalizeScoringRules({ matchFormat: 'best_of_3', targetGames: 6, tiebreakAt: 6, deuceMode: 'advantage' }),
    },
    tieBreakOrder: ['points', 'game_diff', 'games_for', 'head_to_head', 'admin_draw'],
    manualDrawOrder: {},
  };

  // Group stage uses group override (1 set ke 4)
  const groupRules = getEffectiveMatchRules(category, { stage: 'group', roundLabel: 'Pool A' });
  assert.equal(groupRules.matchFormat, '1_set_4');
  assert.equal(groupRules.targetGames, 4);

  // Semifinal falls back to knockout stage override (1 set ke 6 Star Point)
  const semiRules = getEffectiveMatchRules(category, { stage: 'knockout', roundLabel: 'Semifinal' });
  assert.equal(semiRules.matchFormat, '1_set_6');
  assert.equal(semiRules.deuceMode, 'star_point');

  // Final uses final override (Best of 3, 6 games, advantage)
  const finalRules = getEffectiveMatchRules(category, { stage: 'knockout', roundLabel: 'Final' });
  assert.equal(finalRules.matchFormat, 'best_of_3');
  assert.equal(finalRules.targetGames, 6);
  assert.equal(finalRules.deuceMode, 'advantage');
  assert.match(formatScoringSummary(finalRules), /Best of 3.*6 Game.*Advantage/);

  // Per-match override takes highest priority even over final/group overrides
  const customFinal = getEffectiveMatchRules(category, {
    stage: 'knockout',
    roundLabel: 'Final',
    scoringOverride: normalizeScoringRules({
      matchFormat: 'best_of_3',
      targetGames: 4,
      tiebreakAt: 4,
      deuceMode: 'golden_point',
    }),
  });
  assert.equal(customFinal.matchFormat, 'best_of_3');
  assert.equal(customFinal.targetGames, 4);
  assert.equal(customFinal.tiebreakAt, 4);
  assert.equal(customFinal.deuceMode, 'golden_point');

  // Verify best_of_3 with 4 games per set finishes after 2 set wins (4-0, 4-0)
  let sBo3Four = createInitialScoreState('A');
  for (let i = 0; i < 4; i++) sBo3Four = winGame(sBo3Four, 'A', customFinal);
  assert.equal(sBo3Four.isFinished, false);
  for (let i = 0; i < 4; i++) sBo3Four = winGame(sBo3Four, 'A', customFinal);
  assert.equal(sBo3Four.isFinished, true);
  assert.equal(sBo3Four.winner, 'A');
  assert.deepEqual(
    sBo3Four.sets.map((s) => ({ a: s.a, b: s.b })),
    [{ a: 4, b: 0 }, { a: 4, b: 0 }]
  );
});

import {
  buildKnockoutEntriesFromDraw,
  buildKnockoutInitialPlan,
  computeSuspenseProgress,
  filterAuditLogsDuringSpin,
  getExpectedKnockoutTeamCount,
  getNextPoolSlot,
  maskActiveSpinTeams,
} from './roulette';
import type { AuditLog, DrawSpinPayload } from './types';

test('Roulette: getNextPoolSlot cycles round-robin A1, B1, C1, A2, B2...', () => {
  const letters = ['A', 'B', 'C'];
  assert.deepEqual(getNextPoolSlot(letters, []), { pool: 'A', position: 1, slotCode: 'A1' });
  assert.deepEqual(getNextPoolSlot(letters, [{ pool: 'A' }]), {
    pool: 'B',
    position: 1,
    slotCode: 'B1',
  });
  assert.deepEqual(getNextPoolSlot(letters, [{ pool: 'A' }, { pool: 'B' }]), {
    pool: 'C',
    position: 1,
    slotCode: 'C1',
  });
  assert.deepEqual(
    getNextPoolSlot(letters, [{ pool: 'A' }, { pool: 'B' }, { pool: 'C' }]),
    { pool: 'A', position: 2, slotCode: 'A2' }
  );
});

test('Roulette: knockout initial bracket plan assigns seeded slots, BYEs, and updates live bracket', () => {
  // 6 teams -> bracketSize 8 (Perempat Final 1..4), ranks 7 & 8 are BYE against rank 2 & rank 1
  const koTeams: Team[] = [
    { ...makeTeam('k1', 'Alpha', 'KO'), pool: 'KO', poolPosition: 1 },
    { ...makeTeam('k2', 'Bravo', 'KO'), pool: null, poolPosition: null },
    { ...makeTeam('k3', 'Charlie', 'KO'), pool: null, poolPosition: null },
    { ...makeTeam('k4', 'Delta', 'KO'), pool: null, poolPosition: null },
    { ...makeTeam('k5', 'Echo', 'KO'), pool: null, poolPosition: null },
    { ...makeTeam('k6', 'Foxtrot', 'KO'), pool: null, poolPosition: null },
  ];

  assert.equal(getExpectedKnockoutTeamCount(koTeams, 'pair'), 6);
  const plan = buildKnockoutInitialPlan(koTeams, 'pair');
  assert.equal(plan.bracketSize, 8);
  assert.equal(plan.roundLabel, 'Perempat Final');
  assert.equal(plan.matchCount, 4);
  // buildSeededSlotOrder(8) -> [1, 8, 4, 5, 2, 7, 3, 6]
  // Match 1 has rank 1 (Alpha) vs rank 8 (BYE)
  assert.equal(plan.matches[0].slotA.team?.id, 'k1');
  assert.equal(plan.matches[0].slotB.isBye, true);
  // Match 3 has rank 2 (undrawn) vs rank 7 (BYE)
  assert.equal(plan.matches[2].slotA.rank, 2);
  assert.equal(plan.matches[2].slotB.isBye, true);
  // Next slot to spin is rank 2 (Perempat Final 3 · Sisi A vs BYE)
  assert.equal(plan.nextTurn?.rank, 2);
  assert.equal(plan.nextTurn?.matchNumber, 3);
  assert.equal(plan.nextTurn?.side, 'A');
  assert.match(plan.nextTurn?.opponentLabel ?? '', /BYE/);

  // Partially drawn bracket keeps undrawn slots as "Menunggu Undian" and BYE-advances drawn k1 only
  const entries = buildKnockoutEntriesFromDraw(koTeams, 'pair');
  assert.equal(entries.length, 6);
  const koMatches = generateKnockoutBracket({ categoryId: 'c1', entries, hasThirdPlaceMatch: true });
  const pf1 = koMatches.find((m) => m.roundNumber === 1 && m.bracketPosition === 1)!;
  const pf3 = koMatches.find((m) => m.roundNumber === 1 && m.bracketPosition === 3)!;
  assert.equal(pf1.isBye, true);
  assert.equal(pf1.status, 'finished');
  assert.equal(pf1.winnerId, 'k1');
  // PF3 has undrawn rank 2 vs BYE -> stays scheduled until rank 2 is spun
  assert.equal(pf3.isBye, true);
  assert.equal(pf3.status, 'scheduled');
  assert.equal(pf3.winnerId, null);

  const grouped = groupKnockoutMatches(koMatches);
  assert.deepEqual(
    grouped.mainBracketRounds.map((r) => ({ roundNumber: r.roundNumber, label: r.label, count: r.matches.length })),
    [
      { roundNumber: 1, label: 'Perempat Final', count: 4 },
      { roundNumber: 2, label: 'Semifinal', count: 2 },
      { roundNumber: 3, label: 'Final', count: 1 },
    ]
  );
  assert.equal(grouped.thirdPlaceMatch?.roundLabel, 'Perebutan Juara 3');

  // Spin masking hides k1 when unrevealed
  const koDraw: DrawSpinPayload = {
    id: 'd_ko',
    categoryId: 'c1',
    drawMode: 'pair',
    selectedTeamId: 'k1',
    displayLabel: 'Alpha',
    pool: 'KO',
    poolPosition: 1,
    bracketSlotLabel: 'Perempat Final 1 · Sisi A (#1)',
    wheelEntries: [{ id: 'k1', label: 'Alpha' }],
    winningIndex: 0,
    createdAt: '2027-01-02T00:00:00.000Z',
  };
  const maskedPlan = buildKnockoutInitialPlan(maskActiveSpinTeams(koTeams, koDraw, false), 'pair');
  assert.equal(maskedPlan.matches[0].slotA.team, null);
  assert.equal(maskedPlan.nextTurn?.rank, 1);

  const koLogs: AuditLog[] = [
    {
      id: 'lko',
      action: 'ROULETTE_DRAW',
      actorEmail: 'admin@exium.id',
      actorRole: 'admin',
      categoryId: 'c1',
      reason: 'Undian',
      details: 'Alpha → Perempat Final 1 · Sisi A (#1)',
      createdAt: '2027-01-02T00:00:00.000Z',
    },
  ];
  assert.equal(filterAuditLogsDuringSpin(koLogs, koDraw, false).length, 0);
  assert.equal(filterAuditLogsDuringSpin(koLogs, koDraw, true).length, 1);
});

test('Roulette: computeSuspenseProgress slows down toward end and masks unrevealed draw', () => {
  assert.equal(computeSuspenseProgress(0), 0);
  assert.equal(computeSuspenseProgress(1), 1);

  const p25 = computeSuspenseProgress(0.25);
  const p50 = computeSuspenseProgress(0.5);
  const p75 = computeSuspenseProgress(0.75);
  assert.ok(p25 > 0.6 && p50 > p25 && p75 > p50);
  // Final quarter covers much less angular distance than first quarter (strong slowdown)
  assert.ok(1 - p75 < 0.02);

  const sampleDraw: DrawSpinPayload = {
    id: 'd1',
    categoryId: 'c1',
    drawMode: 'pair',
    selectedTeamId: 't1',
    displayLabel: 'Alpha Pair',
    pool: 'A',
    poolPosition: 1,
    wheelEntries: [{ id: 't1', label: 'Alpha Pair' }],
    winningIndex: 0,
    createdAt: '2027-01-02T00:00:00.000Z',
  };
  const teams: Team[] = [
    { ...makeTeam('t1', 'Alpha Pair', 'A'), pool: 'A', poolPosition: 1 },
    { ...makeTeam('t2', 'Bravo Pair', 'A'), pool: null, poolPosition: null },
  ];

  // Unrevealed: t1 stays unplaced so pools & queue do not spoil result
  const masked = maskActiveSpinTeams(teams, sampleDraw, false);
  assert.equal(masked[0].pool, null);
  assert.equal(masked[0].poolPosition, null);

  // Revealed: t1 shows in Pool A1
  const revealed = maskActiveSpinTeams(teams, sampleDraw, true);
  assert.equal(revealed[0].pool, 'A');
  assert.equal(revealed[0].poolPosition, 1);

  const logs: AuditLog[] = [
    {
      id: 'l1',
      action: 'ROULETTE_DRAW',
      actorEmail: 'admin@exium.id',
      actorRole: 'admin',
      categoryId: 'c1',
      reason: 'Undian',
      details: 'Alpha Pair → Pool A1',
      createdAt: '2027-01-02T00:00:00.000Z',
    },
  ];
  assert.equal(filterAuditLogsDuringSpin(logs, sampleDraw, false).length, 0);
  assert.equal(filterAuditLogsDuringSpin(logs, sampleDraw, true).length, 1);
});

import { buildOrderOfPlay } from './orderOfPlay';

test('Order of Play: interleaves Gold, Silver, Bronze and protects stamina against back-to-back play', () => {
  const mkCat = (id: string, name: string, tier: 'gold' | 'silver' | 'bronze'): Category => ({
    id,
    tournamentId: 't1',
    name,
    tier,
    format: 'group',
    poolCount: 2,
    advancePerPool: 2,
    bestThirdCount: 0,
    hasThirdPlaceMatch: false,
    drawMode: 'pair',
    defaultScoring: normalizeScoringRules({ matchFormat: '1_set_6' }),
    roundScoringOverrides: {},
    tieBreakOrder: ['points', 'game_diff', 'games_for', 'head_to_head', 'admin_draw'],
    manualDrawOrder: {},
  });

  const cats = [
    mkCat('cat_g', 'Gold Open', 'gold'),
    mkCat('cat_s', 'Silver Open', 'silver'),
    mkCat('cat_b', 'Bronze Open', 'bronze'),
  ];

  const makePoolTeams = (catId: string, prefix: string): Team[] => [
    { id: `${prefix}_a1`, categoryId: catId, name: `${prefix} A1`, player1: `${prefix}P1`, player2: `${prefix}P2`, seed: null, pool: 'A', poolPosition: 1 },
    { id: `${prefix}_a2`, categoryId: catId, name: `${prefix} A2`, player1: `${prefix}P3`, player2: `${prefix}P4`, seed: null, pool: 'A', poolPosition: 2 },
    { id: `${prefix}_a3`, categoryId: catId, name: `${prefix} A3`, player1: `${prefix}P5`, player2: `${prefix}P6`, seed: null, pool: 'A', poolPosition: 3 },
    { id: `${prefix}_b1`, categoryId: catId, name: `${prefix} B1`, player1: `${prefix}P7`, player2: `${prefix}P8`, seed: null, pool: 'B', poolPosition: 1 },
    { id: `${prefix}_b2`, categoryId: catId, name: `${prefix} B2`, player1: `${prefix}P9`, player2: `${prefix}P10`, seed: null, pool: 'B', poolPosition: 2 },
    { id: `${prefix}_b3`, categoryId: catId, name: `${prefix} B3`, player1: `${prefix}P11`, player2: `${prefix}P12`, seed: null, pool: 'B', poolPosition: 3 },
  ];

  const gTeams = makePoolTeams('cat_g', 'G');
  const sTeams = makePoolTeams('cat_s', 'S');
  const bTeams = makePoolTeams('cat_b', 'B');
  const allTeams = [...gTeams, ...sTeams, ...bTeams];

  const allMatches: Match[] = [
    ...generateRoundRobinMatches('cat_g', 'A', gTeams.slice(0, 3), 4),
    ...generateRoundRobinMatches('cat_g', 'B', gTeams.slice(3), 4),
    ...generateRoundRobinMatches('cat_s', 'A', sTeams.slice(0, 3), 4),
    ...generateRoundRobinMatches('cat_s', 'B', sTeams.slice(3), 4),
    ...generateRoundRobinMatches('cat_b', 'A', bTeams.slice(0, 3), 4),
    ...generateRoundRobinMatches('cat_b', 'B', bTeams.slice(3), 4),
  ];

  // Mark 1 Gold match live so those teams cannot immediately appear in Wave 1
  allMatches[0].status = 'live';
  allMatches[0].courtNumber = 1;

  const plan = buildOrderOfPlay({
    matches: allMatches,
    categories: cats,
    teams: allTeams,
    courtCount: 4,
  });

  assert.ok(plan.liveWave);
  assert.equal(plan.liveWave.slots.length, 1);
  assert.ok(plan.upcomingWaves.length >= 3);

  // Wave 1 must interleave categories (Gold, Silver, Bronze all represented — NOT all Gold first)
  const wave1Cats = new Set(plan.upcomingWaves[0].slots.map((s) => s.match.categoryId));
  assert.equal(wave1Cats.size, 3, 'Wave 1 should interleave Gold, Silver, and Bronze');

  // No team playing live in Wave 0 should be scheduled back-to-back in Wave 1
  const liveTeamIds = new Set([allMatches[0].teamAId, allMatches[0].teamBId]);
  for (const s of plan.upcomingWaves[0].slots) {
    assert.ok(!liveTeamIds.has(s.match.teamAId));
    assert.ok(!liveTeamIds.has(s.match.teamBId));
  }

  // Verify consecutive waves never schedule the same team back-to-back when avoidable
  assert.equal(plan.backToBackCount, 0);
  for (let i = 1; i < plan.upcomingWaves.length; i++) {
    const prevTeams = new Set(
      plan.upcomingWaves[i - 1].slots.flatMap((s) => [s.match.teamAId, s.match.teamBId].filter(Boolean))
    );
    for (const slot of plan.upcomingWaves[i].slots) {
      assert.ok(!prevTeams.has(slot.match.teamAId));
      assert.ok(!prevTeams.has(slot.match.teamBId));
    }
  }

  // Per-court queues must cover all 4 courts and list matches in ascending order
  assert.equal(plan.courtQueues.length, 4);
  assert.equal(plan.courtQueues[0].liveSlots.length, 1);
  for (const cq of plan.courtQueues) {
    assert.ok(cq.upcomingSlots.length >= 1, `Court ${cq.courtNumber} should have upcoming matches`);
    for (let i = 1; i < cq.upcomingSlots.length; i++) {
      assert.ok(cq.upcomingSlots[i].wave > cq.upcomingSlots[i - 1].wave);
    }
  }
});

test('Order of Play: manual mode honors courtOrder and custom times while flagging back-to-back conflicts', () => {
  const mkCat = (id: string, name: string, tier: 'gold' | 'silver'): Category => ({
    id,
    tournamentId: 't1',
    name,
    tier,
    format: 'group',
    poolCount: 1,
    advancePerPool: 2,
    bestThirdCount: 0,
    hasThirdPlaceMatch: false,
    drawMode: 'pair',
    defaultScoring: normalizeScoringRules({ matchFormat: '1_set_6' }),
    roundScoringOverrides: {},
    tieBreakOrder: ['points', 'game_diff', 'games_for', 'head_to_head', 'admin_draw'],
    manualDrawOrder: {},
  });

  const cats = [mkCat('cg', 'Gold Open', 'gold'), mkCat('cs', 'Silver Open', 'silver')];
  const teams: Team[] = [
    makeTeam('t1', 'Pair 1', 'A'),
    makeTeam('t2', 'Pair 2', 'A'),
    makeTeam('t3', 'Pair 3', 'A'),
    makeTeam('t4', 'Pair 4', 'A'),
  ];

  const baseMatches = generateRoundRobinMatches('cg', 'A', teams.slice(0, 3), 2);
  // Force manual arrangement:
  // Court 1: match[2] first at 09:00 (courtOrder 1), match[0] second at 09:45 (courtOrder 2)
  // Court 2: match[1] first at 09:15 (courtOrder 1)
  const m0: Match = { ...baseMatches[0], courtNumber: 1, courtOrder: 2, scheduledTime: '09:45' };
  const m1: Match = { ...baseMatches[1], courtNumber: 2, courtOrder: 1, scheduledTime: '09:15' };
  const m2: Match = { ...baseMatches[2], courtNumber: 1, courtOrder: 1, scheduledTime: '09:00' };

  const manualPlan = buildOrderOfPlay({
    matches: [m0, m1, m2],
    categories: cats,
    teams,
    courtCount: 2,
    mode: 'manual',
    startTime: '09:00',
    intervalMinutes: 45,
  });

  assert.equal(manualPlan.mode, 'manual');
  assert.equal(manualPlan.courtQueues[0].upcomingSlots.map((s) => s.match.id).join(','), `${m2.id},${m0.id}`);
  assert.equal(manualPlan.courtQueues[0].upcomingSlots[0].scheduledTime, '09:00');
  assert.equal(manualPlan.courtQueues[0].upcomingSlots[0].isTimeExplicit, true);
  assert.equal(manualPlan.courtQueues[0].upcomingSlots[1].scheduledTime, '09:45');
  assert.equal(manualPlan.courtQueues[1].upcomingSlots[0].match.id, m1.id);
  assert.equal(manualPlan.courtQueues[1].upcomingSlots[0].scheduledTime, '09:15');
  // Because all 3 teams share players across consecutive 09:00 -> 09:15 -> 09:45 times (< 67.5m gap), backToBackCount > 0
  assert.ok(manualPlan.backToBackCount > 0);

  // Verify custom startTime & intervalMinutes in auto mode
  const autoPlan = buildOrderOfPlay({
    matches: [
      { ...baseMatches[0], courtNumber: 1, scheduledTime: null },
      { ...baseMatches[1], courtNumber: 1, scheduledTime: null },
    ],
    categories: cats,
    teams,
    courtCount: 1,
    mode: 'auto',
    startTime: '08:15',
    intervalMinutes: 50,
  });
  assert.equal(autoPlan.upcomingWaves[0].slots[0].scheduledTime, '08:15');
  assert.equal(autoPlan.upcomingWaves[1].slots[0].scheduledTime, '09:05');
});

test('Match recovery: applyMatchReset and clearKnockoutDependents clear downstream Final & 3rd place cleanly', () => {
  const entries = [
    { teamId: 't1', label: 'Pair 1', seed: 1 },
    { teamId: 't2', label: 'Pair 2', seed: 2 },
    { teamId: 't3', label: 'Pair 3', seed: 3 },
    { teamId: 't4', label: 'Pair 4', seed: 4 },
  ];
  const bracket = generateKnockoutBracket({
    categoryId: 'c_ko',
    entries,
    hasThirdPlaceMatch: true,
    courtCount: 2,
  });

  const sf1 = bracket.find((m) => m.roundNumber === 1 && m.bracketPosition === 1)!;
  const sf2 = bracket.find((m) => m.roundNumber === 1 && m.bracketPosition === 2)!;
  const finalMatch = bracket.find((m) => m.roundLabel === 'Final')!;
  const thirdMatch = bracket.find((m) => m.roundLabel === 'Perebutan Juara 3')!;

  // Simulate SF1 finished (t1 beats t4) & SF2 finished (t2 beats t3) -> Final and 3rd Place populated & Final even finished!
  sf1.status = 'finished';
  sf1.winnerId = sf1.teamAId;
  sf1.scoreState = { ...createInitialScoreState('A'), sets: [{ a: 6, b: 2 }], isFinished: true, winner: 'A' };
  finalMatch.teamAId = sf1.teamAId;
  finalMatch.teamALabel = sf1.teamALabel;
  thirdMatch.teamAId = sf1.teamBId;
  thirdMatch.teamALabel = sf1.teamBLabel;

  sf2.status = 'finished';
  sf2.winnerId = sf2.teamAId;
  sf2.scoreState = { ...createInitialScoreState('A'), sets: [{ a: 6, b: 3 }], isFinished: true, winner: 'A' };
  finalMatch.teamBId = sf2.teamAId;
  finalMatch.teamBLabel = sf2.teamALabel;
  thirdMatch.teamBId = sf2.teamBId;
  thirdMatch.teamBLabel = sf2.teamBLabel;

  finalMatch.status = 'finished';
  finalMatch.winnerId = finalMatch.teamAId;
  finalMatch.scoreState = { ...createInitialScoreState('A'), sets: [{ a: 6, b: 4 }], isFinished: true, winner: 'A' };

  // Reset SF1 -> must reset SF1 to 0-0, clear Final Slot A & cascade-reset Final, and clear 3rd Place Slot A while keeping SF2's Slot B intact!
  const resetSf1 = applyMatchReset(sf1);
  assert.equal(resetSf1.status, 'scheduled');
  assert.equal(resetSf1.winnerId, null);
  assert.equal(resetSf1.scoreState.sets.length, 0);

  const updatedList = bracket.map((m) => (m.id === resetSf1.id ? resetSf1 : m));
  const { allMatches, changedMatches } = clearKnockoutDependents(updatedList, sf1.id);

  assert.equal(changedMatches.length, 2); // Final + 3rd Place
  const nextFinal = allMatches.find((m) => m.id === finalMatch.id)!;
  const nextThird = allMatches.find((m) => m.id === thirdMatch.id)!;

  assert.equal(nextFinal.teamAId, null);
  assert.equal(nextFinal.teamALabel, 'TBD');
  assert.equal(nextFinal.teamBId, sf2.teamAId); // Slot B from SF2 untouched
  assert.equal(nextFinal.status, 'scheduled');
  assert.equal(nextFinal.winnerId, null);
  assert.equal(nextFinal.scoreState.sets.length, 0);

  assert.equal(nextThird.teamAId, null);
  assert.equal(nextThird.teamALabel, 'Kalah SF 1');
  assert.equal(nextThird.teamBId, sf2.teamBId); // Slot B from SF2 untouched
});

test('Match recovery: computeGroupKnockoutQualifiers reflects corrected group scores when regenerating bracket', () => {
  const cat: Category = {
    id: 'c_gk2',
    tournamentId: 't1',
    name: 'Gold',
    tier: 'gold',
    format: 'group_knockout',
    poolCount: 2,
    advancePerPool: 2,
    bestThirdCount: 0,
    hasThirdPlaceMatch: true,
    drawMode: 'pair',
    defaultScoring: normalizeScoringRules({ matchFormat: '1_set_6' }),
    roundScoringOverrides: {},
    tieBreakOrder: ['points', 'game_diff', 'games_for', 'head_to_head', 'admin_draw'],
    manualDrawOrder: {},
  };

  const teams: Team[] = [
    makeTeam('a1', 'Pool A Team 1', 'A'),
    makeTeam('a2', 'Pool A Team 2', 'A'),
    makeTeam('b1', 'Pool B Team 1', 'B'),
    makeTeam('b2', 'Pool B Team 2', 'B'),
  ];

  // Initial: a1 beats a2 6-2, b1 beats b2 6-3
  const groupMatches: Match[] = [
    { ...makeFinishedMatch('ga', 'a1', 'a2', [{ a: 6, b: 2 }]), categoryId: 'c_gk2', pool: 'A' },
    { ...makeFinishedMatch('gb', 'b1', 'b2', [{ a: 6, b: 3 }]), categoryId: 'c_gk2', pool: 'B' },
  ];

  const q1 = computeGroupKnockoutQualifiers({ category: cat, teams, groupMatches });
  assert.equal(q1.unfinishedGroupMatches, 0);
  const b1 = generateKnockoutBracket({ categoryId: cat.id, entries: q1.entries, hasThirdPlaceMatch: true });
  const sf1Before = b1.find((m) => m.roundNumber === 1 && m.bracketPosition === 1)!;
  assert.deepEqual([sf1Before.teamAId, sf1Before.teamBId], ['a1', 'b2']); // A1 vs B2

  // Admin corrects Group A match: a2 actually won 6-1!
  groupMatches[0] = { ...makeFinishedMatch('ga', 'a2', 'a1', [{ a: 6, b: 1 }]), categoryId: 'c_gk2', pool: 'A' };
  const q2 = computeGroupKnockoutQualifiers({ category: cat, teams, groupMatches });
  const b2 = generateKnockoutBracket({ categoryId: cat.id, entries: q2.entries, hasThirdPlaceMatch: true });
  const sf1After = b2.find((m) => m.roundNumber === 1 && m.bracketPosition === 1)!;
  assert.deepEqual([sf1After.teamAId, sf1After.teamBId], ['a2', 'b2']); // Now Pool A #1 (a2) vs Pool B #2 (b2)!
});





