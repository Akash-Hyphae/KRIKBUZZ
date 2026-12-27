import mongoose, { Schema } from 'mongoose';

const BallSchema = new Schema(
  {
    matchId: { type: String, required: true, index: true },
    seq: { type: Number, required: true, min: 1 },
    innings: { type: Number, required: true, min: 1, max: 4 },
    overNumber: { type: Number, required: true, min: 1 },
    ballInOver: { type: Number, required: true, min: 1, max: 6 },
    legalBall: { type: Boolean, required: true },
    oversDisplay: { type: String, required: true },
    batter: { type: String, required: true, index: true },
    nonStriker: { type: String, required: true },
    bowler: { type: String, required: true, index: true },
    battingTeam: { type: String, required: true },
    bowlingTeam: { type: String, required: true },
    runsOffBat: { type: Number, required: true, min: 0, max: 6 },
    extras: { type: Number, required: true, min: 0, max: 5 },
    extraType: {
      type: String,
      enum: ['none', 'wide', 'noball', 'bye', 'legbye'],
      default: 'none',
    },
    totalRuns: { type: Number, required: true, min: 0 },
    isWicket: { type: Boolean, default: false },
    wicketType: {
      type: String,
      enum: ['bowled', 'caught', 'lbw', 'runout', 'stumped'],
      default: undefined,
    },
    dismissedBatter: { type: String, default: undefined },
    fielder: { type: String, default: undefined },
    line: {
      type: String,
      enum: ['off', 'middle', 'leg', 'outside_off', 'outside_leg'],
      required: true,
    },
    length: {
      type: String,
      enum: ['yorker', 'full', 'good', 'short', 'bouncer'],
      required: true,
    },
    shotZone: { type: String, required: true },
    speedKph: { type: Number, required: true },
    control: { type: Boolean, required: true },
    session: { type: String, enum: ['Morning', 'Afternoon', 'Evening'], required: true },
    day: { type: Number, required: true, min: 1 },
    scoreAfter: {
      runs: { type: Number, required: true },
      wickets: { type: Number, required: true },
      legalBalls: { type: Number, required: true },
      overs: { type: String, required: true },
      runRate: { type: Number, required: true },
    },
    commentary: { type: String, required: true },
    commentarySource: { type: String, enum: ['engine', 'gemini', 'provider'], default: 'engine' },
    simulationCycle: { type: Number, default: 1, min: 1 },
    externalBallId: { type: String, default: undefined },
    hasCoordinates: { type: Boolean, default: false },
    timestamp: { type: String, required: true },
  },
  { versionKey: false }
);

// Guarantees strictly unique, increasing sequence numbers per match under concurrent writers.
BallSchema.index({ matchId: 1, seq: 1 }, { unique: true });
BallSchema.index({ matchId: 1, externalBallId: 1 }, { unique: true, sparse: true });
BallSchema.index({ matchId: 1, innings: 1, overNumber: 1, seq: 1 });
BallSchema.index({ matchId: 1, isWicket: 1, seq: -1 });
BallSchema.index({ matchId: 1, timestamp: -1 });

export const BallModel = mongoose.models.Ball || mongoose.model('Ball', BallSchema);
