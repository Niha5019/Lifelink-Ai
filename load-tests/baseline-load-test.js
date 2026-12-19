#!/usr/bin/env node
/**
 * LifeLink AI — Baseline / Load Testing Runner
 *
 * Simulates concurrent virtual users (default: 100 VUs running continuously for 60s)
 * against the LifeLink AI backend REST API using persistent HTTP keep-alive connections,
 * collects latency & throughput telemetry, and generates Markdown + Excel + JSON reports.
 */

const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const { spawn } = require('child_process');
const { performance } = require('perf_hooks');

function loadExcelJS() {
  const candidates = [
    path.join(__dirname, 'node_modules', 'exceljs'),
    path.join(__dirname, '..', 'selenium-tests', 'node_modules', 'exceljs'),
    path.join(__dirname, '..', 'appium-tests', 'node_modules', 'exceljs'),
    path.join(__dirname, '..', 'node_modules', 'exceljs')
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return require(c);
  }
  return require('exceljs');
}

function parseArgs(argv) {
  const args = {
    baseUrl: process.env.API_BASE_URL || 'http://127.0.0.1:5000',
    vus: 100,
    durationSec: 60,
    thinkMs: 100,
    rampUpMs: 2000,
    timeoutMs: 10000,
    autoStart: false,
    noSave: false
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--base-url' && argv[i + 1]) args.baseUrl = argv[++i];
    else if (a === '--vus' && argv[i + 1]) args.vus = Math.max(1, parseInt(argv[++i], 10));
    else if (a === '--duration' && argv[i + 1]) args.durationSec = Math.max(1, parseInt(argv[++i], 10));
    else if (a === '--think-ms' && argv[i + 1]) args.thinkMs = Math.max(0, parseInt(argv[++i], 10));
    else if (a === '--ramp-ms' && argv[i + 1]) args.rampUpMs = Math.max(0, parseInt(argv[++i], 10));
    else if (a === '--auto-start') args.autoStart = true;
    else if (a === '--no-save') args.noSave = true;
  }
  args.baseUrl = args.baseUrl.replace(/\/+$/, '');
  return args;
}

const ENDPOINT_MIX = [
  { name: 'Health & Status', method: 'GET', path: '/api/status', weight: 0.50 },
  { name: 'DB Stats Aggregation', method: 'GET', path: '/api/requests/stats', weight: 0.50 }
];

function pickEndpoint() {
  const r = Math.random();
  let acc = 0;
  for (const ep of ENDPOINT_MIX) {
    acc += ep.weight;
    if (r <= acc) return ep;
  }
  return ENDPOINT_MIX[0];
}

function sendHttpRequest(targetUrl, agent, timeoutMs) {
  return new Promise((resolve) => {
    const parsed = new URL(targetUrl);
    const mod = parsed.protocol === 'https:' ? https : http;
    const t0 = performance.now();
    let bytes = 0;

    const req = mod.request(
      parsed,
      {
        method: 'GET',
        agent,
        timeout: timeoutMs,
        headers: { Connection: 'keep-alive', Accept: 'application/json' }
      },
      (res) => {
        res.on('data', (chunk) => {
          bytes += chunk.length;
        });
        res.on('end', () => {
          resolve({
            ok: res.statusCode >= 200 && res.statusCode < 500,
            status: res.statusCode,
            latencyMs: performance.now() - t0,
            bytes,
            error: null
          });
        });
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error('Request timeout'));
    });

    req.on('error', (err) => {
      resolve({
        ok: false,
        status: 0,
        latencyMs: performance.now() - t0,
        bytes,
        error: err.message
      });
    });

    req.end();
  });
}

function calcPercentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

function summarizeLatencies(samples) {
  if (samples.length === 0) {
    return { count: 0, minMs: 0, avgMs: 0, p50Ms: 0, p90Ms: 0, p95Ms: 0, p99Ms: 0, maxMs: 0 };
  }
  const sorted = [...samples].sort((a, b) => a - b);
  let sum = 0;
  for (let i = 0; i < sorted.length; i += 1) sum += sorted[i];
  return {
    count: sorted.length,
    minMs: Number(sorted[0].toFixed(2)),
    avgMs: Number((sum / sorted.length).toFixed(2)),
    p50Ms: Number(calcPercentile(sorted, 50).toFixed(2)),
    p90Ms: Number(calcPercentile(sorted, 90).toFixed(2)),
    p95Ms: Number(calcPercentile(sorted, 95).toFixed(2)),
    p99Ms: Number(calcPercentile(sorted, 99).toFixed(2)),
    maxMs: Number(sorted[sorted.length - 1].toFixed(2))
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const parsedBase = new URL(args.baseUrl);
  const AgentCtor = parsedBase.protocol === 'https:' ? https.Agent : http.Agent;
  const agent = new AgentCtor({
    keepAlive: true,
    maxSockets: Math.max(128, args.vus + 16),
    keepAliveMsecs: 30000
  });

  // Pre-flight check (auto-starts local backend if localhost is unreachable and backend/src/index.js exists)
  let spawnedBackend = null;
  let backendLogs = '';
  let backendExitedCode = null;
  let targetUrl = args.baseUrl;
  let probe = await sendHttpRequest(`${targetUrl}/api/status`, agent, 3000);

  const isLocalHost = parsedBase.hostname === '127.0.0.1' || parsedBase.hostname === 'localhost';
  const backendEntry = path.resolve(__dirname, '..', 'backend', 'src', 'index.js');
  if (probe.status !== 200 && (args.autoStart || (probe.status === 0 && isLocalHost)) && fs.existsSync(backendEntry)) {
    const portToUse = parsedBase.port || '5000';
    console.log(`Backend not reachable at ${targetUrl}. Auto-starting local backend on 127.0.0.1:${portToUse} for load test...`);
    spawnedBackend = spawn(process.execPath, [backendEntry], {
      cwd: path.resolve(__dirname, '..', 'backend'),
      env: {
        ...process.env,
        HOST: '127.0.0.1',
        PORT: String(portToUse),
        API_RATE_LIMIT_MAX: process.env.API_RATE_LIMIT_MAX || '1000000'
      },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    spawnedBackend.stdout?.on('data', (d) => { backendLogs = (backendLogs + d.toString()).slice(-2000); });
    spawnedBackend.stderr?.on('data', (d) => { backendLogs = (backendLogs + d.toString()).slice(-2000); });
    spawnedBackend.on('exit', (code) => { backendExitedCode = code; });

    targetUrl = `http://127.0.0.1:${portToUse}`;
    for (let i = 0; i < 40; i += 1) {
      if (backendExitedCode !== null) break;
      await sleep(500);
      probe = await sendHttpRequest(`${targetUrl}/api/status`, agent, 2000);
      if (probe.status === 200) break;
    }
  }

  if (probe.status !== 200) {
    console.error(`Pre-flight failed: ${targetUrl}/api/status returned status=${probe.status} error=${probe.error}`);
    if (backendExitedCode !== null) {
      console.error(`Auto-started backend exited early with code ${backendExitedCode}. Output:\n${backendLogs}`);
    }
    console.error('Tip: Start the backend manually in another terminal with "cd backend && npm start".');
    if (spawnedBackend && !spawnedBackend.killed) spawnedBackend.kill('SIGKILL');
    agent.destroy();
    process.exit(1);
  }

  try {
    console.log(`Starting Baseline Load Test against ${targetUrl}`);
    console.log(`Configuration: ${args.vus} Virtual Users | Duration: ${args.durationSec}s | Think Time: ${args.thinkMs}ms | Endpoints: ${ENDPOINT_MIX.map((e) => e.path).join(', ')}`);

  const startMs = performance.now();
  const stopAtMs = startMs + args.durationSec * 1000;

  const allLatencies = [];
  const statusCounts = {};
  const errorCounts = {};
  const perEndpoint = {};
  const timelineBuckets = new Map();
  let totalBytes = 0;

  for (const ep of ENDPOINT_MIX) {
    perEndpoint[ep.path] = {
      name: ep.name,
      method: ep.method,
      path: ep.path,
      latencies: [],
      statusCounts: {},
      errors: 0,
      bytes: 0
    };
  }

  const runVirtualUser = async (vuIndex) => {
    if (args.rampUpMs > 0) {
      const stagger = Math.floor((vuIndex / args.vus) * args.rampUpMs);
      if (stagger > 0) await sleep(stagger);
    }

    while (performance.now() < stopAtMs) {
      const ep = pickEndpoint();
      const res = await sendHttpRequest(`${targetUrl}${ep.path}`, agent, args.timeoutMs);
      const secBucket = Math.min(args.durationSec, Math.max(1, Math.ceil((performance.now() - startMs) / 1000)));

      allLatencies.push(res.latencyMs);
      totalBytes += res.bytes;
      statusCounts[res.status] = (statusCounts[res.status] || 0) + 1;
      if (res.error) errorCounts[res.error] = (errorCounts[res.error] || 0) + 1;

      const epRec = perEndpoint[ep.path];
      epRec.latencies.push(res.latencyMs);
      epRec.statusCounts[res.status] = (epRec.statusCounts[res.status] || 0) + 1;
      epRec.bytes += res.bytes;
      if (res.status === 0 || res.status >= 500) epRec.errors += 1;

      if (!timelineBuckets.has(secBucket)) {
        timelineBuckets.set(secBucket, { second: secBucket, requests: 0, latencies: [], status429: 0, errors: 0 });
      }
      const b = timelineBuckets.get(secBucket);
      b.requests += 1;
      b.latencies.push(res.latencyMs);
      if (res.status === 429) b.status429 += 1;
      if (res.status === 0 || res.status >= 500) b.errors += 1;

      if (args.thinkMs > 0 && performance.now() < stopAtMs) {
        await sleep(args.thinkMs);
      }
    }
  };

  // 5-second console heartbeat so progress is clearly visible
  const ticker = setInterval(() => {
    const elapsed = Math.round((performance.now() - startMs) / 1000);
    const totalNow = allLatencies.length;
    const rpsNow = elapsed > 0 ? (totalNow / elapsed).toFixed(1) : '0.0';
    console.log(`  [t=${elapsed}s/${args.durationSec}s] Requests=${totalNow} | Avg RPS=${rpsNow} req/sec`);
  }, 5000);

  await Promise.all(Array.from({ length: args.vus }, (_, idx) => runVirtualUser(idx)));
  clearInterval(ticker);
  agent.destroy();

  const actualDurationSec = Number(((performance.now() - startMs) / 1000).toFixed(2));
  const stats = summarizeLatencies(allLatencies);
  const totalRequests = allLatencies.length;
  const rps = Number((totalRequests / actualDurationSec).toFixed(2));
  const http2xx = Object.entries(statusCounts).filter(([s]) => Number(s) >= 200 && Number(s) < 300).reduce((a, [, c]) => a + c, 0);
  const http4xx = Object.entries(statusCounts).filter(([s]) => Number(s) >= 400 && Number(s) < 500).reduce((a, [, c]) => a + c, 0);
  const http429 = statusCounts[429] || 0;
  const http5xxOrNet = Object.entries(statusCounts).filter(([s]) => Number(s) === 0 || Number(s) >= 500).reduce((a, [, c]) => a + c, 0);
  const totalMb = Number((totalBytes / (1024 * 1024)).toFixed(2));
  const throughputMbPerSec = Number((totalMb / actualDurationSec).toFixed(2));

  const endpointRows = Object.values(perEndpoint).map((ep) => {
    const s = summarizeLatencies(ep.latencies);
    return {
      name: ep.name,
      method: ep.method,
      path: ep.path,
      requests: s.count,
      rps: Number((s.count / actualDurationSec).toFixed(2)),
      minMs: s.minMs,
      avgMs: s.avgMs,
      p50Ms: s.p50Ms,
      p95Ms: s.p95Ms,
      p99Ms: s.p99Ms,
      maxMs: s.maxMs,
      errors: ep.errors,
      statusBreakdown: JSON.stringify(ep.statusCounts)
    };
  });

  const timelineRows = [...timelineBuckets.values()]
    .sort((a, b) => a.second - b.second)
    .map((b) => {
      const s = summarizeLatencies(b.latencies);
      return {
        second: b.second,
        requestsPerSec: b.requests,
        minMs: s.minMs,
        avgMs: s.avgMs,
        p95Ms: s.p95Ms,
        maxMs: s.maxMs,
        status429: b.status429,
        errors: b.errors
      };
    });

  const reportPayload = {
    generatedAt: new Date().toISOString(),
    config: {
      baseUrl: args.baseUrl,
      virtualUsers: args.vus,
      targetDurationSec: args.durationSec,
      actualDurationSec,
      thinkTimeMs: args.thinkMs,
      rampUpMs: args.rampUpMs
    },
    summary: {
      totalRequests,
      requestsPerSecond: rps,
      responseTimeMs: {
        min: stats.minMs,
        average: stats.avgMs,
        p50: stats.p50Ms,
        p90: stats.p90Ms,
        p95: stats.p95Ms,
        p99: stats.p99Ms,
        max: stats.maxMs
      },
      httpStatusCounts: statusCounts,
      http2xx,
      http4xx,
      http429RateLimited: http429,
      serverOrNetworkErrors: http5xxOrNet,
      failureRatePct: Number(((http5xxOrNet / Math.max(1, totalRequests)) * 100).toFixed(3)),
      totalDataMB: totalMb,
      throughputMBps: throughputMbPerSec,
      errorMessages: errorCounts
    },
    endpoints: endpointRows,
    timeline: timelineRows
  };

  const reportsDir = path.join(__dirname, 'reports');
  if (!args.noSave) {
    fs.mkdirSync(reportsDir, { recursive: true });
    fs.writeFileSync(path.join(reportsDir, 'baseline-load-results.json'), JSON.stringify(reportPayload, null, 2));

    // Write Markdown summary
    const md = [
      '# LifeLink AI — Baseline / Load Testing Report\n',
      `- **Generated:** ${reportPayload.generatedAt}`,
      `- **Target API:** \`${targetUrl}\``,
    `- **Virtual Users (Concurrency):** **${args.vus} concurrent VUs**`,
    `- **Test Duration:** **${actualDurationSec}s** (target ${args.durationSec}s, think time ${args.thinkMs}ms)`,
    `- **Total Requests Sent:** **${totalRequests.toLocaleString()}**\n`,
    '## Key Metrics Summary\n',
    `### Requests per Second (RPS)\n- **${rps} req/sec** (${totalRequests} total requests over ${actualDurationSec}s)\n`,
    '### Response Time\n',
    `- **Average:** ${stats.avgMs} ms`,
    `- **Min (Fastest):** ${stats.minMs} ms`,
    `- **Median (P50):** ${stats.p50Ms} ms`,
    `- **P95:** ${stats.p95Ms} ms`,
    `- **P99:** ${stats.p99Ms} ms`,
    `- **Max (Slowest):** ${stats.maxMs} ms\n`,
    '### Reliability & Throughput\n',
    `- **HTTP 2xx Success:** ${http2xx}`,
    `- **HTTP 4xx (Client / Validation):** ${http4xx} (including 429 Rate-Limited: ${http429})`,
    `- **HTTP 5xx / Network Errors:** ${http5xxOrNet} (${reportPayload.summary.failureRatePct}%)`,
    `- **Network Throughput:** ${totalMb} MB total (${throughputMbPerSec} MB/sec)\n`,
    '## Endpoint Breakdown\n',
    '| Endpoint | Method | Requests | RPS | Min (ms) | Avg (ms) | P95 (ms) | Max (ms) | Errors |',
    '|---|---|---:|---:|---:|---:|---:|---:|---:|',
    ...endpointRows.map((r) => `| \`${r.path}\` (${r.name}) | ${r.method} | ${r.requests} | ${r.rps} | ${r.minMs} | ${r.avgMs} | ${r.p95Ms} | ${r.maxMs} | ${r.errors} |`),
    ''
  ].join('\n');
  fs.writeFileSync(path.join(reportsDir, 'baseline-load-report.md'), md);

  // Write Excel workbook
  const ExcelJS = loadExcelJS();
  const wb = new ExcelJS.Workbook();
  wb.creator = 'LifeLink AI Baseline Load Runner';
  wb.created = new Date();

  const s1 = wb.addWorksheet('Load Test Summary');
  s1.columns = [
    { header: 'Metric', key: 'metric', width: 34 },
    { header: 'Value', key: 'value', width: 24 },
    { header: 'Interpretation', key: 'notes', width: 62 }
  ];
  s1.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  s1.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
  s1.addRows([
    { metric: 'Concurrent Virtual Users (VUs)', value: args.vus, notes: '100 concurrent simulated client loops running continuously' },
    { metric: 'Test Duration (seconds)', value: actualDurationSec, notes: 'Continuous 1-minute baseline load window' },
    { metric: 'Total Requests Sent', value: totalRequests, notes: 'Combined HTTP GET requests across endpoint mix' },
    { metric: 'Requests per Second (RPS)', value: `${rps} req/sec`, notes: `API handled ~${Math.round(rps)} requests every second` },
    { metric: 'Response Time — Average (ms)', value: `${stats.avgMs} ms`, notes: 'Mean end-to-end HTTP roundtrip latency' },
    { metric: 'Response Time — Min (ms)', value: `${stats.minMs} ms`, notes: 'Fastest observed response time' },
    { metric: 'Response Time — Median P50 (ms)', value: `${stats.p50Ms} ms`, notes: '50% of requests completed faster than this' },
    { metric: 'Response Time — P95 (ms)', value: `${stats.p95Ms} ms`, notes: '95% of requests completed faster than this' },
    { metric: 'Response Time — P99 (ms)', value: `${stats.p99Ms} ms`, notes: '99th percentile tail latency' },
    { metric: 'Response Time — Max (ms)', value: `${stats.maxMs} ms`, notes: 'Slowest observed response time' },
    { metric: 'HTTP 2xx Responses', value: http2xx, notes: 'Successful API responses' },
    { metric: 'HTTP 429 Rate-Limited Responses', value: http429, notes: 'Blocked by single-IP API rate limiter (if enabled)' },
    { metric: 'HTTP 5xx / Network Failures', value: `${http5xxOrNet} (${reportPayload.summary.failureRatePct}%)`, notes: 'Server errors or socket failures' },
    { metric: 'Total Payload Transferred (MB)', value: `${totalMb} MB (${throughputMbPerSec} MB/s)`, notes: 'Cumulative response payload throughput' }
  ]);

  const s2 = wb.addWorksheet('Endpoint Breakdown');
  s2.columns = [
    { header: 'Endpoint Path', key: 'path', width: 42 },
    { header: 'Name', key: 'name', width: 28 },
    { header: 'Method', key: 'method', width: 10 },
    { header: 'Requests', key: 'requests', width: 12 },
    { header: 'RPS', key: 'rps', width: 12 },
    { header: 'Min (ms)', key: 'minMs', width: 12 },
    { header: 'Avg (ms)', key: 'avgMs', width: 12 },
    { header: 'P95 (ms)', key: 'p95Ms', width: 12 },
    { header: 'Max (ms)', key: 'maxMs', width: 12 },
    { header: 'Errors', key: 'errors', width: 10 },
    { header: 'Status Counts', key: 'statusBreakdown', width: 26 }
  ];
  s2.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  s2.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } };
  s2.addRows(endpointRows);

  const s3 = wb.addWorksheet('Per-Second Timeline');
  s3.columns = [
    { header: 'Second', key: 'second', width: 10 },
    { header: 'Req/Sec (RPS)', key: 'requestsPerSec', width: 15 },
    { header: 'Min (ms)', key: 'minMs', width: 12 },
    { header: 'Avg (ms)', key: 'avgMs', width: 12 },
    { header: 'P95 (ms)', key: 'p95Ms', width: 12 },
    { header: 'Max (ms)', key: 'maxMs', width: 12 },
    { header: 'HTTP 429', key: 'status429', width: 12 },
    { header: 'Errors', key: 'errors', width: 10 }
  ];
  s3.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  s3.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F766E' } };
  s3.addRows(timelineRows);

    const defaultXlsx = path.join(reportsDir, 'baseline-load-report.xlsx');
    let savedXlsxPath = defaultXlsx;
    try {
      await wb.xlsx.writeFile(defaultXlsx);
    } catch (writeErr) {
      if (writeErr.code === 'EBUSY' || writeErr.code === 'EPERM') {
        const stamp = new Date().toISOString().replace(/[:.]/g, '-');
        savedXlsxPath = path.join(reportsDir, `baseline-load-report-${stamp}.xlsx`);
        await wb.xlsx.writeFile(savedXlsxPath);
        console.warn(`Warning: baseline-load-report.xlsx is currently open/locked in Excel/WPS. Saved workbook to ${savedXlsxPath} instead.`);
      } else {
        throw writeErr;
      }
    }
    console.log(`Excel report written to ${savedXlsxPath}`);
  }

  console.log('\n=== Baseline Load Test Complete ===');
  console.log(`Requests per second (RPS): ${rps} req/sec (${totalRequests} total requests in ${actualDurationSec}s)`);
  console.log(`Response Time -> Average: ${stats.avgMs}ms | Min: ${stats.minMs}ms | P95: ${stats.p95Ms}ms | Max: ${stats.maxMs}ms`);
  console.log(`Statuses -> 2xx=${http2xx}, 4xx=${http4xx} (429=${http429}), 5xx/Err=${http5xxOrNet}`);
  if (!args.noSave) console.log(`Reports saved in ${reportsDir}`);
  } finally {
    if (spawnedBackend && !spawnedBackend.killed) {
      spawnedBackend.kill('SIGKILL');
    }
  }
}

main().catch((err) => {
  console.error('Load test runner failed:', err);
  process.exit(1);
});
