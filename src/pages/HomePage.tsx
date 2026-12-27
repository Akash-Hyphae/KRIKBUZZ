import React from 'react';
import { ArrowRight, BarChart3, Calendar, RefreshCw, Trophy } from 'lucide-react';
import { ApiStatusBanner } from '../components/ApiStatusBanner.tsx';
import { MatchSearchPanel } from '../components/MatchSearchPanel.tsx';
import { RealMatchCard } from '../components/RealMatchCard.tsx';
import { SportScoreAttribution } from '../components/SportScoreAttribution.tsx';
import { formatMatchDateTime, formatUpdatedAgo } from '../lib/formatters.ts';
import { useMatchStore } from '../store/useMatchStore.ts';

export const HomePage: React.FC<{
  isOffline: boolean;
  onResync: () => void;
}> = ({ isOffline }) => {
  const {
    apiStatus,
    realLive,
    realUpcoming,
    realResults,
    realSeries,
    overviewLoading,
    overviewError,
    syncingReal,
    navigate,
    syncRealData,
    setMatchDetailTab,
  } = useMatchStore();

  const apiOk = apiStatus?.status === 'ok';
  const analyticsMatches = [...realLive, ...realResults].filter(
    (m) => m.capabilities?.analytics || (m.providerScores && m.providerScores.length > 0)
  );

  const openMatch = (id: string, tab: 'overview' | 'analytics' = 'overview') => {
    navigate('match', id);
    if (tab !== 'overview') {
      setMatchDetailTab(tab);
    }
  };

  return (
    <div className="space-y-12">
      {/* Editorial Hero Header */}
      <header className="border-b border-[#DCD6C8] pb-7 flex flex-col lg:flex-row lg:items-end justify-between gap-6">
        <div className="space-y-2.5 max-w-2xl">
          <p className="text-xs font-medium tracking-wider uppercase text-[#777C76]">
            Verified Cricket Broadcast Desk · International &amp; Domestic Coverage
          </p>
          <h1 className="font-serif-editorial text-4xl sm:text-5xl font-semibold text-[#173F32] leading-[1.08]">
            Krikbuzz Live
          </h1>
          <p className="text-sm text-[#777C76] leading-relaxed">
            Real-time scores, upcoming fixtures, official series standings, and verified match analytics synced directly from live cricket feeds.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {apiStatus?.lastSuccessAt && (
            <span className="text-[11px] font-mono-tabular text-[#777C76]">
              Synced {formatUpdatedAgo(apiStatus.lastSuccessAt)}
            </span>
          )}
          <SportScoreAttribution />
          <button
            type="button"
            onClick={() => void syncRealData()}
            disabled={syncingReal || isOffline}
            className="h-9 px-3.5 border border-[#DCD6C8] bg-[#FFFFFF] hover:border-[#173F32] text-[#202923] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncingReal ? 'animate-spin' : ''}`} />
            {syncingReal ? 'Syncing...' : 'Refresh Feed'}
          </button>
        </div>
      </header>

      <MatchSearchPanel onSelectMatch={(id) => openMatch(id)} />

      {/* API Outage / Missing Key / Rate Limit Transparency */}
      {apiStatus && apiStatus.status !== 'ok' && (
        <ApiStatusBanner
          status={apiStatus}
          syncing={syncingReal}
          onRetry={() => void syncRealData()}
        />
      )}

      {overviewError && (
        <div className="bg-[#FFFFFF] border border-[#A52B32]/40 p-4 text-xs text-[#A52B32]">
          {overviewError}
        </div>
      )}

      {/* 1. LIVE NOW */}
      <section className="space-y-5" aria-labelledby="section-live">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex items-center gap-2.5">
            {realLive.length > 0 && (
              <span className="w-2.5 h-2.5 rounded-full bg-[#A52B32]" aria-hidden="true" />
            )}
            <h2 id="section-live" className="font-serif-editorial text-2xl sm:text-3xl font-semibold text-[#202923]">
              Live Now
            </h2>
            <span className="text-xs font-mono-tabular text-[#777C76]">
              ({realLive.length})
            </span>
          </div>
          {realLive.length > 0 && (
            <button
              type="button"
              onClick={() => navigate('live')}
              className="text-xs font-medium text-[#173F32] hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              View All Live <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {overviewLoading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-44 bg-[#FFFFFF] border border-[#DCD6C8] animate-pulse" />
            ))}
          </div>
        ) : realLive.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {realLive.slice(0, 6).map((m) => (
              <RealMatchCard key={m.id} match={m} featured onSelect={(id) => openMatch(id)} />
            ))}
          </div>
        ) : apiOk ? (
          <div className="bg-[#FFFFFF] border border-[#DCD6C8] p-8 sm:p-10 text-center space-y-4">
            <h3 className="font-serif-editorial text-2xl sm:text-3xl font-semibold text-[#173F32]">
              No Live Matches Right Now
            </h3>
            <p className="text-sm text-[#777C76] max-w-xl mx-auto leading-relaxed">
              There&apos;s a break in the action. Explore upcoming fixtures, catch up on recent results, or experience our interactive Demo Arena.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => navigate('upcoming')}
                className="h-10 px-5 bg-[#173F32] hover:bg-[#102D25] text-[#F7F5EF] text-xs font-medium cursor-pointer"
              >
                View Upcoming Matches
              </button>
              <button
                type="button"
                onClick={() => navigate('results')}
                className="h-10 px-5 border border-[#173F32] text-[#173F32] hover:bg-[#EEEAE0] text-xs font-medium cursor-pointer"
              >
                View Recent Results
              </button>
              <button
                type="button"
                onClick={() => navigate('demo', 'demo')}
                className="h-10 px-5 border border-[#B18A50] text-[#6F5328] hover:bg-[#B18A50]/10 text-xs font-medium cursor-pointer"
              >
                Explore Demo Arena
              </button>
            </div>
          </div>
        ) : (
          <div className="bg-[#FFFFFF] border border-[#DCD6C8] p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <h3 className="font-serif-editorial text-xl font-semibold text-[#202923]">
                Live Match Feed Not Connected
              </h3>
              <p className="text-xs text-[#777C76] max-w-xl leading-relaxed">
                Verified live matches cannot be confirmed while the external cricket data provider is disconnected. No simulated scores are shown on the real-world homepage.
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate('demo', 'demo')}
              className="h-10 px-5 border border-[#B18A50] text-[#6F5328] hover:bg-[#B18A50]/10 text-xs font-medium shrink-0 cursor-pointer"
            >
              Explore Demo Arena
            </button>
          </div>
        )}
      </section>

      {/* 2. UPCOMING MATCHES */}
      <section className="space-y-5" aria-labelledby="section-upcoming">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Calendar className="w-5 h-5 text-[#173F32]" />
            <h2 id="section-upcoming" className="font-serif-editorial text-2xl sm:text-3xl font-semibold text-[#202923]">
              Upcoming Matches
            </h2>
            <span className="text-xs font-mono-tabular text-[#777C76]">
              ({realUpcoming.length})
            </span>
          </div>
          <button
            type="button"
            onClick={() => navigate('upcoming')}
            className="text-xs font-medium text-[#173F32] hover:underline inline-flex items-center gap-1 cursor-pointer"
          >
            View All Upcoming <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {realUpcoming.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {realUpcoming.slice(0, 6).map((m) => (
              <RealMatchCard key={m.id} match={m} onSelect={(id) => openMatch(id)} />
            ))}
          </div>
        ) : (
          <div className="bg-[#FFFFFF] border border-[#DCD6C8] p-6 text-xs text-[#777C76]">
            {apiOk
              ? 'No upcoming fixtures were returned by the cricket provider.'
              : 'Upcoming fixtures will appear automatically once the live cricket data feed is connected.'}
          </div>
        )}
      </section>

      {/* 3. RECENT RESULTS */}
      <section className="space-y-5" aria-labelledby="section-results">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Trophy className="w-5 h-5 text-[#B18A50]" />
            <h2 id="section-results" className="font-serif-editorial text-2xl sm:text-3xl font-semibold text-[#202923]">
              Recent Results
            </h2>
            <span className="text-xs font-mono-tabular text-[#777C76]">
              ({realResults.length})
            </span>
          </div>
          <button
            type="button"
            onClick={() => navigate('results')}
            className="text-xs font-medium text-[#173F32] hover:underline inline-flex items-center gap-1 cursor-pointer"
          >
            View All Results <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {realResults.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {realResults.slice(0, 6).map((m) => (
              <RealMatchCard key={m.id} match={m} onSelect={(id) => openMatch(id)} />
            ))}
          </div>
        ) : (
          <div className="bg-[#FFFFFF] border border-[#DCD6C8] p-6 text-xs text-[#777C76]">
            {apiOk
              ? 'No recent completed results are currently available from the provider.'
              : 'Verified match results will appear automatically once the live cricket data feed is connected.'}
          </div>
        )}
      </section>

      {/* 4. SERIES & TOURNAMENTS */}
      <section className="space-y-5" aria-labelledby="section-series">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="section-series" className="font-serif-editorial text-2xl sm:text-3xl font-semibold text-[#202923]">
            Series &amp; Tournaments
          </h2>
          <button
            type="button"
            onClick={() => navigate('series')}
            className="text-xs font-medium text-[#173F32] hover:underline inline-flex items-center gap-1 cursor-pointer"
          >
            Browse All Series <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {realSeries.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {realSeries.slice(0, 6).map((s) => (
              <div
                key={s.id}
                className="bg-[#FFFFFF] border border-[#DCD6C8] p-5 flex flex-col justify-between gap-3"
              >
                <div className="space-y-1.5">
                  <p className="text-[11px] font-mono-tabular text-[#777C76]">
                    {s.startDate ? formatMatchDateTime(s.startDate).dateText : 'Schedule TBA'}
                    {s.endDate ? ` – ${formatMatchDateTime(s.endDate).dateText}` : ''}
                  </p>
                  <h3 className="font-serif-editorial text-lg font-semibold text-[#202923] leading-snug">
                    {s.name}
                  </h3>
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] font-mono-tabular text-[#777C76] border-t border-[#EEEAE0] pt-3">
                  <span>{s.matches} matches</span>
                  {s.test > 0 && <span>{s.test} Test</span>}
                  {s.odi > 0 && <span>{s.odi} ODI</span>}
                  {s.t20 > 0 && <span>{s.t20} T20</span>}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="bg-[#FFFFFF] border border-[#DCD6C8] p-6 text-xs text-[#777C76]">
            {apiOk
              ? 'No active series listings were returned by the cricket provider.'
              : 'Official series and tournament directories populate once the cricket data API is connected.'}
          </div>
        )}
      </section>

      {/* 5. CRICKET ANALYTICS (only rendered when verified data exists) */}
      {analyticsMatches.length > 0 && (
        <section className="space-y-5" aria-labelledby="section-analytics">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <BarChart3 className="w-5 h-5 text-[#173F32]" />
              <h2 id="section-analytics" className="font-serif-editorial text-2xl sm:text-3xl font-semibold text-[#202923]">
                Cricket Analytics
              </h2>
            </div>
            <button
              type="button"
              onClick={() => navigate('analytics')}
              className="text-xs font-medium text-[#173F32] hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              Open Analytics Hub <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {analyticsMatches.slice(0, 3).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => openMatch(m.id, 'analytics')}
                className="text-left bg-[#FFFFFF] border border-[#DCD6C8] hover:border-[#173F32] p-5 space-y-2 transition-colors cursor-pointer"
              >
                <p className="text-[11px] font-mono-tabular text-[#777C76]">
                  {m.format} · {m.provider}
                </p>
                <h3 className="font-serif-editorial text-lg font-semibold text-[#202923]">
                  {m.title}
                </h3>
                <p className="text-xs text-[#173F32] font-medium">
                  Inspect verified match metrics →
                </p>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
