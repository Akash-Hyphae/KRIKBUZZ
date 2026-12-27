import { create } from 'zustand';
import { apiRequest } from '../lib/api.ts';
import { loadCachedScorecard, saveCachedScorecard } from '../lib/offlineCache.ts';
import type { SocketConnectionState } from '../hooks/useMatchSocket.ts';
import type {
  BallEvent,
  ChatMessageRecord,
  ChatMuteRecord,
  CricketApiStatus,
  DemoTab,
  HealthResponse,
  InningsSummary,
  LeaderboardEntry,
  MatchDetailTab,
  MatchListItem,
  MatchSnapshotResponse,
  MomentRecord,
  NotificationRecord,
  PageId,
  PlayerRecord,
  PredictionRecord,
  RealOverviewResponse,
  SafeUser,
  SeriesRecord,
  WicketAlertPayload,
} from '../types.ts';

const REAL_OVERVIEW_CACHE_KEY = 'krikbuzz_real_overview_v1';
const PINNED_SEQS_KEY = 'krikbuzz_pinned_deliveries_v1';

function readInitialPins(): number[] {
  try {
    const saved = localStorage.getItem(PINNED_SEQS_KEY);
    return saved ? (JSON.parse(saved) as number[]) : [];
  } catch {
    return [];
  }
}

export function parseRouteFromPath(pathname: string): {
  page: PageId;
  matchId: string | null;
} {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/' || clean === '/home') return { page: 'home', matchId: null };
  if (clean === '/live') return { page: 'live', matchId: null };
  if (clean === '/upcoming' || clean === '/fixtures') return { page: 'upcoming', matchId: null };
  if (clean === '/results') return { page: 'results', matchId: null };
  if (clean === '/series') return { page: 'series', matchId: null };
  if (clean === '/analytics') return { page: 'analytics', matchId: null };
  if (clean === '/demo') return { page: 'demo', matchId: 'demo' };
  if (clean === '/profile') return { page: 'profile', matchId: null };
  if (clean === '/admin') return { page: 'admin', matchId: null };
  const matchExec = /^\/match\/([a-zA-Z0-9_-]+)$/.exec(clean);
  if (matchExec) {
    if (matchExec[1] === 'demo') return { page: 'demo', matchId: 'demo' };
    return { page: 'match', matchId: matchExec[1] };
  }
  return { page: 'home', matchId: null };
}

function pathForRoute(page: PageId, matchId?: string | null): string {
  switch (page) {
    case 'home':
      return '/';
    case 'live':
      return '/live';
    case 'upcoming':
      return '/upcoming';
    case 'results':
      return '/results';
    case 'series':
      return '/series';
    case 'analytics':
      return '/analytics';
    case 'demo':
      return '/demo';
    case 'profile':
      return '/profile';
    case 'admin':
      return '/admin';
    case 'match':
      return matchId ? `/match/${encodeURIComponent(matchId)}` : '/live';
    default:
      return '/';
  }
}

const initialRoute =
  typeof window !== 'undefined'
    ? parseRouteFromPath(window.location.pathname)
    : { page: 'home' as PageId, matchId: null };

interface MatchStoreState {
  // Navigation & layout
  activePage: PageId;
  matchDetailTab: MatchDetailTab;
  demoTab: DemoTab;
  mobileDrawerOpen: boolean;

  // Real-world cricket overview (strictly source === 'real', NEVER contains demo)
  apiStatus: CricketApiStatus | null;
  realLive: MatchListItem[];
  realUpcoming: MatchListItem[];
  realResults: MatchListItem[];
  realSeries: SeriesRecord[];
  overviewLoading: boolean;
  overviewError: string | null;
  syncingReal: boolean;

  // Active Match Centre / Demo Arena state
  selectedMatchId: string | null;
  matches: MatchListItem[]; // Full list only for Admin/API debug; UI real views read realLive/realUpcoming/realResults
  snapshot: MatchSnapshotResponse | null;
  allInnings: InningsSummary[];
  balls: BallEvent[];
  messages: ChatMessageRecord[];
  mutes: ChatMuteRecord[];
  leaderboard: LeaderboardEntry[];
  myPredictions: PredictionRecord[];
  myStats: LeaderboardEntry | null;
  players: PlayerRecord[];
  notifications: NotificationRecord[];
  health: HealthResponse | null;

  // Loading & connection states
  loading: boolean;
  loadError: string | null;
  playersLoading: boolean;
  notificationsLoading: boolean;
  isOfflineCached: boolean;
  offlineSyncedAt: string | null;
  connectionState: SocketConnectionState;
  lastSeq: number;
  replayedCount: number;
  wicketAlert: WicketAlertPayload | null;

  // In-memory auth session (JWT is never persisted to browser storage)
  authToken: string | null;
  user: SafeUser | null;
  authModalOpen: boolean;
  authInitialMode: 'login' | 'signup' | 'setup-admin';

  // Personal Cricket Companion bookmarked deliveries
  pinnedSeqs: number[];

  // Actions
  navigate: (page: PageId, matchId?: string | null) => void;
  setActivePage: (page: PageId) => void;
  setMatchDetailTab: (tab: MatchDetailTab) => void;
  setDemoTab: (tab: DemoTab) => void;
  syncFromPopState: () => void;
  setMobileDrawerOpen: (open: boolean) => void;
  setSelectedMatchId: (matchId: string) => void;
  setConnectionMeta: (meta: {
    connectionState: SocketConnectionState;
    lastSeq: number;
    replayedCount: number;
  }) => void;
  setWicketAlert: (alert: WicketAlertPayload | null) => void;
  openAuth: (mode?: 'login' | 'signup' | 'setup-admin') => void;
  closeAuth: () => void;
  setAuth: (token: string, user: SafeUser) => void;
  signOut: () => void;
  togglePin: (seq: number) => void;

  // Async API actions
  loadRealOverview: (showSpinner?: boolean) => Promise<void>;
  syncRealData: () => Promise<void>;
  loadHealth: () => Promise<void>;
  loadAllMatchData: (matchId: string, showSpinner?: boolean) => Promise<void>;
  loadInningsList: (matchId: string) => Promise<void>;
  loadPlayers: (matchId: string) => Promise<void>;
  loadNotifications: (matchId: string) => Promise<void>;
  loadUserPredictions: (matchId: string) => Promise<void>;
  loadMutes: (matchId: string) => Promise<void>;
  refreshAnalytics: (matchId: string) => Promise<void>;
  sendPulseAction: (kind: 'vote' | 'cheer', key: string) => Promise<void>;
  markNotificationRead: (notificationId: string) => Promise<void>;

  // Synchronous WebSocket state patchers
  applyBallOrdered: (ball: BallEvent) => void;
  applyScoreUpdate: (payload: {
    source?: 'snapshot' | 'ball';
    latestSeq?: number;
    currentInnings?: InningsSummary;
    striker?: string;
    nonStriker?: string;
    currentBowler?: string;
    currentOverNumber?: number;
    currentOverStarted?: boolean;
    day?: number;
    session?: 'Morning' | 'Afternoon' | 'Evening';
    status?: 'live' | 'completed' | 'upcoming';
    detailedStatus?: import('../types.ts').MatchDetailedStatus;
    rawStatusText?: string;
    resultText?: string | null;
    providerScores?: import('../types.ts').ProviderScoreItem[];
    lastSyncedAt?: string | null;
  }) => void;
  applyCommentaryUpdate: (payload: {
    seq: number;
    commentary: string;
    commentarySource: 'gemini' | 'engine' | 'provider';
  }) => void;
  applyChatMessage: (msg: ChatMessageRecord) => void;
  applyPredictionLocked: (payload: { innings: number; overNumber: number }) => void;
  applyPredictionScored: (payload: {
    settledPredictions?: PredictionRecord[];
    leaderboard: LeaderboardEntry[];
  }) => void;
  applyMomentCreated: (moment: MomentRecord) => void;
  applyMomentUpdated: (moment: MomentRecord) => void;
  applyPulseUpdate: (pulse: MatchSnapshotResponse['pulse']) => void;
  applySimulatorStatus: (status: MatchSnapshotResponse['simulator']) => void;
  addPrediction: (pred: PredictionRecord) => void;
  addOrUpdateMute: (mute: ChatMuteRecord) => void;
  removeMute: (mutedUserId: string) => void;
}

export const useMatchStore = create<MatchStoreState>((set, get) => ({
  activePage: initialRoute.page,
  matchDetailTab: 'overview',
  demoTab: 'live',
  mobileDrawerOpen: false,

  apiStatus: null,
  realLive: [],
  realUpcoming: [],
  realResults: [],
  realSeries: [],
  overviewLoading: true,
  overviewError: null,
  syncingReal: false,

  selectedMatchId: initialRoute.matchId,
  matches: [],
  snapshot: null,
  allInnings: [],
  balls: [],
  messages: [],
  mutes: [],
  leaderboard: [],
  myPredictions: [],
  myStats: null,
  players: [],
  notifications: [],
  health: null,

  loading: false,
  loadError: null,
  playersLoading: false,
  notificationsLoading: false,
  isOfflineCached: false,
  offlineSyncedAt: null,
  connectionState: 'offline',
  lastSeq: 0,
  replayedCount: 0,
  wicketAlert: null,

  authToken: null,
  user: null,
  authModalOpen: false,
  authInitialMode: 'login',

  pinnedSeqs: readInitialPins(),

  navigate: (page, matchId = null) => {
    const resolvedMatchId = page === 'demo' ? 'demo' : page === 'match' ? matchId : null;
    const targetPath = pathForRoute(page, resolvedMatchId);
    if (typeof window !== 'undefined' && window.location.pathname !== targetPath) {
      window.history.pushState({}, '', targetPath);
    }

    const prevMatch = get().selectedMatchId;
    set({
      activePage: page,
      mobileDrawerOpen: false,
      ...(resolvedMatchId ? { selectedMatchId: resolvedMatchId } : {}),
      ...(page === 'match' ? { matchDetailTab: 'overview' } : {}),
    });

    if (resolvedMatchId && resolvedMatchId !== prevMatch) {
      set({ snapshot: null, balls: [], messages: [], allInnings: [], players: [], leaderboard: [] });
      void get().loadAllMatchData(resolvedMatchId, true);
    } else if (resolvedMatchId && !get().snapshot) {
      void get().loadAllMatchData(resolvedMatchId, true);
    }

    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  },

  setActivePage: (page) => {
    get().navigate(page, page === 'demo' ? 'demo' : get().selectedMatchId);
  },

  setMatchDetailTab: (tab) => set({ matchDetailTab: tab }),
  setDemoTab: (tab) => set({ demoTab: tab }),

  syncFromPopState: () => {
    const parsed = parseRouteFromPath(window.location.pathname);
    set({
      activePage: parsed.page,
      mobileDrawerOpen: false,
      ...(parsed.matchId ? { selectedMatchId: parsed.matchId } : {}),
    });
    if (parsed.matchId) {
      void get().loadAllMatchData(parsed.matchId, true);
    }
  },

  setMobileDrawerOpen: (open) => set({ mobileDrawerOpen: open }),

  setSelectedMatchId: (matchId) => {
    if (matchId === 'demo') {
      get().navigate('demo', 'demo');
    } else {
      get().navigate('match', matchId);
    }
  },

  setConnectionMeta: (meta) => set(meta),

  setWicketAlert: (alert) => set({ wicketAlert: alert }),

  openAuth: (mode = 'login') => set({ authInitialMode: mode, authModalOpen: true }),
  closeAuth: () => set({ authModalOpen: false }),

  setAuth: (token, user) => {
    set({ authToken: token, user });
    const matchId = get().selectedMatchId;
    if (matchId) {
      void get().loadUserPredictions(matchId);
      void get().loadMutes(matchId);
    }
  },

  signOut: () =>
    set({
      authToken: null,
      user: null,
      myPredictions: [],
      myStats: null,
      mutes: [],
    }),

  togglePin: (seq) => {
    const cur = get().pinnedSeqs;
    const next = cur.includes(seq) ? cur.filter((s) => s !== seq) : [...cur, seq];
    try {
      localStorage.setItem(PINNED_SEQS_KEY, JSON.stringify(next));
    } catch {
      // ignore quota error
    }
    set({ pinnedSeqs: next });
  },

  loadRealOverview: async (showSpinner = false) => {
    if (showSpinner) set({ overviewLoading: true });
    set({ overviewError: null });
    try {
      const [overview, healthRes] = await Promise.all([
        apiRequest<RealOverviewResponse>('/api/matches/real'),
        apiRequest<HealthResponse>('/api/health').catch(() => null),
      ]);

      set({
        apiStatus: overview.apiStatus,
        realLive: overview.live.filter((m) => m.source === 'real' && !m.isDemo),
        realUpcoming: overview.upcoming.filter((m) => m.source === 'real' && !m.isDemo),
        realResults: overview.results.filter((m) => m.source === 'real' && !m.isDemo),
        realSeries: overview.series || [],
        overviewLoading: false,
        ...(healthRes ? { health: healthRes } : {}),
      });

      try {
        localStorage.setItem(REAL_OVERVIEW_CACHE_KEY, JSON.stringify(overview));
      } catch {
        // ignore quota errors
      }
    } catch (err) {
      try {
        const cached = localStorage.getItem(REAL_OVERVIEW_CACHE_KEY);
        if (cached) {
          const parsed = JSON.parse(cached) as RealOverviewResponse;
          set({
            apiStatus: {
              ...parsed.apiStatus,
              status: 'unavailable',
              usingCachedData: true,
              message: 'Unable to reach server. Displaying cached verified match listings.',
            },
            realLive: parsed.live.filter((m) => m.source === 'real' && !m.isDemo),
            realUpcoming: parsed.upcoming.filter((m) => m.source === 'real' && !m.isDemo),
            realResults: parsed.results.filter((m) => m.source === 'real' && !m.isDemo),
            realSeries: parsed.series || [],
            overviewLoading: false,
          });
          return;
        }
      } catch {
        // fall through
      }
      set({
        overviewError: (err as Error).message || 'Unable to load real-world cricket feed.',
        overviewLoading: false,
      });
    }
  },

  syncRealData: async () => {
    set({ syncingReal: true, overviewError: null });
    try {
      const res = await apiRequest<RealOverviewResponse>('/api/matches/sync', { method: 'POST' });
      set({
        apiStatus: res.apiStatus,
        realLive: (res.live || []).filter((m) => m.source === 'real' && !m.isDemo),
        realUpcoming: (res.upcoming || []).filter((m) => m.source === 'real' && !m.isDemo),
        realResults: (res.results || []).filter((m) => m.source === 'real' && !m.isDemo),
        realSeries: res.series || [],
        syncingReal: false,
      });
      const sel = get().selectedMatchId;
      if (sel && sel !== 'demo') {
        void get().loadAllMatchData(sel, false);
      }
    } catch (err) {
      set({
        overviewError: (err as Error).message || 'Retry failed.',
        syncingReal: false,
      });
    }
  },

  loadHealth: async () => {
    try {
      const healthRes = await apiRequest<HealthResponse>('/api/health');
      set({ health: healthRes, ...(healthRes.cricketApi ? { apiStatus: healthRes.cricketApi } : {}) });
    } catch {
      // non-fatal
    }
  },

  loadAllMatchData: async (matchId, showSpinner = false) => {
    if (showSpinner) set({ loading: true });
    set({ loadError: null, isOfflineCached: false });
    try {
      const [snapRes, inningsRes, chatRes, lbRes, healthRes] = await Promise.all([
        apiRequest<MatchSnapshotResponse>(`/api/matches/${matchId}`),
        apiRequest<{ innings: InningsSummary[] }>(`/api/matches/${matchId}/innings`).catch(() => ({
          innings: [] as InningsSummary[],
        })),
        apiRequest<{ messages: ChatMessageRecord[] }>(`/api/matches/${matchId}/chat?limit=60`),
        apiRequest<{ leaderboard: LeaderboardEntry[] }>(`/api/matches/${matchId}/leaderboard`),
        apiRequest<HealthResponse>('/api/health').catch(() => null),
      ]);

      const resolvedInnings =
        inningsRes.innings.length > 0
          ? inningsRes.innings
          : snapRes.match.inningsHistory || [];
      const savedEntry = saveCachedScorecard(matchId, snapRes, resolvedInnings);

      set({
        snapshot: snapRes,
        allInnings: resolvedInnings,
        balls: snapRes.recentBalls,
        messages: chatRes.messages,
        leaderboard: lbRes.leaderboard,
        ...(healthRes ? { health: healthRes } : {}),
        lastSeq: snapRes.match.latestSeq,
        offlineSyncedAt: savedEntry?.syncedAt || snapRes.match.lastSyncedAt || new Date().toISOString(),
        isOfflineCached: false,
        loading: false,
      });

      if (get().authToken) {
        void get().loadUserPredictions(matchId);
        void get().loadMutes(matchId);
      }
      void get().loadPlayers(matchId);
      void get().loadNotifications(matchId);
    } catch (err) {
      const cached = loadCachedScorecard(matchId);
      if (cached) {
        set({
          snapshot: cached.snapshot,
          allInnings: cached.allInnings,
          balls: cached.snapshot.recentBalls,
          loadError: null,
          isOfflineCached: true,
          offlineSyncedAt: cached.syncedAt,
          loading: false,
        });
        return;
      }
      set({
        loadError: (err as Error).message || 'Unable to load match centre.',
        loading: false,
      });
    }
  },

  loadInningsList: async (matchId) => {
    try {
      const res = await apiRequest<{ innings: InningsSummary[] }>(`/api/matches/${matchId}/innings`);
      set({ allInnings: res.innings || [] });
    } catch {
      // non-fatal
    }
  },

  loadPlayers: async (matchId) => {
    set({ playersLoading: true });
    try {
      const res = await apiRequest<{ players: PlayerRecord[] }>(`/api/matches/${matchId}/players`);
      set({ players: res.players || [], playersLoading: false });
    } catch {
      set({ playersLoading: false });
    }
  },

  loadNotifications: async (matchId) => {
    set({ notificationsLoading: true });
    try {
      const res = await apiRequest<{ notifications: NotificationRecord[] }>(
        `/api/matches/${matchId}/notifications?limit=30`
      );
      set({ notifications: res.notifications || [], notificationsLoading: false });
    } catch {
      set({ notificationsLoading: false });
    }
  },

  loadUserPredictions: async (matchId) => {
    const token = get().authToken;
    if (!token) {
      set({ myPredictions: [], myStats: null });
      return;
    }
    try {
      const res = await apiRequest<{ predictions: PredictionRecord[]; stats: LeaderboardEntry | null }>(
        `/api/matches/${matchId}/predictions/me`,
        {},
        token
      );
      set({ myPredictions: res.predictions, myStats: res.stats });
    } catch {
      // ignore non-fatal
    }
  },

  loadMutes: async (matchId) => {
    const token = get().authToken;
    if (!token) {
      set({ mutes: [] });
      return;
    }
    try {
      const res = await apiRequest<{ mutes: ChatMuteRecord[] }>(
        `/api/matches/${matchId}/chat/mutes`,
        {},
        token
      );
      set({ mutes: res.mutes || [] });
    } catch {
      set({ mutes: [] });
    }
  },

  refreshAnalytics: async (matchId) => {
    try {
      const res = await apiRequest<{
        dna: MatchSnapshotResponse['dna'];
        momentum: MatchSnapshotResponse['momentum'];
        sessions: MatchSnapshotResponse['sessions'];
      }>(`/api/matches/${matchId}/analytics`);
      const prev = get().snapshot;
      if (!prev || prev.match.id !== matchId) return;
      set({
        snapshot: {
          ...prev,
          dna: res.dna,
          momentum: res.momentum,
          sessions: res.sessions,
        },
      });
    } catch {
      // ignore
    }
  },

  sendPulseAction: async (kind, key) => {
    const matchId = get().selectedMatchId;
    if (!matchId) return;
    try {
      const res = await apiRequest<{ pulse: MatchSnapshotResponse['pulse'] }>(
        `/api/matches/${matchId}/pulse`,
        { method: 'POST', body: JSON.stringify({ kind, key }) }
      );
      const prev = get().snapshot;
      if (prev) set({ snapshot: { ...prev, pulse: res.pulse } });
    } catch {
      // ignore offline click
    }
  },

  markNotificationRead: async (notificationId) => {
    const { authToken, selectedMatchId, user } = get();
    if (!authToken || !user || !selectedMatchId) return;
    try {
      await apiRequest(
        `/api/matches/${selectedMatchId}/notifications/${notificationId}/read`,
        { method: 'POST' },
        authToken
      );
      set({
        notifications: get().notifications.map((n) =>
          n.id === notificationId && !n.readBy.includes(user.id)
            ? { ...n, readBy: [...n.readBy, user.id] }
            : n
        ),
      });
    } catch {
      // ignore
    }
  },

  applyBallOrdered: (ball) => {
    const prev = get().balls;
    if (prev.some((b) => b.seq === ball.seq)) return;
    const merged = [...prev, ball].sort((a, b) => a.seq - b.seq).slice(-160);
    set({ balls: merged });
  },

  applyScoreUpdate: (payload) => {
    const prev = get().snapshot;
    if (!prev) return;
    const isSnapshotPatch = payload.source === 'snapshot';
    const next: MatchSnapshotResponse = {
      ...prev,
      currentInnings:
        isSnapshotPatch && prev.currentInnings.batting.length > 0
          ? prev.currentInnings
          : payload.currentInnings || prev.currentInnings,
      match: {
        ...prev.match,
        latestSeq: payload.latestSeq ?? prev.match.latestSeq,
        striker: payload.striker ?? prev.match.striker,
        nonStriker: payload.nonStriker ?? prev.match.nonStriker,
        currentBowler: payload.currentBowler ?? prev.match.currentBowler,
        currentOverNumber: payload.currentOverNumber ?? prev.match.currentOverNumber,
        currentOverStarted: payload.currentOverStarted ?? prev.match.currentOverStarted,
        day: payload.day ?? prev.match.day,
        session: payload.session ?? prev.match.session,
        ...(payload.status ? { status: payload.status } : {}),
        ...(payload.detailedStatus ? { detailedStatus: payload.detailedStatus } : {}),
        ...(payload.rawStatusText !== undefined ? { rawStatusText: payload.rawStatusText } : {}),
        ...(payload.resultText !== undefined ? { resultText: payload.resultText } : {}),
        ...(payload.providerScores ? { providerScores: payload.providerScores } : {}),
        ...(payload.lastSyncedAt ? { lastSyncedAt: payload.lastSyncedAt } : {}),
      },
    };
    set({ snapshot: next });
    const saved = saveCachedScorecard(prev.match.id, next, get().allInnings);
    if (saved) set({ offlineSyncedAt: saved.syncedAt });
  },

  applyCommentaryUpdate: ({ seq, commentary, commentarySource }) => {
    set({
      balls: get().balls.map((b) => (b.seq === seq ? { ...b, commentary, commentarySource } : b)),
    });
  },

  applyChatMessage: (msg) => {
    const prev = get().messages;
    if (prev.some((m) => m.id === msg.id)) return;
    set({ messages: [...prev, msg].slice(-120) });
  },

  applyPredictionLocked: (payload) => {
    const prev = get().snapshot;
    if (
      prev &&
      prev.match.currentInnings === payload.innings &&
      prev.match.currentOverNumber === payload.overNumber
    ) {
      set({
        snapshot: {
          ...prev,
          match: { ...prev.match, currentOverStarted: true },
        },
      });
    }
  },

  applyPredictionScored: (payload) => {
    const { user, authToken, selectedMatchId, myPredictions } = get();
    const myEntry = user ? payload.leaderboard.find((e) => e.userId === user.id) || null : null;
    let nextPreds = myPredictions;
    if (payload.settledPredictions && payload.settledPredictions.length > 0 && user) {
      const mine = payload.settledPredictions.filter((p) => p.userId === user.id);
      if (mine.length > 0) {
        const byId = new Map(mine.map((m) => [m.id, m]));
        nextPreds = myPredictions.map((p) => byId.get(p.id) || p);
      }
    }
    set({
      leaderboard: payload.leaderboard,
      ...(myEntry ? { myStats: myEntry } : {}),
      myPredictions: nextPreds,
    });
    if (authToken && selectedMatchId) {
      void get().loadUserPredictions(selectedMatchId);
    }
  },

  applyMomentCreated: (moment) => {
    const prev = get().snapshot;
    if (!prev) return;
    set({
      snapshot: {
        ...prev,
        moments: [moment, ...prev.moments.filter((m) => m.id !== moment.id)].slice(0, 30),
      },
    });
  },

  applyMomentUpdated: (updated) => {
    const prev = get().snapshot;
    if (!prev) return;
    set({
      snapshot: {
        ...prev,
        moments: prev.moments.map((m) => (m.id === updated.id ? updated : m)),
      },
    });
  },

  applyPulseUpdate: (pulse) => {
    const prev = get().snapshot;
    if (prev) set({ snapshot: { ...prev, pulse } });
  },

  applySimulatorStatus: (simStatus) => {
    const prev = get().snapshot;
    const prevHealth = get().health;
    set({
      ...(prev ? { snapshot: { ...prev, simulator: simStatus } } : {}),
      ...(prevHealth ? { health: { ...prevHealth, simulator: simStatus } } : {}),
    });
  },

  addPrediction: (pred) => set({ myPredictions: [pred, ...get().myPredictions] }),

  addOrUpdateMute: (mute) =>
    set({ mutes: [...get().mutes.filter((m) => m.mutedUserId !== mute.mutedUserId), mute] }),

  removeMute: (mutedUserId) =>
    set({ mutes: get().mutes.filter((m) => m.mutedUserId !== mutedUserId) }),
}));
