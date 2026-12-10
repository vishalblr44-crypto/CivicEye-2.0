export const USER_ROLES = Object.freeze([
  'CITIZEN',
  'COMPLAINT_OFFICER',
  'SUPER_ADMIN'
]);

const LEGACY_ROLE_MAP = Object.freeze({
  citizen: 'CITIZEN',
  officer: 'COMPLAINT_OFFICER'
});

export function normalizeRole(role) {
  if (typeof role !== 'string') return null;
  const normalized = role.trim().toUpperCase();
  if (USER_ROLES.includes(normalized)) return normalized;
  return LEGACY_ROLE_MAP[role.trim().toLowerCase()] || null;
}
