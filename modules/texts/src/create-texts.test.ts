import { expect, test } from 'bun:test';
import { waitForQuiet } from '@heynixie/kernel/test-utils';
import { startTextsHost } from './test-utils/start-texts-host.ts';

test('it sends a text from the connected number, and returns its ID', async () => {
  const ctx = await startTextsHost();

  await ctx.connect();

  const sent = await ctx.act('texts.send', { to: '+15550100001', body: 'Running late' });

  expect(sent).toMatchObject({ kind: 'done', value: { textID: expect.any(String) } });

  expect(ctx.provider.sent).toStrictEqual([
    {
      providerID: 'SM1',
      from: '+15550100002',
      to: '+15550100001',
      body: 'Running late',
      createdAtMs: ctx.clock.now(),
    },
  ]);
});

test('it keeps in Activity the number that you disconnected', async () => {
  const ctx = await startTextsHost();

  await ctx.connect();
  await ctx.act('texts.disconnect', {});

  const activity = await ctx.act('kernel.activity', {});

  expect(activity).toMatchObject({
    value: {
      records: expect.arrayContaining([
        expect.objectContaining({
          operation: 'texts.disconnect',
          summary: {
            sentence: 'Disconnect the phone number',
            fields: [{ label: 'Number', value: '+15550100002' }],
          },
        }),
      ]),
    },
  });
});

test.each([
  ['a number with no plus', { to: '15550100001', body: 'Hi' }],
  ['a number with a 00 prefix', { to: '00447700900862', body: 'Hi' }],
  ['a number with a zero after the plus', { to: '+05550100001', body: 'Hi' }],
  ['a number with spaces', { to: '+1 555 010 0001', body: 'Hi' }],
  ['a number with dashes', { to: '+1-555-010-0001', body: 'Hi' }],
  ['a number with a line break at its end', { to: '+15550100001\n', body: 'Hi' }],
  ['a number in wide digits', { to: '+１５５５０１００００１', body: 'Hi' }],
  ['a number with a hidden sign', { to: '+1555010\u{200B}0001', body: 'Hi' }],
  ['a number with a leading direction mark', { to: '\u{200E}+447700900862', body: 'Hi' }],
  ['a country code in wide digits', { to: '+４４7700900862', body: 'Hi' }],
  ['a number ending in a comma', { to: '+447700900862,', body: 'Hi' }],
  ['a number with an extension', { to: '+447700900862;ext=1', body: 'Hi' }],
  ['a body of 641 characters', { to: '+15550100001', body: 'a'.repeat(641) }],
  ['an empty body', { to: '+15550100001', body: '' }],
])('it refuses %s before any card, and sends nothing', async (_name, input) => {
  const ctx = await startTextsHost();

  await ctx.connect();

  ctx.rules.asksFirst = true;

  const refused = await ctx.act('texts.send', input);
  const cards = await ctx.readCards();

  expect({ kind: refused.kind, cards, submissions: ctx.provider.sendAttempts }).toStrictEqual({
    kind: 'invalid',
    cards: [],
    submissions: 0,
  });
});

test('it takes 640 characters, and counts an emoji of several code points as one', async () => {
  const ctx = await startTextsHost();

  await ctx.connect();

  const sent = await ctx.act('texts.send', { to: '+15550100001', body: '👍🏽'.repeat(640) });

  expect(sent.kind).toBe('done');
});

test('it sends a text of spaces alone as it is', async () => {
  const ctx = await startTextsHost();

  await ctx.connect();

  const sent = await ctx.act('texts.send', { to: '+15550100001', body: ' \n' });

  expect({ kind: sent.kind, bodies: ctx.provider.sent.map((text) => text.body) }).toStrictEqual({
    kind: 'done',
    bodies: [' \n'],
  });
});

test('it sends a text whose words you cut to a space on its card', async () => {
  const ctx = await startTextsHost();

  await ctx.connect();

  ctx.rules.asksFirst = true;

  await ctx.act('texts.send', { to: '+15550100001', body: 'Running late' });
  await ctx.approveCard([{ path: ['body'], value: ' ' }]);

  expect(ctx.provider.sent.map((text) => text.body)).toStrictEqual([' ']);
});

test('it refuses to send, before any card, while no number is connected', async () => {
  const ctx = await startTextsHost();

  ctx.rules.asksFirst = true;

  const refused = await ctx.act('texts.send', { to: '+15550100001', body: 'Hi' });
  const cards = await ctx.readCards();

  expect({ refused, cards }).toMatchObject({
    refused: { kind: 'refused', refusal: { kind: 'no-number' } },
    cards: [],
  });
});

test("it ends a send with the provider's own words when the provider refuses it", async () => {
  const ctx = await startTextsHost();

  await ctx.connect();

  ctx.provider.answers.sends = 'refused';

  const ended = await ctx.act('texts.send', { to: '+15550100001', body: 'Hi' });

  expect(ended).toMatchObject({
    kind: 'sent',
    outcome: { kind: 'failed', reason: 'The number is not a mobile number.' },
  });
});

test('it lets the caller go on after 10 seconds of silence from the provider', async () => {
  const ctx = await startTextsHost();

  await ctx.connect();

  ctx.provider.answers.sends = 'lost-in-silence';

  const sending = ctx.act('texts.send', { to: '+15550100001', body: 'Running late' });

  // The wait starts once the send is stored, which the first second of the clock can come before.
  await ctx.advance(11_000);

  const heard = await sending;

  expect(heard.kind).toBe('sending');
});

test.each([
  ['holds no such text', true],
  ['answers nothing at all', false],
])('it asks you whether a text went when the provider %s', async (_name, findsSent) => {
  const ctx = await startTextsHost();

  await ctx.connect();

  ctx.provider.answers.sends = 'lost-in-silence';
  ctx.provider.answers.findsSent = findsSent;

  const sending = ctx.act('texts.send', { to: '+15550100001', body: 'Running late' });

  await ctx.advance(60_000);

  await sending;

  const cards = await ctx.readCards();

  expect(cards).toHaveLength(1);
});

test('it finds the text at the provider when the answer to a send was lost, and sends it once', async () => {
  const ctx = await startTextsHost();

  await ctx.connect();

  ctx.provider.answers.sends = 'taken-in-silence';

  const sending = ctx.act('texts.send', { to: '+15550100001', body: 'Running late' });

  await ctx.advance(45_000);

  await sending;

  expect({ notices: ctx.listNotices(), sent: ctx.provider.sent.length }).toMatchObject({
    notices: [{ kind: 'done' }],
    sent: 1,
  });
});

test('it finds a text whose send began partway through a second', async () => {
  const ctx = await startTextsHost();

  await ctx.connect();
  await ctx.advance(500, 500);

  ctx.provider.answers.sends = 'taken-in-silence';

  const sending = ctx.act('texts.send', { to: '+15550100001', body: 'Running late' });

  await ctx.advance(45_000);

  await sending;

  expect(ctx.listNotices()).toMatchObject([{ kind: 'done' }]);
});

test('it asks you about a lost text when the one it finds is an earlier one of the same second', async () => {
  const ctx = await startTextsHost();

  await ctx.connect();
  await ctx.act('texts.send', { to: '+15550100001', body: 'Running late' });
  await ctx.advance(500, 500);

  ctx.provider.answers.sends = 'lost-in-silence';

  const sending = ctx.act('texts.send', { to: '+15550100001', body: 'Running late' });

  await ctx.advance(45_000);

  await sending;

  const cards = await ctx.readCards();

  expect(cards).toHaveLength(1);
});

test('it asks you about both when a second text with the same words goes out while the first is unsettled', async () => {
  const ctx = await startTextsHost();

  await ctx.connect();

  ctx.provider.answers.sends = 'taken-in-silence';

  const first = ctx.act('texts.send', { to: '+15550100001', body: 'Running late' });

  await ctx.advance(5000);

  ctx.provider.answers.sends = 'lost-in-silence';

  const second = ctx.act('texts.send', { to: '+15550100001', body: 'Running late' });

  await ctx.advance(40_000);
  await Promise.all([first, second]);

  const cards = await ctx.readCards();

  expect(cards).toHaveLength(2);
});

test('it asks you about both when the second goes out while nixie looks for the first', async () => {
  const ctx = await startTextsHost();

  await ctx.connect();

  ctx.provider.answers.sends = 'lost-in-silence';

  const first = ctx.act('texts.send', { to: '+15550100001', body: 'Running late' });
  const seconds: Promise<unknown>[] = [];

  ctx.provider.answers.onLook = async () => {
    delete ctx.provider.answers.onLook;
    ctx.provider.answers.sends = 'taken-in-silence';

    seconds.push(ctx.act('texts.send', { to: '+15550100001', body: 'Running late' }));

    await waitForQuiet();
  };

  await ctx.advance(65_000);
  await Promise.all([first, ...seconds]);

  const cards = await ctx.readCards();

  expect({ cards: cards.length, sent: ctx.provider.sent.length }).toStrictEqual({
    cards: 2,
    sent: 1,
  });
});

test('it asks you about a lost text though you say, while nixie looks for it, that one with the same words went', async () => {
  const ctx = await startTextsHost();

  await ctx.connect();

  ctx.provider.answers.sends = 'lost-in-silence';

  const lost = ctx.act('texts.send', { to: '+15550100001', body: 'Running late' });

  await ctx.advance(5000);

  ctx.provider.answers.sends = 'taken-in-silence';

  const taken = ctx.act('texts.send', { to: '+15550100001', body: 'Running late' });
  const look = Promise.withResolvers<undefined>();

  ctx.provider.answers.onLook = () => {
    delete ctx.provider.answers.onLook;

    return look.promise;
  };

  await ctx.advance(33_000);

  const [card] = await ctx.readCards();

  await ctx.act('kernel.answer', {
    questionID: card?.id,
    choice: 'happened',
    seenDescriptionVersion:
      card?.description.kind === 'drawn' ? card.description.version : undefined,
  });

  look.resolve(undefined);

  await ctx.advance(15_000);
  await Promise.all([lost, taken]);

  const cards = await ctx.readCards();

  expect({ cards: cards.length, went: await ctx.countEvents('texts.sent') }).toStrictEqual({
    cards: 1,
    went: 1,
  });
});

test('it asks you about a text that a restored store cannot tell about, though the provider holds one like it', async () => {
  const ctx = await startTextsHost();

  await ctx.connect();
  await ctx.act('kernel.pause', {});
  await ctx.act('texts.send', { to: '+15550100001', body: 'Running late' });
  await ctx.writeRestored();

  ctx.provider.sent.push({
    providerID: 'SM9',
    from: '+15550100002',
    to: '+15550100001',
    body: 'Running late',
    createdAtMs: ctx.clock.now() + 60_000,
  });

  await ctx.act('kernel.resume', {});
  await ctx.advance(30_000);

  const cards = await ctx.readCards();

  expect({ cards: cards.length, sent: ctx.provider.sent.length }).toStrictEqual({
    cards: 1,
    sent: 1,
  });
});

test('it asks you about a lost text while one with the same words is still going out, though you forgot that one', async () => {
  const ctx = await startTextsHost();

  await ctx.connect();

  ctx.provider.answers.sends = 'taken-in-silence';

  const forgotten = ctx.act('texts.send', { to: '+15550100001', body: 'Running late' });

  await ctx.advance(1000);
  await ctx.forgetNewestSend();

  ctx.provider.answers.sends = 'broken';

  const lost = ctx.act('texts.send', { to: '+15550100001', body: 'Running late' });

  // The look for the lost text comes 10 seconds after it, and the forgotten one goes on for 15.
  await ctx.advance(13_000);

  const cards = await ctx.readCards();

  await ctx.advance(5000);
  await Promise.all([forgotten, lost]);

  expect(cards).toHaveLength(1);
});

test('it finds a lost text again once a forgotten one with the same words has ended', async () => {
  const ctx = await startTextsHost();

  await ctx.connect();

  ctx.provider.answers.sends = 'lost-in-silence';

  const forgotten = ctx.act('texts.send', { to: '+15550100001', body: 'Running late' });

  await ctx.advance(1000);
  await ctx.forgetNewestSend();
  await ctx.advance(20_000);

  ctx.provider.answers.sends = 'taken-in-silence';

  const found = ctx.act('texts.send', { to: '+15550100001', body: 'Running late' });

  await ctx.advance(45_000);
  await Promise.all([forgotten, found]);

  const cards = await ctx.readCards();

  expect({ cards, last: ctx.listNotices().at(-1) }).toMatchObject({
    cards: [],
    last: { kind: 'done' },
  });
});

test('it names the connected number as what a text uses, and says that its price is unknown', async () => {
  const ctx = await startTextsHost();

  await ctx.connect();
  await ctx.act('texts.send', { to: '+15550100001', body: 'Running late' });

  const sending = ctx.judged.find((one) => one.operation === 'texts.send');

  expect(sending?.impact).toStrictEqual({
    uses: [{ type: 'texts.number', id: expect.any(String) }],
    price: null,
  });
});

test('it says on the card what a wait listens for', async () => {
  const ctx = await startTextsHost();

  await ctx.connect();

  ctx.rules.asksFirst = true;

  await ctx.setWait({ from: ['Garden Club'], body: 'code' });

  const cards = await ctx.readCards();

  expect(JSON.stringify(cards)).toContain("a text from Garden Club with 'code' in it");
});

test('it drops a text that could not go within 24 hours, and says so', async () => {
  const ctx = await startTextsHost();

  await ctx.connect();
  await ctx.act('kernel.pause', {});

  const waiting = await ctx.act('texts.send', { to: '+15550100001', body: 'Running late' });

  await ctx.advance(24 * 3_600_000, 3_600_000);
  await ctx.act('kernel.resume', {});
  await ctx.advance(1000);

  expect({
    waiting: waiting.kind,
    notices: ctx.listNotices(),
    sent: ctx.provider.sent,
  }).toMatchObject({
    waiting: 'sending',
    notices: [{ kind: 'sent', outcome: { kind: 'failed', tooLate: true } }],
    sent: [],
  });
});

test('it sends a text that waited for less than 24 hours', async () => {
  const ctx = await startTextsHost();

  await ctx.connect();
  await ctx.act('kernel.pause', {});
  await ctx.act('texts.send', { to: '+15550100001', body: 'Running late' });
  await ctx.advance(23 * 3_600_000, 3_600_000);
  await ctx.act('kernel.resume', {});
  await ctx.advance(1000);

  expect(ctx.provider.sent.map((text) => text.body)).toStrictEqual(['Running late']);
});

test('it ends a waiting text unsent once you disconnect the number, also when you connect another', async () => {
  const ctx = await startTextsHost();

  await ctx.connect();
  await ctx.act('kernel.pause', {});
  await ctx.act('texts.send', { to: '+15550100001', body: 'Running late' });
  await ctx.act('texts.disconnect', {});
  await ctx.connect('+15550100003');
  await ctx.act('kernel.resume', {});
  await ctx.advance(1000);

  expect({ notices: ctx.listNotices(), sent: ctx.provider.sent }).toMatchObject({
    notices: [
      {
        kind: 'sent',
        outcome: {
          kind: 'failed',
          reason: 'the number that it was to go from is no longer connected',
        },
      },
    ],
    sent: [],
  });
});

test('it withdraws the card of a text once you disconnect the number that it was to go from', async () => {
  const ctx = await startTextsHost();

  await ctx.connect();

  ctx.rules.asksFirst = true;

  await ctx.act('texts.send', { to: '+15550100001', body: 'Running late' });

  const asked = await ctx.readCards();

  await ctx.act('texts.disconnect', {});
  await ctx.connect('+15550100003');

  const left = await ctx.readCards();

  expect({ asked: asked.length, left, sent: ctx.provider.sent }).toStrictEqual({
    asked: 1,
    left: [],
    sent: [],
  });
});

test('it wakes whoever waits for a text with the words of the text', async () => {
  const ctx = await startTextsHost();

  await ctx.connect();
  await ctx.waitForText({ from: ['+15550100001'], body: 'CODE' });

  ctx.deliver({ providerID: 'SM1' });

  await ctx.advance(20_000);

  const heard = await ctx.readHeard();

  expect(heard).toStrictEqual([
    expect.stringMatching(
      /^texts\.arrived \{"textID":"[^"]+","from":"\+15550100001","body":"The gate code is 5521"\}$/u,
    ),
  ]);
});

test('it wakes at once for a text that comes 19 minutes after two texts of one look', async () => {
  const ctx = await startTextsHost();

  await ctx.connect();
  await ctx.waitForText({ from: ['+15550100001'] }, 15);

  ctx.deliver({ providerID: 'SM1', body: 'First' });
  ctx.deliver({ providerID: 'SM2', body: 'Second' });

  await ctx.advance(20_000);
  await ctx.advance(19 * 60_000, 20_000);

  ctx.deliver({ providerID: 'SM3', body: 'Third' });

  await ctx.advance(20_000);

  const heard = await ctx.readHeard();

  expect(heard).toStrictEqual([
    expect.stringContaining('"body":"First"'),
    expect.stringContaining('"body":"Second"'),
    expect.stringContaining('"body":"Third"'),
  ]);
});

test('it keeps a text that nobody waits for, and wakes nobody', async () => {
  const ctx = await startTextsHost();

  await ctx.connect();
  await ctx.waitForText({ from: ['Garden Club'] });

  ctx.deliver({ providerID: 'SM1' });

  await ctx.advance(20_000);

  const heard = await ctx.readHeard();
  const listed = await ctx.listTexts();

  expect({ heard, bodies: listed.texts.map((text) => text.body) }).toStrictEqual({
    heard: [],
    bodies: ['The gate code is 5521'],
  });
});

test('it wakes a wait that was set later in the second that the text came in', async () => {
  const ctx = await startTextsHost();

  await ctx.connect();

  ctx.deliver({ providerID: 'SM1' });

  await ctx.advance(500, 500);
  await ctx.waitForText();
  await ctx.advance(20_000);

  const heard = await ctx.readHeard();

  expect(heard).toStrictEqual([expect.stringContaining('The gate code is 5521')]);
});

test('it wakes nobody for a text that came before the wait was set, though nixie reads it after', async () => {
  const ctx = await startTextsHost();

  await ctx.connect();

  ctx.deliver({ providerID: 'SM1' });

  await ctx.advance(5000);
  await ctx.waitForText();
  await ctx.advance(20_000);

  const heard = await ctx.readHeard();

  expect(heard).toStrictEqual([]);
});

test('it tells a new wait of a text that nixie read a moment ago', async () => {
  const ctx = await startTextsHost();

  await ctx.connect();

  ctx.deliver({ providerID: 'SM1' });

  await ctx.advance(20_000);

  const recent = await ctx.readRecent({ body: 'gate' });

  expect(recent).toStrictEqual([
    {
      atMs: expect.any(Number),
      text: expect.stringContaining('The gate code is 5521'),
    },
  ]);
});

test('it tells a new wait of no text that came to a number you have disconnected', async () => {
  const ctx = await startTextsHost();

  await ctx.connect();

  ctx.deliver({ providerID: 'SM1' });

  await ctx.advance(20_000);
  await ctx.act('texts.disconnect', {});
  await ctx.connect('+15550100003');

  const recent = await ctx.readRecent();

  expect(recent).toStrictEqual([]);
});

test('it refuses a wait while no number is connected', async () => {
  const ctx = await startTextsHost();
  const refused = await ctx.waitForText();

  expect(refused).toMatchObject({
    kind: 'invalid',
    issues: [{ message: expect.stringContaining('No phone number is connected.') }],
  });
});

test('it reads no text from before the number was connected', async () => {
  const ctx = await startTextsHost();

  ctx.deliver({ providerID: 'SM1', receivedAtMs: ctx.clock.now() - 1000 });

  await ctx.connect();
  await ctx.advance(20_000);

  const listed = await ctx.listTexts();

  expect(listed).toStrictEqual({ number: '+15550100002', texts: [], next: null });
});

test('it keeps each text that an outage held back, and wakes only for those of the last hour', async () => {
  const ctx = await startTextsHost();

  await ctx.connect();
  await ctx.waitForText();

  const setAtMs = ctx.clock.now();

  ctx.provider.listing.failure = new Error('the provider is down');

  await ctx.advance(4 * 3_600_000, 60_000);

  ctx.deliver({ providerID: 'SM1', body: 'Early', receivedAtMs: setAtMs + 1000 });
  ctx.deliver({ providerID: 'SM2', body: 'Late', receivedAtMs: ctx.clock.now() - 60_000 });

  ctx.provider.listing.failure = null;

  await ctx.advance(3_600_000, 60_000);

  const heard = await ctx.readHeard();
  const listed = await ctx.listTexts();

  expect({ heard, bodies: listed.texts.map((text) => text.body) }).toStrictEqual({
    heard: [expect.stringContaining('Late')],
    bodies: ['Late', 'Early'],
  });
});

test('it keeps a text that the provider lists late, and one that it lists twice once', async () => {
  const ctx = await startTextsHost();

  await ctx.connect();
  await ctx.advance(60_000);

  ctx.deliver({ providerID: 'SM2', body: 'Newer' });

  await ctx.advance(20_000);

  ctx.deliver({ providerID: 'SM1', body: 'Late', receivedAtMs: ctx.clock.now() - 50_000 });
  ctx.deliver({ providerID: 'SM1', body: 'Late', receivedAtMs: ctx.clock.now() - 50_000 });

  await ctx.advance(60_000);

  const listed = await ctx.listTexts();

  expect(listed.texts.map((text) => text.body)).toStrictEqual(['Newer', 'Late']);
});

test('it looks back a day behind the newest text, and never before the number was connected', async () => {
  const ctx = await startTextsHost();

  const connectedAtMs = ctx.clock.now();

  await ctx.connect();
  await ctx.advance(48 * 3_600_000, 3_600_000);

  const newestMs = ctx.clock.now();

  ctx.deliver({ providerID: 'SM1' });

  await ctx.advance(60_000, 20_000);

  expect([ctx.provider.asked.at(0), ctx.provider.asked.at(-1)]).toStrictEqual([
    connectedAtMs,
    newestMs - 24 * 3_600_000,
  ]);
});

test('it keeps a text in the earlier message that woke for it and the results that opened it, and never reads it in again', async () => {
  const ctx = await startTextsHost();

  await ctx.connect();
  await ctx.waitForText();

  ctx.deliver({ providerID: 'SM1', body: 'The gate code is quartz-5521' });

  await ctx.advance(20_000);

  const listed = await ctx.listTexts();

  const textID = listed.texts[0]?.textID;

  await ctx.act('texts.read', { textID });

  const traces = await ctx.readTraces('quartz-5521', () => ctx.act('texts.forget', { textID }));

  await ctx.advance(60_000);

  const after = await ctx.listTexts();
  const read = await ctx.act('texts.read', { textID });

  expect({ after: after.texts, read: read.kind, left: traces.after }).toStrictEqual({
    after: [],
    read: 'refused',

    // What the test's own chore wrote in the clear as it worked.
    left: expect.arrayContaining([
      'log: threads.delivered',
      'log: kernel.action-settled',
      'log: chores.heard',
      'store',
    ]),
  });
});

test('it keeps each text once when nixie dies after the provider answered a poll', async () => {
  const ctx = await startTextsHost();

  await ctx.connect();

  ctx.deliver({ providerID: 'SM1' });

  const crashed: { next?: Promise<void> } = {};

  ctx.provider.listing.onListed = () => {
    delete ctx.provider.listing.onListed;
    crashed.next = ctx.crash();
  };

  await ctx.advance(20_000);

  await crashed.next;

  await ctx.advance(40_000);

  const listed = await ctx.listTexts();

  expect(listed.texts.map((text) => text.body)).toStrictEqual(['The gate code is 5521']);
});

test('it keeps the texts that arrive in a pause, and wakes for them once you resume nixie', async () => {
  const ctx = await startTextsHost();

  await ctx.connect();
  await ctx.waitForText();
  await ctx.act('kernel.pause', {});

  ctx.deliver({ providerID: 'SM1' });

  await ctx.advance(20_000);

  const listed = await ctx.listTexts();
  const during = await ctx.readHeard();

  await ctx.act('kernel.resume', {});
  await ctx.advance(1000);

  const after = await ctx.readHeard();

  expect([listed.texts.length, during.length, after.length]).toStrictEqual([1, 0, 1]);
});

test('it shows a poll that keeps failing, waits longer each time, and asks at once under a new key', async () => {
  const ctx = await startTextsHost();

  ctx.provider.listing.failure = new Error('the key is wrong');

  await ctx.connect();
  await ctx.advance(59_000);

  const first = ctx.provider.asked.length;

  await ctx.advance(1000);

  const second = ctx.provider.asked.length;

  await ctx.advance(119_000);

  const waiting = ctx.provider.asked.length;

  const failing = await ctx.readFailing();

  ctx.provider.listing.failure = null;

  await ctx.connect();

  const mended = await ctx.readFailing();

  expect({
    asked: [first, second, waiting, ctx.provider.asked.length],
    failing,
    mended,
  }).toStrictEqual({
    asked: [1, 2, 2, 3],
    failing: ['texts.poll'],
    mended: [],
  });
});

test('it takes a new key for the connected number', async () => {
  const ctx = await startTextsHost();

  await ctx.connect();

  const again = await ctx.connect();

  expect(again).toMatchObject({ kind: 'done', value: { number: '+15550100002' } });
});

test('it refuses another number while one is connected', async () => {
  const ctx = await startTextsHost();

  await ctx.connect();

  const other = await ctx.connect('+15550100003');

  expect(other).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'other-number', number: '+15550100002' },
  });
});

test('it refuses to disconnect while no number is connected', async () => {
  const ctx = await startTextsHost();
  const refused = await ctx.act('texts.disconnect', {});

  expect(refused).toMatchObject({ kind: 'refused', refusal: { kind: 'no-number' } });
});

test.each([
  ['the number', { number: 'pear-pear-pear' }],
  ['the account ID', { accountID: 'pear-pear-pear' }],
  ['the key ID', { keyID: 'pear-pear-pear' }],
])('it refuses a secret pasted as %s, and keeps no record of the try', async (_name, wrong) => {
  const ctx = await startTextsHost();

  const refused = await ctx.act('texts.connect', {
    number: '+15550100002',
    accountID: 'AC1234',
    keyID: 'SK1234',
    keySecret: 'pear-pear-pear',
    ...wrong,
  });

  const started = await ctx.countEvents('kernel.action-started');

  expect({ kind: refused.kind, started }).toStrictEqual({ kind: 'invalid', started: 0 });
});

test('it offers what sends, reads and forgets a text only while a number is connected', async () => {
  const ctx = await startTextsHost();
  const before = await ctx.listOffered();

  await ctx.connect();

  const connected = await ctx.listOffered();

  await ctx.act('texts.disconnect', {});

  const after = await ctx.listOffered();

  const always = ['texts.connect', 'texts.disconnect', 'texts.read-number'];
  const texting = ['texts.send', 'texts.list', 'texts.read', 'texts.forget'];

  expect({
    before: before.toSorted(),
    connected: connected.toSorted(),
    after: after.toSorted(),
  }).toStrictEqual({
    before: always.toSorted(),
    connected: [...always, ...texting].toSorted(),
    after: always.toSorted(),
  });
});

test.each([
  ['texts.list', 'before'],
  ['texts.read', 'textID'],
  ['texts.forget', 'textID'],
])(
  'it refuses %s before any card once you disconnect the number, and says why',
  async (operation, field) => {
    const ctx = await startTextsHost();

    await ctx.connect();

    ctx.deliver({ providerID: 'SM1' });

    await ctx.advance(20_000);

    const listed = await ctx.listTexts();

    await ctx.act('texts.disconnect', {});

    ctx.rules.asksFirst = true;

    const refused = await ctx.act(operation, { [field]: listed.texts[0]?.textID });
    const cards = await ctx.readCards();

    expect({ refused, cards }).toMatchObject({
      refused: {
        kind: 'refused',
        refusal: { kind: 'no-number' },
        sentence: 'No phone number is connected. The Texts page is where one is connected.',
      },
      cards: [],
    });
  },
);

test.each([
  ['texts.list', 'before'],
  ['texts.read', 'textID'],
  ['texts.forget', 'textID'],
])(
  'it refuses %s when you approve its card after you disconnect the number',
  async (operation, field) => {
    const ctx = await startTextsHost();

    await ctx.connect();

    ctx.deliver({ providerID: 'SM1' });

    await ctx.advance(20_000);

    const listed = await ctx.listTexts();

    ctx.rules.asksFirst = true;

    await ctx.act(operation, { [field]: listed.texts[0]?.textID });
    await ctx.act('texts.disconnect', {});
    await ctx.approveCard();

    expect(ctx.listNotices()).toMatchObject([{ kind: 'refused', refusal: { kind: 'no-number' } }]);
  },
);

test('it lets you forget a text after you disconnect the number', async () => {
  const ctx = await startTextsHost();

  await ctx.connect();

  ctx.deliver({ providerID: 'SM1' });

  await ctx.advance(20_000);

  const listed = await ctx.listTexts();

  await ctx.act('texts.disconnect', {});

  const forgotten = await ctx.act('kernel.forget', {
    subject: { type: 'texts.text', id: listed.texts[0]?.textID },
  });

  await ctx.connect();

  const after = await ctx.listTexts();

  expect({ forgotten: forgotten.kind, texts: after.texts }).toStrictEqual({
    forgotten: 'done',
    texts: [],
  });
});

test('it keeps the texts once you disconnect the number', async () => {
  const ctx = await startTextsHost();

  await ctx.connect();

  ctx.deliver({ providerID: 'SM1' });

  await ctx.advance(20_000);
  await ctx.act('texts.disconnect', {});
  await ctx.connect('+15550100003');

  const listed = await ctx.listTexts();

  expect(listed.texts.map((text) => text.body)).toStrictEqual(['The gate code is 5521']);
});

test('it reads which number is connected, and null for none', async () => {
  const ctx = await startTextsHost();
  const before = await ctx.act('texts.read-number', {});

  await ctx.connect();

  const connected = await ctx.act('texts.read-number', {});

  expect({ before, connected }).toMatchObject({
    before: { kind: 'done', value: null },
    connected: { kind: 'done', value: { number: '+15550100002' } },
  });
});

test('it lists the texts of one sender in any case, a page at a time, newest first', async () => {
  const ctx = await startTextsHost();

  await ctx.connect();

  ctx.deliver({ providerID: 'SM1', from: 'Garden Club', body: 'First' });
  ctx.deliver({ providerID: 'SM2', body: 'Other' });
  ctx.deliver({ providerID: 'SM3', from: 'Garden Club', body: 'Second' });
  ctx.deliver({ providerID: 'SM4', from: 'Garden Club', body: 'Third' });

  await ctx.advance(20_000);

  const first = await ctx.listTexts({ from: 'garden club', limit: 2 });
  const second = await ctx.act('texts.list', { from: 'GARDEN CLUB', before: first.next });

  expect([first, second]).toMatchObject([
    { texts: [{ body: 'Third' }, { body: 'Second' }], next: expect.any(String) },
    { kind: 'done', value: { texts: [{ body: 'First' }], next: null } },
  ]);
});

test.each(['texts.read', 'texts.forget'])(
  'it refuses %s for an ID that names no text',
  async (operation) => {
    const ctx = await startTextsHost();

    await ctx.connect();

    const refused = await ctx.act(operation, { textID: 'nobody' });

    expect(refused).toMatchObject({ kind: 'refused', refusal: { kind: 'unknown-text' } });
  },
);

test('it refuses to forget a text that it sent', async () => {
  const ctx = await startTextsHost();

  await ctx.connect();

  const sent = await ctx.you.act('texts.send', { to: '+15550100001', body: 'Hi' });

  const forgotten = await ctx.act('texts.forget', {
    textID: sent.kind === 'done' ? sent.value.textID : null,
  });

  expect(forgotten).toMatchObject({ kind: 'refused', refusal: { kind: 'unknown-text' } });
});

test('it reads no text that it sent as one that arrived', async () => {
  const ctx = await startTextsHost();

  await ctx.connect();

  const sent = await ctx.you.act('texts.send', { to: '+15550100001', body: 'Hi' });

  const read = await ctx.act('texts.read', {
    textID: sent.kind === 'done' ? sent.value.textID : null,
  });

  const listed = await ctx.listTexts();

  expect({ read: read.kind, listed: listed.texts }).toStrictEqual({ read: 'refused', listed: [] });
});

test('it gives the connected number as a place of your own', async () => {
  const ctx = await startTextsHost();
  const before = await ctx.readOwnPlaces();

  await ctx.connect();

  const connected = await ctx.readOwnPlaces();

  expect({ before, connected }).toStrictEqual({
    before: [],
    connected: [{ place: '+15550100002', sinceSeq: expect.any(Number) }],
  });
});
