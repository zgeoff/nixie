import { expect, test } from 'bun:test';
import { COVERED_BED, COVERED_PATH } from '../test-utils/constants.ts';
import type { NoticeLevel, PushState } from '../types.ts';
import { pickUnheard } from './pick-unheard.ts';

test('it gives the new items of an alert that no browser has got yet', () => {
  expect(
    pickUnheard({
      level: 'alert',
      covers: [COVERED_BED, { ...COVERED_PATH, isNew: true }],
      pushes: ['asked', 'failed'],
    }),
  ).toStrictEqual([{ ...COVERED_PATH, isNew: true }]);
});

test.each([
  { title: 'an alert that one browser got', level: 'alert', pushes: ['asked', 'sent'] },
  { title: 'an alert with no push on its way', level: 'alert', pushes: ['failed'] },
  { title: 'a silent notice', level: 'silent', pushes: ['asked'] },
] satisfies readonly { title: string; level: NoticeLevel; pushes: PushState[] }[])(
  'it gives nothing of $title',
  (row) => {
    expect(
      pickUnheard({
        level: row.level,
        covers: [{ ...COVERED_PATH, isNew: true }],
        pushes: row.pushes,
      }),
    ).toStrictEqual([]);
  },
);
