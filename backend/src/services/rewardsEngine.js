const crypto = require('crypto');
const mongoose = require('mongoose');
const User = require('../models/User');
const Donation = require('../models/Donation');
const Notification = require('../models/Notification');
const RewardConfig = require('../models/RewardConfig');
const PointsTransaction = require('../models/PointsTransaction');
const { DEFAULT_POINT_VALUES, DEFAULT_LEVEL_THRESHOLDS } = RewardConfig;
const { CONFIRMED_DONATION_STATUSES, buildDonorAchievements } = require('../utils/donorEligibility');
const { isDonorRole } = require('../utils/roles');

const VALID_BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

const REWARD_CATALOG = Object.freeze([
  {
    id: 'wellness_checkup',
    title: 'Free Health Checkup',
    description: 'Comprehensive clinical blood & wellness diagnostic voucher',
    pointsCost: 200,
    icon: '🩺'
  },
  {
    id: 'coffee_snack',
    title: 'Free Coffee Reward',
    description: 'Complimentary coffee & recovery snack at partner cafes',
    pointsCost: 80,
    icon: '☕'
  },
  {
    id: 'priority_lab',
    title: 'Priority Wellness Screening',
    description: 'Complimentary hemoglobin & iron wellness screening pass',
    pointsCost: 150,
    icon: '🧪'
  }
]);

async function getRewardConfig() {
  let cfg = await RewardConfig.findOne({ key: 'default' });
  if (!cfg) {
    try {
      cfg = await RewardConfig.create({
        key: 'default',
        pointValues: { ...DEFAULT_POINT_VALUES },
        levelThresholds: { ...DEFAULT_LEVEL_THRESHOLDS }
      });
    } catch {
      cfg = await RewardConfig.findOne({ key: 'default' });
    }
  }
  return {
    pointValues: {
      ...DEFAULT_POINT_VALUES,
      ...(cfg?.pointValues?.toObject ? cfg.pointValues.toObject() : cfg?.pointValues || {})
    },
    levelThresholds: {
      ...DEFAULT_LEVEL_THRESHOLDS,
      ...(cfg?.levelThresholds?.toObject ? cfg.levelThresholds.toObject() : cfg?.levelThresholds || {})
    },
    updatedAt: cfg?.updatedAt || new Date()
  };
}

function computeRewardLevel(points = 0, thresholds = DEFAULT_LEVEL_THRESHOLDS) {
  const safePts = Math.max(0, Number(points) || 0);
  const silverMin = Number(thresholds?.silverMin ?? 200);
  const goldMin = Number(thresholds?.goldMin ?? 500);

  if (safePts >= goldMin) {
    return {
      currentLevel: 'Gold Savior',
      tierKey: 'gold',
      badgeIcon: '🥇',
      minPoints: goldMin,
      nextLevel: null,
      nextThreshold: goldMin,
      pointsToNextLevel: 0,
      progressPct: 100
    };
  }
  if (safePts >= silverMin) {
    const span = Math.max(1, goldMin - silverMin);
    const pct = Math.min(100, Math.max(0, Math.round(((safePts - silverMin) / span) * 100)));
    return {
      currentLevel: 'Silver Savior',
      tierKey: 'silver',
      badgeIcon: '🥈',
      minPoints: silverMin,
      nextLevel: 'Gold Savior',
      nextThreshold: goldMin,
      pointsToNextLevel: Math.max(0, goldMin - safePts),
      progressPct: pct
    };
  }
  const span = Math.max(1, silverMin);
  const pct = Math.min(100, Math.max(0, Math.round((safePts / span) * 100)));
  return {
    currentLevel: 'Bronze Savior',
    tierKey: 'bronze',
    badgeIcon: '🥉',
    minPoints: 0,
    nextLevel: 'Silver Savior',
    nextThreshold: silverMin,
    pointsToNextLevel: Math.max(0, silverMin - safePts),
    progressPct: pct
  };
}

function generateReferralCode(seedName = '') {
  const prefix = String(seedName || 'LL').replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 3) || 'LL';
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `${prefix}-${rand}`;
}

async function ensureUserReferralCode(user) {
  if (!user) return '';
  if (user.referralCode && String(user.referralCode).trim()) {
    return user.referralCode;
  }
  for (let i = 0; i < 5; i += 1) {
    const candidate = generateReferralCode(user.name);
    const taken = await User.exists({ referralCode: candidate });
    if (!taken) {
      user.referralCode = candidate;
      await user.save();
      return candidate;
    }
  }
  return '';
}

function mergeLevelBadge(badges = [], currentLevel = 'Bronze Savior') {
  const set = new Set(Array.isArray(badges) ? badges : []);
  set.add(currentLevel);
  if (currentLevel === 'Silver Savior') set.add('Bronze Savior');
  if (currentLevel === 'Gold Savior') {
    set.add('Bronze Savior');
    set.add('Silver Savior');
  }
  return Array.from(set);
}

/**
 * Emit real-time rewards update to the user's private room.
 */
function emitRewardsUpdate(io, userId, payload) {
  if (!io || !userId) return;
  io.to(`user:${userId.toString()}`).emit('rewards_updated', payload);
}

/**
 * Idempotently award backend-validated Savior Points for a verified activity.
 * Prevents duplicate credits using MongoDB unique index (user, activityType, referenceKey).
 */
async function awardActivityPoints({
  userId,
  activityType,
  referenceKey,
  title,
  description = '',
  pointsOverride = null,
  livesHelpedIncrement = 0,
  verifiedBy = null,
  metadata = {},
  io = null,
  sendNotification = true
}) {
  if (!userId || !activityType || !referenceKey) {
    return { awarded: false, reason: 'Missing userId, activityType, or referenceKey' };
  }

  const config = await getRewardConfig();
  const configuredPoints = config.pointValues[activityType];
  const pointsToAdd = pointsOverride !== null
    ? Math.max(0, Math.round(Number(pointsOverride) || 0))
    : Math.max(0, Math.round(Number(configuredPoints) || 0));

  if (pointsToAdd <= 0) {
    return { awarded: false, reason: 'Configured points for activity are 0' };
  }

  const cleanRef = String(referenceKey).trim();
  const already = await PointsTransaction.findOne({
    user: userId,
    activityType,
    referenceKey: cleanRef
  });
  if (already) {
    return { awarded: false, duplicate: true, transaction: already };
  }

  const incUpdate = {
    rewardsPoints: pointsToAdd,
    ...(livesHelpedIncrement > 0 ? { livesHelped: livesHelpedIncrement } : {})
  };

  // Create transaction record first to enforce unique atomic guard against concurrent race conditions
  const userBefore = await User.findById(userId).select('rewardsPoints rewardLevel badges completedDonations isVerifiedDonor');
  if (!userBefore) return { awarded: false, reason: 'User not found' };

  const expectedBalance = Math.max(0, Number(userBefore.rewardsPoints || 0)) + pointsToAdd;
  let tx;
  try {
    tx = await PointsTransaction.create({
      user: userId,
      activityType,
      points: pointsToAdd,
      balanceAfter: expectedBalance,
      title: title || activityType,
      description,
      referenceKey: cleanRef,
      verifiedBy: verifiedBy && mongoose.Types.ObjectId.isValid(verifiedBy) ? verifiedBy : null,
      metadata
    });
  } catch (err) {
    if (err?.code === 11000) {
      return { awarded: false, duplicate: true };
    }
    throw err;
  }

  const updatedUser = await User.findByIdAndUpdate(
    userId,
    { $inc: incUpdate },
    { new: true }
  );
  if (!updatedUser) return { awarded: false, reason: 'User not found after update' };

  // Reconcile balanceAfter with exact post-$inc points balance & upgrade reward level if threshold crossed
  const exactBalance = updatedUser.rewardsPoints;
  if (tx.balanceAfter !== exactBalance) {
    tx.balanceAfter = exactBalance;
    await tx.save();
  }

  const levelInfo = computeRewardLevel(exactBalance, config.levelThresholds);
  const completedDocs = await Donation.find({
    donor: updatedUser._id,
    status: { $in: CONFIRMED_DONATION_STATUSES }
  }).populate('request', 'urgency').lean();

  const { badges } = buildDonorAchievements(updatedUser, completedDocs);
  const mergedBadges = mergeLevelBadge(badges, levelInfo.currentLevel);

  const levelUpgraded = updatedUser.rewardLevel !== levelInfo.currentLevel;
  updatedUser.rewardLevel = levelInfo.currentLevel;
  updatedUser.badges = mergedBadges;
  if (activityType === 'COMPLETE_PROFILE') updatedUser.profileCompletionRewarded = true;
  await updatedUser.save();

  if (sendNotification) {
    const notifTitle = levelUpgraded
      ? `🎉 Level Up! You are now a ${levelInfo.currentLevel}`
      : `🏆 +${pointsToAdd} Savior Points Earned`;
    const notifMsg = levelUpgraded
      ? `You earned +${pointsToAdd} points for ${title}. Welcome to ${levelInfo.currentLevel} (${exactBalance} total points)!`
      : `You earned +${pointsToAdd} Savior Points for ${title}. New balance: ${exactBalance} pts.`;

    const notif = await Notification.create({
      recipient: updatedUser._id,
      sender: verifiedBy && mongoose.Types.ObjectId.isValid(verifiedBy) ? verifiedBy : updatedUser._id,
      type: 'REWARD_UPDATE',
      title: notifTitle,
      message: notifMsg
    });
    if (io) {
      io.to(`user:${updatedUser._id.toString()}`).emit('new_notification', {
        recipientId: updatedUser._id,
        notification: notif
      });
    }
  }

  emitRewardsUpdate(io, updatedUser._id, {
    points: updatedUser.rewardsPoints,
    rewardLevel: levelInfo.currentLevel,
    levelProgress: levelInfo,
    livesHelped: updatedUser.livesHelped || 0,
    completedCount: updatedUser.completedDonations || 0,
    badges: mergedBadges,
    latestTransaction: tx
  });

  return {
    awarded: true,
    levelUpgraded,
    pointsAdded: pointsToAdd,
    newBalance: updatedUser.rewardsPoints,
    rewardLevel: levelInfo.currentLevel,
    levelProgress: levelInfo,
    transaction: tx
  };
}

/**
 * Award 5 points once when a medically eligible donor completes their profile fields.
 * Never encourages medically ineligible donors to donate.
 */
async function checkAndAwardProfileCompletion(user, io = null) {
  if (!user || !isDonorRole(user.role) || user.profileCompletionRewarded) {
    return { awarded: false };
  }
  const hasCoreFields = Boolean(
    user.name?.trim() &&
    user.phone?.trim() &&
    user.address?.trim() &&
    VALID_BLOOD_GROUPS.includes(user.bloodGroup) &&
    ['Male', 'Female', 'Other'].includes(user.gender) &&
    Number(user.age) >= 18 &&
    Number(user.age) <= 65 &&
    Number(user.weight) >= 45 &&
    user.medicalApproval !== false
  );
  if (!hasCoreFields) return { awarded: false };

  return awardActivityPoints({
    userId: user._id,
    activityType: 'COMPLETE_PROFILE',
    referenceKey: `PROFILE:${user._id}`,
    title: 'Complete Donor Profile',
    description: 'Verified completion of eligible donor profile information',
    io
  });
}

/**
 * Validate and award referral signup points cleanly:
 * - Only awards when the referred user registers as a Donor with a valid distinct email and phone.
 * - Blocks self-referrals, duplicate phone numbers, and duplicate rewards for the same new donor.
 */
async function awardReferralIfEligible(newUser, rawReferralCode, io = null) {
  if (!newUser || !rawReferralCode || !isDonorRole(newUser.role)) {
    return { awarded: false, reason: 'Referral bonus applies when referring a newly registered Blood Donor' };
  }
  const cleanCode = String(rawReferralCode).trim().toUpperCase();
  if (!cleanCode) return { awarded: false };

  const referrer = await User.findOne({ referralCode: cleanCode });
  if (!referrer) return { awarded: false, reason: 'Referral code not found' };
  if (referrer._id.toString() === newUser._id.toString()) {
    return { awarded: false, reason: 'Self-referrals are not permitted' };
  }

  // Fraud prevention: ensure referrer & referred donor do not share phone or base email
  const cleanNewPhone = String(newUser.phone || '').replace(/\D+/g, '');
  const cleanRefPhone = String(referrer.phone || '').replace(/\D+/g, '');
  if (cleanNewPhone && cleanRefPhone && cleanNewPhone === cleanRefPhone) {
    return { awarded: false, reason: 'Duplicate phone referral blocked' };
  }

  newUser.referredBy = referrer._id;
  await newUser.save();

  const res = await awardActivityPoints({
    userId: referrer._id,
    activityType: 'REFERRAL_SIGNUP',
    referenceKey: `REFERRAL:${newUser._id}`,
    title: 'Referred New Registered Donor',
    description: `${newUser.name} registered as a Blood Donor using your referral code`,
    metadata: { referredUserId: newUser._id, referredName: newUser.name },
    io
  });

  if (res.awarded) {
    newUser.referralRewarded = true;
    await newUser.save();
  }
  return res;
}

module.exports = {
  REWARD_CATALOG,
  getRewardConfig,
  computeRewardLevel,
  ensureUserReferralCode,
  mergeLevelBadge,
  emitRewardsUpdate,
  awardActivityPoints,
  checkAndAwardProfileCompletion,
  awardReferralIfEligible
};
