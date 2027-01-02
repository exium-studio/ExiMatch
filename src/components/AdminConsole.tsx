import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ClipboardPaste,
  Edit3,
  ImagePlus,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Sliders,
  Trash2,
  UserPlus,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { computeGroupKnockoutQualifiers } from '../lib/bracket';
import {
  formatScoringSummary,
  getCompletedSetSummary,
  getEffectiveMatchRules,
  normalizeScoringRules,
} from '../lib/padelScoring';
import {
  getSponsorLogoZoomClass,
  normalizeSponsorLogoZoom,
} from '../lib/sponsorZoom';
import type {
  AuditLog,
  Category,
  CategoryFormat,
  CategoryTier,
  DeuceMode,
  Match,
  MatchSetFormat,
  ScoringRules,
  Team,
  TieBreakCriterion,
  Tournament,
  UserPublic,
} from '../lib/types';
import { apiRequest } from '../utils/api';

interface AdminConsoleProps {
  tournament: Tournament;
  categories: Category[];
  teams: Team[];
  matches: Match[];
  auditLogs: AuditLog[];
  onStateRefresh: () => void;
}

type AdminSection = 'tournament' | 'categories' | 'teams' | 'matches' | 'users_logs';

const TIEBREAK_LABELS: Record<TieBreakCriterion, string> = {
  points: 'Poin Klasemen (Menang = 1)',
  game_diff: 'Selisih Game (GM - GK)',
  games_for: 'Jumlah Game Menang (GM)',
  head_to_head: 'Head-to-Head / Mini-Klasemen',
  admin_draw: 'Undian Panitia',
};

export const AdminConsole: React.FC<AdminConsoleProps> = ({
  tournament,
  categories,
  teams,
  matches,
  auditLogs,
  onStateRefresh,
}) => {
  const [section, setSection] = useState<AdminSection>('categories');
  const [selectedCatId, setSelectedCatId] = useState<string>(categories[0]?.id ?? '');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Tournament form
  const [tName, setTName] = useState(tournament.name);
  const [tDate, setTDate] = useState(tournament.dateLabel);
  const [tVenue, setTVenue] = useState(tournament.venue);
  const [tCourts, setTCourts] = useState(tournament.courtCount);
  const [newSponsorName, setNewSponsorName] = useState('');
  const [newSponsorSub, setNewSponsorSub] = useState('');
  const [newSponsorLogo, setNewSponsorLogo] = useState('');
  const [newSponsorLogoZoom, setNewSponsorLogoZoom] = useState(1);
  const [sponsorZoomDrafts, setSponsorZoomDrafts] = useState<Record<string, number>>({});

  // Category editor
  const activeCat = categories.find((c) => c.id === selectedCatId) ?? categories[0];
  const [newCatName, setNewCatName] = useState('');
  const [newCatTier, setNewCatTier] = useState<CategoryTier>('open');
  const [catConfirmPayload, setCatConfirmPayload] = useState<Record<string, unknown> | null>(null);

  // Team add + bulk paste
  const [teamName, setTeamName] = useState('');
  const [player1, setPlayer1] = useState('');
  const [player2, setPlayer2] = useState('');
  const [seed, setSeed] = useState('');
  const [bulkText, setBulkText] = useState('');

  // Users
  const [users, setUsers] = useState<UserPublic[]>([]);
  const [userName, setUserName] = useState('');
  const [userEmail, setUserEmail] = useState('');
  const [userPassword, setUserPassword] = useState('');
  const [userRole, setUserRole] = useState<'referee' | 'admin'>('referee');

  // Match filter & search
  const [matchSearch, setMatchSearch] = useState('');
  const [matchStatusFilter, setMatchStatusFilter] = useState<'all' | 'scheduled' | 'live' | 'finished'>('all');
  const [matchStageFilter, setMatchStageFilter] = useState<'all' | 'group' | 'knockout'>('all');

  // Score input / correction modal
  const [correctMatch, setCorrectMatch] = useState<Match | null>(null);
  const [correctMode, setCorrectMode] = useState<'sets' | 'wo'>('sets');
  const [correctWoWinner, setCorrectWoWinner] = useState<'A' | 'B'>('A');
  const [correctSets, setCorrectSets] = useState<Array<{ a: string; b: string; tbA: string; tbB: string }>>([
    { a: '6', b: '4', tbA: '', tbB: '' },
  ]);
  const [correctReason, setCorrectReason] = useState('');

  // Repeat / reset individual match modal
  const [resetMatchTarget, setResetMatchTarget] = useState<Match | null>(null);
  const [resetMatchReason, setResetMatchReason] = useState('');
  const [resetMatchBusy, setResetMatchBusy] = useState(false);

  // Knockout bracket generate / regenerate confirmation modal
  const [koConfirmOpen, setKoConfirmOpen] = useState(false);
  const [koRegenReason, setKoRegenReason] = useState('');
  const [koBusy, setKoBusy] = useState(false);

  // Per-match scoring override modal
  const [ruleMatch, setRuleMatch] = useState<Match | null>(null);
  const [ruleUseCustom, setRuleUseCustom] = useState(false);
  const [ruleDraft, setRuleDraft] = useState<ScoringRules>(normalizeScoringRules());

  // Tournament reset confirmation modal
  const [resetConfirmMode, setResetConfirmMode] = useState<'full' | 'keep_teams_and_rules' | null>(null);
  const [resetReason, setResetReason] = useState('');
  const [resetBusy, setResetBusy] = useState(false);

  useEffect(() => {
    setTName(tournament.name);
    setTDate(tournament.dateLabel);
    setTVenue(tournament.venue);
    setTCourts(tournament.courtCount);
  }, [tournament]);

  useEffect(() => {
    if (section === 'users_logs' || section === 'matches') {
      apiRequest<{ users: UserPublic[] }>('/api/users')
        .then((res) => setUsers(res.users))
        .catch(() => {});
    }
  }, [section]);

  const teamMap = useMemo(() => {
    const m = new Map<string, Team>();
    for (const t of teams) m.set(t.id, t);
    return m;
  }, [teams]);

  const notify = (msg: string) => {
    setErrorMsg(null);
    setStatusMsg(msg);
  };

  async function saveTournament(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    try {
      await apiRequest('/api/tournament', {
        method: 'PUT',
        body: JSON.stringify({
          name: tName,
          dateLabel: tDate,
          venue: tVenue,
          courtCount: Number(tCourts),
        }),
      });
      notify('Data turnamen diperbarui.');
      onStateRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan turnamen.');
    }
  }

  function compressSponsorLogo(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Format gambar tidak didukung.'));
        img.onload = () => {
          const maxW = 420;
          const maxH = 220;
          const scale = Math.min(1, maxW / img.width, maxH / img.height);
          const w = Math.max(1, Math.round(img.width * scale));
          const h = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(String(reader.result || ''));
            return;
          }
          ctx.drawImage(img, 0, 0, w, h);
          const png = canvas.toDataURL('image/png');
          if (png.length <= 160000) {
            resolve(png);
          } else {
            resolve(canvas.toDataURL('image/webp', 0.86));
          }
        };
        img.src = String(reader.result || '');
      };
      reader.readAsDataURL(file);
    });
  }

  async function handleNewSponsorLogoFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const compressed = await compressSponsorLogo(file);
      setNewSponsorLogo(compressed);
      setNewSponsorLogoZoom(1);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memproses foto logo.');
    }
  }

  async function addSponsor(e: React.FormEvent) {
    e.preventDefault();
    if (!newSponsorName.trim()) return;
    const nextZoom = normalizeSponsorLogoZoom(newSponsorLogoZoom);
    const nextSponsors = [
      ...(tournament.sponsors ?? []),
      {
        id: `sp_${Date.now()}`,
        name: newSponsorName.trim(),
        subtitle: newSponsorSub.trim() || undefined,
        logoUrl: newSponsorLogo.trim() || undefined,
        logoZoom: newSponsorLogo.trim() && nextZoom > 1 ? nextZoom : undefined,
      },
    ];
    try {
      await apiRequest('/api/tournament', {
        method: 'PUT',
        body: JSON.stringify({ sponsors: nextSponsors }),
      });
      setNewSponsorName('');
      setNewSponsorSub('');
      setNewSponsorLogo('');
      setNewSponsorLogoZoom(1);
      notify('Sponsor ditambahkan.');
      onStateRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menambah sponsor.');
    }
  }

  async function updateSponsorLogo(id: string, fileOrClear: File | null) {
    setErrorMsg(null);
    try {
      let logoUrl: string | undefined;
      if (fileOrClear) {
        logoUrl = await compressSponsorLogo(fileOrClear);
      }
      const nextSponsors = (tournament.sponsors ?? []).map((s) =>
        s.id === id ? { ...s, logoUrl, logoZoom: logoUrl ? 1 : undefined } : s
      );
      setSponsorZoomDrafts((prev) => {
        const copy = { ...prev };
        delete copy[id];
        return copy;
      });
      await apiRequest('/api/tournament', {
        method: 'PUT',
        body: JSON.stringify({ sponsors: nextSponsors }),
      });
      notify(fileOrClear ? 'Logo sponsor diperbarui.' : 'Logo sponsor dihapus; nama teks ditampilkan.');
      onStateRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memperbarui logo sponsor.');
    }
  }

  async function updateSponsorLogoZoom(id: string, zoomValue: number) {
    const normalized = normalizeSponsorLogoZoom(zoomValue);
    setSponsorZoomDrafts((prev) => ({ ...prev, [id]: normalized }));
    setErrorMsg(null);
    try {
      const nextSponsors = (tournament.sponsors ?? []).map((s) =>
        s.id === id ? { ...s, logoZoom: normalized > 1 ? normalized : undefined } : s
      );
      await apiRequest('/api/tournament', {
        method: 'PUT',
        body: JSON.stringify({ sponsors: nextSponsors }),
      });
      notify(`Zoom logo diperbarui (${normalized}x).`);
      onStateRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan zoom logo sponsor.');
    }
  }

  async function removeSponsor(id: string) {
    const nextSponsors = (tournament.sponsors ?? []).filter((s) => s.id !== id);
    await apiRequest('/api/tournament', {
      method: 'PUT',
      body: JSON.stringify({ sponsors: nextSponsors }),
    });
    onStateRefresh();
  }

  async function createCategory(e: React.FormEvent) {
    e.preventDefault();
    if (!newCatName.trim()) return;
    try {
      const res = await apiRequest<{ category: Category }>('/api/categories', {
        method: 'POST',
        body: JSON.stringify({ name: newCatName.trim(), tier: newCatTier }),
      });
      setNewCatName('');
      setSelectedCatId(res.category.id);
      notify(`Kategori ${res.category.name} dibuat.`);
      onStateRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuat kategori.');
    }
  }

  async function updateActiveCategory(patch: Partial<Category>, confirmImpact = false) {
    if (!activeCat) return;
    setErrorMsg(null);
    const payload = { ...patch, confirmImpact };
    try {
      await apiRequest(`/api/categories/${activeCat.id}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      setCatConfirmPayload(null);
      notify(`Pengaturan ${activeCat.name} disimpan.`);
      onStateRefresh();
    } catch (err) {
      const data = (err as { data?: Record<string, unknown> })?.data;
      if (data?.requiresConfirmation) {
        setCatConfirmPayload(payload);
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Gagal mengubah kategori.');
      }
    }
  }

  async function moveTiebreak(idx: number, dir: -1 | 1) {
    if (!activeCat) return;
    const target = idx + dir;
    if (target < 0 || target >= activeCat.tieBreakOrder.length) return;
    const copy = [...activeCat.tieBreakOrder];
    [copy[idx], copy[target]] = [copy[target], copy[idx]];
    await updateActiveCategory({ tieBreakOrder: copy });
  }

  async function addTeam(e: React.FormEvent) {
    e.preventDefault();
    if (!activeCat) return;
    try {
      await apiRequest('/api/teams', {
        method: 'POST',
        body: JSON.stringify({
          categoryId: activeCat.id,
          name: teamName,
          player1,
          player2,
          seed: seed ? Number(seed) : null,
        }),
      });
      setTeamName('');
      setPlayer1('');
      setPlayer2('');
      setSeed('');
      notify('Peserta ditambahkan.');
      onStateRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menambah peserta.');
    }
  }

  async function importBulkTeams(e: React.FormEvent) {
    e.preventDefault();
    if (!activeCat || !bulkText.trim()) return;
    try {
      const res = await apiRequest<{ created: Team[] }>('/api/teams/bulk', {
        method: 'POST',
        body: JSON.stringify({ categoryId: activeCat.id, rawText: bulkText }),
      });
      setBulkText('');
      notify(`${res.created.length} peserta berhasil diimpor.`);
      onStateRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengimpor daftar peserta.');
    }
  }

  async function deleteTeam(id: string) {
    await apiRequest(`/api/teams/${id}`, { method: 'DELETE' });
    onStateRefresh();
  }

  async function generateMatches(stage: 'group' | 'knockout', confirmRegenerate = false, reason = '') {
    if (!activeCat) return;
    setErrorMsg(null);
    if (stage === 'knockout') setKoBusy(true);
    try {
      await apiRequest(`/api/categories/${activeCat.id}/matches/generate`, {
        method: 'POST',
        body: JSON.stringify({ stage, confirmRegenerate, reason }),
      });
      setKoConfirmOpen(false);
      setKoRegenReason('');
      notify(
        stage === 'group'
          ? `Jadwal round-robin ${activeCat.name} berhasil dibuat.`
          : confirmRegenerate
            ? `Bagan knockout ${activeCat.name} berhasil digenerate ulang dari data terbaru.`
            : `Bagan knockout ${activeCat.name} berhasil dibuat.`
      );
      onStateRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuat jadwal.');
    } finally {
      setKoBusy(false);
    }
  }

  async function updateMatchAssignment(matchId: string, patch: { courtNumber?: number; scheduledTime?: string; assignedRefereeId?: string }) {
    try {
      await apiRequest(`/api/matches/${matchId}/assign`, {
        method: 'PUT',
        body: JSON.stringify(patch),
      });
      onStateRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memperbarui jadwal.');
    }
  }

  function openScoreModal(m: Match) {
    setErrorMsg(null);
    setCorrectMatch(m);
    if (m.scoreState.isWalkover && m.scoreState.winner) {
      setCorrectMode('wo');
      setCorrectWoWinner(m.scoreState.winner);
    } else {
      setCorrectMode('sets');
      setCorrectWoWinner('A');
    }
    if (m.scoreState.sets.length > 0) {
      setCorrectSets(
        m.scoreState.sets.map((s) => ({
          a: String(s.a),
          b: String(s.b),
          tbA: s.tiebreak ? String(s.tiebreak.a) : '',
          tbB: s.tiebreak ? String(s.tiebreak.b) : '',
        }))
      );
    } else if (m.status === 'live' && (m.scoreState.gameA > 0 || m.scoreState.gameB > 0)) {
      setCorrectSets([
        {
          a: String(m.scoreState.gameA),
          b: String(m.scoreState.gameB),
          tbA: '',
          tbB: '',
        },
      ]);
    } else {
      const targetG = getEffectiveMatchRules(activeCat, m).targetGames || 6;
      setCorrectSets([{ a: String(targetG), b: '0', tbA: '', tbB: '' }]);
    }
    setCorrectReason(
      m.status === 'finished'
        ? 'Koreksi kesalahan input skor'
        : 'Input skor pertandingan oleh admin'
    );
  }

  async function submitScoreCorrection(e: React.FormEvent) {
    e.preventDefault();
    if (!correctMatch) return;
    setErrorMsg(null);
    try {
      const payload =
        correctMode === 'wo'
          ? {
              isWalkover: true,
              walkoverWinner: correctWoWinner,
              reason: correctReason,
            }
          : {
              sets: correctSets.map((s) => ({
                a: Number(s.a),
                b: Number(s.b),
                ...(s.tbA.trim() !== '' && s.tbB.trim() !== ''
                  ? { tiebreak: { a: Number(s.tbA), b: Number(s.tbB) } }
                  : {}),
              })),
              reason: correctReason,
            };

      await apiRequest(`/api/matches/${correctMatch.id}/correct`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setCorrectMatch(null);
      setCorrectReason('');
      notify('Skor pertandingan disimpan dan klasemen/bagan otomatis diperbarui.');
      onStateRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan skor.');
    }
  }

  async function submitResetMatch(e: React.FormEvent) {
    e.preventDefault();
    if (!resetMatchTarget) return;
    setResetMatchBusy(true);
    setErrorMsg(null);
    try {
      const res = await apiRequest<{ match: Match; clearedKnockoutCount?: number }>(
        `/api/matches/${resetMatchTarget.id}/reset`,
        {
          method: 'POST',
          body: JSON.stringify({
            reason: resetMatchReason.trim() || 'Pertandingan diulang dari 0-0 oleh admin',
          }),
        }
      );
      setResetMatchTarget(null);
      setResetMatchReason('');
      notify(
        res.clearedKnockoutCount && res.clearedKnockoutCount > 0
          ? `Pertandingan diulang ke 0-0 dan ${res.clearedKnockoutCount} slot babak lanjutan dibersihkan.`
          : 'Pertandingan berhasil diulang kembali ke skor 0-0 (Terjadwal).'
      );
      onStateRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengulangi pertandingan.');
    } finally {
      setResetMatchBusy(false);
    }
  }

  function openMatchRuleModal(m: Match) {
    const eff = getEffectiveMatchRules(activeCat, m);
    setRuleMatch(m);
    setRuleUseCustom(Boolean(m.scoringOverride));
    setRuleDraft(eff);
  }

  async function saveMatchRuleOverride(e: React.FormEvent) {
    e.preventDefault();
    if (!ruleMatch) return;
    setErrorMsg(null);
    try {
      await apiRequest(`/api/matches/${ruleMatch.id}/assign`, {
        method: 'PUT',
        body: JSON.stringify({
          scoringOverride: ruleUseCustom ? normalizeScoringRules(ruleDraft) : null,
        }),
      });
      setRuleMatch(null);
      notify(
        ruleUseCustom
          ? 'Aturan skor khusus untuk pertandingan ini berhasil disimpan.'
          : 'Aturan skor pertandingan dikembalikan ke aturan babak/kategori.'
      );
      onStateRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan aturan skor match.');
    }
  }

  async function updateStageOverride(stageKey: string, nextRules: ScoringRules | null) {
    if (!activeCat) return;
    const nextOverrides = { ...(activeCat.roundScoringOverrides ?? {}) };
    if (nextRules === null) {
      delete nextOverrides[stageKey];
    } else {
      nextOverrides[stageKey] = normalizeScoringRules(nextRules);
    }
    await updateActiveCategory({ roundScoringOverrides: nextOverrides });
  }

  async function handleResetTournament(e: React.FormEvent) {
    e.preventDefault();
    if (!resetConfirmMode) return;
    setResetBusy(true);
    setErrorMsg(null);
    try {
      await apiRequest('/api/tournament/reset', {
        method: 'POST',
        body: JSON.stringify({
          mode: resetConfirmMode,
          reason: resetReason,
        }),
      });
      const mode = resetConfirmMode;
      setResetConfirmMode(null);
      setResetReason('');
      notify(
        mode === 'full'
          ? 'Semua data turnamen berhasil direset ke awal kosong.'
          : 'Jadwal & undian pool berhasil direset; peserta dan aturan game tetap tersimpan.'
      );
      onStateRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mereset data turnamen.');
    } finally {
      setResetBusy(false);
    }
  }

  async function createUser(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    try {
      const res = await apiRequest<{ user: UserPublic }>('/api/users', {
        method: 'POST',
        body: JSON.stringify({
          name: userName,
          email: userEmail,
          password: userPassword,
          role: userRole,
        }),
      });
      setUsers((prev) => [...prev, res.user]);
      setUserName('');
      setUserEmail('');
      setUserPassword('');
      notify(`Akun ${res.user.role} dibuat untuk ${res.user.email}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuat akun.');
    }
  }

  async function deleteUser(id: string) {
    try {
      await apiRequest(`/api/users/${id}`, { method: 'DELETE' });
      setUsers((prev) => prev.filter((u) => u.id !== id));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus akun.');
    }
  }

  const catTeams = activeCat ? teams.filter((t) => t.categoryId === activeCat.id) : [];
  const catMatches = activeCat ? matches.filter((m) => m.categoryId === activeCat.id && !m.isBye) : [];
  const existingKnockoutMatches = activeCat
    ? matches.filter((m) => m.categoryId === activeCat.id && m.stage === 'knockout')
    : [];
  const playedKnockoutCount = existingKnockoutMatches.filter(
    (m) => !m.isBye && (m.status !== 'scheduled' || m.scoreState.sets.length > 0 || m.scoreState.pointLog.length > 0)
  ).length;
  const groupMatchesForCat = activeCat
    ? matches.filter((m) => m.categoryId === activeCat.id && m.stage === 'group')
    : [];

  const koPreview = useMemo(() => {
    if (!activeCat || activeCat.format !== 'group_knockout') return null;
    return computeGroupKnockoutQualifiers({
      category: activeCat,
      teams: catTeams,
      groupMatches: groupMatchesForCat,
    });
  }, [activeCat, catTeams, groupMatchesForCat]);

  const filteredCatMatches = useMemo(() => {
    const q = matchSearch.trim().toLowerCase();
    return catMatches.filter((m) => {
      if (matchStatusFilter !== 'all' && m.status !== matchStatusFilter) return false;
      if (matchStageFilter !== 'all' && m.stage !== matchStageFilter) return false;
      if (!q) return true;
      const tA = (m.teamAId ? teamMap.get(m.teamAId)?.name : undefined) ?? m.teamALabel ?? '';
      const tB = (m.teamBId ? teamMap.get(m.teamBId)?.name : undefined) ?? m.teamBLabel ?? '';
      const hay = `${tA} ${tB} ${m.roundLabel} lap ${m.courtNumber ?? ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [catMatches, matchSearch, matchStatusFilter, matchStageFilter, teamMap]);

  const referees = users.filter((u) => u.role === 'referee' || u.role === 'admin');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-3xl font-bold uppercase tracking-wide text-white">
            Panel Admin Panitia
          </h2>
          <p className="text-sm text-cyan-100/75">
            Setup turnamen, aturan skor, peserta, jadwal pertandingan, koreksi skor, dan akun wasit
          </p>
        </div>

        <button
          type="button"
          onClick={() => setSection('tournament')}
          className="min-h-[44px] px-4 rounded-xl bg-red-950/50 hover:bg-red-900/60 border border-red-400/35 text-red-200 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
        >
          <RotateCcw className="w-4 h-4" />
          <span>Reset Turnamen</span>
        </button>
      </div>

      {/* Sub-navigation */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {(
          [
            ['categories', 'Kategori & Aturan'],
            ['teams', 'Peserta'],
            ['matches', 'Jadwal & Koreksi'],
            ['tournament', 'Turnamen & Sponsor'],
            ['users_logs', 'Wasit & Log Audit'],
          ] as Array<[AdminSection, string]>
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSection(id)}
            className={`min-h-[44px] px-4 py-2 rounded-xl text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
              section === id
                ? 'bg-[#E0A92E] text-[#042836]'
                : 'bg-[#063A4E] text-cyan-100/85 border border-white/10'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {statusMsg && (
        <div className="rounded-xl bg-emerald-950/60 border border-emerald-400/40 px-4 py-3 text-sm text-emerald-200">
          {statusMsg}
        </div>
      )}
      {errorMsg && (
        <div role="alert" className="rounded-xl bg-red-950/60 border border-red-400/40 px-4 py-3 text-sm text-red-200">
          {errorMsg}
        </div>
      )}

      {/* SECTION: TOURNAMENT & SPONSORS */}
      {section === 'tournament' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form onSubmit={saveTournament} className="lg:col-span-6 poster-card rounded-2xl p-5 space-y-4">
            <h3 className="font-display text-2xl font-bold uppercase text-[#E0A92E]">
              Identitas Turnamen
            </h3>
            <div>
              <label htmlFor="t-name" className="block text-xs text-cyan-100/80 mb-1">Nama Turnamen</label>
              <input id="t-name" value={tName} onChange={(e) => setTName(e.target.value)} className="w-full min-h-[44px] rounded-xl bg-[#042430] border border-cyan-400/25 px-3 text-sm text-white" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="t-date" className="block text-xs text-cyan-100/80 mb-1">Tanggal</label>
                <input id="t-date" value={tDate} onChange={(e) => setTDate(e.target.value)} className="w-full min-h-[44px] rounded-xl bg-[#042430] border border-cyan-400/25 px-3 text-sm text-white" />
              </div>
              <div>
                <label htmlFor="t-courts" className="block text-xs text-cyan-100/80 mb-1">Jumlah Lapangan</label>
                <input id="t-courts" type="number" min={1} max={20} value={tCourts} onChange={(e) => setTCourts(Number(e.target.value))} className="w-full min-h-[44px] rounded-xl bg-[#042430] border border-cyan-400/25 px-3 text-sm text-white" />
              </div>
            </div>
            <div>
              <label htmlFor="t-venue" className="block text-xs text-cyan-100/80 mb-1">Venue</label>
              <input id="t-venue" value={tVenue} onChange={(e) => setTVenue(e.target.value)} className="w-full min-h-[44px] rounded-xl bg-[#042430] border border-cyan-400/25 px-3 text-sm text-white" />
            </div>
            <button type="submit" className="min-h-[48px] px-5 rounded-xl bg-[#E0A92E] text-[#042836] font-bold text-sm cursor-pointer">
              Simpan Identitas Turnamen
            </button>
          </form>

          <div className="lg:col-span-6 poster-card rounded-2xl p-5 space-y-4">
            <div>
              <h3 className="font-display text-2xl font-bold uppercase text-[#E0A92E]">
                Sponsor Turnamen
              </h3>
              <p className="text-xs text-cyan-100/70 mt-0.5">
                Jika foto logo diisi, beranda dan mode TV akan menampilkan logo sponsor. Jika kosong, nama sponsor teks yang ditampilkan.
              </p>
            </div>
            <form onSubmit={addSponsor} className="space-y-2.5">
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={newSponsorName}
                  onChange={(e) => setNewSponsorName(e.target.value)}
                  placeholder="Nama sponsor"
                  className="flex-1 min-h-[44px] rounded-xl bg-[#042430] border border-cyan-400/25 px-3 text-sm text-white"
                />
                <input
                  type="text"
                  value={newSponsorSub}
                  onChange={(e) => setNewSponsorSub(e.target.value)}
                  placeholder="Subjudul (opsional)"
                  className="flex-1 min-h-[44px] rounded-xl bg-[#042430] border border-cyan-400/25 px-3 text-sm text-white"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="min-h-[44px] px-3.5 rounded-xl bg-[#042430] border border-cyan-400/25 hover:border-[#6FF3F0] text-xs font-semibold text-cyan-100 inline-flex items-center gap-2 cursor-pointer">
                    <ImagePlus className="w-4 h-4 text-[#6FF3F0]" />
                    <span>{newSponsorLogo ? 'Ganti Foto Logo' : 'Upload Foto Logo (Opsional)'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleNewSponsorLogoFile}
                      className="sr-only"
                    />
                  </label>
                  {newSponsorLogo && (
                    <div className="flex flex-wrap items-center gap-2.5 rounded-xl bg-[#042430] border border-[#6FF3F0]/30 px-3 py-2">
                      <div className="w-20 h-10 rounded-lg bg-[#021923] border border-white/10 flex items-center justify-center overflow-hidden shrink-0">
                        <img
                          src={newSponsorLogo}
                          alt="Preview logo sponsor"
                          className={`max-h-9 max-w-full object-contain origin-center transition-transform ${getSponsorLogoZoomClass(newSponsorLogoZoom)}`}
                        />
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          aria-label="Perkecil zoom preview logo"
                          onClick={() => setNewSponsorLogoZoom((z) => normalizeSponsorLogoZoom(z - 0.25))}
                          className="w-7 h-7 rounded-md bg-white/5 hover:bg-white/15 flex items-center justify-center text-cyan-100 cursor-pointer"
                        >
                          <ZoomOut className="w-3.5 h-3.5" />
                        </button>
                        <input
                          type="range"
                          aria-label="Zoom level logo sponsor baru"
                          min={1}
                          max={3}
                          step={0.25}
                          value={newSponsorLogoZoom}
                          onChange={(e) => setNewSponsorLogoZoom(normalizeSponsorLogoZoom(Number(e.target.value)))}
                          className="w-24 accent-[#6FF3F0] cursor-pointer"
                        />
                        <button
                          type="button"
                          aria-label="Perbesar zoom preview logo"
                          onClick={() => setNewSponsorLogoZoom((z) => normalizeSponsorLogoZoom(z + 0.25))}
                          className="w-7 h-7 rounded-md bg-white/5 hover:bg-white/15 flex items-center justify-center text-cyan-100 cursor-pointer"
                        >
                          <ZoomIn className="w-3.5 h-3.5" />
                        </button>
                        <span className="text-[11px] font-bold text-[#6FF3F0] tabular-nums min-w-[34px] text-center">
                          {newSponsorLogoZoom}x
                        </span>
                      </div>
                      <button
                        type="button"
                        aria-label="Hapus preview foto logo"
                        onClick={() => {
                          setNewSponsorLogo('');
                          setNewSponsorLogoZoom(1);
                        }}
                        className="p-1 rounded text-red-300 hover:bg-red-950/40 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
                <button type="submit" className="min-h-[44px] px-5 rounded-xl bg-[#6FF3F0] text-[#042836] font-bold text-sm cursor-pointer">
                  Tambah Sponsor
                </button>
              </div>
            </form>
            <div className="divide-y divide-white/10">
              {(tournament.sponsors ?? []).map((sp) => {
                const activeZoom = sponsorZoomDrafts[sp.id] ?? normalizeSponsorLogoZoom(sp.logoZoom);
                return (
                <div key={sp.id} className="py-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      {sp.logoUrl ? (
                        <div className="w-16 h-10 rounded-lg bg-[#042430] border border-[#6FF3F0]/25 p-1 flex items-center justify-center overflow-hidden shrink-0">
                          <img
                            src={sp.logoUrl}
                            alt={sp.name}
                            className={`max-h-8 max-w-full object-contain origin-center transition-transform ${getSponsorLogoZoomClass(activeZoom)}`}
                          />
                        </div>
                      ) : (
                        <div className="w-16 h-10 rounded-lg bg-[#042430] border border-white/10 flex items-center justify-center text-[10px] text-cyan-100/50 shrink-0">
                          Teks
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="font-semibold text-sm text-white truncate">{sp.name}</div>
                        {sp.subtitle && <div className="text-xs text-cyan-100/65 truncate">{sp.subtitle}</div>}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <label
                        title={sp.logoUrl ? `Ganti logo ${sp.name}` : `Upload logo ${sp.name}`}
                        className="min-h-[38px] px-2.5 rounded-lg bg-[#042430] border border-cyan-400/20 hover:border-[#6FF3F0] text-xs font-medium text-cyan-100 inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <ImagePlus className="w-3.5 h-3.5 text-[#6FF3F0]" />
                        <span className="hidden sm:inline">{sp.logoUrl ? 'Ganti Logo' : 'Logo'}</span>
                        <input
                          type="file"
                          accept="image/*"
                          aria-label={`Upload logo ${sp.name}`}
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            e.target.value = '';
                            if (file) updateSponsorLogo(sp.id, file);
                          }}
                          className="sr-only"
                        />
                      </label>
                      {sp.logoUrl && (
                        <button
                          type="button"
                          aria-label={`Hapus logo ${sp.name}`}
                          title="Hapus foto logo (kembali ke teks)"
                          onClick={() => updateSponsorLogo(sp.id, null)}
                          className="min-h-[38px] px-2 rounded-lg bg-[#042430] border border-white/10 text-xs text-amber-200 hover:bg-amber-950/30 cursor-pointer"
                        >
                          Teks Saja
                        </button>
                      )}
                      <button
                        type="button"
                        aria-label={`Hapus sponsor ${sp.name}`}
                        onClick={() => removeSponsor(sp.id)}
                        className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-red-300 hover:bg-red-950/40 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  {sp.logoUrl && (
                    <div className="flex flex-wrap items-center gap-2 pl-0 sm:pl-[76px]">
                      <span className="text-[11px] font-medium text-cyan-100/70">Zoom Logo:</span>
                      <button
                        type="button"
                        aria-label={`Perkecil zoom logo ${sp.name}`}
                        onClick={() => updateSponsorLogoZoom(sp.id, activeZoom - 0.25)}
                        className="w-7 h-7 rounded-md bg-[#042430] border border-white/10 hover:border-[#6FF3F0]/50 flex items-center justify-center text-cyan-100 cursor-pointer"
                      >
                        <ZoomOut className="w-3.5 h-3.5" />
                      </button>
                      <input
                        type="range"
                        aria-label={`Zoom level logo ${sp.name}`}
                        min={1}
                        max={3}
                        step={0.25}
                        value={activeZoom}
                        onChange={(e) => {
                          const val = normalizeSponsorLogoZoom(Number(e.target.value));
                          setSponsorZoomDrafts((prev) => ({ ...prev, [sp.id]: val }));
                        }}
                        onPointerUp={(e) =>
                          updateSponsorLogoZoom(sp.id, Number((e.target as HTMLInputElement).value))
                        }
                        onKeyUp={(e) =>
                          updateSponsorLogoZoom(sp.id, Number((e.target as HTMLInputElement).value))
                        }
                        className="w-28 sm:w-36 accent-[#6FF3F0] cursor-pointer"
                      />
                      <button
                        type="button"
                        aria-label={`Perbesar zoom logo ${sp.name}`}
                        onClick={() => updateSponsorLogoZoom(sp.id, activeZoom + 0.25)}
                        className="w-7 h-7 rounded-md bg-[#042430] border border-white/10 hover:border-[#6FF3F0]/50 flex items-center justify-center text-cyan-100 cursor-pointer"
                      >
                        <ZoomIn className="w-3.5 h-3.5" />
                      </button>
                      <span className="text-[11px] font-bold text-[#6FF3F0] tabular-nums min-w-[34px]">
                        {activeZoom}x
                      </span>
                      {activeZoom > 1 && (
                        <button
                          type="button"
                          onClick={() => updateSponsorLogoZoom(sp.id, 1)}
                          className="text-[11px] text-cyan-100/65 hover:text-white underline cursor-pointer"
                        >
                          Reset
                        </button>
                      )}
                    </div>
                  )}
                </div>
                );
              })}
            </div>
          </div>

          {/* Two-Mode Tournament Reset Panel */}
          <div className="lg:col-span-12 poster-card rounded-2xl p-5 sm:p-6 border border-red-400/25 space-y-4">
            <div>
              <h3 className="font-display text-2xl font-bold uppercase text-red-300">
                Reset Data Turnamen
              </h3>
              <p className="text-sm text-cyan-100/75 mt-1">
                Pilih mode reset sesuai kebutuhan panitia sebelum memulai atau mengulang turnamen. Akun login panitia &amp; wasit tetap aman.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-xl bg-[#042430]/85 border border-[#E0A92E]/35 p-4 flex flex-col justify-between gap-4">
                <div className="space-y-1">
                  <div className="font-display text-lg font-bold uppercase text-[#E0A92E]">
                    Reset Kecuali Peserta &amp; Aturan
                  </div>
                  <p className="text-xs text-cyan-100/75">
                    Menghapus semua jadwal pertandingan, skor, dan hasil undian pool (pool dikosongkan), tetapi <strong>tetap mempertahankan seluruh daftar peserta, kategori, dan aturan game</strong>.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setResetReason('');
                    setResetConfirmMode('keep_teams_and_rules');
                  }}
                  className="min-h-[48px] px-4 rounded-xl bg-[#E0A92E] hover:bg-[#F3C44E] text-[#042836] font-bold text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Reset Kecuali Peserta &amp; Aturan</span>
                </button>
              </div>

              <div className="rounded-xl bg-red-950/35 border border-red-400/35 p-4 flex flex-col justify-between gap-4">
                <div className="space-y-1">
                  <div className="font-display text-lg font-bold uppercase text-red-300">
                    Reset Semua Data (Buat dari Awal)
                  </div>
                  <p className="text-xs text-cyan-100/75">
                    Menghapus <strong>seluruh peserta, jadwal, skor, undian, log audit, dan kategori kustom</strong> untuk memulai turnamen baru dari awal.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setResetReason('');
                    setResetConfirmMode('full');
                  }}
                  className="min-h-[48px] px-4 rounded-xl bg-red-500 hover:bg-red-400 text-white font-bold text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Reset Semua Data (Buat dari Awal)</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SECTION: CATEGORIES & RULES */}
      {section === 'categories' && (
        <div className="space-y-6">
          <div className="poster-card rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap gap-2">
              {categories.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelectedCatId(c.id)}
                  className={`min-h-[44px] px-4 rounded-xl text-sm font-semibold cursor-pointer ${
                    activeCat?.id === c.id
                      ? 'bg-[#6FF3F0] text-[#042836]'
                      : 'bg-[#042430] text-white border border-white/10'
                  }`}
                >
                  {c.name}
                </button>
              ))}
            </div>

            <form onSubmit={createCategory} className="flex flex-wrap gap-2">
              <input
                type="text"
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                placeholder="Kategori baru..."
                className="min-h-[44px] rounded-xl bg-[#042430] border border-cyan-400/25 px-3 text-sm text-white"
              />
              <select
                value={newCatTier}
                onChange={(e) => setNewCatTier(e.target.value as CategoryTier)}
                className="min-h-[44px] rounded-xl bg-[#042430] border border-cyan-400/25 px-3 text-sm text-white"
              >
                <option value="gold">Gold</option>
                <option value="silver">Silver</option>
                <option value="bronze">Bronze</option>
                <option value="open">Open</option>
              </select>
              <button type="submit" className="min-h-[44px] px-4 rounded-xl bg-[#E0A92E] text-[#042836] font-bold text-sm inline-flex items-center gap-1.5 cursor-pointer">
                <Plus className="w-4 h-4" />
                <span>Tambah Kategori</span>
              </button>
            </form>
          </div>

          {activeCat && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-6 poster-card rounded-2xl p-5 space-y-4">
                <h3 className="font-display text-2xl font-bold uppercase text-[#E0A92E]">
                  Format & Aturan Skor — {activeCat.name}
                </h3>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="cat-format" className="block text-xs text-cyan-100/80 mb-1">Format Turnamen</label>
                    <select
                      id="cat-format"
                      value={activeCat.format}
                      onChange={(e) => updateActiveCategory({ format: e.target.value as CategoryFormat })}
                      className="w-full min-h-[44px] rounded-xl bg-[#042430] border border-cyan-400/25 px-3 text-sm text-white"
                    >
                      <option value="group">Group (Round Robin)</option>
                      <option value="knockout">Knockout (Single Elim)</option>
                      <option value="group_knockout">Group + Knockout</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="cat-drawmode" className="block text-xs text-cyan-100/80 mb-1">Mode Undian</label>
                    <select
                      id="cat-drawmode"
                      value={activeCat.drawMode}
                      onChange={(e) => updateActiveCategory({ drawMode: e.target.value as 'pair' | 'individual' })}
                      className="w-full min-h-[44px] rounded-xl bg-[#042430] border border-cyan-400/25 px-3 text-sm text-white"
                    >
                      <option value="pair">Pasangan Jadi</option>
                      <option value="individual">Pemain Perorangan</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label htmlFor="cat-pools" className="block text-xs text-cyan-100/80 mb-1">Jumlah Pool</label>
                    <input
                      id="cat-pools"
                      type="number"
                      min={1}
                      max={16}
                      value={activeCat.poolCount}
                      onChange={(e) => updateActiveCategory({ poolCount: Number(e.target.value) })}
                      className="w-full min-h-[44px] rounded-xl bg-[#042430] border border-cyan-400/25 px-3 text-sm text-white"
                    />
                  </div>
                  <div>
                    <label htmlFor="cat-adv" className="block text-xs text-cyan-100/80 mb-1">Lolos / Pool</label>
                    <input
                      id="cat-adv"
                      type="number"
                      min={1}
                      max={8}
                      value={activeCat.advancePerPool}
                      onChange={(e) => updateActiveCategory({ advancePerPool: Number(e.target.value) })}
                      className="w-full min-h-[44px] rounded-xl bg-[#042430] border border-cyan-400/25 px-3 text-sm text-white"
                    />
                  </div>
                  <div>
                    <label htmlFor="cat-3rd" className="block text-xs text-cyan-100/80 mb-1">Rank 3 Terbaik</label>
                    <input
                      id="cat-3rd"
                      type="number"
                      min={0}
                      max={4}
                      value={activeCat.bestThirdCount}
                      onChange={(e) => updateActiveCategory({ bestThirdCount: Number(e.target.value) })}
                      className="w-full min-h-[44px] rounded-xl bg-[#042430] border border-cyan-400/25 px-3 text-sm text-white"
                    />
                  </div>
                </div>

                <label className="flex items-center gap-2.5 text-sm text-white cursor-pointer">
                  <input
                    type="checkbox"
                    checked={activeCat.hasThirdPlaceMatch}
                    onChange={(e) => updateActiveCategory({ hasThirdPlaceMatch: e.target.checked })}
                    className="w-5 h-5 accent-[#E0A92E]"
                  />
                  <span>Aktifkan pertandingan perebutan Juara 3</span>
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-white/10">
                  <div>
                    <label htmlFor="cat-setfmt" className="block text-xs text-cyan-100/80 mb-1">Format Match Default</label>
                    <select
                      id="cat-setfmt"
                      value={activeCat.defaultScoring.matchFormat}
                      onChange={(e) => {
                        const fmt = e.target.value as MatchSetFormat;
                        const nextTarget =
                          fmt === '1_set_4' ? 4 : fmt === '1_set_9' ? 9 : fmt === '1_set_6' ? 6 : activeCat.defaultScoring.targetGames || 6;
                        updateActiveCategory({
                          defaultScoring: normalizeScoringRules({
                            ...activeCat.defaultScoring,
                            matchFormat: fmt,
                            targetGames: nextTarget,
                            tiebreakAt: fmt === '1_set_9' ? 8 : nextTarget,
                          }),
                        });
                      }}
                      className="w-full min-h-[44px] rounded-xl bg-[#042430] border border-cyan-400/25 px-3 text-sm text-white"
                    >
                      <option value="1_set_4">1 Set ke 4 (TB 4-4)</option>
                      <option value="1_set_6">1 Set ke 6 (TB 6-6)</option>
                      <option value="1_set_9">1 Set ke 9 Pro Set (TB 8-8)</option>
                      <option value="best_of_3">Best of 3 (2 Set Menang)</option>
                      <option value="custom_1_set">Custom 1 Set Target Game</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="cat-deuce" className="block text-xs text-cyan-100/80 mb-1">Aturan Deuce (40-40)</label>
                    <select
                      id="cat-deuce"
                      value={activeCat.defaultScoring.deuceMode}
                      onChange={(e) =>
                        updateActiveCategory({
                          defaultScoring: normalizeScoringRules({
                            ...activeCat.defaultScoring,
                            deuceMode: e.target.value as DeuceMode,
                          }),
                        })
                      }
                      className="w-full min-h-[44px] rounded-xl bg-[#042430] border border-cyan-400/25 px-3 text-sm text-white"
                    >
                      <option value="golden_point">Golden Point</option>
                      <option value="star_point">Star Point (FIP 2026)</option>
                      <option value="advantage">Advantage</option>
                    </select>
                  </div>

                  {(activeCat.defaultScoring.matchFormat === 'best_of_3' ||
                    activeCat.defaultScoring.matchFormat === 'custom_1_set') && (
                    <div className="sm:col-span-2">
                      <label htmlFor="cat-target-games" className="block text-xs text-cyan-100/80 mb-1">
                        Target Game per Set (Default: 6)
                      </label>
                      <select
                        id="cat-target-games"
                        value={activeCat.defaultScoring.targetGames}
                        onChange={(e) => {
                          const g = Number(e.target.value);
                          updateActiveCategory({
                            defaultScoring: normalizeScoringRules({
                              ...activeCat.defaultScoring,
                              targetGames: g,
                              tiebreakAt: g,
                            }),
                          });
                        }}
                        className="w-full min-h-[44px] rounded-xl bg-[#042430] border border-cyan-400/25 px-3 text-sm text-white"
                      >
                        {[3, 4, 5, 6, 7, 8, 9, 10, 12].map((g) => (
                          <option key={g} value={g}>{g} Game (Tie-Break di {g}-{g})</option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              </div>

              {/* Tie-Break Order */}
              <div className="lg:col-span-6 poster-card rounded-2xl p-5 space-y-4">
                <h3 className="font-display text-2xl font-bold uppercase text-[#E0A92E]">
                  Urutan Tie-Break Klasemen
                </h3>
                <p className="text-xs text-cyan-100/75">
                  Atur prioritas pemecah seri bila poin klasemen sama:
                </p>
                <div className="space-y-2">
                  {activeCat.tieBreakOrder.map((crit, idx) => (
                    <div
                      key={crit}
                      className="rounded-xl bg-[#042430]/80 border border-white/10 px-3.5 py-2.5 flex items-center justify-between gap-3"
                    >
                      <div className="text-sm font-medium text-white">
                        <span className="text-[#E0A92E] font-bold mr-2 tabular-score">{idx + 1}.</span>
                        {TIEBREAK_LABELS[crit]}
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={idx === 0}
                          aria-label={`Naikkan ${TIEBREAK_LABELS[crit]}`}
                          onClick={() => moveTiebreak(idx, -1)}
                          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg bg-white/5 hover:bg-white/15 disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowUp className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === activeCat.tieBreakOrder.length - 1}
                          aria-label={`Turunkan ${TIEBREAK_LABELS[crit]}`}
                          onClick={() => moveTiebreak(idx, 1)}
                          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg bg-white/5 hover:bg-white/15 disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowDown className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Per-Stage & Per-Round Scoring Rules */}
              <div className="lg:col-span-12 poster-card rounded-2xl p-5 space-y-4">
                <div>
                  <h3 className="font-display text-2xl font-bold uppercase text-[#6FF3F0]">
                    Aturan Skor per Babak / Stage ({activeCat.name})
                  </h3>
                  <p className="text-xs text-cyan-100/75 mt-1">
                    Atur sistem skor berbeda untuk Fase Group, Knockout, atau babak tertentu seperti Final (misal: Group 1 Set ke 6 Golden Point, Final 2 Set Menang / Best of 3 ke 6 Game). Pengaturan per pertandingan juga tersedia di tab Jadwal &amp; Koreksi.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {(
                    [
                      ...(activeCat.format !== 'knockout'
                        ? [{ key: 'group', label: 'Fase Group (Pool)' }]
                        : []),
                      ...(activeCat.format !== 'group'
                        ? [
                            { key: 'knockout', label: 'Knockout (Umum)' },
                            { key: 'quarterfinal', label: 'Perempat Final' },
                            { key: 'semifinal', label: 'Semifinal' },
                            { key: 'third_place', label: 'Perebutan Juara 3' },
                            { key: 'final', label: 'Final' },
                          ]
                        : []),
                    ] as Array<{ key: string; label: string }>
                  ).map(({ key, label }) => {
                    const override = activeCat.roundScoringOverrides?.[key];
                    const isCustom = Boolean(override);
                    const effRule = normalizeScoringRules(override ?? activeCat.defaultScoring);
                    const showTargetPicker =
                      effRule.matchFormat === 'best_of_3' || effRule.matchFormat === 'custom_1_set';

                    return (
                      <div
                        key={key}
                        className={`rounded-xl p-4 border space-y-3 ${
                          isCustom
                            ? 'bg-[#042430]/95 border-[#6FF3F0]/45'
                            : 'bg-[#042430]/55 border-white/10'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-display text-lg font-bold uppercase text-white">
                            {label}
                          </span>
                          <label className="inline-flex items-center gap-2 text-xs text-cyan-100/85 cursor-pointer">
                            <input
                              type="checkbox"
                              aria-label={`Aktifkan aturan khusus ${label}`}
                              checked={isCustom}
                              onChange={(e) =>
                                updateStageOverride(
                                  key,
                                  e.target.checked
                                    ? normalizeScoringRules(
                                        key === 'final'
                                          ? {
                                              ...activeCat.defaultScoring,
                                              matchFormat: 'best_of_3',
                                              targetGames: 6,
                                              tiebreakAt: 6,
                                            }
                                          : activeCat.defaultScoring
                                      )
                                    : null
                                )
                              }
                              className="w-4 h-4 accent-[#6FF3F0]"
                            />
                            <span>Khusus</span>
                          </label>
                        </div>

                        {!isCustom ? (
                          <p className="text-xs text-cyan-100/60">
                            Ikuti aturan default: {formatScoringSummary(activeCat.defaultScoring)}
                          </p>
                        ) : (
                          <div className="space-y-2.5">
                            <div>
                              <label
                                htmlFor={`ovr-fmt-${key}`}
                                className="block text-[11px] text-cyan-100/75 mb-1"
                              >
                                Format Match ({label})
                              </label>
                              <select
                                id={`ovr-fmt-${key}`}
                                value={effRule.matchFormat}
                                onChange={(e) => {
                                  const fmt = e.target.value as MatchSetFormat;
                                  const g =
                                    fmt === '1_set_4'
                                      ? 4
                                      : fmt === '1_set_9'
                                        ? 9
                                        : fmt === '1_set_6'
                                          ? 6
                                          : effRule.targetGames || 6;
                                  updateStageOverride(key, {
                                    ...effRule,
                                    matchFormat: fmt,
                                    targetGames: g,
                                    tiebreakAt: fmt === '1_set_9' ? 8 : g,
                                  });
                                }}
                                className="w-full min-h-[40px] rounded-lg bg-[#031B24] border border-white/15 px-2.5 text-xs text-white"
                              >
                                <option value="1_set_4">1 Set ke 4 Game</option>
                                <option value="1_set_6">1 Set ke 6 Game</option>
                                <option value="1_set_9">1 Set ke 9 Pro Set</option>
                                <option value="best_of_3">Best of 3 (2 Set Menang)</option>
                                <option value="custom_1_set">Custom 1 Set Target Game</option>
                              </select>
                            </div>

                            {showTargetPicker && (
                              <div>
                                <label
                                  htmlFor={`ovr-games-${key}`}
                                  className="block text-[11px] text-cyan-100/75 mb-1"
                                >
                                  Target Game per Set ({label})
                                </label>
                                <select
                                  id={`ovr-games-${key}`}
                                  value={effRule.targetGames}
                                  onChange={(e) => {
                                    const g = Number(e.target.value);
                                    updateStageOverride(key, {
                                      ...effRule,
                                      targetGames: g,
                                      tiebreakAt: g,
                                    });
                                  }}
                                  className="w-full min-h-[40px] rounded-lg bg-[#031B24] border border-white/15 px-2.5 text-xs text-white"
                                >
                                  {[3, 4, 5, 6, 7, 8, 9, 10, 12].map((g) => (
                                    <option key={g} value={g}>
                                      {g} Game (TB {g}-{g})
                                    </option>
                                  ))}
                                </select>
                              </div>
                            )}

                            <div>
                              <label
                                htmlFor={`ovr-deuce-${key}`}
                                className="block text-[11px] text-cyan-100/75 mb-1"
                              >
                                Aturan Deuce ({label})
                              </label>
                              <select
                                id={`ovr-deuce-${key}`}
                                value={effRule.deuceMode}
                                onChange={(e) =>
                                  updateStageOverride(key, {
                                    ...effRule,
                                    deuceMode: e.target.value as DeuceMode,
                                  })
                                }
                                className="w-full min-h-[40px] rounded-lg bg-[#031B24] border border-white/15 px-2.5 text-xs text-white"
                              >
                                <option value="golden_point">Golden Point</option>
                                <option value="star_point">Star Point (FIP 2026)</option>
                                <option value="advantage">Advantage</option>
                              </select>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* SECTION: TEAMS & EXCEL PASTE */}
      {section === 'teams' && (
        <div className="space-y-6">
          <div className="flex flex-wrap gap-2">
            {categories.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setSelectedCatId(c.id)}
                className={`min-h-[44px] px-4 rounded-xl text-sm font-semibold cursor-pointer ${
                  activeCat?.id === c.id
                    ? 'bg-[#6FF3F0] text-[#042836]'
                    : 'bg-[#063A4E] text-white border border-white/10'
                }`}
              >
                {c.name} ({teams.filter((t) => t.categoryId === c.id).length})
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 space-y-6">
              <form onSubmit={addTeam} className="poster-card rounded-2xl p-5 space-y-3">
                <h3 className="font-display text-xl font-bold uppercase text-[#E0A92E]">
                  Tambah Peserta ({activeCat?.name})
                </h3>
                <input
                  type="text"
                  value={teamName}
                  onChange={(e) => setTeamName(e.target.value)}
                  placeholder="Nama Pasangan (opsional)"
                  className="w-full min-h-[44px] rounded-xl bg-[#042430] border border-cyan-400/25 px-3 text-sm text-white"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    required
                    value={player1}
                    onChange={(e) => setPlayer1(e.target.value)}
                    placeholder="Pemain 1 *"
                    className="w-full min-h-[44px] rounded-xl bg-[#042430] border border-cyan-400/25 px-3 text-sm text-white"
                  />
                  <input
                    type="text"
                    value={player2}
                    onChange={(e) => setPlayer2(e.target.value)}
                    placeholder="Pemain 2"
                    className="w-full min-h-[44px] rounded-xl bg-[#042430] border border-cyan-400/25 px-3 text-sm text-white"
                  />
                </div>
                <input
                  type="number"
                  min={1}
                  value={seed}
                  onChange={(e) => setSeed(e.target.value)}
                  placeholder="Seed unggulan (opsional, mis. 1)"
                  className="w-full min-h-[44px] rounded-xl bg-[#042430] border border-cyan-400/25 px-3 text-sm text-white"
                />
                <button type="submit" className="w-full min-h-[48px] rounded-xl bg-[#E0A92E] text-[#042836] font-bold text-sm cursor-pointer">
                  Tambah Peserta
                </button>
              </form>

              <form onSubmit={importBulkTeams} className="poster-card rounded-2xl p-5 space-y-3">
                <div className="flex items-center gap-2 text-[#6FF3F0]">
                  <ClipboardPaste className="w-4 h-4" />
                  <h3 className="font-display text-xl font-bold uppercase">
                    Tempel Daftar dari Excel
                  </h3>
                </div>
                <p className="text-xs text-cyan-100/70">
                  Format per baris: <code>Nama Tim [tab/koma] Pemain 1 [tab/koma] Pemain 2 [tab/koma] Seed</code> atau cukup <code>Pemain 1, Pemain 2</code>.
                </p>
                <textarea
                  rows={4}
                  value={bulkText}
                  onChange={(e) => setBulkText(e.target.value)}
                  placeholder="Contoh:&#10;Tim Elang, Andi, Budi, 1&#10;Candra, Doni"
                  className="w-full rounded-xl bg-[#042430] border border-cyan-400/25 p-3 text-sm text-white"
                />
                <button type="submit" className="w-full min-h-[48px] rounded-xl bg-[#6FF3F0] text-[#042836] font-bold text-sm cursor-pointer">
                  Impor Daftar Peserta
                </button>
              </form>
            </div>

            <div className="lg:col-span-7 poster-card rounded-2xl p-5 space-y-3">
              <h3 className="font-display text-xl font-bold uppercase text-white">
                Daftar Peserta {activeCat?.name} ({catTeams.length})
              </h3>
              <div className="divide-y divide-white/10 max-h-[540px] overflow-y-auto">
                {catTeams.map((t) => (
                  <div key={t.id} className="py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-semibold text-sm text-white truncate">
                        {t.seed ? <span className="text-[#E0A92E] mr-1.5">[Seed {t.seed}]</span> : null}
                        {t.name}
                      </div>
                      <div className="text-xs text-cyan-100/65">
                        {t.player1} / {t.player2}
                        {t.pool ? ` · Pool ${t.pool}${t.poolPosition ?? ''}` : ' · Belum diundi'}
                      </div>
                    </div>
                    <button
                      type="button"
                      aria-label={`Hapus peserta ${t.name}`}
                      onClick={() => deleteTeam(t.id)}
                      className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-red-300 hover:bg-red-950/40 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SECTION: MATCHES & SCORE CORRECTION */}
      {section === 'matches' && activeCat && (
        <div className="space-y-4">
          <div className="poster-card rounded-2xl p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap gap-2">
                {categories.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setSelectedCatId(c.id)}
                    className={`min-h-[44px] px-4 rounded-xl text-sm font-semibold cursor-pointer ${
                      activeCat.id === c.id
                        ? 'bg-[#6FF3F0] text-[#042836]'
                        : 'bg-[#042430] text-white border border-white/10'
                    }`}
                  >
                    {c.name}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap gap-2">
                {activeCat.format !== 'knockout' && (
                  <button
                    type="button"
                    onClick={() => generateMatches('group')}
                    className="min-h-[44px] px-4 rounded-xl bg-[#E0A92E] text-[#042836] font-bold text-sm cursor-pointer"
                  >
                    Buat Jadwal Group (Round Robin)
                  </button>
                )}
                {activeCat.format !== 'group' && (
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMsg(null);
                      setKoRegenReason(
                        existingKnockoutMatches.length > 0
                          ? 'Generate ulang bagan knockout dari klasemen pool terbaru'
                          : ''
                      );
                      setKoConfirmOpen(true);
                    }}
                    className="min-h-[44px] px-4 rounded-xl bg-[#6FF3F0] text-[#042836] font-bold text-sm inline-flex items-center gap-2 cursor-pointer"
                  >
                    <RefreshCw className="w-4 h-4" />
                    <span>
                      {activeCat.format === 'group_knockout'
                        ? existingKnockoutMatches.length > 0
                          ? 'Ulangi Generate Bagan dari Pool'
                          : 'Generate Bagan dari Group Pool'
                        : existingKnockoutMatches.length > 0
                          ? 'Ulangi Bagan Knockout'
                          : 'Buat Bagan Knockout'}
                    </span>
                  </button>
                )}
              </div>
            </div>

            {/* Search & Status/Stage Filters */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-2 border-t border-white/10">
              <div className="md:col-span-5 relative">
                <Search className="w-4 h-4 text-cyan-200/50 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  aria-label="Cari pertandingan atau pasangan"
                  value={matchSearch}
                  onChange={(e) => setMatchSearch(e.target.value)}
                  placeholder="Cari nama pasangan, pool, atau babak..."
                  className="w-full min-h-[42px] rounded-xl bg-[#042430] border border-white/15 pl-10 pr-3 text-sm text-white placeholder:text-cyan-100/40"
                />
              </div>

              <div className="md:col-span-4 flex flex-wrap items-center gap-1.5">
                {(
                  [
                    ['all', 'Semua'],
                    ['scheduled', 'Terjadwal'],
                    ['live', 'Live'],
                    ['finished', 'Selesai'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setMatchStatusFilter(key)}
                    className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                      matchStatusFilter === key
                        ? 'bg-[#E0A92E] text-[#042836]'
                        : 'bg-[#042430] text-cyan-100/80 border border-white/10 hover:bg-white/5'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="md:col-span-3 flex flex-wrap items-center gap-1.5 md:justify-end">
                {(
                  [
                    ['all', 'Semua Tahap'],
                    ['group', 'Group'],
                    ['knockout', 'Knockout'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setMatchStageFilter(key)}
                    className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                      matchStageFilter === key
                        ? 'bg-[#6FF3F0] text-[#042836]'
                        : 'bg-[#042430] text-cyan-100/80 border border-white/10 hover:bg-white/5'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="poster-card rounded-2xl divide-y divide-white/10">
            {catMatches.length === 0 ? (
              <div className="p-8 text-center text-sm text-cyan-100/70">
                Belum ada pertandingan di kategori ini. Undi pool lalu klik Buat Jadwal.
              </div>
            ) : filteredCatMatches.length === 0 ? (
              <div className="p-8 text-center text-sm text-cyan-100/70">
                Tidak ada pertandingan yang cocok dengan filter pencarian.
              </div>
            ) : (
              filteredCatMatches.map((m) => {
                const tA = m.teamAId ? teamMap.get(m.teamAId) : undefined;
                const tB = m.teamBId ? teamMap.get(m.teamBId) : undefined;
                const effRules = getEffectiveMatchRules(activeCat, m);
                const teamAName = tA?.name ?? m.teamALabel ?? 'Tim A';
                const teamBName = tB?.name ?? m.teamBLabel ?? 'Tim B';
                const hasScoreProgress =
                  m.status !== 'scheduled' ||
                  m.scoreState.sets.length > 0 ||
                  m.scoreState.gameA > 0 ||
                  m.scoreState.gameB > 0 ||
                  m.scoreState.pointLog.length > 0 ||
                  Boolean(m.lockedByUserId);
                const setSummary = getCompletedSetSummary(m.scoreState);
                const statusText =
                  m.status === 'finished'
                    ? 'Selesai'
                    : m.status === 'live'
                      ? 'Live'
                      : 'Terjadwal';
                const statusCls =
                  m.status === 'finished'
                    ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/35'
                    : m.status === 'live'
                      ? 'bg-rose-500/25 text-rose-200 border-rose-400/45'
                      : 'bg-cyan-500/15 text-[#6FF3F0] border-cyan-400/30';

                return (
                  <div key={m.id} className="p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-cyan-100/75">
                        <span className={`px-2 py-0.5 rounded-md border text-[11px] font-bold uppercase ${statusCls}`}>
                          {statusText}
                        </span>
                        <span>{m.roundLabel}</span>
                        {m.lockedByName && m.status !== 'finished' && (
                          <span className="text-amber-300">· Dipegang {m.lockedByName}</span>
                        )}
                      </div>
                      <div className="font-semibold text-white text-base">
                        <span className={m.winnerId && m.winnerId === m.teamAId ? 'text-[#E0A92E]' : ''}>
                          {teamAName}
                        </span>{' '}
                        <span className="text-cyan-100/50 text-xs mx-1">vs</span>{' '}
                        <span className={m.winnerId && m.winnerId === m.teamBId ? 'text-[#E0A92E]' : ''}>
                          {teamBName}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-cyan-100/75">
                        <span>
                          Aturan:{' '}
                          <span className={m.scoringOverride ? 'text-[#E0A92E] font-semibold' : 'text-[#6FF3F0]/90'}>
                            {formatScoringSummary(effRules)}
                          </span>
                          {m.scoringOverride ? ' (Khusus Match)' : ''}
                        </span>
                        {(setSummary || m.status === 'live') && (
                          <span className="text-[#E0A92E] font-semibold tabular-score">
                            Skor:{' '}
                            {m.scoreState.isWalkover
                              ? 'W.O.'
                              : setSummary
                                ? setSummary
                                : `${m.scoreState.gameA}-${m.scoreState.gameB} (berjalan)`}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        aria-label="Pilih lapangan"
                        value={m.courtNumber ?? 1}
                        onChange={(e) => updateMatchAssignment(m.id, { courtNumber: Number(e.target.value) })}
                        className="min-h-[40px] rounded-lg bg-[#042430] border border-white/15 px-2.5 text-xs text-white"
                      >
                        {Array.from({ length: tournament.courtCount }, (_, i) => i + 1).map((cNum) => (
                          <option key={cNum} value={cNum}>Lapangan {cNum}</option>
                        ))}
                      </select>

                      <input
                        type="text"
                        aria-label="Jam pertandingan"
                        defaultValue={m.scheduledTime ?? ''}
                        placeholder="Jam (09:30)"
                        onBlur={(e) => updateMatchAssignment(m.id, { scheduledTime: e.target.value })}
                        className="w-24 min-h-[40px] rounded-lg bg-[#042430] border border-white/15 px-2.5 text-xs text-white"
                      />

                      <select
                        aria-label="Tugaskan wasit"
                        value={m.assignedRefereeId ?? ''}
                        onChange={(e) => updateMatchAssignment(m.id, { assignedRefereeId: e.target.value })}
                        className="min-h-[40px] rounded-lg bg-[#042430] border border-white/15 px-2.5 text-xs text-white"
                      >
                        <option value="">Semua Wasit</option>
                        {referees.map((u) => (
                          <option key={u.id} value={u.id}>{u.name}</option>
                        ))}
                      </select>

                      <button
                        type="button"
                        aria-label={`Atur aturan skor ${teamAName} vs ${teamBName}`}
                        onClick={() => openMatchRuleModal(m)}
                        className={`min-h-[40px] px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                          m.scoringOverride
                            ? 'bg-[#E0A92E]/20 border border-[#E0A92E]/50 text-[#E0A92E]'
                            : 'bg-[#042430] border border-white/15 text-cyan-100 hover:bg-white/10'
                        }`}
                      >
                        <Sliders className="w-3.5 h-3.5" />
                        <span>Aturan Skor</span>
                      </button>

                      <button
                        type="button"
                        disabled={!m.teamAId || !m.teamBId}
                        aria-label={`Input atau koreksi skor ${teamAName} vs ${teamBName}`}
                        onClick={() => openScoreModal(m)}
                        className="min-h-[40px] px-3 rounded-lg bg-[#E0A92E]/20 hover:bg-[#E0A92E]/30 border border-[#E0A92E]/45 text-xs font-semibold text-[#FCE596] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>{m.status === 'scheduled' ? 'Input Skor' : 'Koreksi Skor'}</span>
                      </button>

                      {hasScoreProgress && (
                        <button
                          type="button"
                          aria-label={`Ulangi match ${teamAName} vs ${teamBName}`}
                          onClick={() => {
                            setErrorMsg(null);
                            setResetMatchTarget(m);
                            setResetMatchReason('Ulangi pertandingan dari skor 0-0');
                          }}
                          className="min-h-[40px] px-3 rounded-lg bg-red-500/15 hover:bg-red-500/25 border border-red-400/40 text-xs font-semibold text-red-200 inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Ulangi Match</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* SECTION: USERS & AUDIT LOGS */}
      {section === 'users_logs' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 poster-card rounded-2xl p-5 space-y-4">
            <h3 className="font-display text-2xl font-bold uppercase text-[#E0A92E]">
              Akun Wasit & Panitia
            </h3>
            <form onSubmit={createUser} className="space-y-3">
              <input
                type="text"
                required
                value={userName}
                onChange={(e) => setUserName(e.target.value)}
                placeholder="Nama Wasit / Panitia"
                className="w-full min-h-[44px] rounded-xl bg-[#042430] border border-cyan-400/25 px-3 text-sm text-white"
              />
              <input
                type="email"
                required
                value={userEmail}
                onChange={(e) => setUserEmail(e.target.value)}
                placeholder="Email login"
                className="w-full min-h-[44px] rounded-xl bg-[#042430] border border-cyan-400/25 px-3 text-sm text-white"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="password"
                  required
                  minLength={6}
                  value={userPassword}
                  onChange={(e) => setUserPassword(e.target.value)}
                  placeholder="Password (min 6)"
                  className="w-full min-h-[44px] rounded-xl bg-[#042430] border border-cyan-400/25 px-3 text-sm text-white"
                />
                <select
                  value={userRole}
                  onChange={(e) => setUserRole(e.target.value as 'referee' | 'admin')}
                  className="w-full min-h-[44px] rounded-xl bg-[#042430] border border-cyan-400/25 px-3 text-sm text-white"
                >
                  <option value="referee">Wasit</option>
                  <option value="admin">Admin</option>
                </select>
              </div>
              <button type="submit" className="w-full min-h-[48px] rounded-xl bg-[#6FF3F0] text-[#042836] font-bold text-sm inline-flex items-center justify-center gap-2 cursor-pointer">
                <UserPlus className="w-4 h-4" />
                <span>Buat Akun</span>
              </button>
            </form>

            <div className="divide-y divide-white/10 pt-2">
              {users.map((u) => (
                <div key={u.id} className="py-2.5 flex items-center justify-between gap-2 text-sm">
                  <div>
                    <div className="font-semibold text-white">{u.name}</div>
                    <div className="text-xs text-cyan-100/65">{u.email} · {u.role}</div>
                  </div>
                  <button
                    type="button"
                    aria-label={`Hapus akun ${u.email}`}
                    onClick={() => deleteUser(u.id)}
                    className="min-h-[36px] min-w-[36px] flex items-center justify-center text-red-300 hover:bg-red-950/40 rounded-lg cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-7 poster-card rounded-2xl p-5 space-y-3">
            <h3 className="font-display text-2xl font-bold uppercase text-white">
              Log Audit Aktivitas
            </h3>
            <div className="divide-y divide-white/10 max-h-[520px] overflow-y-auto text-xs">
              {auditLogs.map((log) => (
                <div key={log.id} className="py-2.5 space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[#E0A92E]">{log.action}</span>
                    <span className="text-cyan-100/50">{new Date(log.createdAt).toLocaleString('id-ID')}</span>
                  </div>
                  {log.details && <div className="text-white">{log.details}</div>}
                  <div className="text-cyan-100/70">
                    Pelaku: {log.actorEmail} {log.reason ? `· Alasan: ${log.reason}` : ''}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Impact Confirmation Modal when updating active category */}
      {catConfirmPayload && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4" role="dialog" aria-modal="true">
          <div className="poster-card w-full max-w-md rounded-2xl p-6 space-y-4">
            <h3 className="font-display text-2xl font-bold uppercase text-[#E0A92E]">
              Konfirmasi Perubahan Aturan
            </h3>
            <p className="text-sm text-cyan-100/85">
              Sudah ada pertandingan berjalan atau selesai pada kategori ini. Mengubah aturan skor atau format akan dicatat di log audit dan menghitung ulang klasemen. Lanjutkan?
            </p>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setCatConfirmPayload(null)}
                className="min-h-[44px] px-4 rounded-xl bg-white/10 text-white text-sm cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => updateActiveCategory(catConfirmPayload, true)}
                className="min-h-[44px] px-5 rounded-xl bg-[#E0A92E] text-[#042836] font-bold text-sm cursor-pointer"
              >
                Ya, Simpan Perubahan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Admin Input / Score Correction Modal */}
      {correctMatch && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4" role="dialog" aria-modal="true">
          <form onSubmit={submitScoreCorrection} className="poster-card w-full max-w-lg rounded-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div>
              <h3 className="font-display text-2xl font-bold uppercase text-white">
                Input / Koreksi Skor Admin
              </h3>
              <p className="text-xs text-cyan-100/75 mt-1">
                {correctMatch.roundLabel} ·{' '}
                <strong className="text-white">
                  {(correctMatch.teamAId && teamMap.get(correctMatch.teamAId)?.name) || correctMatch.teamALabel}
                </strong>{' '}
                vs{' '}
                <strong className="text-white">
                  {(correctMatch.teamBId && teamMap.get(correctMatch.teamBId)?.name) || correctMatch.teamBLabel}
                </strong>
              </p>
              <p className="text-[11px] text-[#6FF3F0]/90 mt-0.5">
                Aturan match: {formatScoringSummary(getEffectiveMatchRules(activeCat, correctMatch))}
              </p>
            </div>

            {correctMatch.stage === 'knockout' && (
              <div className="rounded-xl bg-amber-950/50 border border-amber-400/35 px-3 py-2 text-xs text-amber-100">
                Jika pemenang berubah pada babak knockout, slot babak selanjutnya akan otomatis disesuaikan dan hasil lanjutan yang lama dibersihkan.
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setCorrectMode('sets')}
                className={`min-h-[40px] rounded-xl text-xs font-bold border cursor-pointer ${
                  correctMode === 'sets'
                    ? 'bg-[#6FF3F0] text-[#042836] border-[#6FF3F0]'
                    : 'bg-[#042430] text-cyan-100/80 border-white/15'
                }`}
              >
                Input Skor Set
              </button>
              <button
                type="button"
                onClick={() => setCorrectMode('wo')}
                className={`min-h-[40px] rounded-xl text-xs font-bold border cursor-pointer ${
                  correctMode === 'wo'
                    ? 'bg-[#E0A92E] text-[#042836] border-[#E0A92E]'
                    : 'bg-[#042430] text-cyan-100/80 border-white/15'
                }`}
              >
                Menang Walkover (W.O.)
              </button>
            </div>

            {correctMode === 'wo' ? (
              <div className="space-y-2 rounded-xl bg-[#042430] border border-white/10 p-3.5">
                <div className="text-xs font-semibold text-cyan-100/80">Pilih Pemenang W.O.</div>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setCorrectWoWinner('A')}
                    className={`min-h-[44px] px-3 rounded-xl text-xs font-bold border cursor-pointer ${
                      correctWoWinner === 'A'
                        ? 'bg-[#E0A92E] text-[#042836] border-[#E0A92E]'
                        : 'bg-white/5 text-white border-white/15'
                    }`}
                  >
                    Menang Tim A ({(correctMatch.teamAId && teamMap.get(correctMatch.teamAId)?.name) || correctMatch.teamALabel})
                  </button>
                  <button
                    type="button"
                    onClick={() => setCorrectWoWinner('B')}
                    className={`min-h-[44px] px-3 rounded-xl text-xs font-bold border cursor-pointer ${
                      correctWoWinner === 'B'
                        ? 'bg-[#6FF3F0] text-[#042836] border-[#6FF3F0]'
                        : 'bg-white/5 text-white border-white/15'
                    }`}
                  >
                    Menang Tim B ({(correctMatch.teamBId && teamMap.get(correctMatch.teamBId)?.name) || correctMatch.teamBLabel})
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                {correctSets.map((st, idx) => (
                  <div key={idx} className="rounded-xl bg-[#042430]/75 border border-white/10 p-3 space-y-2.5">
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label htmlFor={`corr-a-${idx}`} className="block text-xs text-cyan-100/80 mb-1">
                          Set {idx + 1} — Tim A
                        </label>
                        <input
                          id={`corr-a-${idx}`}
                          type="number"
                          min={0}
                          max={21}
                          value={st.a}
                          onChange={(e) =>
                            setCorrectSets((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, a: e.target.value } : item))
                            )
                          }
                          className="w-full min-h-[44px] rounded-xl bg-[#042430] border border-cyan-400/25 px-3 text-white font-bold tabular-score"
                        />
                      </div>
                      <div>
                        <label htmlFor={`corr-b-${idx}`} className="block text-xs text-cyan-100/80 mb-1">
                          Set {idx + 1} — Tim B
                        </label>
                        <input
                          id={`corr-b-${idx}`}
                          type="number"
                          min={0}
                          max={21}
                          value={st.b}
                          onChange={(e) =>
                            setCorrectSets((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, b: e.target.value } : item))
                            )
                          }
                          className="w-full min-h-[44px] rounded-xl bg-[#042430] border border-cyan-400/25 px-3 text-white font-bold tabular-score"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label htmlFor={`corr-tba-${idx}`} className="block text-[11px] text-cyan-100/60 mb-1">
                          Tie-Break Tim A (Opsional)
                        </label>
                        <input
                          id={`corr-tba-${idx}`}
                          type="number"
                          min={0}
                          max={30}
                          placeholder="-"
                          value={st.tbA}
                          onChange={(e) =>
                            setCorrectSets((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, tbA: e.target.value } : item))
                            )
                          }
                          className="w-full min-h-[36px] rounded-lg bg-[#042430] border border-white/15 px-2.5 text-xs text-white tabular-score"
                        />
                      </div>
                      <div>
                        <label htmlFor={`corr-tbb-${idx}`} className="block text-[11px] text-cyan-100/60 mb-1">
                          Tie-Break Tim B (Opsional)
                        </label>
                        <input
                          id={`corr-tbb-${idx}`}
                          type="number"
                          min={0}
                          max={30}
                          placeholder="-"
                          value={st.tbB}
                          onChange={(e) =>
                            setCorrectSets((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, tbB: e.target.value } : item))
                            )
                          }
                          className="w-full min-h-[36px] rounded-lg bg-[#042430] border border-white/15 px-2.5 text-xs text-white tabular-score"
                        />
                      </div>
                    </div>
                  </div>
                ))}
                <div className="flex gap-2">
                  {correctSets.length < 3 && (
                    <button
                      type="button"
                      onClick={() => setCorrectSets((prev) => [...prev, { a: '6', b: '4', tbA: '', tbB: '' }])}
                      className="min-h-[36px] px-3 rounded-lg bg-white/10 text-xs text-cyan-100 cursor-pointer"
                    >
                      + Tambah Set
                    </button>
                  )}
                  {correctSets.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setCorrectSets((prev) => prev.slice(0, -1))}
                      className="min-h-[36px] px-3 rounded-lg bg-white/10 text-xs text-red-200 cursor-pointer"
                    >
                      Hapus Set Terakhir
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="corr-reason" className="block text-xs text-cyan-100/80">
                Alasan Input / Koreksi (Wajib untuk Audit)
              </label>
              <div className="flex flex-wrap gap-1.5">
                {[
                  'Salah input skor wasit',
                  'Input skor hasil lapangan',
                  'Koreksi teknis panitia',
                ].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setCorrectReason(preset)}
                    className="px-2.5 py-1 rounded-md bg-white/10 hover:bg-white/15 text-[11px] text-cyan-100 cursor-pointer"
                  >
                    {preset}
                  </button>
                ))}
              </div>
              <input
                id="corr-reason"
                type="text"
                required
                value={correctReason}
                onChange={(e) => setCorrectReason(e.target.value)}
                placeholder="Contoh: Salah pencatatan game terakhir"
                className="w-full min-h-[44px] rounded-xl bg-[#042430] border border-cyan-400/25 px-3 text-white text-sm"
              />
            </div>

            <div className="flex justify-end gap-3 pt-1">
              <button type="button" onClick={() => setCorrectMatch(null)} className="min-h-[44px] px-4 rounded-xl bg-white/10 text-white text-sm cursor-pointer">
                Batal
              </button>
              <button type="submit" className="min-h-[44px] px-5 rounded-xl bg-[#E0A92E] text-[#042836] font-bold text-sm cursor-pointer">
                Simpan Skor
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Repeat / Reset Single Match Modal */}
      {resetMatchTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4" role="dialog" aria-modal="true">
          <form onSubmit={submitResetMatch} className="poster-card w-full max-w-md rounded-2xl p-6 space-y-4 border border-red-400/35">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-6 h-6 text-red-300 shrink-0 mt-0.5" />
              <div>
                <h3 className="font-display text-2xl font-bold uppercase text-red-300">
                  Konfirmasi Ulangi Match
                </h3>
                <p className="text-xs text-cyan-100/80 mt-1">
                  {resetMatchTarget.roundLabel} ·{' '}
                  <strong className="text-white">
                    {(resetMatchTarget.teamAId && teamMap.get(resetMatchTarget.teamAId)?.name) || resetMatchTarget.teamALabel}
                  </strong>{' '}
                  vs{' '}
                  <strong className="text-white">
                    {(resetMatchTarget.teamBId && teamMap.get(resetMatchTarget.teamBId)?.name) || resetMatchTarget.teamBLabel}
                  </strong>
                </p>
              </div>
            </div>

            <p className="text-sm text-cyan-100/85 leading-relaxed">
              Skor pertandingan akan direset kembali ke <strong>0-0</strong> dan status berubah menjadi <strong>Terjadwal</strong> agar dapat dimainkan atau dinilai ulang.
              {resetMatchTarget.stage === 'knockout'
                ? ' Karena ini pertandingan knockout, slot pemenang/kalah di babak lanjutan juga akan dibersihkan otomatis.'
                : ' Klasemen group pool akan otomatis dihitung ulang.'}
            </p>

            <div>
              <label htmlFor="reset-match-reason" className="block text-xs text-cyan-100/80 mb-1">
                Alasan Pengulangan (Opsional)
              </label>
              <input
                id="reset-match-reason"
                type="text"
                value={resetMatchReason}
                onChange={(e) => setResetMatchReason(e.target.value)}
                placeholder="Contoh: Kesalahan input wasit / match diulang"
                className="w-full min-h-[44px] rounded-xl bg-[#042430] border border-cyan-400/25 px-3 text-sm text-white"
              />
            </div>

            <div className="flex justify-end gap-3">
              <button
                type="button"
                disabled={resetMatchBusy}
                onClick={() => setResetMatchTarget(null)}
                className="min-h-[44px] px-4 rounded-xl bg-white/10 text-white text-sm cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={resetMatchBusy}
                className="min-h-[44px] px-5 rounded-xl bg-red-500 hover:bg-red-600 text-white font-bold text-sm cursor-pointer"
              >
                {resetMatchBusy ? 'Mereset...' : 'Ya, Ulangi Match (0-0)'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Generate / Regenerate Knockout Bracket Modal */}
      {koConfirmOpen && activeCat && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4" role="dialog" aria-modal="true">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              generateMatches('knockout', true, koRegenReason);
            }}
            className="poster-card w-full max-w-lg rounded-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto border border-[#6FF3F0]/35"
          >
            <div>
              <h3 className="font-display text-2xl font-bold uppercase text-[#6FF3F0]">
                {existingKnockoutMatches.length > 0
                  ? 'Ulangi Generate Bagan Knockout'
                  : 'Konfirmasi Generate Bagan Knockout'}
              </h3>
              <p className="text-xs text-cyan-100/80 mt-1">
                Kategori: <strong className="text-white">{activeCat.name}</strong>
              </p>
            </div>

            {existingKnockoutMatches.length > 0 && (
              <div className="rounded-xl bg-red-950/55 border border-red-400/40 p-3 text-xs text-red-100 leading-relaxed">
                Bagan knockout saat ini memiliki <strong>{existingKnockoutMatches.filter((m) => !m.isBye).length}</strong> pertandingan
                {playedKnockoutCount > 0 ? ` (${playedKnockoutCount} sudah berjalan/selesai)` : ''}. Mengulangi generate akan{' '}
                <strong>mengganti seluruh bagan knockout</strong> dengan hasil terbaru.
              </div>
            )}

            {activeCat.format === 'group_knockout' && koPreview && (
              <div className="space-y-2.5">
                {koPreview.unfinishedGroupMatches > 0 && (
                  <div className="rounded-xl bg-amber-950/50 border border-amber-400/40 p-3 text-xs text-amber-100">
                    Catatan: Masih ada <strong>{koPreview.unfinishedGroupMatches}</strong> dari {koPreview.totalGroupMatches} pertandingan Group Pool yang belum selesai. Urutan lolos di bawah berdasarkan klasemen sementara saat ini.
                  </div>
                )}

                <div className="rounded-xl bg-[#042430] border border-white/10 p-3.5 space-y-2">
                  <div className="text-xs font-bold uppercase tracking-wider text-[#E0A92E]">
                    Pratinjau Tim Lolos dari Group Pool ({koPreview.qualifiersSummary.length} Tim)
                  </div>
                  {koPreview.qualifiersSummary.length < 2 ? (
                    <p className="text-xs text-red-200">
                      Minimal 2 peserta di pool diperlukan untuk membuat bagan knockout.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {koPreview.qualifiersSummary.map((q) => (
                        <div
                          key={`${q.pool}-${q.poolRank}-${q.teamId}`}
                          className="rounded-lg bg-white/5 border border-white/10 px-2.5 py-2 text-xs"
                        >
                          <div className="text-[11px] text-[#6FF3F0] font-semibold">{q.slotLabel}</div>
                          <div className="font-bold text-white truncate">{q.teamName}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            <div>
              <label htmlFor="ko-regen-reason" className="block text-xs text-cyan-100/80 mb-1">
                Catatan Audit (Opsional)
              </label>
              <input
                id="ko-regen-reason"
                type="text"
                value={koRegenReason}
                onChange={(e) => setKoRegenReason(e.target.value)}
                placeholder="Contoh: Generate ulang setelah koreksi skor group pool"
                className="w-full min-h-[44px] rounded-xl bg-[#042430] border border-cyan-400/25 px-3 text-sm text-white"
              />
            </div>

            <div className="flex justify-end gap-3 pt-1">
              <button
                type="button"
                disabled={koBusy}
                onClick={() => setKoConfirmOpen(false)}
                className="min-h-[44px] px-4 rounded-xl bg-white/10 text-white text-sm cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={
                  koBusy ||
                  (activeCat.format === 'group_knockout' && (koPreview?.entries.length ?? 0) < 2)
                }
                className="min-h-[44px] px-5 rounded-xl bg-[#6FF3F0] text-[#042836] font-bold text-sm cursor-pointer disabled:opacity-45"
              >
                {koBusy
                  ? 'Memproses...'
                  : existingKnockoutMatches.length > 0
                    ? 'Ya, Ulangi Generate Bagan'
                    : 'Ya, Generate Bagan'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Per-Match Scoring Rule Override Modal */}
      {ruleMatch && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4" role="dialog" aria-modal="true">
          <form onSubmit={saveMatchRuleOverride} className="poster-card w-full max-w-md rounded-2xl p-6 space-y-4">
            <h3 className="font-display text-2xl font-bold uppercase text-[#6FF3F0]">
              Aturan Skor Pertandingan
            </h3>
            <p className="text-xs text-cyan-100/80">
              {ruleMatch.roundLabel}: {(ruleMatch.teamAId && teamMap.get(ruleMatch.teamAId)?.name) || ruleMatch.teamALabel} vs{' '}
              {(ruleMatch.teamBId && teamMap.get(ruleMatch.teamBId)?.name) || ruleMatch.teamBLabel}
            </p>

            <label className="flex items-center gap-2.5 text-sm text-white cursor-pointer">
              <input
                type="checkbox"
                checked={ruleUseCustom}
                onChange={(e) => setRuleUseCustom(e.target.checked)}
                className="w-5 h-5 accent-[#E0A92E]"
              />
              <span>Gunakan aturan skor khusus hanya untuk match ini</span>
            </label>

            {!ruleUseCustom ? (
              <div className="rounded-xl bg-[#042430] border border-white/10 p-3 text-xs text-cyan-100/80">
                Mengikuti aturan babak/kategori:{' '}
                <strong className="text-white">
                  {formatScoringSummary(getEffectiveMatchRules(activeCat, { ...ruleMatch, scoringOverride: null }))}
                </strong>
              </div>
            ) : (
              <div className="space-y-3">
                <div>
                  <label htmlFor="match-rule-fmt" className="block text-xs text-cyan-100/80 mb-1">Format Match</label>
                  <select
                    id="match-rule-fmt"
                    value={ruleDraft.matchFormat}
                    onChange={(e) => {
                      const fmt = e.target.value as MatchSetFormat;
                      const g =
                        fmt === '1_set_4'
                          ? 4
                          : fmt === '1_set_9'
                            ? 9
                            : fmt === '1_set_6'
                              ? 6
                              : ruleDraft.targetGames || 6;
                      setRuleDraft(
                        normalizeScoringRules({
                          ...ruleDraft,
                          matchFormat: fmt,
                          targetGames: g,
                          tiebreakAt: fmt === '1_set_9' ? 8 : g,
                        })
                      );
                    }}
                    className="w-full min-h-[44px] rounded-xl bg-[#042430] border border-cyan-400/25 px-3 text-sm text-white"
                  >
                    <option value="1_set_4">1 Set ke 4 Game</option>
                    <option value="1_set_6">1 Set ke 6 Game</option>
                    <option value="1_set_9">1 Set ke 9 Pro Set</option>
                    <option value="best_of_3">Best of 3 (2 Set Menang)</option>
                    <option value="custom_1_set">Custom 1 Set Target Game</option>
                  </select>
                </div>

                {(ruleDraft.matchFormat === 'best_of_3' || ruleDraft.matchFormat === 'custom_1_set') && (
                  <div>
                    <label htmlFor="match-rule-games" className="block text-xs text-cyan-100/80 mb-1">
                      Target Game per Set
                    </label>
                    <select
                      id="match-rule-games"
                      value={ruleDraft.targetGames}
                      onChange={(e) => {
                        const g = Number(e.target.value);
                        setRuleDraft(
                          normalizeScoringRules({
                            ...ruleDraft,
                            targetGames: g,
                            tiebreakAt: g,
                          })
                        );
                      }}
                      className="w-full min-h-[44px] rounded-xl bg-[#042430] border border-cyan-400/25 px-3 text-sm text-white"
                    >
                      {[3, 4, 5, 6, 7, 8, 9, 10, 12].map((g) => (
                        <option key={g} value={g}>{g} Game (Tie-Break {g}-{g})</option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label htmlFor="match-rule-deuce" className="block text-xs text-cyan-100/80 mb-1">Aturan Deuce (40-40)</label>
                  <select
                    id="match-rule-deuce"
                    value={ruleDraft.deuceMode}
                    onChange={(e) =>
                      setRuleDraft(
                        normalizeScoringRules({
                          ...ruleDraft,
                          deuceMode: e.target.value as DeuceMode,
                        })
                      )
                    }
                    className="w-full min-h-[44px] rounded-xl bg-[#042430] border border-cyan-400/25 px-3 text-sm text-white"
                  >
                    <option value="golden_point">Golden Point</option>
                    <option value="star_point">Star Point (FIP 2026)</option>
                    <option value="advantage">Advantage</option>
                  </select>
                </div>
              </div>
            )}

            <div className="flex justify-end gap-3 pt-1">
              <button
                type="button"
                onClick={() => setRuleMatch(null)}
                className="min-h-[44px] px-4 rounded-xl bg-white/10 text-white text-sm cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                className="min-h-[44px] px-5 rounded-xl bg-[#6FF3F0] text-[#042836] font-bold text-sm cursor-pointer"
              >
                Simpan Aturan Match
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Tournament Reset Confirmation Modal */}
      {resetConfirmMode && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleResetTournament} className="poster-card w-full max-w-md rounded-2xl p-6 space-y-4 border border-red-400/35">
            <h3 className="font-display text-2xl font-bold uppercase text-red-300">
              {resetConfirmMode === 'full'
                ? 'Konfirmasi Reset Semua Data'
                : 'Konfirmasi Reset Kecuali Peserta & Aturan'}
            </h3>
            <p className="text-sm text-cyan-100/85">
              {resetConfirmMode === 'full'
                ? 'Semua peserta, pool, jadwal pertandingan, skor, log audit, dan kategori kustom akan dihapus untuk memulai dari nol. Tindakan ini tidak dapat dibatalkan.'
                : 'Semua jadwal pertandingan, skor, dan undian pool akan dihapus, namun daftar peserta dan aturan game tiap kategori tetap dipertahankan.'}
            </p>
            <div>
              <label htmlFor="reset-reason" className="block text-xs text-cyan-100/80 mb-1">
                Catatan / Alasan (Opsional)
              </label>
              <input
                id="reset-reason"
                type="text"
                value={resetReason}
                onChange={(e) => setResetReason(e.target.value)}
                placeholder="Contoh: Persiapan turnamen baru"
                className="w-full min-h-[44px] rounded-xl bg-[#042430] border border-cyan-400/25 px-3 text-sm text-white"
              />
            </div>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                disabled={resetBusy}
                onClick={() => setResetConfirmMode(null)}
                className="min-h-[44px] px-4 rounded-xl bg-white/10 text-white text-sm cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={resetBusy}
                className={`min-h-[44px] px-5 rounded-xl font-bold text-sm cursor-pointer ${
                  resetConfirmMode === 'full'
                    ? 'bg-red-500 text-white'
                    : 'bg-[#E0A92E] text-[#042836]'
                }`}
              >
                {resetBusy ? 'Memproses...' : 'Ya, Jalankan Reset'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
