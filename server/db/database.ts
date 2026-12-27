import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { env } from '../config/env.ts';
import {
  AuditLogModel,
  BallModel,
  ChatMessageModel,
  ChatMuteModel,
  ChatReportModel,
  CommentaryModel,
  CounterModel,
  FanPulseModel,
  FanReactionModel,
  InningsModel,
  MatchModel,
  MomentModel,
  NotificationModel,
  PlayerModel,
  PredictionModel,
  PushDeliveryLogModel,
  PushSubscriptionModel,
  SeriesModel,
  UserModel,
} from '../models/index.ts';
import { createSeedDemoData } from '../services/seedData.ts';
import { computeInningsSummary } from '../services/scoringEngine.ts';
import type {
  AuditLogRecord,
  BallEvent,
  ChatMessageRecord,
  ChatMuteRecord,
  ChatReportRecord,
  CommentaryRecord,
  FanPulseState,
  FanReactionRecord,
  InningsSummary,
  LeaderboardEntry,
  MatchRecord,
  MomentRecord,
  NotificationRecord,
  PaginationMeta,
  PlayerRecord,
  PredictionRecord,
  PushDeliveryLogRecord,
  PushPreferences,
  PushSubscriptionRecord,
  SeriesRecord,
  UserRecord,
} from '../types/cricket.ts';

interface PersistedInnings extends InningsSummary {
  matchId: string;
  updatedAt: string;
}

interface LocalStoreShape {
  counters: Record<string, number>;
  users: UserRecord[];
  matches: MatchRecord[];
  innings: PersistedInnings[];
  balls: BallEvent[];
  predictions: PredictionRecord[];
  chatMessages: ChatMessageRecord[];
  chatReports: ChatReportRecord[];
  chatMutes: ChatMuteRecord[];
  players: PlayerRecord[];
  commentary: CommentaryRecord[];
  fanReactions: FanReactionRecord[];
  notifications: NotificationRecord[];
  moments: MomentRecord[];
  pulses: FanPulseState[];
  auditLogs: AuditLogRecord[];
  series: SeriesRecord[];
  pushSubscriptions: PushSubscriptionRecord[];
  pushDeliveryLogs: PushDeliveryLogRecord[];
}

export type StorageMode = 'mongodb' | 'local-fallback';

class Mutex {
  private chain: Promise<unknown> = Promise.resolve();
  run<T>(fn: () => Promise<T> | T): Promise<T> {
    const next = this.chain.then(() => fn(), () => fn());
    this.chain = next.then(() => undefined, () => undefined);
    return next;
  }
}

function buildPlayersFromSeed(matches: MatchRecord[]): PlayerRecord[] {
  const seen = new Set<string>();
  const now = new Date().toISOString();
  const players: PlayerRecord[] = [];
  for (const m of matches) {
    for (const team of [m.teams.home, m.teams.away]) {
      for (let i = 0; i < team.players.length; i += 1) {
        const name = team.players[i];
        const key = `${team.code}:${name}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const isBowler = team.bowlers.includes(name);
        const isKeeper = name === 'Jamie Smith' || name === 'Alex Carey' || name === 'Rishabh Pant';
        const role: PlayerRecord['role'] = isKeeper
          ? 'wicketkeeper'
          : isBowler && i <= 6
            ? 'all_rounder'
            : isBowler
              ? 'bowler'
              : 'batter';
        players.push({
          id: `ply-${team.code.toLowerCase()}-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
          name,
          teamCode: team.code,
          teamName: team.name,
          role,
          battingStyle: i % 3 === 1 ? 'Left-hand bat' : 'Right-hand bat',
          bowlingStyle: isBowler
            ? name.includes('Lyon') || name.includes('Bashir') || name.includes('Ashwin')
              ? 'Right-arm offbreak'
              : name.includes('Starc') || name.includes('Jadeja')
                ? 'Left-arm bowler'
                : 'Right-arm fast-medium'
            : 'N/A',
          careerSummary: {
            matches: 1,
            runs: 0,
            ballsFaced: 0,
            fours: 0,
            sixes: 0,
            wickets: 0,
            legalBallsBowled: 0,
            runsConceded: 0,
          },
          updatedAt: now,
        });
      }
    }
  }
  return players;
}

function buildCommentaryFromBalls(balls: BallEvent[]): CommentaryRecord[] {
  return balls.map((b) => ({
    id: `com-${b.matchId}-${b.seq}`,
    matchId: b.matchId,
    seq: b.seq,
    innings: b.innings,
    oversDisplay: b.oversDisplay,
    text: b.commentary,
    source: b.commentarySource,
    isHighlight: b.isWicket || b.runsOffBat >= 4,
    createdAt: b.timestamp,
  }));
}

function buildInningsFromSeed(matches: MatchRecord[], balls: BallEvent[]): PersistedInnings[] {
  const now = new Date().toISOString();
  const list: PersistedInnings[] = [];
  for (const m of matches) {
    for (const hist of m.inningsHistory) {
      list.push({ ...hist, matchId: m.id, updatedAt: now });
    }
    const mBalls = balls.filter((b) => b.matchId === m.id && b.innings === m.currentInnings);
    if (mBalls.length > 0) {
      const bat = m.teams.home.code === m.battingTeamCode ? m.teams.home : m.teams.away;
      const bowl = m.teams.home.code === m.bowlingTeamCode ? m.teams.home : m.teams.away;
      const cur = computeInningsSummary(mBalls, m.currentInnings, bat.name, bowl.name, [bat.players[0], bat.players[1]]);
      list.push({ ...cur, matchId: m.id, updatedAt: now });
    }
  }
  return list;
}

class KrikbuzzDatabase {
  private mode: StorageMode = 'local-fallback';
  private initialized = false;
  private storePath = path.resolve(process.cwd(), 'data', 'krikbuzz-store.json');
  private localMutex = new Mutex();
  private persistTimer: NodeJS.Timeout | null = null;
  private local: LocalStoreShape = {
    counters: {},
    users: [],
    matches: [],
    innings: [],
    balls: [],
    predictions: [],
    chatMessages: [],
    chatReports: [],
    chatMutes: [],
    players: [],
    commentary: [],
    fanReactions: [],
    notifications: [],
    moments: [],
    pulses: [],
    auditLogs: [],
    series: [],
    pushSubscriptions: [],
    pushDeliveryLogs: [],
  };

  getMode(): StorageMode {
    return this.mode;
  }

  isInitialized(): boolean {
    return this.initialized;
  }

  async connect(): Promise<StorageMode> {
    if (this.initialized) return this.mode;

    if (env.mongodbUri) {
      try {
        await mongoose.connect(env.mongodbUri, {
          serverSelectionTimeoutMS: 5000,
          connectTimeoutMS: 5000,
        });
        this.mode = 'mongodb';
        await this.ensureSeededMongo();
        await this.migrateSourceFieldsMongo();
        // Sync indexes in the background so Atlas index builds never block port 3000 startup
        void Promise.all([
          UserModel.syncIndexes().catch(() => undefined),
          MatchModel.syncIndexes().catch(() => undefined),
          InningsModel.syncIndexes().catch(() => undefined),
          BallModel.syncIndexes().catch(() => undefined),
          PredictionModel.syncIndexes().catch(() => undefined),
          ChatMessageModel.syncIndexes().catch(() => undefined),
          ChatReportModel.syncIndexes().catch(() => undefined),
          ChatMuteModel.syncIndexes().catch(() => undefined),
          PlayerModel.syncIndexes().catch(() => undefined),
          CommentaryModel.syncIndexes().catch(() => undefined),
          FanReactionModel.syncIndexes().catch(() => undefined),
          NotificationModel.syncIndexes().catch(() => undefined),
          SeriesModel.syncIndexes().catch(() => undefined),
          PushSubscriptionModel.syncIndexes().catch(() => undefined),
          PushDeliveryLogModel.syncIndexes().catch(() => undefined),
        ]);
        this.initialized = true;
        console.log('[db] Connected to MongoDB via Mongoose');
        return this.mode;
      } catch (err) {
        if (env.requireMongodb) {
          throw new Error(`MongoDB connection required (REQUIRE_MONGODB=true) but failed: ${(err as Error).message}`);
        }
        console.warn('[db] MongoDB connection unavailable, activating persistent local store fallback:', (err as Error).message);
      }
    } else if (env.requireMongodb) {
      throw new Error('MONGODB_URI is required when REQUIRE_MONGODB=true.');
    }

    this.mode = 'local-fallback';
    this.loadLocalStore();
    await this.ensureSeededLocal();
    this.initialized = true;
    console.log(`[db] Running persistent local MongoDB-compatible store (${this.storePath})`);
    return this.mode;
  }

  private loadLocalStore(): void {
    try {
      if (fs.existsSync(this.storePath)) {
        const raw = fs.readFileSync(this.storePath, 'utf8');
        const parsed = JSON.parse(raw) as Partial<LocalStoreShape>;
        this.local = {
          counters: parsed.counters || {},
          users: parsed.users || [],
          matches: parsed.matches || [],
          innings: parsed.innings || [],
          balls: parsed.balls || [],
          predictions: parsed.predictions || [],
          chatMessages: parsed.chatMessages || [],
          chatReports: parsed.chatReports || [],
          chatMutes: parsed.chatMutes || [],
          players: parsed.players || [],
          commentary: parsed.commentary || [],
          fanReactions: parsed.fanReactions || [],
          notifications: parsed.notifications || [],
          moments: parsed.moments || [],
          pulses: parsed.pulses || [],
          auditLogs: parsed.auditLogs || [],
          series: parsed.series || [],
          pushSubscriptions: parsed.pushSubscriptions || [],
          pushDeliveryLogs: parsed.pushDeliveryLogs || [],
        };
      }
    } catch {
      // Corrupt cache ignored and cleanly re-seeded
    }
  }

  private schedulePersistLocal(): void {
    if (this.mode !== 'local-fallback') return;
    if (this.persistTimer) return;
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      this.flushLocalNow();
    }, 150);
  }

  flushLocalNow(): void {
    if (this.mode !== 'local-fallback') return;
    try {
      const dir = path.dirname(this.storePath);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(this.storePath, JSON.stringify(this.local), 'utf8');
    } catch (err) {
      console.error('[db] Failed to flush local store:', (err as Error).message);
    }
  }

  private async ensureSeededMongo(): Promise<void> {
    const existingDemo = await MatchModel.findOne({ id: 'demo' }).lean();
    if (existingDemo) return;
    const seed = createSeedDemoData();
    const players = buildPlayersFromSeed(seed.matches);
    const commentary = buildCommentaryFromBalls(seed.balls);
    const innings = buildInningsFromSeed(seed.matches, seed.balls);

    await MatchModel.insertMany(seed.matches, { ordered: false }).catch(() => undefined);
    await InningsModel.insertMany(innings, { ordered: false }).catch(() => undefined);
    await PlayerModel.insertMany(players, { ordered: false }).catch(() => undefined);
    await BallModel.insertMany(seed.balls, { ordered: false }).catch(() => undefined);
    await CommentaryModel.insertMany(commentary, { ordered: false }).catch(() => undefined);
    await CounterModel.findOneAndUpdate(
      { _id: 'ball-seq:demo' },
      { $set: { seq: seed.balls.length } },
      { upsert: true }
    );
    await UserModel.insertMany(seed.sampleUsers, { ordered: false }).catch(() => undefined);
    await PredictionModel.insertMany(seed.predictions, { ordered: false }).catch(() => undefined);
    await ChatMessageModel.insertMany(seed.chatMessages, { ordered: false }).catch(() => undefined);
    await MomentModel.insertMany(seed.moments, { ordered: false }).catch(() => undefined);
    await FanPulseModel.insertMany(seed.pulses, { ordered: false }).catch(() => undefined);
    await NotificationModel.create({
      id: 'notif-seed-demo-1',
      matchId: 'demo',
      userId: null,
      type: 'wicket',
      title: 'Match centre ready',
      message: 'Seeded demo fixture loaded with 12 completed overs in England 2nd innings.',
      seq: seed.balls.length,
      readBy: [],
      createdAt: new Date().toISOString(),
    }).catch(() => undefined);
  }

  private async ensureSeededLocal(): Promise<void> {
    if (!this.local.matches.some((m) => m.id === 'demo')) {
      const seed = createSeedDemoData();
      this.local.matches = seed.matches;
      this.local.innings = buildInningsFromSeed(seed.matches, seed.balls);
      this.local.players = buildPlayersFromSeed(seed.matches);
      this.local.balls = seed.balls;
      this.local.commentary = buildCommentaryFromBalls(seed.balls);
      this.local.counters['ball-seq:demo'] = seed.balls.length;
      this.local.users = seed.sampleUsers;
      this.local.predictions = seed.predictions;
      this.local.chatMessages = seed.chatMessages;
      this.local.moments = seed.moments;
      this.local.pulses = seed.pulses;
      this.local.notifications = [
        {
          id: 'notif-seed-demo-1',
          matchId: 'demo',
          userId: null,
          type: 'wicket',
          title: 'Match centre ready',
          message: 'Seeded demo fixture loaded with 12 completed overs in England 2nd innings.',
          seq: seed.balls.length,
          readBy: [],
          createdAt: new Date().toISOString(),
        },
      ];
      this.flushLocalNow();
      return;
    }

    // Backfill new collections seamlessly if loading an older local store file
    let changed = false;
    if (this.local.players.length === 0) {
      this.local.players = buildPlayersFromSeed(this.local.matches);
      changed = true;
    }
    if (this.local.commentary.length === 0 && this.local.balls.length > 0) {
      this.local.commentary = buildCommentaryFromBalls(this.local.balls);
      changed = true;
    }
    if (this.local.innings.length === 0) {
      this.local.innings = buildInningsFromSeed(this.local.matches, this.local.balls);
      changed = true;
    }

    // Non-destructive migration: tag demo & legacy fake archive records explicitly as simulation
    for (const m of this.local.matches) {
      if (m.id === 'demo' || m.id === 'lords-classic-archive' || m.isDemo) {
        if (m.source !== 'simulation') {
          m.source = 'simulation';
          changed = true;
        }
        if (!m.provider) {
          m.provider = 'demo-simulator';
          changed = true;
        }
        if (!m.dataFreshness) {
          m.dataFreshness = 'simulated';
          changed = true;
        }
        if (!m.detailedStatus) {
          m.detailedStatus = m.status === 'live' ? 'LIVE' : m.status === 'completed' ? 'COMPLETED' : 'UPCOMING';
          changed = true;
        }
      } else if (!m.source) {
        m.source = 'real';
        changed = true;
      }
    }
    if (changed) this.flushLocalNow();
  }

  private async migrateSourceFieldsMongo(): Promise<void> {
    await MatchModel.updateOne(
      { id: 'demo' },
      {
        $set: {
          source: 'simulation',
          provider: 'demo-simulator',
          isDemo: true,
          dataFreshness: 'simulated',
          detailedStatus: 'LIVE',
        },
      }
    ).catch(() => undefined);

    // Non-destructive isolation of legacy fake sample match (never deletes user accounts or real matches)
    await MatchModel.updateMany(
      { id: 'lords-classic-archive' },
      {
        $set: {
          source: 'simulation',
          isDemo: true,
          provider: 'legacy-sample',
          dataFreshness: 'simulated',
        },
      }
    ).catch(() => undefined);

    await MatchModel.updateMany(
      { isDemo: true, source: { $exists: false } },
      { $set: { source: 'simulation', dataFreshness: 'simulated' } }
    ).catch(() => undefined);
  }

  async resetDemoMatch(): Promise<MatchRecord> {
    const existing = await this.getMatch('demo');
    const prevCycle = existing?.simulationCycle || 1;
    const preservedSeq = existing?.latestSeq || 0;
    const nextCycle = prevCycle + 1;

    await this.archivePredictionsForCycle('demo', prevCycle);

    const seed = createSeedDemoData();
    const baseDemo = seed.matches.find((m) => m.id === 'demo')!;
    const homeTeam = existing?.teams?.home || baseDemo.teams.home;
    const awayTeam = existing?.teams?.away || baseDemo.teams.away;

    const nextMatch: MatchRecord = {
      ...baseDemo,
      teams: { home: homeTeam, away: awayTeam },
      simulationCycle: nextCycle,
      latestSeq: preservedSeq,
      inningsHistory: [],
      currentInnings: 1,
      target: null,
      battingTeamCode: homeTeam.code,
      bowlingTeamCode: awayTeam.code,
      striker: homeTeam.players[0],
      nonStriker: homeTeam.players[1],
      nextBatterIndex: 2,
      currentBowler: awayTeam.bowlers[0],
      lastBowler: awayTeam.bowlers[1],
      totalLegalBallsCurrent: 0,
      currentOverNumber: 1,
      currentOverStarted: false,
      day: 1,
      session: 'Morning',
      status: 'live',
      updatedAt: new Date().toISOString(),
    };

    if (this.mode === 'mongodb') {
      await MatchModel.findOneAndUpdate({ id: 'demo' }, { $set: nextMatch }, { upsert: true });
      await CounterModel.findOneAndUpdate(
        { _id: 'ball-seq:demo' },
        { $max: { seq: preservedSeq } },
        { upsert: true }
      );
      return nextMatch;
    }

    return this.localMutex.run(() => {
      this.local.matches = this.local.matches.map((m) => (m.id === 'demo' ? nextMatch : m));
      this.local.counters['ball-seq:demo'] = Math.max(
        this.local.counters['ball-seq:demo'] || 0,
        preservedSeq
      );
      this.flushLocalNow();
      return nextMatch;
    });
  }

  // Atomic monotonic sequence allocator (guaranteed gap-free & duplicate-free under concurrent calls)
  async nextBallSequence(matchId: string): Promise<number> {
    const key = `ball-seq:${matchId}`;
    if (this.mode === 'mongodb') {
      const updated = await CounterModel.findOneAndUpdate(
        { _id: key },
        { $inc: { seq: 1 } },
        { upsert: true, returnDocument: 'after' }
      ).lean();
      return Number((updated as { seq: number }).seq);
    }

    return this.localMutex.run(() => {
      const next = (this.local.counters[key] || 0) + 1;
      this.local.counters[key] = next;
      this.schedulePersistLocal();
      return next;
    });
  }

  // Users
  async findUserByEmail(email: string): Promise<UserRecord | null> {
    const normalized = email.trim().toLowerCase();
    if (this.mode === 'mongodb') {
      const doc = await UserModel.findOne({ email: normalized }).lean();
      return (doc as UserRecord | null) || null;
    }
    return this.local.users.find((u) => u.email.toLowerCase() === normalized) || null;
  }

  async findUserById(id: string): Promise<UserRecord | null> {
    if (this.mode === 'mongodb') {
      const doc = await UserModel.findOne({ id }).lean();
      return (doc as UserRecord | null) || null;
    }
    return this.local.users.find((u) => u.id === id) || null;
  }

  async countAdmins(): Promise<number> {
    if (this.mode === 'mongodb') {
      return UserModel.countDocuments({ role: 'admin' });
    }
    return this.local.users.filter((u) => u.role === 'admin').length;
  }

  async countUsers(): Promise<number> {
    if (this.mode === 'mongodb') {
      return UserModel.countDocuments();
    }
    return this.local.users.length;
  }

  async createUser(user: UserRecord): Promise<UserRecord> {
    if (this.mode === 'mongodb') {
      await UserModel.create(user);
      return user;
    }
    return this.localMutex.run(() => {
      if (this.local.users.some((u) => u.email.toLowerCase() === user.email.toLowerCase())) {
        const err = new Error('An account with this email already exists.') as Error & { code?: number };
        err.code = 11000;
        throw err;
      }
      this.local.users.push(user);
      this.schedulePersistLocal();
      return user;
    });
  }

  // Matches
  async listMatches(): Promise<MatchRecord[]> {
    if (this.mode === 'mongodb') {
      const docs = await MatchModel.find().lean();
      return docs as unknown as MatchRecord[];
    }
    return [...this.local.matches];
  }

  async listRealMatches(): Promise<MatchRecord[]> {
    if (this.mode === 'mongodb') {
      const docs = await MatchModel.find({ source: 'real', isDemo: { $ne: true } })
        .sort({ updatedAt: -1 })
        .lean();
      return docs as unknown as MatchRecord[];
    }
    return this.local.matches
      .filter((m) => m.source === 'real' && !m.isDemo)
      .map((m) => structuredClone(m));
  }

  async getMatch(matchId: string): Promise<MatchRecord | null> {
    if (this.mode === 'mongodb') {
      const doc = await MatchModel.findOne({ id: matchId }).lean();
      return (doc as unknown as MatchRecord | null) || null;
    }
    const found = this.local.matches.find((m) => m.id === matchId);
    return found ? structuredClone(found) : null;
  }

  async saveMatch(match: MatchRecord): Promise<MatchRecord> {
    if (this.mode === 'mongodb') {
      await MatchModel.findOneAndUpdate({ id: match.id }, { $set: match }, { upsert: true });
      return match;
    }
    return this.localMutex.run(() => {
      const idx = this.local.matches.findIndex((m) => m.id === match.id);
      if (idx >= 0) this.local.matches[idx] = structuredClone(match);
      else this.local.matches.push(structuredClone(match));
      this.schedulePersistLocal();
      return match;
    });
  }

  async upsertSeriesBatch(items: SeriesRecord[]): Promise<void> {
    if (items.length === 0) return;
    if (this.mode === 'mongodb') {
      await SeriesModel.bulkWrite(
        items.map((item) => ({
          updateOne: {
            filter: { id: item.id },
            update: { $set: item },
            upsert: true,
          },
        }))
      );
      return;
    }
    await this.localMutex.run(() => {
      for (const item of items) {
        const idx = this.local.series.findIndex((s) => s.id === item.id);
        if (idx >= 0) this.local.series[idx] = structuredClone(item);
        else this.local.series.push(structuredClone(item));
      }
      this.schedulePersistLocal();
    });
  }

  async listSeries(): Promise<SeriesRecord[]> {
    if (this.mode === 'mongodb') {
      const docs = await SeriesModel.find().sort({ startDate: -1 }).limit(100).lean();
      return docs as unknown as SeriesRecord[];
    }
    return [...this.local.series].sort((a, b) => (b.startDate || '').localeCompare(a.startDate || ''));
  }

  // Balls — strictly persisted before broadcast with unique (matchId, seq)
  async insertBall(ball: BallEvent): Promise<BallEvent> {
    if (this.mode === 'mongodb') {
      await BallModel.create(ball);
      return ball;
    }
    return this.localMutex.run(() => {
      if (this.local.balls.some((b) => b.matchId === ball.matchId && b.seq === ball.seq)) {
        const err = new Error(`Duplicate ball sequence ${ball.seq} for match ${ball.matchId}`) as Error & { code?: number };
        err.code = 11000;
        throw err;
      }
      this.local.balls.push(structuredClone(ball));
      this.schedulePersistLocal();
      return ball;
    });
  }

  async hasBallByExternalId(matchId: string, externalBallId: string): Promise<boolean> {
    if (this.mode === 'mongodb') {
      const found = await BallModel.findOne({ matchId, externalBallId }, { _id: 1 }).lean();
      return Boolean(found);
    }
    return this.local.balls.some((b) => b.matchId === matchId && b.externalBallId === externalBallId);
  }

  async updateBallCommentary(
    matchId: string,
    seq: number,
    commentary: string,
    source: 'engine' | 'gemini' | 'provider'
  ): Promise<BallEvent | null> {
    if (this.mode === 'mongodb') {
      const updated = await BallModel.findOneAndUpdate(
        { matchId, seq },
        { $set: { commentary, commentarySource: source } },
        { returnDocument: 'after' }
      ).lean();
      return (updated as unknown as BallEvent | null) || null;
    }
    return this.localMutex.run(() => {
      const found = this.local.balls.find((b) => b.matchId === matchId && b.seq === seq);
      if (!found) return null;
      found.commentary = commentary;
      found.commentarySource = source;
      this.schedulePersistLocal();
      return structuredClone(found);
    });
  }

  async getBallsSince(matchId: string, sinceSeq = 0, limit = 1000): Promise<BallEvent[]> {
    const safeSince = Number.isFinite(sinceSeq) && sinceSeq >= 0 ? Math.floor(sinceSeq) : 0;
    const safeLimit = Math.max(1, Math.min(2000, Math.floor(limit)));
    if (this.mode === 'mongodb') {
      const docs = await BallModel.find({ matchId, seq: { $gt: safeSince } })
        .sort({ seq: 1 })
        .limit(safeLimit)
        .lean();
      return docs as unknown as BallEvent[];
    }
    return this.local.balls
      .filter((b) => b.matchId === matchId && b.seq > safeSince)
      .sort((a, b) => a.seq - b.seq)
      .slice(0, safeLimit)
      .map((b) => structuredClone(b));
  }

  async getAllBalls(matchId: string): Promise<BallEvent[]> {
    if (this.mode === 'mongodb') {
      const docs = await BallModel.find({ matchId }).sort({ seq: 1 }).lean();
      return docs as unknown as BallEvent[];
    }
    return this.local.balls
      .filter((b) => b.matchId === matchId)
      .sort((a, b) => a.seq - b.seq)
      .map((b) => structuredClone(b));
  }

  async getOverBalls(matchId: string, overNumber: number, innings?: number): Promise<BallEvent[]> {
    if (this.mode === 'mongodb') {
      const filter: Record<string, unknown> = { matchId, overNumber };
      if (innings !== undefined) filter.innings = innings;
      const docs = await BallModel.find(filter).sort({ seq: 1 }).lean();
      return docs as unknown as BallEvent[];
    }
    return this.local.balls
      .filter((b) => b.matchId === matchId && b.overNumber === overNumber && (innings === undefined || b.innings === innings))
      .sort((a, b) => a.seq - b.seq)
      .map((b) => structuredClone(b));
  }

  // Predictions (unique per matchId + userId + innings + overNumber)
  async createPrediction(pred: PredictionRecord): Promise<PredictionRecord> {
    if (this.mode === 'mongodb') {
      await PredictionModel.create(pred);
      return pred;
    }
    return this.localMutex.run(() => {
      const exists = this.local.predictions.some(
        (p) =>
          p.matchId === pred.matchId &&
          p.userId === pred.userId &&
          (p.innings || 1) === pred.innings &&
          p.overNumber === pred.overNumber
      );
      if (exists) {
        const err = new Error('You have already submitted a prediction for this over.') as Error & { code?: number };
        err.code = 11000;
        throw err;
      }
      this.local.predictions.push(structuredClone(pred));
      this.schedulePersistLocal();
      return pred;
    });
  }

  /**
   * Moves completed-cycle predictions to a cycle-scoped matchId key (e.g. "demo#cycle-1")
   * so historical predictions remain preserved while the next cycle starts cleanly without
   * violating the unique (matchId, userId, innings, overNumber) index.
   */
  async archivePredictionsForCycle(matchId: string, cycle: number): Promise<void> {
    const archiveKey = `${matchId}#cycle-${cycle}`;
    if (this.mode === 'mongodb') {
      await PredictionModel.updateMany(
        { matchId },
        { $set: { matchId: archiveKey, simulationCycle: cycle } }
      ).catch(() => undefined);
      return;
    }
    await this.localMutex.run(() => {
      let changed = false;
      for (const p of this.local.predictions) {
        if (p.matchId === matchId) {
          p.matchId = archiveKey;
          p.simulationCycle = p.simulationCycle || cycle;
          changed = true;
        }
      }
      if (changed) this.schedulePersistLocal();
    });
  }

  async getPendingPredictionsForOver(
    matchId: string,
    innings: 1 | 2 | 3 | 4,
    overNumber: number
  ): Promise<PredictionRecord[]> {
    if (this.mode === 'mongodb') {
      const docs = await PredictionModel.find({
        matchId,
        innings,
        overNumber,
        status: 'pending',
      }).lean();
      return docs as unknown as PredictionRecord[];
    }
    return this.local.predictions
      .filter(
        (p) =>
          p.matchId === matchId &&
          (p.innings || 1) === innings &&
          p.overNumber === overNumber &&
          p.status === 'pending'
      )
      .map((p) => structuredClone(p));
  }

  /**
   * Atomically transitions a prediction from 'pending' -> 'scored' at most once.
   * Returns null if already scored by another worker or request (prevents duplicate scoring).
   */
  async scorePredictionAtomically(
    predictionId: string,
    patch: Pick<
      PredictionRecord,
      'pointsAwarded' | 'actualRuns' | 'actualBucket' | 'hitType' | 'resultLabel' | 'scoredAt'
    >
  ): Promise<PredictionRecord | null> {
    if (this.mode === 'mongodb') {
      const updated = await PredictionModel.findOneAndUpdate(
        { id: predictionId, status: 'pending' },
        { $set: { ...patch, status: 'scored' } },
        { returnDocument: 'after' }
      ).lean();
      return (updated as unknown as PredictionRecord) || null;
    }
    return this.localMutex.run(() => {
      const idx = this.local.predictions.findIndex((p) => p.id === predictionId);
      if (idx < 0 || this.local.predictions[idx].status !== 'pending') {
        return null;
      }
      const next: PredictionRecord = {
        ...this.local.predictions[idx],
        ...patch,
        status: 'scored',
      };
      this.local.predictions[idx] = structuredClone(next);
      this.schedulePersistLocal();
      return structuredClone(next);
    });
  }

  async getUserPredictions(matchId: string, userId: string): Promise<PredictionRecord[]> {
    if (this.mode === 'mongodb') {
      const docs = await PredictionModel.find({ matchId, userId })
        .sort({ innings: -1, overNumber: -1 })
        .lean();
      return docs as unknown as PredictionRecord[];
    }
    return this.local.predictions
      .filter((p) => p.matchId === matchId && p.userId === userId)
      .sort((a, b) => (b.innings || 1) - (a.innings || 1) || b.overNumber - a.overNumber)
      .map((p) => structuredClone(p));
  }

  async getLeaderboard(matchId: string): Promise<LeaderboardEntry[]> {
    const preds =
      this.mode === 'mongodb'
        ? ((await PredictionModel.find({ matchId, status: 'scored' }).lean()) as unknown as PredictionRecord[])
        : this.local.predictions.filter((p) => p.matchId === matchId && p.status === 'scored');

    const byUser = new Map<string, PredictionRecord[]>();
    for (const p of preds) {
      const list = byUser.get(p.userId) || [];
      list.push(p);
      byUser.set(p.userId, list);
    }

    const entries: LeaderboardEntry[] = [];
    for (const [userId, userPreds] of byUser.entries()) {
      const sortedAsc = [...userPreds].sort(
        (a, b) => (a.innings || 1) - (b.innings || 1) || a.overNumber - b.overNumber
      );
      let totalPoints = 0;
      let exactHits = 0;
      let adjacentHits = 0;
      let misses = 0;
      let runningStreak = 0;
      let bestStreak = 0;

      for (const p of sortedAsc) {
        totalPoints += p.pointsAwarded;
        if (p.pointsAwarded === 10) {
          exactHits += 1;
          runningStreak += 1;
        } else if (p.pointsAwarded === 3) {
          adjacentHits += 1;
          runningStreak += 1;
        } else {
          misses += 1;
          runningStreak = 0;
        }
        if (runningStreak > bestStreak) bestStreak = runningStreak;
      }

      const totalPredictions = sortedAsc.length;
      const accuracyPct =
        totalPredictions > 0
          ? Number((((exactHits + adjacentHits * 0.5) / totalPredictions) * 100).toFixed(1))
          : 0;

      entries.push({
        rank: 0,
        userId,
        userName: sortedAsc[sortedAsc.length - 1].userName,
        totalPoints,
        exactHits,
        adjacentHits,
        misses,
        totalPredictions,
        accuracyPct,
        currentStreak: runningStreak,
        bestStreak,
      });
    }

    entries.sort(
      (a, b) =>
        b.totalPoints - a.totalPoints ||
        b.exactHits - a.exactHits ||
        b.currentStreak - a.currentStreak ||
        a.userName.localeCompare(b.userName)
    );

    return entries.map((e, idx) => ({ ...e, rank: idx + 1 }));
  }

  // Chat
  async insertChatMessage(msg: ChatMessageRecord): Promise<ChatMessageRecord> {
    if (this.mode === 'mongodb') {
      await ChatMessageModel.create(msg);
      return msg;
    }
    return this.localMutex.run(() => {
      this.local.chatMessages.push(structuredClone(msg));
      if (this.local.chatMessages.length > 500) {
        this.local.chatMessages = this.local.chatMessages.slice(-500);
      }
      this.schedulePersistLocal();
      return msg;
    });
  }

  async getRecentChatMessages(matchId: string, limit = 60): Promise<ChatMessageRecord[]> {
    if (this.mode === 'mongodb') {
      const docs = await ChatMessageModel.find({ matchId }).sort({ createdAt: -1 }).limit(limit).lean();
      return (docs as unknown as ChatMessageRecord[]).reverse();
    }
    return this.local.chatMessages
      .filter((m) => m.matchId === matchId)
      .slice(-limit)
      .map((m) => structuredClone(m));
  }

  // Moments
  async insertMoment(moment: MomentRecord): Promise<MomentRecord> {
    if (this.mode === 'mongodb') {
      await MomentModel.create(moment);
      return moment;
    }
    return this.localMutex.run(() => {
      this.local.moments.push(structuredClone(moment));
      this.schedulePersistLocal();
      return moment;
    });
  }

  async getMoments(matchId: string, limit = 30): Promise<MomentRecord[]> {
    if (this.mode === 'mongodb') {
      const docs = await MomentModel.find({ matchId }).sort({ seq: -1 }).limit(limit).lean();
      return docs as unknown as MomentRecord[];
    }
    return this.local.moments
      .filter((m) => m.matchId === matchId)
      .sort((a, b) => b.seq - a.seq)
      .slice(0, limit)
      .map((m) => structuredClone(m));
  }

  async incrementMomentShare(momentId: string): Promise<MomentRecord | null> {
    if (this.mode === 'mongodb') {
      const doc = await MomentModel.findOneAndUpdate(
        { id: momentId },
        { $inc: { shares: 1 } },
        { returnDocument: 'after' }
      ).lean();
      return (doc as unknown as MomentRecord | null) || null;
    }
    return this.localMutex.run(() => {
      const found = this.local.moments.find((m) => m.id === momentId);
      if (!found) return null;
      found.shares += 1;
      this.schedulePersistLocal();
      return structuredClone(found);
    });
  }

  // Fan Pulse
  async getPulse(matchId: string): Promise<FanPulseState> {
    const empty: FanPulseState = {
      matchId,
      votes: { battingDominance: 0, bowlingPressure: 0, balancedContest: 0 },
      cheers: { applause: 0, wicketRoar: 0, boundaryBell: 0 },
      updatedAt: new Date().toISOString(),
    };
    if (this.mode === 'mongodb') {
      const doc = await FanPulseModel.findOne({ matchId }).lean();
      return (doc as unknown as FanPulseState | null) || empty;
    }
    const found = this.local.pulses.find((p) => p.matchId === matchId);
    return found ? structuredClone(found) : empty;
  }

  async recordPulseAction(
    matchId: string,
    kind: 'vote' | 'cheer',
    key: string
  ): Promise<FanPulseState> {
    const now = new Date().toISOString();
    if (this.mode === 'mongodb') {
      const field = kind === 'vote' ? `votes.${key}` : `cheers.${key}`;
      const doc = await FanPulseModel.findOneAndUpdate(
        { matchId },
        { $inc: { [field]: 1 }, $set: { updatedAt: now } },
        { upsert: true, returnDocument: 'after' }
      ).lean();
      return doc as unknown as FanPulseState;
    }
    return this.localMutex.run(() => {
      let pulse = this.local.pulses.find((p) => p.matchId === matchId);
      if (!pulse) {
        pulse = {
          matchId,
          votes: { battingDominance: 0, bowlingPressure: 0, balancedContest: 0 },
          cheers: { applause: 0, wicketRoar: 0, boundaryBell: 0 },
          updatedAt: now,
        };
        this.local.pulses.push(pulse);
      }
      if (kind === 'vote' && key in pulse.votes) {
        pulse.votes[key as keyof FanPulseState['votes']] += 1;
      } else if (kind === 'cheer' && key in pulse.cheers) {
        pulse.cheers[key as keyof FanPulseState['cheers']] += 1;
      }
      pulse.updatedAt = now;
      this.schedulePersistLocal();
      return structuredClone(pulse);
    });
  }

  // Audit logs
  async logAudit(entry: Omit<AuditLogRecord, 'id' | 'createdAt'>): Promise<void> {
    const record: AuditLogRecord = {
      id: `audit-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      createdAt: new Date().toISOString(),
      ...entry,
    };
    if (this.mode === 'mongodb') {
      await AuditLogModel.create(record).catch(() => undefined);
      return;
    }
    await this.localMutex.run(() => {
      this.local.auditLogs.push(record);
      if (this.local.auditLogs.length > 200) {
        this.local.auditLogs = this.local.auditLogs.slice(-200);
      }
      this.schedulePersistLocal();
    });
  }

  async getAuditLogs(limit = 40): Promise<AuditLogRecord[]> {
    if (this.mode === 'mongodb') {
      const docs = await AuditLogModel.find().sort({ createdAt: -1 }).limit(limit).lean();
      return docs as unknown as AuditLogRecord[];
    }
    return this.local.auditLogs.slice(-limit).reverse().map((l) => structuredClone(l));
  }

  // ── Innings persistence ──────────────────────────────────────────────────
  async upsertInnings(matchId: string, summary: InningsSummary): Promise<PersistedInnings> {
    const doc: PersistedInnings = {
      ...summary,
      matchId,
      updatedAt: new Date().toISOString(),
    };
    if (this.mode === 'mongodb') {
      await InningsModel.findOneAndUpdate(
        { matchId, innings: summary.innings },
        { $set: doc },
        { upsert: true }
      );
      return doc;
    }
    return this.localMutex.run(() => {
      const idx = this.local.innings.findIndex(
        (i) => i.matchId === matchId && i.innings === summary.innings
      );
      if (idx >= 0) this.local.innings[idx] = structuredClone(doc);
      else this.local.innings.push(structuredClone(doc));
      this.schedulePersistLocal();
      return doc;
    });
  }

  async getInningsForMatch(matchId: string): Promise<PersistedInnings[]> {
    if (this.mode === 'mongodb') {
      const docs = await InningsModel.find({ matchId }).sort({ innings: 1 }).lean();
      return docs as unknown as PersistedInnings[];
    }
    return this.local.innings
      .filter((i) => i.matchId === matchId)
      .sort((a, b) => a.innings - b.innings)
      .map((i) => structuredClone(i));
  }

  // ── Players persistence ──────────────────────────────────────────────────
  async listPlayers(filters: { teamCode?: string; role?: string } = {}): Promise<PlayerRecord[]> {
    if (this.mode === 'mongodb') {
      const q: Record<string, unknown> = {};
      if (filters.teamCode) q.teamCode = filters.teamCode.toUpperCase();
      if (filters.role) q.role = filters.role;
      const docs = await PlayerModel.find(q).sort({ teamCode: 1, name: 1 }).lean();
      return docs as unknown as PlayerRecord[];
    }
    return this.local.players
      .filter((p) => {
        if (filters.teamCode && p.teamCode.toUpperCase() !== filters.teamCode.toUpperCase()) return false;
        if (filters.role && p.role !== filters.role) return false;
        return true;
      })
      .sort((a, b) => a.teamCode.localeCompare(b.teamCode) || a.name.localeCompare(b.name))
      .map((p) => structuredClone(p));
  }

  async updatePlayerStatsFromBall(ball: BallEvent): Promise<void> {
    const now = new Date().toISOString();
    if (this.mode === 'mongodb') {
      const batInc: Record<string, number> = {
        'careerSummary.runs': ball.runsOffBat,
        'careerSummary.ballsFaced': ball.extraType === 'wide' ? 0 : 1,
        'careerSummary.fours': ball.runsOffBat === 4 ? 1 : 0,
        'careerSummary.sixes': ball.runsOffBat === 6 ? 1 : 0,
      };
      const bowlerRuns =
        ball.extraType === 'bye' || ball.extraType === 'legbye' ? 0 : ball.runsOffBat + ball.extras;
      const bowlInc: Record<string, number> = {
        'careerSummary.legalBallsBowled': ball.legalBall ? 1 : 0,
        'careerSummary.runsConceded': bowlerRuns,
        'careerSummary.wickets': ball.isWicket && ball.wicketType !== 'runout' ? 1 : 0,
      };
      await Promise.all([
        PlayerModel.updateOne(
          { name: ball.batter, teamName: ball.battingTeam },
          { $inc: batInc, $set: { updatedAt: now } }
        ),
        PlayerModel.updateOne(
          { name: ball.bowler, teamName: ball.bowlingTeam },
          { $inc: bowlInc, $set: { updatedAt: now } }
        ),
      ]);
      return;
    }

    await this.localMutex.run(() => {
      const batter = this.local.players.find(
        (p) => p.name === ball.batter && p.teamName === ball.battingTeam
      );
      if (batter) {
        batter.careerSummary.runs += ball.runsOffBat;
        if (ball.extraType !== 'wide') batter.careerSummary.ballsFaced += 1;
        if (ball.runsOffBat === 4) batter.careerSummary.fours += 1;
        if (ball.runsOffBat === 6) batter.careerSummary.sixes += 1;
        batter.updatedAt = now;
      }
      const bowler = this.local.players.find(
        (p) => p.name === ball.bowler && p.teamName === ball.bowlingTeam
      );
      if (bowler) {
        const bowlerRuns =
          ball.extraType === 'bye' || ball.extraType === 'legbye' ? 0 : ball.runsOffBat + ball.extras;
        if (ball.legalBall) bowler.careerSummary.legalBallsBowled += 1;
        bowler.careerSummary.runsConceded += bowlerRuns;
        if (ball.isWicket && ball.wicketType !== 'runout') bowler.careerSummary.wickets += 1;
        bowler.updatedAt = now;
      }
      this.schedulePersistLocal();
    });
  }

  // ── Commentary persistence & pagination ──────────────────────────────────
  async upsertCommentary(record: CommentaryRecord): Promise<CommentaryRecord> {
    if (this.mode === 'mongodb') {
      await CommentaryModel.findOneAndUpdate(
        { matchId: record.matchId, seq: record.seq },
        { $set: record },
        { upsert: true }
      );
      return record;
    }
    return this.localMutex.run(() => {
      const idx = this.local.commentary.findIndex(
        (c) => c.matchId === record.matchId && c.seq === record.seq
      );
      if (idx >= 0) this.local.commentary[idx] = structuredClone(record);
      else this.local.commentary.push(structuredClone(record));
      this.schedulePersistLocal();
      return record;
    });
  }

  async getCommentaryPaginated(
    matchId: string,
    opts: { page: number; limit: number; highlightsOnly?: boolean }
  ): Promise<{ commentary: CommentaryRecord[]; pagination: PaginationMeta }> {
    const page = Math.max(1, opts.page);
    const limit = Math.max(1, Math.min(100, opts.limit));
    const skip = (page - 1) * limit;

    if (this.mode === 'mongodb') {
      const filter: Record<string, unknown> = { matchId };
      if (opts.highlightsOnly) filter.isHighlight = true;
      const [docs, total] = await Promise.all([
        CommentaryModel.find(filter).sort({ seq: -1 }).skip(skip).limit(limit).lean(),
        CommentaryModel.countDocuments(filter),
      ]);
      const totalPages = Math.max(1, Math.ceil(total / limit));
      return {
        commentary: docs as unknown as CommentaryRecord[],
        pagination: {
          page,
          limit,
          total,
          totalPages,
          hasMore: page < totalPages,
        },
      };
    }

    const filtered = this.local.commentary
      .filter((c) => c.matchId === matchId && (!opts.highlightsOnly || c.isHighlight))
      .sort((a, b) => b.seq - a.seq);
    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    return {
      commentary: filtered.slice(skip, skip + limit).map((c) => structuredClone(c)),
      pagination: {
        page,
        limit,
        total,
        totalPages,
        hasMore: page < totalPages,
      },
    };
  }

  // ── FanReaction persistence ──────────────────────────────────────────────
  async insertFanReaction(reaction: Omit<FanReactionRecord, 'id' | 'createdAt'>): Promise<FanReactionRecord> {
    const record: FanReactionRecord = {
      id: `rxn-${crypto.randomUUID()}`,
      createdAt: new Date().toISOString(),
      ...reaction,
    };
    if (this.mode === 'mongodb') {
      await FanReactionModel.create(record);
      return record;
    }
    return this.localMutex.run(() => {
      this.local.fanReactions.push(structuredClone(record));
      if (this.local.fanReactions.length > 2000) {
        this.local.fanReactions = this.local.fanReactions.slice(-2000);
      }
      this.schedulePersistLocal();
      return record;
    });
  }

  // ── Notifications persistence & pagination ───────────────────────────────
  async insertNotification(
    notif: Omit<NotificationRecord, 'id' | 'createdAt' | 'readBy'>
  ): Promise<NotificationRecord> {
    const record: NotificationRecord = {
      id: `notif-${crypto.randomUUID()}`,
      readBy: [],
      createdAt: new Date().toISOString(),
      ...notif,
    };
    if (this.mode === 'mongodb') {
      await NotificationModel.create(record);
      return record;
    }
    return this.localMutex.run(() => {
      this.local.notifications.push(structuredClone(record));
      if (this.local.notifications.length > 500) {
        this.local.notifications = this.local.notifications.slice(-500);
      }
      this.schedulePersistLocal();
      return record;
    });
  }

  async getNotificationsPaginated(
    matchId: string,
    opts: { page: number; limit: number; type?: string }
  ): Promise<{ notifications: NotificationRecord[]; pagination: PaginationMeta }> {
    const page = Math.max(1, opts.page);
    const limit = Math.max(1, Math.min(100, opts.limit));
    const skip = (page - 1) * limit;

    if (this.mode === 'mongodb') {
      const filter: Record<string, unknown> = { matchId };
      if (opts.type) filter.type = opts.type;
      const [docs, total] = await Promise.all([
        NotificationModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
        NotificationModel.countDocuments(filter),
      ]);
      const totalPages = Math.max(1, Math.ceil(total / limit));
      return {
        notifications: docs as unknown as NotificationRecord[],
        pagination: { page, limit, total, totalPages, hasMore: page < totalPages },
      };
    }

    const filtered = this.local.notifications
      .filter((n) => n.matchId === matchId && (!opts.type || n.type === opts.type))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    return {
      notifications: filtered.slice(skip, skip + limit).map((n) => structuredClone(n)),
      pagination: { page, limit, total, totalPages, hasMore: page < totalPages },
    };
  }

  async markNotificationRead(notificationId: string, userId: string): Promise<NotificationRecord | null> {
    if (this.mode === 'mongodb') {
      const doc = await NotificationModel.findOneAndUpdate(
        { id: notificationId },
        { $addToSet: { readBy: userId } },
        { returnDocument: 'after' }
      ).lean();
      return (doc as unknown as NotificationRecord | null) || null;
    }
    return this.localMutex.run(() => {
      const found = this.local.notifications.find((n) => n.id === notificationId);
      if (!found) return null;
      if (!found.readBy.includes(userId)) found.readBy.push(userId);
      this.schedulePersistLocal();
      return structuredClone(found);
    });
  }

  // ── Paginated historical balls & chat ────────────────────────────────────
  async getBallsPaginated(
    matchId: string,
    opts: { since?: number; page: number; limit: number; innings?: number; order?: 'asc' | 'desc' }
  ): Promise<{ balls: BallEvent[]; pagination: PaginationMeta }> {
    const page = Math.max(1, opts.page);
    const limit = Math.max(1, Math.min(500, opts.limit));
    const skip = (page - 1) * limit;
    const sortDir = opts.order === 'desc' ? -1 : 1;

    if (this.mode === 'mongodb') {
      const filter: Record<string, unknown> = { matchId };
      if (opts.since !== undefined) filter.seq = { $gt: opts.since };
      if (opts.innings !== undefined) filter.innings = opts.innings;
      const [docs, total] = await Promise.all([
        BallModel.find(filter).sort({ seq: sortDir }).skip(skip).limit(limit).lean(),
        BallModel.countDocuments(filter),
      ]);
      const balls = docs as unknown as BallEvent[];
      const totalPages = Math.max(1, Math.ceil(total / limit));
      const lastSeq = balls.length > 0 ? balls[balls.length - 1].seq : null;
      return {
        balls,
        pagination: {
          page,
          limit,
          total,
          totalPages,
          hasMore: page < totalPages,
          nextCursor: page < totalPages ? lastSeq : null,
        },
      };
    }

    const filtered = this.local.balls
      .filter((b) => {
        if (b.matchId !== matchId) return false;
        if (opts.since !== undefined && b.seq <= opts.since) return false;
        if (opts.innings !== undefined && b.innings !== opts.innings) return false;
        return true;
      })
      .sort((a, b) => (sortDir === 1 ? a.seq - b.seq : b.seq - a.seq));
    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const slice = filtered.slice(skip, skip + limit).map((b) => structuredClone(b));
    const lastSeq = slice.length > 0 ? slice[slice.length - 1].seq : null;
    return {
      balls: slice,
      pagination: {
        page,
        limit,
        total,
        totalPages,
        hasMore: page < totalPages,
        nextCursor: page < totalPages ? lastSeq : null,
      },
    };
  }

  async getChatPaginated(
    matchId: string,
    opts: { page: number; limit: number; before?: string }
  ): Promise<{ messages: ChatMessageRecord[]; pagination: PaginationMeta }> {
    const page = Math.max(1, opts.page);
    const limit = Math.max(1, Math.min(100, opts.limit));
    const skip = (page - 1) * limit;

    if (this.mode === 'mongodb') {
      const filter: Record<string, unknown> = { matchId };
      if (opts.before) filter.createdAt = { $lt: opts.before };
      const [docs, total] = await Promise.all([
        ChatMessageModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
        ChatMessageModel.countDocuments(filter),
      ]);
      const ordered = (docs as unknown as ChatMessageRecord[]).reverse();
      const totalPages = Math.max(1, Math.ceil(total / limit));
      const oldest = ordered.length > 0 ? ordered[0].createdAt : null;
      return {
        messages: ordered,
        pagination: {
          page,
          limit,
          total,
          totalPages,
          hasMore: page < totalPages,
          nextCursor: page < totalPages ? oldest : null,
        },
      };
    }

    const filteredDesc = this.local.chatMessages
      .filter((m) => m.matchId === matchId && (!opts.before || m.createdAt < opts.before))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const total = filteredDesc.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const pageSlice = filteredDesc.slice(skip, skip + limit).reverse().map((m) => structuredClone(m));
    const oldest = pageSlice.length > 0 ? pageSlice[0].createdAt : null;
    return {
      messages: pageSlice,
      pagination: {
        page,
        limit,
        total,
        totalPages,
        hasMore: page < totalPages,
        nextCursor: page < totalPages ? oldest : null,
      },
    };
  }

  async getChatMessageById(matchId: string, messageId: string): Promise<ChatMessageRecord | null> {
    if (this.mode === 'mongodb') {
      const doc = await ChatMessageModel.findOne({ matchId, id: messageId }).lean();
      return (doc as unknown as ChatMessageRecord) || null;
    }
    const found = this.local.chatMessages.find((m) => m.matchId === matchId && m.id === messageId);
    return found ? structuredClone(found) : null;
  }

  async createChatReport(report: ChatReportRecord): Promise<ChatReportRecord> {
    if (this.mode === 'mongodb') {
      await ChatReportModel.create(report);
      await ChatMessageModel.updateOne({ id: report.messageId }, { $inc: { reportCount: 1 } });
      return report;
    }
    return this.localMutex.run(() => {
      const duplicate = this.local.chatReports.some(
        (r) => r.messageId === report.messageId && r.reporterUserId === report.reporterUserId
      );
      if (duplicate) {
        const err = new Error('You have already reported this message.') as Error & { code?: number };
        err.code = 11000;
        throw err;
      }
      this.local.chatReports.unshift(structuredClone(report));
      if (this.local.chatReports.length > 500) {
        this.local.chatReports = this.local.chatReports.slice(0, 500);
      }
      const msg = this.local.chatMessages.find((m) => m.id === report.messageId);
      if (msg) msg.reportCount = (msg.reportCount || 0) + 1;
      this.schedulePersistLocal();
      return report;
    });
  }

  async listChatReports(limit = 50): Promise<ChatReportRecord[]> {
    if (this.mode === 'mongodb') {
      const docs = await ChatReportModel.find({}).sort({ createdAt: -1 }).limit(limit).lean();
      return docs as unknown as ChatReportRecord[];
    }
    return this.local.chatReports.slice(0, limit).map((r) => structuredClone(r));
  }

  async upsertChatMute(mute: ChatMuteRecord): Promise<ChatMuteRecord> {
    if (this.mode === 'mongodb') {
      await ChatMuteModel.findOneAndUpdate(
        {
          matchId: mute.matchId,
          scope: mute.scope,
          actorUserId: mute.actorUserId,
          mutedUserId: mute.mutedUserId,
        },
        { $set: mute },
        { upsert: true }
      );
      return mute;
    }
    return this.localMutex.run(() => {
      const idx = this.local.chatMutes.findIndex(
        (m) =>
          m.matchId === mute.matchId &&
          m.scope === mute.scope &&
          m.actorUserId === mute.actorUserId &&
          m.mutedUserId === mute.mutedUserId
      );
      if (idx >= 0) this.local.chatMutes[idx] = structuredClone(mute);
      else this.local.chatMutes.push(structuredClone(mute));
      this.schedulePersistLocal();
      return mute;
    });
  }

  async removeChatMute(
    matchId: string,
    scope: 'personal' | 'admin',
    actorUserId: string,
    mutedUserId: string
  ): Promise<boolean> {
    if (this.mode === 'mongodb') {
      const res = await ChatMuteModel.deleteOne({ matchId, scope, actorUserId, mutedUserId });
      return (res.deletedCount || 0) > 0;
    }
    return this.localMutex.run(() => {
      const before = this.local.chatMutes.length;
      this.local.chatMutes = this.local.chatMutes.filter(
        (m) =>
          !(
            m.matchId === matchId &&
            m.scope === scope &&
            (scope === 'admin' || m.actorUserId === actorUserId) &&
            m.mutedUserId === mutedUserId
          )
      );
      if (this.local.chatMutes.length !== before) {
        this.schedulePersistLocal();
        return true;
      }
      return false;
    });
  }

  async getPersonalMutes(matchId: string, actorUserId: string): Promise<ChatMuteRecord[]> {
    const now = new Date().toISOString();
    if (this.mode === 'mongodb') {
      const docs = await ChatMuteModel.find({
        matchId,
        scope: 'personal',
        actorUserId,
        $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
      }).lean();
      return docs as unknown as ChatMuteRecord[];
    }
    return this.local.chatMutes
      .filter(
        (m) =>
          m.matchId === matchId &&
          m.scope === 'personal' &&
          m.actorUserId === actorUserId &&
          (!m.expiresAt || m.expiresAt > now)
      )
      .map((m) => structuredClone(m));
  }

  async getActiveAdminMute(matchId: string, userId: string): Promise<ChatMuteRecord | null> {
    const now = new Date().toISOString();
    if (this.mode === 'mongodb') {
      const doc = await ChatMuteModel.findOne({
        matchId,
        scope: 'admin',
        mutedUserId: userId,
        $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
      }).lean();
      return (doc as unknown as ChatMuteRecord) || null;
    }
    const found = this.local.chatMutes.find(
      (m) =>
        m.matchId === matchId &&
        m.scope === 'admin' &&
        m.mutedUserId === userId &&
        (!m.expiresAt || m.expiresAt > now)
    );
    return found ? structuredClone(found) : null;
  }

  async updateUserLastLogin(userId: string): Promise<void> {
    const now = new Date().toISOString();
    if (this.mode === 'mongodb') {
      await UserModel.updateOne({ id: userId }, { $set: { lastLoginAt: now } });
      return;
    }
    await this.localMutex.run(() => {
      const found = this.local.users.find((u) => u.id === userId);
      if (found) {
        (found as UserRecord & { lastLoginAt?: string }).lastLoginAt = now;
        this.schedulePersistLocal();
      }
    });
  }

  // ── Web Push Subscriptions & Deduplication ──────────────────────────────
  async upsertPushSubscription(input: {
    endpoint: string;
    keys: { p256dh: string; auth: string };
    userId?: string | null;
    followedMatches?: string[];
    isDemoEnabled?: boolean;
    preferences?: Partial<PushPreferences>;
    userAgent?: string | null;
  }): Promise<PushSubscriptionRecord> {
    const now = new Date().toISOString();
    const cleanMatches = Array.from(
      new Set((input.followedMatches || []).map((m) => String(m).trim()).filter(Boolean))
    );

    if (this.mode === 'mongodb') {
      const existing = (await PushSubscriptionModel.findOne({
        endpoint: input.endpoint,
      }).lean()) as unknown as PushSubscriptionRecord | null;

      const mergedPrefs: PushPreferences = {
        wickets: input.preferences?.wickets ?? existing?.preferences?.wickets ?? true,
        matchStart: input.preferences?.matchStart ?? existing?.preferences?.matchStart ?? false,
        inningsComplete:
          input.preferences?.inningsComplete ?? existing?.preferences?.inningsComplete ?? false,
        matchResult: input.preferences?.matchResult ?? existing?.preferences?.matchResult ?? false,
      };
      const mergedMatches = existing
        ? Array.from(new Set([...(existing.followedMatches || []), ...cleanMatches]))
        : cleanMatches;

      const doc = (await PushSubscriptionModel.findOneAndUpdate(
        { endpoint: input.endpoint },
        {
          $set: {
            keys: input.keys,
            userId: input.userId ?? existing?.userId ?? null,
            followedMatches: mergedMatches,
            // Demo Arena push alerts NEVER enable automatically unless explicitly opted in
            isDemoEnabled: input.isDemoEnabled ?? existing?.isDemoEnabled ?? false,
            preferences: mergedPrefs,
            userAgent: input.userAgent ?? existing?.userAgent ?? null,
            updatedAt: now,
          },
          $setOnInsert: {
            id: `psub-${crypto.randomUUID()}`,
            endpoint: input.endpoint,
            createdAt: now,
          },
        },
        { upsert: true, returnDocument: 'after' }
      ).lean()) as unknown as PushSubscriptionRecord;
      return doc;
    }

    return this.localMutex.run(() => {
      const existing = this.local.pushSubscriptions.find((s) => s.endpoint === input.endpoint);
      if (existing) {
        existing.keys = input.keys;
        existing.userId = input.userId ?? existing.userId ?? null;
        existing.followedMatches = Array.from(
          new Set([...existing.followedMatches, ...cleanMatches])
        );
        if (input.isDemoEnabled !== undefined) {
          existing.isDemoEnabled = input.isDemoEnabled;
        }
        if (input.preferences) {
          existing.preferences = { ...existing.preferences, ...input.preferences };
        }
        existing.userAgent = input.userAgent ?? existing.userAgent ?? null;
        existing.updatedAt = now;
        this.schedulePersistLocal();
        return structuredClone(existing);
      }

      const record: PushSubscriptionRecord = {
        id: `psub-${crypto.randomUUID()}`,
        endpoint: input.endpoint,
        keys: input.keys,
        userId: input.userId ?? null,
        followedMatches: cleanMatches,
        isDemoEnabled: input.isDemoEnabled === true,
        preferences: {
          wickets: input.preferences?.wickets ?? true,
          matchStart: input.preferences?.matchStart ?? false,
          inningsComplete: input.preferences?.inningsComplete ?? false,
          matchResult: input.preferences?.matchResult ?? false,
        },
        userAgent: input.userAgent ?? null,
        createdAt: now,
        updatedAt: now,
      };
      this.local.pushSubscriptions.push(record);
      this.schedulePersistLocal();
      return structuredClone(record);
    });
  }

  async getPushSubscriptionByEndpoint(endpoint: string): Promise<PushSubscriptionRecord | null> {
    if (this.mode === 'mongodb') {
      const doc = await PushSubscriptionModel.findOne({ endpoint }).lean();
      return (doc as unknown as PushSubscriptionRecord | null) || null;
    }
    const found = this.local.pushSubscriptions.find((s) => s.endpoint === endpoint);
    return found ? structuredClone(found) : null;
  }

  async deletePushSubscription(endpoint: string): Promise<boolean> {
    if (this.mode === 'mongodb') {
      const res = await PushSubscriptionModel.deleteOne({ endpoint });
      return (res.deletedCount || 0) > 0;
    }
    return this.localMutex.run(() => {
      const before = this.local.pushSubscriptions.length;
      this.local.pushSubscriptions = this.local.pushSubscriptions.filter(
        (s) => s.endpoint !== endpoint
      );
      const removed = this.local.pushSubscriptions.length < before;
      if (removed) this.schedulePersistLocal();
      return removed;
    });
  }

  async updatePushPreferences(
    endpoint: string,
    patch: {
      followedMatches?: string[];
      followMatchId?: string;
      unfollowMatchId?: string;
      isDemoEnabled?: boolean;
      preferences?: Partial<PushPreferences>;
    }
  ): Promise<PushSubscriptionRecord | null> {
    const existing = await this.getPushSubscriptionByEndpoint(endpoint);
    if (!existing) return null;

    let nextMatches = patch.followedMatches
      ? Array.from(new Set(patch.followedMatches.map((m) => m.trim()).filter(Boolean)))
      : [...existing.followedMatches];
    if (patch.followMatchId && !nextMatches.includes(patch.followMatchId)) {
      nextMatches.push(patch.followMatchId);
    }
    if (patch.unfollowMatchId) {
      nextMatches = nextMatches.filter((m) => m !== patch.unfollowMatchId);
    }
    const nextPrefs: PushPreferences = {
      ...existing.preferences,
      ...(patch.preferences || {}),
    };
    const nextDemo =
      patch.isDemoEnabled !== undefined ? patch.isDemoEnabled : existing.isDemoEnabled;
    const now = new Date().toISOString();

    if (this.mode === 'mongodb') {
      const updated = await PushSubscriptionModel.findOneAndUpdate(
        { endpoint },
        {
          $set: {
            followedMatches: nextMatches,
            isDemoEnabled: nextDemo,
            preferences: nextPrefs,
            updatedAt: now,
          },
        },
        { returnDocument: 'after' }
      ).lean();
      return (updated as unknown as PushSubscriptionRecord | null) || null;
    }

    return this.localMutex.run(() => {
      const found = this.local.pushSubscriptions.find((s) => s.endpoint === endpoint);
      if (!found) return null;
      found.followedMatches = nextMatches;
      found.isDemoEnabled = nextDemo;
      found.preferences = nextPrefs;
      found.updatedAt = now;
      this.schedulePersistLocal();
      return structuredClone(found);
    });
  }

  async listPushSubscriptionsForMatch(
    matchId: string,
    isDemo: boolean,
    prefKey: keyof PushPreferences
  ): Promise<PushSubscriptionRecord[]> {
    if (this.mode === 'mongodb') {
      const filter: Record<string, unknown> = {
        followedMatches: matchId,
        [`preferences.${prefKey}`]: true,
      };
      if (isDemo) {
        filter.isDemoEnabled = true;
      }
      const docs = await PushSubscriptionModel.find(filter).lean();
      return docs as unknown as PushSubscriptionRecord[];
    }
    return this.local.pushSubscriptions
      .filter((s) => {
        if (!s.followedMatches.includes(matchId)) return false;
        if (!s.preferences?.[prefKey]) return false;
        if (isDemo && !s.isDemoEnabled) return false;
        return true;
      })
      .map((s) => structuredClone(s));
  }

  async claimPushDelivery(
    matchId: string,
    eventKey: string,
    endpoint: string,
    seq?: number | null
  ): Promise<boolean> {
    if (this.mode === 'mongodb') {
      try {
        await PushDeliveryLogModel.create({
          id: `pdl-${crypto.randomUUID()}`,
          matchId,
          eventKey,
          endpoint,
          seq: seq ?? null,
        });
        return true;
      } catch (err) {
        if ((err as { code?: number }).code === 11000) return false;
        throw err;
      }
    }
    return this.localMutex.run(() => {
      const exists = this.local.pushDeliveryLogs.some(
        (l) => l.matchId === matchId && l.eventKey === eventKey && l.endpoint === endpoint
      );
      if (exists) return false;
      this.local.pushDeliveryLogs.push({
        id: `pdl-${crypto.randomUUID()}`,
        matchId,
        eventKey,
        endpoint,
        seq: seq ?? null,
        createdAt: new Date().toISOString(),
      });
      if (this.local.pushDeliveryLogs.length > 2000) {
        this.local.pushDeliveryLogs = this.local.pushDeliveryLogs.slice(-2000);
      }
      this.schedulePersistLocal();
      return true;
    });
  }

  async close(): Promise<void> {
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    this.flushLocalNow();
    if (this.mode === 'mongodb') {
      await mongoose.disconnect().catch(() => undefined);
    }
  }
}

export const db = new KrikbuzzDatabase();
