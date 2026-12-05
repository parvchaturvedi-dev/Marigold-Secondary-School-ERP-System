export const sectionsForClass = (exam, className) =>
  exam.classPapers?.find((paper) => paper.className === className)?.sections || exam.sections || [];

export const toStudentPaper = (sections = []) => sections.map((section) => ({
  id: section._id.toString(),
  name: section.name,
  durationMinutes: section.durationMinutes,
  questions: section.questions.map((question) => ({
    id: question._id.toString(),
    prompt: question.prompt,
    options: question.options,
    marks: question.marks,
  })),
}));

export const isScholarshipResultReleased = (schedule, now = Date.now()) =>
  schedule?.resultsReleased === true &&
  (!schedule.resultReleaseAt || new Date(schedule.resultReleaseAt).getTime() <= now);

export const isScholarshipEnrollmentOpen = (schedule, now = Date.now()) =>
  Boolean(schedule?.endsAt) &&
  now <= Math.min(
    new Date(schedule.enrollmentEndsAt || schedule.endsAt).getTime(),
    new Date(schedule.endsAt).getTime()
  );

export const shouldShowScholarshipExam = (schedule, isEnrolled, hasAttempt, now = Date.now()) =>
  hasAttempt ||
  isScholarshipEnrollmentOpen(schedule, now) ||
  (isEnrolled && schedule?.endsAt && now <= new Date(schedule.endsAt).getTime());

export const scoreScholarshipAttempt = (sections, answers) => {
  const answerByQuestion = new Map(
    answers.map((answer) => [answer.questionId.toString(), answer.selectedOptionIndex])
  );
  let score = 0;
  let totalMarks = 0;
  for (const section of sections) {
    for (const question of section.questions) {
      totalMarks += question.marks;
      if (answerByQuestion.get(question._id.toString()) === question.correctOptionIndex) {
        score += question.marks;
      }
    }
  }
  return {
    score: Math.round(score * 100) / 100,
    totalMarks: Math.round(totalMarks * 100) / 100,
  };
};

export const completedSectionElapsedSeconds = (sections, timings = []) =>
  Object.fromEntries(sections.map((section) => {
    const sectionId = section._id.toString();
    const elapsedSeconds = timings
      .filter((timing) => timing.endedAt && timing.sectionId.toString() === sectionId)
      .reduce((total, timing) => total + Math.max(0, Number(timing.elapsedSeconds) || 0), 0);
    return [sectionId, elapsedSeconds];
  }));
