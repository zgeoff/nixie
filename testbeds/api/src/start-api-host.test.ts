import { expect, onTestFinished, test } from 'bun:test';
import type { APIPorts } from '@heynixie/api';
import { readErrorStatus } from '@heynixie/contract';
import type { ContractInputs } from '@heynixie/contract';
import { manualClock } from '@heynixie/core/test-utils';
import { buildScriptedProvider } from '@heynixie/model-loop/test-utils';
import type { ScriptedReply } from '@heynixie/model-loop/test-utils';
import { isRecord } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { startAPIHost } from './start-api-host.ts';

async function setupTest(
  replies: readonly ScriptedReply[] = [],
  presentHold?: APIPorts['presentHold'],
) {
  const clock = manualClock(1_800_000_000_000);
  const scripted = buildScriptedProvider(replies);

  const host = await startAPIHost({
    clock,
    provider: scripted.provider,
    holdWord: 'passport',
    ...(presentHold === undefined ? {} : { presentHold }),
  });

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

  return { host, follow, clock };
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
    forgot: { state: 'forgotten', sources: [] },
    again: { state: 'already-forgotten', sources: [] },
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

test("it lists the assistant's memory changes as notices, undoes one once, and refuses one changed since", async () => {
  const ctx = await setupTest();
  const kept = await ctx.host.rememberAsAssistant('The greenhouse key hangs by the back door');
  const moved = await ctx.host.rememberAsAssistant('Water the ferns on Thursdays');

  invariant(kept.kind === 'done' && kept.value.kind === 'written', 'the first remember failed');
  invariant(moved.kind === 'done' && moved.value.kind === 'written', 'the second remember failed');

  const keptID = kept.value.itemID;
  const movedID = moved.value.itemID;

  const edited = await ctx.host.editAsAssistant(movedID, 1, 'Water the ferns on Fridays');
  const listed = await ctx.host.client.memory.notices({});

  const keptNotice = listed.notices.find((notice) => notice.itemID === keptID);

  const movedNotice = listed.notices.find(
    (notice) => notice.itemID === movedID && notice.change === 'remembered',
  );

  const undone = await ctx.host.client.memory.undo({ notice: keptNotice?.noticeID ?? '' });
  const repeat = await ctx.host.client.memory.undo({ notice: keptNotice?.noticeID ?? '' });

  const stale = await ctx.host.client.memory
    .undo({ notice: movedNotice?.noticeID ?? '' })
    .catch((error: unknown) => error);

  const unknown = await ctx.host.client.memory
    .undo({ notice: 'no-such-notice' })
    .catch((error: unknown) => error);

  const after = await ctx.host.client.memory.notices({});

  expect({
    edited: edited.kind,
    listed: listed.notices.map((notice) => [notice.actor, notice.change, notice.text, notice.undo]),
    undone,
    repeat,
    stale: stale instanceof Error && 'code' in stale ? [stale.code, readErrorStatus(stale)] : null,
    unknown:
      unknown instanceof Error && 'code' in unknown
        ? [unknown.code, readErrorStatus(unknown)]
        : null,
    after: after.notices.find((notice) => notice.noticeID === keptNotice?.noticeID)?.undo,
  }).toStrictEqual({
    edited: 'done',
    listed: [
      ['assistant', 'edited', 'Water the ferns on Fridays', 'available'],
      ['assistant', 'remembered', 'Water the ferns on Thursdays', 'changed-since'],
      ['assistant', 'remembered', 'The greenhouse key hangs by the back door', 'available'],
    ],
    undone: { itemID: keptID, version: expect.any(Number) },
    repeat: undone,
    stale: ['STALE_VERSION', 409],
    unknown: ['NOT_FOUND', 404],
    after: 'undone',
  });
});

test('it shows a sent file on its message, serves only an image as itself, and forgets the run on request', async () => {
  const ctx = await setupTest();

  const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

  const chart = await ctx.host.sendCodeFile('chart.png', pngBytes, 'Seedling heights this week');

  const page = await ctx.host.sendCodeFile(
    'report.html',
    new TextEncoder().encode('<p>garden report</p>'),
    '',
  );

  const read = await ctx.host.client.conversation.read({});

  const sent = read.messages.flatMap((message) =>
    message.state === 'present' && message.file !== undefined ? [message] : [],
  );

  const png = await ctx.host.client.files.read({ file: chart.file });
  const html = await ctx.host.client.files.read({ file: page.file });
  const pngBuffer = await png.arrayBuffer();

  const pngContent = new Uint8Array(pngBuffer);

  const forgot = await ctx.host.client.conversation.forget({ messageID: sent[0]?.messageID ?? '' });
  const kept = await ctx.host.client.files.read({ file: chart.file });
  const forgotRun = await ctx.host.client.files.forgetRun({ run: chart.run });

  const gone = await ctx.host.client.files
    .read({ file: chart.file })
    .catch((error: unknown) => error);

  const again = await ctx.host.client.files
    .forgetRun({ run: chart.run })
    .catch((error: unknown) => error);

  expect({
    sent: sent.map((message) => ({ text: message.text, file: message.file })),
    png: [png.type, png.name, pngContent],
    html: [html.type, html.name],
    forgot,
    kept: kept.size,
    forgotRun,
    gone: gone instanceof Error && 'code' in gone ? [gone.code, readErrorStatus(gone)] : null,
    again: again instanceof Error && 'code' in again ? [again.code, readErrorStatus(again)] : null,
  }).toStrictEqual({
    sent: [
      {
        text: 'Seedling heights this week',
        file: { file: chart.file, name: 'chart.png', bytes: 11, mediaType: 'image/png' },
      },
      {
        text: '',
        file: { file: page.file, name: 'report.html', bytes: 20, mediaType: expect.any(String) },
      },
    ],
    png: ['image/png', 'chart.png', pngBytes],
    html: ['application/octet-stream', 'report.html'],
    forgot: { state: 'forgotten', sources: [{ sender: 'code', type: 'code-run', id: chart.run }] },
    kept: 11,
    forgotRun: { state: 'forgotten' },
    gone: ['FILE_NOT_FOUND', 404],
    again: ['NOT_FOUND', 404],
  });
});

test('it streams a forgotten event for each message a run forget takes, and leaves other messages', async () => {
  const ctx = await setupTest();
  const chart = await ctx.host.sendCodeFile('chart.png', new Uint8Array([1, 2]), 'Rainfall');
  const other = await ctx.host.sendCodeFile('plan.txt', new Uint8Array([3]), 'Bed plan');
  const read = await ctx.host.client.conversation.read({});

  const sentID = (file: string) =>
    read.messages.find((message) => message.state === 'present' && message.file?.file === file)
      ?.messageID;

  const live = await ctx.follow({});

  await waitFor(() => {
    expect(live.events).toStrictEqual([{ kind: 'opened' }]);
  });

  await ctx.host.client.files.forgetRun({ run: chart.run });

  await waitFor(() => {
    expect(live.events).toContainEqual({ kind: 'changed', topics: ['activity'] });
  });

  expect({
    forgotten: live.events.filter((event) => isRecord(event) && event['kind'] === 'forgotten'),
    other: sentID(other.file),
  }).toStrictEqual({
    forgotten: [{ kind: 'forgotten', messageID: sentID(chart.file) }],
    other: expect.any(String),
  });
});

test('it answers STOPPED, not CARD_STALE, and settles nothing when a card is drawn while nixie stops', async () => {
  const ctx = await setupTest([], () => Promise.resolve({ kind: 'stopped' }));
  const held = await ctx.host.writeNoteForTask({}, 'the passport photo is in the drawer');
  const listed = await ctx.host.client.approvals.list({}).catch((error: unknown) => error);

  const answered = await ctx.host.client.approvals
    .answer({
      holdID: held.kind === 'held' ? held.holdID : '',
      verdict: 'approve',
      cardHash: 'shown',
    })
    .catch((error: unknown) => error);

  const settled = ctx.host.history().filter((event) => event.kind === 'core.settled');

  expect({
    held: held.kind,
    listed: readErrorStatus(listed),
    answered: readErrorStatus(answered),
    settled,
  }).toStrictEqual({ held: 'held', listed: 503, answered: 503, settled: [] });
});

test('it names the task and job that asked for a held call, from the call and not its input', async () => {
  const ctx = await setupTest();

  const held = await ctx.host.writeNoteForTask(
    { taskID: 'task-seedlings', jobID: 'job-weekly-check' },
    'the passport renewal form is in the shed',
  );

  const listed = await ctx.host.client.approvals.list({});

  expect({
    held: held.kind,
    asked: listed.holds.map((hold) => [hold.operation, hold.actor, hold.context]),
  }).toStrictEqual({
    held: 'held',
    asked: [
      [
        'notes.write',
        'assistant',
        { taskID: 'task-seedlings', taskName: null, jobID: 'job-weekly-check' },
      ],
    ],
  });
});

test('it lists a held call with its feature card, approves it once, and refuses the other answer', async () => {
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
  const cardHash = listed.holds[0]?.cardHash ?? '';

  const approved = await ctx.host.client.approvals.answer({ holdID, verdict: 'approve', cardHash });
  const repeat = await ctx.host.client.approvals.answer({ holdID, verdict: 'approve', cardHash });

  const other = await ctx.host.client.approvals
    .answer({ holdID, verdict: 'reject', cardHash })
    .catch((error: unknown) => error);

  const after = await ctx.host.client.approvals.list({});

  expect({
    listed,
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
          cardHash: expect.any(String),
          context: { taskID: null, taskName: null, jobID: null },
          card: {
            sentence: 'Write a note',
            fields: [{ label: 'Text', value: 'my passport number is X1234567' }],
            approveLabel: 'Write note',
          },
        },
      ],
    },
    approved: { state: 'done' },
    repeat: { state: 'done' },
    other: ['CLOSED', 409],
    after: { holds: [] },
  });
});

test('it cuts a card to the contract limits, so no long raw input reaches the owner whole', async () => {
  const ctx = await setupTest([
    {
      calls: [{ name: 'notes_write', input: { text: `passport ${'x'.repeat(600)} tail-marker` } }],
    },
    { text: 'Waiting on you.' },
  ]);

  await ctx.host.client.conversation.send({
    clientMessageID: crypto.randomUUID(),
    text: 'Note it',
  });

  await ctx.host.runWorkers();

  const listed = await ctx.host.client.approvals.list({});

  const value = listed.holds[0]?.card?.fields[0]?.value ?? '';

  expect({ length: value.length, cut: value.endsWith('…') }).toStrictEqual({
    length: 500,
    cut: true,
  });

  expect(JSON.stringify(listed)).not.toContain('tail-marker');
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
  const cardHash = listed.holds[0]?.cardHash ?? '';

  await ctx.host.client.approvals.answer({ holdID, verdict: 'reject', cardHash });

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

test('it names the operation of an allowed tool call in the activity across a restart, with no words', async () => {
  const ctx = await setupTest([
    { calls: [{ name: 'notes_write', input: { text: 'Gate code 4471 for the allotment' } }] },
    { text: 'Noted.' },
  ]);

  await ctx.host.client.conversation.send({
    clientMessageID: crypto.randomUUID(),
    text: 'Keep the allotment gate code',
  });

  await ctx.host.runWorkers();
  await ctx.host.restart();

  const activity = await ctx.host.client.activity.list({ limit: 200 });

  const calls = activity.entries.filter((entry) => entry.kind.startsWith('loop.call-'));
  const turnEnds = activity.entries.filter((entry) => entry.kind === 'loop.turn-ended');
  const text = JSON.stringify(activity);

  expect({
    calls: calls.map((entry) => [entry.kind, entry.operation, entry.outcome, entry.actor]),
    turnEnds: turnEnds.map((entry) => entry.outcome),
    words: ['Gate code', '4471', 'allotment'].filter((word) => text.includes(word)),
  }).toStrictEqual({
    calls: [
      ['loop.call-input', null, null, 'system'],
      ['loop.call-started', 'notes.write', null, 'system'],
      ['loop.call-ended', null, 'done', 'system'],
    ],
    turnEnds: ['finished'],
    words: [],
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
    headers: { 'content-type': 'application/json', authorization: `Bearer ${ctx.host.token}` },
    body,
  });

  const response = await ctx.host.sendRequest(request);
  const read = await ctx.host.client.conversation.read({});

  expect({ status: response.status, count: read.messages.length }).toStrictEqual({
    status: 403,
    count: 0,
  });
});

test('it refuses a call without a session token with UNAUTHORIZED and 401', async () => {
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

test('it finds, reads, retires, restores, pins and forgets a memory item through its own checks', async () => {
  const ctx = await setupTest();

  const remembered = await ctx.host.callAsOwner('memory.remember', {
    text: 'The spare key is in the blue pot',
    subject: 'owner',
    eventIDs: [],
    untilMs: null,
    isPinned: false,
    gist: 'where the spare key is',
    topic: 'home/keys',
    triggers: [],
  });

  invariant(
    remembered.kind === 'done' &&
      isRecord(remembered.value) &&
      typeof remembered.value['itemID'] === 'string',
    'the item was not remembered',
  );

  const item = remembered.value['itemID'];

  const found = await ctx.host.client.memory.find({ query: 'spare key' });
  const retired = await ctx.host.client.memory.retire({ item, version: 1 });

  const twice = await ctx.host.client.memory
    .retire({ item, version: retired.version })
    .catch((error: unknown) => error);

  const stale = await ctx.host.client.memory
    .restore({ item, version: retired.version + 1 })
    .catch((error: unknown) => error);

  const restored = await ctx.host.client.memory.restore({ item, version: retired.version });

  const pinned = await ctx.host.client.memory.pin({
    item,
    version: restored.version,
    isPinned: true,
  });

  const read = await ctx.host.client.memory.read({ item });
  const forgot = await ctx.host.client.memory.forget({ item, version: pinned.version });
  const gone = await ctx.host.client.memory.read({ item }).catch((error: unknown) => error);

  const toShown = [twice, stale, gone].map((error) =>
    error instanceof Error && 'code' in error ? [error.code, readErrorStatus(error)] : null,
  );

  expect({
    found: found.items.map((match) => match.text),
    pinned: read.isPinned,
    history: read.history.map((version) => [version.version, version.isRemoved]),
    forgot,
    errors: toShown,
  }).toStrictEqual({
    found: ['The spare key is in the blue pot'],
    pinned: true,
    history: [[1, false]],
    forgot: { itemID: item },
    errors: [
      ['WRONG_STATE', 409],
      ['STALE_VERSION', 409],
      ['NOT_FOUND', 404],
    ],
  });
});

test("it answers UNTIL_PASSED with memory's reason for a restore of an item whose end time passed", async () => {
  const ctx = await setupTest();

  const remembered = await ctx.host.callAsOwner('memory.remember', {
    text: 'The plumber visits on Tuesday',
    subject: 'owner',
    eventIDs: [],
    untilMs: ctx.clock.now() + 60_000,
    isPinned: false,
    gist: 'The plumber visits on Tuesday',
    topic: 'home',
    triggers: [],
  });

  invariant(
    remembered.kind === 'done' &&
      isRecord(remembered.value) &&
      typeof remembered.value['itemID'] === 'string',
    'the item was not remembered',
  );

  const item = remembered.value['itemID'];

  await ctx.host.client.memory.retire({ item, version: 1 });

  ctx.clock.advance(120_000);

  const refused = await ctx.host.client.memory
    .restore({ item, version: 1 })
    .catch((error: unknown) => error);

  const shown =
    refused instanceof Error && 'code' in refused && 'data' in refused
      ? [refused.code, readErrorStatus(refused), refused.data]
      : null;

  expect(shown).toStrictEqual([
    'UNTIL_PASSED',
    409,
    { reason: expect.stringContaining('has passed its end time; edit until first') },
  ]);
});

test('it finds only active memory items, and reads a retired one by its ID', async () => {
  const ctx = await setupTest();

  const remembered = await ctx.host.callAsOwner('memory.remember', {
    text: 'The old wifi password was on the fridge',
    subject: 'owner',
    eventIDs: [],
    untilMs: null,
    isPinned: false,
    gist: 'The old wifi password was on the fridge',
    topic: 'home',
    triggers: [],
  });

  invariant(
    remembered.kind === 'done' &&
      isRecord(remembered.value) &&
      typeof remembered.value['itemID'] === 'string',
    'the item was not remembered',
  );

  const item = remembered.value['itemID'];

  await ctx.host.client.memory.retire({ item, version: 1 });

  const found = await ctx.host.client.memory.find({ query: 'wifi password' });
  const read = await ctx.host.client.memory.read({ item });

  expect({ found: found.items, state: read.state }).toStrictEqual({ found: [], state: 'retired' });
});
