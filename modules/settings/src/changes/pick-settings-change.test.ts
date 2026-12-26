import { expect, test } from 'bun:test';
import { pickSettingsChange } from './pick-settings-change.ts';

test('it applies the keys whose value differs, as the next version', () => {
  expect(
    pickSettingsChange(
      { version: 2, values: { zone: 'UTC', wakeAfterMs: null }, issueKeys: [] },
      { zone: 'Pacific/Auckland', wakeAfterMs: null },
      undefined,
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
    pickSettingsChange(
      { version: 2, values: { zone: 'UTC' }, issueKeys: [] },
      { zone: 'UTC' },
      undefined,
    ),
  ).toStrictEqual({ kind: 'unchanged' });
});

test('it refuses a change made from an older version', () => {
  expect(
    pickSettingsChange(
      { version: 3, values: { zone: 'UTC' }, issueKeys: [] },
      { zone: 'Asia/Tokyo' },
      2,
    ),
  ).toStrictEqual({ kind: 'stale', current: 3 });
});

test('it applies a change made from the current version', () => {
  expect(
    pickSettingsChange(
      { version: 3, values: { zone: 'UTC' }, issueKeys: [] },
      { zone: 'Asia/Tokyo' },
      3,
    ),
  ).toStrictEqual({ kind: 'apply', version: 4, changed: ['zone'], values: { zone: 'Asia/Tokyo' } });
});

test('it rewrites a key whose stored value no longer parses, even to its default', () => {
  expect(
    pickSettingsChange(
      { version: 1, values: { zone: 'UTC' }, issueKeys: ['zone'] },
      { zone: 'UTC' },
      undefined,
    ),
  ).toStrictEqual({ kind: 'apply', version: 2, changed: ['zone'], values: { zone: 'UTC' } });
});
