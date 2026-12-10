
import mongoose from 'mongoose';

const userSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    trim: true,
    minlength: 2,
    maxlength: 80
  },

  email: {
    type: String,
    required: true,
    unique: true,
    lowercase: true,
    trim: true
  },

  phone: {
    type: String,
    trim: true,
    default: '',
    maxlength: 20
  },

  address: {
    type: String,
    trim: true,
    default: '',
    maxlength: 240
  },

  password: {
    type: String,
    required: true,
    select: false
  },

  role: {
    type: String,
    enum: ['CITIZEN', 'COMPLAINT_OFFICER', 'SUPER_ADMIN', 'citizen', 'officer', 'admin'],
    default: 'CITIZEN',
    required: true
  },
  officerId: {
    type: String,
    trim: true,
    uppercase: true,
    maxlength: 32,
    unique: true,
    sparse: true
  },
  setupKey: {
    type: String,
    select: false,
    unique: true,
    sparse: true
  },
  department: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Department',
    default: null,
    index: true
  },
  isActive: {
    type: Boolean,
    default: true,
    index: true
  },
  forcePasswordChange: {
    type: Boolean,
    default: false
  },
  lastLoginAt: {
    type: Date,
    default: null
  }
}, {
  timestamps: true
});

export default mongoose.model('User', userSchema);
