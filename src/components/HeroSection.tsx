import React from 'react';
import { CalendarDays, MapPin, Trophy } from 'lucide-react';
import { buildOrderOfPlay } from '../lib/orderOfPlay';
import { formatPointDisplay, getCompletedSetSummary, getEffectiveMatchRules } from '../lib/padelScoring';
import type { Category, Match, Team, Tournament } from '../lib/types';
import { getSponsorLogoZoomClass } from '../lib/sponsorZoom';
import { QuickMenuGrid, type QuickMenuTab } from './QuickMenuGrid';

interface HeroSectionProps {
  tournament: Tournament;
  categories: Category[];
  teams: Team[];
  matches: Match[];
  isAdmin: boolean;
  isStaff: boolean;
  needsAdminBootstrap: boolean;
  onNavigateTab: (tab: QuickMenuTab | 'live') => void;
  onSelectCategory: (catId: string) => void;
  onOpenAuth: () => void;
}

export const HeroSection: React.FC<HeroSectionProps> = ({
  tournament,
  categories,
  teams,
  matches,
  isAdmin,
  isStaff,
  needsAdminBootstrap,
  onNavigateTab,
  onSelectCategory,
  onOpenAuth,
}) => {
  const liveMatches = matches.filter((m) => m.status === 'live');
  const orderOfPlay = buildOrderOfPlay({
    matches,
    categories,
    teams,
    courtCount: tournament.courtCount,
    mode: tournament.orderOfPlayMode ?? 'auto',
    startTime: tournament.orderOfPlayStartTime ?? '10:30',
    intervalMinutes: tournament.orderOfPlayIntervalMinutes ?? 40,
  });
  const upcomingSlots = orderOfPlay.courtQueues
    .map((cq) => cq.upcomingSlots[0])
    .filter((s): s is NonNullable<typeof s> => Boolean(s && s.match.teamAId && s.match.teamBId))
    .slice(0, 4);

  const teamMap = new Map<string, Team>();
  for (const t of teams) teamMap.set(t.id, t);

  const catMap = new Map<string, Category>();
  for (const c of categories) catMap.set(c.id, c);

  const tierAccent = (tier: string) => {
    if (tier === 'gold') return 'text-[#E0A92E] border-[#E0A92E]/40';
    if (tier === 'silver') return 'text-slate-200 border-slate-300/35';
    if (tier === 'bronze') return 'text-[#E8935A] border-[#E8935A]/40';
    return 'text-[#6FF3F0] border-[#6FF3F0]/40';
  };

  const posterSrc =
    tournament.posterUrl || '/assets/aistudio/IMG-20261228-WA0007_a5eb5ad2.jpg';

  return (
    <div className="space-y-4 sm:space-y-6 lg:space-y-8">
      {/* Mobile / Tablet: Gojek/Grab-style Quick Menu Grid positioned above Hero Flyer */}
      <div className="lg:hidden">
        <QuickMenuGrid
          testId="quick-menu-mobile"
          upcomingCount={orderOfPlay.totalUpcoming}
          teamCount={teams.length}
          isAdmin={isAdmin}
          isStaff={isStaff}
          needsAdminBootstrap={needsAdminBootstrap}
          onNavigateTab={onNavigateTab}
          onOpenAuth={onOpenAuth}
        />
      </div>

      {/* Flyer-Centered Poster Hero Banner */}
      <section className="relative overflow-hidden rounded-3xl border border-[#6FF3F0]/30 bg-[#031d27]">
        {/* Full-bleed atmospheric flyer backdrop */}
        <img
          src={posterSrc}
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          className="pointer-events-none select-none absolute inset-0 w-full h-full object-cover object-center opacity-35 blur-md scale-110"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-br from-[#02161f]/90 via-[#042836]/75 to-[#063A4E]/80"
        />

        <div className="relative grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-8 p-4 sm:p-6 lg:p-8 items-center">
          {/* Primary Hero Visual: Official Tournament Flyer */}
          <div className="lg:col-span-5 flex items-center justify-center order-1">
            <div className="relative w-fit max-w-full rounded-2xl overflow-hidden border border-[#6FF3F0]/45 bg-[#02141c] shadow-[0_0_50px_rgba(111,243,240,0.22)]">
              <img
                src={posterSrc}
                alt={`Poster resmi ${tournament.name}`}
                referrerPolicy="no-referrer"
                className="w-auto max-w-full max-h-[520px] object-contain block"
              />
            </div>
          </div>

          {/* Right of Flyer on Desktop: Tournament Summary + Category Quick Jumps + Gojek/Grab Grid Menu */}
          <div className="lg:col-span-7 flex flex-col justify-between space-y-5 order-2">
            <div className="space-y-3.5">
              {/* BSC Sunburst Emblem + Tournament Kicker */}
              <div className="flex items-center gap-3.5">
                <div className="w-12 h-12 rounded-full bg-[#E0A92E] text-[#042836] flex items-center justify-center font-display font-extrabold text-xl tracking-tight shrink-0 ring-4 ring-[#E0A92E]/25">
                  BSC
                </div>
                <div className="text-xs sm:text-sm text-[#6FF3F0] font-semibold tracking-wide">
                  <span>Turnamen Resmi</span>
                  <span aria-hidden="true" className="mx-2 text-cyan-200/50">·</span>
                  <span>{tournament.courtCount} Lapangan Aktif</span>
                </div>
              </div>

              <h1 className="font-display text-4xl sm:text-5xl lg:text-[52px] font-extrabold uppercase tracking-wide text-white leading-[0.98] text-balance">
                {tournament.name}
              </h1>

              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm sm:text-base text-cyan-100/90">
                <span className="inline-flex items-center gap-2">
                  <CalendarDays className="w-4 h-4 text-[#E0A92E]" />
                  <span>{tournament.dateLabel}</span>
                </span>
                <span className="inline-flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-[#6FF3F0]" />
                  <span>{tournament.venue}</span>
                </span>
              </div>

              {/* Category quick jump buttons */}
              <div className="flex flex-wrap gap-2 pt-0.5">
                {categories.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => {
                      onSelectCategory(cat.id);
                      onNavigateTab('pools');
                    }}
                    className={`min-h-[40px] px-3.5 py-1.5 rounded-xl bg-[#042430]/85 border text-xs sm:text-sm font-semibold transition-colors hover:bg-[#08384a] cursor-pointer whitespace-nowrap shrink-0 ${tierAccent(cat.tier)}`}
                  >
                    {cat.name}
                  </button>
                ))}
              </div>
            </div>

            {/* Desktop: Gojek/Grab-style Quick Menu Grid right beside the Flyer */}
            <QuickMenuGrid
              testId="quick-menu-desktop"
              className="hidden lg:block"
              upcomingCount={orderOfPlay.totalUpcoming}
              teamCount={teams.length}
              isAdmin={isAdmin}
              isStaff={isStaff}
              needsAdminBootstrap={needsAdminBootstrap}
              onNavigateTab={onNavigateTab}
              onOpenAuth={onOpenAuth}
            />
          </div>
        </div>
      </section>

      {/* Live Matches Spotlight + Next Up */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-2xl font-bold uppercase tracking-wide text-white">
              Pertandingan Berlangsung
            </h2>
            <button
              type="button"
              onClick={() => onNavigateTab('live')}
              className="min-h-[40px] px-2 text-sm text-[#6FF3F0] hover:underline font-medium cursor-pointer"
            >
              Semua Live →
            </button>
          </div>

          {liveMatches.length === 0 ? (
            <div className="poster-card rounded-2xl p-6 text-center text-cyan-100/70">
              <Trophy className="w-8 h-8 mx-auto mb-2 text-[#E0A92E]/70" />
              <p className="text-sm">Belum ada pertandingan yang sedang berlangsung saat ini.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {liveMatches.map((m) => {
                const tA = m.teamAId ? teamMap.get(m.teamAId) : undefined;
                const tB = m.teamBId ? teamMap.get(m.teamBId) : undefined;
                const cat = catMap.get(m.categoryId);
                const pts = formatPointDisplay(m.scoreState, getEffectiveMatchRules(cat, m));
                return (
                  <div key={m.id} className="poster-card-live rounded-2xl p-4 space-y-3">
                    <div className="flex items-center justify-between text-xs text-cyan-100/80">
                      <span>
                        Lapangan {m.courtNumber ?? '-'} · {cat?.name ?? ''}
                      </span>
                      <span className="inline-flex items-center gap-1.5 text-[#6FF3F0] font-bold">
                        <span className="w-2 h-2 rounded-full bg-[#6FF3F0] animate-live-blink" />
                        LIVE
                      </span>
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold text-white truncate">
                            {m.scoreState.server === 'A' ? '● ' : ''}
                            {tA?.name ?? m.teamALabel ?? 'Tim A'}
                          </div>
                          {tA && (
                            <div className="text-xs text-cyan-100/65 truncate">
                              {tA.player1} / {tA.player2}
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-2 shrink-0 tabular-score">
                          <span className="text-lg font-bold text-cyan-100/90">
                            {m.scoreState.gameA}
                          </span>
                          <span className="w-10 text-center py-1 rounded-lg bg-[#042430] text-[#E0A92E] font-bold text-lg">
                            {pts.a}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold text-white truncate">
                            {m.scoreState.server === 'B' ? '● ' : ''}
                            {tB?.name ?? m.teamBLabel ?? 'Tim B'}
                          </div>
                          {tB && (
                            <div className="text-xs text-cyan-100/65 truncate">
                              {tB.player1} / {tB.player2}
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-2 shrink-0 tabular-score">
                          <span className="text-lg font-bold text-cyan-100/90">
                            {m.scoreState.gameB}
                          </span>
                          <span className="w-10 text-center py-1 rounded-lg bg-[#042430] text-[#E0A92E] font-bold text-lg">
                            {pts.b}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-xs text-cyan-100/70 pt-1 border-t border-white/10">
                      <span>{m.roundLabel}</span>
                      <span className="text-[#E0A92E] font-medium">
                        {pts.label || `Set ${getCompletedSetSummary(m.scoreState)}`}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Next Scheduled Matches (Interleaved Order of Play) */}
        <section className="lg:col-span-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-2xl font-bold uppercase tracking-wide text-white">
              Order of Play Berikutnya
            </h2>
            <button
              type="button"
              onClick={() => onNavigateTab('order_of_play')}
              className="min-h-[40px] px-2 text-sm text-[#6FF3F0] hover:underline font-medium cursor-pointer"
            >
              Order of Play →
            </button>
          </div>

          <div className="poster-card rounded-2xl divide-y divide-white/10">
            {upcomingSlots.length === 0 ? (
              <div className="p-6 text-center text-sm text-cyan-100/70">
                Belum ada jadwal pertandingan berikutnya.
              </div>
            ) : (
              upcomingSlots.map((slot) => {
                const m = slot.match;
                const tA = m.teamAId ? teamMap.get(m.teamAId) : undefined;
                const tB = m.teamBId ? teamMap.get(m.teamBId) : undefined;
                const cat = slot.category;
                return (
                  <div key={m.id} className="p-4 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs text-cyan-100/70 mb-0.5">
                        Lapangan {slot.courtNumber} · {cat?.name ?? ''} · {slot.scheduledTime}
                      </div>
                      <div className="text-sm font-semibold text-white truncate">
                        {tA?.name ?? m.teamALabel} vs {tB?.name ?? m.teamBLabel}
                      </div>
                    </div>
                    <span className="text-xs text-[#E0A92E] shrink-0 font-medium">
                      {m.pool ? `Pool ${m.pool}` : m.roundLabel}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </section>
      </div>

      {/* Sponsors Section matching the poster footer */}
      <section className="poster-card rounded-2xl p-6">
        <div className="text-center mb-5">
          <p className="text-xs font-semibold tracking-[0.25em] text-cyan-100/70 uppercase">
            Didukung Oleh
          </p>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-3">
          {(tournament.sponsors ?? []).map((sp) => (
            <div
              key={sp.id}
              className="rounded-xl bg-[#042430]/75 border border-white/10 px-3 py-3 text-center flex flex-col items-center justify-center min-h-[76px]"
            >
              {sp.logoUrl ? (
                <div className="w-full h-12 flex items-center justify-center overflow-hidden">
                  <img
                    src={sp.logoUrl}
                    alt={sp.name}
                    title={sp.name}
                    referrerPolicy="no-referrer"
                    className={`max-h-12 w-auto max-w-full object-contain origin-center ${getSponsorLogoZoomClass(sp.logoZoom)}`}
                  />
                </div>
              ) : (
                <>
                  <div className="font-display text-lg font-bold text-white tracking-wide leading-tight">
                    {sp.name}
                  </div>
                  {sp.subtitle && (
                    <div className="text-[11px] text-cyan-100/65 mt-0.5 truncate max-w-full">
                      {sp.subtitle}
                    </div>
                  )}
                </>
              )}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
