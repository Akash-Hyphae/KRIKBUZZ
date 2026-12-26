import React from 'react';
import { RefreshCw } from 'lucide-react';
import type { SocketConnectionState } from '../hooks/useMatchSocket.ts';
import type {
  BallEvent,
  FanPulseState,
  InningsSummary,
  MatchListItem,
  MatchRecord,
} from '../types.ts';

interface ScoreHeroProps {
  match: MatchRecord;
  currentInnings: InningsSummary;
  previousInnings: InningsSummary | null;
  recentBalls: BallEvent[];
  matches: MatchListItem[];
  onSelectMatch: (matchId: string) => void;
  connectionState: SocketConnectionState;
  lastSeq: number;
  onResync: () => void;
  pulse: FanPulseState;
  onPulseAction: (kind: 'vote' | 'cheer', key: string) => void;
  isOffline: boolean;
}

const HERO_PAVILION_IMG = '/src/assets/images/hero_cricket_pavilion_1797940300707.jpg';

export const ScoreHero: React.FC<ScoreHeroProps> = ({
  match,
  currentInnings,
  previousInnings,
  recentBalls,
  matches,
  onSelectMatch,
  connectionState,
  lastSeq,
  onResync,
  pulse,
  onPulseAction,
  isOffline,
}) => {
  const lastSixBalls = recentBalls.slice(-6);
  const strikerLine = currentInnings.batting.find((b) => b.name === match.striker);
  const nonStrikerLine = currentInnings.batting.find((b) => b.name === match.nonStriker);
  const bowlerLine = currentInnings.bowling.find((bw) => bw.name === match.currentBowler);

  const totalVotes =
    pulse.votes.battingDominance + pulse.votes.bowlingPressure + pulse.votes.balancedContest || 1;
  const batPct = Math.round((pulse.votes.battingDominance / totalVotes) * 100);
  const bowlPct = Math.round((pulse.votes.bowlingPressure / totalVotes) * 100);
  const balPct = Math.max(0, 100 - batPct - bowlPct);

  const leadDeficit = previousInnings
    ? currentInnings.runs - previousInnings.runs
    : null;

  return (
    <section aria-label="Live Test Match Scoreboard" className="space-y-6">
      {/* Match Selector & Provenance Row (clean unboxed text) */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-[#DDD6C7]">
        <div className="flex flex-wrap items-center gap-2 text-xs text-[#526056]">
          <span className="font-medium text-[#16241B]">Actual match record</span>
          <span aria-hidden="true">·</span>
          <span>{match.series}</span>
          <span aria-hidden="true">·</span>
          <span>{match.venue}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono-tabular">Seq #{lastSeq}</span>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <div className="flex items-center gap-1 p-0.5 bg-[#EFECE2]">
            {matches.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectMatch(item.id)}
                className={`px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  item.id === match.id
                    ? 'bg-[#FFFFFF] text-[#16241B]'
                    : 'text-[#526056] hover:text-[#16241B]'
                }`}
              >
                {item.id === 'demo' ? 'Live Demo' : 'Archive'}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onResync}
            aria-label="Replay missed deliveries"
            title="Resync ordered deliveries from server"
            className="min-h-[36px] min-w-[36px] px-2.5 flex items-center gap-1.5 text-xs font-medium text-[#1B4332] border border-[#DDD6C7] bg-[#FFFFFF] hover:bg-[#EFECE2] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Sync</span>
          </button>
        </div>
      </div>

      {/* Heritage Pavilion Hero Banner */}
      <div className="relative overflow-hidden border border-[#DDD6C7] bg-[#0F291E] text-[#F7F4EC]">
        <img
          src={HERO_PAVILION_IMG}
          alt="Heritage Test cricket pavilion and sunlit green outfield"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover object-center opacity-50"
          onError={(e) => {
            (e.currentTarget as HTMLImageElement).style.display = 'none';
          }}
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0F291E] via-[#0F291E]/78 to-[#0F291E]/45" />

        <div className="relative p-6 sm:p-8 lg:p-10 space-y-6">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
            <div className="space-y-2 max-w-2xl">
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#DFD8C8]">
                {connectionState === 'live' && !isOffline && (
                  <span
                    className="inline-block w-2 h-2 rounded-full bg-[#6FCF97]"
                    aria-hidden="true"
                  />
                )}
                <span>
                  {isOffline
                    ? 'Offline cached scorecard'
                    : connectionState === 'live'
                      ? 'Live stream connected'
                      : connectionState === 'replaying'
                        ? 'Replaying missed deliveries'
                        : 'Reconnecting stream'}
                </span>
                <span aria-hidden="true">·</span>
                <span>Day {match.day}</span>
                <span aria-hidden="true">·</span>
                <span>{match.session} session</span>
                <span aria-hidden="true">·</span>
                <span>Simulated fixture</span>
              </div>

              <h1 className="text-3xl sm:text-4xl lg:text-[42px] leading-tight font-semibold tracking-tight text-[#FFFFFF]">
                {match.title}
              </h1>

              <p className="text-sm text-[#E5DEC9]">
                {match.toss}
                {previousInnings
                  ? ` · ${previousInnings.battingTeam} 1st Inns ${previousInnings.runs}/${previousInnings.wickets} (${previousInnings.overs} ov)`
                  : ''}
              </p>
            </div>

            {/* Primary Score Display */}
            <div className="md:text-right shrink-0">
              <p className="text-xs text-[#DFD8C8]">
                {currentInnings.battingTeam} · {currentInnings.innings === 2 ? '2nd' : `${currentInnings.innings}th`} innings
              </p>
              <div className="flex md:justify-end items-baseline gap-3 mt-1">
                <span className="font-mono-tabular text-5xl sm:text-6xl font-semibold tracking-tight text-[#FFFFFF]">
                  {currentInnings.runs}/{currentInnings.wickets}
                </span>
                <span className="font-mono-tabular text-lg text-[#DFD8C8]">
                  ({currentInnings.overs})
                </span>
              </div>
              <div className="flex md:justify-end flex-wrap items-center gap-2 text-xs text-[#E5DEC9] mt-1 font-mono-tabular">
                <span>RR {currentInnings.runRate.toFixed(2)}</span>
                {leadDeficit !== null && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#E6C97D]">
                      {leadDeficit >= 0
                        ? `Lead by ${leadDeficit}`
                        : `Trail by ${Math.abs(leadDeficit)}`}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Hairline Crease Strip */}
          <div className="pt-5 border-t border-[#F7F4EC]/18 grid grid-cols-1 md:grid-cols-3 gap-6 text-sm">
            <div className="space-y-1.5">
              <p className="text-xs text-[#CFC7B5]">At the crease</p>
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-[#FFFFFF] truncate">{match.striker}*</span>
                <span className="font-mono-tabular text-[#E5DEC9]">
                  {strikerLine?.runs ?? 0} ({strikerLine?.balls ?? 0})
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 text-[#DFD8C8]">
                <span className="truncate">{match.nonStriker}</span>
                <span className="font-mono-tabular">
                  {nonStrikerLine?.runs ?? 0} ({nonStrikerLine?.balls ?? 0})
                </span>
              </div>
            </div>

            <div className="space-y-1.5">
              <p className="text-xs text-[#CFC7B5]">Current bowler</p>
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-[#FFFFFF] truncate">{match.currentBowler}</span>
                <span className="font-mono-tabular text-[#E5DEC9]">
                  {bowlerLine?.wickets ?? 0}/{bowlerLine?.runs ?? 0} ({bowlerLine?.overs ?? '0.0'})
                </span>
              </div>
              <p className="text-xs text-[#DFD8C8]">
                Over {match.currentOverNumber} ·{' '}
                {match.currentOverStarted ? 'In progress (predictions locked)' : 'About to begin (open)'}
              </p>
            </div>

            <div className="space-y-2">
              <p className="text-xs text-[#CFC7B5]">Last 6 deliveries</p>
              <div className="flex items-center gap-2 flex-wrap">
                {lastSixBalls.length === 0 ? (
                  <span className="text-xs text-[#DFD8C8]">Awaiting opening delivery</span>
                ) : (
                  lastSixBalls.map((ball) => {
                    const label = ball.isWicket
                      ? 'W'
                      : ball.extraType === 'wide'
                        ? `${ball.extras}wd`
                        : ball.extraType === 'noball'
                          ? `${ball.totalRuns}nb`
                          : ball.extraType === 'legbye'
                            ? `${ball.extras}lb`
                            : ball.extraType === 'bye'
                              ? `${ball.extras}b`
                              : String(ball.runsOffBat);

                    const tone = ball.isWicket
                      ? 'bg-[#9E2A2B] text-[#FFFFFF] border-[#C64849]'
                      : ball.runsOffBat === 4 || ball.runsOffBat === 6
                        ? 'bg-[#A9843B] text-[#0F291E] border-[#D6B463]'
                        : 'bg-[#F7F4EC]/12 text-[#F7F4EC] border-[#F7F4EC]/25';

                    return (
                      <span
                        key={ball.seq}
                        title={`Seq #${ball.seq} · ${ball.oversDisplay} · ${ball.commentary}`}
                        className={`w-9 h-9 flex items-center justify-center font-mono-tabular text-xs font-semibold border ${tone}`}
                      >
                        {label}
                      </span>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Fan Pulse Live Sentiment Strip */}
      <div className="bg-[#FFFFFF] border border-[#DDD6C7] p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="space-y-2 flex-1 max-w-xl">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-sans text-sm font-semibold text-[#16241B]">Fan Pulse</h2>
            <span className="text-xs text-[#526056] font-mono-tabular">
              {totalVotes} community votes
            </span>
          </div>
          <div className="w-full h-2 flex overflow-hidden bg-[#EFECE2]" aria-label="Fan sentiment bar">
            <div style={{ width: `${batPct}%` }} className="bg-[#1B4332] transition-all duration-300" />
            <div style={{ width: `${balPct}%` }} className="bg-[#A9843B] transition-all duration-300" />
            <div style={{ width: `${bowlPct}%` }} className="bg-[#9E2A2B] transition-all duration-300" />
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs text-[#526056] font-mono-tabular">
            <span>Batting edge {batPct}%</span>
            <span aria-hidden="true">·</span>
            <span>Balanced {balPct}%</span>
            <span aria-hidden="true">·</span>
            <span>Bowling pressure {bowlPct}%</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onPulseAction('vote', 'battingDominance')}
            className="min-h-[40px] px-3 text-xs font-medium border border-[#DDD6C7] text-[#1B4332] hover:bg-[#EFECE2] transition-colors whitespace-nowrap cursor-pointer"
          >
            Back Batters
          </button>
          <button
            type="button"
            onClick={() => onPulseAction('vote', 'balancedContest')}
            className="min-h-[40px] px-3 text-xs font-medium border border-[#DDD6C7] text-[#16241B] hover:bg-[#EFECE2] transition-colors whitespace-nowrap cursor-pointer"
          >
            Even Contest
          </button>
          <button
            type="button"
            onClick={() => onPulseAction('vote', 'bowlingPressure')}
            className="min-h-[40px] px-3 text-xs font-medium border border-[#DDD6C7] text-[#9E2A2B] hover:bg-[#EFECE2] transition-colors whitespace-nowrap cursor-pointer"
          >
            Back Bowlers
          </button>
          <button
            type="button"
            onClick={() => onPulseAction('cheer', 'applause')}
            className="min-h-[40px] px-3 text-xs font-medium bg-[#1B4332] text-[#F7F4EC] hover:bg-[#0F291E] transition-colors whitespace-nowrap font-mono-tabular cursor-pointer"
          >
            Applaud ({pulse.cheers.applause})
          </button>
        </div>
      </div>
    </section>
  );
};
