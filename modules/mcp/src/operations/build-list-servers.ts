import { done, field } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import type { ServerTimes } from '../servers/collect-listings.ts';
import type { ServerList } from '../servers/create-server-list.ts';
import { isSignInNeeded } from '../servers/is-sign-in-needed.ts';
import { toReason } from '../servers/to-reason.ts';
import type { ConnectedServer, MCPScope, Offer, PickOffer } from '../types.ts';

const listServersInput = z.strictObject({});

const signInSchema = z.object({
  clientID: z.string(),
  scopes: z.array(z.string()),

  // The user was signed in once, and the site or a change of the server ended it.
  isEnded: z.boolean(),
});

const troubleSchema = z.object({ reason: z.string(), nextTryAtMs: field.time() });
const toolSchema = z.object({ name: field.outsideText(), isReadOnly: z.boolean() });
const leftOutSchema = z.object({ name: field.outsideText(), reason: z.string() });

const listedServerSchema = z.object({
  name: z.string(),
  about: z.string().nullable(),
  url: z.string(),
  within: z.string().nullable(),
  access: z.enum(['signed-in', 'needs-sign-in', 'key']),
  signIn: signInSchema.nullable(),
  trouble: troubleSchema.nullable(),
  isUnhealthy: z.boolean(),

  // null until the first listing.
  tools: z.array(toolSchema).nullable(),
  leftOut: z.array(leftOutSchema),
  gone: z.array(field.outsideText()),
});

const listServersOutput = z.object({
  servers: z.array(listedServerSchema),

  // Where each sign-in site sends the user's browser back to, or null while nixie has no web address.
  returnURL: z.string().nullable(),
});

// Every connected server, as the page and the assistant read it.
export function buildListServers(
  list: ServerList,
  pickOffer: PickOffer,
  returnURL: string | null,
): Operation<MCPScope, z.output<typeof listServersInput>, z.output<typeof listServersOutput>> {
  return {
    description:
      "Lists the outside tool servers that are connected, with each one's tools, whether it needs a sign-in, and what keeps it from working. Use it when a server's tool is missing or fails.",
    input: listServersInput,
    output: listServersOutput,
    impact: () => ({
      changesData: false,
      undoable: true,
      widensAccess: false,
      destinations: [],
      contacts: [],
    }),
    describe: () => ({ sentence: 'List the connected tool servers', fields: [] }),
    apply: () =>
      done({
        servers: list
          .list()
          .map((server) => toListedServer(server, pickOffer(server), list.times.get(server.id))),
        returnURL,
      }),
  };
}

type ListedServer = z.output<typeof listedServerSchema>;

function toListedServer(
  server: ConnectedServer,
  offer: Offer,
  times: ServerTimes | undefined,
): ListedServer {
  const access = server.access;
  const retry = times?.retry ?? null;
  const usesKey = access.keyRef !== undefined;
  const signInState = isSignInNeeded(server) ? 'needs-sign-in' : 'signed-in';

  const signIn = usesKey
    ? null
    : { clientID: access.clientID, scopes: [...access.scopes], isEnded: access.isEnded };

  return {
    name: server.name,
    about: server.about,
    url: server.address.url,
    within: server.address.within,
    access: usesKey ? 'key' : signInState,
    signIn,
    trouble:
      retry === null ? null : { reason: toReason(retry.error), nextTryAtMs: retry.retryAtMs },
    isUnhealthy: server.isUnhealthy,
    tools:
      server.listing === null
        ? null
        : offer.tools.map((tool) => ({ name: tool.name, isReadOnly: tool.isReadOnly })),
    leftOut: [...offer.leftOut],
    gone: [...server.gone],
  };
}
