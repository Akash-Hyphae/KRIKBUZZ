import mongoose, { Schema } from 'mongoose';

const PlayerSchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true, trim: true },
    teamCode: { type: String, required: true, uppercase: true, trim: true },
    teamName: { type: String, required: true, trim: true },
    role: {
      type: String,
      enum: ['batter', 'bowler', 'all_rounder', 'wicketkeeper'],
      default: 'batter',
    },
    battingStyle: { type: String, default: 'Right-hand bat' },
    bowlingStyle: { type: String, default: 'N/A' },
    careerSummary: {
      matches: { type: Number, default: 0 },
      runs: { type: Number, default: 0 },
      ballsFaced: { type: Number, default: 0 },
      fours: { type: Number, default: 0 },
      sixes: { type: Number, default: 0 },
      wickets: { type: Number, default: 0 },
      legalBallsBowled: { type: Number, default: 0 },
      runsConceded: { type: Number, default: 0 },
    },
    updatedAt: { type: String, required: true },
  },
  { versionKey: false }
);

PlayerSchema.index({ teamCode: 1, name: 1 }, { unique: true });
PlayerSchema.index({ teamCode: 1, role: 1 });

export const PlayerModel = mongoose.models.Player || mongoose.model('Player', PlayerSchema);
