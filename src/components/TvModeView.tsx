import React, { useEffect, useMemo, useState } from 'react';
import { Maximize2, Minimize2, Pause, Play, X } from 'lucide-react';
import { formatPointDisplay, getCompletedSetSummary, getEffectiveMatchRules } from '../lib/padelScoring';
import { getSponsorLogoZoomClass } from '../lib/sponsorZoom';
import type { Category, Match, Team, Tournament } from '../lib/types';

interface TvModeViewProps {
  tournament: Tournament;
  categories: Category[];
  teams: Team[];
  matches: Match[];
  onExit: () => void;
}

export const TvModeView: React.FC<TvModeViewProps> = ({
  tournament,
  categories,
  teams,
  matches,
  onExit,
}) => {
  const [autoCycle, setAutoCycle] = useState(true);
  const [pageIndex, setPageIndex] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const teamMap = useMemo(() => {
    const map = new Map<string, Team>();
    for (const t of teams) map.set(t.id, t);
    return map;
  }, [teams]);

  const catMap = useMemo(() => {
    const map = new Map<string, Category>();
    for (const c of categories) map.set(c.id, c);
    return map;
  }, [categories]);

  const liveMatches = matches.filter((m) => m.status === 'live');
  const nextMatches = matches.filter((m) => m.status === 'scheduled' && !m.isBye).slice(0, 6);

  useEffect(() => {
    if (!autoCycle) return;
    const timer = window.setInterval(() => {
      setPageIndex((p) => (p + 1) % 2);
    }, 12000);
    return () => window.clearInterval(timer);
  }, [autoCycle]);

  function toggleFullscreen() {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
      setIsFullscreen(true);
    } else {
      document.exitFullscreen().catch(() => {});
      setIsFullscreen(false);
    }
  }

  return (
    <div className="min-h-screen poster-arena-bg text-white p-6 lg:p-10 flex flex-col justify-between gap-8">
      {/* TV Header */}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-white/15 pb-4">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-full bg-[#E0A92E] text-[#042836] flex items-center justify-center font-display font-extrabold text-xl">
            BSC
          </div>
          <div>
            <h1 className="font-display text-3xl lg:text-4xl font-extrabold uppercase tracking-wide">
              {tournament.name}
            </h1>
            <p className="text-sm text-[#6FF3F0]">
              {tournament.venue} · {tournament.dateLabel}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setAutoCycle((v) => !v)}
            className="min-h-[44px] px-4 rounded-xl bg-[#063A4E] border border-white/15 text-sm font-medium inline-flex items-center gap-2 cursor-pointer"
          >
            {autoCycle ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            <span>{autoCycle ? 'Jeda Putar' : 'Putar Otomatis'}</span>
          </button>
          <button
            type="button"
            onClick={toggleFullscreen}
            aria-label="Layar penuh TV"
            className="min-h-[44px] min-w-[44px] px-3 rounded-xl bg-[#063A4E] border border-white/15 inline-flex items-center justify-center cursor-pointer"
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={onExit}
            className="min-h-[44px] px-4 rounded-xl bg-[#E0A92E] text-[#042836] font-bold text-sm inline-flex items-center gap-1.5 cursor-pointer"
          >
            <X className="w-4 h-4" />
            <span>Tutup TV</span>
          </button>
        </div>
      </header>

      {/* Main TV Display */}
      <main className="flex-1 flex flex-col justify-center">
        {pageIndex === 0 || nextMatches.length === 0 ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-2xl font-bold uppercase tracking-wider text-[#6FF3F0]">
                Skor Lapangan Berlangsung
              </h2>
              <span className="text-sm text-cyan-100/70">
                {liveMatches.length} Lapangan Aktif
              </span>
            </div>

            {liveMatches.length === 0 ? (
              <div className="poster-card rounded-3xl p-12 text-center text-xl text-cyan-100/75">
                Menunggu pertandingan berikutnya dimulai...
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {liveMatches.map((m) => {
                  const tA = m.teamAId ? teamMap.get(m.teamAId) : undefined;
                  const tB = m.teamBId ? teamMap.get(m.teamBId) : undefined;
                  const cat = catMap.get(m.categoryId);
                  const pts = formatPointDisplay(m.scoreState, getEffectiveMatchRules(cat, m));
                  return (
                    <div key={m.id} className="poster-card-live rounded-3xl p-6 space-y-5">
                      <div className="flex items-center justify-between text-base">
                        <span className="font-display text-2xl font-bold uppercase text-[#E0A92E]">
                          Lapangan {m.courtNumber ?? '-'} · {cat?.name}
                        </span>
                        <span className="text-[#6FF3F0] font-bold inline-flex items-center gap-2">
                          <span className="w-2.5 h-2.5 rounded-full bg-[#6FF3F0] animate-live-blink" />
                          LIVE
                        </span>
                      </div>

                      <div className="space-y-3">
                        <div className="flex items-center justify-between gap-4 bg-[#042430]/80 rounded-2xl px-5 py-4">
                          <div className="min-w-0">
                            <div className="font-display text-3xl font-bold text-white truncate">
                              {m.scoreState.server === 'A' ? '● ' : ''}
                              {tA?.name ?? m.teamALabel}
                            </div>
                            <div className="text-sm text-cyan-100/70">
                              {tA ? `${tA.player1} / ${tA.player2}` : ''}
                            </div>
                          </div>
                          <div className="flex items-center gap-4 tabular-score shrink-0">
                            <span className="text-4xl font-bold text-white">
                              {m.scoreState.gameA}
                            </span>
                            <span className="min-w-[76px] text-center py-2 px-3 rounded-2xl bg-[#E0A92E] text-[#042836] font-extrabold text-4xl">
                              {pts.a}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-4 bg-[#042430]/80 rounded-2xl px-5 py-4">
                          <div className="min-w-0">
                            <div className="font-display text-3xl font-bold text-white truncate">
                              {m.scoreState.server === 'B' ? '● ' : ''}
                              {tB?.name ?? m.teamBLabel}
                            </div>
                            <div className="text-sm text-cyan-100/70">
                              {tB ? `${tB.player1} / ${tB.player2}` : ''}
                            </div>
                          </div>
                          <div className="flex items-center gap-4 tabular-score shrink-0">
                            <span className="text-4xl font-bold text-white">
                              {m.scoreState.gameB}
                            </span>
                            <span className="min-w-[76px] text-center py-2 px-3 rounded-2xl bg-[#E0A92E] text-[#042836] font-extrabold text-4xl">
                              {pts.b}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-sm text-cyan-100/80">
                        <span>{m.roundLabel}</span>
                        <span className="text-[#E0A92E] font-semibold">
                          {pts.label || `Set: ${getCompletedSetSummary(m.scoreState)}`}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <h2 className="font-display text-2xl font-bold uppercase tracking-wider text-[#E0A92E]">
              Jadwal Pertandingan Berikutnya
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {nextMatches.map((m) => {
                const tA = m.teamAId ? teamMap.get(m.teamAId) : undefined;
                const tB = m.teamBId ? teamMap.get(m.teamBId) : undefined;
                const cat = catMap.get(m.categoryId);
                return (
                  <div key={m.id} className="poster-card rounded-2xl p-5 space-y-2">
                    <div className="text-sm text-[#6FF3F0] font-semibold">
                      {m.scheduledTime ?? 'Segera'} · Lapangan {m.courtNumber ?? '-'} · {cat?.name}
                    </div>
                    <div className="font-display text-2xl font-bold text-white">
                      {tA?.name ?? m.teamALabel}
                    </div>
                    <div className="text-xs text-cyan-100/60 uppercase">melawan</div>
                    <div className="font-display text-2xl font-bold text-white">
                      {tB?.name ?? m.teamBLabel}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </main>

      {/* Sponsor Ticker Footer */}
      <footer className="border-t border-white/15 pt-4 flex flex-wrap items-center justify-between gap-4">
        <span className="text-xs uppercase tracking-widest text-cyan-100/60">
          Didukung Oleh
        </span>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm font-semibold text-white/90">
          {(tournament.sponsors ?? []).map((sp) =>
            sp.logoUrl ? (
              <div
                key={sp.id}
                className="h-9 max-w-[140px] flex items-center justify-center overflow-hidden"
              >
                <img
                  src={sp.logoUrl}
                  alt={sp.name}
                  title={sp.name}
                  referrerPolicy="no-referrer"
                  className={`h-8 w-auto max-w-[140px] object-contain origin-center ${getSponsorLogoZoomClass(sp.logoZoom)}`}
                />
              </div>
            ) : (
              <span key={sp.id}>{sp.name}</span>
            )
          )}
        </div>
      </footer>
    </div>
  );
};
