import mongoose from 'mongoose';

const answerSchema = new mongoose.Schema(
  {
    questionId: { type: mongoose.Schema.Types.ObjectId, required: true },
    selectedOptionIndex: { type: Number, min: 0, default: null },
    markedForReview: { type: Boolean, default: false },
  },
  { _id: false }
);

const sectionTimingSchema = new mongoose.Schema(
  {
    sectionId: { type: mongoose.Schema.Types.ObjectId, required: true },
    startedAt: { type: Date, required: true },
    endedAt: { type: Date, default: null },
    elapsedSeconds: { type: Number, min: 0, default: 0 },
  },
  { _id: false }
);

const scholarshipExamAttemptSchema = new mongoose.Schema(
  {
    examId: { type: mongoose.Schema.Types.ObjectId, ref: 'ScholarshipExam', required: true },
    studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'ScholarshipStudent', required: true },
    enrollmentNumber: { type: String, required: true, trim: true, uppercase: true },
    className: { type: String, required: true, trim: true },
    status: { type: String, enum: ['in_progress', 'submitted'], default: 'in_progress' },
    startedAt: { type: Date, required: true },
    deadlineAt: { type: Date, required: true },
    submittedAt: { type: Date, default: null },
    answers: { type: [answerSchema], default: [] },
    sectionTimings: { type: [sectionTimingSchema], default: [] },
    score: { type: Number, min: 0, default: null },
    totalMarks: { type: Number, min: 0, default: null },
  },
  { timestamps: true }
);

scholarshipExamAttemptSchema.index({ examId: 1, enrollmentNumber: 1 }, { unique: true });
scholarshipExamAttemptSchema.index({ enrollmentNumber: 1, status: 1 });

const ScholarshipExamAttempt =
  mongoose.models.ScholarshipExamAttempt ||
  mongoose.model('ScholarshipExamAttempt', scholarshipExamAttemptSchema);

export default ScholarshipExamAttempt;
