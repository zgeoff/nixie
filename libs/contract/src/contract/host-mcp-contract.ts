import { oc } from '@orpc/contract';
import { z } from 'zod';
import { featureOffErrors } from './feature-off-errors';
import { mcpNoticeSchema } from './mcp-notice-schema';

// The host's own answer for a feature that is off carries no feature, because only nixie's user
// reaches it, and each of its procedures names the feature.
const mcp = oc.errors({
  FEATURE_OFF: {
    message: featureOffErrors.FEATURE_OFF.message,
    status: featureOffErrors.FEATURE_OFF.status,
  },
  MCP_NOT_STARTED: {
    message: 'nixie has not started its MCP proxy yet; try again in a moment',
    status: 503,
  },
});

const proposedSchema = z.object({
  status: z.literal('proposed'),
  tool: z.string(),
  proposalID: z.string(),
});

const nothingToAllowSchema = z.object({
  status: z.literal('nothing_to_allow'),
  tool: z.string(),
  reason: z.string(),
});

const allowResultSchema = z.discriminatedUnion('status', [proposedSchema, nothingToAllowSchema]);

export const hostMcpContract = {
  notices: mcp
    .input(z.strictObject({ limit: z.number().int().min(1).max(200) }))
    .output(z.object({ notices: z.array(mcpNoticeSchema) })),

  allow: mcp
    .errors({
      TOOL_NOT_FOUND: { message: 'No MCP tool has this name', status: 404 },
    })
    .input(z.strictObject({ tool: z.string().min(1).max(200) }))
    .output(allowResultSchema),
};
