import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Button, Card, Form, Input, Modal, Progress, Radio, Select, Spin, Tag } from 'antd';
import { ArrowLeftOutlined, ArrowRightOutlined, BookOutlined, ClockCircleOutlined, LogoutOutlined, PlusOutlined, TrophyOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { apiRequest } from './api.js';

const formatDate = (value) => (value ? dayjs(value).format('DD MMM YYYY, h:mm A') : 'Not scheduled');
const remainingLabel = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
const initialForm = { name: '', className: '', email: '', mobile: '', guardianName: '', password: '' };

function StudentPortal() {
  const [session, setSession] = useState(null);
  const [classes, setClasses] = useState([]);
  const [exams, setExams] = useState([]);
  const [page, setPage] = useState('login');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [enrollmentNotice, setEnrollmentNotice] = useState(null);
  const [siblingsOpen, setSiblingsOpen] = useState(false);
  const [instructionExam, setInstructionExam] = useState(null);
  const [examAttempt, setExamAttempt] = useState(null);
  const [questionIndex, setQuestionIndex] = useState(0);
  const [answerBusy, setAnswerBusy] = useState(false);
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [result, setResult] = useState(null);
  const [resultExam, setResultExam] = useState(null);
  const [loginResult, setLoginResult] = useState(null);
  const submitInFlight = useRef(false);
  const finishInFlight = useRef(false);

  const loadSession = useCallback(async () => {
    setLoading(true);
    try {
      const [current, classResponse] = await Promise.all([
        apiRequest('/scholarship-exams/students/session'),
        apiRequest('/scholarship-exams/classes'),
      ]);
      setClasses(classResponse.classes.map((name) => ({ value: name, label: name })));
      if (current.authenticated) {
        setSession(current);
        setPage(current.requiresStudentSelection ? 'select-student' : 'home');
      }
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadExams = useCallback(async () => {
    try {
      const data = await apiRequest('/scholarship-exams/students/exams');
      setExams(data.exams);
    } catch (loadError) {
      setError(loadError.message);
    }
  }, []);

  useEffect(() => { loadSession(); }, [loadSession]);
  useEffect(() => {
    if (session?.student && page === 'home') loadExams();
  }, [loadExams, page, session?.student]);

  const onSignup = async (values) => {
    setBusy(true);
    setError('');
    try {
      const data = await apiRequest('/scholarship-exams/students/signup', { method: 'POST', body: values });
      setSession({ student: data.student, siblings: data.siblings });
      setEnrollmentNotice(data.student);
      setPage('home');
    } catch (signupError) {
      setError(signupError.message);
    } finally {
      setBusy(false);
    }
  };

  const onLogin = async (values) => {
    setBusy(true);
    setError('');
    try {
      const data = await apiRequest('/scholarship-exams/students/login', { method: 'POST', body: values });
      setSession(data);
      setLoginResult(data);
      setPage(data.requiresStudentSelection ? 'select-student' : 'home');
    } catch (loginError) {
      setError(loginError.message);
    } finally {
      setBusy(false);
    }
  };

  const selectStudent = async (enrollmentNumber) => {
    setBusy(true);
    try {
      const data = await apiRequest('/scholarship-exams/students/select', {
        method: 'POST',
        body: { enrollmentNumber },
      });
      setSession((current) => ({ ...current, student: data.student, requiresStudentSelection: false }));
      setPage('home');
    } catch (selectError) {
      setError(selectError.message);
    } finally {
      setBusy(false);
    }
  };

  const logout = async () => {
    setBusy(true);
    try {
      await apiRequest('/scholarship-exams/students/logout', { method: 'POST' });
      setSession(null);
      setExams([]);
      setExamAttempt(null);
      setPage('login');
      setError('');
    } catch (logoutError) {
      setError(logoutError.message);
    } finally {
      setBusy(false);
    }
  };

  const addSibling = async (values) => {
    setBusy(true);
    try {
      const data = await apiRequest('/scholarship-exams/students/siblings', { method: 'POST', body: values });
      setSession((current) => ({ ...current, siblings: [...(current?.siblings || []), data.student] }));
      setEnrollmentNotice(data.student);
      setSiblingsOpen(false);
      await apiRequest('/scholarship-exams/students/select', {
        method: 'POST',
        body: { enrollmentNumber: data.student.enrollmentNumber },
      });
      setSession((current) => ({ ...current, student: data.student, requiresStudentSelection: false }));
      await loadExams();
    } catch (siblingError) {
      setError(siblingError.message);
    } finally {
      setBusy(false);
    }
  };

  const openExam = async (exam) => {
    setError('');
    if (exam.status === 'in_progress' && exam.attemptId) {
      try {
        await openAttempt(exam.attemptId);
      } catch (attemptError) {
        setError(attemptError.message);
      }
      return;
    }
    try {
      const data = await apiRequest(`/scholarship-exams/students/exams/${exam.id}`);
      setInstructionExam(data.exam);
    } catch (examError) {
      setError(examError.message);
    }
  };

  const openAttempt = async (attemptId) => {
    const data = await apiRequest(`/scholarship-exams/students/attempts/${attemptId}`);
    if (data.attempt.status === 'submitted') {
      setPage('home');
      await loadExams();
      return;
    }
    setExamAttempt(data.attempt);
    setQuestionIndex(0);
    setPage('test');
  };

  const beginExam = async () => {
    if (!instructionExam) return;
    setBusy(true);
    setError('');
    try {
      const data = await apiRequest(`/scholarship-exams/students/exams/${instructionExam.id}/start`, { method: 'POST' });
      setInstructionExam(null);
      await openAttempt(data.attemptId);
    } catch (startError) {
      setError(startError.message);
    } finally {
      setBusy(false);
    }
  };

  const currentSectionIndex = useMemo(() => (
    examAttempt?.exam?.sections.findIndex((section) => section.id === examAttempt.currentSectionId) ?? -1
  ), [examAttempt]);
  const currentSection = examAttempt?.exam?.sections[currentSectionIndex];
  const currentQuestion = currentSection?.questions[questionIndex];
  const currentAnswer = currentQuestion ? examAttempt.answers[currentQuestion.id] : null;

  useEffect(() => {
    if (page !== 'test' || !examAttempt) return undefined;
    const tick = async () => {
      const now = Date.now();
      const examSeconds = Math.ceil((new Date(examAttempt.deadlineAt).getTime() - now) / 1000);
      const sectionSeconds = examAttempt.exam.durationMode === 'per_section' && currentSection
        ? Math.ceil((
          new Date(examAttempt.currentSectionStartedAt).getTime() +
          (currentSection.durationMinutes || examAttempt.exam.durationMinutes) * 60_000 -
          now
        ) / 1000)
        : examSeconds;
      setRemainingSeconds(Math.max(0, Math.min(examSeconds, sectionSeconds)));
      if (examSeconds <= 0) {
        await submitAttempt();
      } else if (sectionSeconds <= 0 && currentSectionIndex >= 0) {
        await finishSection(true);
      }
    };
    const interval = window.setInterval(() => { tick(); }, 1000);
    tick();
    return () => window.clearInterval(interval);
  }, [examAttempt, page, currentSection, currentSectionIndex]);

  const saveAnswer = async (question, selectedOptionIndex) => {
    if (!examAttempt || !question) return;
    setAnswerBusy(true);
    try {
      await apiRequest(`/scholarship-exams/students/attempts/${examAttempt.id}/answers`, {
        method: 'PUT',
        body: { questionId: question.id, selectedOptionIndex },
      });
      setExamAttempt((current) => ({
        ...current,
        answers: { ...current.answers, [question.id]: selectedOptionIndex },
      }));
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setAnswerBusy(false);
    }
  };

  const submitAttempt = async () => {
    if (!examAttempt || examAttempt.status === 'submitted' || submitInFlight.current) return;
    submitInFlight.current = true;
    try {
      await apiRequest(`/scholarship-exams/students/attempts/${examAttempt.id}/submit`, { method: 'POST' });
      setExamAttempt(null);
      setPage('home');
      setError('');
      await loadExams();
    } catch (submitError) {
      setError(submitError.message);
    } finally {
      submitInFlight.current = false;
    }
  };

  const finishSection = async (automatic = false) => {
    if (!examAttempt || currentSectionIndex < 0 || !currentSection || finishInFlight.current) return;
    const nextSection = examAttempt.exam.sections[currentSectionIndex + 1];
    if (!nextSection) {
      await submitAttempt();
      return;
    }
    finishInFlight.current = true;
    try {
      const data = await apiRequest(
        `/scholarship-exams/students/attempts/${examAttempt.id}/sections/${nextSection.id}/finish`,
        { method: 'POST' }
      );
      if (data.completed) {
        setExamAttempt(null);
        setPage('home');
        await loadExams();
      } else {
        setExamAttempt((current) => ({
          ...current,
          currentSectionId: data.nextSectionId,
          currentSectionStartedAt: new Date().toISOString(),
        }));
        setQuestionIndex(0);
      }
    } catch (finishError) {
      if (!automatic) setError(finishError.message);
    } finally {
      finishInFlight.current = false;
    }
  };

  const showResult = async (exam) => {
    setError('');
    try {
      const data = await apiRequest(`/scholarship-exams/students/results/${exam.id}`);
      setResult(data);
      setResultExam(exam);
    } catch (resultError) {
      setError(resultError.message);
    }
  };

  if (loading) {
    return <main className="grid min-h-screen place-items-center bg-slate-50"><Spin size="large" /></main>;
  }

  if (session?.requiresStudentSelection || page === 'select-student') {
    const siblings = session?.siblings || loginResult?.siblings || [];
    return (
      <main className="grid min-h-screen place-items-center bg-[#f2f5fb] p-5">
        <Card className="w-full max-w-xl rounded-3xl shadow-lg">
          <p className="text-xs font-bold uppercase tracking-widest text-indigo-600">Family exam account</p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">Select a student</h1>
          <p className="text-sm text-slate-500">Choose the child whose exam portal you want to open.</p>
          {error && <Alert className="mb-4" type="error" showIcon message={error} />}
          <div className="space-y-2">{siblings.map((student) => (
            <button key={student.enrollmentNumber} type="button" disabled={busy} onClick={() => selectStudent(student.enrollmentNumber)} className="flex w-full items-center justify-between rounded-xl border border-slate-200 p-4 text-left hover:border-indigo-400 hover:bg-indigo-50">
              <span><strong className="block text-slate-800">{student.name}</strong><small className="text-slate-500">{student.className} · {student.enrollmentNumber}</small></span><ArrowRightOutlined className="text-indigo-600" />
            </button>
          ))}</div>
          <Button className="mt-4" onClick={logout}>Sign out</Button>
        </Card>
      </main>
    );
  }

  if (!session?.student || page === 'login' || page === 'signup') {
    const signup = page === 'signup';
    return (
      <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#101c3a] px-4 py-8">
        <div className="absolute -left-20 -top-24 h-80 w-80 rounded-full bg-blue-500/20 blur-3xl" />
        <div className="absolute -bottom-28 -right-20 h-96 w-96 rounded-full bg-cyan-400/10 blur-3xl" />
        <div className="relative grid w-full max-w-5xl overflow-hidden rounded-[28px] bg-white shadow-2xl md:grid-cols-[.9fr_1.1fr]">
          <section className="hidden flex-col justify-between bg-gradient-to-br from-[#1b2b54] to-[#4768e8] p-10 text-white md:flex">
            <div className="text-sm font-extrabold tracking-wider">MARIGOLD PUBLIC SCHOOL</div>
            <div><TrophyOutlined className="mb-4 text-3xl text-amber-300" /><h1 className="text-4xl font-semibold leading-tight">Your scholarship exam starts here.</h1><p className="mt-4 text-sm leading-7 text-blue-100/80">Register once, keep your enrollment number safe, and access your class test from any device.</p></div>
            <p className="m-0 text-xs text-blue-100/60">MGPS · Scholarship Examination Portal</p>
          </section>
          <section className="p-6 sm:p-10">
            <p className="text-xs font-black uppercase tracking-widest text-indigo-600">{signup ? 'New student registration' : 'Student access'}</p>
            <h2 className="mt-2 text-3xl font-semibold text-slate-900">{signup ? 'Create your exam account' : 'Welcome back'}</h2>
            <p className="mt-2 text-sm text-slate-500">{signup ? 'Register your details; your unique enrollment number will appear after signup.' : 'Sign in with email, mobile number, or enrollment number.'}</p>
            {error && <Alert className="mt-5" type="error" showIcon message={error} />}
            {signup ? (
              <Form layout="vertical" className="mt-5" initialValues={initialForm} onFinish={onSignup}>
                <Form.Item label="Student full name" name="name" rules={[{ required: true, min: 2 }]}><Input size="large" maxLength={120} /></Form.Item>
                <Form.Item label="Class" name="className" rules={[{ required: true }]}><Select size="large" options={classes} placeholder="Choose class" /></Form.Item>
                <div className="grid gap-3 sm:grid-cols-2"><Form.Item label="Parent / guardian name" name="guardianName"><Input size="large" maxLength={120} /></Form.Item><Form.Item label="Mobile number" name="mobile" rules={[{ required: true }]}><Input size="large" maxLength={20} /></Form.Item></div>
                <Form.Item label="Parent / guardian email" name="email" rules={[{ required: true, type: 'email' }]}><Input size="large" type="email" autoComplete="email" /></Form.Item>
                <Form.Item label="Create password" name="password" rules={[{ required: true, min: 8 }]}><Input.Password size="large" autoComplete="new-password" /></Form.Item>
                <Button type="primary" htmlType="submit" size="large" block loading={busy} disabled={!classes.length}>Create student account</Button>
                {!classes.length && <p className="mt-3 text-xs text-amber-700">Registrations are not open yet. Please check with your school.</p>}
              </Form>
            ) : (
              <Form layout="vertical" className="mt-5" onFinish={onLogin}>
                <Form.Item label="Email, mobile, or enrollment number" name="identifier" rules={[{ required: true }]}><Input size="large" autoComplete="username" placeholder="Email / mobile / MGPS-SCH-…" /></Form.Item>
                <Form.Item label="Password" name="password" rules={[{ required: true }]}><Input.Password size="large" autoComplete="current-password" /></Form.Item>
                <Form.Item label="Enrollment number (for family login)" name="enrollmentNumber"><Input size="large" placeholder="Optional when using shared family email / mobile" /></Form.Item>
                <Button type="primary" htmlType="submit" size="large" block loading={busy}>Sign in to exam portal</Button>
              </Form>
            )}
            <button type="button" onClick={() => { setError(''); setPage(signup ? 'login' : 'signup'); }} className="mt-5 w-full text-center text-sm font-semibold text-indigo-600">
              {signup ? 'Already registered? Sign in' : 'New here? Create a student account'}
            </button>
            <p className="mt-4 text-center text-xs text-slate-400">For account help, contact your school. Password recovery is not available in this portal.</p>
          </section>
        </div>
      </main>
    );
  }

  if (page === 'test' && examAttempt && currentSection) {
    const percent = examAttempt.exam.durationMode === 'per_section'
      ? Math.max(0, Math.min(100, (remainingSeconds / ((currentSection.durationMinutes || examAttempt.exam.durationMinutes) * 60)) * 100))
      : Math.max(0, Math.min(100, (remainingSeconds / Math.max(1, (new Date(examAttempt.deadlineAt) - new Date(examAttempt.startedAt)) / 1000)) * 100));
    const chosen = examAttempt.answers[currentQuestion?.id];
    return (
      <main className="min-h-screen bg-slate-100 pb-10">
        <header className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 border-b bg-white px-4 py-3 shadow-sm sm:px-8">
          <div><p className="m-0 text-xs font-bold uppercase tracking-widest text-indigo-600">Online examination</p><h1 className="m-0 text-lg font-bold text-slate-900">{examAttempt.exam.title}</h1></div>
          <div className="flex items-center gap-2 rounded-xl bg-amber-50 px-3 py-2 font-mono font-bold text-amber-800"><ClockCircleOutlined /> {remainingLabel(remainingSeconds)}</div>
        </header>
        <div className="mx-auto max-w-4xl px-4 pt-6 sm:px-7">
          <div className="mb-4 flex flex-wrap gap-2">{examAttempt.exam.sections.map((section, index) => <Tag key={section.id} color={section.id === currentSection.id ? 'blue' : 'default'}>{index + 1}. {section.name}</Tag>)}</div>
          <Progress percent={percent} showInfo={false} status={remainingSeconds < 60 ? 'exception' : 'active'} />
          <Card className="mt-4 rounded-2xl shadow-sm">
            <div className="mb-5 flex flex-wrap items-start justify-between gap-3"><div><p className="m-0 text-xs font-bold uppercase tracking-widest text-slate-400">Section {currentSectionIndex + 1} of {examAttempt.exam.sections.length}</p><h2 className="m-0 mt-1 text-xl font-bold">{currentSection.name}</h2></div><span className="text-sm text-slate-500">Question {questionIndex + 1} of {currentSection.questions.length}</span></div>
            {currentQuestion && <>
              <p className="text-lg font-semibold leading-7 text-slate-800">{currentQuestion.prompt}</p>
              <Radio.Group value={chosen} onChange={(event) => saveAnswer(currentQuestion, event.target.value)} className="mt-3 flex w-full flex-col gap-3">
                {currentQuestion.options.map((option, index) => <Radio key={`${currentQuestion.id}-${index}`} value={index} className="!m-0 rounded-xl border border-slate-200 p-4 hover:border-indigo-300">{option}</Radio>)}
              </Radio.Group>
            </>}
            <div className="mt-7 flex flex-wrap items-center justify-between gap-3 border-t pt-5">
              <Button icon={<ArrowLeftOutlined />} disabled={questionIndex === 0 || answerBusy} onClick={() => setQuestionIndex((value) => Math.max(0, value - 1))}>Previous</Button>
              <div className="flex flex-wrap gap-2">
                {questionIndex < currentSection.questions.length - 1
                  ? <Button type="primary" icon={<ArrowRightOutlined />} iconPosition="end" loading={answerBusy} onClick={() => setQuestionIndex((value) => value + 1)}>Next question</Button>
                  : currentSectionIndex < examAttempt.exam.sections.length - 1
                    ? <Button type="primary" icon={<ArrowRightOutlined />} iconPosition="end" onClick={() => finishSection(false)}>Finish section</Button>
                    : <Button danger type="primary" onClick={submitAttempt}>Submit exam</Button>}
              </div>
            </div>
          </Card>
          <p className="mt-3 text-center text-xs text-slate-500">Your answers are saved as you select them. The exam auto-submits when the timer ends.</p>
        </div>
        <Modal open={Boolean(error)} title="Exam update" onCancel={() => setError('')} footer={<Button type="primary" onClick={() => setError('')}>Continue</Button>}>{error}</Modal>
      </main>
    );
  }

  const student = session.student;
  const siblingOptions = (session.siblings || []).map((sibling) => ({
    value: sibling.enrollmentNumber,
    label: `${sibling.name} · ${sibling.className} · ${sibling.enrollmentNumber}`,
  }));
  return (
    <main className="min-h-screen bg-[#f4f6fb] text-slate-800">
      <header className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-4 py-3 shadow-sm sm:px-8">
        <div className="flex items-center gap-3"><div className="grid h-10 w-10 place-items-center rounded-xl bg-indigo-600 text-lg text-white"><TrophyOutlined /></div><div><p className="m-0 text-xs font-bold uppercase tracking-wider text-indigo-600">MGPS Scholarship Exam</p><h1 className="m-0 text-base font-bold">{student.name}</h1></div></div>
        <div className="flex flex-wrap items-center gap-2">
          {siblingOptions.length > 1 && <Select value={student.enrollmentNumber} options={siblingOptions} onChange={selectStudent} className="min-w-[220px]" />}
          <Button icon={<PlusOutlined />} onClick={() => setSiblingsOpen(true)}>Add sibling</Button>
          <Button icon={<LogoutOutlined />} onClick={logout} loading={busy}>Sign out</Button>
        </div>
      </header>
      <div className="mx-auto max-w-6xl px-4 py-7 sm:px-8">
        {error && <Alert className="mb-5" type="error" showIcon message={error} closable onClose={() => setError('')} />}
        <section className="mb-6 rounded-2xl bg-gradient-to-r from-[#1b2b54] to-[#4768e8] p-6 text-white shadow-lg sm:p-8">
          <p className="m-0 text-xs font-bold uppercase tracking-widest text-blue-100/70">Your scholarship exam workspace</p>
          <h2 className="mb-1 mt-2 text-2xl font-semibold">Welcome, {student.name.split(' ')[0]}</h2>
          <p className="m-0 text-sm text-blue-100/80">{student.className} <span className="px-2">·</span> Enrollment number <strong className="text-white">{student.enrollmentNumber}</strong></p>
          <p className="mb-0 mt-2 text-xs text-blue-100/70">Keep your enrollment number safe. Use it with your password to sign in again.</p>
        </section>
        <div className="mb-4 flex items-end justify-between gap-3"><div><h2 className="m-0 text-xl font-bold">Your exams</h2><p className="m-0 mt-1 text-sm text-slate-500">Only exams assigned to {student.className} appear here.</p></div><Button icon={<BookOutlined />} onClick={loadExams}>Refresh</Button></div>
        <div className="grid gap-4 md:grid-cols-2">
          {exams.map((exam) => {
            const available = exam.status === 'available' || exam.status === 'in_progress';
            const resultReady = exam.resultsReleased && exam.status === 'submitted';
            return <Card key={exam.id} className="rounded-2xl shadow-sm" title={<div><p className="m-0 font-bold">{exam.title}</p><p className="m-0 mt-1 text-xs font-normal text-slate-500">{exam.academicSession}</p></div>} extra={<Tag color={exam.status === 'submitted' ? 'green' : available ? 'blue' : 'default'}>{exam.status.replace('_', ' ')}</Tag>}>
              <div className="space-y-2 text-sm text-slate-600"><p className="m-0"><ClockCircleOutlined className="mr-2" />{formatDate(exam.startsAt)} – {formatDate(exam.endsAt)}</p>{exam.score !== null && <p className="m-0 font-semibold">Score: {exam.score} / {exam.totalMarks}</p>}{exam.resultsReleased ? <p className="m-0 text-xs text-emerald-700">Results published for your class</p> : <p className="m-0 text-xs text-slate-500">Result: {exam.resultReleaseAt ? `Coming soon · ${formatDate(exam.resultReleaseAt)}` : 'Coming soon'}</p>}</div>
              <div className="mt-5 flex flex-wrap gap-2">{available && <Button type="primary" onClick={() => openExam(exam)}>{exam.status === 'in_progress' ? 'Resume test' : 'View instructions & start'}</Button>}{exam.status === 'submitted' && <Button disabled={!resultReady} onClick={() => showResult(exam)}>{resultReady ? 'Full result' : 'Results coming soon'}</Button>}</div>
            </Card>;
          })}
          {!exams.length && <Card className="rounded-2xl text-center md:col-span-2"><TrophyOutlined className="text-3xl text-indigo-500" /><p className="mb-0 mt-3 font-semibold">No exams are scheduled for your class yet.</p><p className="mb-0 mt-1 text-sm text-slate-500">Your school will publish exams and instructions here.</p></Card>}
        </div>
      </div>

      <Modal open={Boolean(enrollmentNotice)} title="Your enrollment number" footer={null} onCancel={() => setEnrollmentNotice(null)}>
        {enrollmentNotice && <div className="text-center"><div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-emerald-50 text-2xl text-emerald-600"><TrophyOutlined /></div><p className="mt-4 text-sm text-slate-600">Keep this number safe. You can use your enrollment number or your family email/mobile with your password to log in.</p><p className="rounded-xl bg-indigo-50 py-4 font-mono text-xl font-bold tracking-wide text-indigo-800">{enrollmentNotice.enrollmentNumber}</p><p className="text-sm font-semibold">{enrollmentNotice.name} · {enrollmentNotice.className}</p><Button type="primary" onClick={() => setEnrollmentNotice(null)}>Continue to exam portal</Button></div>}
      </Modal>
      <Modal open={Boolean(instructionExam)} title={instructionExam?.title || 'Exam instructions'} confirmLoading={busy} onCancel={() => setInstructionExam(null)} onOk={beginExam} okText="Start exam" cancelText="Not now">
        <p className="text-sm text-slate-500">Your exam is available from {formatDate(instructionExam?.startsAt)} until {formatDate(instructionExam?.endsAt)}. Starting late means you get only the remaining time before the class exam window closes.</p>
        {instructionExam?.instructions ? <div className="my-4 whitespace-pre-wrap rounded-xl bg-amber-50 p-4 text-sm leading-6 text-amber-950">{instructionExam.instructions}</div> : <p className="my-4 rounded-xl bg-slate-50 p-4 text-sm text-slate-500">No extra instructions were provided.</p>}
        <p className="text-xs text-slate-500">After you start, the exam timer runs continuously. Your paper will auto-submit when the time expires.</p>
      </Modal>
      <Modal open={siblingsOpen} title="Add another child" footer={null} onCancel={() => setSiblingsOpen(false)}>
        <p className="text-sm text-slate-500">The new student will receive a separate enrollment number and will share this family's email, mobile number, and password.</p>
        <Form layout="vertical" onFinish={addSibling} initialValues={{ guardianName: student.guardianName }}>
          <Form.Item label="Student full name" name="name" rules={[{ required: true, min: 2 }]}><Input /></Form.Item>
          <Form.Item label="Class" name="className" rules={[{ required: true }]}><Select options={classes} placeholder="Choose class" /></Form.Item>
          <Form.Item label="Parent / guardian name" name="guardianName"><Input /></Form.Item>
          <div className="flex justify-end gap-2"><Button onClick={() => setSiblingsOpen(false)}>Cancel</Button><Button type="primary" htmlType="submit" loading={busy}>Add sibling</Button></div>
        </Form>
      </Modal>
      <Modal open={Boolean(result)} title={resultExam?.title ? `Full result · ${resultExam.title}` : 'Full result'} width={780} footer={<Button onClick={() => { setResult(null); setResultExam(null); }}>Close</Button>} onCancel={() => { setResult(null); setResultExam(null); }}>
        {result && <><div className="mb-4 grid gap-3 sm:grid-cols-3"><Card size="small"><strong>Marks</strong><p className="mb-0 text-xl font-bold">{result.score} / {result.totalMarks}</p></Card><Card size="small"><strong>Percentage</strong><p className="mb-0 text-xl font-bold">{result.percentage}%</p></Card><Card size="small"><strong>Submitted</strong><p className="mb-0 text-sm">{formatDate(result.submittedAt)}</p></Card></div>{result.sections.map((section, index) => <Card key={section.name} size="small" className="mb-3" title={`${index + 1}. ${section.name} · ${Math.floor(section.elapsedSeconds / 60)}m ${section.elapsedSeconds % 60}s`}>{section.questions.map((question, questionIndex) => <div key={questionIndex} className={`mb-3 rounded-lg p-3 ${question.isCorrect ? 'bg-emerald-50' : 'bg-rose-50'}`}><p className="m-0 font-semibold">{questionIndex + 1}. {question.prompt}</p><p className="mb-0 mt-1 text-sm">Your answer: {question.selectedOptionIndex === null ? 'Not answered' : question.options[question.selectedOptionIndex]}</p><p className="mb-0 text-sm">Correct answer: {question.options[question.correctOptionIndex]}</p></div>)}</Card>)}</>}
      </Modal>
    </main>
  );
}

export default StudentPortal;
