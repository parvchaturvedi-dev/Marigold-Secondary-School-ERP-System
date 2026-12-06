import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { apiFetch } from '../../services/api';

const endpoint = '/scholarship-exams/admin';
const tabs = [
  ['dashboard', 'Dashboard'],
  ['management', 'Management'],
  ['paper', 'Test Paper'],
  ['signups', 'Signup List'],
  ['exam-enrollments', 'Exam Enrollments'],
  ['attempts', 'Exam Attempts'],
  ['results', 'Test Result'],
];
const examSteps = ['Exam details', 'Class schedule', 'Time setup', 'Test paper', 'Review'];

const emptyQuestion = () => ({
  prompt: '',
  optionsText: '',
  correctOptionIndex: 0,
  marks: 1,
});
const emptySection = () => ({ name: '', durationMinutes: 20, questions: [emptyQuestion()] });
const emptyExam = () => ({
  title: '',
  academicSession: `${new Date().getFullYear()}-${String(new Date().getFullYear() + 1).slice(-2)}`,
  status: 'draft',
  instructions: '',
  durationMode: 'whole_exam',
  durationMinutes: 60,
  sectionSwitchingEnabled: true,
  classSchedules: [],
  classPapers: [],
});
const localInputDate = (value) => {
  if (!value) return '';
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};
const asIso = (value) => (value ? new Date(value).toISOString() : null);
const durationLabel = (seconds = 0) => {
  const minutes = Math.floor(seconds / 60);
  return `${minutes}m ${seconds % 60}s`;
};
const formatStudentMobile = (value) => {
  const raw = String(value || '').trim();
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return `+91 ${digits.slice(2)}`;
  if (digits.length === 10) return `+91 ${digits}`;
  return raw || 'Not provided';
};

function Field({ label, children, className = '' }) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-slate-500">{label}</span>
      {children}
    </label>
  );
}

function ScholarshipExam() {
  const [activeTab, setActiveTab] = useState('dashboard');
  const [overview, setOverview] = useState({
    classes: [],
    exams: [],
    studentCount: 0,
    examEnrollmentCount: 0,
    attemptCount: 0,
    resetPasswordConfigured: false,
  });
  const [students, setStudents] = useState([]);
  const [examEnrollments, setExamEnrollments] = useState([]);
  const [examAttempts, setExamAttempts] = useState([]);
  const [enrollmentDeadlineDrafts, setEnrollmentDeadlineDrafts] = useState({});
  const [savingEnrollmentDeadline, setSavingEnrollmentDeadline] = useState('');
  const [newClassName, setNewClassName] = useState('');
  const [studentClassFilter, setStudentClassFilter] = useState('');
  const [search, setSearch] = useState('');
  const [selectedExamId, setSelectedExamId] = useState('');
  const [selectedClass, setSelectedClass] = useState('');
  const [paperViewClass, setPaperViewClass] = useState('');
  const [paperClassName, setPaperClassName] = useState('');
  const [resultRows, setResultRows] = useState([]);
  const [detailResult, setDetailResult] = useState(null);
  const [examDraft, setExamDraft] = useState(null);
  const [examStep, setExamStep] = useState(0);
  const [saving, setSaving] = useState(false);
  const [deletingStudentId, setDeletingStudentId] = useState('');
  const [resettingStudentId, setResettingStudentId] = useState('');
  const [editingStudent, setEditingStudent] = useState(null);
  const [studentContactDraft, setStudentContactDraft] = useState({ email: '', mobile: '' });
  const [savingStudentContactId, setSavingStudentContactId] = useState('');
  const [resetPasswordDialogOpen, setResetPasswordDialogOpen] = useState(false);
  const [resetPasswordDraft, setResetPasswordDraft] = useState('');
  const [resetPasswordConfirmation, setResetPasswordConfirmation] = useState('');
  const [savingResetPassword, setSavingResetPassword] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [realtimeRevision, setRealtimeRevision] = useState(0);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch(`${endpoint}/overview`);
      setOverview(data);
      setSelectedExamId((current) => (
        data.exams.some((exam) => exam.id === current) ? current : data.exams[0]?.id || ''
      ));
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadOverview(); }, [loadOverview]);

  useEffect(() => {
    const refresh = () => {
      loadOverview();
      setRealtimeRevision((revision) => revision + 1);
    };
    const eventNames = [
      'mgps-erp-scholarship-exams-updated',
      'mgps-erp-scholarship-students-updated',
      'mgps-erp-scholarship-attempts-updated',
    ];
    eventNames.forEach((eventName) => window.addEventListener(eventName, refresh));
    return () => {
      eventNames.forEach((eventName) => window.removeEventListener(eventName, refresh));
    };
  }, [loadOverview]);

  const loadStudents = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (studentClassFilter) params.set('className', studentClassFilter);
      if (search.trim()) params.set('search', search.trim());
      const data = await apiFetch(`${endpoint}/students?${params}`);
      setStudents(data.students);
    } catch (loadError) {
      setError(loadError.message);
    }
  }, [search, studentClassFilter]);

  useEffect(() => {
    if (activeTab === 'signups') loadStudents();
  }, [activeTab, loadStudents, realtimeRevision]);

  const selectedExam = useMemo(
    () => overview.exams.find((item) => item.id === selectedExamId) || null,
    [overview.exams, selectedExamId]
  );
  const editablePaper = examDraft?.classPapers.find((paper) => paper.className === paperClassName);
  const paperSections = selectedExam?.classSchedules.find((schedule) => schedule.className === paperViewClass)?.sections || [];

  useEffect(() => {
    if (activeTab !== 'results' || !selectedExamId || !selectedClass) return;
    let active = true;
    apiFetch(`${endpoint}/exams/${selectedExamId}/results/${encodeURIComponent(selectedClass)}`)
      .then((data) => { if (active) setResultRows(data.students); })
      .catch((loadError) => { if (active) setError(loadError.message); });
    return () => { active = false; };
  }, [activeTab, realtimeRevision, selectedClass, selectedExamId]);

  useEffect(() => {
    if (activeTab !== 'exam-enrollments' || !selectedExamId || !selectedClass) return;
    let active = true;
    apiFetch(`${endpoint}/exams/${selectedExamId}/enrollments/${encodeURIComponent(selectedClass)}`)
      .then((data) => { if (active) setExamEnrollments(data.enrollments); })
      .catch((loadError) => { if (active) setError(loadError.message); });
    return () => { active = false; };
  }, [activeTab, realtimeRevision, selectedClass, selectedExamId]);

  useEffect(() => {
    if (activeTab !== 'attempts' || !selectedExamId || !selectedClass) return;
    let active = true;
    apiFetch(`${endpoint}/exams/${selectedExamId}/attempts/${encodeURIComponent(selectedClass)}`)
      .then((data) => { if (active) setExamAttempts(data.attempts); })
      .catch((loadError) => { if (active) setError(loadError.message); });
    return () => { active = false; };
  }, [activeTab, realtimeRevision, selectedClass, selectedExamId]);

  useEffect(() => {
    if (activeTab === 'paper' && selectedExam) {
      setPaperViewClass((current) =>
        selectedExam.classSchedules.some((schedule) => schedule.className === current)
          ? current
          : selectedExam.classSchedules[0]?.className || ''
      );
    }
  }, [activeTab, selectedExam]);

  const saveClass = async (event) => {
    event.preventDefault();
    setSaving(true);
    setNotice('');
    try {
      await apiFetch(`${endpoint}/classes`, { method: 'POST', body: { name: newClassName.trim() } });
      setNewClassName('');
      setNotice('Class added. Students can now select this class during signup.');
      await loadOverview();
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setSaving(false);
    }
  };

  const openNewExam = () => {
    const now = new Date();
    const start = new Date(now.getTime() + 60 * 60_000);
    const end = new Date(start.getTime() + 60 * 60_000);
    const firstClass = overview.classes[0]?.name || '';
    setExamDraft({
      ...emptyExam(),
      classSchedules: firstClass ? [{
        className: firstClass,
        startsAt: localInputDate(start),
        endsAt: localInputDate(end),
        enrollmentEndsAt: '',
        resultReleaseAt: '',
      }] : [],
      classPapers: firstClass ? [{ className: firstClass, sections: [emptySection()] }] : [],
    });
    setExamStep(0);
    setPaperClassName(firstClass);
  };

  const openEditExam = (exam) => {
    const classPapers = (exam.classPapers || exam.classSchedules.map((schedule) => ({
      className: schedule.className,
      sections: schedule.sections || [],
    }))).map((paper) => ({
      ...paper,
      sections: paper.sections.map((section) => ({
        ...section,
        questions: section.questions.map((question) => ({
          ...question,
          optionsText: question.options.join('\n'),
        })),
      })),
    }));
    setExamDraft({
      ...exam,
      classSchedules: exam.classSchedules.map((schedule) => ({
        ...schedule,
        startsAt: localInputDate(schedule.startsAt),
        endsAt: localInputDate(schedule.endsAt),
        enrollmentEndsAt: localInputDate(schedule.enrollmentEndsAt),
        resultReleaseAt: localInputDate(schedule.resultReleaseAt),
      })),
      classPapers,
    });
    setExamStep(0);
    setPaperClassName(classPapers[0]?.className || '');
  };

  const validateExamDraft = (step) => {
    if (step === 0 && examDraft.title.trim().length < 3) return 'Enter an exam title with at least 3 characters.';
    if (step === 0 && !examDraft.academicSession.trim()) return 'Enter the academic session.';
    if (step === 1) {
      if (!examDraft.classSchedules.length) return 'Add at least one class schedule.';
      for (const schedule of examDraft.classSchedules) {
        if (!schedule.className || !schedule.startsAt || !schedule.endsAt) {
          return 'Choose a class and set its start and closing time.';
        }
        if (new Date(schedule.endsAt) <= new Date(schedule.startsAt)) {
          return `The closing time for ${schedule.className} must be after its start time.`;
        }
        if (schedule.enrollmentEndsAt && new Date(schedule.enrollmentEndsAt) > new Date(schedule.endsAt)) {
          return `The enrollment deadline for ${schedule.className} cannot be after its exam closing time.`;
        }
      }
    }
    if (step === 2 && examDraft.durationMode === 'whole_exam' &&
      (!Number.isFinite(Number(examDraft.durationMinutes)) || Number(examDraft.durationMinutes) < 1)) {
      return 'Set the whole-exam duration to at least 1 minute.';
    }
    if (step === 3) {
      for (const schedule of examDraft.classSchedules) {
        const paper = examDraft.classPapers.find((item) => item.className === schedule.className);
        if (!paper?.sections.length) return `Add at least one section to the ${schedule.className} paper.`;
        for (const section of paper.sections) {
          if (!section.name.trim()) return `Enter a name for every section in ${schedule.className}.`;
          if (examDraft.durationMode === 'per_section' &&
            (!Number.isFinite(Number(section.durationMinutes)) || Number(section.durationMinutes) < 1)) {
            return `Set a valid time for ${section.name} in ${schedule.className}.`;
          }
          if (!section.questions.length) return `Add at least one question to ${section.name}.`;
          for (const question of section.questions) {
            const options = question.optionsText.split('\n').map((option) => option.trim()).filter(Boolean);
            if (!question.prompt.trim() || options.length < 2) {
              return `Complete each question and add at least two options in ${section.name}.`;
            }
            if (!Number.isInteger(Number(question.correctOptionIndex)) ||
              Number(question.correctOptionIndex) < 0 ||
              Number(question.correctOptionIndex) >= options.length) {
              return `Choose a valid correct option for a question in ${section.name}.`;
            }
            if (!Number.isFinite(Number(question.marks)) || Number(question.marks) <= 0) {
              return `Set marks above zero for every question in ${section.name}.`;
            }
          }
        }
      }
    }
    return '';
  };

  const continueExamStep = () => {
    const validationError = validateExamDraft(examStep);
    if (validationError) {
      setError(validationError);
      return;
    }
    setError('');
    setExamStep((step) => Math.min(step + 1, examSteps.length - 1));
  };

  const saveExam = async (event) => {
    event.preventDefault();
    const validationError = [0, 1, 2, 3].map(validateExamDraft).find(Boolean);
    if (validationError) {
      setError(validationError);
      const stepWithError = [0, 1, 2, 3].find((step) => validateExamDraft(step) === validationError);
      setExamStep(stepWithError ?? 0);
      return;
    }
    setSaving(true);
    setError('');
    try {
      const payload = {
        ...examDraft,
        classSchedules: examDraft.classSchedules.map((schedule) => ({
          className: schedule.className,
          startsAt: asIso(schedule.startsAt),
          endsAt: asIso(schedule.endsAt),
          enrollmentEndsAt: asIso(schedule.enrollmentEndsAt),
          resultReleaseAt: asIso(schedule.resultReleaseAt),
        })),
        classPapers: examDraft.classPapers.map((paper) => ({
          className: paper.className,
          sections: paper.sections.map((section) => ({
            ...section,
            questions: section.questions.map(({ optionsText, ...question }) => ({
              ...question,
              options: optionsText.split('\n').map((option) => option.trim()).filter(Boolean),
            })),
          })),
        })),
      };
      const method = examDraft.id ? 'PUT' : 'POST';
      const path = examDraft.id ? `${endpoint}/exams/${examDraft.id}` : `${endpoint}/exams`;
      await apiFetch(path, { method, body: payload });
      setExamDraft(null);
      setNotice(examDraft.id ? 'Exam updated.' : 'Exam created.');
      await loadOverview();
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setSaving(false);
    }
  };

  const releaseResults = async (exam, schedule) => {
    const next = !schedule.resultsReleased;
    try {
      await apiFetch(
        `${endpoint}/exams/${exam.id}/results/${encodeURIComponent(schedule.className)}`,
        { method: 'PATCH', body: { resultsReleased: next } }
      );
      setNotice(next ? `Results released for ${schedule.className}.` : `Results hidden for ${schedule.className}.`);
      await loadOverview();
    } catch (releaseError) {
      setError(releaseError.message);
    }
  };

  const saveEnrollmentDeadline = async (exam, schedule) => {
    const key = `${exam.id}:${schedule.className}`;
    const value = Object.prototype.hasOwnProperty.call(enrollmentDeadlineDrafts, key)
      ? enrollmentDeadlineDrafts[key]
      : localInputDate(schedule.enrollmentEndsAt);
    setSavingEnrollmentDeadline(key);
    setError('');
    try {
      await apiFetch(
        `${endpoint}/exams/${exam.id}/enrollment/${encodeURIComponent(schedule.className)}`,
        { method: 'PATCH', body: { enrollmentEndsAt: asIso(value) } }
      );
      setEnrollmentDeadlineDrafts((current) => {
        const next = { ...current };
        delete next[key];
        return next;
      });
      setNotice(value
        ? `Enrollment deadline updated for ${schedule.className}.`
        : `Enrollment will remain open until the exam closes for ${schedule.className}.`);
      await loadOverview();
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setSavingEnrollmentDeadline('');
    }
  };

  const removeExam = async (exam) => {
    if (!window.confirm(`Permanently delete "${exam.title}" and all its exam enrollments, attempts, results, and history from every portal?`)) return;
    try {
      await apiFetch(`${endpoint}/exams/${exam.id}`, { method: 'DELETE' });
      setNotice('Exam deleted.');
      setSelectedExamId('');
      setSelectedClass('');
      setExamEnrollments([]);
      setExamAttempts([]);
      await loadOverview();
    } catch (deleteError) {
      setError(deleteError.message);
    }
  };

  const removeStudent = async (student) => {
    if (!window.confirm(
      `Remove ${student.name} (${student.enrollmentNumber}) from active exam accounts? Submitted exam history will be preserved.`
    )) return;
    setDeletingStudentId(student.id);
    setError('');
    setNotice('');
    try {
      await apiFetch(`${endpoint}/students/${student.id}`, { method: 'DELETE' });
      setStudents((current) => current.filter((item) => item.id !== student.id));
      setNotice(`${student.name} was removed from active exam accounts. Submitted exam history is preserved.`);
      await loadOverview();
    } catch (deleteError) {
      setError(deleteError.message);
    } finally {
      setDeletingStudentId('');
    }
  };

  const openResetPasswordDialog = () => {
    setResetPasswordDraft('');
    setResetPasswordConfirmation('');
    setError('');
    setNotice('');
    setResetPasswordDialogOpen(true);
  };

  const saveResetPassword = async (event) => {
    event.preventDefault();
    if (resetPasswordDraft !== resetPasswordConfirmation) {
      setError('The passwords do not match.');
      return;
    }

    setSavingResetPassword(true);
    setError('');
    setNotice('');
    try {
      await apiFetch(`${endpoint}/student-reset-password`, {
        method: 'PUT',
        body: { password: resetPasswordDraft },
      });
      setOverview((current) => ({ ...current, resetPasswordConfigured: true }));
      setResetPasswordDialogOpen(false);
      setResetPasswordDraft('');
      setResetPasswordConfirmation('');
      setNotice('Student reset password saved. Future resets will use this password.');
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setSavingResetPassword(false);
    }
  };

  const resetStudentPassword = async (student) => {
    if (!overview.resetPasswordConfigured) {
      setError('Set the reset password before resetting a student account.');
      return;
    }
    if (!window.confirm(
      `Reset the password for ${student.name} (${student.enrollmentNumber})? This also changes the shared login for active siblings in the same family.`
    )) return;

    setResettingStudentId(student.id);
    setError('');
    setNotice('');
    try {
      const data = await apiFetch(`${endpoint}/students/${student.id}/reset-password`, {
        method: 'POST',
      });
      const siblingCount = Math.max(0, data.studentsReset - 1);
      setNotice(
        `Password reset for ${student.name}${siblingCount ? ` and ${siblingCount} active sibling${siblingCount === 1 ? '' : 's'}` : ''}.`
      );
    } catch (resetError) {
      setError(resetError.message);
    } finally {
      setResettingStudentId('');
    }
  };

  const editStudentContact = (student) => {
    setEditingStudent(student);
    setStudentContactDraft({
      email: student.email || '',
      mobile: student.mobile || '',
    });
    setError('');
    setNotice('');
  };

  const saveStudentContact = async (event) => {
    event.preventDefault();
    if (!editingStudent) return;

    setSavingStudentContactId(editingStudent.id);
    setError('');
    setNotice('');
    try {
      const data = await apiFetch(`${endpoint}/students/${editingStudent.id}`, {
        method: 'PATCH',
        body: studentContactDraft,
      });
      const updatedStudents = new Map(data.students.map((student) => [student.id, student]));
      setStudents((current) => current.map((student) => updatedStudents.get(student.id) || student));
      setNotice('Contact details updated for the family account.');
      setEditingStudent(null);
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setSavingStudentContactId('');
    }
  };

  const showAttempt = async (attemptId) => {
    try {
      setDetailResult(await apiFetch(`${endpoint}/attempts/${attemptId}`));
    } catch (detailError) {
      setError(detailError.message);
    }
  };

  const updateDraft = (key, value) => setExamDraft((draft) => ({ ...draft, [key]: value }));
  const updateSchedule = (index, key, value) => {
    if (key === 'className') setPaperClassName(value);
    setExamDraft((draft) => {
      const schedules = draft.classSchedules.map((schedule, row) => row === index ? { ...schedule, [key]: value } : schedule);
      let papers = draft.classPapers;
      if (key === 'className') {
        const previousClass = draft.classSchedules[index]?.className;
        if (previousClass && !schedules.some((schedule) => schedule.className === previousClass)) {
          papers = papers.filter((paper) => paper.className !== previousClass);
        }
        if (value && !papers.some((paper) => paper.className === value)) {
          papers = [...papers, { className: value, sections: [emptySection()] }];
        }
      }
      return { ...draft, classSchedules: schedules, classPapers: papers };
    });
  };
  const addSchedule = () => updateDraft('classSchedules', [...examDraft.classSchedules, {
    className: '',
    startsAt: '',
    endsAt: '',
    enrollmentEndsAt: '',
    resultReleaseAt: '',
  }]);
  const removeSchedule = (index) => {
    const classToRemove = examDraft.classSchedules[index]?.className;
    updateDraft('classSchedules', examDraft.classSchedules.filter((_, row) => row !== index));
    if (classToRemove && !examDraft.classSchedules.some((schedule, row) => row !== index && schedule.className === classToRemove)) {
      updateDraft('classPapers', examDraft.classPapers.filter((paper) => paper.className !== classToRemove));
      if (paperClassName === classToRemove) setPaperClassName('');
    }
  };
  const updatePaperSections = (sections) => setExamDraft((draft) => ({
    ...draft,
    classPapers: draft.classPapers.map((paper) =>
      paper.className === paperClassName ? { ...paper, sections } : paper
    ),
  }));
  const updateSection = (sectionIndex, key, value) => {
    const paper = examDraft?.classPapers.find((item) => item.className === paperClassName);
    if (!paper) return;
    updatePaperSections(paper.sections.map((section, index) =>
      index === sectionIndex ? { ...section, [key]: value } : section
    ));
  };
  const updateQuestion = (sectionIndex, questionIndex, key, value) => setExamDraft((draft) => ({
    ...draft,
    classPapers: draft.classPapers.map((paper) => paper.className !== paperClassName ? paper : ({
      ...paper,
      sections: paper.sections.map((section, index) => index !== sectionIndex ? section : ({
        ...section,
        questions: section.questions.map((question, row) => row === questionIndex ? { ...question, [key]: value } : question),
      })),
    })),
  }));

  return (
    <div className="min-h-full space-y-5 pb-10 text-slate-800">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="m-0 text-xs font-black uppercase tracking-[.18em] text-indigo-600">Assessment Workspace</p>
          <h1 className="mb-1 mt-2 text-3xl font-black">Scholarship Exam</h1>
          <p className="m-0 text-sm text-slate-500">Create class-wise schedules and papers, enrol students, and publish results.</p>
        </div>
        <button type="button" onClick={loadOverview} className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold shadow-sm">Refresh</button>
      </header>

      <nav className="flex flex-wrap gap-2 rounded-2xl border border-slate-200 bg-white p-2 shadow-sm">
        {tabs.map(([id, label]) => (
          <button key={id} type="button" onClick={() => {
            setActiveTab(id);
            if (['results', 'exam-enrollments', 'attempts'].includes(id) && selectedExam) {
              setSelectedClass((current) => selectedExam.classSchedules.some((schedule) => schedule.className === current)
                ? current
                : selectedExam.classSchedules[0]?.className || '');
            }
          }}
            className={`rounded-xl px-4 py-2.5 text-sm font-bold transition ${activeTab === id ? 'bg-indigo-600 text-white shadow' : 'text-slate-600 hover:bg-slate-100'}`}>
            {label}
          </button>
        ))}
      </nav>

      {(error || notice) && (
        <div role={error ? 'alert' : 'status'} className={`flex items-center justify-between rounded-xl border px-4 py-3 text-sm font-semibold ${error ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>
          <span>{error || notice}</span>
          <button type="button" onClick={() => { setError(''); setNotice(''); }} aria-label="Dismiss message">×</button>
        </div>
      )}

      {editingStudent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="student-contact-title"
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl"
          >
            <h2 id="student-contact-title" className="m-0 text-lg font-black">Edit student contact</h2>
            <p className="mb-5 mt-1 text-sm text-slate-500">
              This updates the shared login contact for {editingStudent.name} and active siblings in the same family account.
            </p>
            <form onSubmit={saveStudentContact} className="space-y-4">
              <label className="block">
                <span className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-slate-500">Email</span>
                <input
                  type="email"
                  autoComplete="email"
                  maxLength={254}
                  required
                  value={studentContactDraft.email}
                  onChange={(event) => setStudentContactDraft((current) => ({ ...current, email: event.target.value }))}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-indigo-500"
                />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-slate-500">Mobile</span>
                <input
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  maxLength={16}
                  required
                  value={studentContactDraft.mobile}
                  onChange={(event) => setStudentContactDraft((current) => ({ ...current, mobile: event.target.value }))}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-indigo-500"
                />
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={Boolean(savingStudentContactId)}
                  onClick={() => setEditingStudent(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-bold text-slate-700 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={Boolean(savingStudentContactId)}
                  className="rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50"
                >
                  {savingStudentContactId ? 'Saving…' : 'Save contact'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {resetPasswordDialogOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="student-reset-password-title"
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl"
          >
            <h2 id="student-reset-password-title" className="m-0 text-lg font-black">
              Set student reset password
            </h2>
            <p className="mb-5 mt-1 text-sm text-slate-500">
              Future student resets will use this password. It is stored as a secure hash and cannot be viewed again.
            </p>
            <form onSubmit={saveResetPassword} className="space-y-4">
              <label className="block">
                <span className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-slate-500">New password</span>
                <input
                  type="password"
                  autoComplete="new-password"
                  minLength={8}
                  maxLength={128}
                  required
                  value={resetPasswordDraft}
                  onChange={(event) => setResetPasswordDraft(event.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-indigo-500"
                />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-slate-500">Confirm password</span>
                <input
                  type="password"
                  autoComplete="new-password"
                  minLength={8}
                  maxLength={128}
                  required
                  value={resetPasswordConfirmation}
                  onChange={(event) => setResetPasswordConfirmation(event.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-indigo-500"
                />
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={savingResetPassword}
                  onClick={() => {
                    setResetPasswordDialogOpen(false);
                    setResetPasswordDraft('');
                    setResetPasswordConfirmation('');
                  }}
                  className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-bold text-slate-700 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingResetPassword}
                  className="rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50"
                >
                  {savingResetPassword ? 'Saving…' : 'Save password'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {loading && <div className="rounded-2xl bg-white p-8 text-sm text-slate-500 shadow-sm">Loading scholarship exam workspace…</div>}

      {!loading && activeTab === 'dashboard' && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
            {[
              ['Classes', overview.classes.length],
              ['Exams', overview.exams.length],
              ['Student signups', overview.studentCount],
              ['Exam enrollments', overview.examEnrollmentCount],
              ['Exam attempts', overview.attemptCount],
            ].map(([label, count]) => (
              <article key={label} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <p className="m-0 text-sm font-semibold text-slate-500">{label}</p>
                <p className="mb-0 mt-2 text-3xl font-black text-slate-900">{count}</p>
              </article>
            ))}
          </div>
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div><h2 className="m-0 text-lg font-black">Exam schedule</h2><p className="m-0 mt-1 text-xs text-slate-500">Release results by class after checking the submissions.</p></div>
              <button type="button" onClick={() => { openNewExam(); setActiveTab('management'); }} className="rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-bold text-white">Create exam</button>
            </div>
            {overview.exams.length === 0 ? <p className="rounded-xl bg-slate-50 p-5 text-sm text-slate-500">Add a class and create the first exam schedule.</p> : (
              <div className="space-y-3">
                {overview.exams.map((exam) => (
                  <article key={exam.id} className="rounded-xl border border-slate-100 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div><h3 className="m-0 font-extrabold">{exam.title}</h3><p className="m-0 mt-1 text-xs text-slate-500">{exam.academicSession} · {exam.status} · {exam.classSchedules.length} class papers</p></div>
                      <div className="flex flex-wrap gap-2">
                        <button type="button" onClick={() => { setSelectedExamId(exam.id); setSelectedClass(exam.classSchedules[0]?.className || ''); setActiveTab('results'); }} className="rounded-lg border px-3 py-2 text-xs font-bold">View results</button>
                        <button type="button" onClick={() => openEditExam(exam)} className="rounded-lg border px-3 py-2 text-xs font-bold">Edit</button>
                        <button type="button" onClick={() => removeExam(exam)} className="rounded-lg border border-rose-200 px-3 py-2 text-xs font-bold text-rose-700">Delete</button>
                      </div>
                    </div>
                    <div className="mt-4 grid gap-2 md:grid-cols-2">
                      {exam.classSchedules.map((schedule) => (
                        <div key={schedule.className} className="space-y-3 rounded-lg bg-slate-50 p-3">
                          <div>
                            <p className="m-0 text-sm font-bold">{schedule.className}</p>
                            <p className="m-0 mt-1 text-xs text-slate-500">{new Date(schedule.startsAt).toLocaleString()} – {new Date(schedule.endsAt).toLocaleString()}</p>
                            <p className="m-0 text-xs text-slate-500">Exam enrollments: {schedule.enrollmentCount} · Signups: {schedule.signupCount}</p>
                            <p className="m-0 text-xs text-slate-500">Result: {schedule.resultReleaseAt ? new Date(schedule.resultReleaseAt).toLocaleString() : 'Manual release'}</p>
                          </div>
                          <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
                            <label className="min-w-0">
                              <span className="mb-1 block text-[11px] font-bold text-slate-500">Enrollment deadline · blank = exam close</span>
                              <input
                                type="datetime-local"
                                max={localInputDate(schedule.endsAt)}
                                value={Object.prototype.hasOwnProperty.call(enrollmentDeadlineDrafts, `${exam.id}:${schedule.className}`)
                                  ? enrollmentDeadlineDrafts[`${exam.id}:${schedule.className}`]
                                  : localInputDate(schedule.enrollmentEndsAt)}
                                onChange={(event) => setEnrollmentDeadlineDrafts((current) => ({
                                  ...current,
                                  [`${exam.id}:${schedule.className}`]: event.target.value,
                                }))}
                                className="w-full min-w-0 rounded-lg border border-slate-200 bg-white px-2 py-2 text-xs"
                              />
                            </label>
                            <button
                              type="button"
                              disabled={savingEnrollmentDeadline === `${exam.id}:${schedule.className}`}
                              onClick={() => saveEnrollmentDeadline(exam, schedule)}
                              className="self-end rounded-lg border border-indigo-200 bg-white px-3 py-2 text-xs font-bold text-indigo-700 disabled:opacity-50"
                            >
                              {savingEnrollmentDeadline === `${exam.id}:${schedule.className}` ? 'Saving…' : 'Save deadline'}
                            </button>
                          </div>
                          <button type="button" onClick={() => releaseResults(exam, schedule)} className={`rounded-lg px-3 py-2 text-xs font-bold ${schedule.resultsReleased ? 'bg-emerald-100 text-emerald-800' : 'bg-indigo-600 text-white'}`}>
                            {schedule.resultsReleased ? 'Results released' : 'Release results'}
                          </button>
                        </div>
                      ))}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        </>
      )}

      {!loading && activeTab === 'management' && (
        <div className="grid gap-5 xl:grid-cols-[320px_1fr]">
          <section className="h-fit rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="m-0 text-lg font-black">Classes</h2>
            <p className="mb-4 mt-1 text-xs text-slate-500">Students can sign up for classes listed here.</p>
            <form onSubmit={saveClass} className="flex gap-2">
              <input value={newClassName} onChange={(event) => setNewClassName(event.target.value)} maxLength={40} placeholder="e.g. Class 5" className="min-w-0 flex-1 rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-indigo-500" required />
              <button disabled={saving} className="rounded-xl bg-indigo-600 px-3 py-2 text-sm font-bold text-white disabled:opacity-50">Add</button>
            </form>
            <ul className="mt-4 space-y-2 p-0">
              {overview.classes.map((item) => <li key={item.id} className="flex justify-between rounded-lg bg-slate-50 px-3 py-2 text-sm font-semibold">{item.name}</li>)}
            </ul>
          </section>
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><h2 className="m-0 text-lg font-black">Exam setup</h2><p className="m-0 mt-1 text-xs text-slate-500">Set paper, schedules, durations, and instructions for each class.</p></div><button type="button" onClick={openNewExam} className="rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-bold text-white">New exam</button></div>
            <div className="space-y-2">
              {overview.exams.map((exam) => <button key={exam.id} type="button" onClick={() => openEditExam(exam)} className="flex w-full items-center justify-between rounded-xl border border-slate-100 p-4 text-left hover:border-indigo-200"><span><strong>{exam.title}</strong><span className="ml-2 text-xs text-slate-500">{exam.academicSession} · {exam.status}</span></span><span className="text-xs font-bold text-indigo-600">Edit setup →</span></button>)}
              {!overview.exams.length && <p className="rounded-xl bg-slate-50 p-5 text-sm text-slate-500">No exams have been set up yet.</p>}
            </div>
          </section>
        </div>
      )}

      {!loading && activeTab === 'paper' && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3"><div><h2 className="m-0 text-lg font-black">Test Paper</h2><p className="m-0 mt-1 text-xs text-slate-500">Review each class's own questions, marks, and answer keys.</p></div><div className="flex flex-wrap gap-2"><select value={selectedExamId} onChange={(event) => { setSelectedExamId(event.target.value); setPaperViewClass(''); }} className="rounded-xl border border-slate-200 px-3 py-2.5 text-sm">{overview.exams.map((exam) => <option key={exam.id} value={exam.id}>{exam.title}</option>)}</select>{selectedExam && <select value={paperViewClass} onChange={(event) => setPaperViewClass(event.target.value)} className="rounded-xl border border-slate-200 px-3 py-2.5 text-sm">{selectedExam.classSchedules.map((schedule) => <option key={schedule.className} value={schedule.className}>{schedule.className}</option>)}</select>}</div></div>
          {paperSections.map((section, index) => (
            <article key={section.id || section.name} className="mb-4 rounded-xl border border-slate-100 p-4">
              <h3 className="m-0 font-extrabold">Section {index + 1}: {section.name} <span className="ml-2 text-xs font-medium text-slate-500">{section.durationMinutes ? `${section.durationMinutes} min` : 'Overall exam time'}</span></h3>
              <ol className="mt-3 space-y-3 pl-5">
                {section.questions.map((question, questionIndex) => <li key={question.id || questionIndex} className="pl-1"><p className="m-0 font-semibold">{question.prompt} <span className="text-xs text-slate-400">({question.marks} marks)</span></p><div className="mt-2 grid gap-1 sm:grid-cols-2">{question.options.map((option, optionIndex) => <p key={`${option}-${optionIndex}`} className={`m-0 rounded-md px-2 py-1 text-sm ${optionIndex === question.correctOptionIndex ? 'bg-emerald-50 font-bold text-emerald-800' : 'bg-slate-50 text-slate-600'}`}>{String.fromCharCode(65 + optionIndex)}. {option}{optionIndex === question.correctOptionIndex ? ' · Correct answer' : ''}</p>)}</div></li>)}
              </ol>
            </article>
          ))}
          {!overview.exams.length && <p className="text-sm text-slate-500">Create an exam and upload its questions.</p>}
        </section>
      )}

      {!loading && activeTab === 'signups' && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex flex-wrap items-end gap-3">
            <div className="mr-auto"><h2 className="m-0 text-lg font-black">Student signup list</h2><p className="m-0 mt-1 text-xs text-slate-500">This is the account signup list. Signing up alone does not enroll a student in an exam.</p></div>
            <button type="button" onClick={openResetPasswordDialog} className="rounded-xl border border-indigo-200 px-4 py-2.5 text-sm font-bold text-indigo-700">
              {overview.resetPasswordConfigured ? 'Change reset password' : 'Set reset password'}
            </button>
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name / enrollment / contact" className="rounded-xl border border-slate-200 px-3 py-2.5 text-sm" />
            <select value={studentClassFilter} onChange={(event) => setStudentClassFilter(event.target.value)} className="rounded-xl border border-slate-200 px-3 py-2.5 text-sm"><option value="">All classes</option>{overview.classes.map((item) => <option key={item.id} value={item.name}>{item.name}</option>)}</select>
          </div>
          <div className="space-y-3 md:hidden">
            {students.map((student) => (
              <article key={student.id} className="rounded-xl border border-slate-200 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="m-0 truncate font-bold">{student.name}</h3>
                    <p className="m-0 mt-1 font-mono text-xs text-slate-500">{student.enrollmentNumber}</p>
                  </div>
                  <div className="flex flex-wrap justify-end gap-2">
                    <button type="button" onClick={() => editStudentContact(student)} className="rounded-lg border border-indigo-200 px-3 py-2 text-xs font-bold text-indigo-700">
                      Edit contact
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(resettingStudentId) || !overview.resetPasswordConfigured}
                      title={overview.resetPasswordConfigured ? 'Reset student password' : 'Set the reset password first'}
                      onClick={() => resetStudentPassword(student)}
                      className="rounded-lg border border-amber-200 px-3 py-2 text-xs font-bold text-amber-800 disabled:opacity-50"
                    >
                      {resettingStudentId === student.id ? 'Resetting…' : 'Reset password'}
                    </button>
                    <button type="button" disabled={deletingStudentId === student.id} onClick={() => removeStudent(student)} className="rounded-lg border border-rose-200 px-3 py-2 text-xs font-bold text-rose-700 disabled:opacity-50">
                      {deletingStudentId === student.id ? 'Removing…' : 'Delete'}
                    </button>
                  </div>
                </div>
                <div className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
                  <p className="m-0"><span className="text-xs text-slate-500">Class</span><strong className="block">{student.className}</strong></p>
                  <p className="m-0"><span className="text-xs text-slate-500">Registered</span><strong className="block">{student.createdAt ? new Date(student.createdAt).toLocaleDateString() : '—'}</strong></p>
                  <p className="m-0 min-w-0"><span className="text-xs text-slate-500">Email</span><a className="block truncate font-semibold text-indigo-700" href={`mailto:${student.email}`}>{student.email || 'Not provided'}</a></p>
                  <p className="m-0"><span className="text-xs text-slate-500">Mobile</span>{student.mobile ? <a className="block font-semibold text-indigo-700" href={`tel:${student.mobile}`}>{formatStudentMobile(student.mobile)}</a> : <strong className="block">{formatStudentMobile(student.mobile)}</strong>}</p>
                </div>
              </article>
            ))}
          </div>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[1100px] text-left text-sm">
              <thead className="border-b text-xs uppercase text-slate-500">
                <tr>{['Student', 'Enrollment no.', 'Class', 'Email', 'Mobile', 'Registered', 'Actions'].map((head, index) => <th key={`${head}-${index}`} className="px-3 py-3">{head}</th>)}</tr>
              </thead>
              <tbody>
                {students.map((student) => (
                  <tr key={student.id} className="border-b border-slate-100">
                    <td className="px-3 py-3 font-bold">{student.name}</td>
                    <td className="px-3 py-3 font-mono text-xs">{student.enrollmentNumber}</td>
                    <td className="px-3 py-3">{student.className}</td>
                    <td className="px-3 py-3">{student.email || 'Not provided'}</td>
                    <td className="px-3 py-3">{student.mobile ? <a className="font-semibold text-indigo-700" href={`tel:${student.mobile}`}>{formatStudentMobile(student.mobile)}</a> : formatStudentMobile(student.mobile)}</td>
                    <td className="px-3 py-3">{student.createdAt ? new Date(student.createdAt).toLocaleDateString() : '—'}</td>
                    <td className="px-3 py-3">
                      <div className="flex gap-2">
                        <button type="button" onClick={() => editStudentContact(student)} className="rounded-lg border border-indigo-200 px-3 py-2 text-xs font-bold text-indigo-700">
                          Edit
                        </button>
                        <button
                          type="button"
                          disabled={Boolean(resettingStudentId) || !overview.resetPasswordConfigured}
                          title={overview.resetPasswordConfigured ? 'Reset student password' : 'Set the reset password first'}
                          onClick={() => resetStudentPassword(student)}
                          className="rounded-lg border border-amber-200 px-3 py-2 text-xs font-bold text-amber-800 disabled:opacity-50"
                        >
                          {resettingStudentId === student.id ? 'Resetting…' : 'Reset password'}
                        </button>
                        <button type="button" disabled={deletingStudentId === student.id} onClick={() => removeStudent(student)} className="rounded-lg border border-rose-200 px-3 py-2 text-xs font-bold text-rose-700 disabled:opacity-50">
                          {deletingStudentId === student.id ? 'Removing…' : 'Delete'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!students.length && <p className="py-8 text-center text-sm text-slate-500">No signed-up students found.</p>}
        </section>
      )}

      {!loading && activeTab === 'exam-enrollments' && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-5 flex flex-wrap items-end gap-3">
            <div className="mr-auto"><h2 className="m-0 text-lg font-black">Exam enrollments</h2><p className="m-0 mt-1 text-xs text-slate-500">Only students listed here are allowed to start that exam.</p></div>
            <select
              aria-label="Select exam for enrollments"
              value={selectedExamId}
              onChange={(event) => {
                const exam = overview.exams.find((item) => item.id === event.target.value);
                setSelectedExamId(event.target.value);
                setSelectedClass(exam?.classSchedules[0]?.className || '');
              }}
              className="rounded-xl border border-slate-200 px-3 py-2.5 text-sm"
            >
              <option value="">Select exam</option>
              {overview.exams.map((exam) => <option key={exam.id} value={exam.id}>{exam.title}</option>)}
            </select>
            <select
              aria-label="Select class for enrollments"
              value={selectedClass}
              onChange={(event) => setSelectedClass(event.target.value)}
              className="rounded-xl border border-slate-200 px-3 py-2.5 text-sm"
              disabled={!selectedExam}
            >
              <option value="">Select class</option>
              {selectedExam?.classSchedules.map((schedule) => <option key={schedule.className} value={schedule.className}>{schedule.className}</option>)}
            </select>
          </div>
          {examEnrollments.map((enrollment) => (
            <article key={enrollment.id} className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-100 p-4">
              <div>
                <h3 className="m-0 font-extrabold">{enrollment.student.name}</h3>
                <p className="m-0 mt-1 text-xs text-slate-500">{enrollment.student.enrollmentNumber} · {enrollment.student.className}</p>
                <p className="m-0 mt-1 text-xs text-slate-500">{enrollment.student.email} · {formatStudentMobile(enrollment.student.mobile)}</p>
              </div>
              <p className="m-0 text-xs font-semibold text-slate-500">Enrolled {new Date(enrollment.enrolledAt).toLocaleString()}</p>
            </article>
          ))}
          {selectedExam && selectedClass && !examEnrollments.length && <p className="py-8 text-center text-sm text-slate-500">No students have enrolled in this exam class yet.</p>}
        </section>
      )}

      {!loading && activeTab === 'attempts' && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-5 flex flex-wrap items-end gap-3">
            <div className="mr-auto"><h2 className="m-0 text-lg font-black">Exam attempts</h2><p className="m-0 mt-1 text-xs text-slate-500">Only students who started the test appear here. Open an attempt for question-level detail.</p></div>
            <select
              aria-label="Select exam attempts"
              value={selectedExamId}
              onChange={(event) => {
                const exam = overview.exams.find((item) => item.id === event.target.value);
                setSelectedExamId(event.target.value);
                setSelectedClass(exam?.classSchedules[0]?.className || '');
              }}
              className="rounded-xl border border-slate-200 px-3 py-2.5 text-sm"
            >
              <option value="">Select exam</option>
              {overview.exams.map((exam) => <option key={exam.id} value={exam.id}>{exam.title}</option>)}
            </select>
            <select
              aria-label="Select class for exam attempts"
              value={selectedClass}
              onChange={(event) => setSelectedClass(event.target.value)}
              className="rounded-xl border border-slate-200 px-3 py-2.5 text-sm"
              disabled={!selectedExam}
            >
              <option value="">Select class</option>
              {selectedExam?.classSchedules.map((schedule) => <option key={schedule.className} value={schedule.className}>{schedule.className}</option>)}
            </select>
          </div>
          {examAttempts.map((attempt) => (
            <article key={attempt.id} className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-100 p-4">
              <div>
                <h3 className="m-0 font-extrabold">{attempt.student.name}</h3>
                <p className="m-0 mt-1 text-xs text-slate-500">{attempt.student.enrollmentNumber} · {attempt.student.className} · {attempt.status.replace('_', ' ')}</p>
                <p className="m-0 mt-1 text-xs text-slate-500">Started {new Date(attempt.startedAt).toLocaleString()}{attempt.submittedAt ? ` · Submitted ${new Date(attempt.submittedAt).toLocaleString()}` : ''}</p>
              </div>
              <div className="flex items-center gap-3">
                {attempt.status === 'submitted' && <p className="m-0 text-right"><strong>{attempt.score} / {attempt.totalMarks}</strong><span className="block text-xs text-slate-500">{attempt.percentage}%</span></p>}
                <button type="button" onClick={() => showAttempt(attempt.id)} className="rounded-lg border border-indigo-200 px-3 py-2 text-xs font-bold text-indigo-700">Attempt detail</button>
              </div>
            </article>
          ))}
          {selectedExam && selectedClass && !examAttempts.length && <p className="py-8 text-center text-sm text-slate-500">No students have started this exam yet.</p>}
        </section>
      )}

      {!loading && activeTab === 'results' && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-5 flex flex-wrap items-end gap-3">
            <div className="mr-auto"><h2 className="m-0 text-lg font-black">Class-wise test results</h2><p className="m-0 mt-1 text-xs text-slate-500">Inspect full papers and release/hide results by class.</p></div>
            <select value={selectedExamId} onChange={(event) => { setSelectedExamId(event.target.value); setSelectedClass(''); }} className="rounded-xl border border-slate-200 px-3 py-2.5 text-sm"><option value="">Select exam</option>{overview.exams.map((exam) => <option key={exam.id} value={exam.id}>{exam.title}</option>)}</select>
          </div>
          {selectedExam && !selectedClass && <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{selectedExam.classSchedules.map((schedule) => <article key={schedule.className} className="rounded-xl border border-slate-200 p-4"><p className="m-0 text-xs font-bold uppercase tracking-wider text-indigo-600">Class result card</p><h3 className="mb-1 mt-2 text-lg font-black">{schedule.className}</h3><p className="m-0 text-xs text-slate-500">{new Date(schedule.startsAt).toLocaleString()} – {new Date(schedule.endsAt).toLocaleString()}</p><p className="mb-3 mt-1 text-xs text-slate-500">Results: {schedule.resultsReleased ? 'Released / scheduled' : 'Coming soon'}</p><button type="button" onClick={() => setSelectedClass(schedule.className)} className="rounded-lg bg-indigo-600 px-3 py-2 text-xs font-bold text-white">View students</button></article>)}</div>}
          {selectedExam && selectedClass && <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-indigo-50 p-4"><div><button type="button" onClick={() => setSelectedClass('')} className="text-xs font-bold text-indigo-700">← All classes</button><h3 className="mb-0 mt-1 text-lg font-black">{selectedClass} results</h3></div><button type="button" onClick={() => releaseResults(selectedExam, selectedExam.classSchedules.find((schedule) => schedule.className === selectedClass))} className="rounded-lg bg-indigo-600 px-4 py-2.5 text-xs font-bold text-white">{selectedExam.classSchedules.find((schedule) => schedule.className === selectedClass)?.resultsReleased ? 'Hide results' : 'Release results'}</button></div>}
          {selectedExam && !selectedClass && !selectedExam.classSchedules.length && <p className="rounded-xl bg-slate-50 p-5 text-sm text-slate-500">Add class schedules to this exam first.</p>}
          {resultRows.map((row) => (
            <article key={row.student.id} className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-100 p-4">
              <div><h3 className="m-0 font-extrabold">{row.student.name}</h3><p className="m-0 mt-1 text-xs text-slate-500">{row.student.enrollmentNumber} · {row.status === 'submitted' ? `Submitted ${row.attempt?.submittedAt ? new Date(row.attempt.submittedAt).toLocaleString() : ''}` : row.status.replace('_', ' ')}</p><p className="m-0 mt-1 text-xs text-slate-500">Mobile: {formatStudentMobile(row.student.mobile)}</p></div>
              <div className="flex items-center gap-3">
                {row.status === 'submitted' ? <div className="text-right"><p className="m-0 font-black">{row.score} / {row.totalMarks}</p><p className="m-0 text-xs text-slate-500">{row.percentage}%</p></div> : <span className="text-sm text-slate-400">No result yet</span>}
                {row.attempt?.id && <button type="button" onClick={() => showAttempt(row.attempt.id)} className="rounded-lg border border-indigo-200 px-3 py-2 text-xs font-bold text-indigo-700">Full result</button>}
              </div>
            </article>
          ))}
          {selectedExam && selectedClass && resultRows.length === 0 && <p className="py-8 text-center text-sm text-slate-500">No enrolled students in this class.</p>}
        </section>
      )}

      {examDraft && (
        <div className="fixed inset-0 z-[100] overflow-y-auto bg-slate-950/60 p-3 sm:p-8">
          <form onSubmit={saveExam} className="mx-auto max-w-5xl rounded-2xl bg-white shadow-2xl">
            <div className="sticky top-0 z-10 flex items-center justify-between border-b bg-white px-5 py-4">
              <div>
                <p className="m-0 text-xs font-black uppercase tracking-widest text-indigo-600">Step {examStep + 1} of {examSteps.length}</p>
                <h2 className="mb-0 mt-1 text-xl font-black">{examDraft.id ? 'Edit exam' : 'Create scholarship exam'}</h2>
              </div>
              <button type="button" onClick={() => setExamDraft(null)} className="rounded-lg px-3 py-2 text-xl text-slate-400" aria-label="Close">×</button>
            </div>

            <div className="border-b bg-slate-50 px-5 py-4">
              <div className="mb-3 flex items-center justify-between gap-3">
                {examSteps.map((label, index) => (
                  <button
                    key={label}
                    type="button"
                    disabled={index > examStep}
                    onClick={() => { setExamStep(index); setError(''); }}
                    className={`flex min-w-0 items-center gap-2 text-left text-xs font-bold disabled:cursor-not-allowed sm:text-sm ${index === examStep ? 'text-indigo-700' : index < examStep ? 'text-slate-600' : 'text-slate-400'}`}
                  >
                    <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full ${index === examStep ? 'bg-indigo-600 text-white' : index < examStep ? 'bg-indigo-100 text-indigo-700' : 'bg-white text-slate-400'}`}>
                      {index < examStep ? '✓' : index + 1}
                    </span>
                    <span className="hidden sm:inline">{label}</span>
                  </button>
                ))}
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-slate-200">
                <div className="h-full rounded-full bg-indigo-600 transition-all" style={{ width: `${((examStep + 1) / examSteps.length) * 100}%` }} />
              </div>
            </div>

            <div className="min-h-[360px] space-y-5 p-5 sm:p-7">
              {error && <p role="alert" className="m-0 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-800">{error}</p>}

              {examStep === 0 && (
                <section className="max-w-3xl space-y-5">
                  <div>
                    <h3 className="m-0 text-lg font-black">Start with the basics</h3>
                    <p className="m-0 mt-1 text-sm text-slate-500">Students see the exam title and instructions before starting.</p>
                  </div>
                  <Field label="Exam title">
                    <input autoFocus value={examDraft.title} onChange={(event) => updateDraft('title', event.target.value)} placeholder="e.g. MGPS Scholarship Exam" className="w-full rounded-xl border border-slate-300 px-4 py-3 text-base outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100" />
                  </Field>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="Academic session">
                      <input value={examDraft.academicSession} onChange={(event) => updateDraft('academicSession', event.target.value)} placeholder="2026-27" className="w-full rounded-xl border border-slate-300 px-3 py-2.5" />
                    </Field>
                    <Field label="Exam status">
                      <select value={examDraft.status} onChange={(event) => updateDraft('status', event.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2.5">
                        <option value="draft">Draft — not visible to students</option>
                        <option value="published">Published — available when scheduled</option>
                        <option value="closed">Closed</option>
                      </select>
                    </Field>
                  </div>
                  <Field label="Instructions shown before the exam">
                    <textarea rows="5" maxLength="10000" value={examDraft.instructions} onChange={(event) => updateDraft('instructions', event.target.value)} placeholder="Explain the rules, materials allowed, and how to submit." className="w-full rounded-xl border border-slate-300 px-3 py-2.5" />
                  </Field>
                </section>
              )}

              {examStep === 1 && (
                <section className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="m-0 text-lg font-black">Set a separate exam window for each class</h3>
                      <p className="m-0 mt-1 text-sm text-slate-500">Students can start during this window. The exam auto-submits at the closing time.</p>
                    </div>
                    <button type="button" disabled={!overview.classes.length} onClick={addSchedule} className="rounded-xl border border-indigo-200 px-4 py-2.5 text-sm font-bold text-indigo-700 disabled:opacity-40">+ Add class</button>
                  </div>
                  {!overview.classes.length && <p className="rounded-xl bg-amber-50 p-4 text-sm text-amber-800">Create a class in Management before scheduling an exam.</p>}
                  {examDraft.classSchedules.map((schedule, index) => (
                    <article key={index} className="rounded-2xl border border-slate-200 p-4 sm:p-5">
                      <div className="mb-4 flex items-center justify-between">
                        <h4 className="m-0 font-extrabold">Class schedule {index + 1}</h4>
                        {examDraft.classSchedules.length > 1 && <button type="button" onClick={() => removeSchedule(index)} className="text-xs font-bold text-rose-700">Remove</button>}
                      </div>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <Field label="Class">
                          <select value={schedule.className} onChange={(event) => updateSchedule(index, 'className', event.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2.5">
                            <option value="">Choose a class</option>
                            {overview.classes.map((item) => <option key={item.id} value={item.name} disabled={examDraft.classSchedules.some((other, row) => row !== index && other.className === item.name)}>{item.name}</option>)}
                          </select>
                        </Field>
                        <Field label="Exam starts">
                          <input type="datetime-local" value={schedule.startsAt} onChange={(event) => updateSchedule(index, 'startsAt', event.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2.5" />
                        </Field>
                        <Field label="Exam closes (auto-submit)">
                          <input type="datetime-local" value={schedule.endsAt} onChange={(event) => updateSchedule(index, 'endsAt', event.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2.5" />
                        </Field>
                        <Field label="Enrollment closes (optional)">
                          <input
                            type="datetime-local"
                            max={schedule.endsAt}
                            value={schedule.enrollmentEndsAt || ''}
                            onChange={(event) => updateSchedule(index, 'enrollmentEndsAt', event.target.value)}
                            className="w-full rounded-xl border border-slate-300 px-3 py-2.5"
                          />
                          <span className="mt-1 block text-[11px] text-slate-500">Leave blank to accept enrollments until the exam closes. You can extend this deadline later from the dashboard.</span>
                        </Field>
                        <Field label="Release result after (optional)">
                          <input type="datetime-local" value={schedule.resultReleaseAt || ''} onChange={(event) => updateSchedule(index, 'resultReleaseAt', event.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2.5" />
                        </Field>
                      </div>
                    </article>
                  ))}
                </section>
              )}

              {examStep === 2 && (
                <section className="mx-auto max-w-3xl space-y-5">
                  <div>
                    <h3 className="m-0 text-lg font-black">How should the test timer work?</h3>
                    <p className="m-0 mt-1 text-sm text-slate-500">The class closing time remains the final deadline in either mode.</p>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {[
                      ['whole_exam', 'One timer for the whole exam', 'Students use one shared time limit across all sections.'],
                      ['per_section', 'Separate time for every section', 'Set a time limit on each section in the next step.'],
                    ].map(([value, title, description]) => (
                      <button key={value} type="button" onClick={() => updateDraft('durationMode', value)} className={`rounded-2xl border-2 p-4 text-left transition ${examDraft.durationMode === value ? 'border-indigo-500 bg-indigo-50' : 'border-slate-200 hover:border-slate-300'}`}>
                        <span className="block font-extrabold">{title}</span>
                        <span className="mt-1 block text-sm text-slate-500">{description}</span>
                      </button>
                    ))}
                  </div>
                  {examDraft.durationMode === 'whole_exam' && (
                    <Field label="Whole-exam time limit (minutes)">
                      <input type="number" min="1" max="600" value={examDraft.durationMinutes} onChange={(event) => updateDraft('durationMinutes', Number(event.target.value))} className="w-full max-w-xs rounded-xl border border-slate-300 px-3 py-2.5" />
                    </Field>
                  )}
                  <Field label="Can students move between sections?">
                    <select value={String(examDraft.sectionSwitchingEnabled)} onChange={(event) => updateDraft('sectionSwitchingEnabled', event.target.value === 'true')} className="w-full rounded-xl border border-slate-300 px-3 py-2.5">
                      <option value="true">Yes — allow section switching</option>
                      <option value="false">No — keep students in the current section</option>
                    </select>
                  </Field>
                </section>
              )}

              {examStep === 3 && (
                <section className="space-y-5">
                  <div>
                    <h3 className="m-0 text-lg font-black">Build each class's test paper</h3>
                    <p className="m-0 mt-1 text-sm text-slate-500">Choose a class, add sections, then enter questions and answer keys.</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {examDraft.classSchedules.filter((schedule) => schedule.className).map((schedule) => (
                      <button key={schedule.className} type="button" onClick={() => { setPaperClassName(schedule.className); setError(''); }} className={`rounded-full px-4 py-2 text-sm font-bold ${paperClassName === schedule.className ? 'bg-indigo-600 text-white' : 'border border-slate-200 bg-white text-slate-700'}`}>
                        {schedule.className}
                      </button>
                    ))}
                  </div>
                  {editablePaper && (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-indigo-50 p-4">
                        <div>
                          <p className="m-0 text-xs font-bold uppercase tracking-wide text-indigo-600">Paper for</p>
                          <p className="m-0 mt-1 font-black">{paperClassName}</p>
                        </div>
                        <button type="button" onClick={() => updatePaperSections([...editablePaper.sections, emptySection()])} className="rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-bold text-white">+ Add section</button>
                      </div>
                      {editablePaper.sections.map((section, sectionIndex) => (
                        <article key={section.id || sectionIndex} className="space-y-4 rounded-2xl border border-slate-200 p-4 sm:p-5">
                          <div className="grid gap-3 sm:grid-cols-[1fr_180px_auto]">
                            <Field label={`Section ${sectionIndex + 1}`}>
                              <input value={section.name} onChange={(event) => updateSection(sectionIndex, 'name', event.target.value)} placeholder="e.g. Mathematics" className="w-full rounded-xl border border-slate-300 px-3 py-2.5" />
                            </Field>
                            {examDraft.durationMode === 'per_section' && (
                              <Field label="Time (minutes)">
                                <input type="number" min="1" value={section.durationMinutes} onChange={(event) => updateSection(sectionIndex, 'durationMinutes', Number(event.target.value))} className="w-full rounded-xl border border-slate-300 px-3 py-2.5" />
                              </Field>
                            )}
                            {editablePaper.sections.length > 1 && <button type="button" onClick={() => updatePaperSections(editablePaper.sections.filter((_, row) => row !== sectionIndex))} className="self-end pb-3 text-xs font-bold text-rose-700">Remove section</button>}
                          </div>
                          {section.questions.map((question, questionIndex) => {
                            const options = question.optionsText.split('\n').map((option) => option.trim()).filter(Boolean);
                            return (
                              <div key={question.id || questionIndex} className="grid gap-3 rounded-xl bg-slate-50 p-4 md:grid-cols-2">
                                <Field label={`Question ${questionIndex + 1}`} className="md:col-span-2">
                                  <textarea rows="2" value={question.prompt} onChange={(event) => updateQuestion(sectionIndex, questionIndex, 'prompt', event.target.value)} placeholder="Type the question" className="w-full rounded-xl border border-slate-300 px-3 py-2.5" />
                                </Field>
                                <Field label="Answer options (one per line)">
                                  <textarea rows="4" value={question.optionsText} onChange={(event) => updateQuestion(sectionIndex, questionIndex, 'optionsText', event.target.value)} placeholder={'Option 1\\nOption 2\\nOption 3'} className="w-full rounded-xl border border-slate-300 px-3 py-2.5" />
                                </Field>
                                <div className="space-y-3">
                                  <Field label="Correct answer">
                                    <select value={options.length && Number(question.correctOptionIndex) < options.length ? question.correctOptionIndex : ''} onChange={(event) => updateQuestion(sectionIndex, questionIndex, 'correctOptionIndex', Number(event.target.value))} className="w-full rounded-xl border border-slate-300 px-3 py-2.5">
                                      <option value="">Choose correct option</option>
                                      {options.map((option, optionIndex) => <option key={`${option}-${optionIndex}`} value={optionIndex}>{String.fromCharCode(65 + optionIndex)}. {option}</option>)}
                                    </select>
                                  </Field>
                                  <Field label="Marks">
                                    <input type="number" min="0.01" step="0.01" value={question.marks} onChange={(event) => updateQuestion(sectionIndex, questionIndex, 'marks', Number(event.target.value))} className="w-full rounded-xl border border-slate-300 px-3 py-2.5" />
                                  </Field>
                                  <button type="button" disabled={section.questions.length === 1} onClick={() => updateSection(sectionIndex, 'questions', section.questions.filter((_, row) => row !== questionIndex))} className="text-xs font-bold text-rose-700 disabled:opacity-30">Remove question</button>
                                </div>
                              </div>
                            );
                          })}
                          <button type="button" onClick={() => updateSection(sectionIndex, 'questions', [...section.questions, emptyQuestion()])} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-bold">+ Add question</button>
                        </article>
                      ))}
                    </>
                  )}
                </section>
              )}

              {examStep === 4 && (
                <section className="mx-auto max-w-3xl space-y-5">
                  <div>
                    <h3 className="m-0 text-lg font-black">Review before saving</h3>
                    <p className="m-0 mt-1 text-sm text-slate-500">Go back to any step if something needs changing.</p>
                  </div>
                  <article className="rounded-2xl border border-slate-200 p-5">
                    <p className="m-0 text-xs font-bold uppercase tracking-wide text-indigo-600">Exam</p>
                    <h4 className="mb-1 mt-2 text-xl font-black">{examDraft.title || 'Untitled exam'}</h4>
                    <p className="m-0 text-sm text-slate-500">Session {examDraft.academicSession} · {examDraft.status} · {examDraft.durationMode === 'whole_exam' ? `${examDraft.durationMinutes} minutes total` : 'Timed sections'}</p>
                    <p className="mb-0 mt-3 whitespace-pre-wrap text-sm text-slate-600">{examDraft.instructions || 'No student instructions added.'}</p>
                  </article>
                  <div className="space-y-3">
                    {examDraft.classSchedules.map((schedule) => {
                      const paper = examDraft.classPapers.find((item) => item.className === schedule.className);
                      const questionCount = paper?.sections.reduce((count, section) => count + section.questions.length, 0) || 0;
                      return (
                        <article key={schedule.className} className="rounded-2xl border border-slate-200 p-4">
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div>
                              <h4 className="m-0 font-black">{schedule.className}</h4>
                              <p className="m-0 mt-1 text-sm text-slate-500">{schedule.startsAt ? new Date(schedule.startsAt).toLocaleString() : 'Start not set'} – {schedule.endsAt ? new Date(schedule.endsAt).toLocaleString() : 'Closing time not set'}</p>
                              <p className="m-0 mt-1 text-xs text-slate-500">Enrollment closes: {schedule.enrollmentEndsAt ? new Date(schedule.enrollmentEndsAt).toLocaleString() : 'When the exam closes'}</p>
                            </div>
                            <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold">{paper?.sections.length || 0} sections · {questionCount} questions</span>
                          </div>
                          {schedule.resultReleaseAt && <p className="mb-0 mt-3 text-xs text-slate-500">Results release: {new Date(schedule.resultReleaseAt).toLocaleString()}</p>}
                        </article>
                      );
                    })}
                  </div>
                </section>
              )}
            </div>

            <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-3 border-t bg-white p-4">
              <button type="button" onClick={() => setExamDraft(null)} className="rounded-xl px-4 py-2.5 text-sm font-bold text-slate-500">Cancel</button>
              <div className="flex gap-2">
                {examStep > 0 && <button type="button" onClick={() => { setExamStep((step) => step - 1); setError(''); }} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-bold">Back</button>}
                {examStep < examSteps.length - 1 ? (
                  <button type="button" onClick={continueExamStep} className="rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-bold text-white">Continue</button>
                ) : (
                  <button type="submit" disabled={saving} className="rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-bold text-white disabled:opacity-50">{saving ? 'Saving…' : examDraft.id ? 'Save changes' : 'Create exam'}</button>
                )}
              </div>
            </div>
          </form>
        </div>
      )}

      {detailResult && (
        <div className="fixed inset-0 z-[110] overflow-y-auto bg-slate-950/60 p-3 sm:p-8">
          <section className="mx-auto max-w-4xl rounded-2xl bg-white p-5 shadow-2xl sm:p-7">
            <div className="flex items-start justify-between"><div><p className="m-0 text-xs font-black uppercase tracking-widest text-indigo-600">Full result</p><h2 className="mb-0 mt-1 text-2xl font-black">{detailResult.student.name}</h2><p className="m-0 mt-1 text-sm text-slate-500">{detailResult.student.enrollmentNumber} · {detailResult.student.className}</p></div><button type="button" onClick={() => setDetailResult(null)} className="rounded-lg px-3 py-2 text-2xl text-slate-400" aria-label="Close">×</button></div>
            <div className="my-5 grid gap-3 sm:grid-cols-3"><div className="rounded-xl bg-indigo-50 p-4"><p className="m-0 text-xs text-slate-500">Marks</p><p className="mb-0 mt-1 text-xl font-black">{detailResult.score} / {detailResult.totalMarks}</p></div><div className="rounded-xl bg-emerald-50 p-4"><p className="m-0 text-xs text-slate-500">Percentage</p><p className="mb-0 mt-1 text-xl font-black">{detailResult.percentage}%</p></div><div className="rounded-xl bg-slate-50 p-4"><p className="m-0 text-xs text-slate-500">Started / submitted</p><p className="mb-0 mt-1 text-sm font-bold">{new Date(detailResult.startedAt).toLocaleString()}<br />{detailResult.submittedAt ? new Date(detailResult.submittedAt).toLocaleString() : 'Not submitted'}</p></div></div>
            {detailResult.sections.map((section, index) => <article key={section.name} className="mb-4 rounded-xl border p-4"><h3 className="m-0 font-black">{index + 1}. {section.name}<span className="ml-2 text-xs font-semibold text-slate-500">Time: {durationLabel(section.elapsedSeconds)}</span></h3><div className="mt-3 space-y-3">{section.questions.map((question, questionIndex) => <div key={questionIndex} className={`rounded-lg p-3 ${question.isCorrect ? 'bg-emerald-50' : 'bg-rose-50'}`}><p className="m-0 font-bold">{questionIndex + 1}. {question.prompt} <span className="text-xs font-medium">({question.marks} marks)</span></p><p className="mb-0 mt-1 text-sm">Student: {question.selectedOptionIndex === null ? 'Not answered' : question.options[question.selectedOptionIndex]}</p><p className="mb-0 text-sm">Correct: {question.options[question.correctOptionIndex]}</p></div>)}</div></article>)}
          </section>
        </div>
      )}
    </div>
  );
}

export default ScholarshipExam;
