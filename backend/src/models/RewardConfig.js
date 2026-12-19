const mongoose = require('mongoose');

const DEFAULT_POINT_VALUES = Object.freeze({
  VERIFIED_DONATION: 100,
  EMERGENCY_REQUEST_HELP: 50,
  VERIFIED_APPOINTMENT: 20,
  REFERRAL_SIGNUP: 10,
  COMPLETE_PROFILE: 5
});

const DEFAULT_LEVEL_THRESHOLDS = Object.freeze({
  bronzeMin: 0,
  silverMin: 200,
  goldMin: 500
});

const RewardConfigSchema = new mongoose.Schema({
  key: {
    type: String,
    default: 'default',
    unique: true
  },
  pointValues: {
    VERIFIED_DONATION: { type: Number, default: DEFAULT_POINT_VALUES.VERIFIED_DONATION, min: 0, max: 10000 },
    EMERGENCY_REQUEST_HELP: { type: Number, default: DEFAULT_POINT_VALUES.EMERGENCY_REQUEST_HELP, min: 0, max: 10000 },
    VERIFIED_APPOINTMENT: { type: Number, default: DEFAULT_POINT_VALUES.VERIFIED_APPOINTMENT, min: 0, max: 10000 },
    REFERRAL_SIGNUP: { type: Number, default: DEFAULT_POINT_VALUES.REFERRAL_SIGNUP, min: 0, max: 10000 },
    COMPLETE_PROFILE: { type: Number, default: DEFAULT_POINT_VALUES.COMPLETE_PROFILE, min: 0, max: 10000 }
  },
  levelThresholds: {
    bronzeMin: { type: Number, default: DEFAULT_LEVEL_THRESHOLDS.bronzeMin, min: 0 },
    silverMin: { type: Number, default: DEFAULT_LEVEL_THRESHOLDS.silverMin, min: 1 },
    goldMin: { type: Number, default: DEFAULT_LEVEL_THRESHOLDS.goldMin, min: 2 }
  },
  updatedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  updatedAt: {
    type: Date,
    default: Date.now
  }
});

module.exports = mongoose.model('RewardConfig', RewardConfigSchema);
module.exports.DEFAULT_POINT_VALUES = DEFAULT_POINT_VALUES;
module.exports.DEFAULT_LEVEL_THRESHOLDS = DEFAULT_LEVEL_THRESHOLDS;
