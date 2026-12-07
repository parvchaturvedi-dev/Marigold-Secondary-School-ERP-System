import assert from 'node:assert/strict';
import test from 'node:test';
import { createEyeBlinkTracker } from './eyeBlinkTracker.js';

test('counts three complete blinks relative to each eye open baseline', () => {
  const tracker = createEyeBlinkTracker();
  for (let frame = 0; frame < 8; frame += 1) tracker.update(0.3, 0.28, frame * 100);

  for (let blink = 0; blink < 3; blink += 1) {
    const start = 1000 + blink * 500;
    tracker.update(0.08, 0.07, start);
    tracker.update(0.08, 0.07, start + 70);
    tracker.update(0.3, 0.28, start + 150);
  }

  assert.equal(tracker.count, 3);
});

test('ignores a wink, a brief tracking dip, and eye closures that last too long', () => {
  const tracker = createEyeBlinkTracker();
  for (let frame = 0; frame < 8; frame += 1) tracker.update(0.3, 0.28, frame * 100);
  tracker.update(0.08, 0.28, 1000);
  tracker.update(0.3, 0.28, 1100);
  tracker.update(0.08, 0.07, 1200);
  tracker.update(0.3, 0.28, 1240);
  tracker.update(0.08, 0.07, 1400);
  tracker.update(0.08, 0.07, 2400);
  tracker.update(0.3, 0.28, 2500);

  assert.equal(tracker.count, 0);
});
