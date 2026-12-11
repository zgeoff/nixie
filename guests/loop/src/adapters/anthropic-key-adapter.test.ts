import { expect, test } from 'bun:test';
import { brokerPlaceholder } from '@heynixie/wire/guest';
import type { LoopHostFrame } from '@heynixie/wire/loop';
import { z } from 'zod';
import { buildMessagesStream } from '../test-utils/build-messages-stream';
import { buildMockRequestFrame } from '../test-utils/build-mock-request-frame';
import { parseRequestBody } from '../test-utils/parse-request-body';
import { serveScriptedModelAPI } from '../test-utils/serve-scripted-model-api';
import { anthropicKeyAdapter } from './anthropic-key-adapter';

type RequestFrame = Extract<LoopHostFrame, { type: 'request' }>;

function setupTest() {
  const abort = new AbortController();

  return {
    requestAnswer: (frame: RequestFrame) =>
      anthropicKeyAdapter.request(frame.input, frame.profile, abort.signal, frame.output),
  };
}

test('it sends the plain stand-in as the API key to the base URL, with no fallbacks', async () => {
  const ctx = setupTest();

  const api = serveScriptedModelAPI([
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Kale.' }], stopReason: 'end_turn' }),
  ]);

  await ctx.requestAnswer(buildMockRequestFrame());

  const [request] = api.requests;
  const body = parseRequestBody(request?.body);

  expect({
    url: request?.url,
    apiKey: request?.headers['x-api-key'],
    authorization: request?.headers['authorization'],
    hasFallbacks: Object.hasOwn(body, 'fallbacks'),
  }).toStrictEqual({
    url: 'https://loop-model.test/v1/messages?beta=true',
    apiKey: brokerPlaceholder,
    authorization: undefined,
    hasFallbacks: false,
  });
});

test('it sends the same bytes for the same input twice', async () => {
  const ctx = setupTest();

  const api = serveScriptedModelAPI([
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Kale.' }], stopReason: 'end_turn' }),
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Kale.' }], stopReason: 'end_turn' }),
  ]);

  const frame = buildMockRequestFrame({
    input: {
      tools: [
        {
          name: 'beds_list',
          description: 'Lists the beds in a row.',
          inputSchema: { type: 'object', properties: { row: { type: 'integer' } } },
        },
      ],
    },
  });

  await ctx.requestAnswer(frame);
  await ctx.requestAnswer(frame);

  expect(api.requests[0]?.body).toBe(api.requests[1]?.body ?? '');
});

// The package adds a deferred placeholder tool of its own whenever the input has tools, so that a
// tool added later keeps the cache. It never loads, and the model never reads it.
test('it sends every tool of the input as loaded, before the package placeholder', async () => {
  const ctx = setupTest();

  const api = serveScriptedModelAPI([
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Kale.' }], stopReason: 'end_turn' }),
  ]);

  await ctx.requestAnswer(
    buildMockRequestFrame({
      input: {
        tools: [
          {
            name: 'beds_list',
            description: 'Lists the beds in a row.',
            inputSchema: { type: 'object', properties: { row: { type: 'integer' } } },
          },
          {
            name: 'beds_water',
            description: 'Waters a bed.',
            inputSchema: { type: 'object', properties: { bed: { type: 'integer' } } },
          },
        ],
      },
    }),
  );

  const body = parseRequestBody(api.requests[0]?.body);
  const toolSchema = z.object({ name: z.string(), defer_loading: z.boolean().optional() });
  const tools = z.array(toolSchema).parse(body['tools']);

  expect(tools.map((tool) => [tool.name, tool.defer_loading === true])).toStrictEqual([
    ['beds_list', false],
    ['beds_water', false],
    ['__pi_deferred_placeholder__', true],
  ]);
});

test('it asks for an answer that fits the output schema, and sends no tools', async () => {
  const ctx = setupTest();

  const api = serveScriptedModelAPI([
    buildMessagesStream({
      blocks: [{ type: 'text', text: '{"ok":true}' }],
      stopReason: 'end_turn',
    }),
  ]);

  await ctx.requestAnswer(
    buildMockRequestFrame({
      input: {
        tools: [
          { name: 'beds_list', description: 'Lists the beds.', inputSchema: { type: 'object' } },
        ],
      },
      output: {
        type: 'object',
        properties: { ok: { type: 'boolean' } },
        required: ['ok'],
        additionalProperties: false,
      },
    }),
  );

  const body = parseRequestBody(api.requests[0]?.body);

  expect({
    outputConfig: body['output_config'],
    hasTools: Object.hasOwn(body, 'tools'),
  }).toStrictEqual({
    outputConfig: expect.objectContaining({
      format: {
        type: 'json_schema',
        schema: {
          type: 'object',
          properties: { ok: { type: 'boolean' } },
          required: ['ok'],
          additionalProperties: false,
        },
      },
    }),
    hasTools: false,
  });
});

test('it sends a stored answer back with its reasoning, its calls and their results', async () => {
  const ctx = setupTest();

  const api = serveScriptedModelAPI([
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Done.' }], stopReason: 'end_turn' }),
  ]);

  await ctx.requestAnswer(
    buildMockRequestFrame({
      input: {
        tools: [
          { name: 'beds_water', description: 'Waters a bed.', inputSchema: { type: 'object' } },
        ],
        messages: [
          { role: 'user', content: [{ type: 'text', text: 'Water bed 3.' }] },
          {
            role: 'assistant',
            content: [
              { type: 'reasoning', text: 'Bed 3 needs water.', signature: 'sig-water' },
              { type: 'call', id: 'toolu_9', name: 'beds_water', input: { bed: 3 } },
            ],
            source: {
              provider: 'anthropic',
              api: 'anthropic-messages',
              model: 'claude-sonnet-5-5',
            },
          },
          {
            role: 'result',
            call: 0,
            isError: false,
            content: [{ type: 'text', text: 'Bed 3 is watered.' }],
          },
        ],
      },
    }),
  );

  const body: unknown = JSON.parse(api.requests[0]?.body ?? '');

  expect(body).toMatchObject({
    messages: [
      { role: 'user' },
      {
        role: 'assistant',
        content: [
          { type: 'thinking', thinking: 'Bed 3 needs water.', signature: 'sig-water' },
          { type: 'tool_use', id: 'toolu_9', name: 'beds_water', input: { bed: 3 } },
        ],
      },
      {
        role: 'user',
        content: [expect.objectContaining({ type: 'tool_result', tool_use_id: 'toolu_9' })],
      },
      { role: 'system', content: [], output_config: { effort: 'high' } },
    ],
  });
});

test('it sends an image block as base64 with its media type', async () => {
  const ctx = setupTest();

  const api = serveScriptedModelAPI([
    buildMessagesStream({ blocks: [{ type: 'text', text: 'A leek.' }], stopReason: 'end_turn' }),
  ]);

  await ctx.requestAnswer(
    buildMockRequestFrame({
      input: {
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: 'What is this?' },
              { type: 'image', mediaType: 'image/png', data: 'iVBORw0KGgo=' },
            ],
          },
        ],
      },
    }),
  );

  const body: unknown = JSON.parse(api.requests[0]?.body ?? '');

  expect(body).toMatchObject({
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: 'What is this?' },
          {
            type: 'image',
            source: { type: 'base64', media_type: 'image/png', data: 'iVBORw0KGgo=' },
          },
        ],
      },
      { role: 'system', content: [], output_config: { effort: 'high' } },
    ],
  });
});

// The package sets the effort in a system message after the input, under the beta for effort
// inside a conversation, and keeps the effort at the front fixed at low, so the cached prefix holds.
test('it sends the profile effort in a system message after the input', async () => {
  const ctx = setupTest();

  const api = serveScriptedModelAPI([
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Kale.' }], stopReason: 'end_turn' }),
  ]);

  await ctx.requestAnswer(buildMockRequestFrame({ profile: { effort: 'medium' } }));

  const body = parseRequestBody(api.requests[0]?.body);
  const messages = z.array(z.unknown()).parse(body['messages']);

  expect({ front: body['output_config'], last: messages.at(-1) }).toStrictEqual({
    front: { effort: 'low' },
    last: { role: 'system', content: [], output_config: { effort: 'medium' } },
  });
});
