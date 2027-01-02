import { expect, test } from 'bun:test';
import { buildPromptRegistry } from './build-prompt-registry.ts';
import { collectOverrideIssues } from './collect-override-issues.ts';

function setupTest() {
  return {
    registry: buildPromptRegistry({
      prompts: {
        label: {
          values: ['persona', 'bed.name'],
          parts: { front: 'Sow.', back: 'Water.', safety: 'Wash your hands.' },
          template: '{{ parts.front }}{{ parts.back }}{{ parts.safety }}',
        },
      },
    }),
  };
}

test('it accepts parts and a template that read only the paths the prompt has', () => {
  const ctx = setupTest();

  expect(
    collectOverrideIssues(ctx.registry, 'label', {
      parts: {
        back: 'Write {{ bed.name }}.',
        safety: 'Ask {{ persona }}.',
      },
      template: '{{ parts.back }}\n{{ parts.safety }}',
    }),
  ).toStrictEqual([]);
});

test('it reports a path that the template reads and the prompt does not have', () => {
  const ctx = setupTest();

  expect(
    collectOverrideIssues(ctx.registry, 'label', {
      parts: {},
      template: '{{ parts.safety }} {{ places }}',
    }),
  ).toStrictEqual([
    {
      kind: 'invalid',
      path: ['template'],
      message:
        'the template of the label prompt reads {{ places }}, which it does not accept; it accepts persona, bed.name, parts.front, parts.back, parts.safety',
    },
  ]);
});

test('it reports a path that a part reads and the prompt does not have, once however often it appears', () => {
  const ctx = setupTest();

  expect(
    collectOverrideIssues(ctx.registry, 'label', {
      parts: { front: 'Ask {{ places }}, then ask {{places}} again.' },
      template: null,
    }),
  ).toStrictEqual([
    {
      kind: 'invalid',
      path: ['parts', 'front'],
      message:
        'the front part of the label prompt reads {{ places }}, which it does not accept; it accepts persona, bed.name',
    },
  ]);
});

test('it reports a part that reads itself or a later part', () => {
  const ctx = setupTest();

  expect(
    collectOverrideIssues(ctx.registry, 'label', {
      parts: { back: 'Go. {{ parts.back }} {{ parts.safety }}' },
      template: null,
    }),
  ).toStrictEqual([
    {
      kind: 'invalid',
      path: ['parts', 'back'],
      message:
        'the back part of the label prompt reads {{ parts.back }}, which it does not accept; it accepts persona, bed.name, parts.front',
    },
    {
      kind: 'invalid',
      path: ['parts', 'back'],
      message:
        'the back part of the label prompt reads {{ parts.safety }}, which it does not accept; it accepts persona, bed.name, parts.front',
    },
  ]);
});

test('it reports a missing part and a missing value together', () => {
  const ctx = setupTest();

  expect(
    collectOverrideIssues(ctx.registry, 'label', {
      parts: { tone: 'Be warm.', back: 'Ask {{ places }}.' },
      template: '{{ parts.tone }}',
    }).map((issue) => issue.path),
  ).toStrictEqual([['parts', 'tone'], ['parts', 'back'], ['template']]);
});

test('it reports a prompt that this nixie does not have, whatever its override says', () => {
  const ctx = setupTest();

  expect(
    collectOverrideIssues(ctx.registry, 'constructor', { parts: {}, template: null }),
  ).toStrictEqual([
    {
      kind: 'invalid',
      path: ['prompt'],
      message: 'there is no constructor prompt here; the prompts are shared, label',
    },
  ]);
});
