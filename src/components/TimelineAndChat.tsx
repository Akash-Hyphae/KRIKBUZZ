import React, { useMemo, useState } from 'react';
import { Bookmark, Play, X } from 'lucide-react';
import { ApiError, apiRequest } from '../lib/api.ts';
import type { BallEvent, ChatMessageRecord, SafeUser } from '../types.ts';
import { FanChatPanel } from './FanChatPanel.tsx';

interface TimelineAndChatProps {
  matchId: string;
  balls: BallEvent[];
  messages: ChatMessageRecord[];
  token: string | null;
  user: SafeUser | null;
  onOpenAuth: () => void;
  onMessageAccepted: (msg: ChatMessageRecord) => void;
  pinnedSeqs: number[];
  onTogglePin: (seq: number) => void;
}

export const TimelineAndChat: React.FC<TimelineAndChatProps> = ({
  matchId,
  balls,
  messages,
  token,
  user,
  onOpenAuth,
  onMessageAccepted,
  pinnedSeqs,
  onTogglePin,
}) => {
  const [filter, setFilter] = useState<'all' | 'boundaries' | 'wickets' | 'pinned'>('all');
  const [replayOver, setReplayOver] = useState<{ overNumber: number; balls: BallEvent[]; activeIdx: number } | null>(null);
  const [chatInput, setChatInput] = useState('');
  const [sending, setSending] = useState(false);
  const [chatFeedback, setChatFeedback] = useState<{ type: 'error' | 'warning'; text: string } | null>(null);

  const visibleBalls = useMemo(() => {
    const desc = [...balls].sort((a, b) => b.seq - a.seq);
    if (filter === 'boundaries') return desc.filter((b) => b.runsOffBat === 4 || b.runsOffBat === 6);
    if (filter === 'wickets') return desc.filter((b) => b.isWicket);
    if (filter === 'pinned') return desc.filter((b) => pinnedSeqs.includes(b.seq));
    return desc.slice(0, 48);
  }, [balls, filter, pinnedSeqs]);

  const completedOvers = useMemo(() => {
    const set = new Set<number>();
    balls.forEach((b) => set.add(b.overNumber));
    return Array.from(set).sort((a, b) => b - a).slice(0, 8);
  }, [balls]);

  const openOverReplay = async (overNumber: number) => {
    try {
      const res = await apiRequest<{ overNumber: number; balls: BallEvent[] }>(
        `/api/matches/${matchId}/over/${overNumber}`
      );
      if (res.balls.length > 0) {
        setReplayOver({ overNumber: res.overNumber, balls: res.balls, activeIdx: 0 });
      }
    } catch {
      const local = balls.filter((b) => b.overNumber === overNumber).sort((a, b) => a.seq - b.seq);
      if (local.length > 0) setReplayOver({ overNumber, balls: local, activeIdx: 0 });
    }
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) {
      onOpenAuth();
      return;
    }
    const text = chatInput.trim();
    if (!text) return;

    setSending(true);
    setChatFeedback(null);
    try {
      const res = await apiRequest<{ message: ChatMessageRecord }>(
        `/api/matches/${matchId}/chat`,
        {
          method: 'POST',
          body: JSON.stringify({ text }),
        },
        token
      );
      onMessageAccepted(res.message);
      setChatInput('');
    } catch (err) {
      const apiErr = err as ApiError;
      if (apiErr.status === 429) {
        const secs = apiErr.retryAfterMs ? Math.ceil(apiErr.retryAfterMs / 1000) : 5;
        setChatFeedback({
          type: 'warning',
          text: `Rate limit reached (5 messages / 10s). Try again in ${secs}s.`,
        });
      } else if (apiErr.status === 422) {
        setChatFeedback({
          type: 'error',
          text: `Moderation blocked (HTTP 422): ${apiErr.message}`,
        });
      } else if (apiErr.status === 403) {
        setChatFeedback({
          type: 'error',
          text: apiErr.message || 'You are muted in this match chat.',
        });
      } else {
        setChatFeedback({ type: 'error', text: apiErr.message || 'Could not send message.' });
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Ball-by-ball timeline */}
      <div className="lg:col-span-7 bg-[#FFFFFF] border border-[#DDD6C7]">
        <div className="p-5 border-b border-[#DDD6C7] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold text-[#16241B]">Live Commentary</h2>
            <p className="text-xs text-[#526056] mt-0.5">
              Ordered deliveries persisted before broadcast · Select an over for ball-by-ball replay
            </p>
          </div>
          <div className="flex items-center gap-1 p-0.5 bg-[#EFECE2] shrink-0 overflow-x-auto">
            {(
              [
                ['all', 'All'],
                ['boundaries', '4s & 6s'],
                ['wickets', 'Wickets'],
                ['pinned', `Saved (${pinnedSeqs.length})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  filter === key ? 'bg-[#FFFFFF] text-[#16241B]' : 'text-[#526056] hover:text-[#16241B]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Over Replay Quick Selector */}
        {completedOvers.length > 0 && (
          <div className="px-5 py-3 bg-[#F7F4EC] border-b border-[#DDD6C7] flex items-center gap-2 overflow-x-auto">
            <span className="text-xs text-[#526056] whitespace-nowrap shrink-0">Over replay</span>
            {completedOvers.map((ov) => (
              <button
                key={ov}
                type="button"
                onClick={() => openOverReplay(ov)}
                className="min-h-[32px] px-2.5 flex items-center gap-1 text-xs font-mono-tabular bg-[#FFFFFF] border border-[#DDD6C7] text-[#1B4332] hover:bg-[#EFECE2] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Play className="w-3 h-3" />
                Ov {ov}
              </button>
            ))}
          </div>
        )}

        <div className="divide-y divide-[#EFECE2] max-h-[600px] overflow-y-auto">
          {visibleBalls.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <p className="text-sm font-medium text-[#16241B]">No deliveries match this filter</p>
              <p className="text-xs text-[#526056]">
                {filter === 'pinned'
                  ? 'Bookmark notable deliveries to build your Personal Cricket Companion log.'
                  : 'Waiting for upcoming deliveries in this fixture.'}
              </p>
            </div>
          ) : (
            visibleBalls.map((ball) => {
              const isPinned = pinnedSeqs.includes(ball.seq);
              const badgeText = ball.isWicket
                ? 'W'
                : ball.extraType === 'wide'
                  ? 'WD'
                  : ball.extraType === 'noball'
                    ? 'NB'
                    : ball.extraType === 'legbye'
                      ? 'LB'
                      : ball.extraType === 'bye'
                        ? 'B'
                        : String(ball.runsOffBat);

              const badgeTone = ball.isWicket
                ? 'bg-[#9E2A2B] text-[#FFFFFF]'
                : ball.runsOffBat === 4 || ball.runsOffBat === 6
                  ? 'bg-[#1B4332] text-[#F7F4EC]'
                  : 'bg-[#EFECE2] text-[#16241B]';

              return (
                <article
                  key={ball.seq}
                  className={`px-5 py-4 flex items-start gap-4 hover:bg-[#F7F4EC]/70 transition-colors ${
                    ball.isWicket ? 'bg-[#9E2A2B]/[0.035]' : ''
                  }`}
                >
                  <div className="shrink-0 w-12 text-center">
                    <span className="block font-mono-tabular text-xs font-semibold text-[#16241B]">
                      {ball.oversDisplay}
                    </span>
                    <span
                      className={`mt-1.5 inline-flex items-center justify-center w-8 h-8 font-mono-tabular text-xs font-semibold ${badgeTone}`}
                    >
                      {badgeText}
                    </span>
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#526056]">
                      <span className="font-medium text-[#16241B]">
                        {ball.bowler} to {ball.batter}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular">{ball.speedKph} kph</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular">#{ball.seq}</span>
                      {ball.commentarySource === 'gemini' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-[#1B4332]">AI phrased</span>
                        </>
                      )}
                    </div>
                    <p className="text-sm text-[#16241B] leading-relaxed mt-1">{ball.commentary}</p>
                    <p className="text-[11px] text-[#526056] font-mono-tabular mt-1">
                      Score {ball.scoreAfter.runs}/{ball.scoreAfter.wickets} · {ball.length} length · {ball.line.replace('_', ' ')} line
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => onTogglePin(ball.seq)}
                    aria-label={isPinned ? 'Remove saved delivery' : 'Save delivery to companion'}
                    className={`min-h-[36px] min-w-[36px] flex items-center justify-center transition-colors cursor-pointer ${
                      isPinned ? 'text-[#A9843B]' : 'text-[#526056]/55 hover:text-[#1B4332]'
                    }`}
                  >
                    <Bookmark className="w-4 h-4" fill={isPinned ? 'currentColor' : 'none'} />
                  </button>
                </article>
              );
            })
          )}
        </div>
      </div>

      {/* Moderated Fan Chat */}
      <FanChatPanel
        matchId={matchId}
        messages={messages}
        token={token}
        user={user}
        onOpenAuth={onOpenAuth}
        onMessageAccepted={onMessageAccepted}
        chatInput={chatInput}
        setChatInput={setChatInput}
        sending={sending}
        chatFeedback={chatFeedback}
        setChatFeedback={setChatFeedback}
        handleSendChat={handleSendChat}
      />

      {/* Over Replay Dialog */}
      {replayOver && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F291E]/60 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Replay of Over ${replayOver.overNumber}`}
        >
          <div className="w-full max-w-xl bg-[#FFFFFF] border border-[#DDD6C7] overflow-hidden shadow-xl">
            <div className="relative h-32 bg-[#0F291E] overflow-hidden">
              <img
                src="/src/assets/images/match_moment_banner_1797940305843.jpg"
                alt="Sunlit cricket crease view"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover opacity-55"
                onError={(e) => {
                  (e.currentTarget as HTMLImageElement).style.display = 'none';
                }}
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#0F291E] to-transparent" />
              <div className="absolute bottom-4 left-5 right-5 flex items-end justify-between text-[#FFFFFF]">
                <div>
                  <p className="text-xs text-[#DFD8C8]">Over Replay · Actual match record</p>
                  <h3 className="text-2xl font-semibold">Over {replayOver.overNumber}</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setReplayOver(null)}
                  aria-label="Close over replay"
                  className="min-h-[36px] min-w-[36px] flex items-center justify-center text-[#F7F4EC] hover:bg-[#FFFFFF]/15 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="p-6 space-y-5">
              <div className="flex items-center gap-2 flex-wrap">
                {replayOver.balls.map((b, idx) => (
                  <button
                    key={b.seq}
                    type="button"
                    onClick={() => setReplayOver({ ...replayOver, activeIdx: idx })}
                    className={`min-h-[40px] px-3 font-mono-tabular text-xs font-semibold border transition-colors cursor-pointer ${
                      idx === replayOver.activeIdx
                        ? 'bg-[#1B4332] text-[#F7F4EC] border-[#1B4332]'
                        : b.isWicket
                          ? 'bg-[#9E2A2B]/10 text-[#9E2A2B] border-[#9E2A2B]/40'
                          : 'bg-[#F7F4EC] text-[#16241B] border-[#DDD6C7]'
                    }`}
                  >
                    {b.oversDisplay} · {b.isWicket ? 'W' : b.totalRuns}
                  </button>
                ))}
              </div>

              {(() => {
                const active = replayOver.balls[replayOver.activeIdx];
                return (
                  <div className="p-4 bg-[#F7F4EC] border border-[#DDD6C7] space-y-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#526056]">
                      <span className="font-semibold text-[#16241B]">
                        {active.bowler} to {active.batter}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular">{active.speedKph} kph</span>
                      <span aria-hidden="true">·</span>
                      <span>{active.length} / {active.line.replace('_', ' ')}</span>
                    </div>
                    <p className="text-sm text-[#16241B] leading-relaxed">{active.commentary}</p>
                    <p className="text-xs font-mono-tabular text-[#526056]">
                      Score after ball: {active.scoreAfter.runs}/{active.scoreAfter.wickets} ({active.scoreAfter.overs})
                    </p>
                  </div>
                );
              })()}

              <div className="flex items-center justify-between">
                <button
                  type="button"
                  disabled={replayOver.activeIdx === 0}
                  onClick={() => setReplayOver({ ...replayOver, activeIdx: replayOver.activeIdx - 1 })}
                  className="px-4 py-2 text-xs font-medium border border-[#DDD6C7] disabled:opacity-40 cursor-pointer"
                >
                  Previous ball
                </button>
                <button
                  type="button"
                  disabled={replayOver.activeIdx >= replayOver.balls.length - 1}
                  onClick={() => setReplayOver({ ...replayOver, activeIdx: replayOver.activeIdx + 1 })}
                  className="px-4 py-2 text-xs font-medium bg-[#1B4332] text-[#F7F4EC] disabled:opacity-40 cursor-pointer"
                >
                  Next ball
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
