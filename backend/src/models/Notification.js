const mongoose = require('mongoose');

const NotificationSchema = new mongoose.Schema({
  recipient: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  sender: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  request: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Request'
  },
  type: {
    type: String,
    enum: [
      'BLOOD_REQUEST',
      'REQUEST_ACCEPTED',
      'REQUEST_REJECTED',
      'REQUEST_CANCELLED',
      'CHAT_MESSAGE',
      'DONATION_CONFIRMED',
      'APPOINTMENT_CONFIRMED',
      'APPOINTMENT_CANCELLED',
      'LOCATION_UPDATE',
      'SOS_ALERT',
      'ELIGIBILITY_RESTORED',
      'NEXT_DONATION_REMINDER',
      'DONOR_VERIFIED',
      'REWARD_UPDATE',
      'GENERAL'
    ],
    default: 'BLOOD_REQUEST'
  },
  title: {
    type: String,
    required: true
  },
  message: {
    type: String,
    required: true
  },
  isRead: {
    type: Boolean,
    default: false
  },
  createdAt: {
    type: Date,
    default: Date.now
  }
}, { timestamps: true });

NotificationSchema.index({ recipient: 1, isRead: 1 });
NotificationSchema.index({ recipient: 1, createdAt: -1 });

module.exports = mongoose.model('Notification', NotificationSchema);
