import { expect, test } from 'bun:test';
import type { ReadInput } from '../chat/schema/read-input.ts';
import { pickDoneValue } from '../test-utils/pick-done-value.ts';
import { startThreadHost } from '../test-utils/start-thread-host.ts';
import { writePublication } from './write-publication.ts';

// A chat that holds one private report, with a way to publish more after it that name no message,
// each as old a slot in the history as a report is.
async function setupTest() {
  const host = await startThreadHost();

  host.scriptCheck({ text: 'Fares are unchanged.' });

  await host.you().act('conversation.create', {
    message: 'Check the fares.',
    report: { threadID: 'conversation' },
  });

  await host.settle();

  const inboxID = host.requests.at(-1)?.cacheKey ?? '';

  const publishEmpty = (count: number) =>
    host.writeAsFeature(async (tx) => {
      for (let index = 0; index < count; index += 1) {
        await writePublication(tx, {
          threadID: 'conversation',
          messageID: `msg_none_${String(index)}`,
          inboxID,
          senderInboxID: null,
          assignmentID: null,
          turnID: null,
          audience: 'user',
          readerIDs: [],
        });
      }
    });

  return { ...host, publishEmpty };
}

test('it shows a report that follows 500 others on the newest page', async () => {
  const ctx = await setupTest();

  await ctx.publishEmpty(500);

  ctx.scriptCheck({ text: 'Fares went up.' });

  await ctx.you().act('conversation.create', {
    message: 'Check again.',
    report: { threadID: 'conversation' },
  });

  await ctx.settle();

  const read = await ctx.you().act('conversation.read', { newest: true });

  expect(JSON.stringify(pickDoneValue(read))).toContain('Fares went up.');
});

test('it keeps an older report within reach behind a page of newer ones', async () => {
  const ctx = await setupTest();

  await ctx.publishEmpty(50);

  const newest = await ctx.you().act('conversation.history', { threadID: 'conversation' });

  const page = pickDoneValue(newest);
  const cursor = 'next' in page ? (page.next ?? '') : '';

  const older = await ctx.you().act('conversation.history', { threadID: 'conversation', cursor });

  expect({ cursor: cursor === '', older: JSON.stringify(older) }).toMatchObject({
    cursor: false,
    older: expect.stringContaining('Fares are unchanged.'),
  });
});

test('it pages reports and messages together, each once, from either end', async () => {
  const ctx = await setupTest();

  ctx.scriptMain({ text: 'Noted.' }, { text: 'Noted again.' });
  ctx.scriptCheck({ text: 'Fares went up.' });

  await ctx.post('Watch the fares.');
  await ctx.settle();

  await ctx.you().act('conversation.create', {
    message: 'Check again.',
    report: { threadID: 'conversation' },
  });

  await ctx.settle();
  await ctx.post('Anything new?');
  await ctx.settle();

  const readPage = async (input: ReadInput) => {
    const read = await ctx.you().act('conversation.read', input);

    return pickDoneValue(read);
  };

  const all = await readPage({});
  const back = await readPage({ newest: true, limit: 2 });

  let oldest = back[0]?.messageID ?? '';

  while (oldest !== '') {
    const older = await readPage({ beforeMessageID: oldest, limit: 2 });

    back.unshift(...older);

    oldest = older[0]?.messageID ?? '';
  }

  const forward = await readPage({ limit: 2 });

  let newest = forward.at(-1)?.messageID ?? '';

  while (newest !== '') {
    const newer = await readPage({ afterMessageID: newest, limit: 2 });

    forward.push(...newer);

    newest = newer.at(-1)?.messageID ?? '';
  }

  const report = await readPage({ messageID: all[0]?.messageID ?? '' });

  expect({
    all: all.map((message) => ('text' in message ? message.text : message.state)),
    back,
    forward,
    report,
  }).toStrictEqual({
    all: [
      'Fares are unchanged.',
      'Watch the fares.',
      'Noted.',
      'Fares went up.',
      'Anything new?',
      'Noted again.',
    ],
    back: all,
    forward: all,
    report: all.slice(0, 1),
  });
});

test('it lists a forgotten report among the forgotten messages, page by page', async () => {
  const ctx = await setupTest();

  ctx.scriptMain({ text: 'Noted.' });
  ctx.scriptCheck({ text: 'Fares went up.' });

  await ctx.post('Watch the fares.');
  await ctx.settle();

  await ctx.you().act('conversation.create', {
    message: 'Check again.',
    report: { threadID: 'conversation' },
  });

  await ctx.settle();

  const readPage = async (input: ReadInput) => {
    const read = await ctx.you().act('conversation.read', input);

    return pickDoneValue(read).map((message) => [message.messageID, message.state]);
  };

  const [report, asked] = await readPage({});

  const reportID = report?.[0] ?? '';
  const askedID = asked?.[0] ?? '';

  await ctx.you().act('conversation.forget', { messageID: reportID });
  await ctx.you().act('conversation.forget', { messageID: askedID });

  // The reports that follow push the forgotten one far from the newest.
  await ctx.publishEmpty(50);

  expect({
    all: await readPage({ forgotten: true }),
    newest: await readPage({ forgotten: true, newest: true, limit: 1 }),
    before: await readPage({ forgotten: true, beforeMessageID: askedID, limit: 1 }),
    beforeAll: await readPage({ forgotten: true, beforeMessageID: reportID, limit: 1 }),
    after: await readPage({ forgotten: true, afterMessageID: reportID, limit: 1 }),
    one: await readPage({ forgotten: true, messageID: reportID }),
  }).toStrictEqual({
    all: [
      [reportID, 'forgotten'],
      [askedID, 'forgotten'],
    ],
    newest: [[askedID, 'forgotten']],
    before: [[reportID, 'forgotten']],
    beforeAll: [],
    after: [[askedID, 'forgotten']],
    one: [[reportID, 'forgotten']],
  });
});
