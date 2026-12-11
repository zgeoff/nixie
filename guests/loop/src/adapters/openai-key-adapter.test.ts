import { expect, test } from 'bun:test';
import { brokerPlaceholder } from '@heynixie/wire/guest';
import type { LoopHostFrame } from '@heynixie/wire/loop';
import { buildMockRequestFrame } from '../test-utils/build-mock-request-frame';
import { buildResponsesStream } from '../test-utils/build-responses-stream';
import { serveScriptedModelAPI } from '../test-utils/serve-scripted-model-api';
import { openaiKeyAdapter } from './openai-key-adapter';

type RequestFrame = Extract<LoopHostFrame, { type: 'request' }>;

function setupTest() {
  const abort = new AbortController();

  return {
    requestAnswer: (frame: RequestFrame) =>
      openaiKeyAdapter.request(frame.input, frame.profile, abort.signal, frame.output),
  };
}

test('it sends the stand-in as a bearer token, with store false and no service tier', async () => {
  const ctx = setupTest();

  const api = serveScriptedModelAPI([
    buildResponsesStream({
      items: [{ type: 'message', id: 'msg_1', text: 'Kale.' }],
      status: 'completed',
    }),
  ]);

  await ctx.requestAnswer(
    buildMockRequestFrame({ profile: { api: 'openai-responses', model: 'gpt-6.2-sol' } }),
  );

  const [request] = api.requests;
  const body: Record<string, unknown> = JSON.parse(request?.body ?? '');

  expect({
    url: request?.url,
    authorization: request?.headers['authorization'],
    store: body['store'],
    cacheKey: body['prompt_cache_key'],
    hasServiceTier: Object.hasOwn(body, 'service_tier'),
  }).toStrictEqual({
    url: 'https://loop-model.test/responses',
    authorization: `Bearer ${brokerPlaceholder}`,
    store: false,
    cacheKey: 'opening-41',
    hasServiceTier: false,
  });
});

test('it sends the same bytes for the same input twice', async () => {
  const ctx = setupTest();

  const api = serveScriptedModelAPI([
    buildResponsesStream({
      items: [{ type: 'message', id: 'msg_1', text: 'Kale.' }],
      status: 'completed',
    }),
    buildResponsesStream({
      items: [{ type: 'message', id: 'msg_1', text: 'Kale.' }],
      status: 'completed',
    }),
  ]);

  const frame = buildMockRequestFrame({
    profile: { api: 'openai-responses', model: 'gpt-6.2-sol' },
    input: {
      tools: [
        { name: 'beds_list', description: 'Lists the beds.', inputSchema: { type: 'object' } },
      ],
    },
  });

  await ctx.requestAnswer(frame);
  await ctx.requestAnswer(frame);

  expect(api.requests[0]?.body).toBe(api.requests[1]?.body ?? '');
});

test('it asks for an answer that fits the output schema, and sends no tools', async () => {
  const ctx = setupTest();

  const api = serveScriptedModelAPI([
    buildResponsesStream({
      items: [{ type: 'message', id: 'msg_1', text: '{"ok":true}' }],
      status: 'completed',
    }),
  ]);

  await ctx.requestAnswer(
    buildMockRequestFrame({
      profile: { api: 'openai-responses', model: 'gpt-6.2-sol' },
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

  const body: Record<string, unknown> = JSON.parse(api.requests[0]?.body ?? '');

  expect({ text: body['text'], hasTools: Object.hasOwn(body, 'tools') }).toStrictEqual({
    text: expect.objectContaining({
      format: {
        type: 'json_schema',
        name: 'output',
        schema: {
          type: 'object',
          properties: { ok: { type: 'boolean' } },
          required: ['ok'],
          additionalProperties: false,
        },
        strict: true,
      },
    }),
    hasTools: false,
  });
});

test('it sends a stored answer back with its reasoning item and its call', async () => {
  const ctx = setupTest();

  const api = serveScriptedModelAPI([
    buildResponsesStream({
      items: [{ type: 'message', id: 'msg_2', text: 'Done.' }],
      status: 'completed',
    }),
  ]);

  const reasoningItem = JSON.stringify({
    type: 'reasoning',
    id: 'rs_1',
    summary: [{ type: 'summary_text', text: 'Bed 3 needs water.' }],
    encrypted_content: 'enc-water',
  });

  await ctx.requestAnswer(
    buildMockRequestFrame({
      profile: { api: 'openai-responses', model: 'gpt-6.2-sol' },
      input: {
        tools: [
          { name: 'beds_water', description: 'Waters a bed.', inputSchema: { type: 'object' } },
        ],
        messages: [
          { role: 'user', content: [{ type: 'text', text: 'Water bed 3.' }] },
          {
            role: 'assistant',
            content: [
              { type: 'reasoning', text: 'Bed 3 needs water.', signature: reasoningItem },
              { type: 'call', id: 'call_1|fc_1', name: 'beds_water', input: { bed: 3 } },
            ],
            source: { provider: 'openai', api: 'openai-responses', model: 'gpt-6.2-sol' },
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

  const body: Record<string, unknown> = JSON.parse(api.requests[0]?.body ?? '');

  expect(body['input']).toStrictEqual(
    expect.arrayContaining([
      expect.objectContaining({ type: 'reasoning', id: 'rs_1', encrypted_content: 'enc-water' }),
      expect.objectContaining({ type: 'function_call', call_id: 'call_1', name: 'beds_water' }),
      expect.objectContaining({ type: 'function_call_output', call_id: 'call_1' }),
    ]),
  );
});

test('it sends an image block as a data URL', async () => {
  const ctx = setupTest();

  const api = serveScriptedModelAPI([
    buildResponsesStream({
      items: [{ type: 'message', id: 'msg_1', text: 'A leek.' }],
      status: 'completed',
    }),
  ]);

  await ctx.requestAnswer(
    buildMockRequestFrame({
      profile: { api: 'openai-responses', model: 'gpt-6.2-sol' },
      input: {
        messages: [
          {
            role: 'user',
            content: [{ type: 'image', mediaType: 'image/png', data: 'iVBORw0KGgo=' }],
          },
        ],
      },
    }),
  );

  expect(api.requests[0]?.body).toContain('data:image/png;base64,iVBORw0KGgo=');
});
