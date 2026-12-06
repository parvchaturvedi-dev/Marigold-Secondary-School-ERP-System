import express from 'express';
import { randomInt } from 'node:crypto';
import mongoose from 'mongoose';
import rateLimit from 'express-rate-limit';
import ScholarshipExam from '../models/ScholarshipExam.js';
import ScholarshipExamAttempt from '../models/ScholarshipExamAttempt.js';
import ScholarshipExamEnrollment from '../models/ScholarshipExamEnrollment.js';
import ScholarshipExamClass from '../models/ScholarshipExamClass.js';
import ScholarshipStudent from '../models/ScholarshipStudent.js';
import ScholarshipPasswordConfig from '../models/ScholarshipPasswordConfig.js';
import { isMongoConnected } from '../db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import {
  createScholarshipStudentToken,
  verifyScholarshipStudentToken,
} from '../utils/authToken.js';
import { createPasswordHash, verifyPassword } from '../utils/identity.js';
import { indianMobileLookupValues, normalizeIndianMobile } from '../utils/indianMobile.js';
import { saveScholarshipStudentSession } from '../utils/scholarshipSession.js';
import {
  completedSectionElapsedSeconds,
  isScholarshipEnrollmentOpen,
  isScholarshipResultReleased,
  scoreScholarshipAttempt,
  sectionsForClass,
  shouldShowScholarshipExam,
  toStudentPaper,
} from '../utils/scholarshipExamLogic.js';
import {
  emitRealtimeEvent,
  emitRealtimeInvalidation,
  realtimeRoleRoom,
  realtimeScholarshipFamilyRoom,
} from '../realtime.js';

const router = express.Router();
const enrollmentPattern = /^MGPS-SCH-\d{2}-\d{6}$/;
const resetPasswordConfigId = 'student-reset-password';
const validPasswordHash = (value) =>
  typeof value === 'string' && /^[a-f\d]{32}:[a-f\d]{128}$/i.test(value);
const scholarshipStaffRooms = ['admin', 'clerk'].map(realtimeRoleRoom);
const signupLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many registration attempts. Please try again later.' },
});
const loginLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 8,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many login attempts. Wait a minute and try again.' },
});

const ensureMongo = (_request, response, next) => {
  if (!isMongoConnected()) {
    response.status(503).json({ message: 'Data service is not connected.' });
    return;
  }
  next();
};

const clean = (value) => String(value || '').trim();
const normalizeEnrollment = (value) => clean(value).toUpperCase();
const isValidObjectId = (value) => mongoose.isValidObjectId(value);
const examUpdated = () =>
  emitRealtimeInvalidation('mgps-erp-scholarship-exams-updated', [
    'admin',
    'clerk',
    'scholarship-student',
  ]);
const studentsUpdated = (familyId) =>
  emitRealtimeEvent(
    'mgps-erp-scholarship-students-updated',
    { invalidate: true },
    [
      ...scholarshipStaffRooms,
      ...(familyId ? [realtimeScholarshipFamilyRoom(familyId)] : []),
    ]
  );
const studentExamUpdated = (familyId) =>
  emitRealtimeEvent(
    'mgps-erp-scholarship-exams-updated',
    { invalidate: true },
    [...scholarshipStaffRooms, realtimeScholarshipFamilyRoom(familyId)]
  );
const attemptsUpdated = () =>
  emitRealtimeEvent(
    'mgps-erp-scholarship-attempts-updated',
    { invalidate: true },
    scholarshipStaffRooms
  );
const safeStudent = (student) => ({
  id: student._id.toString(),
  enrollmentNumber: student.enrollmentNumber,
  name: student.name,
  className: student.className,
  email: student.email,
  mobile: student.mobile,
  guardianName: student.guardianName,
  familyId: student.familyId,
  createdAt: student.createdAt?.toISOString(),
});

const serializeSections = (sections = []) => sections.map((section) => ({
  id: section._id.toString(),
  name: section.name,
  durationMinutes: section.durationMinutes,
  questions: section.questions.map((question) => ({
    id: question._id.toString(),
    prompt: question.prompt,
    options: question.options,
    correctOptionIndex: question.correctOptionIndex,
    marks: question.marks,
  })),
}));

const asPublicExam = (exam, className) => {
  const schedule = exam.classSchedules.find((item) => item.className === className);
  if (!schedule) return null;
  const sections = sectionsForClass(exam, className);
  return {
    id: exam._id.toString(),
    title: exam.title,
    academicSession: exam.academicSession,
    instructions: exam.instructions,
    startsAt: schedule.startsAt?.toISOString(),
    endsAt: schedule.endsAt?.toISOString(),
    enrollmentEndsAt: schedule.enrollmentEndsAt?.toISOString() || null,
    resultReleaseAt: schedule.resultReleaseAt?.toISOString() || null,
    resultsReleased: schedule.resultsReleased,
    durationMode: exam.durationMode,
    durationMinutes: exam.durationMinutes,
    sectionSwitchingEnabled: exam.sectionSwitchingEnabled,
    sections: toStudentPaper(sections),
  };
};

const familyStudents = (familyId) =>
  ScholarshipStudent.find({ familyId, isActive: true }).sort({ enrollmentNumber: 1 }).lean();
const passwordVersion = (value) =>
  value === undefined ? 0 : Number.isSafeInteger(value) && value >= 0 ? value : null;
const hasCurrentPasswordVersion = (auth, student) => {
  const authVersion = passwordVersion(auth?.passwordVersion);
  const studentVersion = passwordVersion(student?.passwordVersion);
  return authVersion !== null && studentVersion !== null && authVersion === studentVersion;
};

const scholarshipStudentAuth = (request) => {
  const authorization = request.get('authorization') || '';
  const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
  return verifyScholarshipStudentToken(token) || request.session?.scholarshipStudent;
};

const requireScholarshipStudent = async (request, response, next) => {
  const authorization = request.get('authorization') || '';
  const auth = scholarshipStudentAuth(request);
  if (!auth?.familyId || !auth?.enrollmentNumber) {
    const hasSessionCookie = String(request.headers.cookie || '')
      .split(';')
      .some((cookie) => cookie.trim().startsWith('mgps_scholarship_sid='));
    console.warn('[scholarship-session] Student request has no active student session', {
      hasBearerToken: authorization.startsWith('Bearer '),
      hasSessionCookie,
      sessionIsNew: request.session?.isNew ?? null,
      hasFamilySession: Boolean(auth?.familyId),
      hasSelectedEnrollment: Boolean(auth?.enrollmentNumber),
    });
    response.status(401).json({ message: 'Sign in to your exam account.' });
    return;
  }
  try {
    const student = await ScholarshipStudent.findOne({
      familyId: auth.familyId,
      enrollmentNumber: auth.enrollmentNumber,
      isActive: true,
    }).lean();
    if (!student) {
      delete request.session.scholarshipStudent;
      response.status(401).json({ message: 'Your exam account is not active.' });
      return;
    }
    if (!hasCurrentPasswordVersion(auth, student)) {
      delete request.session.scholarshipStudent;
      response.status(401).json({ message: 'Your password was reset. Sign in again with the new password.' });
      return;
    }
    request.scholarshipStudent = student;
    next();
  } catch (error) {
    next(error);
  }
};

const submitAttempt = async (attempt, exam, submittedAt = new Date()) => {
  if (attempt.status === 'submitted') return attempt;
  const sections = sectionsForClass(exam, attempt.className);
  const result = scoreScholarshipAttempt(sections, attempt.answers);
  attempt.status = 'submitted';
  attempt.submittedAt = submittedAt;
  attempt.score = result.score;
  attempt.totalMarks = result.totalMarks;
  attempt.sectionTimings.forEach((timing) => {
    if (!timing.endedAt) {
      timing.endedAt = submittedAt;
      timing.elapsedSeconds = Math.max(
        0,
        Math.floor((submittedAt.getTime() - new Date(timing.startedAt).getTime()) / 1000)
      );
    }
  });
  await attempt.save();
  attemptsUpdated();
  return attempt;
};

const submitExpiredAttempts = async () => {
  const now = new Date();
  const expiredAttempts = await ScholarshipExamAttempt.find({
    status: 'in_progress',
    deadlineAt: { $lte: now },
  }).limit(100);
  for (const attempt of expiredAttempts) {
    const exam = await ScholarshipExam.findById(attempt.examId);
    if (exam) await submitAttempt(attempt, exam, attempt.deadlineAt);
  }
};

const expiredAttemptSweep = setInterval(() => {
  submitExpiredAttempts().catch((error) => {
    console.error('Unable to auto-submit expired scholarship exam attempts:', error);
  });
}, 15_000);
expiredAttemptSweep.unref();

const loadAttempt = async (attemptId, student, response) => {
  if (!isValidObjectId(attemptId)) {
    response.status(400).json({ message: 'Invalid exam attempt.' });
    return null;
  }
  const attempt = await ScholarshipExamAttempt.findOne({
    _id: attemptId,
    studentId: student._id,
    enrollmentNumber: student.enrollmentNumber,
  });
  if (!attempt) {
    response.status(404).json({ message: 'Exam attempt not found.' });
    return null;
  }
  return attempt;
};

router.use(ensureMongo);
router.use('/students', (_request, response, next) => {
  response.set('Cache-Control', 'no-store');
  next();
});

router.get('/classes', async (_request, response) => {
  const classes = await ScholarshipExamClass.find().sort({ name: 1 }).select('name').lean();
  response.json({ classes: classes.map((item) => item.name) });
});

router.post('/students/signup', signupLimiter, async (request, response) => {
  const payload = {
    name: clean(request.body.name),
    className: clean(request.body.className),
    email: clean(request.body.email).toLowerCase(),
    mobile: normalizeIndianMobile(request.body.mobile),
    guardianName: clean(request.body.guardianName),
    password: String(request.body.password || ''),
  };
  if (payload.name.length < 2 || !payload.className || !payload.email) {
    response.status(400).json({ message: 'Name, class, and email are required.' });
    return;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email)) {
    response.status(400).json({ message: 'Enter a valid email address.' });
    return;
  }
  if (!payload.mobile) {
    response.status(400).json({ message: 'Enter a valid 10-digit Indian mobile number.' });
    return;
  }
  if (payload.password.length < 8 || payload.password.length > 128) {
    response.status(400).json({ message: 'Password must be between 8 and 128 characters.' });
    return;
  }
  if (!(await ScholarshipExamClass.exists({ name: payload.className }))) {
    response.status(400).json({ message: 'Choose a class currently accepting exam registrations.' });
    return;
  }
  const mobileValues = indianMobileLookupValues(payload.mobile);
  if (await ScholarshipStudent.exists({
    isActive: true,
    $or: [{ email: payload.email }, { mobile: { $in: mobileValues } }],
  })) {
    response.status(409).json({
      message: 'This email or mobile is already linked to a family account. Sign in and add the student as a sibling.',
    });
    return;
  }

  const familyId = new mongoose.Types.ObjectId().toString();
  const passwordHash = createPasswordHash(payload.password);
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const enrollmentNumber = `MGPS-SCH-${String(new Date().getFullYear()).slice(-2)}-${String(
      randomInt(0, 1_000_000)
    ).padStart(6, '0')}`;
    try {
      const student = await ScholarshipStudent.create({
        ...payload,
        familyId,
        enrollmentNumber,
        passwordHash,
      });
      studentsUpdated(familyId);
      const studentAuth = {
        familyId,
        enrollmentNumber,
        passwordVersion: passwordVersion(student.passwordVersion) ?? 0,
      };
      saveScholarshipStudentSession(
        request,
        response,
        studentAuth,
        {
          student: safeStudent(student),
          siblings: [safeStudent(student)],
          token: createScholarshipStudentToken(studentAuth),
        },
        201
      );
      return;
    } catch (error) {
      if (error.code !== 11000) throw error;
    }
  }
  response.status(503).json({ message: 'Could not create an enrollment number. Please try again.' });
});

router.post('/students/login', loginLimiter, async (request, response) => {
  const identifier = clean(request.body.identifier);
  const password = String(request.body.password || '');
  const enrollmentNumber = normalizeEnrollment(request.body.enrollmentNumber);
  if (!identifier || !password) {
    response.status(400).json({ message: 'Enter your email, mobile number, or enrollment number and password.' });
    return;
  }
  const normalized = identifier.toLowerCase();
  let candidates;
  let lookupType;
  if (enrollmentPattern.test(normalizeEnrollment(identifier))) {
    lookupType = 'enrollment';
    candidates = await ScholarshipStudent.find({
      enrollmentNumber: normalizeEnrollment(identifier),
      isActive: true,
    }).select('+passwordHash');
  } else {
    const field = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized) ? 'email' : 'mobile';
    lookupType = field;
    if (field === 'mobile') {
      const mobileValues = indianMobileLookupValues(identifier);
      candidates = mobileValues.length
        ? await ScholarshipStudent.find({ mobile: { $in: mobileValues }, isActive: true }).select('+passwordHash')
        : [];
    } else {
      candidates = await ScholarshipStudent.find({ email: normalized, isActive: true }).select('+passwordHash');
    }
  }
  const validFamilies = new Map();
  for (const candidate of candidates) {
    if (verifyPassword(password, candidate.passwordHash)) {
      validFamilies.set(candidate.familyId, candidate.familyId);
    }
  }
  if (validFamilies.size !== 1) {
    console.warn('[scholarship-login] Rejected credentials', {
      lookupType,
      candidateCount: candidates.length,
      matchingFamilyCount: validFamilies.size,
    });
    response.status(401).json({ message: 'The login details do not match an active exam account.' });
    return;
  }
  const familyId = [...validFamilies.keys()][0];
  const members = await familyStudents(familyId);
  const selected = enrollmentNumber
    ? members.find((student) => student.enrollmentNumber === enrollmentNumber)
    : enrollmentPattern.test(normalizeEnrollment(identifier))
      ? members.find((student) => student.enrollmentNumber === normalizeEnrollment(identifier))
      : members.length === 1
        ? members[0]
        : null;
  if (enrollmentNumber && !selected) {
    response.status(400).json({ message: 'Choose a valid enrollment number for this family account.' });
    return;
  }
  const studentAuth = {
    familyId,
    enrollmentNumber: selected?.enrollmentNumber || '',
    passwordVersion: passwordVersion(selected?.passwordVersion ?? members[0]?.passwordVersion) ?? 0,
  };
  saveScholarshipStudentSession(
    request,
    response,
    studentAuth,
    {
      student: selected ? safeStudent(selected) : null,
      siblings: members.map(safeStudent),
      requiresStudentSelection: !selected,
      token: createScholarshipStudentToken(studentAuth),
    }
  );
});

router.get('/students/session', async (request, response) => {
  const auth = scholarshipStudentAuth(request);
  if (!auth?.familyId) {
    response.json({ authenticated: false });
    return;
  }
  const members = await familyStudents(auth.familyId);
  const selected = members.find((item) => item.enrollmentNumber === auth.enrollmentNumber) || null;
  if (!members.length) {
    delete request.session.scholarshipStudent;
    response.json({ authenticated: false });
    return;
  }
  const authVersion = passwordVersion(auth.passwordVersion);
  if (
    authVersion === null ||
    members.some((member) => passwordVersion(member.passwordVersion) !== authVersion)
  ) {
    delete request.session.scholarshipStudent;
    response.json({ authenticated: false });
    return;
  }
  response.json({
    authenticated: true,
    student: selected ? safeStudent(selected) : null,
    siblings: members.map(safeStudent),
    requiresStudentSelection: !selected,
    token: createScholarshipStudentToken({
      familyId: auth.familyId,
      enrollmentNumber: selected?.enrollmentNumber || '',
      passwordVersion: authVersion,
    }),
  });
});

router.post('/students/select', async (request, response) => {
  const auth = scholarshipStudentAuth(request);
  const familyId = auth?.familyId;
  const enrollmentNumber = normalizeEnrollment(request.body.enrollmentNumber);
  if (!familyId) {
    response.status(401).json({ message: 'Sign in to your exam account.' });
    return;
  }
  const student = await ScholarshipStudent.findOne({ familyId, enrollmentNumber, isActive: true }).lean();
  if (!student) {
    response.status(404).json({ message: 'Student account not found in this family.' });
    return;
  }
  if (!hasCurrentPasswordVersion(auth, student)) {
    delete request.session.scholarshipStudent;
    response.status(401).json({ message: 'Your password was reset. Sign in again with the new password.' });
    return;
  }
  saveScholarshipStudentSession(
    request,
    response,
    { familyId, enrollmentNumber, passwordVersion: passwordVersion(student.passwordVersion) ?? 0 },
    {
      student: safeStudent(student),
      token: createScholarshipStudentToken({
        familyId,
        enrollmentNumber,
        passwordVersion: passwordVersion(student.passwordVersion) ?? 0,
      }),
    }
  );
});

router.post('/students/logout', (request, response, next) => {
  if (!request.session?.scholarshipStudent) {
    response.status(204).end();
    return;
  }
  delete request.session.scholarshipStudent;
  if (request.session) {
    request.session.save((error) => {
      if (error) return next(error);
      response.status(204).end();
    });
    return;
  }
  response.status(204).end();
});

router.put('/students/profile', requireScholarshipStudent, async (request, response) => {
  const name = clean(request.body.name);
  const email = clean(request.body.email).toLowerCase();
  const mobile = normalizeIndianMobile(request.body.mobile);
  if (name.length < 2 || name.length > 120) {
    response.status(400).json({ message: 'Student name must be between 2 and 120 characters.' });
    return;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    response.status(400).json({ message: 'Enter a valid email address.' });
    return;
  }
  if (!mobile) {
    response.status(400).json({ message: 'Enter a valid 10-digit Indian mobile number.' });
    return;
  }

  const familyId = request.scholarshipStudent.familyId;
  const mobileValues = indianMobileLookupValues(mobile);
  const contactInUse = await ScholarshipStudent.exists({
    isActive: true,
    familyId: { $ne: familyId },
    $or: [{ email }, { mobile: { $in: mobileValues } }],
  });
  if (contactInUse) {
    response.status(409).json({ message: 'That email or mobile number is already linked to another family account.' });
    return;
  }

  await ScholarshipStudent.updateMany(
    { familyId, isActive: true },
    { $set: { email, mobile } }
  );
  const student = await ScholarshipStudent.findOneAndUpdate(
    { _id: request.scholarshipStudent._id, familyId, isActive: true },
    { $set: { name } },
    { new: true, runValidators: true }
  ).lean();
  if (!student) {
    response.status(404).json({ message: 'Student account is no longer active.' });
    return;
  }
  studentsUpdated(familyId);
  response.json({ student: safeStudent(student) });
});

router.post('/students/siblings', requireScholarshipStudent, async (request, response) => {
  const payload = {
    name: clean(request.body.name),
    className: clean(request.body.className),
    guardianName: clean(request.body.guardianName),
  };
  if (payload.name.length < 2 || !payload.className) {
    response.status(400).json({ message: 'Sibling name and class are required.' });
    return;
  }
  if (!(await ScholarshipExamClass.exists({ name: payload.className }))) {
    response.status(400).json({ message: 'Choose a class currently accepting exam registrations.' });
    return;
  }
  const primary = await ScholarshipStudent.findById(request.scholarshipStudent._id).select('+passwordHash');
  if (!primary) {
    response.status(401).json({ message: 'Your exam account is not active.' });
    return;
  }
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const enrollmentNumber = `MGPS-SCH-${String(new Date().getFullYear()).slice(-2)}-${String(
      randomInt(0, 1_000_000)
    ).padStart(6, '0')}`;
    try {
      const sibling = await ScholarshipStudent.create({
        ...payload,
        familyId: primary.familyId,
        enrollmentNumber,
        email: primary.email,
        mobile: primary.mobile,
        passwordHash: primary.passwordHash,
        passwordVersion: passwordVersion(primary.passwordVersion) ?? 0,
      });
      studentsUpdated(primary.familyId);
      response.status(201).json({ student: safeStudent(sibling) });
      return;
    } catch (error) {
      if (error.code !== 11000) throw error;
    }
  }
  response.status(503).json({ message: 'Could not create an enrollment number. Please try again.' });
});

router.get('/students/exams', requireScholarshipStudent, async (request, response) => {
  const student = request.scholarshipStudent;
  const exams = await ScholarshipExam.find({
    status: 'published',
    'classSchedules.className': student.className,
  }).sort({ createdAt: -1 }).lean();
  const examIds = exams.map((exam) => exam._id);
  const [attempts, enrollments] = await Promise.all([
    ScholarshipExamAttempt.find({
      enrollmentNumber: student.enrollmentNumber,
      examId: { $in: examIds },
    }).lean(),
    ScholarshipExamEnrollment.find({
      enrollmentNumber: student.enrollmentNumber,
      examId: { $in: examIds },
    }).lean(),
  ]);
  const attemptByExam = new Map(attempts.map((attempt) => [attempt.examId.toString(), attempt]));
  const enrollmentByExam = new Map(enrollments.map((enrollment) => [enrollment.examId.toString(), enrollment]));
  const studentExams = exams.flatMap((exam) => {
      const schedule = exam.classSchedules.find((row) => row.className === student.className);
      const enrollment = enrollmentByExam.get(exam._id.toString());
      const attempt = attemptByExam.get(exam._id.toString());
      if (!shouldShowScholarshipExam(schedule, Boolean(enrollment), Boolean(attempt))) return [];
      const publicExam = asPublicExam(exam, student.className);
      const now = Date.now();
      return {
        id: publicExam.id,
        title: publicExam.title,
        academicSession: publicExam.academicSession,
        startsAt: publicExam.startsAt,
        endsAt: publicExam.endsAt,
        enrollmentEndsAt: publicExam.enrollmentEndsAt || publicExam.endsAt,
        enrolled: Boolean(enrollment || attempt),
        enrolledAt: enrollment?.enrolledAt?.toISOString() || null,
        canEnroll: !enrollment && !attempt && isScholarshipEnrollmentOpen(schedule, now),
        resultReleaseAt: publicExam.resultReleaseAt,
        resultsReleased: isScholarshipResultReleased(exam.classSchedules.find((row) => row.className === student.className)),
        status: attempt?.status || (!enrollment
          ? 'enrollment_open'
          : now < new Date(publicExam.startsAt).getTime()
            ? 'upcoming'
            : now > new Date(publicExam.endsAt).getTime()
              ? 'closed'
              : 'available'),
        attemptId: attempt?._id.toString() || null,
        score: attempt?.status === 'submitted' ? attempt.score : null,
        totalMarks: attempt?.status === 'submitted' ? attempt.totalMarks : null,
      };
    });
  response.json({ exams: studentExams });
});

router.post('/students/exams/:examId/enroll', requireScholarshipStudent, async (request, response) => {
  if (!isValidObjectId(request.params.examId)) {
    response.status(400).json({ message: 'Invalid exam ID.' });
    return;
  }
  const student = request.scholarshipStudent;
  const exam = await ScholarshipExam.findOne({
    _id: request.params.examId,
    status: 'published',
    'classSchedules.className': student.className,
  }).lean();
  if (!exam) {
    response.status(404).json({ message: 'Exam is not available for your class.' });
    return;
  }
  const schedule = exam.classSchedules.find((item) => item.className === student.className);
  if (!isScholarshipEnrollmentOpen(schedule)) {
    response.status(409).json({ message: 'The enrollment period for this exam has ended.' });
    return;
  }
  try {
    const enrollment = await ScholarshipExamEnrollment.findOneAndUpdate(
      { examId: exam._id, enrollmentNumber: student.enrollmentNumber },
      {
        $setOnInsert: {
          examId: exam._id,
          studentId: student._id,
          enrollmentNumber: student.enrollmentNumber,
          className: student.className,
          enrolledAt: new Date(),
        },
      },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );
    studentExamUpdated(student.familyId);
    response.status(201).json({
      enrolled: true,
      enrolledAt: enrollment.enrolledAt.toISOString(),
    });
  } catch (error) {
    if (error.code !== 11000) throw error;
    const enrollment = await ScholarshipExamEnrollment.findOne({
      examId: exam._id,
      enrollmentNumber: student.enrollmentNumber,
    }).lean();
    if (!enrollment) throw error;
    response.json({ enrolled: true, enrolledAt: enrollment.enrolledAt.toISOString() });
  }
});

router.get('/students/exams/:examId', requireScholarshipStudent, async (request, response) => {
  if (!isValidObjectId(request.params.examId)) {
    response.status(400).json({ message: 'Invalid exam ID.' });
    return;
  }
  const exam = await ScholarshipExam.findOne({
    _id: request.params.examId,
    status: 'published',
    'classSchedules.className': request.scholarshipStudent.className,
  }).lean();
  if (!exam) {
    response.status(404).json({ message: 'Exam paper not found for your class.' });
    return;
  }
  const [enrollment, attempt] = await Promise.all([
    ScholarshipExamEnrollment.exists({
      examId: exam._id,
      enrollmentNumber: request.scholarshipStudent.enrollmentNumber,
    }),
    ScholarshipExamAttempt.exists({
      examId: exam._id,
      enrollmentNumber: request.scholarshipStudent.enrollmentNumber,
    }),
  ]);
  if (!enrollment && !attempt) {
    response.status(403).json({ message: 'Enroll in this exam before viewing its instructions.' });
    return;
  }
  response.json({ exam: asPublicExam(exam, request.scholarshipStudent.className) });
});

router.get('/students/results/:examId', requireScholarshipStudent, async (request, response) => {
  if (!isValidObjectId(request.params.examId)) {
    response.status(400).json({ message: 'Invalid exam ID.' });
    return;
  }
  const exam = await ScholarshipExam.findById(request.params.examId).lean();
  const student = request.scholarshipStudent;
  const schedule = exam?.classSchedules.find((item) => item.className === student.className);
  if (!exam || !isScholarshipResultReleased(schedule)) {
    response.status(404).json({ message: 'Results are coming soon.' });
    return;
  }
  const attempt = await ScholarshipExamAttempt.findOne({
    examId: exam._id,
    enrollmentNumber: student.enrollmentNumber,
    status: 'submitted',
  }).lean();
  if (!attempt) {
    response.status(404).json({ message: 'No submitted result is available for this exam.' });
    return;
  }
  const answers = new Map(attempt.answers.map((item) => [
    item.questionId.toString(),
    item.selectedOptionIndex,
  ]));
  const sections = sectionsForClass(exam, student.className);
  const sectionTime = completedSectionElapsedSeconds(sections, attempt.sectionTimings);
  response.json({
    score: attempt.score,
    totalMarks: attempt.totalMarks,
    percentage: attempt.totalMarks ? Math.round((attempt.score / attempt.totalMarks) * 10000) / 100 : 0,
    startedAt: attempt.startedAt,
    submittedAt: attempt.submittedAt,
    sections: sections.map((section) => {
      return {
        name: section.name,
        elapsedSeconds: sectionTime[section._id.toString()] || 0,
        questions: section.questions.map((question) => {
          const selectedOptionIndex = answers.get(question._id.toString());
          return {
            prompt: question.prompt,
            options: question.options,
            selectedOptionIndex: selectedOptionIndex ?? null,
            correctOptionIndex: question.correctOptionIndex,
            isCorrect: selectedOptionIndex === question.correctOptionIndex,
            marks: question.marks,
          };
        }),
      };
    }),
  });
});

router.get('/students/attempts/:attemptId', requireScholarshipStudent, async (request, response) => {
  const attempt = await loadAttempt(request.params.attemptId, request.scholarshipStudent, response);
  if (!attempt) return;
  const exam = await ScholarshipExam.findById(attempt.examId).lean();
  if (!exam) {
    response.status(404).json({ message: 'Exam not found.' });
    return;
  }
  if (attempt.status === 'in_progress' && Date.now() >= attempt.deadlineAt.getTime()) {
    await submitAttempt(attempt, exam, attempt.deadlineAt);
  }
  if (attempt.status === 'submitted') {
    response.json({ attempt: { id: attempt._id.toString(), status: attempt.status } });
    return;
  }
  const answers = new Map(attempt.answers.map((item) => [
    item.questionId.toString(),
    item.selectedOptionIndex,
  ]));
  const markedForReview = new Map(attempt.answers.map((item) => [
    item.questionId.toString(),
    item.markedForReview === true,
  ]));
  const sections = sectionsForClass(exam, attempt.className);
  response.json({
    attempt: {
      id: attempt._id.toString(),
      status: attempt.status,
      startedAt: attempt.startedAt.toISOString(),
      deadlineAt: attempt.deadlineAt.toISOString(),
      currentSectionId: attempt.sectionTimings.find((item) => !item.endedAt)?.sectionId.toString() || '',
      currentSectionStartedAt: attempt.sectionTimings.find((item) => !item.endedAt)?.startedAt.toISOString() || '',
      answers: Object.fromEntries(answers),
      markedForReview: Object.fromEntries(markedForReview),
      sectionElapsedSeconds: completedSectionElapsedSeconds(sections, attempt.sectionTimings),
      exam: asPublicExam(exam, attempt.className),
    },
  });
});

router.post('/students/exams/:examId/start', requireScholarshipStudent, async (request, response) => {
  if (!isValidObjectId(request.params.examId)) {
    response.status(400).json({ message: 'Invalid exam ID.' });
    return;
  }
  const student = request.scholarshipStudent;
  const exam = await ScholarshipExam.findOne({
    _id: request.params.examId,
    status: 'published',
    'classSchedules.className': student.className,
  });
  const sections = exam ? sectionsForClass(exam, student.className) : [];
  if (!exam || !sections.length) {
    response.status(404).json({ message: 'Exam paper not found for your class.' });
    return;
  }
  const schedule = exam.classSchedules.find((item) => item.className === student.className);
  const enrollment = await ScholarshipExamEnrollment.exists({
    examId: exam._id,
    enrollmentNumber: student.enrollmentNumber,
  });
  if (!enrollment) {
    response.status(403).json({ message: 'Enroll in this exam before starting it.' });
    return;
  }
  const now = new Date();
  if (now < schedule.startsAt || now >= schedule.endsAt) {
    response.status(409).json({ message: 'This exam is outside its scheduled availability window.' });
    return;
  }
  let attempt;
  try {
    const duration = exam.durationMode === 'per_section'
      ? sections.reduce((sum, section) => sum + (section.durationMinutes || exam.durationMinutes), 0)
      : exam.durationMinutes;
    const deadlineAt = new Date(Math.min(
      now.getTime() + duration * 60_000,
      schedule.endsAt.getTime()
    ));
    attempt = await ScholarshipExamAttempt.create({
      examId: exam._id,
      studentId: student._id,
      enrollmentNumber: student.enrollmentNumber,
      className: student.className,
      startedAt: now,
      deadlineAt,
      sectionTimings: [{ sectionId: sections[0]._id, startedAt: now }],
    });
  } catch (error) {
    if (error.code === 11000) {
      response.status(409).json({ message: 'An attempt has already been created for this exam.' });
      return;
    }
    throw error;
  }
  attemptsUpdated();
  response.status(201).json({ attemptId: attempt._id.toString() });
});

router.put('/students/attempts/:attemptId/answers', requireScholarshipStudent, async (request, response) => {
  const attempt = await loadAttempt(request.params.attemptId, request.scholarshipStudent, response);
  if (!attempt) return;
  const exam = await ScholarshipExam.findById(attempt.examId);
  if (!exam || attempt.status !== 'in_progress') {
    response.status(409).json({ message: 'This exam attempt is already submitted.' });
    return;
  }
  if (Date.now() >= attempt.deadlineAt.getTime()) {
    await submitAttempt(attempt, exam, attempt.deadlineAt);
    response.status(409).json({ message: 'Exam time has ended. Your answers were submitted.' });
    return;
  }
  const questionId = clean(request.body.questionId);
  const hasSelectedOption = Object.prototype.hasOwnProperty.call(request.body, 'selectedOptionIndex');
  const hasReviewField = Object.prototype.hasOwnProperty.call(request.body, 'markedForReview');
  const hasReviewFlag = typeof request.body.markedForReview === 'boolean';
  if (hasReviewField && !hasReviewFlag) {
    response.status(400).json({ message: 'Review status must be true or false.' });
    return;
  }
  if (!hasSelectedOption && !hasReviewFlag) {
    response.status(400).json({ message: 'Provide an answer or review status for this question.' });
    return;
  }
  const previous = attempt.answers.find((item) => item.questionId.toString() === clean(request.body.questionId));
  const selectedOptionIndex = hasSelectedOption
    ? request.body.selectedOptionIndex === null
      ? null
      : Number(request.body.selectedOptionIndex)
    : previous?.selectedOptionIndex ?? null;
  const markedForReview = hasReviewFlag
    ? request.body.markedForReview
    : previous?.markedForReview === true;
  const sections = sectionsForClass(exam, attempt.className);
  const found = sections.flatMap((section) => section.questions.map((question) => ({
    question,
    section,
  }))).find((row) => row.question._id.toString() === questionId);
  if (!found || (selectedOptionIndex !== null &&
      (!Number.isInteger(selectedOptionIndex) || selectedOptionIndex < 0 ||
        selectedOptionIndex >= found.question.options.length))) {
    response.status(400).json({ message: 'Choose a valid answer for this question.' });
    return;
  }
  const activeSection = attempt.sectionTimings.find((timing) => !timing.endedAt);
  if (!activeSection || activeSection.sectionId.toString() !== found.section._id.toString()) {
    response.status(409).json({ message: 'This section is not currently active.' });
    return;
  }
  const schedule = exam.classSchedules.find((item) => item.className === attempt.className);
  const sectionTimeLimit = exam.durationMode === 'per_section'
    ? (found.section.durationMinutes || exam.durationMinutes) * 60
    : null;
  const elapsedBeforeCurrentVisit = attempt.sectionTimings
    .filter((timing) => timing.endedAt && timing.sectionId.toString() === found.section._id.toString())
    .reduce((total, timing) => total + Math.max(0, Number(timing.elapsedSeconds) || 0), 0);
  const elapsedThisVisit = Math.max(
    0,
    Math.floor((Date.now() - new Date(activeSection.startedAt).getTime()) / 1000)
  );
  if (sectionTimeLimit && elapsedBeforeCurrentVisit + elapsedThisVisit >= sectionTimeLimit) {
    response.status(409).json({ message: 'This section time has ended.' });
    return;
  }
  if (Date.now() >= schedule.endsAt.getTime()) {
    await submitAttempt(attempt, exam, schedule.endsAt);
    response.status(409).json({ message: 'The exam window has ended. Your answers were submitted.' });
    return;
  }
  if (previous) {
    if (hasSelectedOption) previous.selectedOptionIndex = selectedOptionIndex;
    previous.markedForReview = markedForReview;
  } else {
    attempt.answers.push({ questionId, selectedOptionIndex, markedForReview });
  }
  await attempt.save();
  response.json({ saved: true });
});

router.post('/students/attempts/:attemptId/sections/:sectionId/finish', requireScholarshipStudent, async (request, response) => {
  const attempt = await loadAttempt(request.params.attemptId, request.scholarshipStudent, response);
  if (!attempt) return;
  const exam = await ScholarshipExam.findById(attempt.examId);
  if (!exam || attempt.status !== 'in_progress') {
    response.status(409).json({ message: 'This exam attempt is already submitted.' });
    return;
  }
  if (Date.now() >= attempt.deadlineAt.getTime()) {
    await submitAttempt(attempt, exam, attempt.deadlineAt);
    response.json({ completed: true });
    return;
  }
  const active = attempt.sectionTimings.find((item) => !item.endedAt);
  const sections = sectionsForClass(exam, attempt.className);
  const currentIndex = sections.findIndex((section) =>
    section._id.toString() === active?.sectionId.toString()
  );
  const targetIndex = sections.findIndex((section) =>
    section._id.toString() === request.params.sectionId
  );
  if (!active || currentIndex < 0 || targetIndex < 0 || targetIndex === currentIndex) {
    response.status(400).json({ message: 'Choose a different valid section.' });
    return;
  }
  if (!exam.sectionSwitchingEnabled && targetIndex !== currentIndex + 1) {
    response.status(409).json({ message: 'Sections must be completed in order.' });
    return;
  }
  const now = new Date();
  const currentSection = sections[currentIndex];
  const targetSection = sections[targetIndex];
  const currentSectionElapsedBeforeVisit = attempt.sectionTimings
    .filter((timing) => timing.endedAt && timing.sectionId.toString() === currentSection._id.toString())
    .reduce((total, timing) => total + Math.max(0, Number(timing.elapsedSeconds) || 0), 0);
  const currentVisitElapsedSeconds = Math.max(
    0,
    Math.floor((now.getTime() - new Date(active.startedAt).getTime()) / 1000)
  );
  const currentSectionTimeLimit = exam.durationMode === 'per_section'
    ? (currentSection.durationMinutes || exam.durationMinutes) * 60
    : null;
  const isExpired = exam.durationMode === 'per_section' &&
    currentSectionElapsedBeforeVisit + currentVisitElapsedSeconds >= currentSectionTimeLimit;
  const targetSectionElapsed = attempt.sectionTimings
    .filter((timing) => timing.endedAt && timing.sectionId.toString() === targetSection._id.toString())
    .reduce((total, timing) => total + Math.max(0, Number(timing.elapsedSeconds) || 0), 0);
  const targetSectionTimeLimit = exam.durationMode === 'per_section'
    ? (targetSection.durationMinutes || exam.durationMinutes) * 60
    : null;
  if (targetSectionTimeLimit && targetSectionElapsed >= targetSectionTimeLimit) {
    response.status(409).json({ message: `Time for ${targetSection.name} has ended.` });
    return;
  }
  const sectionQuestions = currentSection.questions.map((question) => question._id.toString());
  const answered = new Set(attempt.answers
    .filter((answer) => answer.selectedOptionIndex !== null)
    .map((answer) => answer.questionId.toString()));
  const allAnswered = sectionQuestions.every((questionId) => answered.has(questionId));
  if (!isExpired && !exam.sectionSwitchingEnabled && !allAnswered) {
    response.status(409).json({ message: 'Answer every question before moving to the next section.' });
    return;
  }
  active.endedAt = now;
  active.elapsedSeconds = currentSectionTimeLimit
    ? Math.min(currentVisitElapsedSeconds, Math.max(0, currentSectionTimeLimit - currentSectionElapsedBeforeVisit))
    : currentVisitElapsedSeconds;
  attempt.sectionTimings.push({ sectionId: targetSection._id, startedAt: now });
  await attempt.save();
  response.json({
    completed: false,
    nextSectionId: targetSection._id.toString(),
    currentSectionStartedAt: now.toISOString(),
    sectionElapsedSeconds: completedSectionElapsedSeconds(sections, attempt.sectionTimings),
  });
});

router.post('/students/attempts/:attemptId/submit', requireScholarshipStudent, async (request, response) => {
  const attempt = await loadAttempt(request.params.attemptId, request.scholarshipStudent, response);
  if (!attempt) return;
  const exam = await ScholarshipExam.findById(attempt.examId);
  if (!exam) {
    response.status(404).json({ message: 'Exam not found.' });
    return;
  }
  await submitAttempt(attempt, exam, new Date());
  response.json({ status: attempt.status, score: attempt.score, totalMarks: attempt.totalMarks });
});

router.use('/admin', requireAuth, requireRole('admin'));

router.get('/admin/overview', async (_request, response) => {
  const [
    classes,
    exams,
    studentCount,
    attemptCount,
    examEnrollmentCount,
    examEnrollmentCounts,
    resetPasswordConfig,
  ] = await Promise.all([
    ScholarshipExamClass.find().sort({ name: 1 }).lean(),
    ScholarshipExam.find().sort({ createdAt: -1 }).lean(),
    ScholarshipStudent.countDocuments({ isActive: true }),
    ScholarshipExamAttempt.countDocuments(),
    ScholarshipExamEnrollment.countDocuments(),
    ScholarshipExamEnrollment.aggregate([
      { $group: { _id: { examId: '$examId', className: '$className' }, count: { $sum: 1 } } },
    ]),
    ScholarshipPasswordConfig.exists({ _id: resetPasswordConfigId }),
  ]);
  const classCounts = await ScholarshipStudent.aggregate([
    { $match: { isActive: true } },
    { $group: { _id: '$className', count: { $sum: 1 } } },
  ]);
  const classCountByName = new Map(classCounts.map((item) => [item._id, item.count]));
  const enrollmentCountByExamClass = new Map(examEnrollmentCounts.map((item) => [
    `${item._id.examId.toString()}:${item._id.className}`,
    item.count,
  ]));
  response.json({
    classes: classes.map((item) => ({ id: item._id.toString(), name: item.name })),
    exams: exams.map((exam) => ({
      id: exam._id.toString(),
      title: exam.title,
      academicSession: exam.academicSession,
      status: exam.status,
      instructions: exam.instructions,
      classSchedules: exam.classSchedules.map((schedule) => ({
        className: schedule.className,
        startsAt: schedule.startsAt?.toISOString(),
        endsAt: schedule.endsAt?.toISOString(),
        enrollmentEndsAt: schedule.enrollmentEndsAt?.toISOString() || null,
        resultReleaseAt: schedule.resultReleaseAt?.toISOString() || null,
        resultsReleased: schedule.resultsReleased,
        signupCount: classCountByName.get(schedule.className) || 0,
        enrollmentCount: enrollmentCountByExamClass.get(`${exam._id.toString()}:${schedule.className}`) || 0,
        sections: serializeSections(sectionsForClass(exam, schedule.className)),
      })),
      durationMode: exam.durationMode,
      durationMinutes: exam.durationMinutes,
      sectionSwitchingEnabled: exam.sectionSwitchingEnabled,
      classPapers: exam.classSchedules.map((schedule) => ({
        className: schedule.className,
        sections: serializeSections(sectionsForClass(exam, schedule.className)),
      })),
      createdAt: exam.createdAt?.toISOString(),
    })),
    studentCount,
    attemptCount,
    examEnrollmentCount,
    resetPasswordConfigured: Boolean(resetPasswordConfig),
  });
});

router.put('/admin/student-reset-password', async (request, response) => {
  const password = String(request.body?.password ?? '');
  if (password.length < 8 || password.length > 128) {
    response.status(400).json({ message: 'Password must be between 8 and 128 characters.' });
    return;
  }

  await ScholarshipPasswordConfig.findOneAndUpdate(
    { _id: resetPasswordConfigId },
    {
      $set: {
        passwordHash: createPasswordHash(password),
        updatedBy: request.auth.username,
      },
    },
    { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true }
  );
  studentsUpdated();
  response.set('Cache-Control', 'no-store');
  response.json({ configured: true });
});

router.post('/admin/students/:studentId/reset-password', async (request, response) => {
  if (!isValidObjectId(request.params.studentId)) {
    response.status(400).json({ message: 'Invalid student ID.' });
    return;
  }

  const student = await ScholarshipStudent.findOne({
    _id: request.params.studentId,
    isActive: true,
  }).select('_id familyId').lean();
  if (!student) {
    response.status(404).json({ message: 'Active student account not found.' });
    return;
  }

  const resetConfig = await ScholarshipPasswordConfig.findById(resetPasswordConfigId)
    .select('+passwordHash')
    .lean();
  if (!resetConfig) {
    response.status(409).json({ message: 'Set the reset password before resetting a student account.' });
    return;
  }
  if (!validPasswordHash(resetConfig.passwordHash)) {
    response.status(503).json({ message: 'The saved reset password is invalid. Set it again before continuing.' });
    return;
  }

  const familyMembers = await ScholarshipStudent.find({
    familyId: student.familyId,
    isActive: true,
  }).select('passwordVersion').lean();
  const activeAttempt = await ScholarshipExamAttempt.exists({
    studentId: { $in: familyMembers.map((member) => member._id) },
    status: 'in_progress',
  });
  if (activeAttempt) {
    response.status(409).json({ message: 'A family student has an exam in progress. Reset the password after it is submitted.' });
    return;
  }
  const nextPasswordVersion = Math.max(
    0,
    ...familyMembers.map((member) => passwordVersion(member.passwordVersion) ?? 0)
  ) + 1;
  const passwordResetAt = new Date();
  const result = await ScholarshipStudent.updateMany(
    { familyId: student.familyId, isActive: true },
    {
      $set: {
        passwordHash: resetConfig.passwordHash,
        passwordVersion: nextPasswordVersion,
        passwordResetBy: request.auth.username,
        passwordResetAt,
      },
    }
  );
  if (!result.matchedCount) {
    response.status(404).json({ message: 'Active student account not found.' });
    return;
  }

  studentsUpdated(student.familyId);
  response.set('Cache-Control', 'no-store');
  response.json({ studentsReset: result.matchedCount });
});

router.post('/admin/classes', async (request, response) => {
  const name = clean(request.body.name);
  if (name.length < 1 || name.length > 40) {
    response.status(400).json({ message: 'Class name must be between 1 and 40 characters.' });
    return;
  }
  try {
    const classroom = await ScholarshipExamClass.create({
      name,
      createdByUsername: request.auth.username,
    });
    examUpdated();
    response.status(201).json({ class: { id: classroom._id.toString(), name: classroom.name } });
  } catch (error) {
    if (error.code === 11000) {
      response.status(409).json({ message: 'This class already exists.' });
      return;
    }
    throw error;
  }
});

router.delete('/admin/classes/:classId', async (request, response) => {
  if (!isValidObjectId(request.params.classId)) {
    response.status(400).json({ message: 'Invalid class ID.' });
    return;
  }
  const classroom = await ScholarshipExamClass.findById(request.params.classId).lean();
  if (!classroom) {
    response.status(404).json({ message: 'Class not found.' });
    return;
  }
  const [studentCount, examCount] = await Promise.all([
    ScholarshipStudent.countDocuments({ className: classroom.name, isActive: true }),
    ScholarshipExam.countDocuments({ 'classSchedules.className': classroom.name }),
  ]);
  if (studentCount || examCount) {
    response.status(409).json({ message: 'This class is in use by students or exams and cannot be deleted.' });
    return;
  }
  await ScholarshipExamClass.findByIdAndDelete(classroom._id);
  response.status(204).end();
});

const validateExam = (body) => {
  const title = clean(body.title);
  const academicSession = clean(body.academicSession);
  const schedules = Array.isArray(body.classSchedules) ? body.classSchedules : [];
  const papers = Array.isArray(body.classPapers)
    ? body.classPapers
    : schedules.map((schedule) => ({ className: schedule.className, sections: body.sections || [] }));
  if (title.length < 3 || !academicSession || !schedules.length || !papers.length) {
    return 'Exam title, academic session, class schedules, and class-wise test papers are required.';
  }
  if (!['whole_exam', 'per_section'].includes(body.durationMode)) {
    return 'Choose a valid exam duration mode.';
  }
  if (!Number.isInteger(Number(body.durationMinutes)) ||
      Number(body.durationMinutes) < 1 || Number(body.durationMinutes) > 600) {
    return 'Exam duration must be between 1 and 600 minutes.';
  }
  const classNames = new Set();
  for (const schedule of schedules) {
    if (!schedule.className || classNames.has(schedule.className)) return 'Each class may have only one schedule.';
    classNames.add(schedule.className);
    if (!Number.isFinite(Date.parse(schedule.startsAt)) || !Number.isFinite(Date.parse(schedule.endsAt)) ||
        Date.parse(schedule.endsAt) <= Date.parse(schedule.startsAt)) {
      return `Enter a valid start and end time for ${schedule.className}.`;
    }
    if (schedule.enrollmentEndsAt &&
        (!Number.isFinite(Date.parse(schedule.enrollmentEndsAt)) ||
         Date.parse(schedule.enrollmentEndsAt) > Date.parse(schedule.endsAt))) {
      return `The enrollment deadline for ${schedule.className} must be a valid time no later than the exam closing time.`;
    }
  }
  const paperClasses = new Set();
  for (const paper of papers) {
    if (!classNames.has(paper.className) || paperClasses.has(paper.className)) {
      return 'Provide exactly one test paper for every scheduled class.';
    }
    paperClasses.add(paper.className);
    if (!Array.isArray(paper.sections) || !paper.sections.length) {
      return `Add at least one section to the ${paper.className} test paper.`;
    }
    for (const section of paper.sections) {
      if (!clean(section.name) || !Array.isArray(section.questions) || !section.questions.length) {
        return `Every section in ${paper.className} needs a name and at least one question.`;
      }
      if (body.durationMode === 'per_section' &&
          (!Number.isInteger(Number(section.durationMinutes)) || Number(section.durationMinutes) < 1)) {
        return `Enter a duration for section ${section.name}.`;
      }
      for (const question of section.questions) {
        if (!clean(question.prompt) || !Array.isArray(question.options) || question.options.length < 2) {
          return `Every question in ${section.name} needs a prompt and at least two options.`;
        }
        const correct = Number(question.correctOptionIndex);
        if (!Number.isInteger(correct) || correct < 0 || correct >= question.options.length) {
          return `Choose the correct option for every question in ${section.name}.`;
        }
        if (!Number.isFinite(Number(question.marks)) || Number(question.marks) <= 0) {
          return `Question marks must be greater than zero in ${section.name}.`;
        }
      }
    }
  }
  if (paperClasses.size !== classNames.size) return 'Add a separate test paper for every scheduled class.';
  return '';
};

const examFromBody = (body, username, previous = {}) => ({
  title: clean(body.title),
  academicSession: clean(body.academicSession),
  status: body.status === 'published' ? 'published' : body.status === 'closed' ? 'closed' : 'draft',
  instructions: clean(body.instructions),
  classSchedules: body.classSchedules.map((schedule) => {
    const oldSchedule = previous.classSchedules?.find((item) => item.className === schedule.className);
    return {
      className: clean(schedule.className),
      startsAt: new Date(schedule.startsAt),
      endsAt: new Date(schedule.endsAt),
      enrollmentEndsAt: schedule.enrollmentEndsAt ? new Date(schedule.enrollmentEndsAt) : null,
      resultReleaseAt: schedule.resultReleaseAt ? new Date(schedule.resultReleaseAt) : null,
      resultsReleased: oldSchedule?.resultsReleased || false,
    };
  }),
  durationMode: body.durationMode,
  durationMinutes: Number(body.durationMinutes),
  sectionSwitchingEnabled: body.sectionSwitchingEnabled === true,
  classPapers: (body.classPapers || body.classSchedules.map((schedule) => ({
    className: schedule.className,
    sections: body.sections || [],
  }))).map((paper) => ({
    className: clean(paper.className),
    sections: paper.sections.map((section) => ({
      name: clean(section.name),
      durationMinutes: section.durationMinutes ? Number(section.durationMinutes) : null,
      questions: section.questions.map((question) => ({
        prompt: clean(question.prompt),
        options: question.options.map(clean),
        correctOptionIndex: Number(question.correctOptionIndex),
        marks: Number(question.marks),
      })),
    })),
  })),
  sections: [],
  updatedByUsername: username,
});

router.post('/admin/exams', async (request, response) => {
  const validation = validateExam(request.body);
  if (validation) {
    response.status(400).json({ message: validation });
    return;
  }
  const allowedClasses = new Set((await ScholarshipExamClass.find().select('name').lean()).map((item) => item.name));
  if (request.body.classSchedules.some((item) => !allowedClasses.has(item.className))) {
    response.status(400).json({ message: 'Choose only classes created in Scholarship Exam Management.' });
    return;
  }
  const exam = await ScholarshipExam.create({
    ...examFromBody(request.body, request.auth.username),
    createdByUsername: request.auth.username,
  });
  examUpdated();
  response.status(201).json({ examId: exam._id.toString() });
});

router.put('/admin/exams/:examId', async (request, response) => {
  if (!isValidObjectId(request.params.examId)) {
    response.status(400).json({ message: 'Invalid exam ID.' });
    return;
  }
  const validation = validateExam(request.body);
  if (validation) {
    response.status(400).json({ message: validation });
    return;
  }
  const exam = await ScholarshipExam.findById(request.params.examId);
  if (!exam) {
    response.status(404).json({ message: 'Exam not found.' });
    return;
  }
  if (await ScholarshipExamAttempt.exists({ examId: exam._id })) {
    response.status(409).json({ message: 'An exam paper cannot be changed after students have started it.' });
    return;
  }
  const allowedClasses = new Set((await ScholarshipExamClass.find().select('name').lean()).map((item) => item.name));
  if (request.body.classSchedules.some((item) => !allowedClasses.has(item.className))) {
    response.status(400).json({ message: 'Choose only classes created in Scholarship Exam Management.' });
    return;
  }
  const body = examFromBody(request.body, request.auth.username, exam);
  Object.assign(exam, body);
  await exam.save();
  examUpdated();
  response.json({ examId: exam._id.toString() });
});

router.delete('/admin/exams/:examId', async (request, response) => {
  if (!isValidObjectId(request.params.examId)) {
    response.status(400).json({ message: 'Invalid exam ID.' });
    return;
  }
  const exam = await ScholarshipExam.findById(request.params.examId);
  if (!exam) {
    response.status(404).json({ message: 'Exam not found.' });
    return;
  }
  await ScholarshipExamAttempt.deleteMany({ examId: exam._id });
  await ScholarshipExamEnrollment.deleteMany({ examId: exam._id });
  await exam.deleteOne();
  examUpdated();
  response.status(204).end();
});

router.get('/admin/students', async (request, response) => {
  response.set('Cache-Control', 'no-store');
  const filter = {};
  const className = clean(request.query.className);
  const search = clean(request.query.search);
  if (className) filter.className = className;
  if (search) {
    const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.$or = [
      { name: new RegExp(escaped, 'i') },
      { enrollmentNumber: new RegExp(escaped, 'i') },
      { email: new RegExp(escaped, 'i') },
      { mobile: new RegExp(escaped, 'i') },
    ];
  }
  const students = await ScholarshipStudent.find({ ...filter, isActive: true })
    .sort({ createdAt: -1 }).lean();
  response.json({ students: students.map(safeStudent) });
});

router.patch('/admin/students/:studentId', async (request, response) => {
  if (!isValidObjectId(request.params.studentId)) {
    response.status(400).json({ message: 'Invalid student ID.' });
    return;
  }

  const email = clean(request.body?.email).toLowerCase();
  const mobile = normalizeIndianMobile(request.body?.mobile);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    response.status(400).json({ message: 'Enter a valid email address.' });
    return;
  }
  if (!mobile) {
    response.status(400).json({ message: 'Enter a valid 10-digit Indian mobile number.' });
    return;
  }

  const student = await ScholarshipStudent.findOne({
    _id: request.params.studentId,
    isActive: true,
  }).select('_id familyId').lean();
  if (!student) {
    response.status(404).json({ message: 'Active student account not found.' });
    return;
  }

  const contactInUse = await ScholarshipStudent.exists({
    isActive: true,
    familyId: { $ne: student.familyId },
    $or: [{ email }, { mobile: { $in: indianMobileLookupValues(mobile) } }],
  });
  if (contactInUse) {
    response.status(409).json({ message: 'That email or mobile number is already linked to another family account.' });
    return;
  }

  await ScholarshipStudent.updateMany(
    { familyId: student.familyId, isActive: true },
    { $set: { email, mobile } }
  );
  const familyStudents = await ScholarshipStudent.find({
    familyId: student.familyId,
    isActive: true,
  }).sort({ enrollmentNumber: 1 }).lean();
  studentsUpdated(student.familyId);
  response.json({ students: familyStudents.map(safeStudent) });
});

router.delete('/admin/students/:studentId', async (request, response) => {
  if (!isValidObjectId(request.params.studentId)) {
    response.status(400).json({ message: 'Invalid student ID.' });
    return;
  }
  const student = await ScholarshipStudent.findOne({
    _id: request.params.studentId,
    isActive: true,
  }).select('+passwordHash');
  if (!student) {
    response.status(404).json({ message: 'Active student account not found.' });
    return;
  }
  const activeAttempt = await ScholarshipExamAttempt.exists({
    studentId: student._id,
    status: 'in_progress',
  });
  if (activeAttempt) {
    response.status(409).json({ message: 'This student has an exam in progress. Try again after it is submitted.' });
    return;
  }
  student.isActive = false;
  await student.save();
  studentsUpdated(student.familyId);
  examUpdated();
  response.status(204).end();
});

router.patch('/admin/exams/:examId/enrollment/:className', async (request, response) => {
  if (!isValidObjectId(request.params.examId)) {
    response.status(400).json({ message: 'Invalid exam ID.' });
    return;
  }
  const exam = await ScholarshipExam.findById(request.params.examId);
  if (!exam) {
    response.status(404).json({ message: 'Exam not found.' });
    return;
  }
  const schedule = exam.classSchedules.find((item) => item.className === request.params.className);
  if (!schedule) {
    response.status(404).json({ message: 'Exam schedule for this class was not found.' });
    return;
  }
  const enrollmentEndsAt = request.body.enrollmentEndsAt;
  if (enrollmentEndsAt === null || enrollmentEndsAt === '') {
    schedule.enrollmentEndsAt = null;
  } else {
    const parsedDeadline = Date.parse(enrollmentEndsAt);
    if (!Number.isFinite(parsedDeadline) || parsedDeadline > schedule.endsAt.getTime()) {
      response.status(400).json({ message: 'Set a valid enrollment deadline no later than the exam closing time, or leave it empty.' });
      return;
    }
    schedule.enrollmentEndsAt = new Date(parsedDeadline);
  }
  await exam.save();
  examUpdated();
  response.json({
    className: schedule.className,
    enrollmentEndsAt: schedule.enrollmentEndsAt?.toISOString() || null,
  });
});

router.patch('/admin/exams/:examId/results/:className', async (request, response) => {
  if (!isValidObjectId(request.params.examId)) {
    response.status(400).json({ message: 'Invalid exam ID.' });
    return;
  }
  const exam = await ScholarshipExam.findById(request.params.examId);
  if (!exam) {
    response.status(404).json({ message: 'Exam not found.' });
    return;
  }
  const schedule = exam.classSchedules.find((item) => item.className === request.params.className);
  if (!schedule) {
    response.status(404).json({ message: 'Exam schedule for this class was not found.' });
    return;
  }
  schedule.resultsReleased = request.body.resultsReleased === true;
  await exam.save();
  examUpdated();
  response.json({ className: schedule.className, resultsReleased: schedule.resultsReleased });
});

router.get('/admin/exams/:examId/enrollments/:className', async (request, response) => {
  if (!isValidObjectId(request.params.examId)) {
    response.status(400).json({ message: 'Invalid exam ID.' });
    return;
  }
  const exam = await ScholarshipExam.findById(request.params.examId).lean();
  if (!exam) {
    response.status(404).json({ message: 'Exam not found.' });
    return;
  }
  const className = request.params.className;
  if (!exam.classSchedules.some((schedule) => schedule.className === className)) {
    response.status(404).json({ message: 'Exam schedule for this class was not found.' });
    return;
  }
  const enrollments = await ScholarshipExamEnrollment.find({ examId: exam._id, className })
    .sort({ enrolledAt: -1 })
    .lean();
  const students = await ScholarshipStudent.find({
    _id: { $in: enrollments.map((enrollment) => enrollment.studentId) },
  }).lean();
  const studentById = new Map(students.map((student) => [student._id.toString(), student]));
  response.json({
    enrollments: enrollments.flatMap((enrollment) => {
      const student = studentById.get(enrollment.studentId.toString());
      if (!student) return [];
      return [{
        id: enrollment._id.toString(),
        enrolledAt: enrollment.enrolledAt.toISOString(),
        student: safeStudent(student),
      }];
    }),
  });
});

router.get('/admin/exams/:examId/attempts/:className', async (request, response) => {
  if (!isValidObjectId(request.params.examId)) {
    response.status(400).json({ message: 'Invalid exam ID.' });
    return;
  }
  const exam = await ScholarshipExam.findById(request.params.examId).lean();
  if (!exam) {
    response.status(404).json({ message: 'Exam not found.' });
    return;
  }
  const className = request.params.className;
  if (!exam.classSchedules.some((schedule) => schedule.className === className)) {
    response.status(404).json({ message: 'Exam schedule for this class was not found.' });
    return;
  }
  const attempts = await ScholarshipExamAttempt.find({ examId: exam._id, className })
    .sort({ startedAt: -1 })
    .lean();
  const students = await ScholarshipStudent.find({
    _id: { $in: attempts.map((attempt) => attempt.studentId) },
  }).lean();
  const studentById = new Map(students.map((student) => [student._id.toString(), student]));
  response.json({
    attempts: attempts.flatMap((attempt) => {
      const student = studentById.get(attempt.studentId.toString());
      if (!student) return [];
      return [{
        id: attempt._id.toString(),
        status: attempt.status,
        startedAt: attempt.startedAt.toISOString(),
        submittedAt: attempt.submittedAt?.toISOString() || null,
        score: attempt.score,
        totalMarks: attempt.totalMarks,
        percentage: attempt.status === 'submitted' && attempt.totalMarks
          ? Math.round((attempt.score / attempt.totalMarks) * 10000) / 100
          : null,
        student: safeStudent(student),
      }];
    }),
  });
});

router.get('/admin/exams/:examId/results/:className', async (request, response) => {
  if (!isValidObjectId(request.params.examId)) {
    response.status(400).json({ message: 'Invalid exam ID.' });
    return;
  }
  const exam = await ScholarshipExam.findById(request.params.examId).lean();
  if (!exam) {
    response.status(404).json({ message: 'Exam not found.' });
    return;
  }
  const className = request.params.className;
  const [enrollments, attempts] = await Promise.all([
    ScholarshipExamEnrollment.find({ examId: exam._id, className }).lean(),
    ScholarshipExamAttempt.find({ examId: exam._id, className }).lean(),
  ]);
  const studentIds = [...new Set([
    ...enrollments.map((enrollment) => enrollment.studentId.toString()),
    ...attempts.map((attempt) => attempt.studentId.toString()),
  ])];
  const students = await ScholarshipStudent.find({ _id: { $in: studentIds } }).sort({ name: 1 }).lean();
  const enrollmentByNumber = new Map(enrollments.map((enrollment) => [enrollment.enrollmentNumber, enrollment]));
  const attemptByEnrollment = new Map(attempts.map((attempt) => [attempt.enrollmentNumber, attempt]));
  response.json({
    students: students.map((student) => {
      const attempt = attemptByEnrollment.get(student.enrollmentNumber);
      const enrollment = enrollmentByNumber.get(student.enrollmentNumber);
      return {
        student: safeStudent(student),
        enrolledAt: enrollment?.enrolledAt?.toISOString() || null,
        status: attempt?.status || 'not_started',
        score: attempt?.status === 'submitted' ? attempt.score : null,
        totalMarks: attempt?.status === 'submitted' ? attempt.totalMarks : null,
        percentage: attempt?.status === 'submitted' && attempt.totalMarks
          ? Math.round((attempt.score / attempt.totalMarks) * 10000) / 100
          : null,
        attempt: attempt ? {
          id: attempt._id.toString(),
          startedAt: attempt.startedAt,
          submittedAt: attempt.submittedAt,
          sectionTimings: attempt.sectionTimings,
          answers: attempt.answers,
        } : null,
      };
    }),
    sections: sectionsForClass(exam, className).map((section) => ({
      id: section._id.toString(),
      name: section.name,
      questions: section.questions.map((question) => ({
        id: question._id.toString(),
        prompt: question.prompt,
        options: question.options,
        correctOptionIndex: question.correctOptionIndex,
        marks: question.marks,
      })),
    })),
  });
});

router.get('/admin/attempts/:attemptId', async (request, response) => {
  if (!isValidObjectId(request.params.attemptId)) {
    response.status(400).json({ message: 'Invalid exam attempt.' });
    return;
  }
  const attempt = await ScholarshipExamAttempt.findById(request.params.attemptId).lean();
  if (!attempt) {
    response.status(404).json({ message: 'Exam attempt not found.' });
    return;
  }
  const exam = await ScholarshipExam.findById(attempt.examId).lean();
  const student = await ScholarshipStudent.findById(attempt.studentId).lean();
  if (!exam || !student) {
    response.status(404).json({ message: 'Exam or student record not found.' });
    return;
  }
  const answers = new Map(attempt.answers.map((answer) => [
    answer.questionId.toString(),
    answer.selectedOptionIndex,
  ]));
  const sections = sectionsForClass(exam, attempt.className);
  const sectionTime = completedSectionElapsedSeconds(sections, attempt.sectionTimings);
  response.json({
    student: safeStudent(student),
    score: attempt.score,
    totalMarks: attempt.totalMarks,
    percentage: attempt.totalMarks ? Math.round((attempt.score / attempt.totalMarks) * 10000) / 100 : null,
    startedAt: attempt.startedAt,
    submittedAt: attempt.submittedAt,
    sections: sections.map((section) => {
      return {
        name: section.name,
        elapsedSeconds: sectionTime[section._id.toString()] || 0,
        questions: section.questions.map((question) => {
          const selectedOptionIndex = answers.get(question._id.toString());
          return {
            prompt: question.prompt,
            options: question.options,
            selectedOptionIndex: selectedOptionIndex ?? null,
            correctOptionIndex: question.correctOptionIndex,
            isCorrect: selectedOptionIndex === question.correctOptionIndex,
            marks: question.marks,
          };
        }),
      };
    }),
  });
});

export default router;
