import { expect, test } from 'bun:test';
import type { LoopRecord } from '../state/types.ts';
import { fillMissingWords } from './fill-missing-words.ts';

test.each([
  { title: 'context', record: { kind: 'context' as const, turnID: 't1', shownItems: [] } },
  { title: 'heads-up', record: { kind: 'heads-up' as const, turnID: 't1' } },
])('it puts a stand-in for an erased $title, which would otherwise leave no trace', (row) => {
  const record: LoopRecord = {
    seq: 4,
    eventID: 'e4',
    atMs: 1000,
    erased: true,
    zone: 'UTC',
    ...row.record,
  };

  const filled = fillMissingWords([record], new Set(), new Map([['e4', { kind: 'erased' }]]));

  expect({ isMissing: filled.isMissing, standIn: filled.payloads.get('e4') }).toStrictEqual({
    isMissing: true,
    standIn: { kind: 'present', payload: expect.anything() },
  });
});

test('it puts a stand-in for a recent message whose words are gone', () => {
  const record: LoopRecord = {
    seq: 2,
    eventID: 'e2',
    atMs: 1000,
    erased: false,
    kind: 'input',
    turnID: 't1',
    wake: true,
    key: 'k',
  };

  const filled = fillMissingWords(
    [record],
    new Set([record]),
    new Map([['e2', { kind: 'damaged', detail: 'no key' }]]),
  );

  expect(filled.payloads.get('e2')).toStrictEqual({
    kind: 'present',
    payload: { text: '[forgotten or unreadable]' },
  });
});

test('it leaves a message of the turns shown whole for the request to say is gone', () => {
  const record: LoopRecord = {
    seq: 2,
    eventID: 'e2',
    atMs: 1000,
    erased: true,
    kind: 'input',
    turnID: 't1',
    wake: true,
    key: 'k',
  };

  const filled = fillMissingWords([record], new Set(), new Map([['e2', { kind: 'erased' }]]));

  expect({ isMissing: filled.isMissing, kept: filled.payloads.get('e2') }).toStrictEqual({
    isMissing: true,
    kept: { kind: 'erased' },
  });
});

test('it finds nothing missing where each record has its words', () => {
  const record: LoopRecord = {
    seq: 2,
    eventID: 'e2',
    atMs: 1000,
    erased: false,
    kind: 'heads-up',
    turnID: 't1',
    zone: 'UTC',
  };

  const filled = fillMissingWords(
    [record],
    new Set(),
    new Map([['e2', { kind: 'present', payload: { text: 'Sum up soon.' } }]]),
  );

  expect(filled.isMissing).toBe(false);
});
