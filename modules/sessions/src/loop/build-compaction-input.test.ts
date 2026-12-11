import { expect, test } from 'bun:test';
import type { ModelInput } from '@heynixie/wire/loop';
import { buildCompactionInput } from './build-compaction-input';

test('it sends the transcript as text in fenced blocks, then the instruction, with the system prompt and no tools', () => {
  const input: ModelInput = {
    cacheKey: '00000000-0000-4000-8000-000000000001',
    system: 'You keep the garden log.',
    tools: [{ name: 'beds.read', description: 'Reads one bed.', inputSchema: { type: 'object' } }],
    messages: [
      {
        role: 'user',
        content: [{ type: 'text', text: '<message>What grows in bed 3?</message>' }],
      },
      {
        role: 'assistant',
        content: [
          { type: 'reasoning', text: 'Read the bed first.' },
          { type: 'text', text: 'Let me look.' },
          { type: 'call', id: 'call-1', name: 'beds.read', input: { bed: 3 } },
        ],
        source: { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-test-1' },
      },
      { role: 'result', call: 0, isError: false, content: [{ type: 'text', text: 'kale' }] },
    ],
  };

  const fences = ['f1', 'f2', 'f3'];

  const built = buildCompactionInput(input, {
    trigger: 'threshold',
    instruction: 'Sum up the conversation.',
    mint: () => fences.shift() ?? 'none',
  });

  expect(built).toStrictEqual({
    cacheKey: '00000000-0000-4000-8000-000000000001',
    system: 'You keep the garden log.',
    tools: [],
    messages: [
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text: [
              '<transcript-message role="user" fence="f1">',
              '<message>What grows in bed 3?</message>',
              '</transcript-message fence="f1">',
              '',
              '<transcript-message role="assistant" fence="f2">',
              'Let me look.',
              'Called beds.read with {"bed":3}',
              '</transcript-message fence="f2">',
              '',
              '<transcript-message role="result" fence="f3">',
              'kale',
              '</transcript-message fence="f3">',
            ].join('\n'),
          },
          { type: 'text', text: 'Sum up the conversation.' },
        ],
      },
    ],
  });
});

test('it cuts each result of the newest assistant message to 2,000 characters for an overflow, and keeps an older result whole', () => {
  const input: ModelInput = {
    cacheKey: '00000000-0000-4000-8000-000000000001',
    system: 'You keep the garden log.',
    tools: [],
    messages: [
      {
        role: 'assistant',
        content: [{ type: 'call', id: 'call-1', name: 'beds.read', input: { bed: 1 } }],
        source: { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-test-1' },
      },
      {
        role: 'result',
        call: 0,
        isError: false,
        content: [{ type: 'text', text: 'a'.repeat(2500) }],
      },
      {
        role: 'assistant',
        content: [{ type: 'call', id: 'call-2', name: 'beds.read', input: { bed: 2 } }],
        source: { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-test-1' },
      },
      {
        role: 'result',
        call: 0,
        isError: false,
        content: [{ type: 'text', text: 'b'.repeat(2500) }],
      },
    ],
  };

  const built = buildCompactionInput(input, {
    trigger: 'overflow',
    instruction: 'Sum up the conversation.',
    mint: () => 'f',
  });

  const [message] = built.messages;

  expect(message?.content.at(0)).toStrictEqual({
    type: 'text',
    text: [
      '<transcript-message role="assistant" fence="f">',
      'Called beds.read with {"bed":1}',
      '</transcript-message fence="f">',
      '',
      '<transcript-message role="result" fence="f">',
      'a'.repeat(2500),
      '</transcript-message fence="f">',
      '',
      '<transcript-message role="assistant" fence="f">',
      'Called beds.read with {"bed":2}',
      '</transcript-message fence="f">',
      '',
      '<transcript-message role="result" fence="f">',
      `${'b'.repeat(2000)}\n[The rest of this result is cut.]`,
      '</transcript-message fence="f">',
    ].join('\n'),
  });
});

test('it keeps every result whole at the threshold', () => {
  const input: ModelInput = {
    cacheKey: '00000000-0000-4000-8000-000000000001',
    system: 'You keep the garden log.',
    tools: [],
    messages: [
      {
        role: 'assistant',
        content: [{ type: 'call', id: 'call-1', name: 'beds.read', input: { bed: 1 } }],
        source: { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-test-1' },
      },
      {
        role: 'result',
        call: 0,
        isError: false,
        content: [{ type: 'text', text: 'c'.repeat(2500) }],
      },
    ],
  };

  const built = buildCompactionInput(input, {
    trigger: 'threshold',
    instruction: 'Sum up the conversation.',
    mint: () => 'f',
  });

  expect(built.messages.at(0)?.content.at(0)).toStrictEqual({
    type: 'text',
    text: [
      '<transcript-message role="assistant" fence="f">',
      'Called beds.read with {"bed":1}',
      '</transcript-message fence="f">',
      '',
      '<transcript-message role="result" fence="f">',
      'c'.repeat(2500),
      '</transcript-message fence="f">',
    ].join('\n'),
  });
});

test('it writes a line of text in place of each image of a message or a result', () => {
  const input: ModelInput = {
    cacheKey: '00000000-0000-4000-8000-000000000001',
    system: 'You keep the garden log.',
    tools: [],
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: 'The plan for bed 3.' },
          { type: 'image', mediaType: 'image/png', sha256: 'a'.repeat(64), bytes: 2048 },
        ],
      },
      {
        role: 'assistant',
        content: [{ type: 'call', id: 'call-1', name: 'beds.photo', input: { bed: 3 } }],
        source: { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-test-1' },
      },
      {
        role: 'result',
        call: 0,
        isError: false,
        content: [
          { type: 'text', text: 'One photo.' },
          { type: 'image', mediaType: 'image/jpeg', sha256: 'b'.repeat(64), bytes: 4096 },
        ],
      },
    ],
  };

  const built = buildCompactionInput(input, {
    trigger: 'threshold',
    instruction: 'Sum up the conversation.',
    mint: () => 'f',
  });

  expect(built.messages.at(0)?.content.at(0)).toStrictEqual({
    type: 'text',
    text: [
      '<transcript-message role="user" fence="f">',
      'The plan for bed 3.',
      '[An image was here. The summary input holds no image.]',
      '</transcript-message fence="f">',
      '',
      '<transcript-message role="assistant" fence="f">',
      'Called beds.photo with {"bed":3}',
      '</transcript-message fence="f">',
      '',
      '<transcript-message role="result" fence="f">',
      'One photo.',
      '[An image was here. The summary input holds no image.]',
      '</transcript-message fence="f">',
    ].join('\n'),
  });
});
