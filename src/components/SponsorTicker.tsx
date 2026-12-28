import React from 'react';
import { getSponsorLogoZoomClass } from '../lib/sponsorZoom';
import type { SponsorItem } from '../lib/types';

interface SponsorTickerProps {
  sponsors: SponsorItem[];
}

export const SponsorTicker: React.FC<SponsorTickerProps> = ({ sponsors }) => {
  if (!sponsors || sponsors.length === 0) return null;

  const renderSponsorTrack = (trackKey: string, ariaHidden = false) => (
    <div
      key={trackKey}
      aria-hidden={ariaHidden || undefined}
      className="flex shrink-0 items-center gap-7 pr-7"
    >
      {sponsors.map((sp) => (
        <div
          key={`${trackKey}_${sp.id}`}
          className="inline-flex items-center gap-2.5 shrink-0 whitespace-nowrap"
        >
          {sp.logoUrl && (
            <span className="h-8 min-w-[36px] max-w-[96px] rounded-sm overflow-hidden inline-flex items-center justify-center shrink-0">
              <img
                src={sp.logoUrl}
                alt={ariaHidden ? '' : sp.name}
                referrerPolicy="no-referrer"
                className={`h-6 w-auto max-w-[76px] object-contain origin-center ${getSponsorLogoZoomClass(sp.logoZoom)}`}
              />
            </span>
          )}
          <span className="font-display text-sm sm:text-base font-bold uppercase tracking-wide text-white">
            {sp.name}
          </span>
          {sp.subtitle && (
            <span className="text-[11px] text-cyan-100/65 hidden sm:inline">
              · {sp.subtitle}
            </span>
          )}
          <span
            aria-hidden="true"
            className="ml-3 w-1.5 h-1.5 rounded-full bg-[#E0A92E]/70 shrink-0"
          />
        </div>
      ))}
    </div>
  );

  return (
    <div
      data-testid="sticky-sponsor-ticker"
      aria-label="Sponsor turnamen"
      className="w-full bg-[#021720]/82 backdrop-blur-xl border-b border-[#6FF3F0]/20 overflow-hidden"
    >
      <div className="max-w-7xl mx-auto px-3 sm:px-6 h-10 flex items-center gap-3">
        <span className="shrink-0 text-[10px] font-extrabold uppercase tracking-[0.18em] text-[#E0A92E] border-r border-white/15 pr-3">
          Sponsor
        </span>
        <div className="sponsor-ticker-group relative flex-1 min-w-0 overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_3%,black_97%,transparent)]">
          <div className="flex w-max items-center animate-sponsor-marquee">
            {renderSponsorTrack('track_a', false)}
            {renderSponsorTrack('track_b', true)}
          </div>
        </div>
      </div>
    </div>
  );
};
