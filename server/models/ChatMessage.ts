import mongoose, { Schema } from 'mongoose';

const ChatMessageSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    matchId: { type: String, required: true, index: true },
    userId: { type: String, required: true, index: true },
    userName: { type: String, required: true },
    userRole: { type: String, enum: ['fan', 'admin'], default: 'fan' },
    text: { type: String, required: true, trim: true, maxlength: 400 },
    overLabel: { type: String, default: '' },
    reportCount: { type: Number, default: 0, min: 0 },
    moderationSource: { type: String, enum: ['rules', 'gemini'], default: 'rules' },
    createdAt: { type: String, required: true },
  },
  { versionKey: false }
);

ChatMessageSchema.index({ matchId: 1, createdAt: -1 });
ChatMessageSchema.index({ matchId: 1, userId: 1, createdAt: -1 });

export const ChatMessageModel =
  mongoose.models.ChatMessage || mongoose.model('ChatMessage', ChatMessageSchema);
