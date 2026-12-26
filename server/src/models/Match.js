import mongoose from 'mongoose';

const teamSchema = new mongoose.Schema(
  {
    code: { type: String, required: true },
    name: { type: String, required: true },
    color: { type: String, required: true },
    accent: { type: String, default: '#10B981' },
    players: { type: [String], default: [] },
    bowlers: { type: [String], default: [] },
  },
  { _id: false }
);

const inningsSummarySchema = new mongoose.Schema(
  {
    cycleNumber: { type: Number, required: true },
    innings: { type: Number, required: true },
    battingTeam: { type: String, required: true },
    battingCode: { type: String, required: true },
    bowlingTeam: { type: String, required: true },
    runs: { type: Number, required: true },
    wickets: { type: Number, required: true },
    overs: { type: String, required: true },
    runRate: { type: String, required: true },
    headline: { type: String, required: true },
    highlights: { type: [String], default: [] },
    source: { type: String, enum: ['gemini', 'template'], default: 'template' },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const matchSchema = new mongoose.Schema(
  {
    matchId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    title: { type: String, required: true },
    shortTitle: { type: String, required: true },
    venue: { type: String, default: 'M. Chinnaswamy Stadium, Bengaluru' },
    format: { type: String, default: 'T5 Live' },
    tossText: { type: String, default: '' },
    maxOversPerInnings: { type: Number, default: 5 },
    isDemo: { type: Boolean, default: false },
    autoSimulate: { type: Boolean, default: true },
    status: {
      type: String,
      enum: ['live', 'innings_break', 'completed'],
      default: 'live',
    },
    currentInnings: { type: Number, default: 1 },
    cycleNumber: { type: Number, default: 1 },
    cycleCompletedAt: { type: Date, default: null },
    // Strictly monotonically increasing sequence counter across match cycles
    lastSeq: { type: Number, default: 0 },
    target: { type: Number, default: null },
    resultText: { type: String, default: '' },
    teams: { type: [teamSchema], default: [] },
    // Live state snapshot for fast reads & simulator transitions
    liveState: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    inningsSummaries: { type: [inningsSummarySchema], default: [] },
    scoredOvers: { type: [String], default: [] },
  },
  { timestamps: true, minimize: false }
);

export const Match = mongoose.model('Match', matchSchema);
