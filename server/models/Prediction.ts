import mongoose, { Schema } from 'mongoose';

const PredictionSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    matchId: { type: String, required: true, index: true },
    innings: { type: Number, required: true, min: 1, max: 4, default: 1 },
    userId: { type: String, required: true, index: true },
    userName: { type: String, required: true },
    overNumber: { type: Number, required: true, min: 1 },
    bucket: {
      type: String,
      enum: ['0-5', '6-10', '11+'],
      required: true,
    },
    status: { type: String, enum: ['pending', 'scored'], default: 'pending' },
    pointsAwarded: { type: Number, enum: [0, 3, 10], default: 0 },
    actualRuns: { type: Number },
    actualBucket: { type: String, enum: ['0-5', '6-10', '11+'] },
    hitType: { type: String, enum: ['exact', 'adjacent', 'miss'] },
    resultLabel: { type: String },
    createdAt: { type: String, required: true },
    scoredAt: { type: String },
    simulationCycle: { type: Number, default: 1, min: 1 },
  },
  { versionKey: false }
);

// Enforces strictly one prediction per fan per innings and over per match.
PredictionSchema.index({ matchId: 1, userId: 1, innings: 1, overNumber: 1 }, { unique: true });
PredictionSchema.index({ matchId: 1, innings: 1, overNumber: 1, status: 1 });
PredictionSchema.index({ matchId: 1, status: 1, pointsAwarded: -1 });

export const PredictionModel =
  mongoose.models.Prediction || mongoose.model('Prediction', PredictionSchema);
