import { createStandIn } from '@heynixie/mcp/test-utils';
import type { StandInTool } from '@heynixie/mcp/test-utils';
import { STORY_MARK } from './constants.ts';

// The keys that the story's tool servers take. Each opens another list of tools, so a server's tools
// change when you replace its key.
export const STORY_TOOL_KEYS = {
  spring: `${STORY_MARK}-spring-tools-key`,
  autumn: `${STORY_MARK}-autumn-tools-key`,
  meadow: `${STORY_MARK}-meadow-tools-token`,
} as const;

const COUNT: StandInTool = {
  listing: {
    name: 'count-trees',
    description: `${STORY_MARK} Counts the trees of a row.`,
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: 'object',
      properties: { row: { type: 'string', enum: ['north', 'south'] } },
      required: ['row'],
    },
    outputSchema: { type: 'object', properties: { trees: { type: 'integer' } } },
  },
  answer: () => ({
    content: [{ type: 'text', text: `${STORY_MARK} The row has 12 trees.` }],
    structuredContent: { trees: 12 },
  }),
};

const PRUNE: StandInTool = {
  listing: {
    name: 'prune',
    description: `${STORY_MARK} Prunes a tree.`,
    inputSchema: { type: 'object', properties: { tree: { type: 'string' } } },
  },
  answer: () => ({
    content: [{ type: 'text', text: `${STORY_MARK} The tree is pruned.` }],
  }),
};

// nixie leaves out a tool whose name it can't use.
const ODD: StandInTool = {
  listing: { name: 'water the roses', inputSchema: { type: 'object' } },
  answer: () => ({ content: [] }),
};

const TOOLS: ReadonlyMap<string, readonly StandInTool[]> = new Map([
  [STORY_TOOL_KEYS.spring, [COUNT, PRUNE, ODD]],
  [STORY_TOOL_KEYS.autumn, [COUNT]],
  [STORY_TOOL_KEYS.meadow, [PRUNE]],
]);

// The tool server of the story. Any other key is refused.
export async function answerStoryTools(request: Request): Promise<Response> {
  const key = (request.headers.get('authorization') ?? '').replace(/^Bearer /u, '');
  const tools = TOOLS.get(key);

  const server = createStandIn({
    key: tools === undefined ? STORY_TOOL_KEYS.spring : key,
    tools: tools ?? [],
  });

  const response = await server.answerRequest(request);

  return response;
}
