import { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Loader2, QrCode, Search, ShieldCheck, Trash2, UserRound, X } from 'lucide-react';
import QRCode from 'qrcode';
import { apiFetch } from '../../components/common/api';

const FaceRegistration = () => {
  const [staff, setStaff] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');
  const [issuingFor, setIssuingFor] = useState('');
  const [issuedQr, setIssuedQr] = useState(null);
  const [qrImage, setQrImage] = useState('');
  const [remainingSeconds, setRemainingSeconds] = useState(0);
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

  useEffect(() => {
    if (!issuedQr?.expiresAt) return undefined;
    const updateRemaining = () => {
      setRemainingSeconds(
        Math.max(0, Math.ceil((new Date(issuedQr.expiresAt).getTime() - Date.now()) / 1000))
      );
    };
    updateRemaining();
    const timer = window.setInterval(updateRemaining, 1000);
    return () => window.clearInterval(timer);
  }, [issuedQr]);

  useEffect(() => {
    if (!issuedQr) return undefined;
    let active = true;
    const checkRegistration = async () => {
      try {
        const result = await apiFetch('/attendance/face-templates');
        if (!active) return;
        const refreshedStaff = result.staff || [];
        setStaff(refreshedStaff);
        const registered = refreshedStaff.some(
          (person) =>
            person.entityType === issuedQr.entityType &&
            person.entityId === issuedQr.entityId &&
            person.faceRegistered
        );
        if (registered) {
          setNotice(`Face registered for ${issuedQr.displayName}.`);
          setIssuedQr(null);
          setQrImage('');
        }
      } catch (refreshError) {
        if (active) setError(refreshError.message || 'Could not refresh face-registration status.');
      }
    };
    const timer = window.setInterval(checkRegistration, 4000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [issuedQr]);

  const filteredStaff = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return staff;
    return staff.filter((person) =>
      `${person.displayName} ${person.designation} ${person.entityId} ${person.entityType}`
        .toLowerCase()
        .includes(term)
    );
  }, [search, staff]);

  const issueRegistrationQr = async (person) => {
    const key = `${person.entityType}:${person.entityId}`;
    setIssuingFor(key);
    setError('');
    setNotice('');
    try {
      const result = await apiFetch('/attendance/face-registration-challenges', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entityType: person.entityType,
          entityId: person.entityId,
        }),
      });
      const dataUrl = await QRCode.toDataURL(`MGPS-FACE-REGISTRATION:${result.token}`, {
        errorCorrectionLevel: 'M',
        margin: 2,
        width: 320,
      });
      setIssuedQr({
        ...result,
        entityType: person.entityType,
        entityId: person.entityId,
      });
      setQrImage(dataUrl);
    } catch (issueError) {
      setError(issueError.message || 'Could not create a face-registration QR.');
    } finally {
      setIssuingFor('');
    }
  };

  const closeQr = async () => {
    const token = issuedQr?.token;
    setIssuedQr(null);
    setQrImage('');
    if (!token || remainingSeconds <= 0) return;
    try {
      await apiFetch('/attendance/staff-challenges/revoke', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      });
    } catch (revokeError) {
      setError(revokeError.message || 'Could not revoke the unused face-registration QR.');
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

      {notice && (
        <p role="status" className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-xs font-bold text-emerald-800">
          {notice}
        </p>
      )}

      {issuedQr && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/70 p-4">
          <section role="dialog" aria-modal="true" aria-labelledby="face-registration-qr-title" className="w-full max-w-sm space-y-4 rounded-3xl bg-white p-5 text-center shadow-2xl">
            <div className="flex items-center justify-between gap-3 text-left">
              <div>
                <h2 id="face-registration-qr-title" className="text-base font-black text-slate-900">Register {issuedQr.displayName}</h2>
                <p className="text-xs font-semibold capitalize text-slate-500">{issuedQr.role} · scan with the MGHUB app</p>
              </div>
              <button type="button" onClick={closeQr} aria-label="Close QR code" className="rounded-xl p-2 text-slate-500 hover:bg-slate-100">
                <X className="h-5 w-5" />
              </button>
            </div>
            {qrImage && <img src={qrImage} alt={`Face registration QR for ${issuedQr.displayName}`} className="mx-auto h-64 w-64" />}
            <p className={`text-sm font-black ${remainingSeconds ? 'text-indigo-700' : 'text-rose-700'}`}>
              {remainingSeconds ? `QR expires in ${remainingSeconds}s` : 'QR expired. Close and issue a new QR.'}
            </p>
            <p className="text-[11px] leading-relaxed text-slate-500">
              The staff member must scan this QR in the mobile app, confirm consent, and complete the face scan before it expires.
            </p>
          </section>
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
                    disabled={!encryptionConfigured || Boolean(issuingFor)}
                    onClick={() => issueRegistrationQr(person)}
                    className="inline-flex h-9 items-center gap-1 rounded-xl bg-indigo-600 px-3 text-xs font-black text-white disabled:opacity-50"
                  >
                    {issuingFor === `${person.entityType}:${person.entityId}`
                      ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      : <QrCode className="h-3.5 w-3.5" />}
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
