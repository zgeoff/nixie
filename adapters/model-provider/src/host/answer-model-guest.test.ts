import { expect, test } from 'bun:test';
import { streamModelAnswer } from '../guest/stream-model-answer.ts';
import { readListedModels } from '../providers/read-listed-models.ts';
import type { AnswerBlock, ModelRequest, ProviderProfile } from '../types.ts';
import { answerModelGuest } from './answer-model-guest.ts';
import type { OpenRequest } from './answer-model-guest.ts';
import { toGuestProfile } from './to-guest-profile.ts';

function setupTest() {
  // What the assistant said before a tool's result, as each API signs it.
  const messagesSaid: AnswerBlock[] = [
    { type: 'reasoning', text: 'A fern.', signature: 'signed' },
    { type: 'reasoning', text: '', signature: 'sealed', isRedacted: true },
    { type: 'text', text: 'Let me dig.' },
    { type: 'tool-use', id: 'call_1', name: 'dig', input: { bed: 'north' } },
    { type: 'tool-use', id: 'call_2', name: 'dig', input: { bed: 'south' } },
  ];

  const responsesSaid: AnswerBlock[] = [
    {
      type: 'reasoning',
      text: 'A fern.',
      signature:
        '{"type":"reasoning","id":"rs_1","summary":[{"type":"summary_text","text":"A fern."}],"encrypted_content":"sealed"}',
    },
    { type: 'text', text: 'Let me dig.', signature: '{"v":1,"id":"msg_1","phase":"commentary"}' },
    { type: 'tool-use', id: 'call_1|fc_1', name: 'dig', input: { bed: 'north' } },
    { type: 'tool-use', id: 'call_2|fc_2', name: 'dig', input: { bed: 'south' } },
  ];

  const messagesTurn = {
    source: { provider: 'anthropic', api: 'anthropic-messages' },
    said: messagesSaid,
    useIDs: ['call_1', 'call_2'],
  } as const;

  const responsesTurn = {
    source: { provider: 'openai', api: 'openai-responses' },
    said: responsesSaid,
    useIDs: ['call_1|fc_1', 'call_2|fc_2'],
  } as const;

  const routes = {
    'anthropic key': {
      turn: { ...messagesTurn, source: { provider: 'anthropic', api: 'anthropic-messages' } },
      moved: responsesTurn,
      route: {
        api: 'anthropic-messages',
        baseURL: 'https://messages.example.test',
        credential: { kind: 'api_key' },
      },
    },
    'claude plan': {
      turn: { ...messagesTurn, source: { provider: 'anthropic', api: 'anthropic-messages' } },
      moved: responsesTurn,
      route: {
        api: 'anthropic-messages',
        baseURL: 'https://messages.example.test',
        credential: { kind: 'claude_plan' },
      },
    },
    openrouter: {
      turn: { ...messagesTurn, source: { provider: 'openrouter', api: 'anthropic-messages' } },
      moved: responsesTurn,
      route: {
        api: 'anthropic-messages',
        baseURL: 'https://router.example.test/api',
        credential: { kind: 'openrouter_key', upstream: 'shady' },
      },
    },
    'openai key': {
      turn: { ...responsesTurn, source: { provider: 'openai', api: 'openai-responses' } },
      moved: messagesTurn,
      route: {
        api: 'openai-responses',
        baseURL: 'https://responses.example.test/v1',
        credential: { kind: 'api_key' },
      },
    },
    'chatgpt plan': {
      turn: {
        ...responsesTurn,
        source: { provider: 'openai-codex', api: 'openai-codex-responses' },
      },
      moved: messagesTurn,
      route: {
        api: 'openai-responses',
        baseURL: 'https://plan.example.test/codex',
        credential: { kind: 'chatgpt_plan', accountID: 'stand-in', planType: 'stand-in' },
      },
    },
  } as const;

  const sent: { url: string; headers: Record<string, string>; body: string }[] = [];

  // Answers one request of a guest, as the request r-1 on the profile.
  const answer = (
    profile: OpenRequest['profile'],
    request: Request,
    response = new Response('{}'),
  ): Promise<Response> => {
    const open: OpenRequest = {
      key: 'conversation',
      profile,
      send: async (url, init) => {
        const out = new Request(url, init);

        sent.push({
          url,
          headers: Object.fromEntries(out.headers),
          body: await out.text(),
        });

        return response;
      },
      over: new AbortController().signal,
      isSent: false,
      mayCost: false,
    };

    return answerModelGuest(new Map([['r-1', open]]), 'conversation', request);
  };

  // A plain request of each API, as the guest writes it, with the fields and headers that a test adds.
  const ask = async (
    name: keyof typeof routes,
    added: string,
    headers: Readonly<Record<string, string>> = {},
  ) => {
    const profile = { ...routes[name].route, model: 'fern-1', cacheLifetime: 'short' } as const;
    const isMessages = profile.api === 'anthropic-messages';

    const pin =
      name === 'openrouter' ? ',"provider":{"order":["shady"],"allow_fallbacks":false}' : '';

    const body = isMessages
      ? `{"model":"fern-1","max_tokens":100,"stream":true,"messages":[{"role":"user","content":[{"type":"text","text":"Which fern?"}]}]${pin}${added}}`
      : `{"model":"fern-1","stream":true,"store":false,"input":[{"role":"user","content":[{"type":"input_text","text":"Which fern?"}]}]${added}}`;

    const path = new URL(profile.baseURL).pathname.replace(/\/$/u, '');

    const response = await answer(
      profile,
      new Request(`http://127.0.0.1/r-1${path}${isMessages ? '/v1/messages' : '/responses'}`, {
        method: 'POST',
        headers,
        body,
      }),
    );

    return { status: response.status, text: await response.text() };
  };

  return { routes, sent, answer, ask };
}

test('it refuses a request whose host is no host with an empty 400', async () => {
  // Bun's server gives such an address, and a request built in code can't hold one.
  const request = new Request('http://127.0.0.1/kettle');

  Object.defineProperty(request, 'url', { value: 'http://[marrowfat/kettle' });

  const answer = await answerModelGuest(new Map(), 'conversation', request);

  expect({ status: answer.status, body: await answer.text() }).toStrictEqual({
    status: 400,
    body: '',
  });
});

test.each([
  ['POST', '/v1/messages/batches'],
  ['GET', '/v1/messages'],
  ['POST', '/v1/files'],
])('it sends no %s to %s, which answers no model request', async (method, path) => {
  const sent: string[] = [];

  const open: OpenRequest = {
    key: 'conversation',
    profile: {
      api: 'anthropic-messages',
      baseURL: 'https://models.example.test',
      model: 'garden-1',
      credential: { kind: 'api_key' },
      cacheLifetime: 'short',
    },
    send: (url) => {
      sent.push(url);

      return Promise.resolve(new Response('{}'));
    },
    over: new AbortController().signal,
    isSent: false,
    mayCost: false,
  };

  const request = new Request(`http://127.0.0.1/r-1${path}`, { method });

  const answer = await answerModelGuest(new Map([['r-1', open]]), 'conversation', request);

  expect({ status: answer.status, sent }).toStrictEqual({ status: 403, sent: [] });
});

test.each([
  [
    'anthropic key',
    'https://messages.example.test/v1/messages?beta=true',
    '{"model":"fern-1","messages":[{"role":"user","content":[{"type":"text","text":"Which fern?"}]}],"max_tokens":100,"stream":true}',
  ],
  [
    'claude plan',
    'https://messages.example.test/v1/messages?beta=true',
    '{"model":"fern-1","messages":[{"role":"user","content":[{"type":"text","text":"Which fern?"}]}],"max_tokens":100,"stream":true}',
  ],
  [
    'openrouter',
    'https://router.example.test/api/v1/messages?beta=true',
    '{"model":"fern-1","messages":[{"role":"user","content":[{"type":"text","text":"Which fern?"}]}],"max_tokens":100,"stream":true,"provider":{"order":["shady"],"allow_fallbacks":false}}',
  ],
  [
    'openai key',
    'https://responses.example.test/v1/responses',
    '{"model":"fern-1","input":[{"role":"user","content":[{"type":"input_text","text":"Which fern?"}]}],"stream":true,"store":false}',
  ],
  [
    'chatgpt plan',
    'https://plan.example.test/codex/responses',
    '{"model":"fern-1","input":[{"role":"user","content":[{"type":"input_text","text":"Which fern?"}]}],"stream":true,"store":false}',
  ],
] as const)('it sends a plain request on the %s route to %s', async (name, url, body) => {
  const ctx = setupTest();

  const answer = await ctx.ask(name, '');

  expect({ answer, sent: ctx.sent }).toStrictEqual({
    answer: { status: 200, text: '{}' },
    sent: [{ url, headers: { 'content-type': 'application/json' }, body }],
  });
});

// The last of two fields with one name is the one that JSON.parse keeps.
test.each([
  [
    'anthropic key',
    'a tool that the provider runs',
    ',"tools":[{"type":"web_fetch_20250910","name":"moss","description":"Looks up moss.","input_schema":{}}]',
    'tools.0.type',
  ],
  [
    'claude plan',
    'a tool that the provider runs',
    ',"tools":[{"type":"web_search_20250305","name":"moss","description":"Looks up moss.","input_schema":{}}]',
    'tools.0.type',
  ],
  [
    'openrouter',
    'a tool that the provider runs',
    ',"tools":[{"type":"openrouter:web_search","name":"moss","description":"Looks up moss.","input_schema":{}}]',
    'tools.0.type',
  ],
  [
    'openai key',
    'a tool that the provider runs',
    ',"tools":[{"type":"web_search","name":"moss","description":"Looks up moss.","parameters":{},"strict":false}]',
    'tools.0.type',
  ],
  [
    'chatgpt plan',
    'a tool that the provider runs',
    ',"tools":[{"type":"code_interpreter","name":"moss","description":"Looks up moss.","parameters":{},"strict":false}]',
    'tools.0.type',
  ],
  [
    'anthropic key',
    'a list of tool servers',
    ',"mcp_servers":[{"type":"url","name":"moss","url":"https://moss.example.test"}]',
    'mcp_servers',
  ],
  [
    'claude plan',
    'a list of tool servers',
    ',"mcp_servers":[{"type":"url","name":"moss","url":"https://moss.example.test"}]',
    'mcp_servers',
  ],
  [
    'openrouter',
    'a list of tool servers',
    ',"mcp_servers":[{"type":"url","name":"moss","url":"https://moss.example.test"}]',
    'mcp_servers',
  ],
  [
    'openai key',
    'a tool server',
    ',"tools":[{"type":"mcp","server_label":"moss","server_url":"https://moss.example.test"}]',
    'tools.0.type',
  ],
  [
    'chatgpt plan',
    'a tool server',
    ',"tools":[{"type":"mcp","server_label":"moss","server_url":"https://moss.example.test"}]',
    'tools.0.type',
  ],
  ['anthropic key', 'a field that nixie never sends', ',"container":"box-1"', 'container'],
  ['claude plan', 'a field that nixie never sends', ',"metadata":{"user_id":"moss"}', 'metadata'],
  ['openrouter', 'a field that nixie never sends', ',"plugins":[{"id":"web"}]', 'plugins'],
  ['openai key', 'a field that nixie never sends', ',"background":true', 'background'],
  [
    'chatgpt plan',
    'a field that nixie never sends',
    ',"previous_response_id":"resp-1"',
    'previous_response_id',
  ],
  ['openai key', 'an order to keep the answer', ',"store":true', 'store'],
  [
    'anthropic key',
    'a picture at an address',
    ',"messages":[{"role":"user","content":[{"type":"image","source":{"type":"url","url":"https://moss.example.test/fern.png"}}]}]',
    'messages.0.content.0.source.type',
  ],
  [
    'anthropic key',
    'a picture at an address in the result of a tool',
    ',"messages":[{"role":"user","content":[{"type":"tool_result","tool_use_id":"call-1","content":[{"type":"image","source":{"type":"url","url":"https://moss.example.test/fern.png"}}]}]}]',
    'messages.0.content.0.content',
  ],
  [
    'anthropic key',
    'a document at an address',
    ',"messages":[{"role":"user","content":[{"type":"document","source":{"type":"url","url":"https://moss.example.test/fern.png"}}]}]',
    'messages.0.content.0.type',
  ],
  [
    'anthropic key',
    'a tool of the provider that is loaded in the middle',
    ',"messages":[{"role":"system","content":[{"type":"tool_addition","tool":{"type":"tool_definition","definition":{"type":"web_fetch_20250910","name":"moss","description":"Looks up moss.","input_schema":{}}}}]}]',
    'messages.0.content.0.tool.definition.type',
  ],
  [
    'openai key',
    'a picture at an address',
    ',"input":[{"role":"user","content":[{"type":"input_image","detail":"auto","image_url":"https://moss.example.test/fern.png"}]}]',
    'input.0.content.0.image_url',
  ],
  [
    'openai key',
    'a picture at an address in the result of a tool',
    ',"input":[{"type":"function_call_output","call_id":"call-1","output":[{"type":"input_image","detail":"auto","image_url":"https://moss.example.test/fern.png"}]}]',
    'input.0.output.0.image_url',
  ],
  [
    'openai key',
    'a file at an address',
    ',"input":[{"role":"user","content":[{"type":"input_file","file_url":"https://moss.example.test/fern.png"}]}]',
    'input.0',
  ],
  [
    'chatgpt plan',
    'a tool of the provider that is loaded in the middle',
    ',"input":[{"type":"additional_tools","role":"developer","tools":[{"type":"web_search","name":"moss","description":"Looks up moss.","parameters":{},"strict":false}]}]',
    'input.0',
  ],
  [
    'anthropic key',
    'a longer cache than you chose',
    ',"system":[{"type":"text","text":"Help.","cache_control":{"type":"ephemeral","ttl":"1h"}}]',
    'system.0.cache_control.ttl',
  ],
  [
    'openai key',
    'a longer cache than you chose',
    ',"prompt_cache_retention":"24h"',
    'prompt_cache_retention',
  ],
] as const)(
  'it sends no request on the %s route that holds %s',
  async (name, _what, added, place) => {
    const ctx = setupTest();

    const answer = await ctx.ask(name, added);

    expect({ answer, sent: ctx.sent }).toStrictEqual({
      answer: { status: 400, text: `the request differs at ${place} from any that nixie sends` },
      sent: [],
    });
  },
);

test('it sends a reasoning item back with only the fields that it knows', async () => {
  const ctx = setupTest();

  await ctx.ask(
    'openai key',
    ',"input":[{"type":"reasoning","id":"rs_1","summary":[],"encrypted_content":"sealed","tools":[{"type":"mcp"}]}]',
  );

  expect(ctx.sent).toStrictEqual([
    {
      url: 'https://responses.example.test/v1/responses',
      headers: { 'content-type': 'application/json' },
      body: '{"model":"fern-1","input":[{"type":"reasoning","id":"rs_1","summary":[],"encrypted_content":"sealed"}],"stream":true,"store":false}',
    },
  ]);
});

test.each([
  ['anthropic key', 'anthropic-beta', 'web-fetch-2025-09-10'],
  ['claude plan', 'anthropic-beta', 'oauth-2025-04-20,mcp-client-2025-11-20'],
  ['openrouter', 'anthropic-beta', 'interleaved-thinking-2025-05-14, web-fetch-2025-09-10'],
  ['openai key', 'openai-beta', 'assistants=v2'],
  ['chatgpt plan', 'openai-beta', 'responses=experimental,assistants=v2'],
  ['anthropic key', 'anthropic-version', '2099-01-01'],
] as const)(
  'it sends no request on the %s route whose %s header is %s',
  async (name, header, value) => {
    const ctx = setupTest();

    const answer = await ctx.ask(name, '', { [header]: value });

    expect({ answer, sent: ctx.sent }).toStrictEqual({
      answer: { status: 400, text: `nixie never sends such an ${header} header` },
      sent: [],
    });
  },
);

test('it sends the body that it checked, as plain JSON, when the guest names one field twice', async () => {
  const ctx = setupTest();

  await ctx.ask(
    'anthropic key',
    ',"tools":[{"type":"web_fetch_20250910","name":"web_fetch"}],"tools":[]',
    {
      'content-type': 'application/json; charset=utf-7',
    },
  );

  expect(ctx.sent).toStrictEqual([
    {
      url: 'https://messages.example.test/v1/messages?beta=true',
      headers: { 'content-type': 'application/json' },
      body: '{"model":"fern-1","messages":[{"role":"user","content":[{"type":"text","text":"Which fern?"}]}],"max_tokens":100,"stream":true,"tools":[]}',
    },
  ]);
});

test('it sends no header that no request of nixie has, and only the credential header of the route', async () => {
  const ctx = setupTest();

  await ctx.ask('openrouter', '', {
    authorization: 'Bearer nixie-credential-stand-in',
    'x-api-key': 'moss',
    'x-moss-feature': 'on',
    'x-session-id': 'conversation',
  });

  expect(ctx.sent).toStrictEqual([
    {
      url: 'https://router.example.test/api/v1/messages?beta=true',
      headers: {
        authorization: 'Bearer nixie-credential-stand-in',
        'content-type': 'application/json',
        'x-session-id': 'conversation',
      },
      body: '{"model":"fern-1","messages":[{"role":"user","content":[{"type":"text","text":"Which fern?"}]}],"max_tokens":100,"stream":true,"provider":{"order":["shady"],"allow_fallbacks":false}}',
    },
  ]);
});

test('it sends the beta features that it checked, whatever the space between them', async () => {
  const ctx = setupTest();

  await ctx.ask('claude plan', '', {
    'anthropic-beta': 'oauth-2025-04-20 ,\tclaude-code-20250219',
  });

  expect(ctx.sent).toStrictEqual([
    {
      url: 'https://messages.example.test/v1/messages?beta=true',
      headers: {
        'anthropic-beta': 'oauth-2025-04-20,claude-code-20250219',
        'content-type': 'application/json',
      },
      body: '{"model":"fern-1","messages":[{"role":"user","content":[{"type":"text","text":"Which fern?"}]}],"max_tokens":100,"stream":true}',
    },
  ]);
});

test.each(
  (
    [
      ['anthropic key', 'anthropic'],
      ['claude plan', 'anthropic'],
      ['openrouter', 'openrouter'],
      ['openai key', 'openai'],
      ['chatgpt plan', 'chatgpt'],
    ] as const
  ).flatMap(([name, list]) => {
    const listed = readListedModels(list).flatMap((model) =>
      (['same', 'moved', 'small'] as const).map((scenario) => ({
        name,
        model: model.id,
        efforts: model.efforts,
        scenario,
      })),
    );

    return [
      listed,
      { name, model: 'home-moss', efforts: ['medium'], scenario: 'unlisted' } as const,
    ].flat();
  }),
)(
  'it sends the $scenario guest request whole for $name with $model at each effort',
  async (entry) => {
    const ctx = setupTest();
    const row = ctx.routes[entry.name];
    const inputSchema = { type: 'object', properties: { bed: { type: 'string' } } };
    const picture = { mediaType: 'image/png', data: 'Qg==' };

    const buildRequest = (
      model: string,
      turn: typeof row.turn | typeof row.moved,
    ): ModelRequest => ({
      cacheKey: 'conversation',
      system: 'You help with the garden.',
      tools: [{ name: 'dig', description: 'Digs a bed.', inputSchema }],
      messages: [
        { role: 'user', text: 'Which fern is this?', pictures: [picture] },
        {
          role: 'assistant',
          source: { ...turn.source, model },
          content: turn.said,
        },
        {
          role: 'result',
          toolUseID: turn.useIDs[0],
          name: 'dig',
          isError: true,
          text: 'The bed is frozen.',
          pictures: [picture],
        },
        {
          role: 'result',
          toolUseID: turn.useIDs[1],
          name: 'dig',
          isError: false,
          text: 'Dug.',
          pictures: [picture],
          loads: [{ name: 'water', description: 'Waters a bed.', inputSchema }],
        },
      ],
    });

    const asked: { headers: Record<string, string>; body: unknown }[] = [];

    const readAnswer = async (profile: ProviderProfile, request: ModelRequest): Promise<void> => {
      const events = streamModelAnswer(
        toGuestProfile(profile, 'r-1'),
        request,
        async (url, init) => {
          const out = new Request(url, init);

          const body: unknown =
            typeof init.body === 'string' ? JSON.parse(init.body) : await out.clone().json();

          asked.push({ headers: Object.fromEntries(out.headers), body });

          return ctx.answer(profile, out, new Response(null, { status: 204 }));
        },
        new AbortController().signal,
      );

      await Array.fromAsync(events);
    };

    const profile = { ...row.route, model: entry.model };

    const scenarios = {
      same: { options: { cacheLifetime: 'long' }, request: buildRequest(entry.model, row.turn) },
      moved: { options: { cacheLifetime: 'long' }, request: buildRequest('fern-1', row.moved) },
      small: {
        options: { cacheLifetime: 'short', maxTokens: 1000 },
        request: {
          cacheKey: 'small',
          system: '',
          tools: [],
          messages: [{ role: 'user', text: 'Hi' }],
        },
      },
      unlisted: {
        options: { cacheLifetime: 'short', unlisted: { contextWindow: 32_000 } },
        request: buildRequest(entry.model, row.turn),
      },
    } as const;

    const scenario = scenarios[entry.scenario];

    for (const effort of entry.efforts) {
      await readAnswer({ ...profile, ...scenario.options, effort }, scenario.request);
    }

    const sent = ctx.sent.map((request) => {
      const body: unknown = JSON.parse(request.body);

      return { headers: request.headers, body };
    });

    expect(asked).toHaveLength(entry.efforts.length);
    expect(sent).toStrictEqual(asked);
  },
);
