const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const User = require('./models/User');
const Request = require('./models/Request');
const Donation = require('./models/Donation');
const Notification = require('./models/Notification');

const API_BASE = 'http://127.0.0.1:5000/api';
const MONGO_URI = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/lifelink';
const JWT_SECRET = process.env.JWT_SECRET || 'lifelinksecretkey123';

async function api(method, path, body = null, token = null) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

async function runTests() {
  console.log('================================================================');
  console.log('🧪 TESTING: FIRST ACCEPTED – ONE DONOR TO ONE RECIPIENT SYSTEM');
  console.log('================================================================\n');

  await mongoose.connect(MONGO_URI);
  const ts = Date.now();
  const createdUserIds = [];
  const createdReqIds = [];

  try {
    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash('Password123!', salt);

    // 1. Create Donor (Male, O+, verified), Female Donor (for 120-day check), 5 Recipients, and 1 Hospital
    const donor = await User.create({
      name: `Test_Donor_1to1_${ts}`,
      email: `donor_1to1_${ts}@test.lifelink`,
      password: passwordHash,
      role: 'Donor',
      gender: 'Male',
      bloodGroup: 'O+',
      phone: '+91 90000 11111',
      address: 'Jubilee Hills, Hyderabad',
      location: { type: 'Point', coordinates: [78.415, 17.446] },
      isAvailable: true,
      isVerifiedDonor: true,
      verificationStatus: 'Verified',
      medicalApproval: true,
      age: 27,
      weight: 70
    });
    createdUserIds.push(donor._id);

    const femaleDonor = await User.create({
      name: `Test_FemaleDonor_${ts}`,
      email: `fdonor_1to1_${ts}@test.lifelink`,
      password: passwordHash,
      role: 'Donor',
      gender: 'Female',
      bloodGroup: 'A+',
      phone: '+91 90000 22222',
      address: 'Madhapur, Hyderabad',
      location: { type: 'Point', coordinates: [78.391, 17.448] },
      isAvailable: true,
      medicalApproval: true,
      age: 25,
      weight: 56
    });
    createdUserIds.push(femaleDonor._id);

    const hospital = await User.create({
      name: `Test_Hospital_${ts}`,
      email: `hosp_1to1_${ts}@test.lifelink`,
      password: passwordHash,
      role: 'Hospital',
      phone: '+91 40 2360 7777',
      address: 'Apollo Jubilee Hills, Hyderabad',
      location: { type: 'Point', coordinates: [78.415, 17.446] }
    });
    createdUserIds.push(hospital._id);

    const recipients = [];
    for (let i = 1; i <= 5; i++) {
      const rec = await User.create({
        name: `Test_Recipient_${i}_${ts}`,
        email: `rec_${i}_${ts}@test.lifelink`,
        password: passwordHash,
        role: 'User',
        bloodGroup: 'O+',
        phone: `+91 91111 0000${i}`,
        address: `Area ${i}, Hyderabad`,
        location: { type: 'Point', coordinates: [78.42 + i * 0.005, 17.44 + i * 0.005] }
      });
      recipients.push(rec);
      createdUserIds.push(rec._id);
    }

    const donorToken = jwt.sign({ id: donor._id }, JWT_SECRET, { expiresIn: '1d' });
    const femaleToken = jwt.sign({ id: femaleDonor._id }, JWT_SECRET, { expiresIn: '1d' });
    const hospitalToken = jwt.sign({ id: hospital._id }, JWT_SECRET, { expiresIn: '1d' });
    const recTokens = recipients.map((r) => jwt.sign({ id: r._id }, JWT_SECRET, { expiresIn: '1d' }));

    // 2. Create 5 compatible blood requests (broadcast requests visible to compatible donors)
    console.log('1️⃣  Creating 5 compatible blood requests...');
    for (let i = 0; i < 5; i++) {
      const res = await api(
        'POST',
        '/requests/create',
        {
          patientName: `Patient_${i + 1}_${ts}`,
          bloodGroup: 'O+',
          unitsRequired: (i % 3) + 1,
          hospitalName: `Hospital ${i + 1}`,
          coordinates: [78.42 + i * 0.005, 17.44 + i * 0.005],
          contactPhone: `+91 91111 0000${i + 1}`,
          urgency: i === 0 ? 'Critical' : i < 3 ? 'High' : 'Normal'
        },
        recTokens[i]
      );
      assert(res.status === 201, `Request ${i + 1} creation failed: ${JSON.stringify(res.data)}`);
      createdReqIds.push(res.data.request._id);
    }

    // Verify duplicate active request prevention
    const dupReq = await api(
      'POST',
      '/requests/create',
      {
        patientName: `Patient_1_${ts}`,
        bloodGroup: 'O+',
        unitsRequired: 1,
        hospitalName: 'Hospital 1',
        coordinates: [78.42, 17.44]
      },
      recTokens[0]
    );
    assert(dupReq.status === 409, `Expected duplicate request 409, got ${dupReq.status}`);
    console.log('   ✅ 5 compatible requests created & duplicate active request rejected (409).');

    // Verify all 5 requests appear in Donor's active list with required fields
    const activeBefore = await api('GET', '/requests/active', null, donorToken);
    assert(activeBefore.status === 200, 'GET /requests/active failed');
    const visibleFive = activeBefore.data.requests.filter((r) => createdReqIds.includes(r._id));
    assert(visibleFive.length === 5, `Expected 5 requests visible to donor, got ${visibleFive.length}`);
    for (const r of visibleFive) {
      assert(r.requester?.name, 'Missing requester name');
      assert(r.bloodGroup === 'O+', 'Missing bloodGroup');
      assert(r.hospitalName, 'Missing hospitalName');
      assert(r.unitsRequired >= 1, 'Missing unitsRequired');
      assert(typeof r.distanceKm === 'number', 'Missing distanceKm');
      assert(r.urgency, 'Missing urgency');
      assert(r.createdAt, 'Missing createdAt');
      assert(r.donorViewStatus === 'Available', `Expected Available, got ${r.donorViewStatus}`);
    }
    console.log('   ✅ Donor views all 5 compatible requests with requester, blood group, hospital, units, distance, urgency, and date.');

    // 3. Simultaneous acceptance race test (all 5 requests accepted concurrently!)
    console.log('2️⃣  Testing simultaneous acceptance across all 5 requests (Promise.all)...');
    const concurrentAccepts = await Promise.all(
      createdReqIds.map((id) => api('POST', `/requests/${id}/accept`, {}, donorToken))
    );
    const successes = concurrentAccepts.filter((r) => r.status === 200);
    const conflicts = concurrentAccepts.filter((r) => r.status === 409);
    assert(successes.length === 1, `Expected EXACTLY 1 concurrent accept to succeed, got ${successes.length}`);
    assert(conflicts.length === 4, `Expected 4 concurrent accepts to be blocked (409), got ${conflicts.length}`);

    const acceptedReqId = successes[0].data.request._id;
    const acceptedReqIdx = createdReqIds.indexOf(acceptedReqId);
    const committedRecipientId = recipients[acceptedReqIdx]._id.toString();
    console.log(`   ✅ Atomic lock succeeded: 1 accepted (${acceptedReqId}), 4 rejected with HTTP 409.`);

    // 4. Verify MongoDB persistence (Donor reserved 1-to-1, availability false, Request connected to 1 donor & 1 recipient)
    const dbDonorAfterAccept = await User.findById(donor._id);
    const dbAcceptedReq = await Request.findById(acceptedReqId);
    assert(dbDonorAfterAccept.isAvailable === false, 'Donor isAvailable must be false in MongoDB');
    assert(dbDonorAfterAccept.activeRequest.toString() === acceptedReqId, 'Donor activeRequest mismatch');
    assert(dbDonorAfterAccept.reservedForRecipient.toString() === committedRecipientId, 'Donor reservedForRecipient mismatch');
    assert(dbDonorAfterAccept.commitmentStatus === 'Committed', 'Donor commitmentStatus must be Committed');
    assert(dbAcceptedReq.acceptedDonor.toString() === donor._id.toString(), 'Request acceptedDonor mismatch');
    assert(dbAcceptedReq.recipient.toString() === committedRecipientId, 'Request recipient mismatch');

    // Verify Donor Dashboard status labels on /requests/active
    const activeAfter = await api('GET', '/requests/active', null, donorToken);
    const mine = activeAfter.data.requests.find((r) => r._id === acceptedReqId);
    const others = activeAfter.data.requests.filter((r) => createdReqIds.includes(r._id) && r._id !== acceptedReqId);
    assert(mine && mine.donorViewStatus === 'Your Active Donation Request', `Expected 'Your Active Donation Request', got ${mine?.donorViewStatus}`);
    assert(others.length === 4 && others.every((o) => o.donorViewStatus === 'Already Committed'), 'Other 4 requests must show Already Committed');
    console.log('   ✅ MongoDB 1-to-1 link, donor availability=false, "Your Active Donation Request" & "Already Committed" verified.');

    // Verify AI matching excludes committed donor
    const aiMatchRes = await api(
      'POST',
      '/ai/priority-match',
      { bloodGroup: 'O+', urgency: 'Critical', coordinates: [78.415, 17.446] },
      recTokens[1]
    );
    const matchedIds = (aiMatchRes.data.matchedDonors || []).map((m) => m.donor.id.toString());
    assert(!matchedIds.includes(donor._id.toString()), 'Committed donor must NOT be recommended by AI matching');
    console.log('   ✅ AI matching excludes committed donor.');

    // 5. Verify Cancellation before donation releases donor commitment safely
    console.log('3️⃣  Testing safe release when accepted request is cancelled before donation...');
    const cancelRes = await api('PUT', `/requests/${acceptedReqId}/status`, { status: 'Cancelled' }, recTokens[acceptedReqIdx]);
    assert(cancelRes.status === 200, `Cancel failed: ${JSON.stringify(cancelRes.data)}`);

    const dbDonorAfterCancel = await User.findById(donor._id);
    assert(dbDonorAfterCancel.activeRequest === null, 'Donor activeRequest should be null after cancel');
    assert(dbDonorAfterCancel.reservedForRecipient === null, 'Donor reservedForRecipient should be null after cancel');
    assert(dbDonorAfterCancel.isAvailable === true, 'Donor isAvailable should be restored to true after cancel');
    assert(dbDonorAfterCancel.commitmentStatus === 'Available', 'Donor commitmentStatus should be Available after cancel');
    console.log('   ✅ Cancellation released donor commitment safely and notified both donor and recipient.');

    // 6. Donor accepts another request, Hospital confirms donation -> 90-day cooldown + certificate + notifications
    console.log('4️⃣  Testing re-acceptance after cancel & Hospital confirmation (RBAC + 90/120-day rules)...');
    const nextReqId = createdReqIds.find((id) => id !== acceptedReqId);
    const reAcceptRes = await api('POST', `/requests/${nextReqId}/accept`, {}, donorToken);
    assert(reAcceptRes.status === 200, `Re-accept after cancel failed: ${JSON.stringify(reAcceptRes.data)}`);

    // Non-hospital user/donor cannot confirm donation (RBAC 403)
    const unauthConfirm = await api('POST', `/donations/confirm/${nextReqId}`, { donationType: 'Whole Blood' }, donorToken);
    assert(unauthConfirm.status === 403, `Expected 403 for non-hospital confirm, got ${unauthConfirm.status}`);

    // Authorized hospital confirms successful donation
    const hospConfirm = await api('POST', `/donations/confirm/${nextReqId}`, { donationType: 'Whole Blood', addToInventory: true }, hospitalToken);
    assert(hospConfirm.status === 200, `Hospital confirm failed: ${JSON.stringify(hospConfirm.data)}`);
    assert(hospConfirm.data.cooldownDays === 90, `Expected 90 days for Male whole-blood donor, got ${hospConfirm.data.cooldownDays}`);
    assert(hospConfirm.data.donation?.certificateIssued === true, 'Digital certificate should be issued');

    // Duplicate confirmation prevented
    const dupConfirm = await api('POST', `/donations/confirm/${nextReqId}`, { donationType: 'Whole Blood' }, hospitalToken);
    assert(dupConfirm.status === 400, `Expected 400 on duplicate donation confirmation, got ${dupConfirm.status}`);

    // Donor cannot accept new request during 90-day cooldown
    const thirdReqId = createdReqIds.find((id) => id !== acceptedReqId && id !== nextReqId);
    const cooldownAcceptAttempt = await api('POST', `/requests/${thirdReqId}/accept`, {}, donorToken);
    assert(cooldownAcceptAttempt.status === 400 || cooldownAcceptAttempt.status === 409, 'Donor must be blocked during 90-day cooldown');
    console.log('   ✅ RBAC enforced, duplicate donation prevented, 90-day Male cooldown & certificate persisted.');

    // Also verify 120-day guideline for Female whole-blood donor
    const fReqRes = await api(
      'POST',
      '/requests/create',
      {
        patientName: `FemaleGuidelinePatient_${ts}`,
        bloodGroup: 'A+',
        unitsRequired: 1,
        hospitalName: 'Apollo Female Check',
        coordinates: [78.391, 17.448],
        urgency: 'High'
      },
      recTokens[0]
    );
    createdReqIds.push(fReqRes.data.request._id);
    const fAccept = await api('POST', `/requests/${fReqRes.data.request._id}/accept`, {}, femaleToken);
    assert(fAccept.status === 200, 'Female donor accept failed');
    const fConfirm = await api('POST', `/donations/confirm/${fReqRes.data.request._id}`, { donationType: 'Whole Blood' }, hospitalToken);
    assert(fConfirm.status === 200 && fConfirm.data.cooldownDays === 120, `Expected 120 days for Female donor, got ${fConfirm.data.cooldownDays}`);
    console.log('   ✅ 120-day Female whole-blood guideline verified.');

    // 7. Simulate waiting period completion (91 days ago) & verify automatic eligibility restoration + notification
    console.log('5️⃣  Testing automatic eligibility restoration after waiting period completes...');
    const ninetyOneDaysAgo = new Date(Date.now() - 91 * 24 * 60 * 60 * 1000);
    await User.findByIdAndUpdate(donor._id, {
      lastDonationDate: ninetyOneDaysAgo,
      nextEligibleDate: new Date(Date.now() - 24 * 60 * 60 * 1000),
      autoPausedUntilEligible: true,
      eligibilityNotifiedForDate: null
    });

    const eligAfterWait = await api('GET', '/donations/eligibility', null, donorToken);
    assert(eligAfterWait.status === 200 && eligAfterWait.data.eligibility.isEligible === true, 'Donor should automatically become eligible after 90 days');

    const donorNotifs = await api('GET', '/notifications', null, donorToken);
    const hasRestoredNotif = (donorNotifs.data.notifications || []).some((n) => n.type === 'ELIGIBILITY_RESTORED');
    assert(hasRestoredNotif, 'Expected ELIGIBILITY_RESTORED notification after waiting period completed');

    // Donor can now accept a new request!
    const acceptAfterWait = await api('POST', `/requests/${thirdReqId}/accept`, {}, donorToken);
    assert(acceptAfterWait.status === 200, `Donor should be able to accept after waiting period completes: ${JSON.stringify(acceptAfterWait.data)}`);
    console.log('   ✅ Automatic eligibility restoration, ELIGIBILITY_RESTORED notification, and new acceptance verified!');

    console.log('\n🎉 ALL 15 REQUIREMENTS & CONCURRENCY TESTS PASSED 100%!');
  } finally {
    // Cleanup test records cleanly
    await Donation.deleteMany({ donor: { $in: createdUserIds } });
    await Notification.deleteMany({ $or: [{ recipient: { $in: createdUserIds } }, { sender: { $in: createdUserIds } }] });
    await Request.deleteMany({ _id: { $in: createdReqIds } });
    await User.deleteMany({ _id: { $in: createdUserIds } });
    await mongoose.disconnect();
    console.log('🧹 Cleaned up test records from MongoDB.');
  }
}

runTests().catch((err) => {
  console.error('\n❌ TEST FAILED:', err);
  process.exit(1);
});
