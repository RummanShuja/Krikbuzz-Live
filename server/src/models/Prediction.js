import mongoose from 'mongoose';

const predictionSchema = new mongoose.Schema(
  {
    matchId: { type: String, required: true, index: true },
    cycleNumber: { type: Number, required: true, default: 1 },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    userName: { type: String, required: true },
    innings: { type: Number, required: true, enum: [1, 2] },
    over: { type: Number, required: true, min: 1 },
    bucket: { type: String, required: true, enum: ['0-5', '6-10', '11+'] },
    status: { type: String, enum: ['pending', 'scored'], default: 'pending' },
    actualRuns: { type: Number, default: null },
    actualBucket: { type: String, default: null },
    points: { type: Number, default: 0 },
    hitType: { type: String, enum: ['exact', 'adjacent', 'miss', null], default: null },
    scoredAt: { type: Date, default: null },
  },
  { timestamps: true }
);

// One prediction per fan per (matchId, innings, over) within the active match cycle
predictionSchema.index(
  { matchId: 1, cycleNumber: 1, userId: 1, innings: 1, over: 1 },
  { unique: true }
);
predictionSchema.index({ matchId: 1, status: 1, cycleNumber: 1, innings: 1, over: 1 });

export const Prediction = mongoose.model('Prediction', predictionSchema);
