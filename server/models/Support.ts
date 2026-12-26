import mongoose, { Schema } from 'mongoose';

const MomentSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    matchId: { type: String, required: true, index: true },
    seq: { type: Number, required: true },
    type: { type: String, enum: ['wicket', 'boundary', 'six', 'milestone', 'over'], required: true },
    headline: { type: String, required: true },
    summary: { type: String, required: true },
    scoreLabel: { type: String, required: true },
    oversDisplay: { type: String, required: true },
    batter: { type: String, required: true },
    bowler: { type: String, required: true },
    createdAt: { type: String, required: true },
    shares: { type: Number, default: 0 },
  },
  { versionKey: false }
);
MomentSchema.index({ matchId: 1, seq: -1 });

const FanPulseSchema = new Schema(
  {
    matchId: { type: String, required: true, unique: true },
    votes: {
      battingDominance: { type: Number, default: 0 },
      bowlingPressure: { type: Number, default: 0 },
      balancedContest: { type: Number, default: 0 },
    },
    cheers: {
      applause: { type: Number, default: 0 },
      wicketRoar: { type: Number, default: 0 },
      boundaryBell: { type: Number, default: 0 },
    },
    updatedAt: { type: String, required: true },
  },
  { versionKey: false }
);

const AuditLogSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    type: { type: String, required: true, index: true },
    actor: { type: String, required: true },
    detail: { type: String, required: true },
    createdAt: { type: String, required: true },
  },
  { versionKey: false }
);
AuditLogSchema.index({ createdAt: -1 });

export const MomentModel = mongoose.models.Moment || mongoose.model('Moment', MomentSchema);
export const FanPulseModel = mongoose.models.FanPulse || mongoose.model('FanPulse', FanPulseSchema);
export const AuditLogModel = mongoose.models.AuditLog || mongoose.model('AuditLog', AuditLogSchema);
