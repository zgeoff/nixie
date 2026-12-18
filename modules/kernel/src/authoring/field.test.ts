import { expect, test } from 'bun:test';
import { z } from 'zod';
import { field } from './field.ts';

test('#field.subject marks a record of the listed types so a tool surface can translate it', () => {
  const schema = z.toJSONSchema(field.subject(['notes.note', 'mail.message']));

  expect(schema).toMatchObject({
    type: 'object',
    meaning: 'subject',
    subjectTypes: ['notes.note', 'mail.message'],
  });
});

test('#field.subject takes a record of a listed type and refuses one of another', () => {
  const schema = field.subject(['notes.note']);
  const listed = schema.safeParse({ type: 'notes.note', id: 'n-1' });
  const other = schema.safeParse({ type: 'mail.message', id: 'm-1' });

  expect([listed.success, other.success]).toStrictEqual([true, false]);
});

test.each(['.', '.note', 'notes.', 'Notes.note'])(
  '#field.subject refuses the malformed type %p, even when it lists no type',
  (type) => {
    const parsed = field.subject().safeParse({ type, id: 'n-1' });

    expect(parsed.success).toBe(false);
  },
);

test('#field.subject takes a record of any type when it lists none', () => {
  const parsed = field.subject().safeParse({ type: 'mail.message', id: 'm-1' });

  expect(parsed).toStrictEqual({ success: true, data: { type: 'mail.message', id: 'm-1' } });
});
