import mongoose, { Schema } from 'mongoose';

const PushPreferencesSchema = new Schema(
  {
    wickets: { type: Boolean, default: true },
    matchStart: { type: Boolean, default: false },
    inningsComplete: { type: Boolean, default: false },
    matchResult: { type: Boolean, default: false },
  },
  { _id: false }
);

const PushSubscriptionSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    endpoint: { type: String, required: true, unique: true, maxlength: 2048 },
    keys: {
      p256dh: { type: String, required: true, maxlength: 512 },
      auth: { type: String, required: true, maxlength: 256 },
    },
    userId: { type: String, default: null, index: true },
    followedMatches: { type: [String], default: [] },
    // Demo Arena push notifications must NEVER be enabled by default
    isDemoEnabled: { type: Boolean, default: false },
    preferences: {
      type: PushPreferencesSchema,
      default: () => ({
        wickets: true,
        matchStart: false,
        inningsComplete: false,
        matchResult: false,
      }),
    },
    userAgent: { type: String, default: null, maxlength: 300 },
    createdAt: { type: String, required: true },
    updatedAt: { type: String, required: true },
  },
  { versionKey: false }
);

PushSubscriptionSchema.index({ followedMatches: 1 });
PushSubscriptionSchema.index({ isDemoEnabled: 1 });

const PushDeliveryLogSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    matchId: { type: String, required: true },
    eventKey: { type: String, required: true },
    endpoint: { type: String, required: true },
    seq: { type: Number, default: null },
    createdAt: { type: Date, default: Date.now, expires: 60 * 60 * 24 * 14 },
  },
  { versionKey: false }
);

// Atomic idempotent deduplication for every (matchId, eventKey, endpoint) tuple
PushDeliveryLogSchema.index({ matchId: 1, eventKey: 1, endpoint: 1 }, { unique: true });

export const PushSubscriptionModel =
  mongoose.models.PushSubscription || mongoose.model('PushSubscription', PushSubscriptionSchema);

export const PushDeliveryLogModel =
  mongoose.models.PushDeliveryLog || mongoose.model('PushDeliveryLog', PushDeliveryLogSchema);
