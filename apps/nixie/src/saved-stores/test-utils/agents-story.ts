import type { JsonObject } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import type { StoryNixie, StoryPart } from './types.ts';

const edited = z.object({ version: z.int() });
const listed = z.object({ agentID: z.string(), isOriginal: z.boolean() });
const agentList = z.object({ agents: z.array(listed) });

// The first agent renamed, one agent with every setting that is changed twice, a clone of it that is
// retired and restored, one with only a name that is retired, and one that is forgotten.
export const AGENTS_STORY: StoryPart = {
  feature: 'agents',
  write: async (nixie) => {
    const listing = await nixie.act('agents.list', {});

    const first = agentList.parse(listing).agents.find((agent) => agent.isOriginal);

    invariant(first !== undefined, 'nixie records the first agent as it starts');

    await nixie.act('agents.edit', {
      agentID: first.agentID,
      version: 1,
      name: 'The head gardener',
    });

    const keeperID = await writeAgent(nixie, 'agents.create', {
      name: 'The bee keeper',
      persona: 'You are calm near a hive.',
      instructions: 'Count the frames before you write.',
      model: 'orchard/large',
      memory: true,
      tools: ['notebook_read', 'reminders_set'],
    });

    const narrowed = await nixie.act('agents.edit', {
      agentID: keeperID,
      version: 1,
      persona: 'You are brisk near a hive.',
      memory: false,
      tools: ['notebook_read'],
    });

    const cloneID = await writeAgent(nixie, 'agents.clone', {
      sourceID: keeperID,
      name: 'The wasp keeper',
    });

    await nixie.act('agents.retire', { agentID: cloneID });
    await nixie.act('agents.restore', { agentID: cloneID });

    await nixie.act('agents.edit', {
      agentID: keeperID,
      version: edited.parse(narrowed).version,
      instructions: null,
      model: null,
    });

    const pickerID = await writeAgent(nixie, 'agents.create', { name: 'The plum picker' });

    await nixie.act('agents.retire', { agentID: pickerID });

    const plannerID = await writeAgent(nixie, 'agents.create', { name: 'The party planner' });

    await nixie.act('agents.forget', { agentID: plannerID });

    // nixie reads no forgotten agent.
    for (const agentID of [first.agentID, keeperID, cloneID, pickerID]) {
      nixie.addRead({ operation: 'agents.read', input: { agentID } });
    }
  },
  reads: [
    { operation: 'agents.list', input: {} },
    { operation: 'kernel.actors', input: {} },
  ],
};

const written = z.object({ agentID: z.string() });

// Adds an agent, and returns its ID.
async function writeAgent(
  nixie: StoryNixie,
  operation: 'agents.create' | 'agents.clone',
  input: JsonObject,
): Promise<string> {
  const answer = await nixie.act(operation, input);

  return written.parse(answer).agentID;
}
