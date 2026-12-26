import React, { useEffect, useRef, useState } from 'react';
import { Award, Flame } from 'lucide-react';
import { useMatchStore } from '../store/useMatchStore.ts';
import { EmptyState } from '../components/ui/StateViews.tsx';

export const LeaderboardPage: React.FC = () => {
  const { leaderboard, user, setDemoTab } = useMatchStore();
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

  const podium = leaderboard.slice(0, 3);

  return (
    <div className="space-y-6">
      <section className="bg-[#FFFFFF] border border-[#DCD6C8] p-6 flex flex-wrap items-baseline justify-between gap-4">
        <div>
          <p className="text-xs text-[#56635B]">
            Real-time Socket.IO standings · Updated automatically after every completed over
          </p>
          <h1 className="text-3xl font-semibold text-[#16211C] mt-0.5">Live Leaderboard</h1>
        </div>
        <button
          type="button"
          onClick={() => setDemoTab('predictions')}
          className="h-10 px-4 bg-[#173F32] hover:bg-[#102D25] text-[#F7F5EF] text-xs font-medium cursor-pointer"
        >
          Predict Next Over
        </button>
      </section>

      {leaderboard.length === 0 ? (
        <EmptyState
          title="No settled scores yet"
          description="Standings appear as soon as the first over prediction settles at the end of an over."
          actionLabel="Place a Prediction"
          onAction={() => setDemoTab('predictions')}
        />
      ) : (
        <>
          {/* Top 3 Editorial Podium */}
          {podium.length > 0 && (
            <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {podium.map((entry, idx) => (
                <div
                  key={entry.userId}
                  className={`border p-6 space-y-3 ${
                    idx === 0
                      ? 'bg-[#173F32] border-[#102D25] text-[#F7F5EF]'
                      : 'bg-[#FFFFFF] border-[#DCD6C8] text-[#16211C]'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs">
                    <span
                      className={`font-mono-tabular font-semibold inline-flex items-center gap-1.5 ${
                        idx === 0 ? 'text-[#B18A50]' : 'text-[#56635B]'
                      }`}
                    >
                      <Award className="w-4 h-4" />
                      Rank #{entry.rank}
                    </span>
                    <span className={idx === 0 ? 'text-[#D6D0BE]' : 'text-[#56635B]'}>
                      {entry.accuracyPct}% acc.
                    </span>
                  </div>
                  <h2 className="text-2xl font-semibold truncate">{entry.userName}</h2>
                  <div className="flex items-baseline justify-between pt-2 border-t border-current/15">
                    <span className="font-mono-tabular text-3xl font-semibold">
                      {entry.totalPoints}{' '}
                      <span className="text-xs font-normal opacity-80">pts</span>
                    </span>
                    <span className="text-xs font-mono-tabular inline-flex items-center gap-1 text-[#B18A50]">
                      <Flame className="w-3.5 h-3.5" />
                      {entry.currentStreak} streak
                    </span>
                  </div>
                </div>
              ))}
            </section>
          )}

          {/* Full Standings Table */}
          <section className="bg-[#FFFFFF] border border-[#DCD6C8] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="border-b border-[#DCD6C8] bg-[#F7F5EF] text-xs text-[#56635B]">
                  <tr>
                    <th className="py-3.5 px-6 font-medium">Rank</th>
                    <th className="py-3.5 px-3 font-medium">Member</th>
                    <th className="py-3.5 px-3 font-medium text-right">Points</th>
                    <th className="py-3.5 px-3 font-medium text-right">Exact</th>
                    <th className="py-3.5 px-3 font-medium text-right">Adjacent</th>
                    <th className="py-3.5 px-3 font-medium text-right">Misses</th>
                    <th className="py-3.5 px-3 font-medium text-right">Streak</th>
                    <th className="py-3.5 px-6 font-medium text-right">Accuracy</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEEAE0]">
                  {leaderboard.map((entry) => {
                    const isFlashing = flashUsers.has(entry.userId);
                    const isMe = entry.userId === user?.id;
                    return (
                      <tr
                        key={entry.userId}
                        className={`transition-colors duration-700 ${
                          isFlashing
                            ? 'bg-[#173F32]/15'
                            : isMe
                              ? 'bg-[#173F32]/[0.06]'
                              : 'hover:bg-[#F7F5EF]/60'
                        }`}
                      >
                        <td className="py-3.5 px-6 font-mono-tabular font-semibold text-[#56635B]">
                          {entry.rank}
                        </td>
                        <td className="py-3.5 px-3 font-medium text-[#16211C] whitespace-nowrap">
                          {entry.userName}
                          {isMe && (
                            <span className="ml-2 text-[11px] font-normal text-[#173F32]">
                              (you)
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-3 text-right font-mono-tabular font-semibold text-[#173F32]">
                          {entry.totalPoints}
                        </td>
                        <td className="py-3.5 px-3 text-right font-mono-tabular text-[#16211C]">
                          {entry.exactHits}
                        </td>
                        <td className="py-3.5 px-3 text-right font-mono-tabular text-[#B18A50]">
                          {entry.adjacentHits}
                        </td>
                        <td className="py-3.5 px-3 text-right font-mono-tabular text-[#56635B]">
                          {entry.misses}
                        </td>
                        <td className="py-3.5 px-3 text-right font-mono-tabular text-[#B18A50]">
                          {entry.currentStreak}
                        </td>
                        <td className="py-3.5 px-6 text-right font-mono-tabular text-[#56635B]">
                          {entry.accuracyPct}%
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
};
