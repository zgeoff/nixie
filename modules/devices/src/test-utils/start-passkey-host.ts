import { EVENTS_OWNER } from '@heynixie/events';
import type { WiredTx } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import type { InputOf, OutputOf } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import { SESSION_SUBJECT_TYPE } from '../constants.ts';
import { createDevices } from '../create-devices.ts';
import type {
  DeviceOperations,
  DevicesOptions,
  DevicesService,
  PasskeyAddition,
  PasskeyPort,
  PasskeyReads,
} from '../types.ts';
import { createTestAuthenticator } from './create-test-authenticator.ts';
import type { TestAuthenticator } from './create-test-authenticator.ts';

type AuthenticatorFlags = NonNullable<Parameters<TestAuthenticator['register']>[1]>;

type AllowedBy = Parameters<PasskeyPort['begin']>[0]['by'];

const SIGN_IN_CODE = { kind: 'sign-in-code' } as const;
const OWNER = { id: 'owner', label: 'Owner' };

// A host with the devices service alone, served at one address, with helpers that throw unless the
// call ends as the happy path.
export async function startPasskeyHost(
  origin = 'https://nixie.example',
  settings: Pick<DevicesOptions, 'passkeyWindowMinutes'> = {},
) {
  const lockedByHand: string[] = [];

  // What another service heard in the write of each passkey, with how the passkey stood in that write.
  const heard: unknown[] = [];

  // What each passkey is needed for, and the passkeys that somebody asked it of.
  const needs = new Map<string, readonly string[]>();

  const askedNeeds: string[] = [];
  const failing: { on: 'added' | 'ended' | null } = { on: null };

  const create = (address: string): DevicesService & PasskeyReads =>
    createDevices({
      ...settings,
      passkeyHooks: {
        onAdded: async (wired: WiredTx, added: PasskeyAddition) => {
          const isLive = await device.isPasskeyLive(wired, added.passkeyID);

          heard.push({ kind: 'added', ...added, isLive });

          invariant(failing.on !== 'added', 'the lock of the shed is stuck');
        },
        onEnd: async (wired: WiredTx, passkeyID: string) => {
          const isLive = await device.isPasskeyLive(wired, passkeyID);

          heard.push({ kind: 'ended', passkeyID, isLive });

          invariant(failing.on !== 'ended', 'the lock of the shed is stuck');
        },
        readNeeds: (_wired, passkeyID) => {
          askedNeeds.push(passkeyID);

          return Promise.resolve(needs.get(passkeyID) ?? []);
        },
      },
      onLockByHand: [
        (_wired: WiredTx, sessionID: string) => {
          lockedByHand.push(sessionID);

          return Promise.resolve();
        },
      ],
      sessionKinds: [
        { name: 'app', actor: OWNER, hasFeed: true },
        { name: 'screen', actor: { id: 'screen', label: 'Screen' } },
      ],
      origin: address,
      transport: 'http',
    });

  let device: DevicesService & PasskeyReads = create(origin);

  let testHost = await startTestHost({
    features: [],
    services: [device],
    actors: [OWNER, { id: 'screen', label: 'Screen' }],
    startMs: Date.parse('2026-12-16T09:00:00.000Z'),
  });

  const act = <Name extends keyof DeviceOperations>(
    name: Name,
    input: InputOf<DeviceOperations[Name]>,
    sessionID?: string,
  ) => {
    const cause = sessionID === undefined ? [] : [{ type: SESSION_SUBJECT_TYPE, id: sessionID }];

    return testHost.capability(undefined, { cause }).act(name, input);
  };

  const call = async <Name extends keyof DeviceOperations>(
    name: Name,
    input: InputOf<DeviceOperations[Name]>,
    sessionID?: string,
  ): Promise<OutputOf<DeviceOperations[Name]>> => {
    const result = await act(name, input, sessionID);

    invariant(result.kind === 'done', `${name} ended ${JSON.stringify(result)}`);

    return result.value;
  };

  // the token of each session
  const tokens = new Map<string, string>();

  const issueHostCode = async (sessionKind = 'app'): Promise<string> => {
    const issued = await call('devices.issue-operator-code', { sessionKind });

    return issued.code;
  };

  const enrol = async (deviceName: string, code: string): Promise<string> => {
    const enrolled = await call('devices.enrol', {
      clientActionID: `enrol-${deviceName}`,
      code,
      deviceName,
    });

    invariant(enrolled.kind === 'enrolled', `devices.enrol ended ${enrolled.kind}`);

    tokens.set(enrolled.sessionID, enrolled.token);

    return enrolled.sessionID;
  };

  const begin = (sessionID: string, by: AllowedBy = SIGN_IN_CODE, endsOthers = false) =>
    device.passkeys.begin({ sessionID, by, endsOthers });

  const beginNew = async (...asked: Parameters<typeof begin>) => {
    const begun = await begin(...asked);

    invariant(begun.kind === 'begun', `the passkey was refused: ${JSON.stringify(begun)}`);

    return begun.options;
  };

  const press = { count: 0 };

  const finish = (sessionID: string, response: unknown, label: string | null = null) => {
    press.count += 1;

    return device.passkeys.finish({
      sessionID,
      clientActionID: `add-${String(press.count)}`,
      response,
      label,
    });
  };

  const ask = async (
    sessionID: string,
    purpose: Parameters<typeof device.taps.ask>[0]['purpose'],
  ) => {
    const asked = await device.taps.ask({ sessionID, purpose });

    invariant(asked.kind === 'asked', 'a passkey can answer');

    return asked.options;
  };

  return {
    clock: testHost.clock,
    device: () => device,
    act,
    call,

    // Checks the session's token, as the web server does for each request.
    checkCall: (sessionID: string) =>
      device.sessions.check(tokens.get(sessionID) ?? '', { for: 'call' }),

    // The session of each lock that was pressed, as whatever a lock ends hears of it.
    lockedByHand,

    heard,
    needs,
    askedNeeds,

    // Makes whoever hears of a passkey throw in the write that adds or ends it.
    failHearing: (on: 'added' | 'ended') => {
      failing.on = on;
    },
    readIsPasskeyLive: (passkeyID: string) =>
      testHost.host.readPorts((wired) => device.isPasskeyLive(wired, passkeyID)),
    readHasPasskeyEnded: (passkeyID: string) =>
      testHost.host.readPorts((wired) => device.hasPasskeyEnded(wired, passkeyID)),

    // The answers of the ports that other packages ask in a transaction of their own.
    readPorts: (sessionID: string) =>
      testHost.host.readPorts(async (wired) => ({
        isLive: await device.isSessionLive(wired, sessionID),
        isOpen: await device.isSessionOpen(wired, sessionID),
        hasLock: await device.hasLock(wired, sessionID),
      })),

    // What the last passkey added names as copied, so a forget of it takes the label too.
    readLastAddedCopies: async () => {
      const opened = await testHost.readOpenedLog();

      const added = opened.findLast((event) => event.envelope.kind === 'devices.passkey-added');

      return added?.envelope.references
        .filter((reference) => reference.role === 'copies')
        .map((reference) => reference.target);
    },
    countEvents: async (kind: string): Promise<number> => {
      const rows = await testHost.store.withReadTransaction((tx) =>
        EVENTS_OWNER.toTables(tx)
          .selectFrom('events_log')
          .select('kind')
          .where('kind', '=', kind)
          .execute(),
      );

      return rows.length;
    },

    // Answers the lock of that number with the passkey, as the cover does.
    unlock: async (sessionID: string, authenticator: TestAuthenticator, lockNumber: number) => {
      const asked = await ask(sessionID, { kind: 'unlock', lockNumber });
      const evidence = await authenticator.assert(asked, { origin });

      return device.unlock({ sessionID, lockNumber, evidence });
    },
    stop: () => testHost.host.stop({ graceMs: 0 }),
    issueHostCode,
    enrol,
    signIn: async (deviceName: string, sessionKind = 'app') => {
      const code = await issueHostCode(sessionKind);

      return enrol(deviceName, code);
    },
    begin,
    beginNew,
    finish,
    ask,

    // Adds a passkey with the code that signed the session in.
    addPasskey: async (
      sessionID: string,
      by: AllowedBy = SIGN_IN_CODE,
      flags: AuthenticatorFlags = {},
    ) => {
      const authenticator = await createTestAuthenticator();
      const options = await beginNew(sessionID, by);
      const response = await authenticator.register(options, { origin, ...flags });
      const added = await finish(sessionID, response);

      invariant(added.kind === 'added', `the passkey was refused: ${JSON.stringify(added)}`);

      return { authenticator, passkeyID: added.passkeyID };
    },
    capability: () => testHost.capability(),
    restart: async (address = origin) => {
      device = create(address);

      testHost = await testHost.restart([], [device]);
    },
  };
}
