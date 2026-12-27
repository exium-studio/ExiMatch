import { useCallback, useEffect, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import {
  Calendar,
  Dices,
  GitBranch,
  Home,
  LayoutGrid,
  LogIn,
  LogOut,
  Radio,
  Settings,
  Shield,
  Tv,
  Users,
} from 'lucide-react';
import { AdminConsole } from './components/AdminConsole';
import { AuthModal } from './components/AuthModal';
import { HeroSection } from './components/HeroSection';
import { PublicViews } from './components/PublicViews';
import { RefereeConsole } from './components/RefereeConsole';
import { RouletteDrawView } from './components/RouletteDrawView';
import { TvModeView } from './components/TvModeView';
import type {
  DrawSpinPayload,
  Match,
  TournamentStateSnapshot,
  UserPublic,
} from './lib/types';
import { apiRequest } from './utils/api';

type AppTab =
  | 'home'
  | 'live'
  | 'schedule'
  | 'pools'
  | 'bracket'
  | 'participants'
  | 'tv'
  | 'draw'
  | 'referee'
  | 'admin';

export default function App() {
  const [state, setState] = useState<TournamentStateSnapshot | null>(null);
  const [currentUser, setCurrentUser] = useState<UserPublic | null>(null);
  const [needsAdminBootstrap, setNeedsAdminBootstrap] = useState(false);
  const [activeTab, setActiveTab] = useState<AppTab>('home');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [socketConnected, setSocketConnected] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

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

  return (
    <div className="min-h-screen poster-arena-bg text-white flex flex-col pb-20 md:pb-8">
      {/* Top Bar Contract: Brand Wordmark — Nav Links — Primary Action */}
      <header className="sticky top-0 z-40 bg-[#042836]/90 backdrop-blur-md border-b border-white/10">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-2 sm:gap-4 lg:gap-8">
          <button
            type="button"
            onClick={() => setActiveTab('home')}
            aria-label="EXIMATCH by EXIUM Tournament System — Beranda"
            className="flex items-center shrink-0 cursor-pointer rounded-lg overflow-hidden border border-[#6FF3F0]/20 bg-[#050c12] shadow-sm transition-opacity hover:opacity-90"
          >
            <img
              src="/assets/aistudio/IMG_20261227_174602_ffd5c482.jpg"
              alt="EXIMATCH by EXIUM Tournament System"
              className="h-10 sm:h-12 w-auto object-contain block"
            />
          </button>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-cyan-100/80">
            <button
              type="button"
              onClick={() => setActiveTab('home')}
              className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                activeTab === 'home' ? 'text-[#E0A92E] font-semibold' : 'hover:text-white'
              }`}
            >
              Beranda
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('live')}
              className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                activeTab === 'live' ? 'text-[#E0A92E] font-semibold' : 'hover:text-white'
              }`}
            >
              Live
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('schedule')}
              className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                activeTab === 'schedule' ? 'text-[#E0A92E] font-semibold' : 'hover:text-white'
              }`}
            >
              Jadwal
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('pools')}
              className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                activeTab === 'pools' ? 'text-[#E0A92E] font-semibold' : 'hover:text-white'
              }`}
            >
              Pool
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('bracket')}
              className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                activeTab === 'bracket' ? 'text-[#E0A92E] font-semibold' : 'hover:text-white'
              }`}
            >
              Bagan
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('participants')}
              className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                activeTab === 'participants' ? 'text-[#E0A92E] font-semibold' : 'hover:text-white'
              }`}
            >
              Peserta
            </button>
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

      {/* Secondary Staff / Mode Workspace Toolbar (below header fold per Top Bar Contract) */}
      <div className="max-w-7xl w-full mx-auto px-4 sm:px-6 pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('tv')}
              className="min-h-[40px] px-3.5 rounded-xl bg-[#063A4E]/90 border border-white/15 text-xs font-semibold text-cyan-100 hover:text-white inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Tv className="w-3.5 h-3.5 text-[#6FF3F0]" />
              <span>Mode TV</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('draw')}
              className={`min-h-[40px] px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                activeTab === 'draw'
                  ? 'bg-[#E0A92E] text-[#042836] border-[#E0A92E]'
                  : 'bg-[#063A4E]/90 border-white/15 text-cyan-100 hover:text-white'
              }`}
            >
              <Dices className="w-3.5 h-3.5" />
              <span>Roulette Pool</span>
            </button>
            {isStaff && (
              <button
                type="button"
                onClick={() => setActiveTab('referee')}
                className={`min-h-[40px] px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                  activeTab === 'referee'
                    ? 'bg-[#6FF3F0] text-[#042836] border-[#6FF3F0]'
                    : 'bg-[#063A4E]/90 border-[#6FF3F0]/35 text-[#6FF3F0]'
                }`}
              >
                <Shield className="w-3.5 h-3.5" />
                <span>Layar Wasit</span>
              </button>
            )}
            {isAdmin && (
              <button
                type="button"
                onClick={() => setActiveTab('admin')}
                className={`min-h-[40px] px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                  activeTab === 'admin'
                    ? 'bg-[#E0A92E] text-[#042836] border-[#E0A92E]'
                    : 'bg-[#063A4E]/90 border-[#E0A92E]/40 text-[#E0A92E]'
                }`}
              >
                <Settings className="w-3.5 h-3.5" />
                <span>Panel Admin</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-4">
        {activeTab === 'home' && (
          <HeroSection
            tournament={state.tournament}
            categories={state.categories}
            teams={state.teams}
            matches={state.matches}
            onNavigateTab={(t) => setActiveTab(t)}
            onSelectCategory={(id) => setSelectedCategoryId(id)}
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

      {/* Mobile Bottom Navigation Bar (<= 15% height, >= 48px touch targets) */}
      <nav
        aria-label="Navigasi utama ponsel"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#031F2B]/95 backdrop-blur-md border-t border-white/15"
      >
        <div className="grid grid-cols-6 h-16">
          {(
            [
              ['home', 'Beranda', Home],
              ['live', 'Live', Radio],
              ['schedule', 'Jadwal', Calendar],
              ['pools', 'Pool', LayoutGrid],
              ['bracket', 'Bagan', GitBranch],
              ['participants', 'Peserta', Users],
            ] as Array<[AppTab, string, typeof Home]>
          ).map(([tab, label, Icon]) => {
            const active = activeTab === tab;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => setActiveTab(tab)}
                className={`flex flex-col items-center justify-center min-h-[48px] text-[11px] font-medium transition-colors cursor-pointer ${
                  active ? 'text-[#E0A92E]' : 'text-cyan-100/70'
                }`}
              >
                <Icon className="w-5 h-5 mb-0.5" />
                <span>{label}</span>
              </button>
            );
          })}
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
