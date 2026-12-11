import { expect, test } from 'bun:test';
import type { LogRecord } from '@heynixie/log/records';
import { buildMockLogRecord } from '@heynixie/log/test-utils';
import {
  buildMockInputAddedRecord,
  buildMockMessageRecord,
  buildMockRequestStartedRecord,
} from '@heynixie/models/test-utils';
import type { TurnEnd, TurnFacts } from './pick-turn-end';
import { pickTurnEnd } from './pick-turn-end';
import type { StepState } from './types';

test.each<{
  title: string;
  state: StepState;
  records: LogRecord[];
  facts: TurnFacts;
  expected: TurnEnd | null;
}>([
  {
    title: 'finished for a message that calls no tool',
    state: { kind: 'needs_commit', message: 11 },
    records: [
      buildMockRequestStartedRecord({ sequence: 10 }),
      buildMockMessageRecord({ sequence: 11, request: 10 }),
    ],
    facts: { modelCallLimit: 5, isInterrupted: false },
    expected: { outcome: 'finished' },
  },
  {
    title: 'finished for a message the output cap cut',
    state: { kind: 'needs_commit', message: 11 },
    records: [
      buildMockRequestStartedRecord({ sequence: 10 }),
      buildMockMessageRecord({ sequence: 11, request: 10, stop: 'output_cap' }),
    ],
    facts: { modelCallLimit: 5, isInterrupted: false },
    expected: { outcome: 'finished' },
  },
  {
    title: 'finished for a refusal',
    state: { kind: 'needs_commit', message: 11 },
    records: [
      buildMockRequestStartedRecord({ sequence: 10 }),
      buildMockMessageRecord({ sequence: 11, request: 10, stop: 'refusal', calls: 1 }),
    ],
    facts: { modelCallLimit: 5, isInterrupted: false },
    expected: { outcome: 'finished' },
  },
  {
    title: 'a silent finish for a result whose input record ends the turn',
    state: { kind: 'needs_commit', message: 11 },
    records: [
      buildMockRequestStartedRecord({ sequence: 10 }),
      buildMockMessageRecord({
        sequence: 11,
        request: 10,
        content: [{ type: 'call', id: 'toolu_01', name: 'turn.end_silently', input: {} }],
      }),
      buildMockInputAddedRecord({
        sequence: 13,
        payload: { source: 'tool', callKey: '11:0', result: 12, endsTurn: true },
        messages: [{ role: 'result', call: 0, isError: false, content: [] }],
      }),
    ],
    facts: { modelCallLimit: 5, isInterrupted: false },
    expected: { outcome: 'finished', isSilent: true },
  },
  {
    title: 'no end for an input record that ends the turn with the result of another call',
    state: { kind: 'needs_commit', message: 11 },
    records: [
      buildMockRequestStartedRecord({ sequence: 10 }),
      buildMockMessageRecord({
        sequence: 11,
        request: 10,
        content: [{ type: 'call', id: 'toolu_01', name: 'beds.read', input: { bed: '3' } }],
      }),
      buildMockInputAddedRecord({
        sequence: 13,
        payload: { source: 'tool', callKey: '11:0', result: 12, endsTurn: true },
        messages: [{ role: 'result', call: 1, isError: false, content: [] }],
      }),
      buildMockInputAddedRecord({
        sequence: 15,
        payload: { source: 'tool', callKey: '11:0', result: 14 },
        messages: [{ role: 'result', call: 0, isError: false, content: [] }],
      }),
    ],
    facts: { modelCallLimit: 5, isInterrupted: false },
    expected: null,
  },
  {
    title: 'the limit once the turn holds as many requests as the limit',
    state: { kind: 'needs_commit', message: 15 },
    records: [
      buildMockRequestStartedRecord({ sequence: 10 }),
      buildMockRequestStartedRecord({ sequence: 12 }),
      buildMockMessageRecord({
        sequence: 15,
        request: 12,
        content: [{ type: 'call', id: 'toolu_01', name: 'beds.read', input: { bed: '3' } }],
      }),
      buildMockInputAddedRecord({
        sequence: 17,
        payload: { source: 'tool', callKey: '15:0', result: 16 },
        messages: [{ role: 'result', call: 0, isError: false, content: [] }],
      }),
    ],
    facts: { modelCallLimit: 2, isInterrupted: false },
    expected: { outcome: 'limit' },
  },
  {
    title: 'the limit for a step that would send a request past it',
    state: { kind: 'needs_request', openRequest: null },
    records: [
      buildMockRequestStartedRecord({ sequence: 10 }),
      buildMockRequestStartedRecord({ sequence: 12 }),
    ],
    facts: { modelCallLimit: 2, isInterrupted: false },
    expected: { outcome: 'limit' },
  },
  {
    title: 'the limit for a step whose turn sent a compaction, which counts as a request',
    state: { kind: 'needs_request', openRequest: null },
    records: [
      buildMockRequestStartedRecord({ sequence: 10 }),
      buildMockRequestStartedRecord({ sequence: 12, purpose: 'compaction' }),
    ],
    facts: { modelCallLimit: 2, isInterrupted: false },
    expected: { outcome: 'limit' },
  },
  {
    title: 'interrupted for an interrupt after a round that the turn goes on from',
    state: { kind: 'needs_commit', message: 11 },
    records: [
      buildMockRequestStartedRecord({ sequence: 10 }),
      buildMockMessageRecord({
        sequence: 11,
        request: 10,
        content: [{ type: 'call', id: 'toolu_01', name: 'beds.read', input: { bed: '3' } }],
      }),
      buildMockInputAddedRecord({
        sequence: 13,
        payload: { source: 'tool', callKey: '11:0', result: 12 },
        messages: [{ role: 'result', call: 0, isError: false, content: [] }],
      }),
    ],
    facts: { modelCallLimit: 5, isInterrupted: true },
    expected: { outcome: 'interrupted' },
  },
  {
    title: 'interrupted for an interrupt of a request that no message answered',
    state: { kind: 'needs_request', openRequest: null },
    records: [buildMockRequestStartedRecord({ sequence: 10 })],
    facts: { modelCallLimit: 5, isInterrupted: true },
    expected: { outcome: 'interrupted' },
  },
  {
    title: 'finished for an interrupt that lands after the message that ends the turn',
    state: { kind: 'needs_commit', message: 11 },
    records: [
      buildMockRequestStartedRecord({ sequence: 10 }),
      buildMockMessageRecord({ sequence: 11, request: 10 }),
    ],
    facts: { modelCallLimit: 5, isInterrupted: true },
    expected: { outcome: 'finished' },
  },
  {
    title: 'no end for an interrupt while a round is open',
    state: {
      kind: 'open_round',
      message: 11,
      calls: [{ callKey: '11:0', intent: null, result: null }],
    },
    records: [
      buildMockRequestStartedRecord({ sequence: 10 }),
      buildMockMessageRecord({
        sequence: 11,
        request: 10,
        content: [{ type: 'call', id: 'toolu_01', name: 'beds.read', input: { bed: '3' } }],
      }),
    ],
    facts: { modelCallLimit: 5, isInterrupted: true },
    expected: null,
  },
  {
    title: 'no end for the conversation, which has no limit',
    state: { kind: 'needs_request', openRequest: null },
    records: [
      buildMockRequestStartedRecord({ sequence: 10 }),
      buildMockRequestStartedRecord({ sequence: 12 }),
      buildMockRequestStartedRecord({ sequence: 14 }),
    ],
    facts: { modelCallLimit: null, isInterrupted: false },
    expected: null,
  },
  {
    title: 'no end while every call is answered and the limit is not reached',
    state: { kind: 'needs_commit', message: 11 },
    records: [
      buildMockRequestStartedRecord({ sequence: 10 }),
      buildMockMessageRecord({
        sequence: 11,
        request: 10,
        content: [{ type: 'call', id: 'toolu_01', name: 'beds.read', input: { bed: '3' } }],
      }),
      buildMockInputAddedRecord({
        sequence: 13,
        payload: { source: 'tool', callKey: '11:0', result: 12 },
        messages: [{ role: 'result', call: 0, isError: false, content: [] }],
      }),
    ],
    facts: { modelCallLimit: 5, isInterrupted: false },
    expected: null,
  },
  {
    title: 'no end for a round still open',
    state: {
      kind: 'open_round',
      message: 11,
      calls: [{ callKey: '11:0', intent: null, result: null }],
    },
    records: [
      buildMockRequestStartedRecord({ sequence: 10 }),
      buildMockMessageRecord({
        sequence: 11,
        request: 10,
        content: [{ type: 'call', id: 'toolu_01', name: 'beds.read', input: { bed: '3' } }],
      }),
    ],
    facts: { modelCallLimit: 1, isInterrupted: false },
    expected: null,
  },
  {
    title: 'no limit from the requests of an earlier turn',
    state: { kind: 'needs_request', openRequest: null },
    records: [
      buildMockRequestStartedRecord({ sequence: 10 }),
      buildMockRequestStartedRecord({ sequence: 12 }),
      buildMockLogRecord({ sequence: 14, kind: 'model.turn_ended', thread: 'conversation' }),
      buildMockRequestStartedRecord({ sequence: 16 }),
    ],
    facts: { modelCallLimit: 2, isInterrupted: false },
    expected: null,
  },
])('it gives $title', (row) => {
  expect(pickTurnEnd(row.state, row.records, row.facts)).toStrictEqual(row.expected);
});
