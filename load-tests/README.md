# LifeLink AI — Baseline / Load Testing

Tests backend stability, throughput (**Requests per Second / RPS**), and response times (**Min / Average / P95 / Max**) under **100 concurrent virtual users running continuously for 1 minute (60s)**.

## Run Baseline Load Test

From `C:\Users\MY.MAHESHWAR REDDY\Downloads\LifeLinkAI\LifeLinkAI`:

1. **Single-Command Run (Recommended):**  
   From `C:\Users\MY.MAHESHWAR REDDY\Downloads\LifeLinkAI\LifeLinkAI`, run the baseline load test directly (if `127.0.0.1:5000` is not already running, the script automatically starts the backend transiently with `API_RATE_LIMIT_MAX=1000000` and stops it when done):
   ```powershell
   cd "C:\Users\MY.MAHESHWAR REDDY\Downloads\LifeLinkAI\LifeLinkAI"
   node load-tests/baseline-load-test.js --vus 100 --duration 60 --base-url http://127.0.0.1:5000
   ```

2. **Two-Terminal Run (If you want to keep backend logs visible):**  
   Start the backend in Terminal 1 (`API_RATE_LIMIT_MAX="1000000"` prevents single-IP localhost rate-limiting at 300 requests):
   ```powershell
   cd "C:\Users\MY.MAHESHWAR REDDY\Downloads\LifeLinkAI\LifeLinkAI\backend"
   $env:API_RATE_LIMIT_MAX="1000000"
   npm start
   ```
   Then run `node load-tests/baseline-load-test.js --vus 100 --duration 60 --base-url http://127.0.0.1:5000` in Terminal 2.

Optional flags:
- `--vus <number>` (default `100`)
- `--duration <seconds>` (default `60`)
- `--think-ms <milliseconds>` (default `100`ms pause per VU iteration; pass `--think-ms 0` for unthrottled peak throughput)
- `--base-url <url>` (default `http://127.0.0.1:5000`)

Outputs generated under `load-tests/reports/`:
- `baseline-load-report.md`
- `baseline-load-report.xlsx` (3 sheets: `Load Test Summary`, `Endpoint Breakdown`, `Per-Second Timeline`)
- `baseline-load-results.json`

### Optional k6 Alternative
If Grafana `k6` is installed:
```powershell
k6 run load-tests/k6-baseline.js
```
