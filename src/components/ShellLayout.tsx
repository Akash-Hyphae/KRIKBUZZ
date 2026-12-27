import React from 'react';
import {
  BarChart3,
  CalendarDays,
  Compass,
  FlaskConical,
  Menu,
  Radio,
  Shield,
  Trophy,
  User,
  X,
  CheckCircle2,
  WifiOff,
} from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton.tsx';
import { SportScoreAttribution } from './SportScoreAttribution.tsx';
import {
  OFFLINE_BANNER_TEXT,
  formatSyncTimestamp,
  listCachedMatches,
} from '../lib/offlineCache.ts';
import { useMatchStore } from '../store/useMatchStore.ts';
import type { PageId } from '../types.ts';

interface NavItemDef {
  id: PageId;
  label: string;
  shortLabel: string;
  icon: React.FC<{ className?: string }>;
  badge?: string;
}

const DESKTOP_NAV_ITEMS: NavItemDef[] = [
  { id: 'home', label: 'Home', shortLabel: 'Home', icon: Compass },
  { id: 'live', label: 'Live Matches', shortLabel: 'Live', icon: Radio },
  { id: 'upcoming', label: 'Upcoming', shortLabel: 'Fixtures', icon: CalendarDays },
  { id: 'results', label: 'Results', shortLabel: 'Results', icon: CheckCircle2 },
  { id: 'series', label: 'Series', shortLabel: 'Series', icon: Trophy },
  { id: 'analytics', label: 'Analytics', shortLabel: 'Analytics', icon: BarChart3 },
  { id: 'demo', label: 'Demo Arena', shortLabel: 'Demo', icon: FlaskConical, badge: 'SIM' },
  { id: 'profile', label: 'Profile', shortLabel: 'Profile', icon: User },
];

const MOBILE_BAR_ITEMS: NavItemDef[] = [
  { id: 'home', label: 'Home', shortLabel: 'Home', icon: Compass },
  { id: 'live', label: 'Live Matches', shortLabel: 'Live', icon: Radio },
  { id: 'upcoming', label: 'Upcoming', shortLabel: 'Fixtures', icon: CalendarDays },
  { id: 'results', label: 'Results', shortLabel: 'Results', icon: CheckCircle2 },
];

const PAGE_LABELS: Record<PageId, string> = {
  home: 'KRIKBUZZ LIVE',
  live: 'Live Matches',
  upcoming: 'Upcoming Fixtures',
  results: 'Recent Results',
  series: 'Series & Tournaments',
  analytics: 'Cricket Analytics',
  match: 'Match Centre',
  demo: 'Demo Arena — Simulation',
  profile: 'Fan Profile & History',
  admin: 'Admin Console',
};

export const ShellLayout: React.FC<{
  isOffline: boolean;
  onResync: () => void;
  children: React.ReactNode;
}> = ({ isOffline, children }) => {
  const {
    activePage,
    setActivePage,
    mobileDrawerOpen,
    setMobileDrawerOpen,
    user,
    openAuth,
    signOut,
    realLive,
    apiStatus,
    offlineSyncedAt,
    navigate,
  } = useMatchStore();
  const cachedMatches = isOffline ? listCachedMatches() : [];

  const isAdmin = user?.role === 'admin';
  const navItems: NavItemDef[] = isAdmin
    ? [...DESKTOP_NAV_ITEMS, { id: 'admin', label: 'Admin', shortLabel: 'Admin', icon: Shield }]
    : DESKTOP_NAV_ITEMS;

  const renderNavLinks = () => (
    <div className="space-y-1">
      {navItems.map((item) => {
        const Icon = item.icon;
        const active =
          activePage === item.id || (activePage === 'match' && item.id === 'live');
        const isDemo = item.id === 'demo';
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => setActivePage(item.id)}
            className={`w-full min-h-[40px] px-3 flex items-center justify-between gap-2 text-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              active
                ? isDemo
                  ? 'bg-[#B18A50]/20 text-[#202923] font-semibold border border-[#B18A50]/50'
                  : 'bg-[#173F32] text-[#F7F5EF] font-medium'
                : 'text-[#202923] hover:bg-[#EEEAE0]'
            }`}
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <Icon
                className={`w-4 h-4 shrink-0 ${
                  active
                    ? isDemo
                      ? 'text-[#6F5328]'
                      : 'text-[#B18A50]'
                    : 'text-[#777C76]'
                }`}
              />
              <span className="truncate">{item.label}</span>
            </span>
            {item.id === 'live' && realLive.length > 0 && (
              <span className="px-1.5 py-0.5 text-[10px] font-mono-tabular font-semibold bg-[#A52B32] text-[#FFFFFF]">
                {realLive.length}
              </span>
            )}
            {item.badge && (
              <span className="px-1.5 py-0.5 text-[9px] font-semibold tracking-wider bg-[#B18A50]/20 text-[#6F5328] border border-[#B18A50]/40">
                {item.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F7F5EF] text-[#202923] flex overflow-x-clip">
      {/* Desktop Left Navigation Rail */}
      <aside
        aria-label="Primary navigation"
        className="hidden lg:flex lg:flex-col lg:fixed lg:inset-y-0 lg:left-0 lg:w-60 bg-[#FFFFFF] border-r border-[#DCD6C8] z-30"
      >
        <div className="h-16 px-5 border-b border-[#DCD6C8] flex items-center">
          <button
            type="button"
            onClick={() => setActivePage('home')}
            className="font-serif-editorial text-xl font-semibold tracking-tight text-[#173F32] whitespace-nowrap shrink-0 cursor-pointer"
          >
            KRIKBUZZ LIVE
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-5">{renderNavLinks()}</nav>

        <div className="p-4 border-t border-[#DCD6C8] space-y-3 bg-[#F7F5EF]/60">
          <div className="text-[11px] text-[#777C76] space-y-1">
            <p className="font-medium text-[#202923]">Data Transparency</p>
            <p>
              Real feed:{' '}
              <span className="font-medium text-[#173F32]">
                {apiStatus?.status === 'ok'
                  ? apiStatus.provider === 'sportscore'
                    ? 'SportScore Connected'
                    : 'CricketData Fallback'
                  : apiStatus?.status === 'missing_key'
                    ? 'Key Required'
                    : apiStatus?.status === 'rate_limited'
                      ? 'Rate Limited'
                      : 'Unavailable'}
              </span>
            </p>
            <SportScoreAttribution compact />
          </div>
          <PWAInstallButton />
        </div>
      </aside>

      {/* Mobile Navigation Drawer ("More") */}
      {mobileDrawerOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-[#102D25]/55 backdrop-blur-xs"
            onClick={() => setMobileDrawerOpen(false)}
            aria-hidden="true"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="All pages navigation"
            className="relative w-72 max-w-[85vw] bg-[#FFFFFF] h-full border-r border-[#DCD6C8] flex flex-col shadow-xl"
          >
            <div className="h-14 px-4 border-b border-[#DCD6C8] flex items-center justify-between">
              <span className="font-serif-editorial text-lg font-semibold text-[#173F32]">
                KRIKBUZZ LIVE
              </span>
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(false)}
                aria-label="Close navigation menu"
                className="min-w-[40px] min-h-[40px] flex items-center justify-center text-[#777C76] hover:text-[#202923] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto px-3 py-4">{renderNavLinks()}</nav>
            <div className="p-4 border-t border-[#DCD6C8]">
              <PWAInstallButton />
            </div>
          </div>
        </div>
      )}

      {/* Content Column */}
      <div className="flex-1 lg:pl-60 flex flex-col min-w-0">
        <header className="sticky top-0 z-20 h-14 lg:h-16 bg-[#FFFFFF]/95 backdrop-blur-sm border-b border-[#DCD6C8]">
          <div className="h-full max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(true)}
                aria-label="Open menu"
                className="lg:hidden min-w-[40px] min-h-[40px] -ml-2 flex items-center justify-center text-[#202923] cursor-pointer"
              >
                <Menu className="w-5 h-5" />
              </button>
              <span className="lg:hidden font-serif-editorial text-lg font-semibold text-[#173F32] whitespace-nowrap truncate">
                {activePage === 'demo' ? 'Demo Arena' : 'KRIKBUZZ LIVE'}
              </span>
              <div className="hidden lg:flex items-center gap-2 text-sm min-w-0">
                <span className="font-semibold text-[#202923] whitespace-nowrap">
                  {PAGE_LABELS[activePage]}
                </span>
                {activePage === 'demo' && (
                  <span className="px-2 py-0.5 text-[10px] font-semibold tracking-wider bg-[#B18A50]/20 text-[#6F5328] border border-[#B18A50]/50">
                    SIMULATION
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              {user ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setActivePage('profile')}
                    className="hidden sm:inline-flex min-h-[38px] px-3 items-center text-xs font-medium text-[#202923] border border-[#DCD6C8] hover:bg-[#EEEAE0] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {user.name.split(' ')[0]}
                  </button>
                  <button
                    type="button"
                    onClick={signOut}
                    className="min-h-[38px] px-3 text-xs font-medium text-[#777C76] hover:text-[#A52B32] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Sign Out
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => openAuth('login')}
                  className="min-h-[38px] px-4 text-xs font-medium bg-[#173F32] hover:bg-[#102D25] text-[#F7F5EF] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Sign In
                </button>
              )}
            </div>
          </div>
        </header>

        {isOffline && (
          <div
            role="status"
            aria-live="polite"
            className="bg-[#B18A50] text-[#102D25] text-xs font-medium px-4 py-2.5 border-b border-[#8D6C3A]"
          >
            <div className="max-w-[1280px] mx-auto flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2">
                <WifiOff className="w-3.5 h-3.5 shrink-0" />
                <span>{OFFLINE_BANNER_TEXT}</span>
                {offlineSyncedAt && (
                  <span className="font-mono-tabular opacity-85">
                    · Last synced {formatSyncTimestamp(offlineSyncedAt)}
                  </span>
                )}
              </span>
              {cachedMatches.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="opacity-80">Cached:</span>
                  {cachedMatches.slice(0, 3).map((cm) => (
                    <button
                      key={cm.matchId}
                      type="button"
                      onClick={() => navigate(cm.isDemo ? 'demo' : 'match', cm.matchId)}
                      className="px-2 py-0.5 bg-[#102D25]/10 hover:bg-[#102D25]/20 border border-[#102D25]/25 text-[11px] font-medium cursor-pointer"
                    >
                      {cm.isDemo ? 'Demo Arena' : cm.title}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        <main className="flex-1 w-full max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-6 lg:py-8 pb-20 lg:pb-12 min-w-0">
          {children}
        </main>

        <footer className="hidden lg:block border-t border-[#DCD6C8] bg-[#FFFFFF]">
          <div className="max-w-[1280px] mx-auto px-8 py-5 flex flex-wrap items-center justify-between gap-4 text-xs text-[#777C76]">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-serif-editorial font-semibold text-[#173F32]">KRIKBUZZ LIVE</span>
              <span aria-hidden="true">·</span>
              <span>Real-world cricket data isolated from Demo Arena simulations</span>
              <span aria-hidden="true">·</span>
              <SportScoreAttribution />
            </div>
            <button
              type="button"
              onClick={() => setActivePage('demo')}
              className="text-[#173F32] hover:underline font-medium cursor-pointer"
            >
              Open Demo Arena (Simulation)
            </button>
          </div>
        </footer>
      </div>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Mobile quick navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 h-14 bg-[#FFFFFF]/95 backdrop-blur-md border-t border-[#DCD6C8] grid grid-cols-5"
      >
        {MOBILE_BAR_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activePage === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActivePage(item.id)}
              className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors cursor-pointer ${
                active ? 'text-[#173F32]' : 'text-[#777C76]'
              }`}
            >
              <Icon className={`w-4 h-4 ${active ? 'text-[#173F32]' : 'text-[#777C76]'}`} />
              <span>{item.shortLabel}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setMobileDrawerOpen(true)}
          className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors cursor-pointer ${
            mobileDrawerOpen ? 'text-[#173F32]' : 'text-[#777C76]'
          }`}
        >
          <Menu className="w-4 h-4" />
          <span>More</span>
        </button>
      </nav>
    </div>
  );
};
