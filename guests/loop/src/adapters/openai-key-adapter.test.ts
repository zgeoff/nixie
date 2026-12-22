import { expect, test } from 'bun:test';
import { brokerPlaceholder } from '@heynixie/wire/guest';
import type { LoopHostFrame } from '@heynixie/wire/loop';
import { z } from 'zod';
import { buildMockRequestFrame } from '../test-utils/build-mock-request-frame';
import { buildResponsesStream } from '../test-utils/build-responses-stream';
import { parseRequestBody } from '../test-utils/parse-request-body';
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
  const body = parseRequestBody(request?.body);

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

  const body = parseRequestBody(api.requests[0]?.body);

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

  const body = parseRequestBody(api.requests[0]?.body);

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

test('it takes each deferred tool out of the additional_tools item, and adds no tool list', async () => {
  const ctx = setupTest();

  const api = serveScriptedModelAPI([
    buildResponsesStream({
      items: [{ type: 'message', id: 'msg_1', text: 'Kale.' }],
      status: 'completed',
    }),
  ]);

  await ctx.requestAnswer(
    buildMockRequestFrame({
      profile: { api: 'openai-responses', model: 'gpt-6.2-sol' },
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
  const items = z.array(z.unknown()).parse(body['input']);

  expect({ hasTools: Object.hasOwn(body, 'tools'), first: items[0] }).toStrictEqual({
    hasTools: false,
    first: {
      type: 'additional_tools',
      role: 'developer',
      tools: [
        {
          type: 'function',
          name: 'tool_search',
          description: 'Finds a tool.',
          parameters: { type: 'object' },
          strict: false,
        },
      ],
    },
  });
});

test('it sends every tool and result as the package built them when nothing is deferred', async () => {
  const ctx = setupTest();

  const api = serveScriptedModelAPI([
    buildResponsesStream({
      items: [{ type: 'message', id: 'msg_1', text: 'Done.' }],
      status: 'completed',
    }),
  ]);

  await ctx.requestAnswer(
    buildMockRequestFrame({
      profile: { api: 'openai-responses', model: 'gpt-6.2-sol' },
      input: {
        tools: [
          { name: 'beds_water', description: 'Waters a bed.', inputSchema: { type: 'object' } },
          { name: 'tool_search', description: 'Finds a tool.', inputSchema: { type: 'object' } },
        ],
        messages: [
          { role: 'user', content: [{ type: 'text', text: 'Water bed 3.' }] },
          {
            role: 'assistant',
            content: [{ type: 'call', id: 'call_1|fc_1', name: 'beds_water', input: { bed: 3 } }],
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

  expect(api.requests[0]?.body).toBe(
    JSON.stringify({
      model: 'gpt-6.2-sol',
      input: [
        {
          type: 'additional_tools',
          role: 'developer',
          tools: [
            {
              type: 'function',
              name: 'beds_water',
              description: 'Waters a bed.',
              parameters: { type: 'object' },
              strict: false,
            },
            {
              type: 'function',
              name: 'tool_search',
              description: 'Finds a tool.',
              parameters: { type: 'object' },
              strict: false,
            },
          ],
        },
        { role: 'developer', content: 'You tend the garden log.' },
        { role: 'user', content: [{ type: 'input_text', text: 'Water bed 3.' }] },
        {
          type: 'function_call',
          id: 'fc_1',
          call_id: 'call_1',
          name: 'beds_water',
          status: 'completed',
          arguments: '{"bed":3}',
        },
        { type: 'function_call_output', call_id: 'call_1', output: 'Bed 3 is watered.' },
        { type: 'configuration_update', reasoning: { effort: 'high' } },
      ],
      stream: true,
      prompt_cache_key: 'opening-41',
      store: false,
      max_output_tokens: 128_000,
      reasoning: { effort: 'medium', summary: 'auto' },
      include: ['reasoning.encrypted_content'],
    }),
  );
});

// A provider can give a later call the ID of an earlier one, so only the result of the search
// takes the pair, with the search's own arguments.
test('it puts a tool search pair only after the search result when a later call repeats its ID', async () => {
  const ctx = setupTest();

  const api = serveScriptedModelAPI([
    buildResponsesStream({
      items: [{ type: 'message', id: 'msg_1', text: 'Done.' }],
      status: 'completed',
    }),
  ]);

  await ctx.requestAnswer(
    buildMockRequestFrame({
      profile: { api: 'openai-responses', model: 'gpt-6.2-sol' },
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
              { type: 'call', id: 'call_1|fc_1', name: 'tool_search', input: { query: 'water' } },
              { type: 'call', id: 'call_2|fc_2', name: 'beds_list', input: {} },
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
          {
            role: 'result',
            call: 1,
            isError: false,
            content: [{ type: 'text', text: 'Beds 1 to 4.' }],
          },
          {
            role: 'assistant',
            content: [{ type: 'call', id: 'call_1|fc_3', name: 'beds_water', input: { bed: 3 } }],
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

  const body = parseRequestBody(api.requests[0]?.body);
  const items = z.array(z.unknown()).parse(body['input']);

  expect(items.slice(3)).toStrictEqual([
    {
      type: 'function_call',
      id: 'fc_1',
      call_id: 'call_1',
      name: 'tool_search',
      status: 'completed',
      arguments: '{"query":"water"}',
    },
    {
      type: 'function_call',
      id: 'fc_2',
      call_id: 'call_2',
      name: 'beds_list',
      status: 'completed',
      arguments: '{}',
    },
    { type: 'function_call_output', call_id: 'call_1', output: 'beds_water' },
    {
      type: 'tool_search_call',
      call_id: 'call_1_tool_search',
      execution: 'client',
      status: 'completed',
      arguments: { query: 'water' },
    },
    {
      type: 'tool_search_output',
      call_id: 'call_1_tool_search',
      execution: 'client',
      status: 'completed',
      tools: [
        {
          type: 'function',
          name: 'beds_water',
          description: 'Waters a bed.',
          parameters: { type: 'object' },
          strict: false,
          defer_loading: true,
        },
      ],
    },
    { type: 'function_call_output', call_id: 'call_2', output: 'Beds 1 to 4.' },
    {
      type: 'function_call',
      id: 'fc_3',
      call_id: 'call_1',
      name: 'beds_water',
      status: 'completed',
      arguments: '{"bed":3}',
    },
    { type: 'function_call_output', call_id: 'call_1', output: 'Bed 3 is watered.' },
    { type: 'configuration_update', reasoning: { effort: 'high' } },
  ]);
});

// The Responses API takes a unique tool search call ID of at most 64 characters.
test('it gives a long search call ID a tool search pair ID of 64 characters with a hash of the call ID', async () => {
  const ctx = setupTest();

  const api = serveScriptedModelAPI([
    buildResponsesStream({
      items: [{ type: 'message', id: 'msg_1', text: 'Done.' }],
      status: 'completed',
    }),
  ]);

  await ctx.requestAnswer(
    buildMockRequestFrame({
      profile: { api: 'openai-responses', model: 'gpt-6.2-sol' },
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
              {
                type: 'call',
                id: 'call_kale0123456789kale0123456789kale0123456789kale01234|fc_1',
                name: 'tool_search',
                input: { query: 'water' },
              },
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
  const items = z.array(z.object({ call_id: z.string().optional() })).parse(body['input']);

  expect(items.slice(4, 7).map((item) => item.call_id)).toStrictEqual([
    'call_kale0123456789kale0123456789kale0123456789kale01234',
    'call_kale0123456789kale0123456789kale01_c16cd576ddb9_tool_search',
    'call_kale0123456789kale0123456789kale01_c16cd576ddb9_tool_search',
  ]);
});

test.each([{ loads: ['beds_water'] }, { loads: ['beds_water', 'beds_dig'] }])(
  'it puts a completed tool search pair after the result that loads $loads',
  async (row) => {
    const ctx = setupTest();

    const api = serveScriptedModelAPI([
      buildResponsesStream({
        items: [{ type: 'message', id: 'msg_1', text: 'Done.' }],
        status: 'completed',
      }),
    ]);

    await ctx.requestAnswer(
      buildMockRequestFrame({
        profile: { api: 'openai-responses', model: 'gpt-6.2-sol' },
        input: {
          tools: [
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
                {
                  type: 'call',
                  id: 'call_1|fc_1',
                  name: 'tool_search',
                  input: { query: 'water' },
                },
              ],
              source: { provider: 'openai', api: 'openai-responses', model: 'gpt-6.2-sol' },
            },
            {
              role: 'result',
              call: 0,
              isError: false,
              content: [{ type: 'text', text: row.loads.join(' ') }],
              loads: [...row.loads],
            },
          ],
        },
      }),
    );

    const body = parseRequestBody(api.requests[0]?.body);
    const items = z.array(z.unknown()).parse(body['input']);

    expect(items.slice(4, 7)).toStrictEqual([
      { type: 'function_call_output', call_id: 'call_1', output: row.loads.join(' ') },
      {
        type: 'tool_search_call',
        call_id: 'call_1_tool_search',
        execution: 'client',
        status: 'completed',
        arguments: { query: 'water' },
      },
      {
        type: 'tool_search_output',
        call_id: 'call_1_tool_search',
        execution: 'client',
        status: 'completed',
        tools: row.loads.map((name) => ({
          type: 'function',
          name,
          description: name === 'beds_water' ? 'Waters a bed.' : 'Digs a bed.',
          parameters: { type: 'object' },
          strict: false,
          defer_loading: true,
        })),
      },
    ]);
  },
);

test('it sends the same bytes twice for an input that defers and loads a tool', async () => {
  const ctx = setupTest();

  const api = serveScriptedModelAPI([
    buildResponsesStream({
      items: [{ type: 'message', id: 'msg_1', text: 'Done.' }],
      status: 'completed',
    }),
    buildResponsesStream({
      items: [{ type: 'message', id: 'msg_2', text: 'Done.' }],
      status: 'completed',
    }),
  ]);

  const frame = buildMockRequestFrame({
    profile: { api: 'openai-responses', model: 'gpt-6.2-sol' },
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
      profile: { api: 'openai-responses', model: 'gpt-6.2-sol' },
      input: {
        tools: [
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

  expect({ answer, requests: api.requests.length }).toStrictEqual({
    answer: {
      type: 'failed',
      error: 'invalid_request',
      detail: 'a result loads beds_water, a tool the input lacks',
    },
    requests: 0,
  });
});

// The package declares the tools in the top-level list for a model that takes no additional_tools
// item, such as gpt-5.5.
test('it takes each deferred tool out of the top-level tool list', async () => {
  const ctx = setupTest();

  const api = serveScriptedModelAPI([
    buildResponsesStream({
      items: [{ type: 'message', id: 'msg_1', text: 'Kale.' }],
      status: 'completed',
    }),
  ]);

  await ctx.requestAnswer(
    buildMockRequestFrame({
      profile: { api: 'openai-responses', model: 'gpt-5.5' },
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

  expect(body['tools']).toStrictEqual([
    {
      type: 'function',
      name: 'tool_search',
      description: 'Finds a tool.',
      parameters: { type: 'object' },
      strict: false,
    },
  ]);
});

test('it puts no tool search pair after a search result that loads nothing', async () => {
  const ctx = setupTest();

  const api = serveScriptedModelAPI([
    buildResponsesStream({
      items: [{ type: 'message', id: 'msg_1', text: 'Done.' }],
      status: 'completed',
    }),
  ]);

  await ctx.requestAnswer(
    buildMockRequestFrame({
      profile: { api: 'openai-responses', model: 'gpt-6.2-sol' },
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
              { type: 'call', id: 'call_1|fc_1', name: 'tool_search', input: { query: 'prune' } },
            ],
            source: { provider: 'openai', api: 'openai-responses', model: 'gpt-6.2-sol' },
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
  const items = z.array(z.object({ type: z.string().optional() })).parse(body['input']);

  expect(items.map((item) => item.type)).toStrictEqual([
    'additional_tools',
    undefined,
    undefined,
    'function_call',
    'function_call_output',
    'configuration_update',
  ]);
});
