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

test('it bounds the output of a request with a token limit', async () => {
  const ctx = setupTest();

  const api = serveScriptedModelAPI([
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Basil.' }], stopReason: 'end_turn' }),
  ]);

  await ctx.requestAnswer(buildMockRequestFrame({ profile: { maxTokens: 256 } }));

  const body = parseRequestBody(api.requests[0]?.body);

  expect(body['max_tokens']).toBe(256);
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

test('it sends each deferred tool with defer_loading, and the breakpoint on the last tool', async () => {
  const ctx = setupTest();

  const api = serveScriptedModelAPI([
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Kale.' }], stopReason: 'end_turn' }),
  ]);

  await ctx.requestAnswer(
    buildMockRequestFrame({
      input: {
        tools: [
          {
            name: 'beds_water',
            description: 'Waters a bed.',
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
    ['beds_water', true, undefined],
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
      input: {
        tools: [
          { name: 'beds_list', description: 'Lists the beds.', inputSchema: { type: 'object' } },
          { name: 'tool_search', description: 'Finds a tool.', inputSchema: { type: 'object' } },
          {
            name: 'beds_water',
            description: 'Waters a bed.',
            inputSchema: { type: 'object' },
            isDeferred: true,
          },
          {
            name: 'beds_dig',
            description: 'Digs a bed.',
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
    ['beds_list', undefined, undefined],
    ['tool_search', undefined, { type: 'ephemeral' }],
    ['beds_water', true, undefined],
    ['beds_dig', true, undefined],
    ['__pi_deferred_placeholder__', true, undefined],
  ]);
});

test.each([{ loads: ['beds_water'] }, { loads: ['beds_water', 'beds_dig'] }])(
  'it sends a tool_reference block for each tool a result loads, $loads',
  async (row) => {
    const ctx = setupTest();

    const api = serveScriptedModelAPI([
      buildMessagesStream({ blocks: [{ type: 'text', text: 'Done.' }], stopReason: 'end_turn' }),
    ]);

    await ctx.requestAnswer(
      buildMockRequestFrame({
        input: {
          tools: [
            { name: 'beds_list', description: 'Lists the beds.', inputSchema: { type: 'object' } },
            {
              name: 'beds_water',
              description: 'Waters a bed.',
              inputSchema: { type: 'object' },
              isDeferred: true,
            },
            {
              name: 'beds_dig',
              description: 'Digs a bed.',
              inputSchema: { type: 'object' },
              isDeferred: true,
            },
            { name: 'tool_search', description: 'Finds a tool.', inputSchema: { type: 'object' } },
          ],
          messages: [
            { role: 'user', content: [{ type: 'text', text: 'Water bed 3.' }] },
            {
              role: 'assistant',
              content: [
                { type: 'call', id: 'toolu_1', name: 'tool_search', input: { query: 'water' } },
                { type: 'call', id: 'toolu_2', name: 'beds_list', input: {} },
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
              content: [{ type: 'text', text: 'Beds 1 to 4.' }],
            },
          ],
        },
      }),
    );

    const body = parseRequestBody(api.requests[0]?.body);
    const messages = z.array(z.unknown()).parse(body['messages']);

    expect(messages[2]).toMatchObject({
      role: 'user',
      content: [
        {
          type: 'tool_result',
          tool_use_id: 'toolu_1',
          content: row.loads.map((name) => ({ type: 'tool_reference', tool_name: name })),
        },
        { type: 'tool_result', tool_use_id: 'toolu_2', content: 'Beds 1 to 4.' },
      ],
    });
  },
);

test('it sends the same bytes twice for an input that defers and loads a tool', async () => {
  const ctx = setupTest();

  const api = serveScriptedModelAPI([
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Done.' }], stopReason: 'end_turn' }),
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Done.' }], stopReason: 'end_turn' }),
  ]);

  const frame = buildMockRequestFrame({
    input: {
      tools: [
        {
          name: 'beds_water',
          description: 'Waters a bed.',
          inputSchema: { type: 'object' },
          isDeferred: true,
        },
        { name: 'tool_search', description: 'Finds a tool.', inputSchema: { type: 'object' } },
      ],
      messages: [
        { role: 'user', content: [{ type: 'text', text: 'Water bed 3.' }] },
        {
          role: 'assistant',
          content: [
            { type: 'call', id: 'toolu_1', name: 'tool_search', input: { query: 'water' } },
          ],
          source: { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-sonnet-5-5' },
        },
        {
          role: 'result',
          call: 0,
          isError: false,
          content: [{ type: 'text', text: 'beds_water' }],
          loads: ['beds_water'],
        },
      ],
    },
  });

  await ctx.requestAnswer(frame);
  await ctx.requestAnswer(frame);

  expect(api.requests[0]?.body).toBe(api.requests[1]?.body ?? '');
});

test('it refuses a result that loads a tool the input lacks, and sends nothing', async () => {
  const ctx = setupTest();
  const api = serveScriptedModelAPI([]);

  const answer = await ctx.requestAnswer(
    buildMockRequestFrame({
      input: {
        tools: [
          { name: 'tool_search', description: 'Finds a tool.', inputSchema: { type: 'object' } },
        ],
        messages: [
          { role: 'user', content: [{ type: 'text', text: 'Water bed 3.' }] },
          {
            role: 'assistant',
            content: [
              { type: 'call', id: 'toolu_1', name: 'tool_search', input: { query: 'water' } },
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
            content: [{ type: 'text', text: 'beds_water' }],
            loads: ['beds_water'],
          },
        ],
      },
    }),
  );

  expect({ answer, requests: api.requests.length }).toStrictEqual({
    answer: {
      type: 'failed',
      error: 'invalid_request',
      detail: 'a result loads beds_water, a tool the input lacks',
    },
    requests: 0,
  });
});

test('it refuses an input in which every tool is deferred, and sends nothing', async () => {
  const ctx = setupTest();
  const api = serveScriptedModelAPI([]);

  const answer = await ctx.requestAnswer(
    buildMockRequestFrame({
      input: {
        tools: [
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

  expect({ answer, requests: api.requests.length }).toStrictEqual({
    answer: {
      type: 'failed',
      error: 'invalid_request',
      detail: 'every tool of the input is deferred',
    },
    requests: 0,
  });
});

test('it keeps the content of a result that loads tools in a check, which sends no tools', async () => {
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
          {
            name: 'beds_water',
            description: 'Waters a bed.',
            inputSchema: { type: 'object' },
            isDeferred: true,
          },
          { name: 'tool_search', description: 'Finds a tool.', inputSchema: { type: 'object' } },
        ],
        messages: [
          { role: 'user', content: [{ type: 'text', text: 'Water bed 3.' }] },
          {
            role: 'assistant',
            content: [
              { type: 'call', id: 'toolu_1', name: 'tool_search', input: { query: 'water' } },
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
            content: [{ type: 'text', text: 'beds_water' }],
            loads: ['beds_water'],
          },
        ],
      },
      output: { type: 'object', properties: { ok: { type: 'boolean' } } },
    }),
  );

  const body = parseRequestBody(api.requests[0]?.body);
  const messages = z.array(z.unknown()).parse(body['messages']);

  expect(messages[2]).toMatchObject({
    role: 'user',
    content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: 'beds_water' }],
  });
});

test('it sends every tool and result as the package built them when nothing is deferred', async () => {
  const ctx = setupTest();

  const api = serveScriptedModelAPI([
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Done.' }], stopReason: 'end_turn' }),
  ]);

  await ctx.requestAnswer(
    buildMockRequestFrame({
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

// A provider can give a later call the ID of an earlier one, so only the result of the search
// takes the references.
test('it sends tool_reference blocks only in the search result when a later call repeats its ID', async () => {
  const ctx = setupTest();

  const api = serveScriptedModelAPI([
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Done.' }], stopReason: 'end_turn' }),
  ]);

  await ctx.requestAnswer(
    buildMockRequestFrame({
      input: {
        tools: [
          { name: 'beds_list', description: 'Lists the beds.', inputSchema: { type: 'object' } },
          {
            name: 'beds_water',
            description: 'Waters a bed.',
            inputSchema: { type: 'object' },
            isDeferred: true,
          },
          { name: 'tool_search', description: 'Finds a tool.', inputSchema: { type: 'object' } },
        ],
        messages: [
          { role: 'user', content: [{ type: 'text', text: 'Water bed 3.' }] },
          {
            role: 'assistant',
            content: [
              { type: 'call', id: 'toolu_1', name: 'tool_search', input: { query: 'water' } },
              { type: 'call', id: 'toolu_2', name: 'beds_list', input: {} },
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
            content: [{ type: 'text', text: 'beds_water' }],
            loads: ['beds_water'],
          },
          {
            role: 'result',
            call: 1,
            isError: false,
            content: [{ type: 'text', text: 'Beds 1 to 4.' }],
          },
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

  const body = parseRequestBody(api.requests[0]?.body);
  const messages = z.array(z.unknown()).parse(body['messages']);

  expect(messages.slice(2, 5)).toStrictEqual([
    {
      role: 'user',
      content: [
        {
          type: 'tool_result',
          tool_use_id: 'toolu_1',
          content: [{ type: 'tool_reference', tool_name: 'beds_water' }],
          is_error: false,
        },
        { type: 'tool_result', tool_use_id: 'toolu_2', content: 'Beds 1 to 4.', is_error: false },
      ],
    },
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
  ]);
});

test('it keeps the content of a search result that loads nothing', async () => {
  const ctx = setupTest();

  const api = serveScriptedModelAPI([
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Done.' }], stopReason: 'end_turn' }),
  ]);

  await ctx.requestAnswer(
    buildMockRequestFrame({
      input: {
        tools: [
          {
            name: 'beds_water',
            description: 'Waters a bed.',
            inputSchema: { type: 'object' },
            isDeferred: true,
          },
          { name: 'tool_search', description: 'Finds a tool.', inputSchema: { type: 'object' } },
        ],
        messages: [
          { role: 'user', content: [{ type: 'text', text: 'Prune bed 3.' }] },
          {
            role: 'assistant',
            content: [
              { type: 'call', id: 'toolu_1', name: 'tool_search', input: { query: 'prune' } },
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
            content: [{ type: 'text', text: 'No tool matches.' }],
            loads: [],
          },
        ],
      },
    }),
  );

  const body = parseRequestBody(api.requests[0]?.body);
  const messages = z.array(z.unknown()).parse(body['messages']);

  expect(messages[2]).toMatchObject({
    role: 'user',
    content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: 'No tool matches.' }],
  });
});

// The package rewrites a call ID that the Messages API refuses, such as one a Responses answer
// gave.
test('it sends tool_reference blocks in a search result under the call ID the package sent', async () => {
  const ctx = setupTest();

  const api = serveScriptedModelAPI([
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Done.' }], stopReason: 'end_turn' }),
  ]);

  await ctx.requestAnswer(
    buildMockRequestFrame({
      input: {
        tools: [
          {
            name: 'beds_water',
            description: 'Waters a bed.',
            inputSchema: { type: 'object' },
            isDeferred: true,
          },
          { name: 'tool_search', description: 'Finds a tool.', inputSchema: { type: 'object' } },
        ],
        messages: [
          { role: 'user', content: [{ type: 'text', text: 'Water bed 3.' }] },
          {
            role: 'assistant',
            content: [
              { type: 'call', id: 'call_1|fc_1', name: 'tool_search', input: { query: 'water' } },
            ],
            source: { provider: 'openai', api: 'openai-responses', model: 'gpt-6.2-sol' },
          },
          {
            role: 'result',
            call: 0,
            isError: false,
            content: [{ type: 'text', text: 'beds_water' }],
            loads: ['beds_water'],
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
        tool_use_id: 'call_1_fc_1',
        content: [{ type: 'tool_reference', tool_name: 'beds_water' }],
        is_error: false,
        cache_control: { type: 'ephemeral' },
      },
    ],
  });
});

test('it sends an unlisted model to its one pinned provider with the bearer stand-in', async () => {
  const ctx = setupTest();

  const api = serveScriptedModelAPI([
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Peas.' }], stopReason: 'end_turn' }),
  ]);

  const frame = buildMockRequestFrame({
    profile: {
      model: 'garden/seed-1',
      providerPin: { endpoint: 'garden/east', contextWindow: 100_000 },
    },
  });

  await ctx.requestAnswer(frame);

  const [request] = api.requests;

  expect(request?.headers['authorization']).toBe(`Bearer ${brokerPlaceholder}`);
  expect(request?.headers['x-api-key']).toBeUndefined();

  expect(parseRequestBody(request?.body)).toMatchObject({
    model: 'garden/seed-1',
    provider: { order: ['garden/east'], allow_fallbacks: false },
  });
});

test.each(['claude-sonnet-4-6', 'anthropic/claude-sonnet-4.6'])(
  'it keeps the reasoning and output limit of %s with a pinned provider and a tool',
  async (model) => {
    const ctx = setupTest();

    const api = serveScriptedModelAPI([
      buildMessagesStream({ blocks: [{ type: 'text', text: 'Sprouts.' }], stopReason: 'end_turn' }),
    ]);

    await ctx.requestAnswer(
      buildMockRequestFrame({
        profile: { model, providerPin: { endpoint: 'garden/east', contextWindow: 200_000 } },
        input: {
          tools: [
            {
              name: 'beds_water',
              description: 'Waters a bed.',
              inputSchema: { type: 'object', properties: {} },
            },
          ],
        },
      }),
    );

    const request = parseRequestBody(api.requests[0]?.body);

    expect(request).toMatchObject({
      model,
      thinking: { type: 'adaptive' },
      max_tokens: 128_000,
      provider: { order: ['garden/east'], allow_fallbacks: false },
      tools: [{ name: 'beds_water' }],
    });

    expect(JSON.stringify(request)).not.toContain('defer_loading');
  },
);
