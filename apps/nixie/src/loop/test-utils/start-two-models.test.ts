import { expect, test } from 'bun:test';
import { buildMessagesStream, buildResponsesStream } from '@heynixie/model-provider/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { startTwoModels } from './start-two-models.ts';

test("it sends each thread's request to its own provider, with that provider's credential", async () => {
  const ctx = await startTwoModels({
    claude: [
      buildMessagesStream({ blocks: [{ type: 'text', text: 'Noted.' }], stopReason: 'end_turn' }),
    ],
    chatgpt: [
      buildResponsesStream({
        items: [{ type: 'message', id: 'msg_1', text: 'Forty beans.' }],
        status: 'completed',
      }),
    ],
    renewal: () => ({
      status: 200,
      body: { access_token: 'access-turnip-1', refresh_token: 'refresh-2' },
    }),
  });

  await ctx.you.act('tasks.start', { name: 'Beans', brief: 'Count the beans' });

  await waitFor(() => {
    expect([ctx.claude.length, ctx.chatgpt.length]).toStrictEqual([1, 1]);
  });

  const [claude] = ctx.claude;
  const [chatgpt] = ctx.chatgpt;

  expect({
    claude: [claude?.url, claude?.headers['x-api-key']],
    chatgpt: [
      chatgpt?.url,
      chatgpt?.headers['authorization'],
      chatgpt?.headers['chatgpt-account-id'],
    ],
    renewals: ctx.renewals,
  }).toStrictEqual({
    claude: ['https://api.anthropic.com/v1/messages?beta=true', 'claude-key-leek'],
    chatgpt: [
      'https://chatgpt.com/backend-api/codex/responses',
      'Bearer access-turnip-1',
      undefined,
    ],
    renewals: [
      {
        type: 'application/json',
        body: {
          grant_type: 'refresh_token',
          refresh_token: 'refresh-marrow-1',
          client_id: 'app_EMoamEEZ73f0CkXaXp7hrann',
        },
      },
    ],
  });
});

test.each([
  { thread: 'the conversation', role: 'conversation' },
  { thread: 'a task', role: 'task' },
])(
  'it waits on $thread for a new sign-in, sends nothing meanwhile, and then goes on',
  async (row) => {
    const login = { isEnded: true };

    const ctx = await startTwoModels({
      claude: [],
      chatgpt: [
        buildResponsesStream({
          items: [{ type: 'message', id: 'msg_1', text: 'Forty beans.' }],
          status: 'completed',
        }),
      ],
      renewal: () =>
        login.isEnded
          ? { status: 401, body: { error: { code: 'refresh_token_reused' } } }
          : { status: 200, body: { access_token: 'access-turnip-2' } },
    });

    await ctx.you.act('models.choose', {
      [row.role]: { provider: 'chatgpt-plan', model: 'gpt-6.2-sol' },
    });

    const threadID = await ctx.ask(row.role, 'How many beans?');

    const ended = await waitFor(async () => {
      const entries = await ctx.readTranscript(threadID);

      const last = entries.at(-1);

      invariant(last?.kind === 'request-ended', 'the request ended');

      return last;
    });

    expect(ended.detail['outcome']).toBe('interrupted');
    expect(ended.text).toContain('signed in again');

    // A new message wakes the conversation, and still nothing goes to the provider.
    await ctx.you.act('conversation.post', { text: 'Anything yet?' });

    await waitFor(async () => {
      const read = await ctx.readTranscript('conversation');

      expect(read.map((entry) => entry.kind)).toContain('input');
    });

    const waiting = await ctx.readTranscript(threadID);

    expect([
      ctx.renewals.length,
      waiting.some((entry) => entry.kind === 'turn-ended'),
    ]).toStrictEqual([1, false]);

    login.isEnded = false;

    await ctx.signIn('refresh-marrow-2');

    await waitFor(async () => {
      const entries = await ctx.readTranscript(threadID);

      expect(entries.at(-1)?.kind).toBe('turn-ended');
    });

    expect(ctx.chatgpt[0]?.headers['authorization']).toBe('Bearer access-turnip-2');
  },
);

test('it keeps a copy of each request as it left, and a forget erases the copies that quote the message', async () => {
  const answer = buildMessagesStream({
    blocks: [{ type: 'text', text: 'Noted.' }],
    stopReason: 'end_turn',
  });

  const ctx = await startTwoModels({
    claude: [answer],
    chatgpt: [],
    renewal: () => ({ status: 200, body: {} }),
    copies: { days: 7, bytes: 2_147_483_648 },
  });

  const posted = await ctx.you.act('conversation.post', { text: 'My door code is 4417.' });

  invariant(posted.kind === 'done', 'the message posted');

  const readCopies = async () => {
    const transcript = await ctx.you.act('agent.transcript', { threadID: 'conversation' });

    invariant(transcript.kind === 'done', 'the transcript read');

    return transcript.value.flatMap((entry) => entry.detail['copies'] ?? []);
  };

  await waitFor(async () => {
    const read = await ctx.you.act('conversation.read', {});

    invariant(read.kind === 'done', 'the conversation read');

    expect(read.value).toHaveLength(2);
  });

  const before = await readCopies();
  const copy = await ctx.readFile(String(before[0]));

  invariant(copy.kind === 'read', 'the copy opens');

  await ctx.you.act('conversation.forget', { messageID: posted.value.messageID });

  const after = await readCopies();
  const gone = await ctx.readFile(String(before[0]));

  expect({
    copies: [before.length, after.length],
    body: new TextDecoder().decode(copy.bytes),
    gone: gone.kind,
  }).toStrictEqual({ copies: [1, 0], body: ctx.claude[0]?.body ?? '', gone: 'missing' });
});

test('it sends on every provider with its own address, header and model', async () => {
  const ctx = await startTwoModels({
    claude: [
      buildMessagesStream({ blocks: [{ type: 'text', text: 'Noted.' }], stopReason: 'end_turn' }),
      buildMessagesStream({ blocks: [{ type: 'text', text: 'Noted.' }], stopReason: 'end_turn' }),
      buildResponsesStream({
        items: [{ type: 'message', id: 'msg_1', text: 'Noted.' }],
        status: 'completed',
      }),
    ],
    chatgpt: [],
    renewal: () => ({ status: 200, body: {} }),
  });

  const choices = [
    { provider: 'claude-plan', model: 'claude-haiku-5-5' },
    { provider: 'openrouter', model: 'openai/gpt-6.2-sol' },
    { provider: 'openai-key', model: 'gpt-6.2-sol' },
  ];

  for (const [index, choice] of choices.entries()) {
    await ctx.you.act('models.connect', {
      provider: choice.provider,
      key: `key-for-${choice.provider}`,
    });

    await ctx.you.act('models.choose', { conversation: choice });
    await ctx.you.act('conversation.post', { text: `Message ${String(index)}` });

    await waitFor(async () => {
      const entries = await ctx.readTranscript('conversation');

      expect(entries.filter((entry) => entry.kind === 'turn-ended')).toHaveLength(index + 1);
    });
  }

  expect(
    ctx.claude.map((request) => ({
      url: request.url,
      bearer: request.headers['authorization'],
      key: request.headers['x-api-key'],
      model: JSON.parse(request.body).model,
    })),
  ).toStrictEqual([
    {
      url: 'https://api.anthropic.com/v1/messages?beta=true',
      bearer: 'Bearer key-for-claude-plan',
      key: undefined,
      model: 'claude-haiku-5-5',
    },
    {
      url: 'https://openrouter.ai/api/v1/messages?beta=true',
      bearer: 'Bearer key-for-openrouter',
      key: undefined,
      model: 'openai/gpt-6.2-sol',
    },
    {
      url: 'https://api.openai.com/v1/responses',
      bearer: 'Bearer key-for-openai-key',
      key: undefined,
      model: 'gpt-6.2-sol',
    },
  ]);
});

test('it waits for the provider you disconnect, and goes on when you choose another model', async () => {
  const ctx = await startTwoModels({
    claude: [
      buildMessagesStream({ blocks: [{ type: 'text', text: 'Noted.' }], stopReason: 'end_turn' }),
    ],
    chatgpt: [
      buildResponsesStream({
        items: [{ type: 'message', id: 'msg_1', text: 'On the plan.' }],
        status: 'completed',
      }),
    ],
    renewal: () => ({ status: 200, body: { access_token: 'access-turnip-1' } }),
  });

  await ctx.you.act('models.disconnect', { provider: 'anthropic-key' });
  await ctx.you.act('conversation.post', { text: 'Are you there?' });

  await waitFor(async () => {
    const entries = await ctx.readTranscript('conversation');

    expect(entries.map((entry) => entry.kind)).toContain('input');
  });

  const read = await ctx.you.act('models.read', {});
  const waiting = await ctx.readTranscript('conversation');

  await ctx.you.act('models.choose', {
    conversation: { provider: 'chatgpt-plan', model: 'gpt-6.2-sol' },
  });

  await waitFor(async () => {
    const entries = await ctx.readTranscript('conversation');

    expect(entries.at(-1)?.kind).toBe('turn-ended');
  });

  expect(read).toMatchObject({
    value: { conversation: { waitsFor: "Anthropic API isn't connected." } },
  });

  expect(waiting.some((entry) => entry.kind === 'turn-ended')).toBe(false);
  expect([ctx.claude.length, ctx.chatgpt.length]).toStrictEqual([0, 1]);
});

test('it starts on the model and the key in the settings of the deployment', async () => {
  const ctx = await startTwoModels({
    claude: [
      buildMessagesStream({ blocks: [{ type: 'text', text: 'Noted.' }], stopReason: 'end_turn' }),
    ],
    chatgpt: [],
    renewal: () => ({ status: 200, body: {} }),
    readKey: () => Promise.resolve('key-from-file\n'),
  });

  await ctx.you.act('conversation.post', { text: 'Plant the garlic.' });

  await waitFor(() => {
    expect(ctx.claude.map((request) => request.headers['x-api-key'])).toStrictEqual([
      'key-from-file',
    ]);
  });

  const activity = await ctx.you.act('kernel.activity', {});

  expect(JSON.stringify(activity)).not.toContain('key-from-file');
});
