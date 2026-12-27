import { getTeamGameTotals, normalizeScoringRules } from './padelScoring';
import type { Match, ScoringRules, StandingRow, Team, TieBreakCriterion } from './types';

export const DEFAULT_TIEBREAK_ORDER: TieBreakCriterion[] = [
  'points',
  'game_diff',
  'games_for',
  'head_to_head',
  'admin_draw',
];

interface BaseStats {
  team: Team;
  played: number;
  won: number;
  lost: number;
  gamesFor: number;
  gamesAgainst: number;
  gameDiff: number;
  points: number;
}

function calculateSubsetStats(
  teams: Team[],
  matches: Match[],
  rules: ScoringRules
): Map<string, BaseStats> {
  const teamIds = new Set(teams.map((t) => t.id));
  const map = new Map<string, BaseStats>();
  for (const t of teams) {
    map.set(t.id, {
      team: t,
      played: 0,
      won: 0,
      lost: 0,
      gamesFor: 0,
      gamesAgainst: 0,
      gameDiff: 0,
      points: 0,
    });
  }

  for (const m of matches) {
    if (m.status !== 'finished' || m.isBye || !m.teamAId || !m.teamBId) continue;
    if (!teamIds.has(m.teamAId) || !teamIds.has(m.teamBId)) continue;

    const aStats = map.get(m.teamAId)!;
    const bStats = map.get(m.teamBId)!;
    const totals = getTeamGameTotals(m.scoreState, m.scoringOverride ?? rules);

    aStats.played += 1;
    bStats.played += 1;
    aStats.gamesFor += totals.gamesA;
    aStats.gamesAgainst += totals.gamesB;
    bStats.gamesFor += totals.gamesB;
    bStats.gamesAgainst += totals.gamesA;

    const winnerId =
      m.winnerId ??
      (m.scoreState.winner === 'A'
        ? m.teamAId
        : m.scoreState.winner === 'B'
          ? m.teamBId
          : null);

    if (winnerId === m.teamAId) {
      aStats.won += 1;
      aStats.points += 1;
      bStats.lost += 1;
    } else if (winnerId === m.teamBId) {
      bStats.won += 1;
      bStats.points += 1;
      aStats.lost += 1;
    }
  }

  for (const s of map.values()) {
    s.gameDiff = s.gamesFor - s.gamesAgainst;
  }
  return map;
}

function getMetricValue(
  s: BaseStats,
  criterion: Exclude<TieBreakCriterion, 'head_to_head' | 'admin_draw'>
): number {
  if (criterion === 'points') return s.points;
  if (criterion === 'game_diff') return s.gameDiff;
  return s.gamesFor;
}

function formatCriterionReason(
  s: BaseStats,
  criterion: TieBreakCriterion,
  fromMini?: boolean,
  isTopOfBucket = true
): string {
  const winPrefix = fromMini ? 'Unggul mini-klasemen H2H: ' : 'Unggul ';
  if (criterion === 'points') {
    return fromMini
      ? `${isTopOfBucket ? 'Unggul ' : ''}head-to-head (${s.won} menang)`
      : `Poin klasemen (${s.points})`;
  }
  if (criterion === 'game_diff') {
    const sign = s.gameDiff > 0 ? `+${s.gameDiff}` : `${s.gameDiff}`;
    return isTopOfBucket && s.gameDiff > 0
      ? `${winPrefix}selisih game ${sign}`
      : `Selisih game ${sign}`;
  }
  if (criterion === 'games_for') {
    return isTopOfBucket
      ? `${winPrefix}game menang (${s.gamesFor})`
      : `Game menang (${s.gamesFor})`;
  }
  if (criterion === 'head_to_head') {
    return 'Unggul head-to-head';
  }
  return 'Urutan undian panitia';
}

function sortTiedGroup(
  group: BaseStats[],
  matches: Match[],
  rules: ScoringRules,
  order: TieBreakCriterion[],
  criterionIndex: number,
  manualDrawOrder: Record<string, number>,
  isMiniContext = false
): Array<{ stats: BaseStats; reason: string }> {
  if (group.length === 1) {
    return [{ stats: group[0], reason: '' }];
  }
  if (criterionIndex >= order.length) {
    // Deterministic fallback by manualDrawOrder, seed, then name
    const sorted = [...group].sort((a, b) => {
      const ma = manualDrawOrder[a.team.id] ?? Number.MAX_SAFE_INTEGER;
      const mb = manualDrawOrder[b.team.id] ?? Number.MAX_SAFE_INTEGER;
      if (ma !== mb) return ma - mb;
      const sa = a.team.seed ?? Number.MAX_SAFE_INTEGER;
      const sb = b.team.seed ?? Number.MAX_SAFE_INTEGER;
      if (sa !== sb) return sa - sb;
      return a.team.name.localeCompare(b.team.name);
    });
    return sorted.map((s) => ({
      stats: s,
      reason: s.played === 0 ? 'Belum bertanding' : 'Urutan seri / undian',
    }));
  }

  const criterion = order[criterionIndex];

  if (criterion === 'admin_draw') {
    const sorted = [...group].sort((a, b) => {
      const ma = manualDrawOrder[a.team.id] ?? Number.MAX_SAFE_INTEGER;
      const mb = manualDrawOrder[b.team.id] ?? Number.MAX_SAFE_INTEGER;
      if (ma !== mb) return ma - mb;
      return a.team.name.localeCompare(b.team.name);
    });
    return sorted.map((s) => ({
      stats: s,
      reason: 'Undian panitia',
    }));
  }

  if (criterion === 'head_to_head') {
    if (isMiniContext) {
      return sortTiedGroup(group, matches, rules, order, criterionIndex + 1, manualDrawOrder, true);
    }
    // Compute mini-standings strictly among the tied teams
    const tiedTeams = group.map((g) => g.team);
    const miniStatsMap = calculateSubsetStats(tiedTeams, matches, rules);
    const miniGroup = tiedTeams.map((t) => miniStatsMap.get(t.id)!);

    // Check if any match was played between these tied teams
    const anyMiniPlayed = miniGroup.some((m) => m.played > 0);
    if (!anyMiniPlayed) {
      return sortTiedGroup(group, matches, rules, order, criterionIndex + 1, manualDrawOrder, false);
    }

    const miniOrder: TieBreakCriterion[] = ['points', 'game_diff', 'games_for'];
    const miniResolved = sortTiedGroup(
      miniGroup,
      matches,
      rules,
      miniOrder,
      0,
      manualDrawOrder,
      true
    );

    // Group any teams still tied after mini-standings so remaining outer criteria can break them
    const byKey = new Map<string, BaseStats>();
    for (const g of group) byKey.set(g.team.id, g);

    const output: Array<{ stats: BaseStats; reason: string }> = [];
    let i = 0;
    while (i < miniResolved.length) {
      const curMini = miniResolved[i].stats;
      let j = i + 1;
      while (
        j < miniResolved.length &&
        miniResolved[j].stats.points === curMini.points &&
        miniResolved[j].stats.gameDiff === curMini.gameDiff &&
        miniResolved[j].stats.gamesFor === curMini.gamesFor
      ) {
        j++;
      }
      if (j - i === 1) {
        output.push({
          stats: byKey.get(curMini.team.id)!,
          reason: miniResolved[i].reason || 'Unggul head-to-head',
        });
      } else {
        const subGroup = miniResolved.slice(i, j).map((item) => byKey.get(item.stats.team.id)!);
        const subResolved = sortTiedGroup(
          subGroup,
          matches,
          rules,
          order,
          criterionIndex + 1,
          manualDrawOrder,
          false
        );
        output.push(...subResolved);
      }
      i = j;
    }
    return output;
  }

  // Numeric criterion: points, game_diff, or games_for
  const sorted = [...group].sort((a, b) => getMetricValue(b, criterion) - getMetricValue(a, criterion));
  const result: Array<{ stats: BaseStats; reason: string }> = [];

  let i = 0;
  while (i < sorted.length) {
    const val = getMetricValue(sorted[i], criterion);
    let j = i + 1;
    while (j < sorted.length && getMetricValue(sorted[j], criterion) === val) {
      j++;
    }
    const bucket = sorted.slice(i, j);
    if (bucket.length === 1) {
      result.push({
        stats: bucket[0],
        reason:
          bucket[0].played === 0
            ? 'Belum bertanding'
            : formatCriterionReason(bucket[0], criterion, isMiniContext, i === 0),
      });
    } else {
      const sub = sortTiedGroup(
        bucket,
        matches,
        rules,
        order,
        criterionIndex + 1,
        manualDrawOrder,
        isMiniContext
      );
      result.push(...sub);
    }
    i = j;
  }
  return result;
}

export function computePoolStandings(
  teams: Team[],
  matches: Match[],
  rawRules: ScoringRules,
  tieBreakOrder: TieBreakCriterion[] = DEFAULT_TIEBREAK_ORDER,
  manualDrawOrder: Record<string, number> = {}
): StandingRow[] {
  if (teams.length === 0) return [];
  const rules = normalizeScoringRules(rawRules);
  const order = tieBreakOrder.length > 0 ? tieBreakOrder : DEFAULT_TIEBREAK_ORDER;
  const statsMap = calculateSubsetStats(teams, matches, rules);
  const allStats = teams.map((t) => statsMap.get(t.id)!);

  const ordered = sortTiedGroup(allStats, matches, rules, order, 0, manualDrawOrder, false);

  return ordered.map((item, idx) => {
    const s = item.stats;
    const playedDiv = s.played > 0 ? s.played : 1;
    return {
      teamId: s.team.id,
      teamName: s.team.name,
      player1: s.team.player1,
      player2: s.team.player2,
      pool: s.team.pool ?? '-',
      seed: s.team.seed,
      played: s.played,
      won: s.won,
      lost: s.lost,
      gamesFor: s.gamesFor,
      gamesAgainst: s.gamesAgainst,
      gameDiff: s.gameDiff,
      points: s.points,
      avgPoints: Number((s.points / playedDiv).toFixed(3)),
      avgGameDiff: Number((s.gameDiff / playedDiv).toFixed(3)),
      avgGamesFor: Number((s.gamesFor / playedDiv).toFixed(3)),
      rank: idx + 1,
      rankReason:
        item.reason ||
        (s.played === 0
          ? 'Belum bertanding'
          : idx === 0
            ? `Peringkat 1 (${s.points} poin)`
            : `Poin ${s.points} · SG ${s.gameDiff >= 0 ? `+${s.gameDiff}` : s.gameDiff}`),
    };
  });
}

export function compareCrossPoolStandings(rows: StandingRow[]): StandingRow[] {
  return [...rows].sort((a, b) => {
    if (b.avgPoints !== a.avgPoints) return b.avgPoints - a.avgPoints;
    if (b.avgGameDiff !== a.avgGameDiff) return b.avgGameDiff - a.avgGameDiff;
    if (b.avgGamesFor !== a.avgGamesFor) return b.avgGamesFor - a.avgGamesFor;
    return a.teamName.localeCompare(b.teamName);
  });
}
