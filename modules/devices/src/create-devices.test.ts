import { expect, test } from 'bun:test';
import { EVENTS_OWNER } from '@heynixie/events';
import { seedDamagedPayload, seedStaleProjections } from '@heynixie/events/test-utils';
import type { InputOf, OutputOf, WiredTx } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { sql } from 'kysely';
import {
  CODE_LIFETIME_MS,
  REFUSED_INTERVAL_MS,
  SESSION_IDLE_MS,
  SESSION_SUBJECT_TYPE,
  USED_INTERVAL_MS,
} from './constants.ts';
import { createDevices } from './create-devices.ts';
import { digestFixedToken } from './secrets/digest-fixed-token.ts';
import type { CheckedSession, DeviceOperations, SessionEnd } from './types.ts';

async function setupTest() {
  const owner = { id: 'owner', label: 'Owner' };
  const ends: { sessionID: string; how: SessionEnd }[] = [];

  // What each end of a session also runs, in the same write.
  const hook = { run: (): Promise<void> => Promise.resolve() };

  const create = () =>
    createDevices({
      origin: 'https://nixie.example',
      transport: 'http',
      sessionKinds: [
        { name: 'app', actor: owner, hasFeed: true },
        { name: 'screen', actor: { id: 'screen', label: 'Screen' }, staysWhileOpen: true },
        { name: 'reader', actor: { id: 'reader', label: 'Reader' } },
      ],
      fixedTokens: [{ sessionKind: 'reader', digest: digestFixedToken('dashboard-token') }],
      onSessionEnd: [
        async (_wired: WiredTx, sessionID: string, how: SessionEnd) => {
          await hook.run();

          ends.push({ sessionID, how });
        },
      ],
    });

  let device = create();

  let testHost = await startTestHost({
    features: [],
    services: [device],
    actors: [
      owner,
      { id: 'system/sign-in', label: 'sign-in' },
      { id: 'screen', label: 'Screen' },
      { id: 'reader', label: 'Reader' },
    ],
    startMs: Date.parse('2026-12-16T09:00:00.000Z'),
  });

  const act = <Name extends keyof DeviceOperations>(
    name: Name,
    input: InputOf<DeviceOperations[Name]>,
    sessionID?: string,
  ) => {
    const options =
      sessionID === undefined ? {} : { cause: [{ type: SESSION_SUBJECT_TYPE, id: sessionID }] };

    return testHost.capability(undefined, options).act(name, input);
  };

  // Each helper throws unless the call ends as the happy path, so a test reads only what it checks.
  const call = async <Name extends keyof DeviceOperations>(
    name: Name,
    input: InputOf<DeviceOperations[Name]>,
    sessionID?: string,
  ): Promise<OutputOf<DeviceOperations[Name]>> => {
    const result = await act(name, input, sessionID);

    if (result.kind !== 'done') {
      throw new Error(`${name} ended ${JSON.stringify(result)}`);
    }

    return result.value;
  };

  const issueOperatorCode = async (
    input: InputOf<DeviceOperations['devices.issue-operator-code']> = {},
  ): Promise<string> => {
    const issued = await call('devices.issue-operator-code', input);

    return issued.code;
  };

  const enrol = async (input: InputOf<DeviceOperations['devices.enrol']>) => {
    const enrolled = await call('devices.enrol', input);

    if (enrolled.kind !== 'enrolled') {
      throw new Error(`devices.enrol ended ${JSON.stringify(enrolled)}`);
    }

    return enrolled;
  };

  const issueCode = async (
    sessionID: string,
    input: InputOf<DeviceOperations['devices.issue-code']>,
  ) => {
    const issued = await call('devices.issue-code', input, sessionID);

    if (issued.kind !== 'issued') {
      throw new Error(`devices.issue-code ended ${JSON.stringify(issued)}`);
    }

    return issued;
  };

  const readEventKinds = async (): Promise<string[]> => {
    const rows = await testHost.store.withReadTransaction((tx) =>
      EVENTS_OWNER.toTables(tx).selectFrom('events_log').select('kind').orderBy('seq').execute(),
    );

    return rows.map((row) => row.kind);
  };

  return {
    clock: testHost.clock,
    ends,
    hook,
    act,
    call,
    issueOperatorCode,
    enrol,
    issueCode,
    check: (token: string, use: 'call' | 'open' = 'call') =>
      device.sessions.check(token, { for: use }),
    checkCode: (code: string) => device.sessions.checkCode(code),
    recordRefusedToken: (sessionID: string | null) => device.recordRefusedToken(sessionID),
    waitForClose: (sessionID: string, signal = new AbortController().signal) =>
      device.waitForClose({ sessionID, until: 'ended', signal }),
    lapse: () => testHost.runWorker('devices.lapse'),
    signInCapability: () =>
      testHost.host.capability({ id: 'system/sign-in', label: 'sign-in' }, ['devices.enrol'], {
        transport: 'http',
      }),

    // Enrols a first device from the operator's code, as a fresh install does.
    enrolFirst: async (deviceName = 'Hallway tablet') =>
      enrol({ clientActionID: `enrol-${deviceName}`, code: await issueOperatorCode(), deviceName }),

    // Enrols a device from a code made on a signed-in one.
    enrolFrom: async (sessionID: string, deviceName: string) => {
      const issued = await issueCode(sessionID, { clientActionID: `issue-${deviceName}` });

      return enrol({ clientActionID: `enrol-${deviceName}`, code: issued.code, deviceName });
    },
    readEventKinds,
    countEvents: async (kind: string): Promise<number> => {
      const kinds = await readEventKinds();

      return kinds.filter((candidate) => candidate === kind).length;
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

    // Appends a code and a session as a store from before session kinds holds them.
    writeOldSession: (sessionID: string, deviceName: string) =>
      testHost.write(device.owner, async (tx) => {
        await tx.append({
          kind: 'devices.code-issued',
          subject: { type: 'devices.code', id: `code-of-${sessionID}` },
          payload: {
            codeDigest: `digest-of-${sessionID}`,
            expiresAtMs: tx.nowMs + CODE_LIFETIME_MS,
            issuedBy: null,
            actionDigest: null,
          },
        });

        await tx.append({
          kind: 'devices.enrolled',
          subject: { type: 'devices.session', id: sessionID },
          payload: {
            codeID: `code-of-${sessionID}`,
            deviceName,
            tokenDigest: tx.fingerprint(`token:token-of-${sessionID}`),
            actionDigest: `action-of-${sessionID}`,
            inputDigest: 'input',
          },
        });
      }),
    failSessionReads: () =>
      testHost.store.withWriteTransaction(async (tx) => {
        await sql`drop table devices_sessions`.execute(EVENTS_OWNER.toTables(tx));
      }),
    failSessionUpdates: () =>
      testHost.store.withWriteTransaction(async (tx) => {
        await sql`create trigger damage before update on devices_sessions begin select raise(abort, 'devices_sessions is damaged'); end`.execute(
          EVENTS_OWNER.toTables(tx),
        );
      }),

    // Lists the sessions, with how many reads the store ran for the call.
    listCounted: async () => {
      const statements = testHost.store.recordStatements();

      const sessions = await call('devices.list', {});

      const reads = statements.filter((statement) => statement.sql.startsWith('select'));

      return { sessions, reads: reads.length };
    },
    readDeviceName: (sessionID: string) =>
      testHost.host.writePorts((wired) => device.readDeviceName(wired, sessionID)),
    readIsSessionLive: (sessionID: string) =>
      testHost.host.readPorts((wired) => device.isSessionLive(wired, sessionID)),
    stop: () => testHost.host.stop({ graceMs: 0 }),
    restart: async () => {
      device = create();

      testHost = await testHost.restart([], [device]);
    },

    // Marks every projection stale, then restarts, so start rebuilds each one from the log.
    rebuild: async () => {
      await seedStaleProjections(testHost.store);

      device = create();

      testHost = await testHost.restart([], [device]);
    },
  };
}

test('it starts a session from an operator code, and the token checks as that session', async () => {
  const ctx = await setupTest();
  const enrolled = await ctx.enrolFirst();
  const checked = await ctx.check(enrolled.token);

  expect(checked).toStrictEqual({
    kind: 'live',
    sessionID: enrolled.sessionID,
    sessionKind: 'app',
  });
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

  const checked = await ctx.check(token);
  const listed = await signIn.actByName('devices.list', {});

  expect({ checked, listed }).toStrictEqual({
    checked: { kind: 'live', sessionID, sessionKind: 'app' },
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

  expect(enrolled).toStrictEqual({
    kind: 'enrolled',
    sessionID: expect.any(String),
    token: expect.any(String),
  });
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

test('#checkCode finds a code open until it lapses, also once it was used, and no other', async () => {
  const ctx = await setupTest();
  const code = await ctx.issueOperatorCode();
  const open = await ctx.checkCode(code);

  await ctx.enrol({ clientActionID: 'enrol-phone', code, deviceName: 'Phone' });

  const used = await ctx.checkCode(code.toLowerCase());
  const unknown = await ctx.checkCode('WXYZ-2345');

  ctx.clock.advance(CODE_LIFETIME_MS);

  const lapsed = await ctx.checkCode(code);

  await ctx.stop();

  const stopped = await ctx.checkCode(code);

  expect({ open, used, unknown, lapsed, stopped }).toStrictEqual({
    open: 'open',
    used: 'open',
    unknown: 'closed',
    lapsed: 'closed',
    stopped: 'stopped',
  });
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
  const firstToken = await ctx.check(enrolled.token);
  const retriedToken = await ctx.check(retried.token);
  const listed = await ctx.call('devices.list', {});

  expect(retried.sessionID).toBe(enrolled.sessionID);
  expect(retried.token).not.toBe(enrolled.token);
  expect(firstToken).toStrictEqual({ kind: 'refused', sessionID: null });

  expect(retriedToken).toStrictEqual({
    kind: 'live',
    sessionID: enrolled.sessionID,
    sessionKind: 'app',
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

test('#readDeviceName gives the name of the device a session signed in on, and null for a session nixie does not know', async () => {
  const ctx = await setupTest();
  const enrolled = await ctx.enrolFirst('Hallway tablet');

  const names = [await ctx.readDeviceName(enrolled.sessionID), await ctx.readDeviceName('nobody')];

  expect(names).toStrictEqual(['Hallway tablet', null]);
});

test('it issues a code on a signed-in device that enrols one more', async () => {
  const ctx = await setupTest();
  const tablet = await ctx.enrolFirst();
  const issued = await ctx.issueCode(tablet.sessionID, { clientActionID: 'i-1' });

  ctx.clock.advance(1);

  const phone = await ctx.enrol({ clientActionID: 'a-2', code: issued.code, deviceName: 'Phone' });
  const listed = await ctx.call('devices.list', {}, phone.sessionID);

  expect(listed).toStrictEqual([
    {
      sessionID: tablet.sessionID,
      sessionKind: 'app',
      deviceName: 'Hallway tablet',
      createdAtMs: ctx.clock.now() - 1,
      lastUsedAtMs: ctx.clock.now() - 1,
      isThisOne: false,
      issuedOn: null,
    },
    {
      sessionID: phone.sessionID,
      sessionKind: 'app',
      deviceName: 'Phone',
      createdAtMs: ctx.clock.now(),
      lastUsedAtMs: ctx.clock.now(),
      isThisOne: true,
      issuedOn: tablet.sessionID,
    },
  ]);
});

test('it answers a retried code request with a new code that replaces the first and keeps its expiry', async () => {
  const ctx = await setupTest();
  const tablet = await ctx.enrolFirst();
  const issued = await ctx.issueCode(tablet.sessionID, { clientActionID: 'i-1' });

  ctx.clock.advance(60_000);

  const retried = await ctx.issueCode(tablet.sessionID, { clientActionID: 'i-1' });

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
  const tablet = await ctx.enrolFirst();
  const issued = await ctx.issueCode(tablet.sessionID, { clientActionID: 'i-1' });

  await ctx.enrol({ clientActionID: 'a-2', code: issued.code, deviceName: 'Phone' });

  const retried = await ctx.call('devices.issue-code', { clientActionID: 'i-1' }, tablet.sessionID);

  expect(retried).toStrictEqual({ kind: 'reused' });
});

test('it refuses a retried code request that names another kind of session', async () => {
  const ctx = await setupTest();
  const tablet = await ctx.enrolFirst();

  await ctx.issueCode(tablet.sessionID, { clientActionID: 'i-1' });

  const retried = await ctx.call(
    'devices.issue-code',
    { clientActionID: 'i-1', sessionKind: 'screen' },
    tablet.sessionID,
  );

  expect(retried).toStrictEqual({ kind: 'reused' });
});

test('it gives two devices that send the same client action ID a code each', async () => {
  const ctx = await setupTest();
  const tablet = await ctx.enrolFirst('Hallway tablet');
  const desk = await ctx.enrolFirst('Desk');
  const forTablet = await ctx.issueCode(tablet.sessionID, { clientActionID: 'i-1' });
  const forDesk = await ctx.issueCode(desk.sessionID, { clientActionID: 'i-1' });

  await ctx.enrol({ clientActionID: 'a-1', code: forTablet.code, deviceName: 'Phone' });
  await ctx.enrol({ clientActionID: 'a-2', code: forDesk.code, deviceName: 'Laptop' });

  const listed = await ctx.call('devices.list', {});

  expect(listed.map((session) => [session.deviceName, session.issuedOn])).toIncludeSameMembers([
    ['Hallway tablet', null],
    ['Desk', null],
    ['Phone', tablet.sessionID],
    ['Laptop', desk.sessionID],
  ]);
});

test('it starts a session of the kind that its code names', async () => {
  const ctx = await setupTest();
  const code = await ctx.issueOperatorCode({ sessionKind: 'screen' });
  const screen = await ctx.enrol({ clientActionID: 'a-1', code, deviceName: 'Kitchen screen' });
  const checked = await ctx.check(screen.token);

  expect(checked).toStrictEqual({
    kind: 'live',
    sessionID: screen.sessionID,
    sessionKind: 'screen',
  });
});

test('it issues no code for the kind of a fixed token', async () => {
  const ctx = await setupTest();

  const issued = await ctx.capability().actByName('devices.issue-operator-code', {
    sessionKind: 'reader',
  });

  expect(issued).toMatchObject({
    kind: 'invalid',
    issues: [{ path: ['sessionKind'], message: 'set sessionKind to one of app, screen' }],
  });
});

test('it refuses a code to a session that is not of the first kind', async () => {
  const ctx = await setupTest();
  const code = await ctx.issueOperatorCode({ sessionKind: 'screen' });
  const screen = await ctx.enrol({ clientActionID: 'a-1', code, deviceName: 'Kitchen screen' });
  const issued = await ctx.act('devices.issue-code', { clientActionID: 'i-1' }, screen.sessionID);

  expect(issued).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: { kind: 'wrong-session' },
    sentence: 'Only a signed-in app can make a code for one more device.',
  });
});

test('it refuses a code to an action that no session asked for', async () => {
  const ctx = await setupTest();
  const issued = await ctx.act('devices.issue-code', { clientActionID: 'i-1' });

  expect(issued).toMatchObject({ kind: 'refused', refusal: { kind: 'wrong-session' } });
});

test('it revokes a session, names it, and refuses its token under its ID', async () => {
  const ctx = await setupTest();
  const tablet = await ctx.enrolFirst();
  const revoked = await ctx.call('devices.revoke', { sessionID: tablet.sessionID });
  const checked = await ctx.check(tablet.token);
  const listed = await ctx.call('devices.list', {});

  expect({ revoked, checked, listed, ends: ctx.ends }).toStrictEqual({
    revoked: { ended: ['Hallway tablet'] },
    checked: { kind: 'refused', sessionID: tablet.sessionID },
    listed: [],
    ends: [{ sessionID: tablet.sessionID, how: 'signed-out' }],
  });
});

test('it ends every session made from the codes of a revoked one, and from theirs, and leaves the rest', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.enrolFirst('Laptop');

  ctx.clock.advance(1);

  const phone = await ctx.enrolFrom(laptop.sessionID, 'Phone');

  ctx.clock.advance(1);

  await ctx.enrolFrom(phone.sessionID, 'Porch');

  ctx.clock.advance(1);

  await ctx.enrolFirst('Desk');

  const revoked = await ctx.call('devices.revoke', { sessionID: laptop.sessionID });
  const listed = await ctx.call('devices.list', {});

  expect({ revoked, left: listed.map((session) => session.deviceName) }).toStrictEqual({
    revoked: { ended: ['Laptop', 'Phone', 'Porch'] },
    left: ['Desk'],
  });
});

test('it leaves the maker of a revoked session signed in', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.enrolFirst('Laptop');
  const phone = await ctx.enrolFrom(laptop.sessionID, 'Phone');
  const revoked = await ctx.call('devices.revoke', { sessionID: phone.sessionID });
  const checked = await ctx.check(laptop.token);

  expect({ revoked, checked: checked.kind }).toStrictEqual({
    revoked: { ended: ['Phone'] },
    checked: 'live',
  });
});

test('it ends nothing more when it revokes a session twice', async () => {
  const ctx = await setupTest();
  const tablet = await ctx.enrolFirst();

  await ctx.call('devices.revoke', { sessionID: tablet.sessionID });

  const again = await ctx.call('devices.revoke', { sessionID: tablet.sessionID });
  const revocations = await ctx.countEvents('devices.revoked');

  expect({ again, revocations, ends: ctx.ends.length }).toStrictEqual({
    again: { ended: [] },
    revocations: 1,
    ends: 1,
  });
});

test('it refuses to revoke a session ID nixie never issued', async () => {
  const ctx = await setupTest();
  const revoked = await ctx.act('devices.revoke', { sessionID: 'never-issued' });

  expect(revoked).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: { kind: 'not-found' },
    sentence: 'No signed-in device has that session ID.',
  });
});

test('it ends a code made on a device in the write that signs the device out', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.enrolFirst('Laptop');
  const issued = await ctx.issueCode(laptop.sessionID, { clientActionID: 'i-1' });

  await ctx.call('devices.sign-out', {}, laptop.sessionID);

  const enrolled = await ctx.call('devices.enrol', {
    clientActionID: 'a-1',
    code: issued.code,
    deviceName: 'Phone',
  });

  expect(enrolled).toStrictEqual({ kind: 'invalid-code' });
});

test('it keeps a session when what its end also runs fails', async () => {
  const ctx = await setupTest();
  const tablet = await ctx.enrolFirst();

  ctx.hook.run = () => Promise.reject(new Error('the screen could not be cleared'));

  const revoked = await ctx.act('devices.revoke', { sessionID: tablet.sessionID });
  const checked = await ctx.check(tablet.token);

  expect({ revoked: revoked.kind, checked: checked.kind }).toStrictEqual({
    revoked: 'failed',
    checked: 'live',
  });
});

test('it signs out the session that asks, with those made from its codes', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.enrolFirst('Laptop');

  ctx.clock.advance(1);

  const phone = await ctx.enrolFrom(laptop.sessionID, 'Phone');
  const signedOut = await ctx.call('devices.sign-out', {}, laptop.sessionID);
  const checked = await Promise.all([ctx.check(laptop.token), ctx.check(phone.token)]);

  expect({ signedOut, checked }).toStrictEqual({
    signedOut: { ended: ['Laptop', 'Phone'] },
    checked: [
      { kind: 'refused', sessionID: laptop.sessionID },
      { kind: 'refused', sessionID: phone.sessionID },
    ],
  });
});

test('it refuses to sign out an action that no session asked for', async () => {
  const ctx = await setupTest();
  const signedOut = await ctx.act('devices.sign-out', {});

  expect(signedOut).toMatchObject({ kind: 'refused', refusal: { kind: 'not-found' } });
});

test('it ends every session and every code, used or not, when it signs all out, and a second time ends none', async () => {
  const ctx = await setupTest();
  const spentCode = await ctx.issueOperatorCode();

  const enrolInput = { clientActionID: 'a-1', code: spentCode, deviceName: 'Laptop' };

  const laptop = await ctx.enrol(enrolInput);

  await ctx.enrolFrom(laptop.sessionID, 'Phone');

  const openCode = await ctx.issueOperatorCode();
  const first = await ctx.call('devices.sign-out-all', {});
  const eventsAfterFirst = await ctx.readEventKinds();
  const second = await ctx.call('devices.sign-out-all', {});
  const eventsAfterSecond = await ctx.readEventKinds();
  const retried = await ctx.call('devices.enrol', enrolInput);

  const opened = await ctx.call('devices.enrol', {
    clientActionID: 'a-2',
    code: openCode,
    deviceName: 'Desk',
  });

  const listed = await ctx.call('devices.list', {});

  expect({
    first,
    second,
    retried,
    opened,
    listed,
    hows: ctx.ends.map((end) => end.how),
    codeEnds: eventsAfterFirst.filter((kind) => kind === 'devices.code-ended').length,
    moreDeviceEvents:
      eventsAfterSecond.filter((kind) => kind.startsWith('devices.')).length -
      eventsAfterFirst.filter((kind) => kind.startsWith('devices.')).length,
  }).toStrictEqual({
    first: { ended: 2 },
    second: { ended: 0 },
    retried: { kind: 'invalid-code' },
    opened: { kind: 'invalid-code' },
    listed: [],
    hows: ['restored', 'restored'],
    codeEnds: 3,
    moreDeviceEvents: 0,
  });
});

test('it renames a device, and readers get the new name', async () => {
  const ctx = await setupTest();
  const tablet = await ctx.enrolFirst('Hallway tablet');

  const renamed = await ctx.call('devices.rename', {
    sessionID: tablet.sessionID,
    deviceName: 'Garden tablet',
  });

  const name = await ctx.readDeviceName(tablet.sessionID);
  const revoked = await ctx.call('devices.revoke', { sessionID: tablet.sessionID });

  expect({ renamed, name, revoked }).toStrictEqual({
    renamed: null,
    name: 'Garden tablet',
    revoked: { ended: ['Garden tablet'] },
  });
});

test('it refuses to rename a session that has ended', async () => {
  const ctx = await setupTest();
  const tablet = await ctx.enrolFirst();

  await ctx.call('devices.revoke', { sessionID: tablet.sessionID });

  const renamed = await ctx.act('devices.rename', {
    sessionID: tablet.sessionID,
    deviceName: 'Garden tablet',
  });

  expect(renamed).toMatchObject({ kind: 'refused', refusal: { kind: 'not-found' } });
});

test('it records a call as use at most once an hour', async () => {
  const ctx = await setupTest();

  const enrolledAtMs = ctx.clock.now();

  const tablet = await ctx.enrolFirst();

  ctx.clock.advance(USED_INTERVAL_MS - 1);

  await ctx.check(tablet.token);

  ctx.clock.advance(1);

  await ctx.check(tablet.token);
  await ctx.check(tablet.token);

  const listed = await ctx.call('devices.list', {});
  const uses = await ctx.countEvents('devices.used');

  expect({ uses, lastUsedAtMs: listed[0]?.lastUsedAtMs }).toStrictEqual({
    uses: 1,
    lastUsedAtMs: enrolledAtMs + USED_INTERVAL_MS,
  });
});

test('it leaves the last use of a session alone while only its feed is open', async () => {
  const ctx = await setupTest();
  const tablet = await ctx.enrolFirst();

  ctx.clock.advance(USED_INTERVAL_MS);

  const checked = await ctx.check(tablet.token, 'open');
  const uses = await ctx.countEvents('devices.used');

  expect({ checked: checked.kind, uses }).toStrictEqual({ checked: 'live', uses: 0 });
});

test('it counts an open connection as use for a kind that stays signed in while open', async () => {
  const ctx = await setupTest();
  const code = await ctx.issueOperatorCode({ sessionKind: 'screen' });
  const screen = await ctx.enrol({ clientActionID: 'a-1', code, deviceName: 'Kitchen screen' });

  ctx.clock.advance(USED_INTERVAL_MS);

  await ctx.check(screen.token, 'open');

  const uses = await ctx.countEvents('devices.used');

  expect(uses).toBe(1);
});

test('it refuses a session unused for more than 30 days', async () => {
  const ctx = await setupTest();
  const tablet = await ctx.enrolFirst();

  ctx.clock.advance(SESSION_IDLE_MS + 1);

  const checked = await ctx.check(tablet.token);
  const listed = await ctx.call('devices.list', {});

  expect({ checked, listed }).toStrictEqual({
    checked: { kind: 'refused', sessionID: tablet.sessionID },
    listed: [],
  });
});

test('it accepts a session unused for 30 days exactly', async () => {
  const ctx = await setupTest();
  const tablet = await ctx.enrolFirst();

  ctx.clock.advance(SESSION_IDLE_MS);

  const checked = await ctx.check(tablet.token);

  expect(checked.kind).toBe('live');
});

test('it ends each lapsed session once, and no session made from its codes', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.enrolFirst('Laptop');
  const phone = await ctx.enrolFrom(laptop.sessionID, 'Phone');

  ctx.clock.advance(SESSION_IDLE_MS);

  await ctx.check(phone.token);

  ctx.clock.advance(1);

  await ctx.lapse();
  await ctx.lapse();

  const checked = await ctx.check(phone.token);

  expect({ ends: ctx.ends, checked: checked.kind }).toStrictEqual({
    ends: [{ sessionID: laptop.sessionID, how: 'lapsed' }],
    checked: 'live',
  });
});

test('it takes a fixed token as its kind with no session, and records nothing for it', async () => {
  const ctx = await setupTest();
  const before = await ctx.readEventKinds();
  const checked = await ctx.check('dashboard-token');
  const after = await ctx.readEventKinds();

  expect({ checked, after }).toStrictEqual({
    checked: { kind: 'live', sessionID: null, sessionKind: 'reader' },
    after: before,
  });
});

test.each([
  ['nixie never issued', 'unknown-token'],
  ['of spaces', '   '],
  ['longer than any session token', 't'.repeat(201)],
])('it refuses a token %s, under no session', async (_what, token) => {
  const ctx = await setupTest();
  const checked = await ctx.check(token);

  expect(checked).toStrictEqual({ kind: 'refused', sessionID: null });
});

test('it writes one refusal an hour for every token nixie never issued', async () => {
  const ctx = await setupTest();

  await ctx.recordRefusedToken(null);
  await ctx.recordRefusedToken(null);

  ctx.clock.advance(REFUSED_INTERVAL_MS - 1);

  await ctx.recordRefusedToken(null);

  const early = await ctx.countEvents('devices.token-refused');

  ctx.clock.advance(1);

  await ctx.recordRefusedToken(null);

  const later = await ctx.countEvents('devices.token-refused');

  expect({ early, later }).toStrictEqual({ early: 1, later: 2 });
});

test('it writes one refusal when the same token is refused twice at once', async () => {
  const ctx = await setupTest();

  await Promise.all([ctx.recordRefusedToken(null), ctx.recordRefusedToken(null)]);

  const refusals = await ctx.countEvents('devices.token-refused');

  expect(refusals).toBe(1);
});

test('it writes the refusal of each ended session apart', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.enrolFirst('Laptop');
  const desk = await ctx.enrolFirst('Desk');

  await ctx.call('devices.sign-out-all', {});
  await ctx.recordRefusedToken(laptop.sessionID);
  await ctx.recordRefusedToken(desk.sessionID);
  await ctx.recordRefusedToken(laptop.sessionID);

  const refusals = await ctx.countEvents('devices.token-refused');

  expect(refusals).toBe(2);
});

test('it answers stopped to a check once nixie stopped, and throws for any other call', async () => {
  const ctx = await setupTest();
  const tablet = await ctx.enrolFirst();

  await ctx.stop();

  const checked = await ctx.check(tablet.token);

  expect(checked).toStrictEqual({ kind: 'stopped' });

  await expect(ctx.recordRefusedToken(null)).rejects.toThrow('the devices service is not running');
});

test('it answers stopped to a check before the start', async () => {
  const device = createDevices({
    sessionKinds: [{ name: 'app', actor: { id: 'owner', label: 'Owner' } }],
    origin: 'https://nixie.example',
    transport: 'http',
  });

  const checked = await device.sessions.check('any-token', { for: 'call' });

  expect(checked).toStrictEqual({ kind: 'stopped' });
});

test('it never refuses a live token whose check meets a stop', async () => {
  const ctx = await setupTest();
  const tablet = await ctx.enrolFirst();

  const checking = ctx.check(tablet.token);

  await ctx.stop();

  const checked = await checking;

  expect(checked.kind).toBeOneOf<CheckedSession['kind']>(['live', 'stopped']);
});

test('it fails a check whose session could not be read, with the step and the error', async () => {
  const ctx = await setupTest();
  const tablet = await ctx.enrolFirst();

  await ctx.failSessionReads();

  const checked = await ctx.check(tablet.token);

  expect(checked).toStrictEqual({
    kind: 'failed',
    step: 'read-session',
    error: expect.any(Error),
  });
});

test('it fails a check whose use could not be recorded', async () => {
  const ctx = await setupTest();
  const tablet = await ctx.enrolFirst();

  await ctx.failSessionUpdates();

  ctx.clock.advance(USED_INTERVAL_MS);

  const checked = await ctx.check(tablet.token);

  expect(checked).toStrictEqual({
    kind: 'failed',
    step: 'record-use',
    error: expect.any(Error),
  });
});

test('it answers a wait for the end of a session once the session is signed out', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.enrolFirst('Laptop');
  const phone = await ctx.enrolFrom(laptop.sessionID, 'Phone');

  const waiting = ctx.waitForClose(phone.sessionID);

  await ctx.check(phone.token);

  const before = Bun.peek.status(waiting);

  await ctx.call('devices.revoke', { sessionID: laptop.sessionID });

  const how = await waiting;

  expect({ before, how }).toStrictEqual({ before: 'pending', how: 'ended' });
});

test('it answers a wait at once for a session that has already ended', async () => {
  const ctx = await setupTest();
  const tablet = await ctx.enrolFirst();

  await ctx.call('devices.revoke', { sessionID: tablet.sessionID });

  const how = await ctx.waitForClose(tablet.sessionID);

  expect(how).toBe('ended');
});

test('it rejects a wait when its signal aborts', async () => {
  const ctx = await setupTest();
  const tablet = await ctx.enrolFirst();

  const aborter = new AbortController();

  const waiting = ctx.waitForClose(tablet.sessionID, aborter.signal);

  aborter.abort(new Error('the page closed'));

  await expect(waiting).rejects.toThrow('the page closed');
});

test('it rejects a wait when nixie stops, so nobody is signed out', async () => {
  const ctx = await setupTest();
  const tablet = await ctx.enrolFirst();

  const waiting = ctx.waitForClose(tablet.sessionID);

  // The check reads after the wait's own read, so the wait is open once it answers.
  await ctx.check(tablet.token);
  await ctx.stop();

  await expect(waiting).rejects.toThrow('nixie stopped while a session was open');
});

test('#isSessionLive tells a live session from an ended and an unknown one', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.enrolFirst('Laptop');
  const desk = await ctx.enrolFirst('Desk');

  await ctx.call('devices.revoke', { sessionID: desk.sessionID });

  const live = [
    await ctx.readIsSessionLive(laptop.sessionID),
    await ctx.readIsSessionLive(desk.sessionID),
    await ctx.readIsSessionLive('nobody'),
  ];

  expect(live).toStrictEqual([true, false, false]);
});

test('it refuses to forget a session, and names devices as what ends it', async () => {
  const ctx = await setupTest();
  const tablet = await ctx.enrolFirst();

  const subject = { type: SESSION_SUBJECT_TYPE, id: tablet.sessionID };

  const forgotten = await ctx.capability().act('kernel.forget', { subject });

  expect(forgotten).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: { code: 'never-forgotten', subject, endedBy: 'devices' },
    sentence: `nixie can't forget devices.session ${tablet.sessionID}, because it must be ended. The devices feature ends it.`,
  });
});

test('it reads a session from before nixie had kinds as a live one of the first kind', async () => {
  const ctx = await setupTest();

  await ctx.writeOldSession('ses-old', 'Attic laptop');
  await ctx.rebuild();

  const checked = await ctx.check('token-of-ses-old');
  const listed = await ctx.call('devices.list', {});

  expect({ checked, listed }).toStrictEqual({
    checked: { kind: 'live', sessionID: 'ses-old', sessionKind: 'app' },
    listed: [
      {
        sessionID: 'ses-old',
        sessionKind: 'app',
        deviceName: 'Attic laptop',
        createdAtMs: ctx.clock.now(),
        lastUsedAtMs: ctx.clock.now(),
        isThisOne: false,
        issuedOn: null,
      },
    ],
  });
});

test('it keeps no session token or enrolment code in any action record', async () => {
  const ctx = await setupTest();
  const tablet = await ctx.enrolFirst();
  const operatorIssued = await ctx.act('devices.issue-operator-code', {});

  const operatorCode = operatorIssued.kind === 'done' ? operatorIssued.value.code : '';

  const enrolled = await ctx.act('devices.enrol', {
    clientActionID: 'a-1',
    code: operatorCode,
    deviceName: 'Desk',
  });

  const token =
    enrolled.kind === 'done' && enrolled.value.kind === 'enrolled' ? enrolled.value.token : '';

  const issued = await ctx.act('devices.issue-code', { clientActionID: 'i-1' }, tablet.sessionID);

  const code = issued.kind === 'done' && issued.value.kind === 'issued' ? issued.value.code : '';

  const payloads = await Promise.all(
    [operatorIssued, enrolled, issued].map((action) => {
      const actionID = action.kind === 'done' ? action.actionID : '';

      return ctx.readActionPayloads(actionID);
    }),
  );

  const stored = JSON.stringify(payloads);

  expect([token, code, operatorCode]).toSatisfyAll(
    (secret: string) => secret !== '' && !stored.includes(secret),
  );
});

test('it keeps names, ends, used codes and refusals across a restart and a rebuild of its rows', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.enrolFirst('Laptop');
  const issued = await ctx.issueCode(laptop.sessionID, { clientActionID: 'i-1' });

  const enrolInput = { clientActionID: 'a-2', code: issued.code, deviceName: 'Phone' };

  const phone = await ctx.enrol(enrolInput);

  await ctx.call('devices.rename', { sessionID: laptop.sessionID, deviceName: 'Desk' });
  await ctx.call('devices.revoke', { sessionID: phone.sessionID });
  await ctx.recordRefusedToken(phone.sessionID);

  const before = await ctx.call('devices.list', {});

  await ctx.restart();

  const afterRestart = await ctx.call('devices.list', {});

  await ctx.rebuild();
  await ctx.recordRefusedToken(phone.sessionID);

  const afterRebuild = await ctx.call('devices.list', {});
  const refusals = await ctx.countEvents('devices.token-refused');
  const laptopChecked = await ctx.check(laptop.token);
  const phoneChecked = await ctx.check(phone.token);
  const reenrolled = await ctx.call('devices.enrol', { ...enrolInput, clientActionID: 'a-3' });

  expect({
    names: before.map((session) => session.deviceName),
    afterRestart,
    afterRebuild,
    refusals,
    laptopChecked: laptopChecked.kind,
    phoneChecked,
    reenrolled,
  }).toStrictEqual({
    names: ['Desk'],
    afterRestart: before,
    afterRebuild: before,
    refusals: 1,
    laptopChecked: 'live',
    phoneChecked: { kind: 'refused', sessionID: phone.sessionID },
    reenrolled: { kind: 'invalid-code' },
  });
});
