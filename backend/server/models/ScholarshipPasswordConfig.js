import mongoose from 'mongoose';

const scholarshipPasswordConfigSchema = new mongoose.Schema(
  {
    _id: { type: String, default: 'student-reset-password' },
    passwordHash: { type: String, required: true, select: false },
    updatedBy: { type: String, required: true },
  },
  { timestamps: true, collection: 'scholarshippasswordconfigs' }
);

const ScholarshipPasswordConfig =
  mongoose.models.ScholarshipPasswordConfig ||
  mongoose.model('ScholarshipPasswordConfig', scholarshipPasswordConfigSchema);

export default ScholarshipPasswordConfig;
