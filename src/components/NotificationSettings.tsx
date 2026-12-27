import React from 'react';
import { Bell, BellOff, Check, FlaskConical, Loader2 } from 'lucide-react';
import { useOnlineStatus, useWebPush } from '../hooks/usePWA.ts';
import { useMatchStore } from '../store/useMatchStore.ts';

interface NotificationSettingsProps {
  matchId?: string;
  matchTitle?: string;
  isDemoMatch?: boolean;
  compact?: boolean;
}

export const NotificationSettings: React.FC<NotificationSettingsProps> = ({
  matchId,
  matchTitle,
  isDemoMatch = false,
  compact = false,
}) => {
  const isOnline = useOnlineStatus();
  const { authToken } = useMatchStore();
  const push = useWebPush(authToken);

  const isFollowingCurrent = matchId ? push.followedMatches.includes(matchId) : false;

  const handleToggleFollow = async () => {
    if (!matchId || !isOnline) return;
    if (!push.subscribed) {
      await push.subscribe({
        followMatchId: matchId,
        // Never enable Demo Arena notifications automatically unless user explicitly toggles it below
        isDemoEnabled: false,
      });
      return;
    }
    if (isFollowingCurrent) {
      await push.updatePrefs({ unfollowMatchId: matchId });
    } else {
      await push.updatePrefs({ followMatchId: matchId });
    }
  };

  if (compact) {
    return (
      <div className="inline-flex items-center gap-2">
        <button
          type="button"
          onClick={() => void handleToggleFollow()}
          disabled={!isOnline || push.loading || !push.supported || !push.configured}
          aria-pressed={push.subscribed && isFollowingCurrent}
          title={
            !push.supported
              ? 'Background Web Push is unsupported in this browser'
              : !push.configured
                ? 'Server VAPID keys not configured'
                : isFollowingCurrent
                  ? 'Unfollow match push alerts'
                  : 'Follow match for wicket push alerts'
          }
          className={`h-8 px-3 border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-colors ${
            push.subscribed && isFollowingCurrent
              ? 'bg-[#A52B32] border-[#A52B32] text-[#FFFFFF]'
              : 'bg-[#FFFFFF] border-[#DCD6C8] text-[#173F32] hover:border-[#173F32]'
          }`}
        >
          {push.loading ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : push.subscribed && isFollowingCurrent ? (
            <Check className="w-3.5 h-3.5" />
          ) : (
            <Bell className="w-3.5 h-3.5" />
          )}
          {push.subscribed && isFollowingCurrent ? 'Following alerts' : 'Follow alerts'}
        </button>
      </div>
    );
  }

  return (
    <section
      aria-label="Background Web Push notification preferences"
      className="bg-[#FFFFFF] border border-[#DCD6C8] p-6 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#EEEAE0] pb-3">
        <div>
          <h2 className="text-xl font-semibold text-[#16211C] inline-flex items-center gap-2">
            <Bell className="w-4 h-4 text-[#173F32]" />
            Background Push Alerts
          </h2>
          <p className="text-xs text-[#56635B] mt-1">
            True Service Worker Web Push (VAPID) for wicket and match updates even when this tab is closed.
          </p>
        </div>

        {push.supported && push.configured && (
          <button
            type="button"
            disabled={!isOnline || push.loading}
            onClick={() =>
              void (push.subscribed
                ? push.unsubscribe()
                : push.subscribe({
                    followMatchId: matchId && !isDemoMatch ? matchId : undefined,
                    isDemoEnabled: false,
                  }))
            }
            className={`h-9 px-3.5 border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
              push.subscribed
                ? 'bg-[#173F32] border-[#102D25] text-[#F7F5EF]'
                : 'bg-[#FFFFFF] border-[#173F32] text-[#173F32] hover:bg-[#173F32] hover:text-[#F7F5EF]'
            }`}
          >
            {push.loading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : push.subscribed ? (
              <Bell className="w-3.5 h-3.5" />
            ) : (
              <BellOff className="w-3.5 h-3.5" />
            )}
            {push.subscribed ? 'Push enabled' : 'Enable Web Push'}
          </button>
        )}
      </div>

      {!isOnline && (
        <p role="status" className="text-xs text-[#5D441B] bg-[#B18A50]/20 px-3 py-2">
          You are offline. Push subscription preferences can be updated once reconnected.
        </p>
      )}

      {!push.supported && (
        <p className="text-xs text-[#56635B] bg-[#F7F5EF] border border-[#DCD6C8] px-3 py-2.5">
          This browser does not support background Web Push (Service Worker + PushManager). In-app wicket banners remain active while the page is open.
        </p>
      )}

      {push.supported && !push.configured && (
        <p className="text-xs text-[#5D441B] bg-[#B18A50]/15 border border-[#B18A50]/40 px-3 py-2.5">
          Background Web Push is ready but awaiting server VAPID keys (`VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`). Foreground browser alerts still work while open.
        </p>
      )}

      {push.error && (
        <p role="alert" className="text-xs text-[#A52B32] bg-[#A52B32]/8 px-3 py-2">
          {push.error}
        </p>
      )}

      {push.subscribed && (
        <div className="space-y-4">
          {matchId && (
            <div className="flex items-center justify-between gap-3 p-3 bg-[#F7F5EF] border border-[#DCD6C8]">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#16211C] truncate">
                  {matchTitle || matchId}
                </p>
                <p className="text-[11px] text-[#56635B]">
                  {isDemoMatch
                    ? 'Simulated Demo Arena fixture (requires explicit opt-in below)'
                    : 'Real-world match alert subscription'}
                </p>
              </div>
              <button
                type="button"
                disabled={!isOnline || push.loading}
                onClick={() => void handleToggleFollow()}
                aria-pressed={isFollowingCurrent}
                className={`h-8 px-3 text-xs font-medium border shrink-0 cursor-pointer disabled:opacity-50 ${
                  isFollowingCurrent
                    ? 'bg-[#A52B32] border-[#A52B32] text-[#FFFFFF]'
                    : 'bg-[#FFFFFF] border-[#DCD6C8] text-[#16211C] hover:border-[#173F32]'
                }`}
              >
                {isFollowingCurrent ? 'Following' : 'Follow match'}
              </button>
            </div>
          )}

          <div className="space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#56635B]">
              Event types
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              {(
                [
                  ['wickets', 'Wicket alerts'],
                  ['matchStart', 'Match start'],
                  ['inningsComplete', 'Innings complete'],
                  ['matchResult', 'Final match result'],
                ] as const
              ).map(([key, label]) => (
                <label
                  key={key}
                  className="flex items-center justify-between gap-2 p-2.5 border border-[#DCD6C8] bg-[#F7F5EF] cursor-pointer"
                >
                  <span className="text-[#16211C] font-medium">{label}</span>
                  <input
                    type="checkbox"
                    checked={push.preferences[key]}
                    disabled={!isOnline || push.loading}
                    onChange={(e) =>
                      void push.updatePrefs({
                        preferences: { [key]: e.target.checked },
                      })
                    }
                    className="w-4 h-4 accent-[#173F32]"
                  />
                </label>
              ))}
            </div>
          </div>

          <label className="flex items-start justify-between gap-3 p-3 border border-[#B18A50]/60 bg-[#B18A50]/10 cursor-pointer">
            <div className="space-y-0.5">
              <span className="text-xs font-semibold text-[#6F5328] inline-flex items-center gap-1.5">
                <FlaskConical className="w-3.5 h-3.5" />
                Demo Arena — Simulated Wicket alerts (OFF by default)
              </span>
              <p className="text-[11px] text-[#6F5328]/90 leading-snug">
                Explicitly opt in to receive simulated notifications labeled &ldquo;Demo Arena — Simulated Wicket&rdquo;. Kept separate from real-world cricket alerts.
              </p>
            </div>
            <input
              type="checkbox"
              checked={push.isDemoEnabled}
              disabled={!isOnline || push.loading}
              onChange={(e) =>
                void push.updatePrefs({
                  isDemoEnabled: e.target.checked,
                  ...(e.target.checked ? { followMatchId: 'demo' } : { unfollowMatchId: 'demo' }),
                })
              }
              className="w-4 h-4 mt-0.5 accent-[#B18A50] shrink-0"
            />
          </label>

          <p className="text-[11px] text-[#56635B]">
            Permission: <strong className="text-[#16211C]">{push.permission}</strong> · Followed matches:{' '}
            <strong className="font-mono-tabular text-[#16211C]">{push.followedMatches.length}</strong>
          </p>
        </div>
      )}
    </section>
  );
};
