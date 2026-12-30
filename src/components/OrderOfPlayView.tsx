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

function computeWaveEstimatedTime(startHour: number, startMin: number, waveIdx: number, intervalMin: number): string {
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
    const step = Math.max(240, Math.round(el.clientWidth * 0.82));
    el.scrollBy({ left: dir * step, behavior: 'smooth' });
  };

  return (
    <div className="relative group">
      {/* Mobile subtle left/right edge fade masks when overflowing */}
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

      {/* Mobile floating chevron step buttons */}
      {canLeft && (
        <button
          type="button"
          onClick={() => scrollByStep(-1)}
          aria-label={`Geser ${label} ke kiri`}
          className="sm:hidden absolute left-0.5 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-[#031d27]/90 border border-[#6FF3F0]/35 text-[#6FF3F0] flex items-center justify-center shadow-lg backdrop-blur-md active:scale-95 transition-transform cursor-pointer"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
      )}
      {canRight && (
        <button
          type="button"
          onClick={() => scrollByStep(1)}
          aria-label={`Geser ${label} ke kanan`}
          className="sm:hidden absolute right-0.5 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-[#031d27]/90 border border-[#6FF3F0]/35 text-[#6FF3F0] flex items-center justify-center shadow-lg backdrop-blur-md active:scale-95 transition-transform cursor-pointer"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      )}

      <div
        ref={scrollerRef}
        onScroll={syncScrollState}
        className={(() => {
          const desktopCols =
            itemCount <= 1
              ? 'sm:grid-cols-1'
              : itemCount === 2
                ? 'sm:grid-cols-2'
                : itemCount === 3
                  ? 'sm:grid-cols-2 lg:grid-cols-3'
                  : 'sm:grid-cols-2 lg:grid-cols-4';
          return itemCount > 1
            ? `flex sm:grid ${desktopCols} gap-3.5 overflow-x-auto sm:overflow-visible no-scrollbar snap-x snap-mandatory scroll-smooth touch-pan-x pb-1 sm:pb-0`
            : 'grid grid-cols-1 gap-3.5';
        })()}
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
  const [selectedCourt, setSelectedCourt] = useState<number | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [showFinished, setShowFinished] = useState(false);
  const [applying, setApplying] = useState(false);
  const [applyFeedback, setApplyFeedback] = useState<string | null>(null);
  const [applyError, setApplyError] = useState<string | null>(null);

  // Court filter rail refs & sliding glass pill state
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
    const key = selectedCourt === 'all' ? 'all' : String(selectedCourt);
    const target = courtButtonRefs.current[key];
    if (!inner || !pill || !target) return;

    pill.style.width = `${target.offsetWidth}px`;
    pill.style.height = `${target.offsetHeight}px`;
    pill.style.transform = `translate3d(${target.offsetLeft}px, ${target.offsetTop}px, 0)`;
    pill.style.opacity = '1';
  }, [selectedCourt]);

  useEffect(() => {
    syncCourtHighlight();
    syncRailScroll();
    const key = selectedCourt === 'all' ? 'all' : String(selectedCourt);
    const btn = courtButtonRefs.current[key];
    if (btn && courtRailRef.current) {
      btn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  }, [selectedCourt, courtNumbers.length, syncCourtHighlight, syncRailScroll]);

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

  // Compute full interleaved Order of Play across ALL categories so stamina & rest waves stay accurate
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

  const matchesFilter = useCallback(
    (slot: OrderOfPlaySlot): boolean => {
      if (selectedCourt !== 'all' && slot.courtNumber !== selectedCourt) {
        return false;
      }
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
    [selectedCourt, normalizedQuery, teamMap]
  );

  const filteredLiveSlots = useMemo(
    () => (plan.liveWave ? plan.liveWave.slots.filter(matchesFilter) : []),
    [plan.liveWave, matchesFilter]
  );

  const filteredUpcomingWaves = useMemo(
    () =>
      plan.upcomingWaves
        .map((w) => ({
          ...w,
          slots: w.slots.filter(matchesFilter),
        }))
        .filter((w) => w.slots.length > 0),
    [plan.upcomingWaves, matchesFilter]
  );

  const filteredFinished = useMemo(
    () =>
      plan.finishedMatches.filter((m) => {
        if (selectedCourt !== 'all' && m.courtNumber !== selectedCourt) return false;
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
    [plan.finishedMatches, selectedCourt, normalizedQuery, teamMap]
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

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#6FF3F0]">
            <ListOrdered className="w-4 h-4 text-[#E0A92E]" />
            <span>Urutan Pertandingan Lapangan</span>
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold uppercase tracking-wide text-white text-balance">
            Order of Play
          </h1>
          <p className="text-sm text-cyan-100/75 max-w-3xl">
            Menampilkan pasangan yang bertanding di setiap lapangan secara bergiliran antar kategori (Gold, Silver, dan Bronze) agar pemain tidak bermain berturut-turut dan stamina tetap terjaga.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row lg:flex-col items-start sm:items-center lg:items-end gap-2.5 shrink-0">
          <div className="flex flex-wrap items-center gap-2 text-xs text-cyan-100/80 tabular-score">
            <span>{plan.upcomingWaves.length} Gelombang Terjadwal</span>
            <span aria-hidden="true">·</span>
            <span>{plan.totalUpcoming} Laga Berikutnya</span>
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
        {/* Sleek horizontal scrollable court selector with edge fades, scroll chevrons, and sliding highlight */}
        <div
          data-testid="oop-court-rail"
          className="relative flex items-center rounded-2xl bg-[#031d27]/85 border border-cyan-400/20 p-1 min-w-0 max-w-full md:w-auto"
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
            <div ref={courtInnerRef} className="relative inline-flex items-center gap-1 min-w-max">
              <span
                ref={courtHighlightRef}
                data-testid="oop-court-highlight"
                aria-hidden="true"
                className="pointer-events-none absolute top-0 left-0 z-0 rounded-xl bg-[#6FF3F0] shadow-[0_2px_12px_rgba(111,243,240,0.3)] liquid-glass-slider opacity-0"
              />

              <button
                ref={(el) => {
                  courtButtonRefs.current['all'] = el;
                }}
                type="button"
                onClick={() => setSelectedCourt('all')}
                className={`relative z-10 min-h-[42px] px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-colors duration-200 whitespace-nowrap shrink-0 snap-start cursor-pointer ${
                  selectedCourt === 'all'
                    ? 'text-[#042836]'
                    : 'text-cyan-100/80 hover:text-white'
                }`}
              >
                Semua Lapangan
              </button>

              {courtNumbers.map((num) => {
                const active = selectedCourt === num;
                return (
                  <button
                    key={num}
                    ref={(el) => {
                      courtButtonRefs.current[String(num)] = el;
                    }}
                    type="button"
                    onClick={() => setSelectedCourt(num)}
                    className={`relative z-10 min-h-[42px] px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-colors duration-200 whitespace-nowrap shrink-0 snap-start cursor-pointer ${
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

      {/* Currently On Court (Live Wave) */}
      {filteredLiveSlots.length > 0 && (
        <section className="space-y-3" data-testid="oop-live-wave">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-2xl font-bold uppercase tracking-wide text-white flex items-center gap-2">
              <Radio className="w-5 h-5 text-[#6FF3F0]" />
              <span>Sedang Main di Lapangan (Live)</span>
            </h2>
            <span className="text-xs font-semibold text-[#6FF3F0] shrink-0">
              {filteredLiveSlots.length} Lapangan Aktif
            </span>
          </div>

          <HorizontalCardsCarousel itemCount={filteredLiveSlots.length} label="pertandingan live">
            {filteredLiveSlots.map((slot) => {
              const m = slot.match;
              const tA = m.teamAId ? teamMap.get(m.teamAId) : undefined;
              const tB = m.teamBId ? teamMap.get(m.teamBId) : undefined;
              const pts = formatPointDisplay(m.scoreState, getEffectiveMatchRules(slot.category, m));
              const cardWidthClass =
                filteredLiveSlots.length > 1
                  ? 'w-[84%] max-w-[320px] sm:w-auto sm:max-w-none shrink-0 snap-start'
                  : 'w-full';

              return (
                <article
                  key={m.id}
                  className={`${cardWidthClass} poster-card-live rounded-2xl p-4 space-y-3 flex flex-col justify-between`}
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-white">
                        Lapangan {slot.courtNumber}
                      </span>
                      <span className="text-[#6FF3F0] font-bold">LIVE</span>
                    </div>

                    <div className="text-xs text-cyan-100/75">
                      <span className={`font-semibold ${tierTextColor(slot.category?.tier)}`}>
                        {slot.category?.name ?? '-'}
                      </span>
                      <span aria-hidden="true" className="mx-1.5">·</span>
                      <span>{m.roundLabel}</span>
                    </div>
                  </div>

                  <div className="space-y-2 pt-1">
                    <div className="flex items-center justify-between gap-2 bg-[#042430]/75 rounded-xl px-3 py-2">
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
                      <div className="flex items-center gap-2 shrink-0 tabular-score">
                        <span className="text-sm font-bold text-white">{m.scoreState.gameA}</span>
                        <span className="min-w-[34px] text-center py-0.5 px-1.5 rounded-lg bg-[#E0A92E] text-[#042836] font-extrabold text-sm">
                          {pts.a}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 bg-[#042430]/75 rounded-xl px-3 py-2">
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
                      <div className="flex items-center gap-2 shrink-0 tabular-score">
                        <span className="text-sm font-bold text-white">{m.scoreState.gameB}</span>
                        <span className="min-w-[34px] text-center py-0.5 px-1.5 rounded-lg bg-[#E0A92E] text-[#042836] font-extrabold text-sm">
                          {pts.b}
                        </span>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </HorizontalCardsCarousel>
        </section>
      )}

      {/* Interleaved Upcoming Order of Play Waves */}
      {filteredUpcomingWaves.length === 0 && filteredLiveSlots.length === 0 ? (
        <div className="poster-card rounded-2xl p-8 text-center text-cyan-100/75 space-y-2">
          <Layers className="w-8 h-8 mx-auto text-[#6FF3F0]/60" />
          <p className="text-sm">
            Belum ada pertandingan terjadwal yang cocok dengan filter Anda.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5" data-testid="oop-upcoming-waves">
          {(() => {
            let halfCursor = 0;
            return filteredUpcomingWaves.map((wave, idx) => {
              const estTime = computeWaveEstimatedTime(10, 30, wave.wave, 40);
              const catsInWave = [...new Set(wave.slots.map((s) => s.category?.name).filter(Boolean))];
              const nextIsWide =
                idx < filteredUpcomingWaves.length - 1 &&
                filteredUpcomingWaves[idx + 1].slots.length >= 3;
              const isLast = idx === filteredUpcomingWaves.length - 1;
              let spanFull = wave.slots.length >= 3;

              if (!spanFull && halfCursor % 2 === 0 && (isLast || nextIsWide)) {
                spanFull = true;
              }
              halfCursor = spanFull ? 0 : halfCursor + 1;

              return (
                <section
                  key={wave.wave}
                  data-testid={`oop-wave-${wave.wave}`}
                  className={`poster-card rounded-2xl p-4 sm:p-5 space-y-4 ${
                    spanFull ? 'lg:col-span-2' : ''
                  }`}
                >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h2 className="font-display text-xl sm:text-2xl font-bold uppercase tracking-wide text-white">
                      {wave.label}
                    </h2>
                    <span className="text-xs text-[#E0A92E] font-semibold tabular-score">
                      Est. {estTime}
                    </span>
                  </div>

                  <div className="text-xs text-cyan-100/75">
                    <span>Selang-seling: </span>
                    <span className="text-white font-medium">{catsInWave.join(' · ')}</span>
                  </div>
                </div>

                <HorizontalCardsCarousel itemCount={wave.slots.length} label={wave.label}>
                  {wave.slots.map((slot) => {
                    const m = slot.match;
                    const tA = m.teamAId ? teamMap.get(m.teamAId) : undefined;
                    const tB = m.teamBId ? teamMap.get(m.teamBId) : undefined;

                    const restText = slot.isBackToBack
                      ? 'Jeda padat · minim 1 laga jeda'
                      : slot.restWaves !== null
                        ? `Istirahat ${slot.restWaves} gelombang`
                        : 'Laga pertama sesi';

                    const cardWidthClass =
                      wave.slots.length > 1
                        ? 'w-[84%] max-w-[320px] sm:w-auto sm:max-w-none shrink-0 snap-start'
                        : 'w-full';

                    return (
                      <article
                        key={m.id}
                        data-testid={`oop-slot-${m.id}`}
                        className={`${cardWidthClass} rounded-2xl bg-[#042430]/80 border ${tierBorderTint(slot.category?.tier)} p-4 flex flex-col justify-between gap-3`}
                      >
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-bold text-white tabular-score">
                              Lapangan {slot.courtNumber}
                            </span>
                            <span className={`font-semibold ${tierTextColor(slot.category?.tier)}`}>
                              {slot.category?.name ?? '-'}
                            </span>
                          </div>

                          <div className="text-xs text-cyan-100/65 truncate">
                            {m.roundLabel}
                          </div>

                          <div className="space-y-1.5 pt-1">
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
                </HorizontalCardsCarousel>
              </section>
            );
            });
          })()}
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
