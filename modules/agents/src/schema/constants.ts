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
    'true lets the agent use shared memory, through the memory tools you name in tools and whatever its turns begin with. Left out, it is off.',
  );

const toolsSchema = z
  .array(z.string().min(1))
  .max(MAX_TOOLS)
  .describe(
    'The exact names of the tools the agent may use, such as notebook_read. Ask only for the ones it needs. Left out, it gets none.',
  );

export const createInputSchema = z.strictObject({
  name: nameSchema,
  persona: personaSchema.exactOptional(),
  instructions: instructionsSchema.exactOptional(),
  model: modelSchema.exactOptional(),
  memory: memorySchema.exactOptional(),
  tools: toolsSchema.exactOptional(),
});

export type CreateInput = z.infer<typeof createInputSchema>;

// A clone copies the words and the model it isn't given, and never the memory or the tools.
export const cloneInputSchema = z.strictObject({
  sourceID: agentIDSchema.describe('The agent to copy the persona, instructions and model of.'),
  name: nameSchema,
  persona: personaSchema.nullable().exactOptional(),
  instructions: instructionsSchema.nullable().exactOptional(),
  model: modelSchema.nullable().exactOptional(),
  memory: memorySchema.exactOptional(),
  tools: toolsSchema.exactOptional(),
});

export type CloneInput = z.infer<typeof cloneInputSchema>;

export const registeredOutputSchema = z.strictObject({
  agentID: agentIDSchema,
  version: z.int(),
});

export type RegisteredOutput = z.infer<typeof registeredOutputSchema>;

export const editInputSchema = z.strictObject({
  agentID: agentIDSchema,
  version: z.int().positive().describe('The version that the change was made from.'),
  name: nameSchema.exactOptional(),
  persona: personaSchema.nullable().exactOptional(),
  instructions: instructionsSchema.nullable().exactOptional(),
  model: modelSchema.nullable().exactOptional(),
  memory: z.boolean().exactOptional(),
  tools: toolsSchema.exactOptional(),
});

export type EditInput = z.infer<typeof editInputSchema>;

export const editOutputSchema = z.strictObject({ version: z.int() });
export const agentInputSchema = z.strictObject({ agentID: agentIDSchema });

export type AgentInput = z.infer<typeof agentInputSchema>;

export const retireOutputSchema = z.strictObject({ agentID: agentIDSchema });
export const listInputSchema = z.strictObject({});
const stateSchema = z.enum(['active', 'retired', 'held']);

// null when the name can no longer be read
const listedNameSchema = z.string().nullable();

const listedAgentSchema = z.strictObject({
  agentID: agentIDSchema,
  name: listedNameSchema,
  state: stateSchema,
  isOriginal: z.boolean(),
});

export const listOutputSchema = z.strictObject({ agents: z.array(listedAgentSchema) });

export type ListOutput = z.infer<typeof listOutputSchema>;

export const readOutputSchema = z.strictObject({
  agentID: agentIDSchema,
  state: z.enum(['active', 'retired']),
  isOriginal: z.boolean(),
  version: z.int(),
  name: z.string(),
  persona: z.string().nullable(),
  instructions: z.string().nullable(),
  model: z.string().nullable(),
  memory: z.boolean(),
  tools: z.array(z.string()),
});

export type ReadOutput = z.infer<typeof readOutputSchema>;

const namesSchema = z.array(z.string()).readonly();

export const agentRefusalSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('only-owner') }),
  z.strictObject({ kind: z.literal('unknown-requester') }),
  z.strictObject({ kind: z.literal('name-taken') }),
  z.strictObject({ kind: z.literal('unknown-tools'), tools: namesSchema, available: namesSchema }),
  z.strictObject({ kind: z.literal('beyond-your-access'), tools: namesSchema }),
  z.strictObject({ kind: z.literal('no-shared-memory') }),
  z.strictObject({ kind: z.literal('needs-shared-memory'), tools: namesSchema }),
  z.strictObject({ kind: z.literal('missing') }),
  z.strictObject({ kind: z.literal('retired') }),
  z.strictObject({ kind: z.literal('unreadable') }),
  z.strictObject({ kind: z.literal('original-agent'), fields: namesSchema }),
  z.strictObject({ kind: z.literal('keeps-original') }),
  z.strictObject({ kind: z.literal('not-retired') }),
  z.strictObject({ kind: z.literal('stale'), current: z.int() }),
  z.strictObject({ kind: z.literal('unchanged') }),
]);

export type AgentRefusal = z.infer<typeof agentRefusalSchema>;
