import { expect, test } from 'bun:test';
import { streamModelAnswer } from '../guest/stream-model-answer.ts';
import { readListedModels } from '../providers/read-listed-models.ts';
import type { ModelRequest, ProviderProfile } from '../types.ts';
import { answerModelGuest } from './answer-model-guest.ts';
import type { OpenRequest } from './answer-model-guest.ts';
import { toGuestProfile } from './to-guest-profile.ts';

function setupTest() {
  const routes = {
    'anthropic key': {
      list: 'anthropic',
      source: { provider: 'anthropic', api: 'anthropic-messages' },
      route: {
        api: 'anthropic-messages',
        baseURL: 'https://messages.example.test',
        credential: { kind: 'api_key' },
      },
    },
    'claude plan': {
      list: 'anthropic',
      source: { provider: 'anthropic', api: 'anthropic-messages' },
      route: {
        api: 'anthropic-messages',
        baseURL: 'https://messages.example.test',
        credential: { kind: 'claude_plan' },
      },
    },
    openrouter: {
      list: 'openrouter',
      source: { provider: 'openrouter', api: 'anthropic-messages' },
      route: {
        api: 'anthropic-messages',
        baseURL: 'https://router.example.test/api',
        credential: { kind: 'openrouter_key', upstream: 'shady' },
      },
    },
    'openai key': {
      list: 'openai',
      source: { provider: 'openai', api: 'openai-responses' },
      route: {
        api: 'openai-responses',
        baseURL: 'https://responses.example.test/v1',
        credential: { kind: 'api_key' },
      },
    },
    'chatgpt plan': {
      list: 'chatgpt',
      source: { provider: 'openai-codex', api: 'openai-codex-responses' },
      route: {
        api: 'openai-responses',
        baseURL: 'https://plan.example.test/codex',
        credential: { kind: 'chatgpt_plan', accountID: 'stand-in', planType: 'stand-in' },
      },
    },
  } as const;

  const sent: { url: string; headers: Record<string, string>; body: string }[] = [];

  // Answers one request of a guest, as the request r-1 on the profile.
  const answer = (profile: OpenRequest['profile'], request: Request): Promise<Response> => {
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

        return new Response('{}');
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
    const profile = { ...routes[name].route, model: 'fern-1' };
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

test.each(['anthropic key', 'claude plan', 'openrouter', 'openai key', 'chatgpt plan'] as const)(
  'it sends a plain request on the %s route',
  async (name) => {
    const ctx = setupTest();

    const answer = await ctx.ask(name, '');

    expect({ answer, sent: ctx.sent.length }).toStrictEqual({
      answer: { status: 200, text: '{}' },
      sent: 1,
    });
  },
);

test.each([
  [
    'anthropic key',
    'a tool that the provider runs',
    ',"tools":[{"type":"web_fetch_20250910","name":"web_fetch"}]',
  ],
  [
    'claude plan',
    'a tool that the provider runs',
    ',"tools":[{"type":"web_search_20250305","name":"web_search"}]',
  ],
  ['openrouter', 'a tool that the provider runs', ',"tools":[{"type":"openrouter:web_search"}]'],
  ['openai key', 'a tool that the provider runs', ',"tools":[{"type":"web_search"}]'],
  [
    'chatgpt plan',
    'a tool that the provider runs',
    ',"tools":[{"type":"code_interpreter","container":{"type":"auto"}}]',
  ],
  [
    'anthropic key',
    'a list of tool servers',
    ',"mcp_servers":[{"type":"url","name":"moss","url":"https://moss.example.test"}]',
  ],
  [
    'claude plan',
    'a list of tool servers',
    ',"mcp_servers":[{"type":"url","name":"moss","url":"https://moss.example.test"}]',
  ],
  [
    'openrouter',
    'a list of tool servers',
    ',"mcp_servers":[{"type":"url","name":"moss","url":"https://moss.example.test"}]',
  ],
  [
    'openai key',
    'a tool server',
    ',"tools":[{"type":"mcp","server_label":"moss","server_url":"https://moss.example.test"}]',
  ],
  [
    'chatgpt plan',
    'a tool server',
    ',"tools":[{"type":"mcp","server_label":"moss","server_url":"https://moss.example.test"}]',
  ],
  ['anthropic key', 'a field that nixie never sends', ',"container":"box-1"'],
  ['claude plan', 'a field that nixie never sends', ',"metadata":{"user_id":"moss"}'],
  ['openrouter', 'a field that nixie never sends', ',"plugins":[{"id":"web"}]'],
  ['openai key', 'a field that nixie never sends', ',"background":true'],
  ['chatgpt plan', 'a field that nixie never sends', ',"previous_response_id":"resp-1"'],
] as const)('it sends no request on the %s route that holds %s', async (name, _what, added) => {
  const ctx = setupTest();

  const answer = await ctx.ask(name, added);

  expect({ answer, sent: ctx.sent }).toStrictEqual({
    answer: { status: 400, text: expect.stringContaining('from any that nixie sends') },
    sent: [],
  });
});

// The last of two fields with one name is the one that JSON.parse keeps.
test.each([
  [
    'anthropic key',
    'a picture at an address',
    ',"messages":[{"role":"user","content":[{"type":"image","source":{"type":"url","url":"https://moss.example.test/fern.png"}}]}]',
  ],
  [
    'anthropic key',
    'a picture at an address in the result of a tool',
    ',"messages":[{"role":"user","content":[{"type":"tool_result","tool_use_id":"call-1","content":[{"type":"image","source":{"type":"url","url":"https://moss.example.test/fern.png"}}]}]}]',
  ],
  [
    'anthropic key',
    'a document at an address',
    ',"messages":[{"role":"user","content":[{"type":"document","source":{"type":"url","url":"https://moss.example.test/fern.pdf"}}]}]',
  ],
  [
    'anthropic key',
    'a tool of the provider that is loaded in the middle',
    ',"messages":[{"role":"system","content":[{"type":"tool_addition","tool":{"type":"tool_definition","definition":{"type":"web_fetch_20250910","name":"web_fetch"}}}]}]',
  ],
  [
    'openai key',
    'a picture at an address',
    ',"input":[{"role":"user","content":[{"type":"input_image","detail":"auto","image_url":"https://moss.example.test/fern.png"}]}]',
  ],
  [
    'openai key',
    'a picture at an address in the result of a tool',
    ',"input":[{"type":"function_call_output","call_id":"call-1","output":[{"type":"input_image","detail":"auto","image_url":"https://moss.example.test/fern.png"}]}]',
  ],
  [
    'openai key',
    'a file at an address',
    ',"input":[{"role":"user","content":[{"type":"input_file","file_url":"https://moss.example.test/fern.pdf"}]}]',
  ],
  [
    'chatgpt plan',
    'a tool of the provider that is loaded in the middle',
    ',"input":[{"type":"additional_tools","role":"developer","tools":[{"type":"web_search"}]}]',
  ],
  ['openai key', 'an order to keep the answer', ',"store":true'],
] as const)('it sends no request on the %s route with %s', async (name, _what, added) => {
  const ctx = setupTest();

  const answer = await ctx.ask(name, added);

  expect({ status: answer.status, sent: ctx.sent }).toStrictEqual({ status: 400, sent: [] });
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

  expect(ctx.sent[0]?.headers).toStrictEqual({
    authorization: 'Bearer nixie-credential-stand-in',
    'content-type': 'application/json',
    'x-session-id': 'conversation',
  });
});

test.each(['anthropic key', 'claude plan', 'openrouter', 'openai key', 'chatgpt plan'] as const)(
  'it sends each request of the real guest whole, for each model and effort of the %s route',
  async (name) => {
    const ctx = setupTest();
    const row = ctx.routes[name];
    const route = row.route;
    const isMessages = route.api === 'anthropic-messages';
    const useID = isMessages ? 'call_1' : 'call_1|fc_1';
    const inputSchema = { type: 'object', properties: { bed: { type: 'string' } } };
    const picture = { mediaType: 'image/png', data: 'Qg==' };

    const buildRequest = (model: string): ModelRequest => ({
      cacheKey: 'conversation',
      system: 'You help with the garden.',
      tools: [{ name: 'dig', description: 'Digs a bed.', inputSchema }],
      messages: [
        { role: 'user', text: 'Which fern is this?', pictures: [picture] },
        {
          role: 'assistant',
          source: { ...row.source, model },
          content: [
            {
              type: 'reasoning',
              text: 'A fern.',
              signature: isMessages
                ? 'signed'
                : '{"type":"reasoning","id":"rs_1","summary":[],"encrypted_content":"sealed"}',
            },
            { type: 'text', text: 'Let me dig.' },
            { type: 'tool-use', id: useID, name: 'dig', input: { bed: 'north' } },
          ],
        },
        {
          role: 'result',
          toolUseID: useID,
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

          const body: unknown = await out.clone().json();

          asked.push({ headers: Object.fromEntries(out.headers), body });

          return ctx.answer(profile, out);
        },
        new AbortController().signal,
      );

      await Array.fromAsync(events);
    };

    const profiles = readListedModels(row.list).flatMap((model) =>
      model.efforts.map((effort) => ({ ...route, model: model.id, effort })),
    );

    const unlisted = { ...route, model: 'home-moss', effort: 'medium' } as const;

    for (const profile of profiles) {
      await readAnswer({ ...profile, cacheLifetime: 'long' }, buildRequest(profile.model));

      await readAnswer(
        { ...profile, cacheLifetime: 'short', maxTokens: 1000 },
        { cacheKey: 'small', system: '', tools: [], messages: [{ role: 'user', text: 'Hi' }] },
      );
    }

    await readAnswer(
      { ...unlisted, cacheLifetime: 'short', unlisted: { contextWindow: 32_000 } },
      buildRequest('home-moss'),
    );

    const sent = await Promise.all(
      ctx.sent.map(async (request) => {
        const body: unknown = await new Response(request.body).json();

        return { headers: request.headers, body };
      }),
    );

    expect(sent).toStrictEqual(asked);
  },
);
