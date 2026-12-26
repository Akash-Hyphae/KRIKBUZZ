import mongoose, { Schema } from 'mongoose';

const NotificationSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    matchId: { type: String, required: true, index: true },
    userId: { type: String, default: null }, // null = broadcast notification to all match viewers
    type: {
      type: String,
      enum: ['wicket', 'milestone', 'prediction_scored', 'over_complete', 'admin_alert'],
      required: true,
    },
    title: { type: String, required: true, maxlength: 140 },
    message: { type: String, required: true, maxlength: 400 },
    seq: { type: Number, default: null },
    readBy: { type: [String], default: [] },
    createdAt: { type: String, required: true },
  },
  { versionKey: false }
);

NotificationSchema.index({ matchId: 1, createdAt: -1 });
NotificationSchema.index({ userId: 1, createdAt: -1 });
NotificationSchema.index({ matchId: 1, type: 1, createdAt: -1 });

export const NotificationModel =
  mongoose.models.Notification || mongoose.model('Notification', NotificationSchema);
