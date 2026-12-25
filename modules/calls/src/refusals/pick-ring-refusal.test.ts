import { expect, test } from 'bun:test';
import { pickRingRefusal } from './pick-ring-refusal.ts';
import type { RingFacts } from './pick-ring-refusal.ts';

test.each<[string, Partial<RingFacts>, ReturnType<typeof pickRingRefusal>]>([
  ['do not disturb', { isDoNotDisturbOn: true, isQuiet: true }, { kind: 'do-not-disturb' }],
  ['the quiet hours', { isQuiet: true, isCallRunning: true }, { kind: 'quiet-hours' }],
  ['a call', { isCallRunning: true, browsers: 0 }, { kind: 'call-running' }],
  ['no browser', { browsers: 0, recentRings: 3 }, { kind: 'no-browser' }],
  ['too many rings', { recentRings: 3 }, { kind: 'too-many', most: 3 }],
  ['nothing', { recentRings: 2 }, null],
])('it names %s before the reasons after it', (_name, facts, refusal) => {
  const picked = pickRingRefusal({
    isDoNotDisturbOn: false,
    isQuiet: false,
    isCallRunning: false,
    browsers: 1,
    recentRings: 0,
    ringsPerHour: 3,
    ...facts,
  });

  expect(picked).toStrictEqual(refusal);
});
