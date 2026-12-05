import mongoose from 'mongoose';

const scholarshipExamEnrollmentSchema = new mongoose.Schema(
  {
    examId: { type: mongoose.Schema.Types.ObjectId, ref: 'ScholarshipExam', required: true },
    studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'ScholarshipStudent', required: true },
    enrollmentNumber: { type: String, required: true, trim: true, uppercase: true },
    className: { type: String, required: true, trim: true },
    enrolledAt: { type: Date, required: true, default: Date.now },
  },
  { timestamps: true }
);

scholarshipExamEnrollmentSchema.index({ examId: 1, enrollmentNumber: 1 }, { unique: true });
scholarshipExamEnrollmentSchema.index({ examId: 1, className: 1, enrolledAt: 1 });

const ScholarshipExamEnrollment =
  mongoose.models.ScholarshipExamEnrollment ||
  mongoose.model('ScholarshipExamEnrollment', scholarshipExamEnrollmentSchema);

export default ScholarshipExamEnrollment;
