import { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Loader2, Search, ShieldCheck, Trash2, UserRound } from 'lucide-react';
import { apiFetch } from '../../components/common/api';
import FaceCapture from '../../components/common/FaceCapture';

const FaceRegistration = () => {
  const [staff, setStaff] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState(null);
  const [consent, setConsent] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [encryptionConfigured, setEncryptionConfigured] = useState(true);

  const loadStaff = useCallback(async () => {
    setIsLoading(true);
    setError('');
    try {
      const result = await apiFetch('/attendance/face-templates');
      setStaff(result.staff || []);
      setEncryptionConfigured(result.encryptionConfigured === true);
    } catch (loadError) {
      setError(loadError.message || 'Could not load staff face-registration status.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStaff();
  }, [loadStaff]);

  const filteredStaff = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return staff;
    return staff.filter((person) =>
      `${person.displayName} ${person.designation} ${person.entityId} ${person.entityType}`
        .toLowerCase()
        .includes(term)
    );
  }, [search, staff]);

  const registerFace = async ({ descriptor, blinkCount }) => {
    if (!selected) throw new Error('Select a staff member before face registration.');
    if (!consent) throw new Error('Staff consent is required before face registration.');
    setIsSaving(true);
    setError('');
    try {
      await apiFetch('/attendance/face-templates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entityType: selected.entityType,
          entityId: selected.entityId,
          consent: true,
          blinkCount,
          descriptor,
        }),
      });
      setSelected(null);
      setConsent(false);
      await loadStaff();
    } catch (saveError) {
      setError(saveError.message || 'Face registration failed.');
      throw saveError;
    } finally {
      setIsSaving(false);
    }
  };

  const revokeFace = async (person) => {
    const confirmed = window.confirm(
      `Delete ${person.displayName}'s face registration? This cannot be undone.`
    );
    if (!confirmed) return;
    setError('');
    try {
      await apiFetch(
        `/attendance/face-templates/${encodeURIComponent(person.entityType)}/${encodeURIComponent(person.entityId)}`,
        { method: 'DELETE' }
      );
      await loadStaff();
    } catch (deleteError) {
      setError(deleteError.message || 'Could not delete the face registration.');
    }
  };

  return (
    <section className="mx-auto max-w-5xl space-y-5">
      <div className="glass-card rounded-3xl p-5">
        <div className="flex items-start gap-3">
          <div className="rounded-2xl bg-indigo-50 p-3 text-indigo-700">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-lg font-black text-slate-900">Staff Face Registration</h1>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">
              Register each teacher, clerk or employee once. Only an encrypted numerical face template is stored;
              camera photos and video are processed locally and are not retained.
            </p>
          </div>
        </div>
      </div>

      {!encryptionConfigured && (
        <div role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs font-bold text-amber-900">
          Face-template encryption is not configured on the API server. Ask the administrator to set
          {' '}<code>FACE_TEMPLATE_ENCRYPTION_KEY</code> before enrolling anyone.
        </div>
      )}
      {error && (
        <div role="alert" className="rounded-2xl border border-rose-100 bg-rose-50 p-4 text-xs font-bold text-rose-700">
          {error}
        </div>
      )}

      {selected && (
        <div className="glass-card rounded-3xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-black text-slate-900">Register {selected.displayName}</h2>
              <p className="text-xs text-slate-500">{selected.designation} · {selected.entityId}</p>
            </div>
            <button
              type="button"
              onClick={() => { setSelected(null); setConsent(false); }}
              disabled={isSaving}
              className="text-xs font-bold text-slate-500 hover:text-slate-900"
            >
              Cancel
            </button>
          </div>
          <label className="flex items-start gap-3 rounded-2xl border border-indigo-100 bg-indigo-50/60 p-3 text-xs leading-relaxed text-slate-700">
            <input
              type="checkbox"
              checked={consent}
              onChange={(event) => setConsent(event.target.checked)}
              className="mt-0.5 h-4 w-4 accent-indigo-600"
              disabled={isSaving}
            />
            <span>
              I am {selected.displayName} and I consent to use of my face template for staff attendance.
              I understand only an encrypted numerical template is stored, no camera photo/video is saved,
              and the registration can be revoked and deleted.
            </span>
          </label>
          <FaceCapture
            key={`${selected.entityType}:${selected.entityId}`}
            onCapture={registerFace}
            disabled={!consent || isSaving || !encryptionConfigured}
            buttonLabel={isSaving ? 'Registering...' : 'Start 10-second enrollment'}
          />
        </div>
      )}

      <div className="glass-card rounded-3xl p-5 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-black text-slate-900">Staff directory</h2>
            <p className="mt-1 text-[11px] font-semibold text-slate-500">
              {staff.filter((person) => person.faceRegistered).length} of {staff.length} face templates registered
            </p>
          </div>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search staff"
              className="h-10 w-full rounded-xl border border-slate-200 bg-white/70 pl-9 pr-3 text-xs font-bold outline-none focus:border-indigo-400 sm:w-64"
            />
          </div>
        </div>

        {isLoading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-xs font-bold text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading staff...
          </div>
        ) : filteredStaff.length === 0 ? (
          <p className="py-8 text-center text-xs font-bold text-slate-500">No staff members found.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredStaff.map((person) => (
              <div key={`${person.entityType}:${person.entityId}`} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-500">
                    <UserRound className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-black text-slate-900">{person.displayName}</p>
                    <p className="text-[11px] font-semibold text-slate-500">{person.designation} · {person.entityId}</p>
                  </div>
                </div>
                {person.faceRegistered ? (
                  <div className="flex items-center gap-3">
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700">
                      <CheckCircle2 className="h-4 w-4" /> Registered
                    </span>
                    <button
                      type="button"
                      onClick={() => revokeFace(person)}
                      className="inline-flex h-9 items-center gap-1 rounded-xl border border-rose-100 px-3 text-xs font-bold text-rose-700 hover:bg-rose-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Revoke & delete
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={!encryptionConfigured}
                    onClick={() => { setSelected(person); setConsent(false); setError(''); }}
                    className="h-9 rounded-xl bg-indigo-600 px-3 text-xs font-black text-white disabled:opacity-50"
                  >
                    Register face
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};

export default FaceRegistration;
