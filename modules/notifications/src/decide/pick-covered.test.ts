import { expect, test } from 'bun:test';
import { COVERED_BED, COVERED_PATH } from '../test-utils/constants.ts';
import type { NoticeLevel, PushState } from '../types.ts';
import { pickCovered } from './pick-covered.ts';

test('it covers nothing before the first notice', () => {
  expect(pickCovered(null)).toStrictEqual([]);
});

test.each([
  { title: 'an alert that went out', level: 'alert', pushes: ['sent', 'failed'] },
  { title: 'an alert that is on its way', level: 'alert', pushes: ['asked', 'held'] },
  { title: 'an alert that reached one browser', level: 'alert', pushes: ['held', 'sent'] },
  { title: 'an alert that the push service refused', level: 'alert', pushes: ['failed'] },
  { title: 'a silent notice that went out', level: 'silent', pushes: ['sent'] },
  { title: 'what waited before the first browser was on', level: 'silent', pushes: [] },
] satisfies readonly { title: string; level: NoticeLevel; pushes: PushState[] }[])(
  'it covers every item of $title',
  (row) => {
    expect(
      pickCovered({
        level: row.level,
        covers: [COVERED_BED, { ...COVERED_PATH, isNew: true }],
        pushes: row.pushes,
      }),
    ).toStrictEqual([COVERED_BED, { ...COVERED_PATH, isNew: true }]);
  },
);

test.each([
  { title: 'an alert that was held', level: 'alert', pushes: ['held', 'failed'] },
  { title: 'a silent notice that one browser missed', level: 'silent', pushes: ['sent', 'held'] },
] satisfies readonly { title: string; level: NoticeLevel; pushes: PushState[] }[])(
  'it leaves the new items out of $title',
  (row) => {
    expect(
      pickCovered({
        level: row.level,
        covers: [COVERED_BED, { ...COVERED_PATH, isNew: true }],
        pushes: row.pushes,
      }),
    ).toStrictEqual([COVERED_BED]);
  },
);
