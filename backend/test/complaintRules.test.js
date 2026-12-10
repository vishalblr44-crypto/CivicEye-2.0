import assert from 'node:assert/strict';
import test from 'node:test';
import Complaint from '../models/Complaint.js';
import {
  allowedComplaintTransitions,
  canTransitionComplaint,
  COMPLAINT_STATUSES,
  normalizeComplaintStatus,
  validateComplaintInput
} from '../complaintRules.js';
import { appendStatusHistory, canOfficerAccessComplaint } from '../services/complaintAccess.js';

const validComplaint = {
  title: 'Repair the damaged road',
  category: 'Road Damage',
  location: 'North Avenue near the library',
  description: 'A deep pothole is causing cars to swerve into the cycle lane.'
};

test('complaint validation normalizes legacy categories and optional coordinates', () => {
  const { errors, values } = validateComplaintInput({
    ...validComplaint,
    category: 'Water Leakage',
    coordinates: { latitude: 12.9716, longitude: 77.5946 }
  });

  assert.deepEqual(errors, {});
  assert.equal(values.category, 'Water Supply');
  assert.deepEqual(values.coordinates, { latitude: 12.9716, longitude: 77.5946 });
  assert.equal(values.priority, 'Normal');
});

test('complaint validation rejects short details and out-of-range coordinates', () => {
  const { errors } = validateComplaintInput({
    ...validComplaint,
    description: 'Broken',
    coordinates: { latitude: 100, longitude: 200 }
  });

  assert.equal(errors.description, 'Description must contain 10 to 2000 characters.');
  assert.equal(errors.coordinates, 'Provide valid latitude and longitude coordinates.');
});

test('complaint status transitions follow the workflow and expose next states', () => {
  assert.equal(canTransitionComplaint('Submitted', 'Received'), true);
  assert.equal(canTransitionComplaint('SUBMITTED', 'RESOLVED'), false);
  assert.equal(canTransitionComplaint('Citizen Feedback', 'Reopened'), true);
  assert.deepEqual(allowedComplaintTransitions('Assigned'), ['IN_PROGRESS']);
  assert.deepEqual(COMPLAINT_STATUSES, [
    'SUBMITTED',
    'PENDING_REVIEW',
    'ACCEPTED',
    'REJECTED',
    'MORE_INFORMATION_REQUIRED',
    'ASSIGNED',
    'IN_PROGRESS',
    'RESOLVED',
    'CLOSED'
  ]);
  assert.equal(normalizeComplaintStatus('Under Investigation'), 'IN_PROGRESS');
});

test('officers can access accepted unassigned cases routed to their department, but not another department case', () => {
  const officer = {
    id: 'officer-1',
    role: 'COMPLAINT_OFFICER',
    department: 'department-1',
    departmentCode: 'ROADS'
  };
  assert.equal(canOfficerAccessComplaint({ status: 'Accepted', category: 'Road Damage' }, officer), true);
  assert.equal(canOfficerAccessComplaint({
    status: 'In Progress',
    assignedOfficer: 'officer-2',
    assignedDepartment: 'department-2'
  }, officer), false);
  assert.equal(canOfficerAccessComplaint({
    status: 'In Progress',
    assignedDepartment: 'department-1'
  }, officer), true);
});

test('new complaints receive a stable public ID and initial timeline entry', async () => {
  const complaint = new Complaint({
    user: '507f1f77bcf86cd799439011',
    ...validComplaint
  });

  await complaint.validate();

  assert.match(complaint.complaintId, /^CE-[A-Z0-9]+-[A-F0-9]{8}$/);
  assert.equal(complaint.history.length, 1);
  assert.equal(complaint.history[0].status, 'SUBMITTED');
  assert.equal(complaint.history[0].actorRole, 'CITIZEN');
});

test('status history records both canonical states and the acting user', async () => {
  const complaint = new Complaint({
    user: '507f1f77bcf86cd799439011',
    ...validComplaint
  });
  await complaint.validate();

  const previousStatus = appendStatusHistory(
    complaint,
    'PENDING_REVIEW',
    'Queued for review.',
    { id: '507f1f77bcf86cd799439012', role: 'COMPLAINT_OFFICER' }
  );
  await complaint.validate();

  assert.equal(previousStatus, 'SUBMITTED');
  assert.equal(complaint.status, 'PENDING_REVIEW');
  assert.equal(complaint.history.at(-1).previousStatus, 'SUBMITTED');
  assert.equal(complaint.history.at(-1).status, 'PENDING_REVIEW');
});
