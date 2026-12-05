import assert from 'node:assert/strict';
import test from 'node:test';
import {
  completedSectionElapsedSeconds,
  isScholarshipEnrollmentOpen,
  isScholarshipResultReleased,
  scoreScholarshipAttempt,
  sectionsForClass,
  shouldShowScholarshipExam,
  toStudentPaper,
} from './scholarshipExamLogic.js';

const makeSection = (id, correctOptionIndex = 0) => ({
  _id: id,
  name: `Section ${id}`,
  durationMinutes: 10,
  questions: [{
    _id: `question-${id}`,
    prompt: 'Question',
    options: ['A', 'B'],
    correctOptionIndex,
    marks: 2,
  }],
});

test('selects the paper assigned to the student class', () => {
  const classFiveSection = makeSection('class-five');
  const classSixSection = makeSection('class-six');
  const exam = {
    sections: [makeSection('legacy')],
    classPapers: [
      { className: 'Class 5', sections: [classFiveSection] },
      { className: 'Class 6', sections: [classSixSection] },
    ],
  };

  assert.deepEqual(sectionsForClass(exam, 'Class 5'), [classFiveSection]);
  assert.deepEqual(sectionsForClass(exam, 'Class 6'), [classSixSection]);
});

test('student test papers never contain answer-key fields', () => {
  const paper = toStudentPaper([makeSection('student-paper')]);
  assert.deepEqual(paper[0].questions[0], {
    id: 'question-student-paper',
    prompt: 'Question',
    options: ['A', 'B'],
    marks: 2,
  });
  assert.equal('correctOptionIndex' in paper[0].questions[0], false);
});

test('score counts only exact correct answers and returns maximum marks', () => {
  const sections = [makeSection('first', 0), makeSection('second', 1)];
  const result = scoreScholarshipAttempt(sections, [
    { questionId: 'question-first', selectedOptionIndex: 0 },
    { questionId: 'question-second', selectedOptionIndex: 0 },
  ]);
  assert.deepEqual(result, { score: 2, totalMarks: 4 });
});

test('completed section time accumulates across section switches', () => {
  const sections = [{ _id: { toString: () => 'section-a' } }, { _id: { toString: () => 'section-b' } }];
  const timings = [
    { sectionId: { toString: () => 'section-a' }, endedAt: new Date(), elapsedSeconds: 30 },
    { sectionId: { toString: () => 'section-b' }, endedAt: null, elapsedSeconds: 0 },
    { sectionId: { toString: () => 'section-a' }, endedAt: new Date(), elapsedSeconds: 45 },
  ];

  assert.deepEqual(completedSectionElapsedSeconds(sections, timings), {
    'section-a': 75,
    'section-b': 0,
  });
});

test('class results require an admin release and respect the scheduled release time', () => {
  const releaseAt = new Date('2027-01-01T10:00:00.000Z');
  assert.equal(isScholarshipResultReleased({ resultsReleased: false, resultReleaseAt: releaseAt }, releaseAt.getTime()), false);
  assert.equal(isScholarshipResultReleased({ resultsReleased: true, resultReleaseAt: releaseAt }, releaseAt.getTime() - 1), false);
  assert.equal(isScholarshipResultReleased({ resultsReleased: true, resultReleaseAt: releaseAt }, releaseAt.getTime()), true);
});

test('enrollment stays open through exam close when no enrollment deadline is set', () => {
  const schedule = {
    startsAt: new Date('2026-12-01T10:00:00.000Z'),
    endsAt: new Date('2026-12-01T12:00:00.000Z'),
    enrollmentEndsAt: null,
  };

  assert.equal(isScholarshipEnrollmentOpen(schedule, new Date('2026-12-01T11:59:59.000Z').getTime()), true);
  assert.equal(isScholarshipEnrollmentOpen(schedule, new Date('2026-12-01T12:00:01.000Z').getTime()), false);
});

test('enrollment deadline closes registration but enrolled or attempted students retain exam visibility', () => {
  const schedule = {
    startsAt: new Date('2026-12-01T10:00:00.000Z'),
    endsAt: new Date('2026-12-01T12:00:00.000Z'),
    enrollmentEndsAt: new Date('2026-12-01T11:00:00.000Z'),
  };
  const afterEnrollment = new Date('2026-12-01T11:30:00.000Z').getTime();

  assert.equal(isScholarshipEnrollmentOpen(schedule, afterEnrollment), false);
  assert.equal(shouldShowScholarshipExam(schedule, false, false, afterEnrollment), false);
  assert.equal(shouldShowScholarshipExam(schedule, true, false, afterEnrollment), true);
  assert.equal(shouldShowScholarshipExam(schedule, false, true, afterEnrollment), true);
  assert.equal(shouldShowScholarshipExam(schedule, true, false, new Date('2026-12-01T12:00:01.000Z').getTime()), false);
  assert.equal(shouldShowScholarshipExam(schedule, false, true, new Date('2026-12-01T12:00:01.000Z').getTime()), true);
});
