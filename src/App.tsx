import { useCallback, useEffect, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import {
  GitBranch,
  Home,
  LayoutGrid,
  ListOrdered,
  LogIn,
  LogOut,
  Radio,
} from 'lucide-react';
import { AdminConsole } from './components/AdminConsole';
import { AuthModal } from './components/AuthModal';
import { HeroSection } from './components/HeroSection';
import { OrderOfPlayView } from './components/OrderOfPlayView';
import { PublicViews } from './components/PublicViews';
import { RefereeConsole } from './components/RefereeConsole';
import { RouletteDrawView } from './components/RouletteDrawView';
import { SponsorTicker } from './components/SponsorTicker';
import { TvModeView } from './components/TvModeView';
import type {
  DrawSpinPayload,
  Match,
  TournamentStateSnapshot,
  UserPublic,
} from './lib/types';
import { useSlidingNavIndicator } from './hooks/useSlidingNavIndicator';
import { apiRequest } from './utils/api';

type AppTab =
  | 'home'
  | 'live'
  | 'order_of_play'
  | 'schedule'
  | 'pools'
  | 'bracket'
  | 'participants'
  | 'tv'
  | 'draw'
  | 'referee'
  | 'admin';

const SLIDING_NAV_TABS: readonly AppTab[] = ['home', 'order_of_play', 'pools', 'bracket'];

export default function App() {
  const [state, setState] = useState<TournamentStateSnapshot | null>(null);
  const [currentUser, setCurrentUser] = useState<UserPublic | null>(null);
  const [needsAdminBootstrap, setNeedsAdminBootstrap] = useState(false);
  const [activeTab, setActiveTab] = useState<AppTab>('home');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [socketConnected, setSocketConnected] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const navVisible = Boolean(state) && activeTab !== 'tv';
  const desktopNav = useSlidingNavIndicator(activeTab, SLIDING_NAV_TABS, navVisible);
  const mobileNav = useSlidingNavIndicator(activeTab, SLIDING_NAV_TABS, navVisible);

  const fetchState = useCallback(async () => {
    try {
      const [snap, me] = await Promise.all([
        apiRequest<TournamentStateSnapshot>('/api/state'),
        apiRequest<{ user: UserPublic | null; needsAdminBootstrap: boolean }>('/api/auth/me'),
      ]);
      setState(snap);
      setCurrentUser(me.user);
      setNeedsAdminBootstrap(me.needsAdminBootstrap);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Gagal memuat data turnamen.');
    }
  }, []);

  useEffect(() => {
    fetchState();
  }, [fetchState]);

  // Real-time Socket.IO connection (relative URL, same port 3000)
  useEffect(() => {
    const socket: Socket = io({
      path: '/socket.io',
      withCredentials: true,
      transports: ['websocket', 'polling'],
    });

    socket.on('connect', () => setSocketConnected(true));
    socket.on('disconnect', () => setSocketConnected(false));

    socket.on('state:sync', (snap: TournamentStateSnapshot) => {
      setState(snap);
    });

    socket.on('state:updated', (snap: TournamentStateSnapshot) => {
      setState(snap);
    });

    socket.on('match:updated', (updatedMatch: Match) => {
      setState((prev) => {
        if (!prev) return prev;
        const exists = prev.matches.some((m) => m.id === updatedMatch.id);
        return {
          ...prev,
          matches: exists
            ? prev.matches.map((m) => (m.id === updatedMatch.id ? updatedMatch : m))
            : [...prev.matches, updatedMatch],
        };
      });
    });

    socket.on('draw:spun', (draw: DrawSpinPayload) => {
      setState((prev) => (prev ? { ...prev, lastDraw: draw } : prev));
    });

    return () => {
      socket.disconnect();
    };
  }, []);

  async function handleLogout() {
    await apiRequest('/api/auth/logout', { method: 'POST' });
    setCurrentUser(null);
    if (activeTab === 'admin' || activeTab === 'referee' || activeTab === 'draw') {
      setActiveTab('home');
    }
  }

  if (loadError && !state) {
    return (
      <div className="min-h-screen poster-arena-bg flex items-center justify-center p-6">
        <div className="poster-card rounded-2xl p-6 max-w-md text-center space-y-4">
          <p className="text-red-200 text-sm">{loadError}</p>
          <button
            type="button"
            onClick={fetchState}
            className="min-h-[48px] px-6 rounded-xl bg-[#E0A92E] text-[#042836] font-bold text-sm cursor-pointer"
          >
            Muat Ulang
          </button>
        </div>
      </div>
    );
  }

  if (!state) {
    return (
      <div className="min-h-screen poster-arena-bg flex items-center justify-center p-6">
        <div className="text-center space-y-3">
          <div className="w-12 h-12 rounded-full bg-[#E0A92E] text-[#042836] flex items-center justify-center font-display font-extrabold text-xl mx-auto">
            BSC
          </div>
          <p className="text-sm text-cyan-100/80">Memuat papan turnamen...</p>
        </div>
      </div>
    );
  }

  if (activeTab === 'tv') {
    return (
      <TvModeView
        tournament={state.tournament}
        categories={state.categories}
        teams={state.teams}
        matches={state.matches}
        onExit={() => setActiveTab('home')}
      />
    );
  }

  const isAdmin = currentUser?.role === 'admin';
  const isStaff = currentUser?.role === 'admin' || currentUser?.role === 'referee';
  const liveMatchCount = state.matches.filter((m) => m.status === 'live').length;

  return (
    <div className="min-h-screen poster-arena-bg text-white flex flex-col pb-28 md:pb-8">
      {/* Sticky Top Shell: Top Navbar + Sponsor Running Marquee */}
      <div className="sticky top-0 z-40">
        {/* Top Bar Contract: Brand Wordmark — Nav Links — Primary Action */}
        <header className="liquid-glass-header-dark">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-16 md:h-[72px] flex items-center justify-between gap-2 sm:gap-4 lg:gap-8">
          <button
            type="button"
            onClick={() => setActiveTab('home')}
            aria-label="EXIMATCH by EXIUM Tournament System — Beranda"
            className="flex items-center shrink-0 cursor-pointer rounded-lg overflow-hidden border border-[#6FF3F0]/20 bg-[#050c12] shadow-sm transition-opacity hover:opacity-90"
          >
            <img
              src="/assets/aistudio/IMG_20261227_174602_ffd5c482.jpg"
              alt="EXIMATCH by EXIUM Tournament System"
              className="h-10 sm:h-11 w-auto object-contain block"
            />
          </button>

          <nav
            ref={desktopNav.containerRef}
            aria-label="Navigasi utama desktop"
            data-testid="desktop-top-nav"
            className="relative hidden md:flex items-center gap-1.5 px-2 py-1 rounded-2xl bg-[#021720]/60 border border-white/15 shadow-[inset_0_1px_0_rgba(255,255,255,0.16)]"
          >
            <span
              ref={desktopNav.indicatorRef}
              data-testid="desktop-nav-highlight"
              aria-hidden="true"
              className="pointer-events-none absolute top-0 left-0 z-0 rounded-xl liquid-glass-pill liquid-glass-slider opacity-0"
            />
            {(
              [
                ['home', 'Beranda', Home],
                ['order_of_play', 'Order of Play', ListOrdered],
              ] as Array<[AppTab, string, typeof Home]>
            ).map(([tab, label, Icon]) => {
              const active = activeTab === tab;
              return (
                <button
                  key={tab}
                  ref={desktopNav.setItemRef(tab)}
                  type="button"
                  onClick={() => setActiveTab(tab)}
                  className={`relative z-10 flex flex-col items-center justify-center min-w-[64px] h-12 px-3 rounded-xl text-[11px] font-medium transition-colors duration-200 cursor-pointer whitespace-nowrap shrink-0 ${
                    active
                      ? 'text-[#E0A92E] font-semibold'
                      : 'text-cyan-50/80 hover:text-white'
                  }`}
                >
                  <Icon className="w-4 h-4 mb-0.5 drop-shadow-sm" />
                  <span>{label}</span>
                </button>
              );
            })}

            <button
              type="button"
              data-testid="desktop-nav-live-circle"
              aria-label={liveMatchCount > 0 ? `Live (${liveMatchCount} pertandingan aktif)` : 'Live'}
              onClick={() => setActiveTab('live')}
              className={`relative z-20 mx-1 w-[54px] h-[54px] rounded-full flex flex-col items-center justify-center transition-all duration-300 cursor-pointer shrink-0 ${
                activeTab === 'live'
                  ? 'liquid-glass-orb-active text-[#042836]'
                  : 'liquid-glass-orb text-white hover:brightness-110'
              }`}
            >
              <Radio className="w-4 h-4 drop-shadow-sm" />
              <span className="text-[9px] font-extrabold uppercase tracking-wider leading-none mt-0.5">
                Live
              </span>
            </button>

            {(
              [
                ['pools', 'Pool', LayoutGrid],
                ['bracket', 'Bagan', GitBranch],
              ] as Array<[AppTab, string, typeof Home]>
            ).map(([tab, label, Icon]) => {
              const active = activeTab === tab;
              return (
                <button
                  key={tab}
                  ref={desktopNav.setItemRef(tab)}
                  type="button"
                  onClick={() => setActiveTab(tab)}
                  className={`relative z-10 flex flex-col items-center justify-center min-w-[64px] h-12 px-3 rounded-xl text-[11px] font-medium transition-colors duration-200 cursor-pointer whitespace-nowrap shrink-0 ${
                    active
                      ? 'text-[#E0A92E] font-semibold'
                      : 'text-cyan-50/80 hover:text-white'
                  }`}
                >
                  <Icon className="w-4 h-4 mb-0.5 drop-shadow-sm" />
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            {currentUser ? (
              <button
                type="button"
                onClick={handleLogout}
                className="min-h-[40px] px-3 sm:px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Keluar ({currentUser.role === 'admin' ? 'Admin' : 'Wasit'})</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="min-h-[40px] px-3 sm:px-4 py-2 rounded-xl bg-[#E0A92E] hover:bg-[#F3C44E] text-[#042836] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>{needsAdminBootstrap ? 'Klaim Admin' : 'Masuk Panitia'}</span>
              </button>
            )}
          </div>
        </div>
        </header>
        <SponsorTicker sponsors={state.tournament.sponsors ?? []} />
      </div>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-4">
        {activeTab === 'home' && (
          <HeroSection
            tournament={state.tournament}
            categories={state.categories}
            teams={state.teams}
            matches={state.matches}
            isAdmin={isAdmin}
            isStaff={isStaff}
            needsAdminBootstrap={needsAdminBootstrap}
            onNavigateTab={(t) => setActiveTab(t)}
            onSelectCategory={(id) => setSelectedCategoryId(id)}
            onOpenAuth={() => setAuthModalOpen(true)}
          />
        )}

        {activeTab === 'order_of_play' && (
          <OrderOfPlayView
            categories={state.categories}
            teams={state.teams}
            matches={state.matches}
            courtCount={state.tournament.courtCount}
            orderOfPlayMode={state.tournament.orderOfPlayMode ?? 'auto'}
            orderOfPlayStartTime={state.tournament.orderOfPlayStartTime ?? '10:30'}
            orderOfPlayIntervalMinutes={state.tournament.orderOfPlayIntervalMinutes ?? 40}
            isAdmin={isAdmin}
            onStateRefresh={fetchState}
          />
        )}

        {(activeTab === 'live' ||
          activeTab === 'schedule' ||
          activeTab === 'pools' ||
          activeTab === 'bracket' ||
          activeTab === 'participants') && (
          <PublicViews
            activeView={activeTab}
            categories={state.categories}
            selectedCategoryId={selectedCategoryId}
            onSelectCategory={setSelectedCategoryId}
            teams={state.teams}
            matches={state.matches}
          />
        )}

        {activeTab === 'draw' && (
          <RouletteDrawView
            categories={state.categories}
            teams={state.teams}
            auditLogs={state.auditLogs}
            lastDraw={state.lastDraw}
            isAdmin={isAdmin}
            onStateRefresh={fetchState}
          />
        )}

        {activeTab === 'referee' && currentUser && isStaff && (
          <RefereeConsole
            currentUser={currentUser}
            categories={state.categories}
            teams={state.teams}
            matches={state.matches}
            socketConnected={socketConnected}
            onStateRefresh={fetchState}
          />
        )}

        {activeTab === 'admin' && isAdmin && (
          <AdminConsole
            tournament={state.tournament}
            categories={state.categories}
            teams={state.teams}
            matches={state.matches}
            auditLogs={state.auditLogs}
            onStateRefresh={fetchState}
          />
        )}
      </main>

      {/* Mobile Liquid Glass Floating Dock with centered Live Orb */}
      <nav
        aria-label="Navigasi utama ponsel"
        data-testid="mobile-bottom-nav"
        className="md:hidden fixed bottom-3 left-3 right-3 z-40 rounded-[28px] pb-[env(safe-area-inset-bottom)]"
      >
        {/* Masked Liquid Glass surface with circular notch so no bar line crosses inside the Live orb */}
        <div
          aria-hidden="true"
          className="liquid-glass-bar liquid-glass-bar-cutout pointer-events-none absolute inset-0 rounded-[28px] overflow-hidden"
        >
          <span className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-white/70 to-transparent" />
        </div>

        <div
          ref={mobileNav.containerRef}
          className="relative grid grid-cols-[1fr_78px_1fr] items-center h-16 px-1.5"
        >
          <span
            ref={mobileNav.indicatorRef}
            data-testid="mobile-nav-highlight"
            aria-hidden="true"
            className="pointer-events-none absolute top-0 left-0 z-0 rounded-2xl liquid-glass-pill liquid-glass-slider opacity-0"
          />

          {/* Left 2 tabs */}
          <div className="grid grid-cols-2 h-full items-center gap-0.5">
            {(
              [
                ['home', 'Beranda', Home],
                ['order_of_play', 'Order of Play', ListOrdered],
              ] as Array<[AppTab, string, typeof Home]>
            ).map(([tab, label, Icon]) => {
              const active = activeTab === tab;
              return (
                <button
                  key={tab}
                  ref={mobileNav.setItemRef(tab)}
                  type="button"
                  onClick={() => setActiveTab(tab)}
                  className={`relative z-10 flex flex-col items-center justify-center min-h-[48px] px-0.5 rounded-2xl text-[9.5px] sm:text-[10px] font-medium transition-colors duration-200 cursor-pointer whitespace-nowrap tracking-tight ${
                    active
                      ? 'text-[#E0A92E] font-semibold'
                      : 'text-cyan-50/80 hover:text-white'
                  }`}
                >
                  <Icon className="w-5 h-5 mb-0.5 drop-shadow-sm shrink-0" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          {/* Center standalone big Liquid Glass LIVE orb */}
          <div className="relative z-20 flex items-center justify-center h-full">
            <button
              type="button"
              data-testid="mobile-nav-live-circle"
              aria-label={liveMatchCount > 0 ? `Live (${liveMatchCount} pertandingan aktif)` : 'Live'}
              onClick={() => setActiveTab('live')}
              className={`relative -mt-6 w-[66px] h-[66px] rounded-full flex flex-col items-center justify-center transition-all duration-300 cursor-pointer overflow-hidden ${
                activeTab === 'live'
                  ? 'liquid-glass-orb-active text-[#042836]'
                  : 'liquid-glass-orb text-white'
              }`}
            >
              <Radio className="relative w-6 h-6 drop-shadow-sm" />
              <span className="relative text-[10px] font-extrabold uppercase tracking-wider leading-none mt-0.5">
                Live
              </span>
            </button>
          </div>

          {/* Right 2 tabs */}
          <div className="grid grid-cols-2 h-full items-center gap-0.5">
            {(
              [
                ['pools', 'Pool', LayoutGrid],
                ['bracket', 'Bagan', GitBranch],
              ] as Array<[AppTab, string, typeof Home]>
            ).map(([tab, label, Icon]) => {
              const active = activeTab === tab;
              return (
                <button
                  key={tab}
                  ref={mobileNav.setItemRef(tab)}
                  type="button"
                  onClick={() => setActiveTab(tab)}
                  className={`relative z-10 flex flex-col items-center justify-center min-h-[48px] rounded-2xl text-[10px] font-medium transition-colors duration-200 cursor-pointer ${
                    active
                      ? 'text-[#E0A92E] font-semibold'
                      : 'text-cyan-50/80 hover:text-white'
                  }`}
                >
                  <Icon className="w-5 h-5 mb-0.5 drop-shadow-sm" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </nav>

      <AuthModal
        isOpen={authModalOpen}
        needsAdminBootstrap={needsAdminBootstrap}
        onClose={() => setAuthModalOpen(false)}
        onSuccess={(user) => {
          setCurrentUser(user);
          setNeedsAdminBootstrap(false);
          if (user.role === 'referee') setActiveTab('referee');
          else setActiveTab('admin');
          fetchState();
        }}
      />
    </div>
  );
}
