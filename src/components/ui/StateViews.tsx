import React from 'react';
import { RefreshCw, WifiOff } from 'lucide-react';
import type { SocketConnectionState } from '../../hooks/useMatchSocket.ts';

export const PageSkeleton: React.FC = () => (
  <div className="space-y-6" aria-busy="true" aria-label="Loading content">
    <div className="h-52 bg-[#EEEAE0] animate-pulse border border-[#DCD6C8]" />
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <div className="lg:col-span-8 h-72 bg-[#EEEAE0] animate-pulse border border-[#DCD6C8]" />
      <div className="lg:col-span-4 h-72 bg-[#EEEAE0] animate-pulse border border-[#DCD6C8]" />
    </div>
  </div>
);

export const ErrorState: React.FC<{
  title?: string;
  message: string;
  onRetry?: () => void;
}> = ({ title = 'Unable to load match data', message, onRetry }) => (
  <div
    role="alert"
    className="bg-[#FFFFFF] border border-[#DCD6C8] p-10 text-center max-w-xl mx-auto space-y-4"
  >
    <p className="text-xs font-medium text-[#A52B32]">Connection notice</p>
    <h2 className="text-2xl font-semibold text-[#16211C]">{title}</h2>
    <p className="text-sm text-[#56635B] leading-relaxed">{message}</p>
    {onRetry && (
      <button
        type="button"
        onClick={onRetry}
        className="h-10 px-5 bg-[#173F32] hover:bg-[#102D25] text-[#F7F5EF] text-xs font-medium inline-flex items-center gap-2 transition-colors cursor-pointer"
      >
        <RefreshCw className="w-3.5 h-3.5" />
        Retry Connection
      </button>
    )}
  </div>
);

export const EmptyState: React.FC<{
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}> = ({ title, description, actionLabel, onAction }) => (
  <div className="bg-[#FFFFFF] border border-[#DCD6C8] p-10 text-center space-y-3">
    <h3 className="text-xl font-semibold text-[#16211C]">{title}</h3>
    <p className="text-sm text-[#56635B] max-w-md mx-auto leading-relaxed">{description}</p>
    {actionLabel && onAction && (
      <button
        type="button"
        onClick={onAction}
        className="mt-2 h-10 px-5 bg-[#173F32] hover:bg-[#102D25] text-[#F7F5EF] text-xs font-medium transition-colors cursor-pointer"
      >
        {actionLabel}
      </button>
    )}
  </div>
);

export const LiveStreamIndicator: React.FC<{
  connectionState: SocketConnectionState;
  isOffline: boolean;
  lastSeq: number;
  onResync?: () => void;
}> = ({ connectionState, isOffline, lastSeq, onResync }) => {
  if (isOffline) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#A52B32] whitespace-nowrap">
        <WifiOff className="w-3.5 h-3.5" />
        Offline cache
      </span>
    );
  }

  const label =
    connectionState === 'live'
      ? 'Live broadcast'
      : connectionState === 'replaying'
        ? 'Replaying feed'
        : connectionState === 'reconnecting'
          ? 'Reconnecting'
          : connectionState === 'connecting'
            ? 'Connecting'
            : 'Paused';

  const dotColor =
    connectionState === 'live'
      ? 'bg-[#A52B32] animate-pulse'
      : connectionState === 'replaying' || connectionState === 'reconnecting'
        ? 'bg-[#B18A50] animate-pulse'
        : 'bg-[#56635B]';

  return (
    <div className="inline-flex items-center gap-2.5 text-xs whitespace-nowrap">
      <span className="inline-flex items-center gap-1.5 font-medium text-[#16211C]">
        <span className={`w-2 h-2 rounded-full ${dotColor}`} aria-hidden="true" />
        {label}
      </span>
      <span aria-hidden="true" className="text-[#DCD6C8] hidden sm:inline">·</span>
      <span className="hidden sm:inline font-mono-tabular text-[#56635B]">Seq #{lastSeq}</span>
      {onResync && connectionState !== 'live' && (
        <button
          type="button"
          onClick={onResync}
          className="text-[#173F32] font-medium hover:underline cursor-pointer"
        >
          Resync
        </button>
      )}
    </div>
  );
};

export const BallBead: React.FC<{
  label: string;
  variant: 'dot' | 'run' | 'four' | 'six' | 'wicket' | 'extra';
  size?: 'sm' | 'md';
}> = ({ label, variant, size = 'md' }) => {
  const dims = size === 'sm' ? 'w-7 h-7 text-[11px]' : 'w-9 h-9 text-xs';
  const styleMap: Record<typeof variant, string> = {
    dot: 'bg-[#EEEAE0] text-[#56635B] border border-[#DCD6C8]',
    run: 'bg-[#FFFFFF] text-[#16211C] border border-[#173F32]/40',
    four: 'bg-[#173F32] text-[#F7F5EF]',
    six: 'bg-[#B18A50] text-[#102D25]',
    wicket: 'bg-[#A52B32] text-[#FFFFFF]',
    extra: 'bg-[#FFFFFF] text-[#B18A50] border border-[#B18A50]',
  };
  return (
    <span
      className={`${dims} ${styleMap[variant]} rounded-full inline-flex items-center justify-center font-mono-tabular font-semibold shrink-0`}
    >
      {label}
    </span>
  );
};

export function getBallBeadProps(ball: {
  isWicket: boolean;
  extraType: string;
  runsOffBat: number;
  totalRuns: number;
}): { label: string; variant: 'dot' | 'run' | 'four' | 'six' | 'wicket' | 'extra' } {
  if (ball.isWicket) return { label: 'W', variant: 'wicket' };
  if (ball.extraType === 'wide') return { label: `${ball.totalRuns}wd`, variant: 'extra' };
  if (ball.extraType === 'noball') return { label: `${ball.totalRuns}nb`, variant: 'extra' };
  if (ball.extraType === 'bye') return { label: `${ball.totalRuns}b`, variant: 'extra' };
  if (ball.extraType === 'legbye') return { label: `${ball.totalRuns}lb`, variant: 'extra' };
  if (ball.runsOffBat === 6) return { label: '6', variant: 'six' };
  if (ball.runsOffBat === 4) return { label: '4', variant: 'four' };
  if (ball.runsOffBat === 0) return { label: '•', variant: 'dot' };
  return { label: String(ball.runsOffBat), variant: 'run' };
}
