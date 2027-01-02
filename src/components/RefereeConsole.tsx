import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Lock,
  RotateCcw,
  Unlock,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  formatPointDisplay,
  formatScoringSummary,
  getCompletedSetSummary,
  getEffectiveMatchRules,
  scorePoint,
  setFirstServer,
} from '../lib/padelScoring';
import type { Category, Match, PointEvent, Team, UserPublic } from '../lib/types';
import { apiRequest } from '../utils/api';

interface RefereeConsoleProps {
  currentUser: UserPublic;
  categories: Category[];
  teams: Team[];
  matches: Match[];
  socketConnected: boolean;
  onStateRefresh: () => void;
}

function getQueueKey(matchId: string) {
  return `bsc_offline_queue_${matchId}`;
}

function getFirstServerKey(matchId: string) {
  return `bsc_offline_first_server_${matchId}`;
}

export const RefereeConsole: React.FC<RefereeConsoleProps> = ({
  currentUser,
  categories,
  teams,
  matches,
  socketConnected,
  onStateRefresh,
}) => {
  const [selectedMatchId, setSelectedMatchId] = useState<string>('');
  const didAutoSelectRef = useRef(false);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [offlineQueue, setOfflineQueue] = useState<PointEvent[]>([]);
  const [pendingFirstServer, setPendingFirstServer] = useState<'A' | 'B' | null>(null);
  const [showFinishModal, setShowFinishModal] = useState(false);
  const [showWoModal, setShowWoModal] = useState(false);
  const [showResetModal, setShowResetModal] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const teamMap = useMemo(() => {
    const m = new Map<string, Team>();
    for (const t of teams) m.set(t.id, t);
    return m;
  }, [teams]);

  const catMap = useMemo(() => {
    const m = new Map<string, Category>();
    for (const c of categories) m.set(c.id, c);
    return m;
  }, [categories]);

  const eligibleMatches = useMemo(() => {
    return matches.filter((m) => {
      if (m.isBye || !m.teamAId || !m.teamBId) return false;
      if (currentUser.role === 'referee' && m.assignedRefereeId && m.assignedRefereeId !== currentUser.id) {
        return false;
      }
      return true;
    });
  }, [matches, currentUser]);

  const availableMatches = useMemo(
    () => eligibleMatches.filter((m) => m.status !== 'finished'),
    [eligibleMatches]
  );

  const finishedMatches = useMemo(
    () => eligibleMatches.filter((m) => m.status === 'finished'),
    [eligibleMatches]
  );

  // Pin initial match strictly once on first load so match/game updates NEVER switch the screen automatically
  useEffect(() => {
    if (didAutoSelectRef.current) return;
    if (availableMatches.length > 0) {
      const claimedByMe = availableMatches.find((m) => m.lockedByUserId === currentUser.id);
      setSelectedMatchId((claimedByMe ?? availableMatches[0]).id);
      didAutoSelectRef.current = true;
    } else if (finishedMatches.length > 0) {
      setSelectedMatchId(finishedMatches[0].id);
      didAutoSelectRef.current = true;
    }
  }, [availableMatches, finishedMatches, currentUser.id]);

  const activeMatch = useMemo(
    () => (selectedMatchId ? matches.find((m) => m.id === selectedMatchId) ?? null : null),
    [matches, selectedMatchId]
  );

  const activeCategory = activeMatch ? catMap.get(activeMatch.categoryId) : undefined;
  const activeRules = getEffectiveMatchRules(activeCategory, activeMatch);

  // Monitor browser online/offline events
  useEffect(() => {
    const goOnline = () => setIsOnline(true);
    const goOffline = () => setIsOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  // Load offline queue when active match changes
  useEffect(() => {
    if (!activeMatch) {
      setOfflineQueue([]);
      setPendingFirstServer(null);
      return;
    }
    try {
      const raw = localStorage.getItem(getQueueKey(activeMatch.id));
      setOfflineQueue(raw ? (JSON.parse(raw) as PointEvent[]) : []);
      const fsRaw = localStorage.getItem(getFirstServerKey(activeMatch.id));
      setPendingFirstServer(fsRaw === 'A' || fsRaw === 'B' ? fsRaw : null);
    } catch {
      setOfflineQueue([]);
      setPendingFirstServer(null);
    }
  }, [activeMatch?.id]);

  // Auto-flush offline queue when connection returns
  useEffect(() => {
    if (!activeMatch || !isOnline || (offlineQueue.length === 0 && !pendingFirstServer)) return;
    let cancelled = false;
    (async () => {
      try {
        if (offlineQueue.length > 0) {
          await apiRequest(`/api/matches/${activeMatch.id}/sync-points`, {
            method: 'POST',
            body: JSON.stringify({
              events: offlineQueue,
              ...(pendingFirstServer ? { firstServer: pendingFirstServer } : {}),
            }),
          });
        } else if (pendingFirstServer) {
          await apiRequest(`/api/matches/${activeMatch.id}/first-server`, {
            method: 'POST',
            body: JSON.stringify({ firstServer: pendingFirstServer }),
          });
        }
        if (!cancelled) {
          localStorage.removeItem(getQueueKey(activeMatch.id));
          localStorage.removeItem(getFirstServerKey(activeMatch.id));
          setOfflineQueue([]);
          setPendingFirstServer(null);
          onStateRefresh();
        }
      } catch {
        // Keep queue until connection succeeds
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isOnline, socketConnected, activeMatch?.id, offlineQueue.length, pendingFirstServer]);

  // Compute effective display score state (server state + any unsynced offline events)
  const effectiveScoreState = useMemo(() => {
    if (!activeMatch) return null;
    let st = activeMatch.scoreState;
    for (const evt of offlineQueue) {
      st = scorePoint(st, evt.team, activeRules, evt.id);
    }
    if (pendingFirstServer) {
      st = setFirstServer(st, pendingFirstServer, activeRules);
    }
    return st;
  }, [activeMatch, offlineQueue, pendingFirstServer, activeRules]);

  const isFinishedMatch = activeMatch?.status === 'finished';

  const isLockedByOther =
    Boolean(activeMatch?.lockedByUserId) &&
    activeMatch?.lockedByUserId !== currentUser.id;

  const hasControl =
    Boolean(activeMatch) &&
    (!activeMatch?.lockedByUserId || activeMatch?.lockedByUserId === currentUser.id);

  const canScore = hasControl && !isFinishedMatch;

  async function handleClaim(force = false) {
    if (!activeMatch) return;
    setError(null);
    setBusy(true);
    try {
      await apiRequest(`/api/matches/${activeMatch.id}/claim`, {
        method: 'POST',
        body: JSON.stringify({ force }),
      });
      onStateRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengambil kendali pertandingan.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRelease() {
    if (!activeMatch) return;
    setError(null);
    try {
      await apiRequest(`/api/matches/${activeMatch.id}/release`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      onStateRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal melepas kunci.');
    }
  }

  async function handleSetFirstServer(firstServer: 'A' | 'B') {
    if (!activeMatch || isFinishedMatch || effectiveScoreState?.isFinished) return;
    setError(null);
    if (!isOnline) {
      setPendingFirstServer(firstServer);
      localStorage.setItem(getFirstServerKey(activeMatch.id), firstServer);
      return;
    }
    setBusy(true);
    try {
      await apiRequest(`/api/matches/${activeMatch.id}/first-server`, {
        method: 'POST',
        body: JSON.stringify({ firstServer }),
      });
      localStorage.removeItem(getFirstServerKey(activeMatch.id));
      setPendingFirstServer(null);
      onStateRefresh();
    } catch (err) {
      const status = (err as { status?: number })?.status;
      if (!status) {
        setPendingFirstServer(firstServer);
        localStorage.setItem(getFirstServerKey(activeMatch.id), firstServer);
      } else {
        setError(err instanceof Error ? err.message : 'Gagal mengatur pasangan servis pertama.');
      }
    } finally {
      setBusy(false);
    }
  }

  async function handlePoint(team: 'A' | 'B') {
    if (!activeMatch || !effectiveScoreState || effectiveScoreState.isFinished || isFinishedMatch) return;
    setError(null);
    const eventId = `pt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const evt: PointEvent = { id: eventId, team, timestamp: Date.now() };

    if (!isOnline) {
      const nextQueue = [...offlineQueue, evt];
      setOfflineQueue(nextQueue);
      localStorage.setItem(getQueueKey(activeMatch.id), JSON.stringify(nextQueue));
      return;
    }

    try {
      await apiRequest(`/api/matches/${activeMatch.id}/point`, {
        method: 'POST',
        body: JSON.stringify({ team, eventId }),
      });
      onStateRefresh();
    } catch (err) {
      // Fallback to offline queue if network error (no HTTP status)
      const status = (err as { status?: number })?.status;
      if (!status) {
        const nextQueue = [...offlineQueue, evt];
        setOfflineQueue(nextQueue);
        localStorage.setItem(getQueueKey(activeMatch.id), JSON.stringify(nextQueue));
      } else {
        setError(err instanceof Error ? err.message : 'Gagal mencatat poin.');
      }
    }
  }

  async function handleUndo() {
    if (!activeMatch || isFinishedMatch) return;
    setError(null);
    if (offlineQueue.length > 0) {
      const nextQueue = offlineQueue.slice(0, -1);
      setOfflineQueue(nextQueue);
      if (nextQueue.length === 0) localStorage.removeItem(getQueueKey(activeMatch.id));
      else localStorage.setItem(getQueueKey(activeMatch.id), JSON.stringify(nextQueue));
      return;
    }
    try {
      await apiRequest(`/api/matches/${activeMatch.id}/undo`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      onStateRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal melakukan Undo.');
    }
  }

  async function handleFinishMatch() {
    if (!activeMatch) return;
    setError(null);
    try {
      await apiRequest(`/api/matches/${activeMatch.id}/finish`, {
        method: 'POST',
        body: JSON.stringify({ forceFinish: true }),
      });
      setShowFinishModal(false);
      onStateRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menutup pertandingan.');
    }
  }

  async function handleWalkover(winner: 'A' | 'B') {
    if (!activeMatch) return;
    setError(null);
    try {
      await apiRequest(`/api/matches/${activeMatch.id}/walkover`, {
        method: 'POST',
        body: JSON.stringify({ winner, reason: 'Walkover dicatat wasit' }),
      });
      setShowWoModal(false);
      onStateRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mencatat Walkover.');
    }
  }

  async function handleAdminResetMatch() {
    if (!activeMatch || currentUser.role !== 'admin') return;
    setError(null);
    setBusy(true);
    try {
      await apiRequest(`/api/matches/${activeMatch.id}/reset`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Ulangi match dari konsol wasit (Admin)' }),
      });
      localStorage.removeItem(getQueueKey(activeMatch.id));
      localStorage.removeItem(getFirstServerKey(activeMatch.id));
      setOfflineQueue([]);
      setPendingFirstServer(null);
      setShowResetModal(false);
      onStateRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengulangi pertandingan.');
    } finally {
      setBusy(false);
    }
  }

  const tA = activeMatch?.teamAId ? teamMap.get(activeMatch.teamAId) : undefined;
  const tB = activeMatch?.teamBId ? teamMap.get(activeMatch.teamBId) : undefined;
  const pts = effectiveScoreState
    ? formatPointDisplay(effectiveScoreState, activeRules)
    : { a: '0', b: '0', label: '' };

  return (
    <div className="space-y-6">
      {/* Header + Connection Status */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-3xl font-bold uppercase tracking-wide text-white">
            Konsol Wasit — Live Score
          </h2>
          <p className="text-sm text-cyan-100/75">
            Masuk sebagai {currentUser.name} ({currentUser.role === 'admin' ? 'Admin' : 'Wasit'})
          </p>
        </div>

        <div
          className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold border ${
            isOnline && socketConnected
              ? 'bg-emerald-950/60 border-emerald-400/40 text-emerald-200'
              : 'bg-amber-950/70 border-amber-400/50 text-amber-200'
          }`}
        >
          {isOnline && socketConnected ? (
            <>
              <Wifi className="w-4 h-4" />
              <span>Online · Realtime Aktif</span>
            </>
          ) : (
            <>
              <WifiOff className="w-4 h-4" />
              <span>
                Offline ({offlineQueue.length} poin antre lokal)
              </span>
            </>
          )}
        </div>
      </div>

      {/* Match Selector */}
      <div className="poster-card rounded-2xl p-4 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label htmlFor="ref-match-select" className="block text-xs font-semibold uppercase tracking-wider text-cyan-100/75">
            Pilih Pertandingan Lapangan (Pindah Manual)
          </label>
          <span className="text-[11px] text-cyan-100/60">
            Pertandingan tidak akan berganti otomatis saat game atau match selesai
          </span>
        </div>
        {eligibleMatches.length === 0 ? (
          <p className="text-sm text-cyan-100/70 py-2">
            Semua pertandingan aktif telah selesai atau belum dijadwalkan.
          </p>
        ) : (
          <>
            <select
              id="ref-match-select"
              value={activeMatch?.id ?? ''}
              onChange={(e) => {
                didAutoSelectRef.current = true;
                setSelectedMatchId(e.target.value);
                setError(null);
              }}
              className="w-full min-h-[48px] rounded-xl bg-[#042430] border border-cyan-400/30 px-3.5 text-sm text-white"
            >
              {!activeMatch && (
                <option value="">-- Pilih Pertandingan --</option>
              )}
              {availableMatches.length > 0 && (
                <optgroup label="Pertandingan Aktif / Terjadwal">
                  {availableMatches.map((m) => {
                    const c = catMap.get(m.categoryId);
                    const teamAName = (m.teamAId && teamMap.get(m.teamAId)?.name) || m.teamALabel || 'Tim A';
                    const teamBName = (m.teamBId && teamMap.get(m.teamBId)?.name) || m.teamBLabel || 'Tim B';
                    return (
                      <option key={m.id} value={m.id}>
                        Lap. {m.courtNumber ?? '-'} · {c?.name} · {teamAName} vs {teamBName}{' '}
                        {m.lockedByName ? `[Dipegang: ${m.lockedByName}]` : ''}
                      </option>
                    );
                  })}
                </optgroup>
              )}
              {finishedMatches.length > 0 && (
                <optgroup label="Sudah Selesai">
                  {finishedMatches.map((m) => {
                    const c = catMap.get(m.categoryId);
                    const teamAName = (m.teamAId && teamMap.get(m.teamAId)?.name) || m.teamALabel || 'Tim A';
                    const teamBName = (m.teamBId && teamMap.get(m.teamBId)?.name) || m.teamBLabel || 'Tim B';
                    return (
                      <option key={m.id} value={m.id}>
                        [SELESAI] Lap. {m.courtNumber ?? '-'} · {c?.name} · {teamAName} vs {teamBName}
                      </option>
                    );
                  })}
                </optgroup>
              )}
            </select>
            {availableMatches.length === 0 && (
              <p className="text-xs text-emerald-300/80 pt-1">
                Semua pertandingan aktif sudah selesai.
              </p>
            )}
          </>
        )}
      </div>

      {error && (
        <div role="alert" className="rounded-xl bg-red-950/60 border border-red-400/40 px-4 py-3 text-sm text-red-200">
          {error}
        </div>
      )}

      {activeMatch && effectiveScoreState && (
        <div className="poster-card rounded-3xl p-5 sm:p-6 space-y-6">
          {/* Lock & Rules Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
            <div className="text-xs sm:text-sm text-cyan-100/80">
              <span className="font-bold text-[#E0A92E]">
                Lapangan {activeMatch.courtNumber ?? '-'}
              </span>{' '}
              · {activeCategory?.name} · {activeMatch.roundLabel} ·{' '}
              <span className="text-[#6FF3F0]">
                {formatScoringSummary(activeRules)}
              </span>
            </div>

            <div className="flex items-center gap-2">
              {isFinishedMatch ? (
                <span className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500/20 border border-emerald-400/40 px-3 py-2 text-xs font-bold text-emerald-200">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Pertandingan Selesai</span>
                </span>
              ) : isLockedByOther ? (
                <>
                  <span className="text-xs text-amber-300 inline-flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5" />
                    Dipegang {activeMatch.lockedByName}
                  </span>
                  {currentUser.role === 'admin' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleClaim(true)}
                      className="min-h-[40px] px-3 rounded-xl bg-amber-500 text-[#042836] text-xs font-bold cursor-pointer"
                    >
                      Ambil Paksa (Admin)
                    </button>
                  )}
                </>
              ) : activeMatch.lockedByUserId === currentUser.id ? (
                <button
                  type="button"
                  onClick={handleRelease}
                  className="min-h-[40px] px-3 rounded-xl bg-white/10 text-cyan-100 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Unlock className="w-3.5 h-3.5" />
                  <span>Lepas Kunci</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleClaim(false)}
                  className="min-h-[40px] px-4 rounded-xl bg-[#6FF3F0] text-[#042836] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>Ambil Kendali Lapangan</span>
                </button>
              )}
              {currentUser.role === 'admin' &&
                (activeMatch.status !== 'scheduled' ||
                  effectiveScoreState.sets.length > 0 ||
                  effectiveScoreState.gameA > 0 ||
                  effectiveScoreState.gameB > 0 ||
                  effectiveScoreState.pointLog.length > 0) && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setShowResetModal(true)}
                    className="min-h-[40px] px-3 rounded-xl bg-red-500/15 hover:bg-red-500/25 border border-red-400/40 text-red-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Ulangi Match (0-0)</span>
                  </button>
                )}
            </div>
          </div>

          {/* Match Finished / Ready-to-Close Banner */}
          {isFinishedMatch ? (
            <div className="rounded-xl bg-emerald-500/15 border border-emerald-400/45 px-4 py-3 flex items-center gap-2.5 text-sm font-medium text-emerald-100">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-300" />
              <span>
                Pertandingan selesai (Skor: <strong>{getCompletedSetSummary(effectiveScoreState)}</strong>).
                Pilih pertandingan berikutnya di daftar atas secara manual jika siap pindah match.
              </span>
            </div>
          ) : effectiveScoreState.isFinished ? (
            <div className="rounded-xl bg-[#E0A92E]/15 border border-[#E0A92E]/50 px-4 py-3 flex items-center gap-2.5 text-sm font-medium text-[#FCE596]">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-[#E0A92E]" />
              <span>
                Skor set sudah tercapai. Tekan <strong>Tutup &amp; Simpan Pertandingan</strong> untuk menyimpan hasil, lalu pilih match berikutnya secara manual.
              </span>
            </div>
          ) : null}

          {/* Side-Switch Banner */}
          {effectiveScoreState.sideSwitchNeeded && !isFinishedMatch && (
            <div className="rounded-xl bg-[#6FF3F0]/15 border border-[#6FF3F0]/50 px-4 py-3 flex items-center gap-2.5 text-sm font-semibold text-[#6FF3F0]">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{effectiveScoreState.sideSwitchMessage}</span>
            </div>
          )}

          {/* First Server Selector */}
          <div className="rounded-2xl bg-[#042430]/70 border border-white/10 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-cyan-100/80">
                Servis Pertama
              </span>
              <span className="text-[11px] text-cyan-100/60">
                {effectiveScoreState.pointLog.length === 0
                  ? 'Pilih pasangan yang servis di game pembuka'
                  : 'Rotasi servis otomatis bergilir setiap selesai game'}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={!canScore || effectiveScoreState.isFinished || busy}
                onClick={() => handleSetFirstServer('A')}
                aria-pressed={effectiveScoreState.firstServer === 'A'}
                className={`min-h-[44px] rounded-xl px-3 py-2 text-xs sm:text-sm font-bold border transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 ${
                  effectiveScoreState.firstServer === 'A'
                    ? 'bg-[#E0A92E] border-[#F3C44E] text-[#042836] shadow-sm'
                    : 'bg-white/5 border-white/15 text-cyan-100/85 hover:bg-white/10'
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    effectiveScoreState.firstServer === 'A' ? 'bg-[#042836]' : 'bg-[#E0A92E]/75'
                  }`}
                />
                <span className="truncate">
                  Tim A: {tA?.name ?? activeMatch.teamALabel}
                </span>
              </button>
              <button
                type="button"
                disabled={!canScore || effectiveScoreState.isFinished || busy}
                onClick={() => handleSetFirstServer('B')}
                aria-pressed={effectiveScoreState.firstServer === 'B'}
                className={`min-h-[44px] rounded-xl px-3 py-2 text-xs sm:text-sm font-bold border transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 ${
                  effectiveScoreState.firstServer === 'B'
                    ? 'bg-[#6FF3F0] border-[#95F7F5] text-[#042836] shadow-sm'
                    : 'bg-white/5 border-white/15 text-cyan-100/85 hover:bg-white/10'
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    effectiveScoreState.firstServer === 'B' ? 'bg-[#042836]' : 'bg-[#6FF3F0]/75'
                  }`}
                />
                <span className="truncate">
                  Tim B: {tB?.name ?? activeMatch.teamBLabel}
                </span>
              </button>
            </div>
          </div>

          {/* Big Scoreboard Readout */}
          <div className="grid grid-cols-2 gap-4 text-center">
            <div
              className={`rounded-2xl p-4 border ${
                effectiveScoreState.server === 'A'
                  ? 'bg-[#073E52] border-[#E0A92E]'
                  : 'bg-[#042430]/80 border-white/10'
              }`}
            >
              <div className="text-xs text-cyan-100/70 mb-1">
                {effectiveScoreState.server === 'A' ? '● SERVIS TIM A' : 'TIM A'}
              </div>
              <div className="font-display text-2xl font-bold text-white truncate">
                {tA?.name ?? activeMatch.teamALabel}
              </div>
              <div className="mt-3 flex items-center justify-center gap-3 tabular-score">
                <div className="text-sm text-cyan-100/75">
                  Game <span className="block text-2xl font-bold text-white">{effectiveScoreState.gameA}</span>
                </div>
                <div className="px-4 py-2 rounded-xl bg-[#E0A92E] text-[#042836] text-4xl font-extrabold min-w-[76px]">
                  {pts.a}
                </div>
              </div>
            </div>

            <div
              className={`rounded-2xl p-4 border ${
                effectiveScoreState.server === 'B'
                  ? 'bg-[#073E52] border-[#E0A92E]'
                  : 'bg-[#042430]/80 border-white/10'
              }`}
            >
              <div className="text-xs text-cyan-100/70 mb-1">
                {effectiveScoreState.server === 'B' ? '● SERVIS TIM B' : 'TIM B'}
              </div>
              <div className="font-display text-2xl font-bold text-white truncate">
                {tB?.name ?? activeMatch.teamBLabel}
              </div>
              <div className="mt-3 flex items-center justify-center gap-3 tabular-score">
                <div className="text-sm text-cyan-100/75">
                  Game <span className="block text-2xl font-bold text-white">{effectiveScoreState.gameB}</span>
                </div>
                <div className="px-4 py-2 rounded-xl bg-[#E0A92E] text-[#042836] text-4xl font-extrabold min-w-[76px]">
                  {pts.b}
                </div>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between text-xs sm:text-sm text-cyan-100/80 px-1">
            <span>Skor Set: {getCompletedSetSummary(effectiveScoreState)}</span>
            {pts.label && (
              <span className="font-bold text-[#E0A92E]">{pts.label}</span>
            )}
          </div>

          {/* Two Huge Thumb-Friendly Point Buttons */}
          <div className="grid grid-cols-2 gap-4">
            <button
              type="button"
              disabled={!canScore || effectiveScoreState.isFinished}
              onClick={() => handlePoint('A')}
              className="min-h-[96px] rounded-2xl bg-[#E0A92E] hover:bg-[#F3C44E] active:scale-[0.98] text-[#042836] font-display text-2xl sm:text-3xl font-extrabold uppercase tracking-wide transition-transform disabled:opacity-40 cursor-pointer px-3"
            >
              + Poin Tim A
            </button>
            <button
              type="button"
              disabled={!canScore || effectiveScoreState.isFinished}
              onClick={() => handlePoint('B')}
              className="min-h-[96px] rounded-2xl bg-[#6FF3F0] hover:bg-[#95F7F5] active:scale-[0.98] text-[#042836] font-display text-2xl sm:text-3xl font-extrabold uppercase tracking-wide transition-transform disabled:opacity-40 cursor-pointer px-3"
            >
              + Poin Tim B
            </button>
          </div>

          {/* Secondary Referee Actions */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/10">
            <div className="flex gap-2">
              <button
                type="button"
                disabled={!canScore}
                onClick={handleUndo}
                className="min-h-[48px] px-4 rounded-xl bg-white/10 hover:bg-white/15 text-white font-semibold text-sm inline-flex items-center gap-2 disabled:opacity-40 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Undo</span>
              </button>

              <button
                type="button"
                disabled={!canScore}
                onClick={() => setShowWoModal(true)}
                className="min-h-[48px] px-4 rounded-xl bg-white/10 hover:bg-white/15 text-cyan-100 font-medium text-sm disabled:opacity-40 cursor-pointer"
              >
                Catat W.O.
              </button>
            </div>

            <button
              type="button"
              disabled={!canScore}
              onClick={() => setShowFinishModal(true)}
              className={`min-h-[48px] px-5 rounded-xl font-bold text-sm inline-flex items-center gap-2 disabled:opacity-40 cursor-pointer ${
                effectiveScoreState.isFinished && !isFinishedMatch
                  ? 'bg-emerald-400 text-[#042836]'
                  : 'bg-[#042430] border border-emerald-400/50 text-emerald-300'
              }`}
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>Tutup & Simpan Pertandingan</span>
            </button>
          </div>
        </div>
      )}

      {/* Confirm Finish Modal */}
      {showFinishModal && activeMatch && effectiveScoreState && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4" role="dialog" aria-modal="true">
          <div className="poster-card w-full max-w-md rounded-2xl p-6 space-y-4">
            <h3 className="font-display text-2xl font-bold uppercase text-white">
              Konfirmasi Tutup Pertandingan
            </h3>
            <p className="text-sm text-cyan-100/80">
              Skor akhir: <strong className="text-[#E0A92E]">{getCompletedSetSummary(effectiveScoreState)}</strong>.
              Setelah ditutup, klasemen dan bagan langsung diperbarui. Koreksi selanjutnya hanya dapat dilakukan oleh Admin.
            </p>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setShowFinishModal(false)}
                className="min-h-[44px] px-4 rounded-xl bg-white/10 text-white text-sm cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleFinishMatch}
                className="min-h-[44px] px-5 rounded-xl bg-[#E0A92E] text-[#042836] font-bold text-sm cursor-pointer"
              >
                Ya, Tutup Pertandingan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Walkover Modal */}
      {showWoModal && activeMatch && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4" role="dialog" aria-modal="true">
          <div className="poster-card w-full max-w-md rounded-2xl p-6 space-y-4">
            <h3 className="font-display text-2xl font-bold uppercase text-white">
              Catat Walkover (W.O.)
            </h3>
            <p className="text-sm text-cyan-100/80">
              Pilih tim pemenang W.O. (dicatat {activeRules.targetGames}-0 sesuai target game):
            </p>
            <div className="grid grid-cols-1 gap-2.5">
              <button
                type="button"
                onClick={() => handleWalkover('A')}
                className="min-h-[48px] px-4 rounded-xl bg-[#E0A92E] text-[#042836] font-bold text-sm cursor-pointer"
              >
                Menang W.O.: {tA?.name ?? activeMatch.teamALabel}
              </button>
              <button
                type="button"
                onClick={() => handleWalkover('B')}
                className="min-h-[48px] px-4 rounded-xl bg-[#6FF3F0] text-[#042836] font-bold text-sm cursor-pointer"
              >
                Menang W.O.: {tB?.name ?? activeMatch.teamBLabel}
              </button>
            </div>
            <button
              type="button"
              onClick={() => setShowWoModal(false)}
              className="w-full min-h-[44px] rounded-xl bg-white/10 text-white text-sm cursor-pointer"
            >
              Batal
            </button>
          </div>
        </div>
      )}

      {/* Admin Repeat Match Modal */}
      {showResetModal && activeMatch && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4" role="dialog" aria-modal="true">
          <div className="poster-card w-full max-w-md rounded-2xl p-6 space-y-4 border border-red-400/35">
            <h3 className="font-display text-2xl font-bold uppercase text-red-300">
              Ulangi Pertandingan (0-0)
            </h3>
            <p className="text-sm text-cyan-100/85 leading-relaxed">
              Pertandingan <strong>{tA?.name ?? activeMatch.teamALabel}</strong> vs{' '}
              <strong>{tB?.name ?? activeMatch.teamBLabel}</strong> akan direset kembali ke skor <strong>0-0</strong> dan status <strong>Terjadwal</strong>.
              {activeMatch.stage === 'knockout'
                ? ' Slot pemenang/kalah di babak lanjutan juga akan dibersihkan otomatis.'
                : ''}
            </p>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                disabled={busy}
                onClick={() => setShowResetModal(false)}
                className="min-h-[44px] px-4 rounded-xl bg-white/10 text-white text-sm cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleAdminResetMatch}
                className="min-h-[44px] px-5 rounded-xl bg-red-500 hover:bg-red-600 text-white font-bold text-sm cursor-pointer"
              >
                {busy ? 'Mereset...' : 'Ya, Ulangi ke 0-0'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
