import { expect, test } from 'bun:test';
import { buildV1Record } from '../test-utils/build-v1-record.ts';
import { collectColumnIssues } from './collect-column-issues.ts';

test.each([
  ['the conversation', { thread: 'conversation', stepKey: 'conversation:12' }],
  ['a short task ID', { thread: 'k3x9m2p7qa', stepKey: 'k3x9m2p7qa:4' }],
  ['a system task', { thread: 'memory-writer', stepKey: 'queue-check:1' }],
  [
    'a sealed record with v1 hashes and IDs',
    {
      thread: '0b5d2c1e-7f43-4a8e-9c61-2f0e8d3a4b71',
      keyID: '6f1d3a52-6a4e-4a8b-9a63-0d6c1e7f2b10',
      personaVersion: 'a'.repeat(64),
      jobVersion: 'b'.repeat(64),
      proposalID: '0b5d2c1e-7f43-4a8e-9c61-2f0e8d3a4b71',
      approvalID: '5e9a7c3d-1b24-4f6e-8a90-c3d2e1f0a9b8',
      contentSource: 'owner' as const,
      promptCause: 'ask_rule' as const,
    },
  ],
])('it accepts %s in a form v1 writes', (_case, overrides) => {
  expect(collectColumnIssues([buildV1Record({ sequence: 1, ...overrides })])).toStrictEqual([]);
});

test.each([
  ['thread', { thread: 'SYNTH free text' }],
  ['thread', { thread: '' }],
  ['stepKey', { stepKey: 'SYNTH-step-1' }],
  ['stepKey', { stepKey: 'conversation:0' }],
  ['keyID', { keyID: 'k-1' }],
  ['snapshotHash', { snapshotHash: 'sha256:SYNTH' }],
  ['personaVersion', { personaVersion: 'SYNTH-3' }],
  ['jobVersion', { jobVersion: 'SYNTH-7' }],
  ['proposalID', { proposalID: 'SYNTH' }],
  ['approvalID', { approvalID: 'SYNTH' }],
])('it names a %s outside the forms v1 writes, without quoting it', (column, overrides) => {
  expect(collectColumnIssues([buildV1Record({ sequence: 1, ...overrides })])).toStrictEqual([
    `the ${column} of 1 record(s), first record 1, is not in a form v1 writes`,
  ]);
});

test('it gives one line per column, however many records are wrong', () => {
  const records = [3, 4, 5].map((sequence) => buildV1Record({ sequence, snapshotHash: 'SYNTH' }));

  expect(collectColumnIssues(records)).toStrictEqual([
    'the snapshotHash of 3 record(s), first record 3, is not in a form v1 writes',
  ]);
});
