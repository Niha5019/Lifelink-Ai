const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const http = require('http');

const BASE_URL = 'http://127.0.0.1:5000/api';

function request(method, path, data = null, token = null) {
  return new Promise((resolve, reject) => {
    const url = new URL(BASE_URL + path);
    const postData = data ? JSON.stringify(data) : null;

    const options = {
      hostname: url.hostname,
      port: url.port,
      path: url.pathname + url.search,
      method: method,
      headers: {
        'Content-Type': 'application/json',
      }
    };

    if (postData) {
      options.headers['Content-Length'] = Buffer.byteLength(postData);
    }
    if (token) {
      options.headers['Authorization'] = `Bearer ${token}`;
    }

    const req = http.request(options, (res) => {
      let body = '';
      res.on('data', (chunk) => body += chunk);
      res.on('end', () => {
        try {
          const parsed = body ? JSON.parse(body) : {};
          resolve({ status: res.statusCode, headers: res.headers, data: parsed });
        } catch (e) {
          resolve({ status: res.statusCode, headers: res.headers, raw: body });
        }
      });
    });

    req.on('error', (err) => reject(err));

    if (postData) {
      req.write(postData);
    }
    req.end();
  });
}

async function runTests() {
  console.log('====================================================');
  console.log('🧪 RUNNING LIFELINK AI ROLE-BASED ACTION TESTS');
  console.log('====================================================\n');

  const timestamp = Date.now();
  const userCreds = {
    name: 'Test Regular User',
    email: `test_user_${timestamp}@lifelink.ai`,
    password: 'Password123!',
    bloodGroup: 'B+',
    role: 'User',
    address: '123 Health Ave, Hyderabad',
    coordinates: [78.4867, 17.3850],
    phone: '9123456780'
  };

  const donor1Creds = {
    name: 'Test Donor One',
    email: `test_donor1_${timestamp}@lifelink.ai`,
    password: 'Password123!',
    bloodGroup: 'O+',
    role: 'Donor',
    address: '456 Donor Blvd, Hyderabad',
    coordinates: [78.4870, 17.3860],
    phone: '9123456781'
  };

  const donor2Creds = {
    name: 'Test Donor Two',
    email: `test_donor2_${timestamp}@lifelink.ai`,
    password: 'Password123!',
    bloodGroup: 'A+',
    role: 'Donor',
    address: '789 Care Lane, Hyderabad',
    coordinates: [78.4880, 17.3870],
    phone: '9123456782'
  };

  // 1. REGISTER ACCOUNTS
  console.log('1️⃣  Registering User and Donor accounts...');
  const regUser = await request('POST', '/auth/register', userCreds);
  if (regUser.status !== 201) throw new Error(`User register failed: ${JSON.stringify(regUser.data)}`);
  const userToken = regUser.data.token;
  const userId = regUser.data.user._id || regUser.data.user.id;
  console.log(`   ✅ User registered: ID = ${userId}, Role = ${regUser.data.user.role}`);

  const regDonor1 = await request('POST', '/auth/register', donor1Creds);
  if (regDonor1.status !== 201) throw new Error(`Donor1 register failed: ${JSON.stringify(regDonor1.data)}`);
  const donor1Token = regDonor1.data.token;
  const donor1Id = regDonor1.data.user._id || regDonor1.data.user.id;
  console.log(`   ✅ Donor 1 registered: ID = ${donor1Id}, Role = ${regDonor1.data.user.role}`);

  const regDonor2 = await request('POST', '/auth/register', donor2Creds);
  if (regDonor2.status !== 201) throw new Error(`Donor2 register failed: ${JSON.stringify(regDonor2.data)}`);
  const donor2Token = regDonor2.data.token;
  const donor2Id = regDonor2.data.user._id || regDonor2.data.user.id;
  console.log(`   ✅ Donor 2 registered: ID = ${donor2Id}, Role = ${regDonor2.data.user.role}\n`);

  // 2. USER SENDS REQUEST TO DONOR 1
  console.log('2️⃣  User sends targeted blood request to Donor 1...');
  const requestPayload = {
    donorId: donor1Id,
    patientName: 'Alice Patient',
    bloodGroup: 'O+',
    units: 2,
    urgency: 'High',
    hospital: 'Apex Heart Institute',
    latitude: 17.3850,
    longitude: 78.4867,
    contactPhone: '9123456780',
    notes: 'Urgent surgery'
  };
  const sendRes = await request('POST', '/requests/send-to-donor', requestPayload, userToken);
  if (sendRes.status !== 201) throw new Error(`Send request failed: ${JSON.stringify(sendRes.data)}`);
  const bloodRequestId = sendRes.data.request._id;
  console.log(`   ✅ Blood request created: Request ID = ${bloodRequestId}`);
  console.log(`   Target Donor: ${sendRes.data.request.targetDonor}`);
  console.log(`   Status: ${sendRes.data.request.status}\n`);

  // 3. VERIFY DATA ISOLATION & VISIBILITY
  console.log('3️⃣  Verifying Data Visibility & Isolation in /api/requests/active...');
  
  // Donor 1 should see it
  const d1Active = await request('GET', '/requests/active', null, donor1Token);
  const d1List = d1Active.data.requests || d1Active.data;
  const d1Find = Array.isArray(d1List) ? d1List.find(r => r._id === bloodRequestId) : null;
  if (!d1Find) throw new Error('Donor 1 failed to see assigned request in active requests!');
  console.log(`   ✅ Donor 1 sees assigned request (Status: ${d1Find.status})`);

  // Donor 2 should NOT see it
  const d2Active = await request('GET', '/requests/active', null, donor2Token);
  const d2List = d2Active.data.requests || d2Active.data;
  const d2Find = Array.isArray(d2List) ? d2List.find(r => r._id === bloodRequestId) : null;
  if (d2Find) throw new Error('DATA LEAK: Donor 2 saw a request assigned specifically to Donor 1!');
  console.log(`   ✅ Donor 2 DOES NOT see Donor 1's private request (Clean Isolation)`);

  // Requester (User) should see their own request
  const uActive = await request('GET', '/requests/active', null, userToken);
  const uList = uActive.data.requests || uActive.data;
  const uFind = Array.isArray(uList) ? uList.find(r => r._id === bloodRequestId) : null;
  if (!uFind) throw new Error('Requester (User) failed to see their own request!');
  console.log(`   ✅ User sees their sent request (Status: ${uFind.status})\n`);

  // 4. VERIFY ROLE AUTHORIZATION (USER CANNOT ACCEPT/REJECT)
  console.log('4️⃣  Testing Backend Authorization: Non-Donor / Unauthorized actions...');
  
  // User attempts to accept/reject
  const userAcceptAttempt = await request('POST', `/requests/${bloodRequestId}/donor-respond`, { action: 'accept' }, userToken);
  if (userAcceptAttempt.status !== 403) {
    throw new Error(`SECURITY BREACH: User was able to respond to request! Status: ${userAcceptAttempt.status}`);
  }
  console.log(`   ✅ User attempt to respond correctly rejected with HTTP 403: "${userAcceptAttempt.data.message || userAcceptAttempt.data.error}"`);

  // Donor 2 attempts to accept/reject Donor 1's request
  const d2AcceptAttempt = await request('POST', `/requests/${bloodRequestId}/donor-respond`, { action: 'accept' }, donor2Token);
  if (d2AcceptAttempt.status !== 403) {
    throw new Error(`SECURITY BREACH: Donor 2 was able to respond to Donor 1\'s request! Status: ${d2AcceptAttempt.status}`);
  }
  console.log(`   ✅ Donor 2 attempt to respond correctly rejected with HTTP 403: "${d2AcceptAttempt.data.message || d2AcceptAttempt.data.error}"\n`);

  // 5. DONOR 1 ACCEPTS REQUEST
  console.log('5️⃣  Donor 1 responds with "accept"...');
  const d1Accept = await request('POST', `/requests/${bloodRequestId}/donor-respond`, { action: 'accept' }, donor1Token);
  if (d1Accept.status !== 200) {
    throw new Error(`Donor 1 accept failed: ${JSON.stringify(d1Accept.data)}`);
  }
  console.log(`   ✅ Donor 1 accepted successfully! Request status is now: "${d1Accept.data.request.status}"`);

  // Test re-accepting when already accepted
  const reAccept = await request('POST', `/requests/${bloodRequestId}/donor-respond`, { action: 'accept' }, donor1Token);
  if (![400, 409].includes(reAccept.status)) {
    throw new Error(`Expected 400 or 409 when responding to non-pending request, got: ${reAccept.status}`);
  }
  console.log(`   ✅ Duplicate response prevented with HTTP ${reAccept.status}: "${reAccept.data.message || reAccept.data.error}"\n`);

  // 6. REQUIREMENT 4: DONOR CAN ALSO REQUEST BLOOD WHEN IN NEED
  console.log('6️⃣  Requirement 4: Donor 1 needs blood and sends a blood request to Donor 2...');
  const donorRequestPayload = {
    donorId: donor2Id,
    patientName: 'Donor 1 Family Member',
    bloodGroup: 'A+',
    units: 1,
    urgency: 'High',
    hospital: 'Metro General Hospital',
    latitude: 17.3860,
    longitude: 78.4870,
    contactPhone: '9123456781',
    notes: 'Family emergency'
  };
  const donorSendRes = await request('POST', '/requests/send-to-donor', donorRequestPayload, donor1Token);
  if (donorSendRes.status !== 201) {
    throw new Error(`Donor request failed: ${JSON.stringify(donorSendRes.data)}`);
  }
  const d1SentReqId = donorSendRes.data.request._id;
  console.log(`   ✅ Donor 1 successfully created a blood request: Request ID = ${d1SentReqId}`);

  // Test that Requester (even though Donor 1 is a Donor) CANNOT respond to their own blood request!
  const selfRespondAttempt = await request('POST', `/requests/${d1SentReqId}/donor-respond`, { action: 'accept' }, donor1Token);
  if (selfRespondAttempt.status !== 403) {
    throw new Error(`SECURITY BREACH: Requester was able to respond to their own request! Status: ${selfRespondAttempt.status}`);
  }
  console.log(`   ✅ Requester (Donor 1) attempt to respond to own request correctly rejected with HTTP 403: "${selfRespondAttempt.data.message || selfRespondAttempt.data.error}"`);

  // Donor 2 rejects the request
  const d2Reject = await request('POST', `/requests/${d1SentReqId}/donor-respond`, { action: 'reject' }, donor2Token);
  if (d2Reject.status !== 200) {
    throw new Error(`Donor 2 reject failed: ${JSON.stringify(d2Reject.data)}`);
  }
  console.log(`   ✅ Donor 2 rejected the request. Request status is now: "${d2Reject.data.request.status}"\n`);

  // Test that an unassigned/broadcast request cannot be accepted/rejected via donor-respond
  const createBroadcastRes = await request('POST', '/requests/create', {
    patientName: 'Broadcast Patient',
    bloodGroup: 'O+',
    unitsRequired: 1,
    coordinates: [78.4870, 17.3860],
  }, userToken);
  const broadcastReqId = createBroadcastRes.data?.request?._id || createBroadcastRes.data?._id;
  if (broadcastReqId) {
    const broadcastAttempt = await request('POST', `/requests/${broadcastReqId}/donor-respond`, { action: 'accept' }, donor1Token);
    if (broadcastAttempt.status !== 403) {
      throw new Error(`SECURITY BREACH: Donor responded to unassigned request! Status: ${broadcastAttempt.status}`);
    }
    console.log(`   ✅ Attempt to respond to unassigned/broadcast request correctly rejected with HTTP 403: "${broadcastAttempt.data.message || broadcastAttempt.data.error}"\n`);
  }

  // 7. DONOR MANAGES OWN AVAILABILITY (Committed Donor 1 blocked from turning ON; Free Donor 2 toggles OFF -> ON)
  console.log('7️⃣  Donor manages own availability toggle...');
  const toggleOnBlocked = await request('PUT', '/auth/profile', { isAvailable: true }, donor1Token);
  if (toggleOnBlocked.status !== 400) {
    throw new Error(`Expected 400 when committed Donor 1 tries to toggle available ON, got: ${toggleOnBlocked.status}`);
  }
  console.log(`   ✅ Committed Donor 1 blocked from toggling ON while active: "${toggleOnBlocked.data.message}"`);

  const toggleOff = await request('PUT', '/auth/profile', { isAvailable: false }, donor2Token);
  if (toggleOff.status !== 200 || toggleOff.data.user.isAvailable !== false) {
    throw new Error(`Failed to toggle Donor 2 availability off: ${JSON.stringify(toggleOff.data)}`);
  }
  console.log(`   ✅ Donor 2 toggled availability OFF -> isAvailable: ${toggleOff.data.user.isAvailable}`);

  const toggleOn = await request('PUT', '/auth/profile', { isAvailable: true }, donor2Token);
  if (toggleOn.status !== 200 || toggleOn.data.user.isAvailable !== true) {
    throw new Error(`Failed to toggle Donor 2 availability on: ${JSON.stringify(toggleOn.data)}`);
  }
  console.log(`   ✅ Donor 2 toggled availability ON -> isAvailable: ${toggleOn.data.user.isAvailable}`);
  // 8. CLEAN UP TEST RECORDS TO AVOID POLLUTING DASHBOARD
  const mongoose = require('mongoose');
  const RequestModel = require('./models/Request');
  const UserModel = require('./models/User');
  const DonorProfileModel = require('./models/DonorProfile');
  const NotificationModel = require('./models/Notification');
  await mongoose.connect(process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/lifelink');
  await RequestModel.deleteMany({ patientName: { $in: ['Broadcast Patient', 'Alice Patient', 'Donor 1 Family Member'] } });
  await NotificationModel.deleteMany({ recipient: { $in: [userId, donor1Id, donor2Id] } });
  await DonorProfileModel.deleteMany({ user: { $in: [userId, donor1Id, donor2Id] } });
  await UserModel.deleteMany({ _id: { $in: [userId, donor1Id, donor2Id] } });
  await mongoose.disconnect();

  console.log('====================================================');
  console.log('🎉 ALL ROLE-BASED AUTOMATED TESTS PASSED SUCCESSFULLY!');
  console.log('====================================================');
}

runTests().catch(err => {
  console.error('\n❌ TEST FAILED:', err.message);
  process.exit(1);
});
