import { field } from '@heynixie/kernel';
import { z } from 'zod';
import {
  AGENT_SUBJECT_TYPE,
  MAX_MODEL_CHARACTERS,
  MAX_NAME_CHARACTERS,
  MAX_TEXT_CHARACTERS,
  MAX_TOOLS,
} from '../constants.ts';

const agentIDSchema = field.id(AGENT_SUBJECT_TYPE);

const nameSchema = z
  .string()
  .trim()
  .min(1)
  .max(MAX_NAME_CHARACTERS)
  .regex(/^[^\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+$/u, 'write the name on one line, in visible characters')
  .describe('What to call the agent, such as Slate. No other agent may have it.');

const textSchema = z.string().min(1).max(MAX_TEXT_CHARACTERS);
const personaSchema = textSchema.describe('Who the agent is and how it speaks.');
const instructionsSchema = textSchema.describe('How the agent should work.');

const modelSchema = z
  .string()
  .trim()
  .min(1)
  .max(MAX_MODEL_CHARACTERS)
  .describe('The model the agent works with when its work names none.');

const memorySchema = z
  .boolean()
  .describe(
    'Whether the agent is shown what is in memory: the memory index and recalled memories, with no tool call. Its memory tools stay either way. Pass false to turn this off. Leave it out to turn memory on.',
  );

const toolsSchema = z
  .array(z.string().min(1))
  .max(MAX_TOOLS)
  .describe(
    'The exact names of the only tools the agent may use, such as notebook_read. Name only tools you have. Use [] for none. Leave it out to give every tool, with each one added later.',
  );

const accountNamesSchema = z.array(z.string().trim().min(1));
const skillNamesSchema = z.array(z.string().trim().min(1));
const placeNamesSchema = z.array(z.string().trim().min(1));

export const createInputSchema = z.strictObject({
  name: nameSchema,
  persona: personaSchema.exactOptional(),
  instructions: instructionsSchema.exactOptional(),
  model: modelSchema.exactOptional(),
  memory: memorySchema.exactOptional(),
  tools: toolsSchema.exactOptional(),
  accounts: accountNamesSchema
    .exactOptional()
    .describe(
      'Which connected accounts the agent can use, by address or account ID, such as mail@example.org. Use [] for none. Leave it out to use connected accounts under the usual rules.',
    ),
  skills: skillNamesSchema
    .exactOptional()
    .describe(
      'Which skills the agent can use, by exact name, such as proofreading. Use [] for none. Leave it out to use all enabled skills.',
    ),
  places: placeNamesSchema
    .exactOptional()
    .describe(
      'Places to consider under the usual rules, written as a kind and a place, such as host nursery.example or address letters@example.org. Reaching any other external place needs approval or a rule that covers it. Use [] for no listed places. Leave it out to use the usual place rules everywhere.',
    ),
});

export type CreateInput = z.infer<typeof createInputSchema>;

export const cloneInputSchema = z.strictObject({
  agentID: agentIDSchema.describe('The agent to copy, from agents_list.'),
  name: nameSchema,
});

export type CloneInput = z.infer<typeof cloneInputSchema>;

export const registeredOutputSchema = z.strictObject({
  agentID: agentIDSchema,
  version: z.int(),
});

export type RegisteredOutput = z.infer<typeof registeredOutputSchema>;

export const editInputSchema = z.strictObject({
  agentID: agentIDSchema.describe('The agent to change, from agents_list.'),
  name: nameSchema.exactOptional(),
  model: modelSchema
    .nullable()
    .exactOptional()
    .describe(
      'The preferred model, such as careful. Use null for the usual model. Leave it out to keep the preference.',
    ),
  memory: z
    .boolean()
    .exactOptional()
    .describe(
      'Whether the agent is shown what is in memory: the memory index and recalled memories, with no tool call. Its memory tools stay either way. Leave it out to keep the setting.',
    ),
  accounts: accountNamesSchema
    .nullable()
    .exactOptional()
    .describe(
      'The replacement accounts, by address or account ID, such as mail@example.org. Use [] for none, or null to use connected accounts under the usual rules. Leave it out to keep the setting.',
    ),
  skills: skillNamesSchema
    .nullable()
    .exactOptional()
    .describe(
      'The replacement skills, by exact name, such as proofreading. Use [] for none, or null to use all enabled skills. Leave it out to keep the setting.',
    ),
  places: placeNamesSchema
    .nullable()
    .exactOptional()
    .describe(
      'The replacement places to consider under the usual rules, such as host nursery.example or address letters@example.org. Reaching any other external place needs approval or a rule that covers it. Use [] for no listed places, or null to use the usual place rules everywhere. Leave it out to keep the setting.',
    ),
  tools: toolsSchema
    .nullable()
    .exactOptional()
    .describe(
      'The replacement set of tool names, such as notebook_read. Use [] for none, or null to give every tool, with each one added later. Leave it out to keep the set.',
    ),
});

export type EditInput = z.infer<typeof editInputSchema>;

export const editOutputSchema = z.strictObject({ version: z.int() });

export const agentInputSchema = z.strictObject({
  agentID: agentIDSchema.describe('The agent to retire, from agents_list.'),
});

export type AgentInput = z.infer<typeof agentInputSchema>;

const stoppedTriggerSchema = z.strictObject({
  triggerID: z.string(),
  threadID: z.string(),
  note: z.string().nullable(),
});

const stoppedTriggersSchema = z.array(stoppedTriggerSchema);

export const retireOutputSchema = z.strictObject({
  agentID: agentIDSchema,

  // The triggers that woke the agent alone, which stopped with it.
  stoppedTriggers: stoppedTriggersSchema,
});

export const listInputSchema = z.strictObject({});
const stateSchema = z.enum(['active', 'retired', 'held']);

// null when the name can no longer be read
const listedNameSchema = z.string().nullable();
const listedApprovalSchema = z.strictObject({ operation: z.string(), shortID: z.string() });

const listedAgentSchema = z.strictObject({
  agentID: agentIDSchema,
  name: listedNameSchema,
  state: stateSchema,

  // The ID that a rule names the agent by, given to you alone, because a model reads agentID as it.
  shortID: z.string().optional(),
  model: z.string().nullable().optional(),
  memory: z.boolean().optional(),
  tools: z.array(z.string()).optional(),
  withheldOperations: z.array(z.string()).optional(),

  // The agent has every tool, with each one that nixie gains later. Left out, tools is what was chosen.
  usesDefaultTools: z.literal(true).optional(),
  accounts: z.array(z.string()).optional(),
  skills: z.array(z.string()).optional(),
  places: z.array(z.string()).optional(),
  pendingApprovals: z.array(listedApprovalSchema).optional(),
});

export const listOutputSchema = z.strictObject({
  agents: z.array(listedAgentSchema),
  availableTools: z.array(z.string()).optional(),
  defaultAgentID: agentIDSchema.nullable(),
});

export type ListOutput = z.infer<typeof listOutputSchema>;

const namesSchema = z.array(z.string()).readonly();

export const agentRefusalSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('unknown-accounts'),
    unknown: namesSchema,
    available: namesSchema,
  }),
  z.strictObject({
    kind: z.literal('unknown-skills'),
    unknown: namesSchema,
    available: namesSchema,
  }),
  z.strictObject({ kind: z.literal('invalid-places'), sentence: z.string() }),
  z.strictObject({ kind: z.literal('unknown-requester') }),
  z.strictObject({ kind: z.literal('name-taken') }),
  z.strictObject({ kind: z.literal('unknown-tools'), tools: namesSchema, available: namesSchema }),
  z.strictObject({ kind: z.literal('beyond-your-access'), tools: namesSchema }),
  z.strictObject({ kind: z.literal('missing') }),
  z.strictObject({ kind: z.literal('retired') }),
  z.strictObject({ kind: z.literal('unreadable') }),
  z.strictObject({ kind: z.literal('keeps-default') }),
  z.strictObject({ kind: z.literal('unavailable') }),
  z.strictObject({ kind: z.literal('stale'), current: z.int() }),
  z.strictObject({ kind: z.literal('unchanged') }),
]);

export type AgentRefusal = z.infer<typeof agentRefusalSchema>;
