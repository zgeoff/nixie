import { createStandIn } from '@heynixie/mcp/test-utils';
import type { StandInTool } from '@heynixie/mcp/test-utils';
import { STORY_MARK } from './constants.ts';

// The tokens that the story's tool servers take, but for the wilted one. Each opens another list of
// tools, so a server's tools change when you sign in again.
export const STORY_TOOL_TOKENS = {
  spring: `${STORY_MARK}-spring-tools-token`,
  autumn: `${STORY_MARK}-autumn-tools-token`,
  meadow: `${STORY_MARK}-meadow-tools-token`,
  wilted: `${STORY_MARK}-wilted-tools-token`,
} as const;

// The code that the site sends your browser back with for each token.
export const STORY_CODES = {
  spring: 'code-primrose',
  autumn: 'code-aster',
  meadow: 'code-foxglove',
  wilted: 'code-bracken',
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
  [STORY_TOOL_TOKENS.spring, [COUNT, PRUNE, ODD]],
  [STORY_TOOL_TOKENS.autumn, [COUNT]],
  [STORY_TOOL_TOKENS.meadow, [PRUNE]],
]);

// The tool server of the story. Any other token is refused.
export async function answerStoryTools(request: Request): Promise<Response> {
  const token = (request.headers.get('authorization') ?? '').replace(/^Bearer /u, '');
  const tools = TOOLS.get(token);

  const server = createStandIn({
    key: tools === undefined ? STORY_TOOL_TOKENS.spring : token,
    tools: tools ?? [],
  });

  const response = await server.answerRequest(request);

  return response;
}
