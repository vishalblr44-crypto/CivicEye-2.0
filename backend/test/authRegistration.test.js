import assert from 'node:assert/strict';
import test from 'node:test';
import { isValidSetupSecret, validateOfficerRegistration } from '../services/authRegistration.js';

const validOfficerRegistration = {
  name: 'Jordan Lee',
  officerId: 'OFF-1042',
  departmentId: '507f1f77bcf86cd799439011',
  email: 'jordan@example.com',
  password: 'a-secure-password'
};

test('officer registration validates all required identity and credential fields', () => {
  assert.equal(validateOfficerRegistration(validOfficerRegistration), null);
  assert.match(validateOfficerRegistration({ ...validOfficerRegistration, officerId: 'x' }), /Officer ID/);
  assert.match(validateOfficerRegistration({ ...validOfficerRegistration, email: 'not-an-email' }), /email/);
  assert.match(validateOfficerRegistration({ ...validOfficerRegistration, password: 'short' }), /Password/);
  assert.match(validateOfficerRegistration({ ...validOfficerRegistration, departmentId: '' }), /department/);
});

test('setup secret comparison rejects missing, weakly configured, oversized, and mismatched values', () => {
  const expected = 'a-long-random-secret-for-first-admin-setup';
  assert.equal(isValidSetupSecret(expected, expected), true);
  assert.equal(isValidSetupSecret('wrong-secret', expected), false);
  assert.equal(isValidSetupSecret(expected, ''), false);
  assert.equal(isValidSetupSecret('x'.repeat(257), expected), false);
});
