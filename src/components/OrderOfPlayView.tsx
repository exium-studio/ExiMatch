import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Layers,
  ListOrdered,
  Radio,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { buildOrderOfPlay, type OrderOfPlaySlot } from '../lib/orderOfPlay';
import {
  formatPointDisplay,
  formatScoringSummary,
  getCompletedSetSummary,
  getEffectiveMatchRules,
} from '../lib/padelScoring';
import type { Category, Match, Team } from '../lib/types';
import { apiRequest } from '../utils/api';

interface OrderOfPlayViewProps {
  categories: Category[];
  teams: Team[];
  matches: Match[];
  courtCount: number;
  isAdmin: boolean;
  onStateRefresh: () => void;
}

function tierTextColor(tier?: string) {
  if (tier === 'gold') return 'text-[#E0A92E]';
  if (tier === 'silver') return 'text-slate-200';
  if (tier === 'bronze') return 'text-[#E8935A]';
  return 'text-[#6FF3F0]';
}

function tierBorderTint(tier?: string) {
  if (tier === 'gold') return 'border-[#E0A92E]/35';
  if (tier === 'silver') return 'border-slate-300/25';
  if (tier === 'bronze') return 'border-[#E8935A]/35';
  return 'border-white/15';
}

function computeSlotEstimatedTime(startHour: number, startMin: number, waveIdx: number, intervalMin: number): string {
  const total = startHour * 60 + startMin + Math.max(0, waveIdx - 1) * intervalMin;
  const hh = Math.floor(total / 60) % 24;
  const mm = total % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

interface HorizontalCardsCarouselProps {
  itemCount: number;
  label: string;
  children: React.ReactNode;
}

const HorizontalCardsCarousel: React.FC<HorizontalCardsCarouselProps> = ({
  itemCount,
  label,
  children,
}) => {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(false);

  const syncScrollState = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    setCanLeft(el.scrollLeft > 8);
    setCanRight(maxScroll - el.scrollLeft > 8);
  }, []);

  useEffect(() => {
    syncScrollState();
    const el = scrollerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(syncScrollState);
    ro.observe(el);
    window.addEventListener('resize', syncScrollState);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', syncScrollState);
    };
  }, [syncScrollState, itemCount]);

  const scrollByStep = (dir: -1 | 1) => {
    const el = scrollerRef.current;
    if (!el) return;
    const step = Math.max(260, Math.round(el.clientWidth * 0.84));
    el.scrollBy({ left: dir * step, behavior: 'smooth' });
  };

  const desktopCols =
    itemCount <= 1
      ? 'sm:grid-cols-1'
      : itemCount === 2
        ? 'sm:grid-cols-2'
        : itemCount === 3
          ? 'sm:grid-cols-2 lg:grid-cols-3'
          : 'sm:grid-cols-2 xl:grid-cols-4';

  return (
    <div className="relative group">
      {canLeft && (
        <div
          aria-hidden="true"
          className="sm:hidden pointer-events-none absolute inset-y-0 left-0 w-7 z-10 bg-gradient-to-r from-[#042836] via-[#042836]/75 to-transparent"
        />
      )}
      {canRight && (
        <div
          aria-hidden="true"
          className="sm:hidden pointer-events-none absolute inset-y-0 right-0 w-9 z-10 bg-gradient-to-l from-[#042836] via-[#042836]/75 to-transparent"
        />
      )}

      {canLeft && (
        <button
          type="button"
          onClick={() => scrollByStep(-1)}
          aria-label={`Geser ${label} ke kiri`}
          className="sm:hidden absolute left-0.5 top-40 z-20 w-9 h-9 rounded-full bg-[#031d27]/90 border border-[#6FF3F0]/35 text-[#6FF3F0] flex items-center justify-center shadow-lg backdrop-blur-md active:scale-95 transition-transform cursor-pointer"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
      )}
      {canRight && (
        <button
          type="button"
          onClick={() => scrollByStep(1)}
          aria-label={`Geser ${label} ke kanan`}
          className="sm:hidden absolute right-0.5 top-40 z-20 w-9 h-9 rounded-full bg-[#031d27]/90 border border-[#6FF3F0]/35 text-[#6FF3F0] flex items-center justify-center shadow-lg backdrop-blur-md active:scale-95 transition-transform cursor-pointer"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      )}

      <div
        ref={scrollerRef}
        onScroll={syncScrollState}
        className={
          itemCount > 1
            ? `flex sm:grid ${desktopCols} gap-4 overflow-x-auto sm:overflow-visible no-scrollbar snap-x snap-mandatory scroll-smooth touch-pan-x pb-1 sm:pb-0 items-start`
            : 'grid grid-cols-1 gap-4'
        }
      >
        {children}
      </div>
    </div>
  );
};

export const OrderOfPlayView: React.FC<OrderOfPlayViewProps> = ({
  categories,
  teams,
  matches,
  courtCount,
  isAdmin,
  onStateRefresh,
}) => {
  const [selectedCourt, setSelectedCourt] = useState<number>(1);
  const [searchQuery, setSearchQuery] = useState('');
  const [showFinished, setShowFinished] = useState(false);
  const [applying, setApplying] = useState(false);
  const [applyFeedback, setApplyFeedback] = useState<string | null>(null);
  const [applyError, setApplyError] = useState<string | null>(null);

  const courtRailRef = useRef<HTMLDivElement | null>(null);
  const courtInnerRef = useRef<HTMLDivElement | null>(null);
  const courtHighlightRef = useRef<HTMLSpanElement | null>(null);
  const courtButtonRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [railCanLeft, setRailCanLeft] = useState(false);
  const [railCanRight, setRailCanRight] = useState(false);

  const courtNumbers = useMemo(
    () => Array.from({ length: Math.max(1, courtCount) }, (_, i) => i + 1),
    [courtCount]
  );

  const activeCourt = Math.min(Math.max(1, selectedCourt), Math.max(1, courtNumbers.length));

  const syncRailScroll = useCallback(() => {
    const rail = courtRailRef.current;
    if (!rail) return;
    const maxScroll = rail.scrollWidth - rail.clientWidth;
    setRailCanLeft(rail.scrollLeft > 4);
    setRailCanRight(maxScroll - rail.scrollLeft > 4);
  }, []);

  const syncCourtHighlight = useCallback(() => {
    const inner = courtInnerRef.current;
    const pill = courtHighlightRef.current;
    if (!inner || !pill) return;
    const target = courtButtonRefs.current[String(activeCourt)];
    if (!target) {
      pill.style.opacity = '0';
      return;
    }

    pill.style.width = `${target.offsetWidth}px`;
    pill.style.height = `${target.offsetHeight}px`;
    pill.style.transform = `translate3d(${target.offsetLeft}px, ${target.offsetTop}px, 0)`;
    pill.style.opacity = '1';
  }, [activeCourt]);

  useEffect(() => {
    syncCourtHighlight();
    syncRailScroll();
    const btn = courtButtonRefs.current[String(activeCourt)];
    if (btn && courtRailRef.current) {
      btn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  }, [activeCourt, courtNumbers.length, syncCourtHighlight, syncRailScroll]);

  useEffect(() => {
    const rail = courtRailRef.current;
    const inner = courtInnerRef.current;
    if (!rail || !inner) return;
    const ro = new ResizeObserver(() => {
      syncCourtHighlight();
      syncRailScroll();
    });
    ro.observe(rail);
    ro.observe(inner);
    window.addEventListener('resize', syncCourtHighlight);
    window.addEventListener('resize', syncRailScroll);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', syncCourtHighlight);
      window.removeEventListener('resize', syncRailScroll);
    };
  }, [syncCourtHighlight, syncRailScroll]);

  const scrollCourtRail = (dir: -1 | 1) => {
    const rail = courtRailRef.current;
    if (!rail) return;
    rail.scrollBy({ left: dir * 180, behavior: 'smooth' });
  };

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

  const plan = useMemo(
    () =>
      buildOrderOfPlay({
        matches,
        categories,
        teams,
        courtCount,
      }),
    [matches, categories, teams, courtCount]
  );

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const matchesSearch = useCallback(
    (slot: OrderOfPlaySlot): boolean => {
      if (!normalizedQuery) return true;
      const tA = slot.match.teamAId ? teamMap.get(slot.match.teamAId) : undefined;
      const tB = slot.match.teamBId ? teamMap.get(slot.match.teamBId) : undefined;
      const hay = [
        tA?.name,
        tA?.player1,
        tA?.player2,
        tB?.name,
        tB?.player1,
        tB?.player2,
        slot.match.teamALabel,
        slot.match.teamBLabel,
        slot.match.roundLabel,
        slot.category?.name,
        `lapangan ${slot.courtNumber}`,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(normalizedQuery);
    },
    [normalizedQuery, teamMap]
  );

  const displayedCourts = useMemo(() => {
    return plan.courtQueues
      .filter((cq) => Boolean(normalizedQuery) || cq.courtNumber === activeCourt)
      .map((cq) => ({
        ...cq,
        liveSlots: cq.liveSlots.filter(matchesSearch),
        upcomingSlots: cq.upcomingSlots.filter(matchesSearch),
      }))
      .filter((cq) => !normalizedQuery || cq.liveSlots.length > 0 || cq.upcomingSlots.length > 0);
  }, [plan.courtQueues, activeCourt, normalizedQuery, matchesSearch]);

  const filteredFinished = useMemo(
    () =>
      plan.finishedMatches.filter((m) => {
        if (!normalizedQuery && m.courtNumber !== activeCourt) return false;
        if (!normalizedQuery) return true;
        const tA = m.teamAId ? teamMap.get(m.teamAId) : undefined;
        const tB = m.teamBId ? teamMap.get(m.teamBId) : undefined;
        const hay = [
          tA?.name,
          tA?.player1,
          tA?.player2,
          tB?.name,
          tB?.player1,
          tB?.player2,
          m.teamALabel,
          m.teamBLabel,
          m.roundLabel,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return hay.includes(normalizedQuery);
      }),
    [plan.finishedMatches, activeCourt, normalizedQuery, teamMap]
  );

  async function handleApplyToSchedule() {
    setApplying(true);
    setApplyFeedback(null);
    setApplyError(null);
    try {
      const res = await apiRequest<{ updatedCount: number }>('/api/matches/apply-order-of-play', {
        method: 'POST',
        body: JSON.stringify({ startTime: '10:30', intervalMinutes: 40 }),
      });
      setApplyFeedback(`Order of Play diterapkan ke ${res.updatedCount} pertandingan terjadwal.`);
      onStateRefresh();
    } catch (err) {
      setApplyError(err instanceof Error ? err.message : 'Gagal menerapkan Order of Play.');
    } finally {
      setApplying(false);
    }
  }

  const totalLive = plan.liveWave?.slots.length ?? 0;
  const isSingleCourtMode = displayedCourts.length === 1;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#6FF3F0]">
            <ListOrdered className="w-4 h-4 text-[#E0A92E]" />
            <span>Antrean Pertandingan Per Lapangan</span>
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold uppercase tracking-wide text-white text-balance">
            Order of Play
          </h1>
          <p className="text-sm text-cyan-100/75 max-w-3xl">
            Lihat pertandingan yang sedang berlangsung dan antrean berikutnya di masing-masing lapangan. Susunan kategori Gold, Silver, dan Bronze diatur bergantian agar pemain tetap bugar.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row lg:flex-col items-start sm:items-center lg:items-end gap-2.5 shrink-0">
          <div className="flex flex-wrap items-center gap-2 text-xs text-cyan-100/80 tabular-score">
            <span>{courtNumbers.length} Lapangan</span>
            <span aria-hidden="true">·</span>
            <span className="text-[#6FF3F0] font-semibold">{totalLive} Sedang Main</span>
            <span aria-hidden="true">·</span>
            <span>{plan.totalUpcoming} Antrean Berikutnya</span>
            <span aria-hidden="true">·</span>
            <span className={plan.backToBackCount === 0 ? 'text-emerald-300 font-semibold' : 'text-amber-300'}>
              {plan.backToBackCount === 0
                ? 'Bebas Main Berturut-turut'
                : `${plan.backToBackCount} Laga Jeda Minim`}
            </span>
          </div>

          {isAdmin && plan.totalUpcoming > 0 && (
            <button
              type="button"
              disabled={applying}
              onClick={handleApplyToSchedule}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-[#E0A92E] hover:bg-[#F3C44E] text-[#042836] font-bold text-xs sm:text-sm inline-flex items-center justify-center gap-2 shrink-0 cursor-pointer disabled:opacity-50"
            >
              <Clock className="w-4 h-4" />
              <span>{applying ? 'Menerapkan...' : 'Terapkan ke Jadwal Lapangan'}</span>
            </button>
          )}
        </div>
      </div>

      {applyFeedback && (
        <div className="rounded-xl bg-emerald-500/15 border border-emerald-400/45 px-4 py-3 text-sm text-emerald-100">
          {applyFeedback}
        </div>
      )}
      {applyError && (
        <div role="alert" className="rounded-xl bg-red-950/60 border border-red-400/40 px-4 py-3 text-sm text-red-200">
          {applyError}
        </div>
      )}

      {/* Filter Bar: Court-Only Sleek Horizontal Rail + Player Search */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div
          data-testid="oop-court-rail"
          className="relative flex items-center rounded-2xl bg-[#031d27]/85 border border-cyan-400/20 p-1 min-w-0 max-w-full md:flex-1"
        >
          {railCanLeft && (
            <>
              <div
                aria-hidden="true"
                className="pointer-events-none absolute left-1 inset-y-1 w-10 rounded-l-xl z-10 bg-gradient-to-r from-[#031d27] via-[#031d27]/85 to-transparent"
              />
              <button
                type="button"
                onClick={() => scrollCourtRail(-1)}
                aria-label="Geser daftar lapangan ke kiri"
                className="relative z-20 shrink-0 w-9 h-9 rounded-xl bg-[#063A4E]/90 border border-cyan-300/25 text-[#6FF3F0] hover:text-white flex items-center justify-center mr-1 cursor-pointer transition-colors"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
            </>
          )}

          <div
            ref={courtRailRef}
            onScroll={syncRailScroll}
            className="flex-1 min-w-0 overflow-x-auto no-scrollbar scroll-smooth snap-x snap-mandatory touch-pan-x"
          >
            <div ref={courtInnerRef} className="relative inline-flex items-center justify-center gap-1 min-w-full w-max">
              <span
                ref={courtHighlightRef}
                data-testid="oop-court-highlight"
                aria-hidden="true"
                className="pointer-events-none absolute top-0 left-0 z-0 rounded-xl bg-[#6FF3F0] shadow-[0_2px_12px_rgba(111,243,240,0.3)] liquid-glass-slider opacity-0"
              />

              {courtNumbers.map((num) => {
                const active = activeCourt === num;
                return (
                  <button
                    key={num}
                    ref={(el) => {
                      courtButtonRefs.current[String(num)] = el;
                    }}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelectedCourt(num)}
                    className={`relative z-10 min-h-[42px] px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-colors duration-200 whitespace-nowrap shrink-0 snap-start text-center cursor-pointer ${
                      courtNumbers.length <= 6 ? 'md:flex-1' : ''
                    } ${
                      active ? 'text-[#042836]' : 'text-cyan-100/80 hover:text-white'
                    }`}
                  >
                    Lapangan {num}
                  </button>
                );
              })}
            </div>
          </div>

          {railCanRight && (
            <>
              <div
                aria-hidden="true"
                className="pointer-events-none absolute right-1 inset-y-1 w-10 rounded-r-xl z-10 bg-gradient-to-l from-[#031d27] via-[#031d27]/85 to-transparent"
              />
              <button
                type="button"
                onClick={() => scrollCourtRail(1)}
                aria-label="Geser daftar lapangan ke kanan"
                className="relative z-20 shrink-0 w-9 h-9 rounded-xl bg-[#063A4E]/90 border border-cyan-300/25 text-[#6FF3F0] hover:text-white flex items-center justify-center ml-1 cursor-pointer transition-colors"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </>
          )}
        </div>

        <div className="relative w-full md:w-80 shrink-0">
          <label htmlFor="oop-player-search" className="sr-only">
            Cari pemain, pasangan, atau lapangan
          </label>
          <Search className="w-4 h-4 text-cyan-200/60 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            id="oop-player-search"
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari pemain / pasangan..."
            className="w-full min-h-[44px] rounded-xl bg-[#042430] border border-cyan-400/25 pl-10 pr-3.5 text-sm text-white placeholder-cyan-100/45 focus:outline-none focus:border-[#6FF3F0]"
          />
        </div>
      </div>

      {/* Per-Court Order of Play Board */}
      {displayedCourts.length === 0 ? (
        <div className="poster-card rounded-2xl p-8 text-center text-cyan-100/75 space-y-2">
          <Layers className="w-8 h-8 mx-auto text-[#6FF3F0]/60" />
          <p className="text-sm">
            Belum ada pertandingan yang cocok dengan pencarian Anda.
          </p>
        </div>
      ) : (
        <div data-testid="oop-court-board">
          <HorizontalCardsCarousel itemCount={displayedCourts.length} label="lapangan">
            {displayedCourts.map((court) => {
              const hasLive = court.liveSlots.length > 0;
              const columnWidthClass =
                displayedCourts.length > 1
                  ? 'w-[86%] max-w-[340px] sm:w-auto sm:max-w-none shrink-0 snap-start'
                  : 'w-full';

              const totalCourtItems = court.liveSlots.length + court.upcomingSlots.length;
              const statusText = hasLive
                ? `Live · ${court.upcomingSlots.length} Antrean`
                : court.upcomingSlots.length > 0
                  ? `${court.upcomingSlots.length} Laga`
                  : 'Kosong';

              const itemsContainerClass = isSingleCourtMode
                ? totalCourtItems <= 1
                  ? 'grid grid-cols-1 gap-3.5'
                  : totalCourtItems === 2
                    ? 'grid grid-cols-1 md:grid-cols-2 gap-3.5'
                    : 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5'
                : 'space-y-3';

              return (
                <section
                  key={court.courtNumber}
                  data-testid={`oop-court-${court.courtNumber}`}
                  className={`${columnWidthClass} ${
                    hasLive ? 'poster-card-live' : 'poster-card'
                  } rounded-2xl p-4 space-y-3.5`}
                >
                  {/* Court Column Header */}
                  <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-b border-white/10 pb-3">
                    <div className="flex items-center gap-1.5 shrink-0">
                      {hasLive && (
                        <Radio className="w-4 h-4 text-[#6FF3F0] shrink-0" aria-hidden="true" />
                      )}
                      <h2 className="font-display text-xl sm:text-2xl font-bold uppercase tracking-wide text-white whitespace-nowrap">
                        Lapangan {court.courtNumber}
                      </h2>
                    </div>
                    <span
                      className={`text-xs font-semibold tabular-score whitespace-nowrap ${
                        hasLive ? 'text-[#6FF3F0]' : 'text-cyan-100/75'
                      }`}
                    >
                      {statusText}
                    </span>
                  </div>

                  {court.liveSlots.length === 0 && court.upcomingSlots.length === 0 ? (
                    <div className="rounded-xl bg-[#042430]/60 border border-white/10 p-5 text-center text-xs text-cyan-100/60">
                      Belum ada pertandingan di lapangan ini.
                    </div>
                  ) : (
                    <div className={itemsContainerClass}>
                      {/* 1. Currently Live Match(es) on this court */}
                      {court.liveSlots.map((slot) => {
                        const m = slot.match;
                        const tA = m.teamAId ? teamMap.get(m.teamAId) : undefined;
                        const tB = m.teamBId ? teamMap.get(m.teamBId) : undefined;
                        const pts = formatPointDisplay(m.scoreState, getEffectiveMatchRules(slot.category, m));

                        return (
                          <article
                            key={m.id}
                            data-testid={`oop-slot-${m.id}`}
                            className="rounded-xl bg-[#063A4E]/90 border border-[#6FF3F0]/60 p-3.5 space-y-2.5 shadow-[0_0_20px_rgba(111,243,240,0.12)]"
                          >
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="font-bold text-[#6FF3F0] uppercase tracking-wide">
                                Sedang Main
                              </span>
                              <span className="text-[#6FF3F0] font-bold">LIVE</span>
                            </div>

                            <div className="text-xs text-cyan-100/75 truncate">
                              <span className={`font-semibold ${tierTextColor(slot.category?.tier)}`}>
                                {slot.category?.name ?? '-'}
                              </span>
                              <span aria-hidden="true" className="mx-1.5">·</span>
                              <span>{m.roundLabel}</span>
                            </div>

                            <div className="space-y-1.5">
                              <div className="flex items-center justify-between gap-2 bg-[#042430]/85 rounded-lg px-2.5 py-2">
                                <div className="min-w-0">
                                  <div className="text-sm font-semibold text-white truncate">
                                    {m.scoreState.server === 'A' ? '● ' : ''}
                                    {tA?.name ?? m.teamALabel ?? 'Tim A'}
                                  </div>
                                  {tA && (
                                    <div className="text-[11px] text-cyan-100/60 truncate">
                                      {tA.player1} / {tA.player2}
                                    </div>
                                  )}
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0 tabular-score">
                                  <span className="text-sm font-bold text-white">{m.scoreState.gameA}</span>
                                  <span className="min-w-[32px] text-center py-0.5 px-1.5 rounded-md bg-[#E0A92E] text-[#042836] font-extrabold text-xs">
                                    {pts.a}
                                  </span>
                                </div>
                              </div>

                              <div className="flex items-center justify-between gap-2 bg-[#042430]/85 rounded-lg px-2.5 py-2">
                                <div className="min-w-0">
                                  <div className="text-sm font-semibold text-white truncate">
                                    {m.scoreState.server === 'B' ? '● ' : ''}
                                    {tB?.name ?? m.teamBLabel ?? 'Tim B'}
                                  </div>
                                  {tB && (
                                    <div className="text-[11px] text-cyan-100/60 truncate">
                                      {tB.player1} / {tB.player2}
                                    </div>
                                  )}
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0 tabular-score">
                                  <span className="text-sm font-bold text-white">{m.scoreState.gameB}</span>
                                  <span className="min-w-[32px] text-center py-0.5 px-1.5 rounded-md bg-[#E0A92E] text-[#042836] font-extrabold text-xs">
                                    {pts.b}
                                  </span>
                                </div>
                              </div>
                            </div>
                          </article>
                        );
                      })}

                      {/* 2. Upcoming Queue on this court (Main Berikutnya -> Antrean 2 -> ...) */}
                      {court.upcomingSlots.map((slot, idx) => {
                        const m = slot.match;
                        const tA = m.teamAId ? teamMap.get(m.teamAId) : undefined;
                        const tB = m.teamBId ? teamMap.get(m.teamBId) : undefined;
                        const estTime = computeSlotEstimatedTime(10, 30, slot.wave, 40);

                        const queueLabel =
                          idx === 0 ? 'Main Berikutnya' : `Antrean ${idx + 1}`;

                        const restText = slot.isBackToBack
                          ? 'Jeda padat'
                          : slot.restWaves !== null
                            ? `Istirahat ${slot.restWaves} sesi`
                            : 'Laga pertama';

                        return (
                          <article
                            key={m.id}
                            data-testid={`oop-slot-${m.id}`}
                            className={`rounded-xl bg-[#042430]/85 border ${
                              idx === 0 ? 'border-[#E0A92E]/50' : tierBorderTint(slot.category?.tier)
                            } p-3.5 space-y-2.5 flex flex-col justify-between`}
                          >
                            <div className="space-y-2">
                              <div className="flex items-center justify-between gap-2 text-xs">
                                <span
                                  className={`font-bold ${
                                    idx === 0 ? 'text-[#E0A92E]' : 'text-cyan-100/80'
                                  }`}
                                >
                                  {queueLabel}
                                </span>
                                <span className="text-cyan-100/70 font-medium tabular-score">
                                  Est. {estTime}
                                </span>
                              </div>

                              <div className="text-xs text-cyan-100/70 truncate">
                                <span className={`font-semibold ${tierTextColor(slot.category?.tier)}`}>
                                  {slot.category?.name ?? '-'}
                                </span>
                                <span aria-hidden="true" className="mx-1.5">·</span>
                                <span>{m.roundLabel}</span>
                              </div>

                              <div className="space-y-1.5 pt-0.5">
                                <div>
                                  <div className="text-sm font-semibold text-white truncate">
                                    {tA?.name ?? m.teamALabel ?? 'TBD'}
                                  </div>
                                  {tA && (
                                    <div className="text-[11px] text-cyan-100/60 truncate">
                                      {tA.player1} / {tA.player2}
                                    </div>
                                  )}
                                </div>

                                <div className="text-[11px] text-cyan-100/45 font-semibold">vs</div>

                                <div>
                                  <div className="text-sm font-semibold text-white truncate">
                                    {tB?.name ?? m.teamBLabel ?? 'TBD'}
                                  </div>
                                  {tB && (
                                    <div className="text-[11px] text-cyan-100/60 truncate">
                                      {tB.player1} / {tB.player2}
                                    </div>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div className="pt-2 border-t border-white/10 flex items-center justify-between gap-2 text-[11px]">
                              <span
                                className={`inline-flex items-center gap-1 font-medium ${
                                  slot.isBackToBack ? 'text-amber-300' : 'text-emerald-300/90'
                                }`}
                              >
                                <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                                <span>{restText}</span>
                              </span>
                              {m.scoringOverride && (
                                <span className="text-[#E0A92E] truncate max-w-[110px]">
                                  {formatScoringSummary(getEffectiveMatchRules(slot.category, m))}
                                </span>
                              )}
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  )}
                </section>
              );
            })}
          </HorizontalCardsCarousel>
        </div>
      )}

      {/* Finished Matches Collapsible Footer */}
      {filteredFinished.length > 0 && (
        <section className="space-y-3">
          <button
            type="button"
            onClick={() => setShowFinished((v) => !v)}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-[#042430]/85 border border-white/10 hover:border-[#6FF3F0]/40 text-xs sm:text-sm font-semibold text-cyan-100/85 inline-flex items-center gap-2 cursor-pointer"
          >
            <CheckCircle2 className="w-4 h-4 text-emerald-300" />
            <span>
              {showFinished
                ? `Sembunyikan Pertandingan Selesai (${filteredFinished.length})`
                : `Lihat Pertandingan Selesai (${filteredFinished.length})`}
            </span>
          </button>

          {showFinished && (
            <div className="poster-card rounded-2xl divide-y divide-white/10">
              {filteredFinished.map((m) => {
                const tA = m.teamAId ? teamMap.get(m.teamAId) : undefined;
                const tB = m.teamBId ? teamMap.get(m.teamBId) : undefined;
                const cat = catMap.get(m.categoryId);
                const summary = getCompletedSetSummary(m.scoreState);
                const isWinA = m.winnerId === m.teamAId;
                const isWinB = m.winnerId === m.teamBId;
                return (
                  <div
                    key={m.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div className="text-sm space-y-0.5">
                      <div className="text-xs text-cyan-100/70">
                        <span>Lapangan {m.courtNumber ?? '-'}</span>
                        <span aria-hidden="true" className="mx-1.5">·</span>
                        <span className={tierTextColor(cat?.tier)}>{cat?.name}</span>
                        <span aria-hidden="true" className="mx-1.5">·</span>
                        <span>{m.roundLabel}</span>
                      </div>
                      <div className="text-white font-medium">
                        <span className={isWinA ? 'text-[#E0A92E] font-bold' : ''}>
                          {tA?.name ?? m.teamALabel}
                        </span>
                        <span className="mx-2 text-cyan-100/45">vs</span>
                        <span className={isWinB ? 'text-[#E0A92E] font-bold' : ''}>
                          {tB?.name ?? m.teamBLabel}
                        </span>
                      </div>
                    </div>
                    <div className="text-sm font-bold text-[#E0A92E] tabular-score shrink-0">
                      {summary}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
