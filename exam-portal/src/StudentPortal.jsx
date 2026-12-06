import { cloneElement, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Button, Card, Form, Input, Modal, Progress, Select, Space, Spin } from 'antd';
import { ArrowLeftOutlined, ArrowRightOutlined, BookOutlined, CheckOutlined, CheckCircleOutlined, ClockCircleOutlined, CloseOutlined, DeleteOutlined, FileTextOutlined, FlagOutlined, HomeOutlined, InfoCircleOutlined, LockOutlined, LogoutOutlined, MailOutlined, MenuOutlined, MoonOutlined, PhoneOutlined, PlusOutlined, SafetyCertificateOutlined, SettingOutlined, SunOutlined, TrophyOutlined, UserOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { io } from 'socket.io-client';
import {
  API_ORIGIN,
  apiRequest,
  clearStudentAccessToken,
  getStudentAccessToken,
  setStudentAccessToken,
} from './api.js';
import Logo from '../../frontend/src/assets/logo.png';

const formatDate = (value) => (value ? dayjs(value).format('DD MMM YYYY, h:mm A') : 'Not scheduled');
const remainingLabel = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
const initialForm = { name: '', className: '', email: '', mobile: '', guardianName: '', password: '' };
const signupSteps = [
  { title: 'Student', description: 'Student details', fields: ['name', 'className'] },
  { title: 'Guardian', description: 'Parent or guardian contact', fields: ['guardianName', 'mobile', 'email'] },
  { title: 'Password', description: 'Secure your account', fields: ['password'] },
];
const nationalMobile = (value) => {
  const digits = String(value || '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  return digits.length === 10 ? digits : '';
};
const readStoredTheme = () => {
  try {
    return localStorage.getItem('mgps-scholarship-theme') === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
};

function IndiaMobileInput({ value = '', onChange, ...inputProps }) {
  return (
    <Space.Compact className="w-full">
      <Input aria-label="India country code, fixed at plus 91" value="🇮🇳 +91" readOnly className="!w-24 !cursor-default !bg-slate-50 !text-center" />
      <Input
        {...inputProps}
        value={value}
        maxLength={10}
        inputMode="numeric"
        autoComplete="tel-national"
        className={`min-w-0 flex-1 ${inputProps.className || ''}`}
        onChange={(event) => onChange?.(event.target.value.replace(/\D/g, '').slice(0, 10))}
      />
    </Space.Compact>
  );
}

function AuthField({ icon: Icon, children, ...inputProps }) {
  return (
    <div className="flex items-center rounded-xl border border-white/80 bg-white/60 px-4 py-2.5 transition-all focus-within:border-indigo-400 focus-within:bg-white/90 focus-within:ring-4 focus-within:ring-indigo-100">
      {Icon && <Icon className="mr-3 shrink-0 text-lg text-slate-400" />}
      {cloneElement(children, inputProps)}
    </div>
  );
}

function StudentSignupForm({ classes, busy, onSignup }) {
  const [form] = Form.useForm();
  const [step, setStep] = useState(0);
  const [values, setValues] = useState(initialForm);
  const [stepError, setStepError] = useState('');

  const advance = async () => {
    try {
      const stepValues = await form.validateFields(signupSteps[step].fields);
      setValues((current) => ({ ...current, ...stepValues }));
      setStepError('');
      setStep((current) => Math.min(current + 1, signupSteps.length - 1));
    } catch (validationError) {
      if (!validationError?.errorFields) {
        setStepError('Unable to validate your details. Please try again.');
      }
    }
  };

  return (
    <Form
      form={form}
      layout="vertical"
      className="mt-5"
      initialValues={initialForm}
      onValuesChange={(changedValues) => setValues((current) => ({ ...current, ...changedValues }))}
      onFinish={(formValues) => onSignup({ ...values, ...formValues })}
      requiredMark={false}
      preserve
    >
      <ol aria-label="Registration progress" className="mb-6 grid grid-cols-3 gap-2">
        {signupSteps.map((signupStep, index) => {
          const complete = index < step;
          const active = index === step;
          return (
            <li key={signupStep.title} aria-current={active ? 'step' : undefined} className="text-center">
              <div className="flex items-center">
                {index > 0 && <div className={`h-0.5 flex-1 ${complete || active ? 'bg-indigo-600' : 'bg-slate-200'}`} />}
                <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-xs font-bold ${
                  complete || active ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-500'
                }`}>
                  {complete ? <CheckOutlined /> : index + 1}
                </span>
                {index < signupSteps.length - 1 && <div className={`h-0.5 flex-1 ${complete ? 'bg-indigo-600' : 'bg-slate-200'}`} />}
              </div>
              <span className={`mt-2 block text-[11px] font-bold ${active ? 'text-indigo-700' : 'text-slate-500'}`}>{signupStep.title}</span>
            </li>
          );
        })}
      </ol>
      <div aria-live="polite" className="mb-4 flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2.5">
        <span className="text-xs font-bold text-slate-700">{signupSteps[step].description}</span>
        <span className="text-[11px] font-semibold text-slate-500">Step {step + 1} of {signupSteps.length}</span>
      </div>

      <div aria-hidden={step !== 0} style={{ display: step === 0 ? undefined : 'none' }}>
        <Form.Item label={<span className="text-xs font-bold tracking-wide text-slate-700">Student Full Name</span>} name="name" rules={[{ required: true, min: 2, message: 'Enter the student’s full name.' }]}>
          <AuthField icon={UserOutlined}><Input variant="borderless" size="large" maxLength={120} autoComplete="name" placeholder="Enter full name" className="!px-0 !font-semibold" /></AuthField>
        </Form.Item>
        <Form.Item label={<span className="text-xs font-bold tracking-wide text-slate-700">Class</span>} name="className" rules={[{ required: true, message: 'Choose the student’s class.' }]}>
          <Select size="large" options={classes} placeholder="Choose class" />
        </Form.Item>
      </div>

      <div aria-hidden={step !== 1} style={{ display: step === 1 ? undefined : 'none' }}>
        <div className="grid gap-x-3 sm:grid-cols-2">
          <Form.Item label={<span className="text-xs font-bold tracking-wide text-slate-700">Parent / Guardian Name</span>} name="guardianName">
            <AuthField icon={UserOutlined}><Input variant="borderless" size="large" maxLength={120} autoComplete="name" placeholder="Guardian name" className="!px-0 !font-semibold" /></AuthField>
          </Form.Item>
          <Form.Item label={<span className="text-xs font-bold tracking-wide text-slate-700">Mobile Number</span>} name="mobile" rules={[
            { required: true, message: 'Enter a mobile number.' },
            { pattern: /^[6-9]\d{9}$/, message: 'Enter exactly 10 valid Indian mobile digits.' },
          ]}>
            <IndiaMobileInput size="large" placeholder="10-digit mobile number" />
          </Form.Item>
        </div>
        <Form.Item label={<span className="text-xs font-bold tracking-wide text-slate-700">Parent / Guardian Email</span>} name="email" rules={[{ required: true, type: 'email', message: 'Enter a valid email address.' }]}>
          <AuthField icon={UserOutlined}><Input variant="borderless" size="large" type="email" autoComplete="email" placeholder="Email address" className="!px-0 !font-semibold" /></AuthField>
        </Form.Item>
      </div>

      <div aria-hidden={step !== 2} style={{ display: step === 2 ? undefined : 'none' }}>
        <div className="mb-4 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm">
          <p className="mb-1 font-bold text-slate-800">{values.name || 'Student'} · {values.className || 'Class'}</p>
          <p className="m-0 text-xs text-slate-500">{values.email || 'Parent email'} · {values.mobile ? `🇮🇳 +91 ${values.mobile}` : 'Mobile number'}</p>
        </div>
        <Form.Item label={<span className="text-xs font-bold tracking-wide text-slate-700">Create Password</span>} name="password" rules={[{ required: true, min: 8, message: 'Password must be at least 8 characters.' }]}>
          <AuthField icon={LockOutlined}><Input.Password variant="borderless" size="large" autoComplete="new-password" placeholder="Minimum 8 characters" className="!px-0 !font-semibold" /></AuthField>
        </Form.Item>
        <p className="-mt-2 mb-4 text-xs text-slate-500">Use at least 8 characters. You can sign in later with your email, mobile number, or enrollment number.</p>
      </div>

      {stepError && <p role="alert" className="mb-3 text-xs font-semibold text-rose-700">{stepError}</p>}
      <div className="mt-2 flex gap-3">
        {step > 0 && (
          <Button size="large" icon={<ArrowLeftOutlined />} onClick={() => setStep((current) => Math.max(current - 1, 0))} className="!h-12 !font-bold">
            Back
          </Button>
        )}
        {step < signupSteps.length - 1 ? (
          <Button
            type="primary"
            size="large"
            block
            icon={<ArrowRightOutlined />}
            iconPlacement="end"
            disabled={!classes.length || busy}
            onClick={advance}
            className="!h-12 !border-0 !bg-[#17191b] !font-bold !uppercase !tracking-wider shadow-lg hover:!bg-[#25282b]"
          >
            Continue
          </Button>
        ) : (
          <Button type="primary" htmlType="submit" size="large" block loading={busy} className="!h-12 !border-0 !bg-[#17191b] !font-bold !uppercase !tracking-wider shadow-lg hover:!bg-[#25282b]">
            Create Student Account
          </Button>
        )}
      </div>
      {!classes.length && <p className="mt-3 text-xs font-semibold text-amber-700">Registrations are not open yet. Please check with your school.</p>}
    </Form>
  );
}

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
  const [sectionSwitchBusy, setSectionSwitchBusy] = useState(false);
  const [questionNavigatorOpen, setQuestionNavigatorOpen] = useState(false);
  const [testInstructionsOpen, setTestInstructionsOpen] = useState(false);
  const [submitConfirmOpen, setSubmitConfirmOpen] = useState(false);
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [result, setResult] = useState(null);
  const [resultExam, setResultExam] = useState(null);
  const [loginResult, setLoginResult] = useState(null);
  const [familyLogin, setFamilyLogin] = useState(false);
  const [theme, setTheme] = useState(readStoredTheme);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [profileSaved, setProfileSaved] = useState(false);
  const submitInFlight = useRef(false);
  const finishInFlight = useRef(false);
  const sessionRef = useRef(session);
  const pageRef = useRef(page);
  const examAttemptRef = useRef(examAttempt);
  const loadExamsRef = useRef(null);

  const loadSession = useCallback(async () => {
    setLoading(true);
    try {
      const [current, classResponse] = await Promise.all([
        apiRequest('/scholarship-exams/students/session'),
        apiRequest('/scholarship-exams/classes'),
      ]);
      setClasses(classResponse.classes.map((name) => ({ value: name, label: name })));
      if (current.authenticated) {
        setStudentAccessToken(current.token);
        const sessionData = { ...current };
        delete sessionData.token;
        setSession(sessionData);
        setPage(current.requiresStudentSelection ? 'select-student' : 'home');
      } else {
        clearStudentAccessToken();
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
      if (loadError.status === 401) {
        clearStudentAccessToken();
        setSession(null);
        setExams([]);
        setPage('login');
        setError('Your sign-in expired. Please sign in again.');
        return;
      }
      setError(loadError.message);
    }
  }, []);
  useEffect(() => {
    sessionRef.current = session;
    pageRef.current = page;
    examAttemptRef.current = examAttempt;
    loadExamsRef.current = loadExams;
  }, [examAttempt, loadExams, page, session]);

  useEffect(() => { loadSession(); }, [loadSession]);
  useEffect(() => {
    try {
      localStorage.setItem('mgps-scholarship-theme', theme);
    } catch {
      setError('Theme preference could not be saved in this browser.');
    }
  }, [theme]);
  useEffect(() => {
    if (session?.student && page === 'home') loadExams();
  }, [loadExams, page, session?.student]);

  useEffect(() => {
    if (!session?.student || !API_ORIGIN) return undefined;
    const token = getStudentAccessToken();
    if (!token) return undefined;

    const socket = io(API_ORIGIN, {
      auth: { token },
      transports: ['polling', 'websocket'],
      reconnection: true,
      timeout: 10000,
    });
    let refreshTimer = null;
    const refreshExamList = () => {
      if (
        pageRef.current !== 'home' ||
        !sessionRef.current?.student ||
        examAttemptRef.current
      ) {
        return;
      }
      if (refreshTimer) window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => {
        refreshTimer = null;
        loadExamsRef.current();
      }, 250);
    };

    socket.on('connect', refreshExamList);
    socket.on('realtime:event', (payload) => {
      if (
        payload?.eventName === 'mgps-erp-scholarship-exams-updated' ||
        payload?.eventName === 'mgps-erp-scholarship-students-updated'
      ) {
        refreshExamList();
      }
    });

    return () => {
      if (refreshTimer) window.clearTimeout(refreshTimer);
      socket.disconnect();
    };
  }, [session?.student?.enrollmentNumber]);

  const onSignup = async (values) => {
    setBusy(true);
    setError('');
    try {
      const data = await apiRequest('/scholarship-exams/students/signup', {
        method: 'POST',
        body: { ...values, mobile: `+91${values.mobile}` },
      });
      setStudentAccessToken(data.token);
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
      setStudentAccessToken(data.token);
      const sessionData = { ...data };
      delete sessionData.token;
      setSession(sessionData);
      setLoginResult({ siblings: data.siblings });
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
      setStudentAccessToken(data.token);
      setSession((current) => ({ ...current, student: data.student, requiresStudentSelection: false }));
      setPage('home');
    } catch (selectError) {
      setError(selectError.message);
    } finally {
      setBusy(false);
    }
  };

  const updateProfile = async (values) => {
    setBusy(true);
    setError('');
    setProfileSaved(false);
    try {
      const data = await apiRequest('/scholarship-exams/students/profile', {
        method: 'PUT',
        body: { ...values, mobile: `+91${values.mobile}` },
      });
      setSession((current) => ({
        ...current,
        student: data.student,
        siblings: (current?.siblings || []).map((sibling) => ({
          ...sibling,
          name: sibling.enrollmentNumber === data.student.enrollmentNumber ? data.student.name : sibling.name,
          email: data.student.email,
          mobile: data.student.mobile,
        })),
      }));
      setProfileSaved(true);
    } catch (profileError) {
      setError(profileError.message);
    } finally {
      setBusy(false);
    }
  };

  const logout = async () => {
    setBusy(true);
    try {
      await apiRequest('/scholarship-exams/students/logout', { method: 'POST' });
      clearStudentAccessToken();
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
      const selected = await apiRequest('/scholarship-exams/students/select', {
        method: 'POST',
        body: { enrollmentNumber: data.student.enrollmentNumber },
      });
      setStudentAccessToken(selected.token);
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
      if (!exam.enrolled) {
        setError('Enroll in this exam before opening its instructions.');
        return;
      }
      const data = await apiRequest(`/scholarship-exams/students/exams/${exam.id}`);
      setInstructionExam(data.exam);
    } catch (examError) {
      setError(examError.message);
    }
  };

  const enrollExam = async (exam) => {
    setBusy(true);
    setError('');
    try {
      await apiRequest(`/scholarship-exams/students/exams/${exam.id}/enroll`, { method: 'POST' });
      await loadExams();
    } catch (enrollError) {
      setError(enrollError.message);
    } finally {
      setBusy(false);
    }
  };

  const openAttempt = async (attemptId) => {
    const data = await apiRequest(`/scholarship-exams/students/attempts/${attemptId}`);
    if (data.attempt.status === 'submitted') {
      setPage('home');
      await loadExams();
      return;
    }
    submitInFlight.current = false;
    finishInFlight.current = false;
    setExamAttempt(data.attempt);
    setQuestionIndex(0);
    setQuestionNavigatorOpen(false);
    setSubmitConfirmOpen(false);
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
      const sectionElapsedSeconds = Number(examAttempt.sectionElapsedSeconds?.[currentSection?.id] || 0);
      const sectionSeconds = examAttempt.exam.durationMode === 'per_section' && currentSection
        ? Math.ceil((
          new Date(examAttempt.currentSectionStartedAt).getTime() +
          Math.max(0, (currentSection.durationMinutes || examAttempt.exam.durationMinutes) * 60 - sectionElapsedSeconds) * 1000 -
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

  const toggleReviewFlag = async (question) => {
    if (!examAttempt || !question || answerBusy) return;
    const markedForReview = !examAttempt.markedForReview?.[question.id];
    setAnswerBusy(true);
    try {
      await apiRequest(`/scholarship-exams/students/attempts/${examAttempt.id}/answers`, {
        method: 'PUT',
        body: { questionId: question.id, markedForReview },
      });
      setExamAttempt((current) => ({
        ...current,
        markedForReview: { ...current.markedForReview, [question.id]: markedForReview },
      }));
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setAnswerBusy(false);
    }
  };

  const clearAnswer = async (question) => {
    if (question && examAttempt?.answers[question.id] !== null && examAttempt?.answers[question.id] !== undefined) {
      await saveAnswer(question, null);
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
    let nextSection = examAttempt.exam.sections[currentSectionIndex + 1];
    if (automatic && examAttempt.exam.durationMode === 'per_section' && examAttempt.exam.sectionSwitchingEnabled) {
      const sections = examAttempt.exam.sections;
      nextSection = Array.from({ length: sections.length - 1 }, (_, offset) => (
        sections[(currentSectionIndex + offset + 1) % sections.length]
      )).find((section) => (
        (section.durationMinutes || examAttempt.exam.durationMinutes) * 60 -
        Number(examAttempt.sectionElapsedSeconds?.[section.id] || 0) > 0
      ));
    }
    if (!nextSection) {
      if (automatic) await submitAttempt();
      else setSubmitConfirmOpen(true);
      return;
    }
    await switchSection(nextSection.id, 0, automatic);
  };

  const switchSection = async (sectionId, targetQuestionIndex = 0, automatic = false) => {
    if (!examAttempt || finishInFlight.current) return false;
    const targetIndex = examAttempt.exam.sections.findIndex((section) => section.id === sectionId);
    if (targetIndex < 0) return false;
    if (sectionId === examAttempt.currentSectionId) {
      setQuestionIndex(targetQuestionIndex);
      return true;
    }
    if (!examAttempt.exam.sectionSwitchingEnabled && targetIndex !== currentSectionIndex + 1) {
      if (!automatic) setError('Sections must be completed in order for this exam.');
      return false;
    }
    finishInFlight.current = true;
    setSectionSwitchBusy(true);
    try {
      const data = await apiRequest(
        `/scholarship-exams/students/attempts/${examAttempt.id}/sections/${sectionId}/finish`,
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
          currentSectionStartedAt: data.currentSectionStartedAt,
          sectionElapsedSeconds: data.sectionElapsedSeconds,
        }));
        setQuestionIndex(targetQuestionIndex);
        setQuestionNavigatorOpen(false);
      }
      return true;
    } catch (finishError) {
      if (!automatic) setError(finishError.message);
      return false;
    } finally {
      finishInFlight.current = false;
      setSectionSwitchBusy(false);
    }
  };

  const selectExamQuestion = async (section, index) => {
    if (section.id !== examAttempt?.currentSectionId) {
      await switchSection(section.id, index);
      return;
    }
    setQuestionIndex(index);
    setQuestionNavigatorOpen(false);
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
    const coreModules = [
      {
        icon: BookOutlined,
        tint: 'text-indigo-600 bg-indigo-50 border-indigo-200',
        title: 'Student Portal',
        body: 'Track your daily progress, access report cards, and manage live assignments instantly.',
      },
      {
        icon: TrophyOutlined,
        tint: 'text-violet-600 bg-violet-50 border-violet-200',
        title: 'Teacher Suite',
        body: 'Simplify grading, capture instant attendance, and manage student analytics seamlessly.',
      },
      {
        icon: FileTextOutlined,
        tint: 'text-sky-600 bg-sky-50 border-sky-200',
        title: 'Clerk Office',
        body: 'Manage structured fees, process accounts, admissions, and fast documentation.',
      },
      {
        icon: SafetyCertificateOutlined,
        tint: 'text-fuchsia-600 bg-fuchsia-50 border-fuchsia-200',
        title: 'Admin Control',
        body: 'Total campus operational control, configuration setups, and overall high-level security.',
      },
    ];

    return (
      <main className="relative flex min-h-screen w-full flex-col overflow-hidden bg-[#fdfdfd] font-sans text-slate-900 lg:flex-row">
        <section className="relative hidden min-h-screen w-full flex-col justify-between overflow-hidden p-12 lg:flex lg:w-[48%]">
          <div className="relative z-10 flex animate-fadeIn items-center gap-2">
            <div className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
            <span className="font-mono text-xs font-bold uppercase tracking-widest text-slate-500">Marigold Digital Ecosystem</span>
          </div>
          <div className="relative z-10 my-auto max-w-xl space-y-8 py-10">
            <div className="animate-fadeInUp space-y-3">
              <div className="inline-flex items-center justify-center rounded-xl border border-white/80 bg-white/60 px-4 py-1.5 text-xs font-bold uppercase tracking-wide text-indigo-600 shadow-sm backdrop-blur-md">
                🚀 Welcome to the Future
              </div>
              <h1 className="text-4xl font-black leading-tight tracking-tight text-slate-900 lg:text-5xl">
                MGHUB <br />
                <span className="bg-gradient-to-r from-[#17191b] via-blue-700 to-blue-500 bg-clip-text text-3xl font-extrabold text-transparent lg:text-4xl">
                  Smart Way Of Education
                </span>
              </h1>
              <p className="max-w-md text-sm font-medium leading-relaxed text-slate-500">
                An all-in-one unified intelligence hub to track progress, streamline operations, and boost collaborative academic growth.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-4 pt-4">
              {coreModules.map(({ icon: ModuleIcon, tint, title, body }) => (
                <div key={title} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_8px_30px_rgba(15,23,42,0.07)] transition-transform hover:-translate-y-1">
                  <div className={`mb-2 flex h-9 w-9 items-center justify-center rounded-xl border ${tint}`}>
                    <ModuleIcon className="text-lg" />
                  </div>
                  <h2 className="text-sm font-bold text-slate-800">{title}</h2>
                  <p className="mt-1 text-xs leading-normal text-slate-500">{body}</p>
                </div>
              ))}
            </div>
          </div>
          <p className="relative z-10 text-[11px] font-mono font-medium uppercase tracking-wider text-slate-400">
            © {new Date().getFullYear()} Marigold School Behror. Powered by MGHUB.
          </p>
        </section>

        <section className="relative z-10 flex w-full items-center justify-center px-4 py-6 sm:px-8 sm:py-10 lg:w-[52%] lg:p-12">
          <div className="w-full max-w-[440px] rounded-[2rem] border border-slate-200 bg-white p-6 shadow-[0_8px_30px_rgba(15,23,42,0.07),0_1.5px_4px_rgba(15,23,42,0.04)] sm:p-10">
            <div className="mb-7 flex flex-col items-center space-y-4 text-center lg:items-start lg:text-left">
                <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl border border-slate-200 bg-white p-2 shadow-md">
                <img src={Logo} alt="Marigold School Logo" className="h-full w-full object-contain" />
              </div>
              <div>
                <h2 className="max-w-[300px] text-2xl font-black leading-tight tracking-tight text-slate-900 sm:text-3xl">Marigold School, Behror</h2>
                <p className="mt-1 text-sm font-semibold tracking-wide text-slate-500">
                  {signup ? 'MGPS Exam Portal · Student Registration' : 'MGPS Exam Portal · Sign In Below'}
                </p>
              </div>
            </div>
            <p className="text-xs font-bold uppercase tracking-wide text-slate-700">{signup ? 'New Student Registration' : 'Student Access'}</p>
            <h3 className="mt-1 text-xl font-black tracking-tight text-slate-900">{signup ? 'Create your exam account' : 'Sign in to continue'}</h3>
            <p className="mt-1 text-sm font-medium leading-relaxed text-slate-500">
              {signup ? 'Complete three quick steps. Your enrollment number will appear after signup.' : 'Use your email, mobile number, or enrollment number.'}
            </p>
            {error && (
              <div className="mt-5 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3.5 text-xs font-semibold text-rose-800 shadow-sm">
                <SafetyCertificateOutlined className="mt-0.5 shrink-0 text-rose-600" />
                <span>{error}</span>
              </div>
            )}
            {signup ? (
              <StudentSignupForm classes={classes} busy={busy} onSignup={onSignup} />
            ) : (
              <Form layout="vertical" className="mt-6" onFinish={onLogin} requiredMark={false}>
                <Form.Item
                  label={<span className="text-xs font-bold tracking-wide text-slate-700">Email, Mobile, or Enrollment Number</span>}
                  name="identifier"
                  rules={[{ required: true, message: 'Enter your email, mobile, or enrollment number.' }]}
                >
                  <AuthField icon={UserOutlined}><Input variant="borderless" size="large" autoComplete="username" placeholder="Email / mobile / MGPS-SCH-…" className="!px-0 !font-semibold" /></AuthField>
                </Form.Item>
                <Form.Item
                  label={<span className="text-xs font-bold tracking-wide text-slate-700">Private Password</span>}
                  name="password"
                  rules={[{ required: true, message: 'Enter your password.' }]}
                >
                  <AuthField icon={LockOutlined}><Input.Password variant="borderless" size="large" autoComplete="current-password" placeholder="Your password" className="!px-0 !font-semibold" /></AuthField>
                </Form.Item>
                <button type="button" onClick={() => setFamilyLogin((current) => !current)} className="mb-4 text-left text-xs font-semibold text-indigo-600 hover:text-indigo-800">
                  {familyLogin ? 'Hide family enrollment number' : 'Signing in with shared family email or mobile?'}
                </button>
                {familyLogin && (
                  <Form.Item
                    label={<span className="text-xs font-bold tracking-wide text-slate-700">Enrollment Number (For Family Login)</span>}
                    name="enrollmentNumber"
                  >
                    <AuthField icon={UserOutlined}><Input variant="borderless" size="large" placeholder="Enter the student’s enrollment number" className="!px-0 !font-semibold" /></AuthField>
                  </Form.Item>
                )}
                <Button type="primary" htmlType="submit" size="large" block loading={busy} className="!mt-1 !h-14 !border-0 !bg-[#17191b] !font-bold !uppercase !tracking-wider shadow-lg hover:!bg-[#25282b]">
                  Sign In to Exam Portal <ArrowRightOutlined className="ml-2" />
                </Button>
              </Form>
            )}
            <button type="button" onClick={() => { setError(''); setPage(signup ? 'login' : 'signup'); }} className="mt-5 w-full text-center text-sm font-semibold text-indigo-600 hover:text-indigo-800">
              {signup ? 'Already registered? Sign in' : 'New here? Create a student account'}
            </button>
            <p className="mt-5 text-center text-xs font-medium leading-relaxed text-slate-400">
              {signup ? 'Your account uses secure school-approved student access.' : 'For account help, contact your school. Password recovery is not available in this portal.'}
            </p>
          </div>
        </section>
      </main>
    );
  }

  if (page === 'test' && examAttempt && currentSection) {
    const allQuestions = examAttempt.exam.sections.flatMap((section) => section.questions);
    const answeredCount = allQuestions.filter((question) => (
      examAttempt.answers[question.id] !== null && examAttempt.answers[question.id] !== undefined
    )).length;
    const markedCount = allQuestions.filter((question) => examAttempt.markedForReview?.[question.id]).length;
    const sectionDurationSeconds = (currentSection.durationMinutes || examAttempt.exam.durationMinutes) * 60;
    const percent = examAttempt.exam.durationMode === 'per_section'
      ? Math.max(0, Math.min(100, (remainingSeconds / Math.max(1, sectionDurationSeconds)) * 100))
      : Math.max(0, Math.min(100, (remainingSeconds / Math.max(1, (new Date(examAttempt.deadlineAt) - new Date(examAttempt.startedAt)) / 1000)) * 100));
    const questionNumber = examAttempt.exam.sections
      .slice(0, currentSectionIndex)
      .reduce((total, section) => total + section.questions.length, 0) + questionIndex + 1;
    const canSwitchSections = examAttempt.exam.sectionSwitchingEnabled;
    const renderQuestionNavigator = () => (
      <div className="space-y-5">
        {examAttempt.exam.sections.map((section, sectionIndex) => {
          const sectionAnswered = section.questions.filter((question) => (
            examAttempt.answers[question.id] !== null && examAttempt.answers[question.id] !== undefined
          )).length;
          const sectionLocked = !canSwitchSections && section.id !== currentSection.id;
          return (
            <section key={section.id} aria-label={`${section.name}, ${sectionAnswered} of ${section.questions.length} answered`}>
              <button
                type="button"
                disabled={sectionLocked || sectionSwitchBusy || answerBusy}
                onClick={() => section.id !== currentSection.id && switchSection(section.id, 0)}
                className="mb-2 flex w-full items-center justify-between gap-2 text-left disabled:cursor-not-allowed"
              >
                <span className="truncate text-xs font-extrabold uppercase tracking-wider">{sectionIndex + 1}. {section.name}</span>
                <span className="shrink-0 text-[11px] font-semibold text-slate-500">{sectionAnswered}/{section.questions.length}</span>
              </button>
              <div className="grid grid-cols-5 gap-2 sm:grid-cols-6 lg:grid-cols-5">
                {section.questions.map((question, index) => {
                  const answered = examAttempt.answers[question.id] !== null && examAttempt.answers[question.id] !== undefined;
                  const marked = Boolean(examAttempt.markedForReview?.[question.id]);
                  const current = section.id === currentSection.id && index === questionIndex;
                  const status = current ? 'Current' : marked ? 'Marked for review' : answered ? 'Answered' : 'Not answered';
                  const buttonColor = current
                    ? 'border-indigo-600 bg-indigo-600 text-white shadow-md shadow-indigo-200/50'
                    : marked
                      ? 'border-amber-300 bg-amber-50 text-amber-800 hover:border-amber-400'
                      : answered
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:border-emerald-400'
                        : 'border-slate-200 bg-white text-slate-600 hover:border-indigo-300 hover:bg-indigo-50';
                  return (
                    <button
                      key={question.id}
                      type="button"
                      aria-label={`${section.name}, question ${index + 1}, ${status}`}
                      aria-pressed={current}
                      disabled={sectionLocked || sectionSwitchBusy || answerBusy}
                      onClick={() => selectExamQuestion(section, index)}
                      className={`exam-palette-button relative grid aspect-square min-h-10 place-items-center rounded-xl border text-sm font-extrabold transition disabled:cursor-not-allowed disabled:opacity-50 ${buttonColor}`}
                    >
                      {index + 1}
                      {marked && <FlagOutlined aria-hidden="true" className={`absolute -right-1 -top-1 text-[10px] ${current ? 'text-amber-300' : 'text-amber-600'}`} />}
                    </button>
                  );
                })}
              </div>
            </section>
          );
        })}
        <div className="grid grid-cols-2 gap-2 border-t border-slate-200 pt-4 text-[11px] font-semibold text-slate-500">
          <span className="flex items-center gap-2"><i className="h-3 w-3 rounded bg-indigo-600" />Current</span>
          <span className="flex items-center gap-2"><i className="h-3 w-3 rounded bg-emerald-200" />Answered</span>
          <span className="flex items-center gap-2"><i className="h-3 w-3 rounded bg-amber-200" />Review</span>
          <span className="flex items-center gap-2"><i className="h-3 w-3 rounded border border-slate-300 bg-white" />Unanswered</span>
        </div>
      </div>
    );
    return (
      <main className={`exam-workspace min-h-screen pb-28 text-slate-800 ${theme === 'dark' ? 'theme-dark' : ''}`}>
        <header className="exam-header sticky top-0 z-20 border-b border-slate-200 bg-white/95 shadow-sm backdrop-blur">
          <div className="mx-auto flex min-h-[76px] max-w-[1440px] items-center justify-between gap-3 px-4 py-3 sm:px-7">
            <div className="flex min-w-0 items-center gap-3">
              <img src={Logo} alt="Marigold School" className="h-11 w-11 shrink-0 rounded-xl bg-white p-1 object-contain shadow-sm" />
              <div className="min-w-0">
                <p className="m-0 text-[10px] font-black uppercase tracking-[0.18em] text-indigo-600">MGPS Exam Portal</p>
                <h1 className="m-0 truncate text-sm font-extrabold text-slate-900 sm:text-base">{examAttempt.exam.title}</h1>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2 sm:gap-3">
              <button type="button" onClick={() => setTestInstructionsOpen(true)} className="exam-header-action hidden items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 transition hover:border-indigo-300 hover:text-indigo-700 sm:flex">
                <InfoCircleOutlined /> Instructions
              </button>
              <div className={`exam-timer flex items-center gap-2 rounded-xl px-3 py-2 font-mono text-sm font-black tabular-nums sm:px-4 sm:text-base ${remainingSeconds <= 300 ? 'timer-urgent' : ''}`}>
                <ClockCircleOutlined className="text-base" />
                <span aria-label={`Time remaining ${remainingLabel(remainingSeconds)}`}>{remainingLabel(remainingSeconds)}</span>
                <span className="hidden text-[10px] font-bold uppercase tracking-wider opacity-70 sm:inline">left</span>
              </div>
              <button type="button" aria-label="Review and submit exam" disabled={answerBusy || sectionSwitchBusy} onClick={() => setSubmitConfirmOpen(true)} className="hidden rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-extrabold text-white shadow-sm transition hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50 sm:inline-flex">
                Submit test
              </button>
              <button type="button" onClick={() => setTestInstructionsOpen(true)} aria-label="View instructions" className="exam-icon-action grid h-10 w-10 place-items-center rounded-xl border border-slate-200 text-slate-600 sm:hidden">
                <InfoCircleOutlined />
              </button>
            </div>
          </div>
        </header>

        <div className="mx-auto max-w-[1440px] px-4 pt-5 sm:px-7 sm:pt-7">
          <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="m-0 text-xs font-bold text-slate-500">{session.student.className} <span className="px-1.5">·</span> {examAttempt.exam.academicSession}</p>
              <h2 className="mb-0 mt-1 text-xl font-black tracking-tight text-slate-900 sm:text-2xl">{currentSection.name}</h2>
              <p className="mb-0 mt-1 text-xs font-semibold text-slate-500">Section {currentSectionIndex + 1} of {examAttempt.exam.sections.length}</p>
            </div>
            <div className="flex items-center gap-2 text-xs font-bold text-slate-500">
              <span className="rounded-lg bg-white px-3 py-2 shadow-sm"><CheckCircleOutlined className="mr-1.5 text-emerald-600" />{answeredCount} answered</span>
              <span className="rounded-lg bg-white px-3 py-2 shadow-sm"><FlagOutlined className="mr-1.5 text-amber-600" />{markedCount} review</span>
              <button type="button" onClick={() => setQuestionNavigatorOpen(true)} className="exam-header-action rounded-lg bg-indigo-600 px-3 py-2 text-white shadow-sm transition hover:bg-indigo-700 lg:hidden">Question list</button>
            </div>
          </div>

          <nav aria-label="Exam sections" className="exam-section-tabs mb-5 flex gap-2 overflow-x-auto pb-1">
            {examAttempt.exam.sections.map((section, index) => {
              const active = section.id === currentSection.id;
              const locked = !canSwitchSections && !active;
              const count = section.questions.filter((question) => (
                examAttempt.answers[question.id] !== null && examAttempt.answers[question.id] !== undefined
              )).length;
              return (
                <button
                  key={section.id}
                  type="button"
                  disabled={locked || sectionSwitchBusy || answerBusy}
                  onClick={() => switchSection(section.id, 0)}
                  aria-current={active ? 'step' : undefined}
                  className={`exam-section-tab flex shrink-0 items-center gap-2 rounded-xl border px-3.5 py-2.5 text-left text-xs font-extrabold transition sm:px-4 ${active ? 'active' : ''} disabled:cursor-not-allowed disabled:opacity-50`}
                >
                  <span className="grid h-6 w-6 place-items-center rounded-lg bg-slate-100 text-[10px]">{index + 1}</span>
                  <span className="max-w-[150px] truncate">{section.name}</span>
                  <span className="opacity-60">{count}/{section.questions.length}</span>
                </button>
              );
            })}
          </nav>

          <Progress className="exam-progress mb-5" percent={percent} showInfo={false} status={remainingSeconds <= 60 ? 'exception' : 'active'} />

          <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
            <section className="exam-question-card min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4 sm:px-7">
                <div>
                  <p className="m-0 text-[10px] font-black uppercase tracking-[0.16em] text-slate-400">Question {questionNumber} <span className="px-1">/</span> {allQuestions.length}</p>
                  <p className="m-0 mt-1 text-xs font-semibold text-slate-500">Question {questionIndex + 1} of {currentSection.questions.length} in this section</p>
                </div>
                {currentQuestion?.marks !== undefined && <span className="rounded-lg bg-indigo-50 px-3 py-1.5 text-xs font-extrabold text-indigo-700">{currentQuestion.marks} mark{currentQuestion.marks === 1 ? '' : 's'}</span>}
              </div>
              {currentQuestion && (
                <div key={currentQuestion.id} className="exam-question-transition px-5 py-6 sm:px-7 sm:py-8">
                  <h3 className="mb-6 whitespace-pre-wrap text-base font-bold leading-7 text-slate-900 sm:text-lg sm:leading-8">{currentQuestion.prompt}</h3>
                  <div role="radiogroup" aria-label="Answer choices" className="space-y-3">
                    {currentQuestion.options.map((option, index) => {
                      const selected = examAttempt.answers[currentQuestion.id] === index;
                      return (
                        <button
                          key={`${currentQuestion.id}-${index}`}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          disabled={answerBusy}
                          onClick={() => saveAnswer(currentQuestion, index)}
                          className={`exam-answer-option flex w-full items-start gap-3 rounded-xl border p-4 text-left transition sm:p-5 ${selected ? 'selected' : ''} disabled:cursor-wait disabled:opacity-70`}
                        >
                          <span className={`mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full border text-xs font-black ${selected ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-slate-300 bg-white text-slate-500'}`}>
                            {String.fromCharCode(65 + index)}
                          </span>
                          <span className="min-w-0 flex-1 whitespace-pre-wrap text-sm font-semibold leading-6">{option}</span>
                          {selected && <CheckCircleOutlined aria-hidden="true" className="mt-1 shrink-0 text-indigo-600" />}
                        </button>
                      );
                    })}
                  </div>
                  <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-5">
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={answerBusy || sectionSwitchBusy}
                        onClick={() => toggleReviewFlag(currentQuestion)}
                        className={`exam-secondary-action inline-flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-extrabold transition disabled:opacity-50 ${examAttempt.markedForReview?.[currentQuestion.id] ? 'review-active' : ''}`}
                      >
                        <FlagOutlined />{examAttempt.markedForReview?.[currentQuestion.id] ? 'Remove review mark' : 'Mark for review'}
                      </button>
                      <button
                        type="button"
                        disabled={answerBusy || examAttempt.answers[currentQuestion.id] === null || examAttempt.answers[currentQuestion.id] === undefined}
                        onClick={() => clearAnswer(currentQuestion)}
                        className="exam-secondary-action inline-flex items-center gap-2 rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs font-bold text-slate-600 transition hover:border-rose-200 hover:text-rose-700 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <DeleteOutlined />Clear answer
                      </button>
                    </div>
                    <p aria-live="polite" className="m-0 text-[11px] font-semibold text-slate-400">{answerBusy ? 'Saving…' : 'Answers save automatically'}</p>
                  </div>
                  <div className="mt-5 hidden items-center justify-between border-t border-slate-100 pt-5 sm:flex">
                    <button
                      type="button"
                      disabled={questionIndex === 0 || answerBusy || sectionSwitchBusy}
                      onClick={() => setQuestionIndex((value) => Math.max(0, value - 1))}
                      className="exam-nav-button inline-flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-extrabold transition hover:border-indigo-300 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <ArrowLeftOutlined />Previous
                    </button>
                    {questionIndex < currentSection.questions.length - 1 ? (
                      <button
                        type="button"
                        disabled={answerBusy || sectionSwitchBusy}
                        onClick={() => setQuestionIndex((value) => value + 1)}
                        className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-xs font-extrabold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-50"
                      >
                        Next question<ArrowRightOutlined />
                      </button>
                    ) : currentSectionIndex < examAttempt.exam.sections.length - 1 ? (
                      <button
                        type="button"
                        disabled={answerBusy || sectionSwitchBusy}
                        onClick={() => finishSection(false)}
                        className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-xs font-extrabold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-50"
                      >
                        Next section<ArrowRightOutlined />
                      </button>
                    ) : (
                      <button type="button" aria-label="Submit this exam" disabled={answerBusy || sectionSwitchBusy} onClick={() => setSubmitConfirmOpen(true)} className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-5 py-2.5 text-xs font-extrabold text-white shadow-sm transition hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50">
                        Submit test<CheckOutlined />
                      </button>
                    )}
                  </div>
                </div>
              )}
            </section>

            <aside className="exam-question-sidebar hidden rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:sticky lg:top-24 lg:block">
              <div className="mb-4 flex items-center justify-between">
                <div><h3 className="m-0 text-sm font-black">Question palette</h3><p className="m-0 mt-1 text-[11px] font-semibold text-slate-500">Jump to a question</p></div>
                <span className="grid h-9 w-9 place-items-center rounded-xl bg-indigo-50 text-indigo-700"><BookOutlined /></span>
              </div>
              {renderQuestionNavigator()}
            </aside>
          </div>
          <p className="mb-0 mt-5 text-center text-[11px] font-medium text-slate-400">Your exam submits automatically when its timer or scheduled window ends. Do not refresh the page if your connection is interrupted; sign back in to resume.</p>
        </div>

        <div className="exam-mobile-actions fixed inset-x-0 bottom-0 z-20 border-t border-slate-200 bg-white/95 px-3 py-3 shadow-[0_-8px_24px_rgba(15,23,42,0.08)] backdrop-blur sm:hidden">
          <div className="mx-auto max-w-lg">
            <div className="flex items-center gap-2">
              <button type="button" aria-label="Previous question" disabled={questionIndex === 0 || answerBusy || sectionSwitchBusy} onClick={() => setQuestionIndex((value) => Math.max(0, value - 1))} className="exam-nav-button grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-slate-200 disabled:opacity-40"><ArrowLeftOutlined /></button>
              <button type="button" onClick={() => setQuestionNavigatorOpen(true)} className="exam-nav-button flex h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-slate-200 text-xs font-extrabold"><BookOutlined />Questions {questionNumber}/{allQuestions.length}</button>
              {questionIndex < currentSection.questions.length - 1 ? (
                <button type="button" aria-label="Next question" disabled={answerBusy || sectionSwitchBusy} onClick={() => setQuestionIndex((value) => value + 1)} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-indigo-600 text-white disabled:opacity-50"><ArrowRightOutlined /></button>
              ) : currentSectionIndex < examAttempt.exam.sections.length - 1 ? (
                <button type="button" aria-label="Next section" disabled={answerBusy || sectionSwitchBusy} onClick={() => finishSection(false)} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-indigo-600 text-white disabled:opacity-50"><ArrowRightOutlined /></button>
              ) : (
                <button type="button" aria-label="Submit test" disabled={answerBusy || sectionSwitchBusy} onClick={() => setSubmitConfirmOpen(true)} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-rose-600 text-white disabled:cursor-not-allowed disabled:opacity-50"><CheckOutlined /></button>
              )}
            </div>
            <button type="button" aria-label="Review and submit exam" disabled={answerBusy || sectionSwitchBusy} onClick={() => setSubmitConfirmOpen(true)} className="mt-2 w-full rounded-lg py-1 text-[11px] font-extrabold text-rose-700 transition hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-50">
              Review and submit exam
            </button>
          </div>
        </div>

        {questionNavigatorOpen && (
          <div className="exam-drawer-backdrop fixed inset-0 z-40 lg:hidden" onClick={() => setQuestionNavigatorOpen(false)}>
            <section role="dialog" aria-modal="true" aria-label="Question navigator" onClick={(event) => event.stopPropagation()} className="exam-question-drawer absolute inset-x-0 bottom-0 max-h-[88vh] overflow-y-auto rounded-t-3xl bg-white p-5 pb-8 shadow-2xl">
              <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-slate-300" />
              <div className="mb-5 flex items-center justify-between gap-3">
                <div><h3 className="m-0 text-lg font-black">Question palette</h3><p className="m-0 mt-1 text-xs text-slate-500">{answeredCount} answered · {markedCount} marked for review</p></div>
                <button type="button" aria-label="Close question navigator" onClick={() => setQuestionNavigatorOpen(false)} className="grid h-10 w-10 place-items-center rounded-xl bg-slate-100"><CloseOutlined /></button>
              </div>
              {renderQuestionNavigator()}
            </section>
          </div>
        )}

        <Modal open={testInstructionsOpen} title={<span className="font-black">Exam instructions</span>} onCancel={() => setTestInstructionsOpen(false)} footer={<Button type="primary" onClick={() => setTestInstructionsOpen(false)}>Continue test</Button>}>
          <div className="whitespace-pre-wrap text-sm leading-6 text-slate-600">{examAttempt.exam.instructions || 'Read each question carefully. Your answers are saved automatically. The exam will submit when the timer or scheduled window ends.'}</div>
        </Modal>
        <Modal
          open={submitConfirmOpen}
          title={<span className="font-black">Submit this exam?</span>}
          onCancel={() => setSubmitConfirmOpen(false)}
          okText="Submit exam"
          okButtonProps={{ danger: true, loading: submitInFlight.current, disabled: answerBusy || sectionSwitchBusy }}
          onOk={async () => {
            setSubmitConfirmOpen(false);
            await submitAttempt();
          }}
        >
          <p className="text-sm leading-6 text-slate-600">You have answered <strong>{answeredCount} of {allQuestions.length}</strong> questions. {allQuestions.length - answeredCount > 0 ? `${allQuestions.length - answeredCount} ${allQuestions.length - answeredCount === 1 ? 'question is' : 'questions are'} unanswered. ` : ''}{markedCount > 0 ? `${markedCount} ${markedCount === 1 ? 'question is' : 'questions are'} marked for review. ` : ''}Once submitted, you cannot change your answers.</p>
        </Modal>
        <Modal open={Boolean(error)} title="Exam update" onCancel={() => setError('')} footer={<Button type="primary" onClick={() => setError('')}>Continue</Button>}>{error}</Modal>
      </main>
    );
  }

  const student = session.student;
  const siblingOptions = (session.siblings || []).map((sibling) => ({
    value: sibling.enrollmentNumber,
    label: `${sibling.name} · ${sibling.className} · ${sibling.enrollmentNumber}`,
  }));
  const studentLinks = [
    { page: 'home', label: 'My exams', icon: HomeOutlined },
    { page: 'profile', label: 'Profile', icon: UserOutlined },
    { page: 'settings', label: 'Settings', icon: SettingOutlined },
  ];
  const navigateTo = (nextPage) => {
    setPage(nextPage);
    setSidebarOpen(false);
    setError('');
  };
  const sidebarContent = (mobile = false) => (
    <>
      <div className="flex items-center gap-3 border-b border-slate-100 px-5 py-5">
        <img src={Logo} alt="Marigold School" className="h-12 w-12 shrink-0 object-contain" />
        <div className="min-w-0 flex-1">
          <p className="m-0 truncate text-sm font-black text-slate-900">Marigold School</p>
          <p className="m-0 mt-0.5 truncate text-[11px] font-semibold text-slate-500">MGPS Exam Portal</p>
        </div>
        {mobile && <button type="button" onClick={() => setSidebarOpen(false)} aria-label="Close menu" className="grid h-9 w-9 place-items-center rounded-lg text-slate-500 hover:bg-slate-100"><CloseOutlined /></button>}
      </div>
      <nav aria-label="Student portal" className="flex-1 space-y-1 px-3 py-5">
        {studentLinks.map(({ page: targetPage, label, icon: LinkIcon }) => (
          <button
            key={targetPage}
            type="button"
            onClick={() => navigateTo(targetPage)}
            aria-current={page === targetPage ? 'page' : undefined}
            className={`flex w-full items-center gap-3 rounded-xl px-4 py-3 text-left text-sm font-bold transition ${
              page === targetPage
                ? 'bg-indigo-50 text-indigo-700'
                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <LinkIcon className="text-base" />
            {label}
          </button>
        ))}
      </nav>
      <div className="border-t border-slate-100 p-4">
        <button type="button" onClick={() => navigateTo('profile')} className="flex w-full items-center gap-3 rounded-xl p-2 text-left hover:bg-slate-50">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-indigo-100 font-black text-indigo-700">{student.name.slice(0, 1).toUpperCase()}</span>
          <span className="min-w-0">
            <strong className="block truncate text-sm text-slate-800">{student.name}</strong>
            <small className="block truncate text-xs text-slate-500">{student.className} · Profile</small>
          </span>
        </button>
      </div>
    </>
  );
  const currentPageTitle = page === 'profile' ? 'Your profile' : page === 'settings' ? 'Settings' : 'MGPS Exam Portal';
  const currentPageDescription = page === 'profile'
    ? 'Your student details and family contact information.'
    : page === 'settings'
      ? 'Personalize how your exam portal looks.'
      : 'Your class exams, instructions, and results.';
  return (
    <main className={`scholarship-shell flex min-h-screen text-slate-800 ${theme === 'dark' ? 'theme-dark' : 'bg-[#f4f6fb]'}`}>
      {sidebarOpen && <div className="fixed inset-0 z-40 lg:hidden">
        <button type="button" aria-label="Close navigation" onClick={() => setSidebarOpen(false)} className="absolute inset-0 bg-slate-950/50" />
        <aside className="scholarship-sidebar absolute inset-y-0 left-0 flex w-[min(84vw,290px)] flex-col border-r border-slate-200 bg-white shadow-2xl">
          {sidebarContent(true)}
        </aside>
      </div>}
      <aside className="scholarship-sidebar sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-slate-200 bg-white lg:flex">
        {sidebarContent()}
      </aside>
      <div className="min-w-0 flex-1">
        <header className="scholarship-topbar sticky top-0 z-20 flex min-h-[72px] items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-4 py-3 shadow-sm backdrop-blur sm:px-7">
          <div className="flex min-w-0 items-center gap-3">
            <Button className="!grid !h-10 !w-10 !shrink-0 !place-items-center lg:!hidden" aria-label="Open navigation" icon={<MenuOutlined />} onClick={() => setSidebarOpen(true)} />
            <img src={Logo} alt="Marigold School" className="h-9 w-9 shrink-0 object-contain lg:hidden" />
            <div className="min-w-0">
              <p className="m-0 hidden truncate text-xs font-bold uppercase tracking-wider text-indigo-600 sm:block">MGPS Exam Portal</p>
              <h1 className="m-0 truncate text-base font-bold text-slate-900">
                <span className="sm:hidden">{page === 'home' ? 'My exams' : currentPageTitle}</span>
                <span className="hidden sm:inline">{currentPageTitle}</span>
              </h1>
              <p className="hidden truncate text-xs text-slate-500 sm:block">{currentPageDescription}</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {siblingOptions.length > 1 && <Select aria-label="Select student" value={student.enrollmentNumber} options={siblingOptions} onChange={selectStudent} className="w-36 sm:w-auto sm:min-w-[210px]" />}
            <Button aria-label="Add sibling" icon={<PlusOutlined />} onClick={() => setSiblingsOpen(true)}><span className="hidden sm:inline">Add sibling</span></Button>
            <Button aria-label="Sign out" icon={<LogoutOutlined />} onClick={logout} loading={busy}><span className="hidden sm:inline">Sign out</span></Button>
          </div>
        </header>
        <div className="scholarship-content mx-auto max-w-6xl px-4 py-6 sm:px-7 sm:py-7">
          {error && <Alert className="mb-5" type="error" showIcon message={error} closable onClose={() => setError('')} />}
          {profileSaved && <Alert className="mb-5" type="success" showIcon message="Your profile has been updated." closable onClose={() => setProfileSaved(false)} />}
          {page === 'home' && <>
            <section className="mb-6 rounded-2xl bg-gradient-to-r from-[#1b2b54] to-[#4768e8] p-6 text-white shadow-lg sm:p-8">
              <p className="m-0 text-xs font-bold uppercase tracking-widest text-blue-100/70">Your MGPS exam workspace</p>
              <h2 className="mb-1 mt-2 text-2xl font-semibold">Welcome, {student.name.split(' ')[0]}</h2>
              <p className="m-0 text-sm text-blue-100/80">{student.className} <span className="px-2">·</span> Enrollment number <strong className="text-white">{student.enrollmentNumber}</strong></p>
              <p className="mb-0 mt-2 text-xs text-blue-100/70">Keep your enrollment number safe. Use it with your password to sign in again.</p>
            </section>
            <div className="exam-list-heading mb-4">
              <div className="flex items-center justify-between gap-3">
                <h2 className="m-0 text-xl font-bold">Your exams</h2>
                <Button icon={<BookOutlined />} onClick={loadExams}>Refresh</Button>
              </div>
              <p className="m-0 mt-1 text-sm text-slate-500">Enroll before the class deadline to take an exam. Completed exams remain in your history.</p>
            </div>
            <div className="exam-list-grid grid max-w-3xl gap-4">
              {exams.map((exam) => {
                const available = exam.status === 'available' || exam.status === 'in_progress';
                const canEnroll = exam.canEnroll === true;
                const resultReady = exam.resultsReleased && exam.status === 'submitted';
                const statusTone = exam.status === 'submitted'
                  ? 'is-submitted'
                  : exam.status === 'in_progress'
                    ? 'is-in-progress'
                    : exam.status === 'available' || canEnroll
                      ? 'is-available'
                      : 'is-upcoming';
                return (
                  <article key={exam.id} className="scholarship-exam-card">
                    <header className="exam-card-header">
                      <div className="min-w-0">
                        <h3 className="exam-card-title">{exam.title}</h3>
                        <p className="exam-card-session">{exam.academicSession}</p>
                      </div>
                      <span className={`exam-status-pill ${statusTone}`}>{exam.status.replace('_', ' ')}</span>
                    </header>
                    <div className="exam-card-divider" />
                    <div className="exam-card-body">
                      <div className="exam-card-details">
                        <p className="exam-card-date"><ClockCircleOutlined aria-hidden="true" />{formatDate(exam.startsAt)} – {formatDate(exam.endsAt)}</p>
                        {exam.score !== null && exam.score !== undefined && <p className="exam-card-score">Score: {exam.score} / {exam.totalMarks}</p>}
                        {canEnroll && <p className="exam-card-result">Enroll by: {formatDate(exam.enrollmentEndsAt)}</p>}
                        {exam.enrolled && exam.status === 'upcoming' && <p className="exam-card-result">You are enrolled · Exam opens {formatDate(exam.startsAt)}</p>}
                        {exam.resultsReleased
                          ? <p className="exam-card-result is-released">Results published for your class</p>
                          : <p className="exam-card-result">Result: {exam.resultReleaseAt ? `Coming soon · ${formatDate(exam.resultReleaseAt)}` : 'Coming soon'}</p>}
                      </div>
                      <div className="exam-card-actions">
                        {canEnroll && <Button type="primary" loading={busy} onClick={() => enrollExam(exam)} className="scholarship-exam-action">Enroll in exam</Button>}
                        {available && <Button type="primary" icon={<ArrowRightOutlined />} iconPlacement="end" onClick={() => openExam(exam)} className="scholarship-exam-action">{exam.status === 'in_progress' ? 'Resume test' : 'View instructions & start'}</Button>}
                        {exam.status === 'submitted' && <Button type="primary" disabled={!resultReady} onClick={() => showResult(exam)} className="scholarship-exam-action">{resultReady ? 'View full result' : 'Results coming soon'}</Button>}
                      </div>
                    </div>
                  </article>
                );
              })}
              {!exams.length && <Card className="rounded-2xl text-center md:col-span-2"><TrophyOutlined className="text-3xl text-indigo-500" /><p className="mb-0 mt-3 font-semibold">No exams are scheduled for your class yet.</p><p className="mb-0 mt-1 text-sm text-slate-500">Your school will publish exams and instructions here.</p></Card>}
            </div>
          </>}
          {page === 'profile' && (
            <div className="grid gap-5 xl:grid-cols-[0.8fr_1.2fr]">
              <Card className="scholarship-panel rounded-2xl shadow-sm">
                <div className="flex items-center gap-4">
                  <img src={Logo} alt="Marigold School" className="h-16 w-16 shrink-0 rounded-xl border border-slate-100 bg-white p-1 object-contain" />
                  <div className="min-w-0"><h2 className="m-0 truncate text-xl font-black">{student.name}</h2><p className="m-0 mt-1 text-sm text-slate-500">{student.className} · Student</p></div>
                </div>
                <div className="mt-6 space-y-4 border-t border-slate-100 pt-5 text-sm">
                  <p className="m-0"><span className="text-xs font-semibold uppercase text-slate-500">Enrollment number</span><strong className="mt-1 block font-mono">{student.enrollmentNumber}</strong></p>
                  <p className="m-0"><span className="text-xs font-semibold uppercase text-slate-500">Parent / guardian</span><strong className="mt-1 block">{student.guardianName || 'Not provided'}</strong></p>
                  <p className="m-0 flex items-center gap-2"><MailOutlined className="text-indigo-600" /><span className="break-all">{student.email}</span></p>
                  <p className="m-0 flex items-center gap-2"><PhoneOutlined className="text-indigo-600" /><span>+91 {nationalMobile(student.mobile) || student.mobile}</span></p>
                </div>
              </Card>
              <Card className="scholarship-panel rounded-2xl shadow-sm" title={<span className="font-bold">Edit profile and family contact</span>}>
                <p className="mb-5 text-sm text-slate-500">Your email and mobile number are shared by siblings on this family account.</p>
                <Form
                  key={student.enrollmentNumber}
                  layout="vertical"
                  initialValues={{ name: student.name, email: student.email, mobile: nationalMobile(student.mobile) }}
                  onFinish={updateProfile}
                >
                  <Form.Item label="Student name" name="name" rules={[{ required: true, min: 2, max: 120, message: 'Enter a name between 2 and 120 characters.' }]}>
                    <Input size="large" maxLength={120} autoComplete="name" />
                  </Form.Item>
                  <Form.Item label="Family email" name="email" rules={[{ required: true, type: 'email', message: 'Enter a valid email address.' }]}>
                    <Input size="large" type="email" autoComplete="email" />
                  </Form.Item>
                  <Form.Item label="Family mobile number" name="mobile" rules={[
                    { required: true, message: 'Enter a mobile number.' },
                    { pattern: /^[6-9]\d{9}$/, message: 'Enter exactly 10 valid Indian mobile digits.' },
                  ]}>
                    <IndiaMobileInput size="large" placeholder="10-digit mobile number" />
                  </Form.Item>
                  <Button type="primary" htmlType="submit" loading={busy}>Save changes</Button>
                </Form>
              </Card>
            </div>
          )}
          {page === 'settings' && (
            <Card className="scholarship-panel max-w-2xl rounded-2xl shadow-sm" title={<span className="font-bold">Appearance</span>}>
              <p className="mb-5 text-sm text-slate-500">Choose a comfortable theme for this device. Your choice is saved in this browser.</p>
              <div className="grid gap-3 sm:grid-cols-2">
                {[
                  { value: 'light', label: 'Light theme', description: 'Bright and clear', icon: SunOutlined },
                  { value: 'dark', label: 'Dark theme', description: 'Low-light friendly', icon: MoonOutlined },
                ].map(({ value, label, description, icon: ThemeIcon }) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={theme === value}
                    onClick={() => setTheme(value)}
                    className={`flex items-center gap-3 rounded-xl border p-4 text-left transition ${
                      theme === value ? 'border-indigo-500 bg-indigo-50 ring-2 ring-indigo-100' : 'border-slate-200 hover:border-indigo-300'
                    }`}
                  >
                    <ThemeIcon className="text-xl text-indigo-600" />
                    <span><strong className="block text-sm">{label}</strong><small className="text-xs text-slate-500">{description}</small></span>
                  </button>
                ))}
              </div>
            </Card>
          )}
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
