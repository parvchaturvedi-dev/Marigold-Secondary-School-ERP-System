import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  App as AntApp,
  Avatar,
  Badge,
  Button,
  Card,
  DatePicker,
  Descriptions,
  Drawer,
  Empty,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Select,
  Skeleton,
  Space,
  Statistic,
  Table,
  Tag,
  Tooltip,
} from 'antd';
import {
  AppstoreOutlined,
  ArrowDownOutlined,
  ArrowRightOutlined,
  CalendarOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  DeleteOutlined,
  EditOutlined,
  EnvironmentOutlined,
  FileTextOutlined,
  LogoutOutlined,
  PlusOutlined,
  ReloadOutlined,
  SearchOutlined,
  SettingOutlined,
  TeamOutlined,
  TrophyOutlined,
  UserAddOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { apiRequest, fetchSession, login, logout } from './api.js';
import LoginPage from './LoginPage.jsx';
import StudentPortal from './StudentPortal.jsx';

const CATEGORY_META = {
  school_exam: { label: 'School exam', color: 'blue' },
  scholarship: { label: 'Scholarship', color: 'purple' },
  city_competition: { label: 'City competition', color: 'cyan' },
};

const STATUS_META = {
  draft: { label: 'Draft', color: 'default' },
  upcoming: { label: 'Upcoming', color: 'blue' },
  registration_open: { label: 'Registration open', color: 'green' },
  in_progress: { label: 'In progress', color: 'gold' },
  completed: { label: 'Completed', color: 'default' },
};

const REGISTRATION_META = {
  registered: { label: 'Registered', color: 'blue' },
  confirmed: { label: 'Confirmed', color: 'green' },
  attended: { label: 'Attended', color: 'purple' },
  withdrawn: { label: 'Withdrawn', color: 'default' },
};

const CLASS_OPTIONS = Array.from({ length: 12 }, (_, index) => ({
  label: `Class ${index + 1}`,
  value: `Class ${index + 1}`,
}));

const dateLabel = (value) => (value ? dayjs(value).format('DD MMM YYYY') : 'Not set');
const initials = (value = '') =>
  String(value).split(/\s+/).slice(0, 2).map((part) => part[0] || '').join('').toUpperCase();
const defaultProgramValues = () => {
  const today = dayjs();
  return {
    code: `MG-EX-${today.format('YYMMDD-HHmmss')}`,
    category: 'school_exam',
    status: 'draft',
    academicSession: `${today.year()}-${String(today.year() + 1).slice(-2)}`,
    startDate: null,
    endDate: null,
    registrationDeadline: null,
    eligibleClasses: [],
    capacity: 0,
    fee: 0,
    venue: 'Marigold Public School, Behror',
    description: '',
    coordinator: '',
  };
};

function ProgramFormModal({ open, program, onCancel, onSave, saving }) {
  const [form] = Form.useForm();

  useEffect(() => {
    if (open) form.setFieldsValue(program || defaultProgramValues());
    else form.resetFields();
  }, [form, open, program]);

  const submit = async (values) => {
    const dateOnly = (value) => (value ? dayjs(value).format('YYYY-MM-DD') : '');
    await onSave({
      ...values,
      startDate: dateOnly(values.startDate),
      endDate: dateOnly(values.endDate),
      registrationDeadline: dateOnly(values.registrationDeadline),
    });
  };

  return (
    <Modal
      open={open}
      title={null}
      footer={null}
      width={720}
      onCancel={onCancel}
      destroyOnHidden
      styles={{ body: { padding: 0 } }}
    >
      <div className="border-b border-slate-100 px-7 pb-5 pt-7">
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#4768e8]">
          {program ? 'Update programme' : 'New programme'}
        </p>
        <h2 className="mb-1 mt-2 text-2xl font-semibold text-[#1e2b48]">
          {program ? 'Edit exam details' : 'Plan an examination'}
        </h2>
        <p className="m-0 text-sm text-slate-500">Set up the schedule, eligibility and registration details.</p>
      </div>
      <Form
        form={form}
        layout="vertical"
        requiredMark={false}
        onFinish={submit}
        className="px-7 pb-2 pt-5"
      >
        <div className="grid gap-x-5 sm:grid-cols-2">
          <Form.Item label="Programme name" name="title" rules={[{ required: true, min: 3, message: 'Enter a programme name.' }]}>
            <Input placeholder="e.g. Annual Assessment" maxLength={120} />
          </Form.Item>
          <Form.Item label="Programme code" name="code" rules={[{ required: true, min: 3, message: 'Enter a unique code.' }]}>
            <Input placeholder="MG-EX-2026" maxLength={20} />
          </Form.Item>
          <Form.Item label="Programme type" name="category" rules={[{ required: true }]}>
            <Select
              options={Object.entries(CATEGORY_META).map(([value, item]) => ({ value, label: item.label }))}
            />
          </Form.Item>
          <Form.Item label="Academic session" name="academicSession" rules={[{ required: true, message: 'Enter the academic session.' }]}>
            <Input placeholder="2026-27" maxLength={32} />
          </Form.Item>
          <Form.Item label="Start date" name="startDate" rules={[{ required: true, message: 'Choose a start date.' }]}>
            <DatePicker className="w-full" format="DD MMM YYYY" />
          </Form.Item>
          <Form.Item label="End date" name="endDate" rules={[{ required: true, message: 'Choose an end date.' }]}>
            <DatePicker className="w-full" format="DD MMM YYYY" />
          </Form.Item>
          <Form.Item label="Registration deadline" name="registrationDeadline">
            <DatePicker className="w-full" format="DD MMM YYYY" />
          </Form.Item>
          <Form.Item label="Programme status" name="status" rules={[{ required: true }]}>
            <Select options={Object.entries(STATUS_META).map(([value, item]) => ({ value, label: item.label }))} />
          </Form.Item>
          <Form.Item label="Venue" name="venue" rules={[{ required: true, message: 'Enter a venue.' }]}>
            <Input placeholder="School auditorium" maxLength={160} />
          </Form.Item>
          <Form.Item label="Coordinator" name="coordinator">
            <Input placeholder="Coordinator name" maxLength={100} />
          </Form.Item>
          <Form.Item label="Eligible classes" name="eligibleClasses" rules={[{ required: true, message: 'Select at least one class.' }]}>
            <Select mode="multiple" options={CLASS_OPTIONS} placeholder="Choose classes" maxTagCount="responsive" />
          </Form.Item>
          <div className="grid grid-cols-2 gap-3">
            <Form.Item label="Seat capacity" name="capacity" rules={[{ required: true, message: 'Enter 0 for unlimited.' }]}>
              <InputNumber min={0} precision={0} className="w-full" placeholder="0 = unlimited" />
            </Form.Item>
            <Form.Item label="Entry fee (₹)" name="fee" rules={[{ required: true }]}>
              <InputNumber min={0} precision={2} className="w-full" />
            </Form.Item>
          </div>
          <Form.Item label="Overview" name="description" className="sm:col-span-2">
            <Input.TextArea rows={3} maxLength={2000} showCount placeholder="A short overview for the organising team." />
          </Form.Item>
        </div>
        <div className="flex justify-end gap-3 border-t border-slate-100 py-5">
          <Button onClick={onCancel}>Cancel</Button>
          <Button type="primary" htmlType="submit" loading={saving}>
            {program ? 'Save changes' : 'Create programme'}
          </Button>
        </div>
      </Form>
    </Modal>
  );
}

function RegistrationFormModal({ open, program, onCancel, onSave, saving }) {
  const [form] = Form.useForm();
  useEffect(() => {
    if (open) form.resetFields();
  }, [form, open]);

  return (
    <Modal
      open={open}
      title={null}
      footer={null}
      width={520}
      onCancel={onCancel}
      destroyOnHidden
      styles={{ body: { padding: 0 } }}
    >
      <div className="border-b border-slate-100 px-7 pb-5 pt-7">
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#4768e8]">Add participant</p>
        <h2 className="mb-1 mt-2 text-2xl font-semibold text-[#1e2b48]">Register a student</h2>
        <p className="m-0 text-sm text-slate-500">{program?.title}</p>
      </div>
      <Form
        form={form}
        layout="vertical"
        requiredMark={false}
        onFinish={onSave}
        className="px-7 pb-2 pt-5"
      >
        <Form.Item label="Admission number" name="admissionNumber" rules={[{ required: true, message: 'Enter the admission number.' }]}>
          <Input placeholder="MGPS-2026-001" maxLength={32} />
        </Form.Item>
        <Form.Item label="Student name" name="studentName" rules={[{ required: true, min: 2, message: 'Enter the student name.' }]}>
          <Input placeholder="Student full name" maxLength={120} />
        </Form.Item>
        <Form.Item label="Class" name="className" rules={[{ required: true, message: 'Choose the student’s class.' }]}>
          <Select
            placeholder="Choose an eligible class"
            options={(program?.eligibleClasses || []).map((value) => ({ value, label: value }))}
          />
        </Form.Item>
        <div className="grid gap-4 sm:grid-cols-2">
          <Form.Item label="Guardian name" name="guardianName">
            <Input placeholder="Optional" maxLength={120} />
          </Form.Item>
          <Form.Item label="Contact number" name="contactPhone">
            <Input placeholder="Optional" maxLength={20} />
          </Form.Item>
        </div>
        <div className="flex justify-end gap-3 border-t border-slate-100 py-5">
          <Button onClick={onCancel}>Cancel</Button>
          <Button type="primary" htmlType="submit" loading={saving}>Register student</Button>
        </div>
      </Form>
    </Modal>
  );
}

function RegistrationDrawer({ program, open, onClose, onChanged }) {
  const { message } = AntApp.useApp();
  const [registrations, setRegistrations] = useState([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [addOpen, setAddOpen] = useState(false);

  const loadRegistrations = useCallback(async () => {
    if (!program?.id) return;
    setLoading(true);
    try {
      const response = await apiRequest(`/exam-portal/programs/${program.id}/registrations`);
      setRegistrations(response.registrations);
    } catch (error) {
      message.error(error.message);
    } finally {
      setLoading(false);
    }
  }, [message, program?.id]);

  useEffect(() => {
    if (open) loadRegistrations();
  }, [loadRegistrations, open]);

  const addRegistration = async (values) => {
    setSaving(true);
    try {
      await apiRequest(`/exam-portal/programs/${program.id}/registrations`, {
        method: 'POST',
        body: values,
      });
      message.success('Student registered.');
      setAddOpen(false);
      await loadRegistrations();
      onChanged();
    } catch (error) {
      message.error(error.message);
    } finally {
      setSaving(false);
    }
  };

  const updateRegistration = async (registration, changes) => {
    try {
      const response = await apiRequest(
        `/exam-portal/programs/${program.id}/registrations/${registration.id}`,
        { method: 'PATCH', body: changes }
      );
      setRegistrations((items) => items.map((item) =>
        item.id === registration.id ? response.registration : item
      ));
      message.success('Participant record updated.');
      onChanged();
    } catch (error) {
      message.error(error.message);
    }
  };

  const removeRegistration = async (registration) => {
    try {
      await apiRequest(
        `/exam-portal/programs/${program.id}/registrations/${registration.id}`,
        { method: 'DELETE' }
      );
      message.success('Registration removed.');
      await loadRegistrations();
      onChanged();
    } catch (error) {
      message.error(error.message);
    }
  };

  const columns = [
    {
      title: 'STUDENT',
      dataIndex: 'studentName',
      render: (name, record) => (
        <div className="flex items-center gap-3">
          <Avatar className="bg-[#edf1ff] font-semibold text-[#4768e8]">{initials(name)}</Avatar>
          <div>
            <p className="m-0 font-semibold text-[#24304d]">{name}</p>
            <p className="m-0 text-xs text-slate-400">{record.admissionNumber}</p>
          </div>
        </div>
      ),
    },
    { title: 'CLASS', dataIndex: 'className', width: 100 },
    {
      title: 'STATUS',
      dataIndex: 'status',
      width: 155,
      render: (status, record) => (
        <Select
          size="small"
          value={status}
          className="w-32"
          options={Object.entries(REGISTRATION_META).map(([value, item]) => ({ value, label: item.label }))}
          onChange={(value) => updateRegistration(record, { status: value })}
        />
      ),
    },
    {
      title: 'SCORE',
      dataIndex: 'score',
      width: 125,
      render: (score, record) => (
        <InputNumber
          size="small"
          min={0}
          max={100}
          value={score}
          placeholder="—"
          className="w-20"
          onBlur={(event) => {
            const value = event.target.value;
            if (value !== '' && Number(value) !== record.score) {
              updateRegistration(record, { score: Number(value) });
            }
          }}
        />
      ),
    },
    {
      title: '',
      key: 'remove',
      width: 52,
      render: (_, record) => (
        <Popconfirm title="Remove this registration?" onConfirm={() => removeRegistration(record)}>
          <Button type="text" danger icon={<DeleteOutlined />} aria-label="Remove registration" />
        </Popconfirm>
      ),
    },
  ];

  return (
    <>
      <Drawer
        open={open}
        onClose={onClose}
        width={760}
        title={null}
        styles={{ body: { padding: 0 }, header: { display: 'none' } }}
      >
        <div className="bg-gradient-to-br from-[#1b2b54] to-[#4568e8] px-7 pb-7 pt-8 text-white sm:px-9">
          <div className="flex items-start justify-between gap-5">
            <div>
              <Tag bordered={false} color="blue">{CATEGORY_META[program?.category]?.label}</Tag>
              <h2 className="mb-2 mt-3 text-2xl font-semibold">{program?.title}</h2>
              <p className="m-0 text-sm text-blue-100/80">{program?.code} · {program?.academicSession}</p>
            </div>
            <Button type="text" className="text-white hover:!bg-white/10 hover:!text-white" onClick={onClose}>Close</Button>
          </div>
          <div className="mt-6 grid grid-cols-3 gap-3">
            <div className="rounded-2xl bg-white/10 p-4">
              <p className="m-0 text-xs text-blue-100/70">Participants</p>
              <p className="mb-0 mt-2 text-2xl font-semibold">{registrations.filter((row) => row.status !== 'withdrawn').length}</p>
            </div>
            <div className="rounded-2xl bg-white/10 p-4">
              <p className="m-0 text-xs text-blue-100/70">Event date</p>
              <p className="mb-0 mt-2 text-sm font-semibold">{dateLabel(program?.startDate)}</p>
            </div>
            <div className="rounded-2xl bg-white/10 p-4">
              <p className="m-0 text-xs text-blue-100/70">Seat capacity</p>
              <p className="mb-0 mt-2 text-2xl font-semibold">{program?.capacity || '∞'}</p>
            </div>
          </div>
        </div>
        <div className="p-6 sm:p-9">
          <Descriptions
            size="small"
            column={{ xs: 1, sm: 2 }}
            items={[
              { key: 'venue', label: 'Venue', children: program?.venue },
              { key: 'classes', label: 'Eligible classes', children: program?.eligibleClasses?.join(', ') },
              { key: 'deadline', label: 'Registration closes', children: dateLabel(program?.registrationDeadline) },
              { key: 'fee', label: 'Entry fee', children: program?.fee ? `₹${program.fee}` : 'Free' },
            ]}
          />
          {program?.description && <p className="mb-6 mt-5 text-sm leading-6 text-slate-500">{program.description}</p>}
          <div className="mb-4 mt-8 flex items-center justify-between gap-4">
            <div>
              <h3 className="m-0 text-lg font-semibold text-[#1e2b48]">Participants</h3>
              <p className="mb-0 mt-1 text-sm text-slate-500">Registrations and attendance status</p>
            </div>
            <Button
              type="primary"
              icon={<UserAddOutlined />}
              disabled={program?.status !== 'registration_open'}
              onClick={() => setAddOpen(true)}
            >
              Add student
            </Button>
          </div>
          {program?.status !== 'registration_open' && (
            <Alert className="mb-4" type="info" showIcon message="Registrations are closed for this programme." />
          )}
          <Table
            rowKey="id"
            size="middle"
            loading={loading}
            columns={columns}
            dataSource={registrations}
            pagination={{ pageSize: 7, showSizeChanger: false }}
            locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No students registered yet" /> }}
            scroll={{ x: 620 }}
          />
        </div>
      </Drawer>
      <RegistrationFormModal
        open={addOpen}
        program={program}
        onCancel={() => setAddOpen(false)}
        onSave={addRegistration}
        saving={saving}
      />
    </>
  );
}

function AdminPortalApp() {
  const { message } = AntApp.useApp();
  const [session, setSession] = useState(null);
  const [sessionLoading, setSessionLoading] = useState(true);
  const [loginLoading, setLoginLoading] = useState(false);
  const [programs, setPrograms] = useState([]);
  const [programsLoading, setProgramsLoading] = useState(false);
  const [programError, setProgramError] = useState('');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [programModalOpen, setProgramModalOpen] = useState(false);
  const [editingProgram, setEditingProgram] = useState(null);
  const [savingProgram, setSavingProgram] = useState(false);
  const [activeProgram, setActiveProgram] = useState(null);

  const loadSession = useCallback(async () => {
    setSessionLoading(true);
    try {
      const current = await fetchSession();
      if (current?.authenticated === false || !current?.username) {
        setSession(null);
      } else if (current.mustChangePassword) {
        setSession({ ...current, examPortalForbidden: true, passwordChangeRequired: true });
      } else if (['admin', 'clerk'].includes(current.role)) {
        setSession(current);
      } else {
        setSession({ ...current, examPortalForbidden: true });
      }
    } catch (error) {
      setProgramError(error.message);
      setSession(null);
    } finally {
      setSessionLoading(false);
    }
  }, []);

  const loadPrograms = useCallback(async () => {
    setProgramsLoading(true);
    setProgramError('');
    try {
      const response = await apiRequest('/exam-portal/programs');
      setPrograms(response.programs);
    } catch (error) {
      setProgramError(error.message);
    } finally {
      setProgramsLoading(false);
    }
  }, []);

  useEffect(() => { loadSession(); }, [loadSession]);
  useEffect(() => {
    if (!session || session.examPortalForbidden) return;
    const timeout = window.setTimeout(loadPrograms, 180);
    return () => window.clearTimeout(timeout);
  }, [loadPrograms, session]);

  const handleLogin = async (credentials) => {
    setLoginLoading(true);
    try {
      await login(credentials);
      const current = await fetchSession();
      if (!current?.username) throw new Error('ERP did not return an authenticated session.');
      if (!['admin', 'clerk'].includes(current.role)) {
        setSession({ ...current, examPortalForbidden: true });
        throw new Error('Exam Office access is limited to administrator and clerk accounts.');
      }
      if (current.mustChangePassword) {
        throw new Error('Change your temporary password in the ERP before using the Exam Office.');
      }
      setSession(current);
    } finally {
      setLoginLoading(false);
    }
  };

  const handleLogout = async () => {
    try {
      await logout();
    } catch (error) {
      message.error(error.message);
    } finally {
      setSession(null);
      setPrograms([]);
    }
  };

  const saveProgram = async (values) => {
    setSavingProgram(true);
    try {
      const isEditing = Boolean(editingProgram);
      await apiRequest(
        isEditing ? `/exam-portal/programs/${editingProgram.id}` : '/exam-portal/programs',
        { method: isEditing ? 'PUT' : 'POST', body: values }
      );
      message.success(isEditing ? 'Programme updated.' : 'Programme created.');
      setProgramModalOpen(false);
      setEditingProgram(null);
      await loadPrograms();
    } catch (error) {
      message.error(error.message);
    } finally {
      setSavingProgram(false);
    }
  };

  const deleteProgram = async (program) => {
    try {
      await apiRequest(`/exam-portal/programs/${program.id}`, { method: 'DELETE' });
      message.success('Programme deleted.');
      await loadPrograms();
    } catch (error) {
      message.error(error.message);
    }
  };

  const stats = useMemo(() => ({
    total: programs.length,
    open: programs.filter((item) => item.status === 'registration_open').length,
    participants: programs.reduce((sum, item) => sum + item.registrationCount, 0),
    scholarships: programs.filter((item) => item.category === 'scholarship').length,
  }), [programs]);
  const filteredPrograms = useMemo(() => {
    const query = search.trim().toLowerCase();
    return programs.filter((program) =>
      (category === 'all' || program.category === category) &&
      (statusFilter === 'all' || program.status === statusFilter) &&
      (!query || [program.title, program.code, program.venue]
        .some((value) => String(value || '').toLowerCase().includes(query)))
    );
  }, [category, programs, search, statusFilter]);

  const columns = [
    {
      title: 'PROGRAMME',
      dataIndex: 'title',
      key: 'title',
      render: (title, record) => (
        <button
          type="button"
          onClick={() => setActiveProgram(record)}
          className="group flex min-w-52 items-center gap-3 border-0 bg-transparent p-0 text-left"
        >
          <div className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${
            record.category === 'scholarship' ? 'bg-violet-50 text-violet-600' :
              record.category === 'city_competition' ? 'bg-cyan-50 text-cyan-700' : 'bg-blue-50 text-blue-600'
          }`}>
            {record.category === 'scholarship' ? <TrophyOutlined /> :
              record.category === 'city_competition' ? <EnvironmentOutlined /> : <FileTextOutlined />}
          </div>
          <div>
            <p className="m-0 font-semibold text-[#24304d] group-hover:text-[#4768e8]">{title}</p>
            <p className="m-0 text-xs text-slate-400">{record.code} · {record.academicSession}</p>
          </div>
        </button>
      ),
    },
    {
      title: 'TYPE',
      dataIndex: 'category',
      width: 160,
      render: (value) => <Tag color={CATEGORY_META[value]?.color}>{CATEGORY_META[value]?.label}</Tag>,
    },
    {
      title: 'DATE',
      dataIndex: 'startDate',
      width: 150,
      render: (value, record) => (
        <div>
          <p className="m-0 font-medium text-slate-700">{dateLabel(value)}</p>
          {record.endDate !== value && <p className="m-0 text-xs text-slate-400">to {dateLabel(record.endDate)}</p>}
        </div>
      ),
    },
    {
      title: 'PARTICIPANTS',
      dataIndex: 'registrationCount',
      width: 130,
      render: (count, record) => (
        <div className="flex items-center gap-2 text-sm text-slate-600">
          <TeamOutlined className="text-slate-400" /> {count}
          {record.capacity > 0 && <span className="text-xs text-slate-400">/ {record.capacity}</span>}
        </div>
      ),
    },
    {
      title: 'STATUS',
      dataIndex: 'status',
      width: 160,
      render: (value) => {
        const status = STATUS_META[value];
        return <Tag color={status?.color}>{status?.label}</Tag>;
      },
    },
    {
      title: '',
      key: 'actions',
      width: 112,
      render: (_, record) => (
        <Space size={2}>
          <Tooltip title="Manage participants">
            <Button type="text" icon={<TeamOutlined />} onClick={() => setActiveProgram(record)} aria-label="Manage participants" />
          </Tooltip>
          <Tooltip title="Edit programme">
            <Button
              type="text"
              icon={<EditOutlined />}
              onClick={() => {
                setEditingProgram({
                  ...record,
                  startDate: dayjs(record.startDate),
                  endDate: dayjs(record.endDate),
                  registrationDeadline: record.registrationDeadline ? dayjs(record.registrationDeadline) : null,
                });
                setProgramModalOpen(true);
              }}
              aria-label="Edit programme"
            />
          </Tooltip>
          <Tooltip title="Delete programme">
            <Popconfirm title="Delete this programme?" description="Programs with registrations cannot be deleted." onConfirm={() => deleteProgram(record)}>
              <Button type="text" danger icon={<DeleteOutlined />} aria-label="Delete programme" />
            </Popconfirm>
          </Tooltip>
        </Space>
      ),
    },
  ];

  if (sessionLoading) {
    return <div className="grid min-h-screen place-items-center bg-[#f5f7fb] p-8"><Skeleton active className="max-w-3xl" /></div>;
  }
  if (!session) return <LoginPage onLogin={handleLogin} loading={loginLoading} error={programError} />;
  if (session.examPortalForbidden) {
    return (
      <main className="grid min-h-screen place-items-center bg-[#f5f7fb] p-6">
        <Card className="max-w-lg text-center shadow-sm">
          <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-amber-50 text-2xl text-amber-500"><SettingOutlined /></div>
          <h1 className="mb-2 mt-5 text-2xl font-semibold text-[#1e2b48]">
            {session.passwordChangeRequired ? 'Update your ERP password' : 'Access is restricted'}
          </h1>
          <p className="text-sm leading-6 text-slate-500">
            {session.passwordChangeRequired
              ? 'Change your temporary password in the ERP before using the Exam Office.'
              : 'The Exam Office is available to MGPS administrators and clerks. Sign in with an authorised account to continue.'}
          </p>
          <Button type="primary" onClick={handleLogout}>Sign out</Button>
        </Card>
      </main>
    );
  }

  return (
    <div className="min-h-screen bg-[#f5f7fb] text-[#1e2b48]">
      <aside className="fixed inset-y-0 left-0 z-10 hidden w-[252px] flex-col bg-[#101c3a] px-5 pb-5 pt-6 text-white lg:flex">
        <div className="flex items-center gap-3 px-2">
          <div className="grid h-11 w-11 place-items-center rounded-[15px] bg-gradient-to-br from-[#83a2ff] to-[#4768e8] text-lg font-black shadow-lg shadow-blue-950/30">M</div>
          <div>
            <p className="m-0 text-sm font-extrabold tracking-wide">MGPS EXAM OFFICE</p>
            <p className="m-0 mt-1 text-[11px] text-blue-100/55">MARIGOLD · BEHROR</p>
          </div>
        </div>
        <p className="mb-3 mt-11 px-3 text-[10px] font-bold uppercase tracking-[0.17em] text-blue-100/40">Workspace</p>
        <button type="button" className="flex w-full items-center gap-3 rounded-xl bg-white/10 px-4 py-3 text-left text-sm font-semibold text-white">
          <AppstoreOutlined className="text-base text-[#a9bcff]" /> Overview
        </button>
        <button type="button" onClick={() => setProgramModalOpen(true)} className="mt-1 flex w-full items-center gap-3 rounded-xl px-4 py-3 text-left text-sm font-medium text-blue-100/70 transition hover:bg-white/5 hover:text-white">
          <CalendarOutlined className="text-base" /> Programmes
        </button>
        <div className="mt-auto rounded-2xl border border-white/10 bg-white/[0.04] p-4">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-xs font-semibold text-blue-50/80">ERP connected</span>
            <Badge status="success" />
          </div>
          <p className="m-0 text-xs leading-5 text-blue-100/45">Your programmes sync through the MGPS ERP API.</p>
        </div>
        <div className="mt-5 flex items-center gap-3 border-t border-white/10 px-1 pt-5">
          <Avatar className="bg-[#dce5ff] font-bold text-[#3d5dcc]">{initials(session.displayName || session.username)}</Avatar>
          <div className="min-w-0 flex-1">
            <p className="m-0 truncate text-xs font-semibold text-white">{session.displayName || session.username}</p>
            <p className="m-0 mt-1 text-[10px] capitalize text-blue-100/45">{session.role} account</p>
          </div>
          <Tooltip title="Sign out"><Button type="text" className="text-blue-100/60 hover:!text-white" icon={<LogoutOutlined />} onClick={handleLogout} /></Tooltip>
        </div>
      </aside>

      <main className="min-h-screen lg:ml-[252px]">
        <header className="sticky top-0 z-[5] flex h-[76px] items-center justify-between border-b border-slate-200/70 bg-white/90 px-5 backdrop-blur-md sm:px-9">
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-[#eef2ff] text-[#4768e8] lg:hidden">M</div>
            <div>
              <p className="m-0 text-xs font-semibold uppercase tracking-[0.12em] text-slate-400">Academic operations</p>
              <h1 className="m-0 mt-1 text-base font-semibold text-[#1e2b48]">Examinations & competitions</h1>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden text-xs text-slate-400 sm:inline">{dayjs().format('dddd, D MMMM YYYY')}</span>
            <Button className="hidden sm:inline-flex" icon={<ReloadOutlined />} onClick={loadPrograms}>Refresh</Button>
            <Button type="primary" icon={<PlusOutlined />} onClick={() => { setEditingProgram(null); setProgramModalOpen(true); }}>
              <span className="hidden sm:inline">New programme</span><span className="sm:hidden">New</span>
            </Button>
          </div>
        </header>

        <div className="mx-auto max-w-[1500px] px-5 pb-12 pt-7 sm:px-9 sm:pt-9">
          {programError && <Alert className="mb-6" type="error" showIcon message={programError} closable onClose={() => setProgramError('')} />}
          <section className="mb-8 flex flex-col justify-between gap-5 xl:flex-row xl:items-end">
            <div>
              <div className="mb-3 inline-flex items-center gap-2 rounded-full bg-[#eaf0ff] px-3 py-1.5 text-xs font-semibold text-[#4768e8]">
                <CheckCircleOutlined /> ORGANISE WITH CLARITY
              </div>
              <h2 className="m-0 text-3xl font-semibold tracking-tight text-[#1e2b48] sm:text-[34px]">Exam & event dashboard</h2>
              <p className="mb-0 mt-2 max-w-2xl text-sm leading-6 text-slate-500">
                Coordinate school examinations, scholarship programmes, and city competitions from one workspace.
              </p>
            </div>
            <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-500 shadow-sm">
              <span className="h-2 w-2 rounded-full bg-emerald-500" /> Live data · MGPS ERP
            </div>
          </section>

          <section className="mb-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {[
              { title: 'Total programmes', value: stats.total, icon: <CalendarOutlined />, tone: 'bg-blue-50 text-blue-600', note: 'Across all categories' },
              { title: 'Registration open', value: stats.open, icon: <ClockCircleOutlined />, tone: 'bg-emerald-50 text-emerald-600', note: 'Accepting participants' },
              { title: 'Student entries', value: stats.participants, icon: <TeamOutlined />, tone: 'bg-violet-50 text-violet-600', note: 'Active registrations' },
              { title: 'Scholarship tests', value: stats.scholarships, icon: <TrophyOutlined />, tone: 'bg-amber-50 text-amber-600', note: 'Scholarship programmes' },
            ].map((item) => (
              <Card key={item.title} bordered={false} className="rounded-2xl shadow-[0_4px_18px_rgba(27,43,84,0.035)]">
                <div className="flex items-start justify-between">
                  <div>
                    <p className="m-0 text-sm font-medium text-slate-500">{item.title}</p>
                    <Statistic value={item.value} valueStyle={{ color: '#1e2b48', fontSize: 30, fontWeight: 650, marginTop: 7 }} />
                  </div>
                  <div className={`grid h-11 w-11 place-items-center rounded-[14px] text-lg ${item.tone}`}>{item.icon}</div>
                </div>
                <p className="mb-0 mt-3 text-xs text-slate-400">{item.note}</p>
              </Card>
            ))}
          </section>

          <section className="mb-7 grid gap-4 xl:grid-cols-[1.35fr_0.65fr]">
            <Card bordered={false} className="overflow-hidden rounded-2xl bg-gradient-to-br from-[#233a72] to-[#4768e8] text-white shadow-[0_9px_28px_rgba(48,75,157,0.16)]" styles={{ body: { padding: 25 } }}>
              <div className="flex flex-col justify-between gap-6 sm:flex-row sm:items-center">
                <div className="max-w-lg">
                  <p className="m-0 text-xs font-bold uppercase tracking-[0.15em] text-blue-100/70">A smooth exam season starts here</p>
                  <h3 className="mb-2 mt-3 text-xl font-semibold">Bring every detail together.</h3>
                  <p className="m-0 text-sm leading-6 text-blue-100/75">Set dates and eligibility, open student registrations, then track attendance and results as they happen.</p>
                </div>
                <Button
                  className="shrink-0 self-start !border-white/30 !bg-white/10 !text-white hover:!border-white hover:!bg-white/15 sm:self-center"
                  icon={<PlusOutlined />}
                  onClick={() => { setEditingProgram(null); setProgramModalOpen(true); }}
                >
                  Create programme
                </Button>
              </div>
            </Card>
            <Card bordered={false} className="rounded-2xl shadow-[0_4px_18px_rgba(27,43,84,0.035)]" styles={{ body: { padding: 24 } }}>
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <p className="m-0 text-sm font-semibold text-[#24304d]">Programme mix</p>
                  <p className="m-0 mt-1 text-xs text-slate-400">By programme type</p>
                </div>
                <ArrowDownOutlined className="text-slate-300" />
              </div>
              {Object.entries(CATEGORY_META).map(([key, item]) => {
                const count = programs.filter((program) => program.category === key).length;
                const percent = stats.total ? Math.round((count / stats.total) * 100) : 0;
                return (
                  <div key={key} className="mb-3 last:mb-0">
                    <div className="mb-1.5 flex justify-between text-xs">
                      <span className="font-medium text-slate-600">{item.label}</span>
                      <span className="text-slate-400">{count}</span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                      <div className={`h-full rounded-full transition-all ${
                        key === 'scholarship' ? 'bg-violet-500' : key === 'city_competition' ? 'bg-cyan-500' : 'bg-blue-500'
                      }`} style={{ width: `${percent}%` }} />
                    </div>
                  </div>
                );
              })}
            </Card>
          </section>

          <section className="overflow-hidden rounded-2xl bg-white shadow-[0_4px_18px_rgba(27,43,84,0.035)]">
            <div className="flex flex-col justify-between gap-4 border-b border-slate-100 px-5 py-5 sm:flex-row sm:items-center sm:px-6">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="m-0 text-base font-semibold text-[#24304d]">All programmes</h3>
                  <Tag bordered={false} className="rounded-full bg-slate-100 text-slate-500">{filteredPrograms.length}</Tag>
                </div>
                <p className="mb-0 mt-1 text-xs text-slate-400">Plan schedules and manage registrations</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Input
                  allowClear
                  prefix={<SearchOutlined className="text-slate-400" />}
                  placeholder="Search programmes"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  className="w-full sm:w-52"
                />
                <Select
                  value={category}
                  onChange={setCategory}
                  className="w-[165px]"
                  options={[
                    { value: 'all', label: 'All programme types' },
                    ...Object.entries(CATEGORY_META).map(([value, item]) => ({ value, label: item.label })),
                  ]}
                />
                <Select
                  value={statusFilter}
                  onChange={setStatusFilter}
                  className="w-[150px]"
                  options={[
                    { value: 'all', label: 'All statuses' },
                    ...Object.entries(STATUS_META).map(([value, item]) => ({ value, label: item.label })),
                  ]}
                />
              </div>
            </div>
            <Table
              rowKey="id"
              columns={columns}
              dataSource={filteredPrograms}
              loading={programsLoading}
              pagination={{ pageSize: 8, showSizeChanger: false, showTotal: (total) => `${total} programmes` }}
              scroll={{ x: 950 }}
              locale={{
                emptyText: (
                  <Empty
                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                    description={
                      <div>
                        <p className="mb-1 font-medium text-slate-600">No programmes to show</p>
                        <p className="m-0 text-xs text-slate-400">{search || category !== 'all' || statusFilter !== 'all' ? 'Try changing your filters.' : 'Create your first exam, scholarship, or competition.'}</p>
                      </div>
                    }
                  >
                    {!search && category === 'all' && statusFilter === 'all' && (
                      <Button type="primary" icon={<PlusOutlined />} onClick={() => setProgramModalOpen(true)}>Create a programme</Button>
                    )}
                  </Empty>
                ),
              }}
            />
          </section>

          <footer className="mt-6 flex flex-col justify-between gap-2 text-xs text-slate-400 sm:flex-row">
            <span>MGPS Exam Office <span className="px-1 text-slate-300">·</span> Connected to ERP</span>
            <span>Programmes and registrations are stored in the MGPS ERP database.</span>
          </footer>
        </div>
      </main>

      <ProgramFormModal
        open={programModalOpen}
        program={editingProgram}
        onCancel={() => { setProgramModalOpen(false); setEditingProgram(null); }}
        onSave={saveProgram}
        saving={savingProgram}
      />
      <RegistrationDrawer
        open={Boolean(activeProgram)}
        program={activeProgram}
        onClose={() => setActiveProgram(null)}
        onChanged={loadPrograms}
      />
    </div>
  );
}

export default function ExamPortal() {
  const studentMode = window.location.pathname.startsWith('/student');
  return (
    <AntApp>
      {studentMode ? <StudentPortal /> : <AdminPortalApp />}
    </AntApp>
  );
}
