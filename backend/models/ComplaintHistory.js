import mongoose from 'mongoose';
import { COMPLAINT_STATUS_VALUES } from '../complaintRules.js';

const complaintHistorySchema = new mongoose.Schema({
  complaint: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Complaint',
    required: true,
    index: true
  },
  actor: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  actorRole: {
    type: String,
    enum: ['CITIZEN', 'COMPLAINT_OFFICER', 'SUPER_ADMIN', 'SYSTEM'],
    required: true
  },
  action: {
    type: String,
    required: true,
    trim: true,
    maxlength: 100
  },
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
  reason: {
    type: String,
    trim: true,
    maxlength: 2000,
    default: ''
  },
  details: {
    type: mongoose.Schema.Types.Mixed,
    default: {}
  },
  occurredAt: {
    type: Date,
    default: Date.now
  }
}, { timestamps: true });

complaintHistorySchema.index({ complaint: 1, occurredAt: 1 });

export default mongoose.model('ComplaintHistory', complaintHistorySchema);
