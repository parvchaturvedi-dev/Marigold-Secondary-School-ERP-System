import { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, ShieldCheck } from 'lucide-react';
import { apiFetch } from '../../components/common/api';
import FaceCapture from '../../components/common/FaceCapture';

const StaffFaceRegistrationVerification = () => {
  const [token] = useState(() => window.location.hash.slice(1));
  const [autoStart] = useState(
    () => new URLSearchParams(window.location.search).get('autoStart') === '1'
  );
  const [staff, setStaff] = useState(null);
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [consent, setConsent] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(null);

  useEffect(() => {
    window.history.replaceState(
      null,
      '',
      `${window.location.pathname}${window.location.search}`
    );
  }, []);

  useEffect(() => {
    let active = true;
    if (!/^[\w-]{43}$/.test(token)) {
      setError('This face-registration QR is missing or invalid. Ask the office to issue a new QR.');
      setIsLoading(false);
      return () => { active = false; };
    }

    apiFetch('/public/staff-attendance/face-registration/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    })
      .then((result) => {
        if (active) setStaff(result);
      })
      .catch((loadError) => {
        if (active) setError(loadError.message || 'This face-registration QR could not be verified.');
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => { active = false; };
  }, [token]);

  useEffect(() => {
    if (!staff?.expiresAt) return undefined;
    const updateRemaining = () => {
      setRemainingSeconds(
        Math.max(0, Math.ceil((new Date(staff.expiresAt).getTime() - Date.now()) / 1000))
      );
    };
    updateRemaining();
    const timer = window.setInterval(updateRemaining, 1000);
    return () => window.clearInterval(timer);
  }, [staff]);

  const submitFace = async ({ descriptor, blinkCount }) => {
    setError('');
    setIsSaving(true);
    try {
      const result = await apiFetch('/public/staff-attendance/face-registration/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, descriptor, blinkCount, consent: true }),
      });
      setSuccess(result);
      window.ReactNativeWebView?.postMessage(JSON.stringify({ type: 'face-registration-complete' }));
    } catch (saveError) {
      setError(saveError.message || 'Face registration failed. Ask the office to issue a new QR.');
      throw saveError;
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <main className="min-h-screen bg-gradient-to-br from-slate-50 via-indigo-50 to-emerald-50 px-4 py-8">
      <div className="mx-auto max-w-lg space-y-4">
        <header className="glass-card rounded-3xl p-5">
          <div className="flex items-center gap-3">
            <div className="rounded-2xl bg-indigo-100 p-3 text-indigo-700">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <p className="text-[10px] font-black uppercase tracking-wider text-indigo-700">MGPS Staff Enrollment</p>
              <h1 className="text-lg font-black text-slate-900">Face registration</h1>
            </div>
          </div>
        </header>

        {isLoading ? (
          <div className="glass-card flex items-center justify-center gap-2 rounded-3xl p-10 text-sm font-bold text-slate-500">
            <Loader2 className="h-5 w-5 animate-spin" /> Validating registration QR...
          </div>
        ) : success ? (
          <div className="glass-card space-y-3 rounded-3xl p-6 text-center">
            <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-600" />
            <h2 className="text-xl font-black text-slate-900">{success.message}</h2>
            <p className="text-sm font-bold text-slate-600">{success.displayName}</p>
            <p className="text-xs text-slate-500">The encrypted face template is ready for staff attendance.</p>
          </div>
        ) : staff && remainingSeconds > 0 ? (
          <section className="glass-card space-y-4 rounded-3xl p-5">
            <div>
              <p className="text-[10px] font-black uppercase tracking-wider text-slate-500">Confirm your identity</p>
              <h2 className="mt-1 text-xl font-black text-slate-900">{staff.displayName}</h2>
              <p className="text-xs font-bold capitalize text-slate-500">{staff.role}</p>
            </div>
            <p className="rounded-2xl border border-amber-100 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-800">
              This QR expires in {remainingSeconds}s. Keep one face centered, then blink naturally at least three times.
            </p>
            {!consent ? (
              <>
                <label className="flex items-start gap-3 rounded-2xl border border-indigo-100 bg-indigo-50/60 p-3 text-xs leading-relaxed text-slate-700">
                  <input
                    type="checkbox"
                    checked={consent}
                    onChange={(event) => setConsent(event.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-indigo-600"
                  />
                  <span>
                    I am {staff.displayName} and consent to registering an encrypted face template for staff attendance.
                    I understand no camera photo or video is stored and the registration can be deleted.
                  </span>
                </label>
                <p className="text-center text-[11px] font-semibold text-slate-500">
                  Accept consent to open the camera and begin the scan.
                </p>
              </>
            ) : remainingSeconds >= 20 ? (
              <FaceCapture
                key={token}
                onCapture={submitFace}
                disabled={isSaving || success !== null}
                autoStart={autoStart}
                buttonLabel={isSaving ? 'Saving encrypted template...' : 'Start face scan'}
              />
            ) : (
              <p className="text-center text-[11px] font-bold text-rose-700">
                There is not enough time to finish a face scan. Ask the office for a new QR.
              </p>
            )}
            {error && (
              <p role="alert" className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700">{error}</p>
            )}
          </section>
        ) : (
          <div role="alert" className="glass-card rounded-3xl p-5 text-sm font-bold text-rose-700">
            {error || 'This registration QR has expired. Ask the office to issue a new one.'}
          </div>
        )}

        <p className="px-3 text-center text-[11px] leading-relaxed text-slate-500">
          Face matching runs on this device. Only an encrypted numerical template is sent and saved; no photo or video is retained.
        </p>
      </div>
    </main>
  );
};

export default StaffFaceRegistrationVerification;
