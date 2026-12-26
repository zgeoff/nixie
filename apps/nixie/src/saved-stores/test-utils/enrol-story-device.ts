import type { JsonValue } from '@heynixie/kernel';
import { z } from 'zod';
import { storyCode } from './story-code.ts';
import type { StoryNixie } from './types.ts';

interface NamedDevice {
  readonly clientActionID: string;
  readonly deviceName: string;
}

const enrolledDevice = z.object({
  kind: z.literal('enrolled'),
  sessionID: z.string(),
  token: z.string(),
});

// Signs a device in with a code that nixie issued.
export async function enrolStoryDevice(
  nixie: StoryNixie,
  device: NamedDevice,
  issued: JsonValue,
): Promise<z.infer<typeof enrolledDevice>> {
  const enrolled = await nixie.actAs('sign-in', 'devices.enrol', {
    ...device,
    code: storyCode.parse(issued).code,
  });

  return enrolledDevice.parse(enrolled);
}
