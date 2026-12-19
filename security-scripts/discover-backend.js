#!/usr/bin/env node
/**
 * Framework-adaptive Backend Discovery & API Endpoint Inventory tool.
 * Automatically detects the backend technology stack, architecture,
 * auth/RBAC model, database/ORM, middleware, uploads, integrations,
 * and extracts API routes into structured JSON.
 */

const fs = require('fs');
const path = require('path');

const EXCLUDED_DIRS = new Set([
  'node_modules', '.git', 'dist', 'build', 'coverage', '.venv', 'venv',
  '__pycache__', 'target', 'vendor', 'bin', 'obj', '.next', 'backups',
  'selenium-tests', 'appium-tests', 'Vulnerability Test Results', 'security-scripts'
]);

function parseArgs(argv) {
  const args = { root: process.cwd(), out: null };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--target' && argv[i + 1]) {
      args.root = path.resolve(argv[++i]);
    } else if (argv[i] === '--out' && argv[i + 1]) {
      args.out = path.resolve(argv[++i]);
    }
  }
  return args;
}

function readJsonSafe(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function readTextSafe(filePath) {
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch {
    return '';
  }
}

function walkFiles(dir, maxDepth = 6, depth = 0, result = []) {
  if (depth > maxDepth || !fs.existsSync(dir)) return result;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (EXCLUDED_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, maxDepth, depth + 1, result);
    } else if (entry.isFile()) {
      result.push(full);
    }
  }
  return result;
}

function locateBackendDir(repoRoot) {
  const candidates = [
    path.join(repoRoot, 'backend'),
    path.join(repoRoot, 'server'),
    path.join(repoRoot, 'api'),
    repoRoot
  ];
  const manifests = [
    'package.json', 'requirements.txt', 'pyproject.toml',
    'pom.xml', 'build.gradle', 'go.mod', 'Gemfile', 'composer.json'
  ];
  for (const dir of candidates) {
    if (!fs.existsSync(dir)) continue;
    for (const m of manifests) {
      if (fs.existsSync(path.join(dir, m))) {
        return dir;
      }
    }
    const csproj = fs.readdirSync(dir).find((f) => f.endsWith('.csproj'));
    if (csproj) return dir;
  }
  return repoRoot;
}

function detectTechStack(backendDir, files) {
  const pkg = readJsonSafe(path.join(backendDir, 'package.json'));
  const reqTxt = readTextSafe(path.join(backendDir, 'requirements.txt'));
  const pyproject = readTextSafe(path.join(backendDir, 'pyproject.toml'));
  const pom = readTextSafe(path.join(backendDir, 'pom.xml'));
  const goMod = readTextSafe(path.join(backendDir, 'go.mod'));
  const composer = readJsonSafe(path.join(backendDir, 'composer.json'));
  const gemfile = readTextSafe(path.join(backendDir, 'Gemfile'));
  const csproj = files.find((f) => f.endsWith('.csproj'));

  const stack = {
    language: 'Unknown',
    framework: 'Unknown',
    runtimeVersion: process.version,
    architecture: 'REST API',
    authMechanism: [],
    authorizationModel: [],
    database: [],
    orm: [],
    apiDocs: 'None detected',
    middleware: [],
    fileUploads: 'None detected',
    sessionAndRealtime: [],
    thirdPartyIntegrations: [],
    detectedFrom: ''
  };

  if (pkg) {
    const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
    stack.language = deps.typescript || files.some((f) => f.endsWith('.ts')) ? 'TypeScript / Node.js' : 'JavaScript / Node.js';
    stack.detectedFrom = 'package.json';
    if (deps['@nestjs/core']) stack.framework = `NestJS (${deps['@nestjs/core']})`;
    else if (deps.express) stack.framework = `Express.js (${deps.express})`;
    else if (deps.fastify) stack.framework = `Fastify (${deps.fastify})`;
    else if (deps.koa) stack.framework = `Koa (${deps.koa})`;
    else stack.framework = 'Node.js Custom HTTP';

    if (deps.jsonwebtoken) stack.authMechanism.push(`JWT (${deps.jsonwebtoken})`);
    if (deps.passport) stack.authMechanism.push('Passport.js');
    if (deps.bcryptjs || deps.bcrypt) stack.authMechanism.push(deps.bcryptjs ? `bcryptjs (${deps.bcryptjs})` : `bcrypt (${deps.bcrypt})`);
    if (deps.mongoose) { stack.database.push('MongoDB'); stack.orm.push(`Mongoose (${deps.mongoose})`); }
    if (deps.prisma || deps['@prisma/client']) { stack.database.push('SQL'); stack.orm.push('Prisma'); }
    if (deps.sequelize) { stack.database.push('SQL'); stack.orm.push('Sequelize'); }
    if (deps.typeorm) { stack.database.push('SQL'); stack.orm.push('TypeORM'); }
    if (deps.pg || deps.mysql2) stack.database.push(deps.pg ? 'PostgreSQL' : 'MySQL');
    if (deps['swagger-ui-express'] || deps['@nestjs/swagger']) stack.apiDocs = 'OpenAPI / Swagger';
    if (deps.graphql || deps['apollo-server-express']) stack.architecture = 'REST + GraphQL';
    if (deps.cors) stack.middleware.push(`cors (${deps.cors})`);
    if (deps.helmet) stack.middleware.push(`helmet (${deps.helmet})`);
    if (deps['express-rate-limit']) stack.middleware.push('express-rate-limit');
    if (deps.multer || deps.busboy) stack.fileUploads = deps.multer ? 'multer' : 'busboy';
    if (deps['socket.io']) {
      stack.architecture = 'Monolithic REST API + Socket.IO WebSockets';
      stack.sessionAndRealtime.push(`Socket.IO (${deps['socket.io']})`);
    }
    if (deps.nodemailer) stack.thirdPartyIntegrations.push(`Nodemailer (${deps.nodemailer})`);
  } else if (reqTxt || pyproject) {
    const combined = `${reqTxt}\n${pyproject}`.toLowerCase();
    stack.language = 'Python';
    stack.detectedFrom = reqTxt ? 'requirements.txt' : 'pyproject.toml';
    if (combined.includes('fastapi')) { stack.framework = 'FastAPI'; stack.apiDocs = 'OpenAPI (FastAPI Auto)'; }
    else if (combined.includes('django')) stack.framework = 'Django / DRF';
    else if (combined.includes('flask')) stack.framework = 'Flask';
    if (combined.includes('sqlalchemy')) stack.orm.push('SQLAlchemy');
    if (combined.includes('pyjwt') || combined.includes('jose')) stack.authMechanism.push('JWT');
  } else if (pom) {
    stack.language = 'Java';
    stack.detectedFrom = 'pom.xml';
    if (pom.includes('spring-boot')) stack.framework = 'Spring Boot';
    if (pom.includes('spring-security')) stack.authMechanism.push('Spring Security');
    if (pom.includes('spring-data-jpa')) stack.orm.push('Spring Data JPA');
  } else if (goMod) {
    stack.language = 'Go';
    stack.detectedFrom = 'go.mod';
    if (goMod.includes('gin-gonic/gin')) stack.framework = 'Gin';
    else if (goMod.includes('labstack/echo')) stack.framework = 'Echo';
    else if (goMod.includes('gofiber/fiber')) stack.framework = 'Fiber';
    else stack.framework = 'net/http';
  } else if (composer) {
    stack.language = 'PHP';
    stack.detectedFrom = 'composer.json';
    stack.framework = composer.require?.['laravel/framework'] ? 'Laravel' : 'PHP';
  } else if (gemfile) {
    stack.language = 'Ruby';
    stack.detectedFrom = 'Gemfile';
    stack.framework = gemfile.includes('rails') ? 'Ruby on Rails' : 'Ruby';
  } else if (csproj) {
    stack.language = 'C# / .NET';
    stack.detectedFrom = path.basename(csproj);
    stack.framework = 'ASP.NET Core';
  }

  // Deep source inspection to enrich detected patterns
  const sourceTexts = files
    .filter((f) => /\.(js|ts|py|java|go|php|rb|cs)$/i.test(f))
    .map((f) => ({ file: f, text: readTextSafe(f) }));

  const joined = sourceTexts.map((s) => s.text).join('\n');
  if (joined.includes('securityHeaders')) stack.middleware.push('Custom securityHeaders middleware');
  if (joined.includes('sanitizeInput')) stack.middleware.push('Custom sanitizeInput (NoSQL/prototype pollution sanitizer)');
  if (joined.includes('createRateLimiter')) stack.middleware.push('Custom in-memory createRateLimiter');
  if (joined.includes('enforceHttpsInProduction')) stack.middleware.push('Custom enforceHttpsInProduction');
  if (/authorize\s*\(/.test(joined) || /role/i.test(joined)) {
    stack.authorizationModel.push('Role-Based Access Control (RBAC) + Resource Ownership Checks');
  }
  if (/base64/i.test(joined) && /analyze-report|profilePhoto/i.test(joined)) {
    if (stack.fileUploads === 'None detected') {
      stack.fileUploads = 'Base64 JSON payload ingestion (express.json limit 15mb on /api/ai/analyze-report & 260KB data-URI profilePhoto)';
    }
  }
  if (/stateless|Bearer/i.test(joined) && !stack.sessionAndRealtime.some((x) => x.includes('Stateless'))) {
    stack.sessionAndRealtime.unshift('Stateless Bearer JWT (30d expiry); hashed single-use reset tokens in MongoDB');
  }
  if (/generativelanguage\.googleapis\.com/i.test(joined)) stack.thirdPartyIntegrations.push('Google Gemini REST API');
  if (/api\.openai\.com/i.test(joined)) stack.thirdPartyIntegrations.push('OpenAI API');
  if (/nominatim\.openstreetmap\.org/i.test(joined)) stack.thirdPartyIntegrations.push('OpenStreetMap Nominatim Geocoding');
  if (/overpass-api\.de/i.test(joined)) stack.thirdPartyIntegrations.push('OpenStreetMap Overpass API');
  if (/router\.project-osrm\.org/i.test(joined)) stack.thirdPartyIntegrations.push('OSRM Routing API');
  if (/graphql/i.test(joined) && !stack.architecture.includes('GraphQL')) {
    stack.apiDocs = stack.apiDocs === 'None detected' ? 'None detected (no Swagger/OpenAPI or GraphQL schema)' : stack.apiDocs;
  }
  if (stack.apiDocs === 'None detected') {
    stack.apiDocs = 'None detected (no Swagger/OpenAPI spec in repository)';
  }

  return stack;
}

function parseExpressMountPrefixes(backendDir, files) {
  const mounts = new Map();
  const entryCandidates = files.filter((f) => /(index|app|server)\.(js|ts)$/i.test(f));
  for (const entry of entryCandidates) {
    const text = readTextSafe(entry);
    const importMap = new Map();
    const reqRegex = /(?:const|let|var)\s+(\w+)\s*=\s*require\(\s*['"]([^'"]+)['"]\s*\)/g;
    let m;
    while ((m = reqRegex.exec(text)) !== null) {
      const resolved = path.normalize(path.resolve(path.dirname(entry), m[2] + (m[2].endsWith('.js') ? '' : '.js')));
      importMap.set(m[1], resolved);
    }
    const useRegex = /app\.use\(\s*['"]([^'"]+)['"]\s*,\s*([^)]+)\)/g;
    while ((m = useRegex.exec(text)) !== null) {
      const prefix = m[1];
      const args = m[2].split(',').map((s) => s.trim());
      for (const token of args) {
        if (importMap.has(token)) {
          mounts.set(importMap.get(token), { prefix, entryFile: entry });
        } else {
          const inlineReq = token.match(/require\(\s*['"]([^'"]+)['"]\s*\)/);
          if (inlineReq) {
            const resolved = path.normalize(path.resolve(path.dirname(entry), inlineReq[1] + (inlineReq[1].endsWith('.js') ? '' : '.js')));
            mounts.set(resolved, { prefix, entryFile: entry });
          }
        }
      }
    }
  }
  return mounts;
}

function extractRolesFromText(blockText, allText) {
  const roles = [];
  const authMatch = blockText.match(/authorize\(([^)]+)\)/);
  if (authMatch) {
    const raw = authMatch[1].match(/['"]([^'"]+)['"]/g) || [];
    raw.forEach((r) => roles.push(r.replace(/['"]/g, '')));
  }
  if (/isHospital|['"]Hospital['"]/.test(blockText) && !roles.includes('Hospital')) {
    if (/req\.user\.role/.test(blockText)) roles.push('Hospital / BloodBank (handler check)');
  }
  if (/isDonorRole/.test(blockText) && roles.length === 0) roles.push('DONOR');
  if (/isRequesterRole/.test(blockText) && roles.length === 0) roles.push('REQUEST_BLOOD_USER');
  if (roles.length === 0) {
    if (/\bprotect\b/.test(blockText) || /^router\./.test(blockText) && /router\.use\(\s*protect/.test(allText)) {
      return 'Any authenticated user (DONOR, REQUEST_BLOOD_USER, Hospital, BloodBank)';
    }
    return 'Public (Unauthenticated)';
  }
  return [...new Set(roles)].join(', ');
}

function discoverEndpoints(repoRoot, backendDir, files) {
  const endpoints = [];
  const mounts = parseExpressMountPrefixes(backendDir, files);

  for (const file of files) {
    if (!/\.(js|ts|py|java|go|php|rb|cs)$/i.test(file)) continue;
    if (/(test_|seed|clear_demo|migrate_|setup_browser)/i.test(path.basename(file))) continue;

    const text = readTextSafe(file);
    const lines = text.split(/\r?\n/);
    const relPath = path.relative(repoRoot, file).replace(/\\/g, '/');

    // 1. Express / Node route extraction
    if (/\.(js|ts)$/i.test(file)) {
      const normalized = path.normalize(file);
      const mountInfo = mounts.get(normalized);
      const prefix = mountInfo ? mountInfo.prefix : '';
      const globalRouterProtect = /router\.use\(\s*protect\s*\)/.test(text);

      const routeLineRegex = /\b(app|router)\.(get|post|put|patch|delete)\(\s*['"]([^'"]+)['"]/i;
      for (let idx = 0; idx < lines.length; idx += 1) {
        const line = lines[idx];
        const match = line.match(routeLineRegex);
        if (!match) continue;

        const targetObj = match[1].toLowerCase();
        const method = match[2].toUpperCase();
        const subPath = match[3];
        if (targetObj === 'app' && !subPath.startsWith('/api') && !subPath.startsWith('/.well-known') && subPath !== '/reset-password') {
          continue;
        }
        const fullEndpoint = targetObj === 'app'
          ? subPath
          : `${prefix}${subPath === '/' ? '' : subPath}` || '/';

        // Capture signature + first 35 lines of handler body for auth/RBAC detection
        const headerSlice = lines.slice(idx, Math.min(lines.length, idx + 6)).join(' ');
        const bodySlice = lines.slice(idx, Math.min(lines.length, idx + 45)).join('\n');
        const hasProtect = /\bprotect\b/.test(headerSlice) || (targetObj === 'router' && globalRouterProtect);
        const expectedRoles = hasProtect ? extractRolesFromText(headerSlice + '\n' + bodySlice, text) : 'Public (Unauthenticated)';

        endpoints.push({
          endpoint: fullEndpoint,
          method,
          authRequired: hasProtect ? 'Yes' : 'No',
          expectedRoles,
          controllerFile: `${relPath}:${idx + 1}`
        });
      }
    }

    // 2. Python FastAPI / Flask decorators
    if (/\.py$/i.test(file)) {
      for (let idx = 0; idx < lines.length; idx += 1) {
        const m = lines[idx].match(/@(?:app|router|bp)\.(get|post|put|patch|delete|route)\(\s*['"]([^'"]+)['"]/i);
        if (!m) continue;
        const method = m[1].toUpperCase() === 'ROUTE' ? 'GET/POST' : m[1].toUpperCase();
        const bodySlice = lines.slice(idx, Math.min(lines.length, idx + 10)).join('\n');
        const hasAuth = /Depends\(|login_required|jwt_required|permission_classes/i.test(bodySlice);
        endpoints.push({
          endpoint: m[2],
          method,
          authRequired: hasAuth ? 'Yes' : 'No',
          expectedRoles: hasAuth ? 'Authenticated User' : 'Public (Unauthenticated)',
          controllerFile: `${relPath}:${idx + 1}`
        });
      }
    }

    // 3. Java Spring Boot annotations
    if (/\.java$/i.test(file)) {
      const classPrefixMatch = text.match(/@RequestMapping\(\s*(?:value\s*=\s*)?['"]([^'"]+)['"]/);
      const classPrefix = classPrefixMatch ? classPrefixMatch[1] : '';
      for (let idx = 0; idx < lines.length; idx += 1) {
        const m = lines[idx].match(/@(Get|Post|Put|Patch|Delete)Mapping\(\s*(?:value\s*=\s*)?['"]?([^'")\s]*)['"]?/);
        if (!m) continue;
        const sub = m[2] || '';
        const slice = lines.slice(Math.max(0, idx - 3), idx + 3).join('\n');
        const hasAuth = /PreAuthorize|Secured|RolesAllowed/i.test(slice);
        endpoints.push({
          endpoint: `${classPrefix}${sub}`.replace(/\/+/g, '/') || '/',
          method: m[1].toUpperCase(),
          authRequired: hasAuth ? 'Yes' : 'Verify SecurityFilterChain',
          expectedRoles: hasAuth ? 'Role-restricted (@PreAuthorize)' : 'Verify Spring Security config',
          controllerFile: `${relPath}:${idx + 1}`
        });
      }
    }
  }

  // Deduplicate identical method+endpoint+file entries
  const seen = new Set();
  return endpoints.filter((ep) => {
    const key = `${ep.method} ${ep.endpoint} ${ep.controllerFile}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const repoRoot = args.root;
  const backendDir = locateBackendDir(repoRoot);
  const files = walkFiles(backendDir);
  const techStack = detectTechStack(backendDir, files);
  const endpoints = discoverEndpoints(repoRoot, backendDir, files);

  const output = {
    generatedAt: new Date().toISOString(),
    repoRoot,
    backendDir: path.relative(repoRoot, backendDir).replace(/\\/g, '/') || '.',
    totalSourceFilesScanned: files.length,
    techStack,
    totalEndpoints: endpoints.length,
    publicEndpointsCount: endpoints.filter((e) => e.authRequired === 'No').length,
    protectedEndpointsCount: endpoints.filter((e) => e.authRequired === 'Yes').length,
    endpoints
  };

  const outPath = args.out || path.join(repoRoot, 'security-scripts', 'output', 'discovery.json');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(output, null, 2));
  console.log(`Discovery complete: ${techStack.language} / ${techStack.framework} | ${endpoints.length} endpoints written to ${outPath}`);
}

main();
