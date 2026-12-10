import mongoose from 'mongoose';

const systemEventSchema = new mongoose.Schema({
  category: {
    type: String,
    enum: ['request', 'notification', 'system'],
    required: true,
    index: true
  },
  event: {
    type: String,
    required: true,
    maxlength: 120
  },
  method: {
    type: String,
    default: '',
    maxlength: 12
  },
  path: {
    type: String,
    default: '',
    maxlength: 240
  },
  statusCode: {
    type: Number,
    default: null
  },
  errorType: {
    type: String,
    default: '',
    maxlength: 80
  },
  severity: {
    type: String,
    enum: ['warning', 'error'],
    default: 'error'
  }
}, { timestamps: true });

systemEventSchema.index({ createdAt: -1 }, { expireAfterSeconds: 7776000 });

export default mongoose.model('SystemEvent', systemEventSchema);
