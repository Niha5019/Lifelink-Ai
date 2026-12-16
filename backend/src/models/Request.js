const mongoose = require('mongoose');

const RequestSchema = new mongoose.Schema({
  patientName: {
    type: String,
    required: true,
    trim: true
  },
  requester: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  recipient: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  acceptedDonor: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  bloodGroup: {
    type: String,
    required: true,
    enum: ['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-']
  },
  unitsRequired: {
    type: Number,
    required: true,
    default: 1
  },
  unitsFulfilled: {
    type: Number,
    default: 0
  },
  hospitalName: {
    type: String,
    required: true
  },
  hospitalAddress: {
    type: String,
    trim: true
  },
  // GPS Location of Hospital: GeoJSON Point [longitude, latitude]
  hospitalLocation: {
    type: {
      type: String,
      enum: ['Point'],
      default: 'Point'
    },
    coordinates: {
      type: [Number], // [longitude, latitude]
      required: true
    }
  },
  requesterLocation: {
    type: {
      type: String,
      enum: ['Point'],
      default: 'Point'
    },
    coordinates: {
      type: [Number] // [longitude, latitude]
    },
    source: {
      type: String,
      enum: ['GPS', 'Manual Map', 'Default'],
      default: 'Default'
    }
  },
  requesterLocationConsent: {
    type: Boolean,
    default: false
  },
  requesterLocationUpdatedAt: {
    type: Date,
    default: null
  },
  acceptedAt: {
    type: Date,
    default: null
  },
  contactPhone: {
    type: String,
    required: true
  },
  urgency: {
    type: String,
    enum: ['Critical', 'High', 'Normal'],
    default: 'Normal'
  },
  donationType: {
    type: String,
    enum: ['Whole Blood', 'Platelets', 'Plasma', 'Double Red Cells'],
    default: 'Whole Blood'
  },
  aiPriorityScore: {
    type: Number,
    default: 0
  },
  confirmedHospital: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  confirmedAt: {
    type: Date,
    default: null
  },
  requiredDate: {
    type: String
  },
  requiredTime: {
    type: String
  },
  additionalDetails: {
    type: String
  },
  readableAddress: {
    type: String
  },
  targetDonor: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  rejectedDonors: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  }],
  rejectionHistory: [{
    donor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User'
    },
    rejectedAt: {
      type: Date,
      default: Date.now
    }
  }],
  cancelledBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  cancelledAt: {
    type: Date,
    default: null
  },
  cancellationReason: {
    type: String,
    default: ''
  },
  completionVerification: {
    donorConfirmed: { type: Boolean, default: false },
    donorConfirmedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    donorConfirmedAt: { type: Date, default: null },
    donorNotes: { type: String, default: '' },
    requesterConfirmed: { type: Boolean, default: false },
    requesterConfirmedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    requesterConfirmedAt: { type: Date, default: null },
    requesterNotes: { type: String, default: '' },
    patientConfirmationStatus: {
      type: String,
      enum: ['Pending', 'Patient Confirmed', 'Not Received'],
      default: 'Pending'
    },
    otpHash: { type: String, default: '', select: false },
    otpDonor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    otpRequester: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    otpSentToEmailMasked: { type: String, default: '' },
    otpGeneratedAt: { type: Date, default: null },
    otpExpiresAt: { type: Date, default: null },
    otpAttempts: { type: Number, default: 0 },
    otpMaxAttempts: { type: Number, default: 3 },
    otpUsed: { type: Boolean, default: false },
    otpVerifiedAt: { type: Date, default: null },
    notReceivedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    notReceivedAt: { type: Date, default: null },
    notReceivedReason: { type: String, default: '' },
    staffVerified: { type: Boolean, default: false },
    staffVerifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    staffName: { type: String, default: '' },
    staffBadgeId: { type: String, default: '' },
    bloodCentreName: { type: String, default: '' },
    staffVerifiedAt: { type: Date, default: null },
    verifiedAt: { type: Date, default: null }
  },
  submissionId: {
    type: String,
    trim: true,
    default: null
  },
  isSOS: {
    type: Boolean,
    default: false
  },
  sosActivatedAt: {
    type: Date,
    default: null
  },
  sosExpiresAt: {
    type: Date,
    default: null
  },
  status: {
    type: String,
    enum: ['Pending', 'Accepted', 'Rejected', 'Collected', 'Patient Confirmed', 'Not Received', 'Completed', 'Cancelled'],
    default: 'Pending'
  },
  acceptedDonors: [{
    donor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User'
    },
    acceptedAt: {
      type: Date,
      default: Date.now
    },
    cancelledAt: {
      type: Date,
      default: null
    },
    submissionId: {
    type: String,
    trim: true,
    default: null
  },
  isSOS: {
    type: Boolean,
    default: false
  },
  sosActivatedAt: {
    type: Date,
    default: null
  },
  sosExpiresAt: {
    type: Date,
    default: null
  },
  status: {
      type: String,
      enum: ['Accepted', 'Collected', 'Patient Confirmed', 'Not Received', 'Completed', 'Cancelled'],
      default: 'Accepted'
    }
  }],
  createdAt: {
    type: Date,
    default: Date.now
  }
});

RequestSchema.index({ hospitalLocation: '2dsphere' });
RequestSchema.index(
  { requester: 1, submissionId: 1 },
  {
    unique: true,
    partialFilterExpression: { submissionId: { $type: 'string' } }
  }
);
RequestSchema.index({ status: 1, bloodGroup: 1, createdAt: -1 });
RequestSchema.index({ requester: 1, status: 1, createdAt: -1 });
RequestSchema.index({ acceptedDonor: 1, status: 1 });
RequestSchema.index({ isSOS: 1, status: 1, sosExpiresAt: 1, createdAt: -1 });

module.exports = mongoose.model('Request', RequestSchema);
