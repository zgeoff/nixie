import type { SubjectRef, WiredRead, WiredReadPort } from '@heynixie/kernel';
import type { Callers, SystemCaller } from '../types.ts';
import { collectWorkerIDs } from './collect-worker-ids.ts';

export interface ListedAgent {
  readonly subject: SubjectRef;
  readonly actorID: string;
  readonly name: string;
  readonly state: 'active' | 'retired';
}

// Who a rule can name: each agent the distribution registers, and each caller that is no agent.
export interface CallerSource {
  readonly listAgents: WiredReadPort<[], readonly ListedAgent[]>;
  readonly system: readonly SystemCaller[];
}

interface CallersTx {
  readonly wired: WiredRead;
  readonly readShortID: (subject: SubjectRef) => Promise<string | null>;
}

// Every caller, or only the one with the given actor ID.
export async function readCallers(
  tx: CallersTx,
  source: CallerSource | undefined,
  actorID?: string,
): Promise<Callers> {
  const read = await source?.listAgents(tx.wired);

  const listed = read ?? [];
  const wanted = listed.filter((agent) => actorID === undefined || agent.actorID === actorID);

  const agents = await Promise.all(
    wanted.map(async (agent) => {
      const shortID = await tx.readShortID(agent.subject);

      return {
        id: shortID ?? agent.subject.id,
        agentID: agent.subject.id,
        actorID: agent.actorID,
        name: agent.name,
        state: agent.state,
      };
    }),
  );

  return {
    agents,
    system: source?.system ?? [],

    // Listing what is installed reads every operation, so only a name that could be a worker asks.
    get workerIDs(): ReadonlySet<string> {
      return collectWorkerIDs(tx.wired.readInstalled());
    },
  };
}
