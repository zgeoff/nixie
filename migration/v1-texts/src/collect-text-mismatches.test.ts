import { expect, test } from 'bun:test';
import { buildTextRecord } from './build-text-record.ts';
import { collectTextMismatches } from './collect-text-mismatches.ts';

function setupTest() {
  const wanted = buildTextRecord(
    {
      textID: 't-1',
      shortID: 'aa1',
      providerID: 'SM1',
      receivedAtMs: 5000,
      from: 'Garden Club',
      body: 'The gate code is 5521',
      keptAtMs: 6000,
      sequences: [6],
    },
    'event-1',
    { systemID: 'system-1' },
  );

  const staged = {
    textID: 't-1',
    shortID: 'aa1',
    atMs: 6000,
    clear: { providerID: 'SM1', receivedAtMs: 5000, numberID: null },
    payload: { from: 'Garden Club', body: 'The gate code is 5521' },
  };

  return { wanted, staged };
}

test('it finds no mismatch in the event that the import writes', () => {
  const ctx = setupTest();

  expect(collectTextMismatches([ctx.wanted], [ctx.staged])).toStrictEqual([]);
});

test('it names a text whose staged words, time or number of events differ, and never its words', () => {
  const ctx = setupTest();
  const what = 'text aa1';
  const detail = 'its staged event is not the one that v1 gives';

  expect({
    words: collectTextMismatches([ctx.wanted], [{ ...ctx.staged, payload: null }]),
    time: collectTextMismatches([ctx.wanted], [{ ...ctx.staged, atMs: 7000 }]),
    missing: collectTextMismatches([ctx.wanted], []),
    extra: collectTextMismatches([ctx.wanted], [ctx.staged, { ...ctx.staged, textID: 't-2' }]),
  }).toStrictEqual({
    words: [{ what, detail }],
    time: [{ what, detail }],
    missing: [{ what, detail }],
    extra: [{ what: 'texts', detail: 'the staged log holds 2 texts, expected 1' }],
  });
});
