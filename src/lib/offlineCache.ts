import type { InningsSummary, MatchSnapshotResponse } from '../types.ts';

export const OFFLINE_SNAPSHOT_PREFIX = 'krikbuzz_offline_snapshot_v3:';
export const OFFLINE_INDEX_KEY = 'krikbuzz_offline_matches_index_v1';
const MAX_CACHED_MATCHES = 15;

export interface CachedMatchIndexItem {
  matchId: string;
  title: string;
  venue: string;
  format: string;
  series: string;
  isDemo: boolean;
  scoreLabel: string;
  syncedAt: string;
}

export interface CachedScorecardEntry {
  matchId: string;
  snapshot: MatchSnapshotResponse;
  allInnings: InningsSummary[];
  syncedAt: string;
}

export const OFFLINE_BANNER_TEXT = 'You are offline. Showing the last synchronized scorecard.';

function safeStorage(): Storage | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  return window.localStorage;
}

export function saveCachedScorecard(
  matchId: string,
  snapshot: MatchSnapshotResponse,
  allInnings: InningsSummary[] = [],
  storage: Storage | null = safeStorage()
): CachedScorecardEntry | null {
  if (!storage || !matchId || !snapshot?.match) return null;

  const syncedAt = new Date().toISOString();
  // Store strictly public match snapshot and innings scorecard — NEVER JWT tokens, chat, or admin data.
  const entry: CachedScorecardEntry = {
    matchId,
    snapshot,
    allInnings: allInnings.length > 0 ? allInnings : snapshot.match.inningsHistory || [],
    syncedAt,
  };

  try {
    storage.setItem(`${OFFLINE_SNAPSHOT_PREFIX}${matchId}`, JSON.stringify(entry));

    const existing = listCachedMatches(storage).filter((m) => m.matchId !== matchId);
    const curInn = snapshot.currentInnings;
    const scoreLabel =
      curInn && (curInn.runs > 0 || curInn.wickets > 0 || curInn.batting.length > 0)
        ? `${curInn.battingTeam} ${curInn.runs}/${curInn.wickets} (${curInn.overs} ov)`
        : snapshot.match.detailedStatus;

    const updatedIndex: CachedMatchIndexItem[] = [
      {
        matchId,
        title: snapshot.match.title,
        venue: snapshot.match.venue,
        format: snapshot.match.format,
        series: snapshot.match.series,
        isDemo: Boolean(snapshot.match.isDemo),
        scoreLabel,
        syncedAt,
      },
      ...existing,
    ].slice(0, MAX_CACHED_MATCHES);

    storage.setItem(OFFLINE_INDEX_KEY, JSON.stringify(updatedIndex));
    return entry;
  } catch {
    return null;
  }
}

export function loadCachedScorecard(
  matchId: string,
  storage: Storage | null = safeStorage()
): CachedScorecardEntry | null {
  if (!storage || !matchId) return null;
  try {
    const raw = storage.getItem(`${OFFLINE_SNAPSHOT_PREFIX}${matchId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedScorecardEntry & MatchSnapshotResponse>;
    if (parsed && parsed.snapshot && parsed.syncedAt) {
      return {
        matchId,
        snapshot: parsed.snapshot,
        allInnings: parsed.allInnings || parsed.snapshot.match.inningsHistory || [],
        syncedAt: parsed.syncedAt,
      };
    }
    // Backward compatibility with legacy raw MatchSnapshotResponse entries
    if (parsed && parsed.match && parsed.currentInnings) {
      const legacy = parsed as MatchSnapshotResponse;
      return {
        matchId,
        snapshot: legacy,
        allInnings: legacy.match.inningsHistory || [],
        syncedAt: legacy.match.lastSyncedAt || legacy.match.updatedAt || new Date().toISOString(),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function listCachedMatches(storage: Storage | null = safeStorage()): CachedMatchIndexItem[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(OFFLINE_INDEX_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CachedMatchIndexItem[]) : [];
  } catch {
    return [];
  }
}

export function removeCachedScorecard(
  matchId: string,
  storage: Storage | null = safeStorage()
): void {
  if (!storage || !matchId) return;
  try {
    storage.removeItem(`${OFFLINE_SNAPSHOT_PREFIX}${matchId}`);
    const next = listCachedMatches(storage).filter((m) => m.matchId !== matchId);
    storage.setItem(OFFLINE_INDEX_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
}

export function formatSyncTimestamp(iso: string | null | undefined): string {
  if (!iso) return 'Unknown sync time';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Unknown sync time';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
