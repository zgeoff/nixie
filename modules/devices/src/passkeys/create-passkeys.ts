import type { ReadTx, ServiceContext, WriteTx } from '@heynixie/kernel';
import { PASSKEY_SUBJECT_TYPE, SESSION_SUBJECT_TYPE } from '../constants.ts';
import type { InputTimes } from '../lock/create-input-times.ts';
import { digestAction } from '../secrets/digest-action.ts';
import { digestCode } from '../secrets/digest-code.ts';
import { readDeviceName } from '../state/read-device-name.ts';
import { readPasskeyLabels } from '../state/read-passkey-labels.ts';
import { readPasskey } from '../state/read-passkey.ts';
import type {
  AddedPasskey,
  DeviceKit,
  DeviceScope,
  PasskeyAddition,
  PasskeyPort,
  SetUp,
  SetUpAllowance,
  TapPort,
} from '../types.ts';
import { createPendingChallenges } from '../webauthn/create-pending-challenges.ts';
import { issuePasskeyOptions } from '../webauthn/issue-passkey-options.ts';
import { parseChallenge } from '../webauthn/parse-challenge.ts';
import type { PasskeyAddress } from '../webauthn/parse-passkey-address.ts';
import { registrationSchema } from '../webauthn/registration-schema.ts';
import { verifyRegistration } from '../webauthn/verify-registration.ts';
import type { NewCredential } from '../webauthn/verify-registration.ts';
import { readPasskeyRoom } from './read-passkey-room.ts';
import { readSetUpCheck } from './read-set-up-check.ts';
import { writePasskeyEnds } from './write-passkey-ends.ts';
import type { PasskeyEndParts } from './write-passkey-ends.ts';

export interface PasskeysOptions {
  readonly kit: DeviceKit;
  readonly address: PasskeyAddress | null;
  readonly firstKind: string;
  readonly taps: TapPort;
  readonly inputs: InputTimes;

  // Throws while the service is not running.
  readonly readContext: () => ServiceContext;

  readonly endParts: PasskeyEndParts;
}

interface Passkeys {
  readonly port: PasskeyPort;
  readonly endSession: (sessionID: string) => void;
  readonly stop: () => void;
}

// Adds a passkey in two steps: the options that a browser makes one from, and the check of what it
// made. A code is spent only when the passkey is stored.
export function createPasskeys(options: PasskeysOptions): Passkeys {
  const kit = options.kit;
  const readContext = options.readContext;
  const pending = createPendingChallenges<SetUp>(() => readContext().clock.now());
  const inputs = options.inputs;
  const readCheck = kit.readPort((tx, setUp: SetUp) => readSetUpCheck(tx, inputs, setUp));

  const readRoom = kit.readPort((tx, asking: Parameters<typeof readPasskeyRoom>[2]) =>
    readPasskeyRoom(tx, inputs, asking),
  );

  const readDigest = kit.readPort((tx, code: string) => Promise.resolve(digestCode(tx, code)));

  // The handle says nothing about you.
  const readUserHandle = kit.readPort((tx) =>
    Promise.resolve(Uint8Array.fromHex(tx.fingerprint('passkey-user'))),
  );

  const readEarlier = kit.readPort(readAddedPasskey);
  const writePasskey = kit.port(writeNewPasskey);

  const readAllowance = async (
    request: Parameters<PasskeyPort['begin']>[0],
  ): Promise<
    SetUpAllowance | { readonly kind: 'refused'; readonly why: 'lapsed' | 'no-proof' }
  > => {
    if (request.by.kind === 'sign-in-code') {
      return { kind: 'sign-in-code' };
    }

    if (request.by.kind === 'host-code') {
      const typed = request.by.code;

      const codeDigest = await readContext().read((tx) => readDigest(tx.wired, typed));

      return { kind: 'host-code', codeDigest };
    }

    const tap = await options.taps.verify({
      sessionID: request.sessionID,
      purpose: { kind: 'add-passkey' },
      evidence: request.by.evidence,
    });

    if (tap.kind === 'refused') {
      return { kind: 'refused', why: tap.why === 'lapsed' ? 'lapsed' : 'no-proof' };
    }

    return { kind: 'passkey', passkeyID: tap.passkeyID };
  };

  return {
    port: {
      begin: async (request) => {
        const address = options.address;

        if (address === null) {
          return { kind: 'refused', why: 'bad-address' };
        }

        const asking = {
          sessionID: request.sessionID,
          origin: address.origin,
          firstKind: options.firstKind,
          endsOthers: request.endsOthers,
        };

        const room = await readContext().read((tx) => readRoom(tx.wired, asking));

        if (room.kind === 'refused') {
          return room;
        }

        // Only a code from the host ends the other passkeys.
        if (request.endsOthers && request.by.kind === 'tap') {
          return { kind: 'refused', why: 'bad-code' };
        }

        const allowance = await readAllowance(request);

        if (allowance.kind === 'refused') {
          return allowance;
        }

        const setUp: SetUp = { ...asking, by: allowance, lockNumber: room.lockNumber };

        const read = await readContext().read(async (tx) => ({
          check: await readCheck(tx.wired, setUp),
          userID: await readUserHandle(tx.wired),
        }));

        if (read.check.kind === 'refused') {
          return read.check;
        }

        const excluded = setUp.endsOthers ? [] : read.check.live;

        const asked = await issuePasskeyOptions({
          rpID: address.rpID,
          userID: read.userID,
          excludedIDs: excluded.map((passkey) => passkey.credential_id),
          ...(request.salt === undefined ? {} : { salt: request.salt }),
        });

        pending.add(asked.challenge, setUp.sessionID, setUp);

        return { kind: 'begun', options: asked };
      },
      finish: async (request) => {
        const context = readContext();
        const address = options.address;
        const press = JSON.stringify([request.sessionID, request.clientActionID]);

        const earlier = await context.read((tx) => readEarlier(tx.wired, press));

        if (earlier !== null) {
          return earlier;
        }

        const challenge = parseChallenge(request.response);

        if (challenge === null) {
          return { kind: 'refused', why: 'no-proof' };
        }

        const taken = pending.take(challenge, request.sessionID);

        // A restart loses the options too, and either way the page asks for new ones.
        if (taken.kind !== 'taken' || address === null) {
          return { kind: 'refused', why: 'lapsed' };
        }

        const parsed = registrationSchema.safeParse(request.response);

        const credential = parsed.success
          ? await verifyRegistration(address, challenge, parsed.data)
          : null;

        if (credential === null) {
          return { kind: 'refused', why: 'no-proof' };
        }

        return context.write((tx) =>
          writePasskey(tx.wired, {
            press,
            setUp: taken.asked,
            inputs,
            credential,
            label: request.label,
            ...(request.keyCopy === undefined ? {} : { keyCopy: request.keyCopy }),
            endParts: options.endParts,
          }),
        );
      },
    },
    endSession: pending.endSession,
    stop: pending.clear,
  };
}

// What an earlier finish under the same press answered, or null when none stored a passkey.
async function readAddedPasskey(
  tx: ReadTx<DeviceScope>,
  press: string,
): Promise<AddedPasskey | null> {
  const passkey = await readPasskey(tx, 'action_digest', digestAction(tx, press));

  if (passkey === undefined) {
    return null;
  }

  const replaced = await tx.db
    .selectFrom('devices_passkeys')
    .select('added_event_id')
    .where('ended_by', '=', passkey.passkey_id)
    .orderBy('added_at_ms')
    .orderBy('passkey_id')
    .execute();

  const ended = await readPasskeyLabels(tx, replaced);

  return { kind: 'added', passkeyID: passkey.passkey_id, ended: [...ended] };
}

interface NewPasskey {
  readonly press: string;
  readonly setUp: SetUp;
  readonly inputs: InputTimes;
  readonly credential: NewCredential;
  readonly label: string | null;
  readonly keyCopy?: NonNullable<PasskeyAddition['keyCopy']>;
  readonly endParts: PasskeyEndParts;
}

// Judges everything again in the write that stores the passkey, because a code can be spent, a
// session signed out or a passkey removed while the browser made its own.
async function writeNewPasskey(tx: WriteTx<DeviceScope>, added: NewPasskey): Promise<AddedPasskey> {
  const earlier = await readAddedPasskey(tx, added.press);

  if (earlier !== null) {
    return earlier;
  }

  const check = await readSetUpCheck(tx, added.inputs, added.setUp);

  if (check.kind === 'refused') {
    return check;
  }

  const known = await readPasskey(tx, 'credential_id', added.credential.credentialID);

  if (known !== undefined) {
    return { kind: 'refused', why: 'no-proof' };
  }

  const subject = tx.newSubject(PASSKEY_SUBJECT_TYPE);
  const replaced = added.setUp.endsOthers ? check.live : [];

  const ended = await readPasskeyLabels(tx, replaced);
  const deviceName = await readDeviceName(tx, added.setUp.sessionID);

  const label = pickLabel(added.label, deviceName);

  await writePasskeyEnds(tx, added.endParts, {
    passkeys: replaced,
    how: 'replaced',
    by: subject.id,
  });

  await tx.append({
    kind: 'devices.passkey-added',
    subject,
    copies: label.isDeviceName ? [{ type: SESSION_SUBJECT_TYPE, id: added.setUp.sessionID }] : [],
    payload: {
      credentialID: added.credential.credentialID,
      publicKey: added.credential.publicKey,
      counter: added.credential.counter,
      origin: added.setUp.origin,
      label: label.text,
      isSynced: added.credential.isSynced,
      actionDigest: digestAction(tx, added.press),
      allowedBy: check.allowedBy,
    },
  });

  await added.endParts.hooks?.onAdded(tx.wired, {
    passkeyID: subject.id,
    allowedBy: check.allowedBy.kind === 'passkey' ? check.allowedBy.passkeyID : null,
    ...(added.keyCopy === undefined ? {} : { keyCopy: added.keyCopy }),
  });

  return { kind: 'added', passkeyID: subject.id, ended: [...ended] };
}

const MAX_LABEL_LENGTH = 64;

function pickLabel(given: string | null, deviceName: string | null) {
  const own = given?.trim() ?? '';
  const isDeviceName = own === '' && deviceName !== null;
  const text = isDeviceName ? deviceName : own || 'Passkey';

  return { text: text.slice(0, MAX_LABEL_LENGTH), isDeviceName };
}
