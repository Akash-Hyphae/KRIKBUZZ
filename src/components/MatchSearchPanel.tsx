import React, { useEffect, useState } from 'react';
import { Search, X, Trophy, Users } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { formatMatchDateTime, getStatusBadgeStyle } from '../lib/formatters.ts';
import { SportScoreAttribution } from './SportScoreAttribution.tsx';
import type { SportScoreSearchResult, SportScoreTeamResult } from '../types.ts';

export const MatchSearchPanel: React.FC<{
  onSelectMatch: (matchId: string) => void;
}> = ({ onSelectMatch }) => {
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<SportScoreSearchResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedTeam, setSelectedTeam] = useState<SportScoreTeamResult | null>(null);
  const [teamLoading, setTeamLoading] = useState(false);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResult(null);
      setError(null);
      return;
    }

    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await apiRequest<SportScoreSearchResult & { success: boolean; searchError?: string }>(
          `/api/matches/search?q=${encodeURIComponent(trimmed)}`
        );
        setResult(res);
        if (res.searchError) setError(res.searchError);
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setLoading(false);
      }
    }, 350);

    return () => window.clearTimeout(timer);
  }, [query]);

  const openTeam = async (slug: string) => {
    setTeamLoading(true);
    setError(null);
    try {
      const data = await apiRequest<SportScoreTeamResult & { success: boolean }>(
        `/api/teams/${encodeURIComponent(slug)}?limit=5`
      );
      setSelectedTeam(data);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setTeamLoading(false);
    }
  };

  return (
    <section aria-label="Search matches and teams" className="space-y-3">
      <div className="relative">
        <Search
          className="w-4 h-4 text-[#777C76] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
          aria-hidden="true"
        />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search teams, competitions, venues, or matches..."
          aria-label="Search teams, competitions, venues, or matches"
          className="w-full h-11 pl-10 pr-10 bg-[#FFFFFF] border border-[#DCD6C8] focus:border-[#173F32] focus:outline-none text-sm text-[#202923] placeholder:text-[#777C76]"
        />
        {query && (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setResult(null);
              setSelectedTeam(null);
            }}
            aria-label="Clear search"
            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#777C76] hover:text-[#202923] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {loading && (
        <p className="text-xs text-[#777C76] px-1">Searching verified cricket records...</p>
      )}
      {error && (
        <p className="text-xs text-[#A52B32] px-1">{error}</p>
      )}

      {result && !loading && (
        <div className="bg-[#FFFFFF] border border-[#DCD6C8] p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EEEAE0] pb-2.5">
            <span className="text-xs font-medium text-[#202923]">
              Results for &ldquo;{result.query}&rdquo;
            </span>
            <SportScoreAttribution compact />
          </div>

          {result.teams.length > 0 && (
            <div className="space-y-2">
              <p className="text-[11px] font-medium uppercase tracking-wider text-[#777C76] inline-flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5" /> Teams
              </p>
              <div className="flex flex-wrap gap-2">
                {result.teams.slice(0, 8).map((t) => (
                  <button
                    key={t.slug}
                    type="button"
                    onClick={() => void openTeam(t.slug)}
                    className="h-9 px-3 bg-[#F7F5EF] hover:bg-[#EEEAE0] border border-[#DCD6C8] text-xs font-medium text-[#202923] inline-flex items-center gap-2 cursor-pointer"
                  >
                    {t.logo && (
                      <img
                        src={t.logo}
                        alt={t.name}
                        className="w-4 h-4 rounded-full object-cover"
                        loading="lazy"
                      />
                    )}
                    <span>{t.name}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {result.competitions.length > 0 && (
            <div className="space-y-2">
              <p className="text-[11px] font-medium uppercase tracking-wider text-[#777C76] inline-flex items-center gap-1.5">
                <Trophy className="w-3.5 h-3.5" /> Competitions
              </p>
              <div className="flex flex-wrap gap-2">
                {result.competitions.slice(0, 6).map((c) => (
                  <span
                    key={c.slug}
                    className="h-8 px-2.5 bg-[#FFFFFF] border border-[#DCD6C8] text-[11px] text-[#202923] inline-flex items-center gap-1.5"
                  >
                    {c.logo && (
                      <img
                        src={c.logo}
                        alt={c.name}
                        className="w-3.5 h-3.5 rounded-full object-cover"
                        loading="lazy"
                      />
                    )}
                    <span>{c.name}</span>
                  </span>
                ))}
              </div>
            </div>
          )}

          {result.matches.length > 0 && (
            <div className="space-y-2">
              <p className="text-[11px] font-medium uppercase tracking-wider text-[#777C76]">
                Synced Matches ({result.matches.length})
              </p>
              <div className="divide-y divide-[#EEEAE0]">
                {result.matches.slice(0, 6).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onSelectMatch(m.id)}
                    className="w-full py-2.5 text-left flex items-center justify-between gap-3 hover:bg-[#F7F5EF] px-2 transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#202923] truncate">{m.title}</p>
                      <p className="text-[11px] text-[#777C76] truncate">{m.series}</p>
                    </div>
                    <span
                      className={`px-2 py-0.5 text-[10px] font-semibold uppercase shrink-0 ${getStatusBadgeStyle(
                        m.detailedStatus
                      )}`}
                    >
                      {m.detailedStatus}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {result.teams.length === 0 &&
            result.competitions.length === 0 &&
            result.matches.length === 0 && (
              <p className="text-xs text-[#777C76]">No matching teams, competitions, or fixtures found.</p>
            )}
        </div>
      )}

      {teamLoading && (
        <div className="bg-[#FFFFFF] border border-[#DCD6C8] p-4 text-xs text-[#777C76]">
          Loading team fixtures...
        </div>
      )}

      {selectedTeam && !teamLoading && (
        <div className="bg-[#FFFFFF] border border-[#173F32]/40 p-4 sm:p-5 space-y-4">
          <div className="flex items-start justify-between gap-3 border-b border-[#EEEAE0] pb-3">
            <div className="flex items-center gap-3">
              {selectedTeam.team.logo && (
                <img
                  src={selectedTeam.team.logo}
                  alt={selectedTeam.team.name}
                  className="w-9 h-9 rounded-full object-cover border border-[#DCD6C8]"
                />
              )}
              <div>
                <h3 className="font-serif-editorial text-xl font-semibold text-[#173F32]">
                  {selectedTeam.team.name}
                </h3>
                {selectedTeam.team.country && (
                  <p className="text-[11px] text-[#777C76]">{selectedTeam.team.country}</p>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSelectedTeam(null)}
              aria-label="Close team profile"
              className="p-1 text-[#777C76] hover:text-[#202923] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="divide-y divide-[#EEEAE0]">
            {selectedTeam.matches.slice(0, 5).map((m) => {
              const dt = formatMatchDateTime(m.dateTimeGMT);
              return (
                <div
                  key={m.id}
                  className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-[#202923]">{m.title}</p>
                    <p className="text-[11px] text-[#777C76]">
                      {m.series} · {dt.dateText}
                      {dt.timeText ? ` ${dt.timeText} ${dt.tzLabel}` : ''}
                    </p>
                    {m.resultText && (
                      <p className="text-[11px] font-medium text-[#173F32] mt-0.5">{m.resultText}</p>
                    )}
                  </div>
                  <span
                    className={`px-2 py-0.5 text-[10px] font-semibold uppercase ${getStatusBadgeStyle(
                      m.detailedStatus
                    )}`}
                  >
                    {m.detailedStatus}
                  </span>
                </div>
              );
            })}
          </div>
          <div className="pt-2 border-t border-[#EEEAE0] flex justify-end">
            <SportScoreAttribution compact />
          </div>
        </div>
      )}
    </section>
  );
};
