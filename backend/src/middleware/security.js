const REDACTED_KEYS = new Set([
  'password',
  'newpassword',
  'confirmpassword',
  'token',
  'resettoken',
  'passwordresettoken',
  'tokenhash',
  'authorization',
  'jwt',
  'secret',
  'smtppass',
  'smtp_pass',
  'resendapikey',
  'resend_api_key',
  'staffverificationkey',
  'mongouri',
  'mongo_uri',
  'phone',
  'contactphone',
  'coordinates'
]);

function redactSensitiveData(value, depth = 0) {
  if (value === null || value === undefined || depth > 4) return value;
  if (typeof value === 'string') {
    if (value.startsWith('Bearer ')) return 'Bearer [REDACTED]';
    return value;
  }
  if (typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    return value.slice(0, 10).map((item) => redactSensitiveData(item, depth + 1));
  }

  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (REDACTED_KEYS.has(k.toLowerCase())) {
      out[k] = '[REDACTED]';
    } else {
      out[k] = redactSensitiveData(v, depth + 1);
    }
  }
  return out;
}

/**
 * Safe structured logger that omits tokens, passwords, phone numbers, and raw coordinates.
 */
function safeLog(level, message, meta = null) {
  const timestamp = new Date().toISOString();
  const logger = level === 'error' ? console.error : level === 'warn' ? console.warn : console.log;
  if (meta) {
    logger(`[${timestamp}] [${level.toUpperCase()}] ${message}`, redactSensitiveData(meta));
  } else {
    logger(`[${timestamp}] [${level.toUpperCase()}] ${message}`);
  }
}

/**
 * Strip MongoDB operator injection ($...) and prototype pollution keys recursively.
 */
function sanitizeValue(val, depth = 0) {
  if (val === null || val === undefined || typeof val !== 'object' || depth > 8) {
    return val;
  }
  if (Array.isArray(val)) {
    return val.map((item) => sanitizeValue(item, depth + 1));
  }
  const cleaned = {};
  for (const [key, item] of Object.entries(val)) {
    if (
      key.startsWith('$') ||
      key.includes('.') ||
      key === '__proto__' ||
      key === 'constructor' ||
      key === 'prototype'
    ) {
      continue;
    }
    cleaned[key] = sanitizeValue(item, depth + 1);
  }
  return cleaned;
}

function sanitizeInput(req, res, next) {
  if (req.body && typeof req.body === 'object') {
    req.body = sanitizeValue(req.body);
  }
  if (req.query && typeof req.query === 'object') {
    req.query = sanitizeValue(req.query);
  }
  if (req.params && typeof req.params === 'object') {
    req.params = sanitizeValue(req.params);
  }
  next();
}

/**
 * Apply baseline HTTP security headers without external dependencies.
 */
function securityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-XSS-Protection', '0');
  res.setHeader('Permissions-Policy', 'geolocation=(self)');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
  if (process.env.NODE_ENV === 'production') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
}

/**
 * In-memory rate limiter middleware for API and authentication protection.
 */
function createRateLimiter({
  windowMs = 15 * 60 * 1000,
  max = 300,
  message = 'Too many requests. Please try again later.',
  keyPrefix = 'api'
} = {}) {
  const buckets = new Map();
  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [k, entry] of buckets.entries()) {
      if (now >= entry.resetAt) buckets.delete(k);
    }
  }, Math.min(windowMs, 60 * 1000));
  if (cleanup.unref) cleanup.unref();

  return (req, res, next) => {
    const limitMax = Number.isFinite(max) && max > 0 ? max : 300;
    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    const key = `${keyPrefix}:${ip}`;
    const now = Date.now();

    let entry = buckets.get(key);
    if (!entry || now >= entry.resetAt) {
      entry = { count: 0, resetAt: now + windowMs };
    }
    entry.count += 1;
    buckets.set(key, entry);

    const remaining = Math.max(0, limitMax - entry.count);
    res.setHeader('X-RateLimit-Limit', String(limitMax));
    res.setHeader('X-RateLimit-Remaining', String(remaining));
    res.setHeader('X-RateLimit-Reset', String(Math.ceil(entry.resetAt / 1000)));

    if (entry.count > limitMax) {
      const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        success: false,
        message
      });
    }
    next();
  };
}

/**
 * Environment-aware CORS allowlist validator.
 */
function getAllowedCorsOrigins() {
  const raw = process.env.CORS_ORIGINS || '';
  return raw
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
}

function corsOriginValidator(origin, callback) {
  // Allow same-origin / non-browser requests (curl, server-to-server)
  if (!origin) return callback(null, true);

  const allowList = getAllowedCorsOrigins();
  if (process.env.NODE_ENV === 'production') {
    if (allowList.includes(origin)) {
      return callback(null, true);
    }
    return callback(new Error('CORS policy: Origin not allowed in production'));
  }

  // Development: permit configured origins + localhost & private LAN/hotspot IPs for mobile testing
  if (
    allowList.includes(origin) ||
    /^https?:\/\/(localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+)(:\d+)?$/i.test(origin)
  ) {
    return callback(null, true);
  }
  return callback(new Error('CORS policy: Origin not allowed'));
}

/**
 * Enforce HTTPS in production deployments when behind TLS termination / reverse proxy.
 */
function enforceHttpsInProduction(req, res, next) {
  if (process.env.NODE_ENV !== 'production' || process.env.ENFORCE_HTTPS === 'false') {
    return next();
  }
  const host = (req.hostname || req.headers.host || '').toLowerCase();
  if (host.startsWith('localhost') || host.startsWith('127.0.0.1')) {
    return next();
  }
  const forwardedProto = (req.headers['x-forwarded-proto'] || '').toString().split(',')[0].trim().toLowerCase();
  if (req.secure || forwardedProto === 'https') {
    return next();
  }
  return res.status(426).json({
    success: false,
    message: 'HTTPS is required in production.'
  });
}

/**
 * Fail fast in production if critical secrets or database URI are missing or left on dev defaults.
 */
function validateProductionConfig() {
  const isProd = process.env.NODE_ENV === 'production';
  const jwtSecret = process.env.JWT_SECRET;
  const mongoUri = process.env.MONGO_URI;
  const staffKey = process.env.BLOOD_CENTRE_VERIFY_KEY;

  if (isProd) {
    const missing = [];
    if (!mongoUri) missing.push('MONGO_URI');
    if (!jwtSecret || jwtSecret === 'lifelinksecretkey123' || jwtSecret.length < 16) {
      missing.push('JWT_SECRET (>=16 chars)');
    }
    if (!staffKey || staffKey === 'BLC-STAFF-VERIFIED-2026') {
      missing.push('BLOOD_CENTRE_VERIFY_KEY');
    }
    if (getAllowedCorsOrigins().length === 0) {
      missing.push('CORS_ORIGINS');
    }
    if (missing.length > 0) {
      safeLog('error', `Production startup blocked: missing/insecure env configuration: ${missing.join(', ')}`);
      process.exit(1);
    }
  } else {
    if (!jwtSecret || !staffKey) {
      safeLog('warn', 'Development mode using fallback secrets for missing JWT_SECRET / BLOOD_CENTRE_VERIFY_KEY. Configure .env before production.');
    }
  }
}

module.exports = {
  safeLog,
  sanitizeInput,
  securityHeaders,
  createRateLimiter,
  corsOriginValidator,
  enforceHttpsInProduction,
  validateProductionConfig
};
