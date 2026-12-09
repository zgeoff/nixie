// The 4 tools of the scenario, as the model sees them. `replay` says what the host may do with a
// call whose intent is stored and whose outcome is not: run it again, or report it as interrupted.
export interface ToolDeclaration {
  readonly name: string;
  readonly description: string;
  readonly parameters: object;
  readonly replay: 'safe' | 'never';
}

const queryParameters = {
  type: 'object',
  properties: { query: { type: 'string' } },
  required: ['query'],
  additionalProperties: false,
};

export const toolDeclarations: readonly ToolDeclaration[] = [
  { name: 'lookup_a', description: 'Looks a fact up in source A.', parameters: queryParameters, replay: 'safe' },
  { name: 'lookup_b', description: 'Looks a fact up in source B.', parameters: queryParameters, replay: 'never' },
  { name: 'lookup_c', description: 'Looks a fact up in source C.', parameters: queryParameters, replay: 'safe' },
  {
    name: 'write_note',
    description: 'Writes a note with what the lookups found.',
    parameters: {
      type: 'object',
      properties: { text: { type: 'string' } },
      required: ['text'],
      additionalProperties: false,
    },
    replay: 'never',
  },
];

export const systemPromptText =
  'You answer questions about tides. For each question, call lookup_a, lookup_b and lookup_c together in one ' +
  'message, each with the query "tide". When all 3 have answered, call write_note alone with a one-line summary. ' +
  'Then answer in one short sentence and call no tool.';
