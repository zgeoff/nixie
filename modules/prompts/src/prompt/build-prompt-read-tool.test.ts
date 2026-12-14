import { expect, test } from 'bun:test';
import { buildMockToolCall, buildMockToolContext } from '@heynixie/tools/test-utils';
import invariant from 'tiny-invariant';
import { buildPromptReadTool } from './build-prompt-read-tool';
import { compactionPrompt } from './compaction-prompt';

test('it refuses a persona read before the first definitions seed', async () => {
  const tool = buildPromptReadTool({ readInForce: () => null });

  const outcome = await tool.run(
    buildMockToolCall({ tool: 'prompt.read', input: { id: 'persona' } }),
    buildMockToolContext(),
  );

  expect(outcome).toStrictEqual({ status: 'error', message: 'no definitions are in force yet' });
});

test("it returns each part's built-in text and paths, and the default template, with no definitions in force", async () => {
  const instruction = compactionPrompt.parts['instruction'];
  const safety = compactionPrompt.parts['safety'];

  invariant(instruction && safety);

  const tool = buildPromptReadTool({ readInForce: () => null });

  const outcome = await tool.run(
    buildMockToolCall({ tool: 'prompt.read', input: { id: 'compaction' } }),
    buildMockToolContext(),
  );

  expect(outcome).toStrictEqual({
    status: 'ok',
    result: {
      id: 'compaction',
      pending: null,
      version: expect.stringMatching(/^[0-9a-f]{64}$/u),
      parts: [
        {
          name: 'instruction',
          text: instruction.text,
          paths: ['owner.name', 'owner.nameAtSentenceStart', 'summary.words'],
          override: null,
        },
        {
          name: 'safety',
          text: safety.text,
          paths: ['owner.name', 'owner.nameAtSentenceStart', 'summary.words', 'parts.instruction'],
          override: null,
        },
      ],
      template: {
        text: '{{ parts.instruction }}\n{{ parts.safety }}',
        paths: [
          'owner.name',
          'owner.nameAtSentenceStart',
          'summary.words',
          'parts.instruction',
          'parts.safety',
        ],
        override: null,
      },
    },
  });
});

test('it returns the part and the template that the definitions in force override', async () => {
  const instruction = compactionPrompt.parts['instruction'];
  const safety = compactionPrompt.parts['safety'];

  invariant(instruction && safety);

  const tool = buildPromptReadTool({
    readInForce: () => ({
      personaVersion: 'persona-a',
      persona: 'You care for a garden.',
      prompts: {
        compaction: {
          parts: { safety: 'Answer with the summary alone.' },
          template: '{{ parts.safety }}\n{{ parts.instruction }}',
        },
      },
    }),
  });

  const outcome = await tool.run(
    buildMockToolCall({ tool: 'prompt.read', input: { id: 'compaction' } }),
    buildMockToolContext(),
  );

  expect(outcome).toStrictEqual({
    status: 'ok',
    result: {
      id: 'compaction',
      pending: null,
      version: expect.stringMatching(/^[0-9a-f]{64}$/u),
      parts: [
        {
          name: 'instruction',
          text: instruction.text,
          paths: ['owner.name', 'owner.nameAtSentenceStart', 'summary.words'],
          override: null,
        },
        {
          name: 'safety',
          text: safety.text,
          paths: ['owner.name', 'owner.nameAtSentenceStart', 'summary.words', 'parts.instruction'],
          override: 'Answer with the summary alone.',
        },
      ],
      template: {
        text: '{{ parts.instruction }}\n{{ parts.safety }}',
        paths: [
          'owner.name',
          'owner.nameAtSentenceStart',
          'summary.words',
          'parts.instruction',
          'parts.safety',
        ],
        override: '{{ parts.safety }}\n{{ parts.instruction }}',
      },
    },
  });
});

test('it returns no override for a prompt that the definitions in force leave alone', async () => {
  const instruction = compactionPrompt.parts['instruction'];
  const safety = compactionPrompt.parts['safety'];

  invariant(instruction && safety);

  const tool = buildPromptReadTool({
    readInForce: () => ({
      personaVersion: 'persona-a',
      persona: 'You care for a garden.',
      prompts: { task: { parts: { safety: 'Quote every fact.' }, template: null } },
    }),
  });

  const outcome = await tool.run(
    buildMockToolCall({ tool: 'prompt.read', input: { id: 'compaction' } }),
    buildMockToolContext(),
  );

  expect(outcome).toStrictEqual({
    status: 'ok',
    result: {
      id: 'compaction',
      pending: null,
      version: expect.stringMatching(/^[0-9a-f]{64}$/u),
      parts: [
        {
          name: 'instruction',
          text: instruction.text,
          paths: ['owner.name', 'owner.nameAtSentenceStart', 'summary.words'],
          override: null,
        },
        {
          name: 'safety',
          text: safety.text,
          paths: ['owner.name', 'owner.nameAtSentenceStart', 'summary.words', 'parts.instruction'],
          override: null,
        },
      ],
      template: {
        text: '{{ parts.instruction }}\n{{ parts.safety }}',
        paths: [
          'owner.name',
          'owner.nameAtSentenceStart',
          'summary.words',
          'parts.instruction',
          'parts.safety',
        ],
        override: null,
      },
    },
  });
});

test('it shows a merged persona separately until promotion', async () => {
  const tool = buildPromptReadTool({
    readInForce: () => ({ persona: 'Keep dates.', personaVersion: 'a', prompts: {} }),
    readSource: () =>
      Promise.resolve({
        approvalID: null,
        hash: 'b',
        persona: 'Keep dates and links.',
        override: undefined,
        pullRequest: null,
      }),
  });

  const outcome = await tool.run(
    buildMockToolCall({ tool: 'prompt.read', input: { id: 'persona' } }),
    buildMockToolContext(),
  );

  expect(outcome).toStrictEqual({
    status: 'ok',
    result: {
      id: 'persona',
      text: 'Keep dates.',
      version: 'a',
      pending: {
        status: 'awaiting_promotion',
        pullRequest: null,
        text: 'Keep dates and links.',
        version: expect.any(String),
      },
    },
  });
});

test('it still reads live text when the definitions repository is unavailable', async () => {
  const tool = buildPromptReadTool({
    readInForce: () => ({ persona: 'Keep dates.', personaVersion: 'a', prompts: {} }),
    readSource: () => Promise.reject(new Error('offline')),
  });

  const outcome = await tool.run(
    buildMockToolCall({ tool: 'prompt.read', input: { id: 'persona' } }),
    buildMockToolContext(),
  );

  expect(outcome).toStrictEqual({
    status: 'ok',
    result: {
      id: 'persona',
      text: 'Keep dates.',
      version: 'a',
      pending: { status: 'unavailable' },
    },
  });
});
