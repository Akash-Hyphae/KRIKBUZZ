import mongoose, { Schema } from 'mongoose';

const CommentarySchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    matchId: { type: String, required: true, index: true },
    seq: { type: Number, required: true, min: 1 },
    innings: { type: Number, required: true, min: 1, max: 4 },
    oversDisplay: { type: String, required: true },
    text: { type: String, required: true, maxlength: 500 },
    source: { type: String, enum: ['engine', 'gemini', 'provider'], default: 'engine' },
    isHighlight: { type: Boolean, default: false },
    createdAt: { type: String, required: true },
  },
  { versionKey: false }
);

CommentarySchema.index({ matchId: 1, seq: 1 }, { unique: true });
CommentarySchema.index({ matchId: 1, isHighlight: 1, seq: -1 });
CommentarySchema.index({ matchId: 1, source: 1, seq: -1 });

export const CommentaryModel =
  mongoose.models.Commentary || mongoose.model('Commentary', CommentarySchema);
