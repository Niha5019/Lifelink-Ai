const express = require('express');
const http = require('http');
const path = require('path');
const socketio = require('socket.io');
const mongoose = require('mongoose');
const cors = require('cors');
const dotenv = require('dotenv');
const jwt = require('jsonwebtoken');

// Always load backend/.env regardless of working directory
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const User = require('./models/User');
const Request = require('./models/Request');
const { verifyEmailProviderConnection, isEmailDeliveryConfigured } = require('./services/emailService');
const { isValidGeoPoint } = require('./utils/donorMatcher');
const {
  safeLog,
  sanitizeInput,
  securityHeaders,
  createRateLimiter,
  corsOriginValidator,
  enforceHttpsInProduction,
  validateProductionConfig
} = require('./middleware/security');

validateProductionConfig();

const app = express();
app.disable('x-powered-by');
if (process.env.NODE_ENV === 'production') {
  app.set('trust proxy', 1);
}
const server = http.createServer(app);

// Setup Socket.IO with environment-aware CORS
const io = socketio(server, {
  cors: {
    origin: corsOriginValidator,
    methods: ['GET', 'POST', 'PUT'],
    credentials: true
  }
});

// Store socket io instance on app context to make it queryable in routes
app.set('socketio', io);

// Core Security, CORS, Rate Limiting & Injection Sanitization Middleware
app.use(securityHeaders);
app.use(enforceHttpsInProduction);
app.use(cors({ origin: corsOriginValidator, credentials: true }));
app.use('/api/ai/analyze-report', express.json({ limit: '15mb' }));
app.use(express.json({ limit: '100kb' }));
app.use(sanitizeInput);

const rateWindowMs = Number(process.env.RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000;
const apiLimiter = createRateLimiter({
  windowMs: rateWindowMs,
  max: Number(process.env.API_RATE_LIMIT_MAX) || 300,
  message: 'Too many API requests from this client. Please slow down and try again shortly.',
  keyPrefix: 'api'
});
const authLimiter = createRateLimiter({
  windowMs: rateWindowMs,
  max: Number(process.env.AUTH_RATE_LIMIT_MAX) || 30,
  message: 'Too many authentication attempts. Please wait before trying again.',
  keyPrefix: 'auth'
});

app.use('/api/auth/login', authLimiter);
app.use('/api/auth/register', authLimiter);
app.use('/api/auth/forgot-password', authLimiter);
app.use('/api/auth/reset-password', authLimiter);
app.use('/api/auth/reset-password/validate', authLimiter);
app.use('/api', apiLimiter);

// Database connection & resilience listeners
const mongoURI = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/lifelink';
mongoose.connection.on('error', (err) => {
  safeLog('error', 'MongoDB runtime connection error', { message: err.message });
});
mongoose.connection.on('disconnected', () => {
  safeLog('warn', 'MongoDB connection interrupted.');
});

mongoose
  .connect(mongoURI, { serverSelectionTimeoutMS: 5000 })
  .then(() => {
    safeLog('info', 'MongoDB connected successfully.');
    verifyEmailProviderConnection().catch(() => {});
  })
  .catch((err) => {
    safeLog('error', 'MongoDB initial connection failure', { message: err.message });
    process.exit(1);
  });

// Routes configuration
app.use('/api/auth', require('./routes/auth'));
app.use('/api/requests', require('./routes/requests'));
app.use('/api/inventory', require('./routes/inventory'));
app.use('/api/ai', require('./routes/ai'));
app.use('/api/rewards', require('./routes/rewards'));
app.use('/api/notifications', require('./routes/notifications'));
app.use('/api/chat', require('./routes/chat'));
app.use('/api/donations', require('./routes/donations'));

// Android App Links Digital Asset Links verification endpoint
app.get('/.well-known/assetlinks.json', (req, res) => {
  const packageName = (process.env.ANDROID_APP_PACKAGE || 'com.lifelink.mobile').trim();
  const fingerprints = (process.env.ANDROID_SHA256_CERT_FINGERPRINTS || '')
    .split(',')
    .map((fp) => fp.trim())
    .filter(Boolean);

  res.setHeader('Content-Type', 'application/json');
  if (fingerprints.length === 0) {
    return res.json([]);
  }
  return res.json([
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: {
        namespace: 'android_app',
        package_name: packageName,
        sha256_cert_fingerprints: fingerprints
      }
    }
  ]);
});

// Mobile & browser fallback page when HTTPS App Link is opened directly in a browser
app.get('/reset-password', (req, res) => {
  const rawToken = typeof req.query.token === 'string' ? req.query.token.trim() : '';
  const hasValidShape = /^[a-zA-Z0-9_-]{16,256}$/.test(rawToken);
  const encodedToken = hasValidShape ? encodeURIComponent(rawToken) : '';
  const appSchemeUrl = hasValidShape ? `lifelink://reset-password?token=${encodedToken}` : 'lifelink://reset-password';

  const configuredWeb = (process.env.FRONTEND_URL || '').trim().replace(/\/+$/, '');
  const reqHostHeader = (req.headers['x-forwarded-host'] || req.headers.host || '').toString().split(',')[0].trim();
  const hostOnly = reqHostHeader.replace(/:\d+$/, '');
  const derivedLocalWeb =
    /^(10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+|localhost|127\.0\.0\.1)$/i.test(hostOnly)
      ? `http://${hostOnly}:8080`
      : '';
  const derivedProdWeb =
    process.env.NODE_ENV === 'production' && reqHostHeader && !/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(reqHostHeader)
      ? `https://${reqHostHeader}`
      : '';
  const webBase = configuredWeb || derivedProdWeb || derivedLocalWeb || 'http://localhost:8080';
  const webResetUrl = hasValidShape ? `${webBase}/#/reset-password?token=${encodedToken}` : webBase;

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  return res.status(hasValidShape ? 200 : 400).send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>LifeLink AI – Reset Password</title>
  <style>
    body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center; background: #0A0C10; color: #F8FAFC; font-family: Arial, sans-serif; padding: 20px; }
    .card { max-width: 420px; width: 100%; background: #121620; border: 1px solid rgba(255,255,255,0.1); border-radius: 16px; padding: 28px; text-align: center; }
    h1 { font-size: 22px; margin: 0 0 8px; color: #FFFFFF; }
    p { font-size: 14px; color: #94A3B8; line-height: 1.5; margin: 0 0 22px; }
    .btn { display: block; width: 100%; box-sizing: border-box; padding: 13px 18px; border-radius: 10px; font-weight: bold; text-decoration: none; margin-bottom: 12px; }
    .btn-primary { background: #FF3E3E; color: #FFFFFF; }
    .btn-secondary { background: #1E293B; color: #E2E8F0; border: 1px solid #334155; }
  </style>
</head>
<body>
  <div class="card">
    <h1>LifeLink AI Password Reset</h1>
    ${
      hasValidShape
        ? `<p>Tap below to open the secure password reset screen in your LifeLink AI app or browser.</p>
           <a class="btn btn-primary" href="${appSchemeUrl}">Open in LifeLink AI App</a>
           <a class="btn btn-secondary" href="${webResetUrl}">Continue in Browser</a>`
        : `<p>This password reset link is missing or invalid. Please request a new reset email from the LifeLink AI Login screen.</p>
           <a class="btn btn-secondary" href="${webBase}">Back to LifeLink AI</a>`
    }
  </div>
</body>
</html>`);
});

// Simple health check (never exposes internal DB URIs or stack details)
app.get('/api/status', (req, res) => {
  const dbReady = mongoose.connection.readyState === 1;
  res.status(dbReady ? 200 : 503).json({
    success: dbReady,
    message: dbReady ? 'LifeLink AI backend server is active and running' : 'Service degraded: database unavailable',
    database: dbReady ? 'Connected' : 'Disconnected',
    emailConfigured: isEmailDeliveryConfigured(),
    environment: process.env.NODE_ENV === 'production' ? 'production' : 'development',
    uptimeSeconds: Math.round(process.uptime())
  });
});

// Authenticate WebSocket connections using JWT (enforce expiration)
io.use(async (socket, next) => {
  try {
    const authHeader = socket.handshake.headers?.authorization || '';
    const token = socket.handshake.auth?.token ||
      (authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null) ||
      socket.handshake.query?.token;

    if (!token) {
      return next(new Error('Authentication error: WebSocket token required'));
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET || 'lifelinksecretkey123');
    const user = await User.findById(decoded.id).select('-password');
    if (!user) {
      return next(new Error('Authentication error: User not found'));
    }

    socket.user = user;
    socket.userId = user._id.toString();
    socket.tokenExp = decoded.exp || null;
    next();
  } catch (err) {
    next(new Error('Authentication error: Invalid or expired token'));
  }
});

function ensureSocketSessionActive(socket) {
  if (socket.tokenExp && Math.floor(Date.now() / 1000) >= socket.tokenExp) {
    socket.emit('session_expired', { message: 'WebSocket session expired. Please log in again.' });
    socket.disconnect(true);
    return false;
  }
  return true;
}

// Socket.IO real-time event mapping across Web and Mobile
io.on('connection', (socket) => {
  safeLog('info', 'Authenticated WebSocket connected', { userId: socket.userId, role: socket.user?.role });
  if (socket.userId) {
    socket.join(`user:${socket.userId}`);
  }

  // Authorized room joining for active request tracking
  socket.on('join_request_room', async (data) => {
    if (!ensureSocketSessionActive(socket)) return;
    try {
      const requestId = data?.requestId;
      if (!requestId || !mongoose.Types.ObjectId.isValid(requestId)) return;
      const reqDoc = await Request.findById(requestId).select('requester acceptedDonor acceptedDonors targetDonor');
      if (!reqDoc) return;

      const uid = socket.userId;
      const isHospital = ['Hospital', 'BloodBank', 'Admin'].includes(socket.user?.role);
      const isRequester = reqDoc.requester && reqDoc.requester.toString() === uid;
      const isAcceptedDonor = (reqDoc.acceptedDonor && reqDoc.acceptedDonor.toString() === uid) ||
        (Array.isArray(reqDoc.acceptedDonors) && reqDoc.acceptedDonors.some((e) => e.donor?.toString() === uid));

      if (isHospital || isRequester || isAcceptedDonor) {
        socket.join(requestId.toString());
      } else {
        socket.emit('tracking_error', { message: 'Not authorized for this request tracking room.' });
      }
    } catch (err) {
      safeLog('error', 'join_request_room failure', { message: err.message });
    }
  });

  // Real-time user GPS coordinate streaming (Enforces consent, validation, & targeted delivery)
  socket.on('update_user_location', async (data) => {
    if (!ensureSocketSessionActive(socket)) return;
    try {
      const coordsInput = Array.isArray(data?.coordinates)
        ? data.coordinates
        : [Number(data?.lon), Number(data?.lat)];

      if (!isValidGeoPoint(coordsInput)) return;

      const freshUser = await User.findById(socket.userId);
      if (!freshUser || !freshUser.locationConsent) {
        socket.emit('location_sharing_status', { sharing: false, message: 'Location sharing is disabled.' });
        return;
      }

      const lonNum = Number(coordsInput[0]);
      const latNum = Number(coordsInput[1]);
      freshUser.location = { type: 'Point', coordinates: [lonNum, latNum] };
      freshUser.locationUpdatedAt = new Date();
      await freshUser.save();

      const payload = {
        userId: freshUser._id.toString(),
        donorId: freshUser._id.toString(),
        name: freshUser.name,
        bloodGroup: freshUser.bloodGroup,
        role: freshUser.role,
        locationConsent: true,
        locationUpdatedAt: freshUser.locationUpdatedAt,
        coordinates: [lonNum, latNum]
      };

      // Deliver live location only to authorized parties (donor's own room + assigned active request requester)
      io.to(`user:${freshUser._id.toString()}`).emit('user_location_changed', payload);

      const activeAssignedReqs = await Request.find({
        status: { $in: ['Accepted', 'Collected'] },
        $or: [
          { acceptedDonor: freshUser._id },
          { 'acceptedDonors.donor': freshUser._id }
        ]
      }).select('_id requester');

      for (const reqDoc of activeAssignedReqs) {
        const reqRoomId = reqDoc._id.toString();
        const requesterRoom = reqDoc.requester ? `user:${reqDoc.requester.toString()}` : null;
        const trackingUpdate = { ...payload, requestId: reqRoomId };
        io.to(reqRoomId).emit('assigned_donor_location_update', trackingUpdate);
        if (requesterRoom) {
          io.to(requesterRoom).emit('assigned_donor_location_update', trackingUpdate);
          io.to(requesterRoom).emit('user_location_changed', trackingUpdate);
        }
      }
    } catch (err) {
      safeLog('error', 'update_user_location failure', { message: err.message });
    }
  });

  // Explicitly stop live GPS sharing
  socket.on('stop_location_sharing', async () => {
    if (!ensureSocketSessionActive(socket)) return;
    try {
      const freshUser = await User.findByIdAndUpdate(
        socket.userId,
        { $set: { locationConsent: false } },
        { new: true }
      );
      if (!freshUser) return;

      const activeAssignedReqs = await Request.find({
        status: { $in: ['Accepted', 'Collected'] },
        $or: [
          { acceptedDonor: freshUser._id },
          { 'acceptedDonors.donor': freshUser._id }
        ]
      }).select('_id requester');

      for (const reqDoc of activeAssignedReqs) {
        const stopPayload = {
          requestId: reqDoc._id.toString(),
          donorId: freshUser._id.toString(),
          locationConsent: false
        };
        io.to(reqDoc._id.toString()).emit('donor_location_sharing_stopped', stopPayload);
        if (reqDoc.requester) {
          io.to(`user:${reqDoc.requester.toString()}`).emit('donor_location_sharing_stopped', stopPayload);
        }
      }
    } catch (err) {
      safeLog('error', 'stop_location_sharing failure', { message: err.message });
    }
  });

  // Independent real-time Requester GPS update handler (scoped by unique socket.userId & requester ownership)
  socket.on('update_requester_location', async (data) => {
    if (!ensureSocketSessionActive(socket)) return;
    try {
      const coordsInput = Array.isArray(data?.coordinates)
        ? data.coordinates
        : [Number(data?.lon), Number(data?.lat)];
      if (!isValidGeoPoint(coordsInput)) return;

      const lonNum = Number(coordsInput[0]);
      const latNum = Number(coordsInput[1]);
      const now = new Date();
      const freshUser = await User.findByIdAndUpdate(
        socket.userId,
        {
          $set: {
            location: { type: 'Point', coordinates: [lonNum, latNum] },
            locationUpdatedAt: now
          }
        },
        { new: true }
      ).select('name');
      if (!freshUser) return;

      const filter = { requester: socket.userId, status: { $in: ['Pending', 'Accepted', 'Collected'] } };
      if (data?.requestId && mongoose.Types.ObjectId.isValid(data.requestId)) {
        filter._id = data.requestId;
      }

      const ownReqs = await Request.find(filter).select('_id acceptedDonor requesterLocationConsent');
      for (const reqDoc of ownReqs) {
        const consent = Boolean(data?.locationConsent ?? reqDoc.requesterLocationConsent ?? true);
        await Request.updateOne(
          { _id: reqDoc._id },
          {
            $set: {
              requesterLocation: { type: 'Point', coordinates: [lonNum, latNum], source: 'GPS' },
              requesterLocationConsent: consent,
              requesterLocationUpdatedAt: now
            }
          }
        );

        const reqPayload = {
          requestId: reqDoc._id.toString(),
          requesterId: socket.userId.toString(),
          name: freshUser.name,
          locationConsent: consent,
          locationUpdatedAt: now,
          coordinates: consent ? [lonNum, latNum] : null
        };
        io.to(reqDoc._id.toString()).emit('requester_location_updated', reqPayload);
        io.to(`user:${socket.userId.toString()}`).emit('requester_location_updated', reqPayload);
        if (consent && reqDoc.acceptedDonor) {
          io.to(`user:${reqDoc.acceptedDonor.toString()}`).emit('requester_location_updated', reqPayload);
        }
      }
    } catch (err) {
      safeLog('error', 'update_requester_location failure', { message: err.message });
    }
  });

  // Privacy-enforced location update handler (verifies authenticated user & consent)
  socket.on('update_location', async (data) => {
    if (!ensureSocketSessionActive(socket)) return;
    try {
      const coordsInput = Array.isArray(data?.coordinates) ? data.coordinates : null;
      if (!isValidGeoPoint(coordsInput)) return;

      const freshUser = await User.findById(socket.userId);
      if (!freshUser || !freshUser.locationConsent) {
        socket.emit('location_sharing_status', { sharing: false, message: 'Location sharing is disabled.' });
        return;
      }

      const lonNum = Number(coordsInput[0]);
      const latNum = Number(coordsInput[1]);
      freshUser.location = { type: 'Point', coordinates: [lonNum, latNum] };
      freshUser.locationUpdatedAt = new Date();
      await freshUser.save();

      const activeAssignedReqs = await Request.find({
        status: { $in: ['Accepted', 'Collected'] },
        $or: [{ acceptedDonor: freshUser._id }, { 'acceptedDonors.donor': freshUser._id }]
      }).select('_id requester');

      for (const reqDoc of activeAssignedReqs) {
        const reqRoomId = reqDoc._id.toString();
        const trackingUpdate = {
          requestId: reqRoomId,
          donorId: freshUser._id.toString(),
          name: freshUser.name,
          bloodGroup: freshUser.bloodGroup,
          locationConsent: true,
          locationUpdatedAt: freshUser.locationUpdatedAt,
          coordinates: [lonNum, latNum]
        };
        io.to(reqRoomId).emit('assigned_donor_location_update', trackingUpdate);
        if (reqDoc.requester) {
          io.to(`user:${reqDoc.requester.toString()}`).emit('assigned_donor_location_update', trackingUpdate);
        }
      }
    } catch (err) {
      safeLog('error', 'update_location failure', { message: err.message });
    }
  });

  // Real-time Request status update trigger (authorized request room only)
  socket.on('update_request_status', async (data) => {
    if (!ensureSocketSessionActive(socket)) return;
    const reqId = data?.requestId;
    if (!reqId || !mongoose.Types.ObjectId.isValid(reqId)) return;
    const reqDoc = await Request.findById(reqId).select('requester acceptedDonor acceptedDonors');
    if (!reqDoc) return;
    const uid = socket.userId;
    const allowed =
      ['Hospital', 'BloodBank', 'Admin'].includes(socket.user?.role) ||
      reqDoc.requester?.toString() === uid ||
      reqDoc.acceptedDonor?.toString() === uid;
    if (allowed) {
      io.to(reqId.toString()).emit('simulation_update', data);
    }
  });

  // Real-time Donor Availability Switch (notifies matching dashboards cleanly without leaking private coords)
  socket.on('toggle_availability', (data) => {
    if (!ensureSocketSessionActive(socket)) return;
    if (socket.user?.role !== 'Donor') return;
    io.emit('donor_availability_updated', {
      donorId: socket.userId,
      name: socket.user?.name || data?.name,
      isAvailable: Boolean(data?.isAvailable)
    });
  });

  // Real-time Inventory Stock Update (Hospital / BloodBank only)
  socket.on('update_inventory_stock', (data) => {
    if (!ensureSocketSessionActive(socket)) return;
    if (!['Hospital', 'BloodBank', 'Admin'].includes(socket.user?.role)) return;
    io.emit('inventory_updated', data);
  });

  socket.on('disconnect', () => {
    safeLog('info', 'WebSocket disconnected', { userId: socket.userId });
  });
});

// Safe global error handler (never expose internal stack traces or DB details to clients)
app.use((err, req, res, next) => {
  safeLog('error', 'Unhandled HTTP error', { path: req.originalUrl, method: req.method, message: err?.message });
  if (err?.message && err.message.startsWith('CORS policy:')) {
    return res.status(403).json({ success: false, message: err.message });
  }
  const status = err?.statusCode || (err?.type === 'entity.too.large' ? 413 : 500);
  res.status(status).json({
    success: false,
    message: process.env.NODE_ENV === 'production' && status >= 500
      ? 'An unexpected server error occurred.'
      : (err?.message || 'Internal server error')
  });
});

const PORT = process.env.PORT || 5000;
const HOST = process.env.HOST || '0.0.0.0';
server.listen(PORT, HOST, () => {
  console.log(`🚀 LifeLink AI real-time backend listening on http://${HOST}:${PORT}`);
});

// Automatic Donor Eligibility Cooldown Checker (runs every 60s)
const { autoSyncDonorEligibility } = require('./utils/donorEligibility');
setInterval(async () => {
  try {
    if (mongoose.connection.readyState !== 1) return;
    const dueDonors = await User.find({
      role: 'Donor',
      lastDonationDate: { $ne: null },
      $or: [
        { nextEligibleDate: { $lte: new Date() } },
        { nextEligibleDate: null }
      ]
    });
    for (const donor of dueDonors) {
      await autoSyncDonorEligibility(donor, io);
    }
  } catch (err) {
    console.error('Eligibility auto-sync interval error:', err.message);
  }
}, 60000);
