import { expect, test } from 'bun:test';
import { devices } from '@heynixie/devices';
import { EVENTS_OWNER } from '@heynixie/events';
import type { Policy } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { buildSessionPort } from './build-session-port.ts';

async function setupTest(policy?: Policy) {
  const device = devices();

  const testHost = await startTestHost({
    features: [device.feature],
    actors: [
      { id: 'owner', label: 'Owner' },
      { id: 'system/sign-in', label: 'sign-in' },
    ],
    ...(policy === undefined ? {} : { policy }),
  });

  const owner = { id: 'owner', label: 'Owner' };

  const buildSessions = (recordUse: (sessionID: string) => Promise<void>) =>
    buildSessionPort({
      signIn: testHost.host.capability(
        { id: 'system/sign-in', label: 'sign-in' },
        ['devices.enrol', 'devices.check'],
        { transport: 'http', inspection: true },
      ),
      you: testHost.host.capability(owner, ['devices.sign-out']),
      sessionKinds: { app: () => testHost.host.capability(owner, ['devices.list']) },
      recordUse,
    });

  return {
    sessions: buildSessions((sessionID) =>
      testHost.write(device.feature, (tx) => device.recordUse(tx.wired, sessionID)),
    ),
    buildSessions,
    clock: testHost.clock,
    readStartedActions: async () => {
      const rows = await testHost.store.withReadTransaction((tx) =>
        EVENTS_OWNER.toTables(tx)
          .selectFrom('events_log')
          .select('clear')
          .where('kind', '=', 'kernel.action-started')
          .orderBy('seq')
          .execute(),
      );

      return rows.map((row): unknown => JSON.parse(row.clear));
    },
    listDevices: () => testHost.host.capability(owner, ['devices.list']).act('devices.list', {}),
    issueOperatorCode: () =>
      testHost.host
        .capability(owner, ['devices.issue-operator-code'])
        .act('devices.issue-operator-code', {}),
    stop: () => testHost.host.stop(),
  };
}

test('it enrols a device whose token then checks as its live session', async () => {
  const ctx = await setupTest();
  const issued = await ctx.issueOperatorCode();

  const code = issued.kind === 'done' && issued.value.kind === 'issued' ? issued.value.code : '';

  const enrolled = await ctx.sessions.enrol({ clientActionID: 'a-1', code, deviceName: 'Desk' });

  const token = enrolled.kind === 'enrolled' ? enrolled.token : '';

  const checked = await ctx.sessions.check(token);

  expect({ enrolled, checked }).toStrictEqual({
    enrolled: { kind: 'enrolled', sessionID: expect.any(String), token: expect.any(String) },
    checked: {
      kind: 'live',
      sessionID: enrolled.kind === 'enrolled' ? enrolled.sessionID : '',
      capability: expect.any(Object),
    },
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
  const checked = await ctx.sessions.check(token);

  expect(signedOut).toStrictEqual({ kind: 'signed-out', signedOutAtMs: expect.any(Number) });
  expect(checked).toStrictEqual({ kind: 'refused' });
});

test('it answers stopped for a check while the host is stopped', async () => {
  const ctx = await setupTest();

  await ctx.stop();

  const checked = await ctx.sessions.check('any-token');

  expect(checked).toStrictEqual({ kind: 'stopped' });
});

test('it fails a check that the policy denies, naming how it ended', async () => {
  const ctx = await setupTest(() =>
    Promise.resolve({ kind: 'deny', reason: { text: 'no sign-in today', credits: [] } }),
  );

  const checked = await ctx.sessions.check('any-token');

  expect(checked).toStrictEqual({ kind: 'failed', reason: 'devices.check ended denied' });
});

test('it records the use of a session its check finds due', async () => {
  const ctx = await setupTest();
  const issued = await ctx.issueOperatorCode();

  const code = issued.kind === 'done' && issued.value.kind === 'issued' ? issued.value.code : '';

  const enrolled = await ctx.sessions.enrol({ clientActionID: 'a-1', code, deviceName: 'Desk' });

  const token = enrolled.kind === 'enrolled' ? enrolled.token : '';
  const enrolledAtMs = ctx.clock.now();

  ctx.clock.advance(60 * 60 * 1000);

  await ctx.sessions.check(token);

  const listed = await ctx.listDevices();

  expect(listed).toMatchObject({
    kind: 'done',
    value: [{ lastUsedAtMs: enrolledAtMs + 60 * 60 * 1000 }],
  });
});

test('it marks each check routine, so activity leaves it out, and the enrolment not', async () => {
  const ctx = await setupTest();
  const issued = await ctx.issueOperatorCode();

  const code = issued.kind === 'done' && issued.value.kind === 'issued' ? issued.value.code : '';

  const enrolled = await ctx.sessions.enrol({ clientActionID: 'a-1', code, deviceName: 'Desk' });

  const token = enrolled.kind === 'enrolled' ? enrolled.token : '';

  await ctx.sessions.check(token);
  await ctx.sessions.check('unknown-token');

  const started = await ctx.readStartedActions();

  expect(started).toStrictEqual([
    expect.not.objectContaining({ routine: true }),
    expect.not.objectContaining({ routine: true }),
    expect.objectContaining({ operation: 'devices.check', routine: true }),
    expect.objectContaining({ operation: 'devices.check', routine: true }),
  ]);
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

  const checked = await sessions.check(token);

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

  const checked = await sessions.check(token);

  expect(checked).toStrictEqual({
    kind: 'failed',
    reason: "recording the session's use failed: devices_sessions is damaged",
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

test('it refuses a token longer than any session token', async () => {
  const ctx = await setupTest();
  const checked = await ctx.sessions.check('t'.repeat(201));

  expect(checked).toStrictEqual({ kind: 'refused' });
});
