import React from 'react';
import { Trophy } from 'lucide-react';
import type { BracketRoundGroup } from '../lib/bracket';
import { getEffectiveMatchRules } from '../lib/padelScoring';
import type { Category, Match, Team } from '../lib/types';

export interface ActiveDrawSlotHighlight {
  roundNumber: number;
  matchPosition: number;
  side: 'A' | 'B';
  isSpinning: boolean;
}

interface TournamentBracketTreeProps {
  rounds: BracketRoundGroup[];
  thirdPlaceMatch: Match | null;
  teamMap: Map<string, Team>;
  category: Category;
  compact?: boolean;
  activeDrawSlot?: ActiveDrawSlotHighlight | null;
  highlightedTeamId?: string | null;
}

export const TournamentBracketTree: React.FC<TournamentBracketTreeProps> = ({
  rounds,
  thirdPlaceMatch,
  teamMap,
  category,
  compact = false,
  activeDrawSlot = null,
  highlightedTeamId = null,
}) => {
  const CARD_W = compact ? 216 : 248;
  const CONN_W = compact ? 34 : 44;
  const CARD_H = compact ? 104 : 112;
  const UNIT_H = compact ? 124 : 136;
  const CHAMP_W = compact ? 188 : 210;

  const firstRoundCount = Math.max(1, rounds[0]?.matches.length ?? 1);
  const bodyH = firstRoundCount * UNIT_H;

  const finalRound = rounds[rounds.length - 1];
  const finalMatch = finalRound?.matches[0];
  const championTeam =
    finalMatch?.status === 'finished' && finalMatch.winnerId
      ? teamMap.get(finalMatch.winnerId)
      : undefined;

  const getLineColor = (m?: Match): string => {
    if (!m) return 'rgba(111, 243, 240, 0.25)';
    if (m.status === 'live') return '#6FF3F0';
    if (m.status === 'finished' && m.winnerId) return '#E0A92E';
    return 'rgba(111, 243, 240, 0.28)';
  };

  return (
    <div data-testid="knockout-bracket-tree" className="space-y-4">
      <div className="poster-card rounded-2xl p-4 sm:p-5 overflow-x-auto">
        <p className={`${compact ? 'block' : 'md:hidden'} text-[11px] text-cyan-100/65 mb-3`}>
          Geser ke kanan/kiri untuk melihat seluruh bagan atau pilih mode{' '}
          <strong className="text-[#E0A92E]">List</strong>.
        </p>

        <div className="inline-flex items-start min-w-max">
          {rounds.map((rd, rIdx) => {
            const slotH = Math.pow(2, rIdx) * UNIT_H;
            const nextRound = rounds[rIdx + 1];

            return (
              <React.Fragment key={rd.roundNumber}>
                {/* Round Column */}
                <div className="shrink-0" style={{ width: CARD_W }}>
                  <div className="mb-3.5 pb-2 border-b border-white/15 flex items-center justify-between gap-2">
                    <h3
                      className={`font-display ${
                        compact ? 'text-base' : 'text-lg'
                      } font-bold uppercase tracking-wider text-[#E0A92E] truncate`}
                    >
                      {rd.label}
                    </h3>
                    <span className="text-[11px] text-cyan-100/60 shrink-0">
                      {rd.matches.length} Match
                    </span>
                  </div>

                  <div className="relative" style={{ height: bodyH }}>
                    {rd.matches.map((m, mIdx) => {
                      const centerY = (mIdx + 0.5) * slotH;
                      const top = centerY - CARD_H / 2;
                      return (
                        <div
                          key={m.id}
                          style={{ top, height: CARD_H, width: CARD_W }}
                          className="absolute left-0"
                        >
                          <TreeMatchNode
                            match={m}
                            teamMap={teamMap}
                            category={category}
                            compact={compact}
                            activeDrawSlot={activeDrawSlot}
                            highlightedTeamId={highlightedTeamId}
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* SVG Bracket Connector Gutter to Next Round */}
                {nextRound && (
                  <div className="shrink-0" style={{ width: CONN_W }}>
                    <div
                      className={compact ? 'h-[33px] mb-3.5' : 'h-[37px] mb-3.5'}
                      aria-hidden="true"
                    />
                    <svg
                      width={CONN_W}
                      height={bodyH}
                      viewBox={`0 0 ${CONN_W} ${bodyH}`}
                      className="block overflow-visible"
                      aria-hidden="true"
                    >
                      {nextRound.matches.map((parentMatch, pIdx) => {
                        const topChild = rd.matches[pIdx * 2];
                        const botChild = rd.matches[pIdx * 2 + 1];
                        const yParent = (pIdx + 0.5) * (slotH * 2);
                        const yTop = (pIdx * 2 + 0.5) * slotH;
                        const yBot = (pIdx * 2 + 1.5) * slotH;
                        const midX = CONN_W / 2;

                        if (!topChild) return null;
                        if (!botChild) {
                          return (
                            <path
                              key={parentMatch.id}
                              d={`M 0 ${yTop} H ${CONN_W}`}
                              fill="none"
                              stroke={getLineColor(topChild)}
                              strokeWidth={2}
                            />
                          );
                        }

                        const parentLiveOrWon =
                          topChild.status === 'finished' ||
                          botChild.status === 'finished' ||
                          parentMatch.status === 'live' ||
                          parentMatch.status === 'finished';
                        const stemColor =
                          parentMatch.status === 'live'
                            ? '#6FF3F0'
                            : topChild.status === 'finished' || botChild.status === 'finished'
                            ? '#E0A92E'
                            : parentLiveOrWon
                            ? '#E0A92E'
                            : 'rgba(111, 243, 240, 0.28)';

                        return (
                          <g key={parentMatch.id}>
                            <path
                              d={`M 0 ${yTop} H ${midX} V ${yParent}`}
                              fill="none"
                              stroke={getLineColor(topChild)}
                              strokeWidth={
                                topChild.status === 'finished' || topChild.status === 'live'
                                  ? 2.25
                                  : 1.5
                              }
                            />
                            <path
                              d={`M 0 ${yBot} H ${midX} V ${yParent}`}
                              fill="none"
                              stroke={getLineColor(botChild)}
                              strokeWidth={
                                botChild.status === 'finished' || botChild.status === 'live'
                                  ? 2.25
                                  : 1.5
                              }
                            />
                            <path
                              d={`M ${midX} ${yParent} H ${CONN_W}`}
                              fill="none"
                              stroke={stemColor}
                              strokeWidth={parentLiveOrWon ? 2.25 : 1.5}
                            />
                          </g>
                        );
                      })}
                    </svg>
                  </div>
                )}
              </React.Fragment>
            );
          })}

          {/* Champion Trophy Column after Final */}
          {finalMatch && (
            <>
              <div className="shrink-0" style={{ width: compact ? 26 : 32 }}>
                <div
                  className={compact ? 'h-[33px] mb-3.5' : 'h-[37px] mb-3.5'}
                  aria-hidden="true"
                />
                <svg
                  width={compact ? 26 : 32}
                  height={bodyH}
                  viewBox={`0 0 ${compact ? 26 : 32} ${bodyH}`}
                  className="block"
                  aria-hidden="true"
                >
                  <line
                    x1={0}
                    y1={bodyH / 2}
                    x2={compact ? 26 : 32}
                    y2={bodyH / 2}
                    stroke={championTeam ? '#E0A92E' : 'rgba(111, 243, 240, 0.28)'}
                    strokeWidth={championTeam ? 2.5 : 1.5}
                  />
                </svg>
              </div>
              <div className="shrink-0" style={{ width: CHAMP_W }}>
                <div className="mb-3.5 pb-2 border-b border-white/15">
                  <h3
                    className={`font-display ${
                      compact ? 'text-base' : 'text-lg'
                    } font-bold uppercase tracking-wider text-[#E0A92E]`}
                  >
                    Juara 1
                  </h3>
                </div>
                <div className="relative" style={{ height: bodyH }}>
                  <div
                    style={{ top: bodyH / 2 - 44, height: 88 }}
                    className={`absolute left-0 right-0 rounded-2xl p-3 border flex items-center gap-3 ${
                      championTeam
                        ? 'bg-[#E0A92E]/15 border-[#E0A92E] shadow-[0_0_24px_rgba(224,169,46,0.2)]'
                        : 'bg-[#042430]/70 border-white/15'
                    }`}
                  >
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                        championTeam
                          ? 'bg-[#E0A92E] text-[#042836]'
                          : 'bg-[#063A4E] text-cyan-200/60'
                      }`}
                    >
                      <Trophy className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[10px] uppercase tracking-wider text-[#E0A92E] font-bold">
                        Champion
                      </div>
                      <div className="font-display text-base font-bold text-white truncate leading-tight">
                        {championTeam ? championTeam.name : 'Menunggu Juara'}
                      </div>
                      {championTeam && (
                        <div className="text-[11px] text-cyan-100/75 truncate">
                          {championTeam.player1} / {championTeam.player2}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Optional 3rd-Place Consolation Match */}
      {thirdPlaceMatch && (
        <div className="poster-card rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="text-xs uppercase tracking-wider text-[#6FF3F0] font-semibold">
              Pertandingan Tambahan
            </div>
            <h3 className="font-display text-xl sm:text-2xl font-bold uppercase text-[#E0A92E]">
              Perebutan Juara 3
            </h3>
            {thirdPlaceMatch.status === 'finished' && thirdPlaceMatch.winnerId && (
              <p className="text-xs text-emerald-300 mt-0.5 font-medium">
                Juara 3: {teamMap.get(thirdPlaceMatch.winnerId)?.name ?? '-'}
              </p>
            )}
          </div>
          <div className="w-full sm:w-[270px]">
            <TreeMatchNode
              match={thirdPlaceMatch}
              teamMap={teamMap}
              category={category}
              compact={compact}
            />
          </div>
        </div>
      )}
    </div>
  );
};

export const TreeMatchNode: React.FC<{
  match: Match;
  teamMap: Map<string, Team>;
  category: Category;
  compact?: boolean;
  activeDrawSlot?: ActiveDrawSlotHighlight | null;
  highlightedTeamId?: string | null;
}> = ({ match, teamMap, category, compact = false, activeDrawSlot = null, highlightedTeamId = null }) => {
  const tA = match.teamAId ? teamMap.get(match.teamAId) : undefined;
  const tB = match.teamBId ? teamMap.get(match.teamBId) : undefined;
  const isWinA = match.status === 'finished' && match.winnerId && match.winnerId === match.teamAId;
  const isWinB = match.status === 'finished' && match.winnerId && match.winnerId === match.teamBId;
  const isLive = match.status === 'live';

  const isDrawTargetMatch =
    Boolean(activeDrawSlot) &&
    match.roundNumber === activeDrawSlot!.roundNumber &&
    match.bracketPosition === activeDrawSlot!.matchPosition;

  const isActiveSideA = isDrawTargetMatch && activeDrawSlot?.side === 'A' && !match.teamAId;
  const isActiveSideB = isDrawTargetMatch && activeDrawSlot?.side === 'B' && !match.teamBId;

  const isJustLandedA = Boolean(highlightedTeamId && match.teamAId === highlightedTeamId);
  const isJustLandedB = Boolean(highlightedTeamId && match.teamBId === highlightedTeamId);

  const setSumA = match.scoreState.sets.map((s) => s.a).join(' ');
  const setSumB = match.scoreState.sets.map((s) => s.b).join(' ');
  const rules = getEffectiveMatchRules(category, match);

  const renderLabelA = () => {
    if (tA?.name) return tA.name;
    if (isActiveSideA) {
      return activeDrawSlot?.isSpinning ? 'Sedang diundi...' : 'Giliran diundi';
    }
    return match.teamALabel ?? 'TBD';
  };

  const renderLabelB = () => {
    if (tB?.name) return tB.name;
    if (isActiveSideB) {
      return activeDrawSlot?.isSpinning ? 'Sedang diundi...' : 'Giliran diundi';
    }
    return match.teamBLabel ?? 'TBD';
  };

  const rowH = compact ? 'h-[31px]' : 'h-[34px]';

  return (
    <div
      className={`h-full rounded-xl ${compact ? 'p-2' : 'p-2.5'} flex flex-col justify-between border transition-colors ${
        isLive
          ? 'poster-card-live border-[#6FF3F0]'
          : isDrawTargetMatch
          ? 'bg-[#063A4E]/95 border-[#6FF3F0] ring-1 ring-[#6FF3F0]/40'
          : 'bg-[#052D3D]/95 border-[#6FF3F0]/25'
      }`}
    >
      <div className="flex items-center justify-between gap-2 text-[10px] text-cyan-100/70">
        <span className="truncate">
          {match.isBye
            ? 'BYE'
            : `Lap. ${match.courtNumber ?? '-'} · ${
                rules.matchFormat === 'best_of_3' ? 'Bo3' : `Set ${rules.targetGames}`
              }`}
        </span>
        {isLive ? (
          <span className="text-[#6FF3F0] font-bold inline-flex items-center gap-1 shrink-0">
            <span className="w-1.5 h-1.5 rounded-full bg-[#6FF3F0] animate-live-blink" />
            LIVE
          </span>
        ) : isDrawTargetMatch && activeDrawSlot ? (
          <span className="text-[#6FF3F0] font-bold uppercase tracking-wider shrink-0">
            {activeDrawSlot.isSpinning
              ? `Diundi: ${activeDrawSlot.side}`
              : `Giliran: ${activeDrawSlot.side}`}
          </span>
        ) : match.status === 'finished' && !match.isBye ? (
          <span className="text-[#E0A92E] font-semibold shrink-0">Selesai</span>
        ) : (
          <span className="shrink-0">{match.scheduledTime ?? 'Jadwal'}</span>
        )}
      </div>

      <div className="space-y-1 text-xs">
        <div
          className={`${rowH} flex items-center justify-between gap-2 rounded-lg px-2 border transition-colors ${
            isJustLandedA
              ? 'bg-[#074458] border-[#E0A92E] text-[#E0A92E] font-bold'
              : isActiveSideA
              ? 'bg-[#053A4C] border-[#6FF3F0] text-[#6FF3F0] font-semibold'
              : isWinA
              ? 'bg-[#031F2B] border-[#E0A92E]/50 text-[#E0A92E] font-bold'
              : 'bg-[#031F2B] border-white/5 text-white'
          }`}
        >
          <span className="truncate">{renderLabelA()}</span>
          <span className="tabular-score shrink-0 text-xs sm:text-sm">
            {match.isBye ? (isWinA ? 'BYE' : '-') : isLive ? match.scoreState.gameA : setSumA || '-'}
          </span>
        </div>

        <div
          className={`${rowH} flex items-center justify-between gap-2 rounded-lg px-2 border transition-colors ${
            isJustLandedB
              ? 'bg-[#074458] border-[#E0A92E] text-[#E0A92E] font-bold'
              : isActiveSideB
              ? 'bg-[#053A4C] border-[#6FF3F0] text-[#6FF3F0] font-semibold'
              : isWinB
              ? 'bg-[#031F2B] border-[#E0A92E]/50 text-[#E0A92E] font-bold'
              : 'bg-[#031F2B] border-white/5 text-white'
          }`}
        >
          <span className="truncate">{renderLabelB()}</span>
          <span className="tabular-score shrink-0 text-xs sm:text-sm">
            {match.isBye ? (isWinB ? 'BYE' : '-') : isLive ? match.scoreState.gameB : setSumB || '-'}
          </span>
        </div>
      </div>
    </div>
  );
};
