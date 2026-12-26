import React, { useEffect, useMemo, useState } from 'react';
import { Bookmark, Play, X } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { useMatchStore } from '../store/useMatchStore.ts';
import { BallBead, EmptyState, ErrorState, getBallBeadProps } from '../components/ui/StateViews.tsx';
import type { BallEvent, PaginationMeta } from '../types.ts';

type FilterKind = 'all' | 'wickets' | 'boundaries' | 'extras' | 'pinned';

export const CommentaryPage: React.FC = () => {
  const { selectedMatchId, balls, pinnedSeqs, togglePin } = useMatchStore();
  const [filter, setFilter] = useState<FilterKind>('all');
  const [page, setPage] = useState(1);
  const [pagedBalls, setPagedBalls] = useState<BallEvent[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [replayOver, setReplayOver] = useState<number | null>(null);
  const [replayBalls, setReplayBalls] = useState<BallEvent[]>([]);
  const [replayIdx, setReplayIdx] = useState(0);
  const [replayLoading, setReplayLoading] = useState(false);

  useEffect(() => {
    setLoading(true);
    setError(null);
    apiRequest<{ balls: BallEvent[]; pagination: PaginationMeta }>(
      `/api/matches/${selectedMatchId}/balls?page=${page}&limit=30&order=desc`
    )
      .then((res) => {
        setPagedBalls(res.balls || []);
        setPagination(res.pagination || null);
      })
      .catch((err) => setError((err as Error).message || 'Could not load commentary history.'))
      .finally(() => setLoading(false));
  }, [selectedMatchId, page]);

  // Merge live Socket.IO deliveries on page 1 so feed updates instantaneously
  const displayBalls = useMemo(() => {
    if (page !== 1) return pagedBalls;
    const bySeq = new Map<number, BallEvent>();
    for (const b of pagedBalls) bySeq.set(b.seq, b);
    for (const b of balls) bySeq.set(b.seq, b);
    return Array.from(bySeq.values()).sort((a, b) => b.seq - a.seq);
  }, [page, pagedBalls, balls]);

  const filtered = useMemo(() => {
    return displayBalls.filter((b) => {
      if (filter === 'wickets') return b.isWicket;
      if (filter === 'boundaries') return b.runsOffBat === 4 || b.runsOffBat === 6;
      if (filter === 'extras') return b.extraType !== 'none';
      if (filter === 'pinned') return pinnedSeqs.includes(b.seq);
      return true;
    });
  }, [displayBalls, filter, pinnedSeqs]);

  const startOverReplay = async (overNumber: number) => {
    setReplayOver(overNumber);
    setReplayLoading(true);
    setReplayIdx(0);
    try {
      const res = await apiRequest<{ balls: BallEvent[] }>(
        `/api/matches/${selectedMatchId}/over/${overNumber}`
      );
      setReplayBalls(res.balls || []);
    } catch {
      setReplayBalls([]);
    } finally {
      setReplayLoading(false);
    }
  };

  useEffect(() => {
    if (replayOver === null || replayLoading || replayBalls.length === 0) return;
    if (replayIdx >= replayBalls.length - 1) return;
    const t = window.setTimeout(() => setReplayIdx((i) => i + 1), 1100);
    return () => window.clearTimeout(t);
  }, [replayOver, replayLoading, replayBalls, replayIdx]);

  return (
    <div className="space-y-6">
      {/* Header & Filters */}
      <section className="bg-[#FFFFFF] border border-[#DCD6C8] p-6 space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-4">
          <div>
            <p className="text-xs text-[#56635B]">
              Ordered delivery stream · Paginated from persisted match records
            </p>
            <h1 className="text-3xl font-semibold text-[#16211C] mt-0.5">
              Ball-by-Ball Commentary
            </h1>
          </div>
          <span className="text-xs font-mono-tabular text-[#56635B]">
            {pagination ? `${pagination.total} total deliveries` : `${displayBalls.length} loaded`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 p-1 bg-[#EEEAE0] w-fit">
          {(
            [
              ['all', 'All balls'],
              ['wickets', 'Wickets'],
              ['boundaries', 'Boundaries'],
              ['extras', 'Extras'],
              ['pinned', `Bookmarked (${pinnedSeqs.length})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              className={`px-3.5 py-2 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                filter === id ? 'bg-[#FFFFFF] text-[#16211C]' : 'text-[#56635B] hover:text-[#16211C]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </section>

      {error && <ErrorState message={error} onRetry={() => setPage(1)} />}

      {/* Delivery List */}
      <section className="bg-[#FFFFFF] border border-[#DCD6C8] divide-y divide-[#EEEAE0]">
        {loading && displayBalls.length === 0 ? (
          <div className="p-6 space-y-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-16 bg-[#EEEAE0] animate-pulse" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title="No matching deliveries"
              description={
                filter === 'pinned'
                  ? 'Bookmark deliveries using the ribbon icon to save key moments to your profile.'
                  : 'Try switching back to All balls to view every delivery.'
              }
              actionLabel={filter !== 'all' ? 'Show all balls' : undefined}
              onAction={filter !== 'all' ? () => setFilter('all') : undefined}
            />
          </div>
        ) : (
          filtered.map((ball) => {
            const bead = getBallBeadProps(ball);
            const isPinned = pinnedSeqs.includes(ball.seq);
            return (
              <article key={ball.seq} className="px-6 py-4 flex items-start justify-between gap-4 hover:bg-[#F7F5EF]/50">
                <div className="flex items-start gap-4 min-w-0">
                  <div className="flex flex-col items-center gap-1 shrink-0 pt-0.5">
                    <BallBead label={bead.label} variant={bead.variant} />
                    <span className="text-[11px] font-mono-tabular text-[#56635B]">
                      {ball.oversDisplay}
                    </span>
                  </div>

                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#56635B]">
                      <span className="font-semibold text-[#16211C]">
                        {ball.bowler} to {ball.batter}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular">
                        {ball.scoreAfter.runs}/{ball.scoreAfter.wickets}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular">Seq #{ball.seq}</span>
                      {ball.speedKph ? (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono-tabular">{ball.speedKph} kph</span>
                        </>
                      ) : null}
                      {ball.commentarySource === 'gemini' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-[#173F32] font-medium">AI line</span>
                        </>
                      )}
                    </div>
                    <p className="text-sm text-[#16211C] leading-relaxed">{ball.commentary}</p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => startOverReplay(ball.overNumber)}
                    title={`Replay over ${ball.overNumber}`}
                    className="h-8 px-2.5 border border-[#DCD6C8] text-[#16211C] hover:bg-[#EEEAE0] text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <Play className="w-3 h-3 text-[#173F32]" />
                    <span className="hidden sm:inline">Over {ball.overNumber}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => togglePin(ball.seq)}
                    aria-label={isPinned ? 'Remove bookmark' : 'Bookmark delivery'}
                    className={`h-8 w-8 border inline-flex items-center justify-center transition-colors cursor-pointer ${
                      isPinned
                        ? 'bg-[#B18A50] border-[#B18A50] text-[#102D25]'
                        : 'border-[#DCD6C8] text-[#56635B] hover:text-[#16211C]'
                    }`}
                  >
                    <Bookmark className="w-3.5 h-3.5" fill={isPinned ? 'currentColor' : 'none'} />
                  </button>
                </div>
              </article>
            );
          })
        )}
      </section>

      {/* Pagination Controls */}
      {pagination && pagination.totalPages > 1 && (
        <div className="flex items-center justify-between text-xs text-[#56635B]">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="h-9 px-4 bg-[#FFFFFF] border border-[#DCD6C8] text-[#16211C] disabled:opacity-45 cursor-pointer"
          >
            Newer deliveries
          </button>
          <span className="font-mono-tabular">
            Page {page} of {pagination.totalPages}
          </span>
          <button
            type="button"
            disabled={page >= pagination.totalPages}
            onClick={() => setPage((p) => p + 1)}
            className="h-9 px-4 bg-[#FFFFFF] border border-[#DCD6C8] text-[#16211C] disabled:opacity-45 cursor-pointer"
          >
            Older deliveries
          </button>
        </div>
      )}

      {/* Over Replay Modal */}
      {replayOver !== null && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Over ${replayOver} replay`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#102D25]/60 backdrop-blur-xs p-4"
        >
          <div className="w-full max-w-lg bg-[#FFFFFF] border border-[#DCD6C8] p-6 space-y-5 shadow-xl">
            <div className="flex items-center justify-between border-b border-[#DCD6C8] pb-3">
              <div>
                <p className="text-xs text-[#56635B]">Ordered over replay</p>
                <h2 className="text-2xl font-semibold text-[#16211C]">Over {replayOver}</h2>
              </div>
              <button
                type="button"
                onClick={() => setReplayOver(null)}
                aria-label="Close replay"
                className="min-w-[40px] min-h-[40px] flex items-center justify-center text-[#56635B] hover:text-[#16211C] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {replayLoading ? (
              <div className="h-32 bg-[#EEEAE0] animate-pulse" />
            ) : replayBalls.length === 0 ? (
              <p className="text-sm text-[#56635B] py-6 text-center">No deliveries found for this over.</p>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center gap-2 flex-wrap">
                  {replayBalls.map((b, idx) => {
                    const bead = getBallBeadProps(b);
                    return (
                      <div
                        key={b.seq}
                        className={`transition-opacity duration-300 ${
                          idx <= replayIdx ? 'opacity-100' : 'opacity-25'
                        }`}
                      >
                        <BallBead label={bead.label} variant={bead.variant} />
                      </div>
                    );
                  })}
                </div>

                <div className="p-4 bg-[#F7F5EF] border border-[#DCD6C8] space-y-1.5">
                  <p className="text-xs font-mono-tabular text-[#56635B]">
                    {replayBalls[replayIdx]?.oversDisplay} · {replayBalls[replayIdx]?.bowler} to{' '}
                    {replayBalls[replayIdx]?.batter} · {replayBalls[replayIdx]?.scoreAfter.runs}/
                    {replayBalls[replayIdx]?.scoreAfter.wickets}
                  </p>
                  <p className="text-sm text-[#16211C] leading-relaxed">
                    {replayBalls[replayIdx]?.commentary}
                  </p>
                </div>

                <div className="flex items-center justify-between text-xs">
                  <button
                    type="button"
                    onClick={() => setReplayIdx(0)}
                    className="h-9 px-3.5 border border-[#DCD6C8] hover:bg-[#EEEAE0] text-[#16211C] cursor-pointer"
                  >
                    Replay from ball 1
                  </button>
                  <span className="font-mono-tabular text-[#56635B]">
                    Ball {replayIdx + 1} of {replayBalls.length}
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
