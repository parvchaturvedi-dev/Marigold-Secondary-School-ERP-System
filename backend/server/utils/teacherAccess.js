const assignmentClassName = (assignment = {}) =>
  assignment.className || assignment.class || assignment.targetClass || '';

export const normalizeClassName = (value) => String(value || '').trim().toLowerCase();

export const getTeacherClassNames = (auth = {}) => {
  const assignments = Array.isArray(auth.teacherProfile?.classAssignments)
    ? auth.teacherProfile.classAssignments
    : [];
  const classes = new Map();

  [
    ...(Array.isArray(auth.allottedClasses) ? auth.allottedClasses : []),
    auth.assignedClassTeacherFor,
    auth.teacherProfile?.assignedClassTeacherFor,
    ...assignments.map(assignmentClassName),
  ].forEach((value) => {
    const className = String(value || '').trim();
    const key = normalizeClassName(className);
    if (key && !classes.has(key)) classes.set(key, className);
  });

  return [...classes.values()];
};

export const getClassTeacherClassName = (auth = {}) => {
  if (auth.teacherProfile?.isClassTeacher !== 'Yes') return '';
  return String(
    auth.teacherProfile.assignedClassTeacherFor || auth.assignedClassTeacherFor || ''
  ).trim();
};

export const isAssignedClassTeacher = (auth, requestedClassName) => {
  const assignedClass = getClassTeacherClassName(auth);
  return Boolean(
    assignedClass &&
      requestedClassName &&
      normalizeClassName(assignedClass) === normalizeClassName(requestedClassName)
  );
};

export const resolveClassName = (classNames, requestedClassName) => {
  const key = normalizeClassName(requestedClassName);
  if (!key) return '';
  return classNames.find((className) => normalizeClassName(className) === key) || '';
};

export const classNameRegex = (className) => {
  const escaped = String(className || '').trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`^\\s*${escaped}\\s*$`, 'i');
};

export const isValidDateKey = (value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};
