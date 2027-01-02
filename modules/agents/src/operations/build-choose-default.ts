import { done, field, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { AGENT_SUBJECT_TYPE } from '../constants.ts';
import { agentRefusalSchema } from '../schema/constants.ts';
import type { AgentRefusal } from '../schema/constants.ts';
import type { AgentsScope } from '../state/types.ts';
import { writeDefault } from '../state/write-default.ts';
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
    describeRefusal: describeAgentRefusal,
    impact: (input) => ({
      changesData: true,
      undoable: true,
      widensAccess: false,
      destinations: [],
      uses: [{ type: AGENT_SUBJECT_TYPE, id: input.agentID }],
    }),
    describe: () => ({ sentence: 'Choose the default agent', fields: [] }),
    apply: async (tx, input) => {
      const selected = await writeDefault(tx, parts, input.agentID);

      return selected ? done(input) : refuse({ kind: 'unavailable' });
    },
  };
}
