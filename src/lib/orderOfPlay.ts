import type { Category, CategoryTier, Match, Team } from './types';

export interface OrderOfPlaySlot {
  wave: number; // 0 = Live now, 1+ = Upcoming waves
  courtNumber: number;
  match: Match;
  category: Category | undefined;
  restWaves: number | null; // null on first match of session, 0 = back-to-back, 1+ = rested N waves
  isBackToBack: boolean;
}

export interface OrderOfPlayWave {
  wave: number;
  label: string;
  isLiveWave: boolean;
  slots: OrderOfPlaySlot[];
}

export interface OrderOfPlayPlan {
  liveWave: OrderOfPlayWave | null;
  upcomingWaves: OrderOfPlayWave[];
  finishedMatches: Match[];
  backToBackCount: number;
  totalUpcoming: number;
}

function getTierPriority(tier?: CategoryTier | string): number {
  if (tier === 'gold') return 3;
  if (tier === 'silver') return 2;
  if (tier === 'bronze') return 1;
  return 2;
}

function getParticipantKeys(match: Match, teamMap: Map<string, Team>): string[] {
  const keys: string[] = [];
  const addTeam = (teamId: string | null) => {
    if (!teamId) return;
    keys.push(`team:${teamId}`);
    const t = teamMap.get(teamId);
    if (t) {
      for (const rawPlayer of [t.player1, t.player2]) {
        const norm = rawPlayer.trim().toLowerCase();
        if (norm && norm !== '-' && norm !== 'tbd' && norm !== 'bye') {
          keys.push(`player:${norm}`);
        }
      }
    }
  };
  addTeam(match.teamAId);
  addTeam(match.teamBId);
  return keys;
}

/**
 * Builds an interleaved, stamina-aware Order of Play across all categories & courts:
 * - Interleaves Gold, Silver, and Bronze across waves and courts (never all Gold first, then Silver).
 * - Gives Gold tier primary showcase priority while keeping Silver & Bronze progressing smoothly.
 * - Prevents players/teams from playing consecutive waves whenever rested matches exist.
 */
export function buildOrderOfPlay(params: {
  matches: Match[];
  categories: Category[];
  teams: Team[];
  courtCount: number;
}): OrderOfPlayPlan {
  const { matches, categories, teams } = params;
  const maxCourts = Math.max(1, Math.floor(params.courtCount || 1));

  const catMap = new Map<string, Category>();
  for (const c of categories) catMap.set(c.id, c);

  const teamMap = new Map<string, Team>();
  for (const t of teams) teamMap.set(t.id, t);

  const nonBye = matches.filter((m) => !m.isBye);
  const liveMatches = nonBye
    .filter((m) => m.status === 'live')
    .sort((a, b) => (a.courtNumber ?? 99) - (b.courtNumber ?? 99));
  const finishedMatches = nonBye.filter((m) => m.status === 'finished');
  const pending = nonBye.filter((m) => m.status === 'scheduled');

  // Track the most recent wave index each participant played.
  // Live matches occupy wave 0 so participants currently on court rest during wave 1 when possible.
  const lastWavePlayed = new Map<string, number>();
  for (const m of liveMatches) {
    for (const p of getParticipantKeys(m, teamMap)) {
      lastWavePlayed.set(p, 0);
    }
  }

  const liveWave: OrderOfPlayWave | null =
    liveMatches.length > 0
      ? {
          wave: 0,
          label: 'Sedang Berlangsung (Live)',
          isLiveWave: true,
          slots: liveMatches.map((m, idx) => ({
            wave: 0,
            courtNumber: m.courtNumber ?? ((idx % maxCourts) + 1),
            match: m,
            category: catMap.get(m.categoryId),
            restWaves: null,
            isBackToBack: false,
          })),
        }
      : null;

  if (pending.length === 0) {
    return {
      liveWave,
      upcomingWaves: [],
      finishedMatches,
      backToBackCount: 0,
      totalUpcoming: 0,
    };
  }

  // Track per-category total & scheduled counts so categories interleave proportionally
  const totalByCategory = new Map<string, number>();
  const scheduledByCategory = new Map<string, number>();
  for (const m of pending) {
    totalByCategory.set(m.categoryId, (totalByCategory.get(m.categoryId) ?? 0) + 1);
  }

  // Track category round minima so earlier rounds of a category go before later rounds
  const remaining = [...pending];
  const upcomingWaves: OrderOfPlayWave[] = [];
  let waveNumber = 1;
  let totalBackToBack = 0;
  let lastSingleWaveCategoryId: string | null = null;

  while (remaining.length > 0 && waveNumber <= 200) {
    const waveMatches: Array<{
      match: Match;
      restWaves: number | null;
      isBackToBack: boolean;
    }> = [];
    const activeParticipantsInWave = new Set<string>();
    const waveCatCounts = new Map<string, number>();

    // Determine earliest unscheduled roundNumber per category among remaining matches
    const earliestRoundByCat = new Map<string, number>();
    for (const m of remaining) {
      const stageRank = m.stage === 'group' ? m.roundNumber : 100 + m.roundNumber;
      const cur = earliestRoundByCat.get(m.categoryId);
      if (cur === undefined || stageRank < cur) {
        earliestRoundByCat.set(m.categoryId, stageRank);
      }
    }

    while (waveMatches.length < maxCourts && remaining.length > 0) {
      // Filter matches whose participants are not already playing in this wave
      const nonConflicting = remaining
        .map((m, idx) => ({ match: m, idx }))
        .filter(({ match }) => {
          const keys = getParticipantKeys(match, teamMap);
          return !keys.some((k) => activeParticipantsInWave.has(k));
        });

      if (nonConflicting.length === 0) break;

      const evaluated = nonConflicting.map(({ match, idx }) => {
        const keys = getParticipantKeys(match, teamMap);
        let backToBackTeams = 0;
        let minRest: number | null = null;

        for (const k of keys) {
          const prev = lastWavePlayed.get(k);
          if (prev !== undefined) {
            const rest = waveNumber - prev - 1;
            if (rest <= 0) backToBackTeams += 1;
            if (minRest === null || rest < minRest) minRest = rest;
          }
        }

        const cat = catMap.get(match.categoryId);
        const tierPrio = getTierPriority(cat?.tier);
        const inWaveCatCount = waveCatCounts.get(match.categoryId) ?? 0;
        const catTotal = totalByCategory.get(match.categoryId) ?? 1;
        const catDone = scheduledByCategory.get(match.categoryId) ?? 0;
        const progressRatio = catDone / catTotal;
        const stageRank = match.stage === 'group' ? match.roundNumber : 100 + match.roundNumber;
        const roundDelta = stageRank - (earliestRoundByCat.get(match.categoryId) ?? stageRank);
        const readyBonus = match.teamAId && match.teamBId ? 0 : 1; // Known pairings before TBD

        return {
          match,
          idx,
          keys,
          backToBackTeams,
          minRest,
          tierPrio,
          inWaveCatCount,
          progressRatio,
          roundDelta,
          readyBonus,
        };
      });

      const hasRestedOption = evaluated.some((c) => c.backToBackTeams === 0);

      // Stamina protection: if at least 1 match is already scheduled in this wave,
      // do NOT force a tired (back-to-back) team onto an extra court — let them rest this wave!
      if (waveMatches.length > 0 && !hasRestedOption) {
        break;
      }

      const poolToRank = hasRestedOption
        ? evaluated.filter((c) => c.backToBackTeams === 0)
        : evaluated;

      poolToRank.sort((a, b) => {
        // 1. Real matchups before TBD placeholders
        if (a.readyBonus !== b.readyBonus) return a.readyBonus - b.readyBonus;

        // 2. Fewer back-to-back participants (when forced)
        if (a.backToBackTeams !== b.backToBackTeams) {
          return a.backToBackTeams - b.backToBackTeams;
        }

        // 3. Interleave categories inside the same wave (prefer category not yet in this wave)
        if (a.inWaveCatCount !== b.inWaveCatCount) {
          return a.inWaveCatCount - b.inWaveCatCount;
        }

        // 4. For single-court / consecutive wave slots, avoid repeating the exact same category back-to-back
        if (waveMatches.length === 0 && lastSingleWaveCategoryId) {
          const aSame = a.match.categoryId === lastSingleWaveCategoryId ? 1 : 0;
          const bSame = b.match.categoryId === lastSingleWaveCategoryId ? 1 : 0;
          if (aSame !== bSame) return aSame - bSame;
        }

        // 5. Keep Gold slightly ahead while balancing Silver & Bronze progress
        // Score combines category completion ratio (lower = needs turn) minus subtle Gold priority
        const aCatScore = a.progressRatio - a.tierPrio * 0.08;
        const bCatScore = b.progressRatio - b.tierPrio * 0.08;
        if (Math.abs(aCatScore - bCatScore) > 0.01) {
          return aCatScore - bCatScore;
        }

        // 6. Earlier round within category first (Putaran 1 before Putaran 2)
        if (a.roundDelta !== b.roundDelta) return a.roundDelta - b.roundDelta;

        // 7. Prefer teams that have waited more waves (larger minRest)
        const aRest = a.minRest ?? 999;
        const bRest = b.minRest ?? 999;
        if (aRest !== bRest) return bRest - aRest;

        // 8. Tie-break by tier priority (Gold > Silver > Bronze) then bracket position
        if (a.tierPrio !== b.tierPrio) return b.tierPrio - a.tierPrio;
        return a.match.bracketPosition - b.match.bracketPosition;
      });

      const chosen = poolToRank[0];
      remaining.splice(chosen.idx, 1);

      waveMatches.push({
        match: chosen.match,
        restWaves: chosen.minRest,
        isBackToBack: chosen.backToBackTeams > 0,
      });

      if (chosen.backToBackTeams > 0) totalBackToBack += 1;
      for (const k of chosen.keys) {
        activeParticipantsInWave.add(k);
        lastWavePlayed.set(k, waveNumber);
      }
      waveCatCounts.set(
        chosen.match.categoryId,
        (waveCatCounts.get(chosen.match.categoryId) ?? 0) + 1
      );
      scheduledByCategory.set(
        chosen.match.categoryId,
        (scheduledByCategory.get(chosen.match.categoryId) ?? 0) + 1
      );
    }

    if (waveMatches.length === 0) break;

    if (waveMatches.length === 1) {
      lastSingleWaveCategoryId = waveMatches[0].match.categoryId;
    } else {
      lastSingleWaveCategoryId = null;
    }

    // Assign courts cleanly within the wave: Gold gets showcase lower court numbers while Silver/Bronze run on adjacent courts
    const sortedForCourts = [...waveMatches].sort((a, b) => {
      const ta = getTierPriority(catMap.get(a.match.categoryId)?.tier);
      const tb = getTierPriority(catMap.get(b.match.categoryId)?.tier);
      if (ta !== tb) return tb - ta;
      return (a.match.courtNumber ?? 99) - (b.match.courtNumber ?? 99);
    });

    const slots: OrderOfPlaySlot[] = sortedForCourts.map((item, idx) => ({
      wave: waveNumber,
      courtNumber: idx + 1,
      match: item.match,
      category: catMap.get(item.match.categoryId),
      restWaves: item.restWaves,
      isBackToBack: item.isBackToBack,
    }));

    upcomingWaves.push({
      wave: waveNumber,
      label: `Gelombang ${waveNumber}`,
      isLiveWave: false,
      slots,
    });

    waveNumber += 1;
  }

  return {
    liveWave,
    upcomingWaves,
    finishedMatches,
    backToBackCount: totalBackToBack,
    totalUpcoming: pending.length,
  };
}
