import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import http from 'node:http';
import path from 'node:path';
import crypto from 'node:crypto';
import cookieParser from 'cookie-parser';
import bcrypt from 'bcryptjs';
import { Server as SocketIOServer } from 'socket.io';
import {
  applyWalkover,
  createInitialScoreState,
  formatScoringSummary,
  getEffectiveMatchRules,
  normalizeScoringRules,
  scorePoint,
  setFirstServer,
  undoLastPoint,
} from './src/lib/padelScoring';
import {
  applyMatchReset,
  buildCrossPoolQualifiers,
  clearKnockoutDependents,
  computeGroupKnockoutQualifiers,
  generateKnockoutBracket,
  generateRoundRobinMatches,
} from './src/lib/bracket';
import {
  buildKnockoutEntriesFromDraw,
  buildKnockoutInitialPlan,
  getExpectedKnockoutTeamCount,
} from './src/lib/roulette';
import { compareCrossPoolStandings, computePoolStandings } from './src/lib/standings';
import {
  buildOrderOfPlay,
  computeSlotEstimatedTime,
  normalizeTimeString,
  parseTimeToMinutes,
} from './src/lib/orderOfPlay';
import type {
  Category,
  DrawSpinPayload,
  Match,
  PointEvent,
  ScoringRules,
  Team,
  Tournament,
  UserPublic,
  UserRole,
} from './src/lib/types';
import {
  MemoryRepository,
  PostgresRepository,
  type TournamentRepository,
} from './src/server/repository';

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const DATABASE_URL = process.env.DATABASE_URL?.trim() || '';

if (IS_PROD && !DATABASE_URL) {
  console.error('FATAL: DATABASE_URL wajib diisi saat NODE_ENV=production.');
  process.exit(1);
}

const SESSION_SECRET =
  process.env.SESSION_SECRET?.trim() || crypto.randomBytes(32).toString('hex');
const SESSION_COOKIE_NAME = 'bsc_padel_session';

interface SessionPayload {
  userId: string;
  email: string;
  name: string;
  role: UserRole;
  exp: number;
}

function signSession(payload: SessionPayload): string {
  const data = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(data).digest('base64url');
  return `${data}.${sig}`;
}

function verifySession(token: string | undefined): SessionPayload | null {
  if (!token || !token.includes('.')) return null;
  const [data, sig] = token.split('.');
  if (!data || !sig) return null;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(data).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed.exp || Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

function parseCookiesHeader(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = decodeURIComponent(part.slice(idx + 1).trim());
      out[k] = v;
    }
  }
  return out;
}

function getPoolNames(poolCount: number): string[] {
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const count = Math.max(1, Math.min(16, poolCount));
  return Array.from({ length: count }, (_, i) => letters[i] ?? `P${i + 1}`);
}

function normalizeRoundOverrides(raw: unknown): Record<string, ScoringRules> {
  if (!raw || typeof raw !== 'object') return {};
  const out: Record<string, ScoringRules> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (v && typeof v === 'object') {
      out[k] = normalizeScoringRules(v as Partial<ScoringRules>);
    }
  }
  return out;
}

// Login brute-force rate limiter (per IP)
const loginAttempts = new Map<string, { count: number; resetAt: number }>();
function checkLoginRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry || now > entry.resetAt) {
    return true;
  }
  return entry.count < 10;
}
function recordLoginFailure(ip: string): void {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry || now > entry.resetAt) {
    loginAttempts.set(ip, { count: 1, resetAt: now + 15 * 60 * 1000 });
  } else {
    entry.count += 1;
  }
}
function clearLoginFailures(ip: string): void {
  loginAttempts.delete(ip);
}

async function startServer() {
  const repo: TournamentRepository = DATABASE_URL
    ? new PostgresRepository(DATABASE_URL)
    : new MemoryRepository();

  await repo.init();
  console.log(`[server] Storage mode: ${repo.mode}`);

  // Seed initial admin from env vars if provided
  const envAdminEmail = process.env.ADMIN_EMAIL?.trim();
  const envAdminPass = process.env.ADMIN_PASSWORD?.trim();
  if (envAdminEmail && envAdminPass) {
    const existing = await repo.getUserByEmail(envAdminEmail);
    if (!existing) {
      const hash = await bcrypt.hash(envAdminPass, 10);
      await repo.createUser({
        id: `usr_admin_${crypto.randomUUID().slice(0, 8)}`,
        email: envAdminEmail.toLowerCase(),
        name: 'Admin Panitia',
        passwordHash: hash,
        role: 'admin',
        createdAt: new Date().toISOString(),
      });
      console.log(`[server] Admin awal dibuat dari env: ${envAdminEmail}`);
    }
  }

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '5mb' }));
  app.use(cookieParser());

  const server = http.createServer(app);
  const io = new SocketIOServer(server, {
    path: '/socket.io',
    cors: { origin: true, credentials: true },
  });

  // Attach authenticated user to request if session cookie valid
  interface AuthedRequest extends Request {
    user?: SessionPayload;
  }

  app.use((req: AuthedRequest, _res: Response, next: NextFunction) => {
    const token = req.cookies?.[SESSION_COOKIE_NAME];
    const parsed = verifySession(token);
    if (parsed) req.user = parsed;
    next();
  });

  // CSRF Origin / X-Requested-With check on cookie-authenticated mutations
  app.use('/api', (req: AuthedRequest, res: Response, next: NextFunction) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const origin = req.headers.origin;
    const host = (req.headers['x-forwarded-host'] || req.headers.host) as string | undefined;
    const hasCustomHeader = req.headers['x-requested-with'] === 'XMLHttpRequest';
    if (origin && host) {
      try {
        const originHost = new URL(origin).host;
        if (originHost === host || hasCustomHeader) return next();
        return res.status(403).json({ error: 'Permintaan lintas origin ditolak.' });
      } catch {
        return res.status(403).json({ error: 'Origin tidak valid.' });
      }
    }
    return next();
  });

  function requireRole(...roles: UserRole[]) {
    return (req: AuthedRequest, res: Response, next: NextFunction) => {
      if (!req.user) {
        return res.status(401).json({ error: 'Silakan login terlebih dahulu.' });
      }
      if (!roles.includes(req.user.role)) {
        return res.status(403).json({ error: 'Akses ditolak untuk peran Anda.' });
      }
      return next();
    };
  }

  function setSessionCookie(req: Request, res: Response, user: UserPublic): void {
    const payload: SessionPayload = {
      userId: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
    };
    const token = signSession(payload);
    const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
    const parts = [
      `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
      'Path=/',
      'HttpOnly',
      `Max-Age=${7 * 24 * 60 * 60}`,
    ];
    if (isHttps) {
      parts.push('SameSite=None', 'Secure', 'Partitioned');
    } else {
      parts.push('SameSite=Lax');
    }
    res.setHeader('Set-Cookie', parts.join('; '));
  }

  function clearSessionCookie(req: Request, res: Response): void {
    const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
    const parts = [
      `${SESSION_COOKIE_NAME}=`,
      'Path=/',
      'HttpOnly',
      'Max-Age=0',
    ];
    if (isHttps) {
      parts.push('SameSite=None', 'Secure', 'Partitioned');
    } else {
      parts.push('SameSite=Lax');
    }
    res.setHeader('Set-Cookie', parts.join('; '));
  }

  async function broadcastFullState() {
    const snap = await repo.getStateSnapshot();
    io.emit('state:updated', snap);
    return snap;
  }

  async function advanceKnockoutMatch(finishedMatch: Match): Promise<void> {
    if (finishedMatch.stage !== 'knockout' || !finishedMatch.winnerId) return;
    const teams = await repo.getTeams(finishedMatch.categoryId);
    const winnerTeam = teams.find((t) => t.id === finishedMatch.winnerId);
    const loserId =
      finishedMatch.winnerId === finishedMatch.teamAId
        ? finishedMatch.teamBId
        : finishedMatch.teamAId;
    const loserTeam = teams.find((t) => t.id === loserId);

    if (finishedMatch.nextMatchId && finishedMatch.nextMatchSlot) {
      const nextMatch = await repo.getMatchById(finishedMatch.nextMatchId);
      if (nextMatch) {
        if (finishedMatch.nextMatchSlot === 'A') {
          nextMatch.teamAId = finishedMatch.winnerId;
          nextMatch.teamALabel = winnerTeam?.name ?? nextMatch.teamALabel;
        } else {
          nextMatch.teamBId = finishedMatch.winnerId;
          nextMatch.teamBLabel = winnerTeam?.name ?? nextMatch.teamBLabel;
        }
        await repo.upsertMatch(nextMatch);
      }
    }

    if (finishedMatch.loserNextMatchId && finishedMatch.loserNextMatchSlot && loserId) {
      const thirdMatch = await repo.getMatchById(finishedMatch.loserNextMatchId);
      if (thirdMatch) {
        if (finishedMatch.loserNextMatchSlot === 'A') {
          thirdMatch.teamAId = loserId;
          thirdMatch.teamALabel = loserTeam?.name ?? thirdMatch.teamALabel;
        } else {
          thirdMatch.teamBId = loserId;
          thirdMatch.teamBLabel = loserTeam?.name ?? thirdMatch.teamBLabel;
        }
        await repo.upsertMatch(thirdMatch);
      }
    }
  }

  // ---- Health & Auth Endpoints ----
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, db: repo.mode, timestamp: new Date().toISOString() });
  });

  app.get('/api/auth/me', async (req: AuthedRequest, res) => {
    const hasAdmin = await repo.hasAnyAdmin();
    res.json({
      user: req.user
        ? {
            id: req.user.userId,
            email: req.user.email,
            name: req.user.name,
            role: req.user.role,
          }
        : null,
      needsAdminBootstrap: !hasAdmin,
    });
  });

  app.post('/api/auth/bootstrap-admin', async (req, res) => {
    if (await repo.hasAnyAdmin()) {
      return res.status(403).json({ error: 'Akun admin sudah terdaftar.' });
    }
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const name = String(req.body?.name ?? 'Admin Panitia').trim() || 'Admin Panitia';
    const password = String(req.body?.password ?? '');
    if (!email || !email.includes('@') || password.length < 6) {
      return res.status(400).json({ error: 'Email valid dan password minimal 6 karakter wajib diisi.' });
    }
    const passwordHash = await bcrypt.hash(password, 10);
    const created = await repo.createUser({
      id: `usr_${crypto.randomUUID().slice(0, 8)}`,
      email,
      name,
      passwordHash,
      role: 'admin',
      createdAt: new Date().toISOString(),
    });
    await repo.addAuditLog({
      id: `log_${crypto.randomUUID().slice(0, 8)}`,
      action: 'ADMIN_BOOTSTRAP',
      actorEmail: created.email,
      actorRole: 'admin',
      reason: 'Klaim admin pertama pada turnamen',
      createdAt: new Date().toISOString(),
    });
    setSessionCookie(req, res, created);
    res.json({ user: created });
  });

  app.post('/api/auth/login', async (req, res) => {
    const ip = req.ip || 'unknown';
    if (!checkLoginRateLimit(ip)) {
      return res.status(429).json({ error: 'Terlalu banyak percobaan login. Coba lagi 15 menit lagi.' });
    }
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');
    if (!email || !password) {
      return res.status(400).json({ error: 'Email dan password wajib diisi.' });
    }
    const user = await repo.getUserByEmail(email);
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      recordLoginFailure(ip);
      return res.status(401).json({ error: 'Email atau password salah.' });
    }
    clearLoginFailures(ip);
    const pub: UserPublic = {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      createdAt: user.createdAt,
    };
    setSessionCookie(req, res, pub);
    res.json({ user: pub });
  });

  app.post('/api/auth/logout', (req, res) => {
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  // ---- Public State ----
  app.get('/api/state', async (_req, res) => {
    const snap = await repo.getStateSnapshot();
    res.json(snap);
  });

  // ---- Admin Tournament & Category Management ----
  app.put('/api/tournament', requireRole('admin'), async (req: AuthedRequest, res) => {
    const body = req.body ?? {};
    const patch: Partial<Tournament> = {};
    if (typeof body.name === 'string' && body.name.trim()) patch.name = body.name.trim();
    if (typeof body.dateLabel === 'string') patch.dateLabel = body.dateLabel.trim();
    if (typeof body.venue === 'string') patch.venue = body.venue.trim();
    if (typeof body.logoUrl === 'string') patch.logoUrl = body.logoUrl.trim();
    if (typeof body.posterUrl === 'string') patch.posterUrl = body.posterUrl.trim();
    if (typeof body.courtCount === 'number' && Number.isFinite(body.courtCount)) {
      patch.courtCount = Math.max(1, Math.min(20, Math.round(body.courtCount)));
    }
    if (body.orderOfPlayMode === 'auto' || body.orderOfPlayMode === 'manual') {
      patch.orderOfPlayMode = body.orderOfPlayMode;
    }
    if (typeof body.orderOfPlayStartTime === 'string' && parseTimeToMinutes(body.orderOfPlayStartTime) !== null) {
      patch.orderOfPlayStartTime = normalizeTimeString(body.orderOfPlayStartTime);
    }
    if (typeof body.orderOfPlayIntervalMinutes === 'number' && Number.isFinite(body.orderOfPlayIntervalMinutes)) {
      patch.orderOfPlayIntervalMinutes = Math.max(15, Math.min(180, Math.round(body.orderOfPlayIntervalMinutes)));
    }
    if (Array.isArray(body.sponsors)) {
      const rawSponsors = body.sponsors as unknown[];
      patch.sponsors = rawSponsors
        .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object'))
        .map((s) => ({
          id: typeof s.id === 'string' && s.id.trim() ? s.id.trim() : `sp_${crypto.randomUUID().slice(0, 8)}`,
          name: typeof s.name === 'string' ? s.name.trim() : '',
          subtitle: typeof s.subtitle === 'string' && s.subtitle.trim() ? s.subtitle.trim() : undefined,
          logoUrl: typeof s.logoUrl === 'string' && s.logoUrl.trim() ? s.logoUrl.trim() : undefined,
          logoZoom:
            typeof s.logoZoom === 'number' && Number.isFinite(s.logoZoom)
              ? Math.max(1, Math.min(3, Math.round(s.logoZoom * 4) / 4))
              : undefined,
        }))
        .filter((s) => s.name.length > 0);
    }
    const updated = await repo.updateTournament(patch);
    await repo.addAuditLog({
      id: `log_${crypto.randomUUID().slice(0, 8)}`,
      action: 'UPDATE_TOURNAMENT',
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      details: `Update info turnamen: ${updated.name}`,
      createdAt: new Date().toISOString(),
    });
    await broadcastFullState();
    res.json({ tournament: updated });
  });

  app.post('/api/tournament/reset', requireRole('admin'), async (req: AuthedRequest, res) => {
    const mode = req.body?.mode;
    if (mode !== 'full' && mode !== 'keep_teams_and_rules') {
      return res.status(400).json({ error: 'Mode reset tidak valid.' });
    }
    const reason = String(req.body?.reason ?? '').trim() || (
      mode === 'full'
        ? 'Reset semua data turnamen (mulai dari awal)'
        : 'Reset jadwal & pool (mempertahankan peserta dan aturan game)'
    );
    await repo.resetTournamentData(mode);
    await repo.addAuditLog({
      id: `log_${crypto.randomUUID().slice(0, 8)}`,
      action: mode === 'full' ? 'RESET_TOURNAMENT_FULL' : 'RESET_TOURNAMENT_KEEP_TEAMS',
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      reason,
      details:
        mode === 'full'
          ? 'Seluruh peserta, jadwal, undian, dan kategori kustom direset ke kondisi awal kosong.'
          : 'Semua pertandingan & undian pool dihapus; daftar peserta dan aturan game tetap tersimpan.',
      createdAt: new Date().toISOString(),
    });
    await broadcastFullState();
    res.json({ ok: true, mode });
  });

  app.post('/api/categories', requireRole('admin'), async (req: AuthedRequest, res) => {
    const body = req.body ?? {};
    const tournament = await repo.getTournament();
    const name = String(body.name ?? '').trim();
    if (!name) return res.status(400).json({ error: 'Nama kategori wajib diisi.' });
    const category: Category = {
      id: `cat_${crypto.randomUUID().slice(0, 8)}`,
      tournamentId: tournament.id,
      name,
      tier: body.tier ?? 'open',
      format: body.format ?? 'group_knockout',
      poolCount: Math.max(1, Number(body.poolCount ?? 2)),
      advancePerPool: Math.max(1, Number(body.advancePerPool ?? 2)),
      bestThirdCount: Math.max(0, Number(body.bestThirdCount ?? 0)),
      hasThirdPlaceMatch: Boolean(body.hasThirdPlaceMatch),
      drawMode: body.drawMode === 'individual' ? 'individual' : 'pair',
      defaultScoring: normalizeScoringRules(body.defaultScoring),
      roundScoringOverrides: body.roundScoringOverrides ?? {},
      tieBreakOrder: Array.isArray(body.tieBreakOrder) && body.tieBreakOrder.length > 0
        ? body.tieBreakOrder
        : ['points', 'game_diff', 'games_for', 'head_to_head', 'admin_draw'],
      manualDrawOrder: {},
    };
    await repo.upsertCategory(category);
    await repo.addAuditLog({
      id: `log_${crypto.randomUUID().slice(0, 8)}`,
      action: 'CREATE_CATEGORY',
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      categoryId: category.id,
      details: `Kategori baru: ${category.name}`,
      createdAt: new Date().toISOString(),
    });
    await broadcastFullState();
    res.json({ category });
  });

  app.put('/api/categories/:id', requireRole('admin'), async (req: AuthedRequest, res) => {
    const existing = await repo.getCategoryById(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Kategori tidak ditemukan.' });
    const existingMatches = await repo.getMatches(existing.id);
    const hasPlayedMatches = existingMatches.some((m) => m.status !== 'scheduled' && !m.isBye);
    if (hasPlayedMatches && !req.body?.confirmImpact) {
      return res.status(409).json({
        requiresConfirmation: true,
        impactCount: existingMatches.filter((m) => m.status !== 'scheduled').length,
        error: 'Sudah ada pertandingan berjalan/selesai di kategori ini. Konfirmasi perubahan aturan.',
      });
    }
    const body = req.body ?? {};
    const updated: Category = {
      ...existing,
      name: typeof body.name === 'string' && body.name.trim() ? body.name.trim() : existing.name,
      tier: body.tier ?? existing.tier,
      format: body.format ?? existing.format,
      poolCount: body.poolCount !== undefined ? Math.max(1, Number(body.poolCount)) : existing.poolCount,
      advancePerPool: body.advancePerPool !== undefined ? Math.max(1, Number(body.advancePerPool)) : existing.advancePerPool,
      bestThirdCount: body.bestThirdCount !== undefined ? Math.max(0, Number(body.bestThirdCount)) : existing.bestThirdCount,
      hasThirdPlaceMatch: body.hasThirdPlaceMatch !== undefined ? Boolean(body.hasThirdPlaceMatch) : existing.hasThirdPlaceMatch,
      drawMode: body.drawMode ?? existing.drawMode,
      defaultScoring: body.defaultScoring ? normalizeScoringRules(body.defaultScoring) : existing.defaultScoring,
      roundScoringOverrides:
        body.roundScoringOverrides !== undefined
          ? normalizeRoundOverrides(body.roundScoringOverrides)
          : existing.roundScoringOverrides,
      tieBreakOrder: Array.isArray(body.tieBreakOrder) ? body.tieBreakOrder : existing.tieBreakOrder,
      manualDrawOrder: body.manualDrawOrder ?? existing.manualDrawOrder,
    };
    await repo.upsertCategory(updated);
    await repo.addAuditLog({
      id: `log_${crypto.randomUUID().slice(0, 8)}`,
      action: 'UPDATE_CATEGORY',
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      categoryId: updated.id,
      reason: body.reason ?? 'Perubahan format / aturan skor kategori',
      details: `${updated.name} · ${updated.format} · ${updated.defaultScoring.matchFormat} · ${updated.defaultScoring.deuceMode}`,
      createdAt: new Date().toISOString(),
    });
    await broadcastFullState();
    res.json({ category: updated });
  });

  app.delete('/api/categories/:id', requireRole('admin'), async (req: AuthedRequest, res) => {
    await repo.deleteCategory(req.params.id);
    await repo.addAuditLog({
      id: `log_${crypto.randomUUID().slice(0, 8)}`,
      action: 'DELETE_CATEGORY',
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      categoryId: req.params.id,
      createdAt: new Date().toISOString(),
    });
    await broadcastFullState();
    res.json({ ok: true });
  });

  // ---- Teams Management & Excel Paste ----
  app.post('/api/teams', requireRole('admin'), async (req: AuthedRequest, res) => {
    const body = req.body ?? {};
    const categoryId = String(body.categoryId ?? '');
    const cat = await repo.getCategoryById(categoryId);
    if (!cat) return res.status(404).json({ error: 'Kategori tidak ditemukan.' });

    const player1 = String(body.player1 ?? '').trim();
    const player2 = String(body.player2 ?? '').trim();
    const name = String(body.name ?? '').trim() || (player1 && player2 ? `${player1} / ${player2}` : player1);
    if (!name || !player1) {
      return res.status(400).json({ error: 'Nama pasangan dan pemain 1 wajib diisi.' });
    }
    const team: Team = {
      id: `tm_${crypto.randomUUID().slice(0, 8)}`,
      categoryId,
      name,
      player1,
      player2: player2 || '-',
      seed: body.seed ? Number(body.seed) : null,
      pool: null,
      poolPosition: null,
    };
    await repo.upsertTeam(team);
    await broadcastFullState();
    res.json({ team });
  });

  app.post('/api/teams/bulk', requireRole('admin'), async (req: AuthedRequest, res) => {
    const categoryId = String(req.body?.categoryId ?? '');
    const rawText = String(req.body?.rawText ?? '');
    const cat = await repo.getCategoryById(categoryId);
    if (!cat) return res.status(404).json({ error: 'Kategori tidak ditemukan.' });

    const lines = rawText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const created: Team[] = [];
    for (const line of lines) {
      // Supports tab-separated (Excel paste), comma, or semicolon:
      // Format 1: PairName \t Player1 \t Player2 \t Seed
      // Format 2: Player1 \t Player2
      const cols = line.split(/\t|;|,/).map((c) => c.trim());
      if (cols.length === 1) {
        const parts = cols[0].split('/').map((s) => s.trim());
        created.push({
          id: `tm_${crypto.randomUUID().slice(0, 8)}`,
          categoryId,
          name: cols[0],
          player1: parts[0] || cols[0],
          player2: parts[1] || '-',
          seed: null,
          pool: null,
          poolPosition: null,
        });
      } else if (cols.length === 2) {
        created.push({
          id: `tm_${crypto.randomUUID().slice(0, 8)}`,
          categoryId,
          name: `${cols[0]} / ${cols[1]}`,
          player1: cols[0],
          player2: cols[1],
          seed: null,
          pool: null,
          poolPosition: null,
        });
      } else {
        const seedVal = cols[3] ? Number(cols[3]) : null;
        created.push({
          id: `tm_${crypto.randomUUID().slice(0, 8)}`,
          categoryId,
          name: cols[0] || `${cols[1]} / ${cols[2]}`,
          player1: cols[1] || cols[0],
          player2: cols[2] || '-',
          seed: seedVal && !Number.isNaN(seedVal) ? seedVal : null,
          pool: null,
          poolPosition: null,
        });
      }
    }
    if (created.length === 0) {
      return res.status(400).json({ error: 'Tidak ada baris peserta valid ditemukan.' });
    }
    await repo.upsertTeamsBulk(created);
    await repo.addAuditLog({
      id: `log_${crypto.randomUUID().slice(0, 8)}`,
      action: 'BULK_IMPORT_TEAMS',
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      categoryId,
      details: `${created.length} peserta ditambahkan dari tempelan daftar`,
      createdAt: new Date().toISOString(),
    });
    await broadcastFullState();
    res.json({ created });
  });

  app.put('/api/teams/:id', requireRole('admin'), async (req, res) => {
    const team = await repo.getTeamById(req.params.id);
    if (!team) return res.status(404).json({ error: 'Peserta tidak ditemukan.' });
    const body = req.body ?? {};
    const updated: Team = {
      ...team,
      name: typeof body.name === 'string' && body.name.trim() ? body.name.trim() : team.name,
      player1: typeof body.player1 === 'string' && body.player1.trim() ? body.player1.trim() : team.player1,
      player2: typeof body.player2 === 'string' ? body.player2.trim() : team.player2,
      seed: body.seed !== undefined ? (body.seed ? Number(body.seed) : null) : team.seed,
    };
    await repo.upsertTeam(updated);
    await broadcastFullState();
    res.json({ team: updated });
  });

  app.delete('/api/teams/:id', requireRole('admin'), async (req, res) => {
    await repo.deleteTeam(req.params.id);
    await broadcastFullState();
    res.json({ ok: true });
  });

  // ---- Roulette Pool / Initial Knockout Bracket Drawing (crypto.randomInt on server!) ----
  app.post('/api/categories/:id/draw/spin', requireRole('admin'), async (req: AuthedRequest, res) => {
    const cat = await repo.getCategoryById(req.params.id);
    if (!cat) return res.status(404).json({ error: 'Kategori tidak ditemukan.' });

    const tournament = await repo.getTournament();
    const allTeams = await repo.getTeams(cat.id);
    const isKnockoutDraw = cat.format === 'knockout';
    const drawnTeams = allTeams.filter((t) => t.pool !== null);
    const undrawnTeams = allTeams.filter((t) => t.pool === null);

    if (undrawnTeams.length === 0) {
      return res.status(400).json({
        error: isKnockoutDraw
          ? 'Semua peserta sudah masuk ke bagan awal.'
          : 'Semua peserta sudah masuk ke pool.',
      });
    }

    if (isKnockoutDraw && getExpectedKnockoutTeamCount(allTeams, cat.drawMode) < 2) {
      return res.status(400).json({
        error: 'Minimal 2 peserta diperlukan untuk undian bagan knockout.',
      });
    }

    let targetPool: string;
    let targetPos: number;
    let bracketSlotLabel: string | undefined;

    if (isKnockoutDraw) {
      const koPlan = buildKnockoutInitialPlan(allTeams, cat.drawMode);
      targetPool = 'KO';
      targetPos = koPlan.nextTurn ? koPlan.nextTurn.rank : drawnTeams.length + 1;
      bracketSlotLabel = koPlan.nextTurn
        ? `${koPlan.nextTurn.label} (${koPlan.nextTurn.slotCode})`
        : `Slot #${targetPos}`;
    } else {
      // Determine next round-robin pool slot (A1, B1, C1, then A2, B2, C2...)
      const poolNames = getPoolNames(cat.poolCount);
      const slotCounts = poolNames.map((p) => ({
        pool: p,
        count: drawnTeams.filter((t) => t.pool === p).length,
      }));
      slotCounts.sort((a, b) => a.count - b.count || a.pool.localeCompare(b.pool));
      targetPool = slotCounts[0].pool;
      targetPos = slotCounts[0].count + 1;
    }

    let drawPayload: DrawSpinPayload;

    if (cat.drawMode === 'individual' && undrawnTeams.length >= 2 && undrawnTeams.every((t) => !t.player2 || t.player2 === '-')) {
      // Individual players being paired dynamically!
      const wheelEntries = undrawnTeams.map((t) => ({ id: t.id, label: t.player1 || t.name }));
      const idx1 = crypto.randomInt(0, undrawnTeams.length);
      const p1Team = undrawnTeams[idx1];
      const remaining = undrawnTeams.filter((_, i) => i !== idx1);
      const idx2 = crypto.randomInt(0, remaining.length);
      const p2Team = remaining[idx2];

      // Merge into paired team and remove second placeholder team
      const paired: Team = {
        ...p1Team,
        name: `${p1Team.player1} / ${p2Team.player1}`,
        player2: p2Team.player1,
        pool: targetPool,
        poolPosition: targetPos,
      };
      await repo.upsertTeam(paired);
      await repo.deleteTeam(p2Team.id);

      drawPayload = {
        id: `draw_${crypto.randomUUID().slice(0, 8)}`,
        categoryId: cat.id,
        drawMode: 'individual',
        selectedTeamId: paired.id,
        selectedPlayers: [paired.player1, paired.player2],
        displayLabel: paired.name,
        pool: targetPool,
        poolPosition: targetPos,
        ...(bracketSlotLabel ? { bracketSlotLabel } : {}),
        wheelEntries,
        winningIndex: idx1,
        createdAt: new Date().toISOString(),
      };
    } else {
      // Pair draw: seeds distributed first into different pools / top bracket slots!
      const seededUndrawn = undrawnTeams
        .filter((t) => t.seed !== null)
        .sort((a, b) => (a.seed ?? 999) - (b.seed ?? 999));

      const candidatePool = seededUndrawn.length > 0 ? seededUndrawn : undrawnTeams;
      const wheelEntries = candidatePool.map((t) => ({
        id: t.id,
        label: t.seed ? `[Seed ${t.seed}] ${t.name}` : t.name,
      }));
      const winningIndex = crypto.randomInt(0, candidatePool.length);
      const selected = candidatePool[winningIndex];
      const updatedTeam: Team = {
        ...selected,
        pool: targetPool,
        poolPosition: targetPos,
      };
      await repo.upsertTeam(updatedTeam);

      drawPayload = {
        id: `draw_${crypto.randomUUID().slice(0, 8)}`,
        categoryId: cat.id,
        drawMode: 'pair',
        selectedTeamId: updatedTeam.id,
        displayLabel: updatedTeam.name,
        pool: targetPool,
        poolPosition: targetPos,
        ...(bracketSlotLabel ? { bracketSlotLabel } : {}),
        wheelEntries,
        winningIndex,
        createdAt: new Date().toISOString(),
      };
    }

    // Keep knockout initial bracket synced immediately with roulette draw slots
    if (isKnockoutDraw) {
      const existingMatches = await repo.getMatches(cat.id);
      const hasPlayedKnockout = existingMatches.some(
        (m) => m.stage === 'knockout' && !m.isBye && m.status !== 'scheduled'
      );
      if (!hasPlayedKnockout) {
        const updatedTeams = await repo.getTeams(cat.id);
        const entries = buildKnockoutEntriesFromDraw(updatedTeams, cat.drawMode);
        if (entries.length >= 2) {
          const koMatches = generateKnockoutBracket({
            categoryId: cat.id,
            entries,
            hasThirdPlaceMatch: cat.hasThirdPlaceMatch,
            courtCount: tournament.courtCount,
          });
          await repo.replaceMatchesForCategory(cat.id, koMatches, 'knockout');
        }
      }
    }

    await repo.setLastDraw(drawPayload);
    await repo.addAuditLog({
      id: `log_${crypto.randomUUID().slice(0, 8)}`,
      action: 'ROULETTE_DRAW',
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      categoryId: cat.id,
      reason:
        req.body?.reason ??
        (isKnockoutDraw ? 'Undian bagan awal resmi' : 'Undian pool resmi'),
      details: bracketSlotLabel
        ? `${drawPayload.displayLabel} → ${bracketSlotLabel}`
        : `${drawPayload.displayLabel} → Pool ${drawPayload.pool}${drawPayload.poolPosition}`,
      createdAt: new Date().toISOString(),
    });

    // Broadcast spin event BEFORE animation completes so all screens show identical result
    io.emit('draw:spun', drawPayload);
    await broadcastFullState();
    res.json({ draw: drawPayload });
  });

  app.post('/api/categories/:id/draw/reset', requireRole('admin'), async (req: AuthedRequest, res) => {
    const cat = await repo.getCategoryById(req.params.id);
    if (!cat) return res.status(404).json({ error: 'Kategori tidak ditemukan.' });
    const reason = String(req.body?.reason ?? '').trim() || 'Undi ulang pool oleh panitia';

    const teams = await repo.getTeams(cat.id);
    for (const t of teams) {
      await repo.upsertTeam({ ...t, pool: null, poolPosition: null });
    }
    await repo.replaceMatchesForCategory(cat.id, []);
    await repo.setLastDraw(null);
    await repo.addAuditLog({
      id: `log_${crypto.randomUUID().slice(0, 8)}`,
      action: 'RESET_DRAW',
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      categoryId: cat.id,
      reason,
      details: `Reset pool & jadwal untuk kategori ${cat.name}`,
      createdAt: new Date().toISOString(),
    });
    await broadcastFullState();
    res.json({ ok: true });
  });

  // ---- Generate Group Round-Robin & Knockout Brackets ----
  app.post('/api/categories/:id/matches/generate', requireRole('admin'), async (req: AuthedRequest, res) => {
    const cat = await repo.getCategoryById(req.params.id);
    if (!cat) return res.status(404).json({ error: 'Kategori tidak ditemukan.' });

    const tournament = await repo.getTournament();
    const teams = await repo.getTeams(cat.id);
    const stage: 'group' | 'knockout' = req.body?.stage === 'knockout' ? 'knockout' : 'group';

    if (stage === 'group' && (cat.format === 'group' || cat.format === 'group_knockout')) {
      const pools = new Map<string, Team[]>();
      for (const t of teams) {
        if (!t.pool) continue;
        const arr = pools.get(t.pool) ?? [];
        arr.push(t);
        pools.set(t.pool, arr);
      }
      if (pools.size === 0) {
        return res.status(400).json({ error: 'Belum ada peserta yang diundi ke dalam pool.' });
      }
      const generated: Match[] = [];
      for (const [poolName, poolTeams] of [...pools.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
        generated.push(...generateRoundRobinMatches(cat.id, poolName, poolTeams, tournament.courtCount));
      }
      await repo.replaceMatchesForCategory(cat.id, generated, 'group');
      await repo.addAuditLog({
        id: `log_${crypto.randomUUID().slice(0, 8)}`,
        action: 'GENERATE_GROUP_MATCHES',
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        categoryId: cat.id,
        details: `${generated.length} pertandingan round-robin dibuat`,
        createdAt: new Date().toISOString(),
      });
      await broadcastFullState();
      return res.json({ matches: generated });
    }

    // Generate Knockout bracket
    const allCategoryMatches = await repo.getMatches(cat.id);
    const existingKo = allCategoryMatches.filter((m) => m.stage === 'knockout');
    const playedKo = existingKo.filter(
      (m) =>
        !m.isBye &&
        (m.status !== 'scheduled' ||
          m.scoreState.sets.length > 0 ||
          m.scoreState.pointLog.length > 0 ||
          m.scoreState.gameA > 0 ||
          m.scoreState.gameB > 0)
    );
    if (playedKo.length > 0 && !req.body?.confirmRegenerate) {
      return res.status(409).json({
        requiresConfirmation: true,
        existingTotal: existingKo.length,
        playedCount: playedKo.length,
        error: `Bagan knockout sudah memiliki ${playedKo.length} pertandingan berjalan/selesai. Konfirmasi untuk mengulangi generate bagan dari awal.`,
      });
    }

    let entries;
    let qualifiersDetail = '';
    if (cat.format === 'knockout') {
      if (teams.length < 2) {
        return res.status(400).json({ error: 'Minimal 2 peserta diperlukan untuk bagan knockout.' });
      }
      const hasDrawnOrder = teams.some((t) => t.pool === 'KO' && t.poolPosition !== null);
      entries = hasDrawnOrder
        ? buildKnockoutEntriesFromDraw(teams, cat.drawMode)
        : teams.map((t) => ({ teamId: t.id, label: t.name, seed: t.seed }));
    } else {
      // Group + Knockout: collect top N per pool + optional best 3rd place from latest standings
      const groupMatches = allCategoryMatches.filter((m) => m.stage === 'group');
      const poolNames = [...new Set(teams.map((t) => t.pool).filter(Boolean) as string[])].sort();
      if (poolNames.length === 0) {
        return res.status(400).json({ error: 'Belum ada pool terbentuk untuk menuju babak knockout.' });
      }

      const computed = computeGroupKnockoutQualifiers({
        category: cat,
        teams,
        groupMatches,
      });
      entries = computed.entries;
      if (entries.length < 2) {
        return res.status(400).json({ error: 'Minimal 2 peserta lolos dari pool diperlukan untuk bagan knockout.' });
      }
      qualifiersDetail = computed.qualifiersSummary
        .map((q) => `${q.slotLabel}: ${q.teamName}`)
        .join(', ');
    }

    const koMatches = generateKnockoutBracket({
      categoryId: cat.id,
      entries,
      hasThirdPlaceMatch: cat.hasThirdPlaceMatch,
      courtCount: tournament.courtCount,
    });
    await repo.replaceMatchesForCategory(cat.id, koMatches, 'knockout');
    await repo.addAuditLog({
      id: `log_${crypto.randomUUID().slice(0, 8)}`,
      action: existingKo.length > 0 ? 'REGENERATE_KNOCKOUT_BRACKET' : 'GENERATE_KNOCKOUT_BRACKET',
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      categoryId: cat.id,
      reason: req.body?.reason ? String(req.body.reason).trim() : undefined,
      details: `${existingKo.length > 0 ? 'Generate ulang' : 'Generate'} ${koMatches.length} slot bagan knockout (${entries.length} tim lolos${qualifiersDetail ? `: ${qualifiersDetail}` : ''})`,
      createdAt: new Date().toISOString(),
    });
    await broadcastFullState();
    res.json({ matches: koMatches });
  });

  app.put('/api/categories/:id/manual-draw', requireRole('admin'), async (req: AuthedRequest, res) => {
    const cat = await repo.getCategoryById(req.params.id);
    if (!cat) return res.status(404).json({ error: 'Kategori tidak ditemukan.' });
    cat.manualDrawOrder = req.body?.manualDrawOrder ?? {};
    await repo.upsertCategory(cat);
    await repo.addAuditLog({
      id: `log_${crypto.randomUUID().slice(0, 8)}`,
      action: 'MANUAL_TIEBREAK_DRAW',
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      categoryId: cat.id,
      reason: req.body?.reason ?? 'Urutan undian tie-break oleh panitia',
      createdAt: new Date().toISOString(),
    });
    await broadcastFullState();
    res.json({ category: cat });
  });

  // ---- Match Operations (Claim, Live Score, Undo, Sync, Finish, Admin Correction) ----
  app.put('/api/matches/:id/assign', requireRole('admin'), async (req: AuthedRequest, res) => {
    const m = await repo.getMatchById(req.params.id);
    if (!m) return res.status(404).json({ error: 'Pertandingan tidak ditemukan.' });
    const body = req.body ?? {};
    if (body.courtNumber !== undefined) m.courtNumber = body.courtNumber ? Number(body.courtNumber) : null;
    if (body.courtOrder !== undefined) {
      m.courtOrder =
        body.courtOrder === null || body.courtOrder === ''
          ? null
          : Math.max(1, Math.round(Number(body.courtOrder)));
    }
    if (body.scheduledTime !== undefined) {
      if (body.scheduledTime === null || String(body.scheduledTime).trim() === '') {
        m.scheduledTime = null;
      } else {
        const parsed = parseTimeToMinutes(String(body.scheduledTime));
        if (parsed === null) {
          return res.status(400).json({ error: 'Format jam tidak valid. Gunakan HH:MM.' });
        }
        m.scheduledTime = normalizeTimeString(String(body.scheduledTime));
      }
    }
    if (body.assignedRefereeId !== undefined) m.assignedRefereeId = body.assignedRefereeId || null;
    if (body.scoringOverride !== undefined) {
      m.scoringOverride = body.scoringOverride
        ? normalizeScoringRules(body.scoringOverride)
        : null;
      await repo.addAuditLog({
        id: `log_${crypto.randomUUID().slice(0, 8)}`,
        action: 'UPDATE_MATCH_SCORING',
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        categoryId: m.categoryId,
        details: m.scoringOverride
          ? `Aturan skor khusus untuk ${m.teamALabel ?? 'Tim A'} vs ${m.teamBLabel ?? 'Tim B'} (${m.roundLabel}): ${formatScoringSummary(m.scoringOverride)}`
          : `Aturan skor ${m.teamALabel ?? 'Tim A'} vs ${m.teamBLabel ?? 'Tim B'} (${m.roundLabel}) dikembalikan ke aturan babak/kategori`,
        createdAt: new Date().toISOString(),
      });
    }
    await repo.upsertMatch(m);
    await broadcastFullState();
    res.json({ match: m });
  });

  app.post('/api/matches/apply-order-of-play', requireRole('admin'), async (req: AuthedRequest, res) => {
    const currentTournament = await repo.getTournament();
    const rawStart =
      typeof req.body?.startTime === 'string' && parseTimeToMinutes(req.body.startTime) !== null
        ? req.body.startTime
        : currentTournament.orderOfPlayStartTime ?? '10:30';
    const startTime = normalizeTimeString(rawStart, '10:30');
    const intervalMinutes = Math.max(
      15,
      Math.min(180, Math.round(Number(req.body?.intervalMinutes) || currentTournament.orderOfPlayIntervalMinutes || 40))
    );
    const requestedMode =
      req.body?.mode === 'manual' ? 'manual' : req.body?.mode === 'auto' ? 'auto' : undefined;

    const tournament = await repo.updateTournament({
      orderOfPlayStartTime: startTime,
      orderOfPlayIntervalMinutes: intervalMinutes,
      ...(requestedMode ? { orderOfPlayMode: requestedMode } : {}),
    });

    const categories = await repo.getCategories();
    const teams = await repo.getTeams();
    const matches = await repo.getMatches();

    const plan = buildOrderOfPlay({
      matches,
      categories,
      teams,
      courtCount: tournament.courtCount,
      mode: 'auto',
      startTime,
      intervalMinutes,
    });

    let updatedCount = 0;
    for (const cq of plan.courtQueues) {
      for (let i = 0; i < cq.upcomingSlots.length; i++) {
        const slot = cq.upcomingSlots[i];
        const timeLabel = computeSlotEstimatedTime(startTime, slot.wave, intervalMinutes);
        const updated: Match = {
          ...slot.match,
          courtNumber: slot.courtNumber,
          courtOrder: i + 1,
          scheduledTime: timeLabel,
        };
        await repo.upsertMatch(updated);
        updatedCount += 1;
      }
    }

    await repo.addAuditLog({
      id: `log_${crypto.randomUUID().slice(0, 8)}`,
      action: 'APPLY_ORDER_OF_PLAY',
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      categoryId: null,
      details: `Order of Play otomatis disinkronkan ke ${updatedCount} laga (mulai ${startTime}, jeda ${intervalMinutes} mnt)`,
      createdAt: new Date().toISOString(),
    });
    await broadcastFullState();
    res.json({ updatedCount, waves: plan.upcomingWaves.length, startTime, intervalMinutes });
  });

  app.put('/api/order-of-play/manual', requireRole('admin'), async (req: AuthedRequest, res) => {
    const body = req.body ?? {};
    const tournament = await repo.getTournament();
    const maxCourts = Math.max(1, tournament.courtCount);

    const tournamentPatch: Partial<Tournament> = {};
    if (body.mode === 'auto' || body.mode === 'manual') {
      tournamentPatch.orderOfPlayMode = body.mode;
    }
    if (typeof body.startTime === 'string' && parseTimeToMinutes(body.startTime) !== null) {
      tournamentPatch.orderOfPlayStartTime = normalizeTimeString(body.startTime);
    }
    if (typeof body.intervalMinutes === 'number' && Number.isFinite(body.intervalMinutes)) {
      tournamentPatch.orderOfPlayIntervalMinutes = Math.max(15, Math.min(180, Math.round(body.intervalMinutes)));
    }
    if (Object.keys(tournamentPatch).length > 0) {
      await repo.updateTournament(tournamentPatch);
    }

    const items = Array.isArray(body.items) ? body.items : [];
    let updatedCount = 0;

    for (const rawItem of items) {
      if (!rawItem || typeof rawItem !== 'object') continue;
      const matchId = typeof rawItem.matchId === 'string' ? rawItem.matchId : '';
      if (!matchId) continue;
      const existing = await repo.getMatchById(matchId);
      if (!existing || existing.isBye || existing.status !== 'scheduled') continue;

      let nextTime = existing.scheduledTime;
      if (rawItem.scheduledTime !== undefined) {
        if (rawItem.scheduledTime === null || String(rawItem.scheduledTime).trim() === '') {
          nextTime = null;
        } else {
          const parsed = parseTimeToMinutes(String(rawItem.scheduledTime));
          if (parsed === null) {
            return res.status(400).json({ error: 'Format jam pertandingan tidak valid. Gunakan HH:MM.' });
          }
          nextTime = normalizeTimeString(String(rawItem.scheduledTime));
        }
      }

      const nextCourt =
        rawItem.courtNumber !== undefined
          ? Math.min(maxCourts, Math.max(1, Math.round(Number(rawItem.courtNumber) || 1)))
          : existing.courtNumber ?? 1;

      const nextOrder =
        rawItem.courtOrder !== undefined
          ? rawItem.courtOrder === null
            ? null
            : Math.max(1, Math.round(Number(rawItem.courtOrder) || 1))
          : existing.courtOrder ?? null;

      await repo.upsertMatch({
        ...existing,
        courtNumber: nextCourt,
        courtOrder: nextOrder,
        scheduledTime: nextTime,
      });
      updatedCount += 1;
    }

    await repo.addAuditLog({
      id: `log_${crypto.randomUUID().slice(0, 8)}`,
      action: 'UPDATE_MANUAL_ORDER_OF_PLAY',
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      categoryId: null,
      details:
        typeof body.summary === 'string' && body.summary.trim()
          ? body.summary.trim()
          : `Pengaturan Order of Play manual diperbarui (${updatedCount} laga)`,
      createdAt: new Date().toISOString(),
    });

    await broadcastFullState();
    res.json({ ok: true, updatedCount });
  });

  app.post('/api/matches/:id/claim', requireRole('admin', 'referee'), async (req: AuthedRequest, res) => {
    const m = await repo.getMatchById(req.params.id);
    if (!m) return res.status(404).json({ error: 'Pertandingan tidak ditemukan.' });
    const force = Boolean(req.body?.force) && req.user!.role === 'admin';
    if (m.lockedByUserId && m.lockedByUserId !== req.user!.userId && !force) {
      return res.status(409).json({
        error: `Pertandingan sedang dipegang oleh wasit ${m.lockedByName ?? 'lain'}.`,
        lockedByName: m.lockedByName,
      });
    }
    m.lockedByUserId = req.user!.userId;
    m.lockedByName = req.user!.name;
    m.lockedAt = new Date().toISOString();
    if (m.status === 'scheduled') m.status = 'live';
    await repo.upsertMatch(m);
    io.emit('match:updated', m);
    res.json({ match: m });
  });

  app.post('/api/matches/:id/release', requireRole('admin', 'referee'), async (req: AuthedRequest, res) => {
    const m = await repo.getMatchById(req.params.id);
    if (!m) return res.status(404).json({ error: 'Pertandingan tidak ditemukan.' });
    if (m.lockedByUserId && m.lockedByUserId !== req.user!.userId && req.user!.role !== 'admin') {
      return res.status(403).json({ error: 'Hanya wasit pemegang atau admin yang dapat melepas kunci.' });
    }
    m.lockedByUserId = null;
    m.lockedByName = null;
    m.lockedAt = null;
    await repo.upsertMatch(m);
    io.emit('match:updated', m);
    res.json({ match: m });
  });

  async function assertScoringAccess(match: Match, user: SessionPayload): Promise<string | null> {
    if (match.status === 'finished') {
      return 'Pertandingan sudah ditutup. Gunakan fitur Koreksi Skor Admin.';
    }
    if (match.assignedRefereeId && user.role === 'referee' && match.assignedRefereeId !== user.userId) {
      return 'Pertandingan ini ditugaskan ke wasit lain.';
    }
    if (match.lockedByUserId && match.lockedByUserId !== user.userId) {
      return `Terkunci oleh perangkat ${match.lockedByName ?? 'wasit lain'}. Satu pertandingan hanya satu perangkat.`;
    }
    return null;
  }

  app.post('/api/matches/:id/first-server', requireRole('admin', 'referee'), async (req: AuthedRequest, res) => {
    const m = await repo.getMatchById(req.params.id);
    if (!m) return res.status(404).json({ error: 'Pertandingan tidak ditemukan.' });
    const deny = await assertScoringAccess(m, req.user!);
    if (deny) return res.status(409).json({ error: deny });

    const firstServer: 'A' | 'B' = req.body?.firstServer === 'B' ? 'B' : 'A';
    const cat = await repo.getCategoryById(m.categoryId);
    if (!cat) return res.status(404).json({ error: 'Kategori tidak ditemukan.' });

    const rules = getEffectiveMatchRules(cat, m);
    m.scoreState = setFirstServer(m.scoreState, firstServer, rules);
    await repo.upsertMatch(m);
    io.emit('match:updated', m);
    res.json({ match: m });
  });

  app.post('/api/matches/:id/point', requireRole('admin', 'referee'), async (req: AuthedRequest, res) => {
    const m = await repo.getMatchById(req.params.id);
    if (!m) return res.status(404).json({ error: 'Pertandingan tidak ditemukan.' });
    const deny = await assertScoringAccess(m, req.user!);
    if (deny) return res.status(409).json({ error: deny });

    const team: 'A' | 'B' = req.body?.team === 'B' ? 'B' : 'A';
    const eventId = typeof req.body?.eventId === 'string' ? req.body.eventId : undefined;
    const cat = await repo.getCategoryById(m.categoryId);
    if (!cat) return res.status(404).json({ error: 'Kategori tidak ditemukan.' });

    const rules = getEffectiveMatchRules(cat, m);
    if (!m.lockedByUserId) {
      m.lockedByUserId = req.user!.userId;
      m.lockedByName = req.user!.name;
      m.lockedAt = new Date().toISOString();
    }
    m.status = 'live';
    m.scoreState = scorePoint(m.scoreState, team, rules, eventId);
    await repo.upsertMatch(m);
    io.emit('match:updated', m);
    res.json({ match: m });
  });

  app.post('/api/matches/:id/sync-points', requireRole('admin', 'referee'), async (req: AuthedRequest, res) => {
    const m = await repo.getMatchById(req.params.id);
    if (!m) return res.status(404).json({ error: 'Pertandingan tidak ditemukan.' });
    const deny = await assertScoringAccess(m, req.user!);
    if (deny) return res.status(409).json({ error: deny });

    const cat = await repo.getCategoryById(m.categoryId);
    if (!cat) return res.status(404).json({ error: 'Kategori tidak ditemukan.' });
    const rules = getEffectiveMatchRules(cat, m);

    const events = Array.isArray(req.body?.events) ? (req.body.events as PointEvent[]) : [];
    let state = m.scoreState;
    for (const evt of events) {
      if (evt && (evt.team === 'A' || evt.team === 'B') && evt.id) {
        state = scorePoint(state, evt.team, rules, evt.id);
      }
    }
    if (req.body?.firstServer === 'A' || req.body?.firstServer === 'B') {
      state = setFirstServer(state, req.body.firstServer, rules);
    }
    m.status = 'live';
    m.scoreState = state;
    await repo.upsertMatch(m);
    io.emit('match:updated', m);
    res.json({ match: m });
  });

  app.post('/api/matches/:id/undo', requireRole('admin', 'referee'), async (req: AuthedRequest, res) => {
    const m = await repo.getMatchById(req.params.id);
    if (!m) return res.status(404).json({ error: 'Pertandingan tidak ditemukan.' });
    const deny = await assertScoringAccess(m, req.user!);
    if (deny) return res.status(409).json({ error: deny });

    const cat = await repo.getCategoryById(m.categoryId);
    if (!cat) return res.status(404).json({ error: 'Kategori tidak ditemukan.' });
    const rules = getEffectiveMatchRules(cat, m);
    m.scoreState = undoLastPoint(m.scoreState, rules);
    await repo.upsertMatch(m);
    io.emit('match:updated', m);
    res.json({ match: m });
  });

  app.post('/api/matches/:id/walkover', requireRole('admin', 'referee'), async (req: AuthedRequest, res) => {
    const m = await repo.getMatchById(req.params.id);
    if (!m) return res.status(404).json({ error: 'Pertandingan tidak ditemukan.' });
    const deny = await assertScoringAccess(m, req.user!);
    if (deny) return res.status(409).json({ error: deny });

    const cat = await repo.getCategoryById(m.categoryId);
    if (!cat) return res.status(404).json({ error: 'Kategori tidak ditemukan.' });
    const rules = getEffectiveMatchRules(cat, m);
    const winner: 'A' | 'B' = req.body?.winner === 'B' ? 'B' : 'A';
    m.scoreState = applyWalkover(winner, rules);
    m.status = 'finished';
    m.winnerId = winner === 'A' ? m.teamAId : m.teamBId;
    m.lockedByUserId = null;
    m.lockedByName = null;
    m.lockedAt = null;
    await repo.upsertMatch(m);
    await advanceKnockoutMatch(m);
    await repo.addAuditLog({
      id: `log_${crypto.randomUUID().slice(0, 8)}`,
      action: 'MATCH_WALKOVER',
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      categoryId: m.categoryId,
      reason: req.body?.reason ?? 'Walkover (W.O.)',
      details: `${m.teamALabel ?? 'Tim A'} vs ${m.teamBLabel ?? 'Tim B'} — Pemenang Tim ${winner}`,
      createdAt: new Date().toISOString(),
    });
    await broadcastFullState();
    res.json({ match: m });
  });

  app.post('/api/matches/:id/finish', requireRole('admin', 'referee'), async (req: AuthedRequest, res) => {
    const m = await repo.getMatchById(req.params.id);
    if (!m) return res.status(404).json({ error: 'Pertandingan tidak ditemukan.' });
    const deny = await assertScoringAccess(m, req.user!);
    if (deny) return res.status(409).json({ error: deny });

    if (!m.scoreState.isFinished && !req.body?.forceFinish) {
      return res.status(400).json({ error: 'Skor pertandingan belum selesai sesuai aturan set.' });
    }
    const winnerSide =
      m.scoreState.winner ??
      (m.scoreState.gameA >= m.scoreState.gameB ? 'A' : 'B');
    const shouldCommitCurrentSet =
      !m.scoreState.isFinished &&
      (m.scoreState.sets.length === 0 || m.scoreState.gameA > 0 || m.scoreState.gameB > 0);
    const finalizedSets = shouldCommitCurrentSet
      ? [...m.scoreState.sets, { a: m.scoreState.gameA, b: m.scoreState.gameB }]
      : m.scoreState.sets;
    m.status = 'finished';
    m.scoreState = {
      ...m.scoreState,
      sets: finalizedSets,
      gameA: shouldCommitCurrentSet ? 0 : m.scoreState.gameA,
      gameB: shouldCommitCurrentSet ? 0 : m.scoreState.gameB,
      isFinished: true,
      winner: winnerSide,
    };
    m.winnerId = winnerSide === 'A' ? m.teamAId : m.teamBId;
    m.lockedByUserId = null;
    m.lockedByName = null;
    m.lockedAt = null;
    await repo.upsertMatch(m);
    await advanceKnockoutMatch(m);
    await repo.addAuditLog({
      id: `log_${crypto.randomUUID().slice(0, 8)}`,
      action: 'FINISH_MATCH',
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      categoryId: m.categoryId,
      details: `${m.teamALabel ?? 'Tim A'} vs ${m.teamBLabel ?? 'Tim B'} selesai`,
      createdAt: new Date().toISOString(),
    });
    await broadcastFullState();
    res.json({ match: m });
  });

  app.post('/api/matches/:id/reset', requireRole('admin'), async (req: AuthedRequest, res) => {
    const m = await repo.getMatchById(req.params.id);
    if (!m) return res.status(404).json({ error: 'Pertandingan tidak ditemukan.' });
    if (m.isBye) {
      return res.status(400).json({ error: 'Slot BYE tidak dapat diulang.' });
    }
    const reason =
      String(req.body?.reason ?? '').trim() || 'Pertandingan diulang dari skor 0-0 oleh admin';

    const resetMatch = applyMatchReset(m);
    await repo.upsertMatch(resetMatch);

    let clearedKnockoutCount = 0;
    if (m.stage === 'knockout') {
      const catMatches = await repo.getMatches(m.categoryId);
      const updatedList = catMatches.map((item) => (item.id === resetMatch.id ? resetMatch : item));
      const { changedMatches } = clearKnockoutDependents(updatedList, resetMatch.id);
      clearedKnockoutCount = changedMatches.length;
      for (const dep of changedMatches) {
        await repo.upsertMatch(dep);
      }
    }

    await repo.addAuditLog({
      id: `log_${crypto.randomUUID().slice(0, 8)}`,
      action: 'ADMIN_RESET_MATCH',
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      categoryId: m.categoryId,
      reason,
      details: `Ulangi match ${m.teamALabel ?? 'Tim A'} vs ${m.teamBLabel ?? 'Tim B'} ke skor 0-0${clearedKnockoutCount > 0 ? ` (+ bersihkan ${clearedKnockoutCount} slot babak lanjutan)` : ''}`,
      createdAt: new Date().toISOString(),
    });
    await broadcastFullState();
    res.json({ match: resetMatch, clearedKnockoutCount });
  });

  app.post('/api/matches/:id/correct', requireRole('admin'), async (req: AuthedRequest, res) => {
    const m = await repo.getMatchById(req.params.id);
    if (!m) return res.status(404).json({ error: 'Pertandingan tidak ditemukan.' });
    if (m.isBye) {
      return res.status(400).json({ error: 'Slot BYE tidak dapat dikoreksi.' });
    }
    const reason = String(req.body?.reason ?? '').trim();
    if (!reason) {
      return res.status(400).json({ error: 'Alasan input/koreksi skor wajib diisi untuk audit log.' });
    }

    const cat = await repo.getCategoryById(m.categoryId);
    if (!cat) return res.status(404).json({ error: 'Kategori tidak ditemukan.' });
    const rules = getEffectiveMatchRules(cat, m);
    const prevWinnerId = m.winnerId;

    const isWoMode =
      req.body?.isWalkover === true &&
      (req.body?.walkoverWinner === 'A' || req.body?.walkoverWinner === 'B');

    let summaryLabel = '';
    if (isWoMode) {
      const woWinner: 'A' | 'B' = req.body.walkoverWinner === 'B' ? 'B' : 'A';
      m.status = 'finished';
      m.scoreState = applyWalkover(woWinner, rules);
      m.winnerId = woWinner === 'A' ? m.teamAId : m.teamBId;
      summaryLabel = `W.O. Pemenang Tim ${woWinner}`;
    } else {
      const rawSets = Array.isArray(req.body?.sets) ? req.body.sets : null;
      if (!rawSets || rawSets.length === 0 || rawSets.length > 3) {
        return res.status(400).json({ error: 'Skor set tidak valid (1 sampai 3 set).' });
      }

      const parsedSets: Array<{ a: number; b: number; tiebreak?: { a: number; b: number } }> = [];
      for (let i = 0; i < rawSets.length; i++) {
        const s = rawSets[i];
        const a = Number(s?.a);
        const b = Number(s?.b);
        if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0 || a > 21 || b > 21) {
          return res.status(400).json({ error: `Skor Set ${i + 1} harus berupa bilangan bulat 0-21.` });
        }
        if (a === b) {
          return res.status(400).json({ error: `Skor Set ${i + 1} tidak boleh seri (${a}-${b}).` });
        }
        let tiebreak: { a: number; b: number } | undefined;
        if (s?.tiebreak && s.tiebreak.a !== '' && s.tiebreak.b !== '' && s.tiebreak.a !== undefined && s.tiebreak.b !== undefined) {
          const ta = Number(s.tiebreak.a);
          const tb = Number(s.tiebreak.b);
          if (!Number.isInteger(ta) || !Number.isInteger(tb) || ta < 0 || tb < 0 || ta > 30 || tb > 30) {
            return res.status(400).json({ error: `Skor Tie-Break Set ${i + 1} tidak valid.` });
          }
          tiebreak = { a: ta, b: tb };
        }
        parsedSets.push(tiebreak ? { a, b, tiebreak } : { a, b });
      }

      const setsWonA = parsedSets.filter((s) => s.a > s.b).length;
      const setsWonB = parsedSets.filter((s) => s.b > s.a).length;
      if (setsWonA === setsWonB) {
        return res.status(400).json({ error: 'Jumlah set menang Tim A dan Tim B seri. Tambahkan atau perbaiki skor set penentu.' });
      }
      const winnerSide: 'A' | 'B' = setsWonA > setsWonB ? 'A' : 'B';

      m.status = 'finished';
      m.scoreState = {
        ...createInitialScoreState('A'),
        sets: parsedSets,
        winner: winnerSide,
        isFinished: true,
        isWalkover: Boolean(req.body?.isWalkover),
      };
      m.winnerId = winnerSide === 'A' ? m.teamAId : m.teamBId;
      summaryLabel = parsedSets
        .map((s) => (s.tiebreak ? `${s.a}-${s.b}(${s.tiebreak.a}-${s.tiebreak.b})` : `${s.a}-${s.b}`))
        .join(', ');
    }

    m.lockedByUserId = null;
    m.lockedByName = null;
    m.lockedAt = null;
    await repo.upsertMatch(m);

    if (m.stage === 'knockout' && prevWinnerId && prevWinnerId !== m.winnerId) {
      const catMatches = await repo.getMatches(m.categoryId);
      const updatedList = catMatches.map((item) => (item.id === m.id ? m : item));
      const { changedMatches } = clearKnockoutDependents(updatedList, m.id);
      for (const dep of changedMatches) {
        await repo.upsertMatch(dep);
      }
    }

    await advanceKnockoutMatch(m);
    await repo.addAuditLog({
      id: `log_${crypto.randomUUID().slice(0, 8)}`,
      action: 'ADMIN_SCORE_CORRECTION',
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      categoryId: m.categoryId,
      reason,
      details: `Input/koreksi skor ${m.teamALabel ?? 'Tim A'} vs ${m.teamBLabel ?? 'Tim B'}: ${summaryLabel}`,
      createdAt: new Date().toISOString(),
    });
    await broadcastFullState();
    res.json({ match: m });
  });

  // ---- Admin User / Referee Account Management ----
  app.get('/api/users', requireRole('admin'), async (_req, res) => {
    const users = await repo.getUsers();
    res.json({ users });
  });

  app.post('/api/users', requireRole('admin'), async (req: AuthedRequest, res) => {
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const name = String(req.body?.name ?? '').trim();
    const password = String(req.body?.password ?? '');
    const role: UserRole = req.body?.role === 'admin' ? 'admin' : 'referee';
    if (!email || !email.includes('@') || !name || password.length < 6) {
      return res.status(400).json({ error: 'Nama, email valid, dan password minimal 6 karakter wajib diisi.' });
    }
    const existing = await repo.getUserByEmail(email);
    if (existing) {
      return res.status(409).json({ error: 'Email sudah terdaftar.' });
    }
    const passwordHash = await bcrypt.hash(password, 10);
    const created = await repo.createUser({
      id: `usr_${crypto.randomUUID().slice(0, 8)}`,
      email,
      name,
      passwordHash,
      role,
      createdAt: new Date().toISOString(),
    });
    await repo.addAuditLog({
      id: `log_${crypto.randomUUID().slice(0, 8)}`,
      action: 'CREATE_USER',
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      details: `Akun ${role} dibuat: ${created.email} (${created.name})`,
      createdAt: new Date().toISOString(),
    });
    res.json({ user: created });
  });

  app.delete('/api/users/:id', requireRole('admin'), async (req: AuthedRequest, res) => {
    if (req.params.id === req.user!.userId) {
      return res.status(400).json({ error: 'Tidak dapat menghapus akun sendiri.' });
    }
    await repo.deleteUser(req.params.id);
    res.json({ ok: true });
  });

  // ---- Socket.IO Real-time Auth & Events ----
  io.use((socket, next) => {
    const cookies = parseCookiesHeader(socket.handshake.headers.cookie);
    const user = verifySession(cookies[SESSION_COOKIE_NAME]);
    socket.data.user = user;
    next();
  });

  io.on('connection', async (socket) => {
    const snap = await repo.getStateSnapshot();
    socket.emit('state:sync', snap);

    socket.on('match:point', async (payload: { matchId: string; team: 'A' | 'B'; eventId?: string }, ack) => {
      const user = socket.data.user as SessionPayload | null;
      if (!user || !['admin', 'referee'].includes(user.role)) {
        if (typeof ack === 'function') ack({ error: 'Unauthorized' });
        return;
      }
      const m = await repo.getMatchById(payload?.matchId);
      if (!m) {
        if (typeof ack === 'function') ack({ error: 'Match not found' });
        return;
      }
      const deny = await assertScoringAccess(m, user);
      if (deny) {
        if (typeof ack === 'function') ack({ error: deny });
        return;
      }
      const cat = await repo.getCategoryById(m.categoryId);
      if (!cat) return;
      const rules = getEffectiveMatchRules(cat, m);
      if (!m.lockedByUserId) {
        m.lockedByUserId = user.userId;
        m.lockedByName = user.name;
        m.lockedAt = new Date().toISOString();
      }
      m.status = 'live';
      m.scoreState = scorePoint(m.scoreState, payload.team === 'B' ? 'B' : 'A', rules, payload.eventId);
      await repo.upsertMatch(m);
      io.emit('match:updated', m);
      if (typeof ack === 'function') ack({ match: m });
    });
  });

  // ---- Frontend Vite Middleware (Dev) or Static Assets (Prod) ----
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const clientDist = path.resolve(process.cwd(), 'dist', 'client');
    app.use(express.static(clientDist));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`[server] Padel Open 2027 Bani Sarbini Cup running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
