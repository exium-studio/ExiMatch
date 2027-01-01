export type UserRole = 'admin' | 'referee';

export type CategoryFormat = 'group' | 'knockout' | 'group_knockout';
export type CategoryTier = 'gold' | 'silver' | 'bronze' | 'open';
export type DrawMode = 'pair' | 'individual';
export type MatchSetFormat = '1_set_4' | '1_set_6' | '1_set_9' | 'custom_1_set' | 'best_of_3';
export type DeuceMode = 'advantage' | 'golden_point' | 'star_point';
export type TieBreakCriterion = 'points' | 'game_diff' | 'games_for' | 'head_to_head' | 'admin_draw';
export type MatchStatus = 'scheduled' | 'live' | 'finished';

export interface SponsorItem {
  id: string;
  name: string;
  subtitle?: string;
  logoUrl?: string;
  logoZoom?: number;
}

export interface Tournament {
  id: string;
  name: string;
  dateLabel: string;
  venue: string;
  logoUrl: string;
  posterUrl: string;
  courtCount: number;
  sponsors: SponsorItem[];
  orderOfPlayMode?: 'auto' | 'manual';
  orderOfPlayStartTime?: string;
  orderOfPlayIntervalMinutes?: number;
}

export interface ScoringRules {
  matchFormat: MatchSetFormat;
  targetGames: number;
  tiebreakAt: number;
  tiebreakTarget: number;
  deuceMode: DeuceMode;
}

export interface Category {
  id: string;
  tournamentId: string;
  name: string;
  tier: CategoryTier;
  format: CategoryFormat;
  poolCount: number;
  advancePerPool: number;
  bestThirdCount: number;
  hasThirdPlaceMatch: boolean;
  drawMode: DrawMode;
  defaultScoring: ScoringRules;
  roundScoringOverrides: Record<string, ScoringRules>;
  tieBreakOrder: TieBreakCriterion[];
  manualDrawOrder: Record<string, number>;
}

export interface Team {
  id: string;
  categoryId: string;
  name: string;
  player1: string;
  player2: string;
  seed: number | null;
  pool: string | null;
  poolPosition: number | null;
}

export interface PointEvent {
  id: string;
  team: 'A' | 'B';
  timestamp: number;
}

export interface SetScore {
  a: number;
  b: number;
  tiebreak?: { a: number; b: number };
}

export interface LiveScoreState {
  sets: SetScore[];
  currentSet: number;
  gameA: number;
  gameB: number;
  pointA: number;
  pointB: number;
  advantage: 'A' | 'B' | null;
  deuceCount: number;
  isTiebreak: boolean;
  tiebreakA: number;
  tiebreakB: number;
  server: 'A' | 'B';
  firstServer: 'A' | 'B';
  sideSwitchNeeded: boolean;
  sideSwitchMessage: string | null;
  winner: 'A' | 'B' | null;
  isFinished: boolean;
  isWalkover: boolean;
  pointLog: PointEvent[];
}

export interface Match {
  id: string;
  categoryId: string;
  stage: 'group' | 'knockout';
  roundNumber: number;
  roundLabel: string;
  bracketPosition: number;
  pool: string | null;
  teamAId: string | null;
  teamBId: string | null;
  teamALabel?: string;
  teamBLabel?: string;
  nextMatchId: string | null;
  nextMatchSlot: 'A' | 'B' | null;
  loserNextMatchId: string | null;
  loserNextMatchSlot: 'A' | 'B' | null;
  courtNumber: number | null;
  courtOrder?: number | null;
  scheduledTime: string | null;
  status: MatchStatus;
  scoreState: LiveScoreState;
  winnerId: string | null;
  lockedByUserId: string | null;
  lockedByName: string | null;
  lockedAt: string | null;
  assignedRefereeId: string | null;
  isBye: boolean;
  scoringOverride?: ScoringRules | null;
}

export interface UserPublic {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  createdAt: string;
}

export interface AuditLog {
  id: string;
  action: string;
  actorEmail: string;
  actorRole: string;
  categoryId?: string | null;
  reason?: string | null;
  details?: string | null;
  createdAt: string;
}

export interface StandingRow {
  teamId: string;
  teamName: string;
  player1: string;
  player2: string;
  pool: string;
  seed: number | null;
  played: number;
  won: number;
  lost: number;
  gamesFor: number;
  gamesAgainst: number;
  gameDiff: number;
  points: number;
  avgPoints: number;
  avgGameDiff: number;
  avgGamesFor: number;
  rank: number;
  rankReason: string;
}

export interface DrawSpinPayload {
  id: string;
  categoryId: string;
  drawMode: DrawMode;
  selectedTeamId?: string;
  selectedPlayers?: [string, string];
  displayLabel: string;
  pool: string;
  poolPosition: number;
  bracketSlotLabel?: string;
  wheelEntries: Array<{ id: string; label: string }>;
  winningIndex: number;
  createdAt: string;
}

export interface TournamentStateSnapshot {
  tournament: Tournament;
  categories: Category[];
  teams: Team[];
  matches: Match[];
  auditLogs: AuditLog[];
  lastDraw: DrawSpinPayload | null;
}
