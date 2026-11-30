import { approvalsConfigSchema, lapseDaysSchema } from '@heynixie/proposals';
import { z } from 'zod';

const lapseDaysSectionSchema = lapseDaysSchema.extend({
  mcp: z
    .int()
    .positive()
    .optional()
    .describe('Days an MCP proposal waits before it lapses, 14 when unset.'),
});

// The approvals section of the config, with the days that the proposal kind of a feature waits
// before it lapses beside those of the core kinds.
export const approvalsSectionSchema = approvalsConfigSchema.extend({
  lapse_days: lapseDaysSectionSchema.default(lapseDaysSectionSchema.parse({})),
});
