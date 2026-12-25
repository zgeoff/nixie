import type { TestAuthenticator } from '@heynixie/devices/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { addStoryPasskey } from './add-story-passkey.ts';
import { answerStoryTap } from './answer-story-tap.ts';
import { HOUR_MS } from './constants.ts';
import { enrolStoryDevice } from './enrol-story-device.ts';
import { storyCode } from './story-code.ts';
import type { StoryNixie, StoryPart } from './types.ts';
import { writeStoryTap } from './write-story-tap.ts';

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

    const replaced = await enrolStoryDevice(nixie, greenhouse, operatorCode);

    // A retry replaces the token.
    const tablet = await enrolStoryDevice(nixie, greenhouse, operatorCode);

    await nixie.actOn(tablet.sessionID, 'devices.issue-code', { clientActionID: 'phone-code' });

    // A retry replaces the code.
    const phoneCode = await nixie.actOn(tablet.sessionID, 'devices.issue-code', {
      clientActionID: 'phone-code',
    });

    const phone = await enrolStoryDevice(
      nixie,
      { clientActionID: 'phone-1', deviceName: 'Potting shed phone' },
      phoneCode,
    );

    const laptopCode = await nixie.actOn(tablet.sessionID, 'devices.issue-code', {
      clientActionID: 'laptop-code',
    });

    const laptop = await enrolStoryDevice(
      nixie,
      { clientActionID: 'laptop-1', deviceName: 'Seed ledger laptop' },
      laptopCode,
    );

    await nixie.actOn(laptop.sessionID, 'devices.issue-code', { clientActionID: 'spare-code' });
    await nixie.actOn(laptop.sessionID, 'devices.sign-out', {});
    await nixie.act('devices.revoke', { sessionID: phone.sessionID });

    await nixie.actAs('host', 'devices.rename', {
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

  await enrolStoryDevice(
    nixie,
    { clientActionID: 'kiosk-1', deviceName: 'Seed swap kiosk' },
    kioskCode,
  );

  nixie.advance(31 * 24 * HOUR_MS);

  await nixie.runWorker('devices.lapse');

  const radioCode = await nixie.actAs('host', 'devices.issue-operator-code', {});

  await enrolStoryDevice(
    nixie,
    { clientActionID: 'radio-1', deviceName: 'Allotment radio' },
    radioCode,
  );

  await nixie.actAs('host', 'devices.sign-out-all', {});
}

// The first is added with the code that signed the session in, the second with a tap of the first, and
// the third with a code from the host, and it replaces both.
async function writePasskeys(nixie: StoryNixie, sessionID: string): Promise<TestAuthenticator> {
  const first = await addStoryPasskey(nixie, sessionID, {
    clientActionID: 'passkey-1',
    by: { kind: 'sign-in-code' },
  });

  const evidence = await answerStoryTap(nixie, sessionID, first.authenticator, {
    kind: 'add-passkey',
  });

  await addStoryPasskey(nixie, sessionID, {
    clientActionID: 'passkey-2',
    by: { kind: 'tap', evidence },
  });

  const hostCode = await nixie.actAs('host', 'devices.issue-operator-code', {});

  const last = await addStoryPasskey(nixie, sessionID, {
    clientActionID: 'passkey-3',
    by: { kind: 'host-code', code: storyCode.parse(hostCode).code },
    endsOthers: true,
  });

  return last.authenticator;
}

const lockView = z.object({ lockNumber: z.int() });

// Sets when the tablet locks itself, locks it by hand, opens it, and touches it once more.
async function writeLocks(
  nixie: StoryNixie,
  sessionID: string,
  passkey: TestAuthenticator,
): Promise<void> {
  const presence = await writeStoryTap(nixie, sessionID, passkey, {
    kind: 'act',
    operation: 'devices.set-auto-lock',
    inputDigest: 'two hours',
  });

  await nixie.actOn(sessionID, 'devices.set-auto-lock', { afterMinutes: 120 }, presence);
  await nixie.actOn(sessionID, 'devices.lock', {});

  const read = await nixie.actOn(sessionID, 'devices.read-lock', {});

  const lockNumber = lockView.parse(read).lockNumber;

  const evidence = await answerStoryTap(nixie, sessionID, passkey, { kind: 'unlock', lockNumber });
  const opened = await nixie.devices().unlock({ sessionID, lockNumber, evidence });

  invariant(opened.kind === 'open', () => `the lock stayed shut: ${JSON.stringify(opened)}`);

  nixie.advance(HOUR_MS / 12);

  const touched = await nixie.devices().recordInput(sessionID, opened.lock.lockNumber);

  invariant(touched !== null, 'the input named the current lock');
}
