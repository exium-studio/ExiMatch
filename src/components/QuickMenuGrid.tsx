import React from 'react';
import {
  Calendar,
  Dices,
  GitBranch,
  LayoutGrid,
  LogIn,
  Radio,
  Settings,
  Shield,
  Tv,
  Users,
} from 'lucide-react';

export type QuickMenuTab =
  | 'live'
  | 'schedule'
  | 'pools'
  | 'bracket'
  | 'participants'
  | 'tv'
  | 'draw'
  | 'referee'
  | 'admin';

interface QuickMenuGridProps {
  liveCount: number;
  teamCount: number;
  isAdmin: boolean;
  isStaff: boolean;
  needsAdminBootstrap: boolean;
  onNavigateTab: (tab: QuickMenuTab) => void;
  onOpenAuth: () => void;
  testId?: string;
  className?: string;
}

interface MenuItemConfig {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  iconBgClass: string;
  iconColorClass: string;
  badge?: string | number | null;
  badgePulse?: boolean;
  onClick: () => void;
}

export const QuickMenuGrid: React.FC<QuickMenuGridProps> = ({
  liveCount,
  teamCount,
  isAdmin,
  isStaff,
  needsAdminBootstrap,
  onNavigateTab,
  onOpenAuth,
  testId = 'quick-menu-grid',
  className = '',
}) => {
  const items: MenuItemConfig[] = [
    {
      id: 'live',
      label: 'Live',
      icon: Radio,
      iconBgClass:
        'bg-gradient-to-br from-rose-500/35 via-red-500/25 to-rose-900/50 border-rose-400/50 shadow-[0_6px_18px_-4px_rgba(244,63,94,0.45)]',
      iconColorClass: 'text-rose-200',
      badge: liveCount > 0 ? liveCount : null,
      badgePulse: liveCount > 0,
      onClick: () => onNavigateTab('live'),
    },
    {
      id: 'schedule',
      label: 'Jadwal',
      icon: Calendar,
      iconBgClass:
        'bg-gradient-to-br from-amber-400/30 via-[#E0A92E]/25 to-amber-900/45 border-[#E0A92E]/45 shadow-[0_6px_18px_-4px_rgba(224,169,46,0.35)]',
      iconColorClass: 'text-[#F6D365]',
      onClick: () => onNavigateTab('schedule'),
    },
    {
      id: 'pools',
      label: 'Pool',
      icon: LayoutGrid,
      iconBgClass:
        'bg-gradient-to-br from-cyan-400/30 via-[#6FF3F0]/20 to-teal-900/50 border-[#6FF3F0]/45 shadow-[0_6px_18px_-4px_rgba(111,243,240,0.32)]',
      iconColorClass: 'text-[#6FF3F0]',
      onClick: () => onNavigateTab('pools'),
    },
    {
      id: 'bracket',
      label: 'Bagan',
      icon: GitBranch,
      iconBgClass:
        'bg-gradient-to-br from-sky-400/30 via-blue-500/20 to-sky-900/50 border-sky-400/45 shadow-[0_6px_18px_-4px_rgba(56,189,248,0.32)]',
      iconColorClass: 'text-sky-200',
      onClick: () => onNavigateTab('bracket'),
    },
    {
      id: 'participants',
      label: 'Peserta',
      icon: Users,
      iconBgClass:
        'bg-gradient-to-br from-emerald-400/30 via-teal-500/20 to-emerald-900/50 border-emerald-400/45 shadow-[0_6px_18px_-4px_rgba(52,211,153,0.32)]',
      iconColorClass: 'text-emerald-200',
      badge: teamCount > 0 ? teamCount : null,
      onClick: () => onNavigateTab('participants'),
    },
    {
      id: 'draw',
      label: 'Roulette',
      icon: Dices,
      iconBgClass:
        'bg-gradient-to-br from-violet-400/30 via-fuchsia-500/20 to-purple-900/50 border-violet-400/45 shadow-[0_6px_18px_-4px_rgba(167,139,250,0.35)]',
      iconColorClass: 'text-violet-200',
      onClick: () => onNavigateTab('draw'),
    },
    {
      id: 'tv',
      label: 'Mode TV',
      icon: Tv,
      iconBgClass:
        'bg-gradient-to-br from-indigo-400/30 via-cyan-500/20 to-slate-900/60 border-indigo-300/45 shadow-[0_6px_18px_-4px_rgba(129,140,248,0.35)]',
      iconColorClass: 'text-indigo-200',
      onClick: () => onNavigateTab('tv'),
    },
    isStaff
      ? {
          id: 'referee',
          label: 'Wasit',
          icon: Shield,
          iconBgClass:
            'bg-gradient-to-br from-[#6FF3F0]/35 via-cyan-500/25 to-teal-900/55 border-[#6FF3F0]/60 shadow-[0_6px_18px_-4px_rgba(111,243,240,0.4)]',
          iconColorClass: 'text-[#6FF3F0]',
          onClick: () => onNavigateTab('referee'),
        }
      : {
          id: 'auth',
          label: needsAdminBootstrap ? 'Klaim' : 'Panitia',
          icon: LogIn,
          iconBgClass:
            'bg-gradient-to-br from-slate-300/25 via-cyan-500/15 to-slate-900/60 border-white/30 shadow-[0_6px_18px_-4px_rgba(148,163,184,0.28)]',
          iconColorClass: 'text-amber-200',
          onClick: onOpenAuth,
        },
  ];

  return (
    <div
      data-testid={testId}
      className={`rounded-2xl border border-[#6FF3F0]/22 bg-[#021923]/72 backdrop-blur-md p-3 sm:p-3.5 shadow-[0_10px_28px_rgba(0,0,0,0.34)] ${className}`}
    >
      <div className="grid grid-cols-4 gap-2 sm:gap-2.5">
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={item.onClick}
              className="group flex flex-col items-center justify-start gap-1.5 py-1.5 px-1 rounded-xl hover:bg-white/[0.06] active:scale-95 transition-all cursor-pointer min-h-[68px]"
            >
              <div
                className={`relative w-11 h-11 sm:w-12 sm:h-12 rounded-2xl border flex items-center justify-center transition-transform duration-150 group-hover:-translate-y-0.5 ${item.iconBgClass}`}
              >
                <Icon className={`w-5 h-5 sm:w-[22px] sm:h-[22px] ${item.iconColorClass}`} />
                {item.badge !== null && item.badge !== undefined && (
                  <span
                    className={`absolute -top-1.5 -right-1.5 min-w-[20px] h-[18px] px-1 rounded-full text-[10px] font-extrabold tabular-nums flex items-center justify-center border border-[#042836] shadow-sm ${
                      item.badgePulse
                        ? 'bg-rose-500 text-white animate-pulse'
                        : 'bg-[#E0A92E] text-[#042836]'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </div>
              <span className="text-[11px] sm:text-xs font-semibold text-cyan-50/95 group-hover:text-white leading-tight text-center whitespace-nowrap">
                {item.label}
              </span>
            </button>
          );
        })}
      </div>

      {isAdmin && (
        <button
          type="button"
          onClick={() => onNavigateTab('admin')}
          className="mt-2.5 w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-gradient-to-r from-[#E0A92E]/22 via-[#E0A92E]/14 to-transparent hover:from-[#E0A92E]/32 border border-[#E0A92E]/45 flex items-center justify-between gap-2 text-xs font-bold text-[#F6D365] transition-colors cursor-pointer"
        >
          <span className="inline-flex items-center gap-2">
            <Settings className="w-4 h-4 text-[#E0A92E]" />
            <span>Panel Admin Turnamen</span>
          </span>
          <span className="text-[11px] text-[#E0A92E]">Buka →</span>
        </button>
      )}
    </div>
  );
};
