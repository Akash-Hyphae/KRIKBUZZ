import { useEffect } from 'react';
import { X } from 'lucide-react';
import { AuthModal } from './components/AuthModal.tsx';
import { ShellLayout } from './components/ShellLayout.tsx';
import { useMatchSocket } from './hooks/useMatchSocket.ts';
import { useOnlineStatus, useWicketNotifications } from './hooks/usePWA.ts';
import { AdminPage } from './pages/AdminPage.tsx';
import { DemoArenaPage } from './pages/DemoArenaPage.tsx';
import { HomePage } from './pages/HomePage.tsx';
import { ProfilePage } from './pages/ProfilePage.tsx';
import { RealAnalyticsPage } from './pages/RealAnalyticsPage.tsx';
import { RealMatchCentrePage } from './pages/RealMatchCentrePage.tsx';
import { RealMatchesListPage } from './pages/RealMatchesListPage.tsx';
import { SeriesPage } from './pages/SeriesPage.tsx';
import { useMatchStore } from './store/useMatchStore.ts';

export default function App() {
  const isOnline = useOnlineStatus();
  const wicketAlerts = useWicketNotifications();

  const {
    activePage,
    selectedMatchId,
    snapshot,
    wicketAlert,
    authModalOpen,
    authInitialMode,
    isOfflineCached,
    loadRealOverview,
    loadAllMatchData,
    syncFromPopState,
    refreshAnalytics,
    setConnectionMeta,
    setWicketAlert,
    closeAuth,
    setAuth,
    applyBallOrdered,
    applyScoreUpdate,
    applyCommentaryUpdate,
    applyChatMessage,
    applyPredictionLocked,
    applyPredictionScored,
    applyMomentCreated,
    applyPulseUpdate,
    applySimulatorStatus,
  } = useMatchStore();

  // Always load verified real-world overview on mount
  useEffect(() => {
    void loadRealOverview(true);
  }, [loadRealOverview]);

  // Listen to browser back/forward navigation
  useEffect(() => {
    const onPop = () => syncFromPopState();
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [syncFromPopState]);

  // Determine if a live match stream should be connected on the current route
  const activeStreamMatchId =
    activePage === 'demo' ? 'demo' : activePage === 'match' ? selectedMatchId : null;

  useEffect(() => {
    if (activeStreamMatchId) {
      void loadAllMatchData(activeStreamMatchId, true);
    }
  }, [activeStreamMatchId, loadAllMatchData]);

  // Periodically refresh Match DNA, Momentum & Session Tracker as deliveries stream in
  useEffect(() => {
    if (!snapshot || !isOnline || !activeStreamMatchId) return;
    if (snapshot.match.id !== activeStreamMatchId) return;
    const seq = snapshot.match.latestSeq;
    if (seq <= 0 || seq % 3 !== 0) return;
    void refreshAnalytics(activeStreamMatchId);
  }, [snapshot?.match.latestSeq, snapshot?.match.id, activeStreamMatchId, isOnline, refreshAnalytics]);

  const { connectionState, lastSeq, replayedCount, forceReconnectReplay } = useMatchSocket({
    matchId: activeStreamMatchId,
    initialSinceSeq:
      activeStreamMatchId && snapshot?.match.id === activeStreamMatchId
        ? snapshot.match.latestSeq
        : 0,
    onBallOrdered: (ball) => applyBallOrdered(ball),
    onScoreUpdate: (payload) => applyScoreUpdate(payload),
    onCommentaryUpdate: (payload) => applyCommentaryUpdate(payload),
    onWicketAlert: (payload) => {
      setWicketAlert(payload);
      void wicketAlerts.notifyWicket(payload);
      window.setTimeout(() => {
        if (useMatchStore.getState().wicketAlert?.seq === payload.seq) {
          setWicketAlert(null);
        }
      }, 9000);
    },
    onChatMessage: (msg) => applyChatMessage(msg),
    onPredictionLocked: (payload) => applyPredictionLocked(payload),
    onPredictionScored: (payload) => applyPredictionScored(payload),
    onMomentCreated: (moment) => applyMomentCreated(moment),
    onPulseUpdate: (pulse) => applyPulseUpdate(pulse),
    onSimulatorStatus: (simStatus) => applySimulatorStatus(simStatus),
    onMatchReset: () => {
      if (activeStreamMatchId) {
        void loadAllMatchData(activeStreamMatchId, false);
      }
    },
    onMatchesUpdated: () => void loadRealOverview(false),
  });

  useEffect(() => {
    setConnectionMeta({ connectionState, lastSeq, replayedCount });
  }, [connectionState, lastSeq, replayedCount, setConnectionMeta]);

  // Automatically resynchronize match data when network connectivity returns (never submits stale predictions)
  useEffect(() => {
    const onReconnect = () => {
      void loadRealOverview(false);
      if (activeStreamMatchId) {
        void loadAllMatchData(activeStreamMatchId, false);
      }
      forceReconnectReplay();
    };
    window.addEventListener('online', onReconnect);
    return () => window.removeEventListener('online', onReconnect);
  }, [activeStreamMatchId, loadRealOverview, loadAllMatchData, forceReconnectReplay]);

  const renderPage = () => {
    switch (activePage) {
      case 'home':
        return <HomePage isOffline={!isOnline || isOfflineCached} onResync={forceReconnectReplay} />;
      case 'live':
        return <RealMatchesListPage mode="live" />;
      case 'upcoming':
        return <RealMatchesListPage mode="upcoming" />;
      case 'results':
        return <RealMatchesListPage mode="results" />;
      case 'series':
        return <SeriesPage />;
      case 'analytics':
        return <RealAnalyticsPage />;
      case 'match':
        return selectedMatchId ? (
          <RealMatchCentrePage matchId={selectedMatchId} />
        ) : (
          <RealMatchesListPage mode="live" />
        );
      case 'demo':
        return (
          <DemoArenaPage
            isOffline={!isOnline || isOfflineCached}
            onResync={forceReconnectReplay}
            wicketAlertsEnabled={wicketAlerts.enabled}
            wicketAlertsSupported={wicketAlerts.supported}
            onToggleWicketAlerts={wicketAlerts.toggle}
          />
        );
      case 'profile':
        return (
          <ProfilePage
            wicketAlertsEnabled={wicketAlerts.enabled}
            wicketAlertsSupported={wicketAlerts.supported}
            onToggleWicketAlerts={wicketAlerts.toggle}
          />
        );
      case 'admin':
        return <AdminPage />;
      default:
        return <HomePage isOffline={!isOnline || isOfflineCached} onResync={forceReconnectReplay} />;
    }
  };

  return (
    <>
      <ShellLayout isOffline={!isOnline || isOfflineCached} onResync={forceReconnectReplay}>
        {renderPage()}
      </ShellLayout>

      {/* Wicket Alert Toast */}
      {wicketAlert && (
        <div
          role="alert"
          className="fixed top-20 right-4 left-4 sm:left-auto sm:w-96 z-50 bg-[#A52B32] text-[#FFFFFF] p-4 shadow-lg border border-[#C64849]"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[11px] font-mono-tabular opacity-90">
                {wicketAlert.matchId === 'demo'
                  ? 'Demo Arena — Simulated Wicket'
                  : 'Wicket alert'}{' '}
                · {wicketAlert.score} ({wicketAlert.overs} ov)
              </p>
              <p className="font-serif-editorial text-lg font-semibold mt-0.5">
                {wicketAlert.dismissedBatter} departs
              </p>
              <p className="text-xs opacity-90 mt-1 leading-snug">{wicketAlert.commentary}</p>
            </div>
            <button
              type="button"
              onClick={() => setWicketAlert(null)}
              aria-label="Dismiss wicket alert"
              className="p-1 hover:bg-[#FFFFFF]/15 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      <AuthModal
        open={authModalOpen}
        onClose={closeAuth}
        initialMode={authInitialMode}
        onAuthenticated={(token, authedUser) => setAuth(token, authedUser)}
      />
    </>
  );
}
