import { computeInningsSummary, formatOvers } from './scoringEngine.ts';
import type {
  BallEvent,
  BallLength,
  BallLine,
  ChatMessageRecord,
  ExtraType,
  FanPulseState,
  MatchRecord,
  MomentRecord,
  PredictionRecord,
  ShotZone,
  UserRecord,
  WicketType,
} from '../types/cricket.ts';

export const DEMO_TEAMS = {
  home: {
    code: 'ENG',
    name: 'England',
    shortName: 'ENG',
    players: [
      'Zak Crawley',
      'Ben Duckett',
      'Ollie Pope',
      'Joe Root',
      'Harry Brook',
      'Ben Stokes',
      'Jamie Smith',
      'Chris Woakes',
      'Gus Atkinson',
      'Mark Wood',
      'Shoaib Bashir',
    ],
    bowlers: ['Mark Wood', 'Gus Atkinson', 'Chris Woakes', 'Ben Stokes', 'Shoaib Bashir'],
  },
  away: {
    code: 'AUS',
    name: 'Australia',
    shortName: 'AUS',
    players: [
      'Usman Khawaja',
      'Nathan McSweeney',
      'Marnus Labuschagne',
      'Steve Smith',
      'Travis Head',
      'Mitchell Marsh',
      'Alex Carey',
      'Pat Cummins',
      'Mitchell Starc',
      'Nathan Lyon',
      'Josh Hazlewood',
    ],
    bowlers: ['Pat Cummins', 'Mitchell Starc', 'Josh Hazlewood', 'Nathan Lyon', 'Mitchell Marsh'],
  },
};

export function createSeedDemoData(): {
  matches: MatchRecord[];
  balls: BallEvent[];
  predictions: PredictionRecord[];
  chatMessages: ChatMessageRecord[];
  moments: MomentRecord[];
  pulses: FanPulseState[];
  sampleUsers: UserRecord[];
} {
  const now = new Date();
  const baseTime = now.getTime() - 1000 * 60 * 35;

  // Deterministic seeded 1st innings summary for Australia (already completed before demo begins)
  const ausInnings1Summary = {
    innings: 1 as const,
    battingTeam: 'Australia',
    bowlingTeam: 'England',
    runs: 286,
    wickets: 10,
    legalBalls: 492,
    overs: '82.0',
    runRate: 3.49,
    extrasTotal: 14,
    extrasBreakdown: { wides: 2, noballs: 4, byes: 3, legbyes: 5 },
    completed: true,
    batting: [
      { name: 'Usman Khawaja', runs: 48, balls: 97, fours: 6, sixes: 0, strikeRate: 49.5, isOut: true, dismissalText: 'c Smith b Woakes', battingOrder: 1 },
      { name: 'Nathan McSweeney', runs: 19, balls: 42, fours: 3, sixes: 0, strikeRate: 45.2, isOut: true, dismissalText: 'lbw b Atkinson', battingOrder: 2 },
      { name: 'Marnus Labuschagne', runs: 64, balls: 118, fours: 7, sixes: 0, strikeRate: 54.2, isOut: true, dismissalText: 'c Root b Bashir', battingOrder: 3 },
      { name: 'Steve Smith', runs: 71, balls: 112, fours: 8, sixes: 0, strikeRate: 63.4, isOut: true, dismissalText: 'b Wood', battingOrder: 4 },
      { name: 'Travis Head', runs: 32, balls: 34, fours: 5, sixes: 1, strikeRate: 94.1, isOut: true, dismissalText: 'c Pope b Stokes', battingOrder: 5 },
      { name: 'Mitchell Marsh', runs: 14, balls: 25, fours: 2, sixes: 0, strikeRate: 56.0, isOut: true, dismissalText: 'b Woakes', battingOrder: 6 },
      { name: 'Alex Carey', runs: 12, balls: 29, fours: 1, sixes: 0, strikeRate: 41.4, isOut: true, dismissalText: 'c Duckett b Bashir', battingOrder: 7 },
      { name: 'Pat Cummins', runs: 8, balls: 18, fours: 1, sixes: 0, strikeRate: 44.4, isOut: true, dismissalText: 'b Atkinson', battingOrder: 8 },
      { name: 'Mitchell Starc', runs: 4, balls: 9, fours: 1, sixes: 0, strikeRate: 44.4, isOut: true, dismissalText: 'c Brook b Wood', battingOrder: 9 },
      { name: 'Nathan Lyon', runs: 0, balls: 5, fours: 0, sixes: 0, strikeRate: 0.0, isOut: true, dismissalText: 'lbw b Atkinson', battingOrder: 10 },
      { name: 'Josh Hazlewood', runs: 0, balls: 3, fours: 0, sixes: 0, strikeRate: 0.0, isOut: false, dismissalText: 'not out', battingOrder: 11 },
    ],
    bowling: [
      { name: 'Chris Woakes', overs: '19.0', legalBalls: 114, maidens: 4, runs: 62, wickets: 2, economy: 3.26, dots: 74 },
      { name: 'Gus Atkinson', overs: '18.0', legalBalls: 108, maidens: 3, runs: 58, wickets: 3, economy: 3.22, dots: 69 },
      { name: 'Mark Wood', overs: '16.0', legalBalls: 96, maidens: 2, runs: 64, wickets: 2, economy: 4.00, dots: 58 },
      { name: 'Ben Stokes', overs: '11.0', legalBalls: 66, maidens: 1, runs: 37, wickets: 1, economy: 3.36, dots: 39 },
      { name: 'Shoaib Bashir', overs: '18.0', legalBalls: 108, maidens: 2, runs: 57, wickets: 2, economy: 3.17, dots: 64 },
    ],
    fallOfWickets: [
      { wicketNumber: 1, score: 42, overs: '13.2', batter: 'Nathan McSweeney', dismissalText: 'lbw b Atkinson', seq: 0 },
      { wicketNumber: 2, score: 98, overs: '31.4', batter: 'Usman Khawaja', dismissalText: 'c Smith b Woakes', seq: 0 },
      { wicketNumber: 3, score: 179, overs: '54.1', batter: 'Marnus Labuschagne', dismissalText: 'c Root b Bashir', seq: 0 },
      { wicketNumber: 4, score: 224, overs: '63.5', batter: 'Travis Head', dismissalText: 'c Pope b Stokes', seq: 0 },
      { wicketNumber: 5, score: 251, overs: '71.0', batter: 'Steve Smith', dismissalText: 'b Wood', seq: 0 },
      { wicketNumber: 6, score: 264, overs: '75.3', batter: 'Mitchell Marsh', dismissalText: 'b Woakes', seq: 0 },
      { wicketNumber: 7, score: 277, overs: '78.4', batter: 'Alex Carey', dismissalText: 'c Duckett b Bashir', seq: 0 },
      { wicketNumber: 8, score: 282, overs: '80.1', batter: 'Pat Cummins', dismissalText: 'b Atkinson', seq: 0 },
      { wicketNumber: 9, score: 286, overs: '81.2', batter: 'Mitchell Starc', dismissalText: 'c Brook b Wood', seq: 0 },
      { wicketNumber: 10, score: 286, overs: '82.0', batter: 'Nathan Lyon', dismissalText: 'lbw b Atkinson', seq: 0 },
    ],
    partnerships: [
      { number: 1, batter1: 'Usman Khawaja', batter2: 'Nathan McSweeney', runs: 42, balls: 80, startedAtScore: 0, active: false },
      { number: 2, batter1: 'Usman Khawaja', batter2: 'Marnus Labuschagne', runs: 56, balls: 110, startedAtScore: 42, active: false },
      { number: 3, batter1: 'Marnus Labuschagne', batter2: 'Steve Smith', runs: 81, balls: 135, startedAtScore: 98, active: false },
      { number: 4, batter1: 'Steve Smith', batter2: 'Travis Head', runs: 45, balls: 58, startedAtScore: 179, active: false },
    ],
    topBatter: { name: 'Steve Smith', runs: 71, balls: 112 },
    topBowler: { name: 'Gus Atkinson', wickets: 3, runs: 58 },
  };

  // Build 12 realistic live overs (72 legal balls + 2 extras = 74 sequence events) for England's 2nd innings reply
  const scriptedPatterns: Array<{
    runsOffBat: number;
    extras?: number;
    extraType?: ExtraType;
    isWicket?: boolean;
    wicketType?: WicketType;
    fielder?: string;
    line: BallLine;
    length: BallLength;
    shotZone: ShotZone;
    control: boolean;
    commentary: string;
  }> = [
    // Over 1 (Starc)
    { runsOffBat: 0, line: 'outside_off', length: 'good', shotZone: 'none', control: true, commentary: 'Left confidently outside off stump as the red ball shapes away early.' },
    { runsOffBat: 4, line: 'off', length: 'full', shotZone: 'extra_cover', control: true, commentary: 'Crisp cover drive off the front foot races away across the manicured turf.' },
    { runsOffBat: 0, line: 'off', length: 'good', shotZone: 'none', control: false, commentary: 'Beats the outside edge with late swing from Starc.' },
    { runsOffBat: 1, line: 'middle', length: 'full', shotZone: 'mid_wicket', control: true, commentary: 'Tucked neatly through mid-wicket to get off the mark.' },
    { runsOffBat: 0, line: 'off', length: 'short', shotZone: 'point', control: true, commentary: 'Steered gently toward backward point, no run.' },
    { runsOffBat: 2, line: 'leg', length: 'good', shotZone: 'fine_leg', control: true, commentary: 'Worked off the pads past fine leg for a brisk couple.' },
    // Over 2 (Hazlewood)
    { runsOffBat: 0, line: 'outside_off', length: 'good', shotZone: 'none', control: true, commentary: 'Textbook channel line from Hazlewood, watched through to Carey.' },
    { runsOffBat: 0, line: 'off', length: 'good', shotZone: 'straight', control: true, commentary: 'Solid forward defensive block right under the eyes.' },
    { runsOffBat: 1, line: 'off', length: 'full', shotZone: 'long_off', control: true, commentary: 'Driven firmly past the bowler down to mid-off for one.' },
    { runsOffBat: 0, line: 'outside_off', length: 'good', shotZone: 'none', control: true, commentary: 'Shoulders arms comfortably on a good length.' },
    { runsOffBat: 0, line: 'middle', length: 'good', shotZone: 'square_leg', control: true, commentary: 'Defended toward square leg, tight line.' },
    { runsOffBat: 0, line: 'off', length: 'good', shotZone: 'point', control: true, commentary: 'Punched straight to the cover fielder, disciplined Test cricket.' },
    // Over 3 (Starc)
    { runsOffBat: 4, line: 'leg', length: 'full', shotZone: 'square_leg', control: true, commentary: 'Flicked cleanly off the hip, beating deep square leg to the rope.' },
    { runsOffBat: 0, line: 'off', length: 'good', shotZone: 'none', control: true, commentary: 'Length pulled back sharply, defended into the pitch.' },
    { runsOffBat: 0, extras: 1, extraType: 'wide', line: 'outside_leg', length: 'short', shotZone: 'none', control: true, commentary: 'Wide down the leg side, umpire stretches the arms.' },
    { runsOffBat: 1, line: 'off', length: 'short', shotZone: 'third_man', control: true, commentary: 'Opened the face and guided delicately toward third man.' },
    { runsOffBat: 0, line: 'middle', length: 'yorker', shotZone: 'straight', control: true, commentary: 'Toe-crushing yorker dug out calmly back down the pitch.' },
    { runsOffBat: 3, line: 'off', length: 'full', shotZone: 'extra_cover', control: true, commentary: 'Timed through extra cover, pulled back just inside the rope for three.' },
    { runsOffBat: 0, line: 'outside_off', length: 'good', shotZone: 'none', control: true, commentary: 'Leaves well alone outside the fourth stump line.' },
    // Over 4 (Hazlewood) - WICKET 1
    { runsOffBat: 0, line: 'off', length: 'good', shotZone: 'none', control: true, commentary: 'Dead-bat defense right behind the seam.' },
    { runsOffBat: 0, line: 'outside_off', length: 'good', shotZone: 'none', control: false, commentary: 'Subtle seam movement nips past the bat, loud appeal turned down.' },
    { runsOffBat: 0, isWicket: true, wicketType: 'caught', fielder: 'Steve Smith', line: 'off', length: 'good', shotZone: 'none', control: false, commentary: 'Thick outside edge flying low to second slip where Smith completes a sharp catch.' },
    { runsOffBat: 0, line: 'off', length: 'good', shotZone: 'straight', control: true, commentary: 'Pope arrives at the crease and plays with a straight bat immediately.' },
    { runsOffBat: 1, line: 'leg', length: 'good', shotZone: 'square_leg', control: true, commentary: 'Nudged off the pads for a single to get underway.' },
    { runsOffBat: 0, line: 'outside_off', length: 'good', shotZone: 'none', control: true, commentary: 'Good carry through to the wicketkeeper to end a probing over.' },
    // Over 5 (Cummins)
    { runsOffBat: 0, line: 'off', length: 'good', shotZone: 'none', control: true, commentary: 'Cummins hits his hallmark top-of-off length right away.' },
    { runsOffBat: 2, line: 'middle', length: 'full', shotZone: 'mid_wicket', control: true, commentary: 'Clipped cleanly between mid-on and mid-wicket for two.' },
    { runsOffBat: 4, line: 'outside_off', length: 'short', shotZone: 'point', control: true, commentary: 'Short and slightly wide, crunched behind point for four.' },
    { runsOffBat: 0, line: 'off', length: 'good', shotZone: 'point', control: true, commentary: 'Checked drive finds the fielder cleanly.' },
    { runsOffBat: 1, line: 'off', length: 'good', shotZone: 'extra_cover', control: true, commentary: 'Soft hands push into the gap for a well-judged single.' },
    { runsOffBat: 0, line: 'leg', length: 'bouncer', shotZone: 'none', control: true, commentary: 'Well-directed bouncer, ducked smoothly beneath the line.' },
    // Over 6 (Hazlewood)
    { runsOffBat: 0, line: 'off', length: 'good', shotZone: 'straight', control: true, commentary: 'Watchful forward defense, head right over the ball.' },
    { runsOffBat: 0, line: 'outside_off', length: 'good', shotZone: 'none', control: true, commentary: 'Leaves with composure as the slope holds its line.' },
    { runsOffBat: 4, line: 'off', length: 'full', shotZone: 'straight', control: true, commentary: 'Full straight drive back past the stumps, races across the emerald outfield.' },
    { runsOffBat: 0, line: 'middle', length: 'good', shotZone: 'none', control: true, commentary: 'Defended carefully back to Hazlewood.' },
    { runsOffBat: 0, line: 'off', length: 'good', shotZone: 'point', control: true, commentary: 'Solidly played into the off-side ring.' },
    { runsOffBat: 1, line: 'leg', length: 'good', shotZone: 'fine_leg', control: true, commentary: 'Glanced finely down to deep fine leg to keep the strike.' },
    // Over 7 (Cummins)
    { runsOffBat: 0, line: 'off', length: 'good', shotZone: 'none', control: true, commentary: 'Disciplined defense against the skipper.' },
    { runsOffBat: 1, line: 'middle', length: 'good', shotZone: 'mid_wicket', control: true, commentary: 'Dropped into space with soft hands and hustled through.' },
    { runsOffBat: 4, line: 'outside_off', length: 'full', shotZone: 'extra_cover', control: true, commentary: 'Leans generously into a creamy extra-cover drive for four.' },
    { runsOffBat: 0, line: 'off', length: 'good', shotZone: 'none', control: false, commentary: 'Nips off the seam, hits high on the thigh pad.' },
    { runsOffBat: 0, extras: 1, extraType: 'legbye', line: 'leg', length: 'good', shotZone: 'fine_leg', control: true, commentary: 'Deflected off the pad behind square for a leg bye.' },
    { runsOffBat: 0, line: 'off', length: 'good', shotZone: 'straight', control: true, commentary: 'Firm block concludes a high-quality contest.' },
    // Over 8 (Lyon)
    { runsOffBat: 0, line: 'off', length: 'full', shotZone: 'straight', control: true, commentary: 'Spin introduced early. Flighted outside off, smothered softly.' },
    { runsOffBat: 1, line: 'middle', length: 'good', shotZone: 'long_on', control: true, commentary: 'Uses the crease and pushes down to long-on for one.' },
    { runsOffBat: 2, line: 'off', length: 'short', shotZone: 'extra_cover', control: true, commentary: 'Rocks back and cuts neatly behind cover for a pair.' },
    { runsOffBat: 0, line: 'off', length: 'full', shotZone: 'none', control: true, commentary: 'Tossed up nicely, gently defended to silly point.' },
    { runsOffBat: 0, line: 'off', length: 'good', shotZone: 'square_leg', control: true, commentary: 'Absorbed turn off the rough safely into the leg side.' },
    { runsOffBat: 1, line: 'leg', length: 'good', shotZone: 'square_leg', control: true, commentary: 'Swept calmly toward backward square leg.' },
    // Over 9 (Cummins) - WICKET 2
    { runsOffBat: 0, line: 'off', length: 'good', shotZone: 'none', control: true, commentary: 'Tight off-stump line, no room offered.' },
    { runsOffBat: 4, line: 'middle', length: 'short', shotZone: 'square_leg', control: true, commentary: 'Swivel pull dispatched firmly in front of square for four.' },
    { runsOffBat: 0, isWicket: true, wicketType: 'lbw', line: 'middle', length: 'full', shotZone: 'none', control: false, commentary: 'Speared back in from the crease, striking the front pad inline with middle. Umpire raises the finger.' },
    { runsOffBat: 0, line: 'off', length: 'good', shotZone: 'straight', control: true, commentary: 'Joe Root takes guard to warm applause and defends calmly.' },
    { runsOffBat: 1, line: 'off', length: 'full', shotZone: 'third_man', control: true, commentary: 'Signature late dab with soft hands gets Root off the mark.' },
    { runsOffBat: 0, line: 'outside_off', length: 'good', shotZone: 'none', control: true, commentary: 'Watched closely through to Carey behind the timber.' },
    // Over 10 (Lyon)
    { runsOffBat: 1, line: 'middle', length: 'full', shotZone: 'long_on', control: true, commentary: 'Steps down lightly to turn the strike over.' },
    { runsOffBat: 0, line: 'off', length: 'good', shotZone: 'none', control: true, commentary: 'Drift and dip from Lyon, smothered on the front pad.' },
    { runsOffBat: 4, line: 'leg', length: 'short', shotZone: 'square_leg', control: true, commentary: 'Root rocks onto the back foot and sweeps firmly through the gap.' },
    { runsOffBat: 0, line: 'off', length: 'good', shotZone: 'straight', control: true, commentary: 'Solidly met with the full face of the willow.' },
    { runsOffBat: 1, line: 'middle', length: 'full', shotZone: 'mid_wicket', control: true, commentary: 'Turned off the toes toward mid-wicket for an easy single.' },
    { runsOffBat: 0, line: 'off', length: 'good', shotZone: 'point', control: true, commentary: 'Steered straight to backward point.' },
    // Over 11 (Starc)
    { runsOffBat: 0, line: 'outside_off', length: 'full', shotZone: 'none', control: false, commentary: 'Full delivery swings late past the probing bat.' },
    { runsOffBat: 2, line: 'off', length: 'full', shotZone: 'extra_cover', control: true, commentary: 'Balanced straight drive between mid-off and cover yields two.' },
    { runsOffBat: 0, line: 'off', length: 'short', shotZone: 'none', control: true, commentary: 'Rises briskly, left carefully over the shoulder.' },
    { runsOffBat: 4, line: 'outside_off', length: 'good', shotZone: 'third_man', control: true, commentary: 'Guided with pure timing between gully and third slip to the boundary.' },
    { runsOffBat: 1, line: 'middle', length: 'good', shotZone: 'fine_leg', control: true, commentary: 'Glanced behind square to rotate strike.' },
    { runsOffBat: 0, line: 'off', length: 'good', shotZone: 'straight', control: true, commentary: 'Respectful defense to close out a lively Starc over.' },
    // Over 12 (Lyon)
    { runsOffBat: 0, line: 'off', length: 'good', shotZone: 'none', control: true, commentary: 'Loops above the eyeline and turns gently past the outside edge.' },
    { runsOffBat: 1, line: 'middle', length: 'full', shotZone: 'long_off', control: true, commentary: 'Driven gracefully past the non-striker to long-off.' },
    { runsOffBat: 2, line: 'leg', length: 'good', shotZone: 'fine_leg', control: true, commentary: 'Paddled cleverly around the corner for two well-run runs.' },
    { runsOffBat: 0, line: 'off', length: 'good', shotZone: 'straight', control: true, commentary: 'Full stride forward to kill the spin.' },
    { runsOffBat: 6, line: 'middle', length: 'full', shotZone: 'long_on', control: true, commentary: 'Dances down the track and lifts Lyon cleanly into the pavilion stands.' },
    { runsOffBat: 0, line: 'off', length: 'good', shotZone: 'point', control: true, commentary: 'Composed knock back to complete the over.' },
  ];

  const bowlersByOver = [
    'Mitchell Starc',
    'Josh Hazlewood',
    'Mitchell Starc',
    'Josh Hazlewood',
    'Pat Cummins',
    'Josh Hazlewood',
    'Pat Cummins',
    'Nathan Lyon',
    'Pat Cummins',
    'Nathan Lyon',
    'Mitchell Starc',
    'Nathan Lyon',
  ];

  let striker = DEMO_TEAMS.home.players[0];
  let nonStriker = DEMO_TEAMS.home.players[1];
  let nextBatterIdx = 2;
  let totalRuns = 0;
  let totalWickets = 0;
  let legalBalls = 0;
  let currentOver = 1;
  let ballInOver = 0;

  const balls: BallEvent[] = [];
  const moments: MomentRecord[] = [];

  scriptedPatterns.forEach((pattern, idx) => {
    const seq = idx + 1;
    const extraType: ExtraType = pattern.extraType || 'none';
    const extras = pattern.extras || 0;
    const legalBall = extraType !== 'wide' && extraType !== 'noball';
    const eventRuns = pattern.runsOffBat + extras;
    const bowler = bowlersByOver[Math.min(currentOver - 1, bowlersByOver.length - 1)];

    totalRuns += eventRuns;
    if (legalBall) {
      legalBalls += 1;
      ballInOver += 1;
    }

    if (pattern.isWicket) {
      totalWickets += 1;
    }

    const oversDisplay = formatOvers(legalBalls);
    const runRate = legalBalls > 0 ? Number(((totalRuns * 6) / legalBalls).toFixed(2)) : 0;

    const ball: BallEvent = {
      matchId: 'demo',
      seq,
      innings: 2,
      overNumber: currentOver,
      ballInOver: Math.max(1, ballInOver),
      legalBall,
      oversDisplay,
      batter: striker,
      nonStriker,
      bowler,
      battingTeam: 'England',
      bowlingTeam: 'Australia',
      runsOffBat: pattern.runsOffBat,
      extras,
      extraType,
      totalRuns: eventRuns,
      isWicket: Boolean(pattern.isWicket),
      wicketType: pattern.wicketType,
      dismissedBatter: pattern.isWicket ? striker : undefined,
      fielder: pattern.fielder,
      line: pattern.line,
      length: pattern.length,
      shotZone: pattern.shotZone,
      speedKph: bowler === 'Nathan Lyon' ? 86 + (idx % 5) : 136 + (idx % 9),
      control: pattern.control,
      session: currentOver <= 6 ? 'Morning' : 'Afternoon',
      day: 2,
      scoreAfter: {
        runs: totalRuns,
        wickets: totalWickets,
        legalBalls,
        overs: oversDisplay,
        runRate,
      },
      commentary: pattern.commentary,
      commentarySource: 'engine',
      timestamp: new Date(baseTime + idx * 14_000).toISOString(),
    };

    balls.push(ball);

    if (ball.isWicket) {
      moments.push({
        id: `mom-seed-${seq}`,
        matchId: 'demo',
        seq,
        type: 'wicket',
        headline: `${ball.dismissedBatter} departs at ${oversDisplay}`,
        summary: ball.commentary,
        scoreLabel: `${totalRuns}/${totalWickets}`,
        oversDisplay,
        batter: ball.batter,
        bowler: ball.bowler,
        createdAt: ball.timestamp,
        shares: 18 + seq,
      });
      striker = DEMO_TEAMS.home.players[nextBatterIdx] || 'Ben Stokes';
      nextBatterIdx += 1;
    } else if (ball.runsOffBat === 6 || (ball.runsOffBat === 4 && seq > 40)) {
      moments.push({
        id: `mom-seed-${seq}`,
        matchId: 'demo',
        seq,
        type: ball.runsOffBat === 6 ? 'six' : 'boundary',
        headline: ball.runsOffBat === 6 ? `${ball.batter} clears the rope` : `Boundary drive by ${ball.batter}`,
        summary: ball.commentary,
        scoreLabel: `${totalRuns}/${totalWickets}`,
        oversDisplay,
        batter: ball.batter,
        bowler: ball.bowler,
        createdAt: ball.timestamp,
        shares: 7 + (seq % 12),
      });
    }

    // Strike rotation on odd runs off bat or bye/legbye
    const runsForRotation = extraType === 'wide' ? 0 : eventRuns - (extraType === 'noball' ? 1 : 0);
    if (!ball.isWicket && runsForRotation % 2 === 1) {
      [striker, nonStriker] = [nonStriker, striker];
    }

    // End of over swap
    if (legalBall && ballInOver === 6) {
      [striker, nonStriker] = [nonStriker, striker];
      currentOver += 1;
      ballInOver = 0;
    }
  });

  const demoMatch: MatchRecord = {
    id: 'demo',
    title: 'England vs Australia — 3rd Test',
    series: 'Demo Arena — Interactive Cricket Simulation',
    seriesId: null,
    venue: "Lord's Heritage Ground, London",
    format: 'TEST',
    category: 'other',
    status: 'live',
    detailedStatus: 'LIVE',
    rawStatusText: 'Interactive simulation in progress',
    matchStarted: true,
    matchEnded: false,
    dateTimeGMT: baseTime ? new Date(baseTime).toISOString() : null,
    resultText: null,
    isDemo: true,
    source: 'simulation',
    provider: 'demo-simulator',
    externalMatchId: null,
    lastSyncedAt: now.toISOString(),
    dataFreshness: 'simulated',
    disclaimer:
      'This is a simulated cricket match created for demonstration and testing purposes. Scores, deliveries, predictions and match events do not represent an actual live cricket match.',
    day: 2,
    session: 'Afternoon',
    toss: 'Australia won the toss and elected to bat first',
    target: null,
    currentInnings: 2,
    teams: DEMO_TEAMS,
    capabilities: {
      scorecard: true,
      squad: true,
      ballByBall: true,
      predictions: true,
      commentary: true,
      analytics: true,
    },
    predictionsDisabledReason: null,
    battingTeamCode: 'ENG',
    bowlingTeamCode: 'AUS',
    striker,
    nonStriker,
    currentBowler: 'Pat Cummins',
    lastBowler: 'Nathan Lyon',
    nextBatterIndex: nextBatterIdx,
    latestSeq: balls.length,
    totalLegalBallsCurrent: legalBalls,
    currentOverNumber: currentOver,
    currentOverStarted: false,
    pitchNotes: 'Firm grassy strip with subtle morning nip; true bounce expected through the afternoon session.',
    inningsHistory: [ausInnings1Summary],
    updatedAt: now.toISOString(),
  };

  // Seed non-sensitive display-only leaderboard fans for Demo Arena only
  const sampleUsers: UserRecord[] = [
    {
      id: 'fan-sample-1',
      name: 'Rohan Sharma',
      email: 'rohan.pavilion@example.test',
      passwordHash: '!locked-sample-account!',
      role: 'fan',
      favoriteTeam: 'India',
      createdAt: new Date(baseTime - 86_400_000 * 3).toISOString(),
    },
    {
      id: 'fan-sample-2',
      name: 'Claire Bennett',
      email: 'claire.lords@example.test',
      passwordHash: '!locked-sample-account!',
      role: 'fan',
      favoriteTeam: 'England',
      createdAt: new Date(baseTime - 86_400_000 * 2).toISOString(),
    },
    {
      id: 'fan-sample-3',
      name: 'Lachlan Reid',
      email: 'lachlan.mcg@example.test',
      passwordHash: '!locked-sample-account!',
      role: 'fan',
      favoriteTeam: 'Australia',
      createdAt: new Date(baseTime - 86_400_000).toISOString(),
    },
  ];

  const predictions: PredictionRecord[] = [
    {
      id: 'pred-seed-1',
      matchId: 'demo',
      innings: 2,
      userId: 'fan-sample-1',
      userName: 'Rohan Sharma',
      overNumber: 9,
      bucket: '0-5',
      status: 'scored',
      pointsAwarded: 10,
      actualRuns: 5,
      actualBucket: '0-5',
      hitType: 'exact',
      resultLabel: 'Exact bucket (0-5, +10 pts): 5 runs',
      createdAt: new Date(baseTime + 300_000).toISOString(),
      scoredAt: new Date(baseTime + 420_000).toISOString(),
    },
    {
      id: 'pred-seed-2',
      matchId: 'demo',
      innings: 2,
      userId: 'fan-sample-1',
      userName: 'Rohan Sharma',
      overNumber: 12,
      bucket: '6-10',
      status: 'scored',
      pointsAwarded: 10,
      actualRuns: 9,
      actualBucket: '6-10',
      hitType: 'exact',
      resultLabel: 'Exact bucket (6-10, +10 pts): 9 runs',
      createdAt: new Date(baseTime + 600_000).toISOString(),
      scoredAt: new Date(baseTime + 720_000).toISOString(),
    },
    {
      id: 'pred-seed-3',
      matchId: 'demo',
      innings: 2,
      userId: 'fan-sample-2',
      userName: 'Claire Bennett',
      overNumber: 11,
      bucket: '6-10',
      status: 'scored',
      pointsAwarded: 10,
      actualRuns: 7,
      actualBucket: '6-10',
      hitType: 'exact',
      resultLabel: 'Exact bucket (6-10, +10 pts): 7 runs',
      createdAt: new Date(baseTime + 450_000).toISOString(),
      scoredAt: new Date(baseTime + 550_000).toISOString(),
    },
    {
      id: 'pred-seed-4',
      matchId: 'demo',
      innings: 2,
      userId: 'fan-sample-2',
      userName: 'Claire Bennett',
      overNumber: 12,
      bucket: '0-5',
      status: 'scored',
      pointsAwarded: 3,
      actualRuns: 9,
      actualBucket: '6-10',
      hitType: 'adjacent',
      resultLabel: 'Adjacent bucket (6-10, +3 pts): 9 runs',
      createdAt: new Date(baseTime + 610_000).toISOString(),
      scoredAt: new Date(baseTime + 720_000).toISOString(),
    },
    {
      id: 'pred-seed-5',
      matchId: 'demo',
      innings: 2,
      userId: 'fan-sample-3',
      userName: 'Lachlan Reid',
      overNumber: 10,
      bucket: '6-10',
      status: 'scored',
      pointsAwarded: 10,
      actualRuns: 6,
      actualBucket: '6-10',
      hitType: 'exact',
      resultLabel: 'Exact bucket (6-10, +10 pts): 6 runs',
      createdAt: new Date(baseTime + 420_000).toISOString(),
      scoredAt: new Date(baseTime + 490_000).toISOString(),
    },
  ];

  const chatMessages: ChatMessageRecord[] = [
    {
      id: 'chat-seed-1',
      matchId: 'demo',
      userId: 'fan-sample-2',
      userName: 'Claire Bennett',
      userRole: 'fan',
      text: 'Superb spell from Cummins earlier — Joe Root looks calm right down the middle now.',
      overLabel: '10.6',
      createdAt: new Date(baseTime + 680_000).toISOString(),
    },
    {
      id: 'chat-seed-2',
      matchId: 'demo',
      userId: 'fan-sample-3',
      userName: 'Lachlan Reid',
      userRole: 'fan',
      text: 'Australia really need one more wicket before Tea to stay well ahead of the game.',
      overLabel: '11.4',
      createdAt: new Date(baseTime + 820_000).toISOString(),
    },
    {
      id: 'chat-seed-3',
      matchId: 'demo',
      userId: 'fan-sample-1',
      userName: 'Rohan Sharma',
      userRole: 'fan',
      text: 'What a lofted hit down the ground against Lyon! Momentum just swung sharply.',
      overLabel: '12.5',
      createdAt: new Date(baseTime + 990_000).toISOString(),
    },
  ];

  const pulses: FanPulseState[] = [
    {
      matchId: 'demo',
      votes: {
        battingDominance: 34,
        bowlingPressure: 28,
        balancedContest: 41,
      },
      cheers: {
        applause: 62,
        wicketRoar: 29,
        boundaryBell: 48,
      },
      updatedAt: now.toISOString(),
    },
  ];

  // Validate innings summary helper works cleanly for seeded balls
  computeInningsSummary(balls, 2, 'England', 'Australia', [
    DEMO_TEAMS.home.players[0],
    DEMO_TEAMS.home.players[1],
  ]);

  return {
    matches: [demoMatch],
    balls,
    predictions,
    chatMessages,
    moments,
    pulses,
    sampleUsers,
  };
}
