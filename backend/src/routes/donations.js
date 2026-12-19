const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const mongoose = require('mongoose');
const User = require('../models/User');
const Donation = require('../models/Donation');
const Request = require('../models/Request');
const Inventory = require('../models/Inventory');
const Notification = require('../models/Notification');
const { protect, authorize } = require('../middleware/auth');
const {
  CONFIRMED_DONATION_STATUSES,
  calculateNextEligibleDate,
  evaluateDonorEligibility,
  autoSyncDonorEligibility,
  buildDonorAchievements,
  getCooldownDays
} = require('../utils/donorEligibility');
const { DONOR_DB_ROLES, isDonorRole } = require('../utils/roles');
const { createRateLimiter, safeLog } = require('../middleware/security');
const { isEmailDeliveryConfigured, sendDonationConfirmationOtpEmail } = require('../services/emailService');
const { awardActivityPoints, getRewardConfig } = require('../services/rewardsEngine');

const CONFIRMATION_OTP_EXPIRES_MINUTES = 5;
const CONFIRMATION_OTP_MAX_ATTEMPTS = 3;

const confirmationOtpLimiter = createRateLimiter({
  windowMs: 5 * 60 * 1000,
  max: 15,
  message: 'Too many OTP requests. Please wait a few minutes before retrying.',
  keyPrefix: 'confirm-otp'
});

function maskEmailAddress(email) {
  const clean = typeof email === 'string' ? email.trim() : '';
  const atIdx = clean.indexOf('@');
  if (atIdx <= 1) return clean ? `***${clean.slice(Math.max(0, atIdx))}` : '';
  const local = clean.slice(0, atIdx);
  const domain = clean.slice(atIdx + 1);
  const prefix = local.slice(0, Math.min(2, local.length));
  return `${prefix}${'*'.repeat(Math.max(2, local.length - prefix.length))}@${domain}`;
}

function hashConfirmationOtp(requestId, donorId, otp) {
  const pepper = process.env.JWT_SECRET || 'lifelink-otp-pepper';
  return crypto
    .createHmac('sha256', pepper)
    .update(`${String(requestId)}:${String(donorId)}:${String(otp).trim()}`)
    .digest('hex');
}

function verifyHashedOtp(expectedHex, submittedOtp, requestId, donorId) {
  if (!expectedHex || typeof submittedOtp !== 'string') return false;
  const candidateHex = hashConfirmationOtp(requestId, donorId, submittedOtp.trim());
  const bufA = Buffer.from(expectedHex, 'hex');
  const bufB = Buffer.from(candidateHex, 'hex');
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function sanitizeRequestForClient(requestDoc) {
  if (!requestDoc) return requestDoc;
  const obj = typeof requestDoc.toObject === 'function' ? requestDoc.toObject() : { ...requestDoc };
  if (obj.completionVerification && typeof obj.completionVerification === 'object') {
    delete obj.completionVerification.otpHash;
  }
  return obj;
}

function resolveLinkedDonorIdForRequest(requestDoc, requestedDonorId = null) {
  const activeAcceptedIds = [];
  if (requestDoc.acceptedDonor) {
    activeAcceptedIds.push((requestDoc.acceptedDonor._id || requestDoc.acceptedDonor).toString());
  }
  if (Array.isArray(requestDoc.acceptedDonors)) {
    for (const entry of requestDoc.acceptedDonors) {
      if (entry?.donor && ['Accepted', 'Collected'].includes(entry.status || 'Accepted')) {
        const idStr = (entry.donor._id || entry.donor).toString();
        if (!activeAcceptedIds.includes(idStr)) activeAcceptedIds.push(idStr);
      }
    }
  }
  if (activeAcceptedIds.length === 0 && ['Accepted', 'Collected'].includes(requestDoc.status) && requestDoc.targetDonor) {
    activeAcceptedIds.push((requestDoc.targetDonor._id || requestDoc.targetDonor).toString());
  }

  if (activeAcceptedIds.length === 0) {
    return { donorId: null, error: 'Cannot confirm donation before a donor accepts this request.' };
  }

  if (requestedDonorId !== undefined && requestedDonorId !== null && String(requestedDonorId).trim() !== '') {
    const cleanReqDonor = String(requestedDonorId).trim();
    if (!mongoose.Types.ObjectId.isValid(cleanReqDonor) || !activeAcceptedIds.includes(cleanReqDonor)) {
      return { donorId: null, error: 'Selected donor is not linked to this blood request.' };
    }
    return { donorId: cleanReqDonor, error: null };
  }

  return { donorId: activeAcceptedIds[0], error: null };
}

function generateCertificateId() {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const randPart = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `LLAI-CERT-${datePart}-${randPart}`;
}

/**
 * Shared donation completion processor used by hospital confirmation endpoints.
 * Prevents duplicate donation records, calculates Indian 90/120-day next eligible date,
 * updates donor cooldown & achievements, updates hospital blood stock, and emits notifications.
 */
async function finalizeDonorDonation({
  donorId,
  hospitalUser = null,
  hospitalName,
  requestDoc = null,
  bloodGroup,
  donationType = 'Whole Blood',
  units = 1,
  donationDate = new Date(),
  confirmedAt = new Date(),
  donationStatus = 'Completed',
  confirmationStatus = 'Completed',
  addToInventory = false,
  verificationOverride = null,
  io = null
}) {
  const donor = await User.findById(donorId);
  if (!donor) {
    const err = new Error('Donor not found');
    err.statusCode = 404;
    throw err;
  }

  // Prevent duplicate donation record for the same request
  if (requestDoc) {
    const existingDonation = await Donation.findOne({
      request: requestDoc._id,
      donor: donor._id
    });
    if (existingDonation) {
      const err = new Error('Duplicate donation prevented: A donation record already exists for this request and donor.');
      err.statusCode = 400;
      throw err;
    }
  }

  const validTypes = ['Whole Blood', 'Platelets', 'Plasma', 'Double Red Cells'];
  const cleanType = validTypes.includes(donationType) ? donationType : 'Whole Blood';
  const cleanUnits = Math.max(1, Math.min(10, parseInt(units, 10) || 1));
  const cleanDate = new Date(donationDate);
  const cleanConfirmedAt = new Date(confirmedAt);
  const nextEligibleDate = calculateNextEligibleDate(cleanDate, donor.gender, cleanType);
  const cooldownDays = getCooldownDays(donor.gender, cleanType);
  const certificateId = generateCertificateId();

  const existingCV = requestDoc?.completionVerification || {};
  const hasStaff = Boolean(verificationOverride?.staffVerified ?? existingCV.staffVerified ?? Boolean(hospitalUser));
  const mergedVerification = {
    donorConfirmed: Boolean(verificationOverride?.donorConfirmed ?? existingCV.donorConfirmed),
    donorConfirmedAt: verificationOverride?.donorConfirmedAt || existingCV.donorConfirmedAt || null,
    requesterConfirmed: Boolean(verificationOverride?.requesterConfirmed ?? existingCV.requesterConfirmed),
    requesterConfirmedAt: verificationOverride?.requesterConfirmedAt || existingCV.requesterConfirmedAt || null,
    staffVerified: hasStaff,
    staffName: hasStaff ? (verificationOverride?.staffName || existingCV.staffName || hospitalUser?.name || '') : '',
    staffBadgeId: hasStaff ? (verificationOverride?.staffBadgeId || existingCV.staffBadgeId || '') : '',
    bloodCentreName: hasStaff ? (verificationOverride?.bloodCentreName || existingCV.bloodCentreName || hospitalName || hospitalUser?.name || '') : '',
    staffVerifiedBy: hasStaff ? (verificationOverride?.staffVerifiedBy || existingCV.staffVerifiedBy || hospitalUser?._id || null) : null,
    staffVerifiedAt: hasStaff ? (verificationOverride?.staffVerifiedAt || existingCV.staffVerifiedAt || cleanConfirmedAt) : null
  };

  const isPatientConfirmedFlow = donationStatus === 'Patient Confirmed' || confirmationStatus === 'Patient Confirmed';
  const verifierLabel = hospitalName || requestDoc?.hospitalName || mergedVerification.bloodCentreName || hospitalUser?.name || 'Donation Location';
  const requesterId = requestDoc?.requester?._id || requestDoc?.requester || null;
  const senderId = isPatientConfirmedFlow
    ? (requesterId || donor._id)
    : (hospitalUser?._id || mergedVerification.staffVerifiedBy || requesterId || donor._id);

  const rewardCfg = await getRewardConfig();
  const baseDonationPts = Number(rewardCfg.pointValues.VERIFIED_DONATION ?? 100);
  const isEmergencyReq = requestDoc && ['Critical', 'High'].includes(requestDoc.urgency);
  const emergencyPts = isEmergencyReq ? Number(rewardCfg.pointValues.EMERGENCY_REQUEST_HELP ?? 50) : 0;

  const donation = new Donation({
    donor: donor._id,
    requester: requesterId,
    hospital: hospitalUser?._id || null,
    hospitalName: verifierLabel,
    hospitalAddress: requestDoc?.hospitalAddress || requestDoc?.readableAddress || '',
    request: requestDoc ? requestDoc._id : null,
    acceptedAt: requestDoc?.acceptedAt || requestDoc?.acceptedDonors?.[0]?.acceptedAt || null,
    donationDate: cleanDate,
    bloodGroup: bloodGroup || donor.bloodGroup || 'O+',
    donationType: cleanType,
    units: cleanUnits,
    status: donationStatus,
    confirmationStatus,
    confirmedBy: isPatientConfirmedFlow ? requesterId : (mergedVerification.staffVerifiedBy || hospitalUser?._id || requesterId || null),
    confirmedAt: cleanConfirmedAt,
    verification: mergedVerification,
    certificateIssued: true,
    certificateId,
    nextEligibleDate,
    pointsAwarded: baseDonationPts + emergencyPts
  });

  await donation.save();

  // Update donor cooldown, availability, release active request commitment BEFORE atomic Savior Points award
  const completedDocs = await Donation.find({ donor: donor._id, status: { $in: CONFIRMED_DONATION_STATUSES } })
    .populate('request', 'urgency')
    .lean();
  donor.completedDonations = completedDocs.length;
  donor.lastDonationDate = cleanDate;
  donor.lastDonationType = cleanType;
  donor.nextEligibleDate = nextEligibleDate;
  donor.pendingMedicalScreening = !isPatientConfirmedFlow;
  donor.isAvailable = false;
  donor.activeRequest = null;
  donor.reservedForRecipient = null;
  donor.commitmentStatus = 'Cooldown';
  donor.autoPausedUntilEligible = true;
  donor.eligibilityNotifiedForDate = null;
  donor.locationConsent = false;

  const { badges } = buildDonorAchievements(donor, completedDocs);
  donor.badges = badges;
  await donor.save();

  // Atomically award verified donation points (+100 default) & emergency request help points (+50 default)
  await awardActivityPoints({
    userId: donor._id,
    activityType: 'VERIFIED_DONATION',
    referenceKey: `DONATION:${donation._id}`,
    title: 'Completed Verified Blood Donation',
    description: `${cleanType} donation (${donation.bloodGroup}) at ${verifierLabel}`,
    livesHelpedIncrement: cleanUnits,
    verifiedBy: mergedVerification.staffVerifiedBy || hospitalUser?._id || requesterId,
    metadata: { donationId: donation._id, certificateId, bloodGroup: donation.bloodGroup },
    io,
    sendNotification: false
  });

  if (isEmergencyReq) {
    await awardActivityPoints({
      userId: donor._id,
      activityType: 'EMERGENCY_REQUEST_HELP',
      referenceKey: `EMERGENCY:${requestDoc._id}:${donor._id}`,
      title: `Helped ${requestDoc.urgency} Emergency Blood Request`,
      description: `Fulfilled emergency request for ${requestDoc.hospitalName || verifierLabel}`,
      verifiedBy: mergedVerification.staffVerifiedBy || hospitalUser?._id || requesterId,
      metadata: { requestId: requestDoc._id, urgency: requestDoc.urgency },
      io,
      sendNotification: false
    });
  }

  const refreshedDonor = await User.findById(donor._id).select('rewardsPoints rewardLevel livesHelped completedDonations badges');
  const totalEarnedHere = baseDonationPts + emergencyPts;

  // Optionally update hospital inventory (e.g., voluntary blood bank donation adds stock)
  let updatedInventory = null;
  if (addToInventory && hospitalUser?._id) {
    let inv = await Inventory.findOne({ hospital: hospitalUser._id });
    if (!inv) {
      inv = new Inventory({ hospital: hospitalUser._id });
    }
    const grp = donation.bloodGroup;
    inv[grp] = (inv[grp] || 0) + cleanUnits;
    inv.lastUpdated = new Date();
    await inv.save();
    updatedInventory = inv;
  }

  // Create persistent notifications
  const nextDateLabel = nextEligibleDate ? nextEligibleDate.toISOString().split('T')[0] : 'Pending screening';
  const confirmedNotif = new Notification({
    recipient: donor._id,
    sender: senderId,
    request: requestDoc ? requestDoc._id : undefined,
    type: 'DONATION_CONFIRMED',
    title: isPatientConfirmedFlow ? 'Donation Status: Patient Confirmed' : 'Donation Verified & Completed',
    message: isPatientConfirmedFlow
      ? `The patient confirmed receiving your ${cleanType} donation (${donation.bloodGroup}, ${cleanUnits} unit) at ${verifierLabel}. Status: Patient Confirmed (+${totalEarnedHere} points, level: ${refreshedDonor?.rewardLevel || donor.rewardLevel}).`
      : `${verifierLabel} verified your ${cleanType} donation (${donation.bloodGroup}, ${cleanUnits} unit). Certificate ${certificateId} issued and +${totalEarnedHere} points awarded!`
  });
  await confirmedNotif.save();

  const reminderNotif = new Notification({
    recipient: donor._id,
    sender: senderId,
    request: requestDoc ? requestDoc._id : undefined,
    type: 'NEXT_DONATION_REMINDER',
    title: 'Next Eligible Donation Date Scheduled',
    message: `Based on medical guidelines (${cooldownDays} days for ${donor.gender || cleanType} ${cleanType}), your next eligible donation date is ${nextDateLabel}.`
  });
  await reminderNotif.save();

  if (io) {
    io.to(`user:${donor._id.toString()}`).emit('new_notification', { recipientId: donor._id, notification: confirmedNotif });
    io.to(`user:${donor._id.toString()}`).emit('new_notification', { recipientId: donor._id, notification: reminderNotif });
    if (requestDoc?._id) {
      const stopPayload = {
        requestId: requestDoc._id.toString(),
        donorId: donor._id.toString(),
        locationConsent: false,
        reason: isPatientConfirmedFlow ? 'Patient Confirmed' : 'Request Completed'
      };
      io.to(requestDoc._id.toString()).emit('donor_location_sharing_stopped', stopPayload);
      io.to(`user:${donor._id.toString()}`).emit('donor_location_sharing_stopped', stopPayload);
      if (requestDoc.requester) {
        io.to(`user:${requestDoc.requester.toString()}`).emit('donor_location_sharing_stopped', stopPayload);
      }
    }
    io.emit('donation_confirmed', {
      donationId: donation._id,
      requestId: requestDoc?._id || null,
      donorId: donor._id,
      requesterId,
      hospitalId: hospitalUser?._id || null,
      status: donation.status,
      confirmationStatus: donation.confirmationStatus,
      confirmedAt: donation.confirmedAt,
      certificateId,
      nextEligibleDate
    });
    if (updatedInventory) {
      io.emit('inventory_updated', { inventory: updatedInventory });
    }
  }

  return { donation, donor, nextEligibleDate, cooldownDays, updatedInventory };
}

// @route   GET /api/donations/eligibility
// @desc    Get current user's Smart Donor Eligibility status (auto-syncs completed cooldowns)
// @access  Private
router.get('/eligibility', protect, async (req, res) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });

    const io = req.app.get('socketio');
    if (isDonorRole(user.role)) {
      await autoSyncDonorEligibility(user, io);
    }

    const eligibility = await evaluateDonorEligibility(user);
    const completedDocs = await Donation.find({ donor: user._id, status: { $in: CONFIRMED_DONATION_STATUSES } })
      .populate('request', 'urgency')
      .lean();
    const pendingConfirmationsCount = await Request.countDocuments({
      status: { $in: ['Accepted', 'Collected'] },
      'completionVerification.patientConfirmationStatus': { $nin: ['Patient Confirmed', 'Not Received'] },
      $or: [
        { acceptedDonor: user._id },
        { 'acceptedDonors.donor': user._id }
      ]
    });
    const { badges, achievements } = buildDonorAchievements(user, completedDocs);

    res.json({
      success: true,
      patientConfirmedCount: completedDocs.length,
      pendingConfirmationsCount,
      eligibility: {
        ...eligibility,
        patientConfirmedCount: completedDocs.length,
        pendingConfirmationsCount
      },
      verification: {
        isVerifiedDonor: Boolean(user.isVerifiedDonor),
        verificationStatus: user.verificationStatus || 'Unverified',
        verifiedAt: user.verifiedAt || null,
        verificationNotes: user.verificationNotes || ''
      },
      achievements,
      badges
    });
  } catch (error) {
    console.error('Get eligibility error:', error);
    res.status(500).json({ success: false, message: 'Server error checking eligibility' });
  }
});

// @route   POST /api/donations/eligibility/check
// @desc    Interactive Smart Donor Eligibility Checker (persists health inputs & evaluates Indian guidelines)
// @access  Private
router.post('/eligibility/check', protect, async (req, res) => {
  const {
    age,
    weight,
    gender,
    lastDonationDate,
    donationType,
    hemoglobin,
    recentIllness,
    medicalApproval,
    saveProfile = true
  } = req.body;

  try {
    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });

    if (saveProfile) {
      if (age !== undefined && Number(age) > 0) user.age = Number(age);
      if (weight !== undefined && Number(weight) > 0) user.weight = Number(weight);
      if (gender && ['Male', 'Female', 'Other'].includes(gender)) user.gender = gender;
      if (lastDonationDate) {
        const parsedDate = new Date(lastDonationDate);
        if (!Number.isNaN(parsedDate.getTime())) {
          user.lastDonationDate = parsedDate;
          user.nextEligibleDate = calculateNextEligibleDate(parsedDate, user.gender, donationType || 'Whole Blood');
        }
      }
      if (medicalApproval !== undefined) {
        user.medicalApproval = Boolean(medicalApproval);
      }
      await user.save();
    }

    const eligibility = await evaluateDonorEligibility(user, {
      strictProfileCheck: true,
      age,
      weight,
      gender: gender || user.gender,
      lastDonationDate: lastDonationDate || user.lastDonationDate,
      donationType: donationType || 'Whole Blood',
      medicalApproval: medicalApproval !== undefined ? Boolean(medicalApproval) : user.medicalApproval
    });

    // Optional hemoglobin / recent illness clinical screening checks
    const clinicalNotes = [];
    let clinicalPass = true;
    if (hemoglobin !== undefined && hemoglobin !== '') {
      const hb = parseFloat(hemoglobin);
      if (!Number.isNaN(hb) && hb < 12.5) {
        clinicalPass = false;
        clinicalNotes.push(`Hemoglobin (${hb} g/dL) is below Indian minimum threshold of 12.5 g/dL.`);
      }
    }
    if (recentIllness === true) {
      clinicalPass = false;
      clinicalNotes.push('Recent fever, infection, or antibiotic course requires temporary deferral.');
    }

    const finalEligible = eligibility.isEligible && clinicalPass;
    const allReasons = [...eligibility.reasons, ...clinicalNotes];

    res.json({
      success: true,
      eligibility: {
        ...eligibility,
        isEligible: finalEligible,
        reasons: allReasons,
        statusLabel: finalEligible
          ? 'Eligible to Donate'
          : clinicalPass
          ? eligibility.statusLabel
          : 'Temporarily Deferred (Clinical Check)'
      }
    });
  } catch (error) {
    console.error('Eligibility check error:', error);
    res.status(500).json({ success: false, message: 'Server error running eligibility check' });
  }
});

// @route   POST /api/donations/reminder
// @desc    Trigger or schedule a Next Donation Reminder notification in MongoDB
// @access  Private
router.post('/reminder', protect, async (req, res) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });

    const eligibility = await evaluateDonorEligibility(user);
    const nextDateStr = eligibility.nextEligibleDate
      ? eligibility.nextEligibleDate.toISOString().split('T')[0]
      : null;

    const title = eligibility.isEligible
      ? 'You Are Eligible to Donate Now'
      : `Next Donation Reminder: ${eligibility.daysRemaining} Day(s) Left`;
    const message = eligibility.isEligible
      ? 'Your Indian blood donation waiting period is complete. You can accept a donation request or book an appointment.'
      : `Per Indian blood donation guidelines (${eligibility.cooldownDays}-day window), your next eligible donation date is ${nextDateStr}.`;

    const notif = new Notification({
      recipient: user._id,
      type: 'NEXT_DONATION_REMINDER',
      title,
      message
    });
    await notif.save();

    const io = req.app.get('socketio');
    if (io) {
      io.to(`user:${user._id.toString()}`).emit('new_notification', { recipientId: user._id, notification: notif });
    }

    res.json({
      success: true,
      message: 'Next donation reminder saved to notifications.',
      notification: notif,
      eligibility
    });
  } catch (error) {
    console.error('Next donation reminder error:', error);
    res.status(500).json({ success: false, message: 'Server error creating donation reminder' });
  }
});

// @route   GET /api/donations/history
// @desc    Get real MongoDB donation history (Completed separated from Cancelled & Rejected requests)
// @access  Private
router.get('/history', protect, async (req, res) => {
  try {
    const isHospital = ['Hospital', 'BloodBank', 'Admin'].includes(req.user.role);
    const filter = isHospital ? { hospital: req.user.id } : { donor: req.user.id };

    const donations = await Donation.find(filter)
      .populate('donor', 'name bloodGroup email phone gender isVerifiedDonor')
      .populate('requester', 'name bloodGroup')
      .populate('hospital', 'name address phone role')
      .populate('confirmedBy', 'name role')
      .populate('request', 'patientName urgency hospitalName hospitalAddress unitsRequired status completionVerification confirmedAt acceptedAt')
      .sort({ confirmedAt: -1, donationDate: -1 });

    const nowMs = Date.now();
    const MS_PER_DAY = 24 * 60 * 60 * 1000;
    const formatDdMmYyyy = (value) => {
      if (!value) return null;
      const d = new Date(value);
      if (Number.isNaN(d.getTime())) return null;
      const dd = String(d.getUTCDate()).padStart(2, '0');
      const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
      const yyyy = d.getUTCFullYear();
      return `${dd}/${mm}/${yyyy}`;
    };

    const resolveConfirmationStatus = (obj) => {
      if (obj.status === 'Not Received' || obj.confirmationStatus === 'Not Received') {
        return 'Not Received';
      }
      if (
        obj.status === 'Patient Confirmed' ||
        obj.confirmationStatus === 'Patient Confirmed' ||
        obj.verification?.requesterConfirmed ||
        obj.request?.completionVerification?.patientConfirmationStatus === 'Patient Confirmed'
      ) {
        return 'Patient Confirmed';
      }
      if (obj.status === 'Completed') {
        return 'Patient Confirmed';
      }
      return obj.status || 'Pending Patient Confirmation';
    };

    const completedDonations = donations
      .filter((d) => CONFIRMED_DONATION_STATUSES.includes(d.status))
      .map((d) => {
        const obj = d.toObject();
        const nextDate = obj.nextEligibleDate ? new Date(obj.nextEligibleDate) : null;
        const daysRemaining = nextDate && nextDate.getTime() > nowMs
          ? Math.max(1, Math.ceil((nextDate.getTime() - nowMs) / MS_PER_DAY))
          : 0;
        const resolvedHospital =
          obj.hospitalName ||
          obj.hospital?.name ||
          obj.request?.hospitalName ||
          'Donation Location';
        const resolvedDonationDate = obj.donationDate || obj.createdAt;
        const patientConfirmationLabel = resolveConfirmationStatus(obj);
        return {
          ...obj,
          status: patientConfirmationLabel,
          confirmationStatus: patientConfirmationLabel,
          verificationStatus: patientConfirmationLabel,
          hospitalName: resolvedHospital,
          patientName: obj.request?.patientName || obj.requester?.name || 'Patient',
          donationDateFormatted: formatDdMmYyyy(resolvedDonationDate),
          confirmedAtFormatted: formatDdMmYyyy(obj.confirmedAt),
          nextEligibleDateFormatted: formatDdMmYyyy(obj.nextEligibleDate),
          donorName: obj.donor?.name || req.user.name,
          daysRemaining
        };
      });

    let unsuccessfulRequests = [];
    let pendingConfirmations = [];
    let combined = donations.map((d) => {
      const obj = d.toObject();
      const label = resolveConfirmationStatus(obj);
      return {
        ...obj,
        status: label,
        confirmationStatus: label,
        verificationStatus: label,
        hospitalName: obj.hospitalName || obj.hospital?.name || obj.request?.hospitalName || 'Donation Location',
        patientName: obj.request?.patientName || obj.requester?.name || 'Patient',
        donationDateFormatted: formatDdMmYyyy(obj.donationDate || obj.createdAt),
        confirmedAtFormatted: formatDdMmYyyy(obj.confirmedAt),
        nextEligibleDateFormatted: formatDdMmYyyy(obj.nextEligibleDate)
      };
    });

    if (!isHospital) {
      const pendingActiveReqs = await Request.find({
        status: { $in: ['Accepted', 'Collected'] },
        'completionVerification.patientConfirmationStatus': { $nin: ['Patient Confirmed', 'Not Received'] },
        $or: [
          { acceptedDonor: req.user.id },
          { 'acceptedDonors.donor': req.user.id }
        ]
      })
        .populate('requester', 'name bloodGroup')
        .select('patientName requester urgency hospitalName hospitalAddress readableAddress bloodGroup donationType unitsRequired status acceptedAt createdAt completionVerification')
        .sort({ acceptedAt: -1, createdAt: -1 })
        .lean();

      pendingConfirmations = pendingActiveReqs.map((r) => ({
        _id: `pending-confirm-${r._id}`,
        request: r,
        requestId: r._id,
        patientName: r.patientName || r.requester?.name || 'Patient',
        hospitalName: r.hospitalName,
        hospitalAddress: r.hospitalAddress || r.readableAddress || '',
        bloodGroup: r.bloodGroup,
        donationType: r.donationType || 'Whole Blood',
        units: r.unitsRequired || 1,
        donationDate: r.acceptedAt || r.createdAt,
        donationDateFormatted: formatDdMmYyyy(r.acceptedAt || r.createdAt),
        status: 'Pending Patient Confirmation',
        confirmationStatus: 'Pending Patient Confirmation'
      }));

      for (const item of combined) {
        if (item.status === 'Not Received') {
          unsuccessfulRequests.push(item);
        }
      }

      const existingCancelledReqIds = new Set(
        combined
          .filter((d) => ['Cancelled', 'Not Received'].includes(d.status) && d.request)
          .map((d) => (d.request._id || d.request).toString())
      );

      const nonCompletedReqs = await Request.find({
        $or: [
          {
            status: { $in: ['Cancelled', 'Rejected', 'Not Received'] },
            $or: [
              { acceptedDonor: req.user.id },
              { 'acceptedDonors.donor': req.user.id },
              { targetDonor: req.user.id },
              { rejectedDonors: req.user.id }
            ]
          },
          {
            acceptedDonors: { $elemMatch: { donor: req.user.id, status: { $in: ['Cancelled', 'Not Received'] } } }
          }
        ]
      })
        .select('patientName urgency hospitalName hospitalAddress readableAddress bloodGroup donationType unitsRequired status createdAt cancelledAt cancellationReason completionVerification acceptedDonors rejectionHistory')
        .sort({ createdAt: -1 })
        .lean();

      for (const reqItem of nonCompletedReqs) {
        if (existingCancelledReqIds.has(reqItem._id.toString())) continue;
        const rejectionEntry = Array.isArray(reqItem.rejectionHistory)
          ? reqItem.rejectionHistory.find((entry) => entry.donor?.toString() === req.user.id.toString())
          : null;
        const cancelledEntry = Array.isArray(reqItem.acceptedDonors)
          ? reqItem.acceptedDonors.find((entry) => entry.donor?.toString() === req.user.id.toString() && ['Cancelled', 'Not Received'].includes(entry.status))
          : null;
        const effectiveStatus = reqItem.status === 'Not Received'
          ? 'Not Received'
          : cancelledEntry
            ? cancelledEntry.status
            : (reqItem.status === 'Rejected' || rejectionEntry ? 'Rejected' : 'Cancelled');

        const mapped = {
          _id: `req-${effectiveStatus.toLowerCase().replace(/\s+/g, '-')}-${reqItem._id}`,
          request: reqItem,
          patientName: reqItem.patientName || 'Patient',
          hospitalName: reqItem.hospitalName,
          hospitalAddress: reqItem.hospitalAddress || reqItem.readableAddress || '',
          bloodGroup: reqItem.bloodGroup,
          donationType: reqItem.donationType || 'Whole Blood',
          units: reqItem.unitsRequired || 1,
          donationDate: reqItem.completionVerification?.notReceivedAt || cancelledEntry?.cancelledAt || reqItem.cancelledAt || rejectionEntry?.rejectedAt || reqItem.createdAt,
          confirmedAt: reqItem.completionVerification?.notReceivedAt || null,
          status: effectiveStatus,
          confirmationStatus: effectiveStatus,
          reason: reqItem.completionVerification?.notReceivedReason || reqItem.cancellationReason || '',
          certificateIssued: false
        };
        unsuccessfulRequests.push(mapped);

        if (['Cancelled', 'Not Received'].includes(effectiveStatus)) {
          combined.push(mapped);
        }
      }
      combined.sort((a, b) => new Date(b.confirmedAt || b.donationDate) - new Date(a.confirmedAt || a.donationDate));
    }

    const eligibility = await evaluateDonorEligibility(req.user);

    res.json({
      success: true,
      patientConfirmedCount: completedDonations.length,
      pendingConfirmationsCount: pendingConfirmations.length,
      eligibility: {
        ...eligibility,
        patientConfirmedCount: completedDonations.length,
        pendingConfirmationsCount: pendingConfirmations.length
      },
      donations: combined,
      completedDonations,
      pendingConfirmations,
      unsuccessfulRequests
    });
  } catch (error) {
    console.error('Fetch donation history error:', error);
    res.status(500).json({ success: false, message: 'Server error loading donation history' });
  }
});

// @route   GET /api/donations/certificates
// @desc    Get real Digital Donation Certificates issued to logged-in donor
// @access  Private
router.get('/certificates', protect, async (req, res) => {
  try {
    const docs = await Donation.find({
      donor: req.user.id,
      status: { $in: CONFIRMED_DONATION_STATUSES },
      certificateIssued: true
    })
      .populate('donor', 'name bloodGroup email')
      .populate('hospital', 'name address phone')
      .populate('confirmedBy', 'name role')
      .sort({ donationDate: -1 });

    const certificates = docs.map((d) => ({
      id: d._id,
      certificateId: d.certificateId || `LLAI-CERT-${d._id.toString().slice(-6).toUpperCase()}`,
      donorName: d.donor?.name || req.user.name,
      bloodGroup: d.bloodGroup,
      donationType: d.donationType || 'Whole Blood',
      units: d.units || 1,
      hospitalName: d.hospitalName || d.hospital?.name || 'Authorized Blood Center',
      hospitalAddress: d.hospital?.address || '',
      confirmedBy: d.confirmedBy?.name || d.hospital?.name || 'Medical Officer',
      donationDate: d.donationDate,
      nextEligibleDate: d.nextEligibleDate,
      pointsAwarded: d.pointsAwarded || 100
    }));

    res.json({ success: true, certificates });
  } catch (error) {
    console.error('Fetch certificates error:', error);
    res.status(500).json({ success: false, message: 'Server error loading digital certificates' });
  }
});

// @route   POST /api/donations/confirm/:requestId
// @desc    Authorized hospital staff confirms a successful blood donation for an accepted request
// @access  Private (Hospital / BloodBank only)
router.post('/confirm/:requestId', protect, authorize('Hospital', 'BloodBank', 'Admin'), async (req, res) => {
  const { donorId, donationType, units, addToInventory } = req.body;

  try {
    const requestDoc = await Request.findById(req.params.requestId);
    if (!requestDoc) {
      return res.status(404).json({ success: false, message: 'Blood request not found' });
    }

    if (requestDoc.status === 'Completed') {
      return res.status(400).json({
        success: false,
        message: 'Duplicate donation prevented: This blood request has already been confirmed as Completed.'
      });
    }

    if (!['Accepted', 'Collected'].includes(requestDoc.status)) {
      return res.status(400).json({
        success: false,
        message: `Only Accepted or Collected requests can be confirmed (current status: ${requestDoc.status}).`
      });
    }

    const resolvedDonorId =
      donorId ||
      requestDoc.acceptedDonors?.[0]?.donor ||
      requestDoc.targetDonor;

    if (!resolvedDonorId) {
      return res.status(400).json({ success: false, message: 'No accepted donor found for this request.' });
    }

    const io = req.app.get('socketio');
    const result = await finalizeDonorDonation({
      donorId: resolvedDonorId,
      hospitalUser: req.user,
      hospitalName: req.user.name || requestDoc.hospitalName,
      requestDoc,
      bloodGroup: requestDoc.bloodGroup,
      donationType: donationType || requestDoc.donationType || 'Whole Blood',
      units: units || requestDoc.unitsRequired || 1,
      addToInventory: Boolean(addToInventory),
      verificationOverride: {
        donorConfirmed: true,
        donorConfirmedAt: requestDoc.completionVerification?.donorConfirmedAt || new Date(),
        requesterConfirmed: true,
        requesterConfirmedAt: requestDoc.completionVerification?.requesterConfirmedAt || new Date(),
        staffVerified: true,
        staffName: req.user.name,
        bloodCentreName: req.user.name || requestDoc.hospitalName,
        staffVerifiedBy: req.user._id,
        staffVerifiedAt: new Date()
      },
      io
    });

    requestDoc.status = 'Completed';
    requestDoc.unitsFulfilled = requestDoc.unitsRequired || 1;
    requestDoc.confirmedHospital = req.user.id;
    requestDoc.confirmedAt = new Date();
    requestDoc.donationType = result.donation.donationType;
    requestDoc.completionVerification = {
      ...(requestDoc.completionVerification?.toObject ? requestDoc.completionVerification.toObject() : requestDoc.completionVerification),
      donorConfirmed: true,
      requesterConfirmed: true,
      staffVerified: true,
      staffVerifiedBy: req.user._id,
      staffName: req.user.name,
      bloodCentreName: req.user.name || requestDoc.hospitalName,
      staffVerifiedAt: new Date(),
      verifiedAt: new Date()
    };
    requestDoc.acceptedDonors = requestDoc.acceptedDonors.map((entry) => ({
      ...entry.toObject(),
      status: 'Completed'
    }));
    await requestDoc.save();

    // Notify requester too
    if (requestDoc.requester) {
      const reqNotif = new Notification({
        recipient: requestDoc.requester,
        sender: req.user.id,
        request: requestDoc._id,
        type: 'DONATION_CONFIRMED',
        title: 'Blood Donation Completed',
        message: `${req.user.name} confirmed successful ${result.donation.donationType} donation for ${requestDoc.patientName} (${requestDoc.bloodGroup}).`
      });
      await reqNotif.save();
      if (io) {
        io.emit('new_notification', { recipientId: requestDoc.requester, notification: reqNotif });
        io.emit('request_status_update', { requestId: requestDoc._id, status: 'Completed' });
        io.emit(`request_status_${requestDoc._id}`, { status: 'Completed' });
      }
    }

    res.json({
      success: true,
      message: 'Donation confirmed successfully! Certificate issued and donor cooldown updated.',
      donation: result.donation,
      request: requestDoc,
      nextEligibleDate: result.nextEligibleDate,
      cooldownDays: result.cooldownDays
    });
  } catch (error) {
    console.error('Confirm donation error:', error);
    const status = error.statusCode || (error.code === 11000 ? 400 : 500);
    const msg =
      error.code === 11000
        ? 'Duplicate donation record prevented for this request and donor.'
        : error.message || 'Server error confirming donation';
    res.status(status).json({ success: false, message: msg });
  }
});

// @route   GET /api/donations/hospital-queue
// @desc    Get active requests awaiting hospital confirmation & donors awaiting verification
// @access  Private (Hospital / BloodBank only)
router.get('/hospital-queue', protect, authorize('Hospital', 'BloodBank', 'Admin'), async (req, res) => {
  try {
    const confirmableRequests = await Request.find({
      status: { $in: ['Accepted', 'Collected'] }
    })
      .populate('requester', 'name phone email')
      .populate('targetDonor', 'name bloodGroup phone gender isVerifiedDonor')
      .populate('acceptedDonors.donor', 'name bloodGroup phone gender isVerifiedDonor')
      .sort({ createdAt: -1 });

    const donors = await User.find({ role: { $in: DONOR_DB_ROLES } })
      .select('name email phone bloodGroup gender age weight address isAvailable isVerifiedDonor verificationStatus medicalApproval lastDonationDate nextEligibleDate completedDonations')
      .sort({ verificationStatus: 1, createdAt: -1 });

    const confirmedDonations = await Donation.find({ status: 'Completed' })
      .populate('donor', 'name bloodGroup phone')
      .populate('hospital', 'name')
      .sort({ donationDate: -1 })
      .limit(20);

    res.json({
      success: true,
      confirmableRequests,
      donors,
      confirmedDonations
    });
  } catch (error) {
    console.error('Hospital queue error:', error);
    res.status(500).json({ success: false, message: 'Server error loading hospital queue' });
  }
});

// @route   POST /api/donations/request-verification
// @desc    Donor submits profile for hospital verification
// @access  Private (Donor)
router.post('/request-verification', protect, authorize('Donor'), async (req, res) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });

    if (user.isVerifiedDonor && user.verificationStatus === 'Verified') {
      return res.status(400).json({ success: false, message: 'Your donor account is already verified.' });
    }

    user.verificationStatus = 'Pending';
    if (req.body.gender && ['Male', 'Female', 'Other'].includes(req.body.gender)) {
      user.gender = req.body.gender;
    }
    if (req.body.age) user.age = Number(req.body.age);
    if (req.body.weight) user.weight = Number(req.body.weight);
    await user.save();

    res.json({
      success: true,
      message: 'Verification request submitted for hospital staff review.',
      verificationStatus: user.verificationStatus
    });
  } catch (error) {
    console.error('Request verification error:', error);
    res.status(500).json({ success: false, message: 'Server error submitting verification request' });
  }
});

// @route   PUT /api/donations/verify-donor/:donorId
// @desc    Authorized hospital staff verifies/approves or rejects a donor & medical approval
// @access  Private (Hospital / BloodBank only)
router.put('/verify-donor/:donorId', protect, authorize('Hospital', 'BloodBank', 'Admin'), async (req, res) => {
  const { status, medicalApproval, verificationNotes } = req.body;
  const targetStatus = status || 'Verified';

  if (!['Verified', 'Rejected'].includes(targetStatus)) {
    return res.status(400).json({ success: false, message: 'Verification status must be Verified or Rejected' });
  }

  try {
    const donor = await User.findById(req.params.donorId);
    if (!donor || !isDonorRole(donor.role)) {
      return res.status(404).json({ success: false, message: 'Donor not found' });
    }

    donor.verificationStatus = targetStatus;
    donor.isVerifiedDonor = targetStatus === 'Verified';
    donor.verifiedBy = req.user.id;
    donor.verifiedAt = new Date();
    if (verificationNotes !== undefined) donor.verificationNotes = verificationNotes;
    if (medicalApproval !== undefined) {
      donor.medicalApproval = Boolean(medicalApproval);
      donor.pendingMedicalScreening = !Boolean(medicalApproval);
    } else if (targetStatus === 'Verified') {
      donor.pendingMedicalScreening = false;
    }

    if (donor.isVerifiedDonor && !(donor.badges || []).includes('Verified Guardian')) {
      donor.badges = [...(donor.badges || []), 'Verified Guardian'];
    }
    await donor.save();

    const notif = new Notification({
      recipient: donor._id,
      sender: req.user.id,
      type: 'DONOR_VERIFIED',
      title: targetStatus === 'Verified' ? 'Donor Account Verified' : 'Donor Verification Update',
      message:
        targetStatus === 'Verified'
          ? `Your donor profile was verified by ${req.user.name}. You now have priority matching status.`
          : `Your verification status was updated to ${targetStatus} by ${req.user.name}. ${verificationNotes || ''}`
    });
    await notif.save();

    const io = req.app.get('socketio');
    if (io) {
      io.to(`user:${donor._id.toString()}`).emit('new_notification', { recipientId: donor._id, notification: notif });
    }

    res.json({
      success: true,
      message: `Donor marked as ${targetStatus}.`,
      donor: {
        id: donor._id,
        name: donor.name,
        isVerifiedDonor: donor.isVerifiedDonor,
        verificationStatus: donor.verificationStatus,
        medicalApproval: donor.medicalApproval
      }
    });
  } catch (error) {
    console.error('Verify donor error:', error);
    res.status(500).json({ success: false, message: 'Server error verifying donor' });
  }
});

// @route   POST /api/donations/staff-screening/:donorId
// @desc    Authorized blood-centre professional records final medical screening decision after interval completes (no Hospital dashboard needed)
// @access  Private (Blood-centre staff attestation key OR Hospital/BloodBank/Admin)
router.post('/staff-screening/:donorId', protect, async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.donorId)) {
    return res.status(400).json({ success: false, message: 'Invalid donor ID' });
  }
  try {
    const isHospitalRole = ['Hospital', 'BloodBank', 'Admin'].includes(req.user.role);
    const { medicalApproval, staffName, staffBadgeId, staffVerificationKey, notes } = req.body || {};
    const expectedVerifyKey = process.env.BLOOD_CENTRE_VERIFY_KEY || 'BLC-STAFF-VERIFIED-2026';

    if (!isHospitalRole) {
      if (!staffName?.trim() || !staffBadgeId?.trim() || String(staffVerificationKey || '').trim() !== expectedVerifyKey) {
        return res.status(403).json({
          success: false,
          message: 'Authorized blood-centre staff credentials and verification key are required to record medical screening clearance.'
        });
      }
    }

    const donor = await User.findById(req.params.donorId);
    if (!donor || !isDonorRole(donor.role)) {
      return res.status(404).json({ success: false, message: 'Donor not found' });
    }

    const approved = medicalApproval !== false;
    donor.medicalApproval = approved;
    donor.pendingMedicalScreening = !approved;
    donor.medicalApprovalNote = (notes || (approved ? `Medically screened by ${staffName || req.user.name}` : 'Deferred during medical screening')).trim();
    if (approved) {
      donor.isVerifiedDonor = true;
      donor.verificationStatus = 'Verified';
      if (donor.commitmentStatus === 'MedicalHold' || donor.commitmentStatus === 'Cooldown') {
        donor.commitmentStatus = 'Available';
      }
    } else {
      donor.commitmentStatus = 'MedicalHold';
      donor.isAvailable = false;
    }
    await donor.save();

    const eligibility = await evaluateDonorEligibility(donor, { staffScreeningCleared: approved });
    res.json({
      success: true,
      message: approved ? 'Medical screening approved by authorized blood-centre staff.' : 'Donor deferred by medical screening.',
      eligibility,
      donor: {
        id: donor._id,
        medicalApproval: donor.medicalApproval,
        pendingMedicalScreening: donor.pendingMedicalScreening,
        commitmentStatus: donor.commitmentStatus
      }
    });
  } catch (error) {
    console.error('Staff screening error:', error);
    res.status(500).json({ success: false, message: 'Server error saving staff screening decision' });
  }
});

// @route   POST /api/donations/:requestId/donor-complete
// @desc    Assigned donor submits completion confirmation (does NOT mark donation Completed alone)
// @access  Private (Assigned Donor only)
router.post('/:requestId/donor-complete', protect, authorize('Donor'), async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.requestId)) {
    return res.status(400).json({ success: false, message: 'Invalid blood request ID' });
  }
  try {
    const requestDoc = await Request.findById(req.params.requestId);
    if (!requestDoc) {
      return res.status(404).json({ success: false, message: 'Blood request not found' });
    }

    if (requestDoc.status === 'Completed') {
      return res.status(400).json({ success: false, message: 'Duplicate completion prevented: This donation is already Completed.' });
    }
    if (!['Accepted', 'Collected'].includes(requestDoc.status)) {
      return res.status(400).json({ success: false, message: `Cannot submit donor completion when request status is ${requestDoc.status}.` });
    }

    const uid = req.user.id.toString();
    const isAssignedDonor =
      requestDoc.acceptedDonor?.toString() === uid ||
      (Array.isArray(requestDoc.acceptedDonors) && requestDoc.acceptedDonors.some((e) => e.donor?.toString() === uid)) ||
      requestDoc.targetDonor?.toString() === uid;
    if (!isAssignedDonor) {
      return res.status(403).json({ success: false, message: 'Only the assigned donor can submit donation completion.' });
    }

    const cv = requestDoc.completionVerification || {};
    requestDoc.completionVerification = {
      ...(cv.toObject ? cv.toObject() : cv),
      donorConfirmed: true,
      donorConfirmedBy: req.user._id,
      donorConfirmedAt: cv.donorConfirmedAt || new Date(),
      donorNotes: (req.body?.notes || cv.donorNotes || '').trim()
    };
    await requestDoc.save();

    await User.findByIdAndUpdate(req.user.id, { $set: { locationConsent: false } });

    const io = req.app.get('socketio');
    if (io) {
      const stopPayload = {
        requestId: requestDoc._id.toString(),
        donorId: req.user.id.toString(),
        locationConsent: false,
        reason: 'Donation Completed'
      };
      io.to(requestDoc._id.toString()).emit('donor_location_sharing_stopped', stopPayload);
      io.to(`user:${req.user.id.toString()}`).emit('donor_location_sharing_stopped', stopPayload);
      if (requestDoc.requester) {
        io.to(`user:${requestDoc.requester.toString()}`).emit('donor_location_sharing_stopped', stopPayload);
      }
    }
    if (requestDoc.requester) {
      const notif = await Notification.create({
        recipient: requestDoc.requester,
        sender: req.user._id,
        request: requestDoc._id,
        type: 'GENERAL',
        title: 'Donor Submitted Donation Completion',
        message: `${req.user.name} (${req.user.bloodGroup}) reported completing the donation at ${requestDoc.hospitalName}. Please confirm once verified.`
      });
      if (io) {
        io.to(`user:${requestDoc.requester.toString()}`).emit('new_notification', { recipientId: requestDoc.requester, notification: notif, request: requestDoc });
      }
    }
    if (io) {
      io.emit('request_status_update', {
        requestId: requestDoc._id,
        status: requestDoc.status,
        completionVerification: requestDoc.completionVerification
      });
    }

    const allVerified = Boolean(
      requestDoc.completionVerification.donorConfirmed &&
      requestDoc.completionVerification.requesterConfirmed &&
      requestDoc.completionVerification.staffVerified
    );

    res.json({
      success: true,
      message: allVerified
        ? 'Donor confirmation recorded. All verifications complete — ready to finalize donation.'
        : 'Donor completion confirmation saved. Awaiting requester and blood-centre verification.',
      canComplete: allVerified,
      request: requestDoc
    });
  } catch (error) {
    console.error('Donor complete error:', error);
    res.status(500).json({ success: false, message: 'Server error saving donor confirmation' });
  }
});

// Shared patient confirmation handler (Patient Confirmed via OTP vs Not Received)
async function handlePatientConfirmation(req, res, forcedDecision = null) {
  if (!mongoose.Types.ObjectId.isValid(req.params.requestId)) {
    return res.status(400).json({ success: false, message: 'Invalid blood request ID' });
  }
  try {
    const requestDoc = await Request.findById(req.params.requestId).select('+completionVerification.otpHash');
    if (!requestDoc) {
      return res.status(404).json({ success: false, message: 'Blood request not found' });
    }

    if (!requestDoc.requester || requestDoc.requester.toString() !== req.user.id.toString()) {
      return res.status(403).json({
        success: false,
        message: 'Only the patient who created this blood request can confirm blood received.'
      });
    }

    const rawDecision = (forcedDecision || req.body?.decision || 'confirmed').toString().trim().toLowerCase();
    const isNotReceived = ['not_received', 'not received', 'notreceived', 'denied'].includes(rawDecision);

    const existingStatus = requestDoc.completionVerification?.patientConfirmationStatus;
    if (requestDoc.status === 'Patient Confirmed' || requestDoc.status === 'Completed' || existingStatus === 'Patient Confirmed') {
      return res.status(400).json({
        success: false,
        message: 'Duplicate confirmation prevented: This donation is already marked Patient Confirmed.'
      });
    }
    if (requestDoc.status === 'Not Received' || existingStatus === 'Not Received') {
      return res.status(400).json({
        success: false,
        message: 'Duplicate action prevented: This request was already marked Not Received.'
      });
    }

    if (requestDoc.status === 'Pending') {
      return res.status(400).json({
        success: false,
        message: 'Cannot confirm donation before a donor accepts this request.'
      });
    }
    if (!['Accepted', 'Collected'].includes(requestDoc.status)) {
      return res.status(400).json({
        success: false,
        message: `Cannot update patient confirmation when request status is ${requestDoc.status}.`
      });
    }

    const { donorId: resolvedDonorId, error: donorLinkError } = resolveLinkedDonorIdForRequest(
      requestDoc,
      req.body?.donorId
    );
    if (!resolvedDonorId) {
      return res.status(400).json({
        success: false,
        message: donorLinkError || 'Cannot confirm donation before a donor accepts this request.'
      });
    }

    const now = new Date();
    const io = req.app.get('socketio');
    const cleanReason = typeof req.body?.reason === 'string'
      ? req.body.reason.trim()
      : (typeof req.body?.notes === 'string' ? req.body.notes.trim() : '');

    if (isNotReceived) {
      const lockedNotReceived = await Request.findOneAndUpdate(
        {
          _id: requestDoc._id,
          requester: req.user._id,
          status: { $in: ['Accepted', 'Collected'] },
          'completionVerification.patientConfirmationStatus': { $nin: ['Patient Confirmed', 'Not Received'] }
        },
        {
          $set: {
            status: 'Not Received',
            'completionVerification.requesterConfirmed': false,
            'completionVerification.patientConfirmationStatus': 'Not Received',
            'completionVerification.notReceivedBy': req.user._id,
            'completionVerification.notReceivedAt': now,
            'completionVerification.notReceivedReason': cleanReason || 'Patient reported blood not received',
            'completionVerification.otpHash': '',
            'completionVerification.otpUsed': true,
            'acceptedDonors.$[].status': 'Not Received'
          }
        },
        { new: true }
      );

      if (!lockedNotReceived) {
        return res.status(400).json({
          success: false,
          message: 'Duplicate action prevented: Patient confirmation status was already updated.'
        });
      }

      // Record explicit Not Received entry without counting as completed donation or triggering cooldown
      try {
        await Donation.create({
          donor: resolvedDonorId,
          requester: req.user._id,
          hospitalName: lockedNotReceived.hospitalName || 'Donation Location',
          hospitalAddress: lockedNotReceived.hospitalAddress || lockedNotReceived.readableAddress || '',
          request: lockedNotReceived._id,
          acceptedAt: lockedNotReceived.acceptedAt || lockedNotReceived.acceptedDonors?.[0]?.acceptedAt || null,
          donationDate: now,
          bloodGroup: lockedNotReceived.bloodGroup,
          donationType: lockedNotReceived.donationType || 'Whole Blood',
          units: lockedNotReceived.unitsRequired || 1,
          status: 'Not Received',
          confirmationStatus: 'Not Received',
          notReceivedReason: cleanReason || 'Patient reported blood not received',
          confirmedBy: req.user._id,
          confirmedAt: now,
          verification: {
            donorConfirmed: Boolean(lockedNotReceived.completionVerification?.donorConfirmed),
            donorConfirmedAt: lockedNotReceived.completionVerification?.donorConfirmedAt || null,
            requesterConfirmed: false,
            requesterConfirmedAt: null,
            staffVerified: false
          },
          certificateIssued: false,
          nextEligibleDate: null,
          pointsAwarded: 0
        });
      } catch (dupErr) {
        if (dupErr?.code !== 11000) throw dupErr;
      }

      // Release donor commitment lock without applying cooldown
      await User.findByIdAndUpdate(resolvedDonorId, {
        $set: {
          activeRequest: null,
          reservedForRecipient: null,
          commitmentStatus: 'Available',
          locationConsent: false
        }
      });

      const donorNotif = await Notification.create({
        recipient: resolvedDonorId,
        sender: req.user._id,
        request: lockedNotReceived._id,
        type: 'GENERAL',
        title: 'Blood Not Received Reported',
        message: `${req.user.name} marked blood request (${lockedNotReceived.bloodGroup}) at ${lockedNotReceived.hospitalName} as Not Received.${cleanReason ? ` Note: ${cleanReason}` : ''}`
      });

      if (io) {
        const sanitizedReq = sanitizeRequestForClient(lockedNotReceived);
        const payload = {
          requestId: lockedNotReceived._id,
          donorId: resolvedDonorId,
          requesterId: req.user._id,
          status: 'Not Received',
          confirmationStatus: 'Not Received',
          confirmedAt: now,
          completionVerification: sanitizedReq.completionVerification
        };
        io.to(`user:${resolvedDonorId.toString()}`).emit('new_notification', { recipientId: resolvedDonorId, notification: donorNotif, request: sanitizedReq });
        io.to(`user:${resolvedDonorId.toString()}`).emit('patient_confirmation_updated', payload);
        io.to(`user:${req.user.id.toString()}`).emit('patient_confirmation_updated', payload);
        io.to(`user:${resolvedDonorId.toString()}`).emit('donor_location_sharing_stopped', { requestId: lockedNotReceived._id.toString(), donorId: resolvedDonorId.toString(), locationConsent: false, reason: 'Not Received' });
        io.emit('request_status_update', payload);
      }

      return res.json({
        success: true,
        message: 'Marked as Not Received. This request was not counted as a completed donation.',
        status: 'Not Received',
        confirmedAt: now,
        request: sanitizeRequestForClient(lockedNotReceived)
      });
    }

    // OTP verification required for Patient Confirmed
    const submittedOtp = typeof req.body?.otp === 'string'
      ? req.body.otp.trim()
      : (typeof req.body?.code === 'string' ? req.body.code.trim() : '');

    if (!/^\d{6}$/.test(submittedOtp)) {
      return res.status(400).json({
        success: false,
        code: 'OTP_REQUIRED',
        message: 'Please enter the valid 6-digit OTP received from the donor.'
      });
    }

    const cv = requestDoc.completionVerification || {};
    if (!cv.otpHash) {
      return res.status(400).json({
        success: false,
        code: 'OTP_NOT_REQUESTED',
        message: 'No active confirmation OTP found. Click Confirm Blood Received first to email an OTP to the donor.'
      });
    }
    if (cv.otpUsed) {
      return res.status(400).json({
        success: false,
        code: 'OTP_ALREADY_USED',
        message: 'This OTP has already been used. Duplicate confirmation is not allowed.'
      });
    }

    const targetOtpDonorId = cv.otpDonor ? cv.otpDonor.toString() : resolvedDonorId.toString();
    if (resolvedDonorId.toString() !== targetOtpDonorId) {
      return res.status(400).json({
        success: false,
        code: 'DONOR_MISMATCH',
        message: 'Selected donor does not match the donor linked to the generated OTP.'
      });
    }

    if (!cv.otpExpiresAt || now > new Date(cv.otpExpiresAt)) {
      return res.status(400).json({
        success: false,
        code: 'OTP_EXPIRED',
        message: `This OTP has expired after ${CONFIRMATION_OTP_EXPIRES_MINUTES} minutes. Click Confirm Blood Received to send a new OTP.`
      });
    }

    const maxAttempts = Number(cv.otpMaxAttempts) || CONFIRMATION_OTP_MAX_ATTEMPTS;
    const currentAttempts = Number(cv.otpAttempts) || 0;
    if (currentAttempts >= maxAttempts) {
      return res.status(400).json({
        success: false,
        code: 'OTP_ATTEMPTS_EXCEEDED',
        remainingAttempts: 0,
        message: `Maximum ${maxAttempts} incorrect OTP attempts reached. Click Confirm Blood Received to send a new OTP.`
      });
    }

    const isOtpMatch = verifyHashedOtp(cv.otpHash, submittedOtp, requestDoc._id, targetOtpDonorId);
    if (!isOtpMatch) {
      const updatedAttemptDoc = await Request.findByIdAndUpdate(
        requestDoc._id,
        { $inc: { 'completionVerification.otpAttempts': 1 } },
        { new: true }
      );
      const nextAttempts = updatedAttemptDoc?.completionVerification?.otpAttempts || (currentAttempts + 1);
      const remaining = Math.max(0, maxAttempts - nextAttempts);
      return res.status(400).json({
        success: false,
        code: remaining > 0 ? 'OTP_INVALID' : 'OTP_ATTEMPTS_EXCEEDED',
        attemptsUsed: nextAttempts,
        remainingAttempts: remaining,
        message: remaining > 0
          ? `Incorrect OTP. You have ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`
          : `Incorrect OTP. Maximum ${maxAttempts} attempts reached — please request a new OTP.`
      });
    }

    // Patient Confirmed flow: atomically transition request & burn single-use OTP
    const lockedConfirmed = await Request.findOneAndUpdate(
      {
        _id: requestDoc._id,
        requester: req.user._id,
        status: { $in: ['Accepted', 'Collected'] },
        'completionVerification.patientConfirmationStatus': { $nin: ['Patient Confirmed', 'Not Received'] },
        'completionVerification.otpUsed': { $ne: true },
        'completionVerification.otpExpiresAt': { $gt: now },
        'completionVerification.otpAttempts': { $lt: maxAttempts }
      },
      {
        $set: {
          status: 'Patient Confirmed',
          unitsFulfilled: requestDoc.unitsRequired || 1,
          confirmedAt: now,
          'completionVerification.requesterConfirmed': true,
          'completionVerification.requesterConfirmedBy': req.user._id,
          'completionVerification.requesterConfirmedAt': now,
          'completionVerification.requesterNotes': cleanReason,
          'completionVerification.patientConfirmationStatus': 'Patient Confirmed',
          'completionVerification.otpUsed': true,
          'completionVerification.otpVerifiedAt': now,
          'completionVerification.otpHash': '',
          'completionVerification.verifiedAt': now,
          'acceptedDonors.$[].status': 'Patient Confirmed'
        }
      },
      { new: true }
    );

    if (!lockedConfirmed) {
      return res.status(400).json({
        success: false,
        message: 'Duplicate or invalid confirmation prevented: OTP was already used, expired, or status already changed.'
      });
    }

    const result = await finalizeDonorDonation({
      donorId: targetOtpDonorId,
      hospitalUser: null,
      hospitalName: lockedConfirmed.hospitalName,
      requestDoc: lockedConfirmed,
      bloodGroup: lockedConfirmed.bloodGroup,
      donationType: req.body?.donationType || lockedConfirmed.donationType || 'Whole Blood',
      units: lockedConfirmed.unitsRequired || 1,
      donationDate: now,
      confirmedAt: now,
      donationStatus: 'Patient Confirmed',
      confirmationStatus: 'Patient Confirmed',
      addToInventory: false,
      verificationOverride: {
        donorConfirmed: Boolean(lockedConfirmed.completionVerification?.donorConfirmed),
        donorConfirmedAt: lockedConfirmed.completionVerification?.donorConfirmedAt || null,
        requesterConfirmed: true,
        requesterConfirmedAt: now,
        staffVerified: false
      },
      io
    });

    const sanitizedReq = sanitizeRequestForClient(lockedConfirmed);
    if (io) {
      const payload = {
        requestId: lockedConfirmed._id,
        donorId: targetOtpDonorId,
        requesterId: req.user._id,
        status: 'Patient Confirmed',
        confirmationStatus: 'Patient Confirmed',
        confirmedAt: now,
        nextEligibleDate: result.nextEligibleDate,
        completionVerification: sanitizedReq.completionVerification
      };
      io.to(`user:${targetOtpDonorId.toString()}`).emit('patient_confirmation_updated', payload);
      io.to(`user:${req.user.id.toString()}`).emit('patient_confirmation_updated', payload);
      io.emit('request_status_update', payload);
      io.emit(`request_status_${lockedConfirmed._id}`, { status: 'Patient Confirmed' });
    }

    res.json({
      success: true,
      message: 'OTP verified! Donation status updated to Patient Confirmed.',
      status: 'Patient Confirmed',
      confirmedAt: now,
      donation: result.donation,
      request: sanitizedReq,
      nextEligibleDate: result.nextEligibleDate,
      cooldownDays: result.cooldownDays
    });
  } catch (error) {
    console.error('Patient confirm error:', error);
    const code = error.statusCode || (error.code === 11000 ? 400 : 500);
    const msg = error.code === 11000
      ? 'Duplicate confirmation prevented: Patient confirmation already recorded for this request and donor.'
      : error.message || 'Server error saving patient confirmation';
    res.status(code).json({ success: false, message: msg });
  }
}

// @route   POST /api/donations/:requestId/send-confirmation-otp
// @desc    Patient initiates donation confirmation; generates 5-min OTP & emails it to selected accepted donor
// @access  Private (Request creator only)
async function handleSendConfirmationOtp(req, res) {
  if (!mongoose.Types.ObjectId.isValid(req.params.requestId)) {
    return res.status(400).json({ success: false, message: 'Invalid blood request ID' });
  }

  try {
    const requestDoc = await Request.findById(req.params.requestId);
    if (!requestDoc) {
      return res.status(404).json({ success: false, message: 'Blood request not found' });
    }

    if (!requestDoc.requester || requestDoc.requester.toString() !== req.user.id.toString()) {
      return res.status(403).json({
        success: false,
        message: 'Only the patient who created this blood request can initiate donation confirmation.'
      });
    }

    const existingStatus = requestDoc.completionVerification?.patientConfirmationStatus;
    if (requestDoc.status === 'Patient Confirmed' || requestDoc.status === 'Completed' || existingStatus === 'Patient Confirmed') {
      return res.status(400).json({
        success: false,
        message: 'Duplicate confirmation prevented: This donation is already Patient Confirmed.'
      });
    }
    if (requestDoc.status === 'Not Received' || existingStatus === 'Not Received') {
      return res.status(400).json({
        success: false,
        message: 'This request has already been marked Not Received.'
      });
    }
    if (requestDoc.status === 'Pending') {
      return res.status(400).json({
        success: false,
        message: 'Cannot send confirmation OTP before a donor accepts this request.'
      });
    }
    if (!['Accepted', 'Collected'].includes(requestDoc.status)) {
      return res.status(400).json({
        success: false,
        message: `Cannot initiate confirmation when request status is ${requestDoc.status}.`
      });
    }

    const { donorId, error: donorLinkError } = resolveLinkedDonorIdForRequest(requestDoc, req.body?.donorId);
    if (!donorId) {
      return res.status(400).json({
        success: false,
        message: donorLinkError || 'No accepted donor is linked to this request.'
      });
    }

    const donorUser = await User.findById(donorId).select('name email role bloodGroup');
    if (!donorUser || !donorUser.email) {
      return res.status(400).json({
        success: false,
        message: 'The selected donor does not have a registered email address for OTP delivery.'
      });
    }

    if (!isEmailDeliveryConfigured()) {
      return res.status(503).json({
        success: false,
        code: 'EMAIL_NOT_CONFIGURED',
        message: 'OTP email delivery is not configured on the backend server.'
      });
    }

    const otp = crypto.randomInt(100000, 1000000).toString();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + CONFIRMATION_OTP_EXPIRES_MINUTES * 60 * 1000);
    const maskedEmail = maskEmailAddress(donorUser.email);
    const otpHash = hashConfirmationOtp(requestDoc._id, donorUser._id, otp);

    await Request.findByIdAndUpdate(requestDoc._id, {
      $set: {
        'completionVerification.otpHash': otpHash,
        'completionVerification.otpDonor': donorUser._id,
        'completionVerification.otpRequester': req.user._id,
        'completionVerification.otpSentToEmailMasked': maskedEmail,
        'completionVerification.otpGeneratedAt': now,
        'completionVerification.otpExpiresAt': expiresAt,
        'completionVerification.otpAttempts': 0,
        'completionVerification.otpMaxAttempts': CONFIRMATION_OTP_MAX_ATTEMPTS,
        'completionVerification.otpUsed': false,
        'completionVerification.otpVerifiedAt': null
      }
    });

    try {
      await sendDonationConfirmationOtpEmail({
        to: donorUser.email,
        donorName: donorUser.name,
        patientName: req.user.name || requestDoc.patientName,
        bloodGroup: requestDoc.bloodGroup,
        hospitalName: requestDoc.hospitalName,
        otp,
        expiresMinutes: CONFIRMATION_OTP_EXPIRES_MINUTES
      });
    } catch (emailErr) {
      await Request.findByIdAndUpdate(requestDoc._id, {
        $set: {
          'completionVerification.otpHash': '',
          'completionVerification.otpExpiresAt': null
        }
      });
      safeLog('error', 'Failed to email donation confirmation OTP', {
        requestId: requestDoc._id.toString(),
        donorId: donorUser._id.toString(),
        message: emailErr.message
      });
      return res.status(503).json({
        success: false,
        message: 'Unable to send OTP to the donor email right now. Please check email settings and try again.'
      });
    }

    const donorNotif = await Notification.create({
      recipient: donorUser._id,
      sender: req.user._id,
      request: requestDoc._id,
      type: 'GENERAL',
      title: 'Donation Confirmation OTP Sent',
      message: `${req.user.name} initiated confirmation for request (${requestDoc.bloodGroup}) at ${requestDoc.hospitalName}. Check your registered email (${maskedEmail}) for the 6-digit OTP to share after completing donation.`
    });

    const io = req.app.get('socketio');
    if (io) {
      io.to(`user:${donorUser._id.toString()}`).emit('new_notification', {
        recipientId: donorUser._id,
        notification: donorNotif
      });
      io.to(`user:${donorUser._id.toString()}`).emit('confirmation_otp_sent', {
        requestId: requestDoc._id,
        donorId: donorUser._id,
        maskedEmail,
        expiresAt
      });
      io.to(`user:${req.user.id.toString()}`).emit('confirmation_otp_sent', {
        requestId: requestDoc._id,
        donorId: donorUser._id,
        maskedEmail,
        expiresAt
      });
    }

    safeLog('info', 'Donation confirmation OTP emailed to donor', {
      requestId: requestDoc._id.toString(),
      donorId: donorUser._id.toString(),
      maskedEmail
    });

    return res.json({
      success: true,
      message: `Confirmation OTP sent to ${donorUser.name}'s registered email (${maskedEmail}). Valid for ${CONFIRMATION_OTP_EXPIRES_MINUTES} minutes.`,
      selectedDonorId: donorUser._id,
      selectedDonorName: donorUser.name,
      maskedEmail,
      expiresAt,
      expiresInSeconds: CONFIRMATION_OTP_EXPIRES_MINUTES * 60,
      maxAttempts: CONFIRMATION_OTP_MAX_ATTEMPTS,
      remainingAttempts: CONFIRMATION_OTP_MAX_ATTEMPTS
    });
  } catch (error) {
    safeLog('error', 'Send confirmation OTP error', { message: error.message });
    return res.status(500).json({ success: false, message: 'Server error generating confirmation OTP.' });
  }
}

router.post('/:requestId/send-confirmation-otp', protect, confirmationOtpLimiter, handleSendConfirmationOtp);
router.post('/:requestId/patient-confirm/send-otp', protect, confirmationOtpLimiter, handleSendConfirmationOtp);

// @route   POST /api/donations/:requestId/patient-confirm
// @desc    Patient verifies donor OTP and marks blood receipt as Patient Confirmed
// @access  Private (Request creator only)
router.post('/:requestId/patient-confirm', protect, (req, res) => {
  return handlePatientConfirmation(req, res, 'confirmed');
});

// @route   POST /api/donations/:requestId/verify-confirmation-otp
// @desc    Alias endpoint to verify confirmation OTP and mark Patient Confirmed
// @access  Private (Request creator only)
router.post('/:requestId/verify-confirmation-otp', protect, (req, res) => {
  return handlePatientConfirmation(req, res, 'confirmed');
});

// @route   POST /api/donations/:requestId/patient-not-received
// @desc    Patient marks that blood was NOT received from the assigned donor
// @access  Private (Request creator only)
router.post('/:requestId/patient-not-received', protect, (req, res) => {
  return handlePatientConfirmation(req, res, 'not_received');
});

// @route   POST /api/donations/:requestId/requester-confirm
// @desc    Patient confirms blood received (with OTP) or reports not received
// @access  Private (Request creator only)
router.post('/:requestId/requester-confirm', protect, (req, res) => {
  return handlePatientConfirmation(req, res, req.body?.decision || 'confirmed');
});

// @route   POST /api/donations/:requestId/staff-verify
// @desc    Record authorized blood-centre staff verification without needing a Hospital dashboard login
// @access  Private (Hospital/BloodBank staff OR assigned Donor/Requester presenting valid staff attestation key)
router.post('/:requestId/staff-verify', protect, async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.requestId)) {
    return res.status(400).json({ success: false, message: 'Invalid blood request ID' });
  }
  try {
    const requestDoc = await Request.findById(req.params.requestId);
    if (!requestDoc) {
      return res.status(404).json({ success: false, message: 'Blood request not found' });
    }

    if (requestDoc.status === 'Completed') {
      return res.status(400).json({ success: false, message: 'Duplicate verification prevented: Request is already Completed.' });
    }
    if (!['Accepted', 'Collected'].includes(requestDoc.status)) {
      return res.status(400).json({ success: false, message: `Staff verification requires an Accepted or Collected request (current: ${requestDoc.status}).` });
    }

    const uid = req.user.id.toString();
    const isHospitalRole = ['Hospital', 'BloodBank', 'Admin'].includes(req.user.role);
    const isRequester = requestDoc.requester?.toString() === uid;
    const isAssignedDonor =
      requestDoc.acceptedDonor?.toString() === uid ||
      (Array.isArray(requestDoc.acceptedDonors) && requestDoc.acceptedDonors.some((e) => e.donor?.toString() === uid));

    if (!isHospitalRole && !isRequester && !isAssignedDonor) {
      return res.status(403).json({ success: false, message: 'Not authorized to record blood-centre verification for this request.' });
    }

    const { staffName, staffBadgeId, bloodCentreName, staffVerificationKey } = req.body || {};
    const expectedVerifyKey = process.env.BLOOD_CENTRE_VERIFY_KEY || 'BLC-STAFF-VERIFIED-2026';

    if (!isHospitalRole) {
      if (!staffName?.trim() || !staffBadgeId?.trim() || !bloodCentreName?.trim() || !staffVerificationKey) {
        return res.status(400).json({
          success: false,
          message: 'Blood-centre staff name, staff ID, centre name, and authorized verification key are required.'
        });
      }
      if (String(staffVerificationKey).trim() !== expectedVerifyKey) {
        return res.status(403).json({
          success: false,
          message: 'Invalid blood-centre staff verification key.'
        });
      }
    }

    const cv = requestDoc.completionVerification || {};
    requestDoc.completionVerification = {
      ...(cv.toObject ? cv.toObject() : cv),
      staffVerified: true,
      staffVerifiedBy: isHospitalRole ? req.user._id : null,
      staffName: (staffName || req.user.name || 'Authorized Blood Centre Officer').trim(),
      staffBadgeId: (staffBadgeId || (isHospitalRole ? `STAFF-${uid.slice(-6).toUpperCase()}` : '')).trim(),
      bloodCentreName: (bloodCentreName || requestDoc.hospitalName || req.user.name).trim(),
      staffVerifiedAt: new Date()
    };

    if (requestDoc.status === 'Accepted') {
      requestDoc.status = 'Collected';
    }
    await requestDoc.save();

    await User.findByIdAndUpdate(req.user.id, { $set: { locationConsent: false } });

    const io = req.app.get('socketio');
    if (io) {
      const stopPayload = {
        requestId: requestDoc._id.toString(),
        donorId: req.user.id.toString(),
        locationConsent: false,
        reason: 'Donation Completed'
      };
      io.to(requestDoc._id.toString()).emit('donor_location_sharing_stopped', stopPayload);
      io.to(`user:${req.user.id.toString()}`).emit('donor_location_sharing_stopped', stopPayload);
      if (requestDoc.requester) {
        io.to(`user:${requestDoc.requester.toString()}`).emit('donor_location_sharing_stopped', stopPayload);
      }
    }
    if (io) {
      io.emit('request_status_update', {
        requestId: requestDoc._id,
        status: requestDoc.status,
        completionVerification: requestDoc.completionVerification
      });
    }

    const allVerified = Boolean(
      requestDoc.completionVerification.donorConfirmed &&
      requestDoc.completionVerification.requesterConfirmed &&
      requestDoc.completionVerification.staffVerified
    );

    res.json({
      success: true,
      message: 'Blood-centre staff verification recorded successfully.',
      canComplete: allVerified,
      request: requestDoc
    });
  } catch (error) {
    console.error('Staff verify error:', error);
    res.status(500).json({ success: false, message: 'Server error recording staff verification' });
  }
});

// @route   POST /api/donations/:requestId/complete
// @desc    Finalize verified donation into permanent MongoDB Donation record (requires donor + requester + staff verification)
// @access  Private (Assigned Donor or Requester)
router.post('/:requestId/complete', protect, async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.requestId)) {
    return res.status(400).json({ success: false, message: 'Invalid blood request ID' });
  }
  try {
    const requestDoc = await Request.findById(req.params.requestId);
    if (!requestDoc) {
      return res.status(404).json({ success: false, message: 'Blood request not found' });
    }

    const uid = req.user.id.toString();
    const isRequester = requestDoc.requester?.toString() === uid;
    const isAssignedDonor =
      requestDoc.acceptedDonor?.toString() === uid ||
      (Array.isArray(requestDoc.acceptedDonors) && requestDoc.acceptedDonors.some((e) => e.donor?.toString() === uid)) ||
      requestDoc.targetDonor?.toString() === uid;

    if (!isRequester && !isAssignedDonor) {
      return res.status(403).json({ success: false, message: 'Only the assigned donor or requester can complete this verified donation.' });
    }

    if (requestDoc.status === 'Completed') {
      return res.status(400).json({ success: false, message: 'Duplicate completion prevented: This donation has already been completed.' });
    }
    if (!['Accepted', 'Collected'].includes(requestDoc.status)) {
      return res.status(400).json({ success: false, message: `Invalid state transition: Request status is ${requestDoc.status}.` });
    }

    const cv = requestDoc.completionVerification || {};
    if (!cv.donorConfirmed || !cv.requesterConfirmed || !cv.staffVerified) {
      const missing = [];
      if (!cv.donorConfirmed) missing.push('donor confirmation');
      if (!cv.requesterConfirmed) missing.push('requester confirmation');
      if (!cv.staffVerified) missing.push('blood-centre staff verification');
      return res.status(400).json({
        success: false,
        message: `Donation cannot be marked Completed yet. Pending: ${missing.join(', ')}.`
      });
    }

    const resolvedDonorId =
      requestDoc.acceptedDonor ||
      requestDoc.acceptedDonors?.[0]?.donor ||
      requestDoc.targetDonor;
    if (!resolvedDonorId) {
      return res.status(400).json({ success: false, message: 'No assigned donor linked to this request.' });
    }

    const io = req.app.get('socketio');
    const result = await finalizeDonorDonation({
      donorId: resolvedDonorId,
      hospitalUser: null,
      hospitalName: cv.bloodCentreName || requestDoc.hospitalName,
      requestDoc,
      bloodGroup: requestDoc.bloodGroup,
      donationType: req.body?.donationType || requestDoc.donationType || 'Whole Blood',
      units: requestDoc.unitsRequired || 1,
      addToInventory: false,
      io
    });

    requestDoc.status = 'Completed';
    requestDoc.unitsFulfilled = requestDoc.unitsRequired || 1;
    requestDoc.confirmedAt = new Date();
    requestDoc.completionVerification = {
      ...(cv.toObject ? cv.toObject() : cv),
      verifiedAt: new Date()
    };
    requestDoc.acceptedDonors = (requestDoc.acceptedDonors || []).map((entry) => ({
      ...(entry.toObject ? entry.toObject() : entry),
      status: 'Completed'
    }));
    await requestDoc.save();

    if (requestDoc.requester) {
      const reqNotif = await Notification.create({
        recipient: requestDoc.requester,
        sender: resolvedDonorId,
        request: requestDoc._id,
        type: 'DONATION_CONFIRMED',
        title: 'Blood Donation Verified & Completed',
        message: `Verified donation for ${requestDoc.patientName} (${requestDoc.bloodGroup}, ${result.donation.units} unit) at ${result.donation.hospitalName} is now Completed.`
      });
      if (io) {
        io.to(`user:${requestDoc.requester.toString()}`).emit('new_notification', { recipientId: requestDoc.requester, notification: reqNotif, request: requestDoc });
      }
    }

    if (io) {
      io.emit('request_status_update', {
        requestId: requestDoc._id,
        status: 'Completed',
        completionVerification: requestDoc.completionVerification
      });
      io.emit(`request_status_${requestDoc._id}`, { status: 'Completed' });
    }

    res.json({
      success: true,
      message: 'Donation completed and permanently recorded in MongoDB!',
      donation: result.donation,
      request: requestDoc,
      nextEligibleDate: result.nextEligibleDate,
      cooldownDays: result.cooldownDays
    });
  } catch (error) {
    console.error('Complete verified donation error:', error);
    const code = error.statusCode || (error.code === 11000 ? 400 : 500);
    const msg = error.code === 11000
      ? 'Duplicate donation prevented: A completed donation record already exists for this request and donor.'
      : error.message || 'Server error completing donation';
    res.status(code).json({ success: false, message: msg });
  }
});

// Prevent unauthorized editing or deletion of completed donation records
router.route('/record/:donationId')
  .put(protect, (req, res) => {
    res.status(403).json({ success: false, message: 'Completed donation records are immutable and cannot be edited.' });
  })
  .patch(protect, (req, res) => {
    res.status(403).json({ success: false, message: 'Completed donation records are immutable and cannot be edited.' });
  })
  .delete(protect, (req, res) => {
    res.status(403).json({ success: false, message: 'Completed donation records are immutable and cannot be deleted.' });
  });

module.exports = router;
module.exports.finalizeDonorDonation = finalizeDonorDonation;
