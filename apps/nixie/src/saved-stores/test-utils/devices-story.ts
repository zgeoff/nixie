import type { JsonValue } from '@heynixie/kernel';
import { z } from 'zod';
import { HOUR_MS } from './constants.ts';
import type { StoryNixie, StoryPart } from './types.ts';

// A kiosk that nobody used for a month, a radio that the host signed out, a tablet in use, which you
// rename, a phone it signed in and you revoked, and a laptop that signed out with a code nobody used.
// nixie never forgets a device.
export const DEVICES_STORY: StoryPart = {
  feature: 'devices',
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

    nixie.advance(HOUR_MS);

    await nixie.checkToken(tablet.token);
    await nixie.checkToken(phone.token);
    await nixie.checkToken(replaced.token);
  },
  reads: [{ operation: 'devices.list', input: {} }],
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
