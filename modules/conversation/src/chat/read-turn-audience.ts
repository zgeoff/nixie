import type { ModelThreadsOptions } from '@heynixie/agent';
import type { WiredRead } from '@heynixie/kernel';
import type { OrdinaryOptions, ThreadAudience } from '../ordinary/types.ts';
import type { ChatScope } from './types.ts';

type ReadAudience = NonNullable<ModelThreadsOptions<ChatScope>['readAudience']>;

interface AudienceNeeds {
  readonly inboxID: string;
  readonly audience: ThreadAudience;
  readonly readAgentName: OrdinaryOptions['readAgentName'];
}

// Who takes part in the thread of the inbox, with the name of each other agent that can still take a
// turn. One that you retired keeps its place in the thread, and reads and says nothing there. Each
// goes by its membership, because an agent that joins again starts with nothing it read before.
export async function readTurnAudience(
  wired: WiredRead,
  needs: AudienceNeeds,
): Promise<Awaited<ReturnType<ReadAudience>>> {
  const audience = needs.audience;
  const others = audience.participants.filter((member) => member.inboxID !== needs.inboxID);

  const otherAgents = await Promise.all(
    others.map(async (member) => {
      const name = await needs.readAgentName(wired, member.agentID);

      return name === null ? [] : [{ id: member.membershipID, name }];
    }),
  );

  return {
    membershipVersion: audience.membershipVersion,
    membershipIDs: audience.participants.map((member) => member.membershipID),
    otherAgents: otherAgents.flat(),
  };
}
