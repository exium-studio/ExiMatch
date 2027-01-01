import type { Category, CategoryTier, Match, Team } from './types';

export interface OrderOfPlaySlot {
  wave: number; // 0 = Live now, 1+ = Upcoming sessions
  courtNumber: number;
  match: Match;
  category: Category | undefined;
  restWaves: number | null; // null on first match of session, 0 = back-to-back, 1+ = rested N waves
  isBackToBack: boolean;
  scheduledTime: string;
  isTimeExplicit: boolean;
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
  mode: 'auto' | 'manual';
  liveWave: OrderOfPlayWave | null;
  upcomingWaves: OrderOfPlayWave[];
  courtQueues: OrderOfPlayCourtQueue[];
  finishedMatches: Match[];
  backToBackCount: number;
  totalUpcoming: number;
}

export function parseTimeToMinutes(timeStr?: string | null): number | null {
  if (!timeStr || typeof timeStr !== 'string') return null;
  const trimmed = timeStr.trim();
  const match = /^(\d{1,2}):(\d{2})$/.exec(trimmed);
  if (!match) return null;
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  if (!Number.isInteger(hh) || !Number.isInteger(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) {
    return null;
  }
  return hh * 60 + mm;
}

export function normalizeTimeString(timeStr?: string | null, fallback = '10:30'): string {
  const mins = parseTimeToMinutes(timeStr);
  if (mins === null) return fallback;
  const hh = String(Math.floor(mins / 60) % 24).padStart(2, '0');
  const mm = String(mins % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function computeSlotEstimatedTime(
  startTime: string,
  waveIdx: number,
  intervalMinutes: number
): string {
  const baseMinutes = parseTimeToMinutes(startTime) ?? 10 * 60 + 30;
  const interval = Math.max(10, Math.min(180, Math.round(intervalMinutes || 40)));
  const total = baseMinutes + Math.max(0, waveIdx - 1) * interval;
  const hh = Math.floor(total / 60) % 24;
  const mm = total % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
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
 * Builds an Order of Play across all categories & courts:
 * - Auto mode: Interleaves Gold, Silver, and Bronze across waves and courts, balances court queues,
 *   and prevents players/teams from playing consecutive waves whenever rested matches exist.
 * - Manual mode: Respects Admin's persisted courtNumber, courtOrder, and scheduledTime per match,
 *   while still reporting live stamina / back-to-back indicators across courts.
 */
export function buildOrderOfPlay(params: {
  matches: Match[];
  categories: Category[];
  teams: Team[];
  courtCount: number;
  mode?: 'auto' | 'manual';
  startTime?: string;
  intervalMinutes?: number;
}): OrderOfPlayPlan {
  const { matches, categories, teams } = params;
  const maxCourts = Math.max(1, Math.floor(params.courtCount || 1));
  const mode: 'auto' | 'manual' = params.mode === 'manual' ? 'manual' : 'auto';
  const startTime = normalizeTimeString(params.startTime, '10:30');
  const intervalMinutes = Math.max(15, Math.min(180, Math.round(params.intervalMinutes || 40)));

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
  const lastTimePlayed = new Map<string, number>();
  const liveStartMin = parseTimeToMinutes(startTime) ?? 10 * 60 + 30;
  for (const m of liveMatches) {
    const explicitMin = parseTimeToMinutes(m.scheduledTime);
    for (const p of getParticipantKeys(m, teamMap)) {
      lastWavePlayed.set(p, 0);
      lastTimePlayed.set(p, explicitMin ?? liveStartMin - intervalMinutes);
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
    const explicitMin = parseTimeToMinutes(m.scheduledTime);
    return {
      wave: 0,
      courtNumber: courtNum,
      match: m,
      category: catMap.get(m.categoryId),
      restWaves: null,
      isBackToBack: false,
      scheduledTime: explicitMin !== null ? normalizeTimeString(m.scheduledTime) : 'LIVE',
      isTimeExplicit: explicitMin !== null,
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
      mode,
      liveWave,
      upcomingWaves: [],
      courtQueues: buildCourtQueues([]),
      finishedMatches,
      backToBackCount: 0,
      totalUpcoming: 0,
    };
  }

  // ---- MANUAL MODE: Respect Admin's persisted courtNumber, courtOrder, and scheduledTime ----
  if (mode === 'manual') {
    const byCourt = new Map<number, Match[]>();
    for (let c = 1; c <= maxCourts; c++) byCourt.set(c, []);

    for (const m of pending) {
      const c = Math.min(maxCourts, Math.max(1, m.courtNumber ?? 1));
      byCourt.get(c)?.push(m);
    }

    let maxQueueLen = 0;
    for (const [, list] of byCourt) {
      list.sort((a, b) => {
        const orderA = a.courtOrder ?? Number.MAX_SAFE_INTEGER;
        const orderB = b.courtOrder ?? Number.MAX_SAFE_INTEGER;
        if (orderA !== orderB) return orderA - orderB;

        const timeA = parseTimeToMinutes(a.scheduledTime) ?? Number.MAX_SAFE_INTEGER;
        const timeB = parseTimeToMinutes(b.scheduledTime) ?? Number.MAX_SAFE_INTEGER;
        if (timeA !== timeB) return timeA - timeB;

        const stageA = a.stage === 'group' ? 0 : 1;
        const stageB = b.stage === 'group' ? 0 : 1;
        if (stageA !== stageB) return stageA - stageB;
        if (a.roundNumber !== b.roundNumber) return a.roundNumber - b.roundNumber;
        return a.bracketPosition - b.bracketPosition;
      });
      if (list.length > maxQueueLen) maxQueueLen = list.length;
    }

    // Flatten slots chronologically across courts so stamina checks handle both wave order and explicit times
    const rawItems: Array<{
      courtNumber: number;
      wave: number;
      match: Match;
      effectiveMin: number;
      isTimeExplicit: boolean;
      scheduledTime: string;
    }> = [];

    for (let c = 1; c <= maxCourts; c++) {
      const list = byCourt.get(c) ?? [];
      list.forEach((m, idx) => {
        const wave = idx + 1;
        const explicitMin = parseTimeToMinutes(m.scheduledTime);
        const estTime = computeSlotEstimatedTime(startTime, wave, intervalMinutes);
        const effectiveMin = explicitMin ?? parseTimeToMinutes(estTime)!;
        rawItems.push({
          courtNumber: c,
          wave,
          match: m,
          effectiveMin,
          isTimeExplicit: explicitMin !== null,
          scheduledTime: explicitMin !== null ? normalizeTimeString(m.scheduledTime) : estTime,
        });
      });
    }

    rawItems.sort((a, b) => {
      if (a.effectiveMin !== b.effectiveMin) return a.effectiveMin - b.effectiveMin;
      if (a.wave !== b.wave) return a.wave - b.wave;
      return a.courtNumber - b.courtNumber;
    });

    const waveBuckets = new Map<number, OrderOfPlaySlot[]>();
    let totalBackToBack = 0;

    for (const item of rawItems) {
      const keys = getParticipantKeys(item.match, teamMap);
      let minRest: number | null = null;
      let isBackToBack = false;

      for (const k of keys) {
        const prevWave = lastWavePlayed.get(k);
        const prevTime = lastTimePlayed.get(k);
        if (prevWave !== undefined && prevTime !== undefined) {
          let rest: number;
          if (item.isTimeExplicit || liveMatches.length > 0) {
            const deltaMin = item.effectiveMin - prevTime;
            if (deltaMin < intervalMinutes * 1.5) {
              rest = 0;
            } else {
              rest = Math.max(1, Math.floor(deltaMin / intervalMinutes) - 1);
            }
          } else {
            rest = Math.max(0, item.wave - prevWave - 1);
          }
          if (rest <= 0) isBackToBack = true;
          if (minRest === null || rest < minRest) minRest = rest;
        }
      }

      if (isBackToBack) totalBackToBack += 1;
      for (const k of keys) {
        lastWavePlayed.set(k, item.wave);
        lastTimePlayed.set(k, item.effectiveMin);
      }

      const slot: OrderOfPlaySlot = {
        wave: item.wave,
        courtNumber: item.courtNumber,
        match: item.match,
        category: catMap.get(item.match.categoryId),
        restWaves: minRest,
        isBackToBack,
        scheduledTime: item.scheduledTime,
        isTimeExplicit: item.isTimeExplicit,
      };
      const arr = waveBuckets.get(item.wave) ?? [];
      arr.push(slot);
      waveBuckets.set(item.wave, arr);
    }

    const upcomingWaves: OrderOfPlayWave[] = [];
    for (let w = 1; w <= maxQueueLen; w++) {
      const slots = (waveBuckets.get(w) ?? []).sort((a, b) => a.courtNumber - b.courtNumber);
      if (slots.length > 0) {
        upcomingWaves.push({
          wave: w,
          label: `Sesi ${w}`,
          isLiveWave: false,
          slots,
        });
      }
    }

    return {
      mode,
      liveWave,
      upcomingWaves,
      courtQueues: buildCourtQueues(upcomingWaves),
      finishedMatches,
      backToBackCount: totalBackToBack,
      totalUpcoming: pending.length,
    };
  }

  // ---- AUTO MODE: Stamina-aware Gold/Silver/Bronze interleaved waves ----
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

    const sortedForCourts = [...waveMatches].sort((a, b) => {
      const ta = getTierPriority(catMap.get(a.match.categoryId)?.tier);
      const tb = getTierPriority(catMap.get(b.match.categoryId)?.tier);
      if (ta !== tb) return tb - ta;
      return (a.match.courtNumber ?? 99) - (b.match.courtNumber ?? 99);
    });

    const usedCourtsInWave = new Set<number>();
    const waveEstimatedTime = computeSlotEstimatedTime(startTime, waveNumber, intervalMinutes);

    const slots: OrderOfPlaySlot[] = sortedForCourts.map((item) => {
      const candidateCourts = Array.from({ length: maxCourts }, (_, i) => i + 1).filter(
        (c) => !usedCourtsInWave.has(c)
      );

      candidateCourts.sort((ca, cb) => {
        if (waveNumber === 1) {
          const aLive = liveCourts.has(ca) ? 1 : 0;
          const bLive = liveCourts.has(cb) ? 1 : 0;
          if (aLive !== bLive) return aLive - bLive;
        }
        const loadA = courtLoad.get(ca) ?? 0;
        const loadB = courtLoad.get(cb) ?? 0;
        if (loadA !== loadB) return loadA - loadB;

        const sameCatA = lastCategoryByCourt.get(ca) === item.match.categoryId ? 1 : 0;
        const sameCatB = lastCategoryByCourt.get(cb) === item.match.categoryId ? 1 : 0;
        if (sameCatA !== sameCatB) return sameCatA - sameCatB;

        return ca - cb;
      });

      const chosenCourt = candidateCourts[0] ?? 1;
      usedCourtsInWave.add(chosenCourt);
      courtLoad.set(chosenCourt, (courtLoad.get(chosenCourt) ?? 0) + 1);
      lastCategoryByCourt.set(chosenCourt, item.match.categoryId);

      const explicitMin = parseTimeToMinutes(item.match.scheduledTime);

      return {
        wave: waveNumber,
        courtNumber: chosenCourt,
        match: item.match,
        category: catMap.get(item.match.categoryId),
        restWaves: item.restWaves,
        isBackToBack: item.isBackToBack,
        scheduledTime: explicitMin !== null
          ? normalizeTimeString(item.match.scheduledTime)
          : waveEstimatedTime,
        isTimeExplicit: explicitMin !== null,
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
    mode,
    liveWave,
    upcomingWaves,
    courtQueues: buildCourtQueues(upcomingWaves),
    finishedMatches,
    backToBackCount: totalBackToBack,
    totalUpcoming: pending.length,
  };
}
