import React, { useMemo, useState } from 'react';
import { GitBranch, List, Search, Trophy, Users } from 'lucide-react';
import {
  formatPointDisplay,
  formatScoringSummary,
  getCompletedSetSummary,
  getEffectiveMatchRules,
} from '../lib/padelScoring';
import { compareCrossPoolStandings, computePoolStandings } from '../lib/standings';
import { groupKnockoutMatches } from '../lib/bracket';
import { TournamentBracketTree } from './KnockoutBracketTree';
import type { Category, Match, Team } from '../lib/types';

interface PublicViewsProps {
  activeView: 'live' | 'schedule' | 'pools' | 'bracket' | 'participants';
  categories: Category[];
  selectedCategoryId: string;
  onSelectCategory: (id: string) => void;
  teams: Team[];
  matches: Match[];
}

export const PublicViews: React.FC<PublicViewsProps> = ({
  activeView,
  categories,
  selectedCategoryId,
  onSelectCategory,
  teams,
  matches,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedBracketRound, setSelectedBracketRound] = useState<number>(1);
  const [bracketViewMode, setBracketViewMode] = useState<'tree' | 'list'>('tree');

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

  const activeCategory =
    categories.find((c) => c.id === selectedCategoryId) ?? categories[0];

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const matchesSearch = (m: Match): boolean => {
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
  };

  const filteredMatches = useMemo(() => {
    return matches.filter((m) => {
      if (selectedCategoryId !== 'all' && m.categoryId !== selectedCategoryId) {
        return false;
      }
      return matchesSearch(m);
    });
  }, [matches, selectedCategoryId, normalizedQuery, teamMap]);

  const tierTextColor = (tier: string) => {
    if (tier === 'gold') return 'text-[#E0A92E]';
    if (tier === 'silver') return 'text-slate-200';
    if (tier === 'bronze') return 'text-[#E8935A]';
    return 'text-[#6FF3F0]';
  };

  // Pool Standings for current category
  const poolData = useMemo(() => {
    if (!activeCategory) return { pools: [], thirdPlaces: [] };
    const catTeams = teams.filter((t) => t.categoryId === activeCategory.id);
    const catMatches = matches.filter(
      (m) => m.categoryId === activeCategory.id && m.stage === 'group'
    );
    const poolNames = [
      ...new Set(catTeams.map((t) => t.pool).filter(Boolean) as string[]),
    ].sort();

    const pools = poolNames.map((poolName) => {
      const pTeams = catTeams.filter((t) => t.pool === poolName);
      const pMatches = catMatches.filter((m) => m.pool === poolName);
      const rows = computePoolStandings(
        pTeams,
        pMatches,
        getEffectiveMatchRules(activeCategory, { stage: 'group', roundLabel: `Pool ${poolName}` }),
        activeCategory.tieBreakOrder,
        activeCategory.manualDrawOrder
      );
      return { poolName, rows };
    });

    const thirdCandidates = pools
      .map((p) => p.rows[activeCategory.advancePerPool])
      .filter(Boolean);
    const thirdPlaces =
      activeCategory.bestThirdCount > 0
        ? compareCrossPoolStandings(thirdCandidates)
        : [];

    return { pools, thirdPlaces };
  }, [activeCategory, teams, matches]);

  // Knockout Bracket rounds for active category (list view + tree view)
  const bracketRounds = useMemo(() => {
    if (!activeCategory) return [];
    const ko = matches.filter(
      (m) => m.categoryId === activeCategory.id && m.stage === 'knockout'
    );
    const roundNums = [...new Set(ko.map((m) => m.roundNumber))].sort((a, b) => a - b);
    return roundNums.map((r) => ({
      roundNumber: r,
      label:
        ko.find((m) => m.roundNumber === r && m.roundLabel !== 'Perebutan Juara 3')
          ?.roundLabel || `Babak ${r}`,
      matches: ko
        .filter((m) => m.roundNumber === r)
        .sort((a, b) => a.bracketPosition - b.bracketPosition),
    }));
  }, [activeCategory, matches]);

  const { mainBracketRounds, thirdPlaceMatch } = useMemo(() => {
    if (!activeCategory) return { mainBracketRounds: [], thirdPlaceMatch: null as Match | null };
    const ko = matches.filter(
      (m) => m.categoryId === activeCategory.id && m.stage === 'knockout'
    );
    return groupKnockoutMatches(ko);
  }, [activeCategory, matches]);

  return (
    <div className="space-y-6">
      {/* Category Filter + Search Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {(activeView === 'live' || activeView === 'schedule' || activeView === 'participants') && (
            <button
              type="button"
              onClick={() => onSelectCategory('all')}
              className={`min-h-[44px] px-4 py-2 rounded-xl text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                selectedCategoryId === 'all'
                  ? 'bg-[#E0A92E] text-[#042836]'
                  : 'bg-[#063A4E]/80 text-cyan-100/80 hover:text-white border border-white/10'
              }`}
            >
              Semua Kategori
            </button>
          )}
          {categories.map((cat) => {
            const isSelected =
              selectedCategoryId === cat.id ||
              ((activeView === 'pools' || activeView === 'bracket') &&
                selectedCategoryId === 'all' &&
                activeCategory?.id === cat.id);
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => onSelectCategory(cat.id)}
                className={`min-h-[44px] px-4 py-2 rounded-xl text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isSelected
                    ? 'bg-[#E0A92E] text-[#042836]'
                    : 'bg-[#063A4E]/80 text-cyan-100/85 hover:text-white border border-white/10'
                }`}
              >
                {cat.name}
              </button>
            );
          })}
        </div>

        {(activeView === 'live' || activeView === 'schedule' || activeView === 'participants') && (
          <div className="relative w-full md:w-72">
            <label htmlFor="player-search" className="sr-only">
              Cari nama pemain atau pasangan
            </label>
            <Search className="w-4 h-4 text-cyan-200/60 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="player-search"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama pemain / pasangan..."
              className="w-full min-h-[44px] rounded-xl bg-[#042430] border border-cyan-400/25 pl-10 pr-3.5 text-sm text-white placeholder-cyan-100/45 focus:outline-none focus:border-[#6FF3F0]"
            />
          </div>
        )}
      </div>

      {/* LIVE VIEW */}
      {activeView === 'live' && (
        <section className="space-y-4">
          <h2 className="font-display text-3xl font-bold uppercase tracking-wide text-white">
            Live Score Lapangan
          </h2>
          {filteredMatches.filter((m) => m.status === 'live').length === 0 ? (
            <div className="poster-card rounded-2xl p-8 text-center text-cyan-100/75">
              Tidak ada pertandingan yang sedang live untuk filter ini.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredMatches
                .filter((m) => m.status === 'live')
                .map((m) => {
                  const tA = m.teamAId ? teamMap.get(m.teamAId) : undefined;
                  const tB = m.teamBId ? teamMap.get(m.teamBId) : undefined;
                  const cat = catMap.get(m.categoryId);
                  const effRules = getEffectiveMatchRules(cat, m);
                  const pts = formatPointDisplay(m.scoreState, effRules);

                  return (
                    <article
                      key={m.id}
                      className="poster-card-live rounded-2xl p-5 space-y-4"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-cyan-100/80 font-medium">
                          Lapangan {m.courtNumber ?? '-'} ·{' '}
                          <span className={tierTextColor(cat?.tier ?? 'open')}>
                            {cat?.name}
                          </span>{' '}
                          · {m.roundLabel}
                        </span>
                        <span className="inline-flex items-center gap-1.5 text-[#6FF3F0] font-bold">
                          <span className="w-2 h-2 rounded-full bg-[#6FF3F0] animate-live-blink" />
                          LIVE
                        </span>
                      </div>

                      <div className="space-y-3">
                        {/* Team A Row */}
                        <div className="flex items-center justify-between gap-3 bg-[#042430]/75 rounded-xl px-4 py-3">
                          <div className="min-w-0">
                            <div className="font-semibold text-base text-white truncate">
                              {m.scoreState.server === 'A' && (
                                <span className="text-[#E0A92E] mr-1.5" title="Servis">
                                  ●
                                </span>
                              )}
                              {tA?.name ?? m.teamALabel ?? 'Tim A'}
                            </div>
                            {tA && (
                              <div className="text-xs text-cyan-100/65 truncate">
                                {tA.player1} / {tA.player2}
                              </div>
                            )}
                          </div>
                          <div className="flex items-center gap-3 shrink-0 tabular-score">
                            {m.scoreState.sets.map((s, idx) => (
                              <span key={idx} className="text-sm text-cyan-100/70">
                                {s.a}
                              </span>
                            ))}
                            <span className="text-2xl font-bold text-white w-6 text-center">
                              {m.scoreState.gameA}
                            </span>
                            <span className="min-w-[52px] text-center py-1.5 px-2 rounded-xl bg-[#E0A92E] text-[#042836] font-extrabold text-2xl">
                              {pts.a}
                            </span>
                          </div>
                        </div>

                        {/* Team B Row */}
                        <div className="flex items-center justify-between gap-3 bg-[#042430]/75 rounded-xl px-4 py-3">
                          <div className="min-w-0">
                            <div className="font-semibold text-base text-white truncate">
                              {m.scoreState.server === 'B' && (
                                <span className="text-[#E0A92E] mr-1.5" title="Servis">
                                  ●
                                </span>
                              )}
                              {tB?.name ?? m.teamBLabel ?? 'Tim B'}
                            </div>
                            {tB && (
                              <div className="text-xs text-cyan-100/65 truncate">
                                {tB.player1} / {tB.player2}
                              </div>
                            )}
                          </div>
                          <div className="flex items-center gap-3 shrink-0 tabular-score">
                            {m.scoreState.sets.map((s, idx) => (
                              <span key={idx} className="text-sm text-cyan-100/70">
                                {s.b}
                              </span>
                            ))}
                            <span className="text-2xl font-bold text-white w-6 text-center">
                              {m.scoreState.gameB}
                            </span>
                            <span className="min-w-[52px] text-center py-1.5 px-2 rounded-xl bg-[#E0A92E] text-[#042836] font-extrabold text-2xl">
                              {pts.b}
                            </span>
                          </div>
                        </div>
                      </div>

                      {(pts.label || m.scoreState.sideSwitchNeeded) && (
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-1">
                          {pts.label && (
                            <span className="font-semibold text-[#E0A92E]">
                              {pts.label}
                            </span>
                          )}
                          {m.scoreState.sideSwitchNeeded && (
                            <span className="text-[#6FF3F0] font-medium">
                              {m.scoreState.sideSwitchMessage}
                            </span>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })}
            </div>
          )}
        </section>
      )}

      {/* SCHEDULE VIEW */}
      {activeView === 'schedule' && (
        <section className="space-y-4">
          <h2 className="font-display text-3xl font-bold uppercase tracking-wide text-white">
            Jadwal & Hasil Pertandingan
          </h2>
          {filteredMatches.filter((m) => !m.isBye).length === 0 ? (
            <div className="poster-card rounded-2xl p-8 text-center text-cyan-100/75">
              Belum ada pertandingan yang cocok dengan pencarian Anda.
            </div>
          ) : (
            <div className="poster-card rounded-2xl divide-y divide-white/10">
              {filteredMatches
                .filter((m) => !m.isBye)
                .map((m) => {
                  const tA = m.teamAId ? teamMap.get(m.teamAId) : undefined;
                  const tB = m.teamBId ? teamMap.get(m.teamBId) : undefined;
                  const cat = catMap.get(m.categoryId);
                  const summary = getCompletedSetSummary(m.scoreState);
                  const isWinA = m.status === 'finished' && m.winnerId === m.teamAId;
                  const isWinB = m.status === 'finished' && m.winnerId === m.teamBId;

                  return (
                    <div
                      key={m.id}
                      className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-cyan-100/70">
                          <span className="font-semibold text-white">
                            {m.scheduledTime ?? 'Jadwal Menyusul'}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>Lapangan {m.courtNumber ?? '-'}</span>
                          <span aria-hidden="true">·</span>
                          <span className={tierTextColor(cat?.tier ?? 'open')}>
                            {cat?.name}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{m.roundLabel}</span>
                          {m.scoringOverride && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-[#E0A92E]">
                                {formatScoringSummary(getEffectiveMatchRules(cat, m))}
                              </span>
                            </>
                          )}
                        </div>
                        <div className="text-sm sm:text-base font-medium text-white">
                          <span className={isWinA ? 'text-[#E0A92E] font-bold' : ''}>
                            {tA?.name ?? m.teamALabel ?? 'TBD'}
                          </span>
                          <span className="text-cyan-100/50 mx-2">vs</span>
                          <span className={isWinB ? 'text-[#E0A92E] font-bold' : ''}>
                            {tB?.name ?? m.teamBLabel ?? 'TBD'}
                          </span>
                        </div>
                        {(tA || tB) && (
                          <div className="text-xs text-cyan-100/60">
                            {tA ? `${tA.player1}/${tA.player2}` : 'TBD'} —{' '}
                            {tB ? `${tB.player1}/${tB.player2}` : 'TBD'}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        {m.status === 'live' && (
                          <span className="text-xs font-bold text-[#6FF3F0] inline-flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full bg-[#6FF3F0] animate-live-blink" />
                            LIVE · {summary}
                          </span>
                        )}
                        {m.status === 'finished' && (
                          <span className="tabular-score text-sm font-bold text-[#E0A92E]">
                            {summary}
                          </span>
                        )}
                        {m.status === 'scheduled' && (
                          <span className="text-xs text-cyan-100/65">Terjadwal</span>
                        )}
                      </div>
                    </div>
                  );
                })}
            </div>
          )}
        </section>
      )}

      {/* POOLS & STANDINGS VIEW */}
      {activeView === 'pools' && activeCategory && (
        <section className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-3xl font-bold uppercase tracking-wide text-white">
              Klasemen Pool — {activeCategory.name}
            </h2>
            <span className="text-xs text-cyan-100/75">
              Lolos per pool: Top {activeCategory.advancePerPool}
              {activeCategory.bestThirdCount > 0
                ? ` + ${activeCategory.bestThirdCount} Peringkat 3 Terbaik`
                : ''}
            </span>
          </div>

          {poolData.pools.length === 0 ? (
            <div className="poster-card rounded-2xl p-8 text-center text-cyan-100/75">
              <Users className="w-8 h-8 mx-auto mb-2 text-[#6FF3F0]/60" />
              <p className="text-sm">
                Belum ada pool untuk kategori {activeCategory.name}. Lakukan drawing roulette di menu Admin.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
              {poolData.pools.map(({ poolName, rows }) => (
                <div key={poolName} className="poster-card rounded-2xl overflow-hidden">
                  <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between bg-[#042430]/60">
                    <h3 className="font-display text-xl font-bold uppercase tracking-wide text-[#E0A92E]">
                      Pool {poolName}
                    </h3>
                    <span className="text-xs text-cyan-100/70">
                      {rows.length} Pasangan
                    </span>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-cyan-100/65">
                          <th className="py-2.5 px-3 w-8">#</th>
                          <th className="py-2.5 px-3">Pasangan</th>
                          <th className="py-2.5 px-2 text-right tabular-score">M</th>
                          <th className="py-2.5 px-2 text-right tabular-score">Mng</th>
                          <th className="py-2.5 px-2 text-right tabular-score">Klh</th>
                          <th className="py-2.5 px-2 text-right tabular-score">GM</th>
                          <th className="py-2.5 px-2 text-right tabular-score">GK</th>
                          <th className="py-2.5 px-2 text-right tabular-score">SG</th>
                          <th className="py-2.5 px-3 text-right tabular-score">Poin</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/10 text-sm">
                        {rows.map((r) => {
                          const qualifies = r.rank <= activeCategory.advancePerPool;
                          return (
                            <tr
                              key={r.teamId}
                              className={qualifies ? 'bg-[#6FF3F0]/[0.06]' : ''}
                            >
                              <td className="py-3 px-3 align-top tabular-score font-bold text-[#E0A92E]">
                                {r.rank}
                              </td>
                              <td className="py-3 px-3">
                                <div className="font-semibold text-white">
                                  {r.teamName}
                                </div>
                                <div className="text-xs text-cyan-100/65">
                                  {r.player1} / {r.player2}
                                </div>
                                <div className="text-[11px] text-[#6FF3F0]/85 mt-0.5">
                                  {r.rankReason}
                                </div>
                              </td>
                              <td className="py-3 px-2 text-right align-top tabular-score text-cyan-100/85">
                                {r.played}
                              </td>
                              <td className="py-3 px-2 text-right align-top tabular-score text-cyan-100/85">
                                {r.won}
                              </td>
                              <td className="py-3 px-2 text-right align-top tabular-score text-cyan-100/85">
                                {r.lost}
                              </td>
                              <td className="py-3 px-2 text-right align-top tabular-score text-cyan-100/85">
                                {r.gamesFor}
                              </td>
                              <td className="py-3 px-2 text-right align-top tabular-score text-cyan-100/85">
                                {r.gamesAgainst}
                              </td>
                              <td className="py-3 px-2 text-right align-top tabular-score font-semibold text-white">
                                {r.gameDiff > 0 ? `+${r.gameDiff}` : r.gameDiff}
                              </td>
                              <td className="py-3 px-3 text-right align-top tabular-score font-extrabold text-[#E0A92E]">
                                {r.points}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
            </div>
          )}

          {poolData.thirdPlaces.length > 0 && (
            <div className="poster-card rounded-2xl p-4 space-y-3">
              <h3 className="font-display text-xl font-bold uppercase text-white">
                Peringkat 3 Antar Pool (Rata-rata per Pertandingan)
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-white/10 text-xs text-cyan-100/65">
                      <th className="py-2 px-3">#</th>
                      <th className="py-2 px-3">Pasangan</th>
                      <th className="py-2 px-3">Pool</th>
                      <th className="py-2 px-3 text-right tabular-score">Avg Poin</th>
                      <th className="py-2 px-3 text-right tabular-score">Avg SG</th>
                      <th className="py-2 px-3 text-right tabular-score">Avg GM</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/10">
                    {poolData.thirdPlaces.map((r, idx) => (
                      <tr key={r.teamId}>
                        <td className="py-2.5 px-3 tabular-score font-bold text-[#E0A92E]">
                          {idx + 1}
                        </td>
                        <td className="py-2.5 px-3 font-medium text-white">{r.teamName}</td>
                        <td className="py-2.5 px-3 text-cyan-100/80">Pool {r.pool}</td>
                        <td className="py-2.5 px-3 text-right tabular-score">{r.avgPoints.toFixed(2)}</td>
                        <td className="py-2.5 px-3 text-right tabular-score">{r.avgGameDiff.toFixed(2)}</td>
                        <td className="py-2.5 px-3 text-right tabular-score">{r.avgGamesFor.toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>
      )}

      {/* KNOCKOUT BRACKET VIEW */}
      {activeView === 'bracket' && activeCategory && (
        <section className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-3xl font-bold uppercase tracking-wide text-white">
              Bagan Knockout — {activeCategory.name}
            </h2>

            {/* View mode switcher: Bagan (default) vs List */}
            <div
              role="group"
              aria-label="Mode tampilan bagan"
              className="inline-flex items-center gap-1 rounded-xl bg-[#042430] border border-white/15 p-1"
            >
              <button
                type="button"
                aria-pressed={bracketViewMode === 'tree'}
                onClick={() => setBracketViewMode('tree')}
                className={`min-h-[40px] px-3.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  bracketViewMode === 'tree'
                    ? 'bg-[#E0A92E] text-[#042836]'
                    : 'text-cyan-100/80 hover:text-white'
                }`}
              >
                <GitBranch className="w-3.5 h-3.5" />
                <span>Bagan</span>
              </button>
              <button
                type="button"
                aria-pressed={bracketViewMode === 'list'}
                onClick={() => setBracketViewMode('list')}
                className={`min-h-[40px] px-3.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  bracketViewMode === 'list'
                    ? 'bg-[#E0A92E] text-[#042836]'
                    : 'text-cyan-100/80 hover:text-white'
                }`}
              >
                <List className="w-3.5 h-3.5" />
                <span>List</span>
              </button>
            </div>
          </div>

          {bracketRounds.length === 0 ? (
            <div className="poster-card rounded-2xl p-8 text-center text-cyan-100/75">
              <Trophy className="w-8 h-8 mx-auto mb-2 text-[#E0A92E]/65" />
              <p className="text-sm">
                Bagan knockout belum dibuat untuk kategori {activeCategory.name}.
              </p>
            </div>
          ) : bracketViewMode === 'tree' ? (
            <TournamentBracketTree
              rounds={mainBracketRounds}
              thirdPlaceMatch={thirdPlaceMatch}
              teamMap={teamMap}
              category={activeCategory}
            />
          ) : (
            <>
              {/* Mobile round tabs (< md) */}
              <div className="flex md:hidden items-center gap-2 overflow-x-auto pb-1">
                {bracketRounds.map((rd) => (
                  <button
                    key={rd.roundNumber}
                    type="button"
                    onClick={() => setSelectedBracketRound(rd.roundNumber)}
                    className={`min-h-[44px] px-4 py-2 rounded-xl text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                      selectedBracketRound === rd.roundNumber
                        ? 'bg-[#E0A92E] text-[#042836]'
                        : 'bg-[#063A4E] text-cyan-100/80 border border-white/10'
                    }`}
                  >
                    {rd.label}
                  </button>
                ))}
              </div>

              {/* Mobile single-round stack */}
              <div className="md:hidden space-y-3">
                {(
                  bracketRounds.find((r) => r.roundNumber === selectedBracketRound) ??
                  bracketRounds[0]
                ).matches.map((m) => (
                  <BracketMatchCard key={m.id} match={m} teamMap={teamMap} />
                ))}
              </div>

              {/* Desktop horizontal bracket list */}
              <div
                className="hidden md:grid gap-6 overflow-x-auto pb-4"
                style={{ gridTemplateColumns: `repeat(${bracketRounds.length}, minmax(240px, 1fr))` }}
              >
                {bracketRounds.map((rd) => (
                  <div key={rd.roundNumber} className="space-y-4">
                    <h3 className="font-display text-lg font-bold uppercase tracking-wider text-[#E0A92E] border-b border-white/15 pb-2">
                      {rd.label}
                    </h3>
                    <div className="flex flex-col justify-around gap-4 min-h-[240px]">
                      {rd.matches.map((m) => (
                        <BracketMatchCard key={m.id} match={m} teamMap={teamMap} />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </section>
      )}

      {/* PARTICIPANTS VIEW (PUBLIC, NO LOGIN) */}
      {activeView === 'participants' && (
        <section className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-3xl font-bold uppercase tracking-wide">
              Daftar Peserta per Kategori
            </h2>
            <span className="text-xs text-cyan-100/70">
              Total {teams.filter((t) => selectedCategoryId === 'all' || t.categoryId === selectedCategoryId).length} peserta terdaftar
            </span>
          </div>

          {categories
            .filter((cat) => selectedCategoryId === 'all' || cat.id === selectedCategoryId)
            .map((cat) => {
              const catTeams = teams
                .filter((t) => t.categoryId === cat.id)
                .filter((t) => {
                  if (!normalizedQuery) return true;
                  const hay = [t.name, t.player1, t.player2, t.pool ? `pool ${t.pool}` : '']
                    .join(' ')
                    .toLowerCase();
                  return hay.includes(normalizedQuery);
                });

              const formatLabel =
                cat.format === 'group_knockout'
                  ? 'Group + Knockout'
                  : cat.format === 'knockout'
                  ? 'Knockout'
                  : 'Group (Round Robin)';

              return (
                <div key={cat.id} className="poster-card rounded-2xl p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
                    <div className="flex items-center gap-3">
                      <h3 className={`font-display text-2xl font-bold uppercase ${tierTextColor(cat.tier)}`}>
                        {cat.name}
                      </h3>
                      <span className="px-2.5 py-0.5 rounded-lg bg-[#042430] border border-white/10 text-xs text-cyan-100/80">
                        {formatLabel}
                      </span>
                    </div>
                    <span className="text-xs font-semibold text-[#6FF3F0]">
                      {catTeams.length} Pasangan
                    </span>
                  </div>

                  {catTeams.length === 0 ? (
                    <div className="py-6 text-center text-sm text-cyan-100/65">
                      {normalizedQuery
                        ? `Tidak ada peserta yang cocok dengan "${searchQuery}".`
                        : `Belum ada peserta terdaftar di kategori ${cat.name}.`}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {catTeams.map((t, idx) => (
                        <div
                          key={t.id}
                          className="rounded-xl bg-[#042430]/80 border border-white/10 p-3.5 flex items-start justify-between gap-3"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex items-center gap-2">
                              <span className="text-[11px] font-bold text-cyan-200/60 tabular-score">
                                #{idx + 1}
                              </span>
                              <span className="font-semibold text-white truncate">
                                {t.name}
                              </span>
                            </div>
                            <div className="text-xs text-cyan-100/75 truncate">
                              {t.player1} / {t.player2 || '-'}
                            </div>
                          </div>

                          <div className="flex flex-col items-end gap-1 shrink-0">
                            {t.seed && (
                              <span className="px-2 py-0.5 rounded bg-[#E0A92E]/20 border border-[#E0A92E]/40 text-[11px] font-bold text-[#E0A92E]">
                                Seed {t.seed}
                              </span>
                            )}
                            <span
                              className={`text-[11px] font-medium ${
                                t.pool ? 'text-[#6FF3F0]' : 'text-cyan-100/50'
                              }`}
                            >
                              {t.pool ? `Pool ${t.pool} · #${t.poolPosition ?? '-'}` : 'Belum diundi'}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
        </section>
      )}
    </div>
  );
};

const BracketMatchCard: React.FC<{ match: Match; teamMap: Map<string, Team> }> = ({
  match,
  teamMap,
}) => {
  const tA = match.teamAId ? teamMap.get(match.teamAId) : undefined;
  const tB = match.teamBId ? teamMap.get(match.teamBId) : undefined;
  const isWinA = match.status === 'finished' && match.winnerId && match.winnerId === match.teamAId;
  const isWinB = match.status === 'finished' && match.winnerId && match.winnerId === match.teamBId;
  const isLive = match.status === 'live';

  const setSumA = match.scoreState.sets.map((s) => s.a).join(' ');
  const setSumB = match.scoreState.sets.map((s) => s.b).join(' ');

  return (
    <div
      className={`rounded-2xl p-3.5 space-y-2 ${
        isLive ? 'poster-card-live' : 'poster-card'
      }`}
    >
      <div className="flex items-center justify-between text-[11px] text-cyan-100/70">
        <span>{match.roundLabel}</span>
        {isLive ? (
          <span className="text-[#6FF3F0] font-bold inline-flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-[#6FF3F0] animate-live-blink" />
            LIVE
          </span>
        ) : match.isBye ? (
          <span className="text-cyan-100/50">BYE</span>
        ) : (
          <span>Lap. {match.courtNumber ?? '-'}</span>
        )}
      </div>

      <div className="space-y-1.5 text-sm">
        <div
          className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 bg-[#042430]/75 ${
            isWinA ? 'text-[#E0A92E] font-bold' : 'text-white'
          }`}
        >
          <span className="truncate">{tA?.name ?? match.teamALabel ?? 'TBD'}</span>
          <span className="tabular-score shrink-0">
            {match.isBye ? (isWinA ? 'BYE' : '-') : isLive ? match.scoreState.gameA : setSumA || '-'}
          </span>
        </div>

        <div
          className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 bg-[#042430]/75 ${
            isWinB ? 'text-[#E0A92E] font-bold' : 'text-white'
          }`}
        >
          <span className="truncate">{tB?.name ?? match.teamBLabel ?? 'TBD'}</span>
          <span className="tabular-score shrink-0">
            {match.isBye ? (isWinB ? 'BYE' : '-') : isLive ? match.scoreState.gameB : setSumB || '-'}
          </span>
        </div>
      </div>
    </div>
  );
};
