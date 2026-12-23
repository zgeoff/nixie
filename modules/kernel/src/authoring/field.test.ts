import { expect, test } from 'bun:test';
import { z } from 'zod';
import { field } from './field.ts';

test('#field.subject marks a record of the listed types so a tool surface can translate it', () => {
  const schema = z.toJSONSchema(field.subject(['notes.note', 'mail.message']));

  expect(schema).toMatchObject({
    type: 'object',
    field: 'subject',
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

test('#field.file marks a file field with its rule so a surface can read it', () => {
  const schema = z.toJSONSchema(
    z.object({
      picture: field.file({ isShown: true }),
      scan: field.file({ types: ['image/*', 'application/pdf'], maxBytes: 5_000_000 }),
      attachment: field.file(),
    }),
  );

  expect(schema).toMatchObject({
    properties: {
      picture: { type: 'string', field: 'file', isShown: true },
      scan: {
        type: 'string',
        field: 'file',
        mediaTypes: ['image/*', 'application/pdf'],
        maxBytes: 5_000_000,
      },
      attachment: { type: 'string', field: 'file' },
    },
  });
});

test('#field.file writes no rule the field leaves out', () => {
  const schema = z.toJSONSchema(field.file());

  expect(Object.keys(schema).toSorted()).toStrictEqual(['$schema', 'field', 'type']);
});

test('#field.subject takes a record of any type when it lists none', () => {
  const parsed = field.subject().safeParse({ type: 'mail.message', id: 'm-1' });

  expect(parsed).toStrictEqual({ success: true, data: { type: 'mail.message', id: 'm-1' } });
});

test('#field.trigger marks a field that names a trigger so a tool surface can fill it', () => {
  const schema = z.toJSONSchema(z.object({ when: field.trigger() }));

  expect(schema).toMatchObject({
    properties: {
      when: { type: 'object', field: 'trigger', required: ['on', 'match'] },
    },
  });
});

test('#field.trigger takes a trigger by name with any match a wait could hold', () => {
  const parsed = field.trigger().safeParse({
    on: 'mail.arrived',
    match: { from: ['ana@example.com'], since: null, count: 2 },
  });

  expect(parsed).toStrictEqual({
    success: true,
    data: { on: 'mail.arrived', match: { from: ['ana@example.com'], since: null, count: 2 } },
  });
});

test.each([
  ['no name', { match: {} }],
  ['no match', { on: 'mail.arrived' }],
  ['a match that is no JSON value', { on: 'mail.arrived', match: { at: new Date(0) } }],
])('#field.trigger refuses a trigger field with %s', (_case, value) => {
  const parsed = field.trigger().safeParse(value);

  expect(parsed.success).toBe(false);
});

test('#field.modelText marks words a model wrote, which a surface can keep from the user', () => {
  expect(z.toJSONSchema(field.modelText())).toMatchObject({ type: 'string', field: 'model-text' });
});
