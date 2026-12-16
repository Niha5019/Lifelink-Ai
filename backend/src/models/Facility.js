const mongoose = require('mongoose');

const FacilitySchema = new mongoose.Schema(
  {
    placeKey: {
      type: String,
      required: true,
      unique: true,
      trim: true
    },
    name: {
      type: String,
      required: true,
      trim: true
    },
    facilityType: {
      type: String,
      enum: ['Hospital', 'BloodBank', 'DonationCentre'],
      required: true,
      default: 'Hospital'
    },
    address: {
      type: String,
      default: ''
    },
    phone: {
      type: String,
      default: ''
    },
    openingHours: {
      type: String,
      default: ''
    },
    website: {
      type: String,
      default: ''
    },
    email: {
      type: String,
      default: ''
    },
    source: {
      type: String,
      enum: ['openstreetmap', 'google_places', 'mongodb_inventory'],
      default: 'openstreetmap'
    },
    location: {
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
    cachedAt: {
      type: Date,
      default: Date.now
    }
  },
  { timestamps: true }
);

FacilitySchema.index({ location: '2dsphere' });
FacilitySchema.index({ facilityType: 1, cachedAt: -1 });

module.exports = mongoose.model('Facility', FacilitySchema);
