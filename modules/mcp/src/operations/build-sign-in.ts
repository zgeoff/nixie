import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { toServerContact } from '../address/to-server-contact.ts';
import { MCP_KINDS, SERVERS_PATH, SERVER_SUBJECT_TYPE } from '../constants.ts';
import type { ServerList } from '../servers/create-server-list.ts';
import {
  describeSignInRefusal,
  pickSignInServer,
  signInRefusal,
} from '../sign-in/pick-sign-in-server.ts';
import type { SignInRefusal } from '../sign-in/pick-sign-in-server.ts';
import { buildCanonicalJSON } from '../tools/build-canonical-json.ts';
import type { ConnectedServer, MCPScope, SignInSite, SignIns } from '../types.ts';
import { buildSites } from './build-sites.ts';
import { serverNameField } from './server-name-field.ts';

const signInInput = z.strictObject({ server: serverNameField });
const signInOutput = z.object({ authorizeURL: z.string(), expiresAtMs: z.number() });

export interface SignInParts {
  readonly signIns: Pick<SignIns, 'begin'>;

  // null while nixie has no web address that a sign-in could come back to.
  readonly returnURL: string | null;
}

type ReadySignIn =
  | { readonly kind: 'ready'; readonly server: ConnectedServer; readonly site: SignInSite }
  | { readonly kind: 'refused'; readonly refusal: SignInRefusal };

// Begins a sign-in for the browser that asks. Its contacts hold the server's own place, so once the
// user has signed in, this action stands in for their answer to the listings.
export function buildSignIn(
  list: ServerList,
  parts: SignInParts,
): Operation<MCPScope, z.output<typeof signInInput>, z.output<typeof signInOutput>, SignInRefusal> {
  const pickReadySignIn = (name: string): ReadySignIn => {
    const found = pickSignInServer(list, name);

    if (found.kind === 'refused') {
      return found;
    }

    if (parts.returnURL === null) {
      return { kind: 'refused', refusal: { kind: 'no-address', server: name } };
    }

    const site = found.server.access.site;

    return site === null
      ? { kind: 'refused', refusal: { kind: 'no-site', server: name } }
      : { kind: 'ready', server: found.server, site };
  };

  return {
    description:
      "Begins a sign-in to a connected tool server. Ask {{ owner.name }} to approve the card so the server's sign-in page opens in their browser.",
    input: signInInput,
    output: signInOutput,
    refusal: signInRefusal,
    describeRefusal: describeSignInRefusal,
    secret: { output: ['authorizeURL'] },
    check: (input) => {
      const ready = pickReadySignIn(input.server);

      return ready.kind === 'refused' ? refuse(ready.refusal) : undefined;
    },
    impact: (input) => {
      const ready = pickReadySignIn(input.server);

      return {
        changesData: true,
        undoable: false,
        widensAccess: true,
        destinations: [],
        contacts: ready.kind === 'refused' ? [] : collectContacts(ready),
      };
    },
    describe: (input) => {
      const ready = pickReadySignIn(input.server);

      return {
        sentence: `Sign in to ${input.server}`,
        fields:
          ready.kind === 'refused'
            ? []
            : [
                { label: 'Site', value: new URL(ready.site.authorizeURL).host },
                { label: 'Scopes', value: ready.server.access.scopes.join(' ') },
              ],
        ...(ready.kind === 'refused' ? {} : { basis: buildBasis(ready) }),
      };
    },
    apply: async (tx, input) => {
      const ready = pickReadySignIn(input.server);

      if (ready.kind === 'refused') {
        return refuse(ready.refusal);
      }

      const address = ready.server.address;
      const access = ready.server.access;
      const { revokeURL, ...provider } = ready.site;

      const begun = await parts.signIns.begin(tx, {
        provider: { ...provider, ...(revokeURL === null ? {} : { revokeURL }) },
        client: { id: access.clientID },
        scopes: access.scopes,
        sites: buildSites(address),
        resource: address.url,
        returnTo: SERVERS_PATH,
        ...(address.within === null ? {} : { within: address.within }),
        ...(access.tokenRef === null ? {} : { replaces: access.tokenRef }),
      });

      await tx.append({
        kind: MCP_KINDS.signInBegan,
        subject: { type: SERVER_SUBJECT_TYPE, id: ready.server.id },
        payload: { signIn: begun.signIn, actionID: tx.action.id },
      });

      return done({ authorizeURL: begun.authorizeURL, expiresAtMs: begun.expiresAtMs });
    },
  };
}

type Ready = Extract<ReadySignIn, { kind: 'ready' }>;

function collectContacts(ready: Ready) {
  const revokeURL = ready.site.revokeURL;
  const urls = [ready.site.tokenURL, ...(revokeURL === null ? [] : [revokeURL])];
  const origins = urls.map((url) => new URL(url).origin);
  const others = [...new Set(origins)].filter((origin) => origin !== ready.server.address.origin);

  return [toServerContact(ready.server.address), ...others];
}

// All that the user's yes was about.
function buildBasis(ready: Ready): string {
  const server = ready.server;
  const access = server.access;

  return buildCanonicalJSON([
    server.id,
    { ...server.address },
    access.clientID,
    [...access.scopes],
    { ...ready.site },
  ]);
}
