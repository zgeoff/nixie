import { expect, test } from 'bun:test';
import { z } from 'zod';
import { toInputIssue } from './to-input-issue.ts';

test.each([
  ['a wrong type', z.string(), 4],
  ['a length', z.string().max(2), 'fern'],
  ['a pattern', z.string().regex(/^k/u), 'fern'],
  ['an option', z.enum(['low', 'high']), 'middling'],
])("it marks no message of its own for the library's words about %s", (_name, schema, sent) => {
  const issues = (schema.safeParse(sent).error?.issues ?? []).map((issue) => toInputIssue(issue));

  expect(issues).toStrictEqual([expect.not.objectContaining({ isOwnMessage: true })]);
});

test.each([
  ['a wrong type', z.string({ error: 'name a bed' }), 4],
  ['a length', z.string().max(2, 'name a bed'), 'fern'],
  ['a pattern', z.string().regex(/^k/u, 'name a bed'), 'fern'],
  ['an option', z.enum(['low', 'high'], { error: 'name a bed' }), 'middling'],
])('it marks the message that a schema gives for %s', (_name, schema, sent) => {
  const issues = (schema.safeParse(sent).error?.issues ?? []).map((issue) => toInputIssue(issue));

  expect(issues).toStrictEqual([
    expect.objectContaining({ isOwnMessage: true, message: 'name a bed' }),
  ]);
});
