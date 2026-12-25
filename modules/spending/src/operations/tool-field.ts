import { z } from 'zod';
import { PERIODS } from '../constants.ts';
import type { PaidTool } from '../types.ts';

export const TOOL_FIELD = z
  .string()
  .describe("The paid tool's name, as spending.read gives it, such as web.search.");

export const PERIOD_FIELD = z.enum(PERIODS).describe('A week starts on Monday.');

export const NO_TOOL = z.strictObject({
  kind: z.literal('no-tool'),
  tool: z.string(),

  // The names that there are.
  tools: z.array(z.string()),
});

export type NoTool = z.infer<typeof NO_TOOL>;

export function buildNoTool(tools: readonly PaidTool[], tool: string): NoTool {
  return { kind: 'no-tool', tool, tools: tools.map((candidate) => candidate.tool) };
}

export function describeNoTool(refusal: NoTool): string {
  return `This nixie has no paid tool ${refusal.tool}. It has ${refusal.tools.join(', ')}.`;
}
