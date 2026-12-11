import { expect, test } from 'bun:test';
import { loopHostFrameSchema } from '@heynixie/wire/loop';
import { buildMockRequestFrame } from './build-mock-request-frame';

test('it builds a request frame that the host frame schema accepts', () => {
  const frame = buildMockRequestFrame();

  expect(loopHostFrameSchema.parse(frame)).toStrictEqual(frame);
});

test('it builds a request frame with a deferred tool and a result that loads it, which the host frame schema accepts', () => {
  const frame = buildMockRequestFrame({
    input: {
      tools: [
        {
          name: 'mcp__nixie__beds_water',
          description: 'Waters one bed.',
          inputSchema: { type: 'object' },
          isDeferred: true,
        },
      ],
      messages: [
        { role: 'user', content: [{ type: 'text', text: 'Water bed 3.' }] },
        {
          role: 'assistant',
          content: [{ type: 'call', id: 'toolu_01', name: 'mcp__nixie__tool_search', input: {} }],
          source: { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-test-1' },
        },
        {
          role: 'result',
          call: 0,
          isError: false,
          content: [{ type: 'text', text: 'mcp__nixie__beds_water' }],
          loads: ['mcp__nixie__beds_water'],
        },
      ],
    },
  });

  expect(loopHostFrameSchema.parse(frame)).toStrictEqual(frame);
});

test('it applies the request, the profile fields, the input fields and the output it is given', () => {
  const frame = buildMockRequestFrame({
    request: 12,
    profile: { api: 'openai-responses', model: 'gpt-test-1' },
    input: { system: 'You check the log.' },
    output: { type: 'object' },
  });

  expect(frame).toStrictEqual(
    expect.objectContaining({
      request: 12,
      profile: expect.objectContaining({ api: 'openai-responses', model: 'gpt-test-1' }),
      input: expect.objectContaining({ system: 'You check the log.' }),
      output: { type: 'object' },
    }),
  );
});
