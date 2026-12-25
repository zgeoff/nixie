import { expect, test } from 'bun:test';
import { createInterruptDetector } from './create-interrupt-detector.ts';

function setupTest() {
  const detector = createInterruptDetector(Array.from({ length: 15 }, () => 40));

  const observe = (levels: readonly (number | null)[]) =>
    levels.map((level) => detector.observe(level, true));

  return { detector, observe };
}

test('it claims speech over a reply once, and lowers the reply before that', () => {
  const ctx = setupTest();
  const observed = ctx.observe([400, 900, 500, 1200, 700, 1500, 800, 1000]);

  expect({
    claims: observed.filter((one) => one.claim).length,
    first: observed[0],
    isLowered: observed.some((one) => one.gain === 0.38),
  }).toStrictEqual({
    claims: 1,
    first: { detected: false, gain: 1, claim: false },
    isLowered: true,
  });
});

test('it takes a steady noise for the room, and never for speech', () => {
  const ctx = setupTest();

  ctx.observe(Array.from({ length: 30 }, () => 60));

  const observed = ctx.observe(Array.from({ length: 30 }, () => 62));

  expect(observed.filter((one) => one.detected)).toStrictEqual([]);
});

test('it hears nothing on a muted microphone', () => {
  const ctx = setupTest();

  ctx.observe([400, 900, 500, 1200]);

  expect(ctx.observe([null])).toStrictEqual([{ detected: false, gain: 1, claim: false }]);
});

test('it sets a higher bar in a louder room', () => {
  const quiet = createInterruptDetector([40, 40, 40]);
  const loud = createInterruptDetector([400, 400, 400]);

  expect([quiet.readThreshold(), loud.readThreshold()]).toStrictEqual([105, 540]);
});
