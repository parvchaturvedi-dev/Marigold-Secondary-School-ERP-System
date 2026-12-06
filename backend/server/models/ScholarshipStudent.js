import mongoose from 'mongoose';

const scholarshipStudentSchema = new mongoose.Schema(
  {
    familyId: { type: String, required: true, index: true },
    enrollmentNumber: { type: String, required: true, trim: true, uppercase: true },
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 120 },
    className: { type: String, required: true, trim: true, maxlength: 40 },
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
    mobile: { type: String, required: true, trim: true, maxlength: 20 },
    guardianName: { type: String, trim: true, maxlength: 120, default: '' },
    passwordHash: { type: String, required: true, select: false },
    passwordVersion: { type: Number, default: 0, min: 0 },
    passwordResetBy: { type: String, default: '' },
    passwordResetAt: { type: Date, default: null },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

scholarshipStudentSchema.index({ enrollmentNumber: 1 }, { unique: true });
scholarshipStudentSchema.index({ familyId: 1, isActive: 1 });
scholarshipStudentSchema.index({ email: 1 });
scholarshipStudentSchema.index({ mobile: 1 });

const ScholarshipStudent =
  mongoose.models.ScholarshipStudent ||
  mongoose.model('ScholarshipStudent', scholarshipStudentSchema);

export default ScholarshipStudent;
