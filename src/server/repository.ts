import { Pool } from 'pg';
import type {
  AuditLog,
  Category,
  DrawSpinPayload,
  Match,
  Team,
  Tournament,
  TournamentStateSnapshot,
  UserPublic,
  UserRole,
} from '../lib/types';
import { createInitialSeedData } from './seedData';

export interface StoredUser extends UserPublic {
  passwordHash: string;
}

export interface TournamentRepository {
  readonly mode: 'postgres' | 'memory';
  init(): Promise<void>;
  getStateSnapshot(): Promise<TournamentStateSnapshot>;
  getTournament(): Promise<Tournament>;
  updateTournament(patch: Partial<Tournament>): Promise<Tournament>;
  getCategories(): Promise<Category[]>;
  getCategoryById(id: string): Promise<Category | null>;
  upsertCategory(category: Category): Promise<Category>;
  deleteCategory(id: string): Promise<void>;
  getTeams(categoryId?: string): Promise<Team[]>;
  getTeamById(id: string): Promise<Team | null>;
  upsertTeam(team: Team): Promise<Team>;
  upsertTeamsBulk(teams: Team[]): Promise<void>;
  deleteTeam(id: string): Promise<void>;
  getMatches(categoryId?: string): Promise<Match[]>;
  getMatchById(id: string): Promise<Match | null>;
  upsertMatch(match: Match): Promise<Match>;
  replaceMatchesForCategory(categoryId: string, newMatches: Match[], stageFilter?: 'group' | 'knockout'): Promise<void>;
  addAuditLog(log: AuditLog): Promise<AuditLog>;
  setLastDraw(draw: DrawSpinPayload | null): Promise<void>;
  resetTournamentData(mode: 'full' | 'keep_teams_and_rules'): Promise<void>;
  getUsers(): Promise<UserPublic[]>;
  getUserByEmail(email: string): Promise<StoredUser | null>;
  getUserById(id: string): Promise<StoredUser | null>;
  hasAnyAdmin(): Promise<boolean>;
  createUser(user: StoredUser): Promise<UserPublic>;
  deleteUser(id: string): Promise<void>;
}

export class MemoryRepository implements TournamentRepository {
  readonly mode = 'memory' as const;
  private tournament!: Tournament;
  private categories: Category[] = [];
  private teams: Team[] = [];
  private matches: Match[] = [];
  private auditLogs: AuditLog[] = [];
  private users: StoredUser[] = [];
  private lastDraw: DrawSpinPayload | null = null;

  async init(): Promise<void> {
    const seed = createInitialSeedData();
    this.tournament = seed.tournament;
    this.categories = seed.categories;
    this.teams = seed.teams;
    this.matches = seed.matches;
    this.auditLogs = seed.auditLogs;
  }

  async getStateSnapshot(): Promise<TournamentStateSnapshot> {
    return {
      tournament: structuredClone(this.tournament),
      categories: structuredClone(this.categories),
      teams: structuredClone(this.teams),
      matches: structuredClone(this.matches),
      auditLogs: structuredClone(this.auditLogs.slice(0, 100)),
      lastDraw: structuredClone(this.lastDraw),
    };
  }

  async getTournament(): Promise<Tournament> {
    return structuredClone(this.tournament);
  }

  async updateTournament(patch: Partial<Tournament>): Promise<Tournament> {
    const cleanPatch = Object.fromEntries(
      Object.entries(patch).filter(([, value]) => value !== undefined)
    ) as Partial<Tournament>;
    this.tournament = {
      ...this.tournament,
      ...cleanPatch,
      id: this.tournament.id,
      sponsors: cleanPatch.sponsors ?? this.tournament.sponsors ?? [],
    };
    return structuredClone(this.tournament);
  }

  async getCategories(): Promise<Category[]> {
    return structuredClone(this.categories);
  }

  async getCategoryById(id: string): Promise<Category | null> {
    return structuredClone(this.categories.find((c) => c.id === id) ?? null);
  }

  async upsertCategory(category: Category): Promise<Category> {
    const idx = this.categories.findIndex((c) => c.id === category.id);
    if (idx >= 0) this.categories[idx] = structuredClone(category);
    else this.categories.push(structuredClone(category));
    return structuredClone(category);
  }

  async deleteCategory(id: string): Promise<void> {
    this.categories = this.categories.filter((c) => c.id !== id);
    this.teams = this.teams.filter((t) => t.categoryId !== id);
    this.matches = this.matches.filter((m) => m.categoryId !== id);
  }

  async getTeams(categoryId?: string): Promise<Team[]> {
    const list = categoryId ? this.teams.filter((t) => t.categoryId === categoryId) : this.teams;
    return structuredClone(list);
  }

  async getTeamById(id: string): Promise<Team | null> {
    return structuredClone(this.teams.find((t) => t.id === id) ?? null);
  }

  async upsertTeam(team: Team): Promise<Team> {
    const idx = this.teams.findIndex((t) => t.id === team.id);
    if (idx >= 0) this.teams[idx] = structuredClone(team);
    else this.teams.push(structuredClone(team));
    return structuredClone(team);
  }

  async upsertTeamsBulk(teams: Team[]): Promise<void> {
    for (const t of teams) {
      await this.upsertTeam(t);
    }
  }

  async deleteTeam(id: string): Promise<void> {
    this.teams = this.teams.filter((t) => t.id !== id);
  }

  async getMatches(categoryId?: string): Promise<Match[]> {
    const list = categoryId ? this.matches.filter((m) => m.categoryId === categoryId) : this.matches;
    return structuredClone(list);
  }

  async getMatchById(id: string): Promise<Match | null> {
    return structuredClone(this.matches.find((m) => m.id === id) ?? null);
  }

  async upsertMatch(match: Match): Promise<Match> {
    const idx = this.matches.findIndex((m) => m.id === match.id);
    if (idx >= 0) this.matches[idx] = structuredClone(match);
    else this.matches.push(structuredClone(match));
    return structuredClone(match);
  }

  async replaceMatchesForCategory(
    categoryId: string,
    newMatches: Match[],
    stageFilter?: 'group' | 'knockout'
  ): Promise<void> {
    this.matches = this.matches.filter((m) => {
      if (m.categoryId !== categoryId) return true;
      if (stageFilter && m.stage !== stageFilter) return true;
      return false;
    });
    this.matches.push(...structuredClone(newMatches));
  }

  async addAuditLog(log: AuditLog): Promise<AuditLog> {
    this.auditLogs.unshift(structuredClone(log));
    if (this.auditLogs.length > 500) this.auditLogs.length = 500;
    return structuredClone(log);
  }

  async setLastDraw(draw: DrawSpinPayload | null): Promise<void> {
    this.lastDraw = structuredClone(draw);
  }

  async resetTournamentData(mode: 'full' | 'keep_teams_and_rules'): Promise<void> {
    this.lastDraw = null;
    this.matches = [];
    if (mode === 'full') {
      const cleanSeed = createInitialSeedData();
      this.tournament = cleanSeed.tournament;
      this.categories = cleanSeed.categories.map((c) => ({ ...c, manualDrawOrder: {} }));
      this.teams = [];
      this.auditLogs = [];
    } else {
      this.teams = this.teams.map((t) => ({ ...t, pool: null, poolPosition: null }));
      this.categories = this.categories.map((c) => ({ ...c, manualDrawOrder: {} }));
    }
  }

  async getUsers(): Promise<UserPublic[]> {
    return this.users.map(({ passwordHash: _pw, ...pub }) => ({ ...pub }));
  }

  async getUserByEmail(email: string): Promise<StoredUser | null> {
    const lower = email.trim().toLowerCase();
    return structuredClone(this.users.find((u) => u.email.toLowerCase() === lower) ?? null);
  }

  async getUserById(id: string): Promise<StoredUser | null> {
    return structuredClone(this.users.find((u) => u.id === id) ?? null);
  }

  async hasAnyAdmin(): Promise<boolean> {
    return this.users.some((u) => u.role === 'admin');
  }

  async createUser(user: StoredUser): Promise<UserPublic> {
    const idx = this.users.findIndex((u) => u.email.toLowerCase() === user.email.toLowerCase());
    if (idx >= 0) this.users[idx] = structuredClone(user);
    else this.users.push(structuredClone(user));
    const { passwordHash: _pw, ...pub } = user;
    return { ...pub };
  }

  async deleteUser(id: string): Promise<void> {
    this.users = this.users.filter((u) => u.id !== id);
  }
}

export class PostgresRepository implements TournamentRepository {
  readonly mode = 'postgres' as const;
  private pool: Pool;
  private lastDraw: DrawSpinPayload | null = null;

  constructor(databaseUrl: string) {
    this.pool = new Pool({ connectionString: databaseUrl });
  }

  async init(): Promise<void> {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS tournaments (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        date_label TEXT NOT NULL,
        venue TEXT NOT NULL,
        logo_url TEXT NOT NULL,
        poster_url TEXT NOT NULL,
        court_count INTEGER NOT NULL DEFAULT 4,
        sponsors JSONB NOT NULL DEFAULT '[]'::jsonb,
        order_of_play_mode TEXT NOT NULL DEFAULT 'auto',
        order_of_play_start_time TEXT NOT NULL DEFAULT '10:30',
        order_of_play_interval_minutes INTEGER NOT NULL DEFAULT 40
      );

      ALTER TABLE tournaments ADD COLUMN IF NOT EXISTS order_of_play_mode TEXT NOT NULL DEFAULT 'auto';
      ALTER TABLE tournaments ADD COLUMN IF NOT EXISTS order_of_play_start_time TEXT NOT NULL DEFAULT '10:30';
      ALTER TABLE tournaments ADD COLUMN IF NOT EXISTS order_of_play_interval_minutes INTEGER NOT NULL DEFAULT 40;

      CREATE TABLE IF NOT EXISTS categories (
        id TEXT PRIMARY KEY,
        tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        tier TEXT NOT NULL,
        format TEXT NOT NULL,
        pool_count INTEGER NOT NULL DEFAULT 2,
        advance_per_pool INTEGER NOT NULL DEFAULT 2,
        best_third_count INTEGER NOT NULL DEFAULT 0,
        has_third_place_match BOOLEAN NOT NULL DEFAULT false,
        draw_mode TEXT NOT NULL DEFAULT 'pair',
        default_scoring JSONB NOT NULL,
        round_scoring_overrides JSONB NOT NULL DEFAULT '{}'::jsonb,
        tie_break_order JSONB NOT NULL DEFAULT '[]'::jsonb,
        manual_draw_order JSONB NOT NULL DEFAULT '{}'::jsonb,
        sort_order INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS teams (
        id TEXT PRIMARY KEY,
        category_id TEXT NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        player1 TEXT NOT NULL,
        player2 TEXT NOT NULL,
        seed INTEGER NULL,
        pool TEXT NULL,
        pool_position INTEGER NULL
      );

      CREATE TABLE IF NOT EXISTS matches (
        id TEXT PRIMARY KEY,
        category_id TEXT NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
        stage TEXT NOT NULL,
        round_number INTEGER NOT NULL,
        round_label TEXT NOT NULL,
        bracket_position INTEGER NOT NULL,
        pool TEXT NULL,
        team_a_id TEXT NULL,
        team_b_id TEXT NULL,
        team_a_label TEXT NULL,
        team_b_label TEXT NULL,
        next_match_id TEXT NULL,
        next_match_slot TEXT NULL,
        loser_next_match_id TEXT NULL,
        loser_next_match_slot TEXT NULL,
        court_number INTEGER NULL,
        court_order INTEGER NULL,
        scheduled_time TEXT NULL,
        status TEXT NOT NULL,
        score_state JSONB NOT NULL,
        winner_id TEXT NULL,
        locked_by_user_id TEXT NULL,
        locked_by_name TEXT NULL,
        locked_at TEXT NULL,
        assigned_referee_id TEXT NULL,
        is_bye BOOLEAN NOT NULL DEFAULT false,
        scoring_override JSONB NULL
      );

      ALTER TABLE matches ADD COLUMN IF NOT EXISTS scoring_override JSONB NULL;
      ALTER TABLE matches ADD COLUMN IF NOT EXISTS court_order INTEGER NULL;

      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT UNIQUE NOT NULL,
        name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS audit_logs (
        id TEXT PRIMARY KEY,
        action TEXT NOT NULL,
        actor_email TEXT NOT NULL,
        actor_role TEXT NOT NULL,
        category_id TEXT NULL,
        reason TEXT NULL,
        details TEXT NULL,
        created_at TEXT NOT NULL
      );
    `);

    const countRes = await this.pool.query('SELECT COUNT(*)::int AS cnt FROM tournaments');
    if ((countRes.rows[0]?.cnt ?? 0) === 0) {
      const seed = createInitialSeedData();
      await this.updateTournamentDirect(seed.tournament);
      for (let i = 0; i < seed.categories.length; i++) {
        await this.upsertCategory(seed.categories[i], i);
      }
      await this.upsertTeamsBulk(seed.teams);
      for (const m of seed.matches) {
        await this.upsertMatch(m);
      }
      for (const log of seed.auditLogs) {
        await this.addAuditLog(log);
      }
    } else {
      await this.pool.query(
        `UPDATE tournaments
         SET poster_url = $1,
             logo_url = CASE WHEN logo_url = $2 THEN $1 ELSE logo_url END
         WHERE poster_url = $2`,
        [
          '/assets/aistudio/IMG-20261228-WA0007_a5eb5ad2.jpg',
          '/assets/aistudio/IMG-20261227-WA0011_0bc2698f.jpg',
        ]
      );
    }
  }

  private async updateTournamentDirect(t: Tournament): Promise<void> {
    await this.pool.query(
      `INSERT INTO tournaments (
        id, name, date_label, venue, logo_url, poster_url, court_count, sponsors,
        order_of_play_mode, order_of_play_start_time, order_of_play_interval_minutes
      )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, $11)
       ON CONFLICT (id) DO UPDATE SET
         name = EXCLUDED.name,
         date_label = EXCLUDED.date_label,
         venue = EXCLUDED.venue,
         logo_url = EXCLUDED.logo_url,
         poster_url = EXCLUDED.poster_url,
         court_count = EXCLUDED.court_count,
         sponsors = EXCLUDED.sponsors,
         order_of_play_mode = EXCLUDED.order_of_play_mode,
         order_of_play_start_time = EXCLUDED.order_of_play_start_time,
         order_of_play_interval_minutes = EXCLUDED.order_of_play_interval_minutes`,
      [
        t.id,
        t.name,
        t.dateLabel,
        t.venue,
        t.logoUrl,
        t.posterUrl,
        t.courtCount,
        JSON.stringify(t.sponsors),
        t.orderOfPlayMode ?? 'auto',
        t.orderOfPlayStartTime ?? '10:30',
        t.orderOfPlayIntervalMinutes ?? 40,
      ]
    );
  }

  async getStateSnapshot(): Promise<TournamentStateSnapshot> {
    const [tournament, categories, teams, matches, logsRes] = await Promise.all([
      this.getTournament(),
      this.getCategories(),
      this.getTeams(),
      this.getMatches(),
      this.pool.query('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 100'),
    ]);
    const auditLogs: AuditLog[] = logsRes.rows.map((r) => ({
      id: r.id,
      action: r.action,
      actorEmail: r.actor_email,
      actorRole: r.actor_role,
      categoryId: r.category_id,
      reason: r.reason,
      details: r.details,
      createdAt: r.created_at,
    }));
    return {
      tournament,
      categories,
      teams,
      matches,
      auditLogs,
      lastDraw: this.lastDraw,
    };
  }

  async getTournament(): Promise<Tournament> {
    const res = await this.pool.query('SELECT * FROM tournaments LIMIT 1');
    const r = res.rows[0];
    return {
      id: r.id,
      name: r.name,
      dateLabel: r.date_label,
      venue: r.venue,
      logoUrl: r.logo_url,
      posterUrl: r.poster_url,
      courtCount: r.court_count,
      sponsors: r.sponsors ?? [],
      orderOfPlayMode: r.order_of_play_mode === 'manual' ? 'manual' : 'auto',
      orderOfPlayStartTime: r.order_of_play_start_time ?? '10:30',
      orderOfPlayIntervalMinutes: r.order_of_play_interval_minutes ?? 40,
    };
  }

  async updateTournament(patch: Partial<Tournament>): Promise<Tournament> {
    const current = await this.getTournament();
    const cleanPatch = Object.fromEntries(
      Object.entries(patch).filter(([, value]) => value !== undefined)
    ) as Partial<Tournament>;
    const merged: Tournament = {
      ...current,
      ...cleanPatch,
      id: current.id,
      sponsors: cleanPatch.sponsors ?? current.sponsors ?? [],
    };
    await this.updateTournamentDirect(merged);
    return merged;
  }

  private mapCategoryRow(r: Record<string, any>): Category {
    return {
      id: r.id,
      tournamentId: r.tournament_id,
      name: r.name,
      tier: r.tier,
      format: r.format,
      poolCount: r.pool_count,
      advancePerPool: r.advance_per_pool,
      bestThirdCount: r.best_third_count,
      hasThirdPlaceMatch: r.has_third_place_match,
      drawMode: r.draw_mode,
      defaultScoring: r.default_scoring,
      roundScoringOverrides: r.round_scoring_overrides ?? {},
      tieBreakOrder: r.tie_break_order ?? [],
      manualDrawOrder: r.manual_draw_order ?? {},
    };
  }

  async getCategories(): Promise<Category[]> {
    const res = await this.pool.query('SELECT * FROM categories ORDER BY sort_order ASC, name ASC');
    return res.rows.map((r) => this.mapCategoryRow(r));
  }

  async getCategoryById(id: string): Promise<Category | null> {
    const res = await this.pool.query('SELECT * FROM categories WHERE id = $1', [id]);
    return res.rows[0] ? this.mapCategoryRow(res.rows[0]) : null;
  }

  async upsertCategory(c: Category, sortOrder = 10): Promise<Category> {
    await this.pool.query(
      `INSERT INTO categories (
        id, tournament_id, name, tier, format, pool_count, advance_per_pool,
        best_third_count, has_third_place_match, draw_mode, default_scoring,
        round_scoring_overrides, tie_break_order, manual_draw_order, sort_order
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12::jsonb,$13::jsonb,$14::jsonb,$15)
      ON CONFLICT (id) DO UPDATE SET
        name = EXCLUDED.name,
        tier = EXCLUDED.tier,
        format = EXCLUDED.format,
        pool_count = EXCLUDED.pool_count,
        advance_per_pool = EXCLUDED.advance_per_pool,
        best_third_count = EXCLUDED.best_third_count,
        has_third_place_match = EXCLUDED.has_third_place_match,
        draw_mode = EXCLUDED.draw_mode,
        default_scoring = EXCLUDED.default_scoring,
        round_scoring_overrides = EXCLUDED.round_scoring_overrides,
        tie_break_order = EXCLUDED.tie_break_order,
        manual_draw_order = EXCLUDED.manual_draw_order`,
      [
        c.id,
        c.tournamentId,
        c.name,
        c.tier,
        c.format,
        c.poolCount,
        c.advancePerPool,
        c.bestThirdCount,
        c.hasThirdPlaceMatch,
        c.drawMode,
        JSON.stringify(c.defaultScoring),
        JSON.stringify(c.roundScoringOverrides),
        JSON.stringify(c.tieBreakOrder),
        JSON.stringify(c.manualDrawOrder),
        sortOrder,
      ]
    );
    return c;
  }

  async deleteCategory(id: string): Promise<void> {
    await this.pool.query('DELETE FROM categories WHERE id = $1', [id]);
  }

  private mapTeamRow(r: Record<string, any>): Team {
    return {
      id: r.id,
      categoryId: r.category_id,
      name: r.name,
      player1: r.player1,
      player2: r.player2,
      seed: r.seed,
      pool: r.pool,
      poolPosition: r.pool_position,
    };
  }

  async getTeams(categoryId?: string): Promise<Team[]> {
    const res = categoryId
      ? await this.pool.query('SELECT * FROM teams WHERE category_id = $1 ORDER BY pool NULLS LAST, pool_position NULLS LAST, name ASC', [categoryId])
      : await this.pool.query('SELECT * FROM teams ORDER BY pool NULLS LAST, pool_position NULLS LAST, name ASC');
    return res.rows.map((r) => this.mapTeamRow(r));
  }

  async getTeamById(id: string): Promise<Team | null> {
    const res = await this.pool.query('SELECT * FROM teams WHERE id = $1', [id]);
    return res.rows[0] ? this.mapTeamRow(res.rows[0]) : null;
  }

  async upsertTeam(t: Team): Promise<Team> {
    await this.pool.query(
      `INSERT INTO teams (id, category_id, name, player1, player2, seed, pool, pool_position)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT (id) DO UPDATE SET
         name = EXCLUDED.name,
         player1 = EXCLUDED.player1,
         player2 = EXCLUDED.player2,
         seed = EXCLUDED.seed,
         pool = EXCLUDED.pool,
         pool_position = EXCLUDED.pool_position`,
      [t.id, t.categoryId, t.name, t.player1, t.player2, t.seed, t.pool, t.poolPosition]
    );
    return t;
  }

  async upsertTeamsBulk(teams: Team[]): Promise<void> {
    for (const t of teams) {
      await this.upsertTeam(t);
    }
  }

  async deleteTeam(id: string): Promise<void> {
    await this.pool.query('DELETE FROM teams WHERE id = $1', [id]);
  }

  private mapMatchRow(r: Record<string, any>): Match {
    return {
      id: r.id,
      categoryId: r.category_id,
      stage: r.stage,
      roundNumber: r.round_number,
      roundLabel: r.round_label,
      bracketPosition: r.bracket_position,
      pool: r.pool,
      teamAId: r.team_a_id,
      teamBId: r.team_b_id,
      teamALabel: r.team_a_label ?? undefined,
      teamBLabel: r.team_b_label ?? undefined,
      nextMatchId: r.next_match_id,
      nextMatchSlot: r.next_match_slot,
      loserNextMatchId: r.loser_next_match_id,
      loserNextMatchSlot: r.loser_next_match_slot,
      courtNumber: r.court_number,
      courtOrder: r.court_order ?? null,
      scheduledTime: r.scheduled_time,
      status: r.status,
      scoreState: r.score_state,
      winnerId: r.winner_id,
      lockedByUserId: r.locked_by_user_id,
      lockedByName: r.locked_by_name,
      lockedAt: r.locked_at,
      assignedRefereeId: r.assigned_referee_id,
      isBye: r.is_bye,
      scoringOverride: r.scoring_override ?? null,
    };
  }

  async getMatches(categoryId?: string): Promise<Match[]> {
    const res = categoryId
      ? await this.pool.query('SELECT * FROM matches WHERE category_id = $1 ORDER BY stage ASC, round_number ASC, bracket_position ASC', [categoryId])
      : await this.pool.query('SELECT * FROM matches ORDER BY stage ASC, round_number ASC, bracket_position ASC');
    return res.rows.map((r) => this.mapMatchRow(r));
  }

  async getMatchById(id: string): Promise<Match | null> {
    const res = await this.pool.query('SELECT * FROM matches WHERE id = $1', [id]);
    return res.rows[0] ? this.mapMatchRow(res.rows[0]) : null;
  }

  async upsertMatch(m: Match): Promise<Match> {
    await this.pool.query(
      `INSERT INTO matches (
        id, category_id, stage, round_number, round_label, bracket_position, pool,
        team_a_id, team_b_id, team_a_label, team_b_label,
        next_match_id, next_match_slot, loser_next_match_id, loser_next_match_slot,
        court_number, court_order, scheduled_time, status, score_state, winner_id,
        locked_by_user_id, locked_by_name, locked_at, assigned_referee_id, is_bye, scoring_override
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20::jsonb,$21,$22,$23,$24,$25,$26,$27::jsonb)
      ON CONFLICT (id) DO UPDATE SET
        stage = EXCLUDED.stage,
        round_number = EXCLUDED.round_number,
        round_label = EXCLUDED.round_label,
        bracket_position = EXCLUDED.bracket_position,
        pool = EXCLUDED.pool,
        team_a_id = EXCLUDED.team_a_id,
        team_b_id = EXCLUDED.team_b_id,
        team_a_label = EXCLUDED.team_a_label,
        team_b_label = EXCLUDED.team_b_label,
        next_match_id = EXCLUDED.next_match_id,
        next_match_slot = EXCLUDED.next_match_slot,
        loser_next_match_id = EXCLUDED.loser_next_match_id,
        loser_next_match_slot = EXCLUDED.loser_next_match_slot,
        court_number = EXCLUDED.court_number,
        court_order = EXCLUDED.court_order,
        scheduled_time = EXCLUDED.scheduled_time,
        status = EXCLUDED.status,
        score_state = EXCLUDED.score_state,
        winner_id = EXCLUDED.winner_id,
        locked_by_user_id = EXCLUDED.locked_by_user_id,
        locked_by_name = EXCLUDED.locked_by_name,
        locked_at = EXCLUDED.locked_at,
        assigned_referee_id = EXCLUDED.assigned_referee_id,
        is_bye = EXCLUDED.is_bye,
        scoring_override = EXCLUDED.scoring_override`,
      [
        m.id, m.categoryId, m.stage, m.roundNumber, m.roundLabel, m.bracketPosition, m.pool,
        m.teamAId, m.teamBId, m.teamALabel ?? null, m.teamBLabel ?? null,
        m.nextMatchId, m.nextMatchSlot, m.loserNextMatchId, m.loserNextMatchSlot,
        m.courtNumber, m.courtOrder ?? null, m.scheduledTime, m.status, JSON.stringify(m.scoreState), m.winnerId,
        m.lockedByUserId, m.lockedByName, m.lockedAt, m.assignedRefereeId, m.isBye,
        m.scoringOverride ? JSON.stringify(m.scoringOverride) : null,
      ]
    );
    return m;
  }

  async replaceMatchesForCategory(
    categoryId: string,
    newMatches: Match[],
    stageFilter?: 'group' | 'knockout'
  ): Promise<void> {
    if (stageFilter) {
      await this.pool.query('DELETE FROM matches WHERE category_id = $1 AND stage = $2', [categoryId, stageFilter]);
    } else {
      await this.pool.query('DELETE FROM matches WHERE category_id = $1', [categoryId]);
    }
    for (const m of newMatches) {
      await this.upsertMatch(m);
    }
  }

  async addAuditLog(log: AuditLog): Promise<AuditLog> {
    await this.pool.query(
      `INSERT INTO audit_logs (id, action, actor_email, actor_role, category_id, reason, details, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [log.id, log.action, log.actorEmail, log.actorRole, log.categoryId ?? null, log.reason ?? null, log.details ?? null, log.createdAt]
    );
    return log;
  }

  async setLastDraw(draw: DrawSpinPayload | null): Promise<void> {
    this.lastDraw = draw;
  }

  async resetTournamentData(mode: 'full' | 'keep_teams_and_rules'): Promise<void> {
    this.lastDraw = null;
    await this.pool.query('DELETE FROM matches');
    if (mode === 'full') {
      await this.pool.query('DELETE FROM teams');
      await this.pool.query('DELETE FROM categories');
      await this.pool.query('DELETE FROM audit_logs');
      const cleanSeed = createInitialSeedData();
      await this.updateTournamentDirect(cleanSeed.tournament);
      for (let i = 0; i < cleanSeed.categories.length; i++) {
        await this.upsertCategory({ ...cleanSeed.categories[i], manualDrawOrder: {} }, i);
      }
    } else {
      await this.pool.query('UPDATE teams SET pool = NULL, pool_position = NULL');
      await this.pool.query("UPDATE categories SET manual_draw_order = '{}'::jsonb");
    }
  }

  async getUsers(): Promise<UserPublic[]> {
    const res = await this.pool.query('SELECT id, email, name, role, created_at FROM users ORDER BY created_at ASC');
    return res.rows.map((r) => ({
      id: r.id,
      email: r.email,
      name: r.name,
      role: r.role as UserRole,
      createdAt: r.created_at,
    }));
  }

  async getUserByEmail(email: string): Promise<StoredUser | null> {
    const res = await this.pool.query('SELECT * FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1', [email.trim()]);
    const r = res.rows[0];
    if (!r) return null;
    return {
      id: r.id,
      email: r.email,
      name: r.name,
      passwordHash: r.password_hash,
      role: r.role as UserRole,
      createdAt: r.created_at,
    };
  }

  async getUserById(id: string): Promise<StoredUser | null> {
    const res = await this.pool.query('SELECT * FROM users WHERE id = $1 LIMIT 1', [id]);
    const r = res.rows[0];
    if (!r) return null;
    return {
      id: r.id,
      email: r.email,
      name: r.name,
      passwordHash: r.password_hash,
      role: r.role as UserRole,
      createdAt: r.created_at,
    };
  }

  async hasAnyAdmin(): Promise<boolean> {
    const res = await this.pool.query("SELECT 1 FROM users WHERE role = 'admin' LIMIT 1");
    return res.rows.length > 0;
  }

  async createUser(user: StoredUser): Promise<UserPublic> {
    await this.pool.query(
      `INSERT INTO users (id, email, name, password_hash, role, created_at)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (email) DO UPDATE SET
         name = EXCLUDED.name,
         password_hash = EXCLUDED.password_hash,
         role = EXCLUDED.role`,
      [user.id, user.email.toLowerCase(), user.name, user.passwordHash, user.role, user.createdAt]
    );
    const { passwordHash: _pw, ...pub } = user;
    return pub;
  }

  async deleteUser(id: string): Promise<void> {
    await this.pool.query('DELETE FROM users WHERE id = $1', [id]);
  }
}
