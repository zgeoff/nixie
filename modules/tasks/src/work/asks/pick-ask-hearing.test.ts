import { expect, test } from 'bun:test';
import { pickAskHearing } from './pick-ask-hearing.ts';

test.each([
  [['present'], 'heard'],
  [['unread', 'present'], 'heard'],
  [['present', 'forgotten'], 'heard'],
  [['unread'], 'unread'],
  [['unread', 'forgotten'], 'unread'],
  [[undefined], 'unread'],
  [['forgotten', 'forgotten'], 'gone'],
] as const)('it takes a question whose messages are %j as %s', (states, hearing) => {
  expect(pickAskHearing(states)).toBe(hearing);
});
