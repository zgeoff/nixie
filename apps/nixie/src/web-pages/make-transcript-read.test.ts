import { expect, test } from 'bun:test';
import { encodeTestPicture } from '@heynixie/files/test-utils';
import invariant from 'tiny-invariant';
import { startWebJourney } from './test-utils/start-web-journey.ts';

async function setupTest() {
  const ctx = await startWebJourney();

  await ctx.act('web.connect', { key: 'pear-pear-pear-pear' });

  ctx.found.hits = [{ title: 'Spring tides', url: ctx.toURL('tides.test/spring') }];

  ctx.writePage(
    'tides.test/spring',
    `<title>Spring</title><article><p>High water at 6. <a href="${ctx.toURL('quay.test/neap')}">Neap tides</a></p></article>`,
  );

  return { ...ctx, phone: await ctx.openPhone() };
}

test('it searches on a call, opens a hit by its link ID, and reads another part of the page', async () => {
  const ctx = await setupTest();

  ctx.writePage(
    'tides.test/spring',
    `<article>${'<p>High water comes at six in the morning.</p>'.repeat(700)}<p>Low water at noon.</p></article>`,
  );

  ctx.speech.script(
    { use: [{ name: 'web_search', input: { query: 'spring tides' } }] },
    { use: [{ name: 'web_fetch', input: { linkID: 'L1' } }] },
    { say: 'High water is at six. Shall I read on?' },
  );

  await ctx.phone.startCall();

  ctx.speech.hear('When is high water?');

  const hits = await ctx.waitForCallResult(1);
  const first = await ctx.waitForCallResult(2);

  const pageID = /pag_\w+/u.exec(first)?.[0];

  invariant(pageID !== undefined, 'the page has an ID');

  ctx.speech.script(
    { use: [{ name: 'web_fetch', input: { pageID, part: 2 } }] },
    { say: 'Low water is at noon.' },
  );

  ctx.speech.hear('Read on.');

  const second = await ctx.waitForCallResult(3);

  expect({
    hits,
    isInFirst: first.includes('Low water at noon.'),
    second,
    requests: ctx.requests,
  }).toStrictEqual({
    hits: expect.stringContaining('Spring tides'),
    isInFirst: false,
    second: expect.stringContaining('Low water at noon.'),
    requests: ['127.0.0.1/api/v1/search', 'tides.test/spring'],
  });
});

test('it tells a call that it sees no picture, before a fetch of one that you approve while you talk', async () => {
  const ctx = await setupTest();
  const picture = await encodeTestPicture({ width: 4, height: 3 }, 'png');

  ctx.writeSite(
    'tides.test/chart.png',
    () => new Response(new Uint8Array(picture), { headers: { 'content-type': 'image/png' } }),
  );

  await ctx.act('rules.change', {
    kind: 'write',
    body: { name: 'ask about pages', ruling: 'ask', effects: ['web.fetch'] },
  });

  ctx.speech.script(
    { use: [{ name: 'web_fetch', input: { url: ctx.toURL('tides.test/chart.png') } }] },
    { say: 'A card waits for you.' },
  );

  await ctx.phone.startCall();

  ctx.speech.hear('What does the chart show?');

  await ctx.waitForCallResult(1);
  await ctx.approve();

  const told = await ctx.waitForTold('is done');

  expect({ told, instructions: ctx.speech.sessions[0]?.instructions }).toStrictEqual({
    told: expect.stringContaining('chart.png'),
    instructions: expect.stringContaining(
      'You can not see pictures on a call, so never say what one shows.',
    ),
  });
});

test('it marks what a call finds and reads on the web as text from outside', async () => {
  const ctx = await setupTest();

  ctx.speech.script(
    { use: [{ name: 'web_search', input: { query: 'spring tides' } }] },
    { use: [{ name: 'web_fetch', input: { linkID: 'L1' } }] },
    { say: 'High water is at six.' },
  );

  await ctx.phone.startCall();

  ctx.speech.hear('When is high water?');

  const hits = await ctx.waitForCallResult(1);
  const page = await ctx.waitForCallResult(2);

  expect([hits, page]).toStrictEqual([
    expect.stringMatching(
      /<tool-result source="untrusted" field="hits\.0\.title" fence="[^"]+">\nSpring tides\n<\/tool-result/u,
    ),
    expect.stringMatching(
      /<tool-result source="untrusted" field="text" fence="[^"]+">\nSpring\n\nHigh water at 6\. .*\n<\/tool-result/u,
    ),
  ]);
});

test('it opens no link of a call for the conversation', async () => {
  const ctx = await setupTest();

  ctx.speech.script(
    { use: [{ name: 'web_search', input: { query: 'spring tides' } }] },
    { say: 'I found one.' },
  );

  await ctx.phone.startCall();

  ctx.speech.hear('Look for the spring tides.');

  await ctx.waitForCallResult(1);

  ctx.script(
    { toolUses: [{ name: 'web_fetch', input: { linkID: 'L1' } }] },
    { text: 'I know no such link.' },
  );

  await ctx.ask('Open the link.');
  await ctx.waitForResultWith('L1 is no link of this conversation');

  expect(ctx.requests).toStrictEqual(['127.0.0.1/api/v1/search']);
});

test('it opens no link and no page of an earlier call on the next one', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Noted.' });
  ctx.scriptSummary('You asked about the tides.');

  ctx.speech.script(
    { use: [{ name: 'web_search', input: { query: 'spring tides' } }] },
    { use: [{ name: 'web_fetch', input: { linkID: 'L1' } }] },
    { say: 'High water is at six.' },
  );

  const first = await ctx.phone.startCall();

  ctx.speech.hear('When is high water?');

  const page = await ctx.waitForCallResult(2);

  const pageID = /pag_\w+/u.exec(page)?.[0];

  await ctx.waitForScriptEnd();
  await ctx.act('calls.hang-up', { callID: first.callID });

  ctx.speech.script(
    { use: [{ name: 'web_fetch', input: { linkID: 'L1' } }] },
    { use: [{ name: 'web_fetch', input: { pageID, part: 1 } }] },
    { say: 'I know neither.' },
  );

  await ctx.phone.startCall();

  ctx.speech.hear('Open that page again.');

  const link = await ctx.waitForCallResult(3);
  const again = await ctx.waitForCallResult(4);

  expect({ link, again, requests: ctx.requests }).toStrictEqual({
    link: expect.stringContaining('L1 is no link of this conversation'),
    again: expect.stringContaining('that page ID is from before a fresh start'),
    requests: ['127.0.0.1/api/v1/search', 'tides.test/spring'],
  });
});

test('it drops the pages and links of a call as you hang up, and keeps its report, its record and its results whole', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Noted.' });
  ctx.scriptSummary('High water is at six.');

  ctx.speech.script(
    { use: [{ name: 'web_search', input: { query: 'spring tides' } }] },
    { use: [{ name: 'web_fetch', input: { linkID: 'L1' } }] },
    { say: 'It is at six.' },
  );

  const call = await ctx.phone.startCall();

  ctx.speech.hear('When is high water?');

  await ctx.waitForCallResult(2);

  const during = ctx.readKept();

  await ctx.act('calls.hang-up', { callID: call.callID });

  const after = ctx.readKept();

  const report = await ctx.waitForWords('High water is at six.');
  const record = await ctx.act('threads.read', { threadID: call.threadID });
  const result = await ctx.readFirstResult('web.fetch');

  expect({ during, after, report, record: JSON.stringify(record), result }).toStrictEqual({
    during: { pages: [call.callID], links: [call.callID, call.callID] },
    after: { pages: [], links: [] },
    report: expect.stringContaining('High water is at six.'),
    record: expect.stringContaining('When is high water?'),
    result: expect.stringContaining('High water at 6.'),
  });
});

test.each([
  {
    outcome: 'refuses a fetch by a link ID of the call',
    input: () => ({ linkID: 'L1' }),
    told: 'L1 is no link of this conversation',
    requests: ['127.0.0.1/api/v1/search'],
  },
  {
    outcome: 'gives the conversation the page of a fetch by URL',
    input: (toURL: (address: string) => string) => ({ url: toURL('tides.test/spring') }),
    told: 'High water at 6.',
    requests: ['127.0.0.1/api/v1/search', 'tides.test/spring'],
  },
])('it $outcome that you approve after the call', async (row) => {
  const ctx = await setupTest();

  await ctx.act('rules.change', {
    kind: 'write',
    body: { name: 'ask about pages', ruling: 'ask', effects: ['web.fetch'] },
  });

  ctx.script({ text: 'Noted.' }, { text: 'Heard.' });
  ctx.scriptSummary('You asked about the tides.');

  ctx.speech.script(
    { use: [{ name: 'web_search', input: { query: 'spring tides' } }] },
    { use: [{ name: 'web_fetch', input: row.input(ctx.toURL) }] },
    { say: 'A card waits for you.' },
  );

  const call = await ctx.phone.startCall();

  ctx.speech.hear('Open the spring tides.');

  await ctx.waitForCallResult(2);
  await ctx.act('calls.hang-up', { callID: call.callID });
  await ctx.waitForWords('You asked about the tides.');
  await ctx.approve();
  await ctx.waitForWords(row.told);

  expect(ctx.requests).toStrictEqual([...row.requests]);
});

test('it drops the pages and links of a call that ends because its browser never came back', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Noted.' });
  ctx.scriptSummary('High water is at six.');

  ctx.speech.script(
    { use: [{ name: 'web_search', input: { query: 'spring tides' } }] },
    { use: [{ name: 'web_fetch', input: { linkID: 'L1' } }] },
    { say: 'It is at six.' },
  );

  const call = await ctx.phone.startCall();

  ctx.speech.hear('When is high water?');

  await ctx.waitForCallResult(2);

  call.drop();

  await ctx.passUntilNoCall();

  const after = ctx.readKept();

  const report = await ctx.waitForWords('High water is at six.');

  expect({ after, report }).toStrictEqual({
    after: { pages: [], links: [] },
    report: expect.stringContaining('High water is at six.'),
  });
});

test('it keeps no link of a search that is out as its call ends', async () => {
  const ctx = await setupTest();

  const gate = Promise.withResolvers<void>();

  ctx.found.gate = gate.promise;

  ctx.script({ text: 'Noted.' });
  ctx.scriptSummary('You asked about the tides.');
  ctx.speech.script({ use: [{ name: 'web_search', input: { query: 'spring tides' } }] });

  const call = await ctx.phone.startCall();

  ctx.speech.hear('Look for the spring tides.');

  await ctx.waitForRequests(1);
  await ctx.act('calls.hang-up', { callID: call.callID });

  gate.resolve();

  await ctx.waitForRefused('web.search');

  expect(ctx.readKept()).toStrictEqual({ pages: [], links: [] });
});

test('it refuses a URL with a secret that was only spoken on a call', async () => {
  const ctx = await setupTest();

  const url = `${ctx.toURL('tides.test/spring')}?key=pear-pear-pear-pear`;

  ctx.speech.script(
    { use: [{ name: 'web_fetch', input: { url } }] },
    { say: 'I may not open that.' },
  );

  await ctx.phone.startCall();

  ctx.speech.hear(url);

  const refused = await ctx.waitForCallResult(1);

  expect({ refused, requests: ctx.requests }).toStrictEqual({
    refused: expect.stringContaining('the address holds a secret (kept)'),
    requests: [],
  });
});

test('it gives a call the hits of a search that you approve while you talk', async () => {
  const ctx = await setupTest();

  await ctx.act('rules.change', {
    kind: 'write',
    body: { name: 'ask about searches', ruling: 'ask', effects: ['web.search'] },
  });

  ctx.speech.script(
    { use: [{ name: 'web_search', input: { query: 'spring tides' } }] },
    { say: 'A card waits for you.' },
  );

  await ctx.phone.startCall();

  ctx.speech.hear('Look for the spring tides.');

  await ctx.waitForCallResult(1);
  await ctx.approve();

  const told = await ctx.waitForTold('Spring tides');

  ctx.speech.script(
    { use: [{ name: 'web_fetch', input: { linkID: 'L1' } }] },
    { say: 'It is at six.' },
  );

  ctx.speech.hear('Open it.');

  const page = await ctx.waitForCallResult(2);

  expect([told, page]).toStrictEqual([
    expect.stringContaining('L1'),
    expect.stringContaining('High water at 6.'),
  ]);
});

test('it gives the conversation the hits of a search that you approve after the call, with links that it can open', async () => {
  const ctx = await setupTest();

  await ctx.act('rules.change', {
    kind: 'write',
    body: { name: 'ask about searches', ruling: 'ask', effects: ['web.search'] },
  });

  ctx.script({ text: 'Noted.' });
  ctx.scriptSummary('You asked about the tides.');

  ctx.speech.script(
    { use: [{ name: 'web_search', input: { query: 'spring tides' } }] },
    { say: 'A card waits for you.' },
  );

  const call = await ctx.phone.startCall();

  ctx.speech.hear('Look for the spring tides.');

  await ctx.waitForCallResult(1);
  await ctx.act('calls.hang-up', { callID: call.callID });
  await ctx.waitForWords('You asked about the tides.');

  ctx.script(
    { toolUses: [{ name: 'web_fetch', input: { linkID: 'L1' } }] },
    { text: 'High water is at six.' },
  );

  await ctx.approve();

  const page = await ctx.waitForResultWith('High water at 6.');

  expect(page).toContain('High water at 6.');
});
