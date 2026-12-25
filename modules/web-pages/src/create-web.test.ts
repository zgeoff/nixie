import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startWebHost } from './test-utils/start-web-host.ts';

test('it shows whether it has a key, and which, and never the key', async () => {
  const ctx = await startWebHost();
  const before = await ctx.act('web.connection');

  await ctx.connect('pear-pear-pear-pear');

  const after = await ctx.act('web.connection');

  expect([before, after]).toMatchObject([
    { value: { isConnected: false, provider: 'Index', fingerprint: null } },
    {
      value: {
        isConnected: true,
        provider: 'Index',
        fingerprint: expect.stringMatching(/^[\da-f]{8}$/u),
      },
    },
  ]);
});

test('it replaces the key it has', async () => {
  const ctx = await startWebHost();

  await ctx.connect('pear-pear-pear-pear');

  const before = await ctx.act('web.connection');
  const replaced = await ctx.connect('plum-plum-plum-plum');
  const after = await ctx.act('web.connection');

  expect([replaced, JSON.stringify(before) === JSON.stringify(after)]).toMatchObject([
    { value: { isReplaced: true } },
    false,
  ]);
});

test.each(['short', 'two words here', '1234567890', '1.25e+10000'])(
  'it takes no key that reads %p',
  async (key) => {
    const ctx = await startWebHost();
    const result = await ctx.connect(key);

    expect(result).toMatchObject({ kind: 'invalid' });
  },
);

test('it tags the links of a text of another feature, which web.fetch then opens', async () => {
  const ctx = await startWebHost();

  ctx.writePage('https://quay.test/hire', 'Kayaks by the hour.');

  const text = await ctx.writeTags({
    text: 'Book \u{E000}0\u{E001} or see https://tides.test/spring.',
    links: ['https://quay.test/hire'],
  });

  const page = await ctx.fetch({ linkID: 'L1' });

  expect([text, page]).toMatchObject([
    'Book [L1 · quay.test/hire] or see [L2 · tides.test/spring].',
    { value: { text: 'Kayaks by the hour.' } },
  ]);
});

test('it tags no text for work of no conversation', async () => {
  const ctx = await startWebHost();

  ctx.state.transcriptID = null;

  const text = await ctx.writeTags({ text: 'See https://tides.test/spring.', links: [] });

  expect(text).toBeNull();
});

test('it gives a program the whole text of a page, and only in the conversation that fetched it', async () => {
  const ctx = await startWebHost({ settings: { partBytes: 20 } });

  ctx.writePage('https://tides.test/long', 'High water at six.\nLow water at noon.');

  await ctx.fetch({ url: 'https://tides.test/long' });

  const pageID = await ctx.readNewestPageID();

  invariant(pageID !== null, 'the page is stored');

  const here = await ctx.readPageText(pageID);

  ctx.state.transcriptID = 'another';

  const elsewhere = await ctx.readPageText(pageID);

  expect([here, elsewhere]).toStrictEqual([
    {
      subject: { type: 'web.page', id: pageID },
      text: 'High water at six.\nLow water at noon.',
      isPrivate: false,
    },
    null,
  ]);
});

test('it ends one transcript, and leaves the pages of another', async () => {
  const ctx = await startWebHost();

  ctx.writePage('https://tides.test/spring', 'High at 6.');

  await ctx.fetch({ url: 'https://tides.test/spring' });

  const pageID = await ctx.readNewestPageID();

  ctx.state.transcriptID = 'another';

  await ctx.startAfresh('third');

  ctx.state.transcriptID = 'first';

  const result = await ctx.fetch({ pageID, part: 1 });

  expect(result).toMatchObject({ value: { text: 'High at 6.' } });
});

test('it numbers the links of a new transcript after those that another still has', async () => {
  const ctx = await startWebHost();

  ctx.writePage('https://tides.test/spring', '[neap](https://tides.test/neap)');

  await ctx.fetch({ url: 'https://tides.test/spring' });

  ctx.state.transcriptID = 'another';

  const result = await ctx.fetch({ url: 'https://tides.test/spring' });

  expect(result).toMatchObject({ value: { text: 'neap [L2]' } });
});

test('it shows the address behind a link ID in the record of a call', async () => {
  const ctx = await startWebHost();

  ctx.writePage('https://tides.test/spring', '[neap](https://tides.test/neap)');
  ctx.writePage('https://tides.test/neap', 'Low at noon.');

  await ctx.fetch({ url: 'https://tides.test/spring' });
  await ctx.fetch({ linkID: 'L1' });

  const sentences = await ctx.listSentences('web.fetch');

  expect(sentences).toStrictEqual([
    'Read https://tides.test/spring',
    'Read https://tides.test/neap',
  ]);
});

test('it builds the same tables again from the log, with a forgotten page and one removed for room', async () => {
  const ctx = await startWebHost({ settings: { transcriptBytes: 10 } });

  ctx.writePage('https://tides.test/a', '[neap](https://tides.test/neap)');
  ctx.writePage('https://tides.test/b', 'Low water comes at noon.');
  ctx.writePage('https://tides.test/c', 'Full moon.');

  await ctx.connect();
  await ctx.askIndex({ query: 'tides' });
  await ctx.fetch({ url: 'https://tides.test/a' });
  await ctx.fetch({ url: 'https://tides.test/b' });

  const pageID = await ctx.readNewestPageID();

  await ctx.act('kernel.forget', { subject: { type: 'web.page', id: pageID } });
  await ctx.fetch({ url: 'https://tides.test/c' });

  const live = await ctx.readTables();
  const rebuilt = await ctx.readRebuiltTables();

  expect([rebuilt, live.pages.map((page) => page.is_dropped), live.links.length]).toStrictEqual([
    live,
    [1, 0],
    1,
  ]);
});

test('it never gives a number of a transcript that ended to another link', async () => {
  const ctx = await startWebHost();

  ctx.writePage('https://tides.test/spring', '[neap](https://tides.test/neap)');

  await ctx.fetch({ url: 'https://tides.test/spring' });
  await ctx.startAfresh('second');

  const text = await ctx.writeTags({ text: 'https://quay.test/hire', links: [] });

  await ctx.startAfresh('third');

  const rebuilt = await ctx.readRebuiltTables();

  expect([text, rebuilt.links, rebuilt.lastLink]).toStrictEqual([
    '[L2 · quay.test/hire]',
    [],
    { number: 2 },
  ]);
});

test('it gives every way to write a URL one ID', async () => {
  const ctx = await startWebHost();

  const text = await ctx.writeTags({
    text: 'https://tides.test then HTTPS://Tides.test/ then \u{E000}0\u{E001}',
    links: ['https://tides.test/'],
  });

  expect(text?.match(/L\d+/gu)).toStrictEqual(['L1', 'L1', 'L1']);
});

test('it shows in an opened result where the fetch ended, also when the page is read again by its ID', async () => {
  const ctx = await startWebHost();

  ctx.writeRedirect('https://tides.test/old', 'https://quay.test/new');
  ctx.writePage('https://quay.test/new', 'High at 6.');

  await ctx.fetch({ url: 'https://tides.test/old' });

  const pageID = await ctx.readNewestPageID();

  await ctx.fetch({ pageID, part: 1 });

  const opened = await ctx.openResults('web.fetch');

  expect(opened).toMatchObject([
    { result: { value: { url: 'https://quay.test/new' } } },
    { result: { value: { url: 'https://quay.test/new' } } },
  ]);
});

test('it shows no address of another transcript on an old line or a waiting card', async () => {
  const ctx = await startWebHost();

  ctx.writePage('https://tides.test/spring', '[neap](https://tides.test/neap)');
  ctx.writePage('https://tides.test/neap', 'Low at noon.');

  await ctx.fetch({ url: 'https://tides.test/spring' });
  await ctx.fetch({ linkID: 'L1' });

  ctx.state.denied.set('tides.test', 'ask');

  await ctx.fetch({ linkID: 'L1', fresh: true });
  await ctx.startAfresh('second');
  await ctx.writeTags({ text: 'https://quay.test/hire', links: [] });

  const sentences = await ctx.listSentences('web.fetch');
  const questions = await ctx.act('kernel.questions');

  expect([sentences, questions]).toMatchObject([
    [
      'Read https://tides.test/spring',
      'Read https://tides.test/neap',
      'Read https://tides.test/neap',
    ],
    { value: [{ description: { value: { sentence: 'Read L1' } } }] },
  ]);
});
