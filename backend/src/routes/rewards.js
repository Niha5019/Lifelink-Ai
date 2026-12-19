const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const User = require('../models/User');
const Facility = require('../models/Facility');
const Reward = require('../models/Reward');
const RewardConfig = require('../models/RewardConfig');
const PointsTransaction = require('../models/PointsTransaction');
const Donation = require('../models/Donation');
const Notification = require('../models/Notification');
const { protect, authorize } = require('../middleware/auth');
const {
  CONFIRMED_DONATION_STATUSES,
  evaluateDonorEligibility,
  autoSyncDonorEligibility,
  buildDonorAchievements,
  calculateNextEligibleDate,
  getCooldownDays
} = require('../utils/donorEligibility');
const {
  REWARD_CATALOG,
  getRewardConfig,
  computeRewardLevel,
  ensureUserReferralCode,
  mergeLevelBadge,
  emitRewardsUpdate,
  awardActivityPoints
} = require('../services/rewardsEngine');
const { findNearbyFacilities, calculateFacilityRoute, reverseGeocodeArea, isValidCoordPair } = require('../services/facilityLookupService');
const { DONOR_DB_ROLES, isDonorRole } = require('../utils/roles');

// @route   GET /api/rewards/leaderboard
// @desc    Get top donors by points
// @access  Private
router.get('/leaderboard', protect, async (req, res) => {
  try {
    const config = await getRewardConfig();
    const leaders = await User.find({ role: { $in: DONOR_DB_ROLES } })
      .select('name bloodGroup completedDonations livesHelped rewardsPoints rewardLevel badges')
      .sort({ rewardsPoints: -1 })
      .limit(10)
      .lean();

    const normalized = leaders.map((l) => ({
      ...l,
      rewardLevel: computeRewardLevel(l.rewardsPoints, config.levelThresholds).currentLevel
    }));

    res.json({ success: true, leaders: normalized });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Server error loading leaderboard' });
  }
});

// @route   GET /api/rewards/config
// @desc    Get admin-configurable Savior Points and level thresholds
// @access  Private
router.get('/config', protect, async (req, res) => {
  try {
    const config = await getRewardConfig();
    res.json({ success: true, config, catalog: REWARD_CATALOG });
  } catch (error) {
    console.error('Load reward config error:', error);
    res.status(500).json({ success: false, message: 'Server error loading reward configuration' });
  }
});

// @route   PUT /api/rewards/config
// @desc    Admin update of configurable Savior Point values & reward level thresholds
// @access  Private (Admin / Hospital / BloodBank)
router.put('/config', protect, authorize('Hospital', 'BloodBank', 'Admin'), async (req, res) => {
  try {
    const { pointValues = {}, levelThresholds = {} } = req.body || {};
    const current = await getRewardConfig();
    const nextPointValues = { ...current.pointValues };
    const allowedKeys = Object.keys(current.pointValues);

    for (const k of allowedKeys) {
      if (pointValues[k] !== undefined) {
        const val = Number(pointValues[k]);
        if (!Number.isFinite(val) || val < 0 || val > 10000) {
          return res.status(400).json({ success: false, message: `Invalid point value for ${k}` });
        }
        nextPointValues[k] = Math.round(val);
      }
    }

    const nextThresholds = { ...current.levelThresholds };
    if (levelThresholds.silverMin !== undefined) nextThresholds.silverMin = Math.max(1, Math.round(Number(levelThresholds.silverMin)));
    if (levelThresholds.goldMin !== undefined) nextThresholds.goldMin = Math.max(nextThresholds.silverMin + 1, Math.round(Number(levelThresholds.goldMin)));

    const saved = await RewardConfig.findOneAndUpdate(
      { key: 'default' },
      {
        $set: {
          pointValues: nextPointValues,
          levelThresholds: nextThresholds,
          updatedBy: req.user._id,
          updatedAt: new Date()
        }
      },
      { upsert: true, new: true }
    );

    res.json({ success: true, message: 'Reward point configuration updated', config: saved });
  } catch (error) {
    console.error('Update reward config error:', error);
    res.status(500).json({ success: false, message: 'Server error updating reward configuration' });
  }
});

// @route   GET /api/rewards/my
// @desc    Get user Savior Points, dynamic reward level, lives helped, transactions, certificates, and achievements
// @access  Private
router.get('/my', protect, async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select('-password');
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });

    const referralCode = await ensureUserReferralCode(user);
    const config = await getRewardConfig();
    const io = req.app.get('socketio');

    let eligibility = null;
    if (isDonorRole(user.role)) {
      eligibility = await autoSyncDonorEligibility(user, io);
    } else {
      eligibility = await evaluateDonorEligibility(user);
    }

    const claimed = await Reward.find({ user: req.user.id }).sort({ claimedAt: -1 });
    const transactions = await PointsTransaction.find({ user: req.user.id })
      .sort({ createdAt: -1 })
      .limit(25)
      .lean();

    const history = await Donation.find({ donor: req.user.id })
      .populate('hospital', 'name address phone')
      .populate('confirmedBy', 'name role')
      .populate('request', 'patientName urgency')
      .sort({ donationDate: -1 });

    const completedDocs = history.filter((d) => CONFIRMED_DONATION_STATUSES.includes(d.status));
    const levelProgress = computeRewardLevel(user.rewardsPoints, config.levelThresholds);

    const { badges: rawBadges, achievements } = buildDonorAchievements(user, completedDocs);
    const badges = mergeLevelBadge(rawBadges, levelProgress.currentLevel);

    if (user.rewardLevel !== levelProgress.currentLevel) {
      user.rewardLevel = levelProgress.currentLevel;
      user.badges = badges;
      await user.save();
    }

    const livesHelped = Math.max(
      Number(user.livesHelped || 0),
      completedDocs.reduce((sum, d) => sum + Math.max(1, Number(d.units || 1)), 0)
    );

    const certificates = completedDocs.map((d) => ({
      id: d._id,
      certificateId: d.certificateId || `LLAI-CERT-${d._id.toString().slice(-6).toUpperCase()}`,
      donorName: user.name,
      bloodGroup: d.bloodGroup,
      donationType: d.donationType || 'Whole Blood',
      units: d.units || 1,
      hospitalName: d.hospitalName || d.hospital?.name || 'Authorized Blood Centre',
      donationDate: d.donationDate || d.confirmedAt || d.createdAt,
      confirmedAt: d.confirmedAt || d.donationDate
    }));

    res.json({
      success: true,
      points: user.rewardsPoints || 0,
      rewardLevel: levelProgress.currentLevel,
      levelProgress,
      completedCount: user.completedDonations || completedDocs.length,
      livesHelped,
      referralCode,
      badges,
      achievements,
      transactions,
      certificates,
      rewardConfig: config,
      rewardCatalog: REWARD_CATALOG,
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
// @desc    Claim / Redeem points for reward vouchers (atomic backend-validated deduction)
// @access  Private
router.post('/claim', protect, async (req, res) => {
  const { rewardId, rewardTitle, pointsCost } = req.body || {};

  // Match catalog item when supplied; enforce strict positive finite integer cost
  const catalogItem = REWARD_CATALOG.find(
    (item) => (rewardId && item.id === rewardId) || (rewardTitle && item.title === String(rewardTitle).trim())
  );

  const resolvedTitle = catalogItem ? catalogItem.title : (typeof rewardTitle === 'string' ? rewardTitle.trim() : '');
  const resolvedCost = catalogItem ? catalogItem.pointsCost : Number(pointsCost);

  if (!resolvedTitle || !Number.isFinite(resolvedCost) || resolvedCost <= 0 || !Number.isInteger(resolvedCost)) {
    return res.status(400).json({
      success: false,
      message: 'Valid reward item and positive integer points cost are required'
    });
  }

  try {
    const updatedUser = await User.findOneAndUpdate(
      { _id: req.user.id, rewardsPoints: { $gte: resolvedCost } },
      { $inc: { rewardsPoints: -resolvedCost } },
      { new: true }
    );

    if (!updatedUser) {
      const exists = await User.exists({ _id: req.user.id });
      if (!exists) return res.status(404).json({ success: false, message: 'User not found' });
      return res.status(400).json({ success: false, message: 'Insufficient Savior Points balance' });
    }

    const config = await getRewardConfig();
    const levelInfo = computeRewardLevel(updatedUser.rewardsPoints, config.levelThresholds);
    updatedUser.rewardLevel = levelInfo.currentLevel;
    await updatedUser.save();

    const voucherCode = `LL-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

    const claim = await Reward.create({
      user: req.user.id,
      title: resolvedTitle,
      description: catalogItem ? catalogItem.description : `Redeemed voucher code for ${resolvedTitle}`,
      pointsCost: resolvedCost,
      code: voucherCode
    });

    const tx = await PointsTransaction.create({
      user: req.user.id,
      activityType: 'REWARD_CLAIM',
      points: -resolvedCost,
      balanceAfter: updatedUser.rewardsPoints,
      title: `Redeemed: ${resolvedTitle}`,
      description: `Voucher Code: ${voucherCode}`,
      referenceKey: `CLAIM:${claim._id}`,
      metadata: { claimId: claim._id, code: voucherCode }
    });

    const io = req.app.get('socketio');
    emitRewardsUpdate(io, updatedUser._id, {
      points: updatedUser.rewardsPoints,
      rewardLevel: levelInfo.currentLevel,
      levelProgress: levelInfo,
      livesHelped: updatedUser.livesHelped || 0,
      completedCount: updatedUser.completedDonations || 0,
      latestTransaction: tx
    });

    res.json({
      success: true,
      message: 'Points redeemed successfully!',
      claimCode: voucherCode,
      remainingPoints: updatedUser.rewardsPoints,
      rewardLevel: levelInfo.currentLevel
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

      const rewardCfg = await getRewardConfig();
      const apptPts = Number(rewardCfg.pointValues.VERIFIED_APPOINTMENT ?? 20);
      const donPts = Number(rewardCfg.pointValues.VERIFIED_DONATION ?? 100);

      appointment.status = 'Completed';
      appointment.donationType = cleanType;
      appointment.certificateIssued = true;
      appointment.certificateId = certId;
      appointment.confirmedBy = isHospital ? req.user.id : appointment.hospital || null;
      appointment.confirmedAt = completionDate;
      appointment.nextEligibleDate = nextElig;
      appointment.pointsAwarded = donPts + apptPts;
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

      donor.completedDonations = (donor.completedDonations || 0) + 1;
      donor.lastDonationDate = completionDate;
      donor.nextEligibleDate = nextElig;
      donor.isAvailable = false;
      donor.autoPausedUntilEligible = true;
      donor.eligibilityNotifiedForDate = null;

      const completedDocs = await Donation.find({ donor: donor._id, status: { $in: CONFIRMED_DONATION_STATUSES } }).lean();
      const { badges } = buildDonorAchievements(donor, completedDocs);
      donor.badges = badges;
      await donor.save();

      const io = req.app.get('socketio');
      // Only award points AFTER verified appointment completion (never for uncompleted appointments)
      await awardActivityPoints({
        userId: donor._id,
        activityType: 'VERIFIED_APPOINTMENT',
        referenceKey: `APPT:${appointment._id}`,
        title: 'Attended Verified Donation Appointment',
        description: `Verified visit at ${appointment.hospitalName || 'Blood Centre'}`,
        verifiedBy: isHospital ? req.user._id : null,
        metadata: { appointmentId: appointment._id },
        io,
        sendNotification: false
      });
      await awardActivityPoints({
        userId: donor._id,
        activityType: 'VERIFIED_DONATION',
        referenceKey: `DONATION:${appointment._id}`,
        title: 'Completed Verified Blood Donation',
        description: `${cleanType} donation (${appointment.bloodGroup})`,
        livesHelpedIncrement: Math.max(1, Number(appointment.units || 1)),
        verifiedBy: isHospital ? req.user._id : null,
        metadata: { donationId: appointment._id, certificateId: certId },
        io,
        sendNotification: false
      });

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

    const [result, userReadableAddress] = await Promise.all([
      findNearbyFacilities({
        lat,
        lon,
        radiusKm,
        searchQuery,
        facilityType,
        bloodGroup,
        forceRefresh
      }),
      reverseGeocodeArea(lat, lon)
    ]);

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
