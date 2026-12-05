import mongoose from 'mongoose';

const scholarshipExamClassSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 40 },
    createdByUsername: { type: String, required: true, trim: true },
  },
  { timestamps: true }
);

scholarshipExamClassSchema.index({ name: 1 }, { unique: true });

const ScholarshipExamClass =
  mongoose.models.ScholarshipExamClass ||
  mongoose.model('ScholarshipExamClass', scholarshipExamClassSchema);

export default ScholarshipExamClass;
