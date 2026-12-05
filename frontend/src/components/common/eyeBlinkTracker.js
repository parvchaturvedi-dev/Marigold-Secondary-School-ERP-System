const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

export const createEyeBlinkTracker = () => {
  let baselineSamples = [];
  let openBaseline = null;
  let closedAt = null;
  let blinkCount = 0;

  return {
    update(leftRatio, rightRatio, timestamp) {
      if (![leftRatio, rightRatio, timestamp].every(Number.isFinite)) return blinkCount;

      const average = (leftRatio + rightRatio) / 2;
      if (openBaseline === null) {
        if (leftRatio > 0.12 && rightRatio > 0.12) {
          baselineSamples.push(average);
          if (baselineSamples.length >= 6) {
            openBaseline = median(baselineSamples.slice(-12));
          }
        }
        return blinkCount;
      }

      const closedThreshold = openBaseline * 0.7;
      const openThreshold = openBaseline * 0.84;
      if (leftRatio < closedThreshold && rightRatio < closedThreshold) {
        if (closedAt === null) closedAt = timestamp;
        return blinkCount;
      }

      if (closedAt !== null) {
        const closedDuration = timestamp - closedAt;
        if (
          leftRatio > openThreshold &&
          rightRatio > openThreshold &&
          closedDuration >= 40 &&
          closedDuration <= 900
        ) {
          blinkCount += 1;
        }
        closedAt = null;
      }

      if (leftRatio > openThreshold && rightRatio > openThreshold) {
        openBaseline = openBaseline * 0.97 + average * 0.03;
      }
      return blinkCount;
    },
    get count() {
      return blinkCount;
    },
  };
};
