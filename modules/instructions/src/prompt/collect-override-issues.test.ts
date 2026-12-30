import { expect, test } from 'bun:test';
import { buildPromptRegistry } from './build-prompt-registry.ts';
import { collectOverrideIssues } from './collect-override-issues.ts';

test('it accepts parts and a template that read only the paths the prompt has', () => {
  expect(
    collectOverrideIssues(buildPromptRegistry({}), 'task', {
      parts: {
        frame: 'Work for {{ owner.name }} as {{ task.name }}.',
        safety: 'Ask {{ owner.name }}.',
      },
      template: '{{ parts.frame }}\n{{ parts.safety }}',
    }),
  ).toStrictEqual([]);
});

test('it reports a path that the template reads and the prompt does not have', () => {
  expect(
    collectOverrideIssues(buildPromptRegistry({}), 'task', {
      parts: {},
      template: '{{ parts.safety }} {{ places }}',
    }),
  ).toStrictEqual([
    {
      kind: 'invalid',
      path: ['template'],
      message:
        'the template of the task prompt reads {{ places }}, which it does not accept; it accepts persona, owner.name, task.name, task.brief, task.asks, task.endSentences, parts.persona, parts.frame, parts.inputs, parts.instructions, parts.safety',
    },
  ]);
});

test('it reports a path that a part reads and the prompt does not have, once however often it appears', () => {
  expect(
    collectOverrideIssues(buildPromptRegistry({}), 'task', {
      parts: { persona: 'Ask {{ places }}, then ask {{places}} again.' },
      template: null,
    }),
  ).toStrictEqual([
    {
      kind: 'invalid',
      path: ['parts', 'persona'],
      message:
        'the persona part of the task prompt reads {{ places }}, which it does not accept; it accepts persona, owner.name, task.name, task.brief, task.asks, task.endSentences',
    },
  ]);
});

test('it reports a part that reads itself or a later part', () => {
  expect(
    collectOverrideIssues(buildPromptRegistry({}), 'task', {
      parts: { frame: 'Go. {{ parts.frame }} {{ parts.safety }}' },
      template: null,
    }),
  ).toStrictEqual([
    {
      kind: 'invalid',
      path: ['parts', 'frame'],
      message:
        'the frame part of the task prompt reads {{ parts.frame }}, which it does not accept; it accepts persona, owner.name, task.name, task.brief, task.asks, task.endSentences, parts.persona',
    },
    {
      kind: 'invalid',
      path: ['parts', 'frame'],
      message:
        'the frame part of the task prompt reads {{ parts.safety }}, which it does not accept; it accepts persona, owner.name, task.name, task.brief, task.asks, task.endSentences, parts.persona',
    },
  ]);
});

test('it reports a missing part and a missing value together', () => {
  expect(
    collectOverrideIssues(buildPromptRegistry({}), 'task', {
      parts: { tone: 'Be warm.', frame: 'Ask {{ places }}.' },
      template: '{{ parts.tone }}',
    }).map((issue) => issue.path),
  ).toStrictEqual([['parts', 'tone'], ['parts', 'frame'], ['template']]);
});

test('it reports a prompt that this nixie does not have, whatever its override says', () => {
  expect(
    collectOverrideIssues(buildPromptRegistry({}), 'constructor', { parts: {}, template: null }),
  ).toStrictEqual([
    {
      kind: 'invalid',
      path: ['prompt'],
      message: 'there is no constructor prompt here; the prompts are shared, session, task',
    },
  ]);
});
