import { expect, test } from 'bun:test';
import { EVENTS_OWNER } from '@heynixie/events';
import { seedDamagedPayload, seedStaleProjections } from '@heynixie/events/test-utils';
import type { InputOf, OutputOf } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { CODE_LIFETIME_MS, SESSION_IDLE_MS, USED_INTERVAL_MS } from './constants.ts';
import { devices } from './devices.ts';
import type { DeviceOperations } from './types.ts';

async function setupTest() {
  let device = devices();

  let testHost = await startTestHost({
    features: [device.feature],
    actors: [
      { id: 'owner', label: 'Owner' },
      { id: 'system/sign-in', label: 'sign-in' },
      { id: 'partner', label: 'Partner' },
    ],
    startMs: Date.parse('2026-12-16T09:00:00.000Z'),
  });

  const actAs = async (actorID: string, name: string, input: unknown) => {
    const result = await testHost.host
      .capability({ id: actorID, label: actorID }, [
        'devices.issue-code',
        'devices.issue-operator-code',
        'devices.enrol',
        'devices.list',
        'devices.revoke',
        'devices.sign-out',
      ])
      .actByName(name, input);

    if (result.kind !== 'done') {
      throw new Error(`${name} ended ${JSON.stringify(result)}`);
    }

    return result.value;
  };

  const call = async <Name extends keyof DeviceOperations>(
    name: Name,
    input: InputOf<DeviceOperations[Name]>,
  ): Promise<OutputOf<DeviceOperations[Name]>> => {
    const result = await testHost.capability().act(name, input);

    if (result.kind !== 'done') {
      throw new Error(`${name} ended ${JSON.stringify(result)}`);
    }

    return result.value;
  };

  // Each helper throws unless the call ends as the happy path, so a test reads only what it checks.
  const issueOperatorCode = async (): Promise<string> => {
    const issued = await testHost.capability().act('devices.issue-operator-code', {});

    if (issued.kind !== 'done' || issued.value.kind !== 'issued') {
      throw new Error(`devices.issue-operator-code ended ${JSON.stringify(issued)}`);
    }

    return issued.value.code;
  };

  const enrol = async (input: InputOf<DeviceOperations['devices.enrol']>) => {
    const enrolled = await testHost.capability().act('devices.enrol', input);

    if (enrolled.kind !== 'done' || enrolled.value.kind !== 'enrolled') {
      throw new Error(`devices.enrol ended ${JSON.stringify(enrolled)}`);
    }

    return enrolled.value;
  };

  const issueCode = async (input: InputOf<DeviceOperations['devices.issue-code']>) => {
    const issued = await testHost.capability().act('devices.issue-code', input);

    if (issued.kind !== 'done' || issued.value.kind !== 'issued') {
      throw new Error(`devices.issue-code ended ${JSON.stringify(issued)}`);
    }

    return issued.value;
  };

  return {
    clock: testHost.clock,
    call,
    actAs,
    issueOperatorCode,
    enrol,
    issueCode,
    signInCapability: () =>
      testHost.host.capability({ id: 'system/sign-in', label: 'sign-in' }, ['devices.enrol'], {
        transport: 'http',
      }),

    // Enrols a first device from the operator's code, as a fresh install does.
    enrolFirst: async (deviceName = 'Hallway tablet') =>
      enrol({ clientActionID: `enrol-${deviceName}`, code: await issueOperatorCode(), deviceName }),
    readEventKinds: async (): Promise<string[]> => {
      const rows = await testHost.store.withReadTransaction((tx) =>
        EVENTS_OWNER.toTables(tx).selectFrom('events_log').select('kind').orderBy('seq').execute(),
      );

      return rows.map((row) => row.kind);
    },
    capability: () => testHost.capability(),
    readActionPayloads: (actionID: string) => testHost.readActionPayloads(actionID),
    readStoreText: (): string => new TextDecoder('latin1').decode(testHost.store.readBytes()),
    damageEnrolment: async (sessionID: string) => {
      const row = await testHost.store.withReadTransaction((tx) =>
        EVENTS_OWNER.toTables(tx)
          .selectFrom('events_log')
          .select('event_id')
          .where('kind', '=', 'devices.enrolled')
          .where('subject_id', '=', sessionID)
          .executeTakeFirstOrThrow(),
      );

      await seedDamagedPayload(testHost.store, row.event_id);
    },

    // Lists the sessions, with how many reads the store ran for the call.
    listCounted: async () => {
      const statements = testHost.store.recordStatements();

      const sessions = await call('devices.list', {});

      const reads = statements.filter((statement) => statement.sql.startsWith('select'));

      return { sessions, reads: reads.length };
    },
    readDeviceName: (sessionID: string) =>
      testHost.host.writePorts((wired) => device.readDeviceName(wired, sessionID)),
    readTokenSession: (token: string) =>
      testHost.host.readPorts((wired) => device.readTokenSession(wired, token)),
    recordUse: (sessionID: string) =>
      testHost.write(device.feature, (tx) => device.recordUse(tx.wired, sessionID)),
    restart: async () => {
      device = devices();

      testHost = await testHost.restart([device.feature]);
    },

    // Marks every projection stale, then restarts, so start rebuilds each one from the log.
    rebuild: async () => {
      await seedStaleProjections(testHost.store);

      device = devices();

      testHost = await testHost.restart([device.feature]);
    },
  };
}

test('it starts a session from an operator code, and the token checks as that session', async () => {
  const ctx = await setupTest();
  const enrolled = await ctx.enrolFirst();
  const checked = await ctx.readTokenSession(enrolled.token);

  expect(checked).toStrictEqual({ kind: 'live', sessionID: enrolled.sessionID, isUseDue: false });
});

test('it enrols through a capability that reaches only that operation', async () => {
  const ctx = await setupTest();
  const code = await ctx.issueOperatorCode();

  const signIn = ctx.signInCapability();

  const enrolled = await signIn.act('devices.enrol', {
    clientActionID: 'a-1',
    code,
    deviceName: 'Desk',
  });

  const sessionID =
    enrolled.kind === 'done' && enrolled.value.kind === 'enrolled' ? enrolled.value.sessionID : '';

  const token =
    enrolled.kind === 'done' && enrolled.value.kind === 'enrolled' ? enrolled.value.token : '';

  const checked = await ctx.readTokenSession(token);
  const listed = await signIn.actByName('devices.list', {});

  expect({ checked, listed }).toStrictEqual({
    checked: { kind: 'live', sessionID, isUseDue: false },
    listed: { kind: 'unreachable', operation: 'devices.list' },
  });
});

test('it refuses a code that a different enrolment already used', async () => {
  const ctx = await setupTest();
  const code = await ctx.issueOperatorCode();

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

  const issuedAtMs = ctx.clock.now();

  const issued = await ctx.call('devices.issue-operator-code', {});

  expect(issued).toMatchObject({ kind: 'issued', expiresAtMs: issuedAtMs + 15 * 60_000 });

  ctx.clock.advance(row.afterMs);

  const code = issued.kind === 'issued' ? issued.code : '';

  const enrolled = await ctx.call('devices.enrol', {
    clientActionID: 'a-1',
    code,
    deviceName: 'Desk',
  });

  expect(enrolled).toMatchObject({ kind: row.kind });
});

test('it accepts a code typed in lower case without its dash', async () => {
  const ctx = await setupTest();
  const code = await ctx.issueOperatorCode();

  const enrolled = await ctx.call('devices.enrol', {
    clientActionID: 'a-1',
    code: code.replace('-', '').toLowerCase(),
    deviceName: 'Desk',
  });

  expect(enrolled).toMatchObject({ kind: 'enrolled' });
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
  const code = await ctx.issueOperatorCode();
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

  const input = { clientActionID: 'a-1', code: await ctx.issueOperatorCode(), deviceName: 'Desk' };

  const enrolled = await ctx.enrol(input);
  const retried = await ctx.enrol(input);
  const firstToken = await ctx.readTokenSession(enrolled.token);
  const retriedToken = await ctx.readTokenSession(retried.token);
  const listed = await ctx.call('devices.list', {});

  expect(retried.sessionID).toBe(enrolled.sessionID);
  expect(retried.token).not.toBe(enrolled.token);
  expect(firstToken).toStrictEqual({ kind: 'refused' });

  expect(retriedToken).toStrictEqual({
    kind: 'live',
    sessionID: enrolled.sessionID,
    isUseDue: false,
  });

  expect(listed).toHaveLength(1);
});

test('it refuses a retry once the code it used has lapsed', async () => {
  const ctx = await setupTest();

  const input = { clientActionID: 'a-1', code: await ctx.issueOperatorCode(), deviceName: 'Desk' };

  await ctx.enrol(input);

  ctx.clock.advance(CODE_LIFETIME_MS);

  const retried = await ctx.call('devices.enrol', input);

  expect(retried).toStrictEqual({ kind: 'invalid-code' });
});

test('it refuses a client action ID that came with a different device name', async () => {
  const ctx = await setupTest();
  const code = await ctx.issueOperatorCode();

  await ctx.enrol({ clientActionID: 'a-1', code, deviceName: 'Desk' });

  const reused = await ctx.call('devices.enrol', {
    clientActionID: 'a-1',
    code,
    deviceName: 'Sofa',
  });

  expect(reused).toStrictEqual({ kind: 'reused' });
});

test('it issues an operator code while a device has a live session, and the code enrols another', async () => {
  const ctx = await setupTest();

  await ctx.enrolFirst();

  const issued = await ctx.call('devices.issue-operator-code', {});

  ctx.clock.advance(1);

  await ctx.enrol({
    clientActionID: 'a-2',
    code: issued.code,
    deviceName: 'New phone',
  });

  const listed = await ctx.call('devices.list', {});

  expect(listed).toMatchObject([{ deviceName: 'Hallway tablet' }, { deviceName: 'New phone' }]);
});

test('it issues a code that enrols one more device', async () => {
  const ctx = await setupTest();

  await ctx.enrolFirst();

  const issued = await ctx.issueCode({ clientActionID: 'i-1' });

  ctx.clock.advance(1);

  await ctx.enrol({ clientActionID: 'a-2', code: issued.code, deviceName: 'Phone' });

  const listed = await ctx.call('devices.list', {});

  expect(listed).toMatchObject([{ deviceName: 'Hallway tablet' }, { deviceName: 'Phone' }]);
});

test('it answers a retried code request with a new code that replaces the first and keeps its expiry', async () => {
  const ctx = await setupTest();

  await ctx.enrolFirst();

  const issued = await ctx.issueCode({ clientActionID: 'i-1' });

  ctx.clock.advance(60_000);

  const retried = await ctx.issueCode({ clientActionID: 'i-1' });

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
  expect(stale).toStrictEqual({ kind: 'invalid-code' });
  expect(fresh).toMatchObject({ kind: 'enrolled' });
});

test('it refuses a retried code request once its code enrolled a device', async () => {
  const ctx = await setupTest();

  await ctx.enrolFirst();

  const issued = await ctx.issueCode({ clientActionID: 'i-1' });

  await ctx.enrol({ clientActionID: 'a-2', code: issued.code, deviceName: 'Phone' });

  const retried = await ctx.call('devices.issue-code', { clientActionID: 'i-1' });

  expect(retried).toStrictEqual({ kind: 'reused' });
});

test("it refuses another actor's retry of a code request", async () => {
  const ctx = await setupTest();

  await ctx.enrolFirst();
  await ctx.issueCode({ clientActionID: 'i-1' });

  const retried = await ctx.actAs('partner', 'devices.issue-code', { clientActionID: 'i-1' });

  expect(retried).toStrictEqual({ kind: 'reused' });
});

test('it lists 3 sessions in as many reads as 1, with no name for a damaged one', async () => {
  const ctx = await setupTest();
  const first = await ctx.enrolFirst('Hallway tablet');
  const one = await ctx.listCounted();

  ctx.clock.advance(1000);

  const second = await ctx.enrolFirst('Desk');

  ctx.clock.advance(1000);

  const third = await ctx.enrolFirst('Porch');

  await ctx.damageEnrolment(second.sessionID);

  const three = await ctx.listCounted();

  expect({
    sessions: three.sessions.map((session) => [session.sessionID, session.deviceName]),
    reads: three.reads,
  }).toStrictEqual({
    sessions: [
      [first.sessionID, 'Hallway tablet'],
      [second.sessionID, null],
      [third.sessionID, 'Porch'],
    ],
    reads: one.reads,
  });
});

test('it refuses every later check of a revoked session, and lists it no more', async () => {
  const ctx = await setupTest();
  const caller = await ctx.enrolFirst();

  const revoked = await ctx.call('devices.revoke', {
    clientActionID: 'r-1',
    sessionID: caller.sessionID,
  });

  const checked = await ctx.readTokenSession(caller.token);
  const listed = await ctx.call('devices.list', {});

  expect(revoked).toStrictEqual({ kind: 'revoked', revokedAtMs: ctx.clock.now() });
  expect(checked).toStrictEqual({ kind: 'refused' });
  expect(listed).toStrictEqual([]);
});

test('it answers a second revoke, and a retried one, with the first time', async () => {
  const ctx = await setupTest();

  await ctx.enrolFirst();

  const issued = await ctx.issueCode({ clientActionID: 'i-1' });
  const phone = await ctx.enrol({ clientActionID: 'a-2', code: issued.code, deviceName: 'Phone' });

  const input = { clientActionID: 'r-1', sessionID: phone.sessionID };

  const first = await ctx.call('devices.revoke', input);

  ctx.clock.advance(60_000);

  const retried = await ctx.call('devices.revoke', input);
  const again = await ctx.call('devices.revoke', { ...input, clientActionID: 'r-2' });
  const kinds = await ctx.readEventKinds();

  expect(retried).toStrictEqual(first);
  expect(again).toStrictEqual(first);
  expect(kinds.filter((kind) => kind === 'devices.revoked')).toHaveLength(1);
});

test('it refuses a client action ID that another procedure used first', async () => {
  const ctx = await setupTest();
  const caller = await ctx.enrolFirst();

  await ctx.issueCode({ clientActionID: 'shared' });

  const revoked = await ctx.call('devices.revoke', {
    clientActionID: 'shared',
    sessionID: caller.sessionID,
  });

  const checked = await ctx.readTokenSession(caller.token);

  expect(revoked).toStrictEqual({ kind: 'reused' });
  expect(checked).toMatchObject({ kind: 'live' });
});

test('it refuses a revoke whose client action ID first revoked another session', async () => {
  const ctx = await setupTest();
  const desk = await ctx.enrolFirst();
  const issued = await ctx.issueCode({ clientActionID: 'i-1' });
  const phone = await ctx.enrol({ clientActionID: 'a-2', code: issued.code, deviceName: 'Phone' });

  await ctx.call('devices.revoke', { clientActionID: 'r-1', sessionID: phone.sessionID });

  const reused = await ctx.call('devices.revoke', {
    clientActionID: 'r-1',
    sessionID: desk.sessionID,
  });

  const deskChecked = await ctx.readTokenSession(desk.token);

  expect(reused).toStrictEqual({ kind: 'reused' });
  expect(deskChecked).toStrictEqual({ kind: 'live', sessionID: desk.sessionID, isUseDue: false });
});

test('it refuses to forget a session, and says that the devices feature ends it', async () => {
  const ctx = await setupTest();
  const enrolled = await ctx.enrolFirst();

  const subject = { type: 'devices.session', id: enrolled.sessionID };

  const forgotten = await ctx.capability().act('kernel.forget', { subject });

  expect(forgotten).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: { code: 'never-forgotten', subject, endedBy: 'devices' },
    sentence: `nixie can't forget devices.session ${enrolled.sessionID}, because it must be ended. The devices feature ends it.`,
  });
});

test('it refuses to revoke a session ID nixie never issued', async () => {
  const ctx = await setupTest();

  await ctx.enrolFirst();

  const revoked = await ctx.call('devices.revoke', {
    clientActionID: 'r-1',
    sessionID: 'never-issued',
  });

  expect(revoked).toStrictEqual({ kind: 'not-found' });
});

test('it signs a session out, and its token checks as refused', async () => {
  const ctx = await setupTest();
  const caller = await ctx.enrolFirst();
  const signedOut = await ctx.call('devices.sign-out', { sessionID: caller.sessionID });
  const checked = await ctx.readTokenSession(caller.token);

  expect(signedOut).toStrictEqual({ kind: 'signed-out', signedOutAtMs: ctx.clock.now() });
  expect(checked).toStrictEqual({ kind: 'refused' });
});

test('it checks a token without writing, and says once an hour that its use is due', async () => {
  const ctx = await setupTest();
  const caller = await ctx.enrolFirst();

  ctx.clock.advance(USED_INTERVAL_MS - 1);

  const kindsBefore = await ctx.readEventKinds();
  const early = await ctx.readTokenSession(caller.token);

  ctx.clock.advance(1);

  const due = await ctx.readTokenSession(caller.token);
  const kinds = await ctx.readEventKinds();

  expect({ early, due }).toStrictEqual({
    early: { kind: 'live', sessionID: caller.sessionID, isUseDue: false },
    due: { kind: 'live', sessionID: caller.sessionID, isUseDue: true },
  });

  expect(kinds).toStrictEqual(kindsBefore);
});

test('it records a session as used at most once an hour, and lapses it after 30 days unused', async () => {
  const ctx = await setupTest();

  const enrolledAtMs = ctx.clock.now();

  const caller = await ctx.enrolFirst();

  ctx.clock.advance(USED_INTERVAL_MS - 1);

  await ctx.recordUse(caller.sessionID);

  ctx.clock.advance(1);

  await ctx.recordUse(caller.sessionID);
  await ctx.recordUse(caller.sessionID);

  const listed = await ctx.call('devices.list', {});
  const kinds = await ctx.readEventKinds();

  ctx.clock.advance(SESSION_IDLE_MS + 1);

  const lapsed = await ctx.readTokenSession(caller.token);
  const listedAfter = await ctx.call('devices.list', {});

  expect(listed).toStrictEqual([
    {
      sessionID: caller.sessionID,
      deviceName: 'Hallway tablet',
      createdAtMs: enrolledAtMs,
      lastUsedAtMs: enrolledAtMs + USED_INTERVAL_MS,
    },
  ]);

  expect(kinds.filter((kind) => kind === 'devices.used')).toHaveLength(1);
  expect(lapsed).toStrictEqual({ kind: 'refused' });
  expect(listedAfter).toStrictEqual([]);
});

test('it records no use for a revoked session', async () => {
  const ctx = await setupTest();
  const caller = await ctx.enrolFirst();

  await ctx.call('devices.revoke', { clientActionID: 'r-1', sessionID: caller.sessionID });

  ctx.clock.advance(USED_INTERVAL_MS);

  await ctx.recordUse(caller.sessionID);

  const kinds = await ctx.readEventKinds();

  expect(kinds).not.toContain('devices.used');
});

test('it keeps no session token or enrolment code in any action record', async () => {
  const ctx = await setupTest();

  const capability = ctx.capability();

  const firstIssued = await capability.act('devices.issue-operator-code', {});

  const firstCode =
    firstIssued.kind === 'done' && firstIssued.value.kind === 'issued'
      ? firstIssued.value.code
      : '';

  const enrolled = await capability.act('devices.enrol', {
    clientActionID: 'a-1',
    code: firstCode,
    deviceName: 'Desk',
  });

  const token =
    enrolled.kind === 'done' && enrolled.value.kind === 'enrolled' ? enrolled.value.token : '';

  const issued = await capability.act('devices.issue-code', { clientActionID: 'i-1' });

  const code = issued.kind === 'done' && issued.value.kind === 'issued' ? issued.value.code : '';

  const operatorIssued = await capability.act('devices.issue-operator-code', {});

  const operatorCode = operatorIssued.kind === 'done' ? operatorIssued.value.code : '';

  const payloads = await Promise.all(
    [firstIssued, enrolled, issued, operatorIssued].map((action) => {
      const actionID = action.kind === 'done' ? action.actionID : '';

      return ctx.readActionPayloads(actionID);
    }),
  );

  const stored = JSON.stringify(payloads);

  expect([firstCode, token, code, operatorCode]).toSatisfyAll(
    (secret: string) => secret !== '' && !stored.includes(secret),
  );
});

test('it keeps sessions, revocations and used codes across a restart and a rebuild of its rows', async () => {
  const ctx = await setupTest();
  const caller = await ctx.enrolFirst();
  const issued = await ctx.issueCode({ clientActionID: 'i-1' });

  const enrolInput = { clientActionID: 'a-2', code: issued.code, deviceName: 'Phone' };

  const phone = await ctx.enrol(enrolInput);

  await ctx.call('devices.revoke', { clientActionID: 'r-1', sessionID: phone.sessionID });

  const before = await ctx.call('devices.list', {});

  await ctx.restart();

  const afterRestart = await ctx.call('devices.list', {});

  await ctx.rebuild();

  const afterRebuild = await ctx.call('devices.list', {});
  const callerChecked = await ctx.readTokenSession(caller.token);
  const phoneChecked = await ctx.readTokenSession(phone.token);
  const reenrolled = await ctx.call('devices.enrol', { ...enrolInput, clientActionID: 'a-3' });

  expect(afterRestart).toStrictEqual(before);
  expect(afterRebuild).toStrictEqual(before);
  expect(callerChecked).toMatchObject({ kind: 'live' });
  expect(phoneChecked).toStrictEqual({ kind: 'refused' });
  expect(reenrolled).toStrictEqual({ kind: 'invalid-code' });
});

test('#readDeviceName gives the name of the device a session signed in on, and null for a session nixie does not know', async () => {
  const ctx = await setupTest();
  const enrolled = await ctx.enrolFirst('Hallway tablet');

  const names = [await ctx.readDeviceName(enrolled.sessionID), await ctx.readDeviceName('nobody')];

  expect(names).toStrictEqual(['Hallway tablet', null]);
});
