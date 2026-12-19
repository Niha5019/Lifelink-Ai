const mongoose = require('mongoose');

const UserSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    trim: true
  },
  email: {
    type: String,
    required: true,
    unique: true,
    trim: true,
    lowercase: true
  },
  password: {
    type: String,
    required: true
  },
  passwordChangedAt: {
    type: Date,
    default: null
  },
  role: {
    type: String,
    enum: ['REQUEST_BLOOD_USER', 'DONOR', 'User', 'Donor', 'Hospital', 'BloodBank'],
    default: 'REQUEST_BLOOD_USER'
  },
  gender: {
    type: String,
    enum: ['Male', 'Female', 'Other', ''],
    default: ''
  },
  bloodGroup: {
    type: String,
    enum: ['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-', ''],
    default: ''
  },
  phone: {
    type: String,
    required: true
  },
  address: {
    type: String,
    required: true
  },
  profilePhoto: {
    type: String,
    default: ''
  },
  // GPS Location: GeoJSON Point [longitude, latitude]
  location: {
    type: {
      type: String,
      enum: ['Point'],
      default: 'Point'
    },
    coordinates: {
      type: [Number], // [longitude, latitude]
      default: [0, 0]
    }
  },
  locationUpdatedAt: {
    type: Date,
    default: null
  },
  locationConsent: {
    type: Boolean,
    default: false
  },
  isAvailable: {
    type: Boolean,
    default: true
  },
  activeRequest: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Request',
    default: null
  },
  reservedForRecipient: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  commitmentStatus: {
    type: String,
    enum: ['Available', 'Committed', 'Cooldown', 'MedicalHold'],
    default: 'Available'
  },
  lastDonationDate: {
    type: Date,
    default: null
  },
  lastDonationType: {
    type: String,
    enum: ['Whole Blood', 'Platelets', 'Plasma', 'Double Red Cells'],
    default: 'Whole Blood'
  },
  nextEligibleDate: {
    type: Date,
    default: null
  },
  pendingMedicalScreening: {
    type: Boolean,
    default: false
  },
  autoPausedUntilEligible: {
    type: Boolean,
    default: false
  },
  eligibilityNotifiedForDate: {
    type: Date,
    default: null
  },
  medicalApproval: {
    type: Boolean,
    default: true
  },
  medicalApprovalNote: {
    type: String,
    default: ''
  },
  deferredUntil: {
    type: Date,
    default: null
  },
  isVerifiedDonor: {
    type: Boolean,
    default: false
  },
  verificationStatus: {
    type: String,
    enum: ['Unverified', 'Pending', 'Verified', 'Rejected'],
    default: 'Unverified'
  },
  verifiedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  verifiedAt: {
    type: Date,
    default: null
  },
  verificationNotes: {
    type: String,
    default: ''
  },
  responseRate: {
    type: Number,
    default: 0.85
  },
  rewardsPoints: {
    type: Number,
    default: 0
  },
  rewardLevel: {
    type: String,
    enum: ['Bronze Savior', 'Silver Savior', 'Gold Savior'],
    default: 'Bronze Savior'
  },
  livesHelped: {
    type: Number,
    default: 0
  },
  referralCode: {
    type: String,
    sparse: true,
    unique: true,
    trim: true,
    uppercase: true
  },
  referredBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  referralRewarded: {
    type: Boolean,
    default: false
  },
  profileCompletionRewarded: {
    type: Boolean,
    default: false
  },
  badges: {
    type: [String],
    default: []
  },
  completedDonations: {
    type: Number,
    default: 0
  },
  weight: {
    type: Number,
    default: 0
  },
  age: {
    type: Number,
    default: 0
  },
  medicalHistory: {
    type: [String],
    default: []
  },
  createdAt: {
    type: Date,
    default: Date.now
  }
});

// Create geospatial and donor-matching indexes for distance & availability queries
UserSchema.index({ location: '2dsphere' });
UserSchema.index({ role: 1, isAvailable: 1, bloodGroup: 1 });
UserSchema.index({ activeRequest: 1 });

module.exports = mongoose.model('User', UserSchema);
