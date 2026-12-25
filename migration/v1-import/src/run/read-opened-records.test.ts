import { expect, test } from 'bun:test';
import { buildSourceSummary } from '../test-utils/build-source-summary.ts';
import { buildV1Record } from '../test-utils/build-v1-record.ts';
import { readOpenedRecords } from './read-opened-records.ts';

function setupTest(decrypted: Uint8Array) {
  const snapshot = {
    ...buildSourceSummary({
      records: [buildV1Record({ sequence: 1, keyID: 'k-1', sealed: new Uint8Array([1]) })],
    }),
    attachments: [],
    wrappedKeys: new Map([['k-1', new Uint8Array([2])]]),
    finishedErasures: [],
    legacyForgets: [],
    expiredKeys: [],
  };

  const opener = {
    open: () => Promise.resolve({ kind: 'open' as const, bytes: decrypted }),
    openKept: () => Promise.resolve({ kind: 'unreadable' as const }),
  };

  return { read: () => readOpenedRecords(snapshot, new Map([[1, { kind: 'present' }]]), opener) };
}

test('it reads decrypted content with invalid UTF-8 as malformed, never as replaced text', async () => {
  const ctx = setupTest(
    new Uint8Array([...new TextEncoder().encode('{"text":"'), 0xff, 0x22, 0x7d]),
  );

  const opened = await ctx.read();

  expect(opened.malformed).toStrictEqual([1]);
  expect(opened.records.size).toBe(0);
});

test('it reads decrypted content that is a JSON object as opened fields', async () => {
  const ctx = setupTest(new TextEncoder().encode('{"text":"SYNTH-alpha"}'));

  const opened = await ctx.read();

  expect(opened.records.get(1)).toStrictEqual({ fields: { text: 'SYNTH-alpha' }, attachments: [] });
});

test.each([
  ['a number too large for JSON', '{"n":1e400}'],
  ['nesting deeper than the v2 log takes', `{"n":${'['.repeat(95)}${']'.repeat(95)}}`],
])('it reads decrypted content holding %s as malformed', async (_case, text) => {
  const ctx = setupTest(new TextEncoder().encode(text));

  const opened = await ctx.read();

  expect(opened.malformed).toStrictEqual([1]);
});
