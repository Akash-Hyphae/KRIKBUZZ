export type {
  AuditLogRecord,
  BallEvent,
  BattingLine,
  BowlingLine,
  ChatMessageRecord,
  ChatMuteRecord,
  ChatReportRecord,
  CricketApiStatus,
  CricketCacheMetrics,
  CricketProviderId,
  DataFreshness,
  FallOfWicket,
  FanPulseState,
  InningsSummary,
  LeaderboardEntry,
  MatchCapabilities,
  MatchCategory,
  MatchDetailedStatus,
  MatchDNA,
  MatchRecord,
  MatchSnapshotResponse,
  MatchSource,
  MomentRecord,
  NotificationRecord,
  OverMomentumPoint,
  PaginationMeta,
  Partnership,
  PlayerRecord,
  PlayingXITeam,
  PredictionBucket,
  PredictionRecord,
  ProviderIds,
  ProviderInningsRaw,
  ProviderMetricsSnapshot,
  ProviderScoreItem,
  ProviderTeamInfo,
  SafeUser,
  SeriesRecord,
  SessionRecord,
  SportScoreSearchResult,
  SportScoreTeamResult,
  UserRole,
} from '../server/types/cricket.ts';

export type PageId =
  | 'home'
  | 'live'
  | 'upcoming'
  | 'results'
  | 'series'
  | 'analytics'
  | 'match'
  | 'demo'
  | 'profile'
  | 'admin';

export type MatchDetailTab =
  | 'overview'
  | 'commentary'
  | 'scorecard'
  | 'playing_xi'
  | 'analytics'
  | 'predictions'
  | 'chat'
  | 'ai';

export type DemoTab =
  | 'live'
  | 'scorecard'
  | 'commentary'
  | 'predictions'
  | 'leaderboard'
  | 'chat'
  | 'ai'
  | 'dna'
  | 'players';

export interface MatchListItem {
  id: string;
  title: string;
  series: string;
  seriesId?: string | null;
  venue: string;
  format: string;
  category?: import('../server/types/cricket.ts').MatchCategory;
  status: 'live' | 'completed' | 'upcoming';
  detailedStatus: import('../server/types/cricket.ts').MatchDetailedStatus;
  rawStatusText?: string;
  dateTimeGMT?: string | null;
  resultText?: string | null;
  isDemo: boolean;
  source: import('../server/types/cricket.ts').MatchSource;
  provider: string;
  externalMatchId: string | null;
  providerIds?: import('../server/types/cricket.ts').ProviderIds;
  slug?: string | null;
  homeLogo?: string | null;
  awayLogo?: string | null;
  homeSlug?: string | null;
  awaySlug?: string | null;
  competitionLogo?: string | null;
  competitionSlug?: string | null;
  country?: string | null;
  coverageMlive?: boolean;
  liveMinute?: string | null;
  winner?: string | null;
  homeInningsRaw?: import('../server/types/cricket.ts').ProviderInningsRaw[];
  awayInningsRaw?: import('../server/types/cricket.ts').ProviderInningsRaw[];
  lastSyncedAt: string | null;
  dataFreshness: import('../server/types/cricket.ts').DataFreshness;
  teamInfo?: import('../server/types/cricket.ts').ProviderTeamInfo[];
  providerScores?: import('../server/types/cricket.ts').ProviderScoreItem[];
  capabilities?: import('../server/types/cricket.ts').MatchCapabilities;
  day: number;
  session: 'Morning' | 'Afternoon' | 'Evening';
  liveSummary: {
    battingTeam: string;
    runs: number;
    wickets: number;
    overs: string;
    runRate: number;
  };
}

export interface RealOverviewResponse {
  success: boolean;
  apiStatus: import('../server/types/cricket.ts').CricketApiStatus;
  live: MatchListItem[];
  upcoming: MatchListItem[];
  results: MatchListItem[];
  series: import('../server/types/cricket.ts').SeriesRecord[];
  counts?: {
    live: number;
    upcoming: number;
    results: number;
    series: number;
    total: number;
  };
}

export interface AnalystResponse {
  answer: string;
  facts?: string[];
  analysis?: string | null;
  grounded: boolean;
  refused: boolean;
  citedSeqs: number[];
  dataType: 'ai_interpretation';
  aggregationSource?: 'mongodb_aggregation' | 'local_aggregation';
  source?: 'gemini' | 'verified_db_fallback';
  model: string;
  provenanceNote: string;
  dataTimestamp?: string;
}

export interface InningsSummaryAIResponse {
  matchId: string;
  innings: 1 | 2 | 3 | 4;
  battingTeam: string;
  score: string;
  overs: string;
  highlights: Array<{ title: string; detail: string; citedSeqs: number[] }>;
  dataType: 'ai_interpretation';
  source: 'gemini' | 'verified_db_fallback';
  model: string;
  generatedAt: string;
}

export interface CricketAnalystBriefing {
  focus: 'situation' | 'batting' | 'bowling' | 'tactical';
  headline: string;
  verifiedFacts: string[];
  tacticalAnalysis: string;
  trends: string[];
  disclaimer: string;
  dataType: 'ai_interpretation';
  source: 'gemini' | 'verified_db_fallback';
  model: string;
  generatedAt: string;
}

export interface WhatIfResult {
  dataType: 'hypothetical_simulation';
  disclaimer: string;
  inputs: {
    oversToSimulate: number;
    tempo: 'defensive' | 'balanced' | 'aggressive';
    extraWickets: number;
  };
  baseline: {
    runs: number;
    wickets: number;
    overs: string;
    runRate: number;
  };
  projected: {
    runs: number;
    wickets: number;
    overs: string;
    addedRuns: number;
    runRate: number;
    winProbBatting: number;
    scenarioOutcome: string;
  };
}

export interface WicketAlertPayload {
  matchId: string;
  seq: number;
  dismissedBatter?: string;
  bowler: string;
  wicketType?: string;
  score: string;
  overs: string;
  commentary: string;
}

export interface AiServiceMetrics {
  calls: number;
  successes: number;
  failures: number;
  timeouts: number;
  retries: number;
  fallbacks: number;
  lastError: string | null;
  lastLatencyMs: number | null;
}

export interface HealthResponse {
  status: string;
  service: string;
  instanceId: string;
  uptimeSeconds: number;
  storageMode: 'mongodb' | 'local-fallback';
  redisAdapter: 'connected' | 'standalone' | 'error';
  geminiConfigured: boolean;
  cricketApi?: import('../server/types/cricket.ts').CricketApiStatus;
  connectedSockets: number;
  simulator: {
    running: boolean;
    intervalMs: number;
    tickCount: number;
    lastTickAt: string | null;
  };
  adminClaimed: boolean;
  aiTelemetry?: Record<string, AiServiceMetrics>;
}
