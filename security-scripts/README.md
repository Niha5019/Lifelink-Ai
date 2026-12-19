# Security Assessment Scripts & DevSecOps Automation

This directory provides framework-adaptive scripts to automate backend security discovery, static checks, non-destructive live API posture verification, and student/auditor-friendly Markdown + Excel reporting.

## Components

- `discover-backend.js` — Automatically detects the backend language/framework (Node.js/Express/NestJS, Python/FastAPI/Django/Flask, Java/Spring Boot, Go, PHP/Laravel, Ruby on Rails, ASP.NET), auth/RBAC model, DB/ORM, middleware, uploads, integrations, and exports the API endpoint inventory.
- `sast-and-secrets-check.js` — Performs multi-stack SAST checks (hardcoded fallback secrets, missing auth on state-mutating routes, IDOR, race conditions, weak PRNGs, missing CSP/algorithm pinning, error leakage), offline dependency/lockfile inspection, and ingests optional CI outputs (`semgrep.json`, `trivy.json`, `gitleaks.json`).
- `dast-posture-check.js` — Runs **strictly non-destructive, read-only** live API posture checks (`GET` / `OPTIONS` only): unauthenticated rejection, malformed JWT rejection, security headers, CORS validation, rate-limit header presence, and error hygiene.
- `generate-reports.js` — Produces all deliverables inside `Vulnerability Test Results/`:
  - `security-review.md`
  - `executive-summary.md`
  - `dependency-report.md`
  - `endpoint-inventory.xlsx` (4 sheets: `Security Findings`, `Endpoint Inventory`, `Dependency Vulnerabilities`, `Risk Summary`)
  - `findings.xlsx` (same 4-sheet schema)

## Local Setup & Execution

1. Ensure Node.js 18+ and `exceljs` are available (the script resolves `exceljs` from workspace `node_modules` automatically, or run `npm install exceljs` inside `security-scripts/`).
2. Run discovery and static + dependency checks from repository root:
   ```bash
   node security-scripts/discover-backend.js
   node security-scripts/sast-and-secrets-check.js
   ```
3. (Optional) With your backend running locally in a separate terminal (`cd backend && npm start`), run the non-destructive live API posture check:
   ```bash
   node security-scripts/dast-posture-check.js --base-url http://127.0.0.1:5000
   ```
4. Generate reports (add `--fail-on-critical` in CI to enforce Critical-only failure gate):
   ```bash
   node security-scripts/generate-reports.js
   ```

## CI Integration

See `.github/workflows/security-review.yml` for automated execution on `push`, `pull_request`, and `workflow_dispatch` with Semgrep, Trivy, Gitleaks, Dependency Review, stack-aware audits, artifact upload, GitHub Step Summary, and Critical-only pipeline gating.
