import mongoose from 'mongoose';

const examPortalRegistrationSchema = new mongoose.Schema(
  {
    programId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ExamPortalProgram',
      required: true,
      index: true,
    },
    admissionNumber: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      maxlength: 32,
    },
    studentName: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 120,
    },
    className: {
      type: String,
      required: true,
      trim: true,
      maxlength: 32,
    },
    guardianName: {
      type: String,
      trim: true,
      maxlength: 120,
      default: '',
    },
    contactPhone: {
      type: String,
      trim: true,
      maxlength: 20,
      default: '',
    },
    status: {
      type: String,
      enum: ['registered', 'confirmed', 'attended', 'withdrawn'],
      default: 'registered',
      required: true,
    },
    score: {
      type: Number,
      min: 0,
      max: 100,
      default: null,
    },
    result: {
      type: String,
      trim: true,
      maxlength: 80,
      default: '',
    },
    registeredByUsername: {
      type: String,
      required: true,
      trim: true,
    },
  },
  { timestamps: true }
);

examPortalRegistrationSchema.index(
  { programId: 1, admissionNumber: 1 },
  { unique: true }
);
examPortalRegistrationSchema.index({ programId: 1, status: 1 });

const ExamPortalRegistration =
  mongoose.models.ExamPortalRegistration ||
  mongoose.model('ExamPortalRegistration', examPortalRegistrationSchema);

export default ExamPortalRegistration;
