import mongoose from 'mongoose';

const examPortalProgramSchema = new mongoose.Schema(
  {
    code: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      minlength: 3,
      maxlength: 20,
      match: /^[A-Z0-9][A-Z0-9-]+$/,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      minlength: 3,
      maxlength: 120,
    },
    category: {
      type: String,
      required: true,
      enum: ['school_exam', 'scholarship', 'city_competition'],
    },
    status: {
      type: String,
      required: true,
      enum: ['draft', 'upcoming', 'registration_open', 'in_progress', 'completed'],
      default: 'draft',
    },
    academicSession: {
      type: String,
      required: true,
      trim: true,
      maxlength: 32,
    },
    startDate: {
      type: String,
      required: true,
      trim: true,
    },
    endDate: {
      type: String,
      required: true,
      trim: true,
    },
    registrationDeadline: {
      type: String,
      trim: true,
      default: '',
    },
    venue: {
      type: String,
      required: true,
      trim: true,
      maxlength: 160,
    },
    eligibleClasses: {
      type: [String],
      required: true,
      validate: {
        validator: (classes) => Array.isArray(classes) && classes.length > 0,
        message: 'Select at least one eligible class.',
      },
    },
    capacity: {
      type: Number,
      required: true,
      min: 0,
      validate: Number.isInteger,
    },
    fee: {
      type: Number,
      required: true,
      min: 0,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 2000,
      default: '',
    },
    coordinator: {
      type: String,
      trim: true,
      maxlength: 100,
      default: '',
    },
    createdByUsername: {
      type: String,
      required: true,
      trim: true,
    },
    updatedByUsername: {
      type: String,
      required: true,
      trim: true,
    },
  },
  { timestamps: true }
);

examPortalProgramSchema.index({ code: 1 }, { unique: true });
examPortalProgramSchema.index({ status: 1, startDate: 1 });
examPortalProgramSchema.index({ category: 1, startDate: 1 });

const ExamPortalProgram =
  mongoose.models.ExamPortalProgram ||
  mongoose.model('ExamPortalProgram', examPortalProgramSchema);

export default ExamPortalProgram;
