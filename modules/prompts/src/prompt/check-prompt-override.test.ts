import { expect, test } from 'bun:test';
import { checkPromptOverride } from './check-prompt-override';

test('it accepts parts and a template that read only the paths the prompt has', () => {
  expect(
    checkPromptOverride('compaction', {
      parts: {
        instruction: 'Judge what {{ owner.name }} says in {{ summary.words }} words.',
        safety: 'Answer for {{ owner.nameAtSentenceStart }}.',
      },
      template: '{{ parts.instruction }}\n{{ parts.safety }}',
    }),
  ).toStrictEqual([]);
});

test('it reports a path that the template reads and the prompt does not have', () => {
  expect(
    checkPromptOverride('compaction', { parts: {}, template: '{{ parts.safety }} {{ persona }}' }),
  ).toStrictEqual([
    {
      part: null,
      reason:
        'the template of the compaction prompt reads {{ persona }}, which it does not accept; it accepts owner.name, owner.nameAtSentenceStart, summary.words, parts.instruction, parts.safety',
    },
  ]);
});

test('it reports a path that a part reads and the prompt does not have, once however often it appears', () => {
  expect(
    checkPromptOverride('compaction', {
      parts: { instruction: 'Ask {{ persona }}, then ask {{persona}} again.' },
      template: null,
    }),
  ).toStrictEqual([
    {
      part: 'instruction',
      reason:
        'the instruction part of the compaction prompt reads {{ persona }}, which it does not accept; it accepts owner.name, owner.nameAtSentenceStart, summary.words',
    },
  ]);
});

test('it reports a part that reads itself or a later part', () => {
  expect(
    checkPromptOverride('compaction', {
      parts: { instruction: 'Judge it. {{ parts.instruction }} {{ parts.safety }}' },
      template: null,
    }),
  ).toStrictEqual([
    {
      part: 'instruction',
      reason:
        'the instruction part of the compaction prompt reads {{ parts.instruction }}, which it does not accept; it accepts owner.name, owner.nameAtSentenceStart, summary.words',
    },
    {
      part: 'instruction',
      reason:
        'the instruction part of the compaction prompt reads {{ parts.safety }}, which it does not accept; it accepts owner.name, owner.nameAtSentenceStart, summary.words',
    },
  ]);
});
