import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CalendarPlus,
  CheckCircle2,
  ImagePlus,
  LoaderCircle,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Save,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { apiFetch } from '../../components/common/api';
import { subscribeToRealtimeModules } from '../../components/common/realtime';

const CLASS_OPTIONS = ['Class 5', 'Class 8', 'Class 10'];
const EMPTY_FORM = {
  id: '',
  academicSession: '',
  className: 'Class 5',
  studentName: '',
  photoDataUrl: '',
  percentage: '',
  recordsVerified: false,
  guardianConsent: false,
};

const fileToPhotoDataUrl = async (file) => {
  if (!file.type.startsWith('image/') || file.size > 10 * 1024 * 1024) {
    throw new Error('Choose an image smaller than 10 MB.');
  }

  const source = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Could not read the selected photo.'));
    reader.readAsDataURL(file);
  });
  const image = await new Promise((resolve, reject) => {
    const preview = new Image();
    preview.onload = () => resolve(preview);
    preview.onerror = () => reject(new Error('The selected photo could not be opened.'));
    preview.src = source;
  });

  const scale = Math.min(1, 640 / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
  const photoDataUrl = canvas.toDataURL('image/jpeg', 0.76);
  if (photoDataUrl.length > 2_800_000) {
    throw new Error('Photo is too large after compression. Choose a smaller image.');
  }
  return photoDataUrl;
};

const statusClass = (isReady) =>
  isReady
    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
    : 'border-amber-200 bg-amber-50 text-amber-800';

const WebResults = ({ role, session }) => {
  const fileInput = useRef(null);
  const [results, setResults] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [sessionOrder, setSessionOrder] = useState([]);
  const [newSessionName, setNewSessionName] = useState('');
  const [currentSession, setCurrentSession] = useState('');
  const [filterSession, setFilterSession] = useState('');
  const [filterClass, setFilterClass] = useState('');
  const [search, setSearch] = useState('');
  const [form, setForm] = useState(EMPTY_FORM);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [sessionBusy, setSessionBusy] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  const refresh = async (sessionName, className = '') => {
    const query = new URLSearchParams();
    if (sessionName !== undefined) query.set('session', sessionName || 'all');
    if (className) query.set('className', className);
    const queryString = query.toString();
    const suffix = queryString ? `?${queryString}` : '';
    const data = await apiFetch(`/web-results${suffix}`);
    setResults(data.results);
    setSessions(data.sessions);
    setSessionOrder(data.sessions);
    setCurrentSession(data.currentSession);
    setFilterSession(data.selectedSession ?? data.currentSession);
    setForm((current) => ({
      ...current,
      academicSession: current.academicSession || data.currentSession,
    }));
  };

  useEffect(() => {
    let active = true;
    const load = () => apiFetch('/web-results')
      .then((data) => {
        if (!active) return;
        setResults(data.results);
        setSessions(data.sessions);
        setSessionOrder(data.sessions);
        setCurrentSession(data.currentSession);
        setFilterSession(data.currentSession);
        setForm((current) => ({
          ...current,
          academicSession: data.currentSession,
        }));
      })
      .catch((loadError) => {
        if (active) setError(loadError.message || 'Unable to load website results.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    load();
    const unsubscribe = subscribeToRealtimeModules(['web-results'], load);

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const filteredResults = useMemo(() => {
    const normalizedSearch = search.trim().toLowerCase();
    return results.filter((result) =>
      (!filterSession || result.academicSession === filterSession) &&
      (!filterClass || result.className === filterClass) &&
      (!normalizedSearch || result.studentName.toLowerCase().includes(normalizedSearch))
    );
  }, [filterClass, filterSession, results, search]);

  const resetForm = () => {
    setForm({ ...EMPTY_FORM, academicSession: currentSession });
    setFeedback('');
    setError('');
    if (fileInput.current) fileInput.current.value = '';
  };

  const editResult = (result) => {
    setForm({
      id: result.id,
      academicSession: result.academicSession,
      className: result.className,
      studentName: result.studentName,
      photoDataUrl: result.photoDataUrl,
      percentage: String(result.percentage),
      recordsVerified: result.recordsVerified,
      guardianConsent: result.guardianConsent,
    });
    setError('');
    setFeedback('');
    document.getElementById('web-result-editor')?.scrollIntoView({ behavior: 'smooth' });
  };

  const handlePhotoChange = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setError('');
    try {
      const photoDataUrl = await fileToPhotoDataUrl(file);
      setForm((current) => ({ ...current, photoDataUrl }));
    } catch (photoError) {
      setError(photoError.message);
    } finally {
      event.target.value = '';
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    setFeedback('');
    setSaving(true);
    try {
      const method = form.id ? 'PUT' : 'POST';
      const path = form.id ? `/web-results/${form.id}` : '/web-results';
      await apiFetch(path, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          academicSession: form.academicSession,
          className: form.className,
          studentName: form.studentName,
          photoDataUrl: form.photoDataUrl,
          percentage: form.percentage,
          recordsVerified: form.recordsVerified,
          guardianConsent: form.guardianConsent,
        }),
      });
      await refresh(form.academicSession);
      resetForm();
      setFeedback(form.id ? 'Result record updated.' : 'Result record added.');
    } catch (saveError) {
      setError(saveError.message || 'Could not save this result record.');
    } finally {
      setSaving(false);
    }
  };

  const deleteResult = async (result) => {
    if (!window.confirm(`Remove ${result.studentName} from ${result.academicSession}?`)) return;
    setError('');
    setFeedback('');
    try {
      await apiFetch(`/web-results/${result.id}`, { method: 'DELETE' });
      await refresh(filterSession);
      if (form.id === result.id) resetForm();
      setFeedback('Result record removed.');
    } catch (deleteError) {
      setError(deleteError.message || 'Could not remove this result record.');
    }
  };

  const toggleConsent = (field) =>
    setForm((current) => ({ ...current, [field]: !current[field] }));

  const handleSessionFilterChange = async (event) => {
    const nextSession = event.target.value;
    setFilterSession(nextSession);
    setError('');
    setLoading(true);
    try {
      await refresh(nextSession);
    } catch (loadError) {
      setError(loadError.message || 'Unable to load result records for this session.');
    } finally {
      setLoading(false);
    }
  };

  const handleCreateSession = async (event) => {
    event.preventDefault();
    const sessionName = newSessionName.trim();
    if (!sessionName) {
      setError('Enter an academic session name.');
      return;
    }

    setError('');
    setFeedback('');
    setSessionBusy(true);
    try {
      await apiFetch('/web-results/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionName }),
      });
      setNewSessionName('');
      await refresh(sessionName);
      setForm((current) => ({ ...current, academicSession: sessionName }));
      setFeedback(`Session ${sessionName} created. You can now add results to it.`);
    } catch (createError) {
      setError(createError.message || 'Unable to create the academic session.');
    } finally {
      setSessionBusy(false);
    }
  };

  const moveSession = (index, direction) => {
    const targetIndex = index + direction;
    if (
      targetIndex < 0 ||
      targetIndex >= sessionOrder.length ||
      (sessionOrder[0] === currentSession && targetIndex === 0)
    ) {
      return;
    }
    setSessionOrder((current) => {
      const reordered = [...current];
      [reordered[index], reordered[targetIndex]] = [reordered[targetIndex], reordered[index]];
      return reordered;
    });
  };

  const orderHasChanged =
    sessionOrder.length !== sessions.length ||
    sessionOrder.some((name, index) => name !== sessions[index]);

  const saveSessionOrder = async () => {
    setError('');
    setFeedback('');
    setSessionBusy(true);
    try {
      const result = await apiFetch('/web-results/sessions/order', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessions: sessionOrder }),
      });
      setSessions(result.sessions);
      setSessionOrder(result.sessions);
      setFeedback('Website session display order saved.');
    } catch (saveError) {
      setError(saveError.message || 'Unable to save session display order.');
    } finally {
      setSessionBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6 pb-10 font-sans text-slate-900">
      <header className="glass-card rounded-3xl p-6 sm:p-8">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.24em] text-indigo-600">
              Admin & Clerk · Public website
            </p>
            <h1 className="mt-2 text-2xl font-black sm:text-3xl">Web Result Management</h1>
            <p className="mt-2 max-w-2xl text-sm font-semibold leading-relaxed text-slate-600">
              Create academic sessions, set their website display order, and maintain
              verified board-result cards for Classes 5, 8 and 10.
            </p>
          </div>
          <div className="rounded-2xl border border-indigo-100 bg-white/80 px-5 py-4">
            <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">
              Current academic session
            </p>
            <p className="mt-1 text-xl font-black text-indigo-800">
              {currentSession || 'Loading…'}
            </p>
          </div>
        </div>
        <p className="mt-5 flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs font-bold leading-relaxed text-amber-900">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
          Only records marked verified and approved by a parent/guardian are shown publicly.
          Father names and home addresses are not collected or published on the website.
        </p>
      </header>

      {error && (
        <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 px-5 py-4 text-sm font-bold text-red-800">
          {error}
        </div>
      )}
      {feedback && (
        <div role="status" className="rounded-2xl border border-emerald-200 bg-emerald-50 px-5 py-4 text-sm font-bold text-emerald-800">
          {feedback}
        </div>
      )}

      <section className="glass-card rounded-3xl p-5 sm:p-7">
        <div className="flex flex-col gap-5 xl:flex-row xl:items-start xl:justify-between">
          <div className="max-w-md">
            <p className="text-[10px] font-black uppercase tracking-widest text-indigo-600">
              Academic session preferences
            </p>
            <h2 className="mt-1 text-xl font-black">Create & order sessions</h2>
            <p className="mt-2 text-xs font-semibold leading-relaxed text-slate-600">
              Move sessions to set their website order. The current academic
              session remains pinned at the top.
            </p>
          </div>
          <form onSubmit={handleCreateSession} className="flex w-full max-w-xl flex-col gap-2 sm:flex-row">
            <input
              required
              maxLength={32}
              value={newSessionName}
              onChange={(event) => setNewSessionName(event.target.value)}
              placeholder="New session, e.g. 2027-28"
              className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-bold outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100"
            />
            <button
              type="submit"
              disabled={sessionBusy || !newSessionName.trim()}
              className="btn-primary inline-flex items-center justify-center gap-2 rounded-xl px-5 py-3 text-xs font-black disabled:opacity-50"
            >
              {sessionBusy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <CalendarPlus className="h-4 w-4" />}
              Create session
            </button>
          </form>
        </div>

        <ol className="mt-6 space-y-2">
          {sessionOrder.map((name, index) => {
            const isCurrent = name === currentSession;
            const isPinned = sessionOrder[0] === currentSession;
            const canMoveUp = index > 0 && !(isPinned && index === 1);
            const canMoveDown = index < sessionOrder.length - 1 && !(isPinned && index === 0);
            return (
              <li key={name} className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white/70 px-4 py-3">
                <span className="w-7 text-center text-xs font-black text-slate-400">{index + 1}</span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-black text-slate-800">{name}</p>
                  {isCurrent && <p className="mt-0.5 text-[9px] font-black uppercase tracking-wider text-indigo-700">Current · pinned first</p>}
                </div>
                <button
                  type="button"
                  disabled={!canMoveUp || sessionBusy}
                  onClick={() => moveSession(index, -1)}
                  aria-label={`Move ${name} earlier`}
                  className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-indigo-50 disabled:cursor-not-allowed disabled:opacity-30"
                >
                  <ArrowUp className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  disabled={!canMoveDown || sessionBusy}
                  onClick={() => moveSession(index, 1)}
                  aria-label={`Move ${name} later`}
                  className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-indigo-50 disabled:cursor-not-allowed disabled:opacity-30"
                >
                  <ArrowDown className="h-4 w-4" />
                </button>
              </li>
            );
          })}
        </ol>
        <div className="mt-4 flex justify-end">
          <button
            type="button"
            onClick={saveSessionOrder}
            disabled={!orderHasChanged || sessionBusy}
            className="btn-primary inline-flex items-center gap-2 rounded-xl px-5 py-3 text-xs font-black disabled:cursor-not-allowed disabled:opacity-50"
          >
            {sessionBusy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            Save display order
          </button>
        </div>
      </section>

      <section id="web-result-editor" className="glass-card rounded-3xl p-5 sm:p-7">
        <div className="mb-6 flex items-center justify-between gap-4">
          <div>
            <p className="text-[10px] font-black uppercase tracking-widest text-indigo-600">
              {form.id ? 'Edit existing entry' : 'Manual entry'}
            </p>
            <h2 className="mt-1 text-xl font-black">
              {form.id ? 'Update student result' : 'Add student result'}
            </h2>
          </div>
          {form.id && (
            <button type="button" onClick={resetForm} className="btn-secondary inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-black">
              <X className="h-4 w-4" /> Cancel
            </button>
          )}
        </div>

        <form onSubmit={handleSubmit} className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_16rem]">
          <div className="grid content-start gap-4 sm:grid-cols-2">
            <label className="space-y-1.5">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-500">Academic session</span>
              <select
                required
                disabled={!sessions.length}
                value={form.academicSession}
                onChange={(event) => setForm((current) => ({ ...current, academicSession: event.target.value }))}
                className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-bold outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100"
              >
                {sessions.map((name) => <option key={name}>{name}</option>)}
              </select>
              <span className="block text-[10px] font-semibold text-slate-500">Create a new session above before assigning a result to it.</span>
            </label>

            <label className="space-y-1.5">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-500">Board class</span>
              <select
                value={form.className}
                onChange={(event) => setForm({ ...form, className: event.target.value })}
                className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-bold outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100"
              >
                {CLASS_OPTIONS.map((className) => <option key={className}>{className}</option>)}
              </select>
            </label>

            <label className="space-y-1.5">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-500">Student name</span>
              <input
                required
                maxLength={120}
                value={form.studentName}
                onChange={(event) => setForm({ ...form, studentName: event.target.value })}
                className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-bold outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100"
              />
            </label>

            <label className="space-y-1.5">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-500">Percentage</span>
              <div className="relative">
                <input
                  type="number"
                  required
                  min="0"
                  max="100"
                  step="0.01"
                  value={form.percentage}
                  onChange={(event) => setForm({ ...form, percentage: event.target.value })}
                  className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 pr-10 text-sm font-bold outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100"
                />
                <span className="absolute right-4 top-3 text-sm font-black text-slate-400">%</span>
              </div>
            </label>

            <div className="space-y-3 sm:col-span-2">
              <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 bg-white/70 p-4">
                <input
                  type="checkbox"
                  checked={form.recordsVerified}
                  onChange={() => toggleConsent('recordsVerified')}
                  className="mt-0.5 h-4 w-4 accent-indigo-600"
                />
                <span>
                  <span className="block text-xs font-black">I verified these details against school records.</span>
                  <span className="mt-1 block text-[10px] font-semibold text-slate-500">Required before this result can appear on the website.</span>
                </span>
              </label>
              <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 bg-white/70 p-4">
                <input
                  type="checkbox"
                  checked={form.guardianConsent}
                  onChange={() => toggleConsent('guardianConsent')}
                  className="mt-0.5 h-4 w-4 accent-indigo-600"
                />
                <span>
                  <span className="block text-xs font-black">Parent/guardian permission to publish the student’s name, photo and result is on record.</span>
                  <span className="mt-1 block text-[10px] font-semibold text-slate-500">Required before this result can appear on the website.</span>
                </span>
              </label>
            </div>
          </div>

          <div>
            <span className="text-[10px] font-black uppercase tracking-wider text-slate-500">Student photo</span>
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              className="mt-1 flex aspect-[4/3] w-full flex-col items-center justify-center overflow-hidden rounded-2xl border-2 border-dashed border-slate-300 bg-white/70 text-slate-500 hover:border-indigo-400 hover:text-indigo-700"
            >
              {form.photoDataUrl ? (
                <img src={form.photoDataUrl} alt="Selected student" className="h-full w-full object-cover" />
              ) : (
                <>
                  <ImagePlus className="h-8 w-8" />
                  <span className="mt-2 text-xs font-black">Choose photo</span>
                  <span className="mt-1 text-[10px] font-semibold">JPEG, PNG or WebP</span>
                </>
              )}
            </button>
            <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" onChange={handlePhotoChange} className="hidden" />
            {form.photoDataUrl && (
              <button type="button" onClick={() => setForm({ ...form, photoDataUrl: '' })} className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-red-700">
                <X className="h-3 w-3" /> Remove photo
              </button>
            )}
          </div>

          <div className="flex flex-wrap gap-3 lg:col-span-2">
            <button
              type="submit"
              disabled={saving || !form.photoDataUrl}
              className="btn-primary inline-flex items-center gap-2 rounded-xl px-5 py-3 text-xs font-black disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saving ? <LoaderCircle className="h-4 w-4 animate-spin" /> : form.id ? <CheckCircle2 className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
              {saving ? 'Saving…' : form.id ? 'Save changes' : 'Add result'}
            </button>
            {!form.id && (
              <button type="button" onClick={resetForm} className="btn-secondary inline-flex items-center gap-2 rounded-xl px-5 py-3 text-xs font-black">
                <X className="h-4 w-4" /> Clear form
              </button>
            )}
          </div>
        </form>
      </section>

      <section className="glass-card rounded-3xl p-5 sm:p-7">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
          <div>
            <p className="text-[10px] font-black uppercase tracking-widest text-indigo-600">Manage entries</p>
            <h2 className="mt-1 text-xl font-black">Student result records</h2>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="space-y-1">
              <span className="text-[9px] font-black uppercase tracking-wider text-slate-500">Session</span>
              <select value={filterSession} onChange={handleSessionFilterChange} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-bold">
                <option value="">All sessions</option>
                {[...new Set([currentSession, ...sessions])].filter(Boolean).map((name) => <option key={name}>{name}</option>)}
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-[9px] font-black uppercase tracking-wider text-slate-500">Class</span>
              <select value={filterClass} onChange={(event) => setFilterClass(event.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-bold">
                <option value="">All board classes</option>
                {CLASS_OPTIONS.map((name) => <option key={name}>{name}</option>)}
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-[9px] font-black uppercase tracking-wider text-slate-500">Search name</span>
              <span className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3">
                <Search className="h-4 w-4 text-slate-400" />
                <input value={search} onChange={(event) => setSearch(event.target.value)} className="min-w-0 py-2.5 text-xs font-bold outline-none" placeholder="Student name" />
              </span>
            </label>
          </div>
        </div>

        {loading ? (
          <div className="flex items-center gap-2 py-12 text-sm font-bold text-slate-500">
            <LoaderCircle className="h-4 w-4 animate-spin" /> Loading result records…
          </div>
        ) : filteredResults.length ? (
          <ul className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {filteredResults.map((result) => {
              const isPublishable = result.recordsVerified && result.guardianConsent;
              return (
                <li key={result.id} className="overflow-hidden rounded-2xl border border-slate-200 bg-white/80 shadow-sm">
                  <div className="flex gap-4 p-4">
                    <img src={result.photoDataUrl} alt={result.studentName} className="h-24 w-20 rounded-xl object-cover" />
                    <div className="min-w-0 flex-1">
                      <p className="text-[9px] font-black uppercase tracking-wider text-indigo-700">
                        {result.className} · {result.academicSession}
                      </p>
                      <h3 className="mt-1 truncate text-sm font-black">{result.studentName}</h3>
                      <p className="mt-1 text-xs font-bold text-slate-600">{result.percentage}%</p>
                      <span className={`mt-2 inline-flex rounded-full border px-2 py-1 text-[9px] font-black ${statusClass(isPublishable)}`}>
                        {isPublishable ? 'Ready for website' : 'Hidden · approval needed'}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3">
                    <span className="text-[9px] font-semibold text-slate-400">Updated by {result.updatedBy || role || session?.username || 'staff'}</span>
                    <div className="flex gap-2">
                      <button type="button" onClick={() => editResult(result)} aria-label={`Edit ${result.studentName}`} className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-indigo-50 hover:text-indigo-700">
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button type="button" onClick={() => deleteResult(result)} aria-label={`Delete ${result.studentName}`} className="rounded-lg border border-red-100 p-2 text-red-600 hover:bg-red-50">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="mt-6 rounded-2xl border border-dashed border-slate-300 bg-white/50 p-8 text-center">
            <Upload className="mx-auto h-7 w-7 text-slate-400" />
            <p className="mt-3 text-sm font-black text-slate-700">No result records for these filters.</p>
            <p className="mt-1 text-xs font-semibold text-slate-500">Add a student above, or select a different session/class.</p>
          </div>
        )}
      </section>
    </div>
  );
};

export default WebResults;
