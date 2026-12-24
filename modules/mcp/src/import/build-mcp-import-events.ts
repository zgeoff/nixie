import type { ImportRecord } from '@heynixie/events/import';
import { toServerAddress } from '../address/to-server-address.ts';
import { MCP_KINDS, SERVER_SUBJECT_TYPE } from '../constants.ts';
import { connectInput } from '../operations/connect-input.ts';

// A server that you signed in to on an earlier system. Its token doesn't come along.
export interface MCPImportServer {
  readonly serverID: string;
  readonly shortID: string;
  readonly name: string;
  readonly url: string;
  readonly within: string | null;
  readonly about: string | null;
  readonly clientID: string;
  readonly scopes: readonly string[];
  readonly atMs: number;
  readonly actorID: string;
}

export interface MCPImportEvents {
  readonly records: readonly ImportRecord[];

  // Each server that nixie can't connect to as it stands, with what is wrong with it.
  readonly leftOut: readonly { readonly name: string; readonly reason: string }[];
}

// The events that hold the imported servers, for the event log's import to write. Each server goes
// through the checks of a connect, and then needs you to sign in.
export function buildMCPImportEvents(
  servers: readonly MCPImportServer[],
  newID: () => string,
): MCPImportEvents {
  const records: ImportRecord[] = [];
  const leftOut: { name: string; reason: string }[] = [];

  for (const server of servers) {
    const read = connectInput.safeParse({
      server: server.name,
      url: server.url,
      signIn: { clientID: server.clientID, scopes: [...server.scopes] },
      ...(server.about === null ? {} : { about: server.about }),
      ...(server.within === null ? {} : { within: server.within }),
    });

    const signIn = read.data?.signIn;

    if (!read.success || signIn === undefined) {
      const reason = read.error?.issues.map((issue) => issue.message).join('; ') ?? '';

      leftOut.push({ name: server.name, reason });
      continue;
    }

    records.push({
      eventID: newID(),
      atMs: server.atMs,
      actorID: server.actorID,
      kind: MCP_KINDS.connected,
      subject: { type: SERVER_SUBJECT_TYPE, id: server.serverID },
      shortID: server.shortID,
      content: {
        kind: 'present',
        payload: {
          name: read.data.server,
          about: read.data.about ?? null,

          // No action of yours connected it here, so its sign-in is the first to let nixie go there.
          connectedBy: null,
          address: { ...toServerAddress(read.data.url, read.data.within ?? null) },
          access: {
            kind: 'sign-in',
            clientID: signIn.clientID,
            scopes: signIn.scopes,
            keepsSignIn: false,
          },
        },
      },
    });
  }

  return { records, leftOut };
}
