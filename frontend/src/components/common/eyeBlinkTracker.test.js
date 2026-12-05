import assert from 'node:assert/strict';
import test from 'node:test';
import { createEyeBlinkTracker } from './eyeBlinkTracker.js';

test('counts blinks relative to the captured open-eye baseline', () => {
  const tracker = createEyeBlinkTracker();
  for (let frame = 0; frame < 8; frame += 1) tracker.update(0.3, 0.29, frame * 100);

  for (let blink = 0; blink < 3; blink += 1) {
    const start = 1000 + blink * 500;
    tracker.update(0.16, 0.15, start);
    tracker.update(0.29, 0.3, start + 140);
  }

  assert.equal(tracker.count, 3);
});

test('does not count eye closures that last too long', () => {
  const tracker = createEyeBlinkTracker();
  for (let frame = 0; frame < 8; frame += 1) tracker.update(0.3, 0.3, frame * 100);
  tracker.update(0.15, 0.15, 1000);
  tracker.update(0.3, 0.3, 2100);
  assert.equal(tracker.count, 0);
});
