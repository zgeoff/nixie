export const READ_IMPACT = {
  changesData: false,
  undoable: true,
  destinations: [],
  widensAccess: false,
} as const;

export const RENDER_TOOL = {
  name: 'instructions_render',
  operation: 'instructions.render-reference',
} as const;

export const RENDER_DESCRIPTION = [
  'Renders the full system prompt for one agent and returns its sources, available tools and warnings.',
  'Use it to see how an edit will read before saving it with instructions_edit.',
  'Compare threads using the same draft to see what changes with the audience and tools.',
].join(' ');
