import assert from 'node:assert/strict';
import test from 'node:test';
import { canOfficerAccessComplaint, officerReviewCategories } from '../services/complaintAccess.js';

const officer = {
  id: 'officer-1',
  role: 'COMPLAINT_OFFICER',
  department: 'department-roads',
  departmentCode: 'ROADS'
};

test('officers can review only unassigned complaints routed to their department', () => {
  assert.equal(officerReviewCategories('ROADS').includes('Road Damage'), true);
  assert.equal(canOfficerAccessComplaint({
    category: 'Road Damage',
    status: 'PENDING_REVIEW',
    assignedDepartment: null,
    assignedOfficer: null
  }, officer), true);
  assert.equal(canOfficerAccessComplaint({
    category: 'Water Supply',
    status: 'PENDING_REVIEW',
    assignedDepartment: null,
    assignedOfficer: null
  }, officer), false);
});

test('department or individual assignments constrain officer complaint access', () => {
  assert.equal(canOfficerAccessComplaint({
    category: 'Water Supply',
    status: 'IN_PROGRESS',
    assignedDepartment: 'department-roads',
    assignedOfficer: null
  }, officer), true);
  assert.equal(canOfficerAccessComplaint({
    category: 'Road Damage',
    status: 'PENDING_REVIEW',
    assignedDepartment: 'department-water',
    assignedOfficer: null
  }, officer), false);
  assert.equal(canOfficerAccessComplaint({
    category: 'Water Supply',
    status: 'IN_PROGRESS',
    assignedDepartment: 'department-water',
    assignedOfficer: 'officer-1'
  }, officer), true);
});
