import { Router } from 'express';
import mongoose from 'mongoose';
import AuditLog from '../models/AuditLog.js';
import Complaint from '../models/Complaint.js';
import Department from '../models/Department.js';
import Officer from '../models/Officer.js';
import { receiveEvidence, validateEvidenceFiles } from '../middleware/evidenceUpload.js';
import { requireAuth, requireRoles } from '../middleware/auth.js';
import {
  allowedComplaintTransitions,
  canTransitionComplaint,
  complaintStatusVariants,
  normalizeComplaintStatus
} from '../complaintRules.js';
import { recordComplaintEvent } from '../services/complaintEvents.js';
import {
  complaintLookup,
  canOfficerAccessComplaint,
  appendStatusHistory,
  officerReviewCategories
} from '../services/complaintAccess.js';
import { parseCaptions, persistEvidenceFiles, discardEvidenceFiles } from '../services/evidence.js';
import { notifyUser } from '../services/notifications.js';
import { createRateLimit } from '../middleware/rateLimit.js';
import { normalizeRole } from '../roleRules.js';

const router = Router();
router.use(requireAuth, requireRoles('COMPLAINT_OFFICER'));

function safeComplaint(complaint) {
  const value = complaint.toObject ? complaint.toObject() : { ...complaint };
  value.evidence = (value.evidence || []).map(({ storageKey, ...file }) => file);
  return value;
}
const uploadRateLimit = createRateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 30,
  message: 'Too many evidence uploads. Please try again later.'
});

async function findAccessibleComplaint(identifier, user) {
  const complaint = await Complaint.findOne(complaintLookup(identifier));
  if (!complaint || !canOfficerAccessComplaint(complaint, user)) return null;
  return complaint;
}

async function notifyCitizen(req, complaint, type, title, body, eventKey) {
  await notifyUser({
    req,
    userId: complaint.user,
    type,
    title,
    body,
    complaint: complaint._id,
    eventKey
  });
}

router.get('/summary', async (req, res) => {
  try {
    const reviewCategories = officerReviewCategories(req.user.departmentCode);
    const reviewQueue = {
      status: { $in: complaintStatusVariants(['PENDING_REVIEW', 'SUBMITTED', 'ACCEPTED']) },
      assignedDepartment: null,
      category: { $in: reviewCategories }
    };
    const assigned = {
      $or: [
        { assignedOfficer: req.user.id },
        ...(req.user.department ? [{ assignedDepartment: req.user.department }] : [])
      ]
    };
    const [pendingReview, assignedComplaints, overdue] = await Promise.all([
      Complaint.countDocuments(reviewCategories.length ? reviewQueue : { _id: null }),
      Complaint.countDocuments({ ...assigned, status: { $in: complaintStatusVariants(['ACCEPTED', 'ASSIGNED', 'IN_PROGRESS']) } }),
      Complaint.countDocuments({
        ...assigned,
        dueAt: { $lt: new Date() },
        status: { $nin: complaintStatusVariants(['RESOLVED', 'CLOSED', 'REJECTED']) }
      })
    ]);
    res.json({ pendingReview, assignedComplaints, overdue });
  } catch (error) {
    console.error('Unable to load officer summary:', error);
    res.status(500).json({ message: 'Unable to load officer summary.' });
  }
});

router.get('/complaints', async (req, res) => {
  try {
    const reviewCategories = officerReviewCategories(req.user.departmentCode);
    const query = {
      $or: [
        ...(reviewCategories.length ? [{
          status: { $in: complaintStatusVariants(['PENDING_REVIEW', 'SUBMITTED', 'ACCEPTED']) },
          assignedDepartment: null,
          category: { $in: reviewCategories }
        }] : []),
        { assignedOfficer: req.user.id },
        ...(req.user.department ? [{ assignedDepartment: req.user.department }] : [])
      ]
    };
    if (typeof req.query.status === 'string') {
      const status = normalizeComplaintStatus(req.query.status);
      if (!status) return res.status(400).json({ message: 'Choose a valid complaint status.' });
      query.$and = [{ status: { $in: complaintStatusVariants([status]) } }];
    }
    const complaints = await Complaint.find(query)
      .populate('user', 'name email')
      .populate('assignedDepartment', 'name code')
      .populate('assignedOfficer', 'name email')
      .sort({ createdAt: 1 })
      .limit(200);
    res.json({ complaints: complaints.map(safeComplaint) });
  } catch (error) {
    console.error('Unable to load officer complaints:', error);
    res.status(500).json({ message: 'Unable to load officer complaints.' });
  }
});

router.get('/complaints/:identifier', async (req, res) => {
  try {
    const complaint = await findAccessibleComplaint(req.params.identifier, req.user);
    if (!complaint) return res.status(404).json({ message: 'Complaint not found.' });
    await complaint.populate([
      { path: 'user', select: 'name email phone' },
      { path: 'assignedDepartment', select: 'name code' },
      { path: 'assignedOfficer', select: 'name email' }
    ]);
    res.json({ complaint: safeComplaint(complaint) });
  } catch (error) {
    console.error('Unable to load officer complaint details:', error);
    res.status(500).json({ message: 'Unable to load complaint details.' });
  }
});

router.patch('/complaints/:identifier/review', async (req, res) => {
  const { decision, reason = '' } = req.body || {};
  const requiredReason = decision === 'reject' || decision === 'request-info';
  if (!['accept', 'reject', 'request-info'].includes(decision)) {
    return res.status(400).json({ message: 'Choose accept, reject, or request-info.' });
  }
  if (typeof reason !== 'string' || reason.trim().length > 500 || (requiredReason && reason.trim().length < 3)) {
    return res.status(400).json({ message: 'Provide a reason of 3 to 500 characters for this review action.' });
  }

  try {
    const complaint = await findAccessibleComplaint(req.params.identifier, req.user);
    if (!complaint) return res.status(404).json({ message: 'Complaint not found.' });
    if (!['PENDING_REVIEW', 'SUBMITTED'].includes(normalizeComplaintStatus(complaint.status))) {
      return res.status(409).json({ message: 'This complaint is no longer awaiting initial review.' });
    }

    const nextStatus = decision === 'accept'
      ? 'ACCEPTED'
      : decision === 'reject'
        ? 'REJECTED'
        : 'MORE_INFORMATION_REQUIRED';
    if (!canTransitionComplaint(complaint.status, nextStatus)) {
      return res.status(409).json({
        message: `Cannot move a complaint from ${complaint.status} to ${nextStatus}.`,
        allowedStatuses: allowedComplaintTransitions(complaint.status)
      });
    }
    const note = reason.trim() || 'Complaint accepted for processing.';
    complaint.reviewedBy = req.user.id;
    complaint.reviewReason = note;
    if (decision === 'request-info') {
      complaint.evidenceRequests.push({
        reason: note,
        requestedBy: req.user.id
      });
    }
    const previousStatus = appendStatusHistory(complaint, nextStatus, note, req.user);
    await complaint.save();
    await recordComplaintEvent({
      complaint,
      actor: req.user.id,
      actorRole: req.user.role,
      action: `complaint.${decision}`,
      status: nextStatus,
      previousStatus,
      reason: note
    });

    const eventKey = `complaint:${complaint._id}:review:${complaint.updatedAt.getTime()}`;
    await notifyCitizen(
      req,
      complaint,
      decision === 'request-info' ? 'evidence-requested' : 'complaint-updated',
      decision === 'accept' ? 'Complaint accepted' : decision === 'reject' ? 'Complaint rejected' : 'More information requested',
      `${complaint.complaintId}: ${note}`,
      eventKey
    );
    res.json({ complaint: safeComplaint(complaint) });
  } catch (error) {
    if (error.name === 'ValidationError') return res.status(400).json({ message: error.message });
    console.error('Unable to review complaint:', error);
    res.status(500).json({ message: 'Unable to review complaint.' });
  }
});

router.patch('/complaints/:identifier/assign', async (req, res) => {
  const { departmentId, officerId = null, dueAt = null } = req.body || {};
  if (!mongoose.isValidObjectId(departmentId)) return res.status(400).json({ message: 'Choose a valid department.' });
  if (officerId !== null && !mongoose.isValidObjectId(officerId)) return res.status(400).json({ message: 'Choose a valid officer.' });
  const dueDate = dueAt === null ? null : new Date(dueAt);
  if (dueAt !== null && (Number.isNaN(dueDate.getTime()) || dueDate.getTime() <= Date.now())) {
    return res.status(400).json({ message: 'Due date must be a valid future date.' });
  }

  try {
    const complaint = await findAccessibleComplaint(req.params.identifier, req.user);
    if (!complaint) return res.status(404).json({ message: 'Complaint not found.' });
    const currentStatus = normalizeComplaintStatus(complaint.status);
    if (!['ACCEPTED', 'ASSIGNED'].includes(currentStatus)) {
      return res.status(409).json({ message: 'Accept the complaint before assigning it.' });
    }
    const department = await Department.findOne({ _id: departmentId, isActive: true });
    if (!department) return res.status(404).json({ message: 'Active department not found.' });

    let officer = null;
    if (officerId) {
      officer = await Officer.findOne({ user: officerId, department: department._id })
        .populate({ path: 'user', select: 'isActive role' });
      if (!officer || !officer.user?.isActive || normalizeRole(officer.user.role) !== 'COMPLAINT_OFFICER') {
        return res.status(400).json({ message: 'Choose an active officer from the selected department.' });
      }
    }

    complaint.assignedDepartment = department._id;
    complaint.assignedOfficer = officer?.user?._id || null;
    complaint.dueAt = dueDate;
    let previousStatus = null;
    if (currentStatus !== 'ASSIGNED') {
      if (!canTransitionComplaint(complaint.status, 'ASSIGNED')) {
        return res.status(409).json({
          message: `Cannot assign a complaint from ${complaint.status}.`,
          allowedStatuses: allowedComplaintTransitions(complaint.status)
        });
      }
      previousStatus = appendStatusHistory(complaint, 'ASSIGNED', `Assigned to ${department.name}.`, req.user);
    }
    await complaint.save();
    await recordComplaintEvent({
      complaint,
      actor: req.user.id,
      actorRole: req.user.role,
      action: 'complaint.assigned',
      status: complaint.status,
      previousStatus,
      reason: `Assigned to ${department.name}.`,
      details: { departmentId: department._id.toString(), officerId: officer?.user?._id.toString() || null }
    });
    await notifyCitizen(
      req,
      complaint,
      'complaint-updated',
      'Complaint assigned',
      `${complaint.complaintId} has been assigned to ${department.name}.`,
      `complaint:${complaint._id}:assigned:${complaint.updatedAt.getTime()}`
    );
    res.json({ complaint: safeComplaint(complaint) });
  } catch (error) {
    if (error.name === 'ValidationError') return res.status(400).json({ message: error.message });
    console.error('Unable to assign complaint:', error);
    res.status(500).json({ message: 'Unable to assign complaint.' });
  }
});

router.patch('/complaints/:identifier/status', async (req, res) => {
  const { status, note = '' } = req.body || {};
  if (!['IN_PROGRESS', 'RESOLVED'].includes(status)) {
    return res.status(400).json({ message: 'Officers may set In Progress or Resolved.' });
  }
  if (typeof note !== 'string' || note.trim().length > 1000 || (status === 'RESOLVED' && note.trim().length < 5)) {
    return res.status(400).json({ message: 'Provide a resolution note of at least 5 characters when resolving a complaint.' });
  }

  try {
    const complaint = await findAccessibleComplaint(req.params.identifier, req.user);
    if (!complaint) return res.status(404).json({ message: 'Complaint not found.' });
    if (!complaint.assignedOfficer && complaint.assignedDepartment?.toString() !== req.user.department) {
      return res.status(403).json({ message: 'This complaint must be assigned to your department before progress updates.' });
    }
    if (complaint.assignedOfficer && complaint.assignedOfficer.toString() !== req.user.id) {
      return res.status(403).json({ message: 'This complaint is assigned to another officer.' });
    }
    if (!canTransitionComplaint(complaint.status, status)) {
      return res.status(409).json({
        message: `Cannot move a complaint from ${complaint.status} to ${status}.`,
        allowedStatuses: allowedComplaintTransitions(complaint.status)
      });
    }
    const previousStatus = appendStatusHistory(complaint, status, note.trim() || `Status updated to ${status}.`, req.user);
    await complaint.save();
    await recordComplaintEvent({
      complaint,
      actor: req.user.id,
      actorRole: req.user.role,
      action: `complaint.status.${status.toLowerCase().replaceAll('_', '-')}`,
      status,
      previousStatus,
      reason: note.trim()
    });
    await notifyCitizen(
      req,
      complaint,
      'complaint-updated',
      `Complaint ${status.replaceAll('_', ' ').toLowerCase()}`,
      `${complaint.complaintId}: ${note.trim() || `Status updated to ${status}.`}`,
      `complaint:${complaint._id}:status:${complaint.updatedAt.getTime()}`
    );
    res.json({ complaint: safeComplaint(complaint) });
  } catch (error) {
    if (error.name === 'ValidationError') return res.status(400).json({ message: error.message });
    console.error('Unable to update complaint progress:', error);
    res.status(500).json({ message: 'Unable to update complaint progress.' });
  }
});

router.post('/complaints/:identifier/notes', async (req, res) => {
  const { body } = req.body || {};
  if (typeof body !== 'string' || body.trim().length < 1 || body.trim().length > 2000) {
    return res.status(400).json({ message: 'Internal note must contain 1 to 2000 characters.' });
  }
  try {
    const complaint = await findAccessibleComplaint(req.params.identifier, req.user);
    if (!complaint) return res.status(404).json({ message: 'Complaint not found.' });
    complaint.internalNotes.push({ author: req.user.id, role: req.user.role, body: body.trim() });
    await complaint.save();
    await recordComplaintEvent({
      complaint,
      actor: req.user.id,
      actorRole: req.user.role,
      action: 'complaint.internal-note-added',
      reason: body.trim()
    });
    res.status(201).json({ notes: complaint.internalNotes });
  } catch (error) {
    if (error.name === 'ValidationError') return res.status(400).json({ message: error.message });
    console.error('Unable to save internal note:', error);
    res.status(500).json({ message: 'Unable to save internal note.' });
  }
});

router.post('/complaints/:identifier/messages', async (req, res) => {
  const { body } = req.body || {};
  if (typeof body !== 'string' || body.trim().length < 1 || body.trim().length > 2000) {
    return res.status(400).json({ message: 'Message must contain 1 to 2000 characters.' });
  }
  try {
    const complaint = await findAccessibleComplaint(req.params.identifier, req.user);
    if (!complaint) return res.status(404).json({ message: 'Complaint not found.' });
    complaint.messages.push({ author: req.user.id, role: req.user.role, body: body.trim() });
    await complaint.save();
    await recordComplaintEvent({
      complaint,
      actor: req.user.id,
      actorRole: req.user.role,
      action: 'complaint.message-sent',
      reason: body.trim()
    });
    await notifyCitizen(
      req,
      complaint,
      'message',
      'New message about your complaint',
      `${complaint.complaintId}: ${body.trim().slice(0, 440)}`,
      `complaint:${complaint._id}:message:${complaint.updatedAt.getTime()}`
    );
    res.status(201).json({ messages: complaint.messages });
  } catch (error) {
    if (error.name === 'ValidationError') return res.status(400).json({ message: error.message });
    console.error('Unable to send complaint message:', error);
    res.status(500).json({ message: 'Unable to send complaint message.' });
  }
});

router.post('/complaints/:identifier/evidence', uploadRateLimit, receiveEvidence, async (req, res) => {
  const validation = validateEvidenceFiles(req.files);
  if (validation.error) return res.status(400).json({ message: validation.error });
  let savedFiles = [];
  let evidenceAttached = false;
  try {
    const complaint = await findAccessibleComplaint(req.params.identifier, req.user);
    if (!complaint) return res.status(404).json({ message: 'Complaint not found.' });
    if (!complaint.assignedOfficer && complaint.assignedDepartment?.toString() !== req.user.department) {
      return res.status(403).json({ message: 'Only the assigned complaint team can add resolution evidence.' });
    }
    const captions = parseCaptions(req.body.captions, validation.files.length);
    savedFiles = await persistEvidenceFiles(validation.files, {
      uploadedBy: req.user.id,
      captions
    });
    complaint.evidence.push(...savedFiles);
    await complaint.save();
    evidenceAttached = true;
    await recordComplaintEvent({
      complaint,
      actor: req.user.id,
      actorRole: req.user.role,
      action: 'complaint.resolution-evidence-added',
      details: { evidenceCount: savedFiles.length }
    });
    await notifyCitizen(
      req,
      complaint,
      'complaint-updated',
      'Resolution evidence added',
      `${complaint.complaintId} now includes resolution evidence.`,
      `complaint:${complaint._id}:resolution-evidence:${complaint.updatedAt.getTime()}`
    );
    res.status(201).json({ complaint: safeComplaint(complaint) });
  } catch (error) {
    if (!evidenceAttached) await discardEvidenceFiles(savedFiles);
    if (error.message.includes('caption')) return res.status(400).json({ message: error.message });
    if (error.name === 'ValidationError') return res.status(400).json({ message: error.message });
    console.error('Unable to add resolution evidence:', error);
    res.status(500).json({ message: 'Unable to add resolution evidence.' });
  }
});

router.get('/departments', async (_req, res) => {
  try {
    const departments = await Department.find({ isActive: true }).sort({ name: 1 }).select('name code description');
    res.json({ departments });
  } catch (error) {
    console.error('Unable to load departments:', error);
    res.status(500).json({ message: 'Unable to load departments.' });
  }
});

export default router;
