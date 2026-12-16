const Request = require('../models/Request');
const { isDonorRole } = require('./roles');
const Donation = require('../models/Donation');
const Notification = require('../models/Notification');

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const CONFIRMED_DONATION_STATUSES = ['Patient Confirmed', 'Completed'];

const DONATION_INTERVAL_CONFIG = {
  WholeBloodMaleDays: Number(process.env.WHOLE_BLOOD_MALE_DAYS) || 90,
  WholeBloodFemaleDays: Number(process.env.WHOLE_BLOOD_FEMALE_DAYS) || 120,
  WholeBloodDefaultDays: Number(process.env.WHOLE_BLOOD_DEFAULT_DAYS) || 90,
  PlateletsDays: Number(process.env.PLATELET_INTERVAL_DAYS) || 15,
  PlasmaDays: Number(process.env.PLASMA_INTERVAL_DAYS) || 15,
  DoubleRedCellsDays: Number(process.env.DOUBLE_RED_INTERVAL_DAYS) || 168
};

/**
 * Calculate configurable Indian blood donation waiting period (days) and next eligible date.
 * Indian NBTC / MoHFW whole-blood guidelines:
 *  - Male donors: at least 90 days after whole blood donation
 *  - Female donors: at least 120 days after whole blood donation
 *  - Platelets / Plasma / Double Red Cells use separate configurable component intervals.
 */
function getCooldownDays(gender, donationType = 'Whole Blood') {
  if (donationType === 'Platelets') {
    return DONATION_INTERVAL_CONFIG.PlateletsDays;
  }
  if (donationType === 'Plasma') {
    return DONATION_INTERVAL_CONFIG.PlasmaDays;
  }
  if (donationType === 'Double Red Cells') {
    return DONATION_INTERVAL_CONFIG.DoubleRedCellsDays;
  }
  if (gender === 'Female') return DONATION_INTERVAL_CONFIG.WholeBloodFemaleDays;
  if (gender === 'Male') return DONATION_INTERVAL_CONFIG.WholeBloodMaleDays;
  return DONATION_INTERVAL_CONFIG.WholeBloodDefaultDays;
}

function calculateNextEligibleDate(lastDonationDate, gender, donationType = 'Whole Blood') {
  if (!lastDonationDate) return null;
  const baseDate = new Date(lastDonationDate);
  if (Number.isNaN(baseDate.getTime())) return null;
  const cooldownDays = getCooldownDays(gender, donationType);
  return new Date(baseDate.getTime() + cooldownDays * MS_PER_DAY);
}

/**
 * Find any active donation commitment for a donor (One Donor - One Active Donation at a Time).
 */
async function getActiveDonationCommitment(donorId) {
  if (!donorId) return null;

  const activeReq = await Request.findOne({
    status: { $in: ['Accepted', 'Collected'] },
    $or: [
      { acceptedDonor: donorId },
      { 'acceptedDonors.donor': donorId },
      { targetDonor: donorId }
    ]
  })
    .select('patientName requester recipient bloodGroup hospitalName urgency status unitsRequired createdAt')
    .lean();

  if (activeReq) {
    return {
      type: 'request',
      id: activeReq._id,
      requesterId: activeReq.recipient || activeReq.requester,
      patientName: activeReq.patientName,
      bloodGroup: activeReq.bloodGroup,
      hospitalName: activeReq.hospitalName,
      urgency: activeReq.urgency,
      status: activeReq.status,
      units: activeReq.unitsRequired || 1,
      startedAt: activeReq.createdAt
    };
  }

  const activeAppointment = await Donation.findOne({
    donor: donorId,
    status: 'Scheduled'
  })
    .populate('hospital', 'name address phone')
    .select('hospital hospitalName donationDate bloodGroup donationType units status')
    .lean();

  if (activeAppointment) {
    return {
      type: 'appointment',
      id: activeAppointment._id,
      hospitalName: activeAppointment.hospitalName || activeAppointment.hospital?.name || 'Donation Center',
      bloodGroup: activeAppointment.bloodGroup,
      donationType: activeAppointment.donationType || 'Whole Blood',
      status: activeAppointment.status,
      donationDate: activeAppointment.donationDate,
      units: activeAppointment.units || 1
    };
  }

  return null;
}

/**
 * Evaluate a donor's real-time eligibility against Indian guidelines & active commitments.
 * Note: Optional profile fields (age === 0, weight === 0) produce warnings unless
 * strictProfileCheck is enabled (e.g. during explicit eligibility screening).
 */
async function evaluateDonorEligibility(donor, options = {}) {
  const now = options.now ? new Date(options.now) : new Date();
  const strictProfileCheck = Boolean(options.strictProfileCheck);
  const donationType = options.donationType || donor.lastDonationType || 'Whole Blood';
  const overrideAge = options.age !== undefined ? Number(options.age) : Number(donor.age || 0);
  const overrideWeight = options.weight !== undefined ? Number(options.weight) : Number(donor.weight || 0);
  const overrideGender = options.gender !== undefined ? options.gender : (donor.gender || '');
  const overrideLastDate = options.lastDonationDate !== undefined ? options.lastDonationDate : donor.lastDonationDate;
  const overrideMedicalApproval = options.medicalApproval !== undefined ? options.medicalApproval : (donor.medicalApproval !== false);

  const cooldownDays = getCooldownDays(overrideGender, donationType);
  const nextEligibleDate = calculateNextEligibleDate(overrideLastDate, overrideGender, donationType);

  const reasons = [];
  const warnings = [];

  // 1. One Active Donation at a Time check
  const activeCommitment = options.skipDbCommitmentCheck
    ? null
    : await getActiveDonationCommitment(donor._id || donor.id);

  if (activeCommitment) {
    reasons.push(
      activeCommitment.type === 'request'
        ? `Active donation commitment in progress for ${activeCommitment.patientName} at ${activeCommitment.hospitalName} (${activeCommitment.status}). Complete or cancel it before accepting another.`
        : `Scheduled donation appointment already active at ${activeCommitment.hospitalName}. Complete or cancel it before booking another.`
    );
  }

  const formatDdMmYyyy = (value) => {
    if (!value) return null;
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return null;
    const dd = String(d.getUTCDate()).padStart(2, '0');
    const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
    const yyyy = d.getUTCFullYear();
    return `${dd}/${mm}/${yyyy}`;
  };

  // 2. Cooldown waiting period check (Indian Guidelines: 90 days male / 120 days female)
  let isCooldownComplete = true;
  let daysRemaining = 0;
  let daysSinceLastDonation = null;
  let cooldownMessage = null;

  if (overrideLastDate) {
    const lastDateObj = new Date(overrideLastDate);
    if (!Number.isNaN(lastDateObj.getTime())) {
      daysSinceLastDonation = Math.floor((now.getTime() - lastDateObj.getTime()) / MS_PER_DAY);
      if (nextEligibleDate && now < nextEligibleDate) {
        isCooldownComplete = false;
        daysRemaining = Math.max(1, Math.ceil((nextEligibleDate.getTime() - now.getTime()) / MS_PER_DAY));
        const nextDdMmYyyy = formatDdMmYyyy(nextEligibleDate) || nextEligibleDate.toISOString().split('T')[0];
        cooldownMessage = `You have recently donated blood. Your next donation eligibility date is ${nextDdMmYyyy}. Please wait until your cooldown period is completed.`;
        reasons.unshift(cooldownMessage);
      }
    }
  }

  // 3. Medical approval & temporary deferral check
  let isMedicalApproved = overrideMedicalApproval;
  if (!isMedicalApproved) {
    reasons.push(donor.medicalApprovalNote || 'Pending medical approval from hospital staff.');
  }
  if (donor.deferredUntil && new Date(donor.deferredUntil) > now) {
    isMedicalApproved = false;
    reasons.push(`Temporarily deferred until ${new Date(donor.deferredUntil).toISOString().split('T')[0]}.`);
  }

  // 4. Age & Weight checks (Indian NBTC: Age 18-65, Weight >= 45 kg)
  let isAgeValid = true;
  if (overrideAge > 0) {
    if (overrideAge < 18 || overrideAge > 65) {
      isAgeValid = false;
      reasons.push(`Donor age (${overrideAge}) must be between 18 and 65 years per Indian guidelines.`);
    }
  } else if (strictProfileCheck) {
    isAgeValid = false;
    reasons.push('Please provide your age (18-65 years required).');
  } else {
    warnings.push('Age not yet verified in profile (18-65 years required).');
  }

  let isWeightValid = true;
  if (overrideWeight > 0) {
    if (overrideWeight < 45) {
      isWeightValid = false;
      reasons.push(`Donor weight (${overrideWeight} kg) must be at least 45 kg per Indian guidelines.`);
    }
  } else if (strictProfileCheck) {
    isWeightValid = false;
    reasons.push('Please provide your weight (>= 45 kg required).');
  } else {
    warnings.push('Weight not yet verified in profile (>= 45 kg required).');
  }

  const isPendingMedicalScreening = Boolean(
    overrideLastDate &&
    isCooldownComplete &&
    donor.pendingMedicalScreening === true &&
    options.staffScreeningCleared !== true
  );
  if (isPendingMedicalScreening) {
    reasons.push('Donation interval completed – pending medical screening by an authorized blood-centre professional.');
  }

  const isEligible =
    !activeCommitment &&
    isCooldownComplete &&
    !isPendingMedicalScreening &&
    isMedicalApproved &&
    isAgeValid &&
    isWeightValid;

  let statusLabel = 'Eligible to Donate';
  if (activeCommitment) {
    statusLabel = 'Active Donation in Progress';
  } else if (!isCooldownComplete) {
    statusLabel = `You can donate again in ${daysRemaining} days`;
  } else if (isPendingMedicalScreening) {
    statusLabel = 'Donation interval completed – pending medical screening';
  } else if (!isMedicalApproved) {
    statusLabel = 'Medical Approval Required';
  } else if (!isAgeValid || !isWeightValid) {
    statusLabel = 'Not Eligible (Health Criteria)';
  }

  const nextDateIso = nextEligibleDate ? nextEligibleDate.toISOString().split('T')[0] : null;
  const lastDonationDateFormatted = formatDdMmYyyy(overrideLastDate);
  const nextEligibleDateFormatted = formatDdMmYyyy(nextEligibleDate);
  const nextEligibilityDateText = nextEligibleDateFormatted ? `You can donate again on ${nextEligibleDateFormatted}` : null;
  const countdownMessage = !isCooldownComplete && daysRemaining > 0
    ? `You can donate again in ${daysRemaining} days.`
    : null;
  const daysRemainingText = !isCooldownComplete && daysRemaining > 0
    ? `You can donate again in ${daysRemaining} days.`
    : (isPendingMedicalScreening ? 'Donation interval completed – pending medical screening' : null);

  return {
    isEligible,
    statusLabel,
    hasActiveCommitment: Boolean(activeCommitment),
    activeCommitment,
    isCooldownComplete,
    pendingMedicalScreening: isPendingMedicalScreening,
    isMedicalApproved,
    isAgeValid,
    isWeightValid,
    donationType,
    cooldownDays,
    intervalConfig: DONATION_INTERVAL_CONFIG,
    gender: overrideGender || 'Unspecified (90-day standard)',
    lastDonationDate: overrideLastDate || null,
    lastDonationDateFormatted,
    nextEligibleDate,
    nextEligibleDateFormatted,
    cooldownMessage,
    countdownMessage,
    nextEligibilityDateText,
    daysRemainingText,
    daysSinceLastDonation,
    daysRemaining,
    reasons,
    warnings,
    canDetermineNextEligibility: Boolean(nextEligibleDate),
    reminder: nextEligibleDate
      ? !isCooldownComplete
        ? `You can donate again on ${nextEligibleDateFormatted || nextDateIso} (You can donate again in ${daysRemaining} days.)`
        : isPendingMedicalScreening
          ? 'Donation interval completed – pending medical screening'
          : `You can donate again on ${nextEligibleDateFormatted || nextDateIso} — medical screening cleared.`
      : 'Eligibility waiting interval cannot be calculated until a verified completed donation is recorded.'
  };
}

/**
 * Automatically update donor eligibility & availability when waiting period completes,
 * and send a persistent MongoDB + Socket.IO notification once per completed cycle.
 */
async function autoSyncDonorEligibility(donor, io = null) {
  if (!donor || !isDonorRole(donor.role)) return null;

  const evalResult = await evaluateDonorEligibility(donor);
  const now = new Date();
  let modified = false;

  // Keep persisted nextEligibleDate synced with Indian guideline calculation
  const calcNext = calculateNextEligibleDate(donor.lastDonationDate, donor.gender, donor.lastDonationType || 'Whole Blood');
  if (calcNext && (!donor.nextEligibleDate || Math.abs(new Date(donor.nextEligibleDate) - calcNext) > 60000)) {
    donor.nextEligibleDate = calcNext;
    modified = true;
  }

  const lastDate = donor.lastDonationDate ? new Date(donor.lastDonationDate) : null;
  const alreadyNotifiedForCycle =
    donor.eligibilityNotifiedForDate &&
    lastDate &&
    new Date(donor.eligibilityNotifiedForDate).getTime() >= lastDate.getTime();

  if (
    lastDate &&
    evalResult.isCooldownComplete &&
    !evalResult.hasActiveCommitment &&
    evalResult.isMedicalApproved &&
    evalResult.isAgeValid &&
    evalResult.isWeightValid &&
    !alreadyNotifiedForCycle
  ) {
    // Do NOT auto-clear medical screening or mark donor medically approved without staff review
    if (!donor.pendingMedicalScreening && (donor.autoPausedUntilEligible || donor.commitmentStatus === 'Cooldown')) {
      donor.isAvailable = true;
      donor.autoPausedUntilEligible = false;
      donor.commitmentStatus = 'Available';
    } else if (donor.commitmentStatus === 'Cooldown') {
      donor.commitmentStatus = 'MedicalHold';
    }
    donor.activeRequest = null;
    donor.reservedForRecipient = null;
    donor.eligibilityNotifiedForDate = lastDate;
    modified = true;
    await donor.save();

    const existingNotif = await Notification.findOne({
      recipient: donor._id,
      type: 'ELIGIBILITY_RESTORED',
      createdAt: { $gte: lastDate }
    });

    if (!existingNotif) {
      const notifMsg = donor.pendingMedicalScreening
        ? `Your ${evalResult.cooldownDays}-day recovery period is complete (Donation interval completed – pending medical screening by an authorized blood-centre professional).`
        : `Your ${evalResult.cooldownDays}-day Indian guideline recovery period is complete and medically cleared.`;
      const notif = new Notification({
        recipient: donor._id,
        type: 'ELIGIBILITY_RESTORED',
        title: donor.pendingMedicalScreening
          ? 'Donation Interval Completed – Pending Medical Screening'
          : 'You Are Eligible to Donate Blood Again!',
        message: notifMsg
      });
      await notif.save();

      if (io) {
        io.to(`user:${donor._id.toString()}`).emit('new_notification', {
          recipientId: donor._id,
          notification: notif
        });
        io.emit('donor_eligibility_updated', {
          donorId: donor._id,
          isEligible: evalResult.isEligible,
          pendingMedicalScreening: Boolean(donor.pendingMedicalScreening),
          isAvailable: donor.isAvailable
        });
      }
    }
  } else if (modified) {
    await donor.save();
  }

  return evalResult;
}

/**
 * Compute donor badges & structured achievements from real MongoDB records.
 */
function buildDonorAchievements(user, completedDonationDocs = []) {
  const completedCount = Math.max(user.completedDonations || 0, completedDonationDocs.length);
  const hasCriticalDonation = completedDonationDocs.some(
    (d) => d.request && d.request.urgency === 'Critical'
  );
  const badges = new Set(user.badges || []);

  if (completedCount >= 1) badges.add('First Savior');
  if (completedCount >= 3) badges.add('Bronze Life Saver');
  if (completedCount >= 5) badges.add('Silver Life Saver');
  if (completedCount >= 10) badges.add('Hero Donor');
  if (hasCriticalDonation) badges.add('Emergency Responder');
  if (user.isVerifiedDonor) badges.add('Verified Guardian');

  const catalog = [
    {
      id: 'first_savior',
      title: 'First Savior',
      description: 'Complete your first verified blood donation.',
      icon: '🏅',
      unlocked: badges.has('First Savior'),
      progress: Math.min(completedCount, 1),
      target: 1
    },
    {
      id: 'bronze_saver',
      title: 'Bronze Life Saver',
      description: 'Complete 3 verified blood donations.',
      icon: '🥉',
      unlocked: badges.has('Bronze Life Saver'),
      progress: Math.min(completedCount, 3),
      target: 3
    },
    {
      id: 'silver_saver',
      title: 'Silver Life Saver',
      description: 'Complete 5 verified blood donations.',
      icon: '🥈',
      unlocked: badges.has('Silver Life Saver'),
      progress: Math.min(completedCount, 5),
      target: 5
    },
    {
      id: 'hero_donor',
      title: 'Hero Donor',
      description: 'Complete 10 verified blood donations.',
      icon: '🥇',
      unlocked: badges.has('Hero Donor'),
      progress: Math.min(completedCount, 10),
      target: 10
    },
    {
      id: 'emergency_responder',
      title: 'Emergency Responder',
      description: 'Fulfill a Critical urgency emergency blood request.',
      icon: '🚨',
      unlocked: badges.has('Emergency Responder'),
      progress: badges.has('Emergency Responder') ? 1 : 0,
      target: 1
    },
    {
      id: 'verified_guardian',
      title: 'Verified Guardian',
      description: 'Get verified by an authorized hospital or blood bank.',
      icon: '🛡️',
      unlocked: Boolean(user.isVerifiedDonor) || badges.has('Verified Guardian'),
      progress: user.isVerifiedDonor ? 1 : 0,
      target: 1
    }
  ];

  return {
    badges: Array.from(badges),
    achievements: catalog
  };
}

/**
 * Compute AI Emergency Priority Score (0-100) for a blood request.
 */
function calculateEmergencyPriorityScore(request) {
  let score = 30;
  if (request.urgency === 'Critical') score += 45;
  else if (request.urgency === 'High') score += 25;
  else score += 5;

  const rareGroups = ['O-', 'AB-', 'A-', 'B-'];
  if (rareGroups.includes(request.bloodGroup)) score += 15;

  const units = Number(request.unitsRequired || 1);
  if (units >= 3) score += 10;
  else if (units === 2) score += 5;

  return Math.min(100, score);
}

module.exports = {
  MS_PER_DAY,
  CONFIRMED_DONATION_STATUSES,
  getCooldownDays,
  calculateNextEligibleDate,
  getActiveDonationCommitment,
  evaluateDonorEligibility,
  autoSyncDonorEligibility,
  buildDonorAchievements,
  calculateEmergencyPriorityScore
};
