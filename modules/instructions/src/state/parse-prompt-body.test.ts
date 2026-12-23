import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parsePromptBody } from './parse-prompt-body.ts';

test.each([
  { kind: 'persona' as const, text: 'Be brief.' },
  {
    kind: 'override' as const,
    prompt: 'session' as const,
    parts: { output: 'Write in full sentences.' },
    template: null,
  },
  { kind: 'override' as const, prompt: 'task' as const, parts: {}, template: 'Tend the beds.' },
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
  [
    'instructions.prompt-edited',
    { body: { kind: 'override', prompt: 'garden', parts: {}, template: null } },
    'body.prompt',
  ],
  [
    'instructions.prompt-edited',
    { body: { kind: 'override', prompt: 'task', parts: { brief: 4 }, template: null } },
    'body.parts.brief',
  ],
  [
    'instructions.prompt-edited',
    { body: { kind: 'override', prompt: 'task', parts: {} } },
    'body.template',
  ],
])('it refuses %s with %o, and names the field', (kind, payload, field) => {
  expect(() => parsePromptBody(kind, payload)).toThrowWithMessage(
    UnreadableEventError,
    `${kind} has no usable ${field}`,
  );
});
