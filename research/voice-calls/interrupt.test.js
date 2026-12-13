import { expect, test } from 'bun:test';
import { createInterruptDetector } from './interrupt.js';
test('two loud frames and a pause leave speech playing', () => {
  const detector = createInterruptDetector();
  for (const rms of [800, 700, 0, 600, 800]) expect(detector.observe(rms, 1, true)).toBeFalse();
  expect(detector.isPaused(1)).toBeFalse();
});
test('a sustained interruption pauses playback until the provider confirms it or the pause expires', () => {
  const detector = createInterruptDetector();
  expect([0, 0.02, 0.04].map((time) => detector.observe(700, time, true))).toEqual([
    false,
    false,
    true,
  ]);
  expect(detector.isPaused(0.9)).toBeTrue();
  expect(detector.isPaused(1.3)).toBeFalse();
  expect(detector.observe(700, 1.3, true)).toBeFalse();
});
test('speech before the reply does not count as an interruption', () => {
  const detector = createInterruptDetector();
  for (const time of [0, 0.02, 0.04]) expect(detector.observe(900, time, false)).toBeFalse();
  expect(detector.observe(900, 0.06, true)).toBeFalse();
});
