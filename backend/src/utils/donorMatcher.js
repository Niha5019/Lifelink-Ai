const fs = require('fs');
const path = require('path');
const User = require('../models/User');
const Notification = require('../models/Notification');
const NeuralNetwork = require('../ai/NeuralNetwork');
const { checkBloodCompatibility } = require('../ai/trainMatcher');
const { evaluateDonorEligibility, autoSyncDonorEligibility } = require('./donorEligibility');
const { DONOR_DB_ROLES } = require('./roles');

const DEFAULT_MATCHING_RADIUS_KM = 30.0;

// Load trained 6-8-1 Donor Matching Neural Network once at module load
const matcherNN = new NeuralNetwork(6, 8, 1);
let isMatcherNNLoaded = false;

try {
  const weightsFile = fs.readFileSync(path.join(__dirname, '../ai/matcher_weights.json'), 'utf8');
  matcherNN.load(weightsFile);
  isMatcherNNLoaded = true;
} catch (err) {
  console.error('Failed to load Donor Matcher NN weights:', err.message);
}

/**
 * Validate GeoJSON coordinates [longitude, latitude] and reject missing or [0, 0] placeholders.
 */
function isValidGeoPoint(coords) {
  if (!Array.isArray(coords) || coords.length !== 2) return false;
  const lon = Number(coords[0]);
  const lat = Number(coords[1]);
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return false;
  if (lon === 0 && lat === 0) return false;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return false;
  return true;
}

/**
 * Haversine distance in kilometers between two GPS points.
 */
function calculateDistanceKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
    Math.cos((lat2 * Math.PI) / 180) *
    Math.sin(dLon / 2) *
    Math.sin(dLon / 2);
  return R * (2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

/**
 * Unified AI + Medical Eligibility + GPS Matching Engine.
 * Matches only compatible, available, eligible donors with valid GPS coordinates
 * within maxDistanceKm (defaults to 30 km).
 */
async function findMatchedDonorsForRequest({
  bloodGroup,
  urgency = 'Normal',
  coordinates,
  maxDistanceKm = DEFAULT_MATCHING_RADIUS_KM,
  excludeUserId = null,
  rejectedDonorIds = [],
  io = null,
  notifyRequestDoc = null
}) {
  const numericRadius = Number(maxDistanceKm);
  const radiusKm = Number.isFinite(numericRadius) && numericRadius > 0
    ? numericRadius
    : DEFAULT_MATCHING_RADIUS_KM;

  if (!bloodGroup || !isValidGeoPoint(coordinates)) {
    return {
      radiusKm,
      hasValidRequestCoordinates: false,
      aiModelReady: isMatcherNNLoaded,
      matchedDonors: [],
      notificationsSent: 0
    };
  }

  const reqLon = Number(coordinates[0]);
  const reqLat = Number(coordinates[1]);
  const validUrgency = ['Critical', 'High', 'Normal'].includes(urgency) ? urgency : 'Normal';
  const urgencyRatio = validUrgency === 'Critical' ? 1.0 : validUrgency === 'High' ? 0.6 : 0.3;

  const rejectedSet = new Set((rejectedDonorIds || []).map((id) => id.toString()));

  const donorQuery = {
    role: { $in: DONOR_DB_ROLES },
    isAvailable: true
  };
  if (excludeUserId) {
    donorQuery._id = { $ne: excludeUserId };
  }

  const candidateDonors = await User.find(donorQuery);
  const matchedDonors = [];

  for (const donor of candidateDonors) {
    if (rejectedSet.has(donor._id.toString())) continue;
    if (!isValidGeoPoint(donor.location?.coordinates)) continue;

    // Auto-sync cooldown expiry and strictly enforce real-time eligibility & availability
    await autoSyncDonorEligibility(donor, io);
    if (!donor.isAvailable) continue;

    const eligibilityResult = await evaluateDonorEligibility(donor);
    if (!eligibilityResult.isEligible) continue;

    // Backend blood compatibility check
    if (!checkBloodCompatibility(donor.bloodGroup, bloodGroup)) continue;

    const donorLon = Number(donor.location.coordinates[0]);
    const donorLat = Number(donor.location.coordinates[1]);
    const distance = calculateDistanceKm(donorLat, donorLon, reqLat, reqLon);

    if (distance > radiusKm) continue;

    // Neural Network feature vector matching trainMatcher.js training distribution
    // [compatibility, distanceRatio (0..50km scale), availability, eligibility, responseProbability, urgencyRatio]
    let aiMatchPercentage = null;
    if (isMatcherNNLoaded) {
      const distanceRatio = Math.max(0, 1.0 - distance / 50.0);
      const responseProbability = Math.max(0.2, Math.min(1.0, donor.responseRate || 0.85));
      const nnInput = [1.0, distanceRatio, 1.0, 1.0, responseProbability, urgencyRatio];
      const rawPred = matcherNN.feedForward(nnInput).output[0];
      if (Number.isFinite(rawPred)) {
        aiMatchPercentage = Math.max(0, Math.min(100, Math.round(rawPred * 100)));
      }
    }

    const roundedDist = parseFloat(distance.toFixed(1));
    const priorityTier = aiMatchPercentage === null
      ? 'Matched'
      : aiMatchPercentage >= 80
        ? 'Immediate Priority'
        : aiMatchPercentage >= 60
          ? 'High Priority'
          : 'Standard Match';

    const hasConsent = Boolean(donor.locationConsent);
    const coarseAddress = typeof donor.address === 'string' && donor.address.trim()
      ? donor.address.split(',').slice(-2).join(',').trim()
      : 'Local Area';

    matchedDonors.push({
      donor: {
        id: donor._id,
        _id: donor._id,
        name: donor.name,
        bloodGroup: donor.bloodGroup,
        phone: null,
        address: coarseAddress,
        isAvailable: Boolean(donor.isAvailable),
        isVerifiedDonor: Boolean(donor.isVerifiedDonor),
        verificationStatus: donor.verificationStatus || 'Unverified',
        locationConsent: hasConsent,
        locationUpdatedAt: donor.locationUpdatedAt || null,
        // Never expose exact coordinates unless donor granted explicit locationConsent
        coordinates: hasConsent ? donor.location.coordinates : null
      },
      distance: roundedDist,
      distanceKm: roundedDist,
      etaMinutes: Math.max(4, Math.round(distance * 2.5 + 3)),
      aiScore: aiMatchPercentage,
      aiMatchPercentage,
      priorityTier,
      availabilityStatus: donor.isAvailable ? 'Available' : 'Unavailable',
      lastLocationUpdate: donor.locationUpdatedAt || null,
      isVerifiedDonor: Boolean(donor.isVerifiedDonor),
      eligibility: {
        isEligible: true,
        statusLabel: eligibilityResult.statusLabel
      }
    });
  }

  // Sort by NN match score descending (when computed), then closest GPS distance ascending
  matchedDonors.sort((a, b) => {
    const scoreA = a.aiMatchPercentage ?? -1;
    const scoreB = b.aiMatchPercentage ?? -1;
    if (scoreB !== scoreA) return scoreB - scoreA;
    return a.distanceKm - b.distanceKm;
  });

  // Persist MongoDB notifications and emit real-time WebSocket alerts for newly created requests
  let notificationsSent = 0;
  if (notifyRequestDoc && matchedDonors.length > 0) {
    for (const match of matchedDonors) {
      try {
        const existingNotif = await Notification.findOne({
          recipient: match.donor._id,
          request: notifyRequestDoc._id,
          type: 'BLOOD_REQUEST'
        });

        if (!existingNotif) {
          const notif = new Notification({
            recipient: match.donor._id,
            sender: notifyRequestDoc.requester,
            request: notifyRequestDoc._id,
            type: 'BLOOD_REQUEST',
            title: `${validUrgency} Blood Request Match (${notifyRequestDoc.bloodGroup})`,
            message: `${notifyRequestDoc.unitsRequired || 1} unit(s) of ${notifyRequestDoc.bloodGroup} blood needed at ${notifyRequestDoc.hospitalName} (${match.distanceKm} km away${match.aiMatchPercentage !== null ? `, ${match.aiMatchPercentage}% AI match` : ''}).`
          });
          await notif.save();
          notificationsSent += 1;

          if (io) {
            io.to(`user:${match.donor._id.toString()}`).emit('new_notification', {
              recipientId: match.donor._id,
              notification: notif,
              request: notifyRequestDoc
            });
          }
        }
      } catch (notifErr) {
        console.error('Matched donor notification error:', notifErr.message);
      }
    }
  }

  return {
    radiusKm,
    hasValidRequestCoordinates: true,
    aiModelReady: isMatcherNNLoaded,
    matchedDonors,
    notificationsSent
  };
}

/**
 * Score a compatible request for a specific Donor using the trained 6-8-1 Neural Network.
 */
function scoreDonorRequestMatch({ donor, requestDoc, isEligible = true, distanceKm = null }) {
  if (!isMatcherNNLoaded || !donor || !requestDoc) {
    return { aiMatchPercentage: null, priorityTier: 'Matched' };
  }
  const distNum = Number.isFinite(Number(distanceKm)) ? Number(distanceKm) : DEFAULT_MATCHING_RADIUS_KM;
  const distanceRatio = Math.max(0, 1.0 - distNum / 50.0);
  const validUrgency = ['Critical', 'High', 'Normal'].includes(requestDoc.urgency) ? requestDoc.urgency : 'Normal';
  const urgencyRatio = validUrgency === 'Critical' ? 1.0 : validUrgency === 'High' ? 0.6 : 0.3;
  const responseProbability = Math.max(0.2, Math.min(1.0, donor.responseRate || 0.85));
  const availFeature = donor.isAvailable ? 1.0 : 0.0;
  const eligFeature = isEligible ? 1.0 : 0.0;

  const nnInput = [1.0, distanceRatio, availFeature, eligFeature, responseProbability, urgencyRatio];
  const rawPred = matcherNN.feedForward(nnInput).output[0];
  const aiMatchPercentage = Number.isFinite(rawPred)
    ? Math.max(0, Math.min(100, Math.round(rawPred * 100)))
    : null;

  const priorityTier = aiMatchPercentage === null
    ? 'Matched'
    : aiMatchPercentage >= 80
      ? 'Immediate Priority'
      : aiMatchPercentage >= 60
        ? 'High Priority'
        : 'Standard Match';

  return { aiMatchPercentage, priorityTier };
}

module.exports = {
  DEFAULT_MATCHING_RADIUS_KM,
  isValidGeoPoint,
  calculateDistanceKm,
  scoreDonorRequestMatch,
  findMatchedDonorsForRequest
};
