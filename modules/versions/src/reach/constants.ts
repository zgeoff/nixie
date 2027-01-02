import { z } from 'zod';

// The field of a new item that shares it with every agent.
export const isSystemInput = z
  .boolean()
  .describe(
    'Set true to let every agent see it. Do so when {{ owner.name }} asks, or when any agent would need it, such as an allergy. Otherwise leave it out, and only you and {{ owner.name }} see it.',
  );

// The field that narrows a list or a search.
export const whoseInput = z
  .union([z.object({ agentID: z.string().min(1) }), z.literal('system')])
  .describe(
    "Narrows the answer to one agent's items, by that agent's ID, or to the system ones with 'system'. Leave it out for everything you can see.",
  );

// What each item says about whose it is.
export const heldItemFields = {
  agentID: z.string().nullable().describe('the agent that made it, or null if no agent did'),
  isSystem: z.boolean().describe('whether every agent sees it'),
};
