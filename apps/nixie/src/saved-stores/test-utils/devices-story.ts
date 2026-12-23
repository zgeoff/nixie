import type { JsonValue } from '@heynixie/kernel';
import { z } from 'zod';
import { HOUR_MS } from './constants.ts';
import type { StoryNixie, StoryPart } from './types.ts';

// A tablet in use, a phone you revoked, a laptop that signed out, and a camera you forgot.
export const DEVICES_STORY: StoryPart = {
  feature: 'devices',
  write: async (nixie) => {
    const operatorCode = await nixie.actAs('host', 'devices.issue-operator-code', {});

    const tablet = { clientActionID: 'tablet-1', deviceName: 'Greenhouse tablet' };

    await enrolDevice(nixie, tablet, operatorCode);

    // A retry replaces the token.
    const tabletID = await enrolDevice(nixie, tablet, operatorCode);

    await nixie.act('devices.issue-code', { clientActionID: 'phone-code' });

    // A retry replaces the code.
    const phoneCode = await nixie.act('devices.issue-code', { clientActionID: 'phone-code' });

    const phoneID = await enrolDevice(
      nixie,
      { clientActionID: 'phone-1', deviceName: 'Potting shed phone' },
      phoneCode,
    );

    const laptopCode = await nixie.act('devices.issue-code', { clientActionID: 'laptop-code' });

    const laptopID = await enrolDevice(
      nixie,
      { clientActionID: 'laptop-1', deviceName: 'Seed ledger laptop' },
      laptopCode,
    );

    const cameraCode = await nixie.act('devices.issue-code', { clientActionID: 'camera-code' });

    const cameraID = await enrolDevice(
      nixie,
      { clientActionID: 'camera-1', deviceName: 'Hedgehog camera' },
      cameraCode,
    );

    await nixie.act('devices.revoke', { clientActionID: 'phone-2', sessionID: phoneID });
    await nixie.actOn(laptopID, 'devices.sign-out', { sessionID: laptopID });
    await nixie.act('kernel.forget', { subject: { type: 'devices.session', id: cameraID } });

    nixie.advance(HOUR_MS);

    await nixie.recordUse(tabletID);
  },
  reads: [{ operation: 'devices.list', input: {} }],
};

interface NamedDevice {
  readonly clientActionID: string;
  readonly deviceName: string;
}

const issuedCode = z.object({ kind: z.literal('issued'), code: z.string() });
const enrolledDevice = z.object({ kind: z.literal('enrolled'), sessionID: z.string() });

// Signs a device in with an issued code, and returns its session's ID.
async function enrolDevice(
  nixie: StoryNixie,
  device: NamedDevice,
  issued: JsonValue,
): Promise<string> {
  const enrolled = await nixie.actAs('sign-in', 'devices.enrol', {
    ...device,
    code: issuedCode.parse(issued).code,
  });

  return enrolledDevice.parse(enrolled).sessionID;
}
