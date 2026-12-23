import { expect, test } from 'bun:test';
import { SESSION_SUBJECT_TYPE, devices } from '@heynixie/devices';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { buildSessionPort } from './build-session-port.ts';

async function setupTest() {
  const device = devices();

  const testHost = await startTestHost({
    features: [device.feature],
    actors: [
      { id: 'owner', label: 'Owner' },
      { id: 'system/sign-in', label: 'sign-in' },
    ],
  });

  const owner = { id: 'owner', label: 'Owner' };
  const stopping = { isStopping: false };

  const buildSessions = (recordUse: (sessionID: string) => Promise<void>) =>
    buildSessionPort({
      signIn: testHost.host.capability(
        { id: 'system/sign-in', label: 'sign-in' },
        ['devices.enrol'],
        { transport: 'http' },
      ),
      openSignOut: (sessionID) =>
        testHost.host.capability(owner, ['devices.sign-out'], {
          cause: [{ type: SESSION_SUBJECT_TYPE, id: sessionID }],
        }),
      readTokenSession: (token) =>
        testHost.host.readPorts((wired) => device.readTokenSession(wired, token)),
      recordUse,
      isStopping: () => stopping.isStopping,
    });

  return {
    sessions: buildSessions((sessionID) =>
      testHost.write(device.feature, (tx) => device.recordUse(tx.wired, sessionID)),
    ),
    buildSessions,
    clock: testHost.clock,
    listDevices: () => testHost.host.capability(owner, ['devices.list']).act('devices.list', {}),
    issueOperatorCode: () =>
      testHost.host
        .capability(owner, ['devices.issue-operator-code'])
        .act('devices.issue-operator-code', {}),
    stop: () => {
      stopping.isStopping = true;

      return testHost.host.stop({ graceMs: 0 });
    },

    // Stops the host with nothing telling the port, so its next read throws.
    breakReads: () => testHost.host.stop({ graceMs: 0 }),
  };
}

test('it enrols a device whose token then checks as its live session', async () => {
  const ctx = await setupTest();
  const issued = await ctx.issueOperatorCode();

  const code = issued.kind === 'done' && issued.value.kind === 'issued' ? issued.value.code : '';

  const enrolled = await ctx.sessions.enrol({ clientActionID: 'a-1', code, deviceName: 'Desk' });

  const token = enrolled.kind === 'enrolled' ? enrolled.token : '';

  const checked = await ctx.sessions.check(token, { for: 'call' });

  expect({ enrolled, checked }).toStrictEqual({
    enrolled: { kind: 'enrolled', sessionID: expect.any(String), token: expect.any(String) },
    checked: { kind: 'live', sessionID: enrolled.kind === 'enrolled' ? enrolled.sessionID : '' },
  });
});

test('it answers invalid-code for a code nixie never issued', async () => {
  const ctx = await setupTest();

  const enrolled = await ctx.sessions.enrol({
    clientActionID: 'a-1',
    code: 'ABCDE-FGHJK',
    deviceName: 'Desk',
  });

  expect(enrolled).toStrictEqual({ kind: 'invalid-code' });
});

test('it signs a session out, after which its token checks as refused', async () => {
  const ctx = await setupTest();
  const issued = await ctx.issueOperatorCode();

  const code = issued.kind === 'done' && issued.value.kind === 'issued' ? issued.value.code : '';

  const enrolled = await ctx.sessions.enrol({ clientActionID: 'a-1', code, deviceName: 'Desk' });

  const sessionID = enrolled.kind === 'enrolled' ? enrolled.sessionID : '';
  const token = enrolled.kind === 'enrolled' ? enrolled.token : '';

  const signedOut = await ctx.sessions.signOut(sessionID);
  const checked = await ctx.sessions.check(token, { for: 'call' });

  expect(signedOut).toStrictEqual({ kind: 'signed-out', signedOutAtMs: expect.any(Number) });
  expect(checked).toStrictEqual({ kind: 'refused' });
});

test('it answers stopped for a check while the host is stopped', async () => {
  const ctx = await setupTest();

  await ctx.stop();

  const checked = await ctx.sessions.check('any-token', { for: 'call' });

  expect(checked).toStrictEqual({ kind: 'stopped' });
});

test('it answers stopped to a check whose host begins to stop while it reads the session', async () => {
  const ctx = await setupTest();

  const checking = ctx.sessions.check('unknown-token', { for: 'call' });
  const stopping = ctx.stop();

  const checked = await checking;

  await stopping;

  expect(checked).toStrictEqual({ kind: 'stopped' });
});

test('it records the use of a session its check finds due', async () => {
  const ctx = await setupTest();
  const issued = await ctx.issueOperatorCode();

  const code = issued.kind === 'done' && issued.value.kind === 'issued' ? issued.value.code : '';

  const enrolled = await ctx.sessions.enrol({ clientActionID: 'a-1', code, deviceName: 'Desk' });

  const token = enrolled.kind === 'enrolled' ? enrolled.token : '';
  const enrolledAtMs = ctx.clock.now();

  ctx.clock.advance(60 * 60 * 1000);

  await ctx.sessions.check(token, { for: 'call' });

  const listed = await ctx.listDevices();

  expect(listed).toMatchObject({
    kind: 'done',
    value: [{ lastUsedAtMs: enrolledAtMs + 60 * 60 * 1000 }],
  });
});

test('it records no use for the check of an open feed', async () => {
  const ctx = await setupTest();
  const issued = await ctx.issueOperatorCode();

  const code = issued.kind === 'done' && issued.value.kind === 'issued' ? issued.value.code : '';

  const enrolled = await ctx.sessions.enrol({ clientActionID: 'a-1', code, deviceName: 'Desk' });

  const token = enrolled.kind === 'enrolled' ? enrolled.token : '';
  const enrolledAtMs = ctx.clock.now();

  ctx.clock.advance(60 * 60 * 1000);

  const checked = await ctx.sessions.check(token, { for: 'open' });
  const listed = await ctx.listDevices();

  expect({ checked: checked.kind, listed }).toMatchObject({
    checked: 'live',
    listed: { value: [{ lastUsedAtMs: enrolledAtMs }] },
  });
});

test('it answers stopped to a check whose host stopped while recording its use', async () => {
  const ctx = await setupTest();

  const sessions = ctx.buildSessions(async () => {
    await ctx.stop();

    throw new Error('the store is closed');
  });

  const issued = await ctx.issueOperatorCode();

  const code = issued.kind === 'done' && issued.value.kind === 'issued' ? issued.value.code : '';

  const enrolled = await sessions.enrol({ clientActionID: 'a-1', code, deviceName: 'Desk' });

  const token = enrolled.kind === 'enrolled' ? enrolled.token : '';

  ctx.clock.advance(60 * 60 * 1000);

  const checked = await sessions.check(token, { for: 'call' });

  expect(checked).toStrictEqual({ kind: 'stopped' });
});

test('it fails a check whose use could not be recorded on a running host', async () => {
  const ctx = await setupTest();

  const sessions = ctx.buildSessions(() =>
    Promise.reject(new Error('devices_sessions is damaged')),
  );

  const issued = await ctx.issueOperatorCode();

  const code = issued.kind === 'done' && issued.value.kind === 'issued' ? issued.value.code : '';

  const enrolled = await sessions.enrol({ clientActionID: 'a-1', code, deviceName: 'Desk' });

  const token = enrolled.kind === 'enrolled' ? enrolled.token : '';

  ctx.clock.advance(60 * 60 * 1000);

  const checked = await sessions.check(token, { for: 'call' });

  expect(checked).toStrictEqual({
    kind: 'failed',
    step: 'record-use',
    error: expect.objectContaining({ message: 'devices_sessions is damaged' }),
  });
});

test('it answers a code of spaces as an invalid code', async () => {
  const ctx = await setupTest();

  const enrolled = await ctx.sessions.enrol({
    clientActionID: 'a-1',
    code: '   ',
    deviceName: 'Desk',
  });

  expect(enrolled).toStrictEqual({ kind: 'invalid-code' });
});

test('it refuses a token nixie never issued', async () => {
  const ctx = await setupTest();
  const checked = await ctx.sessions.check('unknown-token', { for: 'call' });

  expect(checked).toStrictEqual({ kind: 'refused' });
});

test.each([
  ['of spaces', '   '],
  ['longer than any session token', 't'.repeat(201)],
])('it refuses a token %s, even when no session can be read', async (_what, token) => {
  const ctx = await setupTest();

  await ctx.breakReads();

  const checked = await ctx.sessions.check(token, { for: 'call' });

  expect(checked).toStrictEqual({ kind: 'refused' });
});

test('it fails a check whose session could not be read, with the error', async () => {
  const ctx = await setupTest();

  await ctx.breakReads();

  const checked = await ctx.sessions.check('any-token', { for: 'call' });

  expect(checked).toStrictEqual({
    kind: 'failed',
    step: 'read-session',
    error: expect.any(Error),
  });
});
