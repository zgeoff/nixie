import { expect, test } from 'bun:test';
import { defineFeature } from '@heynixie/kernel';
import type { JsonObject } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { search } from '@heynixie/search';
import { buildFakeEncoderSession, buildFakeKeywordIndex } from '@heynixie/search/test-utils';
import { RECORD_SEARCH } from './record-search.ts';

// The record's search on a stand-in for threads, so a test can write a delivered event in the
// shape an older writer left, with its type in the clear fields alone.
async function setupTest() {
  const session = buildFakeEncoderSession({ meanings: { basil: 1, herbs: 1 } });

  const service = search.create({
    openKeywordIndex: buildFakeKeywordIndex,
    encoder: { id: 'fake-1', open: () => Promise.resolve(session) },
    report: () => {},
  });

  const kit = defineFeature<object>()({
    name: 'threads',
    subjects: { message: { shortIDPrefix: 'msg' } },
    migrations: [],
    uses: { record: search.use(RECORD_SEARCH) },
  });

  const feature = kit.feature({ operations: {} });

  const host = await startTestHost({ features: [feature], services: [service] });

  return {
    deliver: (type: string, payload: JsonObject) =>
      host.write(feature, async (tx) => {
        const message = tx.newSubject('threads.message');

        await tx.append({
          kind: 'threads.delivered',
          subject: message,
          clear: {
            threadID: 'home',
            type,
            sender: 'jobs',
            keyDigest: 'digest-1',
            from: { kind: 'feature', id: 'jobs', actionID: null },
            wakes: false,
            wakesAtMs: 0,
            wakesInRow: 0,
            actionID: null,
            isHeld: false,
            isForUser: false,
          },
          payload,
        });

        return message.id;
      }),
    encode: async () => {
      await host.runWorker('search.threads-encode-search-record');
      await host.runWorker('search.threads-encode-search-record');
    },
    readHits: async (words: string, about: string) => {
      const vector = await kit.uses.record.encodeQuery(about);

      return kit.uses.record.readHits({
        text: words,
        query: vector,
        isEveryWord: true,
        limit: 10,
        minSimilarity: 0.3,
      });
    },
  };
}

test.each([
  [
    'a text',
    'threads.text',
    { type: 'threads.text', value: { text: 'water the basil' } },
    'water the basil',
  ],
  [
    'an older text, whose payload names no type',
    'threads.text',
    { value: { text: 'water the basil' } },
    'water the basil',
  ],
  ['a text whose words are a number', 'threads.text', { value: { text: 42 } }, null],
  [
    'a typed value with a text field',
    'jobs.memo',
    { type: 'jobs.memo', value: { text: 'the gate code' } },
    null,
  ],
  [
    'an older typed value with a text field, whose payload names no type',
    'jobs.memo',
    { value: { text: 'the gate code' } },
    null,
  ],
] as const)(
  'it gives the words of %s to the index as a delivered message',
  (_name, type, payload, expected) => {
    const clear = {
      threadID: 'home',
      type,
      sender: 'jobs',
      keyDigest: 'digest-1',
      from: { kind: 'feature', id: 'jobs', actionID: null },
      wakes: false,
      wakesAtMs: 0,
      wakesInRow: 0,
      actionID: null,
      isHeld: false,
      isForUser: false,
    };

    const delivered = RECORD_SEARCH.declarations.find((one) => one.kind === 'threads.delivered');

    expect(delivered?.keywords?.(payload, clear)).toStrictEqual(expected);
  },
);

test('it reads the same words of a delivered message for its meaning as for its words', () => {
  const delivered = RECORD_SEARCH.declarations.find((one) => one.kind === 'threads.delivered');

  expect(delivered?.vectors).toBe(delivered?.keywords);
});

test('it finds an older text by its words and its meaning, and an older typed value holds up no search by meaning', async () => {
  const ctx = await setupTest();
  const text = await ctx.deliver('threads.text', { value: { text: 'water the basil' } });

  await ctx.encode();
  await ctx.deliver('jobs.memo', { value: { text: 'the basil code' } });

  const read = {
    byWords: await ctx.readHits('basil', ''),
    byMeaning: await ctx.readHits('', 'herbs'),
  };

  expect(read).toStrictEqual({
    byWords: {
      hits: [{ subject: { type: 'threads.message', id: text }, score: expect.any(Number) }],
      mode: 'hybrid',
    },
    byMeaning: {
      hits: [{ subject: { type: 'threads.message', id: text }, similarity: expect.any(Number) }],
      mode: 'hybrid',
    },
  });
});
