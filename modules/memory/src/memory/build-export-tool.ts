import type { ToolDefinition } from '@heynixie/tools/definition';

export function buildExportTool(): ToolDefinition {
  return {
    name: 'memory.export',
    description:
      'Exports nothing, because only {{ owner.name }} can export memory. ' +
      '{{ owner.nameAtSentenceStart }} exports it from the memory view, which saves the items ' +
      'and their history to one JSON file. When {{ owner.name }} asks for an export, tell them ' +
      "that, and don't call this tool.",
    input: { type: 'object', properties: {}, additionalProperties: false },
    output: { type: 'object', properties: {}, additionalProperties: false },
    declaration: {
      effects: ['export'],
      destinations: [],
      amount: null,
      content: [],
      results: {},
    },
    execution: 'direct',
    run: () =>
      Promise.resolve({
        status: 'error',
        message: 'Memory exports only from the memory view, which saves the file.',
      }),
  };
}
