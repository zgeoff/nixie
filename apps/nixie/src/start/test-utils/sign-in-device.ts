import invariant from 'tiny-invariant';
import { z } from 'zod';
import { APP_KIND } from '../constants.ts';
import type { NixieHost } from '../open-nixie-host.ts';

const enrolled = z.object({
  kind: z.literal('enrolled'),
  sessionID: z.string(),
  token: z.string(),
});

// Signs a device in with a code from the host, as the web server does, and gives its session.
export async function signInDevice(
  nixie: Pick<NixieHost, 'hostCommands' | 'openCapability'>,
  deviceName: string,
  sessionKind: string = APP_KIND,
): Promise<{ readonly sessionID: string; readonly token: string }> {
  const issued = await nixie.hostCommands.act('devices.issue-operator-code', { sessionKind });

  invariant(issued.kind === 'done', `the code ended ${issued.kind}`);

  const signedIn = await nixie.openCapability({ kind: 'signed-out' }).actByName('devices.enrol', {
    clientActionID: `enrol ${deviceName}`,
    code: issued.value.code,
    deviceName,
  });

  invariant(signedIn.kind === 'done', `the sign-in ended ${signedIn.kind}`);

  const session = enrolled.parse(signedIn.value);

  return { sessionID: session.sessionID, token: session.token };
}
