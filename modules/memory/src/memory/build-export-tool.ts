import type { ToolDefinition } from '@heynixie/tools/definition';

export function buildExportTool(): ToolDefinition {
  return {
    name: 'memory.export',
    description:
      'Tells you how {{ owner.name }} exports memory: from the memory view, which saves every ' +
      'item with its history to one JSON file. Only {{ owner.name }} can export. Use it when ' +
      '{{ owner.name }} asks for an export, and pass on where to find it.',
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
