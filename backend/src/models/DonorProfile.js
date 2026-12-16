const mongoose = require('mongoose');

const DonorProfileSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
      index: true
    },
    bloodGroup: {
      type: String,
      enum: ['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-'],
      required: true
    },
    phone: {
      type: String,
      default: '',
      trim: true
    },
    address: {
      type: String,
      default: '',
      trim: true
    },
    location: {
      type: {
        type: String,
        enum: ['Point'],
        default: 'Point'
      },
      coordinates: {
        type: [Number],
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
    commitmentStatus: {
      type: String,
      enum: ['Available', 'Committed', 'Cooldown', 'MedicalHold'],
      default: 'Available'
    },
    medicalApproval: {
      type: Boolean,
      default: true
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
    isVerifiedDonor: {
      type: Boolean,
      default: false
    },
    verificationStatus: {
      type: String,
      enum: ['Unverified', 'Pending', 'Verified', 'Rejected'],
      default: 'Unverified'
    },
    responseRate: {
      type: Number,
      default: 0.85
    },
    rewardsPoints: {
      type: Number,
      default: 0
    },
    completedDonations: {
      type: Number,
      default: 0
    }
  },
  {
    timestamps: true
  }
);

DonorProfileSchema.index({ location: '2dsphere' });
DonorProfileSchema.index({ isAvailable: 1, bloodGroup: 1 });

module.exports = mongoose.model('DonorProfile', DonorProfileSchema);
