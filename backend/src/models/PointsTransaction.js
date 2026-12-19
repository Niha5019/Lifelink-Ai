const mongoose = require('mongoose');

const PointsTransactionSchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  activityType: {
    type: String,
    enum: [
      'VERIFIED_DONATION',
      'EMERGENCY_REQUEST_HELP',
      'VERIFIED_APPOINTMENT',
      'REFERRAL_SIGNUP',
      'COMPLETE_PROFILE',
      'REWARD_CLAIM'
    ],
    required: true
  },
  points: {
    type: Number,
    required: true
  },
  balanceAfter: {
    type: Number,
    required: true
  },
  title: {
    type: String,
    required: true,
    trim: true
  },
  description: {
    type: String,
    default: ''
  },
  referenceKey: {
    type: String,
    required: true
  },
  verifiedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  metadata: {
    type: mongoose.Schema.Types.Mixed,
    default: {}
  },
  createdAt: {
    type: Date,
    default: Date.now,
    index: true
  }
});

// Enforces idempotency at MongoDB level: the same user cannot earn duplicate points for the same activity reference
PointsTransactionSchema.index(
  { user: 1, activityType: 1, referenceKey: 1 },
  { unique: true }
);

module.exports = mongoose.model('PointsTransaction', PointsTransactionSchema);
