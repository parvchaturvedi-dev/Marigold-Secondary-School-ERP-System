const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

const BASELINE_FRAME_COUNT = 8;
const MIN_OPEN_EYE_RATIO = 0.1;
const CLOSED_EYE_RATIO = 0.76;
const OPEN_EYE_RATIO = 0.8;
const MIN_BLINK_DURATION_MS = 45;
const MAX_BLINK_DURATION_MS = 1600;
const MAX_FRAME_GAP_MS = 2500;

export const createEyeBlinkTracker = () => {
  const leftBaselineSamples = [];
  const rightBaselineSamples = [];
  const leftRecent = [];
  const rightRecent = [];
  let leftOpenBaseline = null;
  let rightOpenBaseline = null;
  let closedAt = null;
  let previousFrameAt = null;
  let blinkCount = 0;

  return {
    update(leftRatio, rightRatio, timestamp) {
      if (![leftRatio, rightRatio, timestamp].every(Number.isFinite)) return blinkCount;
      if (previousFrameAt !== null && timestamp - previousFrameAt > MAX_FRAME_GAP_MS) {
        closedAt = null;
      }
      previousFrameAt = timestamp;

      leftRecent.push(leftRatio);
      rightRecent.push(rightRatio);
      if (leftRecent.length > 3) leftRecent.shift();
      if (rightRecent.length > 3) rightRecent.shift();
      const smoothLeft = median(leftRecent);
      const smoothRight = median(rightRecent);

      if (leftOpenBaseline === null || rightOpenBaseline === null) {
        if (smoothLeft > MIN_OPEN_EYE_RATIO && smoothRight > MIN_OPEN_EYE_RATIO) {
          leftBaselineSamples.push(smoothLeft);
          rightBaselineSamples.push(smoothRight);
          if (leftBaselineSamples.length > 12) leftBaselineSamples.shift();
          if (rightBaselineSamples.length > 12) rightBaselineSamples.shift();
          if (leftBaselineSamples.length >= BASELINE_FRAME_COUNT) {
            leftOpenBaseline = median(leftBaselineSamples);
            rightOpenBaseline = median(rightBaselineSamples);
          }
        }
        return blinkCount;
      }

      const eyesClosed =
        smoothLeft < leftOpenBaseline * CLOSED_EYE_RATIO &&
        smoothRight < rightOpenBaseline * CLOSED_EYE_RATIO;
      const eyesOpen =
        smoothLeft > leftOpenBaseline * OPEN_EYE_RATIO &&
        smoothRight > rightOpenBaseline * OPEN_EYE_RATIO;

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

      if (eyesOpen) {
        leftOpenBaseline = leftOpenBaseline * 0.995 + smoothLeft * 0.005;
        rightOpenBaseline = rightOpenBaseline * 0.995 + smoothRight * 0.005;
      }
      return blinkCount;
    },
    get count() {
      return blinkCount;
    },
  };
};
