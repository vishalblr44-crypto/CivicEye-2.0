export const COMPLAINT_CATEGORIES = [
  'Road Damage',
  'Garbage and Sanitation',
  'Water Supply',
  'Electricity',
  'Drainage and Sewage',
  'Streetlights',
  'Public Safety',
  'Traffic and Transport',
  'Parks and Public Spaces',
  'Other civic issues'
];

export const LEGACY_COMPLAINT_CATEGORIES = [
  'Garbage',
  'Water Leakage',
  'Streetlight',
  'Drainage',
  'Public Property'
];

export const COMPLAINT_PRIORITIES = ['Low', 'Normal', 'High', 'Urgent'];

export const COMPLAINT_STATUSES = [
  'SUBMITTED',
  'PENDING_REVIEW',
  'ACCEPTED',
  'REJECTED',
  'MORE_INFORMATION_REQUIRED',
  'ASSIGNED',
  'IN_PROGRESS',
  'RESOLVED',
  'CLOSED'
];

export const LEGACY_COMPLAINT_STATUSES = [
  'Pending Review',
  'Accepted',
  'More Information Required',
  'Submitted',
  'Received',
  'Assigned',
  'Under Investigation',
  'Under Review',
  'In Progress',
  'Resolved',
  'Citizen Feedback',
  'Closed',
  'Rejected',
  'Reopened'
];

export const COMPLAINT_STATUS_VALUES = [
  ...COMPLAINT_STATUSES,
  ...LEGACY_COMPLAINT_STATUSES
];

const legacyStatusMap = Object.freeze({
  'pending review': 'PENDING_REVIEW',
  received: 'PENDING_REVIEW',
  reopened: 'PENDING_REVIEW',
  accepted: 'ACCEPTED',
  'more information required': 'MORE_INFORMATION_REQUIRED',
  submitted: 'SUBMITTED',
  assigned: 'ASSIGNED',
  'under investigation': 'IN_PROGRESS',
  'under review': 'IN_PROGRESS',
  'in progress': 'IN_PROGRESS',
  resolved: 'RESOLVED',
  'citizen feedback': 'RESOLVED',
  closed: 'CLOSED',
  rejected: 'REJECTED'
});

export function normalizeComplaintStatus(status) {
  if (typeof status !== 'string') return null;
  const normalized = status.trim().toUpperCase();
  if (COMPLAINT_STATUSES.includes(normalized)) return normalized;
  return legacyStatusMap[status.trim().toLowerCase()] || null;
}

const legacyStatusVariants = Object.freeze({
  SUBMITTED: ['Submitted'],
  PENDING_REVIEW: ['Pending Review', 'Received', 'Reopened'],
  ACCEPTED: ['Accepted'],
  REJECTED: ['Rejected'],
  MORE_INFORMATION_REQUIRED: ['More Information Required'],
  ASSIGNED: ['Assigned'],
  IN_PROGRESS: ['Under Investigation', 'Under Review', 'In Progress'],
  RESOLVED: ['Resolved', 'Citizen Feedback'],
  CLOSED: ['Closed']
});

export function complaintStatusVariants(statuses) {
  return [...new Set(statuses.flatMap(status => {
    const normalized = normalizeComplaintStatus(status);
    return normalized ? [normalized, ...legacyStatusVariants[normalized]] : [];
  }))];
}

const categoryAliases = {
  Garbage: 'Garbage and Sanitation',
  'Water Leakage': 'Water Supply',
  Streetlight: 'Streetlights',
  Drainage: 'Drainage and Sewage',
  'Public Property': 'Other civic issues'
};

const statusTransitions = {
  SUBMITTED: ['PENDING_REVIEW', 'ACCEPTED', 'REJECTED', 'MORE_INFORMATION_REQUIRED'],
  PENDING_REVIEW: ['ACCEPTED', 'REJECTED', 'MORE_INFORMATION_REQUIRED'],
  ACCEPTED: ['ASSIGNED', 'IN_PROGRESS', 'REJECTED'],
  REJECTED: [],
  MORE_INFORMATION_REQUIRED: ['PENDING_REVIEW', 'REJECTED'],
  ASSIGNED: ['IN_PROGRESS'],
  IN_PROGRESS: ['RESOLVED'],
  RESOLVED: ['CLOSED', 'PENDING_REVIEW'],
  CLOSED: ['PENDING_REVIEW']
};

export function validateComplaintInput(input) {
  const errors = {};

  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { errors: { form: 'Submit complaint details as an object.' }, values: null };
  }

  const title = typeof input.title === 'string' ? input.title.trim() : '';
  if (title.length < 3 || title.length > 120) {
    errors.title = 'Title must contain 3 to 120 characters.';
  }

  const rawCategory = typeof input.category === 'string' ? input.category.trim() : '';
  const category = categoryAliases[rawCategory] || rawCategory;
  if (!COMPLAINT_CATEGORIES.includes(category)) {
    errors.category = 'Choose a valid complaint category.';
  }

  const location = typeof input.location === 'string' ? input.location.trim() : '';
  if (location.length < 3 || location.length > 240) {
    errors.location = 'Location must contain 3 to 240 characters.';
  }

  if (input.landmark !== undefined && typeof input.landmark !== 'string') {
    errors.landmark = 'Nearby landmark must be text.';
  }
  const landmark = typeof input.landmark === 'string' ? input.landmark.trim() : '';
  if (landmark.length > 240) {
    errors.landmark = 'Nearby landmark cannot exceed 240 characters.';
  }

  const description = typeof input.description === 'string' ? input.description.trim() : '';
  if (description.length < 10 || description.length > 2000) {
    errors.description = 'Description must contain 10 to 2000 characters.';
  }

  if (input.subCategory !== undefined && typeof input.subCategory !== 'string') {
    errors.subCategory = 'Subcategory must be text.';
  }
  const subCategory = typeof input.subCategory === 'string' ? input.subCategory.trim() : '';
  if (subCategory.length > 80) {
    errors.subCategory = 'Subcategory cannot exceed 80 characters.';
  }

  const priority = input.priority === undefined ? 'Normal' : input.priority;
  if (!COMPLAINT_PRIORITIES.includes(priority)) {
    errors.priority = 'Choose a valid priority.';
  }

  let coordinates = null;
  if (input.coordinates !== undefined && input.coordinates !== null) {
    const latitude = input.coordinates?.latitude;
    const longitude = input.coordinates?.longitude;
    if (
      typeof latitude !== 'number' ||
      typeof longitude !== 'number' ||
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      latitude < -90 ||
      latitude > 90 ||
      longitude < -180 ||
      longitude > 180
    ) {
      errors.coordinates = 'Provide valid latitude and longitude coordinates.';
    } else {
      coordinates = { latitude, longitude };
    }
  }

  if (Object.keys(errors).length > 0) return { errors, values: null };

  return {
    errors,
    values: { title, category, location, landmark, description, subCategory, priority, coordinates }
  };
}

export function canTransitionComplaint(fromStatus, toStatus) {
  const from = normalizeComplaintStatus(fromStatus);
  const to = normalizeComplaintStatus(toStatus);
  return statusTransitions[from]?.includes(to) || false;
}

export function allowedComplaintTransitions(status) {
  return statusTransitions[normalizeComplaintStatus(status)] || [];
}
