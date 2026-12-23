import { expect, test } from 'bun:test';
import { parseFolderEntries } from './parse-folder-entries.ts';

test('it reads each kind, with bytes only for a file', () => {
  const fields = [
    'd',
    '700',
    '4096',
    '',
    'dir',
    'l',
    '777',
    '3',
    'dir',
    'ln',
    'f',
    '644',
    '5',
    '',
    'a',
  ];

  const entries = parseFolderEntries(`${fields.join('\0')}\0`);

  expect(entries).toStrictEqual([
    { kind: 'dir', mode: '700', bytes: 0, target: '', path: 'dir' },
    { kind: 'link', mode: '777', bytes: 0, target: 'dir', path: 'ln' },
    { kind: 'file', mode: '644', bytes: 5, target: '', path: 'a' },
  ]);
});

test('it reads no output as no entries', () => {
  expect(parseFolderEntries('')).toStrictEqual([]);
});

test('it throws on a listing cut in the middle of an entry', () => {
  const output = `${['d', '700'].join('\0')}\0`;

  expect(() => parseFolderEntries(output)).toThrow('in the middle of an entry');
});
