import mongoose from 'mongoose';

const staffFaceTemplateSchema = new mongoose.Schema(
  {
    entityType: {
      type: String,
      enum: ['teacher', 'clerk', 'employee'],
      required: true,
    },
    entityId: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
    },
    displayName: {
      type: String,
      trim: true,
      default: '',
    },
    ciphertext: {
      type: Buffer,
      required: true,
    },
    iv: {
      type: Buffer,
      required: true,
    },
    authTag: {
      type: Buffer,
      required: true,
    },
    consentAt: {
      type: Date,
      required: true,
    },
    consentVersion: {
      type: String,
      required: true,
    },
    enrolledBy: {
      type: String,
      default: '',
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true }
);

staffFaceTemplateSchema.index({ entityType: 1, entityId: 1 }, { unique: true });

const StaffFaceTemplate =
  mongoose.models.StaffFaceTemplate ||
  mongoose.model('StaffFaceTemplate', staffFaceTemplateSchema);

export default StaffFaceTemplate;
