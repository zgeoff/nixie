import { done, field } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import type { ServerTimes } from '../servers/collect-listings.ts';
import type { ServerList } from '../servers/create-server-list.ts';
import { isSignInNeeded } from '../servers/is-sign-in-needed.ts';
import { pickAsksAgain } from '../servers/pick-asks-again.ts';
import { toReason } from '../servers/to-reason.ts';
import type { ConnectedServer, MCPScope } from '../types.ts';

const listServersInput = z.strictObject({});

const signInSchema = z.object({
  clientID: z.string(),
  scopes: z.array(z.string()),

  // The user was signed in once, and the site ended it.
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
  access: z.enum(['key', 'signed-in', 'needs-sign-in']),

  // null for a server that takes a key.
  signIn: signInSchema.nullable(),
  trouble: troubleSchema.nullable(),
  isUnhealthy: z.boolean(),

  // Set while nixie leaves alone a server that changed its tools too often.
  asksAgainAtMs: field.time().nullable(),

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
    apply: (tx) =>
      done({
        servers: list
          .list()
          .map((server) => toListedServer(server, list.times.get(server.id), tx.nowMs)),
        returnURL,
      }),
  };
}

type ListedServer = z.output<typeof listedServerSchema>;

function toListedServer(
  server: ConnectedServer,
  times: ServerTimes | undefined,
  nowMs: number,
): ListedServer {
  const access = server.access;
  const retry = times?.retry ?? null;

  return {
    name: server.name,
    about: server.about,
    url: server.address.url,
    within: server.address.within,
    access: pickAccess(server),
    signIn:
      access.kind === 'key'
        ? null
        : { clientID: access.clientID, scopes: [...access.scopes], isEnded: access.isEnded },
    trouble:
      retry === null ? null : { reason: toReason(retry.error), nextTryAtMs: retry.retryAtMs },
    isUnhealthy: server.isUnhealthy,
    asksAgainAtMs: pickAsksAgain(server, nowMs),
    tools:
      server.listing?.tools.map((tool) => ({ name: tool.name, isReadOnly: tool.isReadOnly })) ??
      null,
    leftOut: [...(server.listing?.leftOut ?? [])],
    gone: [...server.gone],
  };
}

function pickAccess(server: ConnectedServer): ListedServer['access'] {
  if (server.access.kind === 'key') {
    return 'key';
  }

  return isSignInNeeded(server) ? 'needs-sign-in' : 'signed-in';
}
