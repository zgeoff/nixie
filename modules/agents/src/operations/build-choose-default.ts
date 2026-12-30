import { done, field, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { AGENT_SUBJECT_TYPE, DEFAULT_CHOSEN_KIND } from '../constants.ts';
import { agentRefusalSchema } from '../schema/constants.ts';
import type { AgentRefusal } from '../schema/constants.ts';
import { readAgent } from '../state/read-agent.ts';
import type { AgentsScope } from '../state/types.ts';
import { describeAgentRefusal } from './describe-agent-refusal.ts';
import type { AgentsParts } from './types.ts';

const selectionSchema = z.strictObject({ agentID: field.id(AGENT_SUBJECT_TYPE) });

type Selection = z.infer<typeof selectionSchema>;

export function buildChooseDefault(
  parts: AgentsParts,
): Operation<AgentsScope, Selection, Selection, AgentRefusal> {
  return {
    description: 'Chooses which agent works in a new thread when you leave the agent out.',
    input: selectionSchema,
    output: selectionSchema,
    refusal: agentRefusalSchema,
    describeRefusal: (refusal) => describeAgentRefusal(refusal, parts.options.ownerName),
    impact: (input) => ({
      changesData: true,
      undoable: true,
      widensAccess: false,
      destinations: [],
      uses: [{ type: AGENT_SUBJECT_TYPE, id: input.agentID }],
    }),
    describe: () => ({ sentence: 'Choose the default agent', fields: [] }),
    apply: async (tx, input) => {
      if (!parts.options.isOwner(tx.action.actor)) {
        return refuse({ kind: 'only-owner' });
      }

      const selected = await readAgent(tx, parts, { kind: 'agent', agentID: input.agentID });

      if (selected?.read.kind !== 'active') {
        return refuse({ kind: 'unavailable' });
      }

      await tx.append({
        kind: DEFAULT_CHOSEN_KIND,
        subject: { type: AGENT_SUBJECT_TYPE, id: input.agentID },
        clear: {},
      });

      return done(input);
    },
  };
}
