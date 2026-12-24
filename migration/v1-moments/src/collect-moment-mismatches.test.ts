import { expect, test } from 'bun:test';
import type { ImportRecord } from '@heynixie/events/import';
import { collectMomentMismatches } from './collect-moment-mismatches.ts';

function setupTest() {
  const record: ImportRecord = {
    eventID: 'event-1',
    atMs: 1000,
    actorID: 'assistant',
    kind: 'moments.tool-use-kept',
    subject: { type: 'moments.tool-use', id: 'drawn-by-the-plan' },
    clear: { momentID: 'moment-1', name: 'notebook.read' },
    references: [],
    content: { kind: 'present', payload: { input: null, result: 'Dry.' } },
  };

  return {
    record,
    staged: {
      kind: record.kind,
      atMs: record.atMs,
      actorID: record.actorID,
      subject: { type: 'moments.tool-use', id: 'drawn-by-the-import' },
      references: [],
      clear: { momentID: 'moment-1', name: 'notebook.read' },
      payload: { input: null, result: 'Dry.' },
    },
  };
}

test('it finds no fault in the events that the plan calls for, whatever ID the import drew', () => {
  const ctx = setupTest();

  expect(collectMomentMismatches([ctx.record], [ctx.staged])).toStrictEqual([]);
});

test('it names the fields that differ and none of the words', () => {
  const ctx = setupTest();
  const changed = { ...ctx.staged, payload: { input: null, result: 'Soaked.' } };

  expect(collectMomentMismatches([ctx.record], [changed])).toStrictEqual([
    { what: 'moments.tool-use', detail: 'event 1 of the moments differs in payload' },
  ]);
});

test('it reports an event that the staged log lacks', () => {
  const ctx = setupTest();

  expect(collectMomentMismatches([ctx.record], [])).toStrictEqual([
    { what: 'moments', detail: 'the staged log holds 0 events where the v1 moments need 1' },
  ]);
});
