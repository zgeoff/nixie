import { expect, test } from 'bun:test';
import { createOutsideStorage } from '@heynixie/files/test-utils';
import { field } from '@heynixie/kernel';
import { buildMessagesStream, serveScriptedModelAPI } from '@heynixie/model-provider/test-utils';
import type { ScriptedAnswer } from '@heynixie/model-provider/test-utils';
import type { Guest, SandboxRuntime } from '@heynixie/sandbox';
import { registerTestCleanup, waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { readTestMessages } from '../test-utils/read-test-messages.ts';
import { readTestThread } from '../test-utils/read-test-thread.ts';
import { setupProcessSandboxes } from '../test-utils/setup-process-sandboxes.ts';
import type { InstalledStore } from '../test-utils/write-installed-store.ts';
import { openPublicNetwork } from './open-nixie-host.ts';
import { startModelHost } from './test-utils/start-model-host.ts';

// Each text is the next answer of the model at home, null is one that never comes, and a scripted one
// goes out as it is. The shed, a second provider, gives the other answers.
async function setupTest(
  texts: readonly (string | ScriptedAnswer | null)[],
  shedAnswers: readonly ScriptedAnswer[] = [],
) {
  const processes = setupProcessSandboxes();

  const api = serveScriptedModelAPI(
    texts.map((text) => {
      if (text === null) {
        return { kind: 'stream', events: [{ type: 'ping' }], isHeldOpen: true };
      }

      return typeof text === 'string'
        ? buildMessagesStream({ blocks: [{ type: 'text', text }], stopReason: 'end_turn' })
        : text;
    }),
  );

  registerTestCleanup(api.stop);

  const made: string[] = [];
  const woken: string[] = [];

  // What the next wakes of a sandbox do in place of a real one, in order.
  const wakes: ((guest: Guest | null) => Promise<Guest | null>)[] = [];

  const runtime: SandboxRuntime = {
    ...processes,
    create: (id, spec, answer) => {
      made.push(id);

      return processes.create(id, spec, answer);
    },
    open: async (id, spec, answer) => {
      const guest = await processes.open(id, spec, answer);

      woken.push(id);

      const wake = wakes.shift();

      return wake === undefined ? guest : wake(guest);
    },
  };

  const shed = serveScriptedModelAPI(shedAnswers);

  registerTestCleanup(shed.stop);

  const copies = createOutsideStorage();

  // The origin of each request that reached the network which the start was given.
  const networkOrigins: string[] = [];

  const host = await startModelHost({
    runtime,
    baseURL: api.baseURL,
    shedURL: `${shed.baseURL}/shed`,
    requestCopyStorage: copies.storage,
    openNetwork: (settings) => {
      const network = openPublicNetwork(settings);

      return {
        ...network,
        fetch: (pass, url, init) => {
          networkOrigins.push(new URL(url).origin);

          return network.fetch(pass, url, init);
        },
      };
    },
  });

  const encoder = new TextEncoder();

  return {
    ...host,
    requests: api.requests,
    networkOrigins,

    // The sealed copies of the requests, by request ID.
    copies: copies.held,

    // The body of a request's copy, as the page downloads it.
    downloadCopy: async (requestID: string) => {
      const read = await host.downloads['request-copies']?.readOpened(requestID);

      return read?.kind === 'read' ? new TextDecoder().decode(read.bytes) : null;
    },
    shedRequests: shed.requests,
    shedOrigin: new URL(shed.baseURL).origin,
    made,
    woken,
    wakes,
    probeHeld: processes.probeHeld,

    // Starts nixie on the same runtime, whose guest script takes the request and gives this answer.
    startWithScript: (text: string, store?: InstalledStore) => {
      const frame = {
        request: 0,
        kind: 'answer',
        stop: 'end',
        message: {
          role: 'assistant',
          content: [{ type: 'text', text }],
          source: { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-haiku-5-5' },
        },
      };

      // Each frame is its length in 4 bytes, then its text.
      const script = `
        await Bun.stdin.stream().getReader().read();
        const frame = Buffer.from(${JSON.stringify(JSON.stringify(frame))});
        const length = Buffer.alloc(4);
        length.writeUInt32BE(frame.length);
        process.stdout.write(Buffer.concat([length, frame]));
      `;

      return startModelHost({
        runtime,
        baseURL: api.baseURL,
        readGuestScript: () => Promise.resolve(encoder.encode(script)),
        ...(store === undefined ? {} : { store }),
      });
    },

    // Starts nixie with no model chosen, on the same runtime and shed.
    startNew: () =>
      startModelHost({
        runtime,
        baseURL: api.baseURL,
        shedURL: `${shed.baseURL}/shed`,
        isNew: true,
      }),

    // The thread that last had a message.
    readThread: async () => {
      const thread = await readTestThread(host.you);

      invariant(thread !== null, 'a thread is open');

      return thread;
    },

    // Waits until the thread shows this many messages.
    waitForTexts: (count: number) =>
      waitFor(async () => {
        const read = await host.readTexts();

        expect(read).toHaveLength(count);

        return read;
      }),
  };
}

test('it gives up a sandbox that wakes and starts no guest, and answers from a new one', async () => {
  const ctx = await setupTest(['Sow the peas in March.', 'Plant the onions in April.']);

  await ctx.post('When should I sow the peas?');
  await ctx.waitForTexts(2);

  ctx.wakes.push((guest) => {
    invariant(guest !== null, 'the sandbox is still there');

    return Promise.resolve({
      ...guest,
      spawn: () => Promise.reject(new Error('the sandbox starts no process')),
    });
  });

  await ctx.post('And the onions?');

  await waitFor(async () => {
    const wait = await ctx.readRetryWait();

    expect(wait).toMatchObject({ kind: 'retry-wait', reason: 'sandbox' });
  });

  ctx.clock.advance(30_000);

  const texts = await ctx.waitForTexts(4);

  expect({ last: texts.at(-1), made: ctx.made.length }).toStrictEqual({
    last: 'Plant the onions in April.',
    made: 2,
  });
});

test('it ends a wake that never answers at its limit, and answers after it', async () => {
  const ctx = await setupTest(['Sow the peas in March.', 'Plant the onions in April.']);

  await ctx.post('When should I sow the peas?');
  await ctx.waitForTexts(2);

  ctx.wakes.push(() => new Promise(() => {}));

  await ctx.post('And the onions?');

  await waitFor(() => {
    expect(ctx.woken).toHaveLength(1);
  });

  ctx.clock.advance(120_000);

  await waitFor(async () => {
    const wait = await ctx.readRetryWait();

    expect(wait).toMatchObject({ kind: 'retry-wait', reason: 'sandbox' });
  });

  ctx.clock.advance(30_000);

  const texts = await ctx.waitForTexts(4);

  expect(texts.at(-1)).toBe('Plant the onions in April.');
});

test('it ends a wake that never answers when you interrupt the turn, and answers your next message', async () => {
  const ctx = await setupTest(['Sow the peas in March.', 'Plant the onions in April.']);

  await ctx.post('When should I sow the peas?');
  await ctx.waitForTexts(2);

  ctx.wakes.push(() => new Promise(() => {}));

  await ctx.post('And the leeks?');

  await waitFor(() => {
    expect(ctx.woken).toHaveLength(1);
  });

  const thread = await ctx.readThread();

  await ctx.you.act('agent.interrupt', { threadID: thread.inboxID });

  // Your next message ends the turn too, so it waits until the interrupt has.
  await waitFor(async () => {
    const turns = await ctx.you.act('agent.turns', { threadID: thread.inboxID, sinceMs: 0 });

    invariant(turns.kind === 'done', `the turns read ended ${turns.kind}`);

    expect(turns.value.map((turn) => turn.outcome)).toStrictEqual(['finished', 'interrupted']);
  });

  await ctx.post('And the onions?');

  const texts = await ctx.waitForTexts(5);

  expect(texts.at(-1)).toBe('Plant the onions in April.');
});

test('it runs the new guest script in a kept sandbox after a restart with another one', async () => {
  const ctx = await setupTest([]);
  const before = await ctx.startWithScript('The old script answers.');

  await before.post('Who answers?');

  await waitFor(async () => {
    const texts = await before.readTexts();

    expect(texts).toHaveLength(2);
  });

  await before.stop();

  const after = await ctx.startWithScript('The new script answers.', before.store);

  await after.post('And now?');

  const texts = await waitFor(async () => {
    const read = await after.readTexts();

    expect(read).toHaveLength(4);

    return read;
  });

  // both hosts share a store, and the first one's clean-up removes it
  await after.stop();

  expect({ texts, made: ctx.made.length }).toStrictEqual({
    texts: ['Who answers?', 'The old script answers.', 'And now?', 'The new script answers.'],
    made: 1,
  });
});

test('it starts with the built-in providers and waits for the user to choose a model', async () => {
  const host = await startModelHost({
    runtime: setupProcessSandboxes(),
    baseURL: 'http://127.0.0.1:9',
    isNew: true,
  });

  const read = await host.you.act('models.read', {});

  invariant(read.kind === 'done', `the read ended ${read.kind}`);

  const tasks = read.value.providers.find((provider) => provider.id === 'openai-key')?.purposes;

  expect(tasks?.map((item) => item.id)).toStrictEqual([
    'conversation',
    'activity',
    'call-summary',
    'pictures',
  ]);

  expect({
    connections: read.value.connections,
    providers: read.value.providers.map((provider) => ({
      id: provider.id,
      connect: provider.connect,
    })),
    choice: read.value.conversation.choice,
  }).toStrictEqual({
    connections: [],
    providers: [
      { id: 'claude-plan', connect: 'paste' },
      { id: 'chatgpt-plan', connect: 'code' },
      { id: 'anthropic-key', connect: 'paste' },
      { id: 'openai-key', connect: 'paste' },
      { id: 'openrouter', connect: 'paste' },
      { id: 'gemini', connect: 'paste' },
      { id: 'venice', connect: 'paste' },
      { id: 'xai', connect: 'paste' },
    ],
    choice: null,
  });
});

test('it keeps the refused turn on its original account when the default changes and uses the new choice next turn', async () => {
  const ctx = await setupTest(
    ['Sow the peas in March.'],
    [
      {
        kind: 'error',
        status: 401,
        body: { type: 'error', error: { type: 'authentication_error', message: 'invalid key' } },
      },
      buildMessagesStream({
        blocks: [{ type: 'text', text: 'Try January.' }],
        stopReason: 'end_turn',
      }),
    ],
  );

  await ctx.you.act('models.choose', {
    conversation: {
      connectionID: ctx.account('shed'),
      provider: 'shed',
      model: 'claude-sonnet-5-5',
    },
  });

  await ctx.post('When should I sow the peas?');

  const wait = await waitFor(async () => {
    const previews = await ctx.readPreviews();

    const found = previews.find((preview) => preview.kind === 'model-wait');

    invariant(found !== undefined, 'the turn does not wait yet');

    return found.waitsFor;
  });

  await ctx.you.act('models.choose', {
    conversation: {
      connectionID: ctx.account('home'),
      provider: 'home',
      model: 'claude-haiku-5-5',
    },
  });

  const rotated = await ctx.replace('shed', 'hazel-cedar-apricot', 1);

  invariant(rotated.kind === 'done', rotated.kind);

  const first = await ctx.waitForTexts(2);

  expect(first[1]).toBe('Try January.');

  await ctx.post('And on the balcony?');

  const texts = await ctx.waitForTexts(4);

  expect({ wait, tried: ctx.shedRequests.length, answer: [texts[1], texts[3]] }).toStrictEqual({
    wait: {
      kind: 'model',
      provider: 'shed',
      text: 'The provider refused this key. Check the account.',
    },
    tried: 2,
    answer: ['Try January.', 'Sow the peas in March.'],
  });
});

test('it applies the originating agent’s rule to its own account and use before opening a model request', async () => {
  const ctx = await setupTest(['The path is clear.']);
  const listed = await ctx.you.act('agents.list', {});

  invariant(listed.kind === 'done' && listed.value.defaultAgentID !== null);

  const saved = await ctx.you.act('rules.change', {
    kind: 'write',
    body: {
      name: 'Hold this conversation',
      ruling: 'deny',
      agents: [listed.value.defaultAgentID],
      effects: ['models.step'],
      checks: [
        { arg: 'purpose', op: 'eq', value: 'conversation' },
        { arg: 'connectionID', op: 'eq', value: ctx.account('home') },
      ],
    },
  });

  invariant(saved.kind === 'done', saved.kind);

  await ctx.post('Can we use the path?');

  await waitFor(async () => {
    const previews = await ctx.readPreviews();

    const waiting = previews.find((preview) => preview.kind === 'model-wait');

    expect(waiting?.waitsFor).toMatchObject({
      kind: 'place',
      text: expect.stringContaining('Hold this conversation'),
    });
  });

  expect(ctx.networkOrigins).toStrictEqual([]);

  await ctx.you.act('rules.change', {
    kind: 'retire',
    rule: saved.value.rule,
    base: saved.value.version,
  });

  const texts = await ctx.waitForTexts(2);

  expect(texts[1]).toBe('The path is clear.');
});

test('it says that a rule keeps the turn from its model before the network that the start was given hears of it, and goes on once the rule is gone', async () => {
  const ctx = await setupTest(
    [],
    [
      buildMessagesStream({
        blocks: [{ type: 'text', text: 'Sow the peas in March.' }],
        stopReason: 'end_turn',
      }),
    ],
  );

  await ctx.you.act('models.choose', {
    conversation: {
      connectionID: ctx.account('shed'),
      provider: 'shed',
      model: 'claude-sonnet-5-5',
    },
  });

  const written = await ctx.you.act('rules.change', {
    kind: 'write',
    body: {
      name: 'no shed',
      ruling: 'deny',
      impact: { destinations: [{ kind: 'origin', in: [ctx.shedOrigin] }] },
    },
  });

  invariant(written.kind === 'done', `the rule ended ${written.kind}`);

  await ctx.post('When should I sow the peas?');

  const wait = await waitFor(async () => {
    const previews = await ctx.readPreviews();

    const found = previews.find((preview) => preview.kind === 'model-wait');

    invariant(found !== undefined, 'the turn does not wait yet');

    return found.waitsFor;
  });

  const before = [...ctx.networkOrigins];

  await ctx.you.act('rules.change', {
    kind: 'retire',
    rule: written.value.rule,
    base: written.value.version,
  });

  const texts = await ctx.waitForTexts(2);

  expect({ wait, before, after: ctx.networkOrigins, answer: texts[1] }).toStrictEqual({
    wait: {
      kind: 'place',
      origin: ctx.shedOrigin,
      text: `nixie may not send to ${ctx.shedOrigin}: the rule no shed refuses models.step.`,
    },
    before: [],
    after: [ctx.shedOrigin],
    answer: 'Sow the peas in March.',
  });
});

test('it goes on with a turn whose key was refused once you replace the key in Models', async () => {
  const ctx = await setupTest([
    {
      kind: 'error',
      status: 401,
      body: { type: 'error', error: { type: 'authentication_error', message: 'invalid key' } },
    },
    'Sow the peas in March.',
  ]);

  await ctx.post('When should I sow the peas?');

  await waitFor(async () => {
    const previews = await ctx.readPreviews();

    expect(previews.map((preview) => preview.kind)).toContain('model-wait');
  });

  const connected = await ctx.replace('home', 'orchard-new-key', 1);

  invariant(connected.kind === 'done', `the connection ended ${connected.kind}`);

  const texts = await ctx.waitForTexts(2);

  expect({
    answer: texts[1],
    keys: ctx.requests.map((request) => request.headers['x-api-key']),
  }).toStrictEqual({
    answer: 'Sow the peas in March.',
    keys: ['orchard-secret-key', 'orchard-new-key'],
  });
});

test('it tries each new key once and at once, says that it waits after each refusal, and answers on the first good key', async () => {
  const badKeys = ['bad-key-1', 'bad-key-2'];

  const ctx = await setupTest(
    [],
    [
      ...badKeys.map(() => ({
        kind: 'error' as const,
        status: 401,
        body: { type: 'error', error: { type: 'authentication_error', message: 'invalid key' } },
      })),
      buildMessagesStream({
        blocks: [{ type: 'text', text: 'Sow the peas in March.' }],
        stopReason: 'end_turn',
      }),
    ],
  );

  const fresh = await ctx.startNew();
  const connectionID = await fresh.connect('shed', badKeys[0] ?? 'bad-key-1');

  await fresh.you.act('models.choose', {
    conversation: { connectionID, provider: 'shed', model: 'claude-sonnet-5-5', effort: 'low' },
  });

  await fresh.post('When should I sow the peas?');

  const waits: unknown[] = [];

  for (const [index, key] of badKeys.entries()) {
    if (index > 0) {
      await fresh.replace('shed', key, index);
    }

    const wait = await waitFor(async () => {
      const read = await fresh.you.act('models.read', {});
      const previews = await fresh.readPreviews();

      const shown = previews.find((preview) => preview.kind === 'model-wait');

      invariant(read.kind === 'done', `the read ended ${read.kind}`);
      invariant(ctx.shedRequests.length > index, 'the key was not tried yet');
      invariant(read.value.conversation.waiting !== null, 'the page shows no wait yet');
      invariant(shown !== undefined, 'the thread shows no wait yet');

      return { page: read.value.conversation.waiting, conversation: shown.waitsFor };
    });

    waits.push(wait);
  }

  await fresh.replace('shed', 'good-key', badKeys.length);

  const texts = await waitFor(async () => {
    const read = await fresh.readTexts();

    expect(read).toHaveLength(2);

    return read;
  });

  const text = 'The provider refused this key. Check the account.';

  expect({
    waits,
    texts,
    keys: ctx.shedRequests.map((request) => request.headers['x-api-key']),
  }).toStrictEqual({
    waits: badKeys.map(() => ({
      page: text,
      conversation: { kind: 'model', provider: 'shed', text },
    })),
    texts: ['When should I sow the peas?', 'Sow the peas in March.'],
    keys: [...badKeys, 'good-key'],
  });
});

test('it answers the message that waited once you connect the first model and choose it', async () => {
  const ctx = await setupTest(
    [],
    [
      buildMessagesStream({
        blocks: [{ type: 'text', text: 'Sow the peas in March.' }],
        stopReason: 'end_turn',
      }),
    ],
  );

  const fresh = await ctx.startNew();

  await fresh.post('When should I sow the peas?');

  const connectionID = await fresh.connect('shed', 'a-shed-key');

  await fresh.you.act('models.choose', {
    conversation: { connectionID, provider: 'shed', model: 'claude-sonnet-5-5', effort: 'low' },
  });

  const texts = await waitFor(async () => {
    const read = await fresh.readTexts();

    expect(read).toHaveLength(2);

    return read;
  });

  expect(texts).toStrictEqual(['When should I sow the peas?', 'Sow the peas in March.']);
});

test('it keeps a copy of what it sent to the model even after the message it quotes is forgotten', async () => {
  const ctx = await setupTest(['Sow the peas in March.']);

  await ctx.you.act('models.keep-copies', { forHours: 'always' });

  const messageID = await ctx.post('When should I sow the peas?');

  await ctx.waitForTexts(2);

  const thread = await ctx.readThread();
  const listed = await ctx.you.act('models.read-copies', { threadID: thread.inboxID });

  invariant(listed.kind === 'done', 'the copies were refused');

  const body = await ctx.downloadCopy(listed.value[0]?.requestID ?? '');

  await ctx.you.act('conversation.forget', { messageID });

  await waitFor(() => {
    expect(ctx.copies.size).toBe(1);
  });

  expect({ count: listed.value.length, body }).toStrictEqual({
    count: 1,
    body: ctx.requests[0]?.body ?? '',
  });
});

test('it shows a saved reply request with the same bytes the provider received and the draft previewed', async () => {
  const ctx = await setupTest(['Morning.', 'Use the narrow row.']);

  await ctx.post('Good morning.');
  await ctx.waitForTexts(2);

  const thread = await ctx.readThread();
  const choices = await ctx.you.act('instructions.list', {});

  invariant(
    choices.kind === 'done' && typeof choices.value.selection?.defaultAgentID === 'string',
    'the prompt editor has an agent',
  );

  const draft = { prompt: 'instructions', version: null, body: 'Start with the narrow rows.' };

  const preview = await ctx.you.act('instructions.render', {
    agentID: choices.value.selection.defaultAgentID,
    threadID: thread.threadID,
    draft,
  });

  const saved = await ctx.you.act('instructions.edit', draft);

  invariant(preview.kind === 'done' && saved.kind === 'done', 'the draft was previewed and saved');

  await ctx.you.act('models.keep-copies', { forHours: 'always' });
  await ctx.post('Which row should I weed?');
  await ctx.waitForTexts(4);

  const messages = await readTestMessages(ctx.you);

  invariant(messages.kind === 'done', 'the thread can be read');

  const reply = messages.value.at(-1);

  invariant(reply, 'the thread has a reply');

  const messageID = field.id('threads.message').parse(reply.messageID);

  const read = await ctx.you.act('models.inspect-reply', { messageID });

  invariant(
    read.kind === 'done' && read.value.body !== null,
    'the reply has an inspectable request',
  );

  const systemBlock = z.object({ text: z.string() });
  const providerRequest = z.object({ system: z.union([z.string(), z.array(systemBlock)]) });
  const request = providerRequest.parse(JSON.parse(read.value.body));

  const system =
    typeof request.system === 'string'
      ? request.system
      : request.system.map((block) => block.text).join('');

  expect({
    source: read.value.source,
    providerBytesMatch: read.value.body === ctx.requests[1]?.body,
    previewMatches: system === preview.value.system,
    promptLogged: ctx.logLines.some((line) => line.includes(draft.body)),
  }).toStrictEqual({
    source: 'copy',
    providerBytesMatch: true,
    previewMatches: true,
    promptLogged: false,
  });
});

test('it keeps the copy that quotes a reply once the reply is forgotten', async () => {
  const ctx = await setupTest(['Sow the peas in March.', 'Plant the onions in April.']);

  await ctx.post('When should I sow the peas?');
  await ctx.waitForTexts(2);
  await ctx.you.act('models.keep-copies', { forHours: 'always' });
  await ctx.post('And the onions?');
  await ctx.waitForTexts(4);

  const kept = ctx.copies.size;

  const read = await readTestMessages(ctx.you);

  invariant(read.kind === 'done', 'the read was refused');

  await ctx.you.act('conversation.forget', { messageID: read.value[1]?.messageID ?? '' });

  await waitFor(() => {
    expect({ kept, left: ctx.copies.size }).toStrictEqual({ kept: 1, left: 1 });
  });
});
