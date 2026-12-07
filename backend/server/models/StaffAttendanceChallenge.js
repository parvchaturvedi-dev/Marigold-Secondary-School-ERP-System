import mongoose from 'mongoose';

const staffAttendanceChallengeSchema = new mongoose.Schema(
  {
    tokenHash: {
      type: String,
      required: true,
      unique: true,
    },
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
    action: {
      type: String,
      enum: ['clock-in', 'clock-out', 'face-registration'],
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
    failedAttempts: {
      type: Number,
      default: 0,
    },
  },
  { timestamps: true }
);

staffAttendanceChallengeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const StaffAttendanceChallenge =
  mongoose.models.StaffAttendanceChallenge ||
  mongoose.model('StaffAttendanceChallenge', staffAttendanceChallengeSchema);

export default StaffAttendanceChallenge;
