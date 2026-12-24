import { expect, test } from 'bun:test';
import { buildPromptRegistry } from './build-prompt-registry.ts';
import { checkPromptOverride } from './check-prompt-override.ts';

test('it accepts parts and a template that read only the paths the prompt has', () => {
  expect(
    checkPromptOverride(buildPromptRegistry({}), 'task', {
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
    checkPromptOverride(buildPromptRegistry({}), 'task', {
      parts: {},
      template: '{{ parts.safety }} {{ places }}',
    }),
  ).toStrictEqual([
    {
      part: null,
      reason:
        'the template of the task prompt reads {{ places }}, which it does not accept; it accepts persona, owner.name, task.name, task.brief, task.reportTargetSentence, task.asks, task.endSentences, parts.persona, parts.frame, parts.inputs, parts.instructions, parts.safety',
    },
  ]);
});

test('it reports a path that a part reads and the prompt does not have, once however often it appears', () => {
  expect(
    checkPromptOverride(buildPromptRegistry({}), 'task', {
      parts: { persona: 'Ask {{ places }}, then ask {{places}} again.' },
      template: null,
    }),
  ).toStrictEqual([
    {
      part: 'persona',
      reason:
        'the persona part of the task prompt reads {{ places }}, which it does not accept; it accepts persona, owner.name, task.name, task.brief, task.reportTargetSentence, task.asks, task.endSentences',
    },
  ]);
});

test('it reports a part that reads itself or a later part', () => {
  expect(
    checkPromptOverride(buildPromptRegistry({}), 'task', {
      parts: { frame: 'Go. {{ parts.frame }} {{ parts.safety }}' },
      template: null,
    }),
  ).toStrictEqual([
    {
      part: 'frame',
      reason:
        'the frame part of the task prompt reads {{ parts.frame }}, which it does not accept; it accepts persona, owner.name, task.name, task.brief, task.reportTargetSentence, task.asks, task.endSentences, parts.persona',
    },
    {
      part: 'frame',
      reason:
        'the frame part of the task prompt reads {{ parts.safety }}, which it does not accept; it accepts persona, owner.name, task.name, task.brief, task.reportTargetSentence, task.asks, task.endSentences, parts.persona',
    },
  ]);
});

test.each([
  ['skillCatalog', 'the skill list now reaches the model beside the conversation, so remove it'],
  [
    'parts.deferredTools',
    'the list of tools to load now reaches the model beside the conversation, so remove it',
  ],
])('it says how to fix a template that reads the retired slot %s', (path, fix) => {
  expect(
    checkPromptOverride(buildPromptRegistry({}), 'session', {
      parts: {},
      template: `{{ ${path} }}`,
    }),
  ).toStrictEqual([
    {
      part: null,
      reason: `the template of the session prompt reads {{ ${path} }}, which it does not accept; ${fix}`,
    },
  ]);
});
