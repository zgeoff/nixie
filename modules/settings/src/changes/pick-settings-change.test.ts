import { expect, test } from 'bun:test';
import { pickSettingsChange } from './pick-settings-change.ts';

test('it applies the keys whose value differs, as the next version', () => {
  expect(
    pickSettingsChange(
      { version: 2, values: { zone: 'UTC', wakeAfterMs: null }, issueKeys: [] },
      { zone: 'Pacific/Auckland', wakeAfterMs: null },
    ),
  ).toStrictEqual({
    kind: 'apply',
    version: 3,
    changed: ['zone'],
    values: { zone: 'Pacific/Auckland' },
  });
});

test('it changes nothing when every value is already the same', () => {
  expect(
    pickSettingsChange({ version: 2, values: { zone: 'UTC' }, issueKeys: [] }, { zone: 'UTC' }),
  ).toStrictEqual({ kind: 'unchanged' });
});

test('it rewrites a key whose stored value no longer parses, even to its default', () => {
  expect(
    pickSettingsChange(
      { version: 1, values: { zone: 'UTC' }, issueKeys: ['zone'] },
      { zone: 'UTC' },
    ),
  ).toStrictEqual({ kind: 'apply', version: 2, changed: ['zone'], values: { zone: 'UTC' } });
});
