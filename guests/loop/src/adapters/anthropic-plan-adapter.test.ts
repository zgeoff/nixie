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

// The package refuses a model that its catalogue doesn't list before it sends a request.
test('it asks for Claude Opus 5.6 at the effort of the profile', async () => {
  const ctx = setupTest();

  const api = serveScriptedModelAPI([
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Kale.' }], stopReason: 'end_turn' }),
  ]);

  const answer = await ctx.requestAnswer(
    buildMockRequestFrame({
      profile: {
        credential: { kind: 'claude_plan' },
        model: 'claude-opus-5-6',
        effort: 'medium',
      },
    }),
  );

  expect(answer).toMatchObject({ message: { content: [{ type: 'text', text: 'Kale.' }] } });

  expect(parseRequestBody(api.requests[0]?.body)).toMatchObject({
    model: 'claude-opus-5-6',
    thinking: { type: 'adaptive' },
    messages: [
      { role: 'user' },
      { role: 'system', content: [], output_config: { effort: 'medium' } },
    ],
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

// The package renames a tool whose name matches one of its own, such as read, on a plan login.
test('it sends defer_loading on a deferred tool under the name the package sent', async () => {
  const ctx = setupTest();

  const api = serveScriptedModelAPI([
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Kale.' }], stopReason: 'end_turn' }),
  ]);

  await ctx.requestAnswer(
    buildMockRequestFrame({
      profile: { credential: { kind: 'claude_plan' } },
      input: {
        tools: [
          {
            name: 'read',
            description: 'Reads a bed log.',
            inputSchema: { type: 'object' },
            isDeferred: true,
          },
          { name: 'tool_search', description: 'Finds a tool.', inputSchema: { type: 'object' } },
        ],
      },
    }),
  );

  const body = parseRequestBody(api.requests[0]?.body);

  const toolSchema = z.object({
    name: z.string(),
    defer_loading: z.boolean().optional(),
    cache_control: z.unknown().optional(),
  });

  const tools = z.array(toolSchema).parse(body['tools']);

  expect(tools.map((tool) => [tool.name, tool.defer_loading, tool.cache_control])).toStrictEqual([
    ['Read', true, undefined],
    ['tool_search', undefined, { type: 'ephemeral' }],
    ['__pi_deferred_placeholder__', true, undefined],
  ]);
});

test('it moves the breakpoint off a deferred last tool onto the last tool that is loaded', async () => {
  const ctx = setupTest();

  const api = serveScriptedModelAPI([
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Kale.' }], stopReason: 'end_turn' }),
  ]);

  await ctx.requestAnswer(
    buildMockRequestFrame({
      profile: { credential: { kind: 'claude_plan' } },
      input: {
        tools: [
          { name: 'tool_search', description: 'Finds a tool.', inputSchema: { type: 'object' } },
          {
            name: 'beds_water',
            description: 'Waters a bed.',
            inputSchema: { type: 'object' },
            isDeferred: true,
          },
        ],
      },
    }),
  );

  const body = parseRequestBody(api.requests[0]?.body);

  const toolSchema = z.object({
    name: z.string(),
    defer_loading: z.boolean().optional(),
    cache_control: z.unknown().optional(),
  });

  const tools = z.array(toolSchema).parse(body['tools']);

  expect(tools.map((tool) => [tool.name, tool.defer_loading, tool.cache_control])).toStrictEqual([
    ['tool_search', undefined, { type: 'ephemeral' }],
    ['beds_water', true, undefined],
    ['__pi_deferred_placeholder__', true, undefined],
  ]);
});

test.each([
  { loads: ['read'], references: ['Read'] },
  { loads: ['read', 'beds_water'], references: ['Read', 'beds_water'] },
])(
  'it sends a tool_reference block under the sent name for each tool a result loads, $loads',
  async (row) => {
    const ctx = setupTest();

    const api = serveScriptedModelAPI([
      buildMessagesStream({ blocks: [{ type: 'text', text: 'Done.' }], stopReason: 'end_turn' }),
    ]);

    await ctx.requestAnswer(
      buildMockRequestFrame({
        profile: { credential: { kind: 'claude_plan' } },
        input: {
          tools: [
            {
              name: 'read',
              description: 'Reads a bed log.',
              inputSchema: { type: 'object' },
              isDeferred: true,
            },
            {
              name: 'beds_water',
              description: 'Waters a bed.',
              inputSchema: { type: 'object' },
              isDeferred: true,
            },
            { name: 'tool_search', description: 'Finds a tool.', inputSchema: { type: 'object' } },
          ],
          messages: [
            { role: 'user', content: [{ type: 'text', text: 'Read the log of bed 3.' }] },
            {
              role: 'assistant',
              content: [
                { type: 'call', id: 'toolu_1', name: 'tool_search', input: { query: 'log' } },
                { type: 'call', id: 'toolu_2', name: 'tool_search', input: { query: 'dig' } },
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
              content: [{ type: 'text', text: row.loads.join(' ') }],
              loads: [...row.loads],
            },
            {
              role: 'result',
              call: 1,
              isError: false,
              content: [{ type: 'text', text: 'No tool matches.' }],
            },
          ],
        },
      }),
    );

    const body = parseRequestBody(api.requests[0]?.body);
    const messages = z.array(z.unknown()).parse(body['messages']);

    expect(messages[2]).toStrictEqual({
      role: 'user',
      content: [
        {
          type: 'tool_result',
          tool_use_id: 'toolu_1',
          content: row.references.map((name) => ({ type: 'tool_reference', tool_name: name })),
          is_error: false,
        },
        {
          type: 'tool_result',
          tool_use_id: 'toolu_2',
          content: 'No tool matches.',
          is_error: false,
          cache_control: { type: 'ephemeral' },
        },
      ],
    });
  },
);

test('it refuses a result that loads a tool the input lacks, and sends nothing', async () => {
  const ctx = setupTest();
  const api = serveScriptedModelAPI([]);

  const answer = await ctx.requestAnswer(
    buildMockRequestFrame({
      profile: { credential: { kind: 'claude_plan' } },
      input: {
        tools: [
          { name: 'tool_search', description: 'Finds a tool.', inputSchema: { type: 'object' } },
        ],
        messages: [
          { role: 'user', content: [{ type: 'text', text: 'Read the log of bed 3.' }] },
          {
            role: 'assistant',
            content: [
              { type: 'call', id: 'toolu_1', name: 'tool_search', input: { query: 'log' } },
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
            content: [{ type: 'text', text: 'read' }],
            loads: ['read'],
          },
        ],
      },
    }),
  );

  expect({ answer, requests: api.requests.length }).toStrictEqual({
    answer: {
      type: 'failed',
      error: 'invalid_request',
      detail: 'a result loads read, a tool the input lacks',
    },
    requests: 0,
  });
});

test('it sends the same bytes twice for an input that defers and loads a tool', async () => {
  const ctx = setupTest();

  const api = serveScriptedModelAPI([
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Done.' }], stopReason: 'end_turn' }),
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Done.' }], stopReason: 'end_turn' }),
  ]);

  const frame = buildMockRequestFrame({
    profile: { credential: { kind: 'claude_plan' } },
    input: {
      tools: [
        {
          name: 'read',
          description: 'Reads a bed log.',
          inputSchema: { type: 'object' },
          isDeferred: true,
        },
        { name: 'tool_search', description: 'Finds a tool.', inputSchema: { type: 'object' } },
      ],
      messages: [
        { role: 'user', content: [{ type: 'text', text: 'Read the log of bed 3.' }] },
        {
          role: 'assistant',
          content: [{ type: 'call', id: 'toolu_1', name: 'tool_search', input: { query: 'log' } }],
          source: { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-sonnet-5-5' },
        },
        {
          role: 'result',
          call: 0,
          isError: false,
          content: [{ type: 'text', text: 'read' }],
          loads: ['read'],
        },
      ],
    },
  });

  await ctx.requestAnswer(frame);
  await ctx.requestAnswer(frame);

  expect(api.requests[0]?.body).toBe(api.requests[1]?.body ?? '');
});

test('it sends every tool and result as the package built them when nothing is deferred', async () => {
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
          { name: 'tool_search', description: 'Finds a tool.', inputSchema: { type: 'object' } },
        ],
        messages: [
          { role: 'user', content: [{ type: 'text', text: 'Water bed 3.' }] },
          {
            role: 'assistant',
            content: [{ type: 'call', id: 'toolu_1', name: 'beds_water', input: { bed: 3 } }],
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

  expect(api.requests[0]?.body).toBe(
    JSON.stringify({
      model: 'claude-sonnet-5-5',
      messages: [
        { role: 'user', content: [{ type: 'text', text: 'Water bed 3.' }] },
        {
          role: 'assistant',
          content: [{ type: 'tool_use', id: 'toolu_1', name: 'beds_water', input: { bed: 3 } }],
        },
        {
          role: 'user',
          content: [
            {
              type: 'tool_result',
              tool_use_id: 'toolu_1',
              content: 'Bed 3 is watered.',
              is_error: false,
              cache_control: { type: 'ephemeral' },
            },
          ],
        },
        { role: 'system', content: [], output_config: { effort: 'high' } },
      ],
      max_tokens: 128_000,
      stream: true,
      system: [
        {
          type: 'text',
          text: "You are Claude Code, Anthropic's official CLI for Claude.",
          cache_control: { type: 'ephemeral' },
        },
        { type: 'text', text: 'You tend the garden log.', cache_control: { type: 'ephemeral' } },
      ],
      tools: [
        {
          name: 'beds_water',
          description: 'Waters a bed.',
          eager_input_streaming: true,
          input_schema: { type: 'object', properties: {}, required: [] },
        },
        {
          name: 'tool_search',
          description: 'Finds a tool.',
          eager_input_streaming: true,
          input_schema: { type: 'object', properties: {}, required: [] },
          cache_control: { type: 'ephemeral' },
        },
        {
          name: '__pi_deferred_placeholder__',
          description: 'Reserved placeholder. Never available. Never call this.',
          input_schema: { type: 'object', properties: {}, required: [] },
          defer_loading: true,
        },
      ],
      thinking: {
        type: 'adaptive',
        display: 'summarized',
        block_binding: { prefix_mismatch_behavior: 'drop_block' },
      },
      output_config: { effort: 'low' },
    }),
  );
});
