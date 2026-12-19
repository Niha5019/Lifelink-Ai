# LifeLink AI — Baseline / Load Testing Report

- **Generated:** 2026-12-17T17:25:36.577Z
- **Target API:** `http://127.0.0.1:5000`
- **Virtual Users (Concurrency):** **100 concurrent VUs**
- **Test Duration:** **60.11s** (target 60s, think time 100ms)
- **Total Requests Sent:** **45,378**

## Key Metrics Summary

### Requests per Second (RPS)
- **754.92 req/sec** (45378 total requests over 60.11s)

### Response Time

- **Average:** 28.85 ms
- **Min (Fastest):** 0.18 ms
- **Median (P50):** 13.78 ms
- **P95:** 90.34 ms
- **P99:** 125.79 ms
- **Max (Slowest):** 170.42 ms

### Reliability & Throughput

- **HTTP 2xx Success:** 45378
- **HTTP 4xx (Client / Validation):** 0 (including 429 Rate-Limited: 0)
- **HTTP 5xx / Network Errors:** 0 (0%)
- **Network Throughput:** 6.7 MB total (0.11 MB/sec)

## Endpoint Breakdown

| Endpoint | Method | Requests | RPS | Min (ms) | Avg (ms) | P95 (ms) | Max (ms) | Errors |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| `/api/status` (Health & Status) | GET | 22608 | 376.11 | 0.18 | 6.94 | 15.23 | 44.02 | 0 |
| `/api/requests/stats` (DB Stats Aggregation) | GET | 22770 | 378.81 | 4.89 | 50.61 | 105.18 | 170.42 | 0 |
