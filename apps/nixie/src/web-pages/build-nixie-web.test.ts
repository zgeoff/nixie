import { expect, test } from 'bun:test';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { field } from '@heynixie/kernel';
import { buildKey } from '@heynixie/secrets/test-utils';
import { pickWebSettings } from '../start/pick-web-settings.ts';
import { startWebJourney } from './test-utils/start-web-journey.ts';

test('it searches, reads a page that it found, and follows a link of that page', async () => {
  const ctx = await startWebJourney([
    { toolUses: [{ name: 'web_search', input: { query: 'spring tides' } }] },
    { toolUses: [{ name: 'web_fetch', input: { linkID: 'L1' } }] },
    { toolUses: [{ name: 'web_fetch', input: { linkID: 'L2' } }] },
    { text: 'Low water is at noon.' },
  ]);

  ctx.found.hits = [
    { title: 'Spring <strong>tides</strong>', url: ctx.toURL('tides.test/spring') },
  ];

  ctx.writePage(
    'tides.test/spring',
    `<title>Spring</title><article><p>High water at 6. <a href="${ctx.toURL('quay.test/neap')}">Neap tides</a></p></article>`,
  );

  ctx.writePage('quay.test/neap', '<article><p>Low water at noon&mdash;mostly.</p></article>');

  await ctx.act('web.connect', { key: 'pear-pear-pear-pear' });
  await ctx.ask('When is low water?');

  const hits = await ctx.waitForResult(2);
  const first = await ctx.waitForResult(3);
  const second = await ctx.waitForResult(4);

  expect({ hits, first, second, requests: ctx.requests }).toStrictEqual({
    hits: expect.stringContaining('Spring tides'),
    first: expect.stringMatching(/High water at 6\. Neap tides \[L2 · quay\.test/u),
    second: expect.stringContaining('Low water at noon—mostly.'),
    requests: ['127.0.0.1/api/v1/search', 'tides.test/spring', 'quay.test/neap'],
  });
});

test('it goes by the search address and the price of the settings', async () => {
  const ctx = await startWebJourney(
    [
      { toolUses: [{ name: 'web_search', input: { query: 'spring tides' } }] },
      { text: 'High water is at 6.' },
    ],
    pickWebSettings({
      NIXIE_SEARCH_PRICE_MICROS: 15_000,
      NIXIE_SEARCH_API_URL: 'https://kagi.com/api/v2',
    }),
  );

  await ctx.act('web.connect', { key: 'pear-pear-pear-pear' });
  await ctx.ask('When are the tides?');
  await ctx.waitForResult(2);

  const charges = await ctx.act('spending.list-charges', { period: 'day', tool: 'web.search' });

  expect({ charges, requests: ctx.requests }).toMatchObject({
    charges: { charges: [{ dollars: 0.015 }] },
    requests: ['127.0.0.1/api/v2/search'],
  });
});

test('it resolves the links of a page against the address where a redirect ended', async () => {
  const ctx = await startWebJourney();

  ctx.script(
    { toolUses: [{ name: 'web_fetch', input: { url: ctx.toURL('tides.test/spring') } }] },
    { toolUses: [{ name: 'web_fetch', input: { linkID: 'L1' } }] },
    { text: 'Low water is at noon.' },
  );

  ctx.writeRedirect('tides.test/spring', ctx.toURL('quay.test/tables/spring'));
  ctx.writePage('quay.test/tables/spring', '<article><p><a href="neap">Neap</a></p></article>');
  ctx.writePage('quay.test/tables/neap', '<article><p>Low water at noon.</p></article>');

  await ctx.ask('When is low water?');
  await ctx.waitForResult(3);

  expect(ctx.requests).toStrictEqual([
    'tides.test/spring',
    'quay.test/tables/spring',
    'quay.test/tables/neap',
  ]);
});

test('it follows a redirect to a host with a user name and a dot at its end, and shows neither', async () => {
  const ctx = await startWebJourney();

  ctx.script(
    { toolUses: [{ name: 'web_fetch', input: { url: ctx.toURL('tides.test/spring') } }] },
    { text: 'High water is at 6.' },
  );

  ctx.writeRedirect('tides.test/spring', ctx.toURL('marrow@quay.test./in'));
  ctx.writePage('quay.test/in', '<article><p>High water at 6.</p></article>');

  await ctx.ask('When is high water?');

  const result = await ctx.waitForResult(2);

  expect({ result, requests: ctx.requests }).toStrictEqual({
    result: expect.stringMatching(/^(?![^]*marrow)[^]*High water at 6\./u),
    requests: ['tides.test/spring', 'quay.test/in'],
  });
});

test('it tells the assistant when to search again after a rate limit', async () => {
  const ctx = await startWebJourney([
    { toolUses: [{ name: 'web_search', input: { query: 'spring tides' } }] },
    { text: 'I can search again in a minute.' },
  ]);

  ctx.found.limit = { retryAfterSeconds: 60 };

  await ctx.act('web.connect', { key: 'pear-pear-pear-pear' });
  await ctx.ask('When are the tides?');

  const result = await ctx.waitForResult(2);

  expect(result).toMatch(/"retryAfter":"2027-01-04T00:01:0\d/u);
});

test('it tells the assistant why the ID of a page opens nothing', async () => {
  const ctx = await startWebJourney();

  ctx.script(
    { toolUses: [{ name: 'web_fetch', input: { url: ctx.toURL('tides.test/spring') } }] },
    { text: 'I read it.' },
  );

  ctx.writePage('tides.test/spring', '<article><p>High water at 6.</p></article>');

  await ctx.ask('Read the page of the tides.');

  const pageID = await ctx.waitForPageID();

  await ctx.act('conversation.start-fresh', {
    threadID: field.id('conversation.thread').parse(CONVERSATION_THREAD_ID),
  });

  ctx.script(
    { toolUses: [{ name: 'web_fetch', input: { pageID, part: 1 } }] },
    { text: 'It is from before.' },
  );

  await ctx.ask('Read that page again.');

  const before = await ctx.waitForResult(4);

  await ctx.forget(pageID);

  ctx.script(
    { toolUses: [{ name: 'web_fetch', input: { pageID, part: 1 } }] },
    { text: 'It is gone.' },
  );

  await ctx.ask('And now?');

  const forgotten = await ctx.waitForResultWith('it was forgotten or damaged, or the ID is wrong');

  expect({ before, forgotten }).toStrictEqual({
    before: expect.stringContaining('A page ID works only in the session'),
    forgotten: expect.stringContaining('nixie can open no page with that ID'),
  });
});

test('it keeps an open page once you forget a message of its conversation', async () => {
  const ctx = await startWebJourney();

  ctx.script(
    { toolUses: [{ name: 'web_fetch', input: { url: ctx.toURL('tides.test/spring') } }] },
    { text: 'I read it.' },
  );

  ctx.writePage('tides.test/spring', '<article><p>High water at 6.</p></article>');

  const posted = await ctx.ask('Read the page of the tides.');
  const pageID = await ctx.waitForPageID();

  await ctx.act('conversation.forget', posted);

  ctx.script(
    { toolUses: [{ name: 'web_fetch', input: { pageID, part: 1 } }] },
    { text: 'High water at 6.' },
  );

  await ctx.ask('Read that page again.');

  const result = await ctx.waitForResultWith('High water at 6.');

  expect(result).toInclude('High water at 6.');
});

test('it opens no address with the saved search key as its login, asked for or redirected to', async () => {
  const ctx = await startWebJourney();

  const toKeyURL = (address: string) =>
    ctx.toURL(address).replace('http://', 'http://pear-pear-pear-pear@');

  ctx.script(
    { toolUses: [{ name: 'web_fetch', input: { url: toKeyURL('quay.test/in') } }] },
    { toolUses: [{ name: 'web_fetch', input: { url: ctx.toURL('tides.test/spring') } }] },
    { text: 'Both addresses hold a secret.' },
  );

  ctx.writeRedirect('tides.test/spring', toKeyURL('quay.test/in'));

  await ctx.act('web.connect', { key: 'pear-pear-pear-pear' });
  await ctx.ask('Read the page of the quay.');

  const asked = await ctx.waitForResult(2);
  const redirected = await ctx.waitForResult(3);

  expect({ asked, redirected, requests: ctx.requests }).toStrictEqual({
    asked: expect.stringContaining('the address holds a secret (kept)'),
    redirected: expect.stringContaining('redirected to an address that holds a secret (kept)'),
    requests: ['tides.test/spring'],
  });
});

test('it opens an address whose login looks like a key that nixie does not keep, asked for or redirected to', async () => {
  const ctx = await startWebJourney();

  const key = `ghp_${buildKey('alphanumeric', 36)}`;
  const toKeyURL = (address: string) => ctx.toURL(address).replace('http://', `http://${key}@`);

  ctx.script(
    { toolUses: [{ name: 'web_fetch', input: { url: toKeyURL('quay.test/in') } }] },
    { toolUses: [{ name: 'web_fetch', input: { url: ctx.toURL('tides.test/spring') } }] },
    { text: 'The quay opens at six.' },
  );

  ctx.writeRedirect('tides.test/spring', toKeyURL('quay.test/hours'));
  ctx.writePage('quay.test/in', '<article><p>The quay opens at six.</p></article>');
  ctx.writePage('quay.test/hours', '<article><p>The quay closes at noon.</p></article>');

  await ctx.ask('Read the page of the quay.');

  const asked = await ctx.waitForResult(2);
  const redirected = await ctx.waitForResult(3);

  expect({ asked, redirected, requests: ctx.requests }).toStrictEqual({
    asked: expect.stringContaining('The quay opens at six.'),
    redirected: expect.stringContaining('The quay closes at noon.'),
    requests: ['quay.test/in', 'tides.test/spring', 'quay.test/hours'],
  });
});

test('it sends an address with a token that nixie does not keep', async () => {
  const ctx = await startWebJourney();

  const fixture = ['x4P9m7T', '2w8R3y5'].join('');
  const url = ctx.toURL(`quay.test/hours?token=${fixture}`);

  ctx.script(
    { toolUses: [{ name: 'web_fetch', input: { url } }] },
    { text: 'The quay opens at six.' },
  );

  ctx.writePage('quay.test/hours', '<article><p>The quay opens at six.</p></article>');

  await ctx.ask('When does the quay open?');

  const result = await ctx.waitForResult(2);

  expect({ result, requests: ctx.requests }).toStrictEqual({
    result: expect.stringContaining('The quay opens at six.'),
    requests: ['quay.test/hours'],
  });
});

test.each([
  ['a user name alone', 'gate'],
  ['a placeholder for a password', 'gate:{token}'],
])('it opens an address with %s', async (_, login) => {
  const ctx = await startWebJourney();

  const url = ctx.toURL('tides.test/spring').replace('http://', `http://${login}@`);

  ctx.script({ toolUses: [{ name: 'web_fetch', input: { url } }] }, { text: 'High at 6.' });
  ctx.writePage('tides.test/spring', '<article><p>High water at 6.</p></article>');

  await ctx.ask('When is high water?');

  const result = await ctx.waitForResult(2);

  expect(result).toInclude('High water at 6.');
});

test.each([
  ['an ordinary name and password', 'gate:marrow'],
  [
    'the account and the token of a phone service',
    `AC${buildKey('hex', 32)}:${buildKey('hex', 32, 2)}`,
  ],
])('it opens an address with %s, asked for, redirected to or behind a link', async (_, login) => {
  const ctx = await startWebJourney();

  const toLoginURL = (address: string) => ctx.toURL(address).replace('http://', `http://${login}@`);

  ctx.script(
    { toolUses: [{ name: 'web_fetch', input: { url: toLoginURL('quay.test/in') } }] },
    { toolUses: [{ name: 'web_fetch', input: { url: ctx.toURL('tides.test/spring') } }] },
    { toolUses: [{ name: 'web_fetch', input: { url: ctx.toURL('tides.test/links') } }] },
    { toolUses: [{ name: 'web_fetch', input: { linkID: 'L1' } }] },
    { text: 'The quay opens at six.' },
  );

  ctx.writeRedirect('tides.test/spring', toLoginURL('quay.test/hours'));

  ctx.writePage(
    'tides.test/links',
    `<article><p><a href="${toLoginURL('quay.test/boats')}">Quay</a></p></article>`,
  );

  ctx.writePage('quay.test/in', '<article><p>The quay opens at six.</p></article>');
  ctx.writePage('quay.test/hours', '<article><p>The quay closes at noon.</p></article>');
  ctx.writePage('quay.test/boats', '<article><p>The last boat leaves at ten.</p></article>');

  await ctx.ask('Read the page of the quay.');

  const asked = await ctx.waitForResult(2);
  const redirected = await ctx.waitForResult(3);
  const linked = await ctx.waitForResult(5);

  expect({ asked, redirected, linked, requests: ctx.requests }).toStrictEqual({
    asked: expect.stringContaining('The quay opens at six.'),
    redirected: expect.stringContaining('The quay closes at noon.'),
    linked: expect.stringContaining('The last boat leaves at ten.'),
    requests: [
      'quay.test/in',
      'tides.test/spring',
      'quay.test/hours',
      'tides.test/links',
      'quay.test/boats',
    ],
  });
});

test('it opens no address whose login you saved as the search key before you approved the fetch', async () => {
  const ctx = await startWebJourney();

  await ctx.act('rules.change', {
    kind: 'write',
    body: { name: 'ask about pages', ruling: 'ask', effects: ['web.fetch'] },
  });

  const url = ctx.toURL('tides.test/spring').replace('http://', 'http://pear-pear-pear-pear@');

  ctx.script({ toolUses: [{ name: 'web_fetch', input: { url } }] }, { text: 'A card waits.' });

  await ctx.ask('Read the page of the tides.');
  await ctx.waitForResult(2);
  await ctx.act('web.connect', { key: 'pear-pear-pear-pear' });
  await ctx.approve();
  await ctx.waitForRefused('web.fetch');

  expect(ctx.requests).toStrictEqual([]);
});

test('it never reaches a site that a rule denies, asked for or redirected to', async () => {
  const ctx = await startWebJourney();

  ctx.script(
    { toolUses: [{ name: 'web_fetch', input: { url: ctx.toURL('quay.test/in') } }] },
    { toolUses: [{ name: 'web_fetch', input: { url: ctx.toURL('tides.test/spring') } }] },
    { text: 'I may not go there.' },
  );

  ctx.writeRedirect('tides.test/spring', ctx.toURL('QUAY.test/in'));

  await ctx.act('rules.change', {
    kind: 'write',
    body: {
      name: 'never the quay',
      ruling: 'deny',
      impact: { destinations: [{ kind: 'host', in: ['quay.test'] }] },
    },
  });

  await ctx.ask('Read the page of the quay.');

  const asked = await ctx.waitForResult(2);
  const redirected = await ctx.waitForResult(3);
  const cards = await ctx.act('kernel.questions', { state: 'open' });

  expect({ asked, redirected, cards, requests: ctx.requests }).toStrictEqual({
    asked: expect.stringContaining('never the quay'),
    redirected: expect.stringContaining('tides.test redirected to quay.test'),
    cards: [],
    requests: ['tides.test/spring'],
  });
});

test.each([
  ['the site in capitals with a final dot', 'quay.test', 'QUAY.test.'],
  ['the site with www', 'quay.test', 'www.quay.test'],
  ['a subdomain of the site', 'https://www.quay.test/in', 'cdn.quay.test'],
  ['the site in its own letters', 'xn--bcher-kva.test', 'bücher.test'],
  ['the site after another as a user name', 'quay.test', 'tides.test@quay.test'],
])(
  'it never reaches a place you blocked, asked for or redirected to, written as %s',
  async (_title, blocked, host) => {
    const ctx = await startWebJourney();

    ctx.script(
      { toolUses: [{ name: 'web_fetch', input: { url: ctx.toURL(`${host}/in`) } }] },
      { toolUses: [{ name: 'web_fetch', input: { url: ctx.toURL('tides.test/spring') } }] },
      { text: 'You blocked that place.' },
    );

    ctx.writeRedirect('tides.test/spring', ctx.toURL(`${host}/in`));

    await ctx.act('places.block', { place: blocked });
    await ctx.ask('Read the page of the quay.');

    const asked = await ctx.waitForResult(2);
    const redirected = await ctx.waitForResult(3);
    const cards = await ctx.act('kernel.questions', { state: 'open' });

    expect({ asked, redirected, cards, requests: ctx.requests }).toStrictEqual({
      asked: expect.stringContaining('deny-blocked'),
      redirected: expect.stringMatching(/tides\.test redirected to .*deny-blocked/u),
      cards: [],
      requests: ['tides.test/spring'],
    });
  },
);

test.each([
  [['127.0.0.1']],
  [['::ffff:127.0.0.1']],
  [['10.0.0.7']],
  [['169.254.169.254']],
  [['93.184.215.14', '192.168.1.4']],
])('it never follows a redirect to a name that leads to %p', async (addresses) => {
  const ctx = await startWebJourney();

  ctx.names.set('router.test', addresses);

  ctx.script(
    { toolUses: [{ name: 'web_fetch', input: { url: ctx.toURL('tides.test/spring') } }] },
    { text: 'I may not go there.' },
  );

  ctx.writeRedirect('tides.test/spring', ctx.toURL('router.test/admin'));

  await ctx.ask('Read the page of the tides.');

  const result = await ctx.waitForResult(2);
  const cards = await ctx.act('kernel.questions', { state: 'open' });

  expect({ result, cards, requests: ctx.requests }).toStrictEqual({
    result: expect.stringContaining('nixie did not contact http://router.test'),
    cards: [],
    requests: ['tides.test/spring'],
  });
});

test('it opens no link that a page showed before the conversation started afresh', async () => {
  const ctx = await startWebJourney();

  const gate = Promise.withResolvers<Response>();
  const asked = Promise.withResolvers<void>();

  ctx.script(
    { toolUses: [{ name: 'web_fetch', input: { url: ctx.toURL('tides.test/spring') } }] },
    {
      when: (request) => JSON.stringify(request.messages).includes('Open the link'),
      toolUses: [{ name: 'web_fetch', input: { linkID: 'L1' } }],
    },
    { text: 'That is all.' },
    { text: 'That is all.' },
  );

  ctx.writeSite('tides.test/spring', () => {
    asked.resolve();

    return gate.promise;
  });

  await ctx.ask('Read the page of the tides.');

  await asked.promise;

  await ctx.act('conversation.start-fresh', {
    threadID: field.id('conversation.thread').parse(CONVERSATION_THREAD_ID),
  });

  gate.resolve(
    new Response('<p><a href="/neap">Neap</a></p>', { headers: { 'content-type': 'text/html' } }),
  );

  await ctx.ask('Open the link of that page.');
  await ctx.waitForResultWith('L1 is no link of this session');

  expect(ctx.requests).toStrictEqual(['tides.test/spring']);
});

test('it gives a code run the text of a page that the conversation fetched', async () => {
  const ctx = await startWebJourney();

  ctx.script(
    { toolUses: [{ name: 'web_fetch', input: { url: ctx.toURL('tides.test/spring') } }] },
    { text: 'I read it.' },
  );

  ctx.writePage('tides.test/spring', '<article><p>High water at 6.</p></article>');

  await ctx.ask('Read the page of the tides.');

  const pageID = await ctx.waitForPageID();

  ctx.script(
    {
      toolUses: [
        {
          name: 'code_run',
          input: {
            language: 'bash',
            program: 'cat tides.txt',
            files: [{ path: 'tides.txt', pageID }],
          },
        },
      ],
    },
    { text: 'The program printed the time of high water.' },
  );

  await ctx.ask('Run a program on that page.');

  const ran = await ctx.waitForResult(4);

  expect(ran).toMatch(/"kind":"ran"[^]*High water at 6\./u);
});

test('it gives a code run no page that you forgot', async () => {
  const ctx = await startWebJourney();

  ctx.script(
    { toolUses: [{ name: 'web_fetch', input: { url: ctx.toURL('tides.test/spring') } }] },
    { text: 'I read it.' },
  );

  ctx.writePage('tides.test/spring', '<article><p>High water at 6.</p></article>');

  await ctx.ask('Read the page of the tides.');

  const pageID = await ctx.waitForPageID();

  await ctx.forget(pageID);

  ctx.script(
    {
      toolUses: [
        {
          name: 'code_run',
          input: {
            language: 'bash',
            program: 'cat tides.txt',
            files: [{ path: 'tides.txt', pageID }],
          },
        },
      ],
    },
    { text: 'That page is gone.' },
  );

  await ctx.ask('Run a program on that page.');

  const refused = await ctx.waitForResult(4);

  expect(refused).toBe(
    'No page stored for you has the ID given for tides.txt. Fetch the page again.',
  );
});

test('it gives a code run no page that the conversation fetched before it started afresh', async () => {
  const ctx = await startWebJourney();

  ctx.script(
    { toolUses: [{ name: 'web_fetch', input: { url: ctx.toURL('tides.test/spring') } }] },
    { text: 'I read it.' },
  );

  ctx.writePage('tides.test/spring', '<article><p>High water at 6.</p></article>');

  await ctx.ask('Read the page of the tides.');

  const pageID = await ctx.waitForPageID();

  await ctx.act('conversation.start-fresh', {
    threadID: field.id('conversation.thread').parse(CONVERSATION_THREAD_ID),
  });

  ctx.script(
    {
      toolUses: [
        {
          name: 'code_run',
          input: {
            language: 'bash',
            program: 'cat tides.txt',
            files: [{ path: 'tides.txt', pageID }],
          },
        },
      ],
    },
    { text: 'That page is gone.' },
  );

  await ctx.ask('Run a program on that page.');

  const refused = await ctx.waitForResult(4);

  expect(refused).toBe(
    'No page stored for you has the ID given for tides.txt. Fetch the page again.',
  );
});

test('it offers web search to the assistant only while it has a key', async () => {
  const ctx = await startWebJourney([{ text: 'Hello.' }]);

  await ctx.ask('Hello?');

  const before = await ctx.waitForTools(1);

  await ctx.act('web.connect', { key: 'pear-pear-pear-pear' });

  ctx.script({ text: 'Hello again.' });

  await ctx.act('conversation.start-fresh', {
    threadID: field.id('conversation.thread').parse(CONVERSATION_THREAD_ID),
  });

  await ctx.ask('And now?');

  const after = await ctx.waitForTools(2);

  expect(
    [before, after].map((tools) => tools.filter((name) => name.startsWith('web_'))),
  ).toStrictEqual([
    ['web_connect', 'web_connection', 'web_disconnect', 'web_fetch'],
    ['web_connect', 'web_connection', 'web_disconnect', 'web_fetch', 'web_search'],
  ]);
});
