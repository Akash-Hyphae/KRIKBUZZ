import type { DataFreshness, MatchDetailedStatus } from '../types.ts';

/**
 * Formats an ISO/GMT timestamp in the user's local timezone (falling back to IST Asia/Kolkata).
 */
export function formatMatchDateTime(iso?: string | null): { dateText: string; timeText: string; tzLabel: string } {
  if (!iso) return { dateText: 'Date TBA', timeText: '', tzLabel: '' };
  const normalized = /Z$|[+-]\d{2}:\d{2}$/.test(iso) ? iso : `${iso}Z`;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return { dateText: 'Date TBA', timeText: '', tzLabel: '' };

  let timeZone = 'Asia/Kolkata';
  try {
    const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (detected) timeZone = detected;
  } catch {
    timeZone = 'Asia/Kolkata';
  }

  const dateText = new Intl.DateTimeFormat(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone,
  }).format(d);

  const timeText = new Intl.DateTimeFormat(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone,
  }).format(d);

  const tzLabel = timeZone === 'Asia/Kolkata' ? 'IST' : timeZone.split('/').pop()?.replace('_', ' ') || 'Local';
  return { dateText, timeText, tzLabel };
}

export function formatUpdatedAgo(iso?: string | null): string {
  if (!iso) return 'Not yet synced';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return 'Unknown';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 15) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return formatMatchDateTime(iso).dateText;
}

export function getStatusBadgeStyle(status: MatchDetailedStatus, isDemo = false): string {
  if (isDemo) {
    return 'bg-[#B18A50]/20 text-[#6F5328] border border-[#B18A50]/50';
  }
  switch (status) {
    case 'LIVE':
      return 'bg-[#A52B32] text-[#FFFFFF]';
    case 'INNINGS BREAK':
    case 'LUNCH BREAK':
    case 'TEA BREAK':
    case 'STUMPS':
      return 'bg-[#173F32] text-[#F7F5EF]';
    case 'DELAYED':
      return 'bg-[#B18A50]/25 text-[#5D441B] border border-[#B18A50]/60';
    case 'ABANDONED':
    case 'CANCELLED':
      return 'bg-[#EEEAE0] text-[#777C76] border border-[#DCD6C8]';
    case 'COMPLETED':
      return 'bg-[#102D25]/10 text-[#173F32] border border-[#DCD6C8]';
    case 'UPCOMING':
    default:
      return 'bg-[#F7F5EF] text-[#202923] border border-[#DCD6C8]';
  }
}

export function getFreshnessLabel(freshness?: DataFreshness): string {
  switch (freshness) {
    case 'live':
      return 'Live feed';
    case 'cached':
      return 'Cached verified data';
    case 'stale':
      return 'Potentially outdated';
    case 'unavailable':
      return 'Feed unavailable';
    case 'simulated':
      return 'Simulation';
    default:
      return 'Verified record';
  }
}
