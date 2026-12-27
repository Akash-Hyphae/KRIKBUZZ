import React from 'react';
import {
  ArrowLeft,
  BarChart3,
  Lock,
  MessageSquare,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Users,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { EmptyState, ErrorState, PageSkeleton } from '../components/ui/StateViews.tsx';
import { NotificationSettings } from '../components/NotificationSettings.tsx';
import { SportScoreAttribution } from '../components/SportScoreAttribution.tsx';
import { useOnlineStatus } from '../hooks/usePWA.ts';
import { formatSyncTimestamp } from '../lib/offlineCache.ts';
import {
  formatMatchDateTime,
  formatUpdatedAgo,
  getFreshnessLabel,
  getStatusBadgeStyle,
} from '../lib/formatters.ts';
import { AskAIPage } from './AskAIPage.tsx';
import { CommentaryPage } from './CommentaryPage.tsx';
import { FanChatPage } from './FanChatPage.tsx';
import { PredictionsPage } from './PredictionsPage.tsx';
import { ScorecardPage } from './ScorecardPage.tsx';
import { useMatchStore } from '../store/useMatchStore.ts';
import type { MatchDetailTab } from '../types.ts';

const TABS: Array<{ id: MatchDetailTab; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'commentary', label: 'Live Commentary' },
  { id: 'scorecard', label: 'Scorecard' },
  { id: 'playing_xi', label: 'Playing XI' },
  { id: 'analytics', label: 'Analytics' },
  { id: 'predictions', label: 'Predictions' },
  { id: 'chat', label: 'Fan Chat' },
  { id: 'ai', label: 'Ask the Match' },
];

export const RealMatchCentrePage: React.FC<{
  matchId: string;
}> = ({ matchId }) => {
  const isOnline = useOnlineStatus();
  const {
    snapshot,
    loading,
    loadError,
    syncingReal,
    matchDetailTab,
    setMatchDetailTab,
    navigate,
    syncRealData,
    loadAllMatchData,
    balls,
    isOfflineCached,
    offlineSyncedAt,
  } = useMatchStore();
  const offlineMode = !isOnline || isOfflineCached;

  if (loading && !snapshot) return <PageSkeleton />;
  if (loadError && !snapshot) {
    return (
      <ErrorState
        message={loadError}
        onRetry={() => void loadAllMatchData(matchId, true)}
      />
    );
  }
  if (!snapshot) {
    return (
      <EmptyState
        title="Match record not found"
        description="This verified match may have moved or the data provider has not synced it yet."
        actionLabel="Back to Home"
        onAction={() => navigate('home')}
      />
    );
  }

  const { match, currentInnings, dna, momentum } = snapshot;
  const isStale = match.dataFreshness === 'stale';
  const hasBallByBall = Boolean(match.capabilities?.ballByBall) || balls.length > 0;
  const hasScorecard =
    Boolean(match.capabilities?.scorecard) ||
    currentInnings.batting.length > 0 ||
    (match.inningsHistory?.length ?? 0) > 0;
  const hasPlayingXI =
    Boolean(match.capabilities?.squad) &&
    (match.playingXI?.some((t) => t.players.length > 0) ?? false);
  const hasAnalytics =
    Boolean(match.capabilities?.analytics) && momentum.length > 0;
  const predictionsEnabled = Boolean(match.capabilities?.predictions);
  const { dateText, timeText, tzLabel } = formatMatchDateTime(match.dateTimeGMT);
  const providerScores = match.providerScores || [];

  return (
    <div className="space-y-6">
      {/* Back + Provenance Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => navigate('home')}
          className="text-xs font-medium text-[#173F32] hover:underline inline-flex items-center gap-1 cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to Match Centre
        </button>

        <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#777C76]">
          <SportScoreAttribution />
          <span aria-hidden="true">·</span>
          <span>Source: {match.provider}</span>
          <span aria-hidden="true">·</span>
          <span>{getFreshnessLabel(match.dataFreshness)}</span>
          {match.lastSyncedAt && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono-tabular">
                Updated {formatUpdatedAgo(match.lastSyncedAt)}
              </span>
            </>
          )}
          <NotificationSettings
            matchId={match.id}
            matchTitle={match.title}
            isDemoMatch={Boolean(match.isDemo)}
            compact
          />
          <button
            type="button"
            onClick={() => void syncRealData()}
            disabled={syncingReal || !isOnline}
            className="h-8 px-2.5 border border-[#DCD6C8] bg-[#FFFFFF] hover:border-[#173F32] text-[#202923] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <RefreshCw className={`w-3 h-3 ${syncingReal ? 'animate-spin' : ''}`} />
            Sync
          </button>
        </div>
      </div>

      {/* Match Header Banner */}
      <header className="bg-[#FFFFFF] border border-[#DCD6C8] p-6 sm:p-7 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider ${
                offlineMode
                  ? 'bg-[#B18A50]/25 text-[#5D441B] border border-[#B18A50]/60'
                  : getStatusBadgeStyle(match.detailedStatus, match.isDemo)
              }`}
            >
              {offlineMode ? 'OFFLINE · CACHED' : match.detailedStatus}
            </span>
            <span className="text-xs font-mono-tabular text-[#777C76]">{match.format}</span>
            {offlineMode && (offlineSyncedAt || match.lastSyncedAt) && (
              <span className="text-[11px] font-mono-tabular text-[#5D441B]">
                Synced {formatSyncTimestamp(offlineSyncedAt || match.lastSyncedAt)}
              </span>
            )}
            {!offlineMode && isStale && (
              <span className="px-2 py-0.5 text-[10px] font-medium bg-[#B18A50]/20 text-[#5D441B] border border-[#B18A50]/40 inline-flex items-center gap-1">
                <ShieldAlert className="w-3 h-3" />
                Potentially outdated
              </span>
            )}
          </div>
          <span className="text-xs font-mono-tabular text-[#777C76]">
            {dateText}
            {timeText ? ` · ${timeText} ${tzLabel}` : ''}
          </span>
        </div>

        <div className="space-y-2">
          <div className="flex items-center gap-2">
            {match.competitionLogo && (
              <img
                src={match.competitionLogo}
                alt=""
                className="w-4 h-4 rounded-sm object-contain shrink-0"
              />
            )}
            <p className="text-xs text-[#777C76]">
              {match.series}
              {match.country ? ` · ${match.country}` : ''}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {match.homeLogo && (
              <img
                src={match.homeLogo}
                alt={match.teams.home.name}
                className="w-8 h-8 rounded-full object-cover border border-[#DCD6C8] bg-[#F7F5EF]"
              />
            )}
            <h1 className="font-serif-editorial text-2xl sm:text-4xl font-semibold text-[#173F32]">
              {match.title}
            </h1>
            {match.awayLogo && (
              <img
                src={match.awayLogo}
                alt={match.teams.away.name}
                className="w-8 h-8 rounded-full object-cover border border-[#DCD6C8] bg-[#F7F5EF]"
              />
            )}
          </div>
          <p className="text-xs text-[#777C76]">{match.venue}</p>
        </div>

        {/* Verified Score Summary */}
        {providerScores.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-[#EEEAE0]">
            {providerScores.map((sc, i) => (
              <div key={i} className="bg-[#F7F5EF] border border-[#DCD6C8] p-3.5">
                <p className="text-[11px] text-[#777C76] truncate">{sc.inning}</p>
                <p className="font-mono-tabular text-2xl font-semibold text-[#173F32] mt-0.5">
                  {sc.r}/{sc.w}{' '}
                  <span className="text-xs font-normal text-[#777C76]">
                    ({sc.oversText || sc.o} ov)
                  </span>
                </p>
              </div>
            ))}
          </div>
        ) : currentInnings.batting.length > 0 ? (
          <div className="pt-3 border-t border-[#EEEAE0] flex flex-wrap items-baseline gap-4">
            <span className="text-sm font-medium text-[#202923]">{currentInnings.battingTeam}</span>
            <span className="font-mono-tabular text-3xl font-semibold text-[#173F32]">
              {currentInnings.runs}/{currentInnings.wickets}
            </span>
            <span className="font-mono-tabular text-sm text-[#777C76]">
              ({currentInnings.overs} ov · CRR {currentInnings.runRate})
            </span>
          </div>
        ) : null}

        {(match.resultText || match.rawStatusText) && (
          <p className="text-sm font-medium text-[#173F32]">
            {match.resultText || match.rawStatusText}
          </p>
        )}
      </header>

      {/* 8-Tab Bar */}
      <nav
        aria-label="Match Centre sections"
        className="flex items-center gap-1 overflow-x-auto border-b border-[#DCD6C8] pb-px"
      >
        {TABS.map((t) => {
          const active = matchDetailTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setMatchDetailTab(t.id)}
              className={`px-4 py-2.5 text-xs font-medium whitespace-nowrap border-b-2 transition-colors cursor-pointer ${
                active
                  ? 'border-[#173F32] text-[#173F32]'
                  : 'border-transparent text-[#777C76] hover:text-[#202923]'
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </nav>

      {/* Tab Content */}
      {matchDetailTab === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <section className="lg:col-span-8 bg-[#FFFFFF] border border-[#DCD6C8] p-6 space-y-4">
            <h2 className="font-serif-editorial text-2xl font-semibold text-[#202923]">
              Match Overview
            </h2>
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div className="p-3.5 bg-[#F7F5EF] border border-[#DCD6C8]">
                <dt className="text-[#777C76]">Official Status</dt>
                <dd className="font-semibold text-[#202923] mt-1">{match.detailedStatus}</dd>
              </div>
              <div className="p-3.5 bg-[#F7F5EF] border border-[#DCD6C8]">
                <dt className="text-[#777C76]">Format</dt>
                <dd className="font-semibold text-[#202923] mt-1">{match.format}</dd>
              </div>
              <div className="p-3.5 bg-[#F7F5EF] border border-[#DCD6C8]">
                <dt className="text-[#777C76]">Venue</dt>
                <dd className="font-semibold text-[#202923] mt-1">{match.venue}</dd>
              </div>
              <div className="p-3.5 bg-[#F7F5EF] border border-[#DCD6C8]">
                <dt className="text-[#777C76]">Scheduled Start</dt>
                <dd className="font-semibold text-[#202923] mt-1">
                  {dateText}
                  {timeText ? `, ${timeText} ${tzLabel}` : ''}
                </dd>
              </div>
            </dl>

            <div className="pt-2 border-t border-[#EEEAE0] grid grid-cols-2 sm:grid-cols-4 gap-3 text-[11px]">
              <div className="flex flex-col gap-0.5">
                <span className="text-[#777C76]">Scorecard</span>
                <span className={hasScorecard ? 'text-[#173F32] font-medium' : 'text-[#777C76]'}>
                  {hasScorecard ? 'Available' : 'Awaiting feed'}
                </span>
              </div>
              <div className="flex flex-col gap-0.5">
                <span className="text-[#777C76]">Ball-by-ball</span>
                <span className={hasBallByBall ? 'text-[#173F32] font-medium' : 'text-[#777C76]'}>
                  {hasBallByBall ? 'Available' : 'Not supplied'}
                </span>
              </div>
              <div className="flex flex-col gap-0.5">
                <span className="text-[#777C76]">Playing XI</span>
                <span className={hasPlayingXI ? 'text-[#173F32] font-medium' : 'text-[#777C76]'}>
                  {hasPlayingXI ? 'Announced' : 'Not announced'}
                </span>
              </div>
              <div className="flex flex-col gap-0.5">
                <span className="text-[#777C76]">Over Predictions</span>
                <span className={predictionsEnabled ? 'text-[#173F32] font-medium' : 'text-[#A52B32]'}>
                  {predictionsEnabled ? 'Enabled' : 'Disabled (latency)'}
                </span>
              </div>
            </div>
          </section>

          <aside className="lg:col-span-4 bg-[#FFFFFF] border border-[#DCD6C8] p-6 space-y-4">
            <h3 className="font-serif-editorial text-xl font-semibold text-[#202923]">
              Quick Actions
            </h3>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={() => setMatchDetailTab('scorecard')}
                className="h-10 px-4 bg-[#173F32] hover:bg-[#102D25] text-[#F7F5EF] text-xs font-medium text-left cursor-pointer"
              >
                Inspect Scorecard
              </button>
              <button
                type="button"
                onClick={() => setMatchDetailTab('ai')}
                className="h-10 px-4 border border-[#173F32] text-[#173F32] hover:bg-[#EEEAE0] text-xs font-medium text-left inline-flex items-center gap-2 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Ask the Match Analyst
              </button>
              <button
                type="button"
                onClick={() => setMatchDetailTab('chat')}
                className="h-10 px-4 border border-[#DCD6C8] text-[#202923] hover:bg-[#EEEAE0] text-xs font-medium text-left inline-flex items-center gap-2 cursor-pointer"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                Join Fan Discussion
              </button>
            </div>
          </aside>
        </div>
      )}

      {matchDetailTab === 'commentary' &&
        (hasBallByBall ? (
          <CommentaryPage />
        ) : (
          <EmptyState
            title="Ball-by-ball data is unavailable for this match."
            description="Commentary and individual deliveries are never invented or simulated for real-world matches. Verified innings scores and scorecards appear whenever supplied by SportScore."
          />
        ))}

      {matchDetailTab === 'scorecard' &&
        (hasScorecard ? (
          <ScorecardPage />
        ) : (
          <EmptyState
            title="Scorecard not available yet"
            description="Official batting and bowling tables will appear here as soon as the cricket data provider publishes verified scorecard data for this fixture."
          />
        ))}

      {matchDetailTab === 'playing_xi' && (
        <section className="space-y-4">
          {hasPlayingXI ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {match.playingXI!.map((team) => (
                <div key={team.teamName} className="bg-[#FFFFFF] border border-[#DCD6C8] p-6 space-y-4">
                  <div className="flex items-center gap-2 border-b border-[#EEEAE0] pb-3">
                    <Users className="w-4 h-4 text-[#173F32]" />
                    <h2 className="font-serif-editorial text-xl font-semibold text-[#173F32]">
                      {team.teamName}
                    </h2>
                  </div>
                  <ul className="divide-y divide-[#EEEAE0] text-sm">
                    {team.players.map((p, idx) => (
                      <li key={p.id || idx} className="py-2.5 flex items-center justify-between gap-2">
                        <span className="font-medium text-[#202923]">{p.name}</span>
                        <span className="text-xs text-[#777C76]">{p.role || 'Squad Member'}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState
              title="Playing XI not yet announced"
              description="Squad and Playing XI lists appear here once officially released by the provider."
            />
          )}
        </section>
      )}

      {matchDetailTab === 'analytics' &&
        (hasAnalytics ? (
          <div className="space-y-6">
            <div className="grid grid-cols-2 lg:grid-cols-4 bg-[#FFFFFF] border border-[#DCD6C8] divide-y lg:divide-y-0 lg:divide-x divide-[#EEEAE0]">
              <div className="p-5">
                <p className="text-xs text-[#777C76]">Batting control</p>
                <p className="font-mono-tabular text-3xl font-semibold text-[#173F32] mt-1">
                  {dna.controlPct}%
                </p>
              </div>
              <div className="p-5">
                <p className="text-xs text-[#777C76]">Boundary share</p>
                <p className="font-mono-tabular text-3xl font-semibold text-[#B18A50] mt-1">
                  {dna.boundaryPct}%
                </p>
              </div>
              <div className="p-5">
                <p className="text-xs text-[#777C76]">Dot-ball pressure</p>
                <p className="font-mono-tabular text-3xl font-semibold text-[#A52B32] mt-1">
                  {dna.dotBallPct}%
                </p>
              </div>
              <div className="p-5">
                <p className="text-xs text-[#777C76]">Strike rotation</p>
                <p className="font-mono-tabular text-3xl font-semibold text-[#202923] mt-1">
                  {dna.strikeRotationPct}%
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-[#FFFFFF] border border-[#DCD6C8] p-6 space-y-3">
                <h2 className="font-serif-editorial text-xl font-semibold text-[#202923]">
                  Over Momentum
                </h2>
                <p className="text-xs text-[#777C76]">
                  {dna.momentumExplanation ||
                    'Computed strictly from verified runs and wickets per completed over.'}
                </p>
                <div className="h-[240px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={momentum}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#EEEAE0" />
                      <XAxis dataKey="overNumber" tick={{ fontSize: 11, fill: '#777C76' }} />
                      <YAxis tick={{ fontSize: 11, fill: '#777C76' }} />
                      <ReferenceLine y={0} stroke="#777C76" strokeDasharray="2 2" />
                      <Tooltip />
                      <Area
                        type="monotone"
                        dataKey="momentumScore"
                        stroke="#173F32"
                        fill="#173F32"
                        fillOpacity={0.14}
                        strokeWidth={2}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="bg-[#FFFFFF] border border-[#DCD6C8] p-6 space-y-3">
                <h2 className="font-serif-editorial text-xl font-semibold text-[#202923]">
                  Phase Run Rates
                </h2>
                <p className="text-xs text-[#777C76]">
                  Scoring tempo across verified innings phases.
                </p>
                <div className="h-[240px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={dna.phaseRunRates}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#EEEAE0" />
                      <XAxis dataKey="phase" tick={{ fontSize: 11, fill: '#777C76' }} />
                      <YAxis tick={{ fontSize: 11, fill: '#777C76' }} />
                      <Tooltip />
                      <Bar dataKey="runRate" fill="#173F32" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>

            <div className="bg-[#F7F5EF] border border-[#DCD6C8] p-4 text-xs text-[#777C76] flex items-start gap-2.5">
              <BarChart3 className="w-4 h-4 text-[#173F32] shrink-0 mt-0.5" />
              <p>
                Shot-tracking (wagon wheel) and Hawk-Eye pitch coordinates are{' '}
                {dna.hasShotData || dna.hasPitchData ? 'included from verified feeds.' : 'not supplied by the current provider and are intentionally omitted rather than simulated.'}{' '}
                Artificial win probability estimates are omitted on real-world matches.
              </p>
            </div>
          </div>
        ) : (
          <EmptyState
            title="Verified analytics unavailable"
            description="Over momentum and Match DNA require verified ball-by-ball delivery records from the external provider. No random or fabricated analytics are displayed."
          />
        ))}

      {matchDetailTab === 'predictions' &&
        (predictionsEnabled ? (
          <PredictionsPage />
        ) : (
          <div className="bg-[#FFFFFF] border border-[#DCD6C8] p-8 sm:p-10 text-center space-y-4">
            <Lock className="w-7 h-7 text-[#B18A50] mx-auto" />
            <h2 className="font-serif-editorial text-2xl font-semibold text-[#173F32]">
              Live Over Predictions Disabled for This Match
            </h2>
            <p className="text-sm text-[#777C76] max-w-xl mx-auto leading-relaxed">
              {match.predictionsDisabledReason ||
                'To guarantee fair atomic locking before each over starts, predictions are disabled when third-party provider feeds lack low-latency ball-by-ball timing. Predictions are fully enabled inside the isolated Demo Arena.'}
            </p>
            <button
              type="button"
              onClick={() => navigate('demo', 'demo')}
              className="h-10 px-5 border border-[#B18A50] text-[#6F5328] hover:bg-[#B18A50]/10 text-xs font-medium cursor-pointer"
            >
              Try Predictions in Demo Arena
            </button>
          </div>
        ))}

      {matchDetailTab === 'chat' && <FanChatPage />}
      {matchDetailTab === 'ai' && <AskAIPage />}
    </div>
  );
};
