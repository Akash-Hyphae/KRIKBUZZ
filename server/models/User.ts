import mongoose, { Schema } from 'mongoose';

const UserSchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 48 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },
    role: { type: String, enum: ['fan', 'admin'], default: 'fan', index: true },
    favoriteTeam: { type: String, default: '', trim: true, maxlength: 40 },
    lastLoginAt: { type: String, default: null },
    createdAt: { type: String, required: true },
  },
  { versionKey: false, timestamps: false }
);

UserSchema.index({ role: 1, createdAt: -1 });

export const UserModel = mongoose.models.User || mongoose.model('User', UserSchema);
