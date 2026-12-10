import AuditLog from '../models/AuditLog.js';
import ComplaintHistory from '../models/ComplaintHistory.js';

export async function recordComplaintEvent({
  complaint,
  actor = null,
  actorRole,
  action,
  status = complaint.status,
  previousStatus = null,
  reason = '',
  details = {}
}) {
  const audit = await AuditLog.create({
    actor,
    actorRole,
    action,
    resourceType: 'Complaint',
    resourceId: complaint.complaintId,
    reason,
    details: previousStatus
      ? { ...details, previousStatus, newStatus: status }
      : details
  });
  const history = await ComplaintHistory.create({
    complaint: complaint._id,
    actor,
    actorRole,
    action,
    status,
    previousStatus,
    reason,
    details
  });
  return { audit, history };
}
