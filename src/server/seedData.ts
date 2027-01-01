import { generateRoundRobinMatches } from '../lib/bracket';
import { createInitialScoreState, DEFAULT_SCORING_RULES, scorePoint } from '../lib/padelScoring';
import { DEFAULT_TIEBREAK_ORDER } from '../lib/standings';
import type { AuditLog, Category, Match, Team, Tournament } from '../lib/types';

export function createInitialSeedData(): {
  tournament: Tournament;
  categories: Category[];
  teams: Team[];
  matches: Match[];
  auditLogs: AuditLog[];
} {
  const tournament: Tournament = {
    id: 't_bsc_2027',
    name: 'Padel Open 2027 Bani Sarbini Cup',
    dateLabel: '2 Januari 2027',
    venue: 'XTEAM Padel Court',
    logoUrl: '/assets/aistudio/IMG-20261228-WA0007_a5eb5ad2.jpg',
    posterUrl: '/assets/aistudio/IMG-20261228-WA0007_a5eb5ad2.jpg',
    courtCount: 4,
    orderOfPlayMode: 'auto',
    orderOfPlayStartTime: '10:30',
    orderOfPlayIntervalMinutes: 40,
    sponsors: [
      { id: 'sp_1', name: 'Kayi Glamping', subtitle: 'Hospitality Partner' },
      { id: 'sp_2', name: 'K1', subtitle: 'Official Partner' },
      { id: 'sp_3', name: 'Airbnb Griya Alinia', subtitle: 'Surabaya' },
      { id: 'sp_4', name: 'Exium Studio', subtitle: 'App · Web · AI' },
      { id: 'sp_5', name: 'APA', subtitle: 'Agustiyanto Padel Academy' },
      { id: 'sp_6', name: 'KJSB', subtitle: 'Naufal Ilyas · Abdul Hakim' },
      { id: 'sp_7', name: 'Gudeg Pituji', subtitle: 'Culinary Partner' },
    ],
  };

  const categories: Category[] = [
    {
      id: 'cat_gold',
      tournamentId: tournament.id,
      name: 'Gold Open',
      tier: 'gold',
      format: 'group_knockout',
      poolCount: 2,
      advancePerPool: 2,
      bestThirdCount: 0,
      hasThirdPlaceMatch: true,
      drawMode: 'pair',
      defaultScoring: { ...DEFAULT_SCORING_RULES, matchFormat: '1_set_6', targetGames: 6, tiebreakAt: 6, deuceMode: 'golden_point' },
      roundScoringOverrides: {
        final: { ...DEFAULT_SCORING_RULES, matchFormat: 'best_of_3', targetGames: 6, tiebreakAt: 6, deuceMode: 'star_point' },
      },
      tieBreakOrder: [...DEFAULT_TIEBREAK_ORDER],
      manualDrawOrder: {},
    },
    {
      id: 'cat_silver',
      tournamentId: tournament.id,
      name: 'Silver Open',
      tier: 'silver',
      format: 'group_knockout',
      poolCount: 2,
      advancePerPool: 2,
      bestThirdCount: 0,
      hasThirdPlaceMatch: true,
      drawMode: 'pair',
      defaultScoring: { ...DEFAULT_SCORING_RULES, matchFormat: '1_set_6', targetGames: 6, tiebreakAt: 6, deuceMode: 'star_point' },
      roundScoringOverrides: {},
      tieBreakOrder: [...DEFAULT_TIEBREAK_ORDER],
      manualDrawOrder: {},
    },
    {
      id: 'cat_bronze',
      tournamentId: tournament.id,
      name: 'Bronze Open',
      tier: 'bronze',
      format: 'group_knockout',
      poolCount: 2,
      advancePerPool: 2,
      bestThirdCount: 0,
      hasThirdPlaceMatch: false,
      drawMode: 'pair',
      defaultScoring: { ...DEFAULT_SCORING_RULES, matchFormat: '1_set_4', targetGames: 4, tiebreakAt: 4, deuceMode: 'golden_point' },
      roundScoringOverrides: {},
      tieBreakOrder: [...DEFAULT_TIEBREAK_ORDER],
      manualDrawOrder: {},
    },
  ];

  // Gold Open: 6 teams already drawn into Pool A & B + 2 teams waiting for roulette draw demo
  const goldTeams: Team[] = [
    { id: 'tg_1', categoryId: 'cat_gold', name: 'XTEAM Prime', player1: 'Reza', player2: 'Bagas', seed: 1, pool: 'A', poolPosition: 1 },
    { id: 'tg_2', categoryId: 'cat_gold', name: 'Alinia Aces', player1: 'Naufal', player2: 'Ilham', seed: null, pool: 'A', poolPosition: 2 },
    { id: 'tg_3', categoryId: 'cat_gold', name: 'Kayi Smash', player1: 'Dika', player2: 'Raka', seed: null, pool: 'A', poolPosition: 3 },
    { id: 'tg_4', categoryId: 'cat_gold', name: 'APA Pro', player1: 'Agustiyanto', player2: 'Fajar', seed: 2, pool: 'B', poolPosition: 1 },
    { id: 'tg_5', categoryId: 'cat_gold', name: 'Exium Volley', player1: 'Hendra', player2: 'Bima', seed: null, pool: 'B', poolPosition: 2 },
    { id: 'tg_6', categoryId: 'cat_gold', name: 'Pituji Lob', player1: 'Satrio', player2: 'Yusuf', seed: null, pool: 'B', poolPosition: 3 },
    { id: 'tg_7', categoryId: 'cat_gold', name: 'Sarbini United', player1: 'Arif', player2: 'Tama', seed: null, pool: null, poolPosition: null },
    { id: 'tg_8', categoryId: 'cat_gold', name: 'K1 Bandeja', player1: 'Galih', player2: 'Reno', seed: null, pool: null, poolPosition: null },
  ];

  // Silver Open: 6 teams undrawn so Admin can immediately test Roulette Drawing!
  const silverTeams: Team[] = [
    { id: 'ts_1', categoryId: 'cat_silver', name: 'KJSB Strikers', player1: 'Hakim', player2: 'Farhan', seed: 1, pool: null, poolPosition: null },
    { id: 'ts_2', categoryId: 'cat_silver', name: 'Surabaya Vibora', player1: 'Dimas', player2: 'Aldo', seed: 2, pool: null, poolPosition: null },
    { id: 'ts_3', categoryId: 'cat_silver', name: 'Chiquita Club', player1: 'Kevin', player2: 'Yoga', seed: null, pool: null, poolPosition: null },
    { id: 'ts_4', categoryId: 'cat_silver', name: 'Glass Wall Duo', player1: 'Bayu', player2: 'Fikri', seed: null, pool: null, poolPosition: null },
    { id: 'ts_5', categoryId: 'cat_silver', name: 'Net Rushers', player1: 'Rizky', player2: 'Taufik', seed: null, pool: null, poolPosition: null },
    { id: 'ts_6', categoryId: 'cat_silver', name: 'Golden Lob', player1: 'Candra', player2: 'Eko', seed: null, pool: null, poolPosition: null },
  ];

  // Bronze Open: 6 teams in Pool A & B with 1 live match on Court 2
  const bronzeTeams: Team[] = [
    { id: 'tb_1', categoryId: 'cat_bronze', name: 'XTEAM Rookies', player1: 'Adi', player2: 'Budi', seed: 1, pool: 'A', poolPosition: 1 },
    { id: 'tb_2', categoryId: 'cat_bronze', name: 'Padel Nusantara', player1: 'Dani', player2: 'Evan', seed: null, pool: 'A', poolPosition: 2 },
    { id: 'tb_3', categoryId: 'cat_bronze', name: 'Tropicana Serve', player1: 'Gilang', player2: 'Hafiz', seed: null, pool: 'A', poolPosition: 3 },
    { id: 'tb_4', categoryId: 'cat_bronze', name: 'Court Breakers', player1: 'Iqbal', player2: 'Joko', seed: 2, pool: 'B', poolPosition: 1 },
    { id: 'tb_5', categoryId: 'cat_bronze', name: 'Smash Squad', player1: 'Krisna', player2: 'Lutfi', seed: null, pool: 'B', poolPosition: 2 },
    { id: 'tb_6', categoryId: 'cat_bronze', name: 'Spin Masters', player1: 'Malik', player2: 'Nando', seed: null, pool: 'B', poolPosition: 3 },
  ];

  const teams = [...goldTeams, ...silverTeams, ...bronzeTeams];

  // Generate Gold Open group matches and seed 2 finished + 1 live match
  const goldA = generateRoundRobinMatches('cat_gold', 'A', goldTeams.filter((t) => t.pool === 'A'), 4);
  const goldB = generateRoundRobinMatches('cat_gold', 'B', goldTeams.filter((t) => t.pool === 'B'), 4);
  const goldRules = categories[0].defaultScoring;

  if (goldA[0]) {
    goldA[0].courtNumber = 1;
    goldA[0].scheduledTime = '09:00';
    goldA[0].status = 'finished';
    goldA[0].winnerId = goldA[0].teamAId;
    goldA[0].scoreState = {
      ...createInitialScoreState('A'),
      sets: [{ a: 6, b: 2 }],
      winner: 'A',
      isFinished: true,
    };
  }
  if (goldA[1]) {
    goldA[1].courtNumber = 1;
    goldA[1].scheduledTime = '10:00';
    goldA[1].status = 'live';
    let liveState = createInitialScoreState('A');
    // Simulate 3-2 in games and 30-15 in current game
    for (let g = 0; g < 3; g++) {
      for (let p = 0; p < 4; p++) liveState = scorePoint(liveState, 'A', goldRules, `ga_${g}_${p}`);
    }
    for (let g = 0; g < 2; g++) {
      for (let p = 0; p < 4; p++) liveState = scorePoint(liveState, 'B', goldRules, `gb_${g}_${p}`);
    }
    liveState = scorePoint(liveState, 'A', goldRules, 'cur_1');
    liveState = scorePoint(liveState, 'A', goldRules, 'cur_2');
    liveState = scorePoint(liveState, 'B', goldRules, 'cur_3');
    goldA[1].scoreState = liveState;
  }
  if (goldB[0]) {
    goldB[0].courtNumber = 2;
    goldB[0].scheduledTime = '09:15';
    goldB[0].status = 'finished';
    goldB[0].winnerId = goldB[0].teamAId;
    goldB[0].scoreState = {
      ...createInitialScoreState('A'),
      sets: [{ a: 6, b: 4 }],
      winner: 'A',
      isFinished: true,
    };
  }

  const bronzeA = generateRoundRobinMatches('cat_bronze', 'A', bronzeTeams.filter((t) => t.pool === 'A'), 4);
  const bronzeB = generateRoundRobinMatches('cat_bronze', 'B', bronzeTeams.filter((t) => t.pool === 'B'), 4);
  const bronzeRules = categories[2].defaultScoring;

  if (bronzeA[0]) {
    bronzeA[0].courtNumber = 3;
    bronzeA[0].scheduledTime = '10:15';
    bronzeA[0].status = 'live';
    let liveB = createInitialScoreState('A');
    for (let g = 0; g < 2; g++) {
      for (let p = 0; p < 4; p++) liveB = scorePoint(liveB, 'A', bronzeRules, `ba_${g}_${p}`);
    }
    for (let g = 0; g < 2; g++) {
      for (let p = 0; p < 4; p++) liveB = scorePoint(liveB, 'B', bronzeRules, `bb_${g}_${p}`);
    }
    liveB = scorePoint(liveB, 'A', bronzeRules, 'bc_1');
    liveB = scorePoint(liveB, 'A', bronzeRules, 'bc_2');
    liveB = scorePoint(liveB, 'A', bronzeRules, 'bc_3');
    liveB = scorePoint(liveB, 'B', bronzeRules, 'bc_4');
    liveB = scorePoint(liveB, 'B', bronzeRules, 'bc_5');
    liveB = scorePoint(liveB, 'B', bronzeRules, 'bc_6');
    bronzeA[0].scoreState = liveB; // 40-40 Golden Point!
  }

  const matches = [...goldA, ...goldB, ...bronzeA, ...bronzeB].map((m, idx) => ({
    ...m,
    scheduledTime: m.scheduledTime ?? `${String(10 + Math.floor(idx / 2)).padStart(2, '0')}:${idx % 2 === 0 ? '30' : '45'}`,
  }));

  const auditLogs: AuditLog[] = [
    {
      id: 'log_init_1',
      action: 'INIT_TOURNAMENT',
      actorEmail: 'system',
      actorRole: 'admin',
      categoryId: null,
      reason: 'Inisialisasi turnamen Bani Sarbini Cup 2027',
      details: '3 kategori (Gold, Silver, Bronze Open) dan 4 lapangan aktif',
      createdAt: new Date().toISOString(),
    },
  ];

  return { tournament, categories, teams, matches, auditLogs };
}
