export type UserRole = 'fan' | 'admin';

export interface UserRecord {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  favoriteTeam?: string;
  createdAt: string;
}

export interface SafeUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  favoriteTeam?: string;
  createdAt: string;
}

export type ExtraType = 'none' | 'wide' | 'noball' | 'bye' | 'legbye';

export type WicketType =
  | 'bowled'
  | 'caught'
  | 'lbw'
  | 'runout'
  | 'stumped';

export type BallLine = 'off' | 'middle' | 'leg' | 'outside_off' | 'outside_leg';
export type BallLength = 'yorker' | 'full' | 'good' | 'short' | 'bouncer';
export type ShotZone =
  | 'fine_leg'
  | 'square_leg'
  | 'mid_wicket'
  | 'long_on'
  | 'straight'
  | 'long_off'
  | 'extra_cover'
  | 'point'
  | 'third_man'
  | 'none';

export interface BallEvent {
  matchId: string;
  seq: number;
  innings: 1 | 2 | 3 | 4;
  overNumber: number; // 1-indexed cricket over number (e.g., over 17 covers 16.1 to 16.6)
  ballInOver: number; // 1-6 for legal balls; retains current legal slot for extras
  legalBall: boolean;
  oversDisplay: string; // e.g., "16.4"
  batter: string;
  nonStriker: string;
  bowler: string;
  battingTeam: string;
  bowlingTeam: string;
  runsOffBat: number;
  extras: number;
  extraType: ExtraType;
  totalRuns: number;
  isWicket: boolean;
  wicketType?: WicketType;
  dismissedBatter?: string;
  fielder?: string;
  line: BallLine;
  length: BallLength;
  shotZone: ShotZone;
  speedKph: number;
  control: boolean; // false = false shot / beaten / edge
  session: 'Morning' | 'Afternoon' | 'Evening';
  day: number;
  scoreAfter: {
    runs: number;
    wickets: number;
    legalBalls: number;
    overs: string;
    runRate: number;
  };
  commentary: string;
  commentarySource: 'engine' | 'gemini' | 'provider';
  simulationCycle?: number;
  externalBallId?: string;
  hasCoordinates?: boolean;
  timestamp: string;
}

export type MatchSource = 'real' | 'simulation';

export type DataFreshness = 'live' | 'cached' | 'stale' | 'unavailable' | 'simulated';

export type MatchDetailedStatus =
  | 'LIVE'
  | 'UPCOMING'
  | 'COMPLETED'
  | 'DELAYED'
  | 'ABANDONED'
  | 'CANCELLED'
  | 'INNINGS BREAK'
  | 'STUMPS'
  | 'LUNCH BREAK'
  | 'TEA BREAK';

export type MatchCategory = 'international' | 'domestic' | 'league' | 'women' | 'other';

export interface ProviderTeamInfo {
  name: string;
  shortname?: string;
  img?: string;
}

export type CricketProviderId = 'sportscore' | 'cricketdata';

export interface ProviderIds {
  sportscore?: string;
  cricketdata?: string;
}

export interface ProviderInningsRaw {
  runs: number;
  wickets: number;
  overs: string;
  super_over?: boolean;
}

export interface ProviderScoreItem {
  r: number;
  w: number;
  o: number;
  inning: string;
  oversText?: string;
  superOver?: boolean;
}

export interface PlayingXITeam {
  teamName: string;
  shortname?: string;
  players: Array<{ id?: string; name: string; role?: string; battingStyle?: string; bowlingStyle?: string }>;
}

export interface MatchCapabilities {
  scorecard: boolean;
  squad: boolean;
  ballByBall: boolean;
  predictions: boolean;
  commentary: boolean;
  analytics: boolean;
}

export interface SeriesRecord {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  odi: number;
  t20: number;
  test: number;
  squads?: number;
  matches: number;
  provider: string;
  lastSyncedAt: string;
}

export interface ProviderMetricsSnapshot {
  id: CricketProviderId;
  name: string;
  role: 'primary' | 'fallback';
  configured: boolean;
  enabled: boolean;
  status: 'ok' | 'missing_key' | 'rate_limited' | 'circuit_open' | 'unavailable';
  message: string;
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  lastError: string | null;
  dailyBudget: number | null;
  localRequestsToday: number;
  providerConfirmedHitsToday: number | null;
  providerConfirmedLimit: number | null;
  providerCreditsLeft: number | null;
  remainingBudget: number | null;
  quotaSource: 'local_estimate' | 'provider_confirmed' | 'unbounded';
  failedRequests: number;
  rateLimitErrors: number;
  consecutiveFailures: number;
  avgLatencyMs: number | null;
  lastLatencyMs: number | null;
  retryAfterUntil: string | null;
  circuitState: 'closed' | 'open' | 'half_open';
  circuitOpenUntil: string | null;
  attributionName: string;
  attributionUrl: string;
}

export interface CricketCacheMetrics {
  hits: number;
  misses: number;
  hitRatePct: number;
  coalescedRequests: number;
  memoryEntries: number;
  redisEnabled: boolean;
}

export interface CricketApiStatus {
  provider: CricketProviderId;
  primaryProvider: CricketProviderId;
  fallbackProvider: CricketProviderId;
  fallbackEnabled: boolean;
  configured: boolean;
  status: 'ok' | 'missing_key' | 'rate_limited' | 'unavailable';
  message: string;
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  nextSyncAt: string | null;
  lastError: string | null;
  creditsLeft: number | null;
  currentIntervalMs: number;
  realMatchCount: number;
  liveRealMatchCount: number;
  seriesCount: number;
  consecutiveFailures: number;
  usingCachedData: boolean;
  attributionName: string;
  attributionUrl: string;
  cache?: CricketCacheMetrics;
  providers?: {
    primary: ProviderMetricsSnapshot;
    fallback: ProviderMetricsSnapshot;
  };
}

export interface SportScoreSearchResult {
  query: string;
  provider: 'sportscore';
  teams: Array<{ name: string; slug: string; logo: string; url: string }>;
  competitions: Array<{ name: string; slug: string; logo: string; url: string }>;
  matches: MatchRecord[];
  attributionName: string;
  attributionUrl: string;
}

export interface SportScoreTeamResult {
  provider: 'sportscore';
  team: {
    name: string;
    slug: string;
    logo: string;
    country?: string;
    countryLogo?: string;
    url?: string;
  };
  squad: Array<{ name?: string; role?: string }>;
  matches: MatchRecord[];
  updated?: string | null;
  attributionName: string;
  attributionUrl: string;
}

export interface BattingLine {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  isOut: boolean;
  dismissalText: string;
  battingOrder: number;
}

export interface BowlingLine {
  name: string;
  overs: string;
  legalBalls: number;
  maidens: number;
  runs: number;
  wickets: number;
  economy: number;
  dots: number;
}

export interface FallOfWicket {
  wicketNumber: number;
  score: number;
  overs: string;
  batter: string;
  dismissalText: string;
  seq: number;
}

export interface Partnership {
  number: number;
  batter1: string;
  batter2: string;
  runs: number;
  balls: number;
  startedAtScore: number;
  active: boolean;
}

export interface InningsSummary {
  innings: 1 | 2 | 3 | 4;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  extrasTotal: number;
  extrasBreakdown: {
    wides: number;
    noballs: number;
    byes: number;
    legbyes: number;
  };
  declared?: boolean;
  completed: boolean;
  batting: BattingLine[];
  bowling: BowlingLine[];
  fallOfWickets: FallOfWicket[];
  partnerships: Partnership[];
  topBatter?: { name: string; runs: number; balls: number };
  topBowler?: { name: string; wickets: number; runs: number };
}

export interface TeamInfo {
  code: string;
  name: string;
  shortName: string;
  img?: string;
  players: string[];
  bowlers: string[];
}

export interface SessionRecord {
  day: number;
  session: 'Morning' | 'Afternoon' | 'Evening';
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  status: 'completed' | 'active' | 'upcoming';
  dominantTeam: string;
}

export interface OverMomentumPoint {
  overNumber: number;
  runs: number;
  wickets: number;
  cumulativeRuns: number;
  runRate: number;
  momentumScore: number; // -100 (bowling team) to +100 (batting team)
  winProbBatting?: number; // Present ONLY in simulation Demo Arena; omitted for real-world analytics
  pressureIndex: number; // 0..100
}

export interface MatchDNA {
  controlPct: number;
  boundaryPct: number;
  dotBallPct: number;
  strikeRotationPct: number;
  aggressionIndex: number;
  disciplineIndex: number;
  phaseRunRates: Array<{ phase: string; runRate: number; wickets: number; balls: number }>;
  shotDistribution: Array<{ zone: string; label: string; runs: number; balls: number }>;
  lengthDistribution: Array<{ length: string; balls: number; runs: number; wickets: number }>;
  lineDistribution: Array<{ line: string; balls: number; runs: number; wickets: number }>;
  hasShotData?: boolean;
  hasPitchData?: boolean;
  momentumExplanation?: string;
}

export interface MatchRecord {
  id: string;
  title: string;
  series: string;
  seriesId?: string | null;
  venue: string;
  format: string; // 'TEST' | 'ODI' | 'T20' | 'T20I' | etc.
  category?: MatchCategory;
  status: 'live' | 'completed' | 'upcoming';
  detailedStatus: MatchDetailedStatus;
  rawStatusText?: string;
  matchStarted?: boolean;
  matchEnded?: boolean;
  dateTimeGMT?: string | null;
  resultText?: string | null;
  isDemo: boolean;
  source: MatchSource;
  provider: string;
  externalMatchId: string | null;
  providerIds?: ProviderIds;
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
  homeInningsRaw?: ProviderInningsRaw[];
  awayInningsRaw?: ProviderInningsRaw[];
  lastSyncedAt: string | null;
  dataFreshness: DataFreshness;
  disclaimer: string;
  day: number;
  session: 'Morning' | 'Afternoon' | 'Evening';
  toss: string;
  target: number | null;
  currentInnings: 1 | 2 | 3 | 4;
  teams: {
    home: TeamInfo;
    away: TeamInfo;
  };
  teamInfo?: ProviderTeamInfo[];
  providerScores?: ProviderScoreItem[];
  playingXI?: PlayingXITeam[];
  capabilities?: MatchCapabilities;
  predictionsDisabledReason?: string | null;
  battingTeamCode: string;
  bowlingTeamCode: string;
  striker: string;
  nonStriker: string;
  currentBowler: string;
  lastBowler: string;
  nextBatterIndex: number;
  latestSeq: number;
  totalLegalBallsCurrent: number;
  currentOverNumber: number; // 1-indexed over currently underway or next to start
  currentOverStarted: boolean; // locks predictions for currentOverNumber once first ball bowled
  simulationCycle?: number;
  pitchNotes: string;
  inningsHistory: InningsSummary[];
  updatedAt: string;
}

export type PredictionBucket = '0-5' | '6-10' | '11+';

export interface PredictionRecord {
  id: string;
  matchId: string;
  innings: 1 | 2 | 3 | 4;
  userId: string;
  userName: string;
  overNumber: number;
  bucket: PredictionBucket;
  status: 'pending' | 'scored';
  pointsAwarded: 0 | 3 | 10;
  actualRuns?: number;
  actualBucket?: PredictionBucket;
  hitType?: 'exact' | 'adjacent' | 'miss';
  resultLabel?: string;
  createdAt: string;
  scoredAt?: string;
  simulationCycle?: number;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  userName: string;
  totalPoints: number;
  exactHits: number;
  adjacentHits: number;
  misses: number;
  totalPredictions: number;
  accuracyPct: number;
  currentStreak: number;
  bestStreak: number;
}

export interface ChatMessageRecord {
  id: string;
  matchId: string;
  userId: string;
  userName: string;
  userRole: UserRole;
  text: string;
  overLabel: string;
  reportCount?: number;
  moderationSource?: 'rules' | 'gemini';
  createdAt: string;
}

export interface ChatReportRecord {
  id: string;
  matchId: string;
  messageId: string;
  reportedUserId: string;
  reportedUserName: string;
  reporterUserId: string;
  reporterUserName: string;
  reason: 'abuse' | 'spam' | 'harassment' | 'off_topic';
  messageSnapshot: string;
  createdAt: string;
}

export interface ChatMuteRecord {
  id: string;
  matchId: string;
  scope: 'personal' | 'admin';
  mutedUserId: string;
  mutedUserName: string;
  actorUserId: string;
  reason?: string;
  expiresAt: string | null; // null = permanent until unmuted
  createdAt: string;
}

export interface MomentRecord {
  id: string;
  matchId: string;
  seq: number;
  type: 'wicket' | 'boundary' | 'six' | 'milestone' | 'over';
  headline: string;
  summary: string;
  scoreLabel: string;
  oversDisplay: string;
  batter: string;
  bowler: string;
  createdAt: string;
  shares: number;
}

export interface FanPulseState {
  matchId: string;
  votes: {
    battingDominance: number;
    bowlingPressure: number;
    balancedContest: number;
  };
  cheers: {
    applause: number;
    wicketRoar: number;
    boundaryBell: number;
  };
  updatedAt: string;
}

export interface AuditLogRecord {
  id: string;
  type: 'moderation_block' | 'rate_limit' | 'admin_action' | 'auth_signup' | 'admin_setup' | 'ai_query';
  actor: string;
  detail: string;
  createdAt: string;
}

export interface MatchSnapshotResponse {
  match: MatchRecord;
  currentInnings: InningsSummary;
  previousInnings: InningsSummary | null;
  recentBalls: BallEvent[];
  sessions: SessionRecord[];
  momentum: OverMomentumPoint[];
  dna: MatchDNA;
  moments: MomentRecord[];
  pulse: FanPulseState;
  simulator: {
    running: boolean;
    intervalMs: number;
    tickCount: number;
    lastTickAt: string | null;
  };
  dataProvenance: {
    scores: 'actual_match_data';
    ai: 'ai_interpretation';
    whatIf: 'hypothetical_simulation';
  };
}

export interface PlayerRecord {
  id: string;
  name: string;
  teamCode: string;
  teamName: string;
  role: 'batter' | 'bowler' | 'all_rounder' | 'wicketkeeper';
  battingStyle: string;
  bowlingStyle: string;
  careerSummary: {
    matches: number;
    runs: number;
    ballsFaced: number;
    fours: number;
    sixes: number;
    wickets: number;
    legalBallsBowled: number;
    runsConceded: number;
  };
  updatedAt: string;
}

export interface CommentaryRecord {
  id: string;
  matchId: string;
  seq: number;
  innings: 1 | 2 | 3 | 4;
  oversDisplay: string;
  text: string;
  source: 'engine' | 'gemini' | 'provider';
  isHighlight: boolean;
  createdAt: string;
}

export interface FanReactionRecord {
  id: string;
  matchId: string;
  userId?: string | null;
  seq?: number | null;
  kind: 'vote' | 'cheer' | 'ball_reaction';
  key: string;
  createdAt: string;
}

export interface NotificationRecord {
  id: string;
  matchId: string;
  userId?: string | null;
  type: 'wicket' | 'milestone' | 'prediction_scored' | 'over_complete' | 'admin_alert';
  title: string;
  message: string;
  seq?: number | null;
  readBy: string[];
  createdAt: string;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasMore: boolean;
  nextCursor?: string | number | null;
}

export interface PushPreferences {
  wickets: boolean;
  matchStart: boolean;
  inningsComplete: boolean;
  matchResult: boolean;
}

export interface PushSubscriptionRecord {
  id: string;
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
  userId?: string | null;
  followedMatches: string[];
  isDemoEnabled: boolean; // Must default to false; explicit opt-in only
  preferences: PushPreferences;
  userAgent?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PushDeliveryLogRecord {
  id: string;
  matchId: string;
  eventKey: string;
  endpoint: string;
  seq?: number | null;
  createdAt: string;
}
