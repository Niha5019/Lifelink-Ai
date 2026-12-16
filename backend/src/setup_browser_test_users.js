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
      headers: { 'Content-Type': 'application/json' }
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
          resolve({ status: res.statusCode, data: JSON.parse(body) });
        } catch (e) {
          resolve({ status: res.statusCode, raw: body });
        }
      });
    });

    req.on('error', (err) => reject(err));
    if (postData) req.write(postData);
    req.end();
  });
}

async function setup() {
  console.log('Setting up browser test users...');

  // User
  let userRes = await request('POST', '/auth/login', {
    email: 'browser_user@lifelink.ai',
    password: 'Password123!'
  });
  if (userRes.status !== 200) {
    userRes = await request('POST', '/auth/register', {
      name: 'Priya Sharma (User)',
      email: 'browser_user@lifelink.ai',
      password: 'Password123!',
      bloodGroup: 'B+',
      role: 'User',
      address: 'Madhapur, Hyderabad',
      coordinates: [78.3860, 17.4480],
      phone: '9876543201'
    });
  }

  // Donor
  let donorRes = await request('POST', '/auth/login', {
    email: 'browser_donor@lifelink.ai',
    password: 'Password123!'
  });
  if (donorRes.status !== 200) {
    donorRes = await request('POST', '/auth/register', {
      name: 'Rahul Varma (Donor)',
      email: 'browser_donor@lifelink.ai',
      password: 'Password123!',
      bloodGroup: 'O+',
      role: 'Donor',
      address: 'Jubilee Hills, Hyderabad',
      coordinates: [78.4060, 17.4320],
      phone: '9876543202'
    });
  }

  const userToken = userRes.data.token;
  const donorId = donorRes.data.user._id || donorRes.data.user.id;

  // Create a blood request from User to Donor
  const reqRes = await request('POST', '/requests/send-to-donor', {
    donorId: donorId,
    patientName: 'Kavita Sharma',
    bloodGroup: 'O+',
    units: 2,
    urgency: 'Critical',
    hospital: 'Apollo Jubilee Hospital',
    latitude: 17.4320,
    longitude: 78.4060,
    contactPhone: '9876543201',
    notes: 'Emergency platelet/blood requirement'
  }, userToken);

  console.log('Setup finished:');
  console.log('User: browser_user@lifelink.ai / Password123!');
  console.log('Donor: browser_donor@lifelink.ai / Password123!');
  console.log('Sample Request status:', reqRes.status);
}

setup().catch(console.error);
