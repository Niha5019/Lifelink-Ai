const ROLES = Object.freeze({
  REQUEST_BLOOD_USER: 'REQUEST_BLOOD_USER',
  DONOR: 'DONOR'
});

function normalizeRole(rawRole) {
  if (typeof rawRole !== 'string') return '';
  const cleaned = rawRole.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (cleaned === 'donor' || cleaned === 'blood_donor') {
    return ROLES.DONOR;
  }
  if (
    cleaned === 'request_blood_user' ||
    cleaned === 'request_blood' ||
    cleaned === 'user' ||
    cleaned === 'patient'
  ) {
    return ROLES.REQUEST_BLOOD_USER;
  }
  return '';
}

function isDonorRole(role) {
  return normalizeRole(role) === ROLES.DONOR;
}

function isRequesterRole(role) {
  return normalizeRole(role) === ROLES.REQUEST_BLOOD_USER;
}

function getRoleDisplayLabel(role) {
  const canonical = normalizeRole(role);
  if (canonical === ROLES.DONOR) return 'Blood Donor';
  if (canonical === ROLES.REQUEST_BLOOD_USER) return 'Request Blood User';
  return typeof role === 'string' && role.trim() ? role.trim() : 'Request Blood User';
}

const DONOR_DB_ROLES = Object.freeze([ROLES.DONOR, 'Donor']);
const REQUESTER_DB_ROLES = Object.freeze([ROLES.REQUEST_BLOOD_USER, 'User']);

module.exports = {
  ROLES,
  DONOR_DB_ROLES,
  REQUESTER_DB_ROLES,
  normalizeRole,
  isDonorRole,
  isRequesterRole,
  getRoleDisplayLabel
};
