import { expect, test } from 'bun:test';
import { runRead } from '../../system/act/run-read.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { nameSessionSubject } from './name-session-subject.ts';
import { buildMockSession } from './test-utils/build-mock-session.ts';

test.each([
  { title: 'a session', name: 'Fix the gate', expected: 'the coding session “Fix the gate”' },
  { title: 'no session whose words are gone', name: '', expected: null },
])('it names $title', async (row) => {
  const stub = buildStubNixie({ 'coding.open': buildMockSession({ name: row.name }) });

  const name = await nameSessionSubject(
    { type: 'coding.session', id: 'session-1' },
    (operation, input) => runRead(stub.nixie, operation, input),
  );

  expect(name).toBe(row.expected);
});

test('it names no session that nixie forgot', async () => {
  const stub = buildStubNixie(
    {},
    {
      'coding.open': {
        kind: 'refused',
        actionID: 'action-1',
        refusal: { kind: 'unknown-session' },
        sentence: 'nixie knows no such coding session.',
      },
    },
  );

  await expect(
    nameSessionSubject({ type: 'coding.session', id: 'session-1' }, (operation, input) =>
      runRead(stub.nixie, operation, input),
    ),
  ).resolves.toBeNull();
});

test('it throws when the session could not be read, so the page tries again', async () => {
  const stub = buildStubNixie(
    {},
    { 'coding.open': { kind: 'failed', actionID: 'action-1', reason: 'The disk is full.' } },
  );

  await expect(
    nameSessionSubject({ type: 'coding.session', id: 'session-1' }, (operation, input) =>
      runRead(stub.nixie, operation, input),
    ),
  ).rejects.toThrow();
});
