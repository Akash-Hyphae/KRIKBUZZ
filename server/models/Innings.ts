import mongoose, { Schema } from 'mongoose';

const BattingLineSchema = new Schema(
  {
    name: { type: String, required: true },
    runs: { type: Number, default: 0, min: 0 },
    balls: { type: Number, default: 0, min: 0 },
    fours: { type: Number, default: 0, min: 0 },
    sixes: { type: Number, default: 0, min: 0 },
    strikeRate: { type: Number, default: 0 },
    isOut: { type: Boolean, default: false },
    dismissalText: { type: String, default: 'not out' },
    battingOrder: { type: Number, required: true },
  },
  { _id: false }
);

const BowlingLineSchema = new Schema(
  {
    name: { type: String, required: true },
    overs: { type: String, default: '0.0' },
    legalBalls: { type: Number, default: 0, min: 0 },
    maidens: { type: Number, default: 0, min: 0 },
    runs: { type: Number, default: 0, min: 0 },
    wickets: { type: Number, default: 0, min: 0 },
    economy: { type: Number, default: 0 },
    dots: { type: Number, default: 0, min: 0 },
  },
  { _id: false }
);

const FallOfWicketSchema = new Schema(
  {
    wicketNumber: { type: Number, required: true },
    score: { type: Number, required: true },
    overs: { type: String, required: true },
    batter: { type: String, required: true },
    dismissalText: { type: String, required: true },
    seq: { type: Number, default: 0 },
  },
  { _id: false }
);

const PartnershipSchema = new Schema(
  {
    number: { type: Number, required: true },
    batter1: { type: String, required: true },
    batter2: { type: String, required: true },
    runs: { type: Number, default: 0 },
    balls: { type: Number, default: 0 },
    startedAtScore: { type: Number, default: 0 },
    active: { type: Boolean, default: false },
  },
  { _id: false }
);

const InningsSchema = new Schema(
  {
    matchId: { type: String, required: true, index: true },
    innings: { type: Number, required: true, min: 1, max: 4 },
    battingTeam: { type: String, required: true },
    bowlingTeam: { type: String, required: true },
    runs: { type: Number, default: 0, min: 0 },
    wickets: { type: Number, default: 0, min: 0, max: 10 },
    legalBalls: { type: Number, default: 0, min: 0 },
    overs: { type: String, default: '0.0' },
    runRate: { type: Number, default: 0 },
    extrasTotal: { type: Number, default: 0, min: 0 },
    extrasBreakdown: {
      wides: { type: Number, default: 0, min: 0 },
      noballs: { type: Number, default: 0, min: 0 },
      byes: { type: Number, default: 0, min: 0 },
      legbyes: { type: Number, default: 0, min: 0 },
    },
    declared: { type: Boolean, default: false },
    completed: { type: Boolean, default: false },
    batting: { type: [BattingLineSchema], default: [] },
    bowling: { type: [BowlingLineSchema], default: [] },
    fallOfWickets: { type: [FallOfWicketSchema], default: [] },
    partnerships: { type: [PartnershipSchema], default: [] },
    topBatter: { type: Schema.Types.Mixed, default: null },
    topBowler: { type: Schema.Types.Mixed, default: null },
    updatedAt: { type: String, required: true },
  },
  { versionKey: false }
);

InningsSchema.index({ matchId: 1, innings: 1 }, { unique: true });
InningsSchema.index({ matchId: 1, completed: 1 });

export const InningsModel = mongoose.models.Innings || mongoose.model('Innings', InningsSchema);
