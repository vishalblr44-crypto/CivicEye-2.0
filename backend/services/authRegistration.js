import { createHash, timingSafeEqual } from 'node:crypto';

const emailPattern = /^\S+@\S+\.\S+$/;
const officerIdPattern = /^[a-z0-9][a-z0-9-]{2,31}$/i;

export function isValidSetupSecret(supplied, expected) {
  if (
    typeof supplied !== 'string' ||
    typeof expected !== 'string' ||
    supplied.length > 256 ||
    expected.length < 32
  ) {
    return false;
  }
  const suppliedHash = createHash('sha256').update(supplied).digest();
  const expectedHash = createHash('sha256').update(expected).digest();
  return timingSafeEqual(suppliedHash, expectedHash);
}

export function validateOfficerRegistration(input) {
  const { name, officerId, departmentId, email, password } = input || {};
  if (typeof name !== 'string' || name.trim().length < 2 || name.trim().length > 80) {
    return 'Name must contain 2 to 80 characters.';
  }
  if (typeof officerId !== 'string' || !officerIdPattern.test(officerId.trim())) {
    return 'Officer ID must contain 3 to 32 letters, numbers, or hyphens.';
  }
  if (typeof departmentId !== 'string' || !departmentId) {
    return 'Choose a department.';
  }
  if (typeof email !== 'string' || !emailPattern.test(email.trim())) {
    return 'Enter a valid email address.';
  }
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
    return 'Password must contain 8 to 128 characters.';
  }
  return null;
}
