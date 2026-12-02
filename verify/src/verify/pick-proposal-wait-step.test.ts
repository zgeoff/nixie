import { expect, test } from 'bun:test';
import { pickProposalWaitStep } from './pick-proposal-wait-step';

test.each([
  {
    name: 'accepts a match',
    input: { refusal: null, waitMs: 5000, startedAtMs: 0, nowMs: 100 },
    step: { kind: 'accept' },
  },
  {
    name: 'sleeps the poll interval on a mismatch before the deadline',
    input: { refusal: 'none held', waitMs: 5000, startedAtMs: 0, nowMs: 100 },
    step: { kind: 'sleep', sleepMs: 200 },
  },
  {
    name: 'sleeps only up to the deadline',
    input: { refusal: 'none held', waitMs: 1, startedAtMs: 0, nowMs: 0 },
    step: { kind: 'sleep', sleepMs: 1 },
  },
  {
    name: 'fails a mismatch at the deadline',
    input: { refusal: 'none held', waitMs: 1000, startedAtMs: 0, nowMs: 1000 },
    step: { kind: 'fail', message: 'none held' },
  },
  {
    name: 'fails a mismatch with no wait',
    input: { refusal: 'none held', waitMs: undefined, startedAtMs: 0, nowMs: 0 },
    step: { kind: 'fail', message: 'none held' },
  },
  {
    name: 'fails a mismatch with no wait when the clock moved back',
    input: { refusal: 'none held', waitMs: undefined, startedAtMs: 1000, nowMs: 500 },
    step: { kind: 'fail', message: 'none held' },
  },
  {
    name: 'accepts a match read at the deadline',
    input: { refusal: null, waitMs: 1000, startedAtMs: 0, nowMs: 1000 },
    step: { kind: 'accept' },
  },
  {
    name: 'fails a match read after the deadline',
    input: { refusal: null, waitMs: 10, startedAtMs: 0, nowMs: 500 },
    step: { kind: 'fail', message: 'the match came 490 ms after the 10 ms wait ran out' },
  },
  {
    name: 'accepts a late match with no wait',
    input: { refusal: null, waitMs: undefined, startedAtMs: 0, nowMs: 500 },
    step: { kind: 'accept' },
  },
])('#pickProposalWaitStep $name', (row) => {
  expect(pickProposalWaitStep(row.input)).toStrictEqual(row.step);
});
