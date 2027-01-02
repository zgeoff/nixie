import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parsePromptBody } from './parse-prompt-body.ts';

test.each([
  { kind: 'persona' as const, text: 'Be brief.', reason: null },
  {
    kind: 'override' as const,
    prompt: 'compaction',
    parts: { output: 'Write in full sentences.' },
    template: null,
    reason: 'Notes are hard to read.',
  },
  {
    kind: 'override' as const,
    prompt: 'garden',
    parts: {},
    template: 'Tend the beds.',
    reason: null,
  },
])('it reads %o, and drops a field it does not know', (body) => {
  const parsed = parsePromptBody('instructions.prompt-written', {
    body: { ...body, stale: true },
    stale: true,
  });

  expect(parsed).toStrictEqual(body);
});

test.each([
  ['instructions.prompt-written', {}, 'body'],
  ['instructions.prompt-written', { body: { kind: 'motto', text: 'Dig.' } }, 'body.kind'],
  ['instructions.prompt-written', { body: { kind: 'persona' } }, 'body.text'],
  ['instructions.prompt-written', { body: { kind: 'persona', text: 'Dig.' } }, 'body.reason'],
  [
    'instructions.prompt-edited',
    { body: { kind: 'override', prompt: 4, parts: {}, template: null, reason: null } },
    'body.prompt',
  ],
  [
    'instructions.prompt-edited',
    { body: { kind: 'override', prompt: 'garden', parts: { brief: 4 }, template: null } },
    'body.parts.brief',
  ],
  [
    'instructions.prompt-edited',
    { body: { kind: 'override', prompt: 'garden', parts: {} } },
    'body.template',
  ],
])('it refuses %s with %o, and names the field', (kind, payload, field) => {
  expect(() => parsePromptBody(kind, payload)).toThrowWithMessage(
    UnreadableEventError,
    `${kind} has no usable ${field}`,
  );
});
