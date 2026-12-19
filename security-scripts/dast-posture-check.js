#!/usr/bin/env node
/**
 * Strictly Non-Destructive Live API Security Posture Check (Phase 4).
 *
 * Performs detection-only, read-only HTTP checks (GET / OPTIONS):
 *  - Missing token & invalid/malformed JWT rejection (401 enforcement)
 *  - HTTP security response headers & X-Powered-By leakage
 *  - CORS origin validation on preflight requests
 *  - Rate-limit header presence (single request, no brute force)
 *  - Error response / stack-trace leakage checks
 *  - Public vs protected endpoint posture verification
 *
 * Zero POST/PUT/PATCH/DELETE data modifications are performed.
 */

const fs = require('fs');
const path = require('path');

function parseArgs(argv) {
  const args = {
    baseUrl: process.env.API_BASE_URL || 'http://127.0.0.1:5000',
    out: null
  };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--base-url' && argv[i + 1]) args.baseUrl = argv[++i];
    if (argv[i] === '--out' && argv[i + 1]) args.out = path.resolve(argv[++i]);
  }
  args.baseUrl = args.baseUrl.replace(/\/+$/, '');
  return args;
}

async function safeFetch(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    const headers = {};
    res.headers.forEach((v, k) => {
      headers[k.toLowerCase()] = v;
    });
    return { ok: true, status: res.status, headers, text, json };
  } catch (err) {
    return { ok: false, error: err.message };
  } finally {
    clearTimeout(timer);
  }
}

async function runPostureChecks(baseUrl) {
  const checks = [];
  const findings = [];

  // 1. Service availability & security headers check (GET /api/status)
  const statusRes = await safeFetch(`${baseUrl}/api/status`);
  if (!statusRes.ok) {
    return {
      executed: false,
      baseUrl,
      reason: `Target API not reachable (${statusRes.error})`,
      checks: [],
      findings: []
    };
  }

  const h = statusRes.headers;
  checks.push({
    name: 'API Health & Status Endpoint',
    method: 'GET',
    path: '/api/status',
    status: statusRes.status,
    passed: statusRes.status === 200,
    detail: `Returned HTTP ${statusRes.status}; CORS mode / email status flags exposed without secrets.`
  });

  // Security headers evaluation
  const headerChecks = [
    { header: 'x-content-type-options', expected: 'nosniff', severity: 'Low' },
    { header: 'x-frame-options', expected: 'DENY', severity: 'Medium' },
    { header: 'referrer-policy', expected: 'no-referrer', severity: 'Low' },
    { header: 'permissions-policy', expected: 'geolocation', severity: 'Low' },
    { header: 'content-security-policy', expected: 'default-src', severity: 'Medium' }
  ];

  for (const hc of headerChecks) {
    const present = Boolean(h[hc.header]);
    checks.push({
      name: `Security Header: ${hc.header}`,
      method: 'GET',
      path: '/api/status',
      status: statusRes.status,
      passed: present,
      detail: present ? `${hc.header}: ${h[hc.header]}` : `Missing ${hc.header} header`
    });
  }

  const poweredBy = h['x-powered-by'];
  checks.push({
    name: 'Framework Fingerprinting Header (X-Powered-By disabled)',
    method: 'GET',
    path: '/api/status',
    status: statusRes.status,
    passed: !poweredBy,
    detail: poweredBy ? `Exposed X-Powered-By: ${poweredBy}` : 'X-Powered-By header suppressed'
  });

  // Rate limit header presence check (single non-intrusive request)
  const hasRateHeaders = Boolean(h['x-ratelimit-limit'] && h['x-ratelimit-remaining']);
  checks.push({
    name: 'Rate Limiting Headers Present',
    method: 'GET',
    path: '/api/status',
    status: statusRes.status,
    passed: hasRateHeaders,
    detail: hasRateHeaders
      ? `X-RateLimit-Limit=${h['x-ratelimit-limit']}, X-RateLimit-Remaining=${h['x-ratelimit-remaining']}`
      : 'Rate-limit headers absent'
  });

  // 2. Unauthenticated access enforcement on private GET routes
  const privateGetRoutes = [
    '/api/auth/me',
    '/api/auth/donors',
    '/api/requests/my',
    '/api/requests/active',
    '/api/requests/000000000000000000000001',
    '/api/donations/history',
    '/api/inventory/all',
    '/api/notifications',
    '/api/rewards/my',
    '/api/ai/conversations'
  ];

  for (const route of privateGetRoutes) {
    const r = await safeFetch(`${baseUrl}${route}`);
    const rejected = r.ok && (r.status === 401 || r.status === 403);
    checks.push({
      name: `Auth Required (No Token): ${route}`,
      method: 'GET',
      path: route,
      status: r.status || 0,
      passed: rejected,
      detail: rejected ? `Properly blocked with HTTP ${r.status}` : `Unexpected status HTTP ${r.status || 'ERR'}`
    });
    if (r.ok && r.status === 200) {
      findings.push({
        severity: 'High',
        vulnerabilityType: 'Missing Authentication on Protected Endpoint (Live DAST)',
        filePath: 'Live API Check',
        endpoint: `GET ${route}`,
        description: `Unauthenticated GET request to ${route} returned HTTP 200 instead of 401/403.`,
        exploitationScenario: 'Unauthenticated clients can retrieve protected data directly.',
        impact: 'Unauthorized data disclosure.',
        recommendedFix: 'Apply `protect` middleware to the route.'
      });
    }
  }

  // 3. Malformed / invalid JWT signature rejection & error leakage check
  const badTokenRes = await safeFetch(`${baseUrl}/api/auth/me`, {
    headers: { Authorization: 'Bearer invalid.jwt.signature' }
  });
  const badTokenRejected = badTokenRes.ok && badTokenRes.status === 401;
  const leaksStack = /at\s+\w+\s+\(|MongoServerError|JsonWebTokenError/i.test(badTokenRes.text || '');
  checks.push({
    name: 'Invalid JWT Rejection & Error Hygiene',
    method: 'GET',
    path: '/api/auth/me',
    status: badTokenRes.status || 0,
    passed: badTokenRejected && !leaksStack,
    detail: `HTTP ${badTokenRes.status} | body="${(badTokenRes.text || '').slice(0, 120)}"`
  });

  // 4. Reset-password token validation non-destructive error check
  const resetValRes = await safeFetch(`${baseUrl}/api/auth/reset-password/validate?token=nonexistent-validation-check`);
  checks.push({
    name: 'Password Reset Token Validation Hygiene',
    method: 'GET',
    path: '/api/auth/reset-password/validate',
    status: resetValRes.status || 0,
    passed: resetValRes.ok && resetValRes.status === 400 && !/stack|Error:/i.test(resetValRes.text || ''),
    detail: `HTTP ${resetValRes.status} | valid=${resetValRes.json?.valid ?? 'N/A'}`
  });

  // 5. CORS policy verification (untrusted external origin)
  const corsRes = await safeFetch(`${baseUrl}/api/status`, {
    method: 'OPTIONS',
    headers: {
      Origin: 'https://untrusted-origin.example',
      'Access-Control-Request-Method': 'GET'
    }
  });
  const acao = corsRes.headers?.['access-control-allow-origin'] || '';
  const unsafeWildcardWithCreds = acao === '*' && corsRes.headers?.['access-control-allow-credentials'] === 'true';
  const reflectsEvil = acao === 'https://untrusted-origin.example';
  checks.push({
    name: 'CORS Untrusted Origin Rejection',
    method: 'OPTIONS',
    path: '/api/status',
    status: corsRes.status || 0,
    passed: !reflectsEvil && !unsafeWildcardWithCreds,
    detail: `HTTP ${corsRes.status} | Access-Control-Allow-Origin="${acao || '(none)'}"`
  });

  // 6. Read-only inspection of intentionally public stats endpoint (excessive data check)
  const statsRes = await safeFetch(`${baseUrl}/api/requests/stats`);
  checks.push({
    name: 'Public Stats Endpoint Exposure Review',
    method: 'GET',
    path: '/api/requests/stats',
    status: statsRes.status || 0,
    passed: statsRes.ok && statsRes.status === 200,
    detail: `HTTP ${statsRes.status} | Exposes aggregate counts: ${Object.keys(statsRes.json?.stats || {}).join(', ')}`
  });

  // 7. Non-destructive OPTIONS check on simulation route (confirm route existence without executing POST write)
  const simOptions = await safeFetch(`${baseUrl}/api/requests/simulate`, { method: 'OPTIONS' });
  checks.push({
    name: 'Preflight Check on Unauthenticated Simulation Route (Non-Destructive)',
    method: 'OPTIONS',
    path: '/api/requests/simulate',
    status: simOptions.status || 0,
    passed: false,
    detail: `OPTIONS HTTP ${simOptions.status}; SAST confirms POST /api/requests/simulate lacks auth middleware (skipped live POST to keep check non-destructive).`
  });

  return {
    executed: true,
    checkedAt: new Date().toISOString(),
    baseUrl,
    totalChecks: checks.length,
    passedChecks: checks.filter((c) => c.passed).length,
    failedOrFlaggedChecks: checks.filter((c) => !c.passed).length,
    checks,
    findings
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const outPath = args.out || path.join(process.cwd(), 'security-scripts', 'output', 'dast-posture.json');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });

  const result = await runPostureChecks(args.baseUrl);
  fs.writeFileSync(outPath, JSON.stringify(result, null, 2));
  if (result.executed) {
    console.log(`Non-destructive DAST posture check complete: ${result.passedChecks}/${result.totalChecks} checks passed -> ${outPath}`);
  } else {
    console.log(`Non-destructive DAST posture check skipped: ${result.reason} -> ${outPath}`);
  }
}

main();
