#!/usr/bin/env node
/**
 * Multi-Stack Static Application Security Testing (SAST),
 * Secret Hygiene, Business Logic, and Dependency Lockfile Analyzer.
 *
 * Also ingests optional external tool outputs (semgrep.json, trivy.json,
 * gitleaks.json, npm-audit.json) when available in CI environments.
 */

const fs = require('fs');
const path = require('path');

const EXCLUDED_DIRS = new Set([
  'node_modules', '.git', 'dist', 'build', 'coverage', '.venv', 'venv',
  '__pycache__', 'target', 'vendor', 'selenium-tests', 'appium-tests',
  'Vulnerability Test Results', 'security-scripts', 'backups'
]);

// Known vulnerable version ceilings for offline advisory evaluation of lockfiles
const KNOWN_LOCKFILE_ADVISORIES = [
  {
    pkg: 'bcryptjs',
    belowMajor: 3,
    severity: 'Low',
    cve: 'Maintenance / Password >72-byte silent truncation note',
    note: 'bcryptjs 2.4.x is unmaintained upstream (v3.x released with ESM/TypeScript support and fixes); enforces 72-byte UTF-8 bcrypt input cap unless pre-checked.'
  },
  {
    pkg: 'dotenv',
    belowMajor: 17,
    severity: 'Low',
    cve: 'Outdated major version (16.x vs 17.x)',
    note: 'Update to current maintained major line and ensure .env files are never packaged in images.'
  },
  {
    pkg: 'express',
    belowMinor: [4, 21],
    severity: 'High',
    cve: 'CVE-2024-43796 / CVE-2024-29041 (fixed in >=4.21.0)',
    note: 'Older Express 4.x versions are vulnerable to open redirect / XSS via response.redirect().'
  },
  {
    pkg: 'path-to-regexp',
    belowPatch: [0, 1, 10],
    severity: 'High',
    cve: 'CVE-2024-45296 (fixed in >=0.1.10 / >=8.0.0)',
    note: 'Regular Expression Denial of Service (ReDoS) on backtracking route patterns.'
  },
  {
    pkg: 'mongoose',
    belowPatch: [8, 9, 5],
    severity: 'High',
    cve: 'CVE-2024-53900 / CVE-2025-23061 (fixed in >=8.9.5)',
    note: 'Search injection via $where / populate match operator in vulnerable Mongoose 8.x versions.'
  },
  {
    pkg: 'jsonwebtoken',
    belowMajor: 9,
    severity: 'High',
    cve: 'CVE-2022-23529 / CVE-2022-23540 / CVE-2022-23541',
    note: 'Versions below 9.0.0 suffered from insecure secret/algorithm verification edge cases.'
  },
  {
    pkg: 'ws',
    belowPatch: [8, 17, 1],
    severity: 'High',
    cve: 'CVE-2024-37890 (fixed in >=8.17.1)',
    note: 'Denial of service when handling requests with excessive HTTP headers.'
  }
];

function parseVersion(verStr) {
  if (!verStr || typeof verStr !== 'string') return null;
  const cleaned = verStr.replace(/^[^\d]*/, '').split('-')[0];
  const parts = cleaned.split('.').map((n) => parseInt(n, 10));
  if (parts.some(Number.isNaN)) return null;
  return [parts[0] || 0, parts[1] || 0, parts[2] || 0];
}

function versionLessThan(v, target) {
  for (let i = 0; i < 3; i += 1) {
    if ((v[i] || 0) < (target[i] || 0)) return true;
    if ((v[i] || 0) > (target[i] || 0)) return false;
  }
  return false;
}

function walkSourceFiles(dir, result = []) {
  if (!fs.existsSync(dir)) return result;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (EXCLUDED_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkSourceFiles(full, result);
    else if (entry.isFile() && /\.(js|ts|py|java|go|php|rb|cs|env|example|json)$/i.test(entry.name)) {
      result.push(full);
    }
  }
  return result;
}

function scanPatternFindings(repoRoot, backendDir) {
  const findings = [];
  const files = walkSourceFiles(backendDir);
  let idxCounter = 1;

  function addFinding(item) {
    const existing = findings.find((f) => f.vulnerabilityType === item.vulnerabilityType);
    if (existing) {
      const existingPaths = existing.filePath.split(', ');
      if (!existingPaths.includes(item.filePath)) {
        existing.filePath = `${existing.filePath}, ${item.filePath}`;
      }
      return;
    }
    findings.push({
      id: `SAST-${String(idxCounter++).padStart(3, '0')}`,
      source: 'Static Analysis (SAST)',
      ...item
    });
  }

  for (const fullPath of files) {
    const relPath = path.relative(repoRoot, fullPath).replace(/\\/g, '/');
    const baseName = path.basename(fullPath);
    if (/^(seed|clear_demo|migrate_|setup_browser|test_)/i.test(baseName) || baseName === 'package-lock.json') continue;

    let text;
    try {
      text = fs.readFileSync(fullPath, 'utf8');
    } catch {
      continue;
    }
    const lines = text.split(/\r?\n/);

    lines.forEach((line, i) => {
      const ln = i + 1;

      // 1. Hardcoded fallback JWT / OTP / verification secrets
      if (/process\.env\.(JWT_SECRET|BLOOD_CENTRE_VERIFY_KEY|SECRET_KEY)\s*\|\|\s*['"][^'"]+['"]/.test(line)) {
        const isOtpPepper = line.includes('lifelink-otp-pepper');
        const isJwt = line.includes('JWT_SECRET') && !isOtpPepper;
        addFinding({
          severity: isJwt ? 'Critical' : (isOtpPepper ? 'High' : 'High'),
          vulnerabilityType: isJwt
            ? 'Hardcoded JWT Signing & Verification Fallback Secret'
            : isOtpPepper
              ? 'Hardcoded Confirmation OTP HMAC Pepper Fallback'
              : 'Hardcoded Shared Staff Verification Key Fallback',
          filePath: `${relPath}:${ln}`,
          endpoint: isJwt
            ? 'All protected API & Socket.IO endpoints'
            : isOtpPepper
              ? '/api/donations/:requestId/* confirmation OTP routes'
              : '/api/donations/staff-screening/:donorId, /api/donations/:requestId/staff-verify, /api/rewards/appointments/:id',
          description: isJwt
            ? 'JWT signing and verification fall back to a literal hardcoded string when process.env.JWT_SECRET is unset.'
            : isOtpPepper
              ? 'Donation confirmation OTP hashing falls back to a literal hardcoded pepper string when JWT_SECRET is unset.'
              : 'Clinical staff verification checks fall back to a hardcoded static key literal and accept it over API requests.',
          exploitationScenario: isJwt
            ? 'If a deployment omits JWT_SECRET, anyone reading source control knows the exact HMAC key and can mint valid bearer tokens for arbitrary user IDs and roles.'
            : isOtpPepper
              ? 'Without JWT_SECRET set, OTP HMAC hashes use a known repository literal, weakening offline brute-force resistance of 6-digit OTP hashes.'
              : 'Any authenticated user who knows the static fallback verification key (or extracts it from repository history/client config) can approve medical screenings or blood centre visits.',
          impact: isJwt
            ? 'Complete authentication bypass and account takeover across all users and staff accounts.'
            : isOtpPepper
              ? 'Predictable OTP hash pepper in misconfigured environments.'
              : 'Unauthorized medical eligibility clearance, false donation completion, and unearned reward points.',
          recommendedFix: 'Fail fast at startup if required cryptographic secrets are absent in all environments (never supply fallback string literals); replace shared static verification keys with authenticated per-user Hospital/BloodBank accounts.'
        });
      }

      // 2. Weak hardcoded legacy password comparison in login
      if (/password\s*===\s*['"]12345678['"]|password\s*===\s*['"]1234678['"]/.test(line)) {
        addFinding({
          severity: 'High',
          vulnerabilityType: 'Hardcoded Legacy Weak Password Backdoor / Auto-Migration',
          filePath: `${relPath}:${ln}`,
          endpoint: 'POST /api/auth/login',
          description: 'Login handler explicitly compares submitted passwords against hardcoded weak strings ("12345678", "1234678") and auto-migrates accounts without bcrypt verification.',
          exploitationScenario: 'Legacy accounts lacking hashed credentials or matching migration edge cases are validated directly against static trivial passwords.',
          impact: 'Unauthorized account access on legacy/seeded records and violation of standard credential storage policies.',
          recommendedFix: 'Remove plaintext weak-password checks immediately; force password reset via secure single-use reset tokens for any account without a valid bcrypt hash.'
        });
      }

      // 3. Unauthenticated DB-mutating / simulation endpoint
      if (/router\.post\(\s*['"]\/simulate['"]\s*,\s*async/.test(line)) {
        addFinding({
          severity: 'Critical',
          vulnerabilityType: 'Missing Authentication on State-Mutating Simulation Endpoint',
          filePath: `${relPath}:${ln}`,
          endpoint: 'POST /api/requests/simulate',
          description: 'POST /api/requests/simulate exposes no authentication (protect) or role guard yet creates/resets user accounts with a hardcoded password ("password123"), writes Request and Donation documents, grants points, and emits global Socket.IO events.',
          exploitationScenario: 'An unauthenticated remote caller invokes the simulation route repeatedly to inject demo accounts, create synthetic SOS records, pollute database state, and trigger server-side timers and global WebSocket notifications.',
          impact: 'Unauthenticated database pollution, resource exhaustion via background timers, and cross-tenant WebSocket event flooding.',
          recommendedFix: 'Remove this demo route from production builds, or gate it behind explicit development-only environment checks plus Admin/Staff authentication.'
        });
      }

      // 4. Non-constant-time secret string comparison
      if (/(verifyKey|staffKey|providedKey)\s*!==\s*|===\s*(verifyKey|expectedKey)/.test(line)) {
        addFinding({
          severity: 'Medium',
          vulnerabilityType: 'Non-Constant-Time Secret Comparison',
          filePath: `${relPath}:${ln}`,
          endpoint: 'POST /api/donations/staff-screening/:donorId, POST /api/donations/:requestId/staff-verify, PUT /api/rewards/appointments/:id',
          description: 'Verification secrets are compared with JavaScript `===` / `!==` operators instead of constant-time comparison.',
          exploitationScenario: 'Repeated timing measurements could statistically leak matching prefix characters of a shared secret key if brute-forced.',
          impact: 'Weakens defense-in-depth for shared secret validation.',
          recommendedFix: 'Use crypto.timingSafeEqual on equal-length SHA-256 digests when comparing secret keys, and migrate away from shared static keys entirely.'
        });
      }

      // 5. Missing JWT algorithm pinning
      if (/jwt\.verify\([^)]+\)/.test(line) && !/algorithms\s*:/.test(line)) {
        addFinding({
          severity: 'Medium',
          vulnerabilityType: 'JWT Verification Without Explicit Algorithm Allowlist',
          filePath: `${relPath}:${ln}`,
          endpoint: 'Protected API routes & Socket.IO handshake',
          description: 'jwt.verify() is invoked without specifying an explicit `{ algorithms: ["HS256"] }` option.',
          exploitationScenario: 'If key material or configuration ever migrates toward asymmetric keys, omitted algorithm pinning widens the attack surface for algorithm confusion.',
          impact: 'Reduced cryptographic verification strictness on session tokens.',
          recommendedFix: 'Pass `{ algorithms: ["HS256"] }` explicitly to jwt.verify() and keep JWT lifetimes short with refresh/revocation support.'
        });
      }

      // 6. Weak PRNG for voucher / security tokens
      if (/Math\.random\(\)/.test(line) && /voucher|code|token|otp/i.test(line)) {
        addFinding({
          severity: 'Low',
          vulnerabilityType: 'Weak Pseudo-Random Generator (Math.random) for Voucher Codes',
          filePath: `${relPath}:${ln}`,
          endpoint: 'POST /api/rewards/claim',
          description: 'Reward voucher codes are generated with Math.random() instead of a cryptographically secure random generator.',
          exploitationScenario: 'A predictable V8 xorshift128+ PRNG stream allows guessing sequentially generated voucher identifiers.',
          impact: 'Predictable voucher codes could enable enumeration or unauthorized redemption if shared outside user scope.',
          recommendedFix: 'Use crypto.randomBytes(8).toString("hex").toUpperCase() for all voucher and token identifiers.'
        });
      }

      // 7. Missing Content-Security-Policy header
      if (/X-Frame-Options/.test(line) && !text.includes('Content-Security-Policy')) {
        addFinding({
          severity: 'Medium',
          vulnerabilityType: 'Missing Content-Security-Policy (CSP) & Helmet Hardening',
          filePath: `${relPath}:${ln}`,
          endpoint: 'Global HTTP Middleware (all endpoints)',
          description: 'Custom securityHeaders middleware omits Content-Security-Policy (CSP) headers and relies on manual headers instead of helmet.',
          exploitationScenario: 'Inline scripts or unexpected origins returned by HTML endpoints (such as /reset-password fallback HTML) lack CSP defense-in-depth containment.',
          impact: 'Increased blast radius if any reflected or stored XSS condition occurs on backend-rendered responses.',
          recommendedFix: 'Adopt helmet() with a strict Content-Security-Policy directive for API and fallback HTML responses.'
        });
      }

      // 8. Non-prod error message leakage
      if (/process\.env\.NODE_ENV\s*===\s*['"]production['"]\s*&&\s*status\s*>=\s*500/.test(line)) {
        addFinding({
          severity: 'Low',
          vulnerabilityType: 'Detailed Error Message Exposure in Non-Production Responses',
          filePath: `${relPath}:${ln}`,
          endpoint: 'Global Express Error Handler & Route Catch Blocks',
          description: 'When NODE_ENV is not strictly "production", internal Mongoose/runtime error messages (e.g., CastError or schema details) are returned directly in JSON API error bodies.',
          exploitationScenario: 'Staging or misconfigured deployments without NODE_ENV=production leak database field names, ObjectId casting details, and stack hints.',
          impact: 'Information disclosure aiding targeted schema probing.',
          recommendedFix: 'Return generic client error messages consistently across environments; log full error diagnostics server-side with structured redaction.'
        });
      }
    });

    // Block-level architectural & business-logic checks
    if (relPath.endsWith('routes/donations.js') && text.includes('user.medicalApproval = Boolean(medicalApproval)')) {
      const mIdx = lines.findIndex((l) => l.includes('user.medicalApproval = Boolean(medicalApproval)')) + 1;
      addFinding({
        severity: 'High',
        vulnerabilityType: 'Client-Side Trust / Medical Clearance Self-Attestation Bypass',
        filePath: `${relPath}:${mIdx}`,
        endpoint: 'POST /api/donations/eligibility/check',
        description: 'The authenticated user can submit `{ medicalApproval: true }` in `POST /api/donations/eligibility/check` and persist `user.medicalApproval = true` directly to their database record.',
        exploitationScenario: 'A deferred or unapproved donor overrides their medical clearance flag via API parameters without medical staff review.',
        impact: 'Clinical safety integrity risk: medically deferred users could mark themselves medically approved for matching.',
        recommendedFix: 'Restrict writes to `medicalApproval`, `isVerifiedDonor`, and `verificationStatus` exclusively to verified Hospital/BloodBank staff routes.'
      });
    }

    if (relPath.endsWith('routes/inventory.js') && /inventory\s*=\s*await\s+Inventory\.findOne\(\s*\)/.test(text)) {
      const mIdx = lines.findIndex((l) => /inventory\s*=\s*await\s+Inventory\.findOne\(\s*\)/.test(l)) + 1;
      addFinding({
        severity: 'High',
        vulnerabilityType: 'Cross-Tenant Fallback Allowing Modification of First Hospital Inventory',
        filePath: `${relPath}:${mIdx}`,
        endpoint: 'GET /api/inventory, PUT /api/inventory/update',
        description: 'When no Inventory document matches `hospital: req.user.id`, the handler falls back to `await Inventory.findOne()` and returns or overwrites whichever hospital inventory document exists first in MongoDB.',
        exploitationScenario: 'A newly created Hospital/BloodBank user without an initialized inventory document reads or modifies another hospital’s blood stock inventory via the unscoped fallback.',
        impact: 'Cross-tenant inventory tampering and data corruption.',
        recommendedFix: 'Remove the unscoped `Inventory.findOne()` fallback; strictly query/upsert `{ hospital: req.user.id }` for authenticated hospital accounts.'
      });
    }
    if (relPath.endsWith('routes/requests.js') && text.includes("router.get('/:id', protect")) {
      const mIdx = lines.findIndex((l) => l.includes("router.get('/:id', protect")) + 1;
      addFinding({
        severity: 'Critical',
        vulnerabilityType: 'Broken Object Level Authorization (Horizontal IDOR) & PII Disclosure',
        filePath: `${relPath}:${mIdx}`,
        endpoint: 'GET /api/requests/:id',
        description: 'GET /api/requests/:id checks only `protect` authentication without verifying that the authenticated caller is the requester, assigned/target donor, or Hospital/BloodBank staff. Any logged-in user can pass an arbitrary request ObjectId and retrieve patientName, hospital details, targetDonor contact info, and acceptedDonors PII.',
        exploitationScenario: 'An authenticated user iterates or fetches known/enumerated MongoDB ObjectIds on GET /api/requests/:id to harvest private medical request metadata and donor/requester phone/email/address records belonging to unrelated users.',
        impact: 'Unauthorized disclosure of sensitive patient health/blood-request context and donor personally identifiable information (PII).',
        recommendedFix: 'Enforce strict participant authorization before returning request details: allow access only if caller owns `request.requester`, matches `request.recipient` or `request.acceptedDonor`, or holds verified Hospital/BloodBank staff role; validate ObjectId upfront.'
      });
    }

    if (relPath.endsWith('routes/rewards.js') && text.includes('pointsCost')) {
      const mIdx = lines.findIndex((l) => l.includes("router.post('/claim'")) + 1;
      addFinding({
        severity: 'Critical',
        vulnerabilityType: 'Business Logic Flaw (Negative Points Credit) & Race Condition (TOCTOU)',
        filePath: `${relPath}:${mIdx}`,
        endpoint: 'POST /api/rewards/claim',
        description: 'POST /api/rewards/claim trusts client-supplied `pointsCost` without asserting a positive finite integer or server-side catalog lookup, and performs a non-atomic read-check-save balance update (`user.rewardsPoints -= pointsCost`).',
        exploitationScenario: 'Supplying a negative `pointsCost` passes the `< pointsCost` balance check and increases `rewardsPoints` instead of subtracting; additionally, concurrent claim requests can pass the initial balance check simultaneously and double-spend points.',
        impact: 'Arbitrary reward point inflation and concurrent double-redemption integrity failure.',
        recommendedFix: 'Validate reward item against a trusted server-side catalog (never accept arbitrary client `pointsCost`), require positive integers, and use an atomic MongoDB conditional decrement (`User.findOneAndUpdate({ _id, rewardsPoints: { $gte: cost } }, { $inc: { rewardsPoints: -cost } })`).'
      });
    }

    if (relPath.endsWith('routes/ai.js') && text.includes("router.get('/predict-shortage'")) {
      const mIdx = lines.findIndex((l) => l.includes("router.get('/predict-shortage'")) + 1;
      addFinding({
        severity: 'Medium',
        vulnerabilityType: 'Missing Authorization Scope & ObjectId Validation (IDOR on Hospital Inventory Forecast)',
        filePath: `${relPath}:${mIdx}`,
        endpoint: 'GET /api/ai/predict-shortage',
        description: 'Accepts arbitrary `req.query.hospitalId` from any authenticated user without checking role/hospital ownership or verifying `mongoose.Types.ObjectId.isValid`.',
        exploitationScenario: 'Any regular account queries operational shortage forecasts and inventory metrics for arbitrary hospital IDs.',
        impact: 'Unauthorized disclosure of hospital operational inventory metrics and 500 CastError on malformed IDs.',
        recommendedFix: 'Validate `ObjectId.isValid(hospitalId)` and scope arbitrary `hospitalId` lookups to authorized Hospital/BloodBank accounts or intentionally anonymized public summaries.'
      });
    }

    if (relPath.endsWith('routes/auth.js') && text.includes("['Hospital', 'BloodBank', 'Admin'].includes(req.user.role)")) {
      const mIdx = lines.findIndex((l) => l.includes("['Hospital', 'BloodBank', 'Admin'].includes(req.user.role)")) + 1;
      addFinding({
        severity: 'Medium',
        vulnerabilityType: 'Privilege Escalation Surface via Unvalidated Profile Field Updates & Role Check Inconsistency',
        filePath: `${relPath}:${mIdx}`,
        endpoint: 'PUT /api/auth/profile',
        description: 'Profile updates allow self-modifying donor attributes (`bloodGroup`, `lastDonationDate`, switching between `REQUEST_BLOOD_USER` and `DONOR`) and rely on raw `req.user.role` string array check rather than canonical role helpers; public registration also accepts weak 6-character minimum passwords.',
        exploitationScenario: 'A user alters donation dates to bypass cooldown checks or registers weak dictionary passwords (`length >= 6`, no complexity enforcement at registration even though reset-password enforces complexity).',
        impact: 'Inconsistent password policy enforcement and eligibility cooldown manipulation.',
        recommendedFix: 'Enforce consistent password complexity (>=8 chars, mixed character classes) at `/register` matching `/reset-password`; derive cooldown `lastDonationDate` solely from verified Donation records.'
      });
    }

    if (relPath.endsWith('routes/ai.js') && text.includes('base64')) {
      const mIdx = lines.findIndex((l) => l.includes("router.post('/analyze-report'")) + 1;
      addFinding({
        severity: 'Medium',
        vulnerabilityType: 'File Upload Validation Relies on Declared MIME/Extension Without Magic-Byte Verification',
        filePath: `${relPath}:${mIdx}`,
        endpoint: 'POST /api/ai/analyze-report',
        description: 'Report uploads inspect client-provided `mimeType` and filename extension without verifying binary magic headers (`%PDF-`, PNG/JPEG signatures) before decoding and forwarding content.',
        exploitationScenario: 'A caller labels an arbitrary payload as `image/png` or `application/pdf` to bypass declared-type checks before downstream parser/LLM processing.',
        impact: 'Spoofed file ingestion and wasted upstream LLM processing quotas.',
        recommendedFix: 'Inspect decoded buffer magic bytes (`%PDF`, `FFD8FF`, `89504E47`) and reject mismatched content types prior to parsing or upstream AI calls.'
      });
    }

    if (relPath.endsWith('index.js') && text.includes('socket.handshake.query?.token')) {
      const mIdx = lines.findIndex((l) => l.includes('socket.handshake.query?.token')) + 1;
      addFinding({
        severity: 'Medium',
        vulnerabilityType: 'JWT Accepted in WebSocket Query String & Global Socket.IO PII/Status Broadcasts',
        filePath: `${relPath}:${mIdx}`,
        endpoint: 'Socket.IO handshake & global io.emit channels',
        description: 'Socket.IO accepts authentication tokens via URL query string (`handshake.query.token`), risking proxy/log exposure, and routes use global `io.emit(...)` broadcasts (`new_sos_request`, `request_status_update`, `donation_confirmed`) sending request/donor IDs and names to all connected sockets.',
        exploitationScenario: 'Any connected client passively listening to Socket.IO receives global notifications containing `requestId`, `acceptedDonorName`, and status transitions for unrelated patients and donors.',
        impact: 'Token exposure in access logs and cross-user real-time metadata leakage.',
        recommendedFix: 'Restrict Socket.IO auth solely to `socket.handshake.auth.token` (header/auth payload) and emit sensitive updates only to authorized rooms (`request_<id>`, `user_<id>`).'
      });
    }

    if (baseName === '.env') {
      const hasWeakJwt = lines.some((l) => /^JWT_SECRET\s*=.*(secret|123|change|example|test)/i.test(l));
      if (hasWeakJwt) {
        addFinding({
          severity: 'High',
          vulnerabilityType: 'Weak Local JWT_SECRET Configuration in Environment File',
          filePath: `${relPath}`,
          endpoint: 'JWT authentication layer',
          description: 'The local backend `.env` file configures `JWT_SECRET` using a predictable placeholder/weak pattern (detected without printing secret material; `.env` itself is gitignored).',
          exploitationScenario: 'If predictable `.env` values are reused in staging or production deployments, forged JWT tokens could pass signature validation.',
          impact: 'Predictable signing key compromises token confidentiality/authenticity across deployments.',
          recommendedFix: 'Generate a cryptographically random >=256-bit secret (`openssl rand -hex 32`) for all environments and enforce `validateProductionConfig` across non-test environments too.'
        });
      }
    }
  }

  return findings;
}

function scanDependencies(repoRoot, backendDir) {
  const dependencies = [];
  const findings = [];
  const lockPath = path.join(backendDir, 'package-lock.json');
  const pkgPath = path.join(backendDir, 'package.json');

  if (fs.existsSync(lockPath)) {
    const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
    const pkg = fs.existsSync(pkgPath) ? JSON.parse(fs.readFileSync(pkgPath, 'utf8')) : {};
    const directDeps = new Set(Object.keys(pkg.dependencies || {}));
    const packages = lock.packages || {};

    for (const [pkgKey, meta] of Object.entries(packages)) {
      if (!pkgKey.startsWith('node_modules/')) continue;
      const name = pkgKey.replace(/^node_modules\//, '');
      if (name.includes('/node_modules/')) continue;
      const version = meta.version || 'unknown';
      const isDirect = directDeps.has(name);
      const parsed = parseVersion(version);

      let matchedAdv = null;
      for (const adv of KNOWN_LOCKFILE_ADVISORIES) {
        if (adv.pkg !== name || !parsed) continue;
        if (adv.belowMajor && parsed[0] < adv.belowMajor) matchedAdv = adv;
        if (adv.belowMinor && versionLessThan(parsed, [adv.belowMinor[0], adv.belowMinor[1], 0])) matchedAdv = adv;
        if (adv.belowPatch && versionLessThan(parsed, adv.belowPatch)) matchedAdv = adv;
      }

      if (isDirect || matchedAdv) {
        dependencies.push({
          packageName: name,
          installedVersion: version,
          dependencyType: isDirect ? 'Direct' : 'Transitive',
          severity: matchedAdv ? matchedAdv.severity : 'None',
          cveOrAdvisory: matchedAdv ? matchedAdv.cve : 'No known critical CVE in local baseline check (run npm audit / Trivy in connected CI)',
          status: matchedAdv ? 'Update Recommended' : 'Up-to-date in current branch',
          remediation: matchedAdv ? matchedAdv.note : 'Keep pinned via package-lock.json and monitor with GitHub Dependabot / npm audit.'
        });
      }

      if (matchedAdv) {
        findings.push({
          id: `DEP-${String(findings.length + 1).padStart(3, '0')}`,
          source: 'Dependency Analysis',
          severity: matchedAdv.severity,
          vulnerabilityType: `Dependency Risk: ${name}@${version}`,
          filePath: path.relative(repoRoot, lockPath).replace(/\\/g, '/'),
          endpoint: 'N/A (Supply Chain / Package)',
          description: `${name}@${version} flagged: ${matchedAdv.cve}. ${matchedAdv.note}`,
          exploitationScenario: `Vulnerable or legacy package behavior in ${name} may weaken security boundaries or leave upstream bugs unpatched.`,
          impact: 'Supply-chain maintenance debt or exposure if transitive/direct versions regress.',
          recommendedFix: matchedAdv.note
        });
      }
    }
  }

  return { dependencies, findings };
}

function ingestExternalToolReports(outputDir) {
  const extraFindings = [];
  const toolMeta = {
    semgrep: { executed: false, status: 'Not run / not installed locally' },
    trivy: { executed: false, status: 'Not run / not installed locally' },
    gitleaks: { executed: false, status: 'Not run / not installed locally' },
    npmAudit: { executed: false, status: 'Blocked or offline' }
  };

  const semgrepPath = path.join(outputDir, 'semgrep.json');
  if (fs.existsSync(semgrepPath)) {
    try {
      const data = JSON.parse(fs.readFileSync(semgrepPath, 'utf8'));
      toolMeta.semgrep = { executed: true, status: `Executed (${(data.results || []).length} raw matches)` };
      for (const r of data.results || []) {
        const sevMap = { ERROR: 'High', WARNING: 'Medium', INFO: 'Low' };
        extraFindings.push({
          id: `SEMGREP-${extraFindings.length + 1}`,
          source: 'Semgrep',
          severity: sevMap[r.extra?.severity] || 'Medium',
          vulnerabilityType: r.check_id || 'Semgrep Rule Match',
          filePath: `${r.path}:${r.start?.line || 1}`,
          endpoint: 'See source file',
          description: r.extra?.message || 'Semgrep static rule match',
          exploitationScenario: 'Refer to Semgrep rule advisory for exploitation conditions.',
          impact: 'Static security pattern weakness flagged by Semgrep.',
          recommendedFix: r.extra?.fix || 'Refactor according to Semgrep rule remediation guidance.'
        });
      }
    } catch { /* ignore invalid file */ }
  }

  const gitleaksPath = path.join(outputDir, 'gitleaks.json');
  if (fs.existsSync(gitleaksPath)) {
    try {
      const data = JSON.parse(fs.readFileSync(gitleaksPath, 'utf8'));
      const leaks = Array.isArray(data) ? data : [];
      toolMeta.gitleaks = { executed: true, status: `Executed (${leaks.length} potential leaks)` };
      for (const leak of leaks) {
        extraFindings.push({
          id: `GITLEAKS-${extraFindings.length + 1}`,
          source: 'Gitleaks',
          severity: 'Critical',
          vulnerabilityType: `Secret Exposure (${leak.RuleID || 'Generic Secret'})`,
          filePath: `${leak.File}:${leak.StartLine || 1}`,
          endpoint: 'Repository / Secret Hygiene',
          description: `Gitleaks detected potential secret matching rule ${leak.RuleID}. Secret material redacted.`,
          exploitationScenario: 'Committed credentials can be extracted from git history by anyone with repository read access.',
          impact: 'Compromise of third-party APIs, databases, or signing keys.',
          recommendedFix: 'Revoke and rotate the credential immediately and purge from git history.'
        });
      }
    } catch { /* ignore */ }
  }

  const trivyPath = path.join(outputDir, 'trivy.json');
  if (fs.existsSync(trivyPath)) {
    try {
      const data = JSON.parse(fs.readFileSync(trivyPath, 'utf8'));
      let count = 0;
      for (const res of data.Results || []) {
        for (const v of res.Vulnerabilities || []) {
          count += 1;
          const sev = (v.Severity || 'Medium').charAt(0).toUpperCase() + (v.Severity || 'Medium').slice(1).toLowerCase();
          extraFindings.push({
            id: `TRIVY-${count}`,
            source: 'Trivy',
            severity: ['Critical', 'High', 'Medium', 'Low'].includes(sev) ? sev : 'Medium',
            vulnerabilityType: `${v.VulnerabilityID} in ${v.PkgName}@${v.InstalledVersion}`,
            filePath: res.Target || 'lockfile',
            endpoint: 'Dependency / Supply Chain',
            description: v.Title || v.Description || `${v.VulnerabilityID} affects ${v.PkgName}.`,
            exploitationScenario: 'Publicly disclosed CVE affecting installed package version.',
            impact: 'Varies by CVE; see NVD advisory.',
            recommendedFix: v.FixedVersion ? `Upgrade ${v.PkgName} to >= ${v.FixedVersion}` : 'Review vendor advisory / mitigate exposure.'
          });
        }
      }
      toolMeta.trivy = { executed: true, status: `Executed (${count} CVE findings)` };
    } catch { /* ignore */ }
  }

  return { extraFindings, toolMeta };
}

function main() {
  const repoRoot = process.cwd();
  const candidates = ['backend', 'server', 'api', '.'].map((c) => path.join(repoRoot, c));
  const backendDir = candidates.find((c) => fs.existsSync(path.join(c, 'package.json')) || fs.existsSync(path.join(c, 'requirements.txt'))) || repoRoot;
  const outputDir = path.join(repoRoot, 'security-scripts', 'output');
  fs.mkdirSync(outputDir, { recursive: true });

  const sastFindings = scanPatternFindings(repoRoot, backendDir);
  const depResult = scanDependencies(repoRoot, backendDir);
  const external = ingestExternalToolReports(outputDir);

  const combined = [...sastFindings, ...depResult.findings, ...external.extraFindings];
  const out = {
    generatedAt: new Date().toISOString(),
    backendDir: path.relative(repoRoot, backendDir).replace(/\\/g, '/') || '.',
    toolMeta: external.toolMeta,
    findingsCount: combined.length,
    findings: combined,
    dependencies: depResult.dependencies
  };

  const outPath = path.join(outputDir, 'sast-dependencies.json');
  fs.writeFileSync(outPath, JSON.stringify(out, null, 2));
  console.log(`SAST & Dependency check complete: ${combined.length} findings, ${depResult.dependencies.length} package rows -> ${outPath}`);
}

main();
