import { expect, test } from 'bun:test';
import { z } from 'zod';
import { collectParsedFiles } from './collect-parsed-files.ts';
import { field } from './field.ts';

function setupTest() {
  const file = field.file({ types: ['image/*'], maxBytes: 8 });
  const text = z.string();
  const strict = z.strictObject({ cover: text });
  const cover = z.object({ cover: file });
  const loose = z.looseRecord(z.enum(['cover']), file);

  return {
    kinds: {
      'a field of its own': cover,
      'a link or a file': z.union([z.url(), file]),
      'a text or a file': z.union([text, file]),
      'a second object': z.union([strict, cover]),
      'the middle of a pipe': text.pipe(file).transform((fileID) => ({ fileID })),
      'a set': z.preprocess((fileID) => new Set([fileID]), z.set(file)),
      'some keys of a record': loose,
      'the names of keys': z.record(file, text),
    } satisfies Record<string, z.ZodType>,
  };
}

test.each([
  { name: 'a field of its own', sent: { cover: 'a' }, values: ['a'] },
  { name: 'a link or a file', sent: 'a', values: ['a'] },
  { name: 'a link or a file', sent: 'https://example.com', values: [] },
  { name: 'a text or a file', sent: 'a', values: [] },
  { name: 'a second object', sent: { cover: 'a', more: 1 }, values: ['a'] },
  { name: 'the middle of a pipe', sent: 'a', values: ['a'] },
  { name: 'a set', sent: 'a', values: ['a'] },
  { name: 'some keys of a record', sent: { cover: 'a', note: 'b' }, values: ['a'] },
  { name: 'the names of keys', sent: { key: 'b' }, values: ['key'] },
] as const)('it gives the values that a file field takes in $name', (row) => {
  const ctx = setupTest();
  const found = collectParsedFiles(ctx.kinds[row.name], row.sent);

  expect(found).toStrictEqual(
    row.values.map((value) => ({ value, mediaTypes: ['image/*'], maxBytes: 8 })),
  );
});
