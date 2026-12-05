import { useEffect, useId, useRef, useState } from 'react';
import { Camera, X } from 'lucide-react';

const VERIFY_PATH = '/staff-attendance/verify';
const SCAN_SESSION_KEY = 'mgps.staffAttendanceQrToken';

const getAttendanceUrl = (value) => {
  const url = new URL(value);
  if (
    url.origin !== window.location.origin ||
    url.pathname !== VERIFY_PATH ||
    !/^[\w-]{43}$/.test(url.hash.slice(1))
  ) {
    throw new Error('This is not a valid attendance QR for this website.');
  }
  return url;
};

export default function StaffAttendanceQrScanner() {
  const scannerId = `attendance-qr-${useId().replace(/:/g, '')}`;
  const handledScanRef = useRef(false);
  const [isOpen, setIsOpen] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return undefined;
    let disposed = false;
    let scanner = null;
    let startPromise = null;
    setError('');
    handledScanRef.current = false;

    const startScanner = async () => {
      try {
        const { Html5Qrcode } = await import('html5-qrcode');
        if (disposed) return;
        scanner = new Html5Qrcode(scannerId);
        startPromise = scanner.start(
          { facingMode: 'environment' },
          { fps: 12, qrbox: { width: 240, height: 240 } },
          (decodedText) => {
            if (handledScanRef.current) return;
            try {
              const attendanceUrl = getAttendanceUrl(decodedText);
              handledScanRef.current = true;
              window.sessionStorage.setItem(SCAN_SESSION_KEY, attendanceUrl.hash.slice(1));
              setIsOpen(false);
              window.location.assign(attendanceUrl.href);
            } catch (scanError) {
              setError(scanError.message || 'This QR code is not valid.');
            }
          },
          () => {}
        );
        await startPromise;
      } catch (cameraError) {
        if (!disposed) {
          setError(cameraError.message || 'Could not open the rear camera. Allow camera access and try again.');
        }
      }
    };
    startScanner();

    return () => {
      disposed = true;
      if (!scanner) return;
      const stopAndClear = async () => {
        try {
          if (startPromise) await startPromise;
        } catch {
          scanner.clear();
          return;
        }
        try {
          if (scanner.isScanning) await scanner.stop();
          scanner.clear();
        } catch (cameraError) {
          console.error('Could not stop the attendance QR camera:', cameraError);
        }
      };
      stopAndClear();
    };
  }, [isOpen, scannerId]);

  return (
    <>
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        className="md:hidden inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 text-xs font-black text-white"
      >
        <Camera className="h-4 w-4" /> Scan staff attendance QR
      </button>
      {isOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/80 p-4">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby={`${scannerId}-title`}
            className="w-full max-w-md space-y-4 rounded-3xl bg-white p-5 shadow-2xl"
          >
            <header className="flex items-center justify-between gap-3">
              <div>
                <h2 id={`${scannerId}-title`} className="text-base font-black text-slate-900">
                  Scan staff attendance QR
                </h2>
                <p className="mt-1 text-xs font-semibold text-slate-500">
                  Point your rear camera at the QR shown by the office.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Close QR scanner"
                className="rounded-xl p-2 text-slate-600 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </header>
            {error && (
              <p role="alert" className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700">
                {error}
              </p>
            )}
            <div id={scannerId} className="min-h-64 overflow-hidden rounded-2xl bg-slate-950" />
            <p className="text-center text-[11px] font-semibold text-slate-500">
              Camera access requires HTTPS. After scanning, the face check opens in this mobile web app.
            </p>
          </section>
        </div>
      )}
    </>
  );
}
