import mongoose from 'mongoose';

const questionSchema = new mongoose.Schema(
  {
    prompt: { type: String, required: true, trim: true, maxlength: 3000 },
    options: {
      type: [{ type: String, trim: true, maxlength: 500 }],
      validate: (options) => Array.isArray(options) && options.length >= 2,
    },
    correctOptionIndex: { type: Number, required: true, min: 0 },
    marks: { type: Number, required: true, min: 0.01, max: 100 },
  },
  { _id: true }
);

const sectionSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    durationMinutes: { type: Number, min: 1, max: 600, default: null },
    questions: { type: [questionSchema], default: [] },
  },
  { _id: true }
);

const classPaperSchema = new mongoose.Schema(
  {
    className: { type: String, required: true, trim: true, maxlength: 40 },
    sections: { type: [sectionSchema], default: [] },
  },
  { _id: false }
);

const classScheduleSchema = new mongoose.Schema(
  {
    className: { type: String, required: true, trim: true },
    startsAt: { type: Date, required: true },
    endsAt: { type: Date, required: true },
    enrollmentEndsAt: { type: Date, default: null },
    resultReleaseAt: { type: Date, default: null },
    resultsReleased: { type: Boolean, default: false },
  },
  { _id: false }
);

const scholarshipExamSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, minlength: 3, maxlength: 120 },
    academicSession: { type: String, required: true, trim: true, maxlength: 32 },
    status: { type: String, enum: ['draft', 'published', 'closed'], default: 'draft' },
    instructions: { type: String, trim: true, maxlength: 10000, default: '' },
    classSchedules: { type: [classScheduleSchema], default: [] },
    durationMode: { type: String, enum: ['whole_exam', 'per_section'], default: 'whole_exam' },
    durationMinutes: { type: Number, min: 1, max: 600, default: 60 },
    sectionSwitchingEnabled: { type: Boolean, default: true },
    classPapers: { type: [classPaperSchema], default: [] },
    sections: { type: [sectionSchema], default: [] },
    createdByUsername: { type: String, required: true, trim: true },
    updatedByUsername: { type: String, required: true, trim: true },
  },
  { timestamps: true }
);

scholarshipExamSchema.index({ status: 1, 'classSchedules.className': 1 });

const ScholarshipExam =
  mongoose.models.ScholarshipExam ||
  mongoose.model('ScholarshipExam', scholarshipExamSchema);

export default ScholarshipExam;
