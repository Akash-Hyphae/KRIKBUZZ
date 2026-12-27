import React, { useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { ApiStatusBanner } from '../components/ApiStatusBanner.tsx';
import { MatchSearchPanel } from '../components/MatchSearchPanel.tsx';
import { RealMatchCard } from '../components/RealMatchCard.tsx';
import { SportScoreAttribution } from '../components/SportScoreAttribution.tsx';
import { useMatchStore } from '../store/useMatchStore.ts';
type FilterValue = 'ALL' | 'TEST' | 'ODI' | 'T20I' | 'T20' | 'WOMEN';

const FILTERS: Array<{ value: FilterValue; label: string }> = [
  { value: 'ALL', label: 'All' },
  { value: 'TEST', label: 'Test' },
  { value: 'ODI', label: 'ODI' },
  { value: 'T20I', label: 'T20I' },
  { value: 'T20', label: 'T20' },
  { value: 'WOMEN', label: 'Women' },
];

export const RealMatchesListPage: React.FC<{
  mode: 'live' | 'upcoming' | 'results';
}> = ({ mode }) => {
  const {
    apiStatus,
    realLive,
    realUpcoming,
    realResults,
    overviewLoading,
    syncingReal,
    syncRealData,
    navigate,
  } = useMatchStore();

  const [formatFilter, setFormatFilter] = useState<FilterValue>('ALL');

  const sourceList =
    mode === 'live' ? realLive : mode === 'upcoming' ? realUpcoming : realResults;

  const filtered = useMemo(() => {
    if (formatFilter === 'ALL') return sourceList;
    return sourceList.filter((m) => {
      const fmt = m.format.toUpperCase();
      if (formatFilter === 'TEST') return fmt.includes('TEST');
      if (formatFilter === 'ODI') return fmt.includes('ODI');
      if (formatFilter === 'T20I') return fmt.includes('T20I');
      if (formatFilter === 'T20') return fmt.includes('T20');
      if (formatFilter === 'WOMEN') {
        return (
          m.category === 'women' ||
          m.title.toLowerCase().includes('women') ||
          m.series.toLowerCase().includes('women')
        );
      }
      return false;
    });
  }, [sourceList, formatFilter]);

  const meta =
    mode === 'live'
      ? {
          title: 'Live Matches',
          subtitle: 'Verified matches currently in progress or in an official session break.',
        }
      : mode === 'upcoming'
        ? {
            title: 'Upcoming Fixtures',
            subtitle: 'Scheduled international and domestic fixtures displayed in your local timezone.',
          }
        : {
            title: 'Recent Results',
            subtitle: 'Completed, abandoned, and cancelled matches with official provider outcomes.',
          };

  const apiOk = apiStatus?.status === 'ok';

  return (
    <div className="space-y-6">
      <header className="border-b border-[#DCD6C8] pb-5 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-medium tracking-wider uppercase text-[#777C76]">
            Real-World Cricket Feed
          </p>
          <h1 className="font-serif-editorial text-3xl sm:text-4xl font-semibold text-[#173F32]">
            {meta.title}
          </h1>
          <p className="text-sm text-[#777C76]">{meta.subtitle}</p>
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

      <MatchSearchPanel onSelectMatch={(id) => navigate('match', id)} />

      {apiStatus && apiStatus.status !== 'ok' && (
        <ApiStatusBanner
          status={apiStatus}
          syncing={syncingReal}
          onRetry={() => void syncRealData()}
        />
      )}

      {/* Format Filter Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[#DCD6C8] pb-3" role="tablist" aria-label="Filter by cricket format">
        {FILTERS.map((f) => {
          const active = formatFilter === f.value;
          return (
            <button
              key={f.value}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setFormatFilter(f.value)}
              className={`h-8 px-3.5 text-xs font-medium transition-colors cursor-pointer ${
                active
                  ? 'bg-[#173F32] text-[#F7F5EF]'
                  : 'bg-[#FFFFFF] border border-[#DCD6C8] text-[#202923] hover:border-[#173F32]'
              }`}
            >
              {f.label}
            </button>
          );
        })}
      </div>

      {overviewLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div key={n} className="h-44 bg-[#FFFFFF] border border-[#DCD6C8] animate-pulse" />
          ))}
        </div>
      ) : filtered.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((m) => (
            <RealMatchCard
              key={m.id}
              match={m}
              featured={mode === 'live'}
              onSelect={(id) => navigate('match', id)}
            />
          ))}
        </div>
      ) : mode === 'live' && apiOk && formatFilter === 'ALL' ? (
        <div className="bg-[#FFFFFF] border border-[#DCD6C8] p-8 sm:p-10 text-center space-y-4">
          <h2 className="font-serif-editorial text-2xl sm:text-3xl font-semibold text-[#173F32]">
            No Live Matches Right Now
          </h2>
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
        <div className="bg-[#FFFFFF] border border-[#DCD6C8] p-8 text-center space-y-2">
          <h2 className="font-serif-editorial text-xl font-semibold text-[#202923]">
            No {formatFilter === 'ALL' ? '' : `${formatFilter} `}matches found
          </h2>
          <p className="text-xs text-[#777C76]">
            {apiOk
              ? 'Try another format filter or check back after the next sync.'
              : 'Matches cannot be fetched until the external cricket API feed is connected.'}
          </p>
        </div>
      )}
    </div>
  );
};
