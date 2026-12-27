import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { formatUpdatedAgo } from '../lib/formatters.ts';
import type { CricketApiStatus } from '../types.ts';

export const ApiStatusBanner: React.FC<{
  status: CricketApiStatus | null;
  syncing: boolean;
  onRetry: () => void;
}> = ({ status, syncing, onRetry }) => {
  if (!status || status.status === 'ok') return null;

  const isMissingKey = status.status === 'missing_key';
  const isRateLimited = status.status === 'rate_limited';
  const providerLabel = status.provider === 'sportscore' ? 'SportScore' : 'CricketData';

  return (
    <div
      role="status"
      className="bg-[#FFFFFF] border border-[#B18A50] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
    >
      <div className="flex items-start gap-3">
        <AlertTriangle className="w-5 h-5 text-[#A52B32] shrink-0 mt-0.5" />
        <div className="space-y-1">
          <p className="text-sm font-semibold text-[#202923]">
            {isMissingKey
              ? `${providerLabel} API Key Required`
              : isRateLimited
                ? `${providerLabel} Rate Limit Reached`
                : `${providerLabel} Feed Temporarily Unavailable`}
          </p>
          <p className="text-xs text-[#777C76] leading-relaxed">
            {status.message}
            {status.usingCachedData && status.lastSuccessAt
              ? ` Showing cached verified data from ${formatUpdatedAgo(status.lastSuccessAt)} (potentially outdated).`
              : ''}
          </p>
        </div>
      </div>

      <button
        type="button"
        onClick={onRetry}
        disabled={syncing}
        className="h-9 px-4 border border-[#173F32] text-[#173F32] hover:bg-[#EEEAE0] text-xs font-medium inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
      >
        <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
        {syncing ? 'Checking...' : 'Retry Sync'}
      </button>
    </div>
  );
};

