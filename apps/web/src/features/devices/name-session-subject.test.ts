import { expect, test } from 'bun:test';
import { runRead } from '../../system/act/run-read.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { nameSessionSubject } from './name-session-subject.ts';

function setupTest() {
  const session = {
    sessionKind: 'browser',
    createdAtMs: 1,
    lastUsedAtMs: 1,
    isThisOne: false,
    issuedOn: null,
    lock: 'open',
  } as const;

  const stub = buildStubNixie({
    'devices.list': [
      { ...session, sessionID: 'session-1', deviceName: 'desk', isThisOne: true },
      { ...session, sessionID: 'session-2', deviceName: 'porch tablet' },
      { ...session, sessionID: 'session-3', deviceName: null },
    ],
  });

  return {
    readName: (id: string) =>
      nameSessionSubject({ type: 'devices.session', id }, (name, input) =>
        runRead(stub.nixie, name, input),
      ),
  };
}

test.each([
  ['session-1', 'this browser'],
  ['session-2', 'the browser “porch tablet”'],
  ['session-3', 'a browser whose name would not open'],
  ['session-4', 'a browser that has signed out'],
])('it names %s as %s', async (id, expected) => {
  const ctx = setupTest();

  const name = await ctx.readName(id);

  expect(name).toBe(expected);
});
