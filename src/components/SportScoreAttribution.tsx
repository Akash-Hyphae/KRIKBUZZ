import React from 'react';
import { ExternalLink } from 'lucide-react';

export const SportScoreAttribution: React.FC<{
  className?: string;
  compact?: boolean;
}> = ({ className = '', compact = false }) => (
  <a
    href="https://sportscore.com/"
    target="_blank"
    rel="noopener noreferrer"
    className={`inline-flex items-center gap-1 text-[#777C76] hover:text-[#173F32] transition-colors ${
      compact ? 'text-[10px]' : 'text-[11px]'
    } ${className}`}
  >
    <span>Powered by SportScore</span>
    <ExternalLink className={compact ? 'w-2.5 h-2.5' : 'w-3 h-3'} aria-hidden="true" />
  </a>
);
