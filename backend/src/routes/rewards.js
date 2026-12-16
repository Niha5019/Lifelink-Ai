const express = require('express');
const router = express.Router();
const User = require('../models/User');
const Facility = require('../models/Facility');
const Reward = require('../models/Reward');
const Donation = require('../models/Donation');
const Notification = require('../models/Notification');
const { protect } = require('../middleware/auth');
const {
  evaluateDonorEligibility,
  autoSyncDonorEligibility,
  buildDonorAchievements,
  calculateNextEligibleDate,
  getCooldownDays
} = require('../utils/donorEligibility');
const { finalizeDonorDonation } = require('./donations');
const { findNearbyFacilities, calculateFacilityRoute, reverseGeocodeArea, isValidCoordPair } = require('../services/facilityLookupService');
const { DONOR_DB_ROLES, isDonorRole } = require('../utils/roles');

// @route   GET /api/rewards/leaderboard
// @desc    Get top donors by points
// @access  Private
router.get('/leaderboard', protect, async (req, res) => {
  try {
    const leaders = await User.find({ role: { $in: DONOR_DB_ROLES } })
      .select('name bloodGroup completedDonations rewardsPoints badges')
      .sort({ rewardsPoints: -1 })
      .limit(10);

    res.json({ success: true, leaders });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Server error loading leaderboard' });
  }
});

// @route   GET /api/rewards/my
// @desc    Get user rewards points, claimed rewards, and completed donations count
// @access  Private
router.get('/my', protect, async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select('-password');
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });

    const io = req.app.get('socketio');
    let eligibility = null;
    if (isDonorRole(user.role)) {
      eligibility = await autoSyncDonorEligibility(user, io);
    } else {
      eligibility = await evaluateDonorEligibility(user);
    }

    const claimed = await Reward.find({ user: req.user.id }).sort({ claimedAt: -1 });
    const history = await Donation.find({ donor: req.user.id })
      .populate('hospital', 'name address phone')
      .populate('confirmedBy', 'name role')
      .populate('request', 'patientName urgency')
      .sort({ donationDate: -1 });

    const completedDocs = history.filter((d) => d.status === 'Completed');
    const { badges, achievements } = buildDonorAchievements(user, completedDocs);

    res.json({
      success: true,
      points: user.rewardsPoints,
      completedCount: user.completedDonations,
      badges,
      achievements,
      lastDonationDate: user.lastDonationDate,
      nextEligibleDate: user.nextEligibleDate || eligibility?.nextEligibleDate || null,
      gender: user.gender || '',
      isVerifiedDonor: Boolean(user.isVerifiedDonor),
      verificationStatus: user.verificationStatus || 'Unverified',
      eligibility,
      claimedRewards: claimed,
      donationHistory: history
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Server error loading rewards summary' });
  }
});

// @route   POST /api/rewards/claim
// @desc    Claim / Redeem points for reward vouchers
// @access  Private
router.post('/claim', protect, async (req, res) => {
  const { rewardTitle, pointsCost } = req.body;

  if (!rewardTitle || !pointsCost) {
    return res.status(400).json({ success: false, message: 'Reward title and points cost are required' });
  }

  try {
    const user = await User.findById(req.user.id);
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    if (user.rewardsPoints < pointsCost) {
      return res.status(400).json({ success: false, message: 'Insufficient points balance' });
    }

    // Deduct points
    user.rewardsPoints -= pointsCost;
    await user.save();

    // Generate random 8-character alphanumeric voucher code
    const voucherCode = Math.random().toString(36).substring(2, 10).toUpperCase();

    const claim = new Reward({
      user: req.user.id,
      title: rewardTitle,
      description: `Redeemed voucher code for ${rewardTitle}`,
      pointsCost,
      code: voucherCode
    });

    await claim.save();

    res.json({
      success: true,
      message: 'Points redeemed successfully!',
      claimCode: voucherCode,
      remainingPoints: user.rewardsPoints
    });
  } catch (error) {
    console.error('Claim rewards error:', error);
    res.status(500).json({ success: false, message: 'Server error during reward claim' });
  }
});

// @route   POST /api/rewards/appointment
// @desc    Schedule a new blood donation appointment at a real hospital or blood bank
// @access  Private (Blood Donor)
router.post('/appointment', protect, async (req, res) => {
  const { hospitalId, facilityId, facilityPlaceKey, hospitalName, hospitalAddress, donationDate, bloodGroup, donationType } = req.body;

  if ((!hospitalId && !facilityId && !facilityPlaceKey && !hospitalName) || !donationDate || !bloodGroup) {
    return res.status(400).json({ success: false, message: 'Hospital or blood bank, date, and blood group are required.' });
  }

  const parsedDate = new Date(donationDate);
  if (Number.isNaN(parsedDate.getTime())) {
    return res.status(400).json({ success: false, message: 'Invalid appointment date.' });
  }

  try {
    const donorUser = await User.findById(req.user.id);
    if (!donorUser) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }
    if (!isDonorRole(donorUser.role)) {
      return res.status(403).json({ success: false, message: 'Only registered Blood Donors can book donation appointments.' });
    }

    const io = req.app.get('socketio');
    await autoSyncDonorEligibility(donorUser, io);
    const eligibility = await evaluateDonorEligibility(donorUser, {
      donationType: donationType || 'Whole Blood'
    });

    if (!eligibility.isCooldownComplete) {
      return res.status(400).json({
        success: false,
        message: eligibility.cooldownMessage || eligibility.reasons[0] || 'You are within your post-donation cooldown period.',
        eligibility
      });
    }

    if (!eligibility.isEligible) {
      return res.status(400).json({
        success: false,
        message: eligibility.reasons[0] || 'You are not eligible to schedule a donation right now.',
        eligibility
      });
    }

    const mongoose = require('mongoose');
    let resolvedHospitalUser = null;
    if (hospitalId && mongoose.Types.ObjectId.isValid(hospitalId)) {
      resolvedHospitalUser = await User.findById(hospitalId).select('name address role');
    }

    let resolvedFacility = null;
    if (facilityId && mongoose.Types.ObjectId.isValid(facilityId)) {
      resolvedFacility = await Facility.findById(facilityId).select('name address placeKey');
    } else if (facilityPlaceKey) {
      resolvedFacility = await Facility.findOne({ placeKey: String(facilityPlaceKey).trim() }).select('name address placeKey');
    } else if (!resolvedHospitalUser && hospitalId && mongoose.Types.ObjectId.isValid(hospitalId)) {
      resolvedFacility = await Facility.findById(hospitalId).select('name address placeKey');
    }

    const finalHospitalName = (
      resolvedHospitalUser?.name ||
      resolvedFacility?.name ||
      hospitalName ||
      'Authorized Center'
    ).trim();
    const finalHospitalAddress = (
      resolvedHospitalUser?.address ||
      resolvedFacility?.address ||
      hospitalAddress ||
      ''
    ).trim();

    // Prevent duplicate scheduled appointment on same calendar date and facility
    const dayStart = new Date(Date.UTC(parsedDate.getUTCFullYear(), parsedDate.getUTCMonth(), parsedDate.getUTCDate(), 0, 0, 0));
    const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);
    const dupAppointment = await Donation.findOne({
      donor: req.user.id,
      status: 'Scheduled',
      hospitalName: finalHospitalName,
      donationDate: { $gte: dayStart, $lt: dayEnd }
    });
    if (dupAppointment) {
      return res.status(400).json({
        success: false,
        message: `You already have a scheduled donation appointment at ${finalHospitalName} for this date.`
      });
    }

    const validType = ['Whole Blood', 'Platelets', 'Plasma', 'Double Red Cells'].includes(donationType)
      ? donationType
      : 'Whole Blood';

    const appointment = new Donation({
      donor: req.user.id,
      hospital: resolvedHospitalUser?._id || null,
      facility: resolvedFacility?._id || null,
      facilityPlaceKey: resolvedFacility?.placeKey || facilityPlaceKey || '',
      hospitalName: finalHospitalName,
      hospitalAddress: finalHospitalAddress,
      donationDate: parsedDate,
      bloodGroup,
      donationType: validType,
      units: 1,
      status: 'Scheduled'
    });

    await appointment.save();

    const dateLabel = parsedDate.toISOString().split('T')[0];
    const notif = await Notification.create({
      recipient: donorUser._id,
      sender: resolvedHospitalUser?._id || donorUser._id,
      type: 'APPOINTMENT_CONFIRMED',
      title: 'Donation Appointment Confirmed',
      message: `Your ${validType} (${bloodGroup}) appointment at ${finalHospitalName} is scheduled for ${dateLabel}. Note: your 90-day cooldown begins only after a verified completed donation.`
    });

    if (io) {
      io.to(`user:${donorUser._id.toString()}`).emit('new_notification', {
        recipientId: donorUser._id,
        notification: notif
      });
    }

    res.status(201).json({
      success: true,
      message: 'Donation appointment scheduled successfully!',
      appointment
    });
  } catch (error) {
    console.error('Schedule appointment error:', error);
    res.status(500).json({ success: false, message: 'Server error scheduling appointment' });
  }
});

// @route   GET /api/rewards/appointments
// @desc    Get scheduled blood donation appointments
// @access  Private
router.get('/appointments', protect, async (req, res) => {
  try {
    let appointments;
    if (req.user.role === 'Hospital' || req.user.role === 'BloodBank' || req.user.role === 'Admin') {
      appointments = await Donation.find({ hospital: req.user.id, status: 'Scheduled' })
        .populate('donor', 'name email phone bloodGroup')
        .sort({ donationDate: 1 });
    } else {
      appointments = await Donation.find({ donor: req.user.id, status: 'Scheduled' })
        .populate('hospital', 'name address phone')
        .populate('facility', 'name address phone placeKey')
        .sort({ donationDate: 1 });
    }

    res.json({ success: true, appointments });
  } catch (error) {
    console.error('Get appointments error:', error);
    res.status(500).json({ success: false, message: 'Server error fetching appointments' });
  }
});

// @route   PUT /api/rewards/appointments/:id
// @desc    Update appointment status (Complete, Cancel, NoShow)
// @access  Private (Hospitals / Admins for Complete/NoShow; Donor or Hospital for Cancel)
router.put('/appointments/:id', protect, async (req, res) => {
  const { status, donationType } = req.body;

  if (!['Completed', 'Cancelled', 'NoShow'].includes(status)) {
    return res.status(400).json({ success: false, message: 'Invalid status' });
  }

  try {
    const appointment = await Donation.findById(req.params.id);
    if (!appointment) {
      return res.status(404).json({ success: false, message: 'Appointment not found' });
    }

    const isHospital = ['Hospital', 'BloodBank', 'Admin'].includes(req.user.role);
    const isOwnerDonor = appointment.donor && appointment.donor.toString() === req.user.id.toString();
    const expectedVerifyKey = process.env.BLOOD_CENTRE_VERIFY_KEY || 'BLC-STAFF-VERIFIED-2026';
    const hasStaffKey =
      status === 'Completed' &&
      isOwnerDonor &&
      Boolean(req.body?.staffName?.trim()) &&
      Boolean(req.body?.staffBadgeId?.trim()) &&
      String(req.body?.staffVerificationKey || '').trim() === expectedVerifyKey;

    if (['Completed', 'NoShow'].includes(status) && !isHospital && !hasStaffKey) {
      return res.status(403).json({
        success: false,
        message: 'Only authorized hospital staff or administrator can confirm donation completion.'
      });
    }

    if (status === 'Cancelled' && !isHospital && !isOwnerDonor) {
      return res.status(403).json({ success: false, message: 'Not authorized to cancel this appointment' });
    }

    if (appointment.status === 'Completed') {
      return res.status(400).json({
        success: false,
        message: 'Duplicate donation prevented: This appointment is already completed.'
      });
    }

    if (status === 'Completed') {
      const donor = await User.findById(appointment.donor);
      if (!donor) {
        return res.status(404).json({ success: false, message: 'Donor not found' });
      }
      const cleanType = ['Whole Blood', 'Platelets', 'Plasma', 'Double Red Cells'].includes(donationType)
        ? donationType
        : appointment.donationType || 'Whole Blood';
      const completionDate = new Date();
      const nextElig = calculateNextEligibleDate(completionDate, donor.gender, cleanType);
      const certId = `LLAI-CERT-${completionDate.toISOString().slice(0, 10).replace(/-/g, '')}-${appointment._id.toString().slice(-6).toUpperCase()}`;

      appointment.status = 'Completed';
      appointment.donationType = cleanType;
      appointment.certificateIssued = true;
      appointment.certificateId = certId;
      appointment.confirmedBy = isHospital ? req.user.id : appointment.hospital || null;
      appointment.confirmedAt = completionDate;
      appointment.nextEligibleDate = nextElig;
      appointment.pointsAwarded = 100;
      appointment.verification = {
        ...(appointment.verification?.toObject ? appointment.verification.toObject() : appointment.verification),
        donorConfirmed: true,
        donorConfirmedAt: completionDate,
        staffVerified: true,
        staffName: (req.body?.staffName || req.user.name || 'Authorized Blood Centre Staff').trim(),
        staffBadgeId: (req.body?.staffBadgeId || (isHospital ? `STAFF-${req.user.id.slice(-6).toUpperCase()}` : '')).trim(),
        bloodCentreName: (appointment.hospitalName || req.user.name || '').trim(),
        staffVerifiedBy: isHospital ? req.user._id : null,
        staffVerifiedAt: completionDate
      };
      await appointment.save();

      donor.rewardsPoints = (donor.rewardsPoints || 0) + 100;
      donor.completedDonations = (donor.completedDonations || 0) + 1;
      donor.lastDonationDate = completionDate;
      donor.nextEligibleDate = nextElig;
      donor.isAvailable = false;
      donor.autoPausedUntilEligible = true;
      donor.eligibilityNotifiedForDate = null;

      const completedDocs = await Donation.find({ donor: donor._id, status: 'Completed' }).lean();
      const { badges } = buildDonorAchievements(donor, completedDocs);
      donor.badges = badges;
      await donor.save();

      // Add collected unit to hospital inventory only when linked to an authorized hospital account
      const Inventory = require('../models/Inventory');
      const targetHospitalId = appointment.hospital || (isHospital ? req.user.id : null);
      let inv = null;
      if (targetHospitalId) {
        inv = await Inventory.findOne({ hospital: targetHospitalId });
        if (!inv) inv = new Inventory({ hospital: targetHospitalId });
        inv[appointment.bloodGroup] = (inv[appointment.bloodGroup] || 0) + (appointment.units || 1);
        inv.lastUpdated = completionDate;
        await inv.save();
      }

      const cooldownDays = getCooldownDays(donor.gender, cleanType);
      const nextDateLabel = nextElig ? nextElig.toISOString().split('T')[0] : 'N/A';
      const verifierLabel = isHospital
        ? req.user.name
        : `${(req.body?.staffName || 'Authorized Staff').trim()} (${appointment.hospitalName || 'Blood Centre'})`;
      const notif = await Notification.create({
        recipient: donor._id,
        sender: req.user.id,
        type: 'DONATION_CONFIRMED',
        title: 'Donation Confirmed & Digital Certificate Issued',
        message: `${verifierLabel} confirmed your ${cleanType} donation (${appointment.bloodGroup}). Certificate ${certId} issued. Next eligible date (${cooldownDays} days): ${nextDateLabel}.`
      });

      const io = req.app.get('socketio');
      if (io) {
        io.to(`user:${donor._id.toString()}`).emit('new_notification', { recipientId: donor._id, notification: notif });
        if (inv) {
          io.emit('inventory_updated', { inventory: inv });
        }
      }
    } else {
      appointment.status = status;
      await appointment.save();

      if (status === 'Cancelled') {
        const cancelNotif = await Notification.create({
          recipient: appointment.donor,
          sender: req.user.id,
          type: 'APPOINTMENT_CANCELLED',
          title: 'Donation Appointment Cancelled',
          message: `Your scheduled donation appointment at ${appointment.hospitalName || 'the blood centre'} was cancelled. Your donation eligibility cooldown was not triggered.`
        });
        const io = req.app.get('socketio');
        if (io) {
          io.to(`user:${appointment.donor.toString()}`).emit('new_notification', {
            recipientId: appointment.donor,
            notification: cancelNotif
          });
        }
      }
    }

    res.json({ success: true, message: `Appointment updated to ${status}`, appointment });
  } catch (error) {
    console.error('Update appointment error:', error);
    res.status(500).json({ success: false, message: 'Server error updating appointment' });
  }
});

// @route   GET /api/rewards/nearby-centers
// @desc    Get real nearby hospitals and blood banks using user's actual GPS coordinates (OpenStreetMap / Places + MongoDB cache + verified inventory)
// @access  Private
router.get('/nearby-centers', protect, async (req, res) => {
  try {
    let lat = Number(req.query.lat);
    let lon = Number(req.query.lon);
    let gpsSource = 'query';

    if (!isValidCoordPair(lat, lon)) {
      const profileCoords = req.user?.location?.coordinates;
      const pLon = Array.isArray(profileCoords) ? Number(profileCoords[0]) : NaN;
      const pLat = Array.isArray(profileCoords) ? Number(profileCoords[1]) : NaN;
      if (isValidCoordPair(pLat, pLon)) {
        lat = pLat;
        lon = pLon;
        gpsSource = 'profile';
      } else {
        return res.status(400).json({
          success: false,
          errorType: 'GPS_REQUIRED',
          message: 'Actual GPS latitude and longitude are required to find nearby hospitals and blood banks.'
        });
      }
    }

    const radiusKm = Math.min(100, Math.max(1, Number(req.query.radius) || 5));
    const searchQuery = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const facilityType = ['Hospital', 'BloodBank', 'DonationCentre', 'DonateCenters', 'All'].includes(req.query.type)
      ? req.query.type
      : 'All';
    const bloodGroup = typeof req.query.bloodGroup === 'string' ? req.query.bloodGroup.trim() : 'All';
    const forceRefresh = req.query.refresh === 'true' || req.query.refresh === '1';

    const result = await findNearbyFacilities({
      lat,
      lon,
      radiusKm,
      searchQuery,
      facilityType,
      bloodGroup,
      forceRefresh
    });
    const userReadableAddress = await reverseGeocodeArea(lat, lon);

    return res.json({
      success: true,
      gpsSource,
      userReadableAddress,
      searchLocation: { lat, lon, radiusKm },
      provider: result.provider,
      fromCache: result.fromCache,
      lastUpdatedAt: result.lastUpdatedAt,
      externalInventoryConnected: result.externalInventoryConnected,
      integrations: {
        googlePlacesConfigured: Boolean((process.env.GOOGLE_PLACES_API_KEY || '').trim()),
        googleDirectionsConfigured: Boolean((process.env.GOOGLE_DIRECTIONS_API_KEY || process.env.GOOGLE_MAPS_API_KEY || '').trim()),
      },
      verifiedInventoryMatches: result.verifiedInventoryMatches,
      totalCount: result.totalCount,
      hospitalCount: result.hospitalCount,
      bloodBankCount: result.bloodBankCount,
      donationCentreCount: result.donationCentreCount,
      bloodRequirements: result.bloodRequirements,
      centers: result.centers
    });
  } catch (error) {
    console.error('Nearby centers error:', error);
    const status =
      error.code === 'RATE_LIMITED'
        ? 429
        : error.code === 'UPSTREAM_ERROR'
          ? 503
          : 500;
    const errorType =
      error.code === 'RATE_LIMITED'
        ? 'RATE_LIMITED'
        : error.code === 'UPSTREAM_ERROR'
          ? 'UPSTREAM_ERROR'
          : 'SERVER_ERROR';
    const message =
      error.code === 'RATE_LIMITED'
        ? 'Directory service rate limit reached. Please wait a moment and tap Retry.'
        : error.code === 'UPSTREAM_ERROR'
          ? 'Unable to reach hospital and blood bank directory service right now. Please retry.'
          : 'Server error fetching nearby hospitals and blood banks.';
    return res.status(status).json({
      success: false,
      errorType,
      message
    });
  }
});

// @route   GET /api/rewards/route?fromLat=...&fromLon=...&toLat=...&toLon=...
// @desc    Calculate real driving route, distance, ETA, and polyline to a selected hospital/blood bank
// @access  Private
router.get('/route', protect, async (req, res) => {
  const fromLat = Number(req.query.fromLat);
  const fromLon = Number(req.query.fromLon);
  const toLat = Number(req.query.toLat);
  const toLon = Number(req.query.toLon);

  if (!isValidCoordPair(fromLat, fromLon) || !isValidCoordPair(toLat, toLon)) {
    return res.status(400).json({
      success: false,
      errorType: 'INVALID_COORDS',
      message: 'Valid origin and destination GPS coordinates are required.'
    });
  }

  try {
    const route = await calculateFacilityRoute({ fromLat, fromLon, toLat, toLon });
    return res.json({ success: true, route });
  } catch (error) {
    console.error('Route calculation error:', error);
    const status = error.code === 'ROUTING_ERROR' ? 503 : 500;
    return res.status(status).json({
      success: false,
      errorType: error.code || 'ROUTING_ERROR',
      message: error.message || 'Unable to calculate driving route right now.'
    });
  }
});

// @route   POST /api/rewards/eligibility
// @desc    Save donor eligibility check result
// @access  Private
router.post('/eligibility', protect, async (req, res) => {
  const { age, weight, bloodGroup, lastDonationDate, healthAnswers, result } = req.body;

  try {
    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });

    // Update user profile with latest eligibility data
    if (age) user.age = age;
    if (weight) user.weight = weight;
    if (bloodGroup) user.bloodGroup = bloodGroup;
    if (lastDonationDate) user.lastDonationDate = new Date(lastDonationDate);
    await user.save();

    res.json({ success: true, message: 'Eligibility data saved', result });
  } catch (error) {
    console.error('Eligibility save error:', error);
    res.status(500).json({ success: false, message: 'Server error saving eligibility' });
  }
});

// @route   POST /api/rewards/questionnaire
// @desc    Save health questionnaire answers linked to donation flow
// @access  Private
router.post('/questionnaire', protect, async (req, res) => {
  const { answers } = req.body;
  try {
    // Store answers in user medicalHistory field as serialized string
    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });

    user.medicalHistory = Array.isArray(answers) ? answers : [JSON.stringify(answers)];
    await user.save();

    res.json({ success: true, message: 'Questionnaire saved successfully' });
  } catch (error) {
    console.error('Questionnaire save error:', error);
    res.status(500).json({ success: false, message: 'Server error saving questionnaire' });
  }
});

module.exports = router;
