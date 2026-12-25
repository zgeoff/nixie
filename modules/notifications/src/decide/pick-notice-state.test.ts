import { expect, test } from 'bun:test';
import { COVERED_BED, COVERED_PATH } from '../test-utils/constants.ts';
import type { PushState } from '../types.ts';
import { pickNoticeState } from './pick-notice-state.ts';
import type { ToldNotice } from './pick-notice-state.ts';

test('it covers nothing before the first notice', () => {
  expect(pickNoticeState(null)).toStrictEqual({
    covered: [],
    unheard: [],
    isAlertHeld: false,
    isAlertPending: false,
    isMissed: false,
  });
});

test.each([
  { title: 'an alert that went out', level: 'alert', pushes: ['sent', 'failed'] },
  { title: 'an alert that reached one browser', level: 'alert', pushes: ['held', 'sent'] },
  { title: 'an alert that the push service refused', level: 'alert', pushes: ['failed'] },
  { title: 'a silent notice that went out', level: 'silent', pushes: ['sent', 'held'] },
  { title: 'a silent notice on its way', level: 'silent', pushes: ['asked'] },
  { title: 'what waited before the first browser was on', level: 'silent', pushes: [] },
] satisfies readonly { title: string; level: ToldNotice['level']; pushes: PushState[] }[])(
  'it covers every item of $title',
  (row) => {
    expect(
      pickNoticeState({
        level: row.level,
        covers: [COVERED_BED, { ...COVERED_PATH, isNew: true }],
        pushes: row.pushes,
        isAlertHeld: null,
      }),
    ).toStrictEqual({
      covered: [COVERED_BED, { ...COVERED_PATH, isNew: true }],
      unheard: [],
      isAlertHeld: false,
      isAlertPending: false,
      isMissed: false,
    });
  },
);

test.each([
  { level: 'alert', isAlertHeld: true },
  { level: 'silent', isAlertHeld: false },
] as const)('it makes what a held $level notice brought new again', (row) => {
  expect(
    pickNoticeState({
      level: row.level,
      covers: [COVERED_BED, { ...COVERED_PATH, isNew: true }],
      pushes: ['held', 'failed'],
      isAlertHeld: null,
    }),
  ).toStrictEqual({
    covered: [COVERED_BED],
    unheard: [],
    isAlertHeld: row.isAlertHeld,
    isAlertPending: false,
    isMissed: true,
  });
});

test('it names what an alert on its way brought, while no browser has got it', () => {
  expect(
    pickNoticeState({
      level: 'alert',
      covers: [COVERED_BED, { ...COVERED_PATH, isNew: true }],
      pushes: ['asked', 'held'],
      isAlertHeld: null,
    }),
  ).toStrictEqual({
    covered: [COVERED_BED, { ...COVERED_PATH, isNew: true }],
    unheard: [{ ...COVERED_PATH, isNew: true }],
    isAlertHeld: false,
    isAlertPending: true,
    isMissed: false,
  });
});

test.each([
  { title: 'holds the alert that a later round held', pushes: ['sent'], isAlertHeld: true },
  { title: 'holds no alert once nothing waited', pushes: ['held'], isAlertHeld: false },
] as const)('it $title', (row) => {
  expect(
    pickNoticeState({
      level: 'alert',
      covers: [COVERED_BED],
      pushes: row.pushes,
      isAlertHeld: row.isAlertHeld,
    }).isAlertHeld,
  ).toBe(row.isAlertHeld);
});
