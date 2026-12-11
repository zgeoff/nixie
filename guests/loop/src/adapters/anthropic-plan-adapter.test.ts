import { expect, test } from 'bun:test';
import { brokerPlaceholder } from '@heynixie/wire/guest';
import type { LoopHostFrame } from '@heynixie/wire/loop';
import { z } from 'zod';
import { buildMessagesStream } from '../test-utils/build-messages-stream';
import { buildMockRequestFrame } from '../test-utils/build-mock-request-frame';
import { parseRequestBody } from '../test-utils/parse-request-body';
import { serveScriptedModelAPI } from '../test-utils/serve-scripted-model-api';
import { anthropicPlanAdapter } from './anthropic-plan-adapter';

type RequestFrame = Extract<LoopHostFrame, { type: 'request' }>;

function setupTest() {
  const abort = new AbortController();

  return {
    requestAnswer: (frame: RequestFrame) =>
      anthropicPlanAdapter.request(frame.input, frame.profile, abort.signal, frame.output),
  };
}

test('it sends the plan stand-in as a bearer token to the base URL, with no API key', async () => {
  const ctx = setupTest();

  const api = serveScriptedModelAPI([
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Kale.' }], stopReason: 'end_turn' }),
  ]);

  await ctx.requestAnswer(
    buildMockRequestFrame({ profile: { credential: { kind: 'claude_plan' } } }),
  );

  const [request] = api.requests;
  const body = parseRequestBody(request?.body);

  expect({
    url: request?.url,
    apiKey: request?.headers['x-api-key'],
    authorization: request?.headers['authorization'],
    hasFallbacks: Object.hasOwn(body, 'fallbacks'),
  }).toStrictEqual({
    url: 'https://loop-model.test/v1/messages?beta=true',
    apiKey: undefined,
    authorization: `Bearer sk-ant-oat-${brokerPlaceholder}`,
    hasFallbacks: false,
  });
});

test('it answers a call by the name of the tool the input gave, whatever its case', async () => {
  const ctx = setupTest();

  serveScriptedModelAPI([
    buildMessagesStream({
      blocks: [{ type: 'tool_use', id: 'toolu_1', name: 'Read', input: { bed: 3 } }],
      stopReason: 'tool_use',
    }),
  ]);

  const answer = await ctx.requestAnswer(
    buildMockRequestFrame({
      profile: { credential: { kind: 'claude_plan' } },
      input: {
        tools: [{ name: 'read', description: 'Reads a bed log.', inputSchema: { type: 'object' } }],
      },
    }),
  );

  expect(answer).toMatchObject({
    message: { content: [{ type: 'call', id: 'toolu_1', name: 'read', input: { bed: 3 } }] },
    stop: 'calls',
  });
});

// The package marks a plan request with a first system block of its own, and sends the input's
// system prompt as the second.
test('it sends the system prompt after the package block that a plan request starts with', async () => {
  const ctx = setupTest();

  const api = serveScriptedModelAPI([
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Kale.' }], stopReason: 'end_turn' }),
  ]);

  await ctx.requestAnswer(
    buildMockRequestFrame({ profile: { credential: { kind: 'claude_plan' } } }),
  );

  const body = parseRequestBody(api.requests[0]?.body);
  const system = z.array(z.object({ text: z.string() })).parse(body['system']);

  expect(system.map((block) => block.text)).toStrictEqual([
    expect.any(String),
    'You tend the garden log.',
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
      profile: { credential: { kind: 'claude_plan' } },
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
  const toolsSchema = z.array(z.object({ name: z.string() })).optional();
  const tools = toolsSchema.parse(body['tools']);

  expect({
    outputConfig: body['output_config'],
    toolNames: tools?.map((tool) => tool.name) ?? [],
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
    toolNames: [],
  });
});

test('it sends a stored answer back with its reasoning, its calls and their results', async () => {
  const ctx = setupTest();

  const api = serveScriptedModelAPI([
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Done.' }], stopReason: 'end_turn' }),
  ]);

  await ctx.requestAnswer(
    buildMockRequestFrame({
      profile: { credential: { kind: 'claude_plan' } },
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
      profile: { credential: { kind: 'claude_plan' } },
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
