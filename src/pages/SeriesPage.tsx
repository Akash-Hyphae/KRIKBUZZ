import React from 'react';
import { Calendar, RefreshCw } from 'lucide-react';
import { ApiStatusBanner } from '../components/ApiStatusBanner.tsx';
import { SportScoreAttribution } from '../components/SportScoreAttribution.tsx';
import { formatMatchDateTime, formatUpdatedAgo } from '../lib/formatters.ts';
import { useMatchStore } from '../store/useMatchStore.ts';

export const SeriesPage: React.FC = () => {
  const { apiStatus, realSeries, overviewLoading, syncingReal, syncRealData } = useMatchStore();
  const apiOk = apiStatus?.status === 'ok';

  return (
    <div className="space-y-6">
      <header className="border-b border-[#DCD6C8] pb-5 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-medium tracking-wider uppercase text-[#777C76]">
            Official Directories
          </p>
          <h1 className="font-serif-editorial text-3xl sm:text-4xl font-semibold text-[#173F32]">
            Series &amp; Tournaments
          </h1>
          <p className="text-sm text-[#777C76]">
            Active and scheduled bilateral tours and tournaments reported by the cricket data provider.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <SportScoreAttribution />
          <button
            type="button"
            onClick={() => void syncRealData()}
            disabled={syncingReal}
            className="h-9 px-3.5 border border-[#DCD6C8] bg-[#FFFFFF] hover:border-[#173F32] text-[#202923] text-xs font-medium inline-flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncingReal ? 'animate-spin' : ''}`} />
            {syncingReal ? 'Syncing...' : 'Retry Sync'}
          </button>
        </div>
      </header>

      {apiStatus && apiStatus.status !== 'ok' && (
        <ApiStatusBanner
          status={apiStatus}
          syncing={syncingReal}
          onRetry={() => void syncRealData()}
        />
      )}

      {overviewLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div key={n} className="h-36 bg-[#FFFFFF] border border-[#DCD6C8] animate-pulse" />
          ))}
        </div>
      ) : realSeries.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {realSeries.map((s) => (
            <article
              key={s.id}
              className="bg-[#FFFFFF] border border-[#DCD6C8] p-5 flex flex-col justify-between gap-4"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 text-[11px] font-mono-tabular text-[#777C76]">
                  <span className="inline-flex items-center gap-1">
                    <Calendar className="w-3 h-3" />
                    {s.startDate ? formatMatchDateTime(s.startDate).dateText : 'Schedule TBA'}
                    {s.endDate ? ` – ${formatMatchDateTime(s.endDate).dateText}` : ''}
                  </span>
                  <span>Updated {formatUpdatedAgo(s.lastSyncedAt)}</span>
                </div>
                <h2 className="font-serif-editorial text-xl font-semibold text-[#202923] leading-snug">
                  {s.name}
                </h2>
              </div>

              <div className="pt-3 border-t border-[#EEEAE0] grid grid-cols-4 gap-2 text-center font-mono-tabular">
                <div>
                  <p className="text-[10px] uppercase text-[#777C76]">Total</p>
                  <p className="text-sm font-semibold text-[#173F32]">{s.matches}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase text-[#777C76]">Test</p>
                  <p className="text-sm font-semibold text-[#202923]">{s.test}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase text-[#777C76]">ODI</p>
                  <p className="text-sm font-semibold text-[#202923]">{s.odi}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase text-[#777C76]">T20</p>
                  <p className="text-sm font-semibold text-[#202923]">{s.t20}</p>
                </div>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="bg-[#FFFFFF] border border-[#DCD6C8] p-8 text-center space-y-2">
          <h2 className="font-serif-editorial text-xl font-semibold text-[#202923]">
            No series available
          </h2>
          <p className="text-xs text-[#777C76]">
            {apiOk
              ? 'The cricket data provider returned zero active series.'
              : 'Series and tournament schedules appear automatically once the cricket data API is configured.'}
          </p>
        </div>
      )}
    </div>
  );
};
