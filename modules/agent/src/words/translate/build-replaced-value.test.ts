import { expect, test } from 'bun:test';
import { buildReplacedPath, buildReplacedValue } from './build-replaced-value.ts';

test('it writes each replacement at its path and copies the rest', () => {
  const value = { plantID: 'p1', beds: [{ id: 'b1' }, { id: 'b2' }], name: 'Basil' };

  const replaced = buildReplacedValue(value, [
    { path: ['plantID'], value: 'plant-uuid' },
    { path: ['beds', 1, 'id'], value: 'bed-uuid' },
  ]);

  expect(replaced).toStrictEqual({
    plantID: 'plant-uuid',
    beds: [{ id: 'b1' }, { id: 'bed-uuid' }],
    name: 'Basil',
  });
});

test('it renames a key and still replaces what the key holds', () => {
  const replaced = buildReplacedValue({ captions: { f1: 'n1' } }, [
    { path: ['captions', 'f1'], value: 'file-uuid', isName: true },
    { path: ['captions', 'f1'], value: 'note-uuid' },
  ]);

  expect(replaced).toStrictEqual({ captions: { 'file-uuid': 'note-uuid' } });
});

test.each([
  ['a key that is there', { f1: 'one', f2: 'two' }, ['f2'], { f1: 'one', f2: 'two' }],
  ['the new name of another key', { f1: 'one', f2: 'two' }, ['f3', 'f3'], { f3: 'one', f2: 'two' }],
])('it keeps the name of a key whose new name is %s', (_name, value, names, kept) => {
  const keys = Object.keys(value);

  const renames = names.map((name, index) => ({
    path: [String(keys[index])],
    value: name,
    isName: true,
  }));

  expect(buildReplacedValue(value, renames)).toStrictEqual(kept);
});

test('it gives where a part sits under a key with a new name', () => {
  const value = { captions: { f1: ['one', 'two'] } };
  const renames = [{ path: ['captions', 'f1'], value: 'f2', isName: true }];

  expect(buildReplacedPath(value, ['captions', 'f1', 1], renames)).toStrictEqual([
    'captions',
    'f2',
    1,
  ]);
});
