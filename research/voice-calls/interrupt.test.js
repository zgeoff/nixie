import { expect, test } from 'bun:test';
import { createInterruptDetector } from './interrupt.js';

function observe(levels, playing = true) {
  const detector = createInterruptDetector();
  return levels.map((level) => detector.observe(level, playing));
}
const fan = Array.from({ length: 150 }, (_, i) => 720 + Math.sin(i / 3) * 65);
test.each([
  [200, [1700, 3200, 4400, 2600], 1],
  [200, [1700, 1800, 4400, 2600], 1],
  [75, [1700, 3200, 4400, 2600, 4000, 2400, 3100], 1],
  [30, [1700, 3200, 4400, 2600, 4000, 2400, 3100], 0],
])('check a %i Hz sound with levels %j for a turn', (hz, levels, claims) => {
  const detector = createInterruptDetector([800]);
  const frames = levels.map((level, frame) => {
    const samples = Int16Array.from({ length: 480 }, (_, i) =>
      Math.round(level * 1.4 * Math.sin((2 * Math.PI * hz * (480 * frame + i)) / 24000)),
    );
    return detector.observe(Math.hypot(...samples) / Math.sqrt(480), true, samples);
  });
  for (let i = 0; i < 30; i++) frames.push(detector.observe(800, true));
  expect(frames.filter((f) => f.claim)).toHaveLength(claims);
});
test.each([1, 0])(
  'a fan with a %i Hz beat or brief swells settles without repeated interruptions',
  (beat) => {
    const detector = createInterruptDetector([800]);
    const claims = [];
    for (let frame = 0; frame < 350; frame++) {
      const samples = Int16Array.from({ length: 480 }, (_, i) => {
        const phase = (2 * Math.PI * (frame * 480 + i)) / 24000;
        if (beat) return 1400 * (Math.sin(150 * phase) + Math.sin(151 * phase));
        const level = [1700, 1750, 1600, 3000][frame % 50] ?? 800;
        return 1.4 * level * Math.sin(150 * phase);
      });
      const result = detector.observe(Math.hypot(...samples) / Math.sqrt(480), true, samples);
      if (result.claim) claims.push(frame);
    }
    expect(claims.filter((frame) => !beat || frame >= 100)).toEqual([]);
  },
);
test('calibration ignores an empty startup buffer and an isolated spike', () => {
  const detector = createInterruptDetector([0, 0, 0, 800, 840, 750, 12000]);
  for (const value of [680, 1100, 750, 900]) {
    expect(detector.observe(value, true)).toMatchObject({ gain: 1, detected: false });
  }
});
test('steady room noise above the old cutoff leaves playback alone and triggers no interruption', () => {
  const frames = observe([0, 0, 0, 0, 0, ...fan]);
  expect(frames.every((f) => f.gain === 1)).toBeTrue();
  expect(frames.slice(-80).every((f) => !f.detected)).toBeTrue();
});
test('a loud click never ducks a reply', () => {
  expect(observe([...fan, 5000, 3500, ...fan]).every((f) => f.gain === 1)).toBeTrue();
});
test('a brief interjection lowers playback, then recovers without a pause', () => {
  const speech = [1800, 3500, 3600, 4100, 3500, 2000];
  const frames = observe([...fan, ...speech, ...fan]);
  expect(frames[152].gain).toBe(1);
  expect(frames[155].gain).toBeLessThan(1);
  expect(frames.every((f) => f.gain > 0)).toBeTrue();
  expect(frames.at(-1).gain).toBe(1);
});
test('sustained speech fades to a pause, then releases an unconfirmed cut', () => {
  const frames = observe([...fan, ...Array(6).fill([1900, 3400, 3800, 2700]).flat(), ...fan]);
  expect(frames[152].gain).toBeGreaterThan(0);
  expect(frames[165].gain).toBe(0);
  expect(frames.at(-1).gain).toBe(1);
});
test('muting clears the hold and keeps the learned room level', () => {
  const detector = createInterruptDetector();
  for (const level of [...fan, 1850, 3500, 2400]) detector.observe(level, true);
  for (let i = 0; i < 100; i++)
    expect(detector.observe(null, true)).toMatchObject({ gain: 1, detected: false });
  expect(detector.observe(800, true)).toMatchObject({ gain: 1, detected: false });
});
test('the detector recognizes quiet speech after a quiet room', () => {
  const frames = observe([...Array(60).fill(12), 230, 360, 310, 370], false);
  expect(frames.at(-1).detected).toBeTrue();
  expect(frames.at(-1).gain).toBe(1);
});
test('speaking immediately does not set the room level to the first syllable', () => {
  expect(observe([2000, 4300, 3000], false).at(-1).detected).toBeTrue();
});
test('a fan beating after connection does not repeatedly pause the reply', () => {
  const frames = observe(Array(75).fill([730, 1540]).flat());
  expect(frames.every((frame) => frame.gain > 0)).toBeTrue();
  expect(frames.slice(-100).some((frame) => frame.detected)).toBeFalse();
});
test('the detector recognizes speech over a fan and separated peaks', () => {
  const detector = createInterruptDetector([800, 800, 800]);
  expect(
    [900, 1150, 1300, 1150, 1400, 950].some((level) => detector.observe(level, false).detected),
  ).toBeTrue();
  expect(observe([180, 90, 380, 95, 320, 75, 220], false).at(-1).detected).toBeTrue();
  expect(observe([650, 1100, ...Array(40).fill(900)], false).at(-1).detected).toBeTrue();
});
test('the detector tracks a long vowel and a slow fan beat settles', () => {
  const vowel = observe([650, 1100, ...Array(68).fill(900)], false);
  expect(vowel.at(-1).detected).toBeTrue();
  const tones = Array.from({ length: 150 }, (_, frame) => {
    let power = 0;
    for (let sample = 0; sample < 480; sample++) {
      const phase = (2 * Math.PI * (480 * frame + sample)) / 24000;
      power += (1800 * (Math.sin(150 * phase) + Math.sin(154 * phase))) ** 2;
    }
    return Math.sqrt(power / 480);
  });
  const tail = observe(tones).slice(-75);
  expect(tail.every((f) => !f.detected && f.gain === 1)).toBeTrue();
});
