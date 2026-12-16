const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const Request = require('../models/Request');
const User = require('../models/User');
const Donation = require('../models/Donation');
const Notification = require('../models/Notification');
const { protect, authorize } = require('../middleware/auth');
const { checkBloodCompatibility } = require('../ai/trainMatcher');
const {
  evaluateDonorEligibility,
  autoSyncDonorEligibility,
  calculateEmergencyPriorityScore,
  calculateNextEligibleDate
} = require('../utils/donorEligibility');
const {
  DEFAULT_MATCHING_RADIUS_KM,
  isValidGeoPoint,
  calculateDistanceKm,
  scoreDonorRequestMatch,
  findMatchedDonorsForRequest
} = require('../utils/donorMatcher');
const { finalizeDonorDonation } = require('./donations');
const { DONOR_DB_ROLES, REQUESTER_DB_ROLES, isDonorRole, isRequesterRole } = require('../utils/roles');

const VALID_BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const inFlightRequestSubmissions = new Map();

function extractSubmissionId(req) {
  const raw = req.body?.submissionId ?? req.headers['idempotency-key'];
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 128) return null;
  return trimmed;
}

function escapeRegex(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function calculateDistance(lat1, lon1, lat2, lon2) {
  return calculateDistanceKm(lat1, lon1, lat2, lon2);
}

async function resolveHospitalCoordsFromQuery(hospitalName, biasLon = null, biasLat = null) {
  if (typeof hospitalName !== 'string') return null;
  const cleaned = hospitalName
    .replace(/,\s*Emergency Unit$/i, '')
    .replace(/^(Emergency Hospital|Detected GPS Location|Hospital)$/i, '')
    .trim();
  if (cleaned.length < 3 || /^Test\b/i.test(cleaned)) return null;

  try {
    const hasBias = Number.isFinite(Number(biasLon)) && Number.isFinite(Number(biasLat)) && (Number(biasLon) !== 0 || Number(biasLat) !== 0);
    const viewbox = hasBias
      ? `&viewbox=${Number(biasLon) - 0.5},${Number(biasLat) + 0.5},${Number(biasLon) + 0.5},${Number(biasLat) - 0.5}&bounded=0`
      : '';
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(cleaned)}${viewbox}`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'LifeLinkAI/1.0', Accept: 'application/json' },
      signal: AbortSignal.timeout(3000)
    });
    if (!res.ok) return null;
    const list = await res.json();
    if (!Array.isArray(list) || list.length === 0) return null;
    const lon = Number(list[0].lon);
    const lat = Number(list[0].lat);
    if (!isValidGeoPoint([lon, lat])) return null;
    return [lon, lat];
  } catch (_) {
    return null;
  }
}

// @route   POST /api/requests/create
// @desc    Create a blood request and find AI-ranked compatible donors
// @access  Private
router.post('/create', protect, async (req, res) => {
  const { patientName, bloodGroup, unitsRequired, hospitalName, hospitalAddress, coordinates, hospitalCoordinates, requesterLocation, locationSource, contactPhone, urgency, donationType, requiredDate, requiredTime, additionalDetails, readableAddress, isSOS, sosTtlMinutes } = req.body;

  const cleanPatient = typeof patientName === 'string' ? patientName.trim() : '';
  const cleanHospitalCheck = (hospitalName || readableAddress || hospitalAddress || '').trim();
  const unitsNum = Number(unitsRequired);
  if (!cleanPatient || !VALID_BLOOD_GROUPS.includes(bloodGroup) || !Number.isFinite(unitsNum) || unitsNum < 1 || unitsNum > 20 || !cleanHospitalCheck || !isValidGeoPoint(coordinates)) {
    return res.status(400).json({
      success: false,
      message: 'Please provide patient name, valid blood group, units (1-20), hospital name/address, and valid GPS coordinates ([longitude, latitude]).'
    });
  }

  const submissionId = extractSubmissionId(req);
  const flightKey = submissionId ? `${req.user.id}:${submissionId}` : null;

  try {
    // Wait briefly if an identical concurrent submission is currently in flight
    if (flightKey && inFlightRequestSubmissions.has(flightKey)) {
      const existingResult = await inFlightRequestSubmissions.get(flightKey);
      return res.status(200).json({
        success: true,
        duplicatePrevented: true,
        message: 'Duplicate submission prevented: returning existing blood request.',
        ...existingResult
      });
    }

    if (submissionId) {
      const existingBySubId = await Request.findOne({ requester: req.user.id, submissionId });
      if (existingBySubId) {
        return res.status(200).json({
          success: true,
          duplicatePrevented: true,
          message: 'Duplicate submission prevented: returning existing blood request.',
          request: existingBySubId,
          matchedDonors: [],
          notificationsSent: 0
        });
      }
    }

    const cleanHospital = cleanHospitalCheck;
    const cleanPatient = typeof patientName === 'string' ? patientName.trim() : '';
    const cleanHospitalAddress = (hospitalAddress || readableAddress || '').trim();
    const reqCoords = isValidGeoPoint(requesterLocation?.coordinates)
      ? requesterLocation.coordinates.map(Number)
      : (isValidGeoPoint(req.user.location?.coordinates)
          ? req.user.location.coordinates.map(Number)
          : (isValidGeoPoint(coordinates) ? coordinates.map(Number) : null));
    const validLocSource = ['GPS', 'Manual Map', 'Default'].includes(requesterLocation?.source || locationSource)
      ? (requesterLocation?.source || locationSource)
      : (isValidGeoPoint(requesterLocation?.coordinates) || isValidGeoPoint(req.user.location?.coordinates) ? 'GPS' : 'Default');

    const isSosFlag = Boolean(isSOS);
    const validUrgency = isSosFlag
      ? (['Critical', 'High'].includes(urgency) ? urgency : 'Critical')
      : (['Critical', 'High', 'Normal'].includes(urgency) ? urgency : 'Normal');
    const validType = ['Whole Blood', 'Platelets', 'Plasma', 'Double Red Cells'].includes(donationType) ? donationType : 'Whole Blood';
    const sosActivatedAt = isSosFlag ? new Date() : null;
    const ttlMins = isSosFlag
      ? Math.max(5, Math.min(1440, Number(sosTtlMinutes) || 360))
      : null;
    const sosExpiresAt = isSosFlag ? new Date(Date.now() + ttlMins * 60 * 1000) : null;

    if (isSosFlag) {
      const existingActiveSos = await Request.findOne({
        requester: req.user.id,
        isSOS: true,
        bloodGroup,
        hospitalName: cleanHospital,
        status: { $in: ['Pending', 'Accepted', 'Collected'] },
        $or: [{ sosExpiresAt: null }, { sosExpiresAt: { $gt: new Date() } }]
      });
      if (existingActiveSos) {
        return res.status(200).json({
          success: true,
          duplicatePrevented: true,
          message: 'An active Emergency SOS request for this blood group and hospital is already active.',
          request: existingActiveSos,
          matchedDonors: [],
          notificationsSent: 0
        });
      }
    }

    // Rapid double-click fallback when no client submissionId is supplied (10-second burst window;
    // genuine repeat requests with same blood group/hospital are allowed cleanly)
    if (!submissionId) {
      const burstWindow = new Date(Date.now() - 10 * 1000);
      const recentBurst = await Request.findOne({
        requester: req.user.id,
        bloodGroup,
        unitsRequired: unitsNum,
        urgency: validUrgency,
        hospitalName: cleanHospital,
        createdAt: { $gte: burstWindow }
      });
      if (recentBurst) {
        return res.status(200).json({
          success: true,
          duplicatePrevented: true,
          message: 'Duplicate rapid submission prevented: returning your recently submitted request.',
          request: recentBurst,
          matchedDonors: [],
          notificationsSent: 0
        });
      }
    }

    const createAndNotifyPromise = (async () => {
      let finalHospCoords = isValidGeoPoint(hospitalCoordinates)
        ? hospitalCoordinates.map(Number)
        : coordinates.map(Number);

      if (!isValidGeoPoint(hospitalCoordinates)) {
        const sameAsRequester = isValidGeoPoint(reqCoords) &&
          Math.abs(Number(finalHospCoords[0]) - Number(reqCoords[0])) < 0.0005 &&
          Math.abs(Number(finalHospCoords[1]) - Number(reqCoords[1])) < 0.0005;
        if (sameAsRequester && req.body.resolveHospitalCoords !== false) {
          const geocodedHosp = await resolveHospitalCoordsFromQuery(cleanHospitalAddress || cleanHospital, reqCoords?.[0], reqCoords?.[1]);
          if (geocodedHosp) {
            finalHospCoords = geocodedHosp;
          }
        }
      }

      const request = new Request({
        patientName: cleanPatient,
        requester: req.user.id,
        bloodGroup,
        unitsRequired: unitsNum,
        hospitalName: cleanHospital,
        hospitalAddress: cleanHospitalAddress,
        hospitalLocation: {
          type: 'Point',
          coordinates: finalHospCoords // [longitude, latitude]
        },
        requesterLocation: {
          type: 'Point',
          coordinates: reqCoords,
          source: validLocSource
        },
        requesterLocationConsent: Boolean(req.body.requesterLocationConsent),
        requesterLocationUpdatedAt: req.body.requesterLocationConsent ? new Date() : null,
        contactPhone: contactPhone || req.user.phone || '+91 98765 43210',
        urgency: validUrgency,
        donationType: validType,
        aiPriorityScore: calculateEmergencyPriorityScore({ urgency: validUrgency, bloodGroup, unitsRequired: unitsNum }),
        requiredDate,
        requiredTime,
        additionalDetails,
        submissionId,
        isSOS: isSosFlag,
        sosActivatedAt,
        sosExpiresAt,
        readableAddress: cleanHospitalAddress || readableAddress || hospitalName || 'Detected GPS Location'
      });

      await request.save();

      const io = req.app.get('socketio');
      const requestedRadius = req.body.maxDistanceKm !== undefined ? Number(req.body.maxDistanceKm) : DEFAULT_MATCHING_RADIUS_KM;
      const matchResult = await findMatchedDonorsForRequest({
        bloodGroup,
        urgency: validUrgency,
        coordinates: finalHospCoords,
        maxDistanceKm: requestedRadius,
        excludeUserId: req.user.id,
        io,
        notifyRequestDoc: request
      });
      const matches = matchResult.matchedDonors;

      // Save persistent confirmation notification for requester
      const reqConfirmNotif = await Notification.create({
        recipient: req.user.id,
        sender: req.user.id,
        request: request._id,
        type: 'GENERAL',
        title: 'Blood Request Submitted',
        message: `Your ${validUrgency} blood request (${bloodGroup}, ${unitsNum} unit(s)) at ${cleanHospital} was submitted successfully. ${matches.length} compatible donor(s) matched.`
      });

      // Emit sanitized SOS notification via Socket.IO strictly to requester & matched compatible donors
      if (io) {
        io.to(`user:${req.user.id.toString()}`).emit('new_notification', {
          recipientId: req.user.id,
          notification: reqConfirmNotif,
          request
        });
        io.to(`user:${req.user.id.toString()}`).emit('new_request', {
          request,
          recommendedDonorsCount: matches.length,
          urgency: validUrgency,
          radiusKm: matchResult.radiusKm
        });
        const publicSocketRequest = request.toObject();
        publicSocketRequest.contactPhone = 'Shared upon acceptance';
        delete publicSocketRequest.requesterLocation;
        for (const match of matches) {
          const donorId = match?.donor?._id?.toString();
          if (donorId && donorId !== req.user.id.toString()) {
            io.to(`user:${donorId}`).emit('new_request', {
              request: publicSocketRequest,
              recommendedDonorsCount: matches.length,
              urgency: validUrgency,
              radiusKm: matchResult.radiusKm
            });
          }
        }
        if (isSosFlag) {
          io.emit('new_sos_request', {
            requestId: request._id.toString(),
            bloodGroup: request.bloodGroup,
            urgency: validUrgency,
            isSOS: true
          });
        }
      }

      return {
        request,
        matchedDonors: matches,
        radiusKm: matchResult.radiusKm,
        notificationsSent: matchResult.notificationsSent,
        aiModelReady: matchResult.aiModelReady,
        emptyMessage: matches.length === 0 ? `No compatible donors found within ${matchResult.radiusKm} KM.` : null
      };
    })();

    if (flightKey) {
      inFlightRequestSubmissions.set(flightKey, createAndNotifyPromise);
    }

    const resultPayload = await createAndNotifyPromise;
    res.status(201).json({
      success: true,
      duplicatePrevented: false,
      ...resultPayload
    });
  } catch (error) {
    if (error?.code === 11000 && submissionId) {
      const existingBySubId = await Request.findOne({ requester: req.user.id, submissionId });
      if (existingBySubId) {
        return res.status(200).json({
          success: true,
          duplicatePrevented: true,
          message: 'Duplicate submission prevented: returning existing blood request.',
          request: existingBySubId,
          matchedDonors: [],
          notificationsSent: 0
        });
      }
    }
    console.error('Create request error:', error.message);
    res.status(500).json({ success: false, message: 'Server error creating request' });
  } finally {
    if (flightKey) {
      inFlightRequestSubmissions.delete(flightKey);
    }
  }
});

// @route   GET /api/requests/stats
// @desc    Get real MongoDB counts for dashboard statistics
// @access  Public
router.get('/stats', async (req, res) => {
  try {
    const totalDonors = await User.countDocuments({ role: { $in: DONOR_DB_ROLES } });
    const totalPatients = await User.countDocuments({ role: { $in: REQUESTER_DB_ROLES } });
    const totalRequests = await Request.countDocuments();
    const activeRequests = await Request.countDocuments({ status: { $in: ['Pending', 'Accepted'] } });
    const completedRequests = await Request.countDocuments({ status: { $in: ['Patient Confirmed', 'Completed'] } });
    const totalHospitals = await User.countDocuments({ role: { $in: ['Hospital', 'BloodBank'] } });

    res.json({
      success: true,
      stats: {
        totalDonors,
        totalPatients,
        totalRequests,
        activeRequests,
        completedRequests,
        totalHospitals
      }
    });
  } catch (error) {
    console.error('Fetch stats error:', error);
    res.status(500).json({ success: false, message: 'Server error loading stats' });
  }
});

// @route   POST /api/requests/send-to-donor
// @desc    Patient creates real blood request for a specific donor
// @access  Private (Patient/User or Donor needing blood)
router.post('/send-to-donor', protect, async (req, res) => {
  const {
    donorId,
    patientName,
    bloodGroup,
    unitsRequired,
    units,
    hospitalName,
    hospital,
    coordinates,
    latitude,
    longitude,
    contactPhone,
    urgency,
    additionalDetails,
    notes
  } = req.body;

  if (!donorId || !bloodGroup || !VALID_BLOOD_GROUPS.includes(bloodGroup)) {
    return res.status(400).json({ success: false, message: 'Valid Donor ID and blood group are required' });
  }

  if (!mongoose.Types.ObjectId.isValid(donorId)) {
    return res.status(400).json({ success: false, message: 'Invalid Donor ID format' });
  }

  if (donorId.toString() === req.user.id.toString()) {
    return res.status(400).json({ success: false, message: 'You cannot send a blood request to yourself' });
  }

  const submissionId = extractSubmissionId(req);

  try {
    if (submissionId) {
      const existingBySubId = await Request.findOne({ requester: req.user.id, submissionId });
      if (existingBySubId) {
        return res.status(200).json({
          success: true,
          duplicatePrevented: true,
          message: 'Duplicate submission prevented: returning existing blood request.',
          request: existingBySubId
        });
      }
    }

    const donorUser = await User.findById(donorId);
    if (!donorUser) {
      return res.status(404).json({ success: false, message: 'Target donor not found' });
    }
    if (!isDonorRole(donorUser.role)) {
      return res.status(400).json({ success: false, message: 'Target recipient is not a registered Donor account.' });
    }

    const cleanPatient = (patientName || req.user.name || 'Patient').trim();
    const resolvedUnitsRaw = Number(unitsRequired ?? units ?? 1);
    const resolvedUnits = Number.isFinite(resolvedUnitsRaw) && resolvedUnitsRaw >= 1 && resolvedUnitsRaw <= 20 ? resolvedUnitsRaw : 1;
    const resolvedHospital = (hospitalName || hospital || 'Apollo Hospital').trim();
    const resolvedNotes = (additionalDetails || notes || 'Urgent requirement for blood.').trim();
    let resolvedCoords = Array.isArray(coordinates) && coordinates.length === 2
      ? [Number(coordinates[0]), Number(coordinates[1])]
      : (latitude !== undefined && longitude !== undefined
        ? [Number(longitude), Number(latitude)]
        : (isValidGeoPoint(req.user.location?.coordinates) ? req.user.location.coordinates : [78.4983, 17.4399]));
    if (!isValidGeoPoint(resolvedCoords)) {
      resolvedCoords = isValidGeoPoint(req.user.location?.coordinates) ? req.user.location.coordinates : [78.4983, 17.4399];
    }

    // Prevent accidental rapid duplicate burst to same target donor within 10s when no submissionId supplied
    if (!submissionId) {
      const duplicateBurst = await Request.findOne({
        requester: req.user.id,
        targetDonor: donorId,
        bloodGroup,
        status: { $in: ['Pending', 'Accepted', 'Collected'] },
        createdAt: { $gte: new Date(Date.now() - 10 * 1000) }
      });
      if (duplicateBurst) {
        return res.status(200).json({
          success: true,
          duplicatePrevented: true,
          message: `Duplicate rapid request prevented: existing request to ${donorUser.name} returned.`,
          request: duplicateBurst
        });
      }
    }

    const reqCoords = isValidGeoPoint(req.body.requesterLocation?.coordinates)
      ? req.body.requesterLocation.coordinates.map(Number)
      : (isValidGeoPoint(req.user.location?.coordinates) ? req.user.location.coordinates.map(Number) : resolvedCoords);

    let finalHospCoords = isValidGeoPoint(req.body.hospitalCoordinates)
      ? req.body.hospitalCoordinates.map(Number)
      : resolvedCoords;
    if (!isValidGeoPoint(req.body.hospitalCoordinates)) {
      const sameAsRequester = isValidGeoPoint(reqCoords) &&
        Math.abs(Number(finalHospCoords[0]) - Number(reqCoords[0])) < 0.0005 &&
        Math.abs(Number(finalHospCoords[1]) - Number(reqCoords[1])) < 0.0005;
      if (sameAsRequester && req.body.resolveHospitalCoords !== false) {
        const geocodedHosp = await resolveHospitalCoordsFromQuery(resolvedHospital, reqCoords?.[0], reqCoords?.[1]);
        if (geocodedHosp) {
          finalHospCoords = geocodedHosp;
        }
      }
    }

    const validUrgency = ['Critical', 'High', 'Normal'].includes(urgency) ? urgency : 'Normal';

    const request = new Request({
      patientName: cleanPatient,
      requester: req.user.id,
      targetDonor: donorId,
      bloodGroup,
      unitsRequired: resolvedUnits,
      hospitalName: resolvedHospital,
      hospitalLocation: {
        type: 'Point',
        coordinates: finalHospCoords
      },
      requesterLocation: {
        type: 'Point',
        coordinates: reqCoords,
        source: isValidGeoPoint(req.body.requesterLocation?.coordinates) || isValidGeoPoint(req.user.location?.coordinates) ? 'GPS' : 'Default'
      },
      requesterLocationConsent: Boolean(req.body.requesterLocationConsent),
      requesterLocationUpdatedAt: req.body.requesterLocationConsent ? new Date() : null,
      contactPhone: contactPhone || req.user.phone || '+91 98765 43210',
      urgency: validUrgency,
      aiPriorityScore: calculateEmergencyPriorityScore({ urgency: validUrgency, bloodGroup, unitsRequired: resolvedUnits }),
      additionalDetails: resolvedNotes,
      submissionId,
      status: 'Pending'
    });

    await request.save();
    await request.populate('requester', 'name bloodGroup');
    await request.populate('targetDonor', 'name bloodGroup address');

    // Create real Notification document in MongoDB for selected Donor (prevent duplicates)
    let notification = await Notification.findOne({
      recipient: donorId,
      sender: req.user.id,
      request: request._id,
      type: 'BLOOD_REQUEST'
    });

    if (!notification) {
      notification = new Notification({
        recipient: donorId,
        sender: req.user.id,
        request: request._id,
        type: 'BLOOD_REQUEST',
        title: 'Urgent Blood Request Received',
        message: `${req.user.name || request.patientName} requested ${request.unitsRequired} units of ${request.bloodGroup} blood at ${request.hospitalName}.`
      });
      await notification.save();
    }

    const reqSubmittedNotif = await Notification.create({
      recipient: req.user.id,
      sender: req.user.id,
      request: request._id,
      type: 'GENERAL',
      title: 'Blood Request Submitted',
      message: `Your blood request (${request.bloodGroup}, ${request.unitsRequired} unit(s)) was sent to ${donorUser.name} for ${request.hospitalName}.`
    });

    // Deliver Socket notification privately to targeted Donor room (with canonical request object)
    const io = req.app.get('socketio');
    if (io) {
      io.to(`user:${req.user.id.toString()}`).emit('new_notification', {
        recipientId: req.user.id,
        notification: reqSubmittedNotif,
        request
      });
      const publicSocketRequest = request.toObject();
      publicSocketRequest.contactPhone = 'Shared upon acceptance';
      delete publicSocketRequest.requesterLocation;
      io.to(`user:${donorId.toString()}`).emit('new_request', {
        request: publicSocketRequest,
        requestId: request._id,
        targetDonorId: donorId,
        donorName: donorUser ? donorUser.name : 'Donor',
        patientName: request.patientName,
        bloodGroup: request.bloodGroup,
        unitsRequired: request.unitsRequired,
        hospitalName: request.hospitalName,
        urgency: request.urgency,
        additionalDetails: request.additionalDetails,
        requesterId: req.user.id
      });
      io.to(`user:${donorId.toString()}`).emit('new_notification', {
        recipientId: donorId,
        notification,
        request: publicSocketRequest
      });
    }

    res.status(201).json({
      success: true,
      duplicatePrevented: false,
      message: `Blood request sent to ${donorUser ? donorUser.name : 'donor'}`,
      request,
      notification
    });
  } catch (error) {
    if (error?.code === 11000 && submissionId) {
      const existingBySubId = await Request.findOne({ requester: req.user.id, submissionId });
      if (existingBySubId) {
        return res.status(200).json({
          success: true,
          duplicatePrevented: true,
          message: 'Duplicate submission prevented: returning existing blood request.',
          request: existingBySubId
        });
      }
    }
    console.error('Send to donor error:', error.message);
    res.status(500).json({ success: false, message: 'Server error sending request to donor' });
  }
});

// Shared atomic First-Accepted One-Donor-to-One-Recipient reservation helper
async function acceptRequestAtomically(req, res, requestDoc) {
  const io = req.app.get('socketio');

  if (!req.user || !isDonorRole(req.user.role)) {
    return res.status(403).json({
      success: false,
      message: 'Only registered donors can accept blood requests.'
    });
  }

  // Validate blood compatibility on backend for open broadcast requests
  if (!requestDoc.targetDonor && req.user.bloodGroup && !checkBloodCompatibility(req.user.bloodGroup, requestDoc.bloodGroup)) {
    return res.status(400).json({
      success: false,
      message: `Your blood group (${req.user.bloodGroup}) is not compatible with ${requestDoc.bloodGroup}.`
    });
  }

  // 1. Sync completed cooldowns and verify cooldown / eligibility before availability prompt
  await autoSyncDonorEligibility(req.user, io);
  const eligibility = await evaluateDonorEligibility(req.user);
  if (!eligibility.isCooldownComplete) {
    return res.status(400).json({
      success: false,
      message: eligibility.cooldownMessage || eligibility.reasons[0] || 'Donation cooldown period is still active.',
      eligibility
    });
  }

  if (!req.user.isAvailable) {
    return res.status(400).json({
      success: false,
      message: 'Set your donor availability to Available before accepting a blood request.'
    });
  }

  if (!eligibility.isEligible) {
    return res.status(eligibility.hasActiveCommitment ? 409 : 400).json({
      success: false,
      message: eligibility.hasActiveCommitment
        ? 'Already Committed: You already have an active blood donation commitment.'
        : (eligibility.reasons[0] || 'You are not eligible to accept a donation request right now.'),
      eligibility
    });
  }

  const recipientId = requestDoc.requester?._id || requestDoc.requester;

  // 2. Atomic MongoDB reservation lock on the Donor (prevents concurrent double-acceptance)
  const lockedDonor = await User.findOneAndUpdate(
    {
      _id: req.user.id,
      role: { $in: DONOR_DB_ROLES },
      isAvailable: true,
      $or: [{ activeRequest: null }, { activeRequest: { $exists: false } }]
    },
    {
      $set: {
        activeRequest: requestDoc._id,
        reservedForRecipient: recipientId,
        isAvailable: false,
        commitmentStatus: 'Committed',
        responseRate: Math.min(1.0, ((req.user.responseRate || 0.85) * 0.8) + 0.2)
      }
    },
    { new: true }
  );

  if (!lockedDonor) {
    return res.status(409).json({
      success: false,
      message: 'Already Committed: Donor is already reserved for another active request or unavailable.'
    });
  }

  // 3. Atomic MongoDB lock on the Request (prevents two donors accepting the same broadcast request)
  const lockedRequest = await Request.findOneAndUpdate(
    {
      _id: requestDoc._id,
      status: 'Pending',
      $or: [{ acceptedDonor: null }, { acceptedDonor: { $exists: false } }]
    },
    {
      $set: {
        status: 'Accepted',
        acceptedDonor: req.user.id,
        acceptedAt: new Date(),
        recipient: recipientId,
        acceptedDonors: [{ donor: req.user.id, acceptedAt: new Date(), status: 'Accepted' }]
      }
    },
    { new: true }
  )
    .populate('requester', 'name email phone')
    .populate('recipient', 'name email phone')
    .populate('acceptedDonor', 'name bloodGroup phone email');

  if (!lockedRequest) {
    // Roll back donor reservation lock cleanly
    await User.findOneAndUpdate(
      { _id: req.user.id, activeRequest: requestDoc._id },
      {
        $set: {
          activeRequest: null,
          reservedForRecipient: null,
          isAvailable: true,
          commitmentStatus: 'Available'
        }
      }
    );
    return res.status(409).json({
      success: false,
      message: 'This request has already been assigned to another donor.'
    });
  }

  // 4. Create notifications for BOTH recipient and donor (prevent duplicates)
  let acceptNotification = await Notification.findOne({
    recipient: recipientId,
    sender: req.user.id,
    request: lockedRequest._id,
    type: 'REQUEST_ACCEPTED'
  });

  if (!acceptNotification) {
    acceptNotification = new Notification({
      recipient: recipientId,
      sender: req.user.id,
      request: lockedRequest._id,
      type: 'REQUEST_ACCEPTED',
      title: 'Donor Accepted Your Blood Request',
      message: `${req.user.name} (${req.user.bloodGroup || lockedRequest.bloodGroup}) has accepted your blood request for ${lockedRequest.bloodGroup} blood at ${lockedRequest.hospitalName}. Contact: ${req.user.phone || 'Available in App'}`
    });
    await acceptNotification.save();
  }

  let donorConfirmNotif = await Notification.findOne({
    recipient: req.user.id,
    request: lockedRequest._id,
    type: 'REQUEST_ACCEPTED'
  });

  if (!donorConfirmNotif) {
    donorConfirmNotif = new Notification({
      recipient: req.user.id,
      sender: recipientId,
      request: lockedRequest._id,
      type: 'REQUEST_ACCEPTED',
      title: 'Your Active Donation Request Reserved',
      message: `You are now reserved for ${lockedRequest.patientName} (${lockedRequest.bloodGroup}) at ${lockedRequest.hospitalName}. Other requests are locked until completion or cancellation.`
    });
    await donorConfirmNotif.save();
  }

  // 5. Notify other matched donors who received BLOOD_REQUEST alerts that this request is now assigned
  const otherDonorAlerts = await Notification.find({
    request: lockedRequest._id,
    type: 'BLOOD_REQUEST',
    recipient: { $ne: req.user.id }
  }).select('recipient').lean();
  const notifiedOtherDonorIds = new Set();
  for (const alertDoc of otherDonorAlerts) {
    const otherId = alertDoc.recipient ? alertDoc.recipient.toString() : null;
    if (!otherId || otherId === recipientId?.toString() || notifiedOtherDonorIds.has(otherId)) continue;
    notifiedOtherDonorIds.add(otherId);
    const assignedAlert = await Notification.create({
      recipient: otherId,
      sender: req.user.id,
      request: lockedRequest._id,
      type: 'GENERAL',
      title: 'Blood Request Assigned to Another Donor',
      message: `The ${lockedRequest.bloodGroup} blood request at ${lockedRequest.hospitalName} has been assigned to another donor.`
    });
    if (io) {
      io.to(`user:${otherId}`).emit('new_notification', {
        recipientId: otherId,
        notification: assignedAlert,
        requestId: lockedRequest._id
      });
    }
  }

  if (io) {
    io.to(`user:${recipientId}`).emit('new_notification', {
      recipientId,
      notification: acceptNotification,
      request: lockedRequest
    });
    io.to(`user:${req.user.id}`).emit('new_notification', {
      recipientId: req.user.id,
      notification: donorConfirmNotif,
      request: lockedRequest
    });
    io.to(`user:${recipientId}`).emit('donor_accepted_notification', {
      requestId: lockedRequest._id,
      patientId: recipientId,
      donorId: req.user.id,
      donorName: req.user.name,
      donorBloodGroup: req.user.bloodGroup,
      donorPhone: req.user.phone,
      hospitalName: lockedRequest.hospitalName,
      status: 'Accepted'
    });
    io.emit('donor_availability_updated', {
      userId: req.user.id,
      name: req.user.name,
      isAvailable: false,
      commitmentStatus: 'Committed',
      activeRequest: lockedRequest._id
    });
    io.to(lockedRequest._id.toString()).emit(`request_status_${lockedRequest._id}`, {
      status: 'Accepted',
      donorName: req.user.name
    });
    io.emit('request_status_update', {
      requestId: lockedRequest._id,
      status: 'Accepted',
      acceptedDonorId: req.user.id,
      acceptedDonorName: req.user.name
    });
  }

  return res.json({
    success: true,
    message: 'Blood request accepted successfully.',
    request: lockedRequest,
    notification: acceptNotification,
    donor: {
      id: lockedDonor._id,
      isAvailable: lockedDonor.isAvailable,
      activeRequest: lockedDonor.activeRequest,
      reservedForRecipient: lockedDonor.reservedForRecipient,
      commitmentStatus: lockedDonor.commitmentStatus
    }
  });
}

// @route   POST /api/requests/:id/donor-respond
// @desc    Donor ACCEPTS or REJECTS a targeted blood request
// @access  Private (Donor only)
router.post('/:id/donor-respond', protect, async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return res.status(400).json({ success: false, message: 'Invalid blood request ID' });
  }
  const { action } = req.body; // 'accept' or 'reject'

  if (!['accept', 'reject'].includes(action)) {
    return res.status(400).json({ success: false, message: 'Action must be accept or reject' });
  }

  try {
    const request = await Request.findById(req.params.id).populate('requester', 'name email phone');
    if (!request) {
      return res.status(404).json({ success: false, message: 'Request not found' });
    }

    // Role check: Only registered Donors can respond
    if (!req.user || !isDonorRole(req.user.role)) {
      return res.status(403).json({ success: false, message: 'Only registered donors can accept or reject blood requests.' });
    }

    // Requester check: Requesters cannot respond to their own blood requests
    const requesterId = request.requester ? (request.requester._id || request.requester).toString() : null;
    if (requesterId && requesterId === req.user.id.toString()) {
      return res.status(403).json({ success: false, message: 'Requesters cannot respond to their own blood requests.' });
    }

    // Authorization check: Targeted requests can only be responded to by targetDonor;
    // Broadcast requests (!targetDonorId) can be accepted atomically or rejected by this donor.
    const targetDonorId = request.targetDonor ? (request.targetDonor._id || request.targetDonor).toString() : null;
    if (targetDonorId && targetDonorId !== req.user.id.toString()) {
      return res.status(403).json({ success: false, message: 'Only the selected target donor can respond to this request.' });
    }
    if (!targetDonorId && action === 'accept') {
      return res.status(403).json({ success: false, message: 'Only the selected target donor can respond to this request.' });
    }

    // Status check: Only pending requests can be accepted or rejected
    if (request.status !== 'Pending') {
      const msg = request.acceptedDonor && request.acceptedDonor.toString() !== req.user.id.toString()
        ? 'This request has already been assigned to another donor.'
        : `This request is already ${request.status.toLowerCase()}.`;
      return res.status(request.acceptedDonor ? 409 : 400).json({ success: false, message: msg });
    }

    const io = req.app.get('socketio');

    if (action === 'accept') {
      return await acceptRequestAtomically(req, res, request);
    } else if (!targetDonorId) {
      // Broadcast request rejected by this donor: persist rejection record in MongoDB without closing for others
      if (!request.rejectedDonors) request.rejectedDonors = [];
      if (!request.rejectionHistory) request.rejectionHistory = [];
      if (!request.rejectedDonors.some((d) => d.toString() === req.user.id.toString())) {
        request.rejectedDonors.push(req.user.id);
        request.rejectionHistory.push({ donor: req.user.id, rejectedAt: new Date() });
        await request.save();
      }
      return res.json({
        success: true,
        message: 'Blood request rejected.',
        request
      });
    } else {
      request.status = 'Rejected';
      if (!request.rejectedDonors) request.rejectedDonors = [];
      if (!request.rejectionHistory) request.rejectionHistory = [];
      if (!request.rejectedDonors.some((d) => d.toString() === req.user.id.toString())) {
        request.rejectedDonors.push(req.user.id);
        request.rejectionHistory.push({ donor: req.user.id, rejectedAt: new Date() });
      }
      await request.save();

      // Create notification for requester (prevent duplicates)
      const recipientId = request.requester?._id || request.requester;
      let rejectNotification = await Notification.findOne({
        recipient: recipientId,
        sender: req.user.id,
        request: request._id,
        type: 'REQUEST_REJECTED'
      });

      if (!rejectNotification) {
        rejectNotification = new Notification({
          recipient: recipientId,
          sender: req.user.id,
          request: request._id,
          type: 'REQUEST_REJECTED',
          title: 'Blood Request Rejected',
          message: `${req.user.name} was unable to accept your blood request for ${request.bloodGroup} blood.`
        });
        await rejectNotification.save();
      }

      if (io && recipientId) {
        io.to(`user:${recipientId.toString()}`).emit('new_notification', {
          recipientId,
          notification: rejectNotification,
          request
        });
        io.to(`user:${recipientId.toString()}`).emit('donor_rejected_notification', {
          requestId: request._id,
          patientId: recipientId,
          donorName: req.user.name,
          status: 'Rejected'
        });
        io.emit('request_status_update', {
          requestId: request._id,
          status: 'Rejected',
          rejectedByDonorId: req.user.id,
          rejectedByDonorName: req.user.name
        });
      }

      return res.json({
        success: true,
        message: 'Request rejected. Patient notified.',
        request,
        notification: rejectNotification
      });
    }
  } catch (error) {
    console.error('Donor respond error:', error);
    res.status(500).json({ success: false, message: 'Server error responding to request' });
  }
});

// @route   GET /api/requests/active
// @desc    Get active requests with distance, compatibility, and First-Accepted donor commitment annotations
// @access  Private
router.get('/active', protect, async (req, res) => {
  try {
    const io = req.app.get('socketio');
    let donorElig = null;
    if (req.user && isDonorRole(req.user.role)) {
      donorElig = await autoSyncDonorEligibility(req.user, io);
    }

    // Role-based request visibility:
    // - REQUEST_BLOOD_USER sees ONLY requests created by themselves (My Blood Requests)
    // - DONOR sees targeted, accepted, and open Pending broadcast requests from others
    // - Hospitals / BloodBanks see network requests
    const isHospital = ['Hospital', 'BloodBank', 'Admin'].includes(req.user.role);
    const isDonor = isDonorRole(req.user.role);
    const isRequester = isRequesterRole(req.user.role);
    const includeAssigned = req.query.includeAssigned === 'true';
    const sosOnly = req.query.sosOnly === 'true';
    const now = new Date();

    const roleOrClauses = [];
    if (isRequester) {
      roleOrClauses.push({ requester: req.user.id });
    }
    if (isDonor) {
      if (sosOnly) {
        roleOrClauses.push(
          {
            requester: { $ne: req.user.id },
            status: 'Pending',
            rejectedDonors: { $ne: req.user.id },
            $or: [{ targetDonor: { $in: [null, undefined] } }, { targetDonor: req.user.id }]
          },
          {
            requester: { $ne: req.user.id },
            status: 'Accepted',
            $or: [
              { acceptedDonor: req.user.id },
              { 'acceptedDonors.donor': req.user.id },
              { targetDonor: { $in: [null, undefined] } }
            ]
          }
        );
      } else {
        roleOrClauses.push(
          { targetDonor: req.user.id },
          { acceptedDonor: req.user.id },
          { 'acceptedDonors.donor': req.user.id },
          {
            requester: { $ne: req.user.id },
            targetDonor: { $in: [null, undefined] },
            status: 'Pending',
            rejectedDonors: { $ne: req.user.id }
          }
        );
        if (includeAssigned) {
          roleOrClauses.push({
            requester: { $ne: req.user.id },
            targetDonor: { $in: [null, undefined] },
            status: 'Accepted',
            acceptedDonor: { $ne: null }
          });
        }
      }
    }

    const baseRoleQuery = isHospital
      ? {}
      : roleOrClauses.length === 1
        ? roleOrClauses[0]
        : { $or: roleOrClauses };

    const query = sosOnly
      ? {
          $and: [
            baseRoleQuery,
            {
              isSOS: true,
              status: { $in: ['Pending', 'Accepted'] },
              $or: [{ sosExpiresAt: null }, { sosExpiresAt: { $gt: now } }]
            }
          ]
        }
      : baseRoleQuery;

    const requests = await Request.find(query)
      .populate('requester', 'name email phone bloodGroup address location')
      .populate('recipient', 'name email phone bloodGroup address')
      .populate('targetDonor', 'name bloodGroup phone email address location locationConsent locationUpdatedAt isVerifiedDonor')
      .populate('acceptedDonor', 'name bloodGroup phone email address location locationConsent locationUpdatedAt isVerifiedDonor')
      .populate('acceptedDonors.donor', 'name bloodGroup phone email address location locationConsent locationUpdatedAt isVerifiedDonor')
      .populate('confirmedHospital', 'name role')
      .sort({ aiPriorityScore: -1, createdAt: -1 });

    const hasUserCoords = isValidGeoPoint(req.user.location?.coordinates);
    const userLon = hasUserCoords ? Number(req.user.location.coordinates[0]) : null;
    const userLat = hasUserCoords ? Number(req.user.location.coordinates[1]) : null;
    const activeCommitmentReqId = donorElig?.activeCommitment?.type === 'request'
      ? donorElig.activeCommitment.id.toString()
      : (req.user.activeRequest ? req.user.activeRequest.toString() : null);

    const isDonorAvailableAndEligible = isDonor
      ? Boolean(req.user.isAvailable && (donorElig ? donorElig.isEligible : true))
      : true;

    const enriched = requests
      .map((r) => {
        const obj = r.toObject();
        if (!obj.aiPriorityScore) {
          obj.aiPriorityScore = calculateEmergencyPriorityScore(obj);
        }

        const rCoords = obj.hospitalLocation?.coordinates;
        if (hasUserCoords && isValidGeoPoint(rCoords)) {
          obj.distanceKm = parseFloat(calculateDistance(userLat, userLon, Number(rCoords[1]), Number(rCoords[0])).toFixed(1));
        } else {
          obj.distanceKm = null;
        }

        if (isDonor && req.user.bloodGroup) {
          obj.isCompatible = checkBloodCompatibility(req.user.bloodGroup, obj.bloodGroup);
        } else {
          obj.isCompatible = true;
        }

        const accDonorId = (obj.acceptedDonor?._id || obj.acceptedDonor)?.toString();
        const inAcceptedArr = Array.isArray(obj.acceptedDonors) && obj.acceptedDonors.some(
          (e) => (e.donor?._id || e.donor)?.toString() === req.user.id.toString()
        );
        const isAcceptedByMe = accDonorId === req.user.id.toString() || inAcceptedArr;
        const within30Km = obj.distanceKm !== null && obj.distanceKm <= DEFAULT_MATCHING_RADIUS_KM;
        obj.withinDefaultRadius = within30Km;

        if (isDonor) {
          obj.donorEligibleToMatch = Boolean(
            isDonorAvailableAndEligible &&
            obj.isCompatible &&
            within30Km &&
            !accDonorId &&
            obj.status === 'Pending'
          );

          if (obj.isCompatible && (within30Km || isAcceptedByMe)) {
            const nnMatch = scoreDonorRequestMatch({
              donor: req.user,
              requestDoc: obj,
              isEligible: isDonorAvailableAndEligible,
              distanceKm: obj.distanceKm
            });
            obj.aiMatchPercentage = nnMatch.aiMatchPercentage;
            obj.priorityTier = nnMatch.priorityTier;
          } else {
            obj.aiMatchPercentage = null;
            obj.priorityTier = null;
          }

          if (isAcceptedByMe && ['Accepted', 'Collected'].includes(obj.status)) {
            obj.donorViewStatus = 'Your Active Donation Request';
          } else if (accDonorId && accDonorId !== req.user.id.toString() && ['Accepted', 'Collected', 'Patient Confirmed', 'Completed'].includes(obj.status)) {
            obj.donorViewStatus = 'Already Assigned';
          } else if (obj.status === 'Pending' && activeCommitmentReqId && activeCommitmentReqId !== obj._id.toString()) {
            obj.donorViewStatus = 'Already Committed';
          } else if (obj.status === 'Pending') {
            obj.donorViewStatus = 'Available';
          } else {
            obj.donorViewStatus = obj.status;
          }
        }

        // Protect requester personal information from unauthorized or unaccepted viewers
        const requesterIdStr = (obj.requester?._id || obj.requester)?.toString();
        const canViewRequesterPrivateInfo =
          isHospital ||
          requesterIdStr === req.user.id.toString() ||
          (isAcceptedByMe && ['Accepted', 'Collected', 'Patient Confirmed', 'Completed'].includes(obj.status));

        if (!canViewRequesterPrivateInfo) {
          obj.requester = obj.requester ? { _id: obj.requester._id, name: obj.requester.name } : null;
          obj.contactPhone = 'Shared upon acceptance';
          delete obj.requesterLocation;
        } else if (!obj.requesterLocationConsent && requesterIdStr !== req.user.id.toString() && !isHospital) {
          delete obj.requesterLocation;
        }

        // Privacy enforcement: strip exact donor GPS coordinates unless explicit locationConsent is granted,
        // and hide donor phone/email/street address unless authorized for this accepted assignment
        const sanitizeDonorLoc = (d) => {
          if (!d || typeof d !== 'object') return d;
          if (!d.locationConsent) delete d.location;
          const donorIdStr = d._id ? d._id.toString() : null;
          const isDonorSelf = donorIdStr && donorIdStr === req.user.id.toString();
          const canViewDonorContact =
            isHospital ||
            isDonorSelf ||
            (requesterIdStr === req.user.id.toString() && ['Accepted', 'Collected', 'Patient Confirmed', 'Completed'].includes(obj.status));
          if (!canViewDonorContact) {
            delete d.phone;
            delete d.email;
            if (typeof d.address === 'string') {
              d.address = d.address.split(',').slice(-2).join(',').trim() || 'Local Area';
            }
          }
          return d;
        };
        obj.acceptedDonor = sanitizeDonorLoc(obj.acceptedDonor);
        obj.targetDonor = sanitizeDonorLoc(obj.targetDonor);
        if (Array.isArray(obj.acceptedDonors)) {
          obj.acceptedDonors = obj.acceptedDonors.map((entry) => ({
            ...entry,
            donor: sanitizeDonorLoc(entry.donor)
          }));
        }

        // Backend matching enforcement: unavailable or medically ineligible donors
        // do not receive unaccepted open broadcast requests as eligible matches.
        if (isDonor && obj.status === 'Pending' && !obj.targetDonor && !isAcceptedByMe && !isDonorAvailableAndEligible) {
          const isMine = (obj.requester?._id || obj.requester)?.toString() === req.user.id.toString();
          if (!isMine) return null;
        }

        return obj;
      })
      .filter(Boolean);

    res.json({
      success: true,
      requests: enriched,
      donorMatchingStatus: isDonor
        ? {
          hasValidGps: hasUserCoords,
          isAvailable: Boolean(req.user.isAvailable),
          isEligible: Boolean(donorElig ? donorElig.isEligible : true),
          statusLabel: !req.user.isAvailable ? 'Unavailable (Off Duty)' : (donorElig?.statusLabel || 'Eligible to Donate')
        }
        : null,
      donorCommitment: isDonor
        ? {
          hasActiveCommitment: Boolean(activeCommitmentReqId || donorElig?.hasActiveCommitment),
          activeRequestId: activeCommitmentReqId,
          reservedForRecipient: req.user.reservedForRecipient || null,
          isAvailable: req.user.isAvailable,
          commitmentStatus: req.user.commitmentStatus || 'Available'
        }
        : null
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Server error fetching active requests' });
  }
});

// @route   GET /api/requests/donor-matched
// @desc    AI-matched compatible Pending blood requests within 30 KM for logged-in Donor
// @access  Private (Donor only)
router.get('/donor-matched', protect, authorize('Donor'), async (req, res) => {
  try {
    const io = req.app.get('socketio');
    const donorElig = await autoSyncDonorEligibility(req.user, io);
    const radiusParam = req.query.radius !== undefined ? Number(req.query.radius) : DEFAULT_MATCHING_RADIUS_KM;
    const radiusKm = Number.isFinite(radiusParam) && radiusParam > 0 ? radiusParam : DEFAULT_MATCHING_RADIUS_KM;

    const hasDonorCoords = isValidGeoPoint(req.user.location?.coordinates);
    const userLon = hasDonorCoords ? Number(req.user.location.coordinates[0]) : null;
    const userLat = hasDonorCoords ? Number(req.user.location.coordinates[1]) : null;
    const isDonorAvailableAndEligible = Boolean(req.user.isAvailable && donorElig?.isEligible);

    const candidateFilter = hasDonorCoords
      ? {
        status: 'Pending',
        acceptedDonor: null,
        requester: { $ne: req.user.id },
        rejectedDonors: { $ne: req.user.id },
        $or: [
          { targetDonor: { $in: [null, undefined] } },
          { targetDonor: req.user.id }
        ]
      }
      : {
        status: 'Pending',
        acceptedDonor: null,
        requester: { $ne: req.user.id },
        rejectedDonors: { $ne: req.user.id },
        targetDonor: req.user.id
      };

    const pendingCandidates = await Request.find(candidateFilter)
      .populate('requester', 'name')
      .populate('targetDonor', 'name bloodGroup')
      .sort({ aiPriorityScore: -1, createdAt: -1 });

    const matchedRequests = [];
    for (const r of pendingCandidates) {
      const obj = r.toObject();
      const isTargetedToMe = Boolean(obj.targetDonor && (obj.targetDonor._id || obj.targetDonor).toString() === req.user.id.toString());
      const rCoords = obj.hospitalLocation?.coordinates;
      const hasReqCoords = isValidGeoPoint(rCoords);
      if (!isTargetedToMe && (!hasDonorCoords || !hasReqCoords)) continue;

      const distKm = hasDonorCoords && hasReqCoords
        ? parseFloat(calculateDistance(userLat, userLon, Number(rCoords[1]), Number(rCoords[0])).toFixed(1))
        : null;
      const isCompatible = req.user.bloodGroup ? checkBloodCompatibility(req.user.bloodGroup, obj.bloodGroup) : true;
      if (!isTargetedToMe && !isCompatible) continue;
      if (!isTargetedToMe && (distKm === null || distKm > radiusKm)) continue;

      const nnMatch = distKm !== null
        ? scoreDonorRequestMatch({
          donor: req.user,
          requestDoc: obj,
          isEligible: isDonorAvailableAndEligible,
          distanceKm: distKm
        })
        : { aiMatchPercentage: null, priorityTier: isTargetedToMe ? 'Assigned Request' : 'Matched' };

      obj.distanceKm = distKm;
      obj.isCompatible = isCompatible;
      obj.withinDefaultRadius = distKm !== null && distKm <= radiusKm;
      obj.aiMatchPercentage = nnMatch.aiMatchPercentage;
      obj.priorityTier = nnMatch.priorityTier;
      obj.donorEligibleToMatch = isTargetedToMe
        ? isDonorAvailableAndEligible
        : Boolean(isDonorAvailableAndEligible && distKm !== null && distKm <= radiusKm);
      obj.donorViewStatus = donorElig?.hasActiveCommitment ? 'Already Committed' : 'Available';
      obj.requester = obj.requester ? { _id: obj.requester._id, name: obj.requester.name } : null;
      obj.contactPhone = 'Shared upon acceptance';
      delete obj.requesterLocation;

      matchedRequests.push(obj);
    }

    matchedRequests.sort((a, b) => {
      const sa = a.aiMatchPercentage ?? -1;
      const sb = b.aiMatchPercentage ?? -1;
      if (sb !== sa) return sb - sa;
      return (a.distanceKm ?? 999) - (b.distanceKm ?? 999);
    });

    res.json({
      success: true,
      radiusKm,
      hasValidGps: hasDonorCoords,
      isAvailable: Boolean(req.user.isAvailable),
      isEligible: Boolean(donorElig?.isEligible),
      matchedRequests,
      emptyMessage: matchedRequests.length === 0
        ? (!hasDonorCoords
          ? 'Update your live GPS location to view Nearby Blood Requests within 30 KM.'
          : `No compatible blood requests within ${radiusKm} km right now.`)
        : null
    });
  } catch (error) {
    console.error('Donor matched requests error:', error.message);
    res.status(500).json({ success: false, message: 'Server error fetching AI-matched blood requests' });
  }
});

// @route   GET /api/requests/my
// @desc    Get requests created by me or where I am an accepted donor
// @access  Private
router.get('/my', protect, async (req, res) => {
  try {
    const created = await Request.find({ requester: req.user.id })
      .populate('acceptedDonor', 'name bloodGroup phone email address location locationConsent locationUpdatedAt isVerifiedDonor')
      .populate('acceptedDonors.donor', 'name bloodGroup phone email address location locationConsent locationUpdatedAt isVerifiedDonor')
      .populate('targetDonor', 'name bloodGroup phone email address location locationConsent locationUpdatedAt isVerifiedDonor')
      .sort({ createdAt: -1 });

    const donations = await Request.find({
      $or: [
        { 'acceptedDonors.donor': req.user.id },
        { targetDonor: req.user.id }
      ]
    })
      .populate('requester', 'name phone email bloodGroup address')
      .sort({ createdAt: -1 });

    const sanitizeDonorLoc = (d, reqStatus = 'Pending') => {
      if (!d || typeof d !== 'object') return d;
      if (!d.locationConsent) delete d.location;
      if (!['Accepted', 'Collected', 'Patient Confirmed', 'Completed'].includes(reqStatus)) {
        delete d.phone;
        delete d.email;
      }
      return d;
    };
    const safeCreated = created.map((r) => {
      const o = r.toObject();
      o.acceptedDonor = sanitizeDonorLoc(o.acceptedDonor, o.status);
      o.targetDonor = sanitizeDonorLoc(o.targetDonor, o.status);
      if (Array.isArray(o.acceptedDonors)) {
        o.acceptedDonors = o.acceptedDonors.map((e) => ({ ...e, donor: sanitizeDonorLoc(e.donor, o.status) }));
      }
      return o;
    });

    res.json({
      success: true,
      created: safeCreated,
      donations
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Server error fetching personal requests' });
  }
});

// @route   GET /api/requests/history
// @desc    Get previous completed, cancelled, and rejected requests for logged-in requester
// @access  Private
router.get('/history', protect, async (req, res) => {
  try {
    const historyRequests = await Request.find({
      requester: req.user.id,
      status: { $in: ['Patient Confirmed', 'Completed', 'Not Received', 'Cancelled', 'Rejected'] }
    })
      .populate('acceptedDonor', 'name bloodGroup email isVerifiedDonor')
      .populate('acceptedDonors.donor', 'name bloodGroup email isVerifiedDonor')
      .populate('targetDonor', 'name bloodGroup email isVerifiedDonor')
      .populate('confirmedHospital', 'name role')
      .sort({ updatedAt: -1, createdAt: -1 })
      .lean();

    const completedDonations = await Donation.find({
      requester: req.user.id,
      status: { $in: ['Patient Confirmed', 'Completed', 'Not Received'] }
    })
      .select('request donationDate bloodGroup donationType units hospitalName certificateId verification confirmedAt')
      .lean();

    const donationMap = new Map(
      completedDonations.filter((d) => d.request).map((d) => [d.request.toString(), d])
    );

    const enriched = historyRequests.map((r) => ({
      ...r,
      linkedDonation: donationMap.get(r._id.toString()) || null
    }));

    res.json({
      success: true,
      history: enriched
    });
  } catch (error) {
    console.error('Fetch request history error:', error);
    res.status(500).json({ success: false, message: 'Server error fetching request history' });
  }
});

// @route   GET /api/requests/:id/tracking
// @desc    Authorized live tracking view (hospital destination + donor coordinates ONLY when locationConsent is true)
// @access  Private (Requester, Assigned Donor, or Hospital/BloodBank/Admin)
router.get('/:id/tracking', protect, async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return res.status(400).json({ success: false, message: 'Invalid blood request ID' });
  }
  try {
    const request = await Request.findById(req.params.id)
      .populate('requester', 'name bloodGroup phone location locationUpdatedAt')
      .populate('acceptedDonor', 'name bloodGroup phone location locationConsent locationUpdatedAt')
      .populate('acceptedDonors.donor', 'name bloodGroup phone location locationConsent locationUpdatedAt');

    if (!request) {
      return res.status(404).json({ success: false, message: 'Blood request not found' });
    }

    const uid = req.user.id.toString();
    const isHospital = ['Hospital', 'BloodBank', 'Admin'].includes(req.user.role);
    const isRequester = request.requester && (request.requester._id || request.requester).toString() === uid;
    const isAcceptedDonor =
      (request.acceptedDonor && (request.acceptedDonor._id || request.acceptedDonor).toString() === uid) ||
      (Array.isArray(request.acceptedDonors) && request.acceptedDonors.some((e) => (e.donor?._id || e.donor)?.toString() === uid));

    if (!isHospital && !isRequester && !isAcceptedDonor) {
      return res.status(403).json({
        success: false,
        message: 'Only the requester or assigned donor can access tracking for this blood request.'
      });
    }

    const donorObj = (request.acceptedDonor && typeof request.acceptedDonor === 'object' ? request.acceptedDonor : null) ||
      (Array.isArray(request.acceptedDonors) && request.acceptedDonors[0]?.donor && typeof request.acceptedDonors[0].donor === 'object' ? request.acceptedDonors[0].donor : null);

    const isActiveRequest = ['Accepted', 'Collected'].includes(request.status);
    const hasConsent = Boolean(isActiveRequest && donorObj?.locationConsent);
    const donorCoords = donorObj?.location?.coordinates;
    const hasValidDonorCoords = isValidGeoPoint(donorCoords);
    const hospCoords = isValidGeoPoint(request.hospitalLocation?.coordinates) ? request.hospitalLocation.coordinates : null;
    const distanceKm = (hasConsent && hasValidDonorCoords && hospCoords)
      ? parseFloat(calculateDistance(Number(donorCoords[1]), Number(donorCoords[0]), Number(hospCoords[1]), Number(hospCoords[0])).toFixed(1))
      : null;

    const requesterCoordsRaw = isValidGeoPoint(request.requesterLocation?.coordinates)
      ? request.requesterLocation.coordinates
      : (isValidGeoPoint(request.requester?.location?.coordinates) ? request.requester.location.coordinates : null);
    const showRequesterCoords = Boolean(request.requesterLocationConsent && requesterCoordsRaw) || Boolean(isRequester && requesterCoordsRaw);
    const donorToRequesterDistanceKm = (hasConsent && hasValidDonorCoords && showRequesterCoords && requesterCoordsRaw)
      ? parseFloat(calculateDistance(Number(donorCoords[1]), Number(donorCoords[0]), Number(requesterCoordsRaw[1]), Number(requesterCoordsRaw[0])).toFixed(1))
      : null;

    let estimatedArrivalMinutes = null;
    let routingAvailable = false;
    if (distanceKm !== null && distanceKm > 0.05) {
      try {
        const osrmUrl = `https://router.project-osrm.org/route/v1/driving/${Number(donorCoords[0])},${Number(donorCoords[1])};${Number(hospCoords[0])},${Number(hospCoords[1])}?overview=false`;
        const routeRes = await fetch(osrmUrl, { signal: AbortSignal.timeout(1500) });
        if (routeRes.ok) {
          const routeJson = await routeRes.json();
          const durationSec = routeJson?.routes?.[0]?.duration;
          if (Number.isFinite(durationSec) && durationSec > 0) {
            estimatedArrivalMinutes = Math.max(1, Math.round(durationSec / 60));
            routingAvailable = true;
          }
        }
      } catch (_) {}
    }

    const trackingStatus = !isActiveRequest
      ? 'Request Inactive'
      : (hasConsent && hasValidDonorCoords)
        ? 'Active'
        : 'Sharing Stopped';

    res.json({
      success: true,
      tracking: {
        requestId: request._id,
        status: request.status,
        trackingStatus,
        distanceKm,
        donorToRequesterDistanceKm,
        estimatedArrivalMinutes,
        routingAvailable,
        bloodGroup: request.bloodGroup,
        unitsRequired: request.unitsRequired || 1,
        hospital: {
          name: request.hospitalName,
          address: request.hospitalAddress || request.readableAddress || '',
          coordinates: hospCoords
        },
        requester: request.requester
          ? {
            id: request.requester._id || request.requester,
            name: request.requester.name || request.patientName || 'Requester',
            locationConsent: Boolean(request.requesterLocationConsent),
            locationUpdatedAt: request.requesterLocationUpdatedAt || request.requester?.locationUpdatedAt || request.updatedAt || null,
            coordinates: showRequesterCoords ? requesterCoordsRaw : null
          }
          : null,
        requesterLocationConsent: Boolean(request.requesterLocationConsent),
        requesterLocationUpdatedAt: request.requesterLocationUpdatedAt || request.updatedAt || null,
        requesterLocation: showRequesterCoords ? requesterCoordsRaw : null,
        assignedDonor: donorObj
          ? {
            id: donorObj._id,
            name: donorObj.name,
            bloodGroup: donorObj.bloodGroup,
            phone: ['Accepted', 'Collected', 'Patient Confirmed', 'Completed'].includes(request.status) ? donorObj.phone : null,
            locationConsent: hasConsent,
            locationUpdatedAt: donorObj.locationUpdatedAt || null,
            coordinates: hasConsent && hasValidDonorCoords ? donorCoords : null
          }
          : null
      }
    });
  } catch (error) {
    console.error('Fetch tracking data error:', error);
    res.status(500).json({ success: false, message: 'Server error loading live tracking data' });
  }
});

// @route   PUT /api/requests/:id/requester-location
// @desc    Update the requester's independent live GPS location for a blood request (one record per user)
// @access  Private (Requester owner only)
router.put('/:id/requester-location', protect, async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return res.status(400).json({ success: false, message: 'Invalid blood request ID' });
  }
  const { coordinates, locationConsent = true, source = 'GPS' } = req.body;
  if (!isValidGeoPoint(coordinates)) {
    return res.status(400).json({ success: false, message: 'Valid GPS coordinates ([longitude, latitude]) are required.' });
  }

  try {
    const request = await Request.findById(req.params.id);
    if (!request) {
      return res.status(404).json({ success: false, message: 'Blood request not found' });
    }
    if (!request.requester || request.requester.toString() !== req.user.id.toString()) {
      return res.status(403).json({ success: false, message: 'Only the request owner can update requester live location.' });
    }

    const lonNum = Number(coordinates[0]);
    const latNum = Number(coordinates[1]);
    const now = new Date();
    const consentFlag = Boolean(locationConsent);
    const validSource = ['GPS', 'Manual Map', 'Default'].includes(source) ? source : 'GPS';

    request.requesterLocation = {
      type: 'Point',
      coordinates: [lonNum, latNum],
      source: validSource
    };
    request.requesterLocationConsent = consentFlag;
    request.requesterLocationUpdatedAt = now;
    await request.save();

    await User.findByIdAndUpdate(req.user.id, {
      $set: {
        location: { type: 'Point', coordinates: [lonNum, latNum] },
        locationUpdatedAt: now
      }
    });

    const io = req.app.get('socketio');
    if (io) {
      const payload = {
        requestId: request._id.toString(),
        requesterId: req.user.id.toString(),
        name: req.user.name,
        locationConsent: consentFlag,
        locationUpdatedAt: now,
        coordinates: consentFlag ? [lonNum, latNum] : null
      };
      io.to(request._id.toString()).emit('requester_location_updated', payload);
      io.to(`user:${req.user.id.toString()}`).emit('requester_location_updated', payload);
      if (consentFlag && request.acceptedDonor) {
        io.to(`user:${request.acceptedDonor.toString()}`).emit('requester_location_updated', payload);
      }
    }

    res.json({
      success: true,
      requesterLocation: consentFlag ? request.requesterLocation.coordinates : null,
      requesterLocationConsent: consentFlag,
      requesterLocationUpdatedAt: now
    });
  } catch (error) {
    console.error('Update requester location error:', error);
    res.status(500).json({ success: false, message: 'Server error updating requester location' });
  }
});

// @route   GET /api/requests/:id/matched-donors
// @desc    Re-run real AI + medical eligibility + 30km GPS matching for a request
// @access  Private (Requester or Hospital/BloodBank/Admin)
router.get('/:id/matched-donors', protect, async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return res.status(400).json({ success: false, message: 'Invalid blood request ID' });
  }
  try {
    const request = await Request.findById(req.params.id);
    if (!request) {
      return res.status(404).json({ success: false, message: 'Blood request not found' });
    }

    const isHospital = ['Hospital', 'BloodBank', 'Admin'].includes(req.user.role);
    const isRequester = request.requester && request.requester.toString() === req.user.id.toString();
    if (!isHospital && !isRequester) {
      return res.status(403).json({ success: false, message: 'Not authorized to view matched donors for this request.' });
    }

    const radiusParam = req.query.radius !== undefined ? Number(req.query.radius) : DEFAULT_MATCHING_RADIUS_KM;
    const io = req.app.get('socketio');

    const matchResult = await findMatchedDonorsForRequest({
      bloodGroup: request.bloodGroup,
      urgency: request.urgency,
      coordinates: request.hospitalLocation?.coordinates,
      maxDistanceKm: radiusParam,
      excludeUserId: request.requester,
      rejectedDonorIds: request.rejectedDonors || [],
      io
    });

    res.json({
      success: true,
      requestId: request._id,
      bloodGroup: request.bloodGroup,
      urgency: request.urgency,
      hospitalName: request.hospitalName,
      radiusKm: matchResult.radiusKm,
      hasValidCoordinates: matchResult.hasValidRequestCoordinates,
      aiModelReady: matchResult.aiModelReady,
      matchedDonors: matchResult.matchedDonors,
      emptyMessage: matchResult.matchedDonors.length === 0
        ? (!matchResult.hasValidRequestCoordinates
          ? 'Request GPS coordinates are missing.'
          : `No compatible donors found within ${matchResult.radiusKm} KM.`)
        : null
    });
  } catch (error) {
    console.error('Fetch matched donors error:', error);
    res.status(500).json({ success: false, message: 'Server error computing AI matched donors' });
  }
});

// @route   GET /api/requests/:id
// @desc    Get detailed request information
// @access  Private
router.get('/:id', protect, async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return res.status(400).json({ success: false, message: 'Invalid blood request ID' });
  }
  try {
    const request = await Request.findById(req.params.id)
      .populate('requester', 'name phone email bloodGroup address')
      .populate('targetDonor', 'name bloodGroup phone email address')
      .populate('acceptedDonors.donor', 'name bloodGroup phone email rewardsPoints');

    if (!request) {
      return res.status(404).json({ success: false, message: 'Request not found' });
    }

    const reqObj = request.toObject();
    const isHospital = ['Hospital', 'BloodBank', 'Admin'].includes(req.user.role);
    const requesterIdStr = (reqObj.requester?._id || reqObj.requester)?.toString();
    const acceptedDonorIdStr = (reqObj.acceptedDonor?._id || reqObj.acceptedDonor)?.toString();
    const isAcceptedDonor = acceptedDonorIdStr === req.user.id.toString() ||
      (Array.isArray(reqObj.acceptedDonors) && reqObj.acceptedDonors.some((e) => (e.donor?._id || e.donor)?.toString() === req.user.id.toString()));

    if (!isHospital && requesterIdStr !== req.user.id.toString() && !(isAcceptedDonor && ['Accepted', 'Collected', 'Patient Confirmed', 'Completed'].includes(reqObj.status))) {
      reqObj.requester = reqObj.requester ? { _id: reqObj.requester._id, name: reqObj.requester.name } : null;
      reqObj.contactPhone = 'Shared upon acceptance';
      delete reqObj.requesterLocation;
    }

    res.json({ success: true, request: reqObj });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Server error fetching request details' });
  }
});

// @route   POST /api/requests/:id/accept
// @desc    Accept a request as a donor
// @access  Private (Donor only)
router.post('/:id/accept', protect, async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return res.status(400).json({ success: false, message: 'Invalid blood request ID' });
  }
  try {
    const request = await Request.findById(req.params.id);
    if (!request) {
      return res.status(404).json({ success: false, message: 'Request not found' });
    }

    if (request.status !== 'Pending') {
      if (request.acceptedDonor && request.acceptedDonor.toString() !== req.user.id.toString()) {
        return res.status(409).json({
          success: false,
          message: 'This request has already been assigned to another donor.'
        });
      }
      return res.status(400).json({ success: false, message: `Request is no longer pending (current status: ${request.status})` });
    }

    // Role check: Only registered donors can accept
    if (!req.user || !isDonorRole(req.user.role)) {
      return res.status(403).json({ success: false, message: 'Only registered donors can accept blood requests.' });
    }

    // Requester check: Requesters cannot accept their own blood requests
    const requesterId = request.requester ? (request.requester._id || request.requester).toString() : null;
    if (requesterId && requesterId === req.user.id.toString()) {
      return res.status(403).json({ success: false, message: 'Requesters cannot respond to their own blood requests.' });
    }

    // Authorization check: If request was targeted to a specific donor, ensure only that donor can accept it
    const targetDonorId = request.targetDonor ? (request.targetDonor._id || request.targetDonor).toString() : null;
    if (targetDonorId && targetDonorId !== req.user.id.toString()) {
      return res.status(403).json({ success: false, message: 'Only the selected target donor can accept this request.' });
    }

    // Check if donor already has an active acceptance on this request
    const alreadyAccepted = request.acceptedDonors.some(
      (entry) => entry.donor.toString() === req.user.id && entry.status !== 'Cancelled'
    );

    if (alreadyAccepted) {
      return res.status(409).json({ success: false, message: 'You have already accepted this request' });
    }

    return await acceptRequestAtomically(req, res, request);
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Server error accepting request' });
  }
});

// @route   PUT /api/requests/:id/status
// @desc    Update request status (Collected, Completed by Hospital staff; Cancelled by Requester/Hospital)
// @access  Private
router.put('/:id/status', protect, async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return res.status(400).json({ success: false, message: 'Invalid blood request ID' });
  }
  const { status, donationType, addToInventory } = req.body;

  if (!['Collected', 'Completed', 'Cancelled'].includes(status)) {
    return res.status(400).json({ success: false, message: 'Invalid status update value' });
  }

  try {
    const request = await Request.findById(req.params.id);
    if (!request) {
      return res.status(404).json({ success: false, message: 'Request not found' });
    }

    const isHospital = ['Hospital', 'BloodBank', 'Admin'].includes(req.user.role);
    const isRequester = request.requester && request.requester.toString() === req.user.id.toString();
    const isAcceptedDonor =
      (request.acceptedDonor && request.acceptedDonor.toString() === req.user.id.toString()) ||
      (Array.isArray(request.acceptedDonors) && request.acceptedDonors.some((e) => e.donor.toString() === req.user.id.toString()));

    if (['Collected', 'Completed'].includes(status) && !isHospital) {
      return res.status(403).json({
        success: false,
        message: 'Only authorized hospital staff can confirm blood collection or successful donation completion.'
      });
    }

    if (status === 'Cancelled' && !isRequester && !isHospital && !isAcceptedDonor) {
      return res.status(403).json({
        success: false,
        message: 'Only the requester, assigned donor, or authorized hospital staff can cancel this request.'
      });
    }

    if (request.status === 'Completed') {
      return res.status(400).json({
        success: false,
        message: 'Duplicate donation prevented: This request has already been marked Completed.'
      });
    }

    if (status === 'Cancelled' && request.status === 'Cancelled') {
      return res.status(400).json({
        success: false,
        message: 'This request is already cancelled.'
      });
    }

    if (status === 'Cancelled' && isAcceptedDonor && !isHospital && request.status !== 'Accepted') {
      return res.status(400).json({
        success: false,
        message: 'Assigned donors can only cancel before blood collection is recorded.'
      });
    }

    const io = req.app.get('socketio');

    // If request completed, log donation records, calculate Indian 90/120-day next eligible date, & reward points
    if (status === 'Completed') {
      const donorEntries = request.acceptedDonor
        ? [request.acceptedDonor]
        : request.acceptedDonors && request.acceptedDonors.length > 0
          ? request.acceptedDonors.map((e) => e.donor)
          : request.targetDonor
            ? [request.targetDonor]
            : [];

      if (donorEntries.length === 0) {
        return res.status(400).json({
          success: false,
          message: 'Cannot confirm completion: No accepted donor is assigned to this request.'
        });
      }

      for (const donorId of donorEntries) {
        await finalizeDonorDonation({
          donorId,
          hospitalUser: req.user,
          hospitalName: req.user.name || request.hospitalName,
          requestDoc: request,
          bloodGroup: request.bloodGroup,
          donationType: donationType || request.donationType || 'Whole Blood',
          units: request.unitsRequired || 1,
          addToInventory: Boolean(addToInventory),
          io
        });
      }

      request.status = 'Completed';
      request.unitsFulfilled = request.unitsRequired || 1;
      request.confirmedHospital = req.user.id;
      request.confirmedAt = new Date();
      request.acceptedDonors = request.acceptedDonors.map((entry) => ({
        ...entry.toObject(),
        status: 'Completed'
      }));
      await request.save();
    } else if (status === 'Cancelled') {
      const donorReopening = Boolean(isAcceptedDonor && !isRequester && !isHospital);
      const committedDonorIds = new Set();
      if (request.acceptedDonor) committedDonorIds.add(request.acceptedDonor.toString());
      if (Array.isArray(request.acceptedDonors)) {
        request.acceptedDonors.forEach((e) => {
          if (e.donor && e.status === 'Accepted') committedDonorIds.add(e.donor.toString());
        });
      }

      if (donorReopening) {
        // Safely reopen blood request so patient can still receive another compatible donor
        request.status = 'Pending';
        request.acceptedDonor = null;
        request.recipient = null;
        request.targetDonor = null;
      } else {
        request.status = 'Cancelled';
        request.acceptedDonor = null;
      }
      request.cancelledBy = req.user.id;
      request.cancelledAt = new Date();
      request.cancellationReason = (req.body.reason || (donorReopening ? 'Cancelled by assigned donor' : 'Cancelled by requester')).toString();
      if (Array.isArray(request.acceptedDonors)) {
        request.acceptedDonors = request.acceptedDonors.map((entry) => {
          const obj = entry.toObject ? entry.toObject() : entry;
          if (!donorReopening || obj.donor?.toString() === req.user.id.toString()) {
            return { ...obj, status: 'Cancelled', cancelledAt: new Date() };
          }
          return obj;
        });
      }
      await request.save();

      for (const dId of committedDonorIds) {
        const donorDoc = await User.findById(dId);
        if (donorDoc) {
          const elig = await evaluateDonorEligibility(donorDoc, { skipDbCommitmentCheck: true });
          const canBeAvailable = elig.isCooldownComplete && elig.isMedicalApproved;
          await User.findOneAndUpdate(
            { _id: dId, activeRequest: request._id },
            {
              $set: {
                activeRequest: null,
                reservedForRecipient: null,
                commitmentStatus: canBeAvailable ? 'Available' : 'Cooldown',
                isAvailable: canBeAvailable,
                locationConsent: false
              }
            }
          );

          const donorCancelNotif = await Notification.create({
            recipient: dId,
            sender: req.user.id,
            request: request._id,
            type: 'REQUEST_CANCELLED',
            title: donorReopening ? 'Donation Commitment Released' : 'Blood Request Cancelled — Commitment Released',
            message: donorReopening
              ? `Your commitment for ${request.patientName} (${request.bloodGroup}) at ${request.hospitalName} was cancelled and the request has been safely reopened.`
              : `The blood request for ${request.patientName} (${request.bloodGroup}) at ${request.hospitalName} was cancelled. Your donor commitment has been safely released.`
          });
          if (io) {
            io.to(`user:${dId}`).emit('new_notification', { recipientId: dId, notification: donorCancelNotif, request });
            io.to(`user:${dId}`).emit('donor_location_sharing_stopped', {
              requestId: request._id.toString(),
              donorId: dId.toString(),
              locationConsent: false,
              reason: 'Request Cancelled'
            });
            io.to(request._id.toString()).emit('donor_location_sharing_stopped', {
              requestId: request._id.toString(),
              donorId: dId.toString(),
              locationConsent: false,
              reason: 'Request Cancelled'
            });
            io.emit('donor_availability_updated', {
              userId: dId,
              name: donorDoc.name,
              isAvailable: canBeAvailable,
              commitmentStatus: canBeAvailable ? 'Available' : 'Cooldown',
              activeRequest: null
            });
          }
        }
      }

      // Notify recipient as well
      const recipientId = request.recipient || request.requester;
      if (recipientId) {
        const recCancelNotif = await Notification.create({
          recipient: recipientId,
          sender: req.user.id,
          request: request._id,
          type: 'REQUEST_CANCELLED',
          title: donorReopening ? 'Assigned Donor Cancelled — Request Reopened' : 'Blood Request Cancelled',
          message: donorReopening
            ? `${req.user.name} (${req.user.bloodGroup || request.bloodGroup}) cancelled their donation commitment for ${request.hospitalName}. Your request has been safely reopened for compatible donors.`
            : `Blood request for ${request.patientName} (${request.bloodGroup}) at ${request.hospitalName} was cancelled.`
        });
        if (io) {
          io.to(`user:${recipientId}`).emit('new_notification', { recipientId, notification: recCancelNotif, request });
          io.to(`user:${recipientId}`).emit('donor_location_sharing_stopped', {
            requestId: request._id.toString(),
            locationConsent: false,
            reason: 'Request Cancelled'
          });
        }
      }

      if (donorReopening) {
        const rematched = await findMatchedDonorsForRequest({
          bloodGroup: request.bloodGroup,
          urgency: request.urgency,
          coordinates: request.hospitalLocation?.coordinates,
          excludeUserId: request.requester,
          rejectedDonorIds: [...(request.rejectedDonors || []), req.user.id],
          io,
          notifyRequestDoc: request
        });
        if (io) {
          io.emit(`request_status_${request._id}`, { status: 'Pending', reopened: true });
          io.emit('request_status_update', { requestId: request._id, status: 'Pending', reopened: true });
        }
        return res.json({
          success: true,
          reopened: true,
          reMatchedDonorsCount: rematched.matchedDonors.length,
          message: 'Donation commitment cancelled and blood request safely reopened for compatible donors.',
          request
        });
      }
    } else {
      // 'Collected'
      request.status = status;
      await request.save();

      const recipientId = request.recipient || request.requester;
      const donorId = request.acceptedDonor || request.acceptedDonors?.[0]?.donor;
      if (recipientId) {
        const recNotif = await Notification.create({
          recipient: recipientId,
          sender: req.user.id,
          request: request._id,
          type: 'GENERAL',
          title: 'Blood Units Collected at Hospital',
          message: `${req.user.name} marked blood request for ${request.patientName} as Collected.`
        });
        if (io) io.to(`user:${recipientId.toString()}`).emit('new_notification', { recipientId, notification: recNotif, request });
      }
      if (donorId) {
        const donNotif = await Notification.create({
          recipient: donorId,
          sender: req.user.id,
          request: request._id,
          type: 'GENERAL',
          title: 'Donation Collection Recorded',
          message: `${req.user.name} recorded blood collection for ${request.patientName}. Awaiting final confirmation.`
        });
        if (io) io.to(`user:${donorId.toString()}`).emit('new_notification', { recipientId: donorId, notification: donNotif, request });
      }
    }

    // Trigger Socket update
    if (io) {
      io.emit(`request_status_${request._id}`, { status });
      io.emit('request_status_update', { requestId: request._id, status });
    }

    res.json({ success: true, message: `Request status updated to ${status}`, request });
  } catch (error) {
    console.error(error);
    const code = error.statusCode || (error.code === 11000 ? 400 : 500);
    res.status(code).json({ success: false, message: error.message || 'Server error updating request status' });
  }
});

// @route   POST /api/requests/simulate
// @desc    Run E2E Persona Simulation Test Scenario
// @access  Public
router.post('/simulate', async (req, res) => {
  try {
    const bcrypt = require('bcryptjs');

    // 1. Find or create Person A (Requester)
    let personA = await User.findOne({ email: 'person_a@lifelink.ai' });
    if (!personA) {
      const salt = await bcrypt.genSalt(10);
      const hashedPassword = await bcrypt.hash('password123', salt);
      personA = new User({
        name: 'Person A (Requester)',
        email: 'person_a@lifelink.ai',
        password: hashedPassword,
        role: 'User',
        bloodGroup: 'O+',
        phone: '+91 98765 43210',
        address: 'Road No 92, Jubilee Hills, Hyderabad',
        location: {
          type: 'Point',
          coordinates: [78.4983, 17.4399] // [longitude, latitude]
        }
      });
      await personA.save();
    }

    // 2. Find or create Person B (Donor)
    let personB = await User.findOne({ email: 'person_b@lifelink.ai' });
    if (!personB) {
      const salt = await bcrypt.genSalt(10);
      const hashedPassword = await bcrypt.hash('password123', salt);
      personB = new User({
        name: 'Person B (Donor)',
        email: 'person_b@lifelink.ai',
        password: hashedPassword,
        role: 'Donor',
        bloodGroup: 'O+',
        phone: '+91 99999 88888',
        address: 'Banjara Hills, Hyderabad',
        isAvailable: true,
        lastDonationDate: new Date('2026-04-12'),
        rewardsPoints: 120,
        completedDonations: 2,
        badges: ['First Savior'],
        location: {
          type: 'Point',
          coordinates: [78.4867, 17.4483] // [longitude, latitude]
        }
      });
      await personB.save();
    }

    // 3. Create Request
    const request = new Request({
      patientName: 'Person A',
      requester: personA._id,
      bloodGroup: 'O+',
      unitsRequired: 2,
      hospitalName: 'Apollo Hospital, Jubilee Hills, Hyderabad',
      hospitalLocation: {
        type: 'Point',
        coordinates: [78.4983, 17.4399]
      },
      contactPhone: '+91 98765 43210',
      urgency: 'Critical',
      status: 'Pending'
    });
    await request.save();

    const io = req.app.get('socketio');
    const reqId = request._id.toString();

    // Respond first so frontend can display page
    res.json({
      success: true,
      requestId: reqId,
      request,
      donor: {
        id: personB._id,
        name: personB.name,
        phone: personB.phone,
        coordinates: personB.location.coordinates
      }
    });

    // Run background sequence with delays
    // E.g. Pending (0s) -> AI Matching (2s) -> Donors Notified (4s) -> Donor Accepted (6s) -> Hospital Confirmed (8s) -> Completed (10s)

    // Status pipeline logic helper
    const broadcastStatus = (status, info = {}) => {
      if (io) {
        // Emit general tracking room update
        io.to(reqId).emit('simulation_update', {
          requestId: reqId,
          status,
          ...info
        });
        // Emit standard request status update
        io.emit(`request_status_${reqId}`, {
          status,
          ...info
        });
        // General socket update
        io.emit('new_request_status', {
          requestId: reqId,
          status,
          ...info
        });
      }
    };

    setTimeout(() => {
      // Step 2: AI Matching
      broadcastStatus('AI Matching', { message: 'AI Neural Network is running compatibility match...' });
    }, 2000);

    setTimeout(() => {
      // Step 3: Donors Notified
      broadcastStatus('Donors Notified', { message: 'Compatible O+ donors nearby have been notified.' });
    }, 4000);

    setTimeout(async () => {
      // Step 4: Donor Accepted
      try {
        const reqDb = await Request.findById(reqId);
        if (reqDb) {
          reqDb.status = 'Accepted';
          reqDb.acceptedDonors.push({ donor: personB._id, status: 'Accepted' });
          await reqDb.save();
          broadcastStatus('Accepted', {
            donorName: personB.name,
            donorPhone: personB.phone,
            message: 'Person B (Donor) accepted request!'
          });
        }
      } catch (err) {
        console.error('Simulation accept error:', err);
      }
    }, 6000);

    setTimeout(async () => {
      // Step 5: Hospital Confirmed
      try {
        const reqDb = await Request.findById(reqId);
        if (reqDb) {
          reqDb.status = 'Collected';
          await reqDb.save();
          broadcastStatus('Collected', { message: 'Hospital confirmed blood units collection.' });
        }
      } catch (err) {
        console.error('Simulation confirm error:', err);
      }
    }, 8000);

    setTimeout(async () => {
      // Step 6: Completed
      try {
        const reqDb = await Request.findById(reqId);
        if (reqDb) {
          reqDb.status = 'Completed';
          await reqDb.save();

          // Create donation record
          const existingSimDonation = await Donation.findOne({ request: reqDb._id, donor: personB._id });
          if (!existingSimDonation) {
            const simDate = new Date();
            const nextElig = calculateNextEligibleDate(simDate, personB.gender || 'Male', 'Whole Blood');
            const donation = new Donation({
              donor: personB._id,
              hospital: personA._id,
              hospitalName: 'Apollo Hospital, Jubilee Hills, Hyderabad',
              request: reqDb._id,
              donationDate: simDate,
              bloodGroup: 'O+',
              donationType: 'Whole Blood',
              units: 2,
              status: 'Completed',
              certificateIssued: true,
              certificateId: `LLAI-SIM-${reqId.slice(-6).toUpperCase()}`,
              nextEligibleDate: nextElig,
              pointsAwarded: 100
            });
            await donation.save();
          }

          // Update donor stats
          const donorDb = await User.findById(personB._id);
          if (donorDb) {
            donorDb.rewardsPoints += 100;
            donorDb.completedDonations += 1;
            donorDb.lastDonationDate = new Date();

            const badges = donorDb.badges || [];
            if (donorDb.completedDonations >= 1 && !badges.includes('First Savior')) {
              badges.push('First Savior');
            }
            if (donorDb.completedDonations >= 3 && !badges.includes('Bronze Life Saver')) {
              badges.push('Bronze Life Saver');
            }
            if (donorDb.completedDonations >= 5 && !badges.includes('Silver Life Saver')) {
              badges.push('Silver Life Saver');
            }
            donorDb.badges = badges;
            await donorDb.save();
          }

          broadcastStatus('Completed', { message: 'Simulation E2E flow completed. Points & certificate updated.' });
        }
      } catch (err) {
        console.error('Simulation complete error:', err);
      }
    }, 10000);

  } catch (error) {
    console.error('Simulation E2E execution error:', error);
    if (!res.headersSent) {
      res.status(500).json({ success: false, message: 'Simulation error' });
    }
  }
});

module.exports = router;
