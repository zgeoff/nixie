import { expect, test } from 'bun:test';
import { startThreadHost } from '../test-utils/start-thread-host.ts';
import { makeCompactionReader } from './make-compaction-reader.ts';

// A host with one blind check, whose inbox the reader can be asked about.
async function setupTest() {
  const host = await startThreadHost();

  host.script({
    text: 'Fine by me.',
    when: (request) => JSON.stringify(request).includes('Shared memory and persona are off.'),
  });

  await host.you().act('conversation.create', { message: 'Judge this.', blind: true });
  await host.settle();

  const reader = makeCompactionReader(
    { readAgentID: () => Promise.resolve('agent-original') },
    () => Promise.resolve('Keep what Robin likes.'),
  );

  return { ...host, reader, blindInboxID: host.requests.at(-1)?.cacheKey ?? '' };
}

test("it asks for a summary in the feature's words for blind work, and yours elsewhere", async () => {
  const ctx = await setupTest();
  const blind = await ctx.writeAsFeature((tx) => ctx.reader(tx, ctx.blindInboxID, { words: 100 }));
  const original = await ctx.writeAsFeature((tx) => ctx.reader(tx, 'conversation', { words: 100 }));

  expect({ blind, original }).toStrictEqual({
    blind:
      'Summarize the work so far in at most 100 words, with what you were asked, what you found and what is still to do. You go on from the summary alone.',
    original: 'Keep what Robin likes.',
  });
});
