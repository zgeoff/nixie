import { expect, test } from 'bun:test';
import { collectShownHashes } from './collect-shown-hashes';

test.each([
  {
    label: "a worker's mark",
    mark: { skillHash: 'a'.repeat(64), step: null, resultSequence: 12 },
    records: [],
    ownStep: null,
    shown: ['a'.repeat(64)],
  },
  {
    label: "a mark of the calling step attempt's own",
    mark: {
      skillHash: 'a'.repeat(64),
      step: { stepKey: 'step-a', generation: 2 },
      resultSequence: 12,
    },
    records: [{ kind: 'started', stepKey: 'step-a', generation: 2, sequence: 10 }],
    ownStep: { stepKey: 'step-a', generation: 2 },
    shown: ['a'.repeat(64)],
  },
  {
    label: 'a mark of an earlier attempt of the calling step',
    mark: {
      skillHash: 'a'.repeat(64),
      step: { stepKey: 'step-a', generation: 1 },
      resultSequence: 12,
    },
    records: [
      { kind: 'started', stepKey: 'step-a', generation: 1, sequence: 10 },
      { kind: 'started', stepKey: 'step-a', generation: 2, sequence: 20 },
    ],
    ownStep: { stepKey: 'step-a', generation: 2 },
    shown: [],
  },
  {
    label: 'a mark of a committed step whose turn was kept',
    mark: {
      skillHash: 'a'.repeat(64),
      step: { stepKey: 'step-a', generation: 1 },
      resultSequence: 12,
    },
    records: [
      { kind: 'started', stepKey: 'step-a', generation: 1, sequence: 10 },
      { kind: 'turn_ended', sequence: 14 },
      { kind: 'committed', stepKey: 'step-a', sequence: 15 },
      { kind: 'started', stepKey: 'step-b', generation: 1, sequence: 20 },
    ],
    ownStep: { stepKey: 'step-b', generation: 1 },
    shown: ['a'.repeat(64)],
  },
  {
    label: 'a late mark of an expired attempt whose step a rerun committed',
    mark: {
      skillHash: 'a'.repeat(64),
      step: { stepKey: 'step-a', generation: 1 },
      resultSequence: 22,
    },
    records: [
      { kind: 'started', stepKey: 'step-a', generation: 1, sequence: 10 },
      { kind: 'started', stepKey: 'step-a', generation: 2, sequence: 20 },
      { kind: 'turn_ended', sequence: 24 },
      { kind: 'committed', stepKey: 'step-a', sequence: 25 },
      { kind: 'started', stepKey: 'step-b', generation: 1, sequence: 30 },
    ],
    ownStep: { stepKey: 'step-b', generation: 1 },
    shown: [],
  },
  {
    label: 'a mark of a step that committed only a limit result',
    mark: {
      skillHash: 'a'.repeat(64),
      step: { stepKey: 'step-a', generation: 1 },
      resultSequence: 12,
    },
    records: [
      { kind: 'started', stepKey: 'step-a', generation: 1, sequence: 10 },
      { kind: 'committed', stepKey: 'step-a', sequence: 15 },
      { kind: 'started', stepKey: 'step-b', generation: 1, sequence: 20 },
    ],
    ownStep: { stepKey: 'step-b', generation: 1 },
    shown: [],
  },
  {
    label: 'a mark of another step that has not committed',
    mark: {
      skillHash: 'a'.repeat(64),
      step: { stepKey: 'step-a', generation: 1 },
      resultSequence: 12,
    },
    records: [
      { kind: 'started', stepKey: 'step-a', generation: 1, sequence: 10 },
      { kind: 'started', stepKey: 'step-b', generation: 1, sequence: 20 },
    ],
    ownStep: { stepKey: 'step-b', generation: 1 },
    shown: [],
  },
] as const)('it counts $label as shown only when the step kept it', (row) => {
  expect(collectShownHashes([row.mark], row.records, row.ownStep)).toStrictEqual(
    new Set(row.shown),
  );
});
