import http from 'k6/http';
import { check, sleep } from 'k6';

export const options = {
  vus: 100,
  duration: '60s',
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<500', 'avg<250']
  }
};

const BASE_URL = __ENV.API_BASE_URL || 'http://127.0.0.1:5000';

export default function () {
  const statusRes = http.get(`${BASE_URL}/api/status`);
  check(statusRes, { 'status endpoint 200': (r) => r.status === 200 });

  const statsRes = http.get(`${BASE_URL}/api/requests/stats`);
  check(statsRes, { 'stats endpoint 200': (r) => r.status === 200 });

  sleep(0.1);
}
