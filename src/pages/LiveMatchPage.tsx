import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, Bell, BellOff, Lock, Timer } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { useMatchStore } from '../store/useMatchStore.ts';
import {
  BallBead,
  EmptyState,
  getBallBeadProps,
  LiveStreamIndicator,
} from '../components/ui/StateViews.tsx';
import type { PredictionBucket, PredictionRecord } from '../types.ts';

export const LiveMatchPage: React.FC<{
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
    snapshot,
    balls,
    connectionState,
    lastSeq,
    matches,
    selectedMatchId,
    setSelectedMatchId,
    setDemoTab,
    user,
    authToken,
    openAuth,
    myPredictions,
    addPrediction,
    sendPulseAction,
  } = useMatchStore();

  const [bucket, setBucket] = useState<PredictionBucket>('6-10');
  const [predBusy, setPredBusy] = useState(false);
  const [predMsg, setPredMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [alertNotice, setAlertNotice] = useState<string | null>(null);

  const lastSixBalls = useMemo(() => [...balls].slice(-6), [balls]);
  const latestCommentary = useMemo(() => [...balls].reverse().slice(0, 7), [balls]);

  if (!snapshot) {
    return <EmptyState title="Waiting for live match feed" description="Connecting to match stream..." />;
  }

  const { match, currentInnings, previousInnings, sessions, momentum, pulse } = snapshot;
  const strikerLine = currentInnings.batting.find((b) => b.name === match.striker);
  const nonStrikerLine = currentInnings.batting.find((b) => b.name === match.nonStriker);
  const bowlerLine = currentInnings.bowling.find((b) => b.name === match.currentBowler);
  const activePartnership =
    currentInnings.partnerships.find((p) => p.active) ||
    currentInnings.partnerships[currentInnings.partnerships.length - 1] ||
    null;

  const nextOpenOver = match.currentOverStarted
    ? match.currentOverNumber + 1
    : match.currentOverNumber;
  const ballsInCurrentOver = match.totalLegalBallsCurrent % 6;
  const existingNextPred = myPredictions.find(
    (p) => (p.innings || 1) === match.currentInnings && p.overNumber === nextOpenOver
  );

  const totalVotes =
    pulse.votes.battingDominance + pulse.votes.bowlingPressure + pulse.votes.balancedContest;
  const batPct = totalVotes > 0 ? Math.round((pulse.votes.battingDominance / totalVotes) * 100) : 33;
  const bowlPct = totalVotes > 0 ? Math.round((pulse.votes.bowlingPressure / totalVotes) * 100) : 33;
  const balPct = Math.max(0, 100 - batPct - bowlPct);

  const submitQuickPrediction = async () => {
    if (isOffline) {
      setPredMsg({
        type: 'err',
        text: 'Offline — predictions are disabled and are never auto-submitted on reconnect.',
      });
      return;
    }
    if (!authToken) {
      openAuth('login');
      return;
    }
    setPredBusy(true);
    setPredMsg(null);
    try {
      const res = await apiRequest<{ prediction: PredictionRecord }>(
        `/api/matches/${match.id}/predictions`,
        {
          method: 'POST',
          body: JSON.stringify({
            innings: match.currentInnings,
            over: nextOpenOver,
            bucket,
          }),
        },
        authToken
      );
      addPrediction(res.prediction);
      setPredMsg({
        type: 'ok',
        text: `Locked ${bucket} runs for Over ${nextOpenOver}.`,
      });
    } catch (err) {
      setPredMsg({ type: 'err', text: (err as Error).message });
    } finally {
      setPredBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Broadcast Scoreboard Banner */}
      <section className="bg-[#173F32] text-[#F7F5EF] border border-[#102D25] p-6 sm:p-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#FFFFFF]/15">
          <div className="flex flex-wrap items-center gap-3 text-xs text-[#E4DEC9]">
            <span className="font-medium text-[#B18A50]">
              Day {match.day} · {match.session}
            </span>
            <span aria-hidden="true">·</span>
            <span>Innings {match.currentInnings}</span>
            <span aria-hidden="true">·</span>
            <span>{match.venue}</span>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {matches.length > 1 && (
              <select
                value={selectedMatchId || 'demo'}
                onChange={(e) => setSelectedMatchId(e.target.value)}
                aria-label="Select match"
                className="h-9 px-3 bg-[#102D25] border border-[#FFFFFF]/20 text-xs text-[#F7F5EF] focus:outline-none focus:border-[#B18A50]"
              >
                {matches.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.title}
                  </option>
                ))}
              </select>
            )}
            {wicketAlertsSupported && onToggleWicketAlerts && (
              <button
                type="button"
                onClick={async () => {
                  const res = await onToggleWicketAlerts();
                  if (!res.ok && res.reason) {
                    setAlertNotice(res.reason);
                    window.setTimeout(() => setAlertNotice(null), 5000);
                  } else {
                    setAlertNotice(null);
                  }
                }}
                aria-pressed={wicketAlertsEnabled}
                title={wicketAlertsEnabled ? 'Disable wicket push alerts' : 'Enable wicket push alerts'}
                className={`h-9 px-3 border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                  wicketAlertsEnabled
                    ? 'bg-[#A52B32] border-[#C64849] text-[#FFFFFF]'
                    : 'bg-[#102D25] border-[#FFFFFF]/25 text-[#F7F5EF] hover:border-[#B18A50]'
                }`}
              >
                {wicketAlertsEnabled ? <Bell className="w-3.5 h-3.5" /> : <BellOff className="w-3.5 h-3.5" />}
                <span className="hidden sm:inline">
                  {wicketAlertsEnabled ? 'Wicket alerts on' : 'Wicket alerts'}
                </span>
              </button>
            )}
            <span className="bg-[#FFFFFF] text-[#16211C] px-3 py-1.5">
              <LiveStreamIndicator
                connectionState={connectionState}
                isOffline={isOffline}
                lastSeq={lastSeq}
                onResync={onResync}
              />
            </span>
          </div>
        </div>
        {alertNotice && (
          <p role="status" className="text-xs text-[#F7F5EF] bg-[#A52B32]/85 px-3 py-2 border border-[#C64849]">
            {alertNotice}
          </p>
        )}

        {/* Large Score Display + Overs / Run Rate / Partnership */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-end">
          <div className="lg:col-span-7 space-y-2">
            <p className="text-sm font-medium text-[#E4DEC9]">{currentInnings.battingTeam}</p>
            <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
              <h1 className="font-mono-tabular text-5xl sm:text-6xl font-semibold tracking-tight text-[#FFFFFF]">
                {currentInnings.runs}/{currentInnings.wickets}
              </h1>
              <span className="font-mono-tabular text-2xl text-[#E4DEC9]">
                {currentInnings.overs} ov
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#D6D0BE] font-mono-tabular pt-1">
              <span>CRR {currentInnings.runRate.toFixed(2)}</span>
              {match.target !== null && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-[#B18A50] font-medium">
                    Target {match.target} (Need {Math.max(0, match.target - currentInnings.runs)})
                  </span>
                </>
              )}
              {previousInnings && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    {previousInnings.battingTeam} {previousInnings.runs}/{previousInnings.wickets}
                  </span>
                </>
              )}
            </div>
          </div>

          {/* Last Six Deliveries */}
          <div className="lg:col-span-5 lg:text-right space-y-2.5">
            <p className="text-xs text-[#E4DEC9]">Last six deliveries</p>
            <div className="flex items-center lg:justify-end gap-2 flex-wrap">
              {lastSixBalls.length === 0 ? (
                <span className="text-xs text-[#D6D0BE]">Waiting for deliveries...</span>
              ) : (
                lastSixBalls.map((ball) => {
                  const bead = getBallBeadProps(ball);
                  return (
                    <div key={ball.seq} className="flex flex-col items-center gap-1">
                      <BallBead label={bead.label} variant={bead.variant} />
                      <span className="text-[10px] font-mono-tabular text-[#D6D0BE]">
                        {ball.oversDisplay}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Batters, Bowler & Partnership Strip */}
      <section className="grid grid-cols-1 lg:grid-cols-12 bg-[#FFFFFF] border border-[#DCD6C8] divide-y lg:divide-y-0 lg:divide-x divide-[#EEEAE0]">
        <div className="lg:col-span-5 p-5 space-y-3">
          <p className="text-xs font-medium text-[#56635B]">Batters at the crease</p>
          <div className="space-y-2.5 text-sm">
            {[
              { name: match.striker, line: strikerLine, strike: true },
              { name: match.nonStriker, line: nonStrikerLine, strike: false },
            ].map((b) => (
              <div key={b.name} className="flex items-baseline justify-between gap-3">
                <span className="font-semibold text-[#16211C] truncate">
                  {b.name}
                  {b.strike ? <span className="text-[#B18A50] ml-1">*</span> : null}
                </span>
                <span className="font-mono-tabular text-xs text-[#56635B] shrink-0">
                  <strong className="text-sm text-[#16211C]">{b.line?.runs ?? 0}</strong> ({b.line?.balls ?? 0}) · 4s {b.line?.fours ?? 0} · 6s {b.line?.sixes ?? 0} · SR {(b.line?.strikeRate ?? 0).toFixed(1)}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-4 p-5 space-y-3">
          <p className="text-xs font-medium text-[#56635B]">Current bowler</p>
          <div className="space-y-1.5">
            <p className="font-semibold text-base text-[#16211C]">{match.currentBowler}</p>
            <p className="font-mono-tabular text-xs text-[#56635B]">
              <strong className="text-sm text-[#A52B32]">{bowlerLine?.wickets ?? 0}</strong>/
              {bowlerLine?.runs ?? 0} in {bowlerLine?.overs ?? '0.0'} ov · M {bowlerLine?.maidens ?? 0} · Econ {(bowlerLine?.economy ?? 0).toFixed(2)}
            </p>
            <p className="text-[11px] text-[#56635B]">
              Bowling for {currentInnings.bowlingTeam}
            </p>
          </div>
        </div>

        <div className="lg:col-span-3 p-5 space-y-2">
          <p className="text-xs font-medium text-[#56635B]">Current partnership</p>
          {activePartnership ? (
            <>
              <p className="font-mono-tabular text-3xl font-semibold text-[#173F32]">
                {activePartnership.runs}{' '}
                <span className="text-sm font-normal text-[#56635B]">
                  ({activePartnership.balls}b)
                </span>
              </p>
              <p className="text-xs text-[#56635B] truncate">
                {activePartnership.batter1} &amp; {activePartnership.batter2}
              </p>
            </>
          ) : (
            <p className="text-xs text-[#56635B]">Partnership updates on next ball.</p>
          )}
        </div>
      </section>

      {/* Main Live Grid: Commentary + Upcoming Over Prediction & Fan Pulse */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Live Commentary Feed */}
        <section className="lg:col-span-7 bg-[#FFFFFF] border border-[#DCD6C8] overflow-hidden">
          <div className="px-6 py-4 border-b border-[#DCD6C8] flex items-center justify-between gap-4">
            <div>
              <h2 className="text-xl font-semibold text-[#16211C]">Live Commentary</h2>
              <p className="text-xs text-[#56635B]">
                Ordered by delivery sequence · Non-blocking AI lines appear as generated
              </p>
            </div>
            <button
              type="button"
              onClick={() => setDemoTab('commentary')}
              className="text-xs font-medium text-[#173F32] hover:underline inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              Full feed
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="divide-y divide-[#EEEAE0]">
            {latestCommentary.length === 0 ? (
              <p className="p-8 text-sm text-[#56635B] text-center">
                No deliveries recorded yet.
              </p>
            ) : (
              latestCommentary.map((ball) => {
                const bead = getBallBeadProps(ball);
                return (
                  <div key={ball.seq} className="px-6 py-4 flex items-start gap-4">
                    <div className="flex flex-col items-center gap-1 shrink-0 pt-0.5">
                      <BallBead label={bead.label} variant={bead.variant} size="sm" />
                      <span className="text-[10px] font-mono-tabular text-[#56635B]">
                        {ball.oversDisplay}
                      </span>
                    </div>
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#56635B]">
                        <span className="font-medium text-[#16211C]">
                          {ball.bowler} to {ball.batter}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono-tabular">
                          {ball.scoreAfter.runs}/{ball.scoreAfter.wickets}
                        </span>
                        {ball.commentarySource === 'gemini' && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-[#173F32] font-medium">AI commentary</span>
                          </>
                        )}
                      </div>
                      <p className="text-sm text-[#16211C] leading-relaxed">{ball.commentary}</p>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>

        {/* Right Column: Upcoming Over Prediction + Fan Pulse */}
        <div className="lg:col-span-5 space-y-6">
          {/* Quick Upcoming Over Prediction */}
          <section className="bg-[#FFFFFF] border border-[#DCD6C8] p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs text-[#56635B]">Upcoming over prediction</p>
                <h2 className="text-xl font-semibold text-[#16211C] mt-0.5">
                  Over {nextOpenOver} Runs
                </h2>
              </div>
              <span className="inline-flex items-center gap-1 text-xs font-mono-tabular text-[#173F32]">
                <Timer className="w-3.5 h-3.5 text-[#B18A50]" />
                {match.currentOverStarted ? `${Math.max(0, 6 - ballsInCurrentOver)}b left` : 'Open'}
              </span>
            </div>

            {match.currentOverStarted && (
              <p className="text-xs text-[#56635B] flex items-center gap-1.5 bg-[#F7F5EF] px-3 py-2 border border-[#DCD6C8]">
                <Lock className="w-3.5 h-3.5 text-[#A52B32] shrink-0" />
                Over {match.currentOverNumber} locked at first ball · 10 exact / 3 adjacent / 0 miss
              </p>
            )}

            <div className="grid grid-cols-3 gap-2">
              {(['0-5', '6-10', '11+'] as PredictionBucket[]).map((opt) => (
                <button
                  key={opt}
                  type="button"
                  disabled={isOffline || Boolean(existingNextPred)}
                  onClick={() => setBucket(opt)}
                  className={`py-3 text-center font-mono-tabular text-sm font-semibold border transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
                    bucket === opt
                      ? 'bg-[#173F32] text-[#F7F5EF] border-[#173F32]'
                      : 'bg-[#F7F5EF] text-[#16211C] border-[#DCD6C8] hover:bg-[#EEEAE0]'
                  }`}
                >
                  {opt}
                </button>
              ))}
            </div>

            {predMsg && (
              <p
                role="status"
                className={`text-xs font-medium px-3 py-2 ${
                  predMsg.type === 'ok'
                    ? 'bg-[#173F32]/10 text-[#173F32]'
                    : 'bg-[#A52B32]/10 text-[#A52B32]'
                }`}
              >
                {predMsg.text}
              </p>
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={isOffline || predBusy || Boolean(existingNextPred)}
                onClick={submitQuickPrediction}
                className="flex-1 h-10 bg-[#173F32] hover:bg-[#102D25] disabled:opacity-55 disabled:cursor-not-allowed text-[#F7F5EF] text-xs font-medium transition-colors cursor-pointer"
              >
                {isOffline
                  ? 'Offline — disabled'
                  : existingNextPred
                    ? `Locked: ${existingNextPred.bucket}`
                    : user
                      ? predBusy
                        ? 'Saving...'
                        : `Lock ${bucket} runs`
                      : 'Sign in to predict'}
              </button>
              <button
                type="button"
                onClick={() => setDemoTab('predictions')}
                className="h-10 px-3.5 border border-[#DCD6C8] text-[#16211C] hover:bg-[#EEEAE0] text-xs font-medium cursor-pointer whitespace-nowrap"
              >
                All calls
              </button>
            </div>
          </section>

          {/* Fan Pulse */}
          <section className="bg-[#FFFFFF] border border-[#DCD6C8] p-6 space-y-4">
            <div className="flex items-baseline justify-between">
              <h2 className="text-xl font-semibold text-[#16211C]">Fan Pulse</h2>
              <span className="text-xs font-mono-tabular text-[#56635B]">{totalVotes} votes</span>
            </div>

            <div className="space-y-2.5">
              <div className="h-2.5 w-full flex overflow-hidden bg-[#EEEAE0]">
                <div style={{ width: `${batPct}%` }} className="bg-[#173F32]" />
                <div style={{ width: `${balPct}%` }} className="bg-[#B18A50]" />
                <div style={{ width: `${bowlPct}%` }} className="bg-[#A52B32]" />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => sendPulseAction('vote', 'battingDominance')}
                  className="py-2 px-2 bg-[#F7F5EF] border border-[#DCD6C8] hover:border-[#173F32] text-[11px] font-medium text-[#16211C] cursor-pointer"
                >
                  Batting {batPct}%
                </button>
                <button
                  type="button"
                  onClick={() => sendPulseAction('vote', 'balancedContest')}
                  className="py-2 px-2 bg-[#F7F5EF] border border-[#DCD6C8] hover:border-[#B18A50] text-[11px] font-medium text-[#16211C] cursor-pointer"
                >
                  Even {balPct}%
                </button>
                <button
                  type="button"
                  onClick={() => sendPulseAction('vote', 'bowlingPressure')}
                  className="py-2 px-2 bg-[#F7F5EF] border border-[#DCD6C8] hover:border-[#A52B32] text-[11px] font-medium text-[#16211C] cursor-pointer"
                >
                  Bowling {bowlPct}%
                </button>
              </div>
            </div>

            <div className="pt-3 border-t border-[#EEEAE0] grid grid-cols-3 gap-2 text-xs">
              <button
                type="button"
                onClick={() => sendPulseAction('cheer', 'applause')}
                className="py-2 border border-[#DCD6C8] hover:bg-[#EEEAE0] font-mono-tabular cursor-pointer"
              >
                Applaud ({pulse.cheers.applause})
              </button>
              <button
                type="button"
                onClick={() => sendPulseAction('cheer', 'boundaryBell')}
                className="py-2 border border-[#DCD6C8] hover:bg-[#EEEAE0] font-mono-tabular cursor-pointer"
              >
                Bell ({pulse.cheers.boundaryBell})
              </button>
              <button
                type="button"
                onClick={() => sendPulseAction('cheer', 'wicketRoar')}
                className="py-2 border border-[#DCD6C8] hover:bg-[#EEEAE0] font-mono-tabular cursor-pointer"
              >
                Roar ({pulse.cheers.wicketRoar})
              </button>
            </div>
          </section>
        </div>
      </div>

      {/* Match Momentum + Session Tracker */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 bg-[#FFFFFF] border border-[#DCD6C8] p-6 space-y-4">
          <div className="flex items-baseline justify-between gap-2">
            <div>
              <h2 className="text-xl font-semibold text-[#16211C]">Match Momentum</h2>
              <p className="text-xs text-[#56635B] mt-0.5">
                Over-by-over swing favouring batting (+) or bowling (−)
              </p>
            </div>
            <button
              type="button"
              onClick={() => setDemoTab('dna')}
              className="text-xs font-medium text-[#173F32] hover:underline cursor-pointer"
            >
              Match DNA
            </button>
          </div>
          <div className="h-[240px] w-full">
            {momentum.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-[#56635B]">
                Momentum renders once deliveries are recorded.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={momentum} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#EEEAE0" />
                  <XAxis dataKey="overNumber" tick={{ fontSize: 11, fill: '#56635B' }} />
                  <YAxis domain={[-100, 100]} tick={{ fontSize: 11, fill: '#56635B' }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      border: '1px solid #DCD6C8',
                      fontSize: '12px',
                    }}
                  />
                  <ReferenceLine y={0} stroke="#B18A50" strokeDasharray="4 4" />
                  <Area
                    type="monotone"
                    dataKey="momentumScore"
                    name="Momentum"
                    stroke="#173F32"
                    fill="#173F32"
                    fillOpacity={0.14}
                    strokeWidth={2}
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </section>

        <section className="lg:col-span-5 bg-[#FFFFFF] border border-[#DCD6C8] p-6 space-y-4">
          <h2 className="text-xl font-semibold text-[#16211C]">Session Tracker</h2>
          <div className="divide-y divide-[#EEEAE0] text-sm">
            {sessions.length === 0 ? (
              <p className="py-6 text-xs text-[#56635B]">No sessions recorded yet.</p>
            ) : (
              sessions.map((s) => (
                <div
                  key={`${s.day}-${s.session}`}
                  className="py-3 flex items-center justify-between gap-3"
                >
                  <div>
                    <p className="font-medium text-[#16211C]">
                      Day {s.day} · {s.session}
                      {s.status === 'active' && (
                        <span className="ml-2 text-xs font-normal text-[#173F32]">Active</span>
                      )}
                    </p>
                    <p className="text-xs text-[#56635B]">{s.dominantTeam}</p>
                  </div>
                  <div className="text-right font-mono-tabular shrink-0">
                    <p className="font-semibold text-[#16211C]">
                      {s.runs}/<span className="text-[#A52B32]">{s.wickets}</span>
                    </p>
                    <p className="text-[11px] text-[#56635B]">
                      {s.overs} ov · {s.runRate.toFixed(2)}
                    </p>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
