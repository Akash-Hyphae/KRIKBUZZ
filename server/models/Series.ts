import mongoose, { Schema } from 'mongoose';

const SeriesSchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true, trim: true },
    startDate: { type: String, default: '' },
    endDate: { type: String, default: '' },
    odi: { type: Number, default: 0 },
    t20: { type: Number, default: 0 },
    test: { type: Number, default: 0 },
    squads: { type: Number, default: 0 },
    matches: { type: Number, default: 0 },
    provider: { type: String, default: 'cricketdata', index: true },
    lastSyncedAt: { type: String, required: true },
  },
  { versionKey: false }
);

SeriesSchema.index({ startDate: -1 });

export const SeriesModel = mongoose.models.Series || mongoose.model('Series', SeriesSchema);
