import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import AuditLog from '../models/AuditLog.js';
import Complaint from '../models/Complaint.js';
import Department from '../models/Department.js';
import Officer from '../models/Officer.js';
import SystemEvent from '../models/SystemEvent.js';
import User from '../models/User.js';
import { requireAuth, requireRoles } from '../middleware/auth.js';
import { USER_ROLES, normalizeRole } from '../roleRules.js';
import {
  allowedComplaintTransitions,
  canTransitionComplaint,
  COMPLAINT_CATEGORIES,
  COMPLAINT_PRIORITIES,
  COMPLAINT_STATUSES,
  complaintStatusVariants,
  normalizeComplaintStatus
} from '../complaintRules.js';
import { appendStatusHistory, complaintLookup, escapeRegex } from '../services/complaintAccess.js';
import { recordComplaintEvent } from '../services/complaintEvents.js';
import { notifyUser } from '../services/notifications.js';

const router = Router();
router.use(requireAuth, requireRoles('SUPER_ADMIN'));

function safeComplaint(complaint) {
  const value = complaint.toObject ? complaint.toObject() : { ...complaint };
  value.evidence = (value.evidence || []).map(({ storageKey, ...file }) => file);
  return value;
}

async function writeAudit(req, action, resourceType, resourceId, details = {}) {
  await AuditLog.create({
    actor: req.user.id,
    actorRole: req.user.role,
    action,
    resourceType,
    resourceId: resourceId || '',
    details
  });
}

function pageOptions(query) {
  const page = Math.max(Number.parseInt(query.page, 10) || 1, 1);
  const limit = Math.min(Math.max(Number.parseInt(query.limit, 10) || 30, 1), 100);
  return { page, limit, skip: (page - 1) * limit };
}

router.get('/overview', async (_req, res) => {
  try {
    const [
      citizens,
      officers,
      departments,
      totalComplaints,
      pendingComplaints,
      activeInvestigations,
      resolvedComplaints,
      overdueComplaints,
      departmentStats,
      recentActivity
    ] = await Promise.all([
      User.countDocuments({ role: { $in: ['CITIZEN', 'citizen'] } }),
      User.countDocuments({ role: { $in: ['COMPLAINT_OFFICER', 'officer'] } }),
      Department.countDocuments({ isActive: true }),
      Complaint.countDocuments(),
      Complaint.countDocuments({ status: { $in: complaintStatusVariants(['PENDING_REVIEW', 'SUBMITTED', 'MORE_INFORMATION_REQUIRED']) } }),
      Complaint.countDocuments({ status: { $in: complaintStatusVariants(['ACCEPTED', 'ASSIGNED', 'IN_PROGRESS']) } }),
      Complaint.countDocuments({ status: { $in: complaintStatusVariants(['RESOLVED', 'CLOSED']) } }),
      Complaint.countDocuments({
        dueAt: { $lt: new Date() },
        status: { $nin: complaintStatusVariants(['RESOLVED', 'CLOSED', 'REJECTED']) }
      }),
      Complaint.aggregate([
        { $match: { assignedDepartment: { $ne: null } } },
        {
          $group: {
            _id: '$assignedDepartment',
            total: { $sum: 1 },
            pending: {
              $sum: { $cond: [{ $in: ['$status', complaintStatusVariants(['PENDING_REVIEW', 'SUBMITTED', 'MORE_INFORMATION_REQUIRED'])] }, 1, 0] }
            },
            active: {
              $sum: { $cond: [{ $in: ['$status', complaintStatusVariants(['ACCEPTED', 'ASSIGNED', 'IN_PROGRESS'])] }, 1, 0] }
            },
            resolved: {
              $sum: { $cond: [{ $in: ['$status', complaintStatusVariants(['RESOLVED', 'CLOSED'])] }, 1, 0] }
            }
          }
        },
        {
          $lookup: {
            from: Department.collection.name,
            localField: '_id',
            foreignField: '_id',
            as: 'department'
          }
        },
        { $unwind: '$department' },
        { $project: { _id: 0, name: '$department.name', code: '$department.code', total: 1, pending: 1, active: 1, resolved: 1 } },
        { $sort: { name: 1 } }
      ]),
      AuditLog.find().populate('actor', 'name role').sort({ createdAt: -1 }).limit(8)
    ]);
    res.json({
      citizens,
      officers,
      departments,
      totalComplaints,
      pendingComplaints,
      activeInvestigations,
      resolvedComplaints,
      overdueComplaints,
      departmentStats,
      recentActivity
    });
  } catch (error) {
    console.error('Unable to load platform overview:', error);
    res.status(500).json({ message: 'Unable to load platform overview.' });
  }
});

router.get('/departments', async (_req, res) => {
  try {
    const [departments, officers] = await Promise.all([
      Department.find().sort({ name: 1 }).lean(),
      User.find({
        role: { $in: ['COMPLAINT_OFFICER', 'officer'] },
        department: { $ne: null }
      })
        .select('name email officerId department isActive lastLoginAt')
        .sort({ name: 1 })
        .lean()
    ]);
    const officersByDepartment = new Map();
    for (const officer of officers) {
      const departmentId = officer.department.toString();
      const assigned = officersByDepartment.get(departmentId) || [];
      assigned.push(officer);
      officersByDepartment.set(departmentId, assigned);
    }
    const departmentsWithOfficers = departments.map(department => ({
      ...department,
      officers: officersByDepartment.get(department._id.toString()) || []
    }));
    res.json({ departments: departmentsWithOfficers });
  } catch (error) {
    console.error('Unable to load departments:', error);
    res.status(500).json({ message: 'Unable to load departments.' });
  }
});

router.post('/departments', async (req, res) => {
  const { name, code, description = '' } = req.body || {};
  if (typeof name !== 'string' || name.trim().length < 2 || name.trim().length > 100) {
    return res.status(400).json({ message: 'Department name must contain 2 to 100 characters.' });
  }
  if (typeof code !== 'string' || !/^[a-z0-9-]{2,16}$/i.test(code.trim())) {
    return res.status(400).json({ message: 'Department code must contain 2 to 16 letters, numbers, or hyphens.' });
  }
  if (typeof description !== 'string' || description.length > 500) {
    return res.status(400).json({ message: 'Department description cannot exceed 500 characters.' });
  }
  try {
    const department = await Department.create({
      name: name.trim(),
      code: code.trim().toUpperCase(),
      description: description.trim()
    });
    await writeAudit(req, 'department.created', 'Department', department._id, {
      code: department.code
    });
    res.status(201).json({ department });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ message: 'A department with that name or code already exists.' });
    console.error('Unable to create department:', error);
    res.status(500).json({ message: 'Unable to create department.' });
  }
});

router.patch('/departments/:departmentId', async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.departmentId)) {
    return res.status(400).json({ message: 'Department ID is invalid.' });
  }
  const allowedFields = ['name', 'code', 'description', 'isActive'];
  const updates = {};
  for (const field of allowedFields) {
    if (req.body?.[field] === undefined) continue;
    if (field === 'isActive') {
      if (typeof req.body[field] !== 'boolean') return res.status(400).json({ message: 'Department active state must be true or false.' });
      updates[field] = req.body[field];
      continue;
    }
    if (typeof req.body[field] !== 'string') return res.status(400).json({ message: `Department ${field} must be text.` });
    const value = req.body[field].trim();
    if (field === 'name' && (value.length < 2 || value.length > 100)) return res.status(400).json({ message: 'Department name must contain 2 to 100 characters.' });
    if (field === 'code' && !/^[a-z0-9-]{2,16}$/i.test(value)) return res.status(400).json({ message: 'Department code must contain 2 to 16 letters, numbers, or hyphens.' });
    if (field === 'description' && value.length > 500) return res.status(400).json({ message: 'Department description cannot exceed 500 characters.' });
    updates[field] = field === 'code' ? value.toUpperCase() : value;
  }
  if (!Object.keys(updates).length) return res.status(400).json({ message: 'No department changes were provided.' });

  try {
    const department = await Department.findByIdAndUpdate(
      req.params.departmentId,
      { $set: updates },
      { new: true, runValidators: true }
    );
    if (!department) return res.status(404).json({ message: 'Department not found.' });
    await writeAudit(req, 'department.updated', 'Department', department._id, updates);
    res.json({ department });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ message: 'A department with that name or code already exists.' });
    console.error('Unable to update department:', error);
    res.status(500).json({ message: 'Unable to update department.' });
  }
});

router.get('/officers', async (_req, res) => {
  try {
    const officers = await Officer.find()
      .populate('user', 'name email role isActive officerId lastLoginAt')
      .populate('department', 'name code isActive')
      .sort({ createdAt: -1 });
    const userIds = officers.map(officer => officer.user?._id).filter(Boolean);
    const assignedComplaints = userIds.length
      ? await Complaint.find({ assignedOfficer: { $in: userIds } })
        .select('assignedOfficer status history createdAt')
        .lean()
      : [];
    const workByOfficer = new Map();
    for (const complaint of assignedComplaints) {
      const officerId = complaint.assignedOfficer.toString();
      const work = workByOfficer.get(officerId) || {
        assigned: 0,
        pending: 0,
        accepted: 0,
        rejected: 0,
        resolved: 0,
        responseHours: []
      };
      const status = normalizeComplaintStatus(complaint.status);
      work.assigned += 1;
      if (['PENDING_REVIEW', 'SUBMITTED', 'MORE_INFORMATION_REQUIRED'].includes(status)) work.pending += 1;
      if (status === 'ACCEPTED') work.accepted += 1;
      if (status === 'REJECTED') work.rejected += 1;
      if (['RESOLVED', 'CLOSED'].includes(status)) work.resolved += 1;
      const response = (complaint.history || []).find(entry => (
        entry.actor?.toString() === officerId
        && ['ACCEPTED', 'REJECTED', 'MORE_INFORMATION_REQUIRED', 'ASSIGNED', 'IN_PROGRESS', 'RESOLVED'].includes(normalizeComplaintStatus(entry.status))
      ));
      if (response?.changedAt) {
        const responseTime = new Date(response.changedAt).getTime() - new Date(complaint.createdAt).getTime();
        if (Number.isFinite(responseTime)) work.responseHours.push(Math.max(0, responseTime) / 3600000);
      }
      workByOfficer.set(officerId, work);
    }
    res.json({
      officers: officers.map(officer => {
        const work = officer.user
          ? workByOfficer.get(officer.user._id.toString()) || {
            assigned: 0, pending: 0, accepted: 0, rejected: 0, resolved: 0, responseHours: []
          }
          : { assigned: 0, pending: 0, accepted: 0, rejected: 0, resolved: 0, responseHours: [] };
        const { responseHours, ...counts } = work;
        const averageResponseHours = responseHours.length
          ? Math.round(responseHours.reduce((sum, hours) => sum + hours, 0) / responseHours.length * 10) / 10
          : null;
        return { ...officer.toObject(), performance: { ...counts, averageResponseHours } };
      })
    });
  } catch (error) {
    console.error('Unable to load officers:', error);
    res.status(500).json({ message: 'Unable to load officers.' });
  }
});

router.post('/officers', async (req, res) => {
  const { name, email, departmentId, title = 'Complaint Officer' } = req.body || {};
  if (typeof name !== 'string' || name.trim().length < 2 || name.trim().length > 80) {
    return res.status(400).json({ message: 'Officer name must contain 2 to 80 characters.' });
  }
  if (typeof email !== 'string' || !/^\S+@\S+\.\S+$/.test(email.trim())) {
    return res.status(400).json({ message: 'Enter a valid officer email address.' });
  }
  if (!mongoose.isValidObjectId(departmentId)) {
    return res.status(400).json({ message: 'Choose a valid department.' });
  }
  if (typeof title !== 'string' || title.trim().length > 80) {
    return res.status(400).json({ message: 'Officer title cannot exceed 80 characters.' });
  }
  const normalizedEmail = email.trim().toLowerCase();
  const temporaryPassword = randomBytes(18).toString('base64url');
  let user;
  try {
    const department = await Department.findOne({ _id: departmentId, isActive: true });
    if (!department) return res.status(404).json({ message: 'Active department not found.' });
    if (await User.exists({ email: normalizedEmail })) {
      return res.status(409).json({ message: 'An account with this email already exists.' });
    }
    user = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      password: await bcrypt.hash(temporaryPassword, 12),
      role: 'COMPLAINT_OFFICER',
      department: department._id,
      isActive: true
    });
    const officer = await Officer.create({
      user: user._id,
      department: department._id,
      title: title.trim() || 'Complaint Officer'
    });
    await writeAudit(req, 'officer.created', 'Officer', officer._id, {
      userId: user._id.toString(),
      departmentId: department._id.toString()
    });
    res.status(201).json({
      officer: {
        id: officer._id,
        user: { id: user._id, name: user.name, email: user.email, role: normalizeRole(user.role) },
        department: { id: department._id, name: department.name, code: department.code },
        title: officer.title
      },
      temporaryPassword
    });
  } catch (error) {
    if (user) {
      await Officer.deleteOne({ user: user._id });
      await User.deleteOne({ _id: user._id });
    }
    if (error.code === 11000) return res.status(409).json({ message: 'An officer or account with that email already exists.' });
    console.error('Unable to create officer account:', error);
    res.status(500).json({ message: 'Unable to create officer account.' });
  }
});

router.get('/users', async (req, res) => {
  try {
    const { page, limit, skip } = pageOptions(req.query);
    const query = {};
    if (req.query.role) {
      if (!USER_ROLES.includes(req.query.role)) return res.status(400).json({ message: 'Choose a valid user role.' });
      const aliases = {
        CITIZEN: ['CITIZEN', 'citizen'],
        COMPLAINT_OFFICER: ['COMPLAINT_OFFICER', 'officer'],
        SUPER_ADMIN: ['SUPER_ADMIN']
      };
      query.role = { $in: aliases[req.query.role] };
    }
    if (req.query.search) {
      if (typeof req.query.search !== 'string' || req.query.search.length > 120) {
        return res.status(400).json({ message: 'Search text cannot exceed 120 characters.' });
      }
      const pattern = new RegExp(escapeRegex(req.query.search.trim()), 'i');
      query.$or = [{ name: pattern }, { email: pattern }];
    }
    const [users, total] = await Promise.all([
      User.find(query).select('name email phone role department officerId isActive lastLoginAt createdAt')
        .populate('department', 'name code')
        .sort({ createdAt: -1 }).skip(skip).limit(limit),
      User.countDocuments(query)
    ]);
    res.json({
      users: users.map(user => ({ ...user.toObject(), role: normalizeRole(user.role) })),
      pagination: { page, limit, total }
    });
  } catch (error) {
    console.error('Unable to load user accounts:', error);
    res.status(500).json({ message: 'Unable to load user accounts.' });
  }
});

router.patch('/users/:userId/status', async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.userId)) return res.status(400).json({ message: 'User ID is invalid.' });
  if (typeof req.body?.isActive !== 'boolean') return res.status(400).json({ message: 'Account active state must be true or false.' });
  if (req.params.userId === req.user.id) return res.status(409).json({ message: 'You cannot deactivate your own account.' });

  try {
    const user = await User.findById(req.params.userId);
    if (!user) return res.status(404).json({ message: 'User not found.' });
    const role = normalizeRole(user.role);
    if (role === 'SUPER_ADMIN') return res.status(403).json({ message: 'The designated super-admin account cannot be managed here.' });
    user.isActive = req.body.isActive;
    await user.save();
    await writeAudit(req, req.body.isActive ? 'user.activated' : 'user.deactivated', 'User', user._id, { role });
    res.json({
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role,
        isActive: user.isActive
      }
    });
  } catch (error) {
    console.error('Unable to update user account:', error);
    res.status(500).json({ message: 'Unable to update user account.' });
  }
});

router.get('/complaints', async (req, res) => {
  try {
    const { page, limit, skip } = pageOptions(req.query);
    const query = {};
    for (const field of ['status', 'category', 'priority']) {
      if (!req.query[field]) continue;
      if (field === 'status') {
        const status = normalizeComplaintStatus(req.query.status);
        if (!status) return res.status(400).json({ message: 'Choose a valid complaint status.' });
        query.status = { $in: complaintStatusVariants([status]) };
      } else {
        const allowedValues = field === 'category' ? COMPLAINT_CATEGORIES : COMPLAINT_PRIORITIES;
        if (typeof req.query[field] !== 'string' || !allowedValues.includes(req.query[field])) {
          return res.status(400).json({ message: `Choose a valid complaint ${field}.` });
        }
        query[field] = req.query[field];
      }
    }
    if (req.query.search) {
      if (typeof req.query.search !== 'string' || req.query.search.length > 120) {
        return res.status(400).json({ message: 'Search text cannot exceed 120 characters.' });
      }
      const pattern = new RegExp(escapeRegex(req.query.search.trim()), 'i');
      const matchingUsers = await User.find({ $or: [{ name: pattern }, { email: pattern }] })
        .select('_id')
        .limit(100)
        .lean();
      query.$or = [
        { complaintId: pattern },
        { title: pattern },
        { location: pattern },
        ...(matchingUsers.length ? [{ user: { $in: matchingUsers.map(user => user._id) } }] : [])
      ];
    }
    const [complaints, total] = await Promise.all([
      Complaint.find(query)
        .populate('user', 'name email')
        .populate('assignedDepartment', 'name code')
        .populate('assignedOfficer', 'name email')
        .sort({ createdAt: -1 }).skip(skip).limit(limit),
      Complaint.countDocuments(query)
    ]);
    res.json({ complaints: complaints.map(safeComplaint), pagination: { page, limit, total } });
  } catch (error) {
    console.error('Unable to load platform complaints:', error);
    res.status(500).json({ message: 'Unable to load platform complaints.' });
  }
});

router.patch('/complaints/:identifier/status', async (req, res) => {
  const { status, reason } = req.body || {};
  if (!COMPLAINT_STATUSES.includes(status)) {
    return res.status(400).json({ message: 'Choose a valid complaint status.' });
  }
  if (typeof reason !== 'string' || reason.trim().length < 3 || reason.trim().length > 500) {
    return res.status(400).json({ message: 'Provide an action reason of 3 to 500 characters.' });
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
    if (status === 'MORE_INFORMATION_REQUIRED') {
      complaint.evidenceRequests.push({
        reason: reason.trim(),
        requestedBy: req.user.id
      });
    }
    const previousStatus = appendStatusHistory(complaint, status, reason.trim(), req.user);
    await complaint.save();
    await recordComplaintEvent({
      complaint,
      actor: req.user.id,
      actorRole: req.user.role,
      action: `admin.complaint-status.${status.toLowerCase().replaceAll('_', '-')}`,
      status,
      previousStatus,
      reason: reason.trim()
    });
    await notifyUser({
      req,
      userId: complaint.user,
      type: status === 'MORE_INFORMATION_REQUIRED' ? 'evidence-requested' : 'complaint-updated',
      title: `Complaint ${status.replaceAll('_', ' ').toLowerCase()}`,
      body: `${complaint.complaintId}: ${reason.trim()}`,
      complaint: complaint._id,
      eventKey: `complaint:${complaint._id}:admin-status:${complaint.updatedAt.getTime()}`
    });
    res.json({ complaint: safeComplaint(complaint) });
  } catch (error) {
    if (error.name === 'ValidationError') return res.status(400).json({ message: error.message });
    console.error('Unable to update complaint status as admin:', error);
    res.status(500).json({ message: 'Unable to update complaint status.' });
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
    const complaint = await Complaint.findOne(complaintLookup(req.params.identifier));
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
      if (!officer || officer.user?.isActive !== true || normalizeRole(officer.user.role) !== 'COMPLAINT_OFFICER') {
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
      action: 'admin.complaint-assigned',
      status: complaint.status,
      previousStatus,
      reason: `Assigned to ${department.name}.`,
      details: { departmentId: department._id.toString(), officerId: officer?.user?._id.toString() || null }
    });
    await notifyUser({
      req,
      userId: complaint.user,
      type: 'complaint-updated',
      title: 'Complaint assigned',
      body: `${complaint.complaintId} has been assigned to ${department.name}.`,
      complaint: complaint._id,
      eventKey: `complaint:${complaint._id}:admin-assigned:${complaint.updatedAt.getTime()}`
    });
    res.json({ complaint: safeComplaint(complaint) });
  } catch (error) {
    if (error.name === 'ValidationError') return res.status(400).json({ message: error.message });
    console.error('Unable to assign complaint as admin:', error);
    res.status(500).json({ message: 'Unable to assign complaint.' });
  }
});

router.get('/audit-logs', async (req, res) => {
  try {
    const { page, limit, skip } = pageOptions(req.query);
    const [logs, total] = await Promise.all([
      AuditLog.find().populate('actor', 'name email role')
        .sort({ createdAt: -1 }).skip(skip).limit(limit),
      AuditLog.countDocuments()
    ]);
    res.json({ logs, pagination: { page, limit, total } });
  } catch (error) {
    console.error('Unable to load audit logs:', error);
    res.status(500).json({ message: 'Unable to load audit logs.' });
  }
});

router.get('/system-health', async (_req, res) => {
  try {
    const events = await SystemEvent.find().sort({ createdAt: -1 }).limit(100).lean();
    res.json({
      api: { status: 'ok', uptimeSeconds: Math.floor(process.uptime()) },
      database: {
        status: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
        readyState: mongoose.connection.readyState
      },
      events
    });
  } catch (error) {
    console.error('Unable to load system health:', error);
    res.status(500).json({ message: 'Unable to load system health.' });
  }
});

router.get('/preview/citizen', async (_req, res) => {
  try {
    const [total, pending, resolved, recentComplaints] = await Promise.all([
      Complaint.countDocuments(),
      Complaint.countDocuments({ status: { $in: complaintStatusVariants(['PENDING_REVIEW', 'SUBMITTED', 'MORE_INFORMATION_REQUIRED']) } }),
      Complaint.countDocuments({ status: { $in: complaintStatusVariants(['RESOLVED', 'CLOSED']) } }),
      Complaint.find().sort({ createdAt: -1 }).limit(5).select('complaintId title category status createdAt')
    ]);
    res.json({ total, pending, resolved, recentComplaints });
  } catch (error) {
    console.error('Unable to load citizen preview:', error);
    res.status(500).json({ message: 'Unable to load citizen preview.' });
  }
});

router.get('/preview/officer', async (_req, res) => {
  try {
    const [pending, inProgress, overdue, queue] = await Promise.all([
      Complaint.countDocuments({ status: { $in: complaintStatusVariants(['PENDING_REVIEW', 'SUBMITTED']) } }),
      Complaint.countDocuments({ status: { $in: complaintStatusVariants(['ACCEPTED', 'ASSIGNED', 'IN_PROGRESS']) } }),
      Complaint.countDocuments({
        dueAt: { $lt: new Date() },
        status: { $nin: complaintStatusVariants(['RESOLVED', 'CLOSED', 'REJECTED']) }
      }),
      Complaint.find({ status: { $in: complaintStatusVariants(['PENDING_REVIEW', 'SUBMITTED']) } })
        .sort({ createdAt: 1 }).limit(10)
        .populate('user', 'name')
        .populate('assignedDepartment', 'name code')
    ]);
    res.json({ pending, inProgress, overdue, queue: queue.map(safeComplaint) });
  } catch (error) {
    console.error('Unable to load officer preview:', error);
    res.status(500).json({ message: 'Unable to load officer preview.' });
  }
});

export default router;
