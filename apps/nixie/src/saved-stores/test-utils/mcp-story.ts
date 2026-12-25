import type { TestAuthenticator } from '@heynixie/devices/test-utils';
import type { JsonObject, JsonValue } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { addStoryPasskey } from './add-story-passkey.ts';
import { STORY_CODES } from './answer-story-tools.ts';
import { HOUR_MS } from './constants.ts';
import { enrolStoryDevice } from './enrol-story-device.ts';
import { STORY_ACCOUNTS } from './story-secrets.ts';
import type { StoryNixie, StoryPart } from './types.ts';
import { writeStoryTap } from './write-story-tap.ts';

// A server whose tools change once you sign in again, one that refuses its first token until nixie calls
// it unhealthy, one that you sign in to twice and whose site then ends the sign-in, and one that you
// disconnected.
export const MCP_STORY: StoryPart = {
  feature: 'mcp',
  origin: 'https://nixie.example',
  write: async (nixie) => {
    const browser = await enrolBrowser(nixie);

    const orchard = {
      server: 'orchard',
      url: 'https://trees.orchard.test/mcp',
      signIn: { clientID: 'nixie-orchard', scopes: ['trees.read'] },
    };

    await actWithTap(browser, 'mcp.connect', {
      ...orchard,
      about: 'Counts and prunes the trees.',
    });

    await signIn(browser, 'orchard', STORY_CODES.spring);

    await nixie.act('orchard.count-trees', { row: 'north' });
    await nixie.act('orchard.prune', { tree: 'the old pear' });

    await actWithTap(browser, 'mcp.connect', { ...orchard, replaces: true });
    await signIn(browser, 'orchard', STORY_CODES.autumn);
    await writeSignedInServer(browser);
    await writeRefusedServer(browser);

    // One more that still waits for you to come back from the site.
    await actWithTap(browser, 'mcp.sign-in', { server: 'meadow' });

    await actWithTap(browser, 'mcp.connect', {
      server: 'pond',
      url: 'https://pond.orchard.test/mcp',
      within: '192.168.7.0/24',
      signIn: { clientID: 'nixie-pond', scopes: [] },
    });

    await nixie.act('mcp.disconnect', { server: 'pond' });
  },
  reads: [{ operation: 'mcp.list-servers', input: {} }],
  dataKeys: ['payload.tools.inputSchema.**', 'payload.tools.outputSchema.**'],
};

interface StoryBrowser {
  readonly nixie: StoryNixie;
  readonly sessionID: string;
  readonly passkey: TestAuthenticator;
}

async function enrolBrowser(nixie: StoryNixie): Promise<StoryBrowser> {
  const issued = await nixie.actAs('host', 'devices.issue-operator-code', { sessionKind: 'app' });

  const laptop = await enrolStoryDevice(
    nixie,
    { clientActionID: 'laptop-1', deviceName: 'Orchard laptop' },
    issued,
  );

  const passkey = await addStoryPasskey(nixie, laptop.sessionID, {
    clientActionID: 'passkey-1',
    by: { kind: 'sign-in-code' },
  });

  return { nixie, sessionID: laptop.sessionID, passkey: passkey.authenticator };
}

// nixie asks for a tap before it lets a server in.
async function actWithTap(
  browser: StoryBrowser,
  operation: string,
  input: JsonObject,
): Promise<JsonValue> {
  const presence = await writeStoryTap(browser.nixie, browser.sessionID, browser.passkey, {
    kind: 'act',
    operation,
    inputDigest: operation,
  });

  return browser.nixie.actOn(browser.sessionID, operation, input, presence);
}

// Signs in to a server that you connected, which then lists its tools.
async function signIn(browser: StoryBrowser, server: string, code: string): Promise<void> {
  await browser.nixie.act('mcp.find-sign-in', { server });

  const finished = await writeReturn(browser, server, code);

  invariant(finished === 'finished', 'the site gave a token');

  await browser.nixie.runWorker('mcp.list-tools');
}

const begunSignIn = z.object({ authorizeURL: z.string() });

// Begins a sign-in and comes back from the site, with a code or with word that you declined.
async function writeReturn(
  browser: StoryBrowser,
  server: string,
  code: string | null,
): Promise<string> {
  const begun = await actWithTap(browser, 'mcp.sign-in', { server });

  const page = new URL(begunSignIn.parse(begun).authorizeURL);

  const finished = await browser.nixie.finishSignIn({
    sessionID: browser.sessionID,
    state: page.searchParams.get('state') ?? '',
    code,
    error: code === null ? 'access_denied' : null,
    issuer: STORY_ACCOUNTS,
  });

  return finished.kind;
}

async function writeSignedInServer(browser: StoryBrowser): Promise<void> {
  const nixie = browser.nixie;

  await actWithTap(browser, 'mcp.connect', {
    server: 'meadow',
    url: 'https://meadow.orchard.test/mcp',
    signIn: { clientID: 'nixie-meadow', scopes: ['trees.read'] },
  });

  await nixie.act('mcp.find-sign-in', { server: 'meadow' });

  const declined = await writeReturn(browser, 'meadow', null);

  invariant(declined === 'refused', 'the site said that you declined');

  await signIn(browser, 'meadow', STORY_CODES.meadow);

  // The next renewal comes after the token ran out, and the site refuses it.
  nixie.advance(8 * 24 * HOUR_MS);

  await nixie.runWorker('secrets.renew-sign-ins');
}

async function writeRefusedServer(browser: StoryBrowser): Promise<void> {
  const nixie = browser.nixie;

  await actWithTap(browser, 'mcp.connect', {
    server: 'marsh',
    url: 'https://marsh.orchard.test/mcp',
    signIn: { clientID: 'nixie-marsh', scopes: ['trees.read'] },
  });

  await signIn(browser, 'marsh', STORY_CODES.wilted).catch(() => {});

  for (let failure = 0; failure < 2; failure += 1) {
    nixie.advance(HOUR_MS);

    await nixie.runWorker('mcp.list-tools').catch(() => {});
  }

  nixie.advance(HOUR_MS);

  await signIn(browser, 'marsh', STORY_CODES.autumn);
}
