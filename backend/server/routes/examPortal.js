import express from 'express';
import mongoose from 'mongoose';
import ExamPortalProgram from '../models/ExamPortalProgram.js';
import ExamPortalRegistration from '../models/ExamPortalRegistration.js';
import { isMongoConnected } from '../db.js';
import { emitRealtimeEvent } from '../realtime.js';
import { requireRole } from '../middleware/auth.js';

const router = express.Router();
const PROGRAM_CATEGORIES = ['school_exam', 'scholarship', 'city_competition'];
const PROGRAM_STATUSES = ['draft', 'upcoming', 'registration_open', 'in_progress', 'completed'];
const REGISTRATION_STATUSES = ['registered', 'confirmed', 'attended', 'withdrawn'];
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const ensureMongo = (_request, response, next) => {
  if (!isMongoConnected()) {
    response.status(503).json({
      message: 'Data service is not connected. Please restart the API server or contact support.',
    });
    return;
  }
  next();
};

const isValidDate = (value) => {
  if (!DATE_PATTERN.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

const normalizeProgram = (body = {}) => ({
  code: String(body.code || '').trim().toUpperCase(),
  title: String(body.title || '').trim(),
  category: String(body.category || ''),
  status: String(body.status || 'draft'),
  academicSession: String(body.academicSession || '').trim(),
  startDate: String(body.startDate || '').trim(),
  endDate: String(body.endDate || '').trim(),
  registrationDeadline: String(body.registrationDeadline || '').trim(),
  venue: String(body.venue || '').trim(),
  eligibleClasses: Array.isArray(body.eligibleClasses)
    ? [...new Set(body.eligibleClasses.map((value) => String(value).trim()).filter(Boolean))]
    : [],
  capacity: Number(body.capacity),
  fee: Number(body.fee),
  description: String(body.description || '').trim(),
  coordinator: String(body.coordinator || '').trim(),
});

const validateProgram = (program) => {
  if (!/^[A-Z0-9][A-Z0-9-]{2,19}$/.test(program.code)) {
    return 'Program code must be 3–20 characters and contain only letters, numbers, and hyphens.';
  }
  if (!PROGRAM_CATEGORIES.includes(program.category)) return 'Choose a valid program category.';
  if (!PROGRAM_STATUSES.includes(program.status)) return 'Choose a valid program status.';
  if (!isValidDate(program.startDate) || !isValidDate(program.endDate)) {
    return 'Enter valid start and end dates in YYYY-MM-DD format.';
  }
  if (program.endDate < program.startDate) return 'End date cannot be before the start date.';
  if (program.registrationDeadline && !isValidDate(program.registrationDeadline)) {
    return 'Enter a valid registration deadline in YYYY-MM-DD format.';
  }
  if (program.registrationDeadline && program.registrationDeadline > program.startDate) {
    return 'Registration deadline cannot be after the program starts.';
  }
  if (!Number.isInteger(program.capacity) || program.capacity < 0) {
    return 'Capacity must be a non-negative whole number (0 means unlimited).';
  }
  if (!Number.isFinite(program.fee) || program.fee < 0) return 'Fee must be zero or more.';
  return '';
};

const toProgramPayload = async (program) => ({
  id: program._id.toString(),
  code: program.code,
  title: program.title,
  category: program.category,
  status: program.status,
  academicSession: program.academicSession,
  startDate: program.startDate,
  endDate: program.endDate,
  registrationDeadline: program.registrationDeadline,
  venue: program.venue,
  eligibleClasses: program.eligibleClasses,
  capacity: program.capacity,
  fee: program.fee,
  description: program.description,
  coordinator: program.coordinator,
  createdByUsername: program.createdByUsername,
  updatedByUsername: program.updatedByUsername,
  createdAt: program.createdAt?.toISOString(),
  updatedAt: program.updatedAt?.toISOString(),
  registrationCount: await ExamPortalRegistration.countDocuments({
    programId: program._id,
    status: { $ne: 'withdrawn' },
  }),
});

const toRegistrationPayload = (registration) => ({
  id: registration._id.toString(),
  programId: registration.programId.toString(),
  admissionNumber: registration.admissionNumber,
  studentName: registration.studentName,
  className: registration.className,
  guardianName: registration.guardianName,
  contactPhone: registration.contactPhone,
  status: registration.status,
  score: registration.score,
  result: registration.result,
  registeredByUsername: registration.registeredByUsername,
  createdAt: registration.createdAt?.toISOString(),
  updatedAt: registration.updatedAt?.toISOString(),
});

const emitUpdated = () => emitRealtimeEvent('mgps-erp-exam-portal-updated');
const isDuplicateKey = (error) => error?.code === 11000 || error?.code === '23505';
const validId = (id) => mongoose.isValidObjectId(id);

router.use(ensureMongo);

router.get('/programs', requireRole('admin', 'clerk', 'teacher', 'student'), async (request, response) => {
  const filters = {};
  if (PROGRAM_CATEGORIES.includes(request.query.category)) filters.category = request.query.category;
  if (PROGRAM_STATUSES.includes(request.query.status)) filters.status = request.query.status;
  const search = String(request.query.search || '').trim();
  if (search) {
    const escapedSearch = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const searchPattern = new RegExp(escapedSearch, 'i');
    filters.$or = [
      { title: searchPattern },
      { code: searchPattern },
      { venue: searchPattern },
    ];
  }

  const programs = await ExamPortalProgram.find(filters).sort({ startDate: 1, createdAt: -1 }).lean();
  response.json({ programs: await Promise.all(programs.map(toProgramPayload)) });
});

router.get('/programs/:programId', requireRole('admin', 'clerk', 'teacher', 'student'), async (request, response) => {
  if (!validId(request.params.programId)) {
    response.status(400).json({ message: 'Invalid program ID.' });
    return;
  }
  const program = await ExamPortalProgram.findById(request.params.programId).lean();
  if (!program) {
    response.status(404).json({ message: 'Program not found.' });
    return;
  }
  response.json({ program: await toProgramPayload(program) });
});

router.post('/programs', requireRole('admin', 'clerk'), async (request, response) => {
  const payload = normalizeProgram(request.body);
  const validationMessage = validateProgram(payload);
  if (validationMessage) {
    response.status(400).json({ message: validationMessage });
    return;
  }

  try {
    const program = await ExamPortalProgram.create({
      ...payload,
      createdByUsername: request.auth.username,
      updatedByUsername: request.auth.username,
    });
    emitUpdated();
    response.status(201).json({ program: await toProgramPayload(program) });
  } catch (error) {
    if (isDuplicateKey(error)) {
      response.status(409).json({ message: 'A program with this code already exists.' });
      return;
    }
    if (error.name === 'ValidationError') {
      response.status(400).json({ message: error.message });
      return;
    }
    throw error;
  }
});

router.put('/programs/:programId', requireRole('admin', 'clerk'), async (request, response) => {
  if (!validId(request.params.programId)) {
    response.status(400).json({ message: 'Invalid program ID.' });
    return;
  }
  const payload = normalizeProgram(request.body);
  const validationMessage = validateProgram(payload);
  if (validationMessage) {
    response.status(400).json({ message: validationMessage });
    return;
  }

  try {
    const program = await ExamPortalProgram.findByIdAndUpdate(
      request.params.programId,
      { ...payload, updatedByUsername: request.auth.username },
      { new: true, runValidators: true }
    );
    if (!program) {
      response.status(404).json({ message: 'Program not found.' });
      return;
    }
    emitUpdated();
    response.json({ program: await toProgramPayload(program) });
  } catch (error) {
    if (isDuplicateKey(error)) {
      response.status(409).json({ message: 'A program with this code already exists.' });
      return;
    }
    if (error.name === 'ValidationError') {
      response.status(400).json({ message: error.message });
      return;
    }
    throw error;
  }
});

router.delete('/programs/:programId', requireRole('admin', 'clerk'), async (request, response) => {
  if (!validId(request.params.programId)) {
    response.status(400).json({ message: 'Invalid program ID.' });
    return;
  }
  const registrationCount = await ExamPortalRegistration.countDocuments({
    programId: request.params.programId,
  });
  if (registrationCount > 0) {
    response.status(409).json({
      message: 'This program has registrations. Withdraw or retain them before deleting the program.',
    });
    return;
  }
  const program = await ExamPortalProgram.findByIdAndDelete(request.params.programId);
  if (!program) {
    response.status(404).json({ message: 'Program not found.' });
    return;
  }
  emitUpdated();
  response.status(204).end();
});

router.get(
  '/programs/:programId/registrations',
  requireRole('admin', 'clerk'),
  async (request, response) => {
    if (!validId(request.params.programId)) {
      response.status(400).json({ message: 'Invalid program ID.' });
      return;
    }
    const program = await ExamPortalProgram.findById(request.params.programId).lean();
    if (!program) {
      response.status(404).json({ message: 'Program not found.' });
      return;
    }
    const registrations = await ExamPortalRegistration.find({
      programId: request.params.programId,
    }).sort({ createdAt: -1 }).lean();
    response.json({ registrations: registrations.map(toRegistrationPayload) });
  }
);

router.post(
  '/programs/:programId/registrations',
  requireRole('admin', 'clerk'),
  async (request, response) => {
    if (!validId(request.params.programId)) {
      response.status(400).json({ message: 'Invalid program ID.' });
      return;
    }
    const program = await ExamPortalProgram.findById(request.params.programId);
    if (!program) {
      response.status(404).json({ message: 'Program not found.' });
      return;
    }
    if (program.status !== 'registration_open') {
      response.status(409).json({ message: 'Registrations are not open for this program.' });
      return;
    }
    if (program.registrationDeadline && program.registrationDeadline < new Date().toISOString().slice(0, 10)) {
      response.status(409).json({ message: 'The registration deadline for this program has passed.' });
      return;
    }
    const admissionNumber = String(request.body.admissionNumber || '').trim().toUpperCase();
    const studentName = String(request.body.studentName || '').trim();
    const className = String(request.body.className || '').trim();
    if (!admissionNumber || !studentName || !className) {
      response.status(400).json({ message: 'Admission number, student name, and class are required.' });
      return;
    }
    if (!program.eligibleClasses.includes(className)) {
      response.status(400).json({ message: 'This student’s class is not eligible for the program.' });
      return;
    }
    const activeCount = await ExamPortalRegistration.countDocuments({
      programId: program._id,
      status: { $ne: 'withdrawn' },
    });
    if (program.capacity > 0 && activeCount >= program.capacity) {
      response.status(409).json({ message: 'The registration capacity for this program has been reached.' });
      return;
    }

    try {
      const registration = await ExamPortalRegistration.create({
        programId: program._id,
        admissionNumber,
        studentName,
        className,
        guardianName: String(request.body.guardianName || '').trim(),
        contactPhone: String(request.body.contactPhone || '').trim(),
        registeredByUsername: request.auth.username,
      });
      emitUpdated();
      response.status(201).json({ registration: toRegistrationPayload(registration) });
    } catch (error) {
      if (isDuplicateKey(error)) {
        response.status(409).json({ message: 'This student is already registered for this program.' });
        return;
      }
      if (error.name === 'ValidationError') {
        response.status(400).json({ message: error.message });
        return;
      }
      throw error;
    }
  }
);

router.patch(
  '/programs/:programId/registrations/:registrationId',
  requireRole('admin', 'clerk'),
  async (request, response) => {
    if (!validId(request.params.programId) || !validId(request.params.registrationId)) {
      response.status(400).json({ message: 'Invalid program or registration ID.' });
      return;
    }
    const payload = {};
    if (request.body.status !== undefined) {
      if (!REGISTRATION_STATUSES.includes(request.body.status)) {
        response.status(400).json({ message: 'Choose a valid registration status.' });
        return;
      }
      payload.status = request.body.status;
    }
    if (request.body.score !== undefined) {
      if (request.body.score === null || request.body.score === '') {
        payload.score = null;
      } else {
        const score = Number(request.body.score);
        if (!Number.isFinite(score) || score < 0 || score > 100) {
          response.status(400).json({ message: 'Score must be between 0 and 100.' });
          return;
        }
        payload.score = score;
      }
    }
    if (request.body.result !== undefined) {
      payload.result = String(request.body.result || '').trim();
    }
    if (!Object.keys(payload).length) {
      response.status(400).json({ message: 'Provide a status, score, or result to update.' });
      return;
    }

    try {
      const registration = await ExamPortalRegistration.findOneAndUpdate(
        { _id: request.params.registrationId, programId: request.params.programId },
        payload,
        { new: true, runValidators: true }
      );
      if (!registration) {
        response.status(404).json({ message: 'Registration not found.' });
        return;
      }
      emitUpdated();
      response.json({ registration: toRegistrationPayload(registration) });
    } catch (error) {
      if (error.name === 'ValidationError') {
        response.status(400).json({ message: error.message });
        return;
      }
      throw error;
    }
  }
);

router.delete(
  '/programs/:programId/registrations/:registrationId',
  requireRole('admin', 'clerk'),
  async (request, response) => {
    if (!validId(request.params.programId) || !validId(request.params.registrationId)) {
      response.status(400).json({ message: 'Invalid program or registration ID.' });
      return;
    }
    const registration = await ExamPortalRegistration.findOneAndDelete({
      _id: request.params.registrationId,
      programId: request.params.programId,
    });
    if (!registration) {
      response.status(404).json({ message: 'Registration not found.' });
      return;
    }
    emitUpdated();
    response.status(204).end();
  }
);

export default router;
