import type { InputOf, OutputOf } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import { SESSION_SUBJECT_TYPE } from '../constants.ts';
import { createDevices } from '../create-devices.ts';
import type { DeviceOperations, PasskeyPort } from '../types.ts';
import { createTestAuthenticator } from './create-test-authenticator.ts';
import type { TestAuthenticator } from './create-test-authenticator.ts';

type AuthenticatorFlags = NonNullable<Parameters<TestAuthenticator['register']>[1]>;

type AllowedBy = Parameters<PasskeyPort['begin']>[0]['by'];

const SIGN_IN_CODE = { kind: 'sign-in-code' } as const;
const OWNER = { id: 'owner', label: 'Owner' };

// A host with the devices service alone, served at one address, with helpers that throw unless the
// call ends as the happy path.
export async function startPasskeyHost(origin = 'https://nixie.example') {
  const create = (address: string) =>
    createDevices({
      sessionKinds: [
        { name: 'app', actor: OWNER, hasFeed: true },
        { name: 'screen', actor: { id: 'screen', label: 'Screen' } },
      ],
      origin: address,
      transport: 'http',
    });

  let device = create(origin);

  let testHost = await startTestHost({
    features: [],
    services: [device],
    actors: [OWNER, { id: 'screen', label: 'Screen' }],
    startMs: Date.parse('2026-12-16T09:00:00.000Z'),
  });

  const call = async <Name extends keyof DeviceOperations>(
    name: Name,
    input: InputOf<DeviceOperations[Name]>,
    sessionID?: string,
  ): Promise<OutputOf<DeviceOperations[Name]>> => {
    const cause = sessionID === undefined ? [] : [{ type: SESSION_SUBJECT_TYPE, id: sessionID }];

    const result = await testHost.capability(undefined, { cause }).act(name, input);

    invariant(result.kind === 'done', `${name} ended ${JSON.stringify(result)}`);

    return result.value;
  };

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
    call,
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
