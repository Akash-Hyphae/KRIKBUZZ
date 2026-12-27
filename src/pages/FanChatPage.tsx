import React, { useMemo, useState } from 'react';
import { Flag, Send, ShieldBan, Volume2, VolumeX } from 'lucide-react';
import { ApiError, apiRequest } from '../lib/api.ts';
import { useOnlineStatus } from '../hooks/usePWA.ts';
import { useMatchStore } from '../store/useMatchStore.ts';
import { EmptyState } from '../components/ui/StateViews.tsx';
import type { ChatMessageRecord, ChatMuteRecord } from '../types.ts';

const REPORT_REASONS: Array<{ value: 'abuse' | 'spam' | 'harassment' | 'off_topic'; label: string }> = [
  { value: 'abuse', label: 'Abuse' },
  { value: 'harassment', label: 'Harassment' },
  { value: 'spam', label: 'Spam' },
  { value: 'off_topic', label: 'Off-topic' },
];

export const FanChatPage: React.FC = () => {
  const isOnline = useOnlineStatus();
  const {
    selectedMatchId,
    messages,
    mutes,
    authToken,
    user,
    openAuth,
    applyChatMessage,
    addOrUpdateMute,
    removeMute,
  } = useMatchStore();

  const [chatInput, setChatInput] = useState('');
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'warning' | 'ok'; text: string } | null>(null);
  const [reportingMsgId, setReportingMsgId] = useState<string | null>(null);
  const [reportedIds, setReportedIds] = useState<Set<string>>(new Set());

  const mutedIds = useMemo(() => new Set(mutes.map((m) => m.mutedUserId)), [mutes]);
  const visibleMessages = useMemo(
    () => messages.filter((m) => !mutedIds.has(m.userId)),
    [messages, mutedIds]
  );

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline) {
      setFeedback({ type: 'warning', text: 'You are offline. Chat resumes when reconnected.' });
      return;
    }
    if (!authToken) {
      openAuth('login');
      return;
    }
    const text = chatInput.trim();
    if (!text) return;
    setSending(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ message: ChatMessageRecord }>(
        `/api/matches/${selectedMatchId}/chat`,
        { method: 'POST', body: JSON.stringify({ text }) },
        authToken
      );
      applyChatMessage(res.message);
      setChatInput('');
    } catch (err) {
      const apiErr = err as ApiError;
      if (apiErr.status === 422) {
        setFeedback({ type: 'error', text: `Blocked by moderation: ${apiErr.message}` });
      } else if (apiErr.status === 429) {
        const secs = apiErr.retryAfterMs ? Math.ceil(apiErr.retryAfterMs / 1000) : 5;
        setFeedback({
          type: 'warning',
          text: `Rate limit reached (5 messages / 10s). Try again in ${secs}s.`,
        });
      } else {
        setFeedback({ type: 'error', text: apiErr.message || 'Unable to send message.' });
      }
    } finally {
      setSending(false);
    }
  };

  const handleReport = async (
    msg: ChatMessageRecord,
    reason: 'abuse' | 'spam' | 'harassment' | 'off_topic'
  ) => {
    if (!authToken) {
      openAuth('login');
      return;
    }
    try {
      await apiRequest(
        `/api/matches/${selectedMatchId}/chat/${msg.id}/report`,
        { method: 'POST', body: JSON.stringify({ reason }) },
        authToken
      );
      setReportedIds((prev) => new Set(prev).add(msg.id));
      setReportingMsgId(null);
      setFeedback({ type: 'ok', text: `Reported ${msg.userName}'s message for moderator review.` });
    } catch (err) {
      setReportingMsgId(null);
      setFeedback({ type: 'warning', text: (err as Error).message });
    }
  };

  const handleMuteToggle = async (
    targetUserId: string,
    targetUserName: string,
    scope: 'personal' | 'admin' = 'personal'
  ) => {
    if (!authToken) {
      openAuth('login');
      return;
    }
    const alreadyMuted = scope === 'personal' && mutedIds.has(targetUserId);
    try {
      if (alreadyMuted) {
        await apiRequest(
          `/api/matches/${selectedMatchId}/chat/mute/${targetUserId}?scope=personal`,
          { method: 'DELETE' },
          authToken
        );
        removeMute(targetUserId);
        setFeedback({ type: 'ok', text: `Unmuted ${targetUserName}.` });
      } else {
        const res = await apiRequest<{ mute: ChatMuteRecord }>(
          `/api/matches/${selectedMatchId}/chat/mute`,
          {
            method: 'POST',
            body: JSON.stringify({
              targetUserId,
              targetUserName,
              scope,
              durationMinutes: scope === 'admin' ? 30 : undefined,
              reason: scope === 'admin' ? 'Muted by moderator' : undefined,
            }),
          },
          authToken
        );
        if (scope === 'personal') {
          addOrUpdateMute(res.mute);
          setFeedback({ type: 'ok', text: `Muted ${targetUserName} from your chat feed.` });
        } else {
          setFeedback({ type: 'ok', text: `Globally muted ${targetUserName} for 30 minutes.` });
        }
      }
    } catch (err) {
      setFeedback({ type: 'error', text: (err as Error).message });
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Main Chat Room */}
      <section className="lg:col-span-8 bg-[#FFFFFF] border border-[#DCD6C8] flex flex-col min-h-[600px]">
        <div className="p-6 border-b border-[#DCD6C8]">
          <p className="text-xs text-[#56635B]">
            Real-time moderated discussion · 5 messages per 10 seconds · HTTP 422 abuse filter
          </p>
          <h1 className="text-3xl font-semibold text-[#16211C] mt-0.5">Pavilion Fan Chat</h1>
        </div>

        <div className="flex-1 p-6 space-y-4 max-h-[520px] overflow-y-auto bg-[#F7F5EF]/45">
          {visibleMessages.length === 0 ? (
            <EmptyState
              title="Quiet in the pavilion"
              description={
                messages.length > 0
                  ? 'All visible messages are from muted members.'
                  : 'Be the first to share a note on the current session.'
              }
            />
          ) : (
            visibleMessages.map((msg) => {
              const isOwn = user?.id === msg.userId;
              const isReported = reportedIds.has(msg.id);
              const showPicker = reportingMsgId === msg.id;

              return (
                <article
                  key={msg.id}
                  className="bg-[#FFFFFF] border border-[#DCD6C8] p-4 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      <span className="font-semibold text-[#16211C]">{msg.userName}</span>
                      {msg.userRole === 'admin' && (
                        <span className="text-[#B18A50] font-medium">Admin</span>
                      )}
                      {msg.overLabel && (
                        <>
                          <span aria-hidden="true" className="text-[#DCD6C8]">·</span>
                          <span className="font-mono-tabular text-[#56635B]">Ov {msg.overLabel}</span>
                        </>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="font-mono-tabular text-[11px] text-[#56635B]">
                        {new Date(msg.createdAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                      {user && !isOwn && (
                        <>
                          <button
                            type="button"
                            disabled={isReported}
                            onClick={() => setReportingMsgId(showPicker ? null : msg.id)}
                            aria-label="Report message"
                            className={`p-1 cursor-pointer disabled:opacity-45 ${
                              isReported ? 'text-[#B18A50]' : 'text-[#56635B] hover:text-[#A52B32]'
                            }`}
                          >
                            <Flag className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMuteToggle(msg.userId, msg.userName, 'personal')}
                            aria-label={`Mute ${msg.userName}`}
                            className="p-1 text-[#56635B] hover:text-[#16211C] cursor-pointer"
                          >
                            <VolumeX className="w-3.5 h-3.5" />
                          </button>
                          {user.role === 'admin' && msg.userRole !== 'admin' && (
                            <button
                              type="button"
                              onClick={() => handleMuteToggle(msg.userId, msg.userName, 'admin')}
                              title="Admin mute (30 min)"
                              className="p-1 text-[#A52B32] hover:opacity-75 cursor-pointer"
                            >
                              <ShieldBan className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>

                  <p className="text-sm text-[#16211C] leading-relaxed">{msg.text}</p>

                  {showPicker && (
                    <div className="pt-2 border-t border-[#EEEAE0] flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] text-[#56635B]">Report reason:</span>
                      {REPORT_REASONS.map((r) => (
                        <button
                          key={r.value}
                          type="button"
                          onClick={() => handleReport(msg, r.value)}
                          className="px-2.5 py-1 text-[11px] font-medium border border-[#DCD6C8] bg-[#F7F5EF] hover:border-[#A52B32] hover:text-[#A52B32] cursor-pointer"
                        >
                          {r.label}
                        </button>
                      ))}
                    </div>
                  )}
                </article>
              );
            })
          )}
        </div>

        <div className="p-5 border-t border-[#DCD6C8] bg-[#FFFFFF] space-y-3">
          {feedback && (
            <p
              role="alert"
              className={`text-xs font-medium px-3.5 py-2.5 ${
                feedback.type === 'ok'
                  ? 'bg-[#173F32]/10 text-[#173F32]'
                  : feedback.type === 'warning'
                    ? 'bg-[#B18A50]/15 text-[#7A5D1E]'
                    : 'bg-[#A52B32]/10 text-[#A52B32]'
              }`}
            >
              {feedback.text}
            </p>
          )}

          {user ? (
            <form onSubmit={handleSend} className="flex items-center gap-2">
              <input
                type="text"
                value={chatInput}
                disabled={!isOnline}
                onChange={(e) => setChatInput(e.target.value)}
                maxLength={400}
                placeholder={
                  isOnline ? 'Share a thoughtful note on the match...' : 'Offline — chat disabled'
                }
                aria-label="Chat message"
                className="flex-1 h-11 px-3.5 bg-[#F7F5EF] border border-[#DCD6C8] text-sm text-[#16211C] focus:outline-none focus:border-[#173F32] disabled:opacity-60"
              />
              <button
                type="submit"
                disabled={!isOnline || sending || !chatInput.trim()}
                className="h-11 px-5 bg-[#173F32] hover:bg-[#102D25] disabled:opacity-50 disabled:cursor-not-allowed text-[#F7F5EF] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                {sending ? 'Sending...' : 'Send'}
              </button>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => openAuth('login')}
              className="w-full h-11 border border-[#173F32] text-[#173F32] hover:bg-[#173F32] hover:text-[#F7F5EF] text-sm font-medium transition-colors cursor-pointer"
            >
              Sign in to join Pavilion Chat
            </button>
          )}
        </div>
      </section>

      {/* Side Guidelines & Active Mutes */}
      <aside className="lg:col-span-4 space-y-6">
        <section className="bg-[#FFFFFF] border border-[#DCD6C8] p-6 space-y-3">
          <h2 className="text-lg font-semibold text-[#16211C]">Pavilion Standards</h2>
          <ul className="text-xs text-[#56635B] space-y-2 leading-relaxed">
            <li>• Spirited cricket banter and tactical debate are welcome.</li>
            <li>• Abuse, harassment, spam, and scams are blocked automatically (HTTP 422).</li>
            <li>• Rate limit: up to 5 accepted messages per 10 seconds per member.</li>
            <li>• Use the flag or mute icons on any message to manage your feed.</li>
          </ul>
        </section>

        <section className="bg-[#FFFFFF] border border-[#DCD6C8] p-6 space-y-3">
          <h2 className="text-lg font-semibold text-[#16211C]">Muted Members ({mutes.length})</h2>
          {mutes.length === 0 ? (
            <p className="text-xs text-[#56635B]">You have not muted any members in this match.</p>
          ) : (
            <ul className="divide-y divide-[#EEEAE0] text-xs">
              {mutes.map((m) => (
                <li key={m.id} className="py-2.5 flex items-center justify-between gap-2">
                  <span className="font-medium text-[#16211C]">{m.mutedUserName}</span>
                  <button
                    type="button"
                    onClick={() => handleMuteToggle(m.mutedUserId, m.mutedUserName, 'personal')}
                    className="inline-flex items-center gap-1 text-[#173F32] hover:underline cursor-pointer"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    Unmute
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </aside>
    </div>
  );
};
