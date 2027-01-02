import { expect, test } from 'bun:test';
import { forgetAndReadTraces } from '@heynixie/kernel/test-utils';
import { startMomentHost } from '../test-utils/start-moment-host.ts';

test('it shows a gap for a message that you forgot, and keeps your note and each reflection', async () => {
  const ctx = await startMomentHost();
  const first = await ctx.post('The gate code is 4417.');
  const last = await ctx.say('Noted.');
  const kept = await ctx.keep(first, last);

  const target = { momentID: kept.momentID };

  await ctx.actAs('home', 'moments.reflect', { ...target, version: 1, text: 'A code.' });
  await ctx.you('moments.note', { ...target, version: 2, text: 'Keep it.' });
  await ctx.you('kernel.forget', { subject: first });

  const page = await ctx.read(kept.momentID);

  expect(page).toMatchObject({
    first: { subject: first },
    note: { text: 'Keep it.' },
    reflections: [{ text: 'A code.' }],
    entries: [
      { messageID: first.id, text: null },
      { messageID: last.id, text: 'Noted.' },
    ],
  });
});

test('it keeps the words of a tool use once its action is forgotten, live and after a rebuild, and keeps its name', async () => {
  const ctx = await startMomentHost();
  const look = await ctx.look('the bean bed');
  const kept = await ctx.keep(look, look);

  const traces = await forgetAndReadTraces(ctx.host(), {
    words: 'the bean bed is dry',
    forget: () => ctx.you('kernel.forget', { subject: look }),
  });

  const live = await ctx.read(kept.momentID);

  await ctx.rebuild();

  const rebuilt = await ctx.read(kept.momentID);

  expect(traces.after).toStrictEqual(['log: moments.tool-use-kept']);

  expect(live.entries).toMatchObject([
    {
      name: 'garden_look',
      outcome: 'done',
      input: expect.stringContaining('bean bed'),
      result: 'the bean bed is dry',
    },
  ]);

  expect(rebuilt).toStrictEqual(live);
});

test("it gives a helper's report as words that somebody else passed on, whoever reads", async () => {
  const ctx = await startMomentHost();
  const report = await ctx.report('the beans died');
  const kept = await ctx.keep(report, report);
  const byThread = await ctx.read(kept.momentID);
  const byYou = await ctx.read(kept.momentID, { reader: 'you' });

  expect(byThread.entries).toStrictEqual([
    {
      messageID: report.id,
      who: 'others',
      sentBy: { feature: 'garden' },
      atMs: 0,
      text: 'The helper reports: the beans died',
      isCut: false,
    },
  ]);

  expect(byYou.entries).toStrictEqual(byThread.entries);
});

test("it marks another thread's own words as passed on, and the reader's own as said", async () => {
  const ctx = await startMomentHost();
  const reply = await ctx.say('The plan is drawn.', 'plan');
  const kept = await ctx.keep(reply, reply, { threadID: 'plan' });
  const own = await ctx.read(kept.momentID, { reader: 'plan' });
  const other = await ctx.read(kept.momentID);

  expect([own.entries, other.entries]).toStrictEqual([
    [{ messageID: reply.id, who: 'assistant', atMs: 0, text: 'The plan is drawn.', isCut: false }],
    [
      {
        messageID: reply.id,
        who: 'assistant',
        sentBy: { thread: 'plan' },
        atMs: 0,
        text: 'The plan is drawn.',
        isCut: false,
      },
    ],
  ]);
});

test('it leaves the line of a fresh start out of the stretch and of the count', async () => {
  const ctx = await startMomentHost();
  const first = await ctx.post('How is the bean bed?');

  await ctx.startFresh();

  const last = await ctx.post('And the pond?');
  const kept = await ctx.keep(first, last);
  const page = await ctx.read(kept.momentID);

  expect(page).toMatchObject({
    recordCount: 2,
    entries: [{ messageID: first.id }, { messageID: last.id }],
  });
});

test('it gives the messages alone unless asked for the tool uses', async () => {
  const ctx = await startMomentHost();
  const first = await ctx.post('How is the bean bed?');

  await ctx.look('the bean bed');

  const last = await ctx.say('It is dry.');
  const kept = await ctx.keep(first, last);
  const read = await ctx.actAs('home', 'moments.read', { momentID: kept.momentID });

  expect(read).toMatchObject({
    value: { entries: [{ messageID: first.id }, { messageID: last.id }] },
  });
});

test('it gives a long moment a page at a time, each within 20,000 bytes, with nothing left out or twice', async () => {
  const ctx = await startMomentHost();
  const first = await ctx.post('a'.repeat(9000));

  await ctx.look('the bean bed', 'home', { result: 'b'.repeat(9000) });

  const last = await ctx.say('c'.repeat(9000));
  const kept = await ctx.keep(first, last);

  const target = { momentID: kept.momentID };

  await ctx.you('moments.note', { ...target, version: 1, text: 'n'.repeat(4000) });
  await ctx.actAs('home', 'moments.reflect', { ...target, version: 2, text: 'r'.repeat(4000) });

  const one = await ctx.read(kept.momentID);
  const two = await ctx.read(kept.momentID, { after: one.next ?? '' });

  expect([one, two].map((page) => JSON.stringify(page).length)).toSatisfyAll(
    (length: number) => length <= 20_000,
  );

  expect([one, two]).toMatchObject([
    { note: { atMs: 0 }, reflections: [{ model: 'brook-large' }], entries: [{ who: 'user' }] },
    { note: null, reflections: [], entries: [{ name: 'garden_look' }, { who: 'assistant' }] },
  ]);

  expect(two.next).toBeNull();
});

test('it cuts only a message that is too long for a page of its own, and goes on after it', async () => {
  const ctx = await startMomentHost();
  const first = await ctx.post('é'.repeat(15_000));
  const last = await ctx.say('Long.');
  const kept = await ctx.keep(first, last);
  const one = await ctx.read(kept.momentID);
  const two = await ctx.read(kept.momentID, { after: one.next ?? '' });

  expect([one, two]).toMatchObject([
    { entries: [{ messageID: first.id, isCut: true }] },
    { entries: [{ text: 'Long.', isCut: false }], next: null },
  ]);
});

test('it gives you every word of a message that is too long for a page', async () => {
  const ctx = await startMomentHost();
  const message = await ctx.post('é'.repeat(15_000));
  const kept = await ctx.keep(message, message);
  const page = await ctx.read(kept.momentID, { reader: 'you' });

  expect(page.entries).toMatchObject([{ text: 'é'.repeat(15_000), isCut: false }]);
});

test('it gives you a full page of messages however long the words of the linked items are', async () => {
  const ctx = await startMomentHost({ plantWords: 'A shady fern. '.repeat(1500) });
  const first = await ctx.post('How is the bean bed?');
  const last = await ctx.say('It is dry.');
  const kept = await ctx.keep(first, last);
  const plant = await ctx.plant();

  await ctx.you('moments.link', { momentID: kept.momentID, itemID: plant });

  const page = await ctx.read(kept.momentID, { reader: 'you' });

  expect(page).toMatchObject({
    entries: [{ text: 'How is the bean bed?' }, { text: 'It is dry.' }],
    next: null,
  });
});

test('it refuses a moment that is unknown, and one whose words no longer open', async () => {
  const ctx = await startMomentHost();
  const message = await ctx.post('How is the bean bed?');
  const kept = await ctx.keep(message, message);

  await ctx.damage(kept.momentID);

  const results = [
    await ctx.you('moments.read', { momentID: 'none' }),
    await ctx.you('moments.read', { momentID: kept.momentID }),
  ];

  expect(results).toMatchObject([
    { kind: 'refused', refusal: { kind: 'not-found' } },
    { kind: 'refused', refusal: { kind: 'damaged' } },
  ]);
});

test('it reads tool uses that share the place of a message in their order, over every page', async () => {
  const ctx = await startMomentHost();
  const first = await ctx.post('How is the bean bed?');
  const last = await ctx.say('Dry.');
  const kept = await ctx.keep(first, last);
  const record = await ctx.readRecord('home');

  const placed = record.find((message) => message.id === first.id);
  const before = Array.from({ length: 60 }, (_unused, index) => index - 60);
  const after = Array.from({ length: 60 }, (_unused, index) => index + 1);

  await ctx.importUses(kept.momentID, placed?.seq ?? 0, [...before, ...after]);

  const entries = await ctx.readEntries(kept.momentID);

  expect(entries.map((entry) => entry['name'] ?? entry['text'])).toStrictEqual([
    ...before.map((position) => `use ${position}`),
    'How is the bean bed?',
    ...after.map((position) => `use ${position}`),
    'Dry.',
  ]);
});
