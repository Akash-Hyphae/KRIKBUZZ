import React, { useState } from 'react';
import { Bell, BellOff, Bookmark, Flame, Volume2 } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { useMatchStore } from '../store/useMatchStore.ts';
import { EmptyState } from '../components/ui/StateViews.tsx';
import { NotificationSettings } from '../components/NotificationSettings.tsx';

export const ProfilePage: React.FC<{
  wicketAlertsEnabled?: boolean;
  wicketAlertsSupported?: boolean;
  onToggleWicketAlerts?: () => Promise<{ ok: boolean; reason?: string }>;
}> = ({
  wicketAlertsEnabled = false,
  wicketAlertsSupported = false,
  onToggleWicketAlerts,
}) => {
  const [alertNotice, setAlertNotice] = useState<string | null>(null);
  const {
    user,
    authToken,
    openAuth,
    signOut,
    myStats,
    myPredictions,
    balls,
    pinnedSeqs,
    togglePin,
    mutes,
    selectedMatchId,
    removeMute,
    notifications,
    markNotificationRead,
    navigate,
    setDemoTab,
  } = useMatchStore();

  const pinnedBalls = balls.filter((b) => pinnedSeqs.includes(b.seq));

  const handleUnmute = async (mutedUserId: string) => {
    if (!authToken) return;
    try {
      await apiRequest(
        `/api/matches/${selectedMatchId || 'demo'}/chat/mute/${mutedUserId}?scope=personal`,
        { method: 'DELETE' },
        authToken
      );
      removeMute(mutedUserId);
    } catch {
      // ignore
    }
  };

  if (!user) {
    return (
      <div className="space-y-6">
        <section className="bg-[#FFFFFF] border border-[#DCD6C8] p-8 sm:p-10 max-w-2xl mx-auto text-center space-y-4">
          <p className="text-xs font-medium text-[#B18A50]">Personal Cricket Companion</p>
          <h1 className="text-3xl font-semibold text-[#16211C]">Fan Profile &amp; History</h1>
          <p className="text-sm text-[#56635B] leading-relaxed">
            Sign in to track your over-prediction accuracy, active streaks, muted members, and match notification history across devices.
          </p>
          <div className="flex items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => openAuth('login')}
              className="h-11 px-6 bg-[#173F32] hover:bg-[#102D25] text-[#F7F5EF] text-sm font-medium cursor-pointer"
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => openAuth('signup')}
              className="h-11 px-6 border border-[#173F32] text-[#173F32] hover:bg-[#EEEAE0] text-sm font-medium cursor-pointer"
            >
              Create Fan Account
            </button>
          </div>
        </section>

        {pinnedBalls.length > 0 && (
          <section className="bg-[#FFFFFF] border border-[#DCD6C8] p-6 max-w-2xl mx-auto space-y-3">
            <h2 className="text-xl font-semibold text-[#16211C] inline-flex items-center gap-2">
              <Bookmark className="w-4 h-4 text-[#B18A50]" />
              Saved Deliveries ({pinnedBalls.length})
            </h2>
            <div className="divide-y divide-[#EEEAE0] text-sm">
              {pinnedBalls.map((b) => (
                <div key={b.seq} className="py-3 flex items-start justify-between gap-4">
                  <div>
                    <p className="text-xs font-mono-tabular text-[#56635B]">
                      {b.oversDisplay} · {b.scoreAfter.runs}/{b.scoreAfter.wickets}
                    </p>
                    <p className="text-[#16211C] mt-0.5">{b.commentary}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => togglePin(b.seq)}
                    className="text-xs text-[#A52B32] hover:underline shrink-0 cursor-pointer"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}
        <div className="max-w-2xl mx-auto">
          <NotificationSettings
            matchId={selectedMatchId || undefined}
            isDemoMatch={selectedMatchId === 'demo'}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Profile Header */}
      <section className="bg-[#173F32] text-[#F7F5EF] border border-[#102D25] p-6 sm:p-8 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs text-[#B18A50]">
            Member profile · Role: {user.role}
            {user.favoriteTeam ? ` · Supports ${user.favoriteTeam}` : ''}
          </p>
          <h1 className="text-3xl font-semibold text-[#FFFFFF]">{user.name}</h1>
          <p className="text-xs text-[#D6D0BE]">{user.email}</p>
        </div>
        <button
          type="button"
          onClick={signOut}
          className="h-10 px-4 border border-[#FFFFFF]/30 text-[#F7F5EF] hover:bg-[#FFFFFF]/10 text-xs font-medium cursor-pointer"
        >
          Sign Out
        </button>
      </section>

      {/* Prediction Summary Metrics */}
      <section className="grid grid-cols-2 lg:grid-cols-4 bg-[#FFFFFF] border border-[#DCD6C8] divide-y lg:divide-y-0 lg:divide-x divide-[#EEEAE0]">
        <div className="p-5">
          <p className="text-xs text-[#56635B]">Leaderboard rank</p>
          <p className="font-mono-tabular text-3xl font-semibold text-[#16211C] mt-1">
            {myStats ? `#${myStats.rank}` : '—'}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-[#56635B]">Total points</p>
          <p className="font-mono-tabular text-3xl font-semibold text-[#173F32] mt-1">
            {myStats?.totalPoints ?? 0}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-[#56635B]">Current streak</p>
          <p className="font-mono-tabular text-3xl font-semibold text-[#B18A50] mt-1 inline-flex items-center gap-1.5">
            {(myStats?.currentStreak ?? 0) > 0 && <Flame className="w-5 h-5" />}
            {myStats?.currentStreak ?? 0}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-[#56635B]">Accuracy</p>
          <p className="font-mono-tabular text-3xl font-semibold text-[#16211C] mt-1">
            {myStats?.accuracyPct ?? 0}%
          </p>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Prediction History */}
        <section className="lg:col-span-7 bg-[#FFFFFF] border border-[#DCD6C8] p-6 space-y-4">
          <div className="flex items-baseline justify-between border-b border-[#DCD6C8] pb-3">
            <h2 className="text-xl font-semibold text-[#16211C]">Prediction History</h2>
            <button
              type="button"
              onClick={() => {
                setDemoTab('predictions');
                navigate('demo', 'demo');
              }}
              className="text-xs font-medium text-[#173F32] hover:underline cursor-pointer"
            >
              Predict next over →
            </button>
          </div>
          {myPredictions.length === 0 ? (
            <EmptyState
              title="No predictions yet"
              description="Lock in an upcoming over in the Demo Arena to start building your match record."
              actionLabel="Go to Demo Predictions"
              onAction={() => {
                setDemoTab('predictions');
                navigate('demo', 'demo');
              }}
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="border-b border-[#DCD6C8] text-xs text-[#56635B]">
                  <tr>
                    <th className="py-2.5 pr-3 font-medium">Over</th>
                    <th className="py-2.5 px-3 font-medium">Call</th>
                    <th className="py-2.5 px-3 font-medium">Outcome</th>
                    <th className="py-2.5 pl-3 font-medium text-right">Points</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEEAE0] text-xs">
                  {myPredictions.map((p) => (
                    <tr key={p.id}>
                      <td className="py-2.5 pr-3 font-mono-tabular font-medium text-[#16211C]">
                        Inn {p.innings} · Ov {p.overNumber}
                      </td>
                      <td className="py-2.5 px-3 font-mono-tabular">{p.bucket} runs</td>
                      <td className="py-2.5 px-3 text-[#56635B]">
                        {p.status === 'pending'
                          ? 'Awaiting over end'
                          : `${p.actualRuns ?? 0} runs (${p.hitType || 'scored'})`}
                      </td>
                      <td
                        className={`py-2.5 pl-3 text-right font-mono-tabular font-semibold ${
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
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Right Column: Notifications, Saved Deliveries, Mutes */}
        <div className="lg:col-span-5 space-y-6">
          <section className="bg-[#FFFFFF] border border-[#DCD6C8] p-6 space-y-3">
            <h2 className="text-xl font-semibold text-[#16211C] inline-flex items-center gap-2">
              <Bell className="w-4 h-4 text-[#173F32]" />
              Match Alerts ({notifications.length})
            </h2>
            {notifications.length === 0 ? (
              <p className="text-xs text-[#56635B]">No alerts recorded yet for this match.</p>
            ) : (
              <ul className="divide-y divide-[#EEEAE0] text-xs max-h-60 overflow-y-auto">
                {notifications.slice(0, 10).map((n) => {
                  const isRead = n.readBy.includes(user.id);
                  return (
                    <li key={n.id} className="py-2.5 flex items-start justify-between gap-2">
                      <div className="space-y-0.5">
                        <p className={`font-medium ${isRead ? 'text-[#56635B]' : 'text-[#16211C]'}`}>
                          {n.title}
                        </p>
                        <p className="text-[#56635B]">{n.message}</p>
                      </div>
                      {!isRead && (
                        <button
                          type="button"
                          onClick={() => markNotificationRead(n.id)}
                          className="text-[11px] text-[#173F32] hover:underline shrink-0 cursor-pointer"
                        >
                          Mark read
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            {wicketAlertsSupported && onToggleWicketAlerts && (
              <div className="pt-3 border-t border-[#EEEAE0] flex items-center justify-between gap-3">
                <span className="text-xs text-[#56635B]">Browser wicket notifications</span>
                <button
                  type="button"
                  onClick={async () => {
                    const res = await onToggleWicketAlerts();
                    setAlertNotice(!res.ok && res.reason ? res.reason : null);
                  }}
                  aria-pressed={wicketAlertsEnabled}
                  className={`h-8 px-3 border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                    wicketAlertsEnabled
                      ? 'bg-[#173F32] border-[#102D25] text-[#F7F5EF]'
                      : 'border-[#DCD6C8] text-[#16211C] hover:bg-[#EEEAE0]'
                  }`}
                >
                  {wicketAlertsEnabled ? <Bell className="w-3.5 h-3.5" /> : <BellOff className="w-3.5 h-3.5" />}
                  {wicketAlertsEnabled ? 'Enabled' : 'Enable'}
                </button>
              </div>
            )}
            {alertNotice && <p className="text-xs text-[#A52B32]">{alertNotice}</p>}
          </section>

          <NotificationSettings
            matchId={selectedMatchId || undefined}
            isDemoMatch={selectedMatchId === 'demo'}
          />

          <section className="bg-[#FFFFFF] border border-[#DCD6C8] p-6 space-y-3">
            <h2 className="text-xl font-semibold text-[#16211C]">
              Bookmarked Balls ({pinnedBalls.length})
            </h2>
            {pinnedBalls.length === 0 ? (
              <p className="text-xs text-[#56635B]">
                Bookmark deliveries from Ball-by-Ball Commentary to revisit key balls here.
              </p>
            ) : (
              <ul className="divide-y divide-[#EEEAE0] text-xs max-h-56 overflow-y-auto">
                {pinnedBalls.map((b) => (
                  <li key={b.seq} className="py-2.5 flex items-start justify-between gap-2">
                    <div>
                      <p className="font-mono-tabular text-[#56635B]">
                        Ov {b.oversDisplay} · {b.scoreAfter.runs}/{b.scoreAfter.wickets}
                      </p>
                      <p className="text-[#16211C] mt-0.5">{b.commentary}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => togglePin(b.seq)}
                      className="text-[#A52B32] hover:underline shrink-0 cursor-pointer"
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="bg-[#FFFFFF] border border-[#DCD6C8] p-6 space-y-3">
            <h2 className="text-xl font-semibold text-[#16211C]">Muted Users ({mutes.length})</h2>
            {mutes.length === 0 ? (
              <p className="text-xs text-[#56635B]">No muted users in this match.</p>
            ) : (
              <ul className="divide-y divide-[#EEEAE0] text-xs">
                {mutes.map((m) => (
                  <li key={m.id} className="py-2 flex items-center justify-between gap-2">
                    <span className="font-medium text-[#16211C]">{m.mutedUserName}</span>
                    <button
                      type="button"
                      onClick={() => handleUnmute(m.mutedUserId)}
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
        </div>
      </div>
    </div>
  );
};
