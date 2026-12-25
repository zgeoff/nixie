import { expect, onTestFinished, test } from 'bun:test';
import { tmpdir } from 'node:os';
import { formatLinkMark } from '@heynixie/page-text';
import { startProcessSandboxes } from '@heynixie/sandbox/test-utils';
import { buildAnswerGuest } from '../test-utils/build-answer-guest.ts';
import { readPageGuest } from '../test-utils/read-page-guest.ts';
import { createPageReader } from './create-page-reader.ts';

async function setupTest() {
  const reader = createPageReader({ image: 'guest:1', guestScript: await readPageGuest() });
  const sandboxes = startProcessSandboxes(tmpdir());
  const id = crypto.randomUUID();

  onTestFinished(() => sandboxes.destroy(id));

  const guest = await sandboxes.create(
    id,
    { image: reader.image, limits: reader.limits, network: 'none' },
    null,
  );

  return { reader, guest };
}

test('it reads a page in the program of a sandbox', async () => {
  const ctx = await setupTest();

  const page = await ctx.reader.readText(
    ctx.guest,
    {
      bytes: new TextEncoder().encode(
        '<title>Tides</title><p>High water at 6. <a href="/neap">Neap tides</a></p>',
      ),
      contentType: 'text/html; charset=utf-8',
      url: 'https://tides.test/spring',
    },
    10_000,
    new AbortController().signal,
  );

  expect(page).toStrictEqual({
    text: `Tides\n\nHigh water at 6. Neap tides ${formatLinkMark(0)}`,
    links: ['https://tides.test/neap'],
    isCut: false,
  });
});

test('it reads a page of 2 MiB whole', async () => {
  const ctx = await setupTest();

  const line = 'The tide turns twice a day. ';
  const text = line.repeat(Math.ceil((2 * 1024 * 1024) / line.length));

  const page = await ctx.reader.readText(
    ctx.guest,
    {
      bytes: new TextEncoder().encode(text),
      contentType: 'text/plain',
      url: 'https://tides.test/all',
    },
    6 * 1024 * 1024,
    new AbortController().signal,
  );

  expect({ isWhole: page.text === text, isCut: page.isCut }).toStrictEqual({
    isWhole: true,
    isCut: false,
  });
});

test.each([
  ['a link that is no web address', { links: ['file:///etc/passwd'], isCut: false }, 'Tides'],
  [
    'a link of 9000 characters',
    { links: [`https://tides.test/${'a'.repeat(9000)}`], isCut: false },
    'T',
  ],
  [
    'more links than its text can mark',
    { links: Array.from({ length: 200 }, () => 'https://a.test/'), isCut: false },
    'T',
  ],
  ['more text than it may', { links: [], isCut: false }, 'T'.repeat(1001)],
  ['a field that nixie never asked for', { links: [], isCut: false, isTrusted: true }, 'Tides'],
])('it refuses an answer with %s', async (_, answer, text) => {
  const ctx = await setupTest();

  const reader = createPageReader({
    image: 'guest:1',
    guestScript: buildAnswerGuest(answer, text),
  });

  const reading = reader.readText(
    ctx.guest,
    { bytes: new Uint8Array(1), contentType: 'text/plain', url: null },
    1000,
    new AbortController().signal,
  );

  await expect(reading).rejects.toThrow();
});

test('it takes an answer of the right shape from the same program', async () => {
  const ctx = await setupTest();

  const reader = createPageReader({
    image: 'guest:1',
    guestScript: buildAnswerGuest({ links: ['https://tides.test/'], isCut: false }, 'Tides'),
  });

  const page = await reader.readText(
    ctx.guest,
    { bytes: new Uint8Array(1), contentType: 'text/plain', url: null },
    1000,
    new AbortController().signal,
  );

  expect(page).toStrictEqual({ links: ['https://tides.test/'], isCut: false, text: 'Tides' });
});

test('it stops reading when the signal aborts', async () => {
  const ctx = await setupTest();

  const reading = ctx.reader.readText(
    ctx.guest,
    { bytes: new Uint8Array(1), contentType: 'text/plain', url: null },
    100,
    AbortSignal.abort(new Error('the page came too late')),
  );

  await expect(reading).rejects.toThrow('the page came too late');
});
