import assert from 'node:assert/strict';
import test from 'node:test';
import { createRateLimit } from '../middleware/rateLimit.js';
import { createAuthRateLimit } from '../middleware/authRateLimit.js';

function responseStub() {
  return {
    headers: {},
    statusCode: null,
    body: null,
    set(name, value) {
      this.headers[name] = value;
      return this;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    }
  };
}

test('rate limit blocks requests over the configured window quota', () => {
  const limit = createRateLimit({ windowMs: 60_000, limit: 1 });
  const request = { ip: '192.0.2.10' };
  let continued = false;
  limit(request, responseStub(), () => { continued = true; });
  assert.equal(continued, true);

  const response = responseStub();
  limit(request, response, () => assert.fail('rate-limited request must not continue'));

  assert.equal(response.statusCode, 429);
  assert.ok(Number(response.headers['Retry-After']) > 0);
});

test('authentication throttling limits credential mutations but not session restoration', () => {
  const limit = createAuthRateLimit({ windowMs: 60_000, limit: 1 });
  const request = { ip: '192.0.2.11', method: 'GET', path: '/me' };
  let continued = false;
  limit(request, responseStub(), () => { continued = true; });
  limit(request, responseStub(), () => { continued = true; });
  assert.equal(continued, true);

  const login = { ip: request.ip, method: 'POST', path: '/login' };
  limit(login, responseStub(), () => {});
  const blockedLogin = responseStub();
  limit(login, blockedLogin, () => assert.fail('credential mutation must be rate limited'));
  assert.equal(blockedLogin.statusCode, 429);
});
