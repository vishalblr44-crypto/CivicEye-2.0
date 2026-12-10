import mongoose from 'mongoose';
import { normalizeComplaintStatus } from '../complaintRules.js';

const REVIEW_CATEGORIES_BY_DEPARTMENT = Object.freeze({
  ROADS: ['Road Damage'],
  SANITATION: ['Garbage and Sanitation', 'Drainage and Sewage', 'Garbage', 'Drainage'],
  WATER: ['Water Supply', 'Drainage and Sewage', 'Water Leakage', 'Drainage'],
  ELECTRICITY: ['Electricity'],
  HEALTH: ['Public Safety'],
  LIGHTING: ['Streetlights', 'Streetlight'],
  PARKS: ['Parks and Public Spaces', 'Public Property'],
  TRAFFIC: ['Traffic and Transport']
});

export function officerReviewCategories(departmentCode) {
  return REVIEW_CATEGORIES_BY_DEPARTMENT[String(departmentCode || '').toUpperCase()] || [];
}

export function complaintLookup(identifier) {
  const choices = [{ complaintId: identifier.trim().toUpperCase() }];
  if (mongoose.isValidObjectId(identifier)) choices.push({ _id: identifier });
  return { $or: choices };
}

export function canOfficerAccessComplaint(complaint, user) {
  if (user.role !== 'COMPLAINT_OFFICER') return false;
  const assignedOfficer = complaint.assignedOfficer?.toString();
  const assignedDepartment = complaint.assignedDepartment?.toString();
  if (assignedOfficer) return assignedOfficer === user.id;
  if (assignedDepartment) return Boolean(user.department && assignedDepartment === user.department);
  return ['PENDING_REVIEW', 'SUBMITTED', 'ACCEPTED'].includes(normalizeComplaintStatus(complaint.status))
    && officerReviewCategories(user.departmentCode).includes(complaint.category);
}

export function appendStatusHistory(complaint, status, note, user) {
  const previousStatus = normalizeComplaintStatus(complaint.status);
  const nextStatus = normalizeComplaintStatus(status);
  if (!nextStatus) throw new Error('Cannot save an invalid complaint status.');
  complaint.status = nextStatus;
  complaint.history.push({
    status: nextStatus,
    previousStatus,
    note,
    actor: user.id,
    actorRole: user.role
  });
  return previousStatus;
}

export function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
