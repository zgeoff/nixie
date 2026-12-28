import { createTestAuthenticator } from '@heynixie/devices/test-utils';
import invariant from 'tiny-invariant';
import type { z } from 'zod';
import type { NixieHost } from '../../start/open-nixie-host.ts';
import { signInDevice } from '../../start/test-utils/sign-in-device.ts';
import type { toolServerSchema } from './tool-server-schema.ts';

export async function connectToolServer(
  nixie: NixieHost,
  server: z.output<typeof toolServerSchema>,
) {
  const issuer = new URL(server.url).origin;

  await using cleanup = new AsyncDisposableStack();

  const device = await signInDevice(nixie, 'Tool server setup');

  const sessionID = device.sessionID;
  const passkeys = cleanup.use(new AsyncDisposableStack());

  cleanup.defer(async () => {
    const ended = await nixie.youOn(sessionID).act('devices.sign-out', {});

    invariant(ended.kind === 'done', 'the setup device stayed signed in');
  });

  const browser = nixie.youOn(sessionID);

  const authenticator = await createTestAuthenticator();

  const begun = await nixie.devices.passkeys.begin({
    sessionID,
    by: { kind: 'sign-in-code' },
    endsOthers: false,
  });

  invariant(begun.kind === 'begun', `no passkey was begun: ${begun.kind}`);

  const added = await nixie.devices.passkeys.finish({
    sessionID,
    clientActionID: 'passkey-1',
    response: await authenticator.register(begun.options),
    label: null,
  });

  invariant(added.kind === 'added', `no passkey was added: ${added.kind}`);

  passkeys.defer(async () => {
    const revoked = await nixie.hostCommands.act('devices.revoke-passkey', {
      passkeyID: added.passkeyID,
    });

    invariant(revoked.kind === 'done', 'the setup passkey stayed active');
  });

  const tap = async (
    host: NixieHost,
    operation: 'mcp.connect' | 'mcp.sign-in' | 'rules.change' | 'kernel.answer',
  ) => {
    const purpose = { kind: 'act', operation, inputDigest: operation } as const;

    const asked = await host.devices.taps.ask({ sessionID, purpose });

    invariant(asked.kind === 'asked', `no tap was asked for: ${asked.kind}`);

    const tapped = await host.devices.taps.verify({
      sessionID,
      purpose,
      evidence: await authenticator.assert(asked.options),
    });

    invariant(tapped.kind === 'tapped', `the tap was refused: ${tapped.kind}`);

    return { presence: tapped.presence };
  };

  const named = { server: server.name };

  const connectionTap = await tap(nixie, 'mcp.connect');

  const connected = await browser.act(
    'mcp.connect',
    {
      ...named,
      url: server.url,
      about: server.about,
      signIn: { clientID: server.clientID, scopes: server.scopes },
    },
    connectionTap,
  );

  invariant(connected.kind === 'done', `the connection ended ${connected.kind}`);

  const found = await browser.act('mcp.find-sign-in', named);

  invariant(found.kind === 'done', `discovery ended ${found.kind}`);

  const signInTap = await tap(nixie, 'mcp.sign-in');
  const signIn = await browser.act('mcp.sign-in', named, signInTap);

  invariant(signIn.kind === 'done', `sign-in ended ${signIn.kind}`);

  const state = new URL(signIn.value.authorizeURL).searchParams.get('state');

  invariant(state !== null && state !== '', 'the site needs a sign-in state');

  const finished = await nixie.finishSignIn({
    sessionID,
    state,
    code: 'greenhouse-code',
    error: null,
    issuer,
  });

  invariant(finished.kind === 'finished', `the callback ended ${finished.kind}`);

  const session = cleanup.move();

  return { sessionID, tap, signOut: () => session.disposeAsync() };
}
