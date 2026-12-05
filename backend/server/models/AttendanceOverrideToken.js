import mongoose from 'mongoose';

const attendanceOverrideTokenSchema = new mongoose.Schema(
  {
    tokenHash: {
      type: String,
      required: true,
      unique: true,
    },
    teacherUsername: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
    },
    classKey: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },
    attendanceDate: {
      type: String,
      required: true,
    },
    issuedBy: {
      type: String,
      required: true,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    usedAt: {
      type: Date,
      default: null,
    },
    usedBy: {
      type: String,
      default: '',
    },
    revokedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

attendanceOverrideTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
attendanceOverrideTokenSchema.index({
  teacherUsername: 1,
  classKey: 1,
  attendanceDate: 1,
  usedAt: 1,
});

const AttendanceOverrideToken =
  mongoose.models.AttendanceOverrideToken ||
  mongoose.model('AttendanceOverrideToken', attendanceOverrideTokenSchema);

export default AttendanceOverrideToken;
