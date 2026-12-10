import { Router } from 'express';
import mongoose from 'mongoose';
import AuditLog from '../models/AuditLog.js';
import Complaint from '../models/Complaint.js';
import User from '../models/User.js';
import { receiveEvidence, validateEvidenceFiles } from '../middleware/evidenceUpload.js';
import { requireAuth, requireRoles } from '../middleware/auth.js';
import {
  allowedComplaintTransitions,
  canTransitionComplaint,
  COMPLAINT_STATUSES,
  normalizeComplaintStatus,
  validateComplaintInput
} from '../complaintRules.js';
import { recordComplaintEvent } from '../services/complaintEvents.js';
import {
  appendStatusHistory,
  canOfficerAccessComplaint,
  complaintLookup
} from '../services/complaintAccess.js';
import {
  discardEvidenceFiles,
  parseCaptions,
  persistEvidenceFiles
} from '../services/evidence.js';
import { notifyRoles, notifyUser, notifyUsers } from '../services/notifications.js';
import { readEvidenceFile } from '../storage/localEvidenceStore.js';
import { createRateLimit } from '../middleware/rateLimit.js';

const router = Router();
router.use(requireAuth);
const uploadRateLimit = createRateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 30,
  message: 'Too many evidence uploads. Please try again later.'
});

function parseCoordinates(rawCoordinates) {
  if (rawCoordinates === undefined || rawCoordinates === '') return null;
  if (typeof rawCoordinates !== 'string') return rawCoordinates;
  try {
    return JSON.parse(rawCoordinates);
  } catch {
    return { invalid: true };
  }
}

function safeComplaint(complaint, { includePrivate = false } = {}) {
  const value = complaint.toObject ? complaint.toObject() : { ...complaint };
  if (!includePrivate) delete value.internalNotes;
  value.evidence = (value.evidence || []).map(({ storageKey, ...file }) => file);
  return value;
}

function canAccessComplaint(complaint, user) {
  if (user.role === 'SUPER_ADMIN') return true;
  if (user.role === 'CITIZEN') return complaint.user?.toString() === user.id;
  return canOfficerAccessComplaint(complaint, user);
}

async function findComplaint(identifier, user) {
  const complaint = await Complaint.findOne(complaintLookup(identifier));
  if (!complaint || !canAccessComplaint(complaint, user)) return null;
  return complaint;
}

function evidenceFileDto(file) {
  return {
    id: file._id,
    fileName: file.fileName,
    mimeType: file.mimeType,
    size: file.size,
    caption: file.caption,
    kind: file.kind,
    uploadedBy: file.uploadedBy,
    uploadedAt: file.uploadedAt,
    requestId: file.requestId
  };
}

router.get('/', requireRoles('CITIZEN'), async (req, res) => {
  try {
    const complaints = await Complaint.find({ user: req.user.id })
      .sort({ createdAt: -1 });
    res.json({
      complaints: complaints.map(complaint => {
        const value = safeComplaint(complaint);
        value.evidence = value.evidence.map(evidenceFileDto);
        return value;
      })
    });
  } catch (error) {
    console.error('Unable to load complaints:', error);
    res.status(500).json({ message: 'Unable to load complaints.' });
  }
});

router.post('/', requireRoles('CITIZEN'), uploadRateLimit, receiveEvidence, async (req, res) => {
  const coordinates = parseCoordinates(req.body.coordinates);
  const { errors, values } = validateComplaintInput({
    ...req.body,
    coordinates
  });
  if (Object.keys(errors).length > 0) {
    return res.status(400).json({
      message: Object.values(errors)[0],
      errors
    });
  }

  const files = req.files || [];
  let verifiedFiles = [];
  let savedFiles = [];
  let createdComplaint = null;
  if (files.length) {
    const validation = validateEvidenceFiles(files);
    if (validation.error) return res.status(400).json({ message: validation.error });
    verifiedFiles = validation.files;
  }

  try {
    const captions = parseCaptions(req.body.captions, verifiedFiles.length);
    if (verifiedFiles.length) {
      savedFiles = await persistEvidenceFiles(verifiedFiles, {
        uploadedBy: req.user.id,
        captions
      });
    }

    const complaint = await Complaint.create({
      ...values,
      evidence: savedFiles,
      user: req.user.id,
      status: 'SUBMITTED'
    });
    const previousStatus = appendStatusHistory(
      complaint,
      'PENDING_REVIEW',
      'Complaint submitted for review.',
      req.user
    );
    await complaint.save();
    createdComplaint = complaint;
    await recordComplaintEvent({
      complaint,
      actor: req.user.id,
      actorRole: req.user.role,
      action: 'complaint.submitted',
      status: complaint.status,
      previousStatus,
      reason: 'Citizen submitted a new complaint.',
      details: { evidenceCount: savedFiles.length }
    });

    try {
      await notifyRoles({
        req,
        roles: ['COMPLAINT_OFFICER', 'SUPER_ADMIN'],
        type: 'complaint-submitted',
        title: 'New complaint for review',
        body: `${complaint.complaintId} · ${complaint.category} · ${complaint.location}`,
        complaint: complaint._id,
        eventKey: `complaint:${complaint._id}:submitted`
      });
    } catch (notificationError) {
      console.error('Complaint saved but review notifications failed:', notificationError);
      return res.status(201).json({
        complaint: safeComplaint(complaint),
        warning: 'Complaint saved, but the review team notification could not be delivered.'
      });
    }

    res.status(201).json({ complaint: safeComplaint(complaint) });
  } catch (error) {
    if (createdComplaint) {
      await Complaint.deleteOne({ _id: createdComplaint._id });
    }
    await discardEvidenceFiles(savedFiles);
    if (error.message.includes('caption')) return res.status(400).json({ message: error.message });
    if (error.name === 'ValidationError') return res.status(400).json({ message: error.message });
    if (error.code === 11000) return res.status(409).json({ message: 'Unable to generate a unique complaint ID. Please try again.' });
    console.error('Unable to submit complaint:', error);
    res.status(500).json({ message: 'Unable to submit complaint.' });
  }
});

router.get('/:identifier/evidence/:evidenceId', async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.evidenceId)) {
    return res.status(400).json({ message: 'Evidence ID is invalid.' });
  }
  try {
    const complaint = await findComplaint(req.params.identifier, req.user);
    if (!complaint) return res.status(404).json({ message: 'Complaint not found.' });
    const evidence = complaint.evidence.id(req.params.evidenceId);
    if (!evidence) return res.status(404).json({ message: 'Evidence not found.' });
    const buffer = await readEvidenceFile(evidence.storageKey, evidence.mimeType);
    res
      .set('Content-Type', evidence.mimeType)
      .set('Content-Length', buffer.length)
      .set('Content-Disposition', `inline; filename="${encodeURIComponent(evidence.fileName)}"`)
      .set('X-Content-Type-Options', 'nosniff')
      .set('Cache-Control', 'private, no-store')
      .send(buffer);
  } catch (error) {
    if (error.code === 'ENOENT') return res.status(404).json({ message: 'Evidence file is unavailable.' });
    console.error('Unable to read complaint evidence:', error);
    res.status(500).json({ message: 'Unable to read complaint evidence.' });
  }
});

router.post('/:identifier/evidence', requireRoles('CITIZEN'), uploadRateLimit, receiveEvidence, async (req, res) => {
  const validation = validateEvidenceFiles(req.files);
  if (validation.error) return res.status(400).json({ message: validation.error });
  let savedFiles = [];
  let evidenceAttached = false;
  let previousStatus = null;
  try {
    const complaint = await Complaint.findOne({
      ...complaintLookup(req.params.identifier),
      user: req.user.id
    });
    if (!complaint) return res.status(404).json({ message: 'Complaint not found.' });
    const pendingRequest = [...complaint.evidenceRequests]
      .reverse()
      .find(request => request.status === 'pending');
    if (!pendingRequest) {
      return res.status(409).json({ message: 'No outstanding request for additional evidence.' });
    }
    const captions = parseCaptions(req.body.captions, validation.files.length);
    savedFiles = await persistEvidenceFiles(validation.files, {
      uploadedBy: req.user.id,
      captions,
      requestId: pendingRequest._id
    });
    complaint.evidence.push(...savedFiles);
    pendingRequest.status = 'completed';
    pendingRequest.completedAt = new Date();
    if (canTransitionComplaint(complaint.status, 'PENDING_REVIEW')) {
      previousStatus = appendStatusHistory(
        complaint,
        'PENDING_REVIEW',
        'Citizen submitted requested supporting evidence.',
        req.user
      );
    }
    await complaint.save();
    evidenceAttached = true;
    await recordComplaintEvent({
      complaint,
      actor: req.user.id,
      actorRole: req.user.role,
      action: 'complaint.additional-evidence-submitted',
      status: complaint.status,
      previousStatus,
      details: { evidenceCount: savedFiles.length, requestId: pendingRequest._id.toString() }
    });
    await notifyRoles({
      req,
      roles: ['COMPLAINT_OFFICER', 'SUPER_ADMIN'],
      type: 'complaint-updated',
      title: 'Requested evidence received',
      body: `${complaint.complaintId} · ${savedFiles.length} new file(s)`,
      complaint: complaint._id,
      eventKey: `complaint:${complaint._id}:evidence:${pendingRequest._id}`
    });
    res.status(201).json({ complaint: safeComplaint(complaint) });
  } catch (error) {
    if (!evidenceAttached) await discardEvidenceFiles(savedFiles);
    if (error.message.includes('caption')) return res.status(400).json({ message: error.message });
    if (error.name === 'ValidationError') return res.status(400).json({ message: error.message });
    console.error('Unable to add requested evidence:', error);
    res.status(500).json({ message: 'Unable to add requested evidence.' });
  }
});

router.post('/:identifier/messages', requireRoles('CITIZEN'), async (req, res) => {
  const { body } = req.body || {};
  if (typeof body !== 'string' || body.trim().length < 1 || body.trim().length > 2000) {
    return res.status(400).json({ message: 'Message must contain 1 to 2000 characters.' });
  }
  try {
    const complaint = await Complaint.findOne({
      ...complaintLookup(req.params.identifier),
      user: req.user.id
    });
    if (!complaint) return res.status(404).json({ message: 'Complaint not found.' });
    complaint.messages.push({ author: req.user.id, role: req.user.role, body: body.trim() });
    await complaint.save();
    await recordComplaintEvent({
      complaint,
      actor: req.user.id,
      actorRole: req.user.role,
      action: 'complaint.citizen-message-sent',
      reason: body.trim()
    });
    const recipients = await User.find({
      $or: [
        { _id: complaint.assignedOfficer },
        { role: { $in: ['COMPLAINT_OFFICER', 'officer'] }, department: complaint.assignedDepartment }
      ],
      isActive: { $ne: false }
    }).select('_id role');
    await notifyUsers({
      req,
      recipients,
      type: 'message',
      title: 'Citizen sent a message',
      body: `${complaint.complaintId}: ${body.trim().slice(0, 440)}`,
      complaint: complaint._id,
      eventKey: `complaint:${complaint._id}:citizen-message:${complaint.updatedAt.getTime()}`
    });
    res.status(201).json({ complaint: safeComplaint(complaint) });
  } catch (error) {
    if (error.name === 'ValidationError') return res.status(400).json({ message: error.message });
    console.error('Unable to send complaint message:', error);
    res.status(500).json({ message: 'Unable to send complaint message.' });
  }
});

router.get('/:identifier', async (req, res) => {
  try {
    const complaint = await findComplaint(req.params.identifier, req.user);
    if (!complaint) return res.status(404).json({ message: 'Complaint not found.' });
    const value = safeComplaint(complaint, { includePrivate: req.user.role !== 'CITIZEN' });
    value.evidence = value.evidence.map(evidenceFileDto);
    res.json({ complaint: value });
  } catch (error) {
    console.error('Unable to load complaint:', error);
    res.status(500).json({ message: 'Unable to load complaint.' });
  }
});

router.patch('/:identifier/status', requireRoles('SUPER_ADMIN'), async (req, res) => {
  const { status, note = '' } = req.body || {};
  if (typeof status !== 'string' || !COMPLAINT_STATUSES.includes(status)) {
    return res.status(400).json({ message: 'Choose a valid complaint status.' });
  }
  if (typeof note !== 'string' || note.trim().length > 500) {
    return res.status(400).json({ message: 'Status notes cannot exceed 500 characters.' });
  }
  if (status === 'REJECTED' && note.trim().length < 3) {
    return res.status(400).json({ message: 'A rejection reason is required.' });
  }

  try {
    const complaint = await Complaint.findOne(complaintLookup(req.params.identifier));
    if (!complaint) return res.status(404).json({ message: 'Complaint not found.' });
    if (!canTransitionComplaint(complaint.status, status)) {
      return res.status(409).json({
        message: `Cannot move a complaint from ${complaint.status} to ${status}.`,
        allowedStatuses: allowedComplaintTransitions(complaint.status)
      });
    }
    const previousStatus = appendStatusHistory(
      complaint,
      status,
      note.trim() || `Status updated to ${status}.`,
      req.user
    );
    await complaint.save();
    await recordComplaintEvent({
      complaint,
      actor: req.user.id,
      actorRole: req.user.role,
      action: `complaint.admin-status.${status.toLowerCase().replaceAll('_', '-')}`,
      status,
      previousStatus,
      reason: note.trim()
    });
    await notifyUser({
      req,
      userId: complaint.user,
      type: 'complaint-updated',
      title: `Complaint ${status.replaceAll('_', ' ').toLowerCase()}`,
      body: `${complaint.complaintId}: ${note.trim() || `Status updated to ${status}.`}`,
      complaint: complaint._id,
      eventKey: `complaint:${complaint._id}:admin-status:${complaint.updatedAt.getTime()}`
    });
    res.json({ complaint: safeComplaint(complaint, { includePrivate: true }) });
  } catch (error) {
    if (error.name === 'ValidationError') return res.status(400).json({ message: error.message });
    console.error('Unable to update complaint status:', error);
    res.status(500).json({ message: 'Unable to update complaint status.' });
  }
});

router.patch('/:identifier/feedback', requireRoles('CITIZEN'), async (req, res) => {
  const { rating, comment = '', decision } = req.body || {};
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return res.status(400).json({ message: 'Choose a feedback rating from 1 to 5.' });
  }
  if (typeof comment !== 'string' || comment.trim().length > 1000) {
    return res.status(400).json({ message: 'Feedback cannot exceed 1000 characters.' });
  }
  if (decision !== 'close' && decision !== 'reopen') {
    return res.status(400).json({ message: 'Choose whether to close or reopen the complaint.' });
  }

  try {
    const complaint = await Complaint.findOne({
      ...complaintLookup(req.params.identifier),
      user: req.user.id
    });
    if (!complaint) return res.status(404).json({ message: 'Complaint not found.' });
    if (normalizeComplaintStatus(complaint.status) !== 'RESOLVED') {
      return res.status(409).json({ message: 'Feedback is available after the complaint is resolved.' });
    }
    const nextStatus = decision === 'reopen' ? 'PENDING_REVIEW' : 'CLOSED';
    if (!canTransitionComplaint(complaint.status, nextStatus)) {
      return res.status(409).json({ message: 'This complaint cannot be changed from its current status.' });
    }
    complaint.feedback.push({
      rating,
      comment: comment.trim(),
      decision,
      submittedAt: new Date()
    });
    const previousStatus = appendStatusHistory(
      complaint,
      nextStatus,
      decision === 'reopen'
        ? 'Citizen requested that the complaint be reopened.'
        : 'Citizen confirmed the resolution and closed the complaint.',
      req.user
    );
    await complaint.save();
    await recordComplaintEvent({
      complaint,
      actor: req.user.id,
      actorRole: req.user.role,
      action: `complaint.feedback.${decision}`,
      status: nextStatus,
      previousStatus,
      reason: comment.trim(),
      details: { rating }
    });
    await notifyRoles({
      req,
      roles: ['COMPLAINT_OFFICER', 'SUPER_ADMIN'],
      type: 'complaint-updated',
      title: decision === 'reopen' ? 'Complaint reopened by citizen' : 'Citizen confirmed resolution',
      body: `${complaint.complaintId} · Rating ${rating}/5`,
      complaint: complaint._id,
      eventKey: `complaint:${complaint._id}:feedback:${complaint.updatedAt.getTime()}`
    });
    res.json({ complaint: safeComplaint(complaint) });
  } catch (error) {
    if (error.name === 'ValidationError') return res.status(400).json({ message: error.message });
    console.error('Unable to save complaint feedback:', error);
    res.status(500).json({ message: 'Unable to save complaint feedback.' });
  }
});

export default router;
