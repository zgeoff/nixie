import { classifyServerFacts, isScopeReduced } from '../facts/classify-server-facts';
import type { ServerFacts, ServerState } from '../types';

// What the start knows of a server that the log has held.
export interface HeldServer {
  readonly serverID: string;
  readonly state: ServerState;

  // null until the first approval
  readonly inUse: ServerFacts | null;

  // the facts of the open or declined proposal
  readonly requested: ServerFacts | null;
  readonly proposalID: string | null;
}

export type ServerStartStep =
  | {
      readonly action: 'apply';
      readonly serverID: string;
      readonly facts: ServerFacts;

      // the open proposal of an earlier release, which the entry now answers
      readonly replacesProposalID: string | null;

      // a new URL or client ID is a new grant, so the old one is forgotten and you sign in again
      readonly isNewGrant: boolean;
    }
  | {
      readonly action: 'narrow';
      readonly serverID: string;
      readonly facts: ServerFacts;
      readonly replacesProposalID: string | null;

      // a grant that holds a scope the entry dropped is forgotten, so you sign in with fewer
      readonly dropsGrant: boolean;
    }
  | { readonly action: 'restore'; readonly serverID: string }
  | { readonly action: 'remove'; readonly serverID: string };

// An entry that adds, widens or narrows a server applies at once, because the config entry is the
// consent, and a server gone from the config is removed. A server that an earlier release held
// after a declined or lapsed proposal stays held until its entry differs from the declined facts.
export function planServerStart(
  config: Readonly<Record<string, ServerFacts>>,
  held: readonly HeldServer[],
): ServerStartStep[] {
  const byID = new Map(held.map((server) => [server.serverID, server]));

  const configured = Object.entries(config).flatMap(([serverID, facts]) =>
    planConfigured(serverID, facts, byID.get(serverID)),
  );

  const gone = held
    .filter((server) => server.state !== 'removed' && !Object.hasOwn(config, server.serverID))
    .map((server): ServerStartStep => ({ action: 'remove', serverID: server.serverID }));

  return [...configured, ...gone];
}

function planConfigured(
  serverID: string,
  facts: ServerFacts,
  server: HeldServer | undefined,
): ServerStartStep[] {
  if (server === undefined || server.state === 'removed' || server.inUse === null) {
    return isDeclined(server, facts)
      ? []
      : [
          {
            action: 'apply',
            serverID,
            facts,
            replacesProposalID: server?.proposalID ?? null,
            isNewGrant: true,
          },
        ];
  }

  const change = classifyServerFacts(server.inUse, facts);

  if (change === 'same') {
    return server.state === 'held' ? [{ action: 'restore', serverID }] : [];
  }

  if (change === 'narrowed') {
    return [
      {
        action: 'narrow',
        serverID,
        facts,
        replacesProposalID: server.proposalID,
        dropsGrant: isScopeReduced(server.inUse, facts),
      },
    ];
  }

  return isDeclined(server, facts)
    ? []
    : [
        {
          action: 'apply',
          serverID,
          facts,
          replacesProposalID: server.proposalID,
          isNewGrant: server.inUse.url !== facts.url || server.inUse.clientID !== facts.clientID,
        },
      ];
}

// Whether an earlier release asked about exactly these facts and the answer was no, or never came.
function isDeclined(server: HeldServer | undefined, facts: ServerFacts): boolean {
  if (server?.state !== 'held' || server.requested === null || server.proposalID !== null) {
    return false;
  }

  return (
    classifyServerFacts(server.requested, facts) === 'same' &&
    classifyServerFacts(facts, server.requested) === 'same'
  );
}
