import type {
  BattingLine,
  BowlingLine,
  InningsSummary,
  MatchCategory,
  MatchDetailedStatus,
  MatchRecord,
  ProviderInningsRaw,
  ProviderScoreItem,
} from '../../types/cricket.ts';

export interface SportScoreRawInnings {
  runs?: number | string | null;
  wickets?: number | string | null;
  overs?: number | string | null;
  super_over?: boolean;
}

export interface SportScoreScorecardBatting {
  name?: string;
  runs?: number | string;
  balls?: number | string;
  fours?: number | string;
  sixes?: number | string;
  sr?: number | string;
  out?: boolean;
  dismissal?: string;
}

export interface SportScoreScorecardBowling {
  name?: string;
  overs?: number | string;
  maidens?: number | string;
  runs?: number | string;
  wickets?: number | string;
  econ?: number | string;
}

export interface SportScoreScorecardInnings {
  inning?: number;
  team?: string;
  batting_runs?: number;
  batting_balls?: number;
  extras?: number;
  batting?: SportScoreScorecardBatting[];
  bowling?: SportScoreScorecardBowling[];
}

export interface SportScoreRawMatch {
  id?: string | number;
  home?: string;
  away?: string;
  home_logo?: string;
  away_logo?: string;
  home_slug?: string;
  away_slug?: string;
  home_score?: string | null;
  away_score?: string | null;
  home_score_text?: string | null;
  away_score_text?: string | null;
  status?: string;
  status_text?: string;
  coverage_mlive?: boolean;
  live_minute?: string | number | null;
  time?: string | null;
  competition?: string;
  competition_logo?: string;
  competition_slug?: string;
  competition_popular?: boolean;
  country?: string;
  country_slug?: string;
  country_logo?: string;
  url?: string;
  home_innings?: SportScoreRawInnings[];
  away_innings?: SportScoreRawInnings[];
  result_text?: string;
  winner?: string;
  venue?: string;
  venue_city?: string;
  scorecard?: { innings?: SportScoreScorecardInnings[] } | SportScoreScorecardInnings[] | null;
  cricket?: {
    home?: { runs?: number; wickets?: number; overs?: string | number };
    away?: { runs?: number; wickets?: number; overs?: string | number };
  } | null;
}

export function extractSportScoreSlug(urlOrSlug?: string | null): string | null {
  if (!urlOrSlug) return null;
  const trimmed = String(urlOrSlug).trim();
  const match = /\/cricket\/match\/([^/?#]+)/i.exec(trimmed);
  if (match && match[1]) {
    return match[1].replace(/\/+$/, '').toLowerCase();
  }
  if (/^[a-z0-9][a-z0-9_-]*$/i.test(trimmed)) {
    return trimmed.toLowerCase();
  }
  return null;
}

function makeTeamCode(name: string, slug?: string): string {
  const base = (slug || name || 'TBC').replace(/[^a-zA-Z]/g, '').toUpperCase();
  return (base.slice(0, 3) || 'TBC').padEnd(3, 'X');
}

function normalizeTeamToken(name: string): string {
  return String(name || '')
    .toLowerCase()
    .replace(/\b(women|men|xi|team|club|cricket)\b/g, (m) => m)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function inferFormat(competition?: string, statusText?: string): string {
  const combined = `${competition || ''} ${statusText || ''}`.toLowerCase();
  if (/\b(test|4-day|four-day|ranji|sheffield|county championship|first-class|red ball)\b/.test(combined)) {
    return 'TEST';
  }
  if (/\b(t20i|t20|twenty20|ipl|bbl|psl|cpl|sa20|ilt20|super smash|vitality blast|big bash|hundred)\b/.test(combined)) {
    return /\bt20i\b/.test(combined) || /\b(series|international)\b/.test(combined) ? 'T20I' : 'T20';
  }
  if (/\b(odi|one day|one-day|50-over|vijay hazare|list a|world cup)\b/.test(combined)) {
    return 'ODI';
  }
  return 'CRICKET';
}

export function inferCategory(competition?: string, country?: string): MatchCategory {
  const lower = `${competition || ''} ${country || ''}`.toLowerCase();
  if (/\b(women|wbbl|wpl|wt20)\b/.test(lower)) return 'women';
  if (/\b(ipl|bbl|psl|cpl|sa20|ilt20|super smash|hundred|blast|league|franchise)\b/.test(lower)) {
    return 'league';
  }
  if (/\b(ranji|vijay hazare|sheffield|county|plunket|domestic|csa 4-day|syed mushtaq)\b/.test(lower)) {
    return 'domestic';
  }
  if (/\b(test series|odi series|t20 series|icc|world cup|champions trophy|ashes|international)\b/.test(lower)) {
    return 'international';
  }
  return 'other';
}

export function classifySportScoreStatus(raw: {
  status?: string;
  status_text?: string;
  result_text?: string;
  winner?: string;
}): {
  status: 'live' | 'completed' | 'upcoming';
  detailedStatus: MatchDetailedStatus;
  matchStarted: boolean;
  matchEnded: boolean;
} {
  const s = String(raw.status || '').toLowerCase().trim();
  const txt = String(raw.status_text || '').toLowerCase().trim();
  const result = String(raw.result_text || '').toLowerCase().trim();

  if (/\b(abandon\w*|no result)\b/.test(txt) || /\babandon\w*\b/.test(s)) {
    return { status: 'completed', detailedStatus: 'ABANDONED', matchStarted: true, matchEnded: true };
  }
  if (/\b(cancel\w*|postpon\w*)\b/.test(txt) || /\b(cancel\w*|postpon\w*)\b/.test(s)) {
    return { status: 'completed', detailedStatus: 'CANCELLED', matchStarted: false, matchEnded: true };
  }
  if (
    s === 'finished' ||
    s === 'completed' ||
    s === 'ended' ||
    s === 'ft' ||
    txt === 'finished' ||
    (/\b(won by|match tied|match drawn|draw)\b/.test(result) && s !== 'live')
  ) {
    return { status: 'completed', detailedStatus: 'COMPLETED', matchStarted: true, matchEnded: true };
  }
  if (s === 'upcoming' || s === 'scheduled' || s === 'not_started' || txt === 'not started') {
    return { status: 'upcoming', detailedStatus: 'UPCOMING', matchStarted: false, matchEnded: false };
  }
  if (/\b(delay\w*|rain|wet outfield|bad light|interrupt\w*)\b/.test(txt) || s === 'delayed') {
    return { status: 'live', detailedStatus: 'DELAYED', matchStarted: true, matchEnded: false };
  }
  if (/\b(end of day|stumps)\b/.test(txt)) {
    return { status: 'live', detailedStatus: 'STUMPS', matchStarted: true, matchEnded: false };
  }
  if (/\binnings break\b/.test(txt)) {
    return { status: 'live', detailedStatus: 'INNINGS BREAK', matchStarted: true, matchEnded: false };
  }
  if (/\blunch\b/.test(txt)) {
    return { status: 'live', detailedStatus: 'LUNCH BREAK', matchStarted: true, matchEnded: false };
  }
  if (/\btea\b/.test(txt)) {
    return { status: 'live', detailedStatus: 'TEA BREAK', matchStarted: true, matchEnded: false };
  }
  if (s === 'live' || s === 'in_progress' || s === 'inprogress' || /innings|progress/.test(txt)) {
    return { status: 'live', detailedStatus: 'LIVE', matchStarted: true, matchEnded: false };
  }

  return { status: 'upcoming', detailedStatus: 'UPCOMING', matchStarted: false, matchEnded: false };
}

function parseOversToFloat(oversVal: number | string | null | undefined): number {
  const num = Number(String(oversVal ?? 0).replace(/[^\d.]/g, ''));
  return Number.isFinite(num) ? num : 0;
}

function oversToLegalBalls(oversVal: number | string | null | undefined): number {
  const str = String(oversVal ?? '0').trim();
  const [wholeStr, fracStr] = str.split('.');
  const whole = Number.parseInt(wholeStr || '0', 10) || 0;
  const balls = Number.parseInt((fracStr || '0').slice(0, 1), 10) || 0;
  return Math.max(0, whole * 6 + Math.min(5, balls));
}

function normalizeRawInnings(list?: SportScoreRawInnings[]): ProviderInningsRaw[] {
  if (!Array.isArray(list)) return [];
  return list
    .filter((i) => i && (i.runs !== undefined || i.wickets !== undefined || i.overs !== undefined))
    .map((i) => ({
      runs: Number(i.runs || 0),
      wickets: Number(i.wickets || 0),
      overs: String(i.overs ?? '0'),
      super_over: Boolean(i.super_over),
    }));
}

function buildProviderScores(
  homeName: string,
  awayName: string,
  homeInnings: ProviderInningsRaw[],
  awayInnings: ProviderInningsRaw[]
): ProviderScoreItem[] {
  const items: ProviderScoreItem[] = [];
  homeInnings.forEach((inn, idx) => {
    const label = inn.super_over
      ? `${homeName} Super Over`
      : homeInnings.length > 1
        ? `${homeName} Inning ${idx + 1}`
        : `${homeName} Inning 1`;
    items.push({
      r: inn.runs,
      w: inn.wickets,
      o: parseOversToFloat(inn.overs),
      oversText: inn.overs,
      inning: label,
      superOver: inn.super_over,
    });
  });
  awayInnings.forEach((inn, idx) => {
    const label = inn.super_over
      ? `${awayName} Super Over`
      : awayInnings.length > 1
        ? `${awayName} Inning ${idx + 1}`
        : `${awayName} Inning 1`;
    items.push({
      r: inn.runs,
      w: inn.wickets,
      o: parseOversToFloat(inn.overs),
      oversText: inn.overs,
      inning: label,
      superOver: inn.super_over,
    });
  });
  return items;
}

export function normalizeSportScoreScorecard(
  raw: SportScoreRawMatch,
  match: MatchRecord
): InningsSummary[] {
  const rawList = Array.isArray(raw.scorecard)
    ? raw.scorecard
    : Array.isArray(raw.scorecard?.innings)
      ? raw.scorecard.innings
      : [];
  if (rawList.length === 0) return [];

  const homeInns = normalizeRawInnings(raw.home_innings);
  const awayInns = normalizeRawInnings(raw.away_innings);
  const homeName = match.teams.home.name;
  const awayName = match.teams.away.name;

  // Track which home/away innings slots have already been assigned so multi-innings Test scores map cleanly
  const usedHome = new Set<number>();
  const usedAway = new Set<number>();

  return rawList.slice(0, 4).map((sc, idx) => {
    const inningsNo = Math.min(4, Math.max(1, Number(sc.inning || idx + 1))) as 1 | 2 | 3 | 4;
    const battingRuns = Number(sc.batting_runs || 0);
    const battingBalls = Number(sc.batting_balls || 0);

    let isHomeBatting: boolean | null = null;
    if (sc.team) {
      const tLow = sc.team.toLowerCase();
      if (tLow.includes(homeName.toLowerCase())) isHomeBatting = true;
      else if (tLow.includes(awayName.toLowerCase())) isHomeBatting = false;
    }

    if (isHomeBatting === null) {
      const homeIdx = homeInns.findIndex((i, k) => !usedHome.has(k) && !i.super_over && i.runs === battingRuns);
      const awayIdx = awayInns.findIndex((i, k) => !usedAway.has(k) && !i.super_over && i.runs === battingRuns);
      if (homeIdx !== -1 && awayIdx === -1) {
        isHomeBatting = true;
        usedHome.add(homeIdx);
      } else if (awayIdx !== -1 && homeIdx === -1) {
        isHomeBatting = false;
        usedAway.add(awayIdx);
      } else if (homeIdx !== -1 && awayIdx !== -1) {
        // Tie break by standard alternating innings order
        if (inningsNo % 2 === 1) {
          isHomeBatting = true;
          usedHome.add(homeIdx);
        } else {
          isHomeBatting = false;
          usedAway.add(awayIdx);
        }
      } else {
        isHomeBatting = inningsNo % 2 === 1;
      }
    }

    const battingTeam = isHomeBatting ? homeName : awayName;
    const bowlingTeam = isHomeBatting ? awayName : homeName;

    const batting: BattingLine[] = (sc.batting || []).map((b, bIdx) => {
      const runs = Number(b.runs || 0);
      const balls = Number(b.balls || 0);
      const sr = Number(b.sr);
      return {
        name: String(b.name || 'Unknown Batter'),
        runs,
        balls,
        fours: Number(b.fours || 0),
        sixes: Number(b.sixes || 0),
        strikeRate: Number.isFinite(sr) ? sr : balls > 0 ? Number(((runs / balls) * 100).toFixed(2)) : 0,
        isOut: Boolean(b.out),
        dismissalText: String(b.dismissal || (b.out ? 'out' : 'not out')),
        battingOrder: bIdx + 1,
      };
    });

    const bowling: BowlingLine[] = (sc.bowling || []).map((bw) => {
      const legalBalls = oversToLegalBalls(bw.overs);
      const runs = Number(bw.runs || 0);
      const econ = Number(bw.econ);
      return {
        name: String(bw.name || 'Unknown Bowler'),
        overs: String(bw.overs ?? '0'),
        legalBalls,
        maidens: Number(bw.maidens || 0),
        runs,
        wickets: Number(bw.wickets || 0),
        economy: Number.isFinite(econ)
          ? econ
          : legalBalls > 0
            ? Number(((runs * 6) / legalBalls).toFixed(2))
            : 0,
        dots: 0,
      };
    });

    const wickets = batting.filter((b) => b.isOut).length;
    const overs = `${Math.floor(battingBalls / 6)}.${battingBalls % 6}`;
    const runRate = battingBalls > 0 ? Number(((battingRuns * 6) / battingBalls).toFixed(2)) : 0;

    const topBat = [...batting].sort((a, b) => b.runs - a.runs)[0];
    const topBowl = [...bowling].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0];

    return {
      innings: inningsNo,
      battingTeam,
      bowlingTeam,
      runs: battingRuns,
      wickets,
      legalBalls: battingBalls,
      overs,
      runRate,
      extrasTotal: Number(sc.extras || 0),
      extrasBreakdown: {
        wides: 0,
        noballs: 0,
        byes: 0,
        legbyes: 0,
      },
      completed: wickets >= 10 || match.status === 'completed' || idx < rawList.length - 1,
      batting,
      bowling,
      fallOfWickets: [],
      partnerships: [],
      topBatter: topBat ? { name: topBat.name, runs: topBat.runs, balls: topBat.balls } : undefined,
      topBowler: topBowl ? { name: topBowl.name, wickets: topBowl.wickets, runs: topBowl.runs } : undefined,
    };
  });
}

export function normalizeSportScoreMatch(
  raw: SportScoreRawMatch,
  nowIso = new Date().toISOString()
): MatchRecord | null {
  const homeName = String(raw.home || '').trim();
  const awayName = String(raw.away || '').trim();
  if (!homeName || !awayName) return null;

  const slug = extractSportScoreSlug(raw.url) || `${normalizeTeamToken(homeName)}-vs-${normalizeTeamToken(awayName)}`.replace(/\s+/g, '-');
  const rawId = raw.id !== undefined && raw.id !== null ? String(raw.id) : null;
  const externalId = rawId || slug;
  const internalId = `real-ss-${slug}`.slice(0, 80);

  const classified = classifySportScoreStatus(raw);
  const format = inferFormat(raw.competition, raw.status_text);
  const category = inferCategory(raw.competition, raw.country);
  const homeInnings = normalizeRawInnings(raw.home_innings);
  const awayInnings = normalizeRawInnings(raw.away_innings);
  const providerScores = buildProviderScores(homeName, awayName, homeInnings, awayInnings);

  const homeCode = makeTeamCode(homeName, raw.home_slug);
  const awayCode = makeTeamCode(awayName, raw.away_slug);
  const venueParts = [raw.venue, raw.venue_city].filter(Boolean);
  const venue = venueParts.length > 0 ? venueParts.join(', ') : raw.country || 'Venue TBA';
  const hasScorecardPayload =
    (Array.isArray(raw.scorecard) && raw.scorecard.length > 0) ||
    (!Array.isArray(raw.scorecard) && Array.isArray(raw.scorecard?.innings) && raw.scorecard.innings.length > 0);

  const matchRecord: MatchRecord = {
    id: internalId,
    title: `${homeName} vs ${awayName}`,
    series: String(raw.competition || 'Cricket Fixture').trim(),
    seriesId: raw.competition_slug || null,
    venue,
    format,
    category,
    status: classified.status,
    detailedStatus: classified.detailedStatus,
    rawStatusText: String(raw.status_text || ''),
    matchStarted: classified.matchStarted,
    matchEnded: classified.matchEnded,
    dateTimeGMT: raw.time || null,
    resultText: raw.result_text || null,
    isDemo: false,
    source: 'real',
    provider: 'sportscore',
    externalMatchId: externalId,
    providerIds: { sportscore: slug },
    slug,
    homeLogo: raw.home_logo || null,
    awayLogo: raw.away_logo || null,
    homeSlug: raw.home_slug || null,
    awaySlug: raw.away_slug || null,
    competitionLogo: raw.competition_logo || null,
    competitionSlug: raw.competition_slug || null,
    country: raw.country || null,
    coverageMlive: Boolean(raw.coverage_mlive),
    liveMinute: raw.live_minute !== null && raw.live_minute !== undefined ? String(raw.live_minute) : null,
    winner: raw.winner || null,
    homeInningsRaw: homeInnings,
    awayInningsRaw: awayInnings,
    lastSyncedAt: nowIso,
    dataFreshness: classified.status === 'live' ? 'live' : 'cached',
    disclaimer: 'Official match data powered by SportScore. Ball-by-ball commentary is never fabricated.',
    day: 1,
    session: 'Morning',
    toss: '',
    target: null,
    currentInnings: Math.min(4, Math.max(1, providerScores.length || 1)) as 1 | 2 | 3 | 4,
    teams: {
      home: {
        code: homeCode,
        name: homeName,
        shortName: homeCode,
        img: raw.home_logo || undefined,
        players: [],
        bowlers: [],
      },
      away: {
        code: awayCode,
        name: awayName,
        shortName: awayCode,
        img: raw.away_logo || undefined,
        players: [],
        bowlers: [],
      },
    },
    teamInfo: [
      { name: homeName, shortname: homeCode, img: raw.home_logo || undefined },
      { name: awayName, shortname: awayCode, img: raw.away_logo || undefined },
    ],
    providerScores,
    playingXI: [],
    capabilities: {
      scorecard: hasScorecardPayload,
      squad: false,
      ballByBall: false,
      predictions: false,
      commentary: false,
      analytics: false,
    },
    predictionsDisabledReason:
      'Ball-by-ball data is unavailable for this match. Real-match over predictions remain disabled.',
    battingTeamCode: homeCode,
    bowlingTeamCode: awayCode,
    striker: '',
    nonStriker: '',
    currentBowler: '',
    lastBowler: '',
    nextBatterIndex: 0,
    latestSeq: 0,
    totalLegalBallsCurrent: 0,
    currentOverNumber: 1,
    currentOverStarted: false,
    pitchNotes: '',
    inningsHistory: [],
    updatedAt: nowIso,
  };

  if (hasScorecardPayload) {
    const normalizedInnings = normalizeSportScoreScorecard(raw, matchRecord);
    if (normalizedInnings.length > 0) {
      matchRecord.inningsHistory = normalizedInnings;
      matchRecord.currentInnings = Math.min(4, normalizedInnings.length) as 1 | 2 | 3 | 4;
      const latest = normalizedInnings[normalizedInnings.length - 1];
      const activeBatters = latest.batting.filter((b) => !b.isOut);
      matchRecord.striker = activeBatters[0]?.name || '';
      matchRecord.nonStriker = activeBatters[1]?.name || '';
      matchRecord.currentBowler = latest.bowling[latest.bowling.length - 1]?.name || '';
    }
  }

  return matchRecord;
}

/**
 * Finds an existing persisted match record that genuinely represents the same real-world fixture.
 * Strictly checks provider IDs first, then exact normalized team pair + start date within 1 day + format.
 * Never merges two unrelated fixtures that merely share team names.
 */
export function findMatchingExistingRecord(
  candidate: MatchRecord,
  existingList: MatchRecord[]
): MatchRecord | undefined {
  // 1. Exact internal ID match
  const byId = existingList.find((m) => m.id === candidate.id);
  if (byId) return byId;

  // 2. Exact provider ID match
  if (candidate.providerIds?.sportscore) {
    const bySlug = existingList.find(
      (m) =>
        m.providerIds?.sportscore === candidate.providerIds?.sportscore ||
        m.slug === candidate.providerIds?.sportscore
    );
    if (bySlug) return bySlug;
  }
  if (candidate.providerIds?.cricketdata) {
    const byCd = existingList.find(
      (m) => m.providerIds?.cricketdata === candidate.providerIds?.cricketdata
    );
    if (byCd) return byCd;
  }

  // 3. Careful cross-provider identity check: exact team pair (order-insensitive) + same date ± 24h + format
  const cDate = candidate.dateTimeGMT ? Date.parse(candidate.dateTimeGMT) : NaN;
  if (!Number.isFinite(cDate)) return undefined;

  const cTeams = [
    normalizeTeamToken(candidate.teams.home.name),
    normalizeTeamToken(candidate.teams.away.name),
  ].sort();

  return existingList.find((m) => {
    if (m.source !== 'real' || m.isDemo) return false;
    const mDate = m.dateTimeGMT ? Date.parse(m.dateTimeGMT) : NaN;
    if (!Number.isFinite(mDate)) return false;
    if (Math.abs(cDate - mDate) > 24 * 60 * 60 * 1000) return false;
    if (candidate.format && m.format && candidate.format !== 'CRICKET' && m.format !== 'CRICKET') {
      const sameFamily =
        candidate.format === m.format ||
        (candidate.format.startsWith('T20') && m.format.startsWith('T20'));
      if (!sameFamily) return false;
    }
    const mTeams = [
      normalizeTeamToken(m.teams.home.name),
      normalizeTeamToken(m.teams.away.name),
    ].sort();
    return cTeams[0] === mTeams[0] && cTeams[1] === mTeams[1];
  });
}

/**
 * Returns true when verified score, status, or result changed compared to persisted state.
 * Used to decide whether to broadcast a real-world `score:update` snapshot event.
 */
export function hasVerifiedScoreChanged(prev: MatchRecord | undefined, next: MatchRecord): boolean {
  if (!prev) return true;
  if (prev.status !== next.status || prev.detailedStatus !== next.detailedStatus) return true;
  if ((prev.rawStatusText || '') !== (next.rawStatusText || '')) return true;
  if ((prev.resultText || '') !== (next.resultText || '')) return true;
  return JSON.stringify(prev.providerScores || []) !== JSON.stringify(next.providerScores || []);
}
