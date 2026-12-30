import { expect, test } from 'bun:test';
import { buildPromptRegistry } from './build-prompt-registry.ts';
import { collectOverrideIssues } from './collect-override-issues.ts';

test('it accepts parts and a template that read only the paths the prompt has', () => {
  expect(
    collectOverrideIssues(buildPromptRegistry({}), 'session', {
      parts: {
        output: 'Write to {{ owner.name }}.',
        safety: 'Ask {{ owner.name }}.',
      },
      template: '{{ parts.output }}\n{{ parts.safety }}',
    }),
  ).toStrictEqual([]);
});

test('it reports a path that the template reads and the prompt does not have', () => {
  expect(
    collectOverrideIssues(buildPromptRegistry({}), 'session', {
      parts: {},
      template: '{{ parts.safety }} {{ places }}',
    }),
  ).toStrictEqual([
    {
      kind: 'invalid',
      path: ['template'],
      message:
        'the template of the session prompt reads {{ places }}, which it does not accept; it accepts persona, owner.name, parts.persona, parts.conversation, parts.placement, parts.output, parts.safetyDelivered, parts.safety',
    },
  ]);
});

test('it reports a path that a part reads and the prompt does not have, once however often it appears', () => {
  expect(
    collectOverrideIssues(buildPromptRegistry({}), 'session', {
      parts: { persona: 'Ask {{ places }}, then ask {{places}} again.' },
      template: null,
    }),
  ).toStrictEqual([
    {
      kind: 'invalid',
      path: ['parts', 'persona'],
      message:
        'the persona part of the session prompt reads {{ places }}, which it does not accept; it accepts persona, owner.name',
    },
  ]);
});

test('it reports a part that reads itself or a later part', () => {
  expect(
    collectOverrideIssues(buildPromptRegistry({}), 'session', {
      parts: { output: 'Go. {{ parts.output }} {{ parts.safety }}' },
      template: null,
    }),
  ).toStrictEqual([
    {
      kind: 'invalid',
      path: ['parts', 'output'],
      message:
        'the output part of the session prompt reads {{ parts.output }}, which it does not accept; it accepts persona, owner.name, parts.persona, parts.conversation, parts.placement',
    },
    {
      kind: 'invalid',
      path: ['parts', 'output'],
      message:
        'the output part of the session prompt reads {{ parts.safety }}, which it does not accept; it accepts persona, owner.name, parts.persona, parts.conversation, parts.placement',
    },
  ]);
});

test('it reports a missing part and a missing value together', () => {
  expect(
    collectOverrideIssues(buildPromptRegistry({}), 'session', {
      parts: { tone: 'Be warm.', output: 'Ask {{ places }}.' },
      template: '{{ parts.tone }}',
    }).map((issue) => issue.path),
  ).toStrictEqual([['parts', 'tone'], ['parts', 'output'], ['template']]);
});

test('it reports a prompt that this nixie does not have, whatever its override says', () => {
  expect(
    collectOverrideIssues(buildPromptRegistry({}), 'constructor', { parts: {}, template: null }),
  ).toStrictEqual([
    {
      kind: 'invalid',
      path: ['prompt'],
      message: 'there is no constructor prompt here; the prompts are shared, session',
    },
  ]);
});
