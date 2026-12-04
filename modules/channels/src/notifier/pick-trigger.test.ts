import { expect, test } from 'bun:test';
import { pickTrigger } from './pick-trigger';

test.each([
  {
    title: 'an always_ask proposal is loud',
    kind: 'proposals.proposed',
    payload: { kind: 'action', riskClass: 'always_ask' },
    expected: { level: 'loud', breaksThrough: false, isNew: true },
  },
  {
    title: 'a lifting proposal is loud',
    kind: 'proposals.proposed',
    payload: { kind: 'action', riskClass: 'lifting' },
    expected: { level: 'loud', breaksThrough: false, isNew: true },
  },
  {
    title: 'a routine proposal is quiet',
    kind: 'proposals.proposed',
    payload: { kind: 'action', riskClass: 'routine' },
    expected: { level: 'quiet', breaksThrough: false, isNew: true },
  },
  {
    title: 'a memory write is quiet whatever its risk class',
    kind: 'proposals.proposed',
    payload: { kind: 'memory_write', riskClass: 'always_ask' },
    expected: { level: 'quiet', breaksThrough: false, isNew: true },
  },
  {
    title: 'a proposal back from a defer is loud',
    kind: 'proposals.returned',
    payload: {},
    expected: { level: 'loud', breaksThrough: false, isNew: true },
  },
  {
    title: 'a pending vault entry that went unsettled is a quiet new item',
    kind: 'vault.entry_unsettled',
    payload: {},
    expected: { level: 'quiet', breaksThrough: false, isNew: true },
  },
  {
    title: 'a pending vault entry that turned ready takes an item away',
    kind: 'vault.entry_ready',
    payload: {},
    expected: { level: 'quiet', breaksThrough: false, isNew: false },
  },
  {
    title: 'the forget of a vault entry takes an item away',
    kind: 'erasure.started',
    payload: { kind: 'vault_entry' },
    expected: { level: 'quiet', breaksThrough: false, isNew: false },
  },
  {
    title: 'an unknown outcome breaks through quiet hours',
    kind: 'action.outcome',
    payload: { status: 'unknown' },
    expected: { level: 'loud', breaksThrough: true, isNew: true },
  },
  {
    title: 'a settled outcome is quiet and adds nothing',
    kind: 'action.outcome',
    payload: { status: 'succeeded' },
    expected: { level: 'quiet', breaksThrough: false, isNew: false },
  },
  {
    title: 'the spending stop breaks through quiet hours',
    kind: 'spend.stop_tripped',
    payload: {},
    expected: { level: 'loud', breaksThrough: true, isNew: true },
  },
  {
    title: 'a clear of the spending stop is quiet',
    kind: 'spend.stop_cleared',
    payload: {},
    expected: { level: 'quiet', breaksThrough: false, isNew: false },
  },
  {
    title: 'an ask to take over the computer is loud',
    kind: 'computer.handover_asked',
    payload: {},
    expected: { level: 'loud', breaksThrough: false, isNew: true },
  },
  {
    title: 'an answer is quiet',
    kind: 'proposals.settled',
    payload: {},
    expected: { level: 'quiet', breaksThrough: false, isNew: false },
  },
  {
    title: 'a record of another kind changes no notice',
    kind: 'device.shown',
    payload: {},
    expected: null,
  },
])('it picks the trigger of a record: $title', (row) => {
  expect(pickTrigger({ kind: row.kind, payload: row.payload })).toStrictEqual(row.expected);
});
