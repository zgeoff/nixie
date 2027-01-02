import { expect, test } from 'bun:test';
import { GARDEN_CHAT, PRUNING, startCallsHost } from './test-utils/start-calls-host.ts';

async function setupTest() {
  const host = await startCallsHost();

  await host.connect();

  return host;
}

test('it opens the speech session once the tab has joined, and charges the first minute', async () => {
  const ctx = await setupTest();
  const callID = await ctx.start();

  const before = ctx.speech.sessions.length;

  await ctx.join(callID);

  expect({
    before,
    openings: ctx.speech.sessions.map((session) => ({
      model: session.opening.model,
      voice: session.opening.voice,
      instructions: session.opening.instructions,
      tools: session.opening.tools.map((tool) => tool.name),
    })),
    charges: [...ctx.paid.charges],
    read: await ctx.act('calls.read', {}),
  }).toStrictEqual({
    before: 0,
    openings: [
      {
        model: 'speaker-2',
        voice: 'fern',
        instructions: 'Talk like a gardener.',
        tools: ['calls.goodbye'],
      },
    ],
    charges: [[`${callID}/1`, 0.25]],
    read: expect.objectContaining({
      isConnected: true,
      call: {
        callID,
        threadID: `calls/${callID}`,
        parentThreadID: GARDEN_CHAT,
        agentID: 'gardener',
        state: 'live',
        isHere: true,
        startedAtMs: ctx.now(),
        ringEndsAtMs: null,
      },
    }),
  });
});

test('it carries the sound both ways', async () => {
  const ctx = await setupTest();
  const live = await ctx.startLive();

  const spoken = new Uint8Array([1, 2, 3, 4]);
  const played = new Uint8Array([5, 6]);

  live.browser.receive(spoken);
  live.browser.receive('quiet');
  live.session.emit({ kind: 'signal', text: 'response:one' });
  live.session.emit({ kind: 'sound', bytes: played });

  await ctx.settle();

  expect({
    heard: live.session.heard,
    signals: live.session.browserSignals,
    sent: live.browser.sent,
  }).toStrictEqual({ heard: [spoken], signals: ['quiet'], sent: ['response:one', played] });
});

test('it holds sound back while the browser has not taken what it was sent', async () => {
  const ctx = await setupTest();
  const live = await ctx.startLive();

  live.browser.state.waitingBytes = 2 * 1024 * 1024;

  live.session.emit({ kind: 'sound', bytes: new Uint8Array([1]) });

  await ctx.pass(500);

  const whileFull = live.browser.sent.length;

  live.browser.state.waitingBytes = 0;

  await ctx.pass(500);

  expect([whileFull, live.browser.sent.length]).toStrictEqual([0, 1]);
});

test('it sums the call up in one entry that wakes the agent on the call once you hang up', async () => {
  const ctx = await setupTest();
  const live = await ctx.startLive();

  ctx.scriptSummary('You settled on tulips.');
  live.session.emit({ kind: 'heard', text: 'Tulips or daffodils?' });
  live.session.emit({ kind: 'spoke', text: 'Tulips.', isCutShort: false });

  await ctx.settle();

  const hungUp = await ctx.act('calls.hang-up', { callID: live.callID });
  const again = await ctx.act('calls.hang-up', { callID: live.callID });

  const thread = `calls/${live.callID}`;

  expect({
    hungUp,
    again,
    isClosed: live.session.isClosed(),
    isBrowserClosed: live.browser.state.isClosed,
    told: ctx.listTold(),
  }).toStrictEqual({
    hungUp: { endedBy: 'you' },
    again: { endedBy: 'you' },
    isClosed: true,
    isBrowserClosed: true,
    told: [
      {
        threadID: GARDEN_CHAT,
        words: `Summary of the call ${live.callID}, 1 min long:\nYou settled on tulips.\nIt ended when robin hung up. Every word is on the thread ${thread}, which log_read opens.`,
        isWaking: true,
      },
    ],
  });
});

test('it reports the call with no summary when the model gives none', async () => {
  const ctx = await setupTest();
  const live = await ctx.startLive();

  live.session.emit({
    kind: 'asks',
    id: 'reply-1',
    requests: [{ id: 'dig-1', name: 'garden.dig', input: '{}' }],
  });

  await ctx.settle();
  await ctx.act('calls.hang-up', { callID: live.callID });

  expect(ctx.listTold().at(-1)?.words).toBe(
    `The call ${live.callID} ended with no summary. It ended when robin hung up. It was 1 min long. What it did: 1 garden.dig ended as done. Every word is on the thread calls/${live.callID}, which log_read opens.`,
  );
});

test('it delivers the summary even when you forget a line while the model answers', async () => {
  const ctx = await setupTest();
  const live = await ctx.startLive();

  const gate = ctx.holdSummary('The gate code is on the shed.');

  live.session.emit({ kind: 'heard', text: 'The gate code is on the shed.' });

  await ctx.settle();
  await ctx.act('calls.hang-up', { callID: live.callID });
  await ctx.forgetMessage('The gate code is on the shed.');

  gate.resolve();

  await ctx.settle();

  expect({
    told: ctx.listTold().at(-1)?.words,
    asked: ctx.listSummaryRequests().length,
  }).toStrictEqual({
    told: expect.stringContaining('The gate code is on the shed.'),
    asked: 1,
  });
});

test('it passes on what came for the call while the summary was written', async () => {
  const ctx = await setupTest();
  const live = await ctx.startLive();

  const gate = ctx.holdSummary('You settled on tulips.');

  live.session.emit({ kind: 'heard', text: 'Tulips it is.' });

  await ctx.settle();
  await ctx.act('calls.hang-up', { callID: live.callID });
  await ctx.settle();
  await ctx.deliverText(`calls/${live.callID}`, 'The bulbs were not ordered.');

  gate.resolve();

  await ctx.settle();

  expect(ctx.listTold().at(-1)?.words).toBe(
    `Summary of the call ${live.callID}, 1 min long:\nYou settled on tulips.\nIt ended when robin hung up. Every word is on the thread calls/${live.callID}, which log_read opens.\nCame too late for the call:\nThe bulbs were not ordered.`,
  );
});

test('it finishes the call summary when a message goes while the summary was written', async () => {
  const ctx = await setupTest();
  const live = await ctx.startLive();

  const gate = ctx.holdSummary('You settled on tulips.');

  live.session.emit({ kind: 'heard', text: 'Tulips it is.' });

  await ctx.settle();
  await ctx.act('calls.hang-up', { callID: live.callID });
  await ctx.settle();
  await ctx.deliverText(`calls/${live.callID}`, 'The gate code is on the shed.');
  await ctx.forgetMessage('The gate code is on the shed.');

  gate.resolve();

  await ctx.settle();

  expect(ctx.listTold().at(-1)?.words).toContain('You settled on tulips.');
});

test('it reports the call once after a crash while the summary is written', async () => {
  const ctx = await setupTest();
  const live = await ctx.startLive();

  ctx.holdSummary('Lost with the crash.');
  live.session.emit({ kind: 'heard', text: 'Tulips it is.' });

  await ctx.settle();
  await ctx.act('calls.hang-up', { callID: live.callID });

  ctx.scriptSummary('You settled on tulips.');

  await ctx.restart('crash');
  await ctx.pass(1000);

  const summed = ctx.listTold().filter((one) => one.words.startsWith('Summary of the call'));

  expect(summed.map((one) => one.words)).toStrictEqual([
    `Summary of the call ${live.callID}, 1 min long:\nYou settled on tulips.\nIt ended when robin hung up. Every word is on the thread calls/${live.callID}, which log_read opens.`,
  ]);
});

test('it tells the browser who ended the call, and then closes the connection', async () => {
  const ctx = await setupTest();
  const live = await ctx.startLive();

  await ctx.act('calls.hang-up', { callID: live.callID }, 'phone');

  expect([live.browser.sent.at(-1), live.browser.state.isClosed]).toStrictEqual([
    'ended:you',
    true,
  ]);
});

test('it charges each minute as it starts, while a drop lasts too', async () => {
  const ctx = await setupTest();
  const live = await ctx.startLive();

  await ctx.pass(61_000);

  live.session.drop();

  await ctx.pass(60_000);

  expect([...ctx.paid.charges.keys()]).toStrictEqual([
    `${live.callID}/1`,
    `${live.callID}/2`,
    `${live.callID}/3`,
  ]);
});

test('it carries a call with no price set, and records each of its minutes with an unknown cost', async () => {
  const ctx = await setupTest();

  await ctx.act('calls.change', { dollarsPerMinute: null });

  const live = await ctx.startLive();

  await ctx.pass(61_000);

  expect({
    charges: [...ctx.paid.charges],
    calls: await ctx.listCalls(),
  }).toStrictEqual({
    charges: [
      [`${live.callID}/1`, null],
      [`${live.callID}/2`, null],
    ],
    calls: [expect.objectContaining({ endedBy: null, minutes: 2 })],
  });
});

test('it rings with no price set', async () => {
  const ctx = await setupTest();

  await ctx.act('calls.change', { dollarsPerMinute: null });

  const callID = await ctx.ring();
  const read = await ctx.act('calls.read', {});

  expect(read).toMatchObject({ call: { callID, state: 'ringing' } });
});

test('it tells the browser that the speech service dropped', async () => {
  const ctx = await setupTest();
  const live = await ctx.startLive();

  live.session.drop();

  await ctx.settle();

  expect(live.browser.sent).toContain('reconnecting');
});

test('it opens another session every 2 seconds and says the reconnect line', async () => {
  const ctx = await setupTest();
  const live = await ctx.startLive();

  live.session.emit({ kind: 'heard', text: 'Is the soil dry?' });
  live.session.emit({ kind: 'spoke', text: 'It is a bit', isCutShort: true });

  await ctx.settle();

  ctx.speech.setNext('fails');
  live.session.drop();

  await ctx.pass(3000);

  ctx.speech.setNext('opens');

  await ctx.pass(2000);

  expect(ctx.readSession().said).toStrictEqual([
    {
      text: 'What was said and done on this call so far, oldest first:\n{"who":"caller","text":"Is the soil dry?"}',
      how: 'background',
    },
    { text: 'I dropped out for a second.', how: 'aloud' },
  ]);
});

test('it rereads recent chat before call history on reconnect', async () => {
  const ctx = await setupTest();

  ctx.world.chat = [{ who: 'user', text: 'Plan the east bed.' }];

  const live = await ctx.startLive();

  const initial = {
    instructions: live.session.opening.instructions,
    said: [...live.session.said],
  };

  live.session.emit({ kind: 'heard', text: 'Is the soil dry?' });

  await ctx.settle();

  ctx.world.chat = [...ctx.world.chat, { who: 'assistant', text: 'Leave some room for peas.' }];

  live.session.drop();

  await ctx.settle();

  const reopened = ctx.readSession();

  expect({
    initial,
    reopened: { instructions: reopened.opening.instructions, said: reopened.said },
  }).toStrictEqual({
    initial: {
      instructions: 'Talk like a gardener.',
      said: [
        {
          text: 'The latest of your chat with robin, oldest first:\n{"who":"user","text":"Plan the east bed."}',
          how: 'background',
        },
      ],
    },
    reopened: {
      instructions: 'Talk like a gardener.',
      said: [
        {
          text: 'The latest of your chat with robin, oldest first:\n{"who":"user","text":"Plan the east bed."}\n{"who":"assistant","text":"Leave some room for peas."}\n\nWhat was said and done on this call so far, oldest first:\n{"who":"caller","text":"Is the soil dry?"}',
          how: 'background',
        },
        { text: 'I dropped out for a second.', how: 'aloud' },
      ],
    },
  });
});

test('it ends the instructions with what the opening adds, and reads it again on a reconnect', async () => {
  const ctx = await setupTest();

  ctx.world.addedInstructions = 'The beds: peas, leeks.';

  const live = await ctx.startLive();

  ctx.world.addedInstructions = 'The beds: peas, leeks, chard.';

  live.session.drop();

  await ctx.settle();

  expect([live.session.opening.instructions, ctx.readSession().opening.instructions]).toStrictEqual(
    [
      'Talk like a gardener.\n\nThe beds: peas, leeks.',
      'Talk like a gardener.\n\nThe beds: peas, leeks, chard.',
    ],
  );
});

test.each([
  ['the speech service stays away for 30 seconds', 'speech'],
  ['the browser stays away for 30 seconds', 'browser'],
] as const)('it ends the call as dropped when %s', async (_name, side) => {
  const ctx = await setupTest();
  const live = await ctx.startLive();

  await ctx.pass(11_000);

  ctx.speech.setNext('fails');

  const drops = { speech: live.session.drop, browser: live.browser.closed };

  drops[side]();

  await ctx.pass(25_000);

  const before = await ctx.readEndedBy();

  await ctx.pass(6000);

  expect([before, await ctx.readEndedBy()]).toStrictEqual([null, 'dropped']);
});

test('it ends the call at once when the service refuses the key', async () => {
  const ctx = await setupTest();
  const callID = await ctx.start();

  ctx.speech.setNext('key-refused');

  const browser = await ctx.join(callID);

  await ctx.settle();

  expect({ endedBy: await ctx.readEndedBy(), sent: browser.sent }).toStrictEqual({
    endedBy: 'dropped',
    sent: ['key-refused', 'ended:dropped'],
  });
});

test('it ends a call as dropped when no browser joins within 30 seconds', async () => {
  const ctx = await setupTest();

  await ctx.start();
  await ctx.pass(31_000);

  const seen = await ctx.listCalls();

  expect(seen).toStrictEqual([expect.objectContaining({ endedBy: 'dropped' })]);
});

test('it tells a new session the last 40 lines, past those that were cut short', async () => {
  const ctx = await setupTest();
  const live = await ctx.startLive();

  live.session.emit({ kind: 'heard', text: 'Start with the beans.' });

  for (let count = 1; count <= 45; count += 1) {
    live.session.emit({ kind: 'spoke', text: `Beans ${String(count)}`, isCutShort: true });
  }

  await ctx.settle();

  live.session.drop();

  await ctx.pass(2500);

  expect(ctx.readSession().said[0]).toStrictEqual({
    text: 'What was said and done on this call so far, oldest first:\n{"who":"caller","text":"Start with the beans."}',
    how: 'background',
  });
});

test.each([
  ['nothing when the browser goes', 'browser', []],
  ['that the speech service dropped', 'speech', ['calls.speech_dropped']],
] as const)('it logs %s', async (_name, side, logged) => {
  const ctx = await setupTest();
  const live = await ctx.startLive();

  const leave = { browser: live.browser.closed, speech: live.session.drop };

  leave[side]();

  await ctx.settle();

  expect(ctx.logged).toStrictEqual([...logged]);
});

test('it lets the tab come back to its call after a drop', async () => {
  const ctx = await setupTest();
  const live = await ctx.startLive();

  live.browser.closed();

  await ctx.pass(5000);
  await ctx.join(live.callID);

  expect({
    isOldClosed: live.session.isClosed(),
    said: ctx.readSession().said,
    state: await ctx.act('calls.read', {}),
  }).toStrictEqual({
    isOldClosed: true,
    said: [{ text: 'I dropped out for a second.', how: 'aloud' }],
    state: expect.objectContaining({ call: expect.objectContaining({ state: 'live' }) }),
  });
});

test('it takes the newer connection of a tab in place of the older one', async () => {
  const ctx = await setupTest();
  const live = await ctx.startLive();
  const newer = await ctx.join(live.callID);

  ctx.readSession().emit({ kind: 'sound', bytes: new Uint8Array([7]) });

  await ctx.settle();

  expect({
    isOldClosed: live.browser.state.isClosed,
    old: live.browser.sent,
    newer: newer.sent,
  }).toStrictEqual({ isOldClosed: true, old: [], newer: [new Uint8Array([7])] });
});

test('it refuses the sound to any other tab, and the first keeps it', async () => {
  const ctx = await setupTest();
  const live = await ctx.startLive();

  const callID = live.callID;

  expect({
    first: await ctx.act('calls.listen', { callID, tabID: 'tab-one-1' }),
    second: await ctx.act('calls.listen', { callID, tabID: 'tab-two-2' }),
    otherBrowser: await ctx.act('calls.listen', { callID, tabID: 'tab-one-1' }, 'phone'),
    isClosed: live.browser.state.isClosed,
  }).toStrictEqual({
    first: { callID },
    second: { refused: { kind: 'other-tab' } },
    otherBrowser: { refused: { kind: 'other-tab' } },
    isClosed: false,
  });
});

test('it runs a tool once for a request that comes twice', async () => {
  const ctx = await setupTest();
  const live = await ctx.startLive();

  const requests = [{ id: 'dig-1', name: 'garden.dig', input: '{}' }];

  live.session.emit({ kind: 'asks', id: 'reply-1', requests });

  await ctx.settle();

  live.session.emit({ kind: 'asks', id: 'reply-2', requests });

  await ctx.settle();
  await ctx.act('calls.hang-up', { callID: live.callID });

  expect({
    results: live.session.results,
    report: ctx.listTold().at(-1)?.words,
  }).toStrictEqual({
    results: [
      { requestID: 'reply-1', results: [{ id: 'dig-1', text: '"dig done"' }] },
      { requestID: 'reply-2', results: [{ id: 'dig-1', text: '"dig done"' }] },
    ],
    report: expect.stringContaining('1 garden.dig ended as done'),
  });
});

test('it tells the model that arguments which are no object ran nothing', async () => {
  const ctx = await setupTest();
  const live = await ctx.startLive();

  live.session.emit({
    kind: 'asks',
    id: 'reply-1',
    requests: [{ id: 'dig-1', name: 'garden.dig', input: '["north"]' }],
  });

  await ctx.settle();

  expect(live.session.results).toStrictEqual([
    {
      requestID: 'reply-1',
      results: [
        {
          id: 'dig-1',
          text: 'The arguments were no JSON object, so nothing ran. Check them and ask again.',
        },
      ],
    },
  ]);
});

test('it runs a tool with instructions once they were read, and stops it again in a new session', async () => {
  const ctx = await setupTest();
  const live = await ctx.startLive();

  const askToHoe = async (id: string) => {
    ctx.readSession().emit({
      kind: 'asks',
      id,
      requests: [{ id: `hoe-${id}`, name: 'garden.hoe', input: '{}' }],
    });

    await ctx.settle();

    return ctx.readSession().results.at(-1)?.results[0]?.text;
  };

  const first = await askToHoe('one');
  const second = await askToHoe('two');

  live.session.drop();

  await ctx.pass(2500);

  const inNewSession = await askToHoe('three');

  expect([first, second, inNewSession]).toStrictEqual([
    'Read this first: hoe between the rows.',
    '"hoe done"',
    'Read this first: hoe between the rows.',
  ]);
});

test('it drops the session when the service takes no results for 5 seconds', async () => {
  const ctx = await setupTest();

  ctx.speech.setNext('takes-no-results');

  const live = await ctx.startLive();

  live.session.emit({
    kind: 'asks',
    id: 'one',
    requests: [{ id: 'dig-1', name: 'garden.dig', input: '{}' }],
  });

  await ctx.pass(4500);

  const before = live.session.isClosed();

  await ctx.pass(1000);

  expect([before, live.session.isClosed()]).toStrictEqual([false, true]);
});

test('it keeps the session after six tool replies in a row', async () => {
  const ctx = await setupTest();
  const live = await ctx.startLive();

  for (const id of ['1', '2', '3', '4', '5', '6']) {
    live.session.emit({ kind: 'asks', id, requests: [{ id, name: 'garden.dig', input: '{}' }] });

    await ctx.settle();
  }

  expect({ closed: live.session.isClosed(), replies: live.session.results.length }).toStrictEqual({
    closed: false,
    replies: 6,
  });
});

test('it ends the call 2 seconds after the goodbye has played', async () => {
  const ctx = await setupTest();
  const live = await ctx.startLive();

  live.session.emit({
    kind: 'asks',
    id: 'one',
    requests: [{ id: 'bye', name: 'calls.goodbye', input: '{}' }],
  });

  await ctx.settle();

  live.session.emit({ kind: 'spoke', text: 'Goodbye!', isCutShort: false });
  live.session.emit({ kind: 'quiet' });

  await ctx.pass(1500);

  const before = await ctx.readEndedBy();

  await ctx.pass(1000);

  expect([before, await ctx.readEndedBy()]).toStrictEqual([null, 'nixie']);
});

test('it goes on with the call when you speak after the goodbye', async () => {
  const ctx = await setupTest();
  const live = await ctx.startLive();

  live.session.emit({
    kind: 'asks',
    id: 'one',
    requests: [{ id: 'bye', name: 'calls.goodbye', input: '{}' }],
  });

  await ctx.settle();

  live.session.emit({ kind: 'quiet' });

  await ctx.pass(1000);

  live.session.emit({ kind: 'started' });

  await ctx.pass(20_000);

  const seen = await ctx.readEndedBy();

  expect(seen).toBeNull();
});

test('it ends a goodbye that never plays within 15 seconds', async () => {
  const ctx = await setupTest();
  const live = await ctx.startLive();

  live.session.emit({
    kind: 'asks',
    id: 'one',
    requests: [{ id: 'bye', name: 'calls.goodbye', input: '{}' }],
  });

  await ctx.pass(16_000);

  const seen = await ctx.readEndedBy();

  expect(seen).toBe('nixie');
});

test('it passes a brief to the call as background', async () => {
  const ctx = await setupTest();
  const live = await ctx.startLive();

  await ctx.actAsThread(GARDEN_CHAT, 'calls.brief', {
    callID: live.callID,
    text: 'The seeds came.',
  });

  await ctx.pass(1000);

  expect(live.session.said).toStrictEqual([
    {
      text: 'Message during this call: {"who":"news","text":"The seeds came."}',
      how: 'background',
    },
  ]);
});

test('it keeps a brief for a call that still rings until it is answered', async () => {
  const ctx = await setupTest();
  const callID = await ctx.ring();

  await ctx.actAsThread(GARDEN_CHAT, 'calls.brief', { callID, text: 'Bring the fleece.' });

  const before = ctx.speech.sessions.length;

  await ctx.act('calls.answer', { callID, tabID: 'tab-one-1' });
  await ctx.join(callID);
  await ctx.pass(1000);

  expect({ before, said: ctx.readSession().said }).toStrictEqual({
    before: 0,
    said: expect.arrayContaining([
      { text: 'The frost comes tonight.', how: 'aloud' },
      { text: expect.stringContaining('Bring the fleece.'), how: 'background' },
    ]),
  });
});

test('it rings, and tells whoever rang that you answered, once', async () => {
  const ctx = await setupTest();
  const callID = await ctx.ring('The frost comes tonight.', PRUNING);
  const answered = await ctx.act('calls.answer', { callID, tabID: 'tab-one-1' });

  expect({
    rings: ctx.rings,
    answered,
    told: ctx.listTold().map((one) => [one.threadID, one.words, one.isWaking]),
  }).toStrictEqual({
    rings: [
      {
        link: `/threads/${PRUNING}?ring=${callID}`,
        endsAtMs: ctx.now() + 45_000,
        cause: { type: 'calls.call', id: callID },
      },
    ],
    answered: { callID, threadID: `calls/${callID}`, parentThreadID: PRUNING },
    told: [[PRUNING, `Robin answered the call ${callID}.`, true]],
  });
});

test('it tells no other thread that an agent rang from a thread', async () => {
  const ctx = await setupTest();

  await ctx.ring('The shed door is open.', PRUNING);
  await ctx.deliverText(GARDEN_CHAT, 'Check the shed.');

  expect(ctx.listTold().map((one) => [one.threadID, one.words])).toStrictEqual([
    [GARDEN_CHAT, 'Check the shed.'],
  ]);
});

test('it ends a ring that nobody answers as missed, with no charge and no summary', async () => {
  const ctx = await setupTest();
  const callID = await ctx.ring();

  await ctx.pass(51_000);

  expect({
    calls: await ctx.listCalls(),
    charges: ctx.paid.charges.size,
    told: ctx.listTold().at(-1),
    summaries: ctx.listSummaryRequests().length,
    late: await ctx.act('calls.answer', { callID, tabID: 'tab-one-1' }),
  }).toStrictEqual({
    calls: [expect.objectContaining({ endedBy: 'missed', minutes: 0 })],
    charges: 0,
    told: {
      threadID: GARDEN_CHAT,
      words: `The call ${callID} ended because Robin did not answer.`,
      isWaking: true,
    },
    summaries: 0,
    late: { refused: { kind: 'ring-over' } },
  });
});

test('it tells whoever rang that the ring reached no browser', async () => {
  const ctx = await setupTest();
  const callID = await ctx.ring();

  await ctx.noteRung(callID, 0);

  expect({ calls: await ctx.listCalls(), told: ctx.listTold().at(-1)?.words }).toStrictEqual({
    calls: [expect.objectContaining({ endedBy: 'missed' })],
    told: `The ring of the call ${callID} reached no browser, so Robin never saw it. Send a message instead.`,
  });
});

test('it declines a ring, and not a call that was answered', async () => {
  const ctx = await setupTest();
  const declined = await ctx.ring();
  const first = await ctx.act('calls.decline', { callID: declined });
  const answered = await ctx.ring();

  await ctx.act('calls.answer', { callID: answered, tabID: 'tab-one-1' });

  expect([first, await ctx.act('calls.decline', { callID: answered })]).toStrictEqual([
    { endedBy: 'declined' },
    { refused: { kind: 'answered' } },
  ]);
});

test('it records the assistant as ending a ring it declines', async () => {
  const ctx = await setupTest();
  const callID = await ctx.ring();
  const result = await ctx.actAsThread(GARDEN_CHAT, 'calls.decline', { callID });

  expect({ result, endedBy: await ctx.readEndedBy() }).toStrictEqual({
    result: { endedBy: 'nixie' },
    endedBy: 'nixie',
  });
});

test('it lets the first of two browsers that answer carry the call', async () => {
  const ctx = await setupTest();
  const callID = await ctx.ring();

  const answers = await Promise.all([
    ctx.act('calls.answer', { callID, tabID: 'tab-one-1' }, 'desk'),
    ctx.act('calls.answer', { callID, tabID: 'tab-two-2' }, 'phone'),
  ]);

  expect(answers).toIncludeSameMembers([
    { callID, threadID: `calls/${callID}`, parentThreadID: GARDEN_CHAT },
    { refused: { kind: 'ring-over' } },
  ]);
});

test('it refuses a ring in do not disturb, and stops one on its way out', async () => {
  const ctx = await setupTest();

  ctx.world.quietEndMs = ctx.now() + 60_000;

  const callID = await ctx.ring();
  const before = await ctx.isRinging(callID);

  await ctx.act('calls.change', { doNotDisturb: true });

  expect({
    before,
    after: await ctx.isRinging(callID),
    ring: await ctx.actAsThread(GARDEN_CHAT, 'calls.ring', { reason: 'Frost.' }),
  }).toStrictEqual({
    before: true,
    after: false,
    ring: { refused: { kind: 'do-not-disturb' } },
  });
});

test('it rings four times within the same hour and reports when it rings during quiet hours', async () => {
  const ctx = await setupTest();

  for (const reason of ['One.', 'Two.', 'Three.']) {
    const callID = await ctx.ring(reason);

    await ctx.act('calls.decline', { callID });
  }

  ctx.world.quietEndMs = ctx.now() + 60_000;

  const fourth = await ctx.actAsThread(GARDEN_CHAT, 'calls.ring', { reason: 'Four.' });

  expect({ fourth, rings: ctx.rings.length }).toStrictEqual({
    fourth: { callID: expect.any(String), isQuietHours: true },
    rings: 4,
  });
});

test('it reports when it rings outside quiet hours', async () => {
  const ctx = await setupTest();
  const rung = await ctx.actAsThread(GARDEN_CHAT, 'calls.ring', { reason: 'Frost.' });

  expect(rung).toStrictEqual({ callID: expect.any(String), isQuietHours: false });
});

test('it refuses an answer once the time of the ring has passed, before the ring is ended', async () => {
  const ctx = await setupTest();
  const callID = await ctx.ring();

  ctx.jump(45_000);

  const answered = await ctx.act('calls.answer', { callID, tabID: 'tab-one-1' });

  expect(answered).toStrictEqual({ refused: { kind: 'ring-over' } });
});

test('it ends a retired agent’s ring and lets another agent take a new call', async () => {
  const ctx = await setupTest();

  const retiring = { type: 'garden.agent', id: 'rosemary' };

  ctx.world.agentID = retiring.id;

  const callID = await ctx.ring('The greenhouse window is open.');

  await ctx.endForAgent(retiring);

  const answered = await ctx.act('calls.answer', { callID, tabID: 'tab-one-1' });
  const ended = await ctx.act('calls.read', { callID });

  ctx.world.agentID = 'mint';

  const fresh = await ctx.start();

  expect({ answered, ended, openedAnother: fresh !== callID }).toStrictEqual({
    answered: { refused: { kind: 'ring-over' } },
    ended: expect.objectContaining({
      call: null,
      asked: {
        threadID: `calls/${callID}`,
        parentThreadID: GARDEN_CHAT,
        agentID: 'rosemary',
        state: 'ended',
        endedBy: 'nixie',
        isHere: false,
        wasLive: false,
        connectionID: 'studio',
        summaryReason: null,
      },
    }),
    openedAnother: true,
  });
});

test('it leaves a call to hang-up and keeps spoken messages independently forgettable', async () => {
  const ctx = await setupTest();
  const live = await ctx.startLive();

  const subject = { type: 'calls.call', id: live.callID };
  const words = 'The gate code is on the shed.';

  live.session.emit({ kind: 'heard', text: words });

  await ctx.settle();

  const forgotten = await ctx.act('kernel.forget', { subject });

  const wasClosed = live.session.isClosed();

  await ctx.act('calls.hang-up', { callID: live.callID });
  await ctx.forgetMessage(words);

  expect({ forgotten, wasClosed, isClosed: live.session.isClosed() }).toStrictEqual({
    forgotten: { refused: { code: 'never-forgotten', subject, endedBy: 'calls' } },
    wasClosed: false,
    isClosed: true,
  });
});

test('it starts no second call while one goes on or rings', async () => {
  const ctx = await setupTest();

  await ctx.ring();

  const seen = await ctx.act('calls.start', { tabID: 'tab-one-1', threadID: GARDEN_CHAT });

  expect(seen).toStrictEqual({
    refused: { kind: 'call-running' },
  });
});

test('it starts a second call while the summary of the first is written', async () => {
  const ctx = await setupTest();
  const live = await ctx.startLive();

  live.session.emit({ kind: 'heard', text: 'Bye for now.' });

  await ctx.settle();
  await ctx.act('calls.hang-up', { callID: live.callID });

  const second = await ctx.start('tab-two-2');

  await ctx.join(second);

  expect(ctx.speech.sessions).toHaveLength(2);
});

test('it lets a locked browser hang up only the live call that it carries', async () => {
  const ctx = await setupTest();
  const live = await ctx.startLive();

  ctx.world.lockedSessions.add('desk').add('phone');

  expect({
    other: await ctx.act('calls.hang-up', { callID: live.callID }, 'phone'),
    own: await ctx.act('calls.hang-up', { callID: live.callID }, 'desk'),
  }).toStrictEqual({ other: { refused: { kind: 'locked' } }, own: { endedBy: 'you' } });
});

test('it records the assistant as ending a live call it hangs up', async () => {
  const ctx = await setupTest();
  const live = await ctx.startLive();
  const result = await ctx.actAsThread(GARDEN_CHAT, 'calls.hang-up', { callID: live.callID });

  expect({ result, endedBy: await ctx.readEndedBy() }).toStrictEqual({
    result: { endedBy: 'nixie' },
    endedBy: 'nixie',
  });
});

test('it refuses a locked browser that hangs up a ring', async () => {
  const ctx = await setupTest();
  const callID = await ctx.ring();

  ctx.world.lockedSessions.add('desk');

  const seen = await ctx.act('calls.hang-up', { callID });

  expect(seen).toStrictEqual({
    refused: { kind: 'locked' },
  });
});

test('it ends the call that a session carries as that session ends, and no other', async () => {
  const ctx = await setupTest();

  await ctx.startLive();
  await ctx.endSession('phone');

  const afterOther = await ctx.readEndedBy();

  await ctx.endSession('desk');

  expect([afterOther, await ctx.readEndedBy()]).toStrictEqual([null, 'you']);
});

test('it says which browser carries a live call', async () => {
  const ctx = await setupTest();
  const before = await ctx.readPorts();

  await ctx.startLive();

  expect([before, await ctx.readPorts()]).toStrictEqual([
    { isCallLive: false, callSession: null },
    { isCallLive: true, callSession: 'desk' },
  ]);
});

test('it names the call that an action comes from, and says once it has ended', async () => {
  const ctx = await setupTest();
  const live = await ctx.startLive();

  const threadID = `calls/${live.callID}`;

  const during = await ctx.readAskingCall(threadID);

  await ctx.act('calls.hang-up', { callID: live.callID });

  const after = await ctx.readAskingCall(threadID);
  const elsewhere = await ctx.readAskingCall(GARDEN_CHAT);

  expect([during, after, elsewhere]).toStrictEqual([
    { callID: live.callID, hasEnded: false, agentInboxID: GARDEN_CHAT },
    { callID: live.callID, hasEnded: true, agentInboxID: GARDEN_CHAT },
    null,
  ]);
});

test('it tells others once of the end of a call that you hang up', async () => {
  const ctx = await setupTest();
  const live = await ctx.startLive();

  await ctx.act('calls.hang-up', { callID: live.callID });
  await ctx.act('calls.hang-up', { callID: live.callID });

  expect(ctx.ends).toStrictEqual([live.callID]);
});

test('it tells others once of the end of a call whose browser never came back', async () => {
  const ctx = await setupTest();
  const live = await ctx.startLive();

  live.browser.closed();

  await ctx.pass(31_000);

  expect([ctx.ends, await ctx.readEndedBy()]).toStrictEqual([[live.callID], 'dropped']);
});

test('it ends no call whose end goes wrong for others, since both are one commit', async () => {
  const ctx = await setupTest();
  const live = await ctx.startLive();

  ctx.world.failsAtEnd = true;

  await ctx.act('calls.hang-up', { callID: live.callID });

  const endedBy = await ctx.readEndedBy();

  expect(endedBy).toBeNull();
});

test('it ends a live call as the key is erased, and offers no ring without one', async () => {
  const ctx = await setupTest();

  await ctx.startLive();

  const erased = await ctx.disconnect('owner');

  expect({
    erased,
    endedBy: await ctx.readEndedBy(),
    start: await ctx.act('calls.start', { tabID: 'tab-one-1', threadID: GARDEN_CHAT }),
  }).toStrictEqual({
    erased: true,
    endedBy: 'you',
    start: { refused: { kind: 'not-connected' } },
  });
});

test('it records the assistant as ending the call when it disconnects speech', async () => {
  const ctx = await setupTest();

  await ctx.startLive();

  const erased = await ctx.disconnect('assistant');
  const endedBy = await ctx.readEndedBy();

  expect({ erased, endedBy }).toStrictEqual({ erased: true, endedBy: 'nixie' });
});

test('it clears the price for another model, and does not bring it back with the first one', async () => {
  const ctx = await setupTest();
  const changed = await ctx.act('calls.change', { model: 'speaker-3' });
  const back = await ctx.act('calls.change', { model: 'speaker-2' });

  expect({ changed, back }).toStrictEqual({
    changed: expect.objectContaining({ model: 'speaker-3', dollarsPerMinute: null }),
    back: expect.objectContaining({ model: 'speaker-2', dollarsPerMinute: null }),
  });
});

test('it takes any price up to 1,000 dollars a minute', async () => {
  const ctx = await setupTest();

  const seen = [
    await ctx.act('calls.change', { dollarsPerMinute: 1000 }),
    await ctx.act('calls.change', { dollarsPerMinute: 1001 }),
  ];

  expect(seen).toStrictEqual([
    expect.objectContaining({ dollarsPerMinute: 1000 }),
    { kind: 'invalid' },
  ]);
});

test('it refuses a voice that the service lacks', async () => {
  const ctx = await setupTest();
  const seen = await ctx.act('calls.change', { voice: 'gravel' });

  expect(seen).toStrictEqual({
    refused: { kind: 'no-voice' },
  });
});

test('it keeps the voice connection when you forget a message or a spoken line', async () => {
  const ctx = await setupTest();
  const live = await ctx.startLive();

  live.session.emit({ kind: 'heard', text: 'The gate code is on the shed.' });

  await ctx.settle();
  await ctx.deliverText(PRUNING, 'An unrelated note.');
  await ctx.forgetMessage('An unrelated note.');

  const afterOther = ctx.speech.sessions.length;

  await ctx.forgetMessage('The gate code is on the shed.');

  expect({
    afterOther,
    sessions: ctx.speech.sessions.length,
    isOldClosed: live.session.isClosed(),
    said: ctx.readSession().said,
  }).toStrictEqual({
    afterOther: 1,
    sessions: 1,
    isOldClosed: false,
    said: [],
  });
});

test('it keeps the session through a forget of something else after a tool was refused', async () => {
  const ctx = await setupTest();

  await ctx.plantBed('The gate code is on the shed.');

  const live = await ctx.startLive();

  live.session.emit({
    kind: 'asks',
    id: 'reply-1',
    requests: [{ id: 'sow-1', name: 'garden.sow', input: '{}' }],
  });

  await ctx.settle();
  await ctx.deliverText(PRUNING, 'An unrelated note.');
  await ctx.forgetMessage('An unrelated note.');

  expect({
    results: live.session.results.length,
    sessions: ctx.speech.sessions.length,
  }).toStrictEqual({ results: 1, sessions: 1 });
});

test.each([
  ['gave', 'garden.look'],
  ['refused with as it was checked', 'garden.sow'],
  ['refused with as it was applied', 'garden.graft'],
])('it keeps the session once the words that a tool %s are forgotten', async (_how, name) => {
  const ctx = await setupTest();
  const bed = await ctx.plantBed('The gate code is on the shed.');
  const live = await ctx.startLive();

  live.session.emit({
    kind: 'asks',
    id: 'reply-1',
    requests: [{ id: 'use-1', name, input: '{}' }],
  });

  await ctx.settle();
  await ctx.forget(bed);

  expect({
    results: JSON.stringify(live.session.results).includes('The gate code is on the shed.'),
    sessions: ctx.speech.sessions.length,
    said: ctx.readSession().said,
  }).toStrictEqual({
    results: true,
    sessions: 1,
    said: [],
  });
});

test('it tells a new session what the tools of the call gave, and leaves out their instructions', async () => {
  const ctx = await setupTest();

  await ctx.plantBed('Red tulips');

  const live = await ctx.startLive();

  live.session.emit({ kind: 'heard', text: 'What is in the bed?' });

  live.session.emit({
    kind: 'asks',
    id: 'reply-1',
    requests: [
      { id: 'hoe-1', name: 'garden.hoe', input: '{}' },
      { id: 'look-1', name: 'garden.look', input: '{}' },
    ],
  });

  await ctx.settle();

  live.session.emit({ kind: 'spoke', text: 'Red tulips.', isCutShort: false });

  await ctx.settle();

  live.session.drop();

  await ctx.pass(2000);

  expect(ctx.readSession().said[0]).toStrictEqual({
    how: 'background',
    text: 'What was said and done on this call so far, oldest first:\n{"who":"caller","text":"What is in the bed?"}\n{"who":"tool","text":"\\"Red tulips\\""}\n{"who":"you","text":"Red tulips."}',
  });
});

test('it tells a new session what came for the call and the last one took', async () => {
  const ctx = await setupTest();
  const live = await ctx.startLive();

  await ctx.deliverText(`calls/${live.callID}`, 'The bulbs were ordered.');
  await ctx.pass(1000);

  live.session.drop();

  await ctx.pass(2000);

  expect(ctx.readSession().said[0]?.text).toEndWith(
    '{"who":"news","text":"The bulbs were ordered."}',
  );
});

test('it sums the call up from what its tools gave too, and marks a line that was cut short', async () => {
  const ctx = await setupTest();

  await ctx.plantBed('Red tulips');

  const live = await ctx.startLive();

  live.session.emit({
    kind: 'asks',
    id: 'reply-1',
    requests: [{ id: 'look-1', name: 'garden.look', input: '{}' }],
  });

  await ctx.settle();

  live.session.emit({ kind: 'spoke', text: 'Red tu', isCutShort: true });

  await ctx.settle();
  await ctx.act('calls.hang-up', { callID: live.callID });

  expect(ctx.readSummaryPrompt()).toBe(
    '{"who":"tool","text":"\\"Red tulips\\""}\n{"who":"you (interrupted, playback unknown)","text":"Red tu"}',
  );
});

test('it cuts a long tool result for the summary, and marks what is left as text from outside', async () => {
  const ctx = await setupTest();

  await ctx.plantBed('x'.repeat(20_000));

  const live = await ctx.startLive();

  live.session.emit({
    kind: 'asks',
    id: 'reply-1',
    requests: [{ id: 'look-1', name: 'garden.look', input: '{}' }],
  });

  await ctx.settle();
  await ctx.act('calls.hang-up', { callID: live.callID });

  expect(ctx.readSummaryPrompt()).toMatch(
    /^\{"who":"tool","text":"<tool-result source=\\"untrusted\\" fence=\\"\w+\\">\\n\\"x{7999}\\n<\/tool-result fence=\\"\w+\\">"\}$/u,
  );
});

test('it includes earlier tool results in the summary', async () => {
  const ctx = await setupTest();
  const bed = await ctx.plantBed('The gate code is on the shed.');
  const live = await ctx.startLive();

  live.session.emit({
    kind: 'asks',
    id: 'reply-1',
    requests: [{ id: 'look-1', name: 'garden.look', input: '{}' }],
  });

  await ctx.settle();

  live.session.emit({ kind: 'heard', text: 'Thank you.' });

  await ctx.settle();
  await ctx.forget(bed);
  await ctx.act('calls.hang-up', { callID: live.callID });

  expect(ctx.readSummaryPrompt()).toContain('The gate code is on the shed.');
});

test('it reports the summary when what a tool gave is forgotten while the summary is written', async () => {
  const ctx = await setupTest();
  const bed = await ctx.plantBed('The gate code is on the shed.');
  const live = await ctx.startLive();

  const gate = ctx.holdSummary('The gate code is on the shed.');

  live.session.emit({
    kind: 'asks',
    id: 'reply-1',
    requests: [{ id: 'look-1', name: 'garden.look', input: '{}' }],
  });

  await ctx.settle();
  await ctx.act('calls.hang-up', { callID: live.callID });
  await ctx.forget(bed);

  gate.resolve();

  await ctx.settle();

  expect(ctx.listTold().at(-1)?.words).toContain('The gate code is on the shed.');
});

test('it keeps the summary when the action behind a tool result is forgotten', async () => {
  const ctx = await setupTest();

  await ctx.plantBed('The gate code is on the shed.');

  const live = await ctx.startLive();

  ctx.scriptSummary('You asked where the code hangs.');

  live.session.emit({
    kind: 'asks',
    id: 'reply-1',
    requests: [{ id: 'look-1', name: 'garden.look', input: '{}' }],
  });

  await ctx.settle();
  await ctx.act('calls.hang-up', { callID: live.callID });

  const wasKept = await ctx.readIsKept('where the code hangs');
  const quoted = await ctx.forgetToolAction('garden.look');

  expect(quoted).toBe(true);

  expect({ wasKept, isKept: await ctx.readIsKept('where the code hangs') }).toStrictEqual({
    wasKept: true,
    isKept: true,
  });
});

test('it promises no summary of a call on which nothing was said', async () => {
  const ctx = await setupTest();
  const live = await ctx.startLive();

  await ctx.act('calls.hang-up', { callID: live.callID });

  expect({
    told: ctx.listTold().map((one) => one.words),
    asked: ctx.listSummaryRequests().length,
  }).toStrictEqual({
    told: [
      `The call ${live.callID} ended with no summary. It ended when robin hung up. It was 1 min long. Every word is on the thread calls/${live.callID}, which log_read opens.`,
    ],
    asked: 0,
  });
});

test('it ends the call within a minute of a rule that denies the service, and charges no minute after it', async () => {
  const ctx = await setupTest();
  const live = await ctx.startLive();

  await ctx.pass(10_000);

  ctx.world.deniesSpeech = true;

  await ctx.pass(50_000);

  expect({
    calls: await ctx.listCalls(),
    charges: [...ctx.paid.charges.keys()],
    isToldToWait: live.browser.sent.includes('reconnecting'),
    sessions: ctx.speech.sessions.length,
  }).toStrictEqual({
    calls: [expect.objectContaining({ endedBy: 'dropped', minutes: 1 })],
    charges: [`${live.callID}/1`],
    isToldToWait: false,
    sessions: 1,
  });
});

test('it charges no minute that starts after a rule, though the session began at another time', async () => {
  const ctx = await setupTest();
  const live = await ctx.startLive();

  await ctx.pass(20_000);

  live.session.drop();

  await ctx.pass(30_000);

  ctx.world.deniesSpeech = true;

  await ctx.pass(11_000);

  expect({
    endedBy: await ctx.readEndedBy(),
    charges: [...ctx.paid.charges.keys()],
  }).toStrictEqual({ endedBy: 'dropped', charges: [`${live.callID}/1`] });
});

test('it charges no minute that starts after a rule while the browser is away', async () => {
  const ctx = await setupTest();
  const live = await ctx.startLive();

  await ctx.pass(45_000);

  live.browser.closed();

  await ctx.pass(5000);

  ctx.world.deniesSpeech = true;

  await ctx.pass(40_000);

  expect({
    endedBy: await ctx.readEndedBy(),
    charges: [...ctx.paid.charges.keys()],
  }).toStrictEqual({ endedBy: 'dropped', charges: [`${live.callID}/1`] });
});

test('it charges no minute that starts after a rule as the wait for the browser ends', async () => {
  const ctx = await setupTest();
  const live = await ctx.startLive();

  await ctx.pass(30_000);

  live.browser.closed();

  await ctx.settle();

  ctx.world.deniesSpeech = true;

  await ctx.pass(30_000);

  expect({
    endedBy: await ctx.readEndedBy(),
    charges: [...ctx.paid.charges.keys()],
  }).toStrictEqual({ endedBy: 'dropped', charges: [`${live.callID}/1`] });
});

test('it charges a minute that started before a rule, though the browser was away', async () => {
  const ctx = await setupTest();
  const live = await ctx.startLive();

  await ctx.pass(45_000);

  live.browser.closed();

  await ctx.pass(20_000);

  ctx.world.deniesSpeech = true;

  await ctx.join(live.callID);
  await ctx.settle();

  expect({
    endedBy: await ctx.readEndedBy(),
    charges: [...ctx.paid.charges.keys()],
  }).toStrictEqual({ endedBy: 'dropped', charges: [`${live.callID}/1`, `${live.callID}/2`] });
});

test('it charges no minute that starts after a rule when you hang up as it starts', async () => {
  const ctx = await setupTest();
  const live = await ctx.startLive();

  await ctx.pass(59_500);

  ctx.world.deniesSpeech = true;

  await ctx.pass(500);
  await ctx.act('calls.hang-up', { callID: live.callID });

  expect([...ctx.paid.charges.keys()]).toStrictEqual([`${live.callID}/1`]);
});

test('it ends the call at once when the service drops and a rule denies another session', async () => {
  const ctx = await setupTest();
  const live = await ctx.startLive();

  ctx.world.deniesSpeech = true;

  live.session.drop();

  await ctx.settle();

  const endedBy = await ctx.readEndedBy();

  expect(endedBy).toBe('dropped');
});

test('it says of a ring that nobody answered how it ended', async () => {
  const ctx = await setupTest();
  const callID = await ctx.ring();

  await ctx.pass(50_000);

  const read = await ctx.act('calls.read', { callID });

  expect(read).toMatchObject({
    call: null,
    asked: { state: 'ended', endedBy: 'missed', isHere: false, wasLive: false },
  });
});

test('it says of a call that never connected which browser answered it', async () => {
  const ctx = await setupTest();
  const callID = await ctx.ring();

  await ctx.act('calls.answer', { callID, tabID: 'tab-one-1' });
  await ctx.act('calls.hang-up', { callID });

  const here = await ctx.act('calls.read', { callID });
  const other = await ctx.act('calls.read', { callID }, 'phone');
  const noBrowser = await ctx.actAsThread(GARDEN_CHAT, 'calls.read', { callID });

  expect([here, other, noBrowser]).toMatchObject([
    { asked: { state: 'ended', endedBy: 'you', isHere: true, wasLive: false } },
    { asked: { state: 'ended', endedBy: 'you', isHere: false, wasLive: false } },
    { asked: { state: 'ended', endedBy: 'you', isHere: false, wasLive: false } },
  ]);
});

test('it says nothing of a call that it does not know', async () => {
  const ctx = await setupTest();
  const read = await ctx.act('calls.read', { callID: '7b0f1f0e-0000-4000-8000-000000000000' });

  expect(read).toMatchObject({ asked: null });
});

test('it tells the assistant how to check quiet hours before ringing', async () => {
  const ctx = await setupTest();
  const description = await ctx.readRingDescription();

  expect(description).toContain('To check quiet hours before ringing, use notifications_read.');
});

test('it comes back to a live call after a crash, once its tab joins again', async () => {
  const ctx = await setupTest();
  const live = await ctx.startLive();

  await ctx.restart('crash');
  await ctx.pass(5000);
  await ctx.join(live.callID);

  expect({
    said: ctx.readSession().said.at(-1),
    call: await ctx.act('calls.read', {}),
    charges: [...ctx.paid.charges.keys()],
  }).toStrictEqual({
    said: { text: 'I dropped out for a second.', how: 'aloud' },
    call: expect.objectContaining({ call: expect.objectContaining({ state: 'live' }) }),
    charges: [`${live.callID}/1`],
  });
});

test('it charges nothing for the time that nixie was off, and ends the call as dropped', async () => {
  const ctx = await setupTest();
  const live = await ctx.startLive();

  const back = ctx.restart('crash');

  ctx.jump(8 * 60 * 60 * 1000);

  await back;

  await ctx.pass(31_000);

  expect({
    calls: await ctx.listCalls(),
    charges: [...ctx.paid.charges.keys()],
  }).toStrictEqual({
    calls: [expect.objectContaining({ callID: live.callID, endedBy: 'dropped', minutes: 1 })],
    charges: [`${live.callID}/1`],
  });
});

test('it comes back to a live call and charges the minute that began in a short restart', async () => {
  const ctx = await setupTest();
  const live = await ctx.startLive();

  await ctx.pass(50_000);

  const back = ctx.restart('crash');

  ctx.jump(20_000);

  await back;

  await ctx.pass(500);
  await ctx.join(live.callID);

  expect({
    calls: await ctx.listCalls(),
    charges: [...ctx.paid.charges.keys()],
  }).toStrictEqual({
    calls: [expect.objectContaining({ callID: live.callID, endedBy: null, minutes: 2 })],
    charges: [`${live.callID}/1`, `${live.callID}/2`],
  });
});

test('it opens a call from a second thread with that thread as its parent', async () => {
  const ctx = await setupTest();
  const callID = await ctx.start('tab-one-1', PRUNING);

  await ctx.join(callID);

  expect({
    openedFrom: ctx.openings.map((opening) => opening.parentThreadID),
    listed: await ctx.listCalls(),
  }).toStrictEqual({
    openedFrom: [PRUNING],
    listed: [expect.objectContaining({ parentThreadID: PRUNING, agentID: 'gardener' })],
  });
});

test('it posts a report to the thread of the call, about the call, and wakes only its agent', async () => {
  const ctx = await setupTest();
  const callID = await ctx.start('tab-one-1', PRUNING);

  await ctx.join(callID);
  await ctx.act('calls.hang-up', { callID });

  expect(ctx.reports).toStrictEqual([
    {
      key: `${callID}/report`,
      threadID: PRUNING,
      text: expect.stringContaining('ended with no summary'),
      about: { type: 'calls.call', id: callID },
      wakeInboxIDs: [PRUNING],
    },
  ]);
});

test('it posts one entry that wakes nobody for a call that you start and that never connects', async () => {
  const ctx = await setupTest();
  const callID = await ctx.start('tab-one-1', PRUNING);

  await ctx.act('calls.hang-up', { callID });

  expect({ reports: ctx.reports, told: ctx.listTold() }).toStrictEqual({
    reports: [
      {
        key: `${callID}/report`,
        threadID: PRUNING,
        text: `The call ${callID} never connected. It ended when robin hung up.`,
        about: { type: 'calls.call', id: callID },
        wakeInboxIDs: [],
      },
    ],
    told: [],
  });
});

test('it posts one entry that wakes nobody when the agent on a ringing call is retired', async () => {
  const ctx = await setupTest();
  const callID = await ctx.ring('The greenhouse window is open.', PRUNING);

  await ctx.endForAgent({ type: 'garden.agent', id: 'gardener' });

  expect(ctx.reports.map((report) => [report.key, report.wakeInboxIDs])).toStrictEqual([
    [`${callID}/report`, []],
  ]);
});

test('it posts no entry for a ring that nobody answers', async () => {
  const ctx = await setupTest();

  await ctx.ring();
  await ctx.pass(51_000);

  expect(ctx.reports).toStrictEqual([]);
});

test.each([
  { parentRefusal: { kind: 'unknown-thread' } as const },
  { parentRefusal: { kind: 'no-agent' } as const },
  {
    parentRefusal: {
      kind: 'choose-agent',
      agents: [{ agentID: 'fern', name: 'Fern' }],
    } as const,
  },
  { parentRefusal: { kind: 'unknown-agent', agents: [] } as const },
])('it refuses to start a call that no thread and agent can take', async (row) => {
  const ctx = await setupTest();

  ctx.world.parentRefusal = row.parentRefusal;

  const started = await ctx.act('calls.start', { tabID: 'tab-one-1', threadID: PRUNING });

  expect({ started, calls: await ctx.listCalls() }).toStrictEqual({
    started: { refused: row.parentRefusal },
    calls: [],
  });
});

test('it refuses a ring that no thread asks for, and rings nothing', async () => {
  const ctx = await setupTest();

  ctx.world.ringRefusal = { kind: 'no-thread' };

  const rung = await ctx.actAsThread(PRUNING, 'calls.ring', { reason: 'Frost.' });

  expect({ rung, rings: ctx.rings }).toStrictEqual({
    rung: { refused: { kind: 'no-thread' } },
    rings: [],
  });
});
