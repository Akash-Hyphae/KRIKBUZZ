import { env } from '../config/env.ts';
import type {
  BallEvent,
  InningsSummary,
  MatchCategory,
  MatchDetailedStatus,
  MatchRecord,
  PlayingXITeam,
  ProviderScoreItem,
  ProviderTeamInfo,
  SeriesRecord,
} from '../types/cricket.ts';

interface CricApiEnvelope<T> {
  status: 'success' | 'failure';
  reason?: string;
  data?: T;
  info?: {
    hitsToday?: number;
    hitsUsed?: number;
    hitsLimit?: number;
    credits?: number;
    totalRows?: number;
  };
  creditsLeft?: number;
}

export interface CricApiMatchRaw {
  id: string;
  name: string;
  matchType?: string;
  status?: string;
  venue?: string;
  date?: string;
  dateTimeGMT?: string;
  teams?: string[];
  teamInfo?: ProviderTeamInfo[];
  score?: ProviderScoreItem[];
  series_id?: string;
  series?: string;
  fantasyEnabled?: boolean;
  bbbEnabled?: boolean;
  hasSquad?: boolean;
  matchStarted?: boolean;
  matchEnded?: boolean;
  tossWinner?: string;
  tossChoice?: string;
}

export interface CricApiScorecardRaw extends CricApiMatchRaw {
  scorecard?: Array<{
    inning?: string;
    batting?: Array<{
      batsman?: { id?: string; name?: string };
      'dismissal-text'?: string;
      r?: number;
      b?: number;
      '4s'?: number;
      '6s'?: number;
      sr?: number;
    }>;
    bowling?: Array<{
      bowler?: { id?: string; name?: string };
      o?: number;
      m?: number;
      r?: number;
      w?: number;
      eco?: number;
    }>;
    extras?: {
      r?: number;
      b?: number;
      lb?: number;
      w?: number;
      nb?: number;
      p?: number;
    };
  }>;
  data?: {
    batting?: Array<{
      title?: string;
      scores?: Array<{
        batsman?: string;
        'dismissal-info'?: string;
        R?: string | number;
        B?: string | number;
        '4s'?: string | number;
        '6s'?: string | number;
        SR?: string | number;
      }>;
    }>;
    bowling?: Array<{
      title?: string;
      scores?: Array<{
        bowler?: string;
        O?: string | number;
        M?: string | number;
        R?: string | number;
        W?: string | number;
        ECO?: string | number;
        '0s'?: string | number;
      }>;
    }>;
  };
}

export interface CricApiSquadTeamRaw {
  teamName: string;
  shortname?: string;
  players?: Array<{
    id?: string;
    name: string;
    role?: string;
    battingStyle?: string;
    bowlingStyle?: string;
  }>;
}

export interface CricApiBbbRaw {
  bbb?: Array<{
    id?: string | number;
    over?: number;
    ball?: number;
    inning?: number;
    bowler?: { id?: string; name?: string } | string;
    batsman?: { id?: string; name?: string } | string;
    nonStriker?: { id?: string; name?: string } | string;
    runs?: number;
    extras?: number;
    extraType?: string;
    scorecard?: string;
    description?: string;
    commentary?: string;
    isBoundary?: boolean;
    isWicket?: boolean;
    wicketType?: string;
    timestamp?: string;
  }>;
}

export class CricketApiError extends Error {
  constructor(
    public kind: 'missing_key' | 'rate_limited' | 'unsupported' | 'unavailable',
    message: string
  ) {
    super(message);
    this.name = 'CricketApiError';
  }
}

export function isCricketApiConfigured(): boolean {
  return Boolean((process.env.CRICKET_API_KEY || env.cricketApiKey || '').trim());
}

function getApiKey(): string {
  return (process.env.CRICKET_API_KEY || env.cricketApiKey || '').trim();
}

export function classifyMatchStatus(raw: CricApiMatchRaw): {
  detailedStatus: MatchDetailedStatus;
  bucketStatus: 'live' | 'completed' | 'upcoming';
} {
  const s = (raw.status || '').toLowerCase().trim();
  const ended = Boolean(raw.matchEnded);
  const started = Boolean(raw.matchStarted);

  if (/\babandoned\b|\bno result\b/.test(s)) {
    return { detailedStatus: 'ABANDONED', bucketStatus: 'completed' };
  }
  if (/\bcancelled\b|\bcanceled\b|\bcalled off\b/.test(s)) {
    return { detailedStatus: 'CANCELLED', bucketStatus: 'completed' };
  }
  if (ended || /\bwon by\b|\bmatch tied\b|\bmatch drawn\b|\bdraw\b|\bresult\b/.test(s)) {
    return { detailedStatus: 'COMPLETED', bucketStatus: 'completed' };
  }
  if (/\bstumps\b|\bend of day\b|\bday \d+ ends\b/.test(s)) {
    return { detailedStatus: 'STUMPS', bucketStatus: 'live' };
  }
  if (/\binnings break\b|\bbreak between innings\b/.test(s)) {
    return { detailedStatus: 'INNINGS BREAK', bucketStatus: 'live' };
  }
  if (/\blunch\b/.test(s)) {
    return { detailedStatus: 'LUNCH BREAK', bucketStatus: 'live' };
  }
  if (/\btea\b/.test(s)) {
    return { detailedStatus: 'TEA BREAK', bucketStatus: 'live' };
  }
  if (/\bdelay\b|\brain\b|\bwet outfield\b|\bbad light\b|\btoss delayed\b/.test(s)) {
    return { detailedStatus: 'DELAYED', bucketStatus: started ? 'live' : 'upcoming' };
  }
  if (
    !started ||
    /\bmatch not started\b|\bnot started\b|\byet to begin\b|\bupcoming\b|\bscheduled\b|\btoss\b/.test(s)
  ) {
    // Never classify a match as LIVE simply because start time has passed.
    return { detailedStatus: 'UPCOMING', bucketStatus: 'upcoming' };
  }
  return { detailedStatus: 'LIVE', bucketStatus: 'live' };
}

function normalizeFormat(matchType?: string): string {
  const mt = (matchType || '').toLowerCase().trim();
  if (mt === 'test') return 'TEST';
  if (mt === 'odi') return 'ODI';
  if (mt === 't20i') return 'T20I';
  if (mt === 't20') return 'T20';
  return mt ? mt.toUpperCase() : 'UNKNOWN';
}

function inferCategory(raw: CricApiMatchRaw): MatchCategory {
  const text = `${raw.name || ''} ${raw.series || ''} ${(raw.teams || []).join(' ')}`.toLowerCase();
  if (/\bwomen\b|\bwbbl\b|\bwpl\b|\bwt20\b|\bwodi\b/.test(text)) return 'women';
  if (/\bipl\b|\bbbl\b|\bpsl\b|\bcpl\b|\bsa20\b|\bilt20\b|\bhundred\b|\bblaze\b|\bmlc\b|\bt20 blast\b/.test(text)) {
    return 'league';
  }
  if (/\btest\b|\bodi\b|\bt20i\b|\binternational\b/.test(text)) return 'international';
  if (/\branji\b|\bshield\b|\bcounty\b|\bdomestic\b|\bplunket\b|\btrophy\b|\bcup\b/.test(text)) {
    return 'domestic';
  }
  return 'other';
}

function shortCode(name: string, shortname?: string): string {
  if (shortname && shortname.trim()) return shortname.trim().toUpperCase().slice(0, 6);
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) {
    return parts
      .map((p) => p[0])
      .join('')
      .toUpperCase()
      .slice(0, 4);
  }
  return name.slice(0, 3).toUpperCase();
}

export function mapRawMatchToRecord(raw: CricApiMatchRaw, syncedAt: string): MatchRecord {
  const { detailedStatus, bucketStatus } = classifyMatchStatus(raw);
  const homeName = raw.teams?.[0] || raw.teamInfo?.[0]?.name || 'TBD';
  const awayName = raw.teams?.[1] || raw.teamInfo?.[1]?.name || 'TBD';
  const homeInfo = raw.teamInfo?.find((t) => t.name === homeName) || raw.teamInfo?.[0];
  const awayInfo = raw.teamInfo?.find((t) => t.name === awayName) || raw.teamInfo?.[1];
  const homeCode = shortCode(homeName, homeInfo?.shortname);
  const awayCode = shortCode(awayName, awayInfo?.shortname);
  const scores = Array.isArray(raw.score) ? raw.score : [];
  const latestScore = scores[scores.length - 1];
  const isHomeBatting = latestScore
    ? latestScore.inning.toLowerCase().includes(homeName.toLowerCase())
    : true;

  const format = normalizeFormat(raw.matchType);
  const hasBbb = Boolean(raw.bbbEnabled);
  const isLive = bucketStatus === 'live';

  const safeId = `real-${String(raw.id).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 56)}`;

  return {
    id: safeId,
    title: raw.name || `${homeName} vs ${awayName}`,
    series: raw.series || raw.name?.split(',')[1]?.trim() || 'International / Domestic Fixture',
    seriesId: raw.series_id || null,
    venue: raw.venue || 'Venue TBA',
    format,
    category: inferCategory(raw),
    status: bucketStatus,
    detailedStatus,
    rawStatusText: raw.status || '',
    matchStarted: Boolean(raw.matchStarted),
    matchEnded: Boolean(raw.matchEnded),
    dateTimeGMT: raw.dateTimeGMT || (raw.date ? `${raw.date}T00:00:00Z` : null),
    resultText: bucketStatus === 'completed' ? raw.status || null : null,
    isDemo: false,
    source: 'real',
    provider: 'cricketdata',
    externalMatchId: String(raw.id),
    lastSyncedAt: syncedAt,
    dataFreshness: isLive ? 'live' : 'cached',
    disclaimer: '',
    day: 1,
    session: 'Morning',
    toss:
      raw.tossWinner && raw.tossChoice
        ? `${raw.tossWinner} won the toss and opted to ${raw.tossChoice}`
        : '',
    target: null,
    currentInnings: Math.min(4, Math.max(1, scores.length || 1)) as 1 | 2 | 3 | 4,
    teams: {
      home: {
        code: homeCode,
        name: homeName,
        shortName: homeCode,
        img: homeInfo?.img,
        players: [],
        bowlers: [],
      },
      away: {
        code: awayCode,
        name: awayName,
        shortName: awayCode,
        img: awayInfo?.img,
        players: [],
        bowlers: [],
      },
    },
    teamInfo: raw.teamInfo || [],
    providerScores: scores,
    playingXI: [],
    capabilities: {
      scorecard: Boolean(raw.matchStarted || raw.matchEnded),
      squad: Boolean(raw.hasSquad),
      ballByBall: hasBbb,
      predictions: false, // Enabled only when timely verified ball-by-ball stream confirms fair over locking
      commentary: hasBbb,
      analytics: Boolean(raw.matchStarted || raw.matchEnded),
    },
    predictionsDisabledReason: hasBbb
      ? 'Predictions stay locked until verified delivery latency confirms fair over start timing.'
      : 'This match does not provide real-time ball-by-ball updates on the current API plan, so over predictions are unavailable.',
    battingTeamCode: isHomeBatting ? homeCode : awayCode,
    bowlingTeamCode: isHomeBatting ? awayCode : homeCode,
    striker: '',
    nonStriker: '',
    currentBowler: '',
    lastBowler: '',
    nextBatterIndex: 0,
    latestSeq: 0,
    totalLegalBallsCurrent: latestScore ? Math.floor(latestScore.o) * 6 + Math.round((latestScore.o % 1) * 10) : 0,
    currentOverNumber: latestScore ? Math.floor(latestScore.o) + 1 : 1,
    currentOverStarted: latestScore ? latestScore.o > 0 : false,
    pitchNotes: '',
    inningsHistory: [],
    updatedAt: syncedAt,
  };
}

export function mapScorecardToInnings(raw: CricApiScorecardRaw, match: MatchRecord): InningsSummary[] {
  if (Array.isArray(raw.scorecard) && raw.scorecard.length > 0) {
    return raw.scorecard.slice(0, 4).map((inn, idx) => {
      const inningLabel = inn.inning || `Innings ${idx + 1}`;
      const isHome = inningLabel.toLowerCase().includes(match.teams.home.name.toLowerCase());
      const battingTeam = isHome ? match.teams.home.name : match.teams.away.name;
      const bowlingTeam = isHome ? match.teams.away.name : match.teams.home.name;
      const provScore = match.providerScores?.[idx];

      const batting = (inn.batting || []).map((b, bIdx) => {
        const dismissal = b['dismissal-text'] || 'not out';
        const isOut = dismissal.toLowerCase() !== 'not out' && dismissal.toLowerCase() !== 'batting';
        return {
          name: b.batsman?.name || 'Batter',
          runs: Number(b.r || 0),
          balls: Number(b.b || 0),
          fours: Number(b['4s'] || 0),
          sixes: Number(b['6s'] || 0),
          strikeRate: Number(b.sr || 0),
          isOut,
          dismissalText: dismissal,
          battingOrder: bIdx + 1,
        };
      });

      const bowling = (inn.bowling || []).map((bw) => {
        const oversNum = Number(bw.o || 0);
        const legalBalls = Math.floor(oversNum) * 6 + Math.round((oversNum % 1) * 10);
        return {
          name: bw.bowler?.name || 'Bowler',
          overs: String(bw.o ?? '0.0'),
          legalBalls,
          maidens: Number(bw.m || 0),
          runs: Number(bw.r || 0),
          wickets: Number(bw.w || 0),
          economy: Number(bw.eco || 0),
          dots: 0,
        };
      });

      const totalRuns = provScore?.r ?? batting.reduce((s, x) => s + x.runs, 0) + Number(inn.extras?.r || 0);
      const wickets = provScore?.w ?? batting.filter((x) => x.isOut).length;
      const oversNum = provScore?.o ?? 0;
      const legalBalls = Math.floor(oversNum) * 6 + Math.round((oversNum % 1) * 10);
      const runRate = legalBalls > 0 ? Number(((totalRuns * 6) / legalBalls).toFixed(2)) : 0;
      const topBat = [...batting].sort((a, b) => b.runs - a.runs)[0];
      const topBowl = [...bowling].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0];

      return {
        innings: (idx + 1) as 1 | 2 | 3 | 4,
        battingTeam,
        bowlingTeam,
        runs: totalRuns,
        wickets,
        legalBalls,
        overs: String(oversNum.toFixed(1)),
        runRate,
        extrasTotal: Number(inn.extras?.r || 0),
        extrasBreakdown: {
          wides: Number(inn.extras?.w || 0),
          noballs: Number(inn.extras?.nb || 0),
          byes: Number(inn.extras?.b || 0),
          legbyes: Number(inn.extras?.lb || 0),
        },
        completed: Boolean(match.matchEnded) || idx < (raw.scorecard?.length || 1) - 1,
        batting,
        bowling,
        fallOfWickets: [],
        partnerships: [],
        topBatter: topBat ? { name: topBat.name, runs: topBat.runs, balls: topBat.balls } : undefined,
        topBowler: topBowl ? { name: topBowl.name, wickets: topBowl.wickets, runs: topBowl.runs } : undefined,
      };
    });
  }

  return [];
}

export function mapBbbToBalls(
  raw: CricApiBbbRaw,
  match: MatchRecord,
  syncedAt: string
): Array<Omit<BallEvent, 'seq'>> {
  const list = Array.isArray(raw.bbb) ? raw.bbb : [];
  if (list.length === 0) return [];

  return list.map((item, idx) => {
    const overNumber = Math.max(1, Number(item.over || 0) + 1);
    const ballInOver = Math.min(6, Math.max(1, Number(item.ball || 1)));
    const innings = Math.min(4, Math.max(1, Number(item.inning || match.currentInnings))) as 1 | 2 | 3 | 4;
    const batter = typeof item.batsman === 'string' ? item.batsman : item.batsman?.name || 'Batter';
    const nonStriker =
      typeof item.nonStriker === 'string' ? item.nonStriker : item.nonStriker?.name || '';
    const bowler = typeof item.bowler === 'string' ? item.bowler : item.bowler?.name || 'Bowler';
    const totalRuns = Number(item.runs || 0);
    const extras = Number(item.extras || 0);
    const rawExtra = String(item.extraType || 'none').toLowerCase();
    const extraType: BallEvent['extraType'] =
      rawExtra.includes('wide')
        ? 'wide'
        : rawExtra.includes('no')
          ? 'noball'
          : rawExtra.includes('leg')
            ? 'legbye'
            : rawExtra.includes('bye')
              ? 'bye'
              : 'none';
    const legalBall = extraType !== 'wide' && extraType !== 'noball';
    const runsOffBat = Math.max(0, totalRuns - extras);
    const [scoreRunsRaw, scoreWktsRaw] = String(item.scorecard || '0/0').split('/');
    const scoreRuns = Number(scoreRunsRaw) || 0;
    const scoreWkts = Number(scoreWktsRaw) || 0;
    const legalBalls = (overNumber - 1) * 6 + ballInOver;
    const oversDisplay = `${Math.max(0, overNumber - 1)}.${ballInOver}`;

    return {
      matchId: match.id,
      innings,
      overNumber,
      ballInOver,
      legalBall,
      oversDisplay,
      batter,
      nonStriker,
      bowler,
      battingTeam: match.teams.home.code === match.battingTeamCode ? match.teams.home.name : match.teams.away.name,
      bowlingTeam: match.teams.home.code === match.bowlingTeamCode ? match.teams.home.name : match.teams.away.name,
      runsOffBat: Math.min(6, runsOffBat),
      extras,
      extraType,
      totalRuns,
      isWicket: Boolean(item.isWicket),
      wicketType: undefined,
      dismissedBatter: item.isWicket ? batter : undefined,
      line: 'off',
      length: 'good',
      shotZone: 'none',
      speedKph: 0,
      control: !item.isWicket,
      session: 'Morning',
      day: match.day || 1,
      scoreAfter: {
        runs: scoreRuns,
        wickets: scoreWkts,
        legalBalls,
        overs: oversDisplay,
        runRate: legalBalls > 0 ? Number(((scoreRuns * 6) / legalBalls).toFixed(2)) : 0,
      },
      commentary: item.description || item.commentary || `${bowler} to ${batter}, ${totalRuns} run(s).`,
      commentarySource: 'provider',
      externalBallId: `${match.externalMatchId}:${innings}:${overNumber}.${ballInOver}:${item.id ?? idx}`,
      hasCoordinates: false,
      timestamp: item.timestamp || syncedAt,
    };
  });
}

class CricketDataProvider {
  public lastCreditsLeft: number | null = null;

  private async request<T>(
    endpoint: string,
    params: Record<string, string | number> = {},
    retries = 2
  ): Promise<CricApiEnvelope<T>> {
    const apiKey = getApiKey();
    if (!apiKey) {
      throw new CricketApiError(
        'missing_key',
        'CRICKET_API_KEY is not configured. Add it in Google AI Studio Secrets to enable live real-world cricket data.'
      );
    }

    const url = new URL(`${env.cricketApiBaseUrl}/${endpoint}`);
    url.searchParams.set('apikey', apiKey);
    for (const [k, v] of Object.entries(params)) {
      url.searchParams.set(k, String(v));
    }

    let lastErr: Error | null = null;
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8_000);
      try {
        const res = await fetch(url.toString(), {
          signal: controller.signal,
          headers: { Accept: 'application/json' },
        });
        clearTimeout(timer);

        if (res.status === 429) {
          throw new CricketApiError('rate_limited', 'Cricket API rate limit exceeded.');
        }
        if (!res.ok) {
          throw new CricketApiError('unavailable', `Cricket API returned HTTP ${res.status}.`);
        }

        const json = (await res.json()) as CricApiEnvelope<T>;
        if (typeof json.creditsLeft === 'number') {
          this.lastCreditsLeft = json.creditsLeft;
        } else if (json.info && typeof json.info.hitsLimit === 'number' && typeof json.info.hitsToday === 'number') {
          this.lastCreditsLeft = Math.max(0, json.info.hitsLimit - json.info.hitsToday);
        }

        if (json.status === 'failure') {
          const reason = (json.reason || 'Provider returned failure status.').toLowerCase();
          if (reason.includes('limit') || reason.includes('quota') || reason.includes('hits')) {
            throw new CricketApiError('rate_limited', json.reason || 'Cricket API quota exceeded.');
          }
          if (reason.includes('apikey') || reason.includes('invalid key') || reason.includes('auth')) {
            throw new CricketApiError('missing_key', 'Cricket API rejected CRICKET_API_KEY.');
          }
          if (reason.includes('plan') || reason.includes('not available') || reason.includes('unsupported')) {
            throw new CricketApiError('unsupported', json.reason || 'Endpoint unavailable on current API plan.');
          }
          throw new CricketApiError('unavailable', json.reason || 'Cricket API request failed.');
        }

        return json;
      } catch (err) {
        clearTimeout(timer);
        if (err instanceof CricketApiError && (err.kind === 'rate_limited' || err.kind === 'missing_key' || err.kind === 'unsupported')) {
          throw err;
        }
        lastErr = err as Error;
        if (attempt < retries) {
          const backoffMs = 400 * Math.pow(2, attempt);
          await new Promise((r) => setTimeout(r, backoffMs));
        }
      }
    }

    throw new CricketApiError(
      'unavailable',
      lastErr?.message || 'Unable to reach CricketData API.'
    );
  }

  async fetchCurrentMatches(offset = 0): Promise<CricApiMatchRaw[]> {
    const res = await this.request<CricApiMatchRaw[]>('currentMatches', { offset });
    return Array.isArray(res.data) ? res.data : [];
  }

  async fetchMatches(offset = 0): Promise<CricApiMatchRaw[]> {
    const res = await this.request<CricApiMatchRaw[]>('matches', { offset });
    return Array.isArray(res.data) ? res.data : [];
  }

  async fetchSeries(offset = 0): Promise<SeriesRecord[]> {
    const res = await this.request<Array<Record<string, unknown>>>('series', { offset });
    const now = new Date().toISOString();
    const list = Array.isArray(res.data) ? res.data : [];
    return list.map((s) => ({
      id: String(s.id || s.name || Math.random()),
      name: String(s.name || 'Unnamed Series'),
      startDate: String(s.startDate || ''),
      endDate: String(s.endDate || ''),
      odi: Number(s.odi || 0),
      t20: Number(s.t20 || 0),
      test: Number(s.test || 0),
      squads: s.squads !== undefined ? Number(s.squads) : undefined,
      matches: Number(s.matches || 0),
      provider: 'cricketdata',
      lastSyncedAt: now,
    }));
  }

  async fetchMatchInfo(externalMatchId: string): Promise<CricApiMatchRaw | null> {
    const res = await this.request<CricApiMatchRaw>('match_info', { id: externalMatchId }, 1);
    return res.data || null;
  }

  async fetchMatchScorecard(externalMatchId: string): Promise<CricApiScorecardRaw | null> {
    const res = await this.request<CricApiScorecardRaw>('match_scorecard', { id: externalMatchId }, 1);
    return res.data || null;
  }

  async fetchMatchSquad(externalMatchId: string): Promise<PlayingXITeam[]> {
    const res = await this.request<CricApiSquadTeamRaw[]>('match_squad', { id: externalMatchId }, 1);
    const list = Array.isArray(res.data) ? res.data : [];
    return list.map((t) => ({
      teamName: t.teamName,
      shortname: t.shortname,
      players: (t.players || []).map((p) => ({
        id: p.id,
        name: p.name,
        role: p.role,
        battingStyle: p.battingStyle,
        bowlingStyle: p.bowlingStyle,
      })),
    }));
  }

  async fetchMatchBbb(externalMatchId: string): Promise<CricApiBbbRaw | null> {
    const res = await this.request<CricApiBbbRaw>('match_bbb', { id: externalMatchId }, 0);
    return res.data || null;
  }
}

export const cricketApiProvider = new CricketDataProvider();
