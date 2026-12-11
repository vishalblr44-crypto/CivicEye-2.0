import assert from 'node:assert/strict';
import test from 'node:test';
import { requireRoles } from '../middleware/auth.js';
import { normalizeRole } from '../roleRules.js';

function responseStub() {
  return {
    statusCode: null,
    body: null,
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

test('requireRoles allows the canonical super-admin role', () => {
  const response = responseStub();
  let continued = false;

  requireRoles('SUPER_ADMIN')({ user: { role: 'SUPER_ADMIN' } }, response, () => {
    continued = true;
  });

  assert.equal(continued, true);
  assert.equal(response.statusCode, null);
});

test('requireRoles rejects requests without authenticated user', () => {
  const response = responseStub();

  requireRoles('CITIZEN')({}, response, () => assert.fail('next should not run'));

  assert.equal(response.statusCode, 401);
});

test('requireRoles rejects a different role with 403', () => {
  const response = responseStub();

  requireRoles('SUPER_ADMIN')({ user: { role: 'CITIZEN' } }, response, () => {
    assert.fail('next should not run');
  });

  assert.equal(response.statusCode, 403);
});

test('legacy admin role cannot access the super-admin role', () => {
  const response = responseStub();

  requireRoles('SUPER_ADMIN')({ user: { role: 'admin' } }, response, () => {
    assert.fail('legacy admin role must not authorize super-admin access');
  });

  assert.equal(response.statusCode, 403);
  assert.equal(normalizeRole('admin'), null);
});

test('legacy citizen and officer role values remain compatible', () => {
  assert.equal(normalizeRole('citizen'), 'CITIZEN');
  assert.equal(normalizeRole('officer'), 'COMPLAINT_OFFICER');
});
