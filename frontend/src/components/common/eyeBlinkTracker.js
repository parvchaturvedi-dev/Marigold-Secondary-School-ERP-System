const MIN_BLINK_DURATION_MS = 45;
const MAX_BLINK_DURATION_MS = 1600;
const MAX_FRAME_GAP_MS = 2500;

export const createEyeBlinkTracker = () => {
  let closedAt = null;
  let previousFrameAt = null;
  let blinkCount = 0;

  return {
    // MediaPipe eyeBlink blendshape scores rise as each eyelid closes.
    update(leftBlinkScore, rightBlinkScore, timestamp) {
      if (![leftBlinkScore, rightBlinkScore, timestamp].every(Number.isFinite)) return blinkCount;
      if (previousFrameAt !== null && timestamp - previousFrameAt > MAX_FRAME_GAP_MS) {
        closedAt = null;
      }
      previousFrameAt = timestamp;

      const averageBlinkScore = (leftBlinkScore + rightBlinkScore) / 2;
      const eyesClosed = averageBlinkScore >= 0.48;
      const eyesOpen = averageBlinkScore <= 0.2;

      if (eyesClosed) {
        if (closedAt === null) closedAt = timestamp;
        return blinkCount;
      }

      if (closedAt !== null) {
        const closedDuration = timestamp - closedAt;
        if (
          eyesOpen &&
          closedDuration >= MIN_BLINK_DURATION_MS &&
          closedDuration <= MAX_BLINK_DURATION_MS
        ) {
          blinkCount += 1;
        }
        closedAt = null;
      }

      return blinkCount;
    },
    get count() {
      return blinkCount;
    },
  };
};
