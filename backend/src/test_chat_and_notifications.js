const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const mongoose = require('mongoose');
const http = require('http');

const API_BASE = 'http://localhost:5000/api';

async function request(method, path, body = null, token = null) {
  const url = `${API_BASE}${path}`;
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const res = await fetch(url, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });

  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function run() {
  console.log('🧪 Testing Chat and Notifications Integration with MongoDB...');

  const ts = Date.now();
  const userPayload = {
    name: `ChatUser_${ts}`,
    email: `chat_user_${ts}@test.com`,
    password: 'Password123!',
    phone: '+919999900001',
    role: 'User',
    bloodGroup: 'B+',
    address: '123 Health Ave, Hyderabad'
  };
  const donorPayload = {
    name: `ChatDonor_${ts}`,
    email: `chat_donor_${ts}@test.com`,
    password: 'Password123!',
    phone: '+919999900002',
    role: 'Donor',
    bloodGroup: 'B+',
    address: '456 Donor Blvd, Hyderabad'
  };

  // 1. Register
  const userReg = await request('POST', '/auth/register', userPayload);
  if (userReg.status !== 201) throw new Error(`User register failed: ${JSON.stringify(userReg.data)}`);
  const donorReg = await request('POST', '/auth/register', donorPayload);
  if (donorReg.status !== 201) throw new Error(`Donor register failed: ${JSON.stringify(donorReg.data)}`);

  const userToken = userReg.data.token;
  const userId = userReg.data.user._id || userReg.data.user.id;
  const donorToken = donorReg.data.token;
  const donorId = donorReg.data.user._id || donorReg.data.user.id;

  console.log(`   ✅ Registered User (${userId}) and Donor (${donorId})`);

  // 2. User sends blood request to Donor
  const reqRes = await request('POST', '/requests/send-to-donor', {
    donorId,
    bloodGroup: 'B+',
    unitsRequired: 2,
    hospitalName: 'Apollo Hospitals',
    urgency: 'Normal',
    patientName: 'Test Patient',
    contactPhone: '+919999900001'
  }, userToken);

  if (reqRes.status !== 201) {
    throw new Error(`Failed to send request: ${JSON.stringify(reqRes.data)}`);
  }
  const requestId = reqRes.data.request._id;
  console.log(`   ✅ Blood request created: ${requestId}`);

  // 3. Verify Donor has notification in MongoDB
  const donorNotifs = await request('GET', '/notifications', null, donorToken);
  if (!donorNotifs.data.notifications || donorNotifs.data.notifications.length === 0) {
    throw new Error('Donor did not receive notification in MongoDB');
  }
  console.log(`   ✅ Donor received notification in MongoDB: "${donorNotifs.data.notifications[0].title}" (Unread: ${donorNotifs.data.unreadCount})`);

  // 4. Donor accepts request
  const acceptRes = await request('POST', `/requests/${requestId}/donor-respond`, { action: 'accept' }, donorToken);
  if (acceptRes.status !== 200) {
    throw new Error(`Donor accept failed: ${JSON.stringify(acceptRes.data)}`);
  }
  console.log(`   ✅ Donor accepted request`);

  // 5. Verify Requester has notification in MongoDB
  const userNotifs = await request('GET', '/notifications', null, userToken);
  if (!userNotifs.data.notifications || userNotifs.data.notifications.length === 0) {
    throw new Error('User did not receive accept notification in MongoDB');
  }
  console.log(`   ✅ Requester received notification in MongoDB: "${userNotifs.data.notifications[0].title}"`);

  // 6. User marks notifications as read
  const markReadRes = await request('PUT', '/notifications/mark-read', {}, userToken);
  console.log(`   ✅ Notifications marked read: success = ${markReadRes.data.success}`);

  // 7. Requester sends chat message to Donor
  const msg1 = await request('POST', `/chat/${donorId}`, { text: 'Hello, thank you for accepting my blood request!' }, userToken);
  if (msg1.status !== 201) {
    throw new Error(`Chat send failed: ${JSON.stringify(msg1.data)}`);
  }
  console.log(`   ✅ User sent chat message to Donor: "${msg1.data.message.text}"`);

  // 8. Donor replies to Requester
  const msg2 = await request('POST', `/chat/${userId}`, { text: 'You are welcome! I am on my way to Apollo Hospitals.' }, donorToken);
  if (msg2.status !== 201) {
    throw new Error(`Donor chat reply failed: ${JSON.stringify(msg2.data)}`);
  }
  console.log(`   ✅ Donor sent chat reply to User: "${msg2.data.message.text}"`);

  // 9. Fetch chat history for both
  const userChat = await request('GET', `/chat/${donorId}`, null, userToken);
  const donorChat = await request('GET', `/chat/${userId}`, null, donorToken);

  if (userChat.data.messages.length !== 2 || donorChat.data.messages.length !== 2) {
    throw new Error(`Expected 2 messages in conversation history, got ${userChat.data.messages.length}`);
  }
  console.log(`   ✅ Chat history persistent in MongoDB: ${userChat.data.messages.length} messages retrieved by both parties`);

  // 10. Clean up test records
  const User = require('./models/User');
  const DonorProfile = require('./models/DonorProfile');
  const Request = require('./models/Request');
  const Notification = require('./models/Notification');
  const Message = require('./models/Message');

  await mongoose.connect(process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/lifelink');
  await DonorProfile.deleteMany({ user: { $in: [userId, donorId] } });
  await User.deleteMany({ _id: { $in: [userId, donorId] } });
  await Request.deleteMany({ _id: requestId });
  await Notification.deleteMany({ request: requestId });
  await Message.deleteMany({
    $or: [
      { sender: userId, recipient: donorId },
      { sender: donorId, recipient: userId }
    ]
  });
  await mongoose.disconnect();
  console.log('   ✅ Cleaned up test data');

  console.log('🎉 CHAT AND NOTIFICATIONS TESTS PASSED 100%!');
}

run().catch(err => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
