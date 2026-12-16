/**
 * Safe role & DonorProfile migration inspector for LifeLink AI.
 * Default mode is DRY-RUN (read-only). Pass `--apply` only when ready to apply updates.
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const mongoose = require('mongoose');
const User = require('./models/User');
const DonorProfile = require('./models/DonorProfile');
const Request = require('./models/Request');
const { ROLES, normalizeRole } = require('./utils/roles');

async function run() {
  const applyChanges = process.argv.includes('--apply');
  const mongoUri = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/lifelink';
  await mongoose.connect(mongoUri);

  try {
    const users = await User.find({}).select('name email role bloodGroup phone address isAvailable location').lean();
    const plannedUserUpdates = [];

    for (const u of users) {
      const targetRole = normalizeRole(u.role);
      const issues = [];
      if (targetRole && u.role !== targetRole) {
        issues.push(`role '${u.role}' -> '${targetRole}'`);
      } else if (!targetRole) {
        issues.push(`unsupported role '${u.role}'`);
      }
      if (targetRole === ROLES.REQUEST_BLOOD_USER && u.isAvailable === true) {
        issues.push('REQUEST_BLOOD_USER has isAvailable=true (should be false)');
      }
      if (targetRole === ROLES.DONOR) {
        const existingProfile = await DonorProfile.findOne({ user: u._id }).lean();
        if (!existingProfile) {
          issues.push('missing synced DonorProfile document');
        }
      }
      if (issues.length > 0) {
        plannedUserUpdates.push({
          id: String(u._id),
          name: u.name,
          email: u.email,
          currentRole: u.role,
          targetRole: targetRole || null,
          issues
        });
      }

      if (applyChanges && targetRole) {
        const updateFields = { role: targetRole };
        if (targetRole === ROLES.REQUEST_BLOOD_USER) {
          updateFields.isAvailable = false;
        }
        await User.updateOne({ _id: u._id }, { $set: updateFields });
        if (targetRole === ROLES.DONOR && u.bloodGroup && u.phone && u.address) {
          await DonorProfile.findOneAndUpdate(
            { user: u._id },
            {
              $set: {
                bloodGroup: u.bloodGroup,
                phone: u.phone,
                address: u.address,
                location: u.location || { type: 'Point', coordinates: [0, 0] },
                isAvailable: Boolean(u.isAvailable)
              }
            },
            { upsert: true }
          );
        } else if (targetRole === ROLES.REQUEST_BLOOD_USER) {
          await DonorProfile.deleteOne({ user: u._id });
        }
      }
    }

    const userIds = new Set(users.map((u) => String(u._id)));
    const allReqs = await Request.find({}).select('patientName requester acceptedDonor status hospitalName').lean();
    const orphanedRequests = allReqs.filter((r) => r.requester && !userIds.has(String(r.requester)));

    console.log(JSON.stringify({
      mode: applyChanges ? 'APPLIED' : 'DRY_RUN_READ_ONLY',
      totalUsers: users.length,
      recordsNeedingMigration: plannedUserUpdates,
      orphanedRequests: orphanedRequests.map((r) => ({
        id: String(r._id),
        patientName: r.patientName,
        requesterId: String(r.requester),
        status: r.status,
        hospitalName: r.hospitalName
      }))
    }, null, 2));
  } finally {
    await mongoose.disconnect();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
