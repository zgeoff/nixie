import { expect, test } from 'bun:test';
import { collectVersionChanges } from './collect-version-changes.ts';

test('it gives each text that the version changed, one it put back included', () => {
  expect(
    collectVersionChanges(
      [
        { part: 'front', label: 'front', builtIn: 'Sow.', yours: null, values: [] },
        { part: 'back', label: 'back', builtIn: 'Rake.', yours: 'Hoe.', values: [] },
        { part: 'side', label: 'side', builtIn: 'Dig.', yours: 'Dig deep.', values: [] },
      ],
      [
        { part: 'front', label: 'front', builtIn: 'Sow.', yours: 'Sow thinly.', values: [] },
        { part: 'back', label: 'back', builtIn: 'Rake.', yours: null, values: [] },
        { part: 'side', label: 'side', builtIn: 'Dig.', yours: 'Dig deep.', values: [] },
      ],
    ),
  ).toStrictEqual([
    { part: 'front', label: 'front', before: 'Sow.', after: 'Sow thinly.', became: 'yours' },
    { part: 'back', label: 'back', before: 'Hoe.', after: 'Rake.', became: 'built-in' },
  ]);
});

test('it gives a part that only the earlier version holds, since this nixie dropped it', () => {
  expect(
    collectVersionChanges(
      [{ part: 'gate', label: 'gate', builtIn: null, yours: 'Shut it.', values: [] }],
      [],
    ),
  ).toStrictEqual([{ part: 'gate', label: 'gate', before: 'Shut it.', after: '', became: 'gone' }]);
});
