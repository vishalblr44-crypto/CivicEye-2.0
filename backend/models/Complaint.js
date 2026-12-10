import mongoose from 'mongoose';
import { randomBytes } from 'node:crypto';
import {
  COMPLAINT_CATEGORIES,
  COMPLAINT_STATUS_VALUES,
  LEGACY_COMPLAINT_CATEGORIES,
  COMPLAINT_PRIORITIES
} from '../complaintRules.js';

const historySchema = new mongoose.Schema({
  status: {
    type: String,
    enum: COMPLAINT_STATUS_VALUES,
    required: true
  },
  previousStatus: {
    type: String,
    enum: [...COMPLAINT_STATUS_VALUES, null],
    default: null
  },
  note: {
    type: String,
    trim: true,
    maxlength: 500,
    default: ''
  },
  actor: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  actorRole: {
    type: String,
    enum: [
      'CITIZEN', 'COMPLAINT_OFFICER', 'SUPER_ADMIN', 'SYSTEM',
      'citizen', 'officer', 'admin', 'system'
    ],
    required: true
  },
  changedAt: {
    type: Date,
    default: Date.now
  }
}, { _id: false });

const evidenceSchema = new mongoose.Schema({
  storageKey: {
    type: String,
    required: true,
    match: /^[a-f0-9-]{36}$/
  },
  fileName: {
    type: String,
    required: true,
    maxlength: 180
  },
  mimeType: {
    type: String,
    enum: ['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm'],
    required: true
  },
  size: {
    type: Number,
    min: 1,
    max: 25 * 1024 * 1024,
    required: true
  },
  caption: {
    type: String,
    trim: true,
    maxlength: 240,
    default: ''
  },
  kind: {
    type: String,
    enum: ['image', 'video'],
    required: true
  },
  uploadedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  requestId: {
    type: mongoose.Schema.Types.ObjectId,
    default: null
  },
  uploadedAt: {
    type: Date,
    default: Date.now
  }
}, { timestamps: false });

const evidenceRequestSchema = new mongoose.Schema({
  reason: {
    type: String,
    trim: true,
    required: true,
    maxlength: 500
  },
  requestedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  requestedAt: {
    type: Date,
    default: Date.now
  },
  status: {
    type: String,
    enum: ['pending', 'completed'],
    default: 'pending'
  },
  completedAt: {
    type: Date,
    default: null
  }
}, { timestamps: false });

const noteSchema = new mongoose.Schema({
  author: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  role: {
    type: String,
    enum: ['COMPLAINT_OFFICER', 'SUPER_ADMIN'],
    required: true
  },
  body: {
    type: String,
    trim: true,
    required: true,
    maxlength: 2000
  },
  internal: {
    type: Boolean,
    default: true
  },
  createdAt: {
    type: Date,
    default: Date.now
  }
}, { timestamps: false });

const messageSchema = new mongoose.Schema({
  author: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  role: {
    type: String,
    enum: ['CITIZEN', 'COMPLAINT_OFFICER', 'SUPER_ADMIN'],
    required: true
  },
  body: {
    type: String,
    trim: true,
    required: true,
    maxlength: 2000
  },
  createdAt: {
    type: Date,
    default: Date.now
  }
}, { timestamps: false });

const coordinatesSchema = new mongoose.Schema({
  latitude: {
    type: Number,
    min: -90,
    max: 90,
    required: true
  },
  longitude: {
    type: Number,
    min: -180,
    max: 180,
    required: true
  }
}, { _id: false });

const feedbackSchema = new mongoose.Schema({
  rating: {
    type: Number,
    min: 1,
    max: 5,
    required: true
  },
  comment: {
    type: String,
    trim: true,
    maxlength: 1000,
    default: ''
  },
  decision: {
    type: String,
    enum: ['close', 'reopen'],
    required: true
  },
  submittedAt: {
    type: Date,
    default: Date.now
  }
}, { _id: false });

const complaintSchema = new mongoose.Schema({
  complaintId: {
    type: String,
    unique: true,
    sparse: true,
    trim: true
  },
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  title: {
    type: String,
    required: true,
    trim: true,
    minlength: 3,
    maxlength: 120
  },
  category: {
    type: String,
    required: true,
    enum: [...COMPLAINT_CATEGORIES, ...LEGACY_COMPLAINT_CATEGORIES]
  },
  subCategory: {
    type: String,
    trim: true,
    maxlength: 80,
    default: ''
  },
  location: {
    type: String,
    required: true,
    trim: true,
    minlength: 3,
    maxlength: 240
  },
  landmark: {
    type: String,
    trim: true,
    maxlength: 240,
    default: ''
  },
  description: {
    type: String,
    trim: true,
    maxlength: 2000,
    default: ''
  },
  coordinates: {
    type: coordinatesSchema,
    default: null
  },
  priority: {
    type: String,
    enum: COMPLAINT_PRIORITIES,
    default: 'Normal'
  },
  status: {
    type: String,
    enum: COMPLAINT_STATUS_VALUES,
    default: 'SUBMITTED'
  },
  assignedDepartment: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Department',
    default: null,
    index: true
  },
  assignedOfficer: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null,
    index: true
  },
  reviewedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  reviewReason: {
    type: String,
    trim: true,
    maxlength: 500,
    default: ''
  },
  dueAt: {
    type: Date,
    default: null
  },
  evidence: {
    type: [evidenceSchema],
    default: []
  },
  evidenceRequests: {
    type: [evidenceRequestSchema],
    default: []
  },
  internalNotes: {
    type: [noteSchema],
    default: []
  },
  messages: {
    type: [messageSchema],
    default: []
  },
  history: {
    type: [historySchema],
    default: []
  },
  feedback: {
    type: [feedbackSchema],
    default: []
  }
}, { timestamps: true });

complaintSchema.pre('validate', function addPublicIdAndInitialHistory() {
  if (!this.complaintId) {
    this.complaintId = `CE-${Date.now().toString(36).toUpperCase()}-${randomBytes(4).toString('hex').toUpperCase()}`;
  }

  if (this.history.length === 0) {
    this.history.push({
      status: this.status,
      previousStatus: null,
      note: this.isNew ? 'Complaint submitted.' : 'Status recorded from existing complaint.',
      actor: this.isNew ? this.user : null,
      actorRole: this.isNew ? 'CITIZEN' : 'SYSTEM',
      changedAt: this.createdAt || new Date()
    });
  }
});

complaintSchema.index({ user: 1, createdAt: -1 });
complaintSchema.index({ status: 1, createdAt: -1 });
complaintSchema.index({ assignedDepartment: 1, status: 1, dueAt: 1 });
complaintSchema.index({ assignedOfficer: 1, status: 1, dueAt: 1 });

export default mongoose.model('Complaint', complaintSchema);
