import mongoose, { Schema } from 'mongoose';

const CounterSchema = new Schema(
  {
    _id: { type: String, required: true },
    seq: { type: Number, required: true, default: 0, min: 0 },
  },
  { versionKey: false }
);

export const CounterModel = mongoose.models.Counter || mongoose.model('Counter', CounterSchema);
