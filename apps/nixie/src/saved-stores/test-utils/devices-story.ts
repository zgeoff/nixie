import type { TapPurpose } from '@heynixie/devices';
import { createTestAuthenticator } from '@heynixie/devices/test-utils';
import type { TestAuthenticator } from '@heynixie/devices/test-utils';
import type { JsonValue } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { HOUR_MS } from './constants.ts';
import type { StoryNixie, StoryPart } from './types.ts';

// A kiosk that nobody used for a month, a radio that the host signed out, a tablet in use, which adds
// three passkeys and is locked and opened, a phone you revoked, and a laptop that signed out with a
// code nobody used. nixie never forgets a device or a passkey.
export const DEVICES_STORY: StoryPart = {
  feature: 'devices',
  origin: 'https://nixie.example',
  write: async (nixie) => {
    await writeEndedByNixie(nixie);

    const operatorCode = await nixie.actAs('host', 'devices.issue-operator-code', {});

    const greenhouse = { clientActionID: 'tablet-1', deviceName: 'Greenhouse tablet' };

    const replaced = await enrolDevice(nixie, greenhouse, operatorCode);

    // A retry replaces the token.
    const tablet = await enrolDevice(nixie, greenhouse, operatorCode);

    await nixie.actOn(tablet.sessionID, 'devices.issue-code', { clientActionID: 'phone-code' });

    // A retry replaces the code.
    const phoneCode = await nixie.actOn(tablet.sessionID, 'devices.issue-code', {
      clientActionID: 'phone-code',
    });

    const phone = await enrolDevice(
      nixie,
      { clientActionID: 'phone-1', deviceName: 'Potting shed phone' },
      phoneCode,
    );

    const laptopCode = await nixie.actOn(tablet.sessionID, 'devices.issue-code', {
      clientActionID: 'laptop-code',
    });

    const laptop = await enrolDevice(
      nixie,
      { clientActionID: 'laptop-1', deviceName: 'Seed ledger laptop' },
      laptopCode,
    );

    await nixie.actOn(laptop.sessionID, 'devices.issue-code', { clientActionID: 'spare-code' });
    await nixie.actOn(laptop.sessionID, 'devices.sign-out', {});
    await nixie.act('devices.revoke', { sessionID: phone.sessionID });

    await nixie.act('devices.rename', {
      sessionID: tablet.sessionID,
      deviceName: 'Cold frame tablet',
    });

    const passkey = await writePasskeys(nixie, tablet.sessionID);

    await writeLocks(nixie, tablet.sessionID, passkey);

    nixie.advance(HOUR_MS);

    await nixie.checkToken(tablet.token);
    await nixie.checkToken(phone.token);
    await nixie.checkToken(replaced.token);
  },
  reads: [
    { operation: 'devices.list', input: {} },
    { operation: 'devices.list-passkeys', input: {} },
  ],
};

async function writeEndedByNixie(nixie: StoryNixie): Promise<void> {
  const kioskCode = await nixie.actAs('host', 'devices.issue-operator-code', {
    sessionKind: 'app',
  });

  await enrolDevice(nixie, { clientActionID: 'kiosk-1', deviceName: 'Seed swap kiosk' }, kioskCode);

  nixie.advance(31 * 24 * HOUR_MS);

  await nixie.runWorker('devices.lapse');

  const radioCode = await nixie.actAs('host', 'devices.issue-operator-code', {});

  await enrolDevice(nixie, { clientActionID: 'radio-1', deviceName: 'Allotment radio' }, radioCode);

  await nixie.actAs('host', 'devices.sign-out-all', {});
}

interface NamedDevice {
  readonly clientActionID: string;
  readonly deviceName: string;
}

const issuedCode = z.object({ kind: z.literal('issued'), code: z.string() });

const enrolledDevice = z.object({
  kind: z.literal('enrolled'),
  sessionID: z.string(),
  token: z.string(),
});

async function enrolDevice(
  nixie: StoryNixie,
  device: NamedDevice,
  issued: JsonValue,
): Promise<z.infer<typeof enrolledDevice>> {
  const enrolled = await nixie.actAs('sign-in', 'devices.enrol', {
    ...device,
    code: issuedCode.parse(issued).code,
  });

  return enrolledDevice.parse(enrolled);
}

// The first is added with the code that signed the session in, the second with a tap of the first, and
// the third with a code from the host, and it replaces both.
async function writePasskeys(nixie: StoryNixie, sessionID: string): Promise<TestAuthenticator> {
  const first = await addPasskey(nixie, sessionID, {
    clientActionID: 'passkey-1',
    by: { kind: 'sign-in-code' },
  });

  const evidence = await answerTap(nixie, sessionID, first, { kind: 'add-passkey' });

  await addPasskey(nixie, sessionID, {
    clientActionID: 'passkey-2',
    by: { kind: 'tap', evidence },
  });

  const hostCode = await nixie.actAs('host', 'devices.issue-operator-code', {});

  return addPasskey(nixie, sessionID, {
    clientActionID: 'passkey-3',
    by: { kind: 'host-code', code: issuedCode.parse(hostCode).code },
    endsOthers: true,
  });
}

interface NewPasskey {
  readonly clientActionID: string;
  readonly by: Parameters<ReturnType<StoryNixie['signedIn']>['passkeys']['begin']>[0]['by'];
  readonly endsOthers?: true;
}

async function addPasskey(nixie: StoryNixie, sessionID: string, added: NewPasskey) {
  const begun = await nixie.signedIn().passkeys.begin({
    sessionID,
    by: added.by,
    endsOthers: added.endsOthers === true,
  });

  invariant(begun.kind === 'begun', () => `no passkey was begun: ${JSON.stringify(begun)}`);

  const authenticator = await createTestAuthenticator();

  const finished = await nixie.signedIn().passkeys.finish({
    sessionID,
    clientActionID: added.clientActionID,
    response: await authenticator.register(begun.options),
    label: null,
  });

  invariant(finished.kind === 'added', () => `no passkey was added: ${JSON.stringify(finished)}`);

  return authenticator;
}

async function answerTap(
  nixie: StoryNixie,
  sessionID: string,
  passkey: TestAuthenticator,
  purpose: TapPurpose,
) {
  const asked = await nixie.signedIn().taps.ask({ sessionID, purpose });

  invariant(asked.kind === 'asked', () => `no tap was asked for: ${asked.kind}`);

  return passkey.assert(asked.options);
}

const lockView = z.object({ lockNumber: z.int() });

// Sets when the tablet locks itself, locks it by hand, opens it, and touches it once more.
async function writeLocks(
  nixie: StoryNixie,
  sessionID: string,
  passkey: TestAuthenticator,
): Promise<void> {
  const presence = await tap(nixie, sessionID, passkey, {
    kind: 'act',
    operation: 'devices.set-auto-lock',
    inputDigest: 'two hours',
  });

  await nixie.actOn(sessionID, 'devices.set-auto-lock', { afterMinutes: 120 }, presence);
  await nixie.actOn(sessionID, 'devices.lock', {});

  const read = await nixie.actOn(sessionID, 'devices.read-lock', {});

  const lockNumber = lockView.parse(read).lockNumber;

  const evidence = await answerTap(nixie, sessionID, passkey, { kind: 'unlock', lockNumber });
  const opened = await nixie.signedIn().unlock({ sessionID, lockNumber, evidence });

  invariant(opened.kind === 'open', () => `the lock stayed shut: ${JSON.stringify(opened)}`);

  nixie.advance(HOUR_MS / 12);

  const touched = await nixie.signedIn().recordInput(sessionID, opened.lock.lockNumber);

  invariant(touched !== null, 'the input named the current lock');
}

async function tap(
  nixie: StoryNixie,
  sessionID: string,
  passkey: TestAuthenticator,
  purpose: TapPurpose,
) {
  const evidence = await answerTap(nixie, sessionID, passkey, purpose);
  const tapped = await nixie.signedIn().taps.verify({ sessionID, purpose, evidence });

  invariant(tapped.kind === 'tapped', () => `the tap was refused: ${JSON.stringify(tapped)}`);

  return tapped.presence;
}
