#!/usr/bin/env node
/**
 * Consolidates Discovery, SAST, Dependency Analysis, and Non-Destructive DAST
 * results into student/auditor-friendly deliverables under `Vulnerability Test Results/`:
 *  - security-review.md
 *  - executive-summary.md
 *  - dependency-report.md
 *  - endpoint-inventory.xlsx (4 sheets)
 *  - findings.xlsx (4 sheets)
 */

const fs = require('fs');
const path = require('path');

function loadExcelJS(repoRoot) {
  const searchPaths = [
    path.join(repoRoot, 'node_modules', 'exceljs'),
    path.join(repoRoot, 'security-scripts', 'node_modules', 'exceljs'),
    path.join(repoRoot, 'selenium-tests', 'node_modules', 'exceljs'),
    path.join(repoRoot, 'appium-tests', 'node_modules', 'exceljs')
  ];
  for (const p of searchPaths) {
    if (fs.existsSync(p)) return require(p);
  }
  return require('exceljs');
}

function readJsonOrNull(filePath) {
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

const SEVERITY_ORDER = { Critical: 0, High: 1, Medium: 2, Low: 3 };

function computeSummary(findings) {
  const counts = { Critical: 0, High: 0, Medium: 0, Low: 0 };
  for (const f of findings) {
    if (counts[f.severity] !== undefined) counts[f.severity] += 1;
  }
  const total = findings.length;
  const penalty = counts.Critical * 10 + counts.High * 5 + counts.Medium * 2 + counts.Low * 1;
  const score = Math.max(0, 100 - penalty);
  return { counts, total, score };
}

function styleHeaderRow(row, fillArgb = 'FF1E293B') {
  row.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
  row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fillArgb } };
  row.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
  row.height = 24;
}

function severityFill(sev) {
  const map = {
    Critical: { bg: 'FFFEE2E2', fg: 'FF991B1B' },
    High: { bg: 'FFFFEDD5', fg: 'FF9A3412' },
    Medium: { bg: 'FFFEF9C3', fg: 'FF854D0E' },
    Low: { bg: 'FFDBEAFE', fg: 'FF1E40AF' },
    None: { bg: 'FFDCFCE7', fg: 'FF166534' }
  };
  return map[sev] || { bg: 'FFF1F5F9', fg: 'FF334155' };
}

async function buildWorkbook(ExcelJS, outPath, title, data) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'LifeLink AI DevSecOps Security Pipeline';
  wb.created = new Date();

  const { findings, endpoints, dependencies, summary, discovery, dast } = data;

  // Sheet 1: Security Findings
  const s1 = wb.addWorksheet('Security Findings');
  s1.columns = [
    { header: 'Finding ID', key: 'id', width: 14 },
    { header: 'Severity', key: 'severity', width: 12 },
    { header: 'Source', key: 'source', width: 20 },
    { header: 'Vulnerability Type', key: 'vulnerabilityType', width: 38 },
    { header: 'File Path', key: 'filePath', width: 38 },
    { header: 'Endpoint', key: 'endpoint', width: 32 },
    { header: 'Description', key: 'description', width: 48 },
    { header: 'Exploitation Scenario', key: 'exploitationScenario', width: 44 },
    { header: 'Impact', key: 'impact', width: 36 },
    { header: 'Recommended Fix', key: 'recommendedFix', width: 48 }
  ];
  styleHeaderRow(s1.getRow(1));
  s1.views = [{ state: 'frozen', ySplit: 1 }];
  s1.autoFilter = 'A1:J1';
  for (const f of findings) {
    const row = s1.addRow(f);
    row.alignment = { vertical: 'top', wrapText: true };
    const badge = severityFill(f.severity);
    const sevCell = row.getCell('severity');
    sevCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: badge.bg } };
    sevCell.font = { bold: true, color: { argb: badge.fg } };
  }

  // Sheet 2: Endpoint Inventory
  const s2 = wb.addWorksheet('Endpoint Inventory');
  s2.columns = [
    { header: '#', key: 'idx', width: 7 },
    { header: 'Endpoint', key: 'endpoint', width: 40 },
    { header: 'HTTP Method', key: 'method', width: 14 },
    { header: 'Authentication Required', key: 'authRequired', width: 22 },
    { header: 'Expected Roles', key: 'expectedRoles', width: 38 },
    { header: 'Controller / File Path', key: 'controllerFile', width: 42 }
  ];
  styleHeaderRow(s2.getRow(1), 'FF0F4C81');
  s2.views = [{ state: 'frozen', ySplit: 1 }];
  s2.autoFilter = 'A1:F1';
  endpoints.forEach((ep, i) => {
    const row = s2.addRow({ idx: i + 1, ...ep });
    row.alignment = { vertical: 'top', wrapText: true };
    if (ep.authRequired === 'No') {
      row.getCell('authRequired').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
      row.getCell('authRequired').font = { bold: true, color: { argb: 'FF92400E' } };
    }
  });

  // Sheet 3: Dependency Vulnerabilities
  const s3 = wb.addWorksheet('Dependency Vulnerabilities');
  s3.columns = [
    { header: 'Package Name', key: 'packageName', width: 24 },
    { header: 'Installed Version', key: 'installedVersion', width: 18 },
    { header: 'Dependency Type', key: 'dependencyType', width: 16 },
    { header: 'Severity', key: 'severity', width: 12 },
    { header: 'CVE / Advisory / Outdated Status', key: 'cveOrAdvisory', width: 44 },
    { header: 'Audit Status', key: 'status', width: 24 },
    { header: 'Remediation Guidance', key: 'remediation', width: 48 }
  ];
  styleHeaderRow(s3.getRow(1), 'FF1E3A5F');
  s3.views = [{ state: 'frozen', ySplit: 1 }];
  s3.autoFilter = 'A1:G1';
  for (const dep of dependencies) {
    const row = s3.addRow(dep);
    row.alignment = { vertical: 'top', wrapText: true };
    const badge = severityFill(dep.severity);
    row.getCell('severity').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: badge.bg } };
    row.getCell('severity').font = { bold: true, color: { argb: badge.fg } };
  }

  // Sheet 4: Risk Summary
  const s4 = wb.addWorksheet('Risk Summary');
  s4.columns = [
    { header: 'Metric / Category', key: 'metric', width: 38 },
    { header: 'Value / Count', key: 'value', width: 28 },
    { header: 'Details / Formula Notes', key: 'notes', width: 64 }
  ];
  styleHeaderRow(s4.getRow(1), 'FF111827');
  s4.addRows([
    { metric: 'Report Title', value: title, notes: `Generated at ${new Date().toISOString()}` },
    { metric: 'Detected Language & Framework', value: `${discovery.techStack.language} / ${discovery.techStack.framework}`, notes: `Manifest: ${discovery.techStack.detectedFrom}` },
    { metric: 'Database & ORM', value: `${discovery.techStack.database.join(', ')} / ${discovery.techStack.orm.join(', ')}`, notes: discovery.techStack.architecture },
    { metric: 'Critical Findings', value: { formula: 'COUNTIF(\'Security Findings\'!B:B,"Critical")' }, notes: 'Immediate remediation required (10-point deduction each)' },
    { metric: 'High Findings', value: { formula: 'COUNTIF(\'Security Findings\'!B:B,"High")' }, notes: 'Prioritize prior to release (5-point deduction each)' },
    { metric: 'Medium Findings', value: { formula: 'COUNTIF(\'Security Findings\'!B:B,"Medium")' }, notes: 'Defense-in-depth hardening (2-point deduction each)' },
    { metric: 'Low Findings', value: { formula: 'COUNTIF(\'Security Findings\'!B:B,"Low")' }, notes: 'Hygiene / best-practice improvements (1-point deduction each)' },
    { metric: 'Total Security Findings', value: { formula: 'SUM(B5:B8)' }, notes: `Static count verified: ${summary.total}` },
    { metric: 'Total Discovered API Endpoints', value: { formula: 'COUNTA(\'Endpoint Inventory\'!B:B)-1' }, notes: `Public: ${discovery.publicEndpointsCount} | Protected: ${discovery.protectedEndpointsCount}` },
    { metric: 'Dependency Rows Audited', value: { formula: 'COUNTA(\'Dependency Vulnerabilities\'!A:A)-1' }, notes: 'Direct dependencies + lockfile-checked advisories' },
    { metric: 'Live Non-Destructive DAST Checks', value: dast?.executed ? `${dast.passedChecks}/${dast.totalChecks} Passed` : 'Skipped (API offline)', notes: dast?.executed ? `Verified against ${dast.baseUrl}` : (dast?.reason || 'Not started') },
    { metric: 'Overall Security Score (/100)', value: `${summary.score}/100`, notes: 'Formula: max(0, 100 - (10*Critical + 5*High + 2*Medium + 1*Low))' }
  ]);
  s4.eachRow((row, rowNumber) => {
    if (rowNumber > 1) row.alignment = { vertical: 'top', wrapText: true };
  });

  await wb.xlsx.writeFile(outPath);
}

function buildExecutiveSummaryMd(data) {
  const { summary, findings, discovery, dast } = data;
  const topRisks = findings.slice(0, 3);
  return `# Executive Summary

## Backend Assessment Overview

- **Project:** LifeLink AI Backend
- **Detected Stack:** ${discovery.techStack.language} — ${discovery.techStack.framework}
- **Architecture:** ${discovery.techStack.architecture}
- **Database / ORM:** ${discovery.techStack.database.join(', ') || 'N/A'} (${discovery.techStack.orm.join(', ') || 'N/A'})
- **API Endpoints Discovered:** ${discovery.totalEndpoints} (${discovery.protectedEndpointsCount} authenticated, ${discovery.publicEndpointsCount} public)
- **Live Non-Destructive DAST Status:** ${dast?.executed ? `Executed against ${dast.baseUrl} (${dast.passedChecks}/${dast.totalChecks} posture checks passed)` : `Offline / Skipped (${dast?.reason || 'N/A'})`}

Total Findings

Critical: ${summary.counts.Critical}
High: ${summary.counts.High}
Medium: ${summary.counts.Medium}
Low: ${summary.counts.Low}

Most Critical Risks

1. ${topRisks[0] ? `**${topRisks[0].vulnerabilityType}** (\`${topRisks[0].endpoint}\`, \`${topRisks[0].filePath}\`): ${topRisks[0].impact}` : 'None'}
2. ${topRisks[1] ? `**${topRisks[1].vulnerabilityType}** (\`${topRisks[1].endpoint}\`, \`${topRisks[1].filePath}\`): ${topRisks[1].impact}` : 'None'}
3. ${topRisks[2] ? `**${topRisks[2].vulnerabilityType}** (\`${topRisks[2].endpoint}\`, \`${topRisks[2].filePath}\`): ${topRisks[2].impact}` : 'None'}

Overall Security Score

${summary.score}/100

> **Scoring Methodology:** Starts at 100 and deducts 10 points per Critical finding, 5 per High finding, 2 per Medium finding, and 1 per Low finding (\`max(0, 100 - penalty)\`).

## Priority Remediation Roadmap

1. **Immediate (Critical Fixes):** Remove unauthenticated \`POST /api/requests/simulate\`, enforce participant ownership authorization on \`GET /api/requests/:id\`, enforce positive server-side catalog validation plus atomic conditional \`$inc\` decrements on \`POST /api/rewards/claim\`, and eliminate hardcoded fallback secrets for \`JWT_SECRET\`.
2. **Short-Term (High Priority):** Remove weak legacy string checks in \`POST /api/auth/login\`, restrict \`medicalApproval\` mutations on \`POST /api/donations/eligibility/check\`, remove shared static \`BLOOD_CENTRE_VERIFY_KEY\` bypasses, remove unscoped \`Inventory.findOne()\` fallback in \`inventory.js\`, and replace placeholder \`JWT_SECRET\` in local \`.env\`.
3. **Hardening (Medium / Low):** Add \`Content-Security-Policy\` headers via \`helmet\`, pin \`algorithms: ['HS256']\` in \`jwt.verify()\`, verify file upload magic bytes in \`/api/ai/analyze-report\`, scope Socket.IO notifications to authorized rooms without query-string tokens, enforce strong password complexity at \`/register\`, and use \`crypto.randomBytes\` for reward vouchers.
`;
}

function buildSecurityReviewMd(data) {
  const { discovery, findings, summary, dast, sast } = data;
  const lines = [];
  lines.push('# Comprehensive Backend Security Assessment Report\n');
  lines.push(`Generated: ${new Date().toISOString()}\n`);

  lines.push('## Phase 1 — Backend Inventory Report\n');
  lines.push('| Attribute | Detected Implementation |');
  lines.push('|---|---|');
  lines.push(`| Language | ${discovery.techStack.language} |`);
  lines.push(`| Framework | ${discovery.techStack.framework} |`);
  lines.push(`| API Architecture | ${discovery.techStack.architecture} |`);
  lines.push(`| Authentication Mechanism | ${discovery.techStack.authMechanism.join('; ') || 'Custom'} |`);
  lines.push(`| Authorization Model | ${discovery.techStack.authorizationModel.join('; ') || 'Custom'} |`);
  lines.push(`| Database Technology | ${discovery.techStack.database.join(', ') || 'None detected'} |`);
  lines.push(`| ORM / ODM Usage | ${discovery.techStack.orm.join(', ') || 'None detected'} |`);
  lines.push(`| API Documentation | ${discovery.techStack.apiDocs} |`);
  lines.push(`| Security & Core Middleware | ${discovery.techStack.middleware.join('; ') || 'None'} |`);
  lines.push(`| File Upload Functionality | ${discovery.techStack.fileUploads} |`);
  lines.push(`| Session / Real-Time Handling | ${discovery.techStack.sessionAndRealtime.join('; ') || 'Stateless'} |`);
  lines.push(`| Third-Party Integrations | ${discovery.techStack.thirdPartyIntegrations.join('; ') || 'None'} |`);
  lines.push('');

  lines.push('## Risk Distribution Summary\n');
  lines.push(`- **Total Findings:** ${summary.total}`);
  lines.push(`- **Critical:** ${summary.counts.Critical} | **High:** ${summary.counts.High} | **Medium:** ${summary.counts.Medium} | **Low:** ${summary.counts.Low}`);
  lines.push(`- **Overall Security Score:** ${summary.score}/100\n`);

  if (dast) {
    lines.push('## Phase 4 — Non-Destructive Live API Posture Checks\n');
    if (dast.executed) {
      lines.push(`Target URL: \`${dast.baseUrl}\` — **${dast.passedChecks}/${dast.totalChecks}** posture checks passed (read-only \`GET\`/\`OPTIONS\` only; zero mutations executed).\n`);
      lines.push('| Check | Method & Path | HTTP Status | Outcome | Observed Detail |');
      lines.push('|---|---|---|---|---|');
      for (const c of dast.checks) {
        lines.push(`| ${c.name} | \`${c.method} ${c.path}\` | ${c.status} | ${c.passed ? 'PASS' : 'FLAGGED'} | ${c.detail} |`);
      }
      lines.push('');
    } else {
      lines.push(`Live checks skipped: ${dast.reason}\n`);
    }
  }

  lines.push('## External Scanners Status\n');
  const tm = sast?.toolMeta || {};
  lines.push(`- **Semgrep:** ${tm.semgrep?.status || 'Not executed locally (configured in GitHub Actions workflow)'}`);
  lines.push(`- **Trivy:** ${tm.trivy?.status || 'Not executed locally (configured in GitHub Actions workflow)'}`);
  lines.push(`- **Gitleaks:** ${tm.gitleaks?.status || 'Not executed locally (configured in GitHub Actions workflow)'}`);
  lines.push(`- **Built-in Multi-Stack SAST + Lockfile Analyzer:** Executed (${summary.total} findings)\n`);

  lines.push('## Phase 6 — Detailed Security Findings\n');
  findings.forEach((f, idx) => {
    lines.push(`### ${idx + 1}. [${f.severity}] ${f.vulnerabilityType} (\`${f.id}\`)`);
    lines.push(`- **Severity:** ${f.severity}`);
    lines.push(`- **Vulnerability Type:** ${f.vulnerabilityType}`);
    lines.push(`- **File Path:** \`${f.filePath}\``);
    lines.push(`- **Endpoint:** \`${f.endpoint}\``);
    lines.push(`- **Description:** ${f.description}`);
    lines.push(`- **Exploitation Scenario:** ${f.exploitationScenario}`);
    lines.push(`- **Impact:** ${f.impact}`);
    lines.push(`- **Recommended Fix:** ${f.recommendedFix}\n`);
  });

  return lines.join('\n');
}

function buildDependencyReportMd(data) {
  const { dependencies, sast } = data;
  const tm = sast?.toolMeta || {};
  const lines = [];
  lines.push('# Dependency & Supply-Chain Security Report\n');
  lines.push(`Generated: ${new Date().toISOString()}\n`);
  lines.push('## Scanner Execution Summary\n');
  lines.push(`- **Semgrep:** ${tm.semgrep?.status || 'Not installed in offline environment; automated in .github/workflows/security-review.yml'}`);
  lines.push(`- **Trivy:** ${tm.trivy?.status || 'Not installed in offline environment; automated in .github/workflows/security-review.yml'}`);
  lines.push(`- **Gitleaks:** ${tm.gitleaks?.status || 'Not installed in offline environment; automated in .github/workflows/security-review.yml'}`);
  lines.push(`- **npm audit:** Online registry advisory POST blocked in sandboxed offline mode (automated in CI via \`.github/workflows/security-review.yml\`).\n`);

  lines.push('## Direct & Advisory-Checked Dependencies (`backend/package-lock.json`)\n');
  lines.push('| Package | Installed Version | Type | Severity | CVE / Advisory / Outdated Status | Remediation |');
  lines.push('|---|---|---|---|---|---|');
  for (const d of dependencies) {
    lines.push(`| ${d.packageName} | ${d.installedVersion} | ${d.dependencyType} | ${d.severity} | ${d.cveOrAdvisory} | ${d.remediation} |`);
  }
  lines.push('\n## Supply-Chain & Maintenance Recommendations\n');
  lines.push('1. Run `npm audit --audit-level=high` and `trivy fs --scanners vuln,secret,misconfig .` in CI with internet access to continuously evaluate newly disclosed CVEs.');
  lines.push('2. Upgrade `bcryptjs` (`2.4.3` -> `3.x`) to stay on an actively maintained hashing library.');
  lines.push('3. Keep `express` (`4.22.2`), `mongoose` (`8.24.2`), `jsonwebtoken` (`9.0.3`), and `socket.io` (`4.8.3`) pinned via `package-lock.json` and review Dependabot PRs.');
  lines.push('4. Enable `actions/dependency-review-action` on pull requests (included in `.github/workflows/security-review.yml`).\n');
  return lines.join('\n');
}

async function main() {
  const repoRoot = process.cwd();
  const failOnCritical = process.argv.includes('--fail-on-critical');
  const cacheDir = path.join(repoRoot, 'security-scripts', 'output');
  const outDir = path.join(repoRoot, 'Vulnerability Test Results');
  fs.mkdirSync(outDir, { recursive: true });

  const discovery = readJsonOrNull(path.join(cacheDir, 'discovery.json')) || {
    techStack: { language: 'Unknown', framework: 'Unknown', architecture: 'Unknown', authMechanism: [], authorizationModel: [], database: [], orm: [], apiDocs: 'None', middleware: [], fileUploads: 'None', sessionAndRealtime: [], thirdPartyIntegrations: [], detectedFrom: 'N/A' },
    totalEndpoints: 0,
    publicEndpointsCount: 0,
    protectedEndpointsCount: 0,
    endpoints: []
  };
  const sast = readJsonOrNull(path.join(cacheDir, 'sast-dependencies.json')) || { findings: [], dependencies: [], toolMeta: {} };
  const dast = readJsonOrNull(path.join(cacheDir, 'dast-posture.json'));

  const findings = [...(sast.findings || [])];
  if (dast?.findings?.length) {
    dast.findings.forEach((df, i) => {
      findings.push({ id: `DAST-${String(i + 1).padStart(3, '0')}`, source: 'Live DAST (Read-Only)', ...df });
    });
  }

  findings.sort((a, b) => (SEVERITY_ORDER[a.severity] ?? 99) - (SEVERITY_ORDER[b.severity] ?? 99));
  const summary = computeSummary(findings);

  const reportData = {
    discovery,
    sast,
    dast,
    findings,
    endpoints: discovery.endpoints || [],
    dependencies: sast.dependencies || [],
    summary
  };

  fs.writeFileSync(path.join(outDir, 'security-review.md'), buildSecurityReviewMd(reportData));
  fs.writeFileSync(path.join(outDir, 'executive-summary.md'), buildExecutiveSummaryMd(reportData));
  fs.writeFileSync(path.join(outDir, 'dependency-report.md'), buildDependencyReportMd(reportData));

  const ExcelJS = loadExcelJS(repoRoot);
  await buildWorkbook(ExcelJS, path.join(outDir, 'endpoint-inventory.xlsx'), 'LifeLink AI Endpoint Inventory & Security Workbook', reportData);
  await buildWorkbook(ExcelJS, path.join(outDir, 'findings.xlsx'), 'LifeLink AI Security Findings & Risk Workbook', reportData);

  const ghSummary = buildExecutiveSummaryMd(reportData);
  fs.writeFileSync(path.join(cacheDir, 'github-summary.md'), ghSummary);
  fs.writeFileSync(path.join(cacheDir, 'summary.json'), JSON.stringify(summary, null, 2));

  console.log(`Reports generated in "${outDir}":`);
  console.log(`  Findings -> Critical: ${summary.counts.Critical}, High: ${summary.counts.High}, Medium: ${summary.counts.Medium}, Low: ${summary.counts.Low} | Score: ${summary.score}/100`);

  if (failOnCritical && summary.counts.Critical > 0) {
    console.error(`Pipeline gate failed: ${summary.counts.Critical} Critical vulnerability finding(s) detected.`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Report generation failed:', err);
  process.exit(1);
});
