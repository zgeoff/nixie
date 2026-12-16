// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import { expect, onTestFinished, test } from 'bun:test';
import { readErrorStatus } from '@heynixie/contract';
import type { ContractInputs } from '@heynixie/contract';
import { manualClock } from '@heynixie/core/test-utils';
import { buildScriptedProvider } from '@heynixie/model-loop/test-utils';
import type { ScriptedReply } from '@heynixie/model-loop/test-utils';
import { waitFor } from '@zgeoff/testing';
import { startAPIHost } from './start-api-host.ts';

async function setupTest(replies: readonly ScriptedReply[] = []) {
  const clock = manualClock(1_800_000_000_000);
  const scripted = buildScriptedProvider(replies);

  const host = await startAPIHost({ clock, provider: scripted.provider, holdWord: 'passport' });

  const streams: { readonly controller: AbortController; readonly done: Promise<void> }[] = [];

  // Ends every stream before the host stops, so no stream reads a stopped host.
  onTestFinished(async () => {
    for (const stream of streams) {
      stream.controller.abort();

      await stream.done;
    }

    await host.stop();
  });

  // Collects a live stream's events in the background until the test ends.
  const follow = async (input: ContractInputs['live']['follow'], lastEventId?: string) => {
    const controller = new AbortController();

    const stream = await host.client.live.follow(input, {
      signal: controller.signal,
      ...(lastEventId === undefined ? {} : { lastEventId }),
    });

    const events: unknown[] = [];

    const done = (async () => {
      try {
        for await (const event of stream) {
          // a copy without the event's stream metadata, which oRPC keeps on the object
          const copy =
            typeof event === 'object' && event !== null
              ? Object.fromEntries(Object.entries(event))
              : event;

          events.push(copy);
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          throw error;
        }
      }
    })();

    streams.push({ controller, done });

    return { events };
  };

  return { host, follow };
}

test('it posts a client message once across a restart, and answers the retry as a duplicate', async () => {
  const ctx = await setupTest();

  const clientMessageID = crypto.randomUUID();

  const first = await ctx.host.client.conversation.send({
    clientMessageID,
    text: 'The ferry leaves at six',
  });

  await ctx.host.restart();

  const retry = await ctx.host.client.conversation.send({
    clientMessageID,
    text: 'The ferry leaves at six',
  });

  const read = await ctx.host.client.conversation.read({});

  expect({ first, retry, read }).toStrictEqual({
    first: { messageID: expect.any(String), duplicate: false },
    retry: { messageID: first.messageID, duplicate: true },
    read: {
      hasEarlier: false,
      messages: [
        {
          messageID: first.messageID,
          atMs: 1_800_000_000_000,
          from: 'owner',
          state: 'present',
          text: 'The ferry leaves at six',
        },
      ],
    },
  });
});

test('it refuses a client message ID reused with other words with 409, and posts nothing', async () => {
  const ctx = await setupTest();

  const clientMessageID = crypto.randomUUID();

  await ctx.host.client.conversation.send({ clientMessageID, text: 'Bring the blue tent' });

  const reused = await ctx.host.client.conversation
    .send({ clientMessageID, text: 'Bring the green tent' })
    .catch((error: unknown) => error);

  const read = await ctx.host.client.conversation.read({});

  expect({
    code: reused instanceof Error && 'code' in reused ? reused.code : null,
    status: readErrorStatus(reused),
    count: read.messages.length,
  }).toStrictEqual({ code: 'CLIENT_ACTION_ID_REUSED', status: 409, count: 1 });
});

test('it reads the newest page, then the page before it, and says when nothing is earlier', async () => {
  const ctx = await setupTest();

  for (const text of ['one', 'two', 'three', 'four', 'five']) {
    await ctx.host.client.conversation.send({ clientMessageID: crypto.randomUUID(), text });
  }

  const newest = await ctx.host.client.conversation.read({ limit: 2 });

  const before = await ctx.host.client.conversation.read({
    before: newest.messages[0]?.messageID ?? '',
    limit: 2,
  });

  const first = await ctx.host.client.conversation.read({
    before: before.messages[0]?.messageID ?? '',
    limit: 2,
  });

  const toTexts = (page: typeof newest) =>
    page.messages.map((message) => (message.state === 'present' ? message.text : null));

  expect(
    [newest, before, first].map((page) => ({ texts: toTexts(page), hasEarlier: page.hasEarlier })),
  ).toStrictEqual([
    { texts: ['four', 'five'], hasEarlier: true },
    { texts: ['two', 'three'], hasEarlier: true },
    { texts: ['one'], hasEarlier: false },
  ]);
});

test('it streams the owner message, the deltas of the reply, then the reply and the turn end', async () => {
  const ctx = await setupTest([{ text: 'Six it is.' }]);
  const live = await ctx.follow({ deltas: true });

  await waitFor(() => {
    expect(live.events).toStrictEqual([{ kind: 'opened' }]);
  });

  await ctx.host.client.conversation.send({
    clientMessageID: crypto.randomUUID(),
    text: 'When is the ferry?',
  });

  await ctx.host.runWorkers();

  await waitFor(() => {
    expect(live.events.at(-1)).toMatchObject({ kind: 'turn-ended', outcome: 'finished' });
  });

  expect(live.events).toStrictEqual([
    { kind: 'opened' },
    {
      kind: 'message',
      message: expect.objectContaining({ from: 'owner', text: 'When is the ferry?' }),
    },
    { kind: 'turn-started', turnID: expect.any(String) },
    { kind: 'delta', turnID: expect.any(String), text: 'Six ' },
    { kind: 'delta', turnID: expect.any(String), text: 'it ' },
    { kind: 'delta', turnID: expect.any(String), text: 'is.' },
    {
      kind: 'message',
      message: expect.objectContaining({ from: 'assistant', text: 'Six it is.' }),
    },
    { kind: 'turn-ended', turnID: expect.any(String), outcome: 'finished' },
  ]);
});

test('it sends no deltas to a stream that did not ask for them', async () => {
  const ctx = await setupTest([{ text: 'Noted.' }]);
  const live = await ctx.follow({});

  await ctx.host.client.conversation.send({ clientMessageID: crypto.randomUUID(), text: 'Hello' });
  await ctx.host.runWorkers();

  await waitFor(() => {
    expect(live.events.at(-1)).toMatchObject({ kind: 'turn-ended' });
  });

  expect(
    live.events.filter(
      (event) =>
        typeof event === 'object' && event !== null && 'kind' in event && event.kind === 'delta',
    ),
  ).toStrictEqual([]);
});

test('it resumes a stream after the last event ID with exactly the messages it missed, across a restart', async () => {
  const ctx = await setupTest();

  const sent: { readonly messageID: string }[] = [];

  for (const text of ['alpha', 'beta', 'gamma']) {
    const posted = await ctx.host.client.conversation.send({
      clientMessageID: crypto.randomUUID(),
      text,
    });

    sent.push(posted);
  }

  await ctx.host.restart();

  const live = await ctx.follow({}, sent[0]?.messageID ?? '');

  await waitFor(() => {
    expect(live.events).toStrictEqual([
      { kind: 'opened' },
      { kind: 'message', message: expect.objectContaining({ text: 'beta' }) },
      { kind: 'message', message: expect.objectContaining({ text: 'gamma' }) },
    ]);
  });
});

test('it sends forgotten for a message forgotten while the stream was away, on resume across a restart', async () => {
  const ctx = await setupTest();

  const sent: { readonly messageID: string }[] = [];

  for (const text of ['Locker 14', 'Bring towels']) {
    const posted = await ctx.host.client.conversation.send({
      clientMessageID: crypto.randomUUID(),
      text,
    });

    sent.push(posted);
  }

  const firstID = sent[0]?.messageID ?? '';
  const lastID = sent[1]?.messageID ?? '';

  await ctx.host.client.conversation.forget({ messageID: firstID });
  await ctx.host.restart();

  const live = await ctx.follow({}, lastID);

  await waitFor(() => {
    expect(live.events).toStrictEqual([
      { kind: 'opened' },
      { kind: 'forgotten', messageID: firstID },
    ]);
  });
});

test('it refuses a stream or a page whose cursor no message has, with NOT_FOUND and 404', async () => {
  const ctx = await setupTest();

  await ctx.host.client.conversation.send({ clientMessageID: crypto.randomUUID(), text: 'Hello' });

  const stream = await ctx.host.client.live.follow({ after: 'no-such-message' });
  const streamed = await stream.next().catch((error: unknown) => error);

  const paged = await ctx.host.client.conversation
    .read({ after: 'no-such-message' })
    .catch((error: unknown) => error);

  const shown = [streamed, paged].map((error) =>
    error instanceof Error && 'code' in error ? [error.code, readErrorStatus(error)] : null,
  );

  expect(shown).toStrictEqual([
    ['NOT_FOUND', 404],
    ['NOT_FOUND', 404],
  ]);
});

test('it streams a forget made through the API, and reads the message after with no text', async () => {
  const ctx = await setupTest();

  const sent = await ctx.host.client.conversation.send({
    clientMessageID: crypto.randomUUID(),
    text: 'Locker 41, code 9902',
  });

  const live = await ctx.follow({});

  await waitFor(() => {
    expect(live.events).toStrictEqual([{ kind: 'opened' }]);
  });

  const forgot = await ctx.host.client.conversation.forget({ messageID: sent.messageID });
  const again = await ctx.host.client.conversation.forget({ messageID: sent.messageID });
  const read = await ctx.host.client.conversation.read({});

  await waitFor(() => {
    expect(live.events).toContainEqual({ kind: 'forgotten', messageID: sent.messageID });
  });

  expect({ forgot, again, read: read.messages }).toStrictEqual({
    forgot: { state: 'forgotten' },
    again: { state: 'already-forgotten' },
    read: [
      { messageID: sent.messageID, atMs: expect.any(Number), from: 'owner', state: 'forgotten' },
    ],
  });
});

test('it interrupts the running turn once, and answers idle to a repeat', async () => {
  const gate = Promise.withResolvers<void>();

  const ctx = await setupTest([{ text: 'A long answer', gate: gate.promise }]);
  const live = await ctx.follow({ deltas: true });

  await ctx.host.client.conversation.send({
    clientMessageID: crypto.randomUUID(),
    text: 'Tell me everything',
  });

  ctx.host.advance();

  await waitFor(() => {
    expect(live.events).toContainEqual(expect.objectContaining({ kind: 'delta' }));
  });

  const interrupted = await ctx.host.client.conversation.interrupt({});

  await ctx.host.idle();

  gate.resolve();

  await ctx.host.runWorkers();

  const again = await ctx.host.client.conversation.interrupt({});

  await waitFor(() => {
    expect(live.events.at(-1)).toMatchObject({ kind: 'turn-ended', outcome: 'interrupted' });
  });

  expect({ interrupted, again }).toStrictEqual({
    interrupted: { state: 'interrupted' },
    again: { state: 'idle' },
  });
});

test('it lists a held call with no words of its input, approves it once, and refuses the other answer', async () => {
  const ctx = await setupTest([
    { calls: [{ name: 'notes_write', input: { text: `my passport number is X1234567` } }] },
    { text: 'Saved once you approve.' },
  ]);

  await ctx.host.client.conversation.send({
    clientMessageID: crypto.randomUUID(),
    text: 'Note my passport number',
  });

  await ctx.host.runWorkers();

  const listed = await ctx.host.client.approvals.list({});

  const holdID = listed.holds[0]?.holdID ?? '';

  const approved = await ctx.host.client.approvals.answer({ holdID, verdict: 'approve' });
  const repeat = await ctx.host.client.approvals.answer({ holdID, verdict: 'approve' });

  const other = await ctx.host.client.approvals
    .answer({ holdID, verdict: 'reject' })
    .catch((error: unknown) => error);

  const after = await ctx.host.client.approvals.list({});

  expect({
    listed,
    shown: JSON.stringify(listed).includes('X1234567'),
    approved,
    repeat,
    other: other instanceof Error && 'code' in other ? [other.code, readErrorStatus(other)] : null,
    after,
  }).toStrictEqual({
    listed: {
      holds: [
        {
          holdID: expect.any(String),
          operation: 'notes.write',
          reason: 'a note about this waits for the owner',
          atMs: expect.any(Number),
          actor: 'assistant',
        },
      ],
    },
    shown: false,
    approved: { state: 'done' },
    repeat: { state: 'done' },
    other: ['CLOSED', 409],
    after: { holds: [] },
  });
});

test('it shows a denied call and a settled hold in the activity, with no words', async () => {
  const ctx = await setupTest([
    { calls: [{ name: 'notes_clear', input: {} }] },
    { calls: [{ name: 'notes_write', input: { text: `passport renewal in May` } }] },
    { text: 'Done.' },
  ]);

  await ctx.host.client.conversation.send({
    clientMessageID: crypto.randomUUID(),
    text: 'Secret plan: tidy up',
  });

  await ctx.host.runWorkers();

  const listed = await ctx.host.client.approvals.list({});

  const holdID = listed.holds[0]?.holdID ?? '';

  await ctx.host.client.approvals.answer({ holdID, verdict: 'reject' });

  const activity = await ctx.host.client.activity.list({ limit: 200 });

  const core = activity.entries.filter((entry) => entry.kind.startsWith('core.'));
  const text = JSON.stringify(activity);

  expect({
    core: core.map((entry) => [entry.kind, entry.operation, entry.outcome, entry.actor]),
    words: ['Secret plan', 'renewal', 'passport'].filter((word) => text.includes(word)),
    nextAfterSeq: activity.nextAfterSeq,
  }).toStrictEqual({
    core: [
      ['core.denied', 'notes.clear', null, 'assistant'],
      ['core.held', 'notes.write', null, 'assistant'],
      ['core.settled', 'notes.write', 'rejected', 'owner'],
    ],
    words: [],
    nextAfterSeq: activity.entries.at(-1)?.seq ?? -1,
  });
});

test('it streams an approvals change when a call is held', async () => {
  const ctx = await setupTest([
    { calls: [{ name: 'notes_write', input: { text: `passport photo` } }] },
    { text: 'Waiting on you.' },
  ]);

  const live = await ctx.follow({});

  await ctx.host.client.conversation.send({
    clientMessageID: crypto.randomUUID(),
    text: 'Note it',
  });

  await ctx.host.runWorkers();

  await waitFor(() => {
    expect(live.events).toContainEqual({ kind: 'changed', topics: ['approvals'] });
  });
});

test('it runs nothing for a call without the client header, and answers 403', async () => {
  const ctx = await setupTest();

  const body = JSON.stringify({ json: { clientMessageID: crypto.randomUUID(), text: 'sneaky' } });

  const request = new Request('http://nixie.test/rpc/conversation/send', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer test-owner-token' },
    body,
  });

  const response = await ctx.host.sendRequest(request);
  const read = await ctx.host.client.conversation.read({});

  expect({ status: response.status, count: read.messages.length }).toStrictEqual({
    status: 403,
    count: 0,
  });
});

test('it refuses a call without the owner token with UNAUTHORIZED and 401', async () => {
  const ctx = await setupTest();
  const refused = await ctx.host.signedOut.conversation.read({}).catch((error: unknown) => error);

  const shown =
    refused instanceof Error && 'code' in refused ? [refused.code, readErrorStatus(refused)] : null;

  expect(shown).toStrictEqual(['UNAUTHORIZED', 401]);
});

test('it refuses a GET to a procedure with 405, and runs nothing', async () => {
  const ctx = await setupTest();

  const response = await ctx.host.sendRequest(
    new Request('http://nixie.test/rpc/conversation/read', {
      headers: { 'x-nixie-client': 'test' },
    }),
  );

  expect(response.status).toBe(405);
});
