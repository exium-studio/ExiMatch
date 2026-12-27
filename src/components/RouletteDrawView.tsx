import React, { useEffect, useMemo, useRef, useState } from 'react';
import confetti from 'canvas-confetti';
import {
  GitBranch,
  List,
  Maximize2,
  Minimize2,
  Play,
  RotateCcw,
  Sparkles,
  Target,
  Zap,
} from 'lucide-react';
import { generateKnockoutBracket, groupKnockoutMatches } from '../lib/bracket';
import {
  buildKnockoutEntriesFromDraw,
  buildKnockoutInitialPlan,
  computeSuspenseProgress,
  filterAuditLogsDuringSpin,
  getNextPoolSlot,
  maskActiveSpinTeams,
  type KnockoutSlotInfo,
} from '../lib/roulette';
import type { AuditLog, Category, DrawSpinPayload, Match, Team } from '../lib/types';
import { apiRequest, playTickSound, playWinChime } from '../utils/api';
import { TournamentBracketTree } from './KnockoutBracketTree';

interface RouletteDrawViewProps {
  categories: Category[];
  teams: Team[];
  auditLogs: AuditLog[];
  lastDraw: DrawSpinPayload | null;
  isAdmin: boolean;
  onStateRefresh: () => void;
}

const SLICE_COLORS = [
  '#0B556B',
  '#073E50',
  '#0E6B83',
  '#053140',
  '#117A91',
  '#094B5E',
];

const SPIN_DURATION_MS = 5600;
const EXTRA_TURNS = Math.PI * 2 * 7;

export const RouletteDrawView: React.FC<RouletteDrawViewProps> = ({
  categories,
  teams,
  auditLogs,
  lastDraw,
  isAdmin,
  onStateRefresh,
}) => {
  const [selectedCatId, setSelectedCatId] = useState<string>(categories[0]?.id ?? '');
  const [koViewMode, setKoViewMode] = useState<'tree' | 'list'>('tree');
  const [spinPhase, setSpinPhase] = useState<'idle' | 'fast' | 'slowdown'>('idle');
  const [isRevealed, setIsRevealed] = useState(false);
  const [autoSpinning, setAutoSpinning] = useState(false);
  const [projectorMode, setProjectorMode] = useState(false);
  const [resetReason, setResetReason] = useState('');
  const [showResetModal, setShowResetModal] = useState(false);
  const [bannerResult, setBannerResult] = useState<DrawSpinPayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pointerRef = useRef<HTMLDivElement | null>(null);
  const angleRef = useRef<number>(0);
  const animRef = useRef<number | null>(null);
  const lastProcessedDrawIdRef = useRef<string | null>(lastDraw?.id ?? null);
  const autoSpinStopRef = useRef<boolean>(false);
  const isRequestingRef = useRef<boolean>(false);
  const latestPropsRef = useRef<{ teams: Team[]; auditLogs: AuditLog[] }>({
    teams,
    auditLogs,
  });
  latestPropsRef.current = { teams, auditLogs };
  const idleSnapshotRef = useRef<{ teams: Team[]; auditLogs: AuditLog[] }>({
    teams,
    auditLogs,
  });
  const spinDoneResolveRef = useRef<(() => void) | null>(null);
  const activeSpinPromiseRef = useRef<Promise<void> | null>(null);

  const isSpinning = spinPhase !== 'idle';
  const category = categories.find((c) => c.id === selectedCatId) ?? categories[0];

  // Freeze Pool & Audit Log views while an active spin is requesting or animating
  const hasPendingUnprocessedDraw = Boolean(
    lastDraw &&
      lastDraw.categoryId === category?.id &&
      lastDraw.id !== lastProcessedDrawIdRef.current
  );
  const hideInFlightResult = isSpinning || isRequestingRef.current || hasPendingUnprocessedDraw;

  useEffect(() => {
    if (!hideInFlightResult) {
      idleSnapshotRef.current = { teams, auditLogs };
    }
  }, [hideInFlightResult, teams, auditLogs]);

  const rawDisplayTeams = hideInFlightResult ? idleSnapshotRef.current.teams : teams;
  const displayTeams = useMemo(
    () =>
      maskActiveSpinTeams(
        rawDisplayTeams,
        bannerResult ?? lastDraw ?? null,
        !hideInFlightResult
      ),
    [rawDisplayTeams, bannerResult, lastDraw, hideInFlightResult]
  );

  const rawDisplayLogs = hideInFlightResult ? idleSnapshotRef.current.auditLogs : auditLogs;
  const displayAuditLogs = useMemo(
    () =>
      filterAuditLogsDuringSpin(
        rawDisplayLogs,
        bannerResult ?? lastDraw ?? null,
        !hideInFlightResult
      ),
    [rawDisplayLogs, bannerResult, lastDraw, hideInFlightResult]
  );

  const categoryTeams = useMemo(
    () => (category ? displayTeams.filter((t) => t.categoryId === category.id) : []),
    [category, displayTeams]
  );

  const drawnTeams = useMemo(
    () => categoryTeams.filter((t) => t.pool !== null),
    [categoryTeams]
  );

  const undrawnTeams = useMemo(
    () => categoryTeams.filter((t) => t.pool === null),
    [categoryTeams]
  );

  const wheelItems = useMemo(() => {
    if (bannerResult && isSpinning && bannerResult.categoryId === category?.id) {
      return bannerResult.wheelEntries;
    }
    const seeded = undrawnTeams
      .filter((t) => t.seed !== null)
      .sort((a, b) => (a.seed ?? 999) - (b.seed ?? 999));
    const list = seeded.length > 0 ? seeded : undrawnTeams;
    return list.map((t) => ({
      id: t.id,
      label: t.seed ? `[S${t.seed}] ${t.name}` : t.name,
    }));
  }, [undrawnTeams, bannerResult, isSpinning, category?.id]);

  const poolLetters = useMemo(() => {
    if (!category) return ['A', 'B'];
    const count = category.format === 'knockout' ? 1 : Math.max(1, category.poolCount);
    return Array.from({ length: count }, (_, i) => String.fromCharCode(65 + i));
  }, [category]);

  const isKnockoutMode = category?.format === 'knockout';

  const koPlan = useMemo(
    () =>
      isKnockoutMode && category
        ? buildKnockoutInitialPlan(categoryTeams, category.drawMode)
        : null,
    [isKnockoutMode, category, categoryTeams]
  );

  const upcomingPoolSlot = useMemo(
    () =>
      !isKnockoutMode && undrawnTeams.length > 0
        ? getNextPoolSlot(poolLetters, drawnTeams)
        : null,
    [isKnockoutMode, undrawnTeams.length, poolLetters, drawnTeams]
  );

  const activeTargetTurn =
    !isKnockoutMode &&
    isSpinning &&
    bannerResult &&
    bannerResult.categoryId === category?.id
      ? {
          pool: bannerResult.pool,
          position: bannerResult.poolPosition,
          slotCode: `${bannerResult.pool}${bannerResult.poolPosition}`,
        }
      : upcomingPoolSlot;

  const activeKoTurn =
    isKnockoutMode && isSpinning && bannerResult && bannerResult.categoryId === category?.id
      ? {
          matchNumber: koPlan?.nextTurn?.matchNumber ?? 1,
          side: koPlan?.nextTurn?.side ?? 'A',
          rank: bannerResult.poolPosition,
          slotCode: `#${bannerResult.poolPosition}`,
          label: bannerResult.bracketSlotLabel ?? `Slot #${bannerResult.poolPosition}`,
          opponentLabel: koPlan?.nextTurn?.opponentLabel ?? '',
        }
      : koPlan?.nextTurn ?? null;

  const categoryTeamMap = useMemo(() => {
    const map = new Map<string, Team>();
    for (const t of categoryTeams) map.set(t.id, t);
    return map;
  }, [categoryTeams]);

  const koTreeData = useMemo(() => {
    if (!isKnockoutMode || !category) {
      return { mainBracketRounds: [], thirdPlaceMatch: null as Match | null };
    }
    const entries = buildKnockoutEntriesFromDraw(categoryTeams, category.drawMode);
    if (entries.length < 2) {
      return { mainBracketRounds: [], thirdPlaceMatch: null as Match | null };
    }
    const previewMatches = generateKnockoutBracket({
      categoryId: category.id,
      entries,
      hasThirdPlaceMatch: category.hasThirdPlaceMatch,
    });
    return groupKnockoutMatches(previewMatches);
  }, [isKnockoutMode, category, categoryTeams]);

  const activeTreeDrawSlot =
    isKnockoutMode && activeKoTurn
      ? {
          roundNumber: 1,
          matchPosition: activeKoTurn.matchNumber,
          side: activeKoTurn.side,
          isSpinning,
        }
      : null;

  const highlightedKoTeamId =
    isKnockoutMode && !isSpinning && isRevealed && bannerResult?.categoryId === category?.id
      ? bannerResult.selectedTeamId
      : null;

  // Cleanup animation on unmount
  useEffect(() => {
    return () => {
      if (animRef.current) cancelAnimationFrame(animRef.current);
      if (spinDoneResolveRef.current) {
        spinDoneResolveRef.current();
        spinDoneResolveRef.current = null;
      }
      activeSpinPromiseRef.current = null;
    };
  }, []);

  // Draw canvas wheel whenever angle or wheelItems change
  const drawWheel = (entries: Array<{ id: string; label: string }>, currentAngle: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const size = canvas.width;
    const cx = size / 2;
    const cy = size / 2;
    const radius = size / 2 - 14;

    ctx.clearRect(0, 0, size, size);

    // Outer cyan glow ring
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, radius + 6, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(111, 243, 240, 0.55)';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.restore();

    if (entries.length === 0) {
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fillStyle = '#053140';
      ctx.fill();
      ctx.fillStyle = '#E0A92E';
      ctx.font = 'bold 20px "Barlow Condensed", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('SEMUA PESERTA TERUNDI', cx, cy);
      return;
    }

    const sliceAngle = (Math.PI * 2) / entries.length;
    for (let i = 0; i < entries.length; i++) {
      const start = currentAngle + i * sliceAngle;
      const end = start + sliceAngle;

      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, radius, start, end);
      ctx.closePath();
      ctx.fillStyle = SLICE_COLORS[i % SLICE_COLORS.length];
      ctx.fill();
      ctx.strokeStyle = 'rgba(224, 169, 46, 0.45)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Label (clamped between outer rim and center hub so it never overlaps BSC badge)
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(start + sliceAngle / 2);
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#FFFFFF';
      ctx.font =
        entries.length > 10
          ? '600 12px "Plus Jakarta Sans", sans-serif'
          : '600 14px "Plus Jakarta Sans", sans-serif';
      const label =
        entries[i].label.length > 17 ? entries[i].label.slice(0, 16) + '…' : entries[i].label;
      const maxLabelWidth = Math.max(40, radius - 58);
      ctx.fillText(label, radius - 16, 0, maxLabelWidth);
      ctx.restore();
    }

    // Center hub
    ctx.beginPath();
    ctx.arc(cx, cy, 30, 0, Math.PI * 2);
    ctx.fillStyle = '#E0A92E';
    ctx.fill();
    ctx.strokeStyle = '#042836';
    ctx.lineWidth = 4;
    ctx.stroke();

    ctx.fillStyle = '#042836';
    ctx.font = 'bold 16px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('BSC', cx, cy);
  };

  useEffect(() => {
    if (!isSpinning) {
      drawWheel(wheelItems, angleRef.current);
    }
  }, [wheelItems, isSpinning]);

  // Animate spin whenever a new DrawSpinPayload arrives from server/Socket.IO
  useEffect(() => {
    if (!lastDraw || lastDraw.id === lastProcessedDrawIdRef.current) return;
    if (lastDraw.categoryId !== category?.id) return;

    lastProcessedDrawIdRef.current = lastDraw.id;
    animateSpinToResult(lastDraw);
  }, [lastDraw, category?.id]);

  function animateSpinToResult(draw: DrawSpinPayload): Promise<void> {
    if (animRef.current) cancelAnimationFrame(animRef.current);
    if (spinDoneResolveRef.current) {
      spinDoneResolveRef.current();
      spinDoneResolveRef.current = null;
    }

    const entries = draw.wheelEntries;
    if (!entries || entries.length === 0) return Promise.resolve();

    setIsRevealed(false);
    setSpinPhase('fast');
    setBannerResult(draw);

    const sliceAngle = (Math.PI * 2) / entries.length;
    const targetMod = -Math.PI / 2 - (draw.winningIndex + 0.5) * sliceAngle;
    const current = angleRef.current;
    let delta = ((targetMod - current) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
    delta += EXTRA_TURNS;

    const startAngle = current;
    const finalAngle = current + delta;
    const startTime = performance.now();
    let lastSliceIdx = -1;
    let enteredSlowdown = false;
    let pegKick = 0;

    const promise = new Promise<void>((resolve) => {
      spinDoneResolveRef.current = resolve;

      const step = (now: number) => {
        const elapsed = now - startTime;
        const t = Math.min(1, elapsed / SPIN_DURATION_MS);
        const eased = computeSuspenseProgress(t);
        const curAngle = startAngle + delta * eased;
        angleRef.current = curAngle;
        drawWheel(entries, curAngle);

        if (!enteredSlowdown && t >= 0.56) {
          enteredSlowdown = true;
          setSpinPhase('slowdown');
        }

        // Tick sound & peg deflection on each slice boundary crossing
        const normalized = (((-Math.PI / 2 - curAngle) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
        const curSliceIdx = Math.floor(normalized / sliceAngle);
        if (curSliceIdx !== lastSliceIdx) {
          lastSliceIdx = curSliceIdx;
          pegKick = 1;
          playTickSound(0.88 + 0.28 * (1 - t));
        } else {
          pegKick *= 0.82;
        }

        if (pointerRef.current) {
          const tiltDeg = pegKick > 0.02 ? -(pegKick * 16).toFixed(1) : '0';
          pointerRef.current.style.transform = `translateX(-50%) rotate(${tiltDeg}deg)`;
        }

        if (t < 1) {
          animRef.current = requestAnimationFrame(step);
        } else {
          if (pointerRef.current) {
            pointerRef.current.style.transform = 'translateX(-50%) rotate(0deg)';
          }
          angleRef.current = finalAngle;
          isRequestingRef.current = false;
          setSpinPhase('idle');
          setIsRevealed(true);
          playWinChime();
          confetti({
            particleCount: 75,
            spread: 78,
            origin: { y: 0.6 },
            colors: ['#E0A92E', '#6FF3F0', '#FFFFFF'],
          });
          onStateRefresh();
          activeSpinPromiseRef.current = null;
          if (spinDoneResolveRef.current) {
            const done = spinDoneResolveRef.current;
            spinDoneResolveRef.current = null;
            done();
          }
        }
      };

      animRef.current = requestAnimationFrame(step);
    });

    activeSpinPromiseRef.current = promise;
    return promise;
  }

  async function handleSpinOnce() {
    if (!category || isSpinning) return;
    setError(null);
    idleSnapshotRef.current = latestPropsRef.current;
    isRequestingRef.current = true;
    setIsRevealed(false);
    try {
      const res = await apiRequest<{ draw: DrawSpinPayload }>(
        `/api/categories/${category.id}/draw/spin`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      if (res.draw.id !== lastProcessedDrawIdRef.current) {
        lastProcessedDrawIdRef.current = res.draw.id;
        await animateSpinToResult(res.draw);
      } else if (activeSpinPromiseRef.current) {
        await activeSpinPromiseRef.current;
      }
    } catch (err) {
      isRequestingRef.current = false;
      setSpinPhase('idle');
      setError(err instanceof Error ? err.message : 'Gagal memutar roulette.');
      setAutoSpinning(false);
    }
  }

  async function handleAutoSpinAll() {
    if (!category || autoSpinning || isSpinning) return;
    autoSpinStopRef.current = false;
    setAutoSpinning(true);
    setError(null);

    try {
      let remaining = undrawnTeams.length;
      while (remaining > 0 && !autoSpinStopRef.current) {
        idleSnapshotRef.current = latestPropsRef.current;
        isRequestingRef.current = true;
        setIsRevealed(false);

        const res = await apiRequest<{ draw: DrawSpinPayload }>(
          `/api/categories/${category.id}/draw/spin`,
          { method: 'POST', body: JSON.stringify({ reason: 'Putar otomatis panitia' }) }
        );
        if (res.draw.id !== lastProcessedDrawIdRef.current) {
          lastProcessedDrawIdRef.current = res.draw.id;
          await animateSpinToResult(res.draw);
        } else if (activeSpinPromiseRef.current) {
          await activeSpinPromiseRef.current;
        }
        remaining -= category.drawMode === 'individual' ? 2 : 1;
        if (remaining > 0 && !autoSpinStopRef.current) {
          // Pause briefly after wheel stops so audience sees the revealed result clearly
          await new Promise((r) => setTimeout(r, 1300));
        }
      }
    } catch (err) {
      isRequestingRef.current = false;
      setSpinPhase('idle');
      setError(err instanceof Error ? err.message : 'Putar otomatis berhenti.');
    } finally {
      isRequestingRef.current = false;
      setAutoSpinning(false);
      onStateRefresh();
    }
  }

  async function handleResetDraw(e: React.FormEvent) {
    e.preventDefault();
    if (!category) return;
    setError(null);
    try {
      await apiRequest(`/api/categories/${category.id}/draw/reset`, {
        method: 'POST',
        body: JSON.stringify({ reason: resetReason.trim() || 'Undi ulang pool' }),
      });
      setShowResetModal(false);
      setResetReason('');
      setBannerResult(null);
      setIsRevealed(false);
      setSpinPhase('idle');
      onStateRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mereset undian.');
    }
  }

  const drawLogs = displayAuditLogs.filter(
    (l) =>
      (l.action === 'ROULETTE_DRAW' || l.action === 'RESET_DRAW') &&
      (!category || l.categoryId === category.id)
  );

  const hasSeedPriority = undrawnTeams.some((t) => t.seed !== null);

  return (
    <div
      className={
        projectorMode
          ? 'fixed inset-0 z-50 overflow-y-auto poster-arena-bg p-6 lg:p-10 space-y-6'
          : 'space-y-6'
      }
    >
      {/* Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-3xl font-bold uppercase tracking-wide text-white">
            {isKnockoutMode ? 'Drawing Bagan Awal Knockout' : 'Drawing Pool Roulette'}
          </h2>
          <p className="text-sm text-cyan-100/75">
            {isKnockoutMode
              ? 'Undian acak di server mengisi langsung slot bagan awal · BYE otomatis untuk slot teratas · Tersimpan di log audit'
              : 'Undian acak kriptografis di server · Seed disebar lebih dulu ke pool berbeda · Tersimpan di log audit'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {categories.map((c) => (
            <button
              key={c.id}
              type="button"
              disabled={isSpinning || autoSpinning}
              onClick={() => {
                setSelectedCatId(c.id);
                setBannerResult(null);
                setIsRevealed(false);
              }}
              className={`min-h-[44px] px-4 py-2 rounded-xl text-sm font-semibold cursor-pointer whitespace-nowrap ${
                category?.id === c.id
                  ? 'bg-[#E0A92E] text-[#042836]'
                  : 'bg-[#063A4E] text-cyan-100/85 border border-white/10'
              }`}
            >
              {c.name}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setProjectorMode((p) => !p)}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-[#042430] border border-[#6FF3F0]/35 text-[#6FF3F0] text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
          >
            {projectorMode ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            <span>{projectorMode ? 'Keluar Layar Penuh' : 'Mode Proyektor'}</span>
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-xl bg-red-950/60 border border-red-400/40 px-4 py-3 text-sm text-red-200">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Wheel Column */}
        <div className="lg:col-span-6 poster-card rounded-3xl p-6 flex flex-col items-center space-y-5">
          {/* Active Pool or Knockout Bracket Turn Banner */}
          {isKnockoutMode ? (
            activeKoTurn ? (
              <div
                data-testid="roulette-turn-banner"
                className={`w-full rounded-2xl px-4 py-3 border text-center transition-colors ${
                  spinPhase === 'slowdown'
                    ? 'bg-[#E0A92E]/15 border-[#E0A92E] shadow-[0_0_24px_rgba(224,169,46,0.2)]'
                    : isSpinning
                    ? 'bg-[#6FF3F0]/12 border-[#6FF3F0]/70'
                    : 'bg-[#042430]/90 border-[#6FF3F0]/35'
                }`}
              >
                <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-[#6FF3F0]">
                  <Target className="w-3.5 h-3.5" />
                  <span>
                    {isSpinning
                      ? 'Sedang Mengundi Bagan Awal Untuk'
                      : 'Giliran Bagan Awal Berikutnya'}
                  </span>
                </div>
                <div className="font-display text-2xl sm:text-3xl font-extrabold uppercase tracking-wide text-white mt-0.5">
                  {activeKoTurn.label}{' '}
                  {!activeKoTurn.label.includes(activeKoTurn.slotCode) && (
                    <span className="text-[#E0A92E]">({activeKoTurn.slotCode})</span>
                  )}
                </div>
                <div className="text-[11px] text-cyan-100/75 mt-0.5">
                  {activeKoTurn.opponentLabel && (
                    <span>
                      Lawan: <strong className="text-[#E0A92E]">{activeKoTurn.opponentLabel}</strong>
                    </span>
                  )}
                  {hasSeedPriority && !isSpinning && (
                    <span>
                      {activeKoTurn.opponentLabel ? ' · ' : ''}
                      Prioritas peserta ber-Seed lebih dulu
                    </span>
                  )}
                </div>
              </div>
            ) : (
              <div
                data-testid="roulette-turn-banner"
                className="w-full rounded-2xl px-4 py-3 border border-emerald-400/30 bg-emerald-950/30 text-center"
              >
                <div className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                  {(koPlan?.expectedCount ?? 0) < 2
                    ? `Minimal 2 peserta di kategori ${category?.name} untuk mengisi bagan awal`
                    : `Semua Slot Bagan Awal ${category?.name} Sudah Lengkap`}
                </div>
              </div>
            )
          ) : activeTargetTurn ? (
            <div
              data-testid="roulette-turn-banner"
              className={`w-full rounded-2xl px-4 py-3 border text-center transition-colors ${
                spinPhase === 'slowdown'
                  ? 'bg-[#E0A92E]/15 border-[#E0A92E] shadow-[0_0_24px_rgba(224,169,46,0.2)]'
                  : isSpinning
                  ? 'bg-[#6FF3F0]/12 border-[#6FF3F0]/70'
                  : 'bg-[#042430]/90 border-[#6FF3F0]/35'
              }`}
            >
              <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-[#6FF3F0]">
                <Target className="w-3.5 h-3.5" />
                <span>
                  {isSpinning
                    ? 'Sedang Memilih Pemain Untuk'
                    : 'Giliran Pool Berikutnya'}
                </span>
              </div>
              <div className="font-display text-2xl sm:text-3xl font-extrabold uppercase tracking-wide text-white mt-0.5">
                Pool {activeTargetTurn.pool} · Posisi {activeTargetTurn.position}{' '}
                <span className="text-[#E0A92E]">({activeTargetTurn.slotCode})</span>
              </div>
              {hasSeedPriority && !isSpinning && (
                <div className="text-[11px] text-cyan-100/70 mt-0.5">
                  Prioritas peserta ber-Seed disebar ke pool berbeda lebih dulu
                </div>
              )}
            </div>
          ) : (
            <div
              data-testid="roulette-turn-banner"
              className="w-full rounded-2xl px-4 py-3 border border-emerald-400/30 bg-emerald-950/30 text-center"
            >
              <div className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                Semua Pool Kategori {category?.name} Sudah Lengkap
              </div>
            </div>
          )}

          <div className="relative flex items-center justify-center pt-1">
            {/* Pointer Triangle with subtle mechanical kick on slice borders */}
            <div
              ref={pointerRef}
              aria-hidden="true"
              style={{ transform: 'translateX(-50%) rotate(0deg)', transformOrigin: '50% 4px' }}
              className="absolute -top-2 left-1/2 z-10 w-0 h-0 border-l-[14px] border-r-[14px] border-t-[26px] border-l-transparent border-r-transparent border-t-[#E0A92E] drop-shadow-[0_4px_8px_rgba(0,0,0,0.6)]"
            />
            <canvas
              ref={canvasRef}
              data-testid="roulette-wheel-canvas"
              width={360}
              height={360}
              className={`w-[300px] h-[300px] sm:w-[360px] sm:h-[360px] rounded-full transition-shadow duration-300 ${
                spinPhase === 'slowdown'
                  ? 'shadow-[0_0_36px_rgba(224,169,46,0.35)]'
                  : isSpinning
                  ? 'shadow-[0_0_24px_rgba(111,243,240,0.22)]'
                  : ''
              }`}
            />
          </div>

          {/* Result / Suspense Banner: NEVER show winner name until wheel stops! */}
          {isSpinning && bannerResult ? (
            <div
              data-testid="roulette-suspense-banner"
              className={`w-full rounded-2xl p-4 text-center space-y-1.5 border transition-colors ${
                spinPhase === 'slowdown'
                  ? 'bg-[#063A4E]/90 border-[#E0A92E] animate-pulse'
                  : 'bg-[#042430]/90 border-[#6FF3F0]/45'
              }`}
            >
              <div className="text-xs uppercase tracking-widest text-[#6FF3F0] inline-flex items-center gap-1.5 font-bold">
                <Sparkles className="w-3.5 h-3.5" />
                <span>
                  {spinPhase === 'slowdown'
                    ? 'Detik-Detik Penentuan...'
                    : 'Roda Sedang Berputar...'}
                </span>
              </div>
              <div className="font-display text-2xl sm:text-3xl font-extrabold text-[#E0A92E] tracking-wider">
                ???
              </div>
              <div className="text-xs sm:text-sm text-cyan-100/80">
                {bannerResult.pool === 'KO' || isKnockoutMode
                  ? spinPhase === 'slowdown'
                    ? `Hampir berhenti! Siapa yang masuk ke ${bannerResult.bracketSlotLabel ?? `Slot #${bannerResult.poolPosition}`}?`
                    : `Menentukan pengisi ${bannerResult.bracketSlotLabel ?? `Slot #${bannerResult.poolPosition}`}`
                  : spinPhase === 'slowdown'
                  ? `Hampir berhenti! Siapa yang masuk ke Pool ${bannerResult.pool}${bannerResult.poolPosition}?`
                  : `Menentukan pengisi Pool ${bannerResult.pool} — Posisi ${bannerResult.poolPosition}`}
              </div>
            </div>
          ) : (
            !isSpinning &&
            isRevealed &&
            bannerResult && (
              <div
                data-testid="roulette-result-banner"
                className="w-full rounded-2xl bg-[#042430]/95 border-2 border-[#E0A92E] p-4 text-center space-y-1 shadow-[0_0_28px_rgba(224,169,46,0.2)]"
              >
                <div className="text-xs uppercase tracking-widest text-[#6FF3F0] inline-flex items-center gap-1.5 font-bold">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Hasil Undian Resmi</span>
                </div>
                <div className="font-display text-2xl sm:text-3xl font-extrabold text-white">
                  {bannerResult.displayLabel}
                </div>
                <div className="text-sm font-semibold text-[#E0A92E]">
                  {bannerResult.pool === 'KO' || isKnockoutMode
                    ? `Masuk ke ${bannerResult.bracketSlotLabel ?? `Bagan Slot #${bannerResult.poolPosition}`}`
                    : `Masuk ke Pool ${bannerResult.pool} — Posisi ${bannerResult.poolPosition} (${bannerResult.pool}${bannerResult.poolPosition})`}
                </div>
              </div>
            )
          )}

          {isAdmin ? (
            <div className="w-full flex flex-wrap gap-3 justify-center">
              <button
                type="button"
                disabled={
                  isSpinning ||
                  autoSpinning ||
                  undrawnTeams.length === 0 ||
                  (isKnockoutMode && (koPlan?.expectedCount ?? 0) < 2)
                }
                onClick={handleSpinOnce}
                className="min-h-[48px] flex-1 min-w-[140px] px-5 py-3 rounded-xl bg-[#E0A92E] hover:bg-[#F3C44E] text-[#042836] font-bold text-base inline-flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>
                  {spinPhase === 'slowdown'
                    ? 'Hampir Berhenti...'
                    : isSpinning
                    ? 'Berputar...'
                    : isKnockoutMode
                    ? activeKoTurn
                      ? `Putar (M${activeKoTurn.matchNumber}-${activeKoTurn.side})`
                      : 'Putar'
                    : activeTargetTurn
                    ? `Putar (${activeTargetTurn.slotCode})`
                    : 'Putar'}
                </span>
              </button>

              {!autoSpinning ? (
                <button
                  type="button"
                  disabled={
                    isSpinning ||
                    undrawnTeams.length === 0 ||
                    (isKnockoutMode && (koPlan?.expectedCount ?? 0) < 2)
                  }
                  onClick={handleAutoSpinAll}
                  className="min-h-[48px] px-4 py-3 rounded-xl bg-[#042430] border border-[#6FF3F0]/40 text-[#6FF3F0] font-semibold text-sm inline-flex items-center gap-2 disabled:opacity-50 cursor-pointer"
                >
                  <Zap className="w-4 h-4" />
                  <span>Putar Otomatis ({undrawnTeams.length})</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    autoSpinStopRef.current = true;
                    setAutoSpinning(false);
                  }}
                  className="min-h-[48px] px-4 py-3 rounded-xl bg-red-600 text-white font-semibold text-sm cursor-pointer"
                >
                  Hentikan Otomatis
                </button>
              )}

              <button
                type="button"
                disabled={isSpinning || autoSpinning}
                onClick={() => setShowResetModal(true)}
                className="min-h-[48px] px-4 py-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-cyan-100 text-sm font-medium inline-flex items-center gap-2 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Undi Ulang</span>
              </button>
            </div>
          ) : (
            <p className="text-xs text-cyan-100/70 text-center">
              Mode penonton: hasil putaran admin disiarkan langsung ke layar ini.
            </p>
          )}
        </div>

        {/* Pool Assignment (Group/Group+KO) OR Initial Bracket (Knockout) & Queue Column */}
        <div className="lg:col-span-6 space-y-5">
          {isKnockoutMode ? (
            <div data-testid="roulette-ko-initial-section" className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3 px-1">
                <div>
                  <h3 className="font-display text-xl font-bold uppercase text-[#E0A92E]">
                    Bagan Awal — {koPlan?.roundLabel ?? 'Knockout'}
                  </h3>
                  <span className="text-xs text-cyan-100/70">
                    {koPlan?.matchCount ?? 0} Pertandingan · {koPlan?.expectedCount ?? 0} Tim
                  </span>
                </div>

                {/* View mode switcher: Bagan (default) vs List */}
                <div
                  role="group"
                  aria-label="Mode tampilan bagan undian"
                  className="inline-flex items-center gap-1 rounded-xl bg-[#042430] border border-white/15 p-1"
                >
                  <button
                    type="button"
                    aria-pressed={koViewMode === 'tree'}
                    onClick={() => setKoViewMode('tree')}
                    className={`min-h-[38px] px-3 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                      koViewMode === 'tree'
                        ? 'bg-[#E0A92E] text-[#042836]'
                        : 'text-cyan-100/80 hover:text-white'
                    }`}
                  >
                    <GitBranch className="w-3.5 h-3.5" />
                    <span>Bagan</span>
                  </button>
                  <button
                    type="button"
                    aria-pressed={koViewMode === 'list'}
                    onClick={() => setKoViewMode('list')}
                    className={`min-h-[38px] px-3 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                      koViewMode === 'list'
                        ? 'bg-[#E0A92E] text-[#042836]'
                        : 'text-cyan-100/80 hover:text-white'
                    }`}
                  >
                    <List className="w-3.5 h-3.5" />
                    <span>List</span>
                  </button>
                </div>
              </div>

              {!koPlan || koPlan.matches.length === 0 || !category ? (
                <div className="poster-card rounded-2xl p-5 text-sm text-cyan-100/70">
                  Tambahkan minimal 2 peserta di kategori ini untuk membentuk slot bagan awal.
                </div>
              ) : koViewMode === 'tree' ? (
                <TournamentBracketTree
                  rounds={koTreeData.mainBracketRounds}
                  thirdPlaceMatch={koTreeData.thirdPlaceMatch}
                  teamMap={categoryTeamMap}
                  category={category}
                  compact
                  activeDrawSlot={activeTreeDrawSlot}
                  highlightedTeamId={highlightedKoTeamId}
                />
              ) : (
                <div
                  data-testid="roulette-ko-initial-grid"
                  className="grid grid-cols-1 sm:grid-cols-2 gap-4"
                >
                  {koPlan.matches.map((m) => {
                    const isTargetMatch = activeKoTurn?.matchNumber === m.matchNumber;
                    const renderSlot = (slot: KnockoutSlotInfo) => {
                      const isActiveSlot =
                        isTargetMatch && activeKoTurn?.side === slot.side && !slot.team && !slot.isBye;
                      const justLanded =
                        !isSpinning &&
                        isRevealed &&
                        slot.team &&
                        bannerResult?.selectedTeamId === slot.team.id;

                      return (
                        <div
                          key={`${m.matchNumber}_${slot.side}`}
                          className={`rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-sm border transition-colors ${
                            justLanded
                              ? 'bg-[#074458] border-[#E0A92E]/80'
                              : isActiveSlot
                              ? 'bg-[#053A4C] border-[#6FF3F0]/65'
                              : slot.isBye
                              ? 'bg-[#042430]/45 border-white/5 opacity-75'
                              : 'bg-[#042430]/85 border-white/10'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            {slot.isBye ? (
                              <div className="flex items-center gap-2 text-xs text-cyan-100/60 italic">
                                <span className="text-cyan-100/45 font-mono">Sisi {slot.side}</span>
                                <span>BYE (Lolos Otomatis)</span>
                              </div>
                            ) : slot.team ? (
                              <>
                                <div className="font-semibold text-white truncate">
                                  <span className="text-[#6FF3F0] mr-2 tabular-score">
                                    {slot.slotCode}
                                  </span>
                                  {slot.team.name}
                                </div>
                                <div className="text-[11px] text-cyan-100/65 truncate">
                                  {slot.team.player1} / {slot.team.player2}
                                </div>
                              </>
                            ) : (
                              <div className="flex items-center gap-2 text-xs">
                                <span
                                  className={`font-bold tabular-score ${
                                    isActiveSlot ? 'text-[#6FF3F0]' : 'text-cyan-100/45'
                                  }`}
                                >
                                  {slot.slotCode}
                                </span>
                                <span
                                  className={
                                    isActiveSlot ? 'text-[#6FF3F0] font-semibold' : 'text-cyan-100/50'
                                  }
                                >
                                  {isActiveSlot
                                    ? isSpinning
                                      ? 'Sedang diundi...'
                                      : `Giliran berikutnya (Sisi ${slot.side})`
                                    : `Menunggu undian (Sisi ${slot.side})`}
                                </span>
                              </div>
                            )}
                          </div>
                          {slot.team?.seed && (
                            <span className="text-xs font-bold text-[#E0A92E] shrink-0">
                              Seed {slot.team.seed}
                            </span>
                          )}
                        </div>
                      );
                    };

                    return (
                      <div
                        key={m.matchNumber}
                        className={`poster-card rounded-2xl p-4 space-y-2.5 transition-all ${
                          isTargetMatch ? 'border-[#6FF3F0]/70 ring-1 ring-[#6FF3F0]/35' : ''
                        }`}
                      >
                        <div className="flex items-center justify-between border-b border-white/10 pb-2 gap-2">
                          <span className="font-display text-lg font-bold uppercase text-[#E0A92E]">
                            {m.label}
                          </span>
                          {isTargetMatch && activeKoTurn ? (
                            <span className="rounded-md bg-[#6FF3F0]/15 border border-[#6FF3F0]/45 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#6FF3F0]">
                              {isSpinning
                                ? `Diundi: Sisi ${activeKoTurn.side}`
                                : `Giliran: Sisi ${activeKoTurn.side}`}
                            </span>
                          ) : m.isByeMatch ? (
                            <span className="text-[10px] font-semibold uppercase tracking-wider text-cyan-100/60">
                              Auto BYE
                            </span>
                          ) : null}
                        </div>
                        <div className="space-y-2">
                          {renderSlot(m.slotA)}
                          {renderSlot(m.slotB)}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {poolLetters.map((letter) => {
                const assigned = categoryTeams
                  .filter((t) => t.pool === letter)
                  .sort((a, b) => (a.poolPosition ?? 99) - (b.poolPosition ?? 99));
                const isTargetPool = activeTargetTurn?.pool === letter;
                return (
                  <div
                    key={letter}
                    className={`poster-card rounded-2xl p-4 space-y-3 transition-all ${
                      isTargetPool
                        ? 'border-[#6FF3F0]/70 ring-1 ring-[#6FF3F0]/35'
                        : ''
                    }`}
                  >
                    <div className="flex items-center justify-between border-b border-white/10 pb-2 gap-2">
                      <div className="flex items-center gap-2">
                        <h3 className="font-display text-xl font-bold uppercase text-[#E0A92E]">
                          Pool {letter}
                        </h3>
                        {isTargetPool && activeTargetTurn && (
                          <span className="rounded-md bg-[#6FF3F0]/15 border border-[#6FF3F0]/45 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#6FF3F0]">
                            {isSpinning
                              ? `Diundi: ${activeTargetTurn.slotCode}`
                              : `Giliran: ${activeTargetTurn.slotCode}`}
                          </span>
                        )}
                      </div>
                      <span className="text-xs text-cyan-100/70 shrink-0">{assigned.length} tim</span>
                    </div>
                    {assigned.length === 0 ? (
                      <p className="text-xs text-cyan-100/50 py-2">Menunggu hasil undian...</p>
                    ) : (
                      <ol className="space-y-2">
                        {assigned.map((t, idx) => {
                          const justLanded =
                            !isSpinning && isRevealed && bannerResult?.selectedTeamId === t.id;
                          return (
                            <li
                              key={t.id}
                              className={`rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-sm border transition-colors ${
                                justLanded
                                  ? 'bg-[#074458] border-[#E0A92E]/70'
                                  : 'bg-[#042430]/80 border-transparent'
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="font-semibold text-white truncate">
                                  <span className="text-[#6FF3F0] mr-2 tabular-score">
                                    {letter}
                                    {t.poolPosition ?? idx + 1}
                                  </span>
                                  {t.name}
                                </div>
                                <div className="text-[11px] text-cyan-100/65 truncate">
                                  {t.player1} / {t.player2}
                                </div>
                              </div>
                              {t.seed && (
                                <span className="text-xs font-bold text-[#E0A92E] shrink-0">
                                  Seed {t.seed}
                                </span>
                              )}
                            </li>
                          );
                        })}
                      </ol>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <div className="poster-card rounded-2xl p-4 space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold uppercase text-white">
                Antrean Belum Terundi ({undrawnTeams.length})
              </h3>
              <span className="text-xs text-cyan-100/65">
                Mode: {category?.drawMode === 'individual' ? 'Pemain Perorangan' : 'Pasangan Jadi'}
              </span>
            </div>
            {undrawnTeams.length === 0 ? (
              <p className="text-xs text-cyan-100/65">
                {isKnockoutMode
                  ? 'Semua peserta telah masuk ke bagan awal.'
                  : 'Semua peserta telah masuk pool.'}
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {undrawnTeams.map((t) => (
                  <span
                    key={t.id}
                    className="rounded-lg bg-[#042430]/80 border border-white/10 px-2.5 py-1 text-xs text-cyan-100"
                  >
                    {t.seed ? `[S${t.seed}] ` : ''}
                    {t.name}
                  </span>
                ))}
              </div>
            )}
          </div>

          {!projectorMode && drawLogs.length > 0 && (
            <div className="poster-card rounded-2xl p-4 space-y-2">
              <h3 className="font-display text-lg font-bold uppercase text-white">
                Log Audit Drawing
              </h3>
              <div className="max-h-40 overflow-y-auto divide-y divide-white/10 text-xs">
                {drawLogs.slice(0, 12).map((log) => (
                  <div key={log.id} className="py-2 flex items-start justify-between gap-3">
                    <div>
                      <span className="font-semibold text-[#6FF3F0]">{log.details}</span>
                      {log.reason && (
                        <span className="text-cyan-100/70"> · {log.reason}</span>
                      )}
                    </div>
                    <span className="text-cyan-100/50 shrink-0">{log.actorEmail}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Reset Confirmation Modal */}
      {showResetModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleResetDraw}
            className="poster-card w-full max-w-md rounded-2xl p-6 space-y-4"
          >
            <h3 className="font-display text-2xl font-bold uppercase text-white">
              Konfirmasi Undi Ulang ({category?.name})
            </h3>
            <p className="text-sm text-cyan-100/80">
              Reset akan mengosongkan pool dan jadwal pertandingan kategori ini serta mencatat alasan di log audit.
            </p>
            <div>
              <label htmlFor="reset-reason" className="block text-xs font-medium text-cyan-100/80 mb-1.5">
                Alasan Undi Ulang
              </label>
              <input
                id="reset-reason"
                type="text"
                required
                value={resetReason}
                onChange={(e) => setResetReason(e.target.value)}
                placeholder="Contoh: Tambahan peserta terlambat"
                className="w-full min-h-[48px] rounded-xl bg-[#042430] border border-cyan-400/25 px-3.5 text-white"
              />
            </div>
            <div className="flex gap-3 justify-end">
              <button
                type="button"
                onClick={() => setShowResetModal(false)}
                className="min-h-[44px] px-4 rounded-xl bg-white/10 text-white text-sm cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                className="min-h-[44px] px-5 rounded-xl bg-red-600 hover:bg-red-500 text-white font-semibold text-sm cursor-pointer"
              >
                Reset Pool Sekarang
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
