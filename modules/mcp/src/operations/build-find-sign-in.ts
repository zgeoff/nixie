import { SendRefusedError, done, refuse } from '@heynixie/kernel';
import type { ApplyTx, Clock, NoIntent, Operation } from '@heynixie/kernel';
import { toSettledResult } from '@zgeoff/std';
import { z } from 'zod';
import { isSameAddress } from '../address/is-same-address.ts';
import { toServerContact } from '../address/to-server-contact.ts';
import { MCP_KINDS, SERVER_SUBJECT_TYPE } from '../constants.ts';
import { withLimit } from '../limit/with-limit.ts';
import type { ServerList } from '../servers/create-server-list.ts';
import { toReason } from '../servers/to-reason.ts';
import { discoverSite } from '../sign-in/discover-site.ts';
import {
  checkSignInServer,
  describeSignInRefusal,
  pickSignInServer,
  signInRefusal,
} from '../sign-in/pick-sign-in-server.ts';
import type { SignInRefusal } from '../sign-in/pick-sign-in-server.ts';
import type { MCPScope, SignInSite } from '../types.ts';
import { serverNameField } from './server-name-field.ts';

const findSignInInput = z.strictObject({ server: serverNameField });
const findSignInOutput = z.object({ site: z.string() });

const intentSchema = z.object({
  id: z.string(),
  name: z.string(),
  address: z.object({
    url: z.string(),
    origin: z.string(),
    path: z.string(),
    within: z.string().nullable(),
  }),
});

type FindIntent = z.output<typeof intentSchema>;

const FIND_LIMIT_MS = 30_000;

// Past the limit, so the caller hears that nothing was found.
const FIND_WAIT_MS = FIND_LIMIT_MS + 5000;
const MAX_DESCRIPTION_BYTES = 256 * 1024;

// The server says where to sign in only when asked, so this comes before the sign-in itself.
export function buildFindSignIn(
  list: ServerList,
  clock: Clock,
): Operation<
  MCPScope,
  z.output<typeof findSignInInput>,
  z.output<typeof findSignInOutput>,
  SignInRefusal,
  undefined,
  FindIntent,
  SignInSite
> {
  return {
    description: 'Asks a connected tool server where to sign in to it, and returns that site.',
    input: findSignInInput,
    output: findSignInOutput,
    refusal: signInRefusal,
    describeRefusal: describeSignInRefusal,
    recordsUse: [MCP_KINDS.signInFound],
    check: (input) => checkSignInServer(list, input.server),
    impact: (input) => {
      const server = list.findNamed(input.server);

      return {
        changesData: false,
        undoable: true,
        widensAccess: false,
        destinations: [],
        contacts: server === null ? [] : [toServerContact(server.address)],
        uses: server === null ? [] : [{ type: SERVER_SUBJECT_TYPE, id: server.id }],
        price: 0,
      };
    },
    describe: (input) => ({
      sentence: `Ask ${input.server} where to sign in`,
      fields: [],
    }),
    apply: (tx, input) => {
      const found = pickSignInServer(list, input.server);

      return found.kind === 'refused'
        ? refuse(found.refusal)
        : tx.send({
            id: found.server.id,
            name: found.server.name,
            address: { ...found.server.address },
          });
    },
    send: {
      intent: intentSchema,
      retry: { kind: 'never' },
      waitMs: FIND_WAIT_MS,

      // The user can sign in during a pause.
      runsWhileHeld: true,
      attempt: async (intent, context) => {
        const found = await toSettledResult(
          withLimit(
            {
              clock,
              limitMs: FIND_LIMIT_MS,
              signal: context.signal,
              reason: 'finding the sign-in site took more than 30 seconds',
            },
            async (signal) => {
              const site = await discoverSite(intent.address, async (url, init) => {
                checkSiteOrigin(list, url);

                // The rules allowed the server's own place before the attempt began.
                if (url.origin !== intent.address.origin) {
                  const ruling = await context.checkDestination(url.origin);

                  if (ruling.kind !== 'allow') {
                    throw new SendRefusedError(
                      `your rules keep nixie from the sign-in site ${url.host}`,
                      { changed: 'nothing' },
                    );
                  }
                }

                return context.network.fetch(url.href, {
                  ...init,
                  maxBytes: MAX_DESCRIPTION_BYTES,
                  signal,
                });
              });

              for (const url of [
                site.authorizeURL,
                site.tokenURL,
                site.revokeURL ?? site.tokenURL,
              ]) {
                checkSiteOrigin(list, new URL(url));
              }

              return site;
            },
          ),
        );

        // Asking changes nothing, so a site that wasn't found is a plain failure whatever broke.
        if (found.status === 'rejected') {
          throw new SendRefusedError(toReason(found.reason), { changed: 'nothing' });
        }

        return found.value;
      },
      record: (tx, intent, outcome) => {
        const site = outcome.kind === 'done' ? outcome.sent : null;

        return site === null ? Promise.resolve() : writeSite(tx, list, intent, site);
      },
    },
  };
}

// The user let other work reach some addresses on nixie's own machine, and a server must not send
// nixie to one.
function checkSiteOrigin(list: Pick<ServerList, 'localOrigins'>, url: URL): void {
  if (list.localOrigins.has(url.origin)) {
    throw new SendRefusedError(`the sign-in site ${url.host} is on nixie's own machine`, {
      changed: 'nothing',
    });
  }
}

async function writeSite(
  tx: Pick<ApplyTx<MCPScope, NoIntent>, 'append'>,
  list: ServerList,
  intent: z.output<typeof intentSchema>,
  site: SignInSite,
) {
  const server = list.findByID(intent.id);

  // It can be gone or changed by the time that it answered.
  if (server === null || !isSameAddress(server.address, intent.address)) {
    return refuse({ kind: 'not-connected' as const, server: intent.name });
  }

  if (server.access.keyRef !== undefined) {
    return refuse({ kind: 'no-site' as const, server: intent.name });
  }

  await tx.append({
    kind: MCP_KINDS.signInFound,
    subject: { type: SERVER_SUBJECT_TYPE, id: intent.id },
    payload: { site: { ...site } },
  });

  return done({ site: new URL(site.authorizeURL).host });
}
