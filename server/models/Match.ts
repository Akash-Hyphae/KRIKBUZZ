import mongoose, { Schema } from 'mongoose';

const MatchSchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    title: { type: String, required: true, trim: true },
    series: { type: String, required: true, trim: true },
    seriesId: { type: String, default: null, index: true },
    venue: { type: String, required: true, trim: true },
    format: { type: String, default: 'TEST', index: true },
    category: {
      type: String,
      enum: ['international', 'domestic', 'league', 'women', 'other'],
      default: 'international',
    },
    status: { type: String, enum: ['live', 'completed', 'upcoming'], default: 'upcoming', index: true },
    detailedStatus: {
      type: String,
      enum: [
        'LIVE',
        'UPCOMING',
        'COMPLETED',
        'DELAYED',
        'ABANDONED',
        'CANCELLED',
        'INNINGS BREAK',
        'STUMPS',
        'LUNCH BREAK',
        'TEA BREAK',
      ],
      default: 'UPCOMING',
      index: true,
    },
    rawStatusText: { type: String, default: '' },
    matchStarted: { type: Boolean, default: false },
    matchEnded: { type: Boolean, default: false },
    dateTimeGMT: { type: String, default: null },
    resultText: { type: String, default: null },
    isDemo: { type: Boolean, default: false, index: true },
    source: { type: String, enum: ['real', 'simulation'], default: 'real', index: true },
    provider: { type: String, default: 'cricketdata', index: true },
    externalMatchId: { type: String, default: null, index: true },
    lastSyncedAt: { type: String, default: null },
    dataFreshness: {
      type: String,
      enum: ['live', 'cached', 'stale', 'unavailable', 'simulated'],
      default: 'cached',
    },
    disclaimer: { type: String, default: '' },
    day: { type: Number, default: 1, min: 1 },
    session: { type: String, enum: ['Morning', 'Afternoon', 'Evening'], default: 'Morning' },
    toss: { type: String, default: '' },
    target: { type: Number, default: null },
    currentInnings: { type: Number, default: 1, min: 1, max: 4 },
    teams: { type: Schema.Types.Mixed, required: true },
    teamInfo: { type: [Schema.Types.Mixed], default: [] },
    providerScores: { type: [Schema.Types.Mixed], default: [] },
    playingXI: { type: [Schema.Types.Mixed], default: [] },
    capabilities: { type: Schema.Types.Mixed, default: {} },
    predictionsDisabledReason: { type: String, default: null },
    battingTeamCode: { type: String, required: true, uppercase: true, trim: true },
    bowlingTeamCode: { type: String, required: true, uppercase: true, trim: true },
    striker: { type: String, default: '' },
    nonStriker: { type: String, default: '' },
    currentBowler: { type: String, default: '' },
    lastBowler: { type: String, default: '' },
    nextBatterIndex: { type: Number, default: 2, min: 0 },
    latestSeq: { type: Number, default: 0, min: 0 },
    totalLegalBallsCurrent: { type: Number, default: 0, min: 0 },
    currentOverNumber: { type: Number, default: 1, min: 1 },
    currentOverStarted: { type: Boolean, default: false },
    pitchNotes: { type: String, default: '' },
    inningsHistory: { type: [Schema.Types.Mixed], default: [] },
    updatedAt: { type: String, required: true },
  },
  { versionKey: false }
);

MatchSchema.index({ source: 1, status: 1, updatedAt: -1 });
MatchSchema.index({ source: 1, detailedStatus: 1, dateTimeGMT: 1 });
MatchSchema.index({ format: 1, status: 1 });
MatchSchema.index({ provider: 1, externalMatchId: 1 }, { sparse: true });

export const MatchModel = mongoose.models.Match || mongoose.model('Match', MatchSchema);
