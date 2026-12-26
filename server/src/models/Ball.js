import mongoose from 'mongoose';

const ballSchema = new mongoose.Schema(
  {
    matchId: { type: String, required: true, index: true },
    seq: { type: Number, required: true },
    cycleNumber: { type: Number, required: true, default: 1 },
    innings: { type: Number, required: true },
    over: { type: Number, required: true }, // 1-indexed over number
    ballInOver: { type: Number, required: true }, // legal balls bowled in this over after delivery (0..6)
    displayOver: { type: String, required: true }, // e.g. "1.3" or "2.0"
    striker: { type: String, required: true },
    nonStriker: { type: String, required: true },
    bowler: { type: String, required: true },
    runsBatter: { type: Number, required: true, default: 0 },
    runsExtras: { type: Number, required: true, default: 0 },
    runsTotal: { type: Number, required: true, default: 0 },
    extraType: {
      type: String,
      enum: ['wide', 'noball', 'bye', 'legbye', null],
      default: null,
    },
    isLegalBall: { type: Boolean, required: true, default: true },
    isWicket: { type: Boolean, required: true, default: false },
    wicketType: { type: String, default: null },
    dismissedPlayer: { type: String, default: null },
    dismissalText: { type: String, default: '' },
    eventLabel: { type: String, required: true }, // "0", "1", "4", "6", "W", "Wd", "Nb", etc.
    commentary: { type: String, default: '' },
    commentaryPending: { type: Boolean, default: true },
    scoreboardSnapshot: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
  },
  { timestamps: true, minimize: false }
);

ballSchema.index({ matchId: 1, seq: 1 }, { unique: true });
ballSchema.index({ matchId: 1, cycleNumber: 1, innings: 1, over: 1 });

export const Ball = mongoose.model('Ball', ballSchema);
