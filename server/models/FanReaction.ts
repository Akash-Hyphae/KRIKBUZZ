import mongoose, { Schema } from 'mongoose';

const FanReactionSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    matchId: { type: String, required: true, index: true },
    userId: { type: String, default: null },
    seq: { type: Number, default: null },
    kind: {
      type: String,
      enum: ['vote', 'cheer', 'ball_reaction'],
      required: true,
    },
    key: {
      type: String,
      required: true,
      trim: true,
      maxlength: 40,
    },
    createdAt: { type: String, required: true },
  },
  { versionKey: false }
);

FanReactionSchema.index({ matchId: 1, kind: 1, key: 1 });
FanReactionSchema.index({ matchId: 1, seq: 1, createdAt: -1 });
FanReactionSchema.index({ matchId: 1, createdAt: -1 });

export const FanReactionModel =
  mongoose.models.FanReaction || mongoose.model('FanReaction', FanReactionSchema);
