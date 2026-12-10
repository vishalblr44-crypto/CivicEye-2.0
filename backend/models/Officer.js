import mongoose from 'mongoose';

const officerSchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    unique: true
  },
  department: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Department',
    required: true,
    index: true
  },
  title: {
    type: String,
    trim: true,
    maxlength: 80,
    default: 'Complaint Officer'
  }
}, { timestamps: true });

export default mongoose.model('Officer', officerSchema);
