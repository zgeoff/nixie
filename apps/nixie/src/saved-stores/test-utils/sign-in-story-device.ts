import { enrolStoryDevice } from './enrol-story-device.ts';
import type { StoryNixie } from './types.ts';

// Signs a device in with a code from the host, and gives its session.
export async function signInStoryDevice(nixie: StoryNixie, name: string): Promise<string> {
  const issued = await nixie.actAs('host', 'devices.issue-operator-code', {});

  const enrolled = await enrolStoryDevice(
    nixie,
    { clientActionID: name, deviceName: name },
    issued,
  );

  return enrolled.sessionID;
}
