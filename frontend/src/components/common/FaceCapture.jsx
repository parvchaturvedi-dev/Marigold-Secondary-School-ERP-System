import { useEffect, useRef, useState } from 'react';

const SCAN_DURATION_MS = 10_000;
const sleep = (milliseconds) => new Promise((resolve) => window.setTimeout(resolve, milliseconds));

const distance = (first, second) => Math.hypot(first.x - second.x, first.y - second.y);

const eyeAspectRatio = (eye) => {
  if (!Array.isArray(eye) || eye.length < 6) return 1;
  const width = distance(eye[0], eye[3]);
  if (!width) return 1;
  return (distance(eye[1], eye[5]) + distance(eye[2], eye[4])) / (2 * width);
};

let modelsPromise;
const loadFaceModels = () => {
  if (!modelsPromise) {
    const modelPath = `${import.meta.env.BASE_URL}face-models`;
    modelsPromise = import('@vladmandic/face-api')
      .then(async (faceapi) => {
        await Promise.all([
          faceapi.nets.tinyFaceDetector.loadFromUri(modelPath),
          faceapi.nets.faceLandmark68Net.loadFromUri(modelPath),
          faceapi.nets.faceRecognitionNet.loadFromUri(modelPath),
        ]);
        return faceapi;
      })
      .catch((error) => {
        modelsPromise = null;
        throw error;
      });
  }
  return modelsPromise;
};

export default function FaceCapture({ onCapture, disabled = false, buttonLabel = 'Start 10-second face scan' }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const cancelledRef = useRef(false);
  const [phase, setPhase] = useState('idle');
  const [secondsLeft, setSecondsLeft] = useState(10);
  const [blinkCount, setBlinkCount] = useState(0);
  const [error, setError] = useState('');

  const stopCamera = () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  };

  useEffect(() => () => {
    cancelledRef.current = true;
    stopCamera();
  }, []);

  const startScan = async () => {
    setError('');
    setBlinkCount(0);
    setSecondsLeft(10);
    cancelledRef.current = false;
    setPhase('loading');

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Camera access requires a secure HTTPS connection and a supported browser.');
      }
      const faceapi = await loadFaceModels();
      if (cancelledRef.current) return;
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
      });
      if (cancelledRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) throw new Error('The camera preview could not be opened.');
      video.srcObject = stream;
      await video.play();

      const startAt = performance.now();
      let blinks = 0;
      let eyesClosed = false;
      let latestDescriptor = null;
      setPhase('scanning');

      while (!cancelledRef.current && performance.now() - startAt < SCAN_DURATION_MS) {
        const elapsed = performance.now() - startAt;
        setSecondsLeft(Math.max(0, Math.ceil((SCAN_DURATION_MS - elapsed) / 1000)));

        if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
          const result = await faceapi
            .detectSingleFace(
              video,
              new faceapi.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.55 })
            )
            .withFaceLandmarks()
            .withFaceDescriptor();

          if (result) {
            latestDescriptor = Array.from(result.descriptor);
            const leftEye = eyeAspectRatio(result.landmarks.getLeftEye());
            const rightEye = eyeAspectRatio(result.landmarks.getRightEye());
            if (leftEye < 0.20 && rightEye < 0.20) {
              eyesClosed = true;
            } else if (eyesClosed && leftEye > 0.25 && rightEye > 0.25) {
              blinks += 1;
              eyesClosed = false;
              setBlinkCount(blinks);
            }
          } else {
            eyesClosed = false;
          }
        }

        await sleep(120);
      }

      stopCamera();
      if (cancelledRef.current) return;
      if (blinks < 3) {
        throw new Error(`Only ${blinks} blink${blinks === 1 ? '' : 's'} detected. Please try again and blink at least 3 times.`);
      }
      if (!latestDescriptor) {
        throw new Error('A clear face was not detected. Keep your face centered and try again.');
      }

      setPhase('submitting');
      await onCapture({ descriptor: latestDescriptor, blinkCount: blinks });
      if (!cancelledRef.current) setPhase('complete');
    } catch (scanError) {
      stopCamera();
      if (!cancelledRef.current) {
        setError(scanError.message || 'Face scan failed. Please try again.');
        setPhase('idle');
      }
    }
  };

  return (
    <div className="space-y-3">
      <div className="overflow-hidden rounded-2xl bg-slate-950 aspect-video">
        <video
          ref={videoRef}
          autoPlay
          muted
          playsInline
          className="h-full w-full object-cover [transform:scaleX(-1)]"
          aria-label="Live face scan preview"
        />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold">
        <span className="text-slate-600">
          Blink count: <strong className="text-indigo-700">{blinkCount}/3</strong>
        </span>
        {phase === 'scanning' && (
          <span className="text-indigo-700">Scan time: {secondsLeft}s</span>
        )}
        {phase === 'loading' && <span className="text-slate-500">Loading on-device face models...</span>}
        {phase === 'submitting' && <span className="text-slate-500">Saving encrypted face template...</span>}
        {phase === 'complete' && <span className="text-emerald-700">Face scan complete.</span>}
      </div>
      {error && (
        <p role="alert" className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700">
          {error}
        </p>
      )}
      <button
        type="button"
        onClick={startScan}
        disabled={disabled || ['loading', 'scanning', 'submitting'].includes(phase)}
        className="h-10 rounded-xl bg-indigo-600 px-4 text-xs font-black text-white disabled:opacity-50"
      >
        {phase === 'scanning' ? 'Scanning...' : buttonLabel}
      </button>
      <p className="text-[11px] leading-relaxed text-slate-500">
        Camera video is processed on this device only and is never uploaded or saved.
      </p>
    </div>
  );
}
