import { expect, test } from 'bun:test';
import { collectFileChanges } from './collect-file-changes.ts';

test('#collectFileChanges gives each file that changed, was added or was removed, SKILL.md first', () => {
  expect(
    collectFileChanges(
      [
        { path: 'SKILL.md', text: 'Check the wind.' },
        { path: 'beaches.md', text: 'North beach.' },
        { path: 'Tides.md', text: 'High at noon.' },
      ],
      [
        { path: 'SKILL.md', text: 'Check the gusts.' },
        { path: 'Tides.md', text: 'High at noon.' },
        { path: 'Kites.md', text: 'The red one.' },
      ],
    ),
  ).toStrictEqual([
    { path: 'SKILL.md', before: 'Check the wind.', after: 'Check the gusts.' },
    { path: 'Kites.md', before: '', after: 'The red one.' },
    { path: 'beaches.md', before: 'North beach.', after: '' },
  ]);
});

test('#collectFileChanges gives nothing for the same files', () => {
  const files = [{ path: 'SKILL.md', text: 'Check the wind.' }];

  expect(collectFileChanges(files, files)).toStrictEqual([]);
});
