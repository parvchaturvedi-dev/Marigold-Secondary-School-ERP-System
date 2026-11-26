import { randomUUID } from 'node:crypto';
import express from 'express';
import { getPostgresPool } from '../db.js';
import { requireRole } from '../middleware/auth.js';

const router = express.Router();
const publicRouter = express.Router();
const resultClasses = new Set(['Class 5', 'Class 8', 'Class 10']);
const photoPattern = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const normalizeResult = (body = {}) => ({
  academicSession: String(body.academicSession || '').trim(),
  className: String(body.className || '').trim(),
  studentName: String(body.studentName || '').trim(),
  photoDataUrl: String(body.photoDataUrl || '').trim(),
  percentage:
    body.percentage == null || String(body.percentage).trim() === ''
      ? Number.NaN
      : Number(body.percentage),
  recordsVerified: body.recordsVerified === true,
  guardianConsent: body.guardianConsent === true,
});

const hasValidPhotoContent = (photoDataUrl) => {
  if (!photoPattern.test(photoDataUrl)) return false;
  const [header, encodedData] = photoDataUrl.split(',', 2);
  const bytes = Buffer.from(encodedData, 'base64');
  if (!bytes.length || bytes.length > 2_000_000) return false;

  if (header.startsWith('data:image/jpeg;')) {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (header.startsWith('data:image/png;')) {
    return bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  }
  if (header.startsWith('data:image/webp;')) {
    return bytes.toString('ascii', 0, 4) === 'RIFF' &&
      bytes.toString('ascii', 8, 12) === 'WEBP';
  }
  return false;
};

const validateResult = (result) => {
  if (!result.academicSession || result.academicSession.length > 32) {
    return 'Enter an academic session between 1 and 32 characters.';
  }
  if (!resultClasses.has(result.className)) {
    return 'Choose Class 5, Class 8, or Class 10.';
  }
  if (!result.studentName || result.studentName.length > 120) {
    return 'Enter a student name between 1 and 120 characters.';
  }
  if (
    !hasValidPhotoContent(result.photoDataUrl) ||
    Buffer.byteLength(result.photoDataUrl, 'utf8') > 2_800_000
  ) {
    return 'Upload a JPEG, PNG, or WebP photo smaller than 2 MB.';
  }
  if (!Number.isFinite(result.percentage) || result.percentage < 0 || result.percentage > 100) {
    return 'Enter a percentage from 0 to 100.';
  }
  return '';
};

const toStaffResult = (row) => ({
  id: row.id,
  academicSession: row.academic_session,
  className: row.class_name,
  studentName: row.student_name,
  photoDataUrl: row.photo_data_url,
  percentage: Number(row.percentage),
  recordsVerified: row.records_verified,
  guardianConsent: row.guardian_consent,
  createdBy: row.created_by_username,
  updatedBy: row.updated_by_username,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const publicResultColumns = `
  id,
  class_name AS "className",
  student_name AS "studentName",
  percentage
`;

const ensureAcademicSessions = async (queryable, currentSession) => {
  const discovered = await queryable.query(
    `SELECT DISTINCT academic_session AS session_name
     FROM public.web_results
     UNION
     SELECT $1::text AS session_name
     WHERE $1::text <> ''
     ORDER BY session_name DESC`,
    [currentSession]
  );

  for (const { session_name: sessionName } of discovered.rows) {
    await queryable.query(
      `INSERT INTO public.web_result_sessions (
         session_name, display_order, created_by_username
       )
       SELECT $1, COALESCE(MAX(display_order), -1) + 1, 'system'
       FROM public.web_result_sessions
       ON CONFLICT (session_name) DO NOTHING`,
      [sessionName]
    );
  }
};

const getOrderedSessions = async (queryable, currentSession) => {
  await ensureAcademicSessions(queryable, currentSession);
  const result = await queryable.query(
    `SELECT session_name
     FROM public.web_result_sessions
     ORDER BY display_order, session_name DESC`
  );
  const sessions = result.rows.map((row) => row.session_name);
  return currentSession
    ? [currentSession, ...sessions.filter((name) => name !== currentSession)]
    : sessions;
};

router.get('/', requireRole('admin', 'clerk'), async (request, response, next) => {
  const requestedSession = request.query.session;
  const requestedClass = request.query.className;
  if (
    (requestedSession !== undefined &&
      (typeof requestedSession !== 'string' ||
        (requestedSession !== 'all' && requestedSession.length > 32))) ||
    (requestedClass !== undefined &&
      (typeof requestedClass !== 'string' || !resultClasses.has(requestedClass)))
  ) {
    response.status(400).json({ message: 'Invalid session or board-class filter.' });
    return;
  }

  try {
    const pool = getPostgresPool();
    const current = await pool.query(
      'SELECT current_session_name FROM public.desktop_session_state WHERE id = 1'
    );
    const currentSession = current.rows[0]?.current_session_name || '';
    const sessions = await getOrderedSessions(pool, currentSession);
    const selectedSession =
      requestedSession === 'all' ? null : requestedSession || currentSession;
    const results = await pool.query(
      `SELECT * FROM public.web_results
       WHERE ($1::text IS NULL OR academic_session = $1)
         AND ($2::text IS NULL OR class_name = $2)
       ORDER BY class_name, student_name`,
      [selectedSession, requestedClass || null]
    );

    response.set('Cache-Control', 'no-store');
    response.json({
      currentSession,
      selectedSession: selectedSession || '',
      sessions,
      results: results.rows.map(toStaffResult),
    });
  } catch (error) {
    next(error);
  }
});

router.post('/sessions', requireRole('admin', 'clerk'), async (request, response, next) => {
  const sessionName = String(request.body?.sessionName || '').trim();
  if (!sessionName || sessionName.length > 32) {
    response.status(400).json({ message: 'Enter a session name between 1 and 32 characters.' });
    return;
  }

  const client = await getPostgresPool().connect();
  try {
    await client.query('BEGIN');
    await client.query('LOCK TABLE public.web_result_sessions IN EXCLUSIVE MODE');
    const current = await client.query(
      'SELECT current_session_name FROM public.desktop_session_state WHERE id = 1'
    );
    await ensureAcademicSessions(client, current.rows[0]?.current_session_name || '');
    const created = await client.query(
      `INSERT INTO public.web_result_sessions (
         session_name, display_order, created_by_username
       )
       SELECT $1, COALESCE(MAX(display_order), -1) + 1, $2
       FROM public.web_result_sessions
       ON CONFLICT (session_name) DO NOTHING
       RETURNING session_name`,
      [sessionName, request.auth.username]
    );
    if (!created.rows[0]) {
      await client.query('ROLLBACK');
      response.status(409).json({ message: 'That academic session already exists.' });
      return;
    }
    await client.query('COMMIT');

    const currentSession = current.rows[0]?.current_session_name || '';
    response.status(201).json({
      sessionName,
      sessions: await getOrderedSessions(getPostgresPool(), currentSession),
    });
  } catch (error) {
    await client.query('ROLLBACK');
    next(error);
  } finally {
    client.release();
  }
});

router.put('/sessions/order', requireRole('admin', 'clerk'), async (request, response, next) => {
  const orderedSessions = request.body?.sessions;
  if (
    !Array.isArray(orderedSessions) ||
    orderedSessions.some((name) => typeof name !== 'string' || !name.trim() || name.length > 32) ||
    new Set(orderedSessions).size !== orderedSessions.length
  ) {
    response.status(400).json({ message: 'Provide each academic session exactly once.' });
    return;
  }

  const client = await getPostgresPool().connect();
  try {
    await client.query('BEGIN');
    await client.query('LOCK TABLE public.web_result_sessions IN EXCLUSIVE MODE');
    const current = await client.query(
      'SELECT current_session_name FROM public.desktop_session_state WHERE id = 1'
    );
    const currentSession = current.rows[0]?.current_session_name || '';
    await ensureAcademicSessions(client, currentSession);
    const stored = await client.query(
      'SELECT session_name FROM public.web_result_sessions ORDER BY display_order, session_name DESC'
    );
    const storedSessions = stored.rows.map((row) => row.session_name);
    const requestedSessionSet = new Set(orderedSessions);
    const hasExactSessionSet =
      storedSessions.length === orderedSessions.length &&
      storedSessions.every((name) => requestedSessionSet.has(name));
    if (!hasExactSessionSet || (currentSession && orderedSessions[0] !== currentSession)) {
      await client.query('ROLLBACK');
      response.status(409).json({
        message: 'Session order changed. Refresh the list and try again.',
      });
      return;
    }

    for (const [index, name] of orderedSessions.entries()) {
      await client.query(
        `UPDATE public.web_result_sessions
         SET display_order = $2, updated_at = now()
         WHERE session_name = $1`,
        [name, index]
      );
    }
    await client.query('COMMIT');
    response.json({ sessions: orderedSessions });
  } catch (error) {
    await client.query('ROLLBACK');
    next(error);
  } finally {
    client.release();
  }
});

router.post('/', requireRole('admin', 'clerk'), async (request, response, next) => {
  const result = normalizeResult(request.body);
  const validationError = validateResult(result);
  if (validationError) {
    response.status(400).json({ message: validationError });
    return;
  }

  try {
    const insert = await getPostgresPool().query(
      `INSERT INTO public.web_results (
         id, academic_session, class_name, student_name, photo_data_url,
         percentage, records_verified, guardian_consent,
         created_by_username, updated_by_username
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9)
       RETURNING *`,
      [
        randomUUID(),
        result.academicSession,
        result.className,
        result.studentName,
        result.photoDataUrl,
        result.percentage,
        result.recordsVerified,
        result.guardianConsent,
        request.auth.username,
      ]
    );
    response.status(201).json({ result: toStaffResult(insert.rows[0]) });
  } catch (error) {
    next(error);
  }
});

router.put('/:id', requireRole('admin', 'clerk'), async (request, response, next) => {
  if (!UUID_PATTERN.test(request.params.id)) {
    response.status(400).json({ message: 'Invalid result record ID.' });
    return;
  }
  const result = normalizeResult(request.body);
  const validationError = validateResult(result);
  if (validationError) {
    response.status(400).json({ message: validationError });
    return;
  }

  try {
    const update = await getPostgresPool().query(
      `UPDATE public.web_results
       SET academic_session = $2, class_name = $3, student_name = $4,
           photo_data_url = $5, percentage = $6, records_verified = $7,
           guardian_consent = $8, updated_by_username = $9, updated_at = now()
       WHERE id = $1
       RETURNING *`,
      [
        request.params.id,
        result.academicSession,
        result.className,
        result.studentName,
        result.photoDataUrl,
        result.percentage,
        result.recordsVerified,
        result.guardianConsent,
        request.auth.username,
      ]
    );
    if (!update.rows[0]) {
      response.status(404).json({ message: 'Result record not found.' });
      return;
    }
    response.json({ result: toStaffResult(update.rows[0]) });
  } catch (error) {
    next(error);
  }
});

router.delete('/:id', requireRole('admin', 'clerk'), async (request, response, next) => {
  if (!UUID_PATTERN.test(request.params.id)) {
    response.status(400).json({ message: 'Invalid result record ID.' });
    return;
  }
  try {
    const deletion = await getPostgresPool().query(
      'DELETE FROM public.web_results WHERE id = $1 RETURNING id',
      [request.params.id]
    );
    if (!deletion.rows[0]) {
      response.status(404).json({ message: 'Result record not found.' });
      return;
    }
    response.status(204).end();
  } catch (error) {
    next(error);
  }
});

publicRouter.get('/', async (request, response, next) => {
  const requestedSession = request.query.session;
  const requestedClass = request.query.className;
  if (
    (requestedSession !== undefined &&
      (typeof requestedSession !== 'string' || requestedSession.length > 32)) ||
    (requestedClass !== undefined &&
      (typeof requestedClass !== 'string' || !resultClasses.has(requestedClass)))
  ) {
    response.status(400).json({ message: 'Invalid session or board-class filter.' });
    return;
  }

  try {
    const pool = getPostgresPool();
    const current = await pool.query(
      'SELECT current_session_name FROM public.desktop_session_state WHERE id = 1'
    );
    const currentSession = current.rows[0]?.current_session_name || '';
    await ensureAcademicSessions(pool, currentSession);
    const sessionName = (requestedSession || currentSession).trim();
    if (!sessionName || sessionName.length > 32) {
      response.status(400).json({ message: 'Invalid academic session.' });
      return;
    }
    const [sessions, results] = await Promise.all([
      pool.query(
        `SELECT DISTINCT result.academic_session,
           session.display_order
         FROM public.web_results AS result
         LEFT JOIN public.web_result_sessions AS session
           ON session.session_name = result.academic_session
         WHERE result.records_verified = TRUE AND result.guardian_consent = TRUE
         ORDER BY session.display_order NULLS LAST, result.academic_session DESC`
      ),
      pool.query(
        `SELECT ${publicResultColumns}
         FROM public.web_results
         WHERE academic_session = $1
           AND records_verified = TRUE
           AND guardian_consent = TRUE
           AND ($2::text IS NULL OR class_name = $2)
         ORDER BY percentage DESC, student_name`,
        [sessionName, requestedClass || null]
      ),
    ]);

    response.set('Cache-Control', 'public, max-age=60, s-maxage=60');
    response.json({
      currentSession,
      selectedSession: sessionName,
      sessions: [
        ...(currentSession ? [currentSession] : []),
        ...sessions.rows
          .map((row) => row.academic_session)
          .filter((name) => name !== currentSession),
      ],
      results: results.rows.map((row) => ({
        ...row,
        photoUrl: `/api/public/web-results/${row.id}/photo`,
      })),
    });
  } catch (error) {
    next(error);
  }
});

publicRouter.get('/:id/photo', async (request, response, next) => {
  if (!UUID_PATTERN.test(request.params.id)) {
    response.status(400).json({ message: 'Invalid result record ID.' });
    return;
  }
  try {
    const result = await getPostgresPool().query(
      `SELECT photo_data_url
       FROM public.web_results
       WHERE id = $1 AND records_verified = TRUE AND guardian_consent = TRUE`,
      [request.params.id]
    );
    const photoDataUrl = result.rows[0]?.photo_data_url;
    if (!photoDataUrl || !photoPattern.test(photoDataUrl)) {
      response.status(404).json({ message: 'Approved result photo not found.' });
      return;
    }

    const [header, encodedData] = photoDataUrl.split(',', 2);
    const mimeType = header.slice('data:'.length, header.indexOf(';'));
    response.set({
      'Cache-Control': 'public, max-age=60, s-maxage=60',
      'Content-Type': mimeType,
      'X-Content-Type-Options': 'nosniff',
    });
    response.send(Buffer.from(encodedData, 'base64'));
  } catch (error) {
    next(error);
  }
});

export { publicRouter as publicWebResultsRouter };
export default router;
