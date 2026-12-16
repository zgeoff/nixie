import { expect, onTestFinished, test } from 'bun:test';
import { manualClock } from '@heynixie/core/test-utils';
import { CODE_LIFETIME_MS, SESSION_IDLE_MS, USED_INTERVAL_MS } from '@heynixie/devices';
import { startDevices } from './start-devices.ts';

async function setupTest() {
  const clock = manualClock(Date.parse('2026-12-16T09:00:00.000Z'));

  const testbed = await startDevices(clock);

  onTestFinished(() => testbed.stop());

  return { clock, ...testbed };
}

test('it starts a session from the first code, and the token checks as that session', async () => {
  const ctx = await setupTest();
  const enrolled = await ctx.enrolFirst();
  const checked = await ctx.call('devices.check', { token: enrolled.token });

  expect(checked).toStrictEqual({ kind: 'live', sessionID: enrolled.sessionID });
});

test('it refuses a code that a different enrolment already used', async () => {
  const ctx = await setupTest();
  const code = await ctx.issueFirstCode();

  await ctx.enrol({ clientActionID: 'a-1', code, deviceName: 'Desk' });

  const second = await ctx.call('devices.enrol', {
    clientActionID: 'a-2',
    code,
    deviceName: 'Sofa',
  });

  expect(second).toStrictEqual({ kind: 'invalid-code' });
});

test.each([
  { verb: 'refuses', afterMs: CODE_LIFETIME_MS, kind: 'invalid-code' },
  { verb: 'accepts', afterMs: CODE_LIFETIME_MS - 1, kind: 'enrolled' },
])('it $verb a code $afterMs ms after it was issued', async (row) => {
  const ctx = await setupTest();
  const issued = await ctx.call('devices.issue-first-code', {});

  expect(issued).toMatchObject({ kind: 'issued', expiresAtMs: ctx.clock.now() + 15 * 60_000 });

  ctx.clock.advance(row.afterMs);

  const code = issued.kind === 'issued' ? issued.code : '';

  const enrolled = await ctx.call('devices.enrol', {
    clientActionID: 'a-1',
    code,
    deviceName: 'Desk',
  });

  expect(enrolled.kind).toBe(row.kind);
});

test('it accepts a code typed in lower case without its dash', async () => {
  const ctx = await setupTest();
  const code = await ctx.issueFirstCode();

  const enrolled = await ctx.call('devices.enrol', {
    clientActionID: 'a-1',
    code: code.replace('-', '').toLowerCase(),
    deviceName: 'Desk',
  });

  expect(enrolled.kind).toBe('enrolled');
});

test('it refuses a code nixie never issued', async () => {
  const ctx = await setupTest();

  const enrolled = await ctx.call('devices.enrol', {
    clientActionID: 'a-1',
    code: 'ABCDE-FGHJK',
    deviceName: 'Desk',
  });

  expect(enrolled).toStrictEqual({ kind: 'invalid-code' });
});

test('it stores no token, no code and no device name in the clear', async () => {
  const ctx = await setupTest();
  const code = await ctx.issueFirstCode();
  const enrolled = await ctx.enrol({ clientActionID: 'a-1', code, deviceName: 'Greenhouse panel' });

  await ctx.restart();

  const stored = ctx.readStoreText();

  expect(stored).not.toContain(enrolled.token);
  expect(stored).not.toContain(code);
  expect(stored).not.toContain(code.replace('-', ''));
  expect(stored).not.toContain('Greenhouse panel');
});

test('it answers a retry with the same session and a token that replaces the first', async () => {
  const ctx = await setupTest();

  const input = { clientActionID: 'a-1', code: await ctx.issueFirstCode(), deviceName: 'Desk' };

  const enrolled = await ctx.enrol(input);
  const retried = await ctx.enrol(input);
  const firstToken = await ctx.call('devices.check', { token: enrolled.token });
  const retriedToken = await ctx.call('devices.check', { token: retried.token });
  const listed = await ctx.call('devices.list', {});

  expect(retried.sessionID).toBe(enrolled.sessionID);
  expect(retried.token).not.toBe(enrolled.token);
  expect(firstToken).toStrictEqual({ kind: 'refused' });
  expect(retriedToken).toStrictEqual({ kind: 'live', sessionID: enrolled.sessionID });
  expect(listed).toHaveLength(1);
});

test('it refuses a retry once the code it used has lapsed', async () => {
  const ctx = await setupTest();

  const input = { clientActionID: 'a-1', code: await ctx.issueFirstCode(), deviceName: 'Desk' };

  await ctx.enrol(input);

  ctx.clock.advance(CODE_LIFETIME_MS);

  const retried = await ctx.call('devices.enrol', input);

  expect(retried).toStrictEqual({ kind: 'invalid-code' });
});

test('it refuses a client action ID that came with a different device name', async () => {
  const ctx = await setupTest();
  const code = await ctx.issueFirstCode();

  await ctx.enrol({ clientActionID: 'a-1', code, deviceName: 'Desk' });

  const reused = await ctx.call('devices.enrol', {
    clientActionID: 'a-1',
    code,
    deviceName: 'Sofa',
  });

  expect(reused).toStrictEqual({ kind: 'reused' });
});

test('it issues a first code only while no device has a live session', async () => {
  const ctx = await setupTest();

  await ctx.enrolFirst();

  const whileLive = await ctx.call('devices.issue-first-code', {});

  ctx.clock.advance(SESSION_IDLE_MS + 1);

  const afterLapse = await ctx.call('devices.issue-first-code', {});

  expect(whileLive).toStrictEqual({ kind: 'has-sessions' });
  expect(afterLapse.kind).toBe('issued');
});

test('it issues an operator code while a device has a live session, and the code enrols another', async () => {
  const ctx = await setupTest();

  await ctx.enrolFirst();

  const issued = await ctx.call('devices.issue-operator-code', {});

  ctx.clock.advance(1);

  await ctx.enrol({ clientActionID: 'a-2', code: issued.code, deviceName: 'New phone' });

  const listed = await ctx.call('devices.list', {});

  expect(listed.map((session) => session.deviceName)).toStrictEqual([
    'Hallway tablet',
    'New phone',
  ]);
});

test('it issues a code from a live session that enrols one more device', async () => {
  const ctx = await setupTest();
  const caller = await ctx.enrolFirst();
  const issued = await ctx.issueCode({ clientActionID: 'i-1', callerSessionID: caller.sessionID });

  ctx.clock.advance(1);

  await ctx.enrol({ clientActionID: 'a-2', code: issued.code, deviceName: 'Phone' });

  const listed = await ctx.call('devices.list', {});

  expect(listed.map((session) => session.deviceName)).toStrictEqual(['Hallway tablet', 'Phone']);
});

test('it answers a retried code request with a new code that replaces the first and keeps its expiry', async () => {
  const ctx = await setupTest();
  const caller = await ctx.enrolFirst();

  const input = { clientActionID: 'i-1', callerSessionID: caller.sessionID };

  const issued = await ctx.issueCode(input);

  ctx.clock.advance(60_000);

  const retried = await ctx.issueCode(input);

  const stale = await ctx.call('devices.enrol', {
    clientActionID: 'a-2',
    code: issued.code,
    deviceName: 'Phone',
  });

  const fresh = await ctx.call('devices.enrol', {
    clientActionID: 'a-3',
    code: retried.code,
    deviceName: 'Phone',
  });

  expect(retried.code).not.toBe(issued.code);
  expect(retried.expiresAtMs).toBe(issued.expiresAtMs);
  expect(stale.kind).toBe('invalid-code');
  expect(fresh.kind).toBe('enrolled');
});

test('it refuses a retried code request once its code enrolled a device', async () => {
  const ctx = await setupTest();
  const caller = await ctx.enrolFirst();

  const input = { clientActionID: 'i-1', callerSessionID: caller.sessionID };

  const issued = await ctx.issueCode(input);

  await ctx.enrol({ clientActionID: 'a-2', code: issued.code, deviceName: 'Phone' });

  const retried = await ctx.call('devices.issue-code', input);

  expect(retried).toStrictEqual({ kind: 'reused' });
});

test("it refuses another session's retry of a code request", async () => {
  const ctx = await setupTest();
  const caller = await ctx.enrolFirst();
  const issued = await ctx.issueCode({ clientActionID: 'i-1', callerSessionID: caller.sessionID });
  const phone = await ctx.enrol({ clientActionID: 'a-2', code: issued.code, deviceName: 'Phone' });

  const retried = await ctx.call('devices.issue-code', {
    clientActionID: 'i-1',
    callerSessionID: phone.sessionID,
  });

  expect(retried).toStrictEqual({ kind: 'reused' });
});

test('it refuses every later check of a revoked session, which can then ask for nothing', async () => {
  const ctx = await setupTest();
  const caller = await ctx.enrolFirst();

  const revoked = await ctx.call('devices.revoke', {
    clientActionID: 'r-1',
    callerSessionID: caller.sessionID,
    sessionID: caller.sessionID,
  });

  const checked = await ctx.call('devices.check', { token: caller.token });
  const listed = await ctx.call('devices.list', {});

  const issued = await ctx.call('devices.issue-code', {
    clientActionID: 'i-1',
    callerSessionID: caller.sessionID,
  });

  expect(revoked).toStrictEqual({ kind: 'revoked', revokedAtMs: ctx.clock.now() });
  expect(checked).toStrictEqual({ kind: 'refused' });
  expect(listed).toStrictEqual([]);
  expect(issued).toStrictEqual({ kind: 'caller-not-live' });
});

test('it answers a second revoke, and a retried one, with the first time', async () => {
  const ctx = await setupTest();
  const caller = await ctx.enrolFirst();
  const issued = await ctx.issueCode({ clientActionID: 'i-1', callerSessionID: caller.sessionID });
  const phone = await ctx.enrol({ clientActionID: 'a-2', code: issued.code, deviceName: 'Phone' });

  const input = {
    clientActionID: 'r-1',
    callerSessionID: caller.sessionID,
    sessionID: phone.sessionID,
  };

  const first = await ctx.call('devices.revoke', input);

  ctx.clock.advance(60_000);

  const retried = await ctx.call('devices.revoke', input);
  const again = await ctx.call('devices.revoke', { ...input, clientActionID: 'r-2' });

  expect(retried).toStrictEqual(first);
  expect(again).toStrictEqual(first);
  expect(ctx.readHistory().filter((event) => event.kind === 'devices.revoked')).toHaveLength(1);
});

test('it refuses a client action ID that another procedure used first', async () => {
  const ctx = await setupTest();
  const caller = await ctx.enrolFirst();

  await ctx.issueCode({ clientActionID: 'shared', callerSessionID: caller.sessionID });

  const revoked = await ctx.call('devices.revoke', {
    clientActionID: 'shared',
    callerSessionID: caller.sessionID,
    sessionID: caller.sessionID,
  });

  const checked = await ctx.call('devices.check', { token: caller.token });

  expect(revoked).toStrictEqual({ kind: 'reused' });
  expect(checked.kind).toBe('live');
});

test('it refuses to revoke a session ID nixie never issued', async () => {
  const ctx = await setupTest();
  const caller = await ctx.enrolFirst();

  const revoked = await ctx.call('devices.revoke', {
    clientActionID: 'r-1',
    callerSessionID: caller.sessionID,
    sessionID: 'never-issued',
  });

  expect(revoked).toStrictEqual({ kind: 'not-found' });
});

test('it signs a session out, and its token checks as refused', async () => {
  const ctx = await setupTest();
  const caller = await ctx.enrolFirst();
  const signedOut = await ctx.call('devices.sign-out', { sessionID: caller.sessionID });
  const checked = await ctx.call('devices.check', { token: caller.token });

  expect(signedOut).toStrictEqual({ kind: 'signed-out', signedOutAtMs: ctx.clock.now() });
  expect(checked).toStrictEqual({ kind: 'refused' });
});

test('it records a session as used at most once an hour, and lapses it after 30 days unused', async () => {
  const ctx = await setupTest();

  const enrolledAtMs = ctx.clock.now();

  const caller = await ctx.enrolFirst();

  ctx.clock.advance(USED_INTERVAL_MS - 1);

  await ctx.call('devices.check', { token: caller.token });

  ctx.clock.advance(1);

  await ctx.call('devices.check', { token: caller.token });

  const listed = await ctx.call('devices.list', {});

  const used = ctx.readHistory().filter((event) => event.kind === 'devices.used');

  ctx.clock.advance(SESSION_IDLE_MS + 1);

  const lapsed = await ctx.call('devices.check', { token: caller.token });
  const listedAfter = await ctx.call('devices.list', {});

  expect(listed).toStrictEqual([
    {
      sessionID: caller.sessionID,
      deviceName: 'Hallway tablet',
      createdAtMs: enrolledAtMs,
      lastUsedAtMs: enrolledAtMs + USED_INTERVAL_MS,
    },
  ]);

  expect(used).toHaveLength(1);
  expect(lapsed).toStrictEqual({ kind: 'refused' });
  expect(listedAfter).toStrictEqual([]);
});

test('it keeps sessions, revocations and used codes across a restart and a rebuild of its rows', async () => {
  const ctx = await setupTest();
  const caller = await ctx.enrolFirst();
  const issued = await ctx.issueCode({ clientActionID: 'i-1', callerSessionID: caller.sessionID });

  const enrolInput = { clientActionID: 'a-2', code: issued.code, deviceName: 'Phone' };

  const phone = await ctx.enrol(enrolInput);

  await ctx.call('devices.revoke', {
    clientActionID: 'r-1',
    callerSessionID: caller.sessionID,
    sessionID: phone.sessionID,
  });

  const before = await ctx.call('devices.list', {});

  await ctx.restart();

  const afterRestart = await ctx.call('devices.list', {});

  await ctx.rebuild();

  const afterRebuild = await ctx.call('devices.list', {});
  const callerChecked = await ctx.call('devices.check', { token: caller.token });
  const phoneChecked = await ctx.call('devices.check', { token: phone.token });
  const reenrolled = await ctx.call('devices.enrol', { ...enrolInput, clientActionID: 'a-3' });

  expect(afterRestart).toStrictEqual(before);
  expect(afterRebuild).toStrictEqual(before);
  expect(callerChecked.kind).toBe('live');
  expect(phoneChecked).toStrictEqual({ kind: 'refused' });
  expect(reenrolled).toStrictEqual({ kind: 'invalid-code' });
});
