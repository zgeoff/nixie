import { expect, test } from 'bun:test';
import { z } from 'zod';
import { field } from './field.ts';
import { isFileNeeded } from './is-file-needed.ts';

function setupTest() {
  const file = field.file();
  const text = z.string();
  const icon = z.object({ kind: z.literal('icon'), cover: field.file({ maxBytes: 4 }) });
  const photo = z.object({ kind: z.literal('photo'), cover: file });

  return {
    kinds: {
      'a link or a file': z.union([z.url(), file]),
      'a file or a text': z.union([file, text]),
      'the middle of a pipe': text.pipe(file).transform((id) => ({ id })),
      'an icon or a photo': z.union([icon, photo]),
      'some keys of a record': z.looseRecord(z.enum(['cover']), file),
    } satisfies Record<string, z.ZodType>,
  };
}

test.each([
  { name: 'a link or a file', sent: 'a', isNeeded: true },
  { name: 'a file or a text', sent: 'a', isNeeded: false },
  { name: 'the middle of a pipe', sent: 'a', isNeeded: true },
  { name: 'some keys of a record', sent: { cover: 'a', note: 'b' }, isNeeded: true },
  { name: 'some keys of a record', sent: { cover: 'b', note: 'a' }, isNeeded: false },
] as const)('it says whether a file field must take the value: $name', (row) => {
  const ctx = setupTest();

  expect(isFileNeeded(ctx.kinds[row.name], row.sent, (file) => file.value === 'a')).toBe(
    row.isNeeded,
  );
});

test('it needs no field of a branch that the parser left', () => {
  const ctx = setupTest();
  const sent = { kind: 'photo', cover: 'a' };
  const type = ctx.kinds['an icon or a photo'];

  expect(isFileNeeded(type, sent, (file) => file.maxBytes === 4)).toBe(false);
});
