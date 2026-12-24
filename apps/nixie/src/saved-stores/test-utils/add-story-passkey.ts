import { createTestAuthenticator } from '@heynixie/devices/test-utils';
import type { TestAuthenticator } from '@heynixie/devices/test-utils';
import invariant from 'tiny-invariant';
import type { StoryNixie } from './types.ts';

interface NewPasskey {
  readonly clientActionID: string;
  readonly by: Parameters<ReturnType<StoryNixie['signedIn']>['passkeys']['begin']>[0]['by'];
  readonly endsOthers?: true;
}

interface StoryPasskey {
  readonly passkeyID: string;
  readonly authenticator: TestAuthenticator;
}

// Adds a passkey to a signed-in device, from an authenticator of its own.
export async function addStoryPasskey(
  nixie: StoryNixie,
  sessionID: string,
  added: NewPasskey,
): Promise<StoryPasskey> {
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

  return { passkeyID: finished.passkeyID, authenticator };
}
