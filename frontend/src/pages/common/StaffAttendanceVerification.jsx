import { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, ShieldCheck } from 'lucide-react';
import { apiFetch } from '../../components/common/api';
import FaceCapture from '../../components/common/FaceCapture';

const getCurrentLocation = () => new Promise((resolve, reject) => {
  if (!navigator.geolocation) {
    reject(new Error('This device does not support GPS location.'));
    return;
  }
  navigator.geolocation.getCurrentPosition(
    ({ coords }) => resolve({
      gpsLatitude: coords.latitude,
      gpsLongitude: coords.longitude,
    }),
    (error) => {
      const message = error.code === error.PERMISSION_DENIED
        ? 'Location permission is required for attendance. Allow GPS and try again.'
        : 'Could not get your location. Enable GPS and try again.';
      reject(new Error(message));
    },
    { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 }
  );
});

const StaffAttendanceVerification = () => {
  const [token] = useState(() => window.location.hash.slice(1));
  const [scanAuthorized, setScanAuthorized] = useState(null);
  const [challenge, setChallenge] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isVerifying, setIsVerifying] = useState(false);
  const [remainingSeconds, setRemainingSeconds] = useState(60);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(null);

  useEffect(() => {
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
  }, []);

  useEffect(() => {
    const authorizedToken = window.sessionStorage.getItem('mgps.staffAttendanceQrToken');
    setScanAuthorized(Boolean(token && (token === authorizedToken || new URLSearchParams(window.location.search).get('native') === '1')));
  }, [token]);

  useEffect(() => {
    let active = true;
    if (scanAuthorized === null) return () => { active = false; };
    if (!scanAuthorized) {
      setError('Open the mobile web app, go to Attendance, and scan the office QR there.');
      setIsLoading(false);
      return () => { active = false; };
    }
    if (!token) {
      setError('This attendance QR is missing or invalid. Ask the office to issue a new QR.');
      setIsLoading(false);
      return () => { active = false; };
    }
    apiFetch('/public/staff-attendance/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    })
      .then((result) => {
        if (active) {
          window.sessionStorage.removeItem('mgps.staffAttendanceQrToken');
          setChallenge(result);
        }
      })
      .catch((loadError) => {
        if (active) {
          window.sessionStorage.removeItem('mgps.staffAttendanceQrToken');
          setError(loadError.message || 'This attendance QR could not be verified.');
        }
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => { active = false; };
  }, [scanAuthorized, token]);

  useEffect(() => {
    if (!challenge?.expiresAt) return undefined;
    const update = () => {
      const seconds = Math.max(0, Math.ceil((new Date(challenge.expiresAt).getTime() - Date.now()) / 1000));
      setRemainingSeconds(seconds);
    };
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [challenge]);

  const submitFace = async ({ descriptor, blinkCount }) => {
    setError('');
    setIsVerifying(true);
    try {
      const location = await getCurrentLocation();
      const result = await apiFetch('/public/staff-attendance/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, descriptor, blinkCount, ...location }),
      });
      setSuccess(result);
      window.ReactNativeWebView?.postMessage(JSON.stringify({ type: 'staff-attendance-complete', message: result.message }));
    } catch (verifyError) {
      setError(verifyError.message || 'Face attendance verification failed.');
      throw verifyError;
    } finally {
      setIsVerifying(false);
    }
  };

  const actionLabel = challenge?.action === 'clock-out' ? 'Clock Out' : 'Clock In';

  return (
    <main className="min-h-screen bg-gradient-to-br from-slate-50 via-indigo-50 to-emerald-50 px-4 py-8">
      <div className="mx-auto max-w-lg space-y-4">
        <header className="glass-card rounded-3xl p-5">
          <div className="flex items-center gap-3">
            <div className="rounded-2xl bg-indigo-100 p-3 text-indigo-700">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <p className="text-[10px] font-black uppercase tracking-wider text-indigo-700">MGPS Staff Attendance</p>
              <h1 className="text-lg font-black text-slate-900">Face verification</h1>
            </div>
          </div>
        </header>

        {isLoading ? (
          <div className="glass-card flex items-center justify-center gap-2 rounded-3xl p-10 text-sm font-bold text-slate-500">
            <Loader2 className="h-5 w-5 animate-spin" /> Checking attendance QR...
          </div>
        ) : success ? (
          <div className="glass-card space-y-3 rounded-3xl p-6 text-center">
            <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-600" />
            <h2 className="text-xl font-black text-slate-900">{success.message}</h2>
            <p className="text-sm font-bold text-slate-600">{success.displayName} · {success.attendanceDate}</p>
            <p className="text-xs text-slate-500">You may close this page.</p>
          </div>
        ) : challenge ? (
          <section className="glass-card space-y-4 rounded-3xl p-5">
            <div>
              <p className="text-[10px] font-black uppercase tracking-wider text-slate-500">Selected staff member</p>
              <h2 className="mt-1 text-xl font-black text-slate-900">{challenge.displayName}</h2>
              <p className="text-xs font-bold capitalize text-slate-500">{challenge.role} · {actionLabel}</p>
            </div>
            <div className="rounded-2xl border border-amber-100 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-800">
              QR expires in {remainingSeconds}s and can only be used once. GPS must be within the school boundary.
            </div>
            {error && (
              <p role="alert" className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700">{error}</p>
            )}
            {remainingSeconds > 0 ? (
              <>
                <FaceCapture
                  key={token}
                  onCapture={submitFace}
                  disabled={isVerifying || success !== null}
                  buttonLabel={isVerifying ? 'Verifying attendance...' : 'Start 25-second verification'}
                />
                <p className="text-center text-[11px] font-semibold text-slate-500">
                  Keep your face centered and blink at least 3 times. Blink count appears below the camera.
                </p>
              </>
            ) : (
              <p className="rounded-xl bg-rose-50 px-3 py-3 text-center text-xs font-bold text-rose-700">
                QR expired. Ask the office to issue a new one.
              </p>
            )}
          </section>
        ) : (
          <div role="alert" className="glass-card rounded-3xl p-5 text-sm font-bold text-rose-700">
            {error || 'This attendance QR is unavailable. Ask the office to issue a new one.'}
          </div>
        )}

        <p className="px-3 text-center text-[11px] leading-relaxed text-slate-500">
          Face video is processed on this device only. An encrypted numerical template is used to match your registered identity.
        </p>
      </div>
    </main>
  );
};

export default StaffAttendanceVerification;
