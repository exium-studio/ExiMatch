import { createInitialScoreState, getEffectiveMatchRules } from './padelScoring';
import { compareCrossPoolStandings, computePoolStandings } from './standings';
import type { Category, Match, Team } from './types';

function makeId(prefix: string, idx: number): string {
  return `${prefix}_${idx}_${Math.random().toString(36).slice(2, 7)}`;
}

export function generateRoundRobinMatches(
  categoryId: string,
  poolName: string,
  poolTeams: Team[],
  startingCourtCount = 2
): Match[] {
  const sorted = [...poolTeams].sort((a, b) => {
    const pa = a.poolPosition ?? 999;
    const pb = b.poolPosition ?? 999;
    if (pa !== pb) return pa - pb;
    return a.name.localeCompare(b.name);
  });

  if (sorted.length < 2) return [];

  const list: Array<Team | null> = [...sorted];
  if (list.length % 2 === 1) {
    list.push(null); // BYE sentinel for circle method
  }

  const n = list.length;
  const numRounds = n - 1;
  const matches: Match[] = [];
  let matchCounter = 1;

  for (let round = 0; round < numRounds; round++) {
    for (let i = 0; i < n / 2; i++) {
      const t1 = list[i];
      const t2 = list[n - 1 - i];
      if (!t1 || !t2) continue;

      const court = ((matchCounter - 1) % Math.max(1, startingCourtCount)) + 1;
      matches.push({
        id: makeId(`m_${categoryId}_${poolName}`, matchCounter++),
        categoryId,
        stage: 'group',
        roundNumber: round + 1,
        roundLabel: `Pool ${poolName} · Putaran ${round + 1}`,
        bracketPosition: matchCounter - 1,
        pool: poolName,
        teamAId: t1.id,
        teamBId: t2.id,
        teamALabel: t1.name,
        teamBLabel: t2.name,
        nextMatchId: null,
        nextMatchSlot: null,
        loserNextMatchId: null,
        loserNextMatchSlot: null,
        courtNumber: court,
        scheduledTime: null,
        status: 'scheduled',
        scoreState: createInitialScoreState('A'),
        winnerId: null,
        lockedByUserId: null,
        lockedByName: null,
        lockedAt: null,
        assignedRefereeId: null,
        isBye: false,
      });
    }

    // Rotate circle keeping index 0 fixed
    const last = list.pop()!;
    list.splice(1, 0, last);
  }

  return matches;
}

/**
 * Generates standard tournament bracket slot ordering of size P (power of 2)
 * so seed 1 meets seed 2 only in the final, seeds 1..4 in semifinals,
 * and BYEs (ranks > N) are paired against top seeds (no BYE vs BYE).
 */
export function buildSeededSlotOrder(bracketSize: number): number[] {
  let slots = [1, 2];
  while (slots.length < bracketSize) {
    const nextSum = slots.length * 2 + 1;
    const expanded: number[] = [];
    for (const s of slots) {
      expanded.push(s, nextSum - s);
    }
    slots = expanded;
  }
  return slots;
}

export function getKnockoutRoundLabel(roundSize: number): string {
  if (roundSize === 2) return 'Final';
  if (roundSize === 4) return 'Semifinal';
  if (roundSize === 8) return 'Perempat Final';
  if (roundSize === 16) return '16 Besar';
  if (roundSize === 32) return '32 Besar';
  return `Babak ${roundSize} Besar`;
}

export interface KnockoutEntry {
  teamId: string | null;
  label: string;
  seed: number | null;
}

export function generateKnockoutBracket(params: {
  categoryId: string;
  entries: KnockoutEntry[];
  hasThirdPlaceMatch?: boolean;
  courtCount?: number;
}): Match[] {
  const { categoryId, entries, hasThirdPlaceMatch = false, courtCount = 2 } = params;
  if (entries.length < 2) return [];

  // Sort entries: explicit seeds first, then unseeded in given order
  const seeded = [...entries].sort((a, b) => {
    const sa = a.seed ?? Number.MAX_SAFE_INTEGER;
    const sb = b.seed ?? Number.MAX_SAFE_INTEGER;
    return sa - sb;
  });

  let bracketSize = 2;
  while (bracketSize < seeded.length) {
    bracketSize *= 2;
  }

  const slotOrder = buildSeededSlotOrder(bracketSize);
  const totalRounds = Math.log2(bracketSize);

  const rounds: Match[][] = [];
  let seq = 1;

  // Create matches round by round from Final backwards or Round 1 forwards
  for (let r = 1; r <= totalRounds; r++) {
    const matchCount = bracketSize / Math.pow(2, r);
    const roundSize = matchCount * 2;
    const roundLabel = getKnockoutRoundLabel(roundSize);
    const roundMatches: Match[] = [];

    for (let pos = 0; pos < matchCount; pos++) {
      roundMatches.push({
        id: makeId(`ko_${categoryId}_r${r}`, seq++),
        categoryId,
        stage: 'knockout',
        roundNumber: r,
        roundLabel,
        bracketPosition: pos + 1,
        pool: null,
        teamAId: null,
        teamBId: null,
        teamALabel: 'TBD',
        teamBLabel: 'TBD',
        nextMatchId: null,
        nextMatchSlot: null,
        loserNextMatchId: null,
        loserNextMatchSlot: null,
        courtNumber: ((pos) % Math.max(1, courtCount)) + 1,
        scheduledTime: null,
        status: 'scheduled',
        scoreState: createInitialScoreState('A'),
        winnerId: null,
        lockedByUserId: null,
        lockedByName: null,
        lockedAt: null,
        assignedRefereeId: null,
        isBye: false,
      });
    }
    rounds.push(roundMatches);
  }

  // Link nextMatchId & nextMatchSlot
  for (let r = 0; r < rounds.length - 1; r++) {
    const cur = rounds[r];
    const nxt = rounds[r + 1];
    for (let i = 0; i < cur.length; i++) {
      const parent = nxt[Math.floor(i / 2)];
      cur[i].nextMatchId = parent.id;
      cur[i].nextMatchSlot = i % 2 === 0 ? 'A' : 'B';
    }
  }

  // Optional 3rd-place match when there are >= 4 bracket slots (at least Semifinal round)
  let thirdPlaceMatch: Match | null = null;
  if (hasThirdPlaceMatch && rounds.length >= 2) {
    const sfRound = rounds[rounds.length - 2];
    thirdPlaceMatch = {
      id: makeId(`ko_${categoryId}_3rd`, seq++),
      categoryId,
      stage: 'knockout',
      roundNumber: totalRounds,
      roundLabel: 'Perebutan Juara 3',
      bracketPosition: 2,
      pool: null,
      teamAId: null,
      teamBId: null,
      teamALabel: 'Kalah SF 1',
      teamBLabel: 'Kalah SF 2',
      nextMatchId: null,
      nextMatchSlot: null,
      loserNextMatchId: null,
      loserNextMatchSlot: null,
      courtNumber: 1,
      scheduledTime: null,
      status: 'scheduled',
      scoreState: createInitialScoreState('A'),
      winnerId: null,
      lockedByUserId: null,
      lockedByName: null,
      lockedAt: null,
      assignedRefereeId: null,
      isBye: false,
    };
    if (sfRound[0]) {
      sfRound[0].loserNextMatchId = thirdPlaceMatch.id;
      sfRound[0].loserNextMatchSlot = 'A';
    }
    if (sfRound[1]) {
      sfRound[1].loserNextMatchId = thirdPlaceMatch.id;
      sfRound[1].loserNextMatchSlot = 'B';
    }
  }

  // Populate Round 1 with seeded entries & BYEs
  const r1 = rounds[0];
  for (let i = 0; i < r1.length; i++) {
    const rankA = slotOrder[i * 2];
    const rankB = slotOrder[i * 2 + 1];
    const entryA = seeded[rankA - 1] ?? null;
    const entryB = seeded[rankB - 1] ?? null;

    r1[i].teamAId = entryA?.teamId ?? null;
    r1[i].teamALabel = entryA ? entryA.label : 'BYE';
    r1[i].teamBId = entryB?.teamId ?? null;
    r1[i].teamBLabel = entryB ? entryB.label : 'BYE';

    // Handle BYE auto-advance (only advance once real teamId is assigned; keep skeleton pending if still undrawn)
    if (entryA && !entryB) {
      r1[i].isBye = true;
      if (entryA.teamId) {
        r1[i].status = 'finished';
        r1[i].winnerId = entryA.teamId;
        if (r1[i].nextMatchId && rounds[1]) {
          const parent = rounds[1].find((m) => m.id === r1[i].nextMatchId);
          if (parent) {
            if (r1[i].nextMatchSlot === 'A') {
              parent.teamAId = entryA.teamId;
              parent.teamALabel = entryA.label;
            } else {
              parent.teamBId = entryA.teamId;
              parent.teamBLabel = entryA.label;
            }
          }
        }
      }
    } else if (!entryA && entryB) {
      r1[i].isBye = true;
      if (entryB.teamId) {
        r1[i].status = 'finished';
        r1[i].winnerId = entryB.teamId;
        if (r1[i].nextMatchId && rounds[1]) {
          const parent = rounds[1].find((m) => m.id === r1[i].nextMatchId);
          if (parent) {
            if (r1[i].nextMatchSlot === 'A') {
              parent.teamAId = entryB.teamId;
              parent.teamALabel = entryB.label;
            } else {
              parent.teamBId = entryB.teamId;
              parent.teamBLabel = entryB.label;
            }
          }
        }
      }
    }
  }

  const all = rounds.flat();
  if (thirdPlaceMatch) all.push(thirdPlaceMatch);
  return all;
}

/**
 * Maps qualified teams from multiple pools using cross-over pairing:
 * e.g., 2 pools (A, B) with top 2 -> [A1, B2, B1, A2] -> SF1: A1 vs B2, SF2: B1 vs A2.
 * For 4 pools (A,B,C,D) with top 2 -> A1 vs B2, C1 vs D2, B1 vs A2, D1 vs C2.
 */
export function buildCrossPoolQualifiers(
  poolStandings: Record<string, Array<{ teamId: string; teamName: string }>>,
  advancePerPool: number,
  bestThirdTeams: Array<{ teamId: string; teamName: string; pool: string }> = []
): KnockoutEntry[] {
  const poolNames = Object.keys(poolStandings).sort();
  if (poolNames.length === 0) return [];

  if (poolNames.length === 2 && advancePerPool === 2 && bestThirdTeams.length === 0) {
    const [pA, pB] = poolNames;
    const a1 = poolStandings[pA]?.[0];
    const a2 = poolStandings[pA]?.[1];
    const b1 = poolStandings[pB]?.[0];
    const b2 = poolStandings[pB]?.[1];
    const list: KnockoutEntry[] = [];
    if (a1) list.push({ teamId: a1.teamId, label: a1.teamName, seed: 1 });
    if (b1) list.push({ teamId: b1.teamId, label: b1.teamName, seed: 2 });
    if (a2) list.push({ teamId: a2.teamId, label: a2.teamName, seed: 3 });
    if (b2) list.push({ teamId: b2.teamId, label: b2.teamName, seed: 4 });
    // Note: buildSeededSlotOrder(4) gives [1, 4, 3, 2] -> Seed 1 (A1) vs Seed 4 (B2), Seed 3 (A2) vs Seed 2 (B1)!
    return list;
  }

  // General case: seed by rank across pools so rank 1s are top seeds, rank 2s reversed across pools
  const entries: KnockoutEntry[] = [];
  let seedCounter = 1;
  for (let rankIdx = 0; rankIdx < advancePerPool; rankIdx++) {
    const orderedPools = rankIdx % 2 === 1 ? [...poolNames].reverse() : poolNames;
    for (const p of orderedPools) {
      const row = poolStandings[p]?.[rankIdx];
      if (row) {
        entries.push({ teamId: row.teamId, label: row.teamName, seed: seedCounter++ });
      }
    }
  }
  for (const third of bestThirdTeams) {
    entries.push({ teamId: third.teamId, label: third.teamName, seed: seedCounter++ });
  }
  return entries;
}

export interface BracketRoundGroup {
  roundNumber: number;
  label: string;
  matches: Match[];
}

export function groupKnockoutMatches(koMatches: Match[]): {
  mainBracketRounds: BracketRoundGroup[];
  thirdPlaceMatch: Match | null;
} {
  const thirdPlaceMatch =
    koMatches.find((m) => m.roundLabel === 'Perebutan Juara 3') ?? null;
  const mainMatches = koMatches.filter((m) => m.roundLabel !== 'Perebutan Juara 3');
  const roundNums = [...new Set(mainMatches.map((m) => m.roundNumber))].sort(
    (a, b) => a - b
  );
  const mainBracketRounds = roundNums.map((r) => ({
    roundNumber: r,
    label: mainMatches.find((m) => m.roundNumber === r)?.roundLabel || `Babak ${r}`,
    matches: mainMatches
      .filter((m) => m.roundNumber === r)
      .sort((a, b) => a.bracketPosition - b.bracketPosition),
  }));
  return { mainBracketRounds, thirdPlaceMatch };
}

export function applyMatchReset(match: Match): Match {
  return {
    ...match,
    status: 'scheduled',
    scoreState: createInitialScoreState('A'),
    winnerId: null,
    lockedByUserId: null,
    lockedByName: null,
    lockedAt: null,
  };
}

function getDefaultKnockoutSlotLabel(match: Match, slot: 'A' | 'B'): string {
  if (match.roundLabel === 'Perebutan Juara 3') {
    return slot === 'A' ? 'Kalah SF 1' : 'Kalah SF 2';
  }
  return 'TBD';
}

/**
 * Recursively clears downstream knockout slots fed by `sourceMatchId`
 * and resets any downstream knockout matches that had already started/finished
 * using the cleared participant.
 */
export function clearKnockoutDependents(
  categoryMatches: Match[],
  sourceMatchId: string
): { allMatches: Match[]; changedMatches: Match[] } {
  const cloned = categoryMatches.map((m) => ({ ...m }));
  const byId = new Map<string, Match>();
  for (const m of cloned) byId.set(m.id, m);

  const changedIds = new Set<string>();
  const visited = new Set<string>();

  function clearTargetSlot(
    target: Match,
    slot: 'A' | 'B'
  ): boolean {
    const defaultLabel = getDefaultKnockoutSlotLabel(target, slot);
    const hadTeam =
      slot === 'A'
        ? target.teamAId !== null || target.teamALabel !== defaultLabel
        : target.teamBId !== null || target.teamBLabel !== defaultLabel;

    if (slot === 'A') {
      target.teamAId = null;
      target.teamALabel = defaultLabel;
    } else {
      target.teamBId = null;
      target.teamBLabel = defaultLabel;
    }

    const hadResult =
      target.status !== 'scheduled' ||
      target.winnerId !== null ||
      target.scoreState.sets.length > 0 ||
      target.scoreState.pointLog.length > 0 ||
      target.scoreState.gameA > 0 ||
      target.scoreState.gameB > 0;

    if (hadResult) {
      const reset = applyMatchReset(target);
      Object.assign(target, reset);
      // Re-apply cleared slot cleanly
      if (slot === 'A') {
        target.teamAId = null;
        target.teamALabel = defaultLabel;
      } else {
        target.teamBId = null;
        target.teamBLabel = defaultLabel;
      }
      changedIds.add(target.id);
      return true;
    }

    if (hadTeam) {
      changedIds.add(target.id);
    }
    return false;
  }

  function clearFrom(matchId: string) {
    if (visited.has(matchId)) return;
    visited.add(matchId);

    const src = byId.get(matchId);
    if (!src || src.stage !== 'knockout') return;

    if (src.nextMatchId && src.nextMatchSlot) {
      const next = byId.get(src.nextMatchId);
      if (next) {
        const shouldCascade = clearTargetSlot(next, src.nextMatchSlot);
        if (shouldCascade) {
          clearFrom(next.id);
        }
      }
    }

    if (src.loserNextMatchId && src.loserNextMatchSlot) {
      const loserNext = byId.get(src.loserNextMatchId);
      if (loserNext) {
        const shouldCascade = clearTargetSlot(loserNext, src.loserNextMatchSlot);
        if (shouldCascade) {
          clearFrom(loserNext.id);
        }
      }
    }
  }

  clearFrom(sourceMatchId);

  return {
    allMatches: cloned,
    changedMatches: cloned.filter((m) => changedIds.has(m.id)),
  };
}

export interface GroupQualifierPreview {
  teamId: string;
  teamName: string;
  pool: string;
  poolRank: number;
  isBestThird: boolean;
  slotLabel: string;
}

export function computeGroupKnockoutQualifiers(params: {
  category: Category;
  teams: Team[];
  groupMatches: Match[];
}): {
  entries: KnockoutEntry[];
  qualifiersSummary: GroupQualifierPreview[];
  unfinishedGroupMatches: number;
  totalGroupMatches: number;
} {
  const { category, teams, groupMatches } = params;
  const poolNames = [...new Set(teams.map((t) => t.pool).filter(Boolean) as string[])].sort();
  if (poolNames.length === 0) {
    return {
      entries: [],
      qualifiersSummary: [],
      unfinishedGroupMatches: 0,
      totalGroupMatches: groupMatches.filter((m) => !m.isBye).length,
    };
  }

  const poolStandingsMap: Record<string, Array<{ teamId: string; teamName: string }>> = {};
  const thirdPlaceCandidates = [];
  const qualifiersSummary: GroupQualifierPreview[] = [];

  for (const p of poolNames) {
    const pTeams = teams.filter((t) => t.pool === p);
    const rows = computePoolStandings(
      pTeams,
      groupMatches.filter((m) => m.pool === p),
      getEffectiveMatchRules(category, { stage: 'group', roundLabel: `Pool ${p}` }),
      category.tieBreakOrder,
      category.manualDrawOrder
    );
    poolStandingsMap[p] = rows;
    for (let i = 0; i < category.advancePerPool; i++) {
      const r = rows[i];
      if (r) {
        qualifiersSummary.push({
          teamId: r.teamId,
          teamName: r.teamName,
          pool: p,
          poolRank: i + 1,
          isBestThird: false,
          slotLabel: `Pool ${p} #${i + 1}`,
        });
      }
    }
    if (rows[category.advancePerPool]) {
      thirdPlaceCandidates.push(rows[category.advancePerPool]);
    }
  }

  const bestThird =
    category.bestThirdCount > 0
      ? compareCrossPoolStandings(thirdPlaceCandidates)
          .slice(0, category.bestThirdCount)
          .map((r) => {
            qualifiersSummary.push({
              teamId: r.teamId,
              teamName: r.teamName,
              pool: r.pool,
              poolRank: category.advancePerPool + 1,
              isBestThird: true,
              slotLabel: `Peringkat ${category.advancePerPool + 1} Terbaik (Pool ${r.pool})`,
            });
            return { teamId: r.teamId, teamName: r.teamName, pool: r.pool };
          })
      : [];

  const entries = buildCrossPoolQualifiers(poolStandingsMap, category.advancePerPool, bestThird);
  const nonByeGroup = groupMatches.filter((m) => !m.isBye);
  const unfinishedGroupMatches = nonByeGroup.filter((m) => m.status !== 'finished').length;

  return {
    entries,
    qualifiersSummary,
    unfinishedGroupMatches,
    totalGroupMatches: nonByeGroup.length,
  };
}

