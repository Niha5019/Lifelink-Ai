const mongoose = require('mongoose');

const DonationSchema = new mongoose.Schema({
  donor: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  requester: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  hospital: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  facility: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Facility',
    default: null
  },
  facilityPlaceKey: {
    type: String,
    default: ''
  },
  hospitalName: {
    type: String,
    default: ''
  },
  hospitalAddress: {
    type: String,
    default: ''
  },
  request: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Request',
    default: null
  },
  acceptedAt: {
    type: Date,
    default: null
  },
  donationDate: {
    type: Date,
    required: true
  },
  bloodGroup: {
    type: String,
    required: true,
    enum: ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']
  },
  donationType: {
    type: String,
    enum: ['Whole Blood', 'Platelets', 'Plasma', 'Double Red Cells'],
    default: 'Whole Blood'
  },
  units: {
    type: Number,
    required: true,
    default: 1
  },
  status: {
    type: String,
    enum: ['Scheduled', 'Patient Confirmed', 'Not Received', 'Completed', 'NoShow', 'Cancelled'],
    default: 'Scheduled'
  },
  confirmationStatus: {
    type: String,
    enum: ['Pending', 'Patient Confirmed', 'Not Received', 'Completed'],
    default: 'Pending'
  },
  notReceivedReason: {
    type: String,
    default: ''
  },
  confirmedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  confirmedAt: {
    type: Date,
    default: null
  },
  verification: {
    donorConfirmed: { type: Boolean, default: false },
    donorConfirmedAt: { type: Date, default: null },
    requesterConfirmed: { type: Boolean, default: false },
    requesterConfirmedAt: { type: Date, default: null },
    staffVerified: { type: Boolean, default: false },
    staffName: { type: String, default: '' },
    staffBadgeId: { type: String, default: '' },
    bloodCentreName: { type: String, default: '' },
    staffVerifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    staffVerifiedAt: { type: Date, default: null }
  },
  certificateIssued: {
    type: Boolean,
    default: false
  },
  certificateId: {
    type: String,
    default: ''
  },
  nextEligibleDate: {
    type: Date,
    default: null
  },
  pointsAwarded: {
    type: Number,
    default: 0
  },
  createdAt: {
    type: Date,
    default: Date.now
  }
});

// Prevent duplicate donation records for the same blood request and donor
DonationSchema.index(
  { request: 1, donor: 1 },
  {
    unique: true,
    partialFilterExpression: { request: { $type: 'objectId' } }
  }
);
DonationSchema.index({ donor: 1, status: 1, donationDate: -1 });
DonationSchema.index({ requester: 1, status: 1 });

module.exports = mongoose.model('Donation', DonationSchema);
