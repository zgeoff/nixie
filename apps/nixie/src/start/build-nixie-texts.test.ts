import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { startStandInTwilio } from '@heynixie/texts-twilio/test-utils';
import { systemClock } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { buildScriptedModels } from '../test-utils/build-scripted-models.ts';
import { buildStandInNetwork } from '../test-utils/recover/build-stand-in-network.ts';
import { writeInstalledStore } from '../test-utils/write-installed-store.ts';
import { systemIDs } from './system-ids.ts';
import { startTestNixie } from './test-utils/start-test-nixie.ts';

// The standard distribution, whose requests to the provider of texts reach a stand-in on this machine.
async function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-texts-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const installed = await writeInstalledStore(folder);

  const twilio = startStandInTwilio();

  onTestFinished(() => twilio.stop());

  const nowhere = {
    localOrigins: new Set<string>(),
    fetch: (_pass: unknown, url: string) => Promise.reject(new Error(`a request went to ${url}`)),
    connect: () => Promise.reject(new Error('a socket opened')),
  };

  const scripted = buildScriptedProvider();

  const started = await startTestNixie({
    config: { ...installed, homeZone: 'UTC' },
    deps: {
      clock: systemClock,
      ids: systemIDs,
      log: throwHookFailure,
      model: { ...buildScriptedModels(), harness: () => scripted.provider },
    },
    network: buildStandInNetwork(nowhere, { 'https://api.twilio.com': twilio.origin }),
  });

  invariant(started.kind === 'started', `nixie did not start: ${JSON.stringify(started)}`);

  const nixie = started.nixie;

  onTestFinished(async () => {
    await nixie.stop({ graceMs: 0 });
  });

  const assistant = nixie.host.capability(
    nixie.actors.assistant,
    ['texts.send', 'texts.list', 'texts.forget', 'threads.wait'],
    { cause: [{ type: 'threads.thread', id: CONVERSATION_THREAD_ID }] },
  );

  // Connecting asks the provider for texts at once.
  const connect = () =>
    nixie.you.act('texts.connect', { number: twilio.number, ...twilio.account });

  const connected = await connect();

  invariant(connected.kind === 'done', `the connect ended ${connected.kind}`);

  return {
    twilio,
    script: scripted.push,
    modelRequests: scripted.requests,
    readTask: async (name: string) => {
      const listed = await nixie.you.act('tasks.list', { include: 'all' });

      invariant(listed.kind === 'done', `the task list ended ${listed.kind}`);

      return listed.value.tasks.find((task) => task.name === name);
    },
    assistant,
    connect,
    you: nixie.you,

    // the texts operations that nixie shows your browser now
    listOffered: async () => {
      const listed = await nixie.listOffered({
        kind: 'session',
        sessionID: 'session-1',
        sessionKind: 'app',
      });

      return listed.map((one) => one.operation).filter((name) => name.startsWith('texts.'));
    },
    send: (to: string) => assistant.act('texts.send', { to, body: 'Running 10 minutes late' }),
    listSent: () =>
      twilio.messages
        .filter((message) => message.direction === 'outbound-api')
        .map((message) => message.to),
    readCards: async () => {
      const questions = await nixie.you.act('kernel.questions', { state: 'open' });

      invariant(questions.kind === 'done', 'the questions read');

      return questions.value;
    },
  };
}

test('it sends a text to a number you know at once, and asks before one to any other', async () => {
  const ctx = await setupTest();

  await ctx.you.act('places.mark', { places: [{ place: '+44 7700 900123' }] });

  const known = await ctx.send('+447700900123');
  const other = await ctx.send('+447700900456');

  expect({ known: known.kind, other: other.kind, sent: ctx.listSent() }).toStrictEqual({
    known: 'done',
    other: 'asked',
    sent: ['+447700900123'],
  });
});

test('it sends a text to your own connected number at once', async () => {
  const ctx = await setupTest();
  const own = await ctx.send(ctx.twilio.number);

  expect({ own: own.kind, sent: ctx.listSent() }).toStrictEqual({
    own: 'done',
    sent: [ctx.twilio.number],
  });
});

test.each(['+44 7700 900123', '+44-7700-900123', '+447700900123', '+44\u{A0}7700\u{A0}900123'])(
  'it sends nothing to a number that you blocked as %s, whatever a rule allows',
  async (place) => {
    const ctx = await setupTest();

    await ctx.you.act('rules.change', {
      kind: 'write',
      body: { name: 'text freely', ruling: 'allow', effects: ['texts.send'] },
    });

    const blocked = await ctx.you.act('places.block', { place });
    const result = await ctx.send('+447700900123');

    expect({ blocked: blocked.kind, sending: result.kind, sent: ctx.listSent() }).toStrictEqual({
      blocked: 'done',
      sending: 'denied',
      sent: [],
    });
  },
);

test.each([
  '+44 7700 900123',
  '+44-7700-900123',
  '00447700900123',
  '447700900123',
  '+４４7700900123',
  '+447700900123,',
  '+447700900123;ext=1',
  '\u{200E}+447700900123',
])('it sends nothing and draws no card for the bad number %s', async (to) => {
  const ctx = await setupTest();

  await ctx.you.act('places.block', { place: '+447700900123' });

  const result = await ctx.send(to);
  const cards = await ctx.readCards();

  expect({ kind: result.kind, cards, sent: ctx.listSent() }).toStrictEqual({
    kind: 'invalid',
    cards: [],
    sent: [],
  });
});

test("it judges each request by the provider's own address, which you can block", async () => {
  const ctx = await setupTest();

  await ctx.you.act('places.mark', { places: [{ place: '+447700900123' }] });
  await ctx.you.act('places.block', { place: 'api.twilio.com' });

  const result = await ctx.send('+447700900123');

  expect({ sending: result.kind, sent: ctx.listSent() }).toStrictEqual({
    sending: 'denied',
    sent: [],
  });
});

test('it sends nothing to a number that you blocked after your yes, while the text still waited', async () => {
  const ctx = await setupTest();
  const asked = await ctx.send('+447700900123');
  const [card] = await ctx.readCards();

  invariant(card?.description.kind === 'drawn', 'a drawn card waits');

  await ctx.you.act('kernel.pause', {});

  await ctx.you.act('kernel.answer', {
    questionID: card.id,
    choice: 'approve',
    seenDescriptionVersion: card.description.version,
  });

  await ctx.you.act('places.block', { place: '+44 7700 900123' });
  await ctx.you.act('kernel.resume', {});

  // The block is newer than your yes, so the card asks again.
  await waitFor(async () => {
    const [again] = await ctx.readCards();

    expect(again?.askedAtMs).toBeGreaterThan(card.askedAtMs);
  });

  expect({ asked: asked.kind, sent: ctx.listSent() }).toStrictEqual({ asked: 'asked', sent: [] });
});

test('it gives a new wait the matching texts that came in a moment ago', async () => {
  const ctx = await setupTest();

  ctx.twilio.deliver({ from: '+15550100001', body: 'The gate code is 5521' });
  ctx.twilio.deliver({ from: '+15550100001', body: 'Lunch?' });

  await ctx.connect();

  await waitFor(async () => {
    const listed = await ctx.assistant.act('texts.list', {});

    expect(listed).toMatchObject({ value: { texts: [{}, {}] } });
  });

  const waiting = await ctx.assistant.act('threads.wait', {
    when: { on: 'texts.arrived', match: { body: 'gate code' } },
  });

  expect(waiting).toMatchObject({
    kind: 'done',
    value: { isNew: true, recent: [{ text: expect.stringContaining('The gate code is 5521') }] },
  });
});

test('it keeps a one-off task open while it waits for a text that its list names, and goes on in the same run', async () => {
  const ctx = await setupTest();

  ctx.script(
    {
      toolUses: [
        {
          name: 'triggers_set',
          input: { when: { on: 'texts.arrived', match: { body: 'gate code' } } },
        },
      ],
    },
    { text: 'I wait for the code.' },
  );

  await ctx.you.act('tasks.create', {
    name: 'Open the gate',
    brief: 'Open the gate with the code that comes by text.',
    actions: ['texts.arrived', 'triggers_set', 'triggers_stop'],
    report: 'none',
  });

  const waiting = await waitFor(async () => {
    const task = await ctx.readTask('Open the gate');

    invariant(task?.state === 'waiting', 'the task waits');

    return task;
  });

  const [triggerID] = /wai_\w+/u.exec(JSON.stringify(ctx.modelRequests.at(-1)?.messages)) ?? [];

  invariant(triggerID !== undefined, 'the task read the ID of its trigger');

  ctx.script(
    { toolUses: [{ name: 'triggers_stop', input: { triggerID } }] },
    { text: 'The gate is open.' },
  );

  ctx.twilio.deliver({ from: '+15550100001', body: 'Lunch?' });
  ctx.twilio.deliver({ from: '+15550100001', body: 'The gate code is 5521' });

  await ctx.connect();

  const ended = await waitFor(async () => {
    const task = await ctx.readTask('Open the gate');

    invariant(task?.state === 'done', 'the task ends');

    return task;
  });

  const heard = JSON.stringify(ctx.modelRequests.at(-1)?.messages);

  expect({
    waitsFor: waiting.waitsFor.map((one) => one.kind),
    reportBefore: waiting.report,
    reportAfter: ended.report,
    requests: ctx.modelRequests.length,
    hasText: heard.includes('The gate code is 5521'),
    hasOther: heard.includes('Lunch?'),
    isSameRun: heard.includes('I wait for the code.'),
  }).toStrictEqual({
    waitsFor: ['trigger'],
    reportBefore: null,
    reportAfter: 'The gate is open.',
    requests: 4,
    hasText: true,
    hasOther: false,
    isSameRun: true,
  });
});

test('it wakes the assistant for a text that it waits for, whose words the model reads as outside text', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'The gate code is 5521.' });

  await ctx.assistant.act('threads.wait', {
    when: { on: 'texts.arrived', match: { body: 'gate code' } },
  });

  ctx.twilio.deliver({ from: '+15550100001', body: 'Lunch?' });
  ctx.twilio.deliver({ from: '+15550100001', body: 'The gate code is 5521' });

  await ctx.connect();

  await waitFor(() => {
    expect(ctx.modelRequests).toHaveLength(1);
  });

  const read = JSON.stringify(ctx.modelRequests[0]?.messages.at(-1));

  expect({
    isMarked: /source=\\"untrusted\\" fence=\\"[^"]+\\">\\nThe gate code is 5521/u.test(read),
    hasOther: read.includes('Lunch?'),
    isFromYou: read.includes('owner-message'),
  }).toStrictEqual({ isMarked: true, hasOther: false, isFromYou: false });
});

test('it lets the assistant forget a text without asking', async () => {
  const ctx = await setupTest();

  ctx.twilio.deliver({ from: '+15550100001', body: 'The gate code is 5521' });

  await ctx.connect();

  const textID = await waitFor(async () => {
    const listed = await ctx.assistant.act('texts.list', {});

    invariant(listed.kind === 'done' && listed.value.texts[0] !== undefined, 'the text is in');

    return listed.value.texts[0].textID;
  });

  const forgotten = await ctx.assistant.act('texts.forget', { textID });

  expect(forgotten.kind).toBe('done');
});

test('it puts the forget of a text on a card when your own rule asks about it', async () => {
  const ctx = await setupTest();

  await ctx.you.act('rules.change', {
    kind: 'write',
    body: { name: 'ask before forgetting texts', ruling: 'ask', effects: ['texts.forget'] },
  });

  ctx.twilio.deliver({ from: '+15550100001', body: 'The gate code is 5521' });

  await ctx.connect();

  const textID = await waitFor(async () => {
    const listed = await ctx.assistant.act('texts.list', {});

    invariant(listed.kind === 'done' && listed.value.texts[0] !== undefined, 'the text is in');

    return listed.value.texts[0].textID;
  });

  const asked = await ctx.assistant.act('texts.forget', { textID });
  const cards = await ctx.readCards();

  expect({
    asked: asked.kind,
    cards: cards.map((card) => card.operation),
  }).toStrictEqual({ asked: 'asked', cards: ['texts.forget'] });
});

test('it offers your browser the number alone, and no text', async () => {
  const ctx = await setupTest();
  const offered = await ctx.listOffered();

  expect(offered).toIncludeSameMembers(['texts.connect', 'texts.disconnect', 'texts.read-number']);
});
