import assert from 'node:assert/strict';
import test from 'node:test';
import {
  classNameRegex,
  getClassTeacherClassName,
  getTeacherClassNames,
  isAssignedClassTeacher,
  isValidDateKey,
  normalizeClassName,
  resolveClassName,
} from './teacherAccess.js';

test('teacher class scope combines assigned, allotted, and subject classes without duplicates', () => {
  const auth = {
    allottedClasses: ['Class 6', 'Class 7'],
    assignedClassTeacherFor: 'Class 8',
    teacherProfile: {
      isClassTeacher: 'Yes',
      assignedClassTeacherFor: 'Class 8',
      classAssignments: [{ className: ' class 7 ' }, { className: 'Class 9' }],
    },
  };

  assert.deepEqual(getTeacherClassNames(auth), ['Class 6', 'Class 7', 'Class 8', 'Class 9']);
  assert.equal(getClassTeacherClassName(auth), 'Class 8');
  assert.equal(resolveClassName(getTeacherClassNames(auth), ' CLASS 8 '), 'Class 8');
  assert.equal(isAssignedClassTeacher(auth, ' class 8 '), true);
  assert.equal(isAssignedClassTeacher(auth, 'Class 9'), false);
  assert.equal(
    getClassTeacherClassName({ assignedClassTeacherFor: 'Class 8', teacherProfile: { isClassTeacher: 'No' } }),
    ''
  );
});

test('class normalization and database regex matching are case-insensitive and escaped', () => {
  assert.equal(normalizeClassName(' Class 1 '), 'class 1');
  assert.equal(classNameRegex('Class 1').test(' class 1 '), true);
  assert.equal(classNameRegex('Class.1').test('ClassX1'), false);
});

test('attendance date keys reject invalid and impossible calendar dates', () => {
  assert.equal(isValidDateKey('2026-12-05'), true);
  assert.equal(isValidDateKey('2026-02-30'), false);
  assert.equal(isValidDateKey('05-12-2026'), false);
});
