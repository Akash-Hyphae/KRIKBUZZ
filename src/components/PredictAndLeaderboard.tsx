import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Flame, Lock, Share2, Timer } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import type {
  LeaderboardEntry,
  MatchRecord,
  MomentRecord,
  PredictionBucket,
  PredictionRecord,
  SafeUser,
} from '../types.ts';

interface PredictAndLeaderboardProps {
  match: MatchRecord;
  token: string | null;
  user: SafeUser | null;
  onOpenAuth: () => void;
  leaderboard: LeaderboardEntry[];
  myPredictions: PredictionRecord[];
  myStats: LeaderboardEntry | null;
  moments: MomentRecord[];
  onPredictionCreated: (pred: PredictionRecord) => void;
  onMomentShared: (moment: MomentRecord) => void;
}

const BUCKET_OPTIONS: Array<{
  value: PredictionBucket;
  label: string;
  sub: string;
  adjacent: string;
}> = [
  {
    value: '0-5',
    label: '0 – 5 runs',
    sub: 'Disciplined dot-ball pressure',
    adjacent: '6–10 earns 3 pts',
  },
  {
    value: '6-10',
    label: '6 – 10 runs',
    sub: 'Balanced rotation or a boundary',
    adjacent: '0–5 or 11+ earn 3 pts',
  },
  {
    value: '11+',
    label: '11+ runs',
    sub: 'Attacking over with big hits',
    adjacent: '6–10 earns 3 pts',
  },
];

export const PredictAndLeaderboard: React.FC<PredictAndLeaderboardProps> = ({
  match,
  token,
  user,
  onOpenAuth,
  leaderboard,
  myPredictions,
  myStats,
  moments,
  onPredictionCreated,
  onMomentShared,
}) => {
  // Display-only next open over; server enforces authoritative eligibility atomically.
  const nextOpenOver = match.currentOverStarted
    ? match.currentOverNumber + 1
    : match.currentOverNumber;

  const ballsCompletedInOver = match.totalLegalBallsCurrent % 6;
  const ballsRemaining = match.currentOverStarted ? Math.max(0, 6 - ballsCompletedInOver) : 6;
  const progressPct = match.currentOverStarted
    ? Math.round((ballsCompletedInOver / 6) * 100)
    : 0;

  const [bucket, setBucket] = useState<PredictionBucket>('6-10');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err' | 'locked'; text: string } | null>(
    null
  );
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Track previous points per member to animate leaderboard gains when Socket.IO settles an over
  const prevPointsRef = useRef<Map<string, number>>(new Map());
  const [flashUsers, setFlashUsers] = useState<Set<string>>(new Set());

  useEffect(() => {
    const nextFlash = new Set<string>();
    for (const entry of leaderboard) {
      const prev = prevPointsRef.current.get(entry.userId);
      if (prev !== undefined && entry.totalPoints > prev) {
        nextFlash.add(entry.userId);
      }
      prevPointsRef.current.set(entry.userId, entry.totalPoints);
    }
    if (nextFlash.size > 0) {
      setFlashUsers(nextFlash);
      const timer = window.setTimeout(() => setFlashUsers(new Set()), 2200);
      return () => window.clearTimeout(timer);
    }
  }, [leaderboard]);

  const existingCallForNext = useMemo(
    () =>
      myPredictions.find(
        (p) => (p.innings || 1) === match.currentInnings && p.overNumber === nextOpenOver
      ),
    [myPredictions, match.currentInnings, nextOpenOver]
  );

  const lockedCallForCurrent = useMemo(
    () =>
      myPredictions.find(
        (p) =>
          (p.innings || 1) === match.currentInnings &&
          p.overNumber === match.currentOverNumber &&
          match.currentOverStarted
      ),
    [myPredictions, match.currentInnings, match.currentOverNumber, match.currentOverStarted]
  );

  const latestSettled = useMemo(
    () => myPredictions.find((p) => p.status === 'scored') || null,
    [myPredictions]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) {
      onOpenAuth();
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ prediction: PredictionRecord }>(
        `/api/matches/${match.id}/predictions`,
        {
          method: 'POST',
          body: JSON.stringify({
            innings: match.currentInnings,
            overNumber: nextOpenOver,
            bucket,
          }),
        },
        token
      );
      onPredictionCreated(res.prediction);
      setFeedback({
        type: 'ok',
        text: `Locked ${res.prediction.bucket} runs for Innings ${res.prediction.innings}, Over ${res.prediction.overNumber}. Settled automatically when the over ends.`,
      });
    } catch (err) {
      const status = (err as { status?: number }).status;
      setFeedback({
        type: status === 409 ? 'locked' : 'err',
        text: (err as Error).message || 'Could not submit prediction.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleShareMoment = async (moment: MomentRecord) => {
    const shareText = `${moment.headline} (${moment.scoreLabel} at ${moment.oversDisplay}) — ${moment.summary} via KRIKBUZZ LIVE`;
    try {
      await navigator.clipboard.writeText(shareText);
    } catch {
      // Clipboard may be blocked in sandboxed iframe
    }
    setCopiedId(moment.id);
    setTimeout(() => setCopiedId(null), 2000);
    try {
      const res = await apiRequest<{ moment: MomentRecord }>(
        `/api/matches/${match.id}/moments/${moment.id}/share`,
        { method: 'POST' }
      );
      onMomentShared(res.moment);
    } catch {
      // non-fatal
    }
  };

  return (
    <section className="space-y-8" aria-label="Prediction Centre and Leaderboard">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Prediction Centre */}
        <div className="lg:col-span-6 bg-[#FFFFFF] border border-[#DDD6C7] p-6 space-y-5">
          <div className="pb-4 border-b border-[#DDD6C7] space-y-3">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs text-[#526056]">
                  Innings {match.currentInnings} · Server-enforced atomic lock at over start
                </p>
                <h2 className="text-2xl font-semibold text-[#16241B] mt-1">
                  Predict Over {nextOpenOver}
                </h2>
              </div>
              <div className="text-right shrink-0">
                <p className="text-[11px] text-[#526056] flex items-center justify-end gap-1">
                  <Timer className="w-3.5 h-3.5 text-[#A9843B]" />
                  {match.currentOverStarted ? 'Closes next over in' : 'Pre-over window'}
                </p>
                <p className="font-mono-tabular text-sm font-semibold text-[#1B4332]">
                  {match.currentOverStarted
                    ? `${ballsRemaining} ${ballsRemaining === 1 ? 'ball' : 'balls'}`
                    : 'Open now'}
                </p>
              </div>
            </div>

            {/* Live Over Countdown Progress Bar */}
            <div className="space-y-1.5">
              <div className="h-1.5 w-full bg-[#EFECE2] overflow-hidden">
                <div
                  className="h-full bg-[#1B4332] transition-all duration-500 ease-out"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-[11px] font-mono-tabular text-[#526056]">
                <span>
                  {match.currentOverStarted
                    ? `Over ${match.currentOverNumber} locked (${ballsCompletedInOver}/6 legal)`
                    : `Over ${match.currentOverNumber} awaiting first delivery`}
                </span>
                <span>10 exact · 3 adjacent · 0 miss</span>
              </div>
            </div>
          </div>

          {/* Active Locked Over Status */}
          {match.currentOverStarted && (
            <div className="flex items-center justify-between gap-3 px-4 py-3 bg-[#F7F4EC] border border-[#DDD6C7] text-xs">
              <span className="flex items-center gap-2 font-medium text-[#16241B]">
                <Lock className="w-3.5 h-3.5 text-[#9E2A2B]" />
                Over {match.currentOverNumber} is locked &amp; live
              </span>
              <span className="font-mono-tabular text-[#526056]">
                {lockedCallForCurrent
                  ? `Your call: ${lockedCallForCurrent.bucket} runs`
                  : 'No entry placed'}
              </span>
            </div>
          )}

          {/* Member Summary Strip */}
          {user && (
            <div className="grid grid-cols-4 divide-x divide-[#EFECE2] bg-[#F7F4EC] border border-[#DDD6C7] py-3 text-center">
              <div>
                <p className="text-[11px] text-[#526056]">Points</p>
                <p className="font-mono-tabular text-lg font-semibold text-[#1B4332]">
                  {myStats?.totalPoints ?? 0}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[#526056]">Streak</p>
                <p className="font-mono-tabular text-lg font-semibold text-[#A9843B] flex items-center justify-center gap-1">
                  {(myStats?.currentStreak ?? 0) > 0 && <Flame className="w-3.5 h-3.5" />}
                  {myStats?.currentStreak ?? 0}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[#526056]">Best</p>
                <p className="font-mono-tabular text-lg font-semibold text-[#16241B]">
                  {myStats?.bestStreak ?? 0}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[#526056]">Accuracy</p>
                <p className="font-mono-tabular text-lg font-semibold text-[#16241B]">
                  {myStats?.accuracyPct ?? 0}%
                </p>
              </div>
            </div>
          )}

          {/* 3-Bucket Selection Form */}
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {BUCKET_OPTIONS.map((opt) => {
                const selected = bucket === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setBucket(opt.value)}
                    disabled={Boolean(existingCallForNext)}
                    className={`p-3.5 text-left border transition-all duration-200 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
                      selected
                        ? 'border-[#1B4332] bg-[#1B4332] text-[#F7F4EC]'
                        : 'border-[#DDD6C7] bg-[#F7F4EC] text-[#16241B] hover:bg-[#EFECE2]'
                    }`}
                  >
                    <span className="block font-mono-tabular text-base font-semibold">
                      {opt.label}
                    </span>
                    <span
                      className={`block text-[11px] mt-1 leading-snug ${
                        selected ? 'text-[#DFD8C8]' : 'text-[#526056]'
                      }`}
                    >
                      {opt.sub}
                    </span>
                    <span
                      className={`block text-[10px] mt-2 font-mono-tabular ${
                        selected ? 'text-[#E7D49A]' : 'text-[#A9843B]'
                      }`}
                    >
                      {opt.adjacent}
                    </span>
                  </button>
                );
              })}
            </div>

            {feedback && (
              <p
                role="status"
                className={`text-xs px-3 py-2.5 font-medium transition-opacity duration-300 ${
                  feedback.type === 'ok'
                    ? 'bg-[#1B4332]/10 text-[#1B4332]'
                    : feedback.type === 'locked'
                      ? 'bg-[#A9843B]/15 text-[#7A5D1E]'
                      : 'bg-[#9E2A2B]/10 text-[#9E2A2B]'
                }`}
              >
                {feedback.text}
              </p>
            )}

            {user ? (
              <button
                type="submit"
                disabled={submitting || Boolean(existingCallForNext)}
                className="w-full h-11 bg-[#1B4332] hover:bg-[#0F291E] disabled:opacity-55 text-[#F7F4EC] text-xs font-medium transition-colors cursor-pointer"
              >
                {existingCallForNext
                  ? `Locked: ${existingCallForNext.bucket} runs for Over ${nextOpenOver}`
                  : submitting
                    ? 'Validating with server...'
                    : `Lock ${bucket} runs for Over ${nextOpenOver}`}
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenAuth}
                className="w-full h-11 border border-[#1B4332] text-[#1B4332] hover:bg-[#1B4332] hover:text-[#F7F4EC] text-xs font-medium transition-colors cursor-pointer"
              >
                Sign in to submit predictions
              </button>
            )}
          </form>

          {/* Latest Result Highlight */}
          {latestSettled && (
            <div className="p-3.5 bg-[#F7F5EF] border border-[#DCD6C8] flex items-center justify-between gap-3 text-xs">
              <div>
                <p className="text-[11px] text-[#526056]">
                  Latest result · Inn {latestSettled.innings || 1}, Over {latestSettled.overNumber}
                </p>
                <p className="font-medium text-[#16241B] mt-0.5">{latestSettled.resultLabel}</p>
              </div>
              <span
                className={`font-mono-tabular text-sm font-semibold shrink-0 ${
                  latestSettled.pointsAwarded === 10
                    ? 'text-[#1B4332]'
                    : latestSettled.pointsAwarded === 3
                      ? 'text-[#A9843B]'
                      : 'text-[#9E2A2B]'
                }`}
              >
                +{latestSettled.pointsAwarded} pts
              </span>
            </div>
          )}

          {/* Prediction History */}
          {myPredictions.length > 0 && (
            <div className="pt-4 border-t border-[#EFECE2] space-y-2">
              <h3 className="font-sans text-xs font-semibold text-[#526056]">
                Prediction history ({myPredictions.length})
              </h3>
              <ul className="divide-y divide-[#EFECE2] text-xs max-h-56 overflow-y-auto">
                {myPredictions.slice(0, 12).map((p) => (
                  <li key={p.id} className="py-2 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <span className="font-medium text-[#16241B]">
                        Inn {p.innings || 1} · Ov {p.overNumber}
                      </span>
                      <span className="mx-1.5 text-[#526056]">·</span>
                      <span className="font-mono-tabular text-[#16241B]">{p.bucket} runs</span>
                      {p.status === 'scored' && p.actualRuns !== undefined && (
                        <span className="text-[#526056] ml-1.5 font-mono-tabular">
                          (actual {p.actualRuns})
                        </span>
                      )}
                    </div>
                    <span
                      className={`font-mono-tabular font-semibold shrink-0 ${
                        p.status === 'pending'
                          ? 'text-[#526056]'
                          : p.pointsAwarded === 10
                            ? 'text-[#1B4332]'
                            : p.pointsAwarded === 3
                              ? 'text-[#A9843B]'
                              : 'text-[#9E2A2B]'
                      }`}
                    >
                      {p.status === 'pending' ? 'Locked' : `+${p.pointsAwarded} pts`}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* Live Animated Leaderboard */}
        <div className="lg:col-span-6 bg-[#FFFFFF] border border-[#DDD6C7] overflow-hidden">
          <div className="p-6 border-b border-[#DDD6C7] flex items-end justify-between gap-4">
            <div>
              <p className="text-xs text-[#526056]">Live Socket.IO standings · Points, exact hits &amp; streaks</p>
              <h2 className="text-2xl font-semibold text-[#16241B] mt-1">Fan Leaderboard</h2>
            </div>
            <span className="text-[11px] font-mono-tabular text-[#526056]">
              {leaderboard.length} {leaderboard.length === 1 ? 'scorer' : 'scorers'}
            </span>
          </div>

          {leaderboard.length === 0 ? (
            <div className="p-10 text-center text-sm text-[#526056]">
              No settled predictions yet. Lock in the next over to claim top spot.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="border-b border-[#DDD6C7] text-xs text-[#526056] bg-[#F7F4EC]">
                  <tr>
                    <th className="py-3 px-5 font-medium">#</th>
                    <th className="py-3 px-3 font-medium">Member</th>
                    <th className="py-3 px-3 font-medium text-right">Pts</th>
                    <th className="py-3 px-3 font-medium text-right">Exact</th>
                    <th className="py-3 px-3 font-medium text-right">Streak</th>
                    <th className="py-3 px-5 font-medium text-right">Acc.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFECE2]">
                  {leaderboard.map((entry) => {
                    const isFlashing = flashUsers.has(entry.userId);
                    const isMe = entry.userId === user?.id;
                    return (
                      <tr
                        key={entry.userId}
                        className={`transition-colors duration-700 ${
                          isFlashing
                            ? 'bg-[#1B4332]/15'
                            : isMe
                              ? 'bg-[#1B4332]/[0.06]'
                              : 'hover:bg-[#F7F4EC]/70'
                        }`}
                      >
                        <td className="py-3 px-5 font-mono-tabular font-semibold text-[#526056]">
                          {entry.rank}
                        </td>
                        <td className="py-3 px-3 font-medium text-[#16241B]">
                          {entry.userName}
                          {isMe && (
                            <span className="ml-1.5 text-[10px] font-normal text-[#1B4332]">
                              (you)
                            </span>
                          )}
                        </td>
                        <td
                          className={`py-3 px-3 text-right font-mono-tabular font-semibold transition-transform duration-300 ${
                            isFlashing ? 'text-[#0F291E] scale-110' : 'text-[#1B4332]'
                          }`}
                        >
                          {entry.totalPoints}
                        </td>
                        <td className="py-3 px-3 text-right font-mono-tabular text-[#526056]">
                          {entry.exactHits}
                        </td>
                        <td className="py-3 px-3 text-right font-mono-tabular text-[#A9843B]">
                          {entry.currentStreak}
                        </td>
                        <td className="py-3 px-5 text-right font-mono-tabular text-[#526056]">
                          {entry.accuracyPct}%
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Shareable Moments */}
      <div className="space-y-4">
        <div>
          <p className="text-xs text-[#526056]">Captured automatically from wickets &amp; sixes</p>
          <h3 className="text-2xl font-semibold text-[#16241B] mt-0.5">Shareable Moments</h3>
        </div>
        {moments.length === 0 ? (
          <div className="bg-[#FFFFFF] border border-[#DDD6C7] p-8 text-center text-sm text-[#526056]">
            Key wickets and big shots will appear here automatically.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {moments.slice(0, 6).map((m) => (
              <article
                key={m.id}
                className="bg-[#FFFFFF] border border-[#DDD6C7] p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs text-[#526056]">
                    <span
                      className={
                        m.type === 'wicket'
                          ? 'text-[#9E2A2B] font-medium'
                          : 'text-[#1B4332] font-medium'
                      }
                    >
                      {m.type === 'wicket' ? 'Wicket' : m.type === 'six' ? 'Six' : 'Boundary'}
                    </span>
                    <span className="font-mono-tabular">
                      {m.scoreLabel} · {m.oversDisplay}
                    </span>
                  </div>
                  <h4 className="font-serif-editorial text-lg font-semibold text-[#16241B] leading-snug">
                    {m.headline}
                  </h4>
                  <p className="text-xs text-[#526056] leading-relaxed">{m.summary}</p>
                </div>
                <div className="flex items-center justify-between pt-3 border-t border-[#EFECE2]">
                  <span className="text-[11px] font-mono-tabular text-[#526056]">
                    {m.shares} shares
                  </span>
                  <button
                    type="button"
                    onClick={() => handleShareMoment(m)}
                    className="min-h-[34px] px-3 flex items-center gap-1.5 text-xs font-medium border border-[#DDD6C7] text-[#16241B] hover:bg-[#EFECE2] cursor-pointer"
                  >
                    {copiedId === m.id ? (
                      <Check className="w-3.5 h-3.5 text-[#1B4332]" />
                    ) : (
                      <Share2 className="w-3.5 h-3.5" />
                    )}
                    {copiedId === m.id ? 'Copied' : 'Copy card'}
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};
