import React from 'react';
import { FlaskConical } from 'lucide-react';
import { AskAIPage } from './AskAIPage.tsx';
import { CommentaryPage } from './CommentaryPage.tsx';
import { FanChatPage } from './FanChatPage.tsx';
import { LeaderboardPage } from './LeaderboardPage.tsx';
import { LiveMatchPage } from './LiveMatchPage.tsx';
import { MatchDNAPage } from './MatchDNAPage.tsx';
import { PlayerComparisonPage } from './PlayerComparisonPage.tsx';
import { PredictionsPage } from './PredictionsPage.tsx';
import { ScorecardPage } from './ScorecardPage.tsx';
import { ErrorState, PageSkeleton } from '../components/ui/StateViews.tsx';
import { useMatchStore } from '../store/useMatchStore.ts';
import type { DemoTab } from '../types.ts';

const DEMO_TABS: Array<{ id: DemoTab; label: string }> = [
  { id: 'live', label: 'Live Feed' },
  { id: 'scorecard', label: 'Scorecard' },
  { id: 'commentary', label: 'Commentary' },
  { id: 'predictions', label: 'Predictions' },
  { id: 'leaderboard', label: 'Leaderboard' },
  { id: 'chat', label: 'Fan Chat' },
  { id: 'ai', label: 'Ask the Match' },
  { id: 'dna', label: 'Match DNA' },
  { id: 'players', label: 'Players' },
];

export const DemoArenaPage: React.FC<{
  isOffline: boolean;
  onResync: () => void;
  wicketAlertsEnabled?: boolean;
  wicketAlertsSupported?: boolean;
  onToggleWicketAlerts?: () => Promise<{ ok: boolean; reason?: string }>;
}> = ({
  isOffline,
  onResync,
  wicketAlertsEnabled = false,
  wicketAlertsSupported = false,
  onToggleWicketAlerts,
}) => {
  const {
    demoTab,
    setDemoTab,
    snapshot,
    loading,
    loadError,
    loadAllMatchData,
    navigate,
  } = useMatchStore();

  const renderContent = () => {
    if (loading && !snapshot) return <PageSkeleton />;
    if (loadError && !snapshot) {
      return (
        <ErrorState
          message={loadError}
          onRetry={() => void loadAllMatchData('demo', true)}
        />
      );
    }

    switch (demoTab) {
      case 'scorecard':
        return <ScorecardPage />;
      case 'commentary':
        return <CommentaryPage />;
      case 'predictions':
        return <PredictionsPage />;
      case 'leaderboard':
        return <LeaderboardPage />;
      case 'chat':
        return <FanChatPage />;
      case 'ai':
        return <AskAIPage />;
      case 'dna':
        return <MatchDNAPage />;
      case 'players':
        return <PlayerComparisonPage />;
      case 'live':
      default:
        return (
          <LiveMatchPage
            isOffline={isOffline}
            onResync={onResync}
            wicketAlertsEnabled={wicketAlertsEnabled}
            wicketAlertsSupported={wicketAlertsSupported}
            onToggleWicketAlerts={onToggleWicketAlerts}
          />
        );
    }
  };

  return (
    <div className="space-y-6">
      {/* Permanent Simulation Banner */}
      <section
        role="region"
        aria-label="Simulation notice"
        className="bg-[#FFFFFF] border-2 border-[#B18A50] p-5 sm:p-6 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="px-2.5 py-1 text-[10px] font-semibold tracking-wider uppercase bg-[#B18A50]/20 text-[#6F5328] border border-[#B18A50]/50 inline-flex items-center gap-1.5">
              <FlaskConical className="w-3.5 h-3.5" />
              SIMULATION
            </span>
            <h1 className="font-serif-editorial text-2xl sm:text-3xl font-semibold text-[#173F32]">
              Demo Arena — Interactive Cricket Simulation
            </h1>
          </div>

          <button
            type="button"
            onClick={() => navigate('home')}
            className="text-xs font-medium text-[#173F32] hover:underline cursor-pointer"
          >
            Back to Real Matches →
          </button>
        </div>

        <p className="text-xs text-[#6F5328] leading-relaxed">
          This is a simulated cricket match created for demonstration and testing purposes. Scores, deliveries, predictions and match events do not represent an actual live cricket match. Simulated push notifications are disabled by default and require explicit opt-in under Profile.
        </p>
      </section>

      {/* Isolated Demo Sub-Navigation */}
      <nav
        aria-label="Demo Arena views"
        className="flex items-center gap-1 overflow-x-auto border-b border-[#DCD6C8] pb-px"
      >
        {DEMO_TABS.map((t) => {
          const active = demoTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setDemoTab(t.id)}
              className={`px-4 py-2.5 text-xs font-medium whitespace-nowrap border-b-2 transition-colors cursor-pointer ${
                active
                  ? 'border-[#B18A50] text-[#173F32]'
                  : 'border-transparent text-[#777C76] hover:text-[#202923]'
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </nav>

      {renderContent()}
    </div>
  );
};
