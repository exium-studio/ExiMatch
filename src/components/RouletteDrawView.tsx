import React, { useEffect, useMemo, useRef, useState } from 'react';
import confetti from 'canvas-confetti';
import { Maximize2, Minimize2, Play, RotateCcw, Sparkles, Zap } from 'lucide-react';
import type { AuditLog, Category, DrawSpinPayload, Team } from '../lib/types';
import { apiRequest, playTickSound, playWinChime } from '../utils/api';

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

export const RouletteDrawView: React.FC<RouletteDrawViewProps> = ({
  categories,
  teams,
  auditLogs,
  lastDraw,
  isAdmin,
  onStateRefresh,
}) => {
  const [selectedCatId, setSelectedCatId] = useState<string>(categories[0]?.id ?? '');
  const [isSpinning, setIsSpinning] = useState(false);
  const [autoSpinning, setAutoSpinning] = useState(false);
  const [projectorMode, setProjectorMode] = useState(false);
  const [resetReason, setResetReason] = useState('');
  const [showResetModal, setShowResetModal] = useState(false);
  const [bannerResult, setBannerResult] = useState<DrawSpinPayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const angleRef = useRef<number>(0);
  const animRef = useRef<number | null>(null);
  const lastProcessedDrawIdRef = useRef<string | null>(null);
  const autoSpinStopRef = useRef<boolean>(false);

  const category = categories.find((c) => c.id === selectedCatId) ?? categories[0];

  const categoryTeams = useMemo(
    () => (category ? teams.filter((t) => t.categoryId === category.id) : []),
    [category, teams]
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
      ctx.font = entries.length > 10 ? '600 12px "Plus Jakarta Sans", sans-serif' : '600 14px "Plus Jakarta Sans", sans-serif';
      const label = entries[i].label.length > 17 ? entries[i].label.slice(0, 16) + '…' : entries[i].label;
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

  function animateSpinToResult(draw: DrawSpinPayload) {
    if (animRef.current) cancelAnimationFrame(animRef.current);

    const entries = draw.wheelEntries;
    if (!entries || entries.length === 0) return;

    setIsSpinning(true);
    setBannerResult(draw);

    const sliceAngle = (Math.PI * 2) / entries.length;
    // Pointer is at top (-Math.PI / 2). We want center of winningIndex slice to align with -Math.PI / 2:
    // angle + (winningIndex + 0.5) * sliceAngle ≡ -Math.PI / 2 (mod 2π)
    const targetMod = -Math.PI / 2 - (draw.winningIndex + 0.5) * sliceAngle;
    const current = angleRef.current;
    const extraTurns = Math.PI * 2 * 5;
    // Normalize delta forward
    let delta = ((targetMod - current) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
    delta += extraTurns;

    const startAngle = current;
    const finalAngle = current + delta;
    const duration = 3400;
    const startTime = performance.now();
    let lastSliceIdx = -1;

    const step = (now: number) => {
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / duration);
      // Cubic ease-out
      const eased = 1 - Math.pow(1 - t, 3);
      const curAngle = startAngle + delta * eased;
      angleRef.current = curAngle;
      drawWheel(entries, curAngle);

      // Tick sound on each slice boundary crossing
      const normalized = (((-Math.PI / 2 - curAngle) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      const curSliceIdx = Math.floor(normalized / sliceAngle);
      if (curSliceIdx !== lastSliceIdx) {
        lastSliceIdx = curSliceIdx;
        playTickSound();
      }

      if (t < 1) {
        animRef.current = requestAnimationFrame(step);
      } else {
        angleRef.current = finalAngle;
        setIsSpinning(false);
        playWinChime();
        confetti({
          particleCount: 70,
          spread: 75,
          origin: { y: 0.6 },
          colors: ['#E0A92E', '#6FF3F0', '#FFFFFF'],
        });
        onStateRefresh();
      }
    };

    animRef.current = requestAnimationFrame(step);
  }

  async function handleSpinOnce() {
    if (!category || isSpinning) return;
    setError(null);
    try {
      const res = await apiRequest<{ draw: DrawSpinPayload }>(
        `/api/categories/${category.id}/draw/spin`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      if (res.draw.id !== lastProcessedDrawIdRef.current) {
        lastProcessedDrawIdRef.current = res.draw.id;
        animateSpinToResult(res.draw);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memutar roulette.');
      setAutoSpinning(false);
    }
  }

  async function handleAutoSpinAll() {
    if (!category || autoSpinning) return;
    autoSpinStopRef.current = false;
    setAutoSpinning(true);
    setError(null);

    try {
      let remaining = undrawnTeams.length;
      while (remaining > 0 && !autoSpinStopRef.current) {
        const res = await apiRequest<{ draw: DrawSpinPayload }>(
          `/api/categories/${category.id}/draw/spin`,
          { method: 'POST', body: JSON.stringify({ reason: 'Putar otomatis panitia' }) }
        );
        if (res.draw.id !== lastProcessedDrawIdRef.current) {
          lastProcessedDrawIdRef.current = res.draw.id;
          animateSpinToResult(res.draw);
        }
        await new Promise((r) => setTimeout(r, 4000));
        remaining -= category.drawMode === 'individual' ? 2 : 1;
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Putar otomatis berhenti.');
    } finally {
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
      onStateRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mereset undian.');
    }
  }

  const drawLogs = auditLogs.filter(
    (l) =>
      (l.action === 'ROULETTE_DRAW' || l.action === 'RESET_DRAW') &&
      (!category || l.categoryId === category.id)
  );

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
            Drawing Pool Roulette
          </h2>
          <p className="text-sm text-cyan-100/75">
            Undian acak kriptografis di server · Seed disebar lebih dulu ke pool berbeda · Tersimpan di log audit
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
          <div className="relative flex items-center justify-center">
            {/* Pointer Triangle */}
            <div
              aria-hidden="true"
              className="absolute -top-2 left-1/2 -translate-x-1/2 z-10 w-0 h-0 border-l-[14px] border-r-[14px] border-t-[26px] border-l-transparent border-r-transparent border-t-[#E0A92E] drop-shadow-[0_4px_8px_rgba(0,0,0,0.6)]"
            />
            <canvas
              ref={canvasRef}
              data-testid="roulette-wheel-canvas"
              width={360}
              height={360}
              className="w-[300px] h-[300px] sm:w-[360px] sm:h-[360px]"
            />
          </div>

          {bannerResult && (
            <div className="w-full rounded-2xl bg-[#042430]/90 border border-[#E0A92E]/50 p-4 text-center space-y-1">
              <div className="text-xs uppercase tracking-widest text-[#6FF3F0] inline-flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" />
                <span>{isSpinning ? 'Mengundi...' : 'Hasil Undian'}</span>
              </div>
              <div className="font-display text-2xl sm:text-3xl font-extrabold text-white">
                {bannerResult.displayLabel}
              </div>
              <div className="text-sm font-semibold text-[#E0A92E]">
                Masuk ke Pool {bannerResult.pool} — Posisi {bannerResult.poolPosition}
              </div>
            </div>
          )}

          {isAdmin ? (
            <div className="w-full flex flex-wrap gap-3 justify-center">
              <button
                type="button"
                disabled={isSpinning || autoSpinning || undrawnTeams.length === 0}
                onClick={handleSpinOnce}
                className="min-h-[48px] flex-1 min-w-[140px] px-5 py-3 rounded-xl bg-[#E0A92E] hover:bg-[#F3C44E] text-[#042836] font-bold text-base inline-flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>{isSpinning ? 'Berputar...' : 'Putar'}</span>
              </button>

              {!autoSpinning ? (
                <button
                  type="button"
                  disabled={isSpinning || undrawnTeams.length === 0}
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

        {/* Pool Assignment & Queue Column */}
        <div className="lg:col-span-6 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {poolLetters.map((letter) => {
              const assigned = categoryTeams
                .filter((t) => t.pool === letter)
                .sort((a, b) => (a.poolPosition ?? 99) - (b.poolPosition ?? 99));
              return (
                <div key={letter} className="poster-card rounded-2xl p-4 space-y-3">
                  <div className="flex items-center justify-between border-b border-white/10 pb-2">
                    <h3 className="font-display text-xl font-bold uppercase text-[#E0A92E]">
                      Pool {letter}
                    </h3>
                    <span className="text-xs text-cyan-100/70">{assigned.length} tim</span>
                  </div>
                  {assigned.length === 0 ? (
                    <p className="text-xs text-cyan-100/50 py-2">Menunggu hasil undian...</p>
                  ) : (
                    <ol className="space-y-2">
                      {assigned.map((t, idx) => (
                        <li
                          key={t.id}
                          className="rounded-xl bg-[#042430]/80 px-3 py-2 flex items-center justify-between gap-2 text-sm"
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
                      ))}
                    </ol>
                  )}
                </div>
              );
            })}
          </div>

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
              <p className="text-xs text-cyan-100/65">Semua peserta telah masuk pool.</p>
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
