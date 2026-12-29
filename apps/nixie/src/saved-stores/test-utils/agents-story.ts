import { z } from 'zod';
import type { StoryPart } from './types.ts';

const createdAgent = z.object({ agentID: z.string() });

export const AGENTS_STORY: StoryPart = {
  feature: 'agents',
  write: async (nixie) => {
    const created = await nixie.act('agents.create', { name: 'Alder', skills: [], places: [] });

    const agentID = createdAgent.parse(created).agentID;

    await nixie.act('agents.edit', { agentID, name: 'Willow' });
    await nixie.act('agents.choose-default', { agentID });

    const spare = await nixie.act('agents.create', { name: 'Birch' });

    await nixie.act('agents.retire', { agentID: createdAgent.parse(spare).agentID });
  },
  reads: [{ operation: 'agents.list', input: {} }],
};
