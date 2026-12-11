import { expect, test } from 'bun:test';
import type { LoopHostFrame } from './loop-host-frame';
import { loopHostFrameSchema } from './loop-host-frame';

test('it reads back a request frame with each kind of block and message', () => {
  const frame: LoopHostFrame = {
    type: 'request',
    request: 4810,
    profile: {
      harness: 'loop',
      api: 'anthropic-messages',
      model: 'claude-test-1',
      baseURL: 'http://broker.test/anthropic',
      effort: 'high',
      cacheLifetime: 'short',
      credential: { kind: 'chatgpt_plan', accountID: 'acct-1', planType: 'plus' },
    },
    input: {
      cacheKey: '00000000-0000-4000-8000-000000000001',
      system: 'You keep the garden log.',
      tools: [
        {
          name: 'beds.read',
          description: 'Reads one garden bed.',
          inputSchema: { type: 'object', properties: { bed: { type: 'string' } } },
        },
      ],
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: 'How is bed 3?' },
            { type: 'image', mediaType: 'image/png', data: 'iVBORw0KGgo=' },
          ],
        },
        {
          role: 'assistant',
          content: [{ type: 'call', id: 'call-7', name: 'beds.read', input: { bed: '3' } }],
          source: { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-test-1' },
        },
        {
          role: 'result',
          call: 0,
          isError: false,
          content: [{ type: 'text', text: 'Bed 3 holds kale.' }],
        },
      ],
    },
    output: { type: 'object' },
  };

  const sent = JSON.stringify(frame);
  const result = loopHostFrameSchema.safeParse(JSON.parse(sent));

  expect(result.data).toStrictEqual(frame);
});

test('it reads back a deferred tool and a result that loads it, in the order of its loads', () => {
  const frame: LoopHostFrame = {
    type: 'request',
    request: 4811,
    profile: {
      harness: 'loop',
      api: 'openai-responses',
      model: 'gpt-test-1',
      baseURL: 'http://broker.test/openai',
      effort: 'high',
      cacheLifetime: 'short',
      credential: { kind: 'api_key' },
    },
    input: {
      cacheKey: '00000000-0000-4000-8000-000000000002',
      system: 'You keep the garden log.',
      tools: [
        {
          name: 'mcp__nixie__beds_water',
          description: 'Waters one garden bed.',
          inputSchema: { type: 'object' },
          isDeferred: true,
        },
        {
          name: 'mcp__nixie__beds_read',
          description: 'Reads one garden bed.',
          inputSchema: { type: 'object' },
        },
      ],
      messages: [
        { role: 'user', content: [{ type: 'text', text: 'Water bed 3.' }] },
        {
          role: 'assistant',
          content: [{ type: 'call', id: 'call-8', name: 'mcp__nixie__beds_read', input: {} }],
          source: { provider: 'openai', api: 'openai-responses', model: 'gpt-test-1' },
        },
        {
          role: 'result',
          call: 0,
          isError: false,
          content: [{ type: 'text', text: 'mcp__nixie__beds_water, mcp__nixie__beds_dig' }],
          loads: ['mcp__nixie__beds_water', 'mcp__nixie__beds_dig'],
        },
      ],
    },
  };

  const sent = JSON.stringify(frame);
  const result = loopHostFrameSchema.safeParse(JSON.parse(sent));

  expect(result.data).toStrictEqual(frame);
});

test('it refuses a frame of an unknown type', () => {
  const result = loopHostFrameSchema.safeParse({ type: 'pause', request: 4810 });

  expect(result.error?.issues).toPartiallyContain({ path: ['type'] });
});

test('it refuses an image block whose data is not base64', () => {
  const result = loopHostFrameSchema.safeParse({
    type: 'request',
    request: 4810,
    profile: {
      harness: 'loop',
      api: 'anthropic-messages',
      model: 'claude-test-1',
      baseURL: 'http://broker.test/anthropic',
      effort: 'high',
      cacheLifetime: 'short',
      credential: { kind: 'api_key' },
    },
    input: {
      cacheKey: '00000000-0000-4000-8000-000000000001',
      system: 'You keep the garden log.',
      tools: [],
      messages: [
        {
          role: 'user',
          content: [{ type: 'image', mediaType: 'image/png', data: 'not base64!' }],
        },
      ],
    },
  });

  expect(result.error?.issues).toPartiallyContain({
    path: ['input', 'messages', 0, 'content', 0, 'data'],
  });
});
