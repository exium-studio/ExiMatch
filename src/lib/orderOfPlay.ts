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

export interface OrderOfPlayCourtQueue {
  courtNumber: number;
  liveSlots: OrderOfPlaySlot[];
  upcomingSlots: OrderOfPlaySlot[];
  finishedMatches: Match[];
}

export interface OrderOfPlayPlan {
  liveWave: OrderOfPlayWave | null;
  upcomingWaves: OrderOfPlayWave[];
  courtQueues: OrderOfPlayCourtQueue[];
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
 * - Balances assignments across all active courts so every court has a clear queue.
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

  // Track per-court load and last category so courts stay balanced and interleaved
  const courtLoad = new Map<number, number>();
  const lastCategoryByCourt = new Map<number, string>();
  const liveCourts = new Set<number>();
  for (let c = 1; c <= maxCourts; c++) {
    courtLoad.set(c, 0);
  }

  const liveSlots: OrderOfPlaySlot[] = liveMatches.map((m, idx) => {
    const rawCourt = m.courtNumber ?? ((idx % maxCourts) + 1);
    const courtNum = Math.min(maxCourts, Math.max(1, rawCourt));
    liveCourts.add(courtNum);
    courtLoad.set(courtNum, (courtLoad.get(courtNum) ?? 0) + 1);
    lastCategoryByCourt.set(courtNum, m.categoryId);
    return {
      wave: 0,
      courtNumber: courtNum,
      match: m,
      category: catMap.get(m.categoryId),
      restWaves: null,
      isBackToBack: false,
    };
  });

  const liveWave: OrderOfPlayWave | null =
    liveSlots.length > 0
      ? {
          wave: 0,
          label: 'Sedang Berlangsung (Live)',
          isLiveWave: true,
          slots: liveSlots,
        }
      : null;

  const buildCourtQueues = (waves: OrderOfPlayWave[]): OrderOfPlayCourtQueue[] => {
    const queues = new Map<number, OrderOfPlayCourtQueue>();
    for (let c = 1; c <= maxCourts; c++) {
      queues.set(c, {
        courtNumber: c,
        liveSlots: [],
        upcomingSlots: [],
        finishedMatches: [],
      });
    }
    for (const s of liveSlots) {
      queues.get(s.courtNumber)?.liveSlots.push(s);
    }
    for (const w of waves) {
      for (const s of w.slots) {
        queues.get(s.courtNumber)?.upcomingSlots.push(s);
      }
    }
    for (const m of finishedMatches) {
      const c = Math.min(maxCourts, Math.max(1, m.courtNumber ?? 1));
      queues.get(c)?.finishedMatches.push(m);
    }
    return Array.from(queues.values()).sort((a, b) => a.courtNumber - b.courtNumber);
  };

  if (pending.length === 0) {
    return {
      liveWave,
      upcomingWaves: [],
      courtQueues: buildCourtQueues([]),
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

    const earliestRoundByCat = new Map<string, number>();
    for (const m of remaining) {
      const stageRank = m.stage === 'group' ? m.roundNumber : 100 + m.roundNumber;
      const cur = earliestRoundByCat.get(m.categoryId);
      if (cur === undefined || stageRank < cur) {
        earliestRoundByCat.set(m.categoryId, stageRank);
      }
    }

    while (waveMatches.length < maxCourts && remaining.length > 0) {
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
        const readyBonus = match.teamAId && match.teamBId ? 0 : 1;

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

      if (waveMatches.length > 0 && !hasRestedOption) {
        break;
      }

      const poolToRank = hasRestedOption
        ? evaluated.filter((c) => c.backToBackTeams === 0)
        : evaluated;

      poolToRank.sort((a, b) => {
        if (a.readyBonus !== b.readyBonus) return a.readyBonus - b.readyBonus;
        if (a.backToBackTeams !== b.backToBackTeams) {
          return a.backToBackTeams - b.backToBackTeams;
        }
        if (a.inWaveCatCount !== b.inWaveCatCount) {
          return a.inWaveCatCount - b.inWaveCatCount;
        }
        if (waveMatches.length === 0 && lastSingleWaveCategoryId) {
          const aSame = a.match.categoryId === lastSingleWaveCategoryId ? 1 : 0;
          const bSame = b.match.categoryId === lastSingleWaveCategoryId ? 1 : 0;
          if (aSame !== bSame) return aSame - bSame;
        }
        const aCatScore = a.progressRatio - a.tierPrio * 0.08;
        const bCatScore = b.progressRatio - b.tierPrio * 0.08;
        if (Math.abs(aCatScore - bCatScore) > 0.01) {
          return aCatScore - bCatScore;
        }
        if (a.roundDelta !== b.roundDelta) return a.roundDelta - b.roundDelta;
        const aRest = a.minRest ?? 999;
        const bRest = b.minRest ?? 999;
        if (aRest !== bRest) return bRest - aRest;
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

    // Assign courts across all active courts cleanly:
    // - Showcase priority: Gold tier picks first among the least-loaded courts (or free courts in Wave 1).
    // - Balances queues across Lapangan 1..N so no court is unnecessarily idle while another piles up.
    const sortedForCourts = [...waveMatches].sort((a, b) => {
      const ta = getTierPriority(catMap.get(a.match.categoryId)?.tier);
      const tb = getTierPriority(catMap.get(b.match.categoryId)?.tier);
      if (ta !== tb) return tb - ta;
      return (a.match.courtNumber ?? 99) - (b.match.courtNumber ?? 99);
    });

    const usedCourtsInWave = new Set<number>();
    const slots: OrderOfPlaySlot[] = sortedForCourts.map((item) => {
      const candidateCourts = Array.from({ length: maxCourts }, (_, i) => i + 1).filter(
        (c) => !usedCourtsInWave.has(c)
      );

      candidateCourts.sort((ca, cb) => {
        // In wave 1, prioritize courts that don't currently have a LIVE match running
        if (waveNumber === 1) {
          const aLive = liveCourts.has(ca) ? 1 : 0;
          const bLive = liveCourts.has(cb) ? 1 : 0;
          if (aLive !== bLive) return aLive - bLive;
        }
        // Balance total matches assigned per court
        const loadA = courtLoad.get(ca) ?? 0;
        const loadB = courtLoad.get(cb) ?? 0;
        if (loadA !== loadB) return loadA - loadB;

        // Avoid repeating the same category back-to-back on the same court when tied
        const sameCatA = lastCategoryByCourt.get(ca) === item.match.categoryId ? 1 : 0;
        const sameCatB = lastCategoryByCourt.get(cb) === item.match.categoryId ? 1 : 0;
        if (sameCatA !== sameCatB) return sameCatA - sameCatB;

        return ca - cb;
      });

      const chosenCourt = candidateCourts[0] ?? 1;
      usedCourtsInWave.add(chosenCourt);
      courtLoad.set(chosenCourt, (courtLoad.get(chosenCourt) ?? 0) + 1);
      lastCategoryByCourt.set(chosenCourt, item.match.categoryId);

      return {
        wave: waveNumber,
        courtNumber: chosenCourt,
        match: item.match,
        category: catMap.get(item.match.categoryId),
        restWaves: item.restWaves,
        isBackToBack: item.isBackToBack,
      };
    });

    slots.sort((a, b) => a.courtNumber - b.courtNumber);

    upcomingWaves.push({
      wave: waveNumber,
      label: `Sesi ${waveNumber}`,
      isLiveWave: false,
      slots,
    });

    waveNumber += 1;
  }

  return {
    liveWave,
    upcomingWaves,
    courtQueues: buildCourtQueues(upcomingWaves),
    finishedMatches,
    backToBackCount: totalBackToBack,
    totalUpcoming: pending.length,
  };
}
