import React, { useEffect, useMemo, useState } from 'react';
import { Flag, Send, ShieldBan, Volume2, VolumeX } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import type { ChatMessageRecord, ChatMuteRecord, SafeUser } from '../types.ts';

interface FanChatPanelProps {
  matchId: string;
  messages: ChatMessageRecord[];
  token: string | null;
  user: SafeUser | null;
  onOpenAuth: () => void;
  onMessageAccepted: (msg: ChatMessageRecord) => void;
  chatInput: string;
  setChatInput: (value: string) => void;
  sending: boolean;
  chatFeedback: { type: 'error' | 'warning'; text: string } | null;
  setChatFeedback: (fb: { type: 'error' | 'warning'; text: string } | null) => void;
  handleSendChat: (e: React.FormEvent) => Promise<void>;
}

const REPORT_REASONS: Array<{ value: 'abuse' | 'spam' | 'harassment' | 'off_topic'; label: string }> = [
  { value: 'abuse', label: 'Abuse' },
  { value: 'harassment', label: 'Harassment' },
  { value: 'spam', label: 'Spam' },
  { value: 'off_topic', label: 'Off-topic' },
];

export const FanChatPanel: React.FC<FanChatPanelProps> = ({
  matchId,
  messages,
  token,
  user,
  onOpenAuth,
  chatInput,
  setChatInput,
  sending,
  chatFeedback,
  setChatFeedback,
  handleSendChat,
}) => {
  const [mutes, setMutes] = useState<ChatMuteRecord[]>([]);
  const [reportingMsgId, setReportingMsgId] = useState<string | null>(null);
  const [reportedIds, setReportedIds] = useState<Set<string>>(new Set());
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!token || !user) {
      setMutes([]);
      return;
    }
    apiRequest<{ mutes: ChatMuteRecord[] }>(
      `/api/matches/${matchId}/chat/mutes`,
      {},
      token
    )
      .then((res) => setMutes(res.mutes || []))
      .catch(() => setMutes([]));
  }, [matchId, token, user]);

  const mutedUserIds = useMemo(() => new Set(mutes.map((m) => m.mutedUserId)), [mutes]);

  const visibleMessages = useMemo(
    () => messages.filter((m) => !mutedUserIds.has(m.userId)),
    [messages, mutedUserIds]
  );

  const flashNotice = (text: string) => {
    setActionNotice(text);
    window.setTimeout(() => setActionNotice((cur) => (cur === text ? null : cur)), 3200);
  };

  const handleReport = async (
    msg: ChatMessageRecord,
    reason: 'abuse' | 'spam' | 'harassment' | 'off_topic'
  ) => {
    if (!token) {
      onOpenAuth();
      return;
    }
    try {
      await apiRequest(
        `/api/matches/${matchId}/chat/${msg.id}/report`,
        {
          method: 'POST',
          body: JSON.stringify({ reason }),
        },
        token
      );
      setReportedIds((prev) => new Set(prev).add(msg.id));
      setReportingMsgId(null);
      flashNotice(`Reported ${msg.userName}'s message for moderator review.`);
    } catch (err) {
      setReportingMsgId(null);
      setChatFeedback({
        type: 'warning',
        text: (err as Error).message || 'Could not report message.',
      });
    }
  };

  const handleMuteToggle = async (targetUserId: string, targetUserName: string, scope: 'personal' | 'admin' = 'personal') => {
    if (!token) {
      onOpenAuth();
      return;
    }
    const alreadyMuted = scope === 'personal' && mutedUserIds.has(targetUserId);
    try {
      if (alreadyMuted) {
        await apiRequest(
          `/api/matches/${matchId}/chat/mute/${targetUserId}?scope=personal`,
          { method: 'DELETE' },
          token
        );
        setMutes((prev) => prev.filter((m) => m.mutedUserId !== targetUserId));
        flashNotice(`Unmuted ${targetUserName}.`);
      } else {
        const res = await apiRequest<{ mute: ChatMuteRecord }>(
          `/api/matches/${matchId}/chat/mute`,
          {
            method: 'POST',
            body: JSON.stringify({
              targetUserId,
              targetUserName,
              scope,
              durationMinutes: scope === 'admin' ? 30 : undefined,
              reason: scope === 'admin' ? 'Muted from match chat by moderator' : undefined,
            }),
          },
          token
        );
        if (scope === 'personal') {
          setMutes((prev) => [...prev.filter((m) => m.mutedUserId !== targetUserId), res.mute]);
          flashNotice(`Muted ${targetUserName} in your view.`);
        } else {
          flashNotice(`Globally muted ${targetUserName} for 30 minutes.`);
        }
      }
    } catch (err) {
      setChatFeedback({
        type: 'error',
        text: (err as Error).message || 'Could not update mute setting.',
      });
    }
  };

  return (
    <div className="lg:col-span-5 bg-[#FFFFFF] border border-[#DDD6C7] flex flex-col">
      <div className="p-5 border-b border-[#DDD6C7]">
        <h2 className="text-xl font-semibold text-[#16241B]">Pavilion Chat</h2>
        <p className="text-xs text-[#526056] mt-0.5">
          AI-moderated room · 5 messages / 10s · Report &amp; mute supported
        </p>
      </div>

      {/* Active personal mute strip */}
      {mutes.length > 0 && (
        <div className="px-4 py-2.5 bg-[#F7F4EC] border-b border-[#DDD6C7] flex flex-wrap items-center gap-2 text-[11px]">
          <span className="text-[#526056] font-medium">Muted:</span>
          {mutes.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => handleMuteToggle(m.mutedUserId, m.mutedUserName, 'personal')}
              className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#FFFFFF] border border-[#DDD6C7] text-[#16241B] hover:bg-[#EFECE2] cursor-pointer"
              title="Unmute user"
            >
              <Volume2 className="w-3 h-3 text-[#1B4332]" />
              {m.mutedUserName}
            </button>
          ))}
        </div>
      )}

      {actionNotice && (
        <div className="px-4 py-2 bg-[#1B4332]/10 text-[#1B4332] text-xs font-medium border-b border-[#DDD6C7]">
          {actionNotice}
        </div>
      )}

      <div className="p-5 space-y-4 max-h-[460px] overflow-y-auto flex-1 bg-[#F7F4EC]/40">
        {visibleMessages.length === 0 ? (
          <p className="text-sm text-[#526056] text-center py-8">
            {messages.length > 0
              ? 'All current messages are from muted members.'
              : 'No messages yet. Share your view of this session.'}
          </p>
        ) : (
          visibleMessages.map((msg) => {
            const isOwn = user?.id === msg.userId;
            const isReported = reportedIds.has(msg.id);
            const showReportPicker = reportingMsgId === msg.id;

            return (
              <div
                key={msg.id}
                className="space-y-1.5 pb-3 border-b border-[#DDD6C7]/70 last:border-b-0"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="font-semibold text-[#16241B] truncate">{msg.userName}</span>
                    {msg.userRole === 'admin' && (
                      <span className="text-[#A9843B] font-medium">Admin</span>
                    )}
                    {msg.overLabel && (
                      <>
                        <span aria-hidden="true" className="text-[#526056]">·</span>
                        <span className="text-[#526056] font-mono-tabular">Ov {msg.overLabel}</span>
                      </>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-[11px] text-[#526056] font-mono-tabular">
                      {new Date(msg.createdAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                    {user && !isOwn && (
                      <>
                        <button
                          type="button"
                          onClick={() => setReportingMsgId(showReportPicker ? null : msg.id)}
                          disabled={isReported}
                          aria-label={isReported ? 'Message reported' : 'Report message'}
                          title={isReported ? 'Reported' : 'Report message'}
                          className={`p-1 transition-colors cursor-pointer disabled:opacity-45 ${
                            isReported
                              ? 'text-[#A9843B]'
                              : 'text-[#526056]/60 hover:text-[#9E2A2B]'
                          }`}
                        >
                          <Flag className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMuteToggle(msg.userId, msg.userName, 'personal')}
                          aria-label={`Mute ${msg.userName}`}
                          title={`Mute ${msg.userName}`}
                          className="p-1 text-[#526056]/60 hover:text-[#16241B] transition-colors cursor-pointer"
                        >
                          <VolumeX className="w-3.5 h-3.5" />
                        </button>
                        {user.role === 'admin' && msg.userRole !== 'admin' && (
                          <button
                            type="button"
                            onClick={() => handleMuteToggle(msg.userId, msg.userName, 'admin')}
                            aria-label={`Admin mute ${msg.userName}`}
                            title="Global mute (30 min)"
                            className="p-1 text-[#9E2A2B]/70 hover:text-[#9E2A2B] transition-colors cursor-pointer"
                          >
                            <ShieldBan className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>

                <p className="text-sm text-[#16241B] leading-snug">{msg.text}</p>

                {showReportPicker && (
                  <div className="pt-1 flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-[#526056]">Reason:</span>
                    {REPORT_REASONS.map((r) => (
                      <button
                        key={r.value}
                        type="button"
                        onClick={() => handleReport(msg, r.value)}
                        className="px-2 py-0.5 text-[11px] font-medium border border-[#DDD6C7] bg-[#FFFFFF] text-[#16241B] hover:border-[#9E2A2B] hover:text-[#9E2A2B] cursor-pointer"
                      >
                        {r.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      <div className="p-4 border-t border-[#DDD6C7] bg-[#FFFFFF]">
        {chatFeedback && (
          <p
            role="alert"
            className={`mb-3 text-xs px-3 py-2 font-medium ${
              chatFeedback.type === 'warning'
                ? 'bg-[#A9843B]/15 text-[#7A5D1E]'
                : 'bg-[#9E2A2B]/10 text-[#9E2A2B]'
            }`}
          >
            {chatFeedback.text}
          </p>
        )}

        {user ? (
          <form onSubmit={handleSendChat} className="flex items-center gap-2">
            <input
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              maxLength={400}
              placeholder="Share a note on the session..."
              aria-label="Chat message"
              className="flex-1 h-11 px-3 bg-[#F7F4EC] border border-[#DDD6C7] text-sm text-[#16241B] focus:outline-none focus:border-[#1B4332]"
            />
            <button
              type="submit"
              disabled={sending || !chatInput.trim()}
              className="h-11 px-4 bg-[#1B4332] hover:bg-[#0F291E] disabled:opacity-50 text-[#F7F4EC] text-xs font-medium flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              Send
            </button>
          </form>
        ) : (
          <button
            type="button"
            onClick={onOpenAuth}
            className="w-full h-11 border border-[#1B4332] text-[#1B4332] hover:bg-[#1B4332] hover:text-[#F7F4EC] text-xs font-medium transition-colors cursor-pointer"
          >
            Sign in to join Pavilion Chat
          </button>
        )}
      </div>
    </div>
  );
};
