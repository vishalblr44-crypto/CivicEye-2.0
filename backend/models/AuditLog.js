import mongoose from 'mongoose';

const auditLogSchema = new mongoose.Schema({
  actor: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null,
    index: true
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
    maxlength: 120
  },
  resourceType: {
    type: String,
    required: true,
    trim: true,
    maxlength: 80
  },
  resourceId: {
    type: String,
    default: ''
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
  }
}, { timestamps: true });

auditLogSchema.index({ resourceType: 1, resourceId: 1, createdAt: -1 });

export default mongoose.model('AuditLog', auditLogSchema);
