import type { SpikeTool } from './types.ts';

const queryInput = {
  type: 'object',
  properties: { query: { type: 'string' } },
  required: ['query'],
  additionalProperties: false,
};

// The 4 tools of the scenario. The 2 that are unsafe to repeat go through the action queue, as a
// tool with an outside effect does in nixie, and the other 2 run inside their call.
export const toolDeclarations: readonly SpikeTool[] = [
  { name: 'lookup_a', description: 'Looks a fact up in source A.', inputSchema: queryInput, route: 'direct' },
  { name: 'lookup_b', description: 'Looks a fact up in source B.', inputSchema: queryInput, route: 'queued' },
  { name: 'lookup_c', description: 'Looks a fact up in source C.', inputSchema: queryInput, route: 'direct' },
  {
    name: 'write_note',
    description: 'Writes a note with what the lookups found.',
    inputSchema: {
      type: 'object',
      properties: { text: { type: 'string' } },
      required: ['text'],
      additionalProperties: false,
    },
    route: 'queued',
  },
];

export const systemPromptText =
  'You answer questions about tides. For each question, call lookup_a, lookup_b and lookup_c together in one ' +
  'message, each with the query "tide". When all 3 have answered, call write_note alone with a one-line summary. ' +
  'Then answer in one short sentence and call no tool.';
