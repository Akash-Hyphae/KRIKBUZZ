import React from 'react';
import { BarChart3, ArrowRight } from 'lucide-react';
import { ApiStatusBanner } from '../components/ApiStatusBanner.tsx';
import { SportScoreAttribution } from '../components/SportScoreAttribution.tsx';
import { getStatusBadgeStyle, formatUpdatedAgo } from '../lib/formatters.ts';
import { useMatchStore } from '../store/useMatchStore.ts';

export const RealAnalyticsPage: React.FC = () => {
  const {
    apiStatus,
    realLive,
    realResults,
    syncingReal,
    syncRealData,
    navigate,
    setMatchDetailTab,
  } = useMatchStore();

  const matchesWithData = [...realLive, ...realResults].filter(
    (m) => m.capabilities?.analytics || (m.providerScores && m.providerScores.length > 0)
  );

  const openAnalytics = (matchId: string) => {
    navigate('match', matchId);
    setMatchDetailTab('analytics');
  };

  return (
    <div className="space-y-6">
      <header className="border-b border-[#DCD6C8] pb-5 space-y-1">
        <p className="text-xs font-medium tracking-wider uppercase text-[#777C76]">
          Verified Match Intelligence
        </p>
        <h1 className="font-serif-editorial text-3xl sm:text-4xl font-semibold text-[#173F32]">
          Cricket Analytics
        </h1>
        <p className="text-sm text-[#777C76] max-w-2xl">
          Match DNA, over-by-over momentum, and scoring breakdowns computed strictly from verified provider deliveries. Synthetic shot coordinates and artificial win probabilities are never fabricated.
        </p>
        <div className="pt-1">
          <SportScoreAttribution />
        </div>
      </header>

      {apiStatus && apiStatus.status !== 'ok' && (
        <ApiStatusBanner
          status={apiStatus}
          syncing={syncingReal}
          onRetry={() => void syncRealData()}
        />
      )}

      {matchesWithData.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {matchesWithData.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => openAnalytics(m.id)}
              className="text-left bg-[#FFFFFF] border border-[#DCD6C8] hover:border-[#173F32] p-5 flex flex-col justify-between gap-4 transition-colors cursor-pointer"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${getStatusBadgeStyle(
                      m.detailedStatus
                    )}`}
                  >
                    {m.detailedStatus}
                  </span>
                  <span className="text-[11px] font-mono-tabular text-[#777C76]">{m.format}</span>
                </div>
                <p className="text-xs text-[#777C76]">{m.series}</p>
                <h2 className="font-serif-editorial text-xl font-semibold text-[#202923]">
                  {m.title}
                </h2>
                <p className="text-[11px] text-[#777C76]">
                  Source: {m.provider} · Updated {formatUpdatedAgo(m.lastSyncedAt)}
                </p>
              </div>
              <span className="text-xs font-medium text-[#173F32] inline-flex items-center gap-1 pt-2 border-t border-[#EEEAE0]">
                Open Verified Analytics <ArrowRight className="w-3.5 h-3.5" />
              </span>
            </button>
          ))}
        </div>
      ) : (
        <div className="bg-[#FFFFFF] border border-[#DCD6C8] p-8 sm:p-10 text-center space-y-4">
          <BarChart3 className="w-8 h-8 text-[#B18A50] mx-auto" />
          <h2 className="font-serif-editorial text-2xl font-semibold text-[#173F32]">
            No Verified Match Analytics Available Yet
          </h2>
          <p className="text-sm text-[#777C76] max-w-xl mx-auto leading-relaxed">
            Real-world analytics populate only when verified live or completed match data is synced from the cricket API provider. To inspect the Match DNA and Momentum engines with simulated deliveries, visit the isolated Demo Arena.
          </p>
          <button
            type="button"
            onClick={() => navigate('demo', 'demo')}
            className="h-10 px-5 border border-[#B18A50] text-[#6F5328] hover:bg-[#B18A50]/10 text-xs font-medium cursor-pointer"
          >
            Explore Demo Arena
          </button>
        </div>
      )}
    </div>
  );
};
