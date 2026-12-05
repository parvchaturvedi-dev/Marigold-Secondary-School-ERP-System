export const saveScholarshipStudentSession = (
  request,
  response,
  scholarshipStudent,
  payload,
  statusCode = 200
) => {
  request.session.scholarshipStudent = scholarshipStudent;
  request.session.save((saveError) => {
    if (saveError) {
      console.error('[scholarship-session-save]', {
        name: saveError.name,
        code: saveError.code,
      });
      response.status(500).json({
        message: 'Could not save your exam session. Please sign in again with your enrollment number.',
      });
      return;
    }

    console.info('[scholarship-session] Student session persisted', {
      hasSessionId: Boolean(request.sessionID),
      hasSelectedEnrollment: Boolean(scholarshipStudent.enrollmentNumber),
    });
    response.status(statusCode).json(payload);
  });
};
