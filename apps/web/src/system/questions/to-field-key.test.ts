import { expect, test } from 'bun:test';
import { toFieldKey } from './to-field-key.ts';

test('it tells two fields of one label apart by the place each edits', () => {
  const keys = [0, 1].map((index) =>
    toFieldKey({
      label: 'Replace it with',
      value: 'mist',
      edit: { path: ['changes', index, 'replace'], kind: 'text' },
    }),
  );

  expect(new Set(keys).size).toBe(2);
});

test('it goes by the label of a field that takes no edit', () => {
  expect(toFieldKey({ label: 'Find', value: 'rain' })).toBe('Find');
});
