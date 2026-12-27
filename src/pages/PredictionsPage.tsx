import React, { useMemo, useState } from 'react';
import { Check, Flame, Lock, Share2, Timer } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { useOnlineStatus } from '../hooks/usePWA.ts';
import { useMatchStore } from '../store/useMatchStore.ts';
import { EmptyState } from '../components/ui/StateViews.tsx';
import type { MomentRecord, PredictionBucket, PredictionRecord } from '../types.ts';

const BUCKETS: Array<{ value: PredictionBucket; label: string; desc: string; adj: string }> = [
  {
    value: '0-5',
    label: '0 – 5 runs',
    desc: 'Disciplined spell and dot-ball pressure',
    adj: 'Adjacent 6–10 earns 3 pts',
  },
  {
    value: '6-10',
    label: '6 – 10 runs',
    desc: 'Steady strike rotation or a single boundary',
    adj: 'Adjacent 0–5 or 11+ earn 3 pts',
  },
  {
    value: '11+',
    label: '11+ runs',
    desc: 'Attacking over with multiple boundaries',
    adj: 'Adjacent 6–10 earns 3 pts',
  },
];

export const PredictionsPage: React.FC = () => {
  const isOnline = useOnlineStatus();
  const {
    snapshot,
    authToken,
    user,
    openAuth,
    myPredictions,
    myStats,
    addPrediction,
    applyMomentUpdated,
    setDemoTab,
    isOfflineCached,
  } = useMatchStore();
  const offlineMode = !isOnline || isOfflineCached;

  const [bucket, setBucket] = useState<PredictionBucket>('6-10');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err' | 'locked'; text: string } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  if (!snapshot) {
    return (
      <EmptyState
        title="Predictions unavailable"
        description="Over predictions open once the match feed connects."
      />
    );
  }

  const { match, moments } = snapshot;
  const nextOpenOver = match.currentOverStarted
    ? match.currentOverNumber + 1
    : match.currentOverNumber;
  const ballsDone = match.totalLegalBallsCurrent % 6;
  const ballsLeft = match.currentOverStarted ? Math.max(0, 6 - ballsDone) : 6;
  const progressPct = match.currentOverStarted ? Math.round((ballsDone / 6) * 100) : 0;

  const existingCallForNext = useMemo(
    () =>
      myPredictions.find(
        (p) => (p.innings || 1) === match.currentInnings && p.overNumber === nextOpenOver
      ),
    [myPredictions, match.currentInnings, nextOpenOver]
  );

  const lockedCallCurrent = useMemo(
    () =>
      myPredictions.find(
        (p) =>
          (p.innings || 1) === match.currentInnings &&
          p.overNumber === match.currentOverNumber &&
          match.currentOverStarted
      ),
    [myPredictions, match.currentInnings, match.currentOverNumber, match.currentOverStarted]
  );

  const latestSettled = myPredictions.find((p) => p.status === 'scored') || null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (offlineMode) {
      setFeedback({
        type: 'err',
        text: 'Predictions are disabled while offline and will not be submitted automatically on reconnect.',
      });
      return;
    }
    if (!authToken) {
      openAuth('login');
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
            over: nextOpenOver,
            bucket,
          }),
        },
        authToken
      );
      addPrediction(res.prediction);
      setFeedback({
        type: 'ok',
        text: `Locked ${res.prediction.bucket} runs for Innings ${res.prediction.innings}, Over ${res.prediction.overNumber}. Scored automatically at over end.`,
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
      // Clipboard may be restricted in iframe
    }
    setCopiedId(moment.id);
    window.setTimeout(() => setCopiedId(null), 2000);
    try {
      const res = await apiRequest<{ moment: MomentRecord }>(
        `/api/matches/${match.id}/moments/${moment.id}/share`,
        { method: 'POST' }
      );
      applyMomentUpdated(res.moment);
    } catch {
      // non-fatal
    }
  };

  return (
    <div className="space-y-8">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Main Prediction Card */}
        <section className="lg:col-span-7 bg-[#FFFFFF] border border-[#DCD6C8] p-6 sm:p-8 space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-[#DCD6C8]">
            <div>
              <p className="text-xs text-[#56635B]">
                Innings {match.currentInnings} · Atomic server lock at over start
              </p>
              <h1 className="text-3xl font-semibold text-[#16211C] mt-1">
                Predict Over {nextOpenOver}
              </h1>
            </div>
            <div className="text-right">
              <p className="text-xs text-[#56635B] inline-flex items-center gap-1">
                <Timer className="w-3.5 h-3.5 text-[#B18A50]" />
                {match.currentOverStarted ? 'Next over locks in' : 'Pre-over window'}
              </p>
              <p className="font-mono-tabular text-base font-semibold text-[#173F32]">
                {match.currentOverStarted ? `${ballsLeft} ${ballsLeft === 1 ? 'ball' : 'balls'}` : 'Open now'}
              </p>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="h-2 w-full bg-[#EEEAE0] overflow-hidden">
              <div
                style={{ width: `${progressPct}%` }}
                className="h-full bg-[#173F32] transition-all duration-500"
              />
            </div>
            <div className="flex items-center justify-between text-[11px] font-mono-tabular text-[#56635B]">
              <span>
                {match.currentOverStarted
                  ? `Over ${match.currentOverNumber} locked (${ballsDone}/6 legal balls)`
                  : `Over ${match.currentOverNumber} awaiting first ball`}
              </span>
              <span>10 exact · 3 adjacent · 0 miss</span>
            </div>
          </div>

          {match.currentOverStarted && (
            <div className="flex items-center justify-between gap-3 px-4 py-3 bg-[#F7F5EF] border border-[#DCD6C8] text-xs">
              <span className="inline-flex items-center gap-2 font-medium text-[#16211C]">
                <Lock className="w-3.5 h-3.5 text-[#A52B32]" />
                Over {match.currentOverNumber} is locked &amp; underway
              </span>
              <span className="font-mono-tabular text-[#56635B]">
                {lockedCallCurrent ? `Your call: ${lockedCallCurrent.bucket} runs` : 'No call submitted'}
              </span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-5">
            {offlineMode && (
              <p
                role="status"
                className="text-xs font-medium text-[#5D441B] bg-[#B18A50]/20 border border-[#B18A50]/50 px-4 py-3"
              >
                Predictions are disabled while offline. Stale calls are never auto-submitted when you reconnect.
              </p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {BUCKETS.map((opt) => {
                const selected = bucket === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={offlineMode || Boolean(existingCallForNext)}
                    onClick={() => setBucket(opt.value)}
                    className={`p-4 text-left border transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
                      selected
                        ? 'bg-[#173F32] border-[#173F32] text-[#F7F5EF]'
                        : 'bg-[#F7F5EF] border-[#DCD6C8] text-[#16211C] hover:bg-[#EEEAE0]'
                    }`}
                  >
                    <span className="block font-mono-tabular text-lg font-semibold">{opt.label}</span>
                    <span
                      className={`block text-xs mt-1.5 leading-snug ${
                        selected ? 'text-[#DFD8C8]' : 'text-[#56635B]'
                      }`}
                    >
                      {opt.desc}
                    </span>
                    <span
                      className={`block text-[11px] mt-2 font-mono-tabular ${
                        selected ? 'text-[#E7D49A]' : 'text-[#B18A50]'
                      }`}
                    >
                      {opt.adj}
                    </span>
                  </button>
                );
              })}
            </div>

            {feedback && (
              <p
                role="status"
                className={`text-xs font-medium px-4 py-3 ${
                  feedback.type === 'ok'
                    ? 'bg-[#173F32]/10 text-[#173F32]'
                    : feedback.type === 'locked'
                      ? 'bg-[#B18A50]/15 text-[#7A5D1E]'
                      : 'bg-[#A52B32]/10 text-[#A52B32]'
                }`}
              >
                {feedback.text}
              </p>
            )}

            {user ? (
              <button
                type="submit"
                disabled={offlineMode || submitting || Boolean(existingCallForNext)}
                className="w-full h-11 bg-[#173F32] hover:bg-[#102D25] disabled:opacity-55 disabled:cursor-not-allowed text-[#F7F5EF] text-sm font-medium transition-colors cursor-pointer"
              >
                {offlineMode
                  ? 'Offline — predictions disabled'
                  : existingCallForNext
                    ? `Locked: ${existingCallForNext.bucket} runs for Over ${nextOpenOver}`
                    : submitting
                      ? 'Validating with server...'
                      : `Lock ${bucket} runs for Over ${nextOpenOver}`}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => openAuth('login')}
                className="w-full h-11 border border-[#173F32] text-[#173F32] hover:bg-[#173F32] hover:text-[#F7F5EF] text-sm font-medium transition-colors cursor-pointer"
              >
                Sign in to submit predictions
              </button>
            )}
          </form>
        </section>

        {/* Side Summary & Recent History */}
        <section className="lg:col-span-5 bg-[#FFFFFF] border border-[#DCD6C8] p-6 space-y-5">
          <div className="flex items-baseline justify-between border-b border-[#DCD6C8] pb-3">
            <h2 className="text-xl font-semibold text-[#16211C]">Your Standing</h2>
            <button
              type="button"
              onClick={() => setDemoTab('leaderboard')}
              className="text-xs font-medium text-[#173F32] hover:underline cursor-pointer"
            >
              Full leaderboard →
            </button>
          </div>

          <div className="grid grid-cols-2 gap-4 text-sm">
            <div className="p-3.5 bg-[#F7F5EF] border border-[#DCD6C8]">
              <p className="text-[11px] text-[#56635B]">Total points</p>
              <p className="font-mono-tabular text-2xl font-semibold text-[#173F32] mt-0.5">
                {myStats?.totalPoints ?? 0}
              </p>
            </div>
            <div className="p-3.5 bg-[#F7F5EF] border border-[#DCD6C8]">
              <p className="text-[11px] text-[#56635B]">Current streak</p>
              <p className="font-mono-tabular text-2xl font-semibold text-[#B18A50] mt-0.5 inline-flex items-center gap-1">
                {(myStats?.currentStreak ?? 0) > 0 && <Flame className="w-4 h-4" />}
                {myStats?.currentStreak ?? 0}
              </p>
            </div>
            <div className="p-3.5 bg-[#F7F5EF] border border-[#DCD6C8]">
              <p className="text-[11px] text-[#56635B]">Best streak</p>
              <p className="font-mono-tabular text-2xl font-semibold text-[#16211C] mt-0.5">
                {myStats?.bestStreak ?? 0}
              </p>
            </div>
            <div className="p-3.5 bg-[#F7F5EF] border border-[#DCD6C8]">
              <p className="text-[11px] text-[#56635B]">Accuracy</p>
              <p className="font-mono-tabular text-2xl font-semibold text-[#16211C] mt-0.5">
                {myStats?.accuracyPct ?? 0}%
              </p>
            </div>
          </div>

          {latestSettled && (
            <div className="p-4 bg-[#F7F5EF] border border-[#DCD6C8] flex items-center justify-between gap-3 text-xs">
              <div>
                <p className="text-[#56635B]">
                  Latest settled · Inn {latestSettled.innings}, Ov {latestSettled.overNumber}
                </p>
                <p className="font-medium text-[#16211C] mt-0.5">{latestSettled.resultLabel}</p>
              </div>
              <span className="font-mono-tabular font-semibold text-[#173F32] shrink-0">
                +{latestSettled.pointsAwarded} pts
              </span>
            </div>
          )}

          <div className="space-y-2 pt-2">
            <h3 className="font-sans text-xs font-semibold text-[#56635B]">
              Recent calls ({myPredictions.length})
            </h3>
            {myPredictions.length === 0 ? (
              <p className="text-xs text-[#56635B] py-4">
                {user
                  ? 'No predictions logged yet. Lock in the upcoming over to get started.'
                  : 'Sign in to track your predictions and streaks.'}
              </p>
            ) : (
              <ul className="divide-y divide-[#EEEAE0] text-xs max-h-60 overflow-y-auto">
                {myPredictions.slice(0, 12).map((p) => (
                  <li key={p.id} className="py-2.5 flex items-center justify-between gap-2">
                    <div>
                      <span className="font-medium text-[#16211C]">
                        Inn {p.innings} · Ov {p.overNumber}
                      </span>
                      <span className="mx-1.5 text-[#56635B]">·</span>
                      <span className="font-mono-tabular">{p.bucket} runs</span>
                      {p.status === 'scored' && p.actualRuns !== undefined && (
                        <span className="ml-1.5 text-[#56635B] font-mono-tabular">
                          (actual {p.actualRuns})
                        </span>
                      )}
                    </div>
                    <span
                      className={`font-mono-tabular font-semibold ${
                        p.status === 'pending'
                          ? 'text-[#56635B]'
                          : p.pointsAwarded === 10
                            ? 'text-[#173F32]'
                            : p.pointsAwarded === 3
                              ? 'text-[#B18A50]'
                              : 'text-[#A52B32]'
                      }`}
                    >
                      {p.status === 'pending' ? 'Locked' : `+${p.pointsAwarded}`}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>

      {/* Shareable Moments */}
      <section className="space-y-4">
        <div className="border-b border-[#DCD6C8] pb-3">
          <h2 className="text-2xl font-semibold text-[#16211C]">Shareable Match Moments</h2>
          <p className="text-xs text-[#56635B] mt-0.5">
            Automatically captured from wickets, sixes, and decisive passages of play
          </p>
        </div>

        {moments.length === 0 ? (
          <EmptyState
            title="No moments captured yet"
            description="Key wickets and sixes will appear here automatically as deliveries arrive."
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {moments.slice(0, 6).map((m) => (
              <article
                key={m.id}
                className="bg-[#FFFFFF] border border-[#DCD6C8] p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs text-[#56635B]">
                    <span className={m.type === 'wicket' ? 'text-[#A52B32] font-medium' : 'text-[#173F32] font-medium'}>
                      {m.type === 'wicket' ? 'Wicket' : m.type === 'six' ? 'Six' : 'Boundary'}
                    </span>
                    <span className="font-mono-tabular">
                      {m.scoreLabel} · {m.oversDisplay}
                    </span>
                  </div>
                  <h3 className="text-lg font-semibold text-[#16211C] leading-snug">{m.headline}</h3>
                  <p className="text-xs text-[#56635B] leading-relaxed">{m.summary}</p>
                </div>
                <div className="flex items-center justify-between pt-3 border-t border-[#EEEAE0]">
                  <span className="text-[11px] font-mono-tabular text-[#56635B]">
                    {m.shares} shares
                  </span>
                  <button
                    type="button"
                    onClick={() => handleShareMoment(m)}
                    className="h-8 px-3 inline-flex items-center gap-1.5 text-xs font-medium border border-[#DCD6C8] text-[#16211C] hover:bg-[#EEEAE0] cursor-pointer"
                  >
                    {copiedId === m.id ? (
                      <Check className="w-3.5 h-3.5 text-[#173F32]" />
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
      </section>
    </div>
  );
};
