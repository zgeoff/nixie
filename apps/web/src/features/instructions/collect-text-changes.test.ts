import { expect, test } from 'bun:test';
import { collectTextChanges } from './collect-text-changes.ts';

test.each([
  {
    title: 'a word replaced in the middle',
    before: 'Water the beans at dawn.',
    after: 'Water the peas at dawn.',
    changes: [
      { kind: 'same', text: 'Water the ' },
      { kind: 'removed', text: 'beans' },
      { kind: 'added', text: 'peas' },
      { kind: 'same', text: ' at dawn.' },
    ],
  },
  {
    title: 'words added at the end',
    before: 'Water the beans.',
    after: 'Water the beans. Slowly.',
    changes: [
      { kind: 'same', text: 'Water the beans.' },
      { kind: 'added', text: ' Slowly.' },
    ],
  },
  {
    title: 'two changes with shared words between them',
    before: 'Dig one bed and rake it.',
    after: 'Dig two bed and leave it.',
    changes: [
      { kind: 'same', text: 'Dig ' },
      { kind: 'removed', text: 'one' },
      { kind: 'added', text: 'two' },
      { kind: 'same', text: ' bed and ' },
      { kind: 'removed', text: 'rake' },
      { kind: 'added', text: 'leave' },
      { kind: 'same', text: ' it.' },
    ],
  },
  {
    title: 'the same text',
    before: 'Dig.',
    after: 'Dig.',
    changes: [{ kind: 'same', text: 'Dig.' }],
  },
  {
    title: 'a text taken out',
    before: 'Dig.',
    after: '',
    changes: [{ kind: 'removed', text: 'Dig.' }],
  },
] as const)('it finds $title', (row) => {
  expect(collectTextChanges(row.before, row.after)).toStrictEqual([...row.changes]);
});
