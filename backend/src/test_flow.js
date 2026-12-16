const mongoose = require('mongoose');
const User = require('./models/User');
const Request = require('./models/Request');
const Notification = require('./models/Notification');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET || 'lifelinksecretkey123';
const MONGO_URI = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/lifelink';

async function runTest() {
  console.log('🧪 STARTING E2E NOTIFICATION & BLOOD REQUEST FLOW TEST...\n');

  try {
    await mongoose.connect(MONGO_URI);
    console.log('✅ Connected to MongoDB.');

    // 1. Clean up old test data if present
    await User.deleteMany({ email: { $in: ['test_user_req@lifelink.ai', 'test_donor_rec@lifelink.ai'] } });
    await Request.deleteMany({ patientName: 'Test Patient Emergency' });

    // 2. Create User A (Requester)
    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash('password123', salt);

    const userA = new User({
      name: 'User A (Requester)',
      email: 'test_user_req@lifelink.ai',
      password: hashedPassword,
      role: 'User',
      bloodGroup: 'O+',
      phone: '+91 91234 56789',
      address: 'Banjara Hills, Hyderabad',
      location: { type: 'Point', coordinates: [78.4983, 17.4399] }
    });
    await userA.save();
    console.log(`✅ Created User A (Requester) with ID: ${userA._id}`);

    // 3. Create Donor B (Target Donor)
    const donorB = new User({
      name: 'Donor B (Savior)',
      email: 'test_donor_rec@lifelink.ai',
      password: hashedPassword,
      role: 'Donor',
      bloodGroup: 'O+',
      phone: '+91 98765 43210',
      address: 'Jubilee Hills, Hyderabad',
      location: { type: 'Point', coordinates: [78.4900, 17.4300] },
      isAvailable: true
    });
    await donorB.save();
    console.log(`✅ Created Donor B (Target Donor) with ID: ${donorB._id}`);

    // Generate JWT tokens
    const tokenA = jwt.sign({ id: userA._id, role: userA.role }, JWT_SECRET, { expiresIn: '1d' });
    const tokenB = jwt.sign({ id: donorB._id, role: donorB.role }, JWT_SECRET, { expiresIn: '1d' });

    // 4. Perform HTTP API Call: User A sends blood request to Donor B
    const API_BASE = 'http://127.0.0.1:5000/api';

    const sendRes = await fetch(`${API_BASE}/requests/send-to-donor`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenA}`
      },
      body: JSON.stringify({
        donorId: donorB._id,
        patientName: 'Test Patient Emergency',
        bloodGroup: 'O+',
        unitsRequired: 2,
        hospitalName: 'Apollo Speciality Hospital',
        contactPhone: '+91 91234 56789',
        urgency: 'Critical',
        additionalDetails: 'Patient requires urgent O+ blood for ICU surgery.',
        coordinates: [78.4983, 17.4399]
      })
    });

    const sendData = await sendRes.json();
    console.log('\n📩 SEND REQUEST RESPONSE:', sendData.success ? 'SUCCESS' : 'FAILED', sendData.message);
    if (!sendData.success) throw new Error(`Send request failed: ${sendData.message}`);

    const requestId = sendData.request._id;

    // 5. Verify Request and Notification created in MongoDB for Donor B
    const createdReq = await Request.findById(requestId);
    console.log(`\n🔍 MongoDB Request Verification:`);
    console.log(`   - Requester ID: ${createdReq.requester}`);
    console.log(`   - Target Donor ID: ${createdReq.targetDonor}`);
    console.log(`   - Status: ${createdReq.status}`);
    console.log(`   - Blood Group: ${createdReq.bloodGroup}`);
    console.log(`   - Units: ${createdReq.unitsRequired}`);

    if (createdReq.requester.toString() !== userA._id.toString()) throw new Error('Requester ID mismatch!');
    if (createdReq.targetDonor.toString() !== donorB._id.toString()) throw new Error('Target Donor ID mismatch!');

    // 6. Fetch Notifications for Donor B via API
    const notifResB = await fetch(`${API_BASE}/notifications`, {
      headers: { Authorization: `Bearer ${tokenB}` }
    });
    const notifDataB = await notifResB.json();
    console.log('\n🔔 DONOR B NOTIFICATIONS API:');
    console.log(`   - Unread Count: ${notifDataB.unreadCount}`);
    console.log(`   - Total Notifications: ${notifDataB.notifications.length}`);

    if (notifDataB.notifications.length === 0) throw new Error('Donor B received 0 notifications!');

    const incomingNotif = notifDataB.notifications[0];
    console.log(`   - Notification Title: "${incomingNotif.title}"`);
    console.log(`   - Notification Type: "${incomingNotif.type}"`);
    console.log(`   - Embedded Patient: "${incomingNotif.request?.patientName}"`);
    console.log(`   - Emergency Notes: "${incomingNotif.request?.additionalDetails}"`);

    // 7. Donor B responds ACCEPT to the incoming blood request
    const respondRes = await fetch(`${API_BASE}/requests/${requestId}/donor-respond`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenB}`
      },
      body: JSON.stringify({ action: 'accept' })
    });
    const respondData = await respondRes.json();
    console.log('\n❤️ DONOR B ACCEPT RESPONSE:', respondData.success ? 'SUCCESS' : 'FAILED', respondData.message);
    if (!respondData.success) throw new Error(`Accept failed: ${respondData.message}`);

    // 8. Verify Request status updated in MongoDB
    const updatedReq = await Request.findById(requestId);
    console.log(`\n🔍 Updated MongoDB Request Status: ${updatedReq.status}`);
    if (updatedReq.status !== 'Accepted') throw new Error('Request status is not Accepted!');

    // 9. Fetch Notifications for User A (Requester) to verify Acceptance Notification
    const notifResA = await fetch(`${API_BASE}/notifications`, {
      headers: { Authorization: `Bearer ${tokenA}` }
    });
    const notifDataA = await notifResA.json();
    console.log('\n🔔 USER A NOTIFICATIONS API:');
    console.log(`   - Total Notifications: ${notifDataA.notifications.length}`);
    if (notifDataA.notifications.length === 0) throw new Error('User A received 0 response notifications!');

    const acceptNotif = notifDataA.notifications[0];
    console.log(`   - Notification Title: "${acceptNotif.title}"`);
    console.log(`   - Message: "${acceptNotif.message}"`);

    // 10. Test REJECT Flow: User A sends second request to Donor B
    const sendRes2 = await fetch(`${API_BASE}/requests/send-to-donor`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenA}`
      },
      body: JSON.stringify({
        donorId: donorB._id,
        patientName: 'Test Patient Emergency 2',
        bloodGroup: 'O+',
        unitsRequired: 1,
        hospitalName: 'Care Hospital',
        contactPhone: '+91 91234 56789',
        urgency: 'Normal',
        additionalDetails: 'Secondary request for testing rejection flow.',
        coordinates: [78.4983, 17.4399]
      })
    });
    const sendData2 = await sendRes2.json();
    const requestId2 = sendData2.request._id;

    // Donor B REJECTS second request
    const rejectRes = await fetch(`${API_BASE}/requests/${requestId2}/donor-respond`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenB}`
      },
      body: JSON.stringify({ action: 'reject' })
    });
    const rejectData = await rejectRes.json();
    console.log('\n❌ DONOR B REJECT RESPONSE:', rejectData.success ? 'SUCCESS' : 'FAILED', rejectData.message);
    if (!rejectData.success) throw new Error(`Reject failed: ${rejectData.message}`);

    const rejectedReq = await Request.findById(requestId2);
    console.log(`   - Updated MongoDB Request Status: ${rejectedReq.status}`);
    if (rejectedReq.status !== 'Rejected') throw new Error('Request status is not Rejected!');

    // Fetch User A notifications again
    const notifResA2 = await fetch(`${API_BASE}/notifications`, {
      headers: { Authorization: `Bearer ${tokenA}` }
    });
    const notifDataA2 = await notifResA2.json();
    const rejectNotif = notifDataA2.notifications[0];
    console.log(`   - Rejection Notification Title: "${rejectNotif.title}"`);
    console.log(`   - Rejection Message: "${rejectNotif.message}"`);

    // Clean up test records
    await User.deleteMany({ email: { $in: ['test_user_req@lifelink.ai', 'test_donor_rec@lifelink.ai'] } });
    await Request.deleteMany({ patientName: { $regex: 'Test Patient Emergency' } });
    await Notification.deleteMany({ _id: { $in: [incomingNotif._id, acceptNotif._id, rejectNotif._id] } });

    console.log('\n🎉 ALL E2E ACCEPT & REJECT NOTIFICATION TESTS PASSED PERFECTLY!');
    await mongoose.disconnect();
    console.log('Done.');
  } catch (err) {
    console.error('\n❌ E2E TEST FAILED:', err.message);
    process.exit(1);
  }
}

runTest();
