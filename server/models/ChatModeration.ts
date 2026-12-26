import mongoose, { Schema } from 'mongoose';

const ChatReportSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    matchId: { type: String, required: true, index: true },
    messageId: { type: String, required: true, index: true },
    reportedUserId: { type: String, required: true, index: true },
    reportedUserName: { type: String, required: true },
    reporterUserId: { type: String, required: true },
    reporterUserName: { type: String, required: true },
    reason: {
      type: String,
      enum: ['abuse', 'spam', 'harassment', 'off_topic'],
      required: true,
    },
    messageSnapshot: { type: String, required: true, maxlength: 400 },
    createdAt: { type: String, required: true },
  },
  { versionKey: false }
);

// Prevent a fan from reporting the same message repeatedly.
ChatReportSchema.index({ messageId: 1, reporterUserId: 1 }, { unique: true });
ChatReportSchema.index({ matchId: 1, createdAt: -1 });

const ChatMuteSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    matchId: { type: String, required: true, index: true },
    scope: { type: String, enum: ['personal', 'admin'], required: true },
    mutedUserId: { type: String, required: true, index: true },
    mutedUserName: { type: String, required: true },
    actorUserId: { type: String, required: true, index: true },
    reason: { type: String, maxlength: 200 },
    expiresAt: { type: String, default: null },
    createdAt: { type: String, required: true },
  },
  { versionKey: false }
);

ChatMuteSchema.index({ matchId: 1, scope: 1, actorUserId: 1, mutedUserId: 1 }, { unique: true });
ChatMuteSchema.index({ matchId: 1, scope: 1, mutedUserId: 1 });

export const ChatReportModel =
  mongoose.models.ChatReport || mongoose.model('ChatReport', ChatReportSchema);

export const ChatMuteModel =
  mongoose.models.ChatMute || mongoose.model('ChatMute', ChatMuteSchema);
