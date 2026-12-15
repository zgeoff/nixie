import { buildTestClient, createTestAuthenticator } from '@heynixie/api/test-utils';
import type { ContractClient } from '@heynixie/contract';
import { buildRPCLink, clientHeaderName } from '@heynixie/contract';
import { createORPCClient } from '@orpc/client';
import invariant from 'tiny-invariant';
import { runHostCommand } from './run-host-command';

interface SignedInClient {
  readonly url: string;
  readonly token: string;
}

interface TestHost {
  // the config of the running nixie, which prints the code that registers the first passkey
  readonly configPath: string;
}

export interface ConnectedGoogle {
  // the connection's short ID, which the tools and a forget take
  readonly connection: string;
}

// Connects the one account of the fake Google site, as the owner does from the connections page,
// over plain HTTP, which a test build accepts. It registers an OAuth client first when the nixie has
// none. The sign-in takes a tap, so it registers a passkey that it then taps with.
export async function connectTestGoogle(
  signedIn: SignedInClient,
  host: TestHost,
): Promise<ConnectedGoogle> {
  const client = createORPCClient<ContractClient>(
    buildRPCLink({
      fetch: (input, init) => fetch(input, init),
      baseURL: signedIn.url,
      headers: {
        [clientHeaderName]: 'test',
        authorization: `Bearer ${signedIn.token}`,
        origin: signedIn.url,
      },
    }),
  );

  const setup = await client.connections.readSetup({ connector: 'google', origin: signedIn.url });

  if (setup.client === null) {
    await client.connections.registerClient({
      clientActionID: crypto.randomUUID(),
      connector: 'google',
      clientID: 'e2e-client.apps.test',
      clientSecret: 'e2e-client-secret-value',
      origin: signedIn.url,
    });
  }

  const started = await client.connections.startConsent({
    clientActionID: crypto.randomUUID(),
    connector: 'google',
    connection: null,
  });

  const state = new URL(started.consentURL).searchParams.get('state');

  invariant(state !== null, 'the consent URL holds a state');

  // a passkey needs an https origin with a domain name, which the page's own origin is not
  const origin = 'https://nixie.example.org';
  const tapClient = buildTestClient(signedIn.url, signedIn.token, origin);

  const authenticator = await createTestAuthenticator();
  const issued = await runHostCommand(host.configPath, ['passkey-code']);

  const registration = await tapClient.passkeys.registrationOptions({
    code: issued.stdout.split('\n')[0] ?? '',
  });

  await tapClient.passkeys.register({
    clientActionID: crypto.randomUUID(),
    response: await authenticator.register(registration.options, { origin }),
  });

  const challenge = await tapClient.passkeys.challenge({
    for: {
      kind: 'admin',
      action: 'finish_connection_sign_in',
      target: await hashState(state),
    },
  });

  const finished = await tapClient.connections.finishConsent({
    state,
    code: 'e2e-code',
    error: null,
    passkey: await authenticator.assert(challenge.options, { origin }),
  });

  return { connection: finished.connection };
}

// The SHA-256 of the state as hex, which the tap for the sign-in binds to
async function hashState(state: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(state));

  return new Uint8Array(digest).toHex();
}
