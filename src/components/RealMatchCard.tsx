import React from 'react';
import { Calendar, Clock, MapPin } from 'lucide-react';
import { formatMatchDateTime, formatUpdatedAgo, getStatusBadgeStyle } from '../lib/formatters.ts';
import type { MatchListItem } from '../types.ts';

function TeamCrest({ name, shortName, img }: { name: string; shortName?: string; img?: string }) {
  if (img) {
    return (
      <img
        src={img}
        alt={name}
        className="w-6 h-6 object-cover rounded-full border border-[#DCD6C8] bg-[#F7F5EF] shrink-0"
        loading="lazy"
      />
    );
  }
  const initials = (shortName || name.slice(0, 3)).toUpperCase().slice(0, 3);
  return (
    <span
      aria-hidden="true"
      className="w-6 h-6 rounded-full bg-[#EEEAE0] border border-[#DCD6C8] text-[#173F32] text-[9px] font-semibold flex items-center justify-center shrink-0"
    >
      {initials}
    </span>
  );
}

export const RealMatchCard: React.FC<{
  match: MatchListItem;
  featured?: boolean;
  onSelect: (matchId: string) => void;
}> = ({ match, featured = false, onSelect }) => {
  const scores = match.providerScores || [];
  const home = match.teamInfo?.[0] || {
    name: match.title.split(' vs ')[0] || 'Team A',
    img: match.homeLogo || undefined,
  };
  const away = match.teamInfo?.[1] || {
    name: (match.title.split(' vs ')[1] || 'Team B').split(',')[0],
    img: match.awayLogo || undefined,
  };
  const { dateText, timeText, tzLabel } = formatMatchDateTime(match.dateTimeGMT);
  const homeScores = scores.filter((s) =>
    home?.name ? s.inning.toLowerCase().includes(home.name.toLowerCase()) : false
  );
  const awayScores = scores.filter((s) =>
    away?.name ? s.inning.toLowerCase().includes(away.name.toLowerCase()) : false
  );
  const isStale = match.dataFreshness === 'stale';

  const formatScoreLine = (teamScores: typeof scores) => {
    if (teamScores.length === 0) return null;
    return teamScores
      .map((s) => {
        const ov = s.oversText || String(s.o);
        return s.superOver ? `SO ${s.r}/${s.w}` : `${s.r}/${s.w} (${ov})`;
      })
      .join(' & ');
  };

  return (
    <button
      type="button"
      onClick={() => onSelect(match.id)}
      className={`w-full text-left bg-[#FFFFFF] border transition-colors cursor-pointer flex flex-col justify-between p-5 space-y-4 ${
        featured
          ? 'border-[#173F32]/40 hover:border-[#173F32]'
          : 'border-[#DCD6C8] hover:border-[#B18A50]'
      }`}
    >
      <div className="space-y-3">
        {/* Status + Format + Series */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`px-2 py-0.5 text-[10px] font-semibold tracking-wider uppercase ${getStatusBadgeStyle(
                match.detailedStatus,
                match.isDemo
              )}`}
            >
              {match.isDemo ? 'SIMULATION' : match.detailedStatus}
            </span>
            <span className="text-[11px] font-mono-tabular text-[#777C76] font-medium">
              {match.format}
            </span>
            {isStale && (
              <span className="px-1.5 py-0.5 text-[10px] font-medium bg-[#B18A50]/20 text-[#5D441B] border border-[#B18A50]/40">
                Potentially outdated
              </span>
            )}
          </div>
          {match.lastSyncedAt && (
            <span className="text-[10px] font-mono-tabular text-[#777C76]">
              Updated {formatUpdatedAgo(match.lastSyncedAt)}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 min-w-0">
          {match.competitionLogo && (
            <img
              src={match.competitionLogo}
              alt=""
              className="w-4 h-4 rounded-sm object-contain shrink-0"
              loading="lazy"
            />
          )}
          <p className="text-xs text-[#777C76] truncate">
            {match.series}
            {match.country ? ` · ${match.country}` : ''}
          </p>
        </div>

        {/* Teams & Multi-Innings Scores */}
        <div className="space-y-2.5 pt-1">
          {[
            { info: home, teamScores: homeScores, fallbackImg: match.homeLogo || undefined },
            { info: away, teamScores: awayScores, fallbackImg: match.awayLogo || undefined },
          ].map((side, idx) => {
            const name = side.info?.name || 'TBA';
            const scoreLine = formatScoreLine(side.teamScores);
            return (
              <div key={idx} className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <TeamCrest
                    name={name}
                    shortName={side.info?.shortname}
                    img={side.info?.img || side.fallbackImg}
                  />
                  <span className="text-sm font-medium text-[#202923] truncate">{name}</span>
                </div>
                {scoreLine ? (
                  <span className="font-mono-tabular text-xs sm:text-sm font-semibold text-[#173F32] shrink-0 text-right">
                    {scoreLine}
                  </span>
                ) : (
                  <span className="font-mono-tabular text-xs text-[#777C76] shrink-0">—</span>
                )}
              </div>
            );
          })}
        </div>

        {/* Result or Status Text */}
        {(match.resultText || match.rawStatusText) && (
          <p className="text-xs font-medium text-[#173F32] leading-snug">
            {match.resultText || match.rawStatusText}
          </p>
        )}
      </div>

      {/* Meta Footer */}
      <div className="pt-3 border-t border-[#EEEAE0] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#777C76]">
        <span className="inline-flex items-center gap-1 min-w-0 truncate">
          <MapPin className="w-3 h-3 shrink-0" />
          <span className="truncate">{match.venue}</span>
        </span>
        <span className="inline-flex items-center gap-2 shrink-0 font-mono-tabular">
          <span className="inline-flex items-center gap-1">
            <Calendar className="w-3 h-3" />
            {dateText}
          </span>
          {timeText && (
            <span className="inline-flex items-center gap-1">
              <Clock className="w-3 h-3" />
              {timeText} {tzLabel}
            </span>
          )}
        </span>
      </div>
    </button>
  );
};

