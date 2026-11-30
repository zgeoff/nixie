import { expect, test } from 'bun:test';
import type { ComputerTakeoverRecordKind } from '@heynixie/connectors/computer';
import type { JSONObject, RecordKind } from '@heynixie/log/records';
import { isSilentRecord } from './is-silent-record';

test.each<[RecordKind | ComputerTakeoverRecordKind, string, JSONObject, boolean]>([
  ['policy.action_answered', 'conversation', { answer: 'approved', actionID: 'a-1' }, true],
  ['policy.action_answered', 'conversation', { answer: 'declined' }, false],
  ['task.wake', 'conversation', { at: 1, actionID: 'a-1' }, true],
  ['task.wake', 'sweeper', { at: 1 }, false],
  ['trigger.fired', 'sweeper', {}, true],
  ['trigger.fired', 'conversation', {}, false],
  ['action.outcome', 'conversation', { actionID: 'a-1' }, false],
  ['computer.handover_asked', 'conversation', {}, false],
  ['computer.handover_closed', 'conversation', { by: 'assistant' }, false],
  ['computer.handover_closed', 'conversation', { by: 'expired' }, false],
  ['call.spoke', 'call-task', { callID: 'c1' }, true],
  ['call.handed_off', 'call-task', { callID: 'c1' }, false],
])('it reads a %s record on thread %s with %o as silent: %p', (kind, thread, payload, expected) => {
  expect(isSilentRecord({ kind, thread, payload })).toBe(expected);
});
